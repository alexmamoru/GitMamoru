/**
 * A pipeline in the centre of the tab (GL-CI-1..3, 5): its status, branch,
 * commit, who started it and how long it took; its jobs by stage, each with
 * Retry, Cancel or Play; the log of the chosen job. While the pipeline runs
 * it is read again every few seconds.
 */
import {
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  RotateCw,
  Square,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { pipelineActions } from "../../app/pipelineActions";
import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { CopyLinkButton } from "../hosting/CopyLinkButton";
import { ipc } from "../../services/ipc";
import { useHosting } from "../../stores/hosting";
import { ACTIVE, pipelineKey, usePipelines } from "../../stores/pipelines";
import type { Job } from "../../types/generated/Job";
import { shortOid } from "../../utils/git";
import { formatDateTime, formatRelative } from "../../utils/time";
import { HostingAvatar } from "../hosting/HostingAvatar";
import { CiStatusIcon } from "./CiStatus";
import { errorText } from "../../i18n/errorText";
import { useHostingT } from "../hosting/useHostingT";
import { capabilities } from "../hosting/providers";
import { useLinkedProvider } from "../../stores/hosting";

/** How often a running pipeline, and a running job's log, are read again. */
const POLL_MS = 5000;

function seconds(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

/** "1 m 15 s", "42 s". */
function duration(value: number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const total = Math.round(value);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return minutes > 0
    ? `${String(minutes)} m ${String(rest)} s`
    : `${String(rest)} s`;
}

export function PipelineView({ path, id }: { path: string; id: string }) {
  const { i18n } = useTranslation();
  const t = useHostingT(path);
  const caps = capabilities(useLinkedProvider(path) ?? "gitlab");
  const link = useHosting((state) => state.repos[path]?.link ?? null);
  const detail = usePipelines((state) => state.details[pipelineKey(path, id)]);
  const chosenJob = usePipelines((state) => state.job[path]);
  const log = usePipelines((state) =>
    chosenJob === undefined
      ? undefined
      : state.logs[pipelineKey(path, chosenJob)],
  );
  const { hide, loadDetail, showLog, loadLog } = usePipelines.getState();
  const [now] = useState(() => Math.floor(Date.now() / 1000));
  const [busy, setBusy] = useState(false);
  const logRef = useRef<HTMLPreElement>(null);

  const view = detail?.view;
  const pipeline = view?.pipeline;
  const job = view?.jobs.find((j) => j.id === chosenJob);
  const pipelineActive = pipeline ? ACTIVE.has(pipeline.status) : false;
  const jobActive = job ? ACTIVE.has(job.status) : false;

  // A running pipeline (and the log of a running job) is read again.
  useEffect(() => {
    if (!pipelineActive) return;
    const timer = setInterval(() => {
      void loadDetail(path, id);
      if (jobActive && chosenJob !== undefined) void loadLog(path, chosenJob);
    }, POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [pipelineActive, jobActive, chosenJob, path, id, loadDetail, loadLog]);

  // A log opens at its end, where a failure shows.
  const logText = log?.text;
  useEffect(() => {
    const element = logRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [logText]);

  const stages = useMemo(() => {
    const byStage = new Map<string, Job[]>();
    for (const item of view?.jobs ?? []) {
      const list = byStage.get(item.stage);
      if (list) list.push(item);
      else byStage.set(item.stage, [item]);
    }
    return [...byStage.entries()];
  }, [view?.jobs]);

  if (!link) return null;
  const at = seconds(pipeline?.createdAt);
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    void work().finally(() => {
      setBusy(false);
    });
  };

  return (
    <div
      className="flex h-full flex-col"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) hide(path);
      }}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-subtle bg-surface px-2 py-1.5">
        <IconButton
          label={t("pipelines.close")}
          onClick={() => {
            hide(path);
          }}
        >
          <X size={15} />
        </IconButton>
        {pipeline ? <CiStatusIcon status={pipeline.status} size={15} /> : null}
        <span className="min-w-0 flex-1 truncate font-semibold">
          {t("pipelines.title", { id: pipeline?.number ?? id })}
          {pipeline ? (
            <span className="ml-2 font-normal text-muted">
              {t(`pipelines.status.${pipeline.status}`, {
                defaultValue: pipeline.status,
              })}
            </span>
          ) : null}
        </span>
        <IconButton
          label={t("pipelines.refresh")}
          onClick={() => {
            void loadDetail(path, id);
          }}
        >
          <RefreshCw size={14} />
        </IconButton>
        {pipeline ? (
          <>
            <CopyLinkButton url={pipeline.webUrl} />
            <Button
              onClick={() => {
                void ipc.openUrl(pipeline.webUrl);
              }}
            >
              <ExternalLink size={13} />
              {t("pipelines.openOnProvider")}
            </Button>
          </>
        ) : null}
      </div>
      {detail?.error && !view ? (
        <p role="alert" className="select-text p-6 text-danger">
          {errorText(detail.error)}
        </p>
      ) : !pipeline ? (
        <p className="flex items-center gap-2 p-6 text-muted">
          <Loader2 size={14} className="animate-spin" />
          {t("common.loading")}
        </p>
      ) : (
        <>
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-subtle px-3 py-2 text-xs">
            <span className="rounded bg-raised px-1.5 font-mono text-[11px]">
              {pipeline.ref}
            </span>
            <span className="font-mono text-muted">
              {shortOid(pipeline.sha)}
            </span>
            {pipeline.user ? (
              <span className="inline-flex items-center gap-1.5">
                <HostingAvatar
                  account={link.accountId}
                  url={pipeline.user.avatarUrl}
                  seed={pipeline.user.username}
                  size={16}
                  rounded="rounded-full"
                />
                {pipeline.user.name}
              </span>
            ) : null}
            {at !== null ? (
              <span
                className="text-muted"
                title={formatDateTime(at, i18n.language)}
              >
                {formatRelative(at, now, i18n.language)}
              </span>
            ) : null}
            {pipeline.duration ? (
              <span className="text-muted">
                {t("pipelines.took", { time: duration(pipeline.duration) })}
              </span>
            ) : null}
            <span className="flex-1" />
            {pipelineActive ? (
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => {
                  run(() => pipelineActions.pipeline(path, id, "cancel"));
                }}
              >
                {t("pipelines.cancel")}
              </Button>
            ) : caps.retryRun ? (
              <Button
                className="border border-subtle"
                disabled={busy}
                onClick={() => {
                  run(() => pipelineActions.pipeline(path, id, "retry"));
                }}
              >
                {t("pipelines.retry")}
              </Button>
            ) : null}
          </div>
          <div className="flex min-h-0 flex-1">
            <div className="w-[34%] min-w-64 max-w-md shrink-0 overflow-y-auto border-r border-subtle py-1 text-xs">
              {stages.map(([stage, jobs]) => (
                <section key={stage}>
                  <h3 className="flex h-7 items-center px-3 font-semibold uppercase tracking-wide text-muted">
                    {stage}
                  </h3>
                  <ul>
                    {jobs.map((item) => {
                      const active = ACTIVE.has(item.status);
                      const action =
                        item.status === "manual"
                          ? "play"
                          : active
                            ? "cancel"
                            : "retry";
                      return (
                        <li key={item.id}>
                          <div
                            className={`group flex h-7 items-center gap-2 px-3 ${chosenJob === item.id ? "bg-selection" : "hover:bg-raised"}`}
                          >
                            <button
                              type="button"
                              className="flex min-w-0 flex-1 items-center gap-2 text-left"
                              onClick={() => {
                                showLog(path, item.id);
                              }}
                            >
                              <CiStatusIcon
                                status={item.status}
                                allowFailure={item.allowFailure}
                                size={13}
                              />
                              <span className="min-w-0 flex-1 truncate">
                                {item.name}
                              </span>
                              <span className="shrink-0 text-muted">
                                {duration(item.duration)}
                              </span>
                            </button>
                            {(action === "play" && !caps.playJob) ||
                            (action === "cancel" && !caps.cancelJob) ||
                            (action === "retry" && !caps.retryJob) ? null : (
                            <IconButton
                              label={t(`pipelines.jobAction.${action}`, {
                                name: item.name,
                              })}
                              className="size-5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                              disabled={busy}
                              onClick={() => {
                                run(() =>
                                  pipelineActions.job(
                                    path,
                                    id,
                                    item.id,
                                    action,
                                  ),
                                );
                              }}
                            >
                              {action === "play" ? (
                                <Play size={12} />
                              ) : action === "cancel" ? (
                                <Square size={11} />
                              ) : (
                                <RotateCw size={12} />
                              )}
                            </IconButton>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
              {stages.length === 0 ? (
                <p className="px-3 py-2 text-muted">{t("pipelines.noJobs")}</p>
              ) : null}
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
              {job ? (
                <>
                  <div className="flex h-8 shrink-0 items-center gap-2 border-b border-subtle px-3 text-xs">
                    <CiStatusIcon
                      status={job.status}
                      allowFailure={job.allowFailure}
                      size={13}
                    />
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {job.name}
                    </span>
                    {log?.loading ? (
                      <Loader2 size={12} className="animate-spin text-muted" />
                    ) : null}
                    <IconButton
                      label={t("pipelines.refreshLog")}
                      className="size-6"
                      onClick={() => {
                        void loadLog(path, job.id);
                      }}
                    >
                      <RefreshCw size={12} />
                    </IconButton>
                    <IconButton
                      label={t("pipelines.openJob")}
                      className="size-6"
                      onClick={() => {
                        void ipc.openUrl(job.webUrl);
                      }}
                    >
                      <ExternalLink size={12} />
                    </IconButton>
                  </div>
                  {log?.error && log.text === null ? (
                    <p
                      role="alert"
                      className="select-text p-4 text-xs text-danger"
                    >
                      {errorText(log.error)}
                    </p>
                  ) : (
                    <pre
                      ref={logRef}
                      className="min-h-0 flex-1 select-text overflow-auto whitespace-pre bg-canvas p-3 font-mono text-[11px] leading-[1.45] text-fg"
                    >
                      {log?.text ?? ""}
                      {log?.text === "" ? t("pipelines.emptyLog") : null}
                    </pre>
                  )}
                </>
              ) : (
                <p className="p-6 text-xs text-muted">
                  {t("pipelines.chooseJob")}
                </p>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
