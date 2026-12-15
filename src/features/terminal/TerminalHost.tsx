/** Shows a terminal session and starts its shell when needed (TERM, AGENT). */
import { useEffect, useReducer, useRef } from "react";
import { useTranslation } from "react-i18next";

import { toAppError } from "../../services/ipc";
import { reportError } from "../../stores/notifications";
import { type TerminalSession, startShell } from "./terminals";

/** Re-renders when the session starts or its shell ends. */
export function useSessionState(session: TerminalSession) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    session.listeners.add(rerender);
    return () => {
      session.listeners.delete(rerender);
    };
  }, [session]);
}

export function TerminalHost({
  session,
  autoStart = true,
}: {
  session: TerminalSession;
  /** Start the shell when the session has never run. */
  autoStart?: boolean;
}) {
  const { t } = useTranslation();
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = container.current;
    if (!host) return;
    host.appendChild(session.element);
    if (!session.term.element) session.term.open(session.element);
    session.fit.fit();
    // Start once the view has its final size, so the shell does not get a
    // resize (and redraw its prompt) right after starting.
    const frame = requestAnimationFrame(() => {
      session.fit.fit();
      if (autoStart && session.id === null && session.exited === undefined)
        startShell(session).catch((error: unknown) => {
          reportError(toAppError(error), t("terminal.failed"));
        });
      session.term.focus();
    });
    const observer = new ResizeObserver(() => {
      session.fit.fit();
    });
    observer.observe(host);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      // The session lives on; only the view goes.
      session.element.remove();
    };
  }, [session, autoStart, t]);

  return <div ref={container} className="min-h-0 flex-1 px-1 pt-1" />;
}
