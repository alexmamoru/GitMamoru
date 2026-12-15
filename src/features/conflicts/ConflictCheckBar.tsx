import { GitMerge, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { ipc } from "../../services/ipc";
import { useGraph } from "../../stores/graph";
import { useSettings } from "../../stores/settings";
import type { ConflictCheck } from "../../types/generated/ConflictCheck";
import type { RepositorySnapshot } from "../../types/generated/RepositorySnapshot";

/** Files listed by name before "and N more". */
const SHOWN_FILES = 3;

/**
 * Proactive conflict detection (CONF-10): warns when the current branch would
 * conflict with its merge target. Checked in the background after each change
 * of HEAD or the refs (commits, fetch, checkout); nothing is touched.
 */
export function ConflictCheckBar({
  path,
  snapshot,
}: {
  path: string;
  snapshot: RepositorySnapshot;
}) {
  const { t } = useTranslation();
  const enabled = useSettings((state) => state.conflictDetection);
  const chosen = useSettings((state) => state.conflictTargets[path]);
  const update = useSettings((state) => state.update);
  const refs = useGraph((state) => state.graphs[path]?.info?.refs);
  const [result, setResult] = useState<ConflictCheck | null>(null);
  const [picking, setPicking] = useState(false);

  const head = snapshot.head.kind === "unborn" ? null : snapshot.head.oid;
  const busy = snapshot.info.operation !== null;
  const off = !enabled || chosen === false || busy || head === null;
  const target = typeof chosen === "string" ? chosen : null;

  useEffect(() => {
    // While off the bar is hidden; a stale result is replaced by the next check.
    if (off) return;
    let live = true;
    // A short delay merges the bursts of refreshes a fetch or commit causes.
    const timer = setTimeout(() => {
      ipc.conflictCheck(path, target).then(
        (found) => {
          if (live) setResult(found);
        },
        () => {
          if (live) setResult(null);
        },
      );
    }, 800);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [path, off, target, head, snapshot.refsFingerprint]);

  if (off || !result || result.files.length === 0) return null;
  const setTargets = (value: string | false | null) => {
    const next = Object.fromEntries(
      Object.entries(useSettings.getState().conflictTargets).filter(
        ([key]) => key !== path,
      ),
    );
    update({
      conflictTargets: value === null ? next : { ...next, [path]: value },
    });
  };
  const names = result.files.slice(0, SHOWN_FILES).join(", ");
  const more = result.files.length - SHOWN_FILES;
  const branches = (refs ?? [])
    .filter((ref) => ref.kind !== "tag" && !ref.isHead)
    .map((ref) => ref.name);

  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-center gap-2 border-b border-caution/60 bg-caution/5 px-3 py-1 text-xs"
    >
      <GitMerge size={13} className="shrink-0 text-caution" />
      <span className="min-w-0 truncate" title={result.files.join("\n")}>
        {t("conflictCheck.text", {
          target: result.target,
          count: result.files.length,
        })}{" "}
        <span className="font-mono text-muted">
          {names}
          {more > 0 ? ` ${t("conflictCheck.more", { count: more })}` : ""}
        </span>
      </span>
      <span className="flex-1" />
      {picking ? (
        <select
          aria-label={t("conflictCheck.target")}
          className="h-6 rounded border border-subtle bg-raised px-1 text-xs"
          value={result.target}
          onChange={(event) => {
            setTargets(event.target.value);
            setPicking(false);
          }}
          onBlur={() => {
            setPicking(false);
          }}
        >
          {[
            result.target,
            ...branches.filter((name) => name !== result.target),
          ].map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      ) : (
        <Button
          className="h-6 border border-subtle"
          onClick={() => {
            setPicking(true);
          }}
        >
          {t("conflictCheck.change")}
        </Button>
      )}
      <Button
        className="h-6"
        title={t("conflictCheck.offHint")}
        onClick={() => {
          setTargets(false);
        }}
      >
        <X size={12} />
        {t("conflictCheck.off")}
      </Button>
    </div>
  );
}
