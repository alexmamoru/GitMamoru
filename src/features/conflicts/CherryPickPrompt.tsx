/**
 * A bar above the graph asking whether to commit the cherry-picked changes
 * at once (Yes), leave them unstaged (No), or not pick at all (Cancel), as
 * in the reference.
 */
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { useCherryPickPrompt } from "../../stores/cherryPickPrompt";

export function CherryPickPrompt({ path }: { path: string }) {
  const { t } = useTranslation();
  const pending = useCherryPickPrompt((state) => state.pending[path]);
  const answer = useCherryPickPrompt((state) => state.answer);
  useEffect(() => {
    if (!pending) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") answer(path, null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [pending, answer, path]);
  if (!pending) return null;
  return (
    <div
      role="alertdialog"
      aria-label={t("operations.cherryPickAsk", { count: pending.count })}
      className="flex shrink-0 items-center justify-end gap-2 border-b border-accent/40 bg-accent/15 px-3 py-1.5 text-sm"
    >
      <span className="mr-2">
        {t("operations.cherryPickAsk", { count: pending.count })}
      </span>
      <Button
        variant="primary"
        autoFocus
        onClick={() => {
          answer(path, true);
        }}
      >
        {t("common.yes")}
      </Button>
      <Button
        className="border border-subtle"
        onClick={() => {
          answer(path, false);
        }}
      >
        {t("common.no")}
      </Button>
      <Button
        variant="danger"
        onClick={() => {
          answer(path, null);
        }}
      >
        {t("common.cancel")}
      </Button>
    </div>
  );
}
