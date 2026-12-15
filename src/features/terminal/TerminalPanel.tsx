/** The terminal panel at the bottom of a repository tab (TERM-1..3). */
import { RotateCcw, SquareTerminal, X } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { toAppError } from "../../services/ipc";
import { reportError } from "../../stores/notifications";
import { useSettings } from "../../stores/settings";
import { PANEL_LIMITS, clamp } from "../../stores/settingsModel";
import { useTerminalUi } from "../../stores/terminalUi";
import { beginDrag } from "../../utils/drag";
import { TerminalHost, useSessionState } from "./TerminalHost";
import { startShell, terminalFor } from "./terminals";

export function TerminalPanel({ path }: { path: string }) {
  const { t } = useTranslation();
  const height = useSettings((state) => state.terminalHeight);
  const preview = useSettings((state) => state.preview);
  const update = useSettings((state) => state.update);
  const close = useTerminalUi((state) => state.close);
  const session = useMemo(() => terminalFor(path), [path]);
  useSessionState(session);

  const start = () => {
    startShell(session).catch((error: unknown) => {
      reportError(toAppError(error), t("terminal.failed"));
    });
  };

  const startResize = (event: React.PointerEvent) => {
    event.preventDefault();
    const end = beginDrag("row-resize");
    const startY = event.clientY;
    const startHeight = height;
    let last = height;
    const onMove = (move: PointerEvent) => {
      last = clamp(startHeight + (startY - move.clientY), {
        min: PANEL_LIMITS.terminal.min,
        max: Math.min(PANEL_LIMITS.terminal.max, window.innerHeight - 200),
      });
      preview({ terminalHeight: last });
    };
    const onUp = () => {
      end();
      update({ terminalHeight: last });
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <section
      aria-label={t("terminal.title")}
      className="relative flex shrink-0 flex-col border-t border-subtle bg-canvas"
      style={{ height }}
    >
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={t("terminal.resize")}
        className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize"
        onPointerDown={startResize}
        onDoubleClick={() => {
          update({ terminalHeight: 260 });
        }}
      />
      <div className="flex h-7 shrink-0 items-center gap-2 border-b border-subtle bg-surface px-2 text-xs">
        <SquareTerminal size={13} className="text-muted" />
        <span className="font-medium">{t("terminal.title")}</span>
        <span className="min-w-0 truncate font-mono text-muted" title={path}>
          {path}
        </span>
        {session.id === null && session.exited !== undefined ? (
          <span className="ml-2 flex items-center gap-2 text-muted">
            {t("terminal.exited", {
              code: session.exited ?? "?",
            })}
            <Button className="h-5 border border-subtle" onClick={start}>
              <RotateCcw size={12} />
              {t("terminal.restart")}
            </Button>
          </span>
        ) : null}
        <IconButton
          label={t("terminal.hide")}
          className="ml-auto size-5"
          onClick={() => {
            close(path);
          }}
        >
          <X size={13} />
        </IconButton>
      </div>
      <TerminalHost session={session} />
    </section>
  );
}
