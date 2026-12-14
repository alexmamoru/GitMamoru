import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { operationActions } from "../../app/operationActions";
import { Button } from "../../components/ui/Button";
import { useConflicts } from "../../stores/conflicts";
import { useOperationDialogs } from "../../stores/operationDialogs";
import type { RepositorySnapshot } from "../../types/generated/RepositorySnapshot";
import { operationLabel } from "../../utils/git";

/**
 * Shown while a merge, rebase, cherry-pick or revert waits for the user,
 * also one started outside the application (CONF-6, CONF-9).
 */
export function OperationBanner({
  path,
  snapshot,
}: {
  path: string;
  snapshot: RepositorySnapshot;
}) {
  const { t } = useTranslation();
  const openConflict = useConflicts((state) => state.open);
  const openDialog = useOperationDialogs((state) => state.open);
  const [busy, setBusy] = useState(false);
  const operation = snapshot.info.operation;
  if (!operation) return null;
  if (operation.kind === "bisect") {
    return (
      <p className="shrink-0 border-b border-caution bg-caution/10 px-3 py-1.5 text-xs">
        {operationLabel(operation, t)}. {t("operations.bisectHint")}
      </p>
    );
  }
  const conflicted = snapshot.changes?.conflicted ?? 0;
  const firstConflict = snapshot.changes?.entries.find(
    (entry) => entry.conflict !== null,
  )?.path;
  const step = (which: "continue" | "skip") => {
    setBusy(true);
    void operationActions.step(path, which).finally(() => {
      setBusy(false);
    });
  };
  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-center gap-2 border-b border-caution bg-caution/10 px-3 py-1.5 text-xs"
    >
      <TriangleAlert size={14} className="shrink-0 text-caution" />
      <span className="font-semibold">{operationLabel(operation, t)}</span>
      <span className="text-muted">
        {conflicted > 0
          ? t("operations.conflicts", { count: conflicted })
          : t("operations.readyToContinue")}
      </span>
      <span className="flex-1" />
      {conflicted > 0 && firstConflict ? (
        <Button
          className="h-6 border border-caution"
          onClick={() => {
            openConflict(path, firstConflict);
          }}
        >
          {t("operations.resolve")}
        </Button>
      ) : null}
      <Button
        variant="primary"
        className="h-6"
        disabled={busy || conflicted > 0}
        title={conflicted > 0 ? t("operations.resolveFirst") : undefined}
        onClick={() => {
          step("continue");
        }}
      >
        {t("operations.continue")}
      </Button>
      {operation.kind !== "merge" ? (
        <Button
          className="h-6 border border-subtle"
          disabled={busy}
          onClick={() => {
            step("skip");
          }}
        >
          {t("operations.skip")}
        </Button>
      ) : null}
      <Button
        variant="danger"
        className="h-6"
        disabled={busy}
        onClick={() => {
          openDialog(path, {
            kind: "abort",
            operation: operationLabel(operation, t),
          });
        }}
      >
        {t("operations.abort")}
      </Button>
    </div>
  );
}
