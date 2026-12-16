/**
 * The "Pipelines" section of the left panel (GL-CI-1, 4): the linked
 * project's pipelines of the checked-out branch (or of all branches), newest
 * first, and a button that runs one for the checked-out branch.
 */
import { Loader2, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { pipelineActions } from "../../app/pipelineActions";
import { useHosting } from "../../stores/hosting";
import { usePipelines } from "../../stores/pipelines";
import { useRepoState } from "../../stores/repoState";
import { formatDateTime, formatRelative } from "../../utils/time";
import { CiStatusIcon } from "./CiStatus";
import { errorText } from "../../i18n/errorText";
import { useHostingT } from "../hosting/useHostingT";

function seconds(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

export function PipelineList({
  path,
  filter,
}: {
  path: string;
  filter: string;
}) {
  const { i18n } = useTranslation();
  const t = useHostingT(path);
  const link = useHosting((state) => state.repos[path]?.link ?? null);
  const branch = useRepoState((state) => {
    const head = state.repos[path]?.snapshot?.head;
    return head?.kind === "branch" ? head.name : null;
  });
  // Branches moved (a push, a fetch): the list may have changed.
  const fingerprint = useRepoState(
    (state) => state.repos[path]?.snapshot?.refsFingerprint,
  );
  const list = usePipelines((state) => state.lists[path]);
  const shown = usePipelines((state) => state.shown[path]);
  const { load, more, setCurrentOnly, show } = usePipelines.getState();
  const [now] = useState(() => Math.floor(Date.now() / 1000));
  const [running, setRunning] = useState(false);
  const linked = link
    ? `${String(link.accountId)}:${link.project.id}`
    : null;

  useEffect(() => {
    if (linked) void load(path, branch);
  }, [linked, load, path, branch, fingerprint]);

  if (!link)
    return (
      <p className="px-7 pb-3 text-xs text-muted">{t("pipelines.notLinked")}</p>
    );

  const needle = filter.trim().toLocaleLowerCase();
  const items = (list?.items ?? []).filter(
    (pipeline) =>
      !needle ||
      pipeline.ref.toLocaleLowerCase().includes(needle) ||
      `#${pipeline.number ?? pipeline.id}`.includes(needle) ||
      pipeline.status.includes(needle),
  );

  return (
    <div className="pb-1">
      <div className="flex gap-1 px-2 pb-1 pl-7">
        <select
          className="h-6 min-w-0 flex-1 rounded border border-subtle bg-raised px-1 text-xs text-fg outline-none focus:border-accent"
          aria-label={t("pipelines.whichFilter")}
          value={list?.currentOnly === false ? "all" : "current"}
          onChange={(event) => {
            setCurrentOnly(path, event.target.value === "current", branch);
          }}
        >
          <option value="current">
            {branch
              ? t("pipelines.ofBranch", { branch })
              : t("pipelines.ofHead")}
          </option>
          <option value="all">{t("pipelines.allBranches")}</option>
        </select>
      </div>
      {branch ? (
        <button
          type="button"
          disabled={running}
          className="flex h-6 items-center gap-1.5 pl-7 text-xs text-muted hover:text-fg disabled:opacity-50"
          onClick={() => {
            setRunning(true);
            void pipelineActions.run(path, branch).finally(() => {
              setRunning(false);
            });
          }}
        >
          <Play size={12} />
          {t("pipelines.runFor", { branch })}
        </button>
      ) : null}
      {list?.error ? (
        <p role="alert" className="select-text px-7 pb-2 text-xs text-danger">
          {errorText(list.error)}
        </p>
      ) : null}
      <ul>
        {items.map((pipeline) => {
          const at = seconds(pipeline.createdAt);
          return (
            <li key={pipeline.id}>
              <button
                type="button"
                className={`flex w-full items-center gap-2 py-1 pl-7 pr-2 text-left text-xs ${shown === pipeline.id ? "bg-selection" : "hover:bg-raised"}`}
                onClick={() => {
                  show(path, pipeline.id);
                }}
              >
                <CiStatusIcon status={pipeline.status} size={13} />
                <span className="shrink-0 text-muted">
                  #{pipeline.number ?? pipeline.id}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
                  {pipeline.ref}
                </span>
                {at !== null ? (
                  <span
                    className="shrink-0 text-muted"
                    title={formatDateTime(at, i18n.language)}
                  >
                    {formatRelative(at, now, i18n.language)}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
      {list?.loading ? (
        <p className="flex items-center gap-1.5 px-7 py-1 text-xs text-muted">
          <Loader2 size={12} className="animate-spin" />
          {t("common.loading")}
        </p>
      ) : list && items.length === 0 && !list.error ? (
        <p className="px-7 pb-2 text-xs text-muted">{t("pipelines.none")}</p>
      ) : null}
      {list?.next && !list.loading ? (
        <button
          type="button"
          className="px-7 py-1 text-xs text-accent hover:underline"
          onClick={() => {
            void more(path);
          }}
        >
          {t("pipelines.more")}
        </button>
      ) : null}
    </div>
  );
}
