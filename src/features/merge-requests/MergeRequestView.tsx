/**
 * A merge request in the centre of the tab (GL-MR-4, GL-MR-5): its state,
 * branches, author, pipeline, approvals and description; its commits; its
 * changed files, with the diff read from the local repository once the
 * compared commits are here (a fetch brings them).
 */
import {
  ArrowRight,
  CircleCheck,
  CircleDashed,
  CircleX,
  ExternalLink,
  GitBranch,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  mergeRequestActions,
  useMrDialogs,
  withDraft,
} from "../../app/mergeRequestActions";
import { syncActions } from "../../app/syncActions";
import type { MergeRequestView as MrView } from "../../types/generated/MergeRequestView";
import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { CopyLinkButton } from "../hosting/CopyLinkButton";
import {
  ChangeIcon,
  type ChangeMark,
  ChangeSummary,
} from "../../components/files/ChangeIcon";
import { FileIcon } from "../../components/files/FileIcon";
import { FileList, FileViewToggle } from "../../components/files/FileList";
import { SplitHandle } from "../../components/ui/SplitHandle";
import { ipc } from "../../services/ipc";
import { useHosting } from "../../stores/hosting";
import { useGraph } from "../../stores/graph";
import { detailKey, useMergeRequests } from "../../stores/mergeRequests";
import { useRepoState } from "../../stores/repoState";
import { usePipelines } from "../../stores/pipelines";
import { useSettings } from "../../stores/settings";
import { DEFAULT_SETTINGS, PANEL_LIMITS } from "../../stores/settingsModel";
import { useTabs } from "../../stores/tabs";
import type { DiffTarget } from "../../stores/diff";
import type { MrFile } from "../../types/generated/MrFile";
import type { User } from "../../types/generated/User";
import type { PipelineInfo } from "../../types/generated/PipelineInfo";
import { treeOrder } from "../../utils/fileTree";
import { onRowListKeyDown } from "../../utils/listKeys";
import { splitPath } from "../../utils/paths";
import { formatDateTime, formatRelative } from "../../utils/time";
import { DiffView } from "../diff/DiffView";
import { HostingAvatar } from "../hosting/HostingAvatar";
import { MrStateIcon } from "./MergeRequestList";
import { errorText } from "../../i18n/errorText";
import { useLinkedProvider } from "../../stores/hosting";
import { capabilities, requestRef } from "../hosting/providers";
import { useHostingT } from "../hosting/useHostingT";

type Section = "overview" | "commits" | "changes";

function fileMark(file: MrFile): ChangeMark {
  if (file.newFile) return "added";
  if (file.deletedFile) return "deleted";
  if (file.renamedFile) return "renamed";
  return "modified";
}

function seconds(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

function People({
  account,
  label,
  people,
}: {
  account: number;
  label: string;
  people: User[];
}) {
  if (people.length === 0) return null;
  return (
    <div className="flex items-start gap-3">
      <span className="w-28 shrink-0 text-muted">{label}</span>
      <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
        {people.map((person) => (
          <span key={person.id} className="inline-flex items-center gap-1.5">
            <HostingAvatar
              account={account}
              url={person.avatarUrl}
              seed={person.username}
              size={16}
              rounded="rounded-full"
            />
            {person.name}
          </span>
        ))}
      </span>
    </div>
  );
}

function PipelineMark({
  path,
  pipeline,
}: {
  path: string;
  pipeline: PipelineInfo;
}) {
  const t = useHostingT(path);
  const ok = pipeline.status === "success";
  const failed = pipeline.status === "failed" || pipeline.status === "canceled";
  const Icon = ok ? CircleCheck : failed ? CircleX : CircleDashed;
  const color = ok ? "text-success" : failed ? "text-danger" : "text-warning";
  return (
    <button
      type="button"
      className={`inline-flex items-center gap-1.5 hover:underline ${color}`}
      onClick={() => {
        // Shown in the application, with its jobs and logs (GL-CI-1..3).
        usePipelines.getState().show(path, pipeline.id);
      }}
    >
      <Icon size={14} />
      {t(`mergeRequests.pipeline.${pipeline.status}`, {
        defaultValue: pipeline.status,
      })}
    </button>
  );
}

function Branch({ name }: { name: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1 rounded bg-raised px-1.5 font-mono text-[11px]">
      <GitBranch size={11} className="shrink-0 text-muted" />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Statuses GitLab is still working out; asked again a little later. */
const PENDING_STATUSES = ["checking", "unchecked", "preparing", "approvals_syncing"];

/**
 * Whether the merge request has conflicts. `detailed_merge_status` wins when
 * there is one: GitLab keeps `has_conflicts` from an earlier check until it
 * checks again (`cannot_be_merged_recheck`), so a resolved conflict would
 * still be reported.
 */
export function hasMergeConflicts(mr: MrView["details"]): boolean {
  const status = mr.detailedMergeStatus;
  return status ? status === "conflict" : mr.hasConflicts;
}

/**
 * Why GitLab does not let the merge request be merged yet, from its
 * `detailed_merge_status` (GitLab 15.6+); `null` when it can be.
 */
export function mergeBlock(view: MrView): string | null {
  const mr = view.details;
  if (mr.state !== "opened") return "notOpen";
  if (mr.user && !mr.user.canMerge) return "notAllowed";
  if (mr.draft) return "draft";
  if (hasMergeConflicts(mr)) return "conflict";
  const status = mr.detailedMergeStatus;
  if (!status || status === "mergeable") return null;
  if (status === "preparing" || status === "approvals_syncing")
    return "checking";
  const known = [
    "ci_must_pass",
    "ci_still_running",
    "discussions_not_resolved",
    "not_approved",
    "need_rebase",
    "checking",
    "unchecked",
    "blocked_status",
    "requested_changes",
  ];
  return known.includes(status) ? status : "other";
}

/**
 * Edit, approve, merge, close or reopen (GL-MR-2, 6, 7, 8). Actions the user
 * may not take are disabled, with the reason next to them (GL-API-11).
 */
function MrActions({ path, view }: { path: string; view: MrView }) {
  const t = useHostingT(path);
  const caps = capabilities(useLinkedProvider(path) ?? "gitlab");
  const [busy, setBusy] = useState(false);
  const mr = view.details;
  const open = useMrDialogs.getState().open;
  const opened = mr.state === "opened";
  const approvals = view.approvals;
  const hasApproved = approvals?.userHasApproved ?? false;
  const canApprove = approvals?.userCanApprove ?? true;
  const block = mergeBlock(view);
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    void work().finally(() => {
      setBusy(false);
    });
  };
  const reasons: string[] = [];
  if (opened && block)
    reasons.push(
      t(`mergeRequests.blocked.${block}`, {
        status: mr.detailedMergeStatus ?? "",
      }),
    );
  if (opened && approvals && !hasApproved && !canApprove)
    reasons.push(t("mergeRequests.cannotApprove"));
  if (opened && hasApproved && !caps.unapprove)
    reasons.push(t("mergeRequests.youApproved"));
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-subtle px-3 py-1.5">
      <Button
        className="border border-subtle"
        disabled={busy}
        onClick={() => {
          open(path, { kind: "edit", iid: mr.iid });
        }}
      >
        {t("mergeRequests.edit")}
      </Button>
      {opened && approvals && (!hasApproved || caps.unapprove) ? (
        <Button
          className="border border-subtle"
          disabled={busy || (!hasApproved && !canApprove)}
          onClick={() => {
            run(() => mergeRequestActions.approve(path, mr.iid, !hasApproved));
          }}
        >
          {hasApproved
            ? t("mergeRequests.revokeApproval")
            : t("mergeRequests.approve")}
        </Button>
      ) : null}
      {opened ? (
        <Button
          variant="primary"
          disabled={busy || block !== null}
          onClick={() => {
            open(path, { kind: "merge", iid: mr.iid });
          }}
        >
          {t("mergeRequests.merge")}
        </Button>
      ) : null}
      {opened || (mr.state === "closed" && caps.reopen) ? (
        <Button
          variant={opened ? "danger" : "ghost"}
          className={opened ? "" : "border border-subtle"}
          disabled={busy}
          onClick={() => {
            run(() => mergeRequestActions.setOpen(path, mr.iid, !opened));
          }}
        >
          {opened ? t("mergeRequests.closeMr") : t("mergeRequests.reopen")}
        </Button>
      ) : null}
      {reasons.length > 0 ? (
        <span className="text-xs text-muted">{reasons.join(" · ")}</span>
      ) : null}
    </div>
  );
}

export function MergeRequestView({ path, iid }: { path: string; iid: number }) {
  const { i18n } = useTranslation();
  const t = useHostingT(path);
  const provider = useLinkedProvider(path);
  const link = useHosting((state) => state.repos[path]?.link ?? null);
  const detail = useMergeRequests(
    (state) => state.details[detailKey(path, iid)],
  );
  const { hide, loadDetail, checkLocal } = useMergeRequests.getState();
  const [section, setSection] = useState<Section>("overview");
  // Relative dates are counted from when the view opened.
  const [now] = useState(() => Math.floor(Date.now() / 1000));
  const [file, setFile] = useState<string | null>(null);
  // Fetches and other changes of the repository may bring the commits.
  const refsFingerprint = useRepoState(
    (state) => state.repos[path]?.snapshot?.refsFingerprint,
  );
  const local = detail?.local;
  useEffect(() => {
    if (local === false) void checkLocal(path, iid);
    // Only when the refs change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refsFingerprint]);

  const view = detail?.view;
  const mr = view?.details;
  // GitLab checks whether it can be merged in the background, and only once
  // it is asked: ask again until it has an answer (a few times at most).
  const pendingStatus =
    mr?.state === "opened" &&
    PENDING_STATUSES.includes(mr.detailedMergeStatus ?? "");
  const [rechecks, setRechecks] = useState(0);
  useEffect(() => {
    if (!pendingStatus || rechecks >= 10) return;
    const timer = setTimeout(
      () => {
        setRechecks((n) => n + 1);
        void loadDetail(path, iid);
      },
      Math.min(2000 * (rechecks + 1), 10_000),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [pendingStatus, rechecks, loadDetail, path, iid]);
  // As GitLab: the merge result against the target branch ("HEAD") when
  // GitLab has one, else everything since the merge base ("base").
  const [compare, setCompare] = useState<"head" | "base">("head");
  const head = detail?.head ?? null;
  const headTree = detail?.headTree ?? null;
  const byHead = compare === "head" && head !== null;
  const changed = byHead ? head.files : detail?.files;
  const fileView = useSettings((state) => state.fileListView);
  const filesWidth = useSettings((state) => state.requestFilesWidth);
  const { preview, update } = useSettings.getState();
  // In the order they are shown, so that the first one is the one opened.
  const files = useMemo(() => {
    const entries = changed?.map((f) => ({ ...f, path: f.newPath }));
    return entries && fileView === "tree" ? treeOrder(entries) : entries;
  }, [changed, fileView]);
  const chosen =
    (file !== null && files?.some((f) => f.newPath === file) ? file : null) ??
    files?.[0]?.newPath ??
    null;
  // The diffs can be read here: the commits (and for "HEAD" the local merge
  // result) are in the repository.
  const ready = byHead ? local === true && headTree !== null : local === true;

  const diffTarget: DiffTarget | null = useMemo(() => {
    const refs = mr?.diffRefs;
    const entry = files?.find((f) => f.newPath === chosen);
    if (!refs || !entry || !ready) return null;
    return {
      file: entry.newPath,
      source: {
        kind: "versions",
        from: byHead ? head.targetSha : refs.baseSha,
        to: byHead && headTree ? headTree : refs.headSha,
        fromPath: entry.oldPath,
      },
      siblings: [],
      ...(byHead && headTree
        ? { mergeParents: [head.targetSha, refs.headSha] }
        : {}),
    };
  }, [mr?.diffRefs, files, chosen, ready, byHead, head, headTree]);

  if (!link) return null;
  const account = link.accountId;
  const when = (iso: string | null | undefined) => {
    const s = seconds(iso);
    return s === null ? "" : formatRelative(s, now, i18n.language);
  };
  const whenTitle = (iso: string | null | undefined) => {
    const s = seconds(iso);
    return s === null ? undefined : formatDateTime(s, i18n.language);
  };

  const tabs: { id: Section; label: string; count?: number }[] = [
    { id: "overview", label: t("mergeRequests.overview") },
    {
      id: "commits",
      label: t("mergeRequests.commits"),
      count: detail?.commits?.length,
    },
    { id: "changes", label: t("mergeRequests.changes"), count: files?.length },
  ];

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
          label={t("mergeRequests.close")}
          onClick={() => {
            hide(path);
          }}
        >
          <X size={15} />
        </IconButton>
        {mr ? <MrStateIcon mr={mr} size={15} /> : null}
        <span className="min-w-0 flex-1 truncate font-semibold">
          {mr ? (
            <>
              {mr.draft ? (
                <span className="mr-1.5 font-normal text-muted">
                  {t("mergeRequests.draft")}
                </span>
              ) : null}
              {mr.draft ? withDraft(mr.title, false) : mr.title}
              <span className="ml-2 font-normal text-muted">
                {requestRef(provider, iid)}
              </span>
            </>
          ) : (
            `!${String(iid)}`
          )}
        </span>
        <IconButton
          label={t("mergeRequests.refresh")}
          onClick={() => {
            void loadDetail(path, iid);
          }}
        >
          <RefreshCw size={14} />
        </IconButton>
        {mr ? (
          <>
            <CopyLinkButton url={mr.webUrl} />
            <Button
              onClick={() => {
                void ipc.openUrl(mr.webUrl);
              }}
            >
              <ExternalLink size={13} />
              {t("mergeRequests.openOnProvider")}
            </Button>
          </>
        ) : null}
      </div>
      {detail?.error ? (
        <p role="alert" className="select-text p-6 text-danger">
          {errorText(detail.error)}
        </p>
      ) : !mr ? (
        <p className="flex items-center gap-2 p-6 text-muted">
          <Loader2 size={14} className="animate-spin" />
          {t("common.loading")}
        </p>
      ) : (
        <>
          <MrActions path={path} view={view} />
          {/* Source and target branches, author (GL-MR-4). */}
          <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-subtle px-3 py-2 text-xs">
            <HostingAvatar
              account={account}
              url={mr.author.avatarUrl}
              seed={mr.author.username}
              size={18}
              rounded="rounded-full"
            />
            <span className="font-medium">{mr.author.name}</span>
            <span className="text-muted">
              {t("mergeRequests.wantsToMerge")}
            </span>
            <Branch name={mr.sourceBranch} />
            <ArrowRight size={12} className="text-muted" />
            <Branch name={mr.targetBranch} />
            <span className="text-muted" title={whenTitle(mr.createdAt)}>
              · {t("mergeRequests.opened", { when: when(mr.createdAt) })}
            </span>
          </div>
          <div
            role="tablist"
            className="flex shrink-0 gap-1 border-b border-subtle px-2"
          >
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={section === tab.id}
                className={`-mb-px flex h-8 items-center gap-1.5 border-b-2 px-2 text-xs ${section === tab.id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg"}`}
                onClick={() => {
                  setSection(tab.id);
                }}
              >
                {tab.label}
                {tab.count !== undefined ? (
                  <span className="rounded bg-raised px-1.5 text-[11px]">
                    {tab.count}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
          {section === "overview" ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-3 text-xs">
              <div className="flex max-w-3xl flex-col gap-2">
                <div className="flex items-start gap-3">
                  <span className="w-28 shrink-0 text-muted">
                    {t("mergeRequests.status")}
                  </span>
                  <span>
                    {t(`mergeRequests.stateNames.${mr.state}`, {
                      defaultValue: mr.state,
                    })}
                    {mr.state === "merged" && mr.mergedBy
                      ? ` · ${t("mergeRequests.mergedBy", { name: mr.mergedBy.name, when: when(mr.mergedAt) })}`
                      : ""}
                    {hasMergeConflicts(mr) ? (
                      <span className="ml-2 text-danger">
                        {t("mergeRequests.hasConflicts")}
                      </span>
                    ) : null}
                  </span>
                </div>
                {mr.headPipeline ? (
                  <div className="flex items-start gap-3">
                    <span className="w-28 shrink-0 text-muted">
                      {t("mergeRequests.pipelineLabel")}
                    </span>
                    <PipelineMark path={path} pipeline={mr.headPipeline} />
                  </div>
                ) : null}
                {view.approvals ? (
                  <div className="flex items-start gap-3">
                    <span className="w-28 shrink-0 text-muted">
                      {t("mergeRequests.approvals")}
                    </span>
                    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                      <span
                        className={
                          view.approvals.approved ? "text-success" : undefined
                        }
                      >
                        {view.approvals.approvalsRequired > 0 &&
                        view.approvals.approvalsLeft > 0
                          ? t("mergeRequests.approvalsLeft", {
                              count: view.approvals.approvalsLeft,
                              required: view.approvals.approvalsRequired,
                            })
                          : view.approvals.approvedBy.length > 0 ||
                              view.approvals.approved
                            ? t("mergeRequests.approved")
                            : t("mergeRequests.notApproved")}
                      </span>
                      {view.approvals.approvedBy.map((person) => (
                        <span
                          key={person.id}
                          className="inline-flex items-center gap-1.5"
                        >
                          <HostingAvatar
                            account={account}
                            url={person.avatarUrl}
                            seed={person.username}
                            size={16}
                            rounded="rounded-full"
                          />
                          {person.name}
                        </span>
                      ))}
                    </span>
                  </div>
                ) : null}
                <People
                  account={account}
                  label={t("mergeRequests.assignees")}
                  people={mr.assignees}
                />
                <People
                  account={account}
                  label={t("mergeRequests.reviewers")}
                  people={mr.reviewers}
                />
                {mr.labels.length > 0 ? (
                  <div className="flex items-start gap-3">
                    <span className="w-28 shrink-0 text-muted">
                      {t("mergeRequests.labels")}
                    </span>
                    <span className="flex flex-wrap gap-1">
                      {mr.labels.map((label) => (
                        <span
                          key={label}
                          className="rounded-full border border-subtle px-2"
                        >
                          {label}
                        </span>
                      ))}
                    </span>
                  </div>
                ) : null}
                <div className="flex items-start gap-3">
                  <span className="w-28 shrink-0 text-muted">
                    {t("mergeRequests.updated")}
                  </span>
                  <span title={whenTitle(mr.updatedAt)}>
                    {when(mr.updatedAt)}
                  </span>
                </div>
                <div className="mt-2 border-t border-subtle pt-3">
                  {mr.description?.trim() ? (
                    <p className="select-text whitespace-pre-wrap break-words text-[13px] leading-relaxed text-fg">
                      {mr.description}
                    </p>
                  ) : (
                    <p className="text-muted">
                      {t("mergeRequests.noDescription")}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : section === "commits" ? (
            <ul className="min-h-0 flex-1 overflow-y-auto py-1 text-xs">
              {(detail?.commits ?? []).map((commit) => (
                <li key={commit.id}>
                  <button
                    type="button"
                    className="flex h-7 w-full items-center gap-3 px-3 text-left hover:bg-raised"
                    title={t("mergeRequests.showInGraph")}
                    onClick={() => {
                      void useGraph
                        .getState()
                        .revealCommit(path, commit.id)
                        .then((found) => {
                          if (!found) return;
                          const tab = useTabs
                            .getState()
                            .tabs.find((x) => x.path === path);
                          if (tab)
                            useTabs.getState().setCentre(tab.id, "graph");
                        });
                    }}
                  >
                    <span className="shrink-0 font-mono text-muted">
                      {commit.shortId}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {commit.title}
                    </span>
                    <span className="shrink-0 text-muted">
                      {commit.authorName}
                    </span>
                    <span
                      className="w-28 shrink-0 text-right text-muted"
                      title={whenTitle(commit.authoredDate)}
                    >
                      {when(commit.authoredDate)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex min-h-0 flex-1">
              <div
                className="flex min-w-0 shrink-0 flex-col"
                style={{ width: filesWidth, maxWidth: "70%" }}
              >
                <div className="flex h-8 shrink-0 items-center gap-2 border-b border-subtle px-3 text-xs text-muted">
                  <span className="min-w-0 flex-1 truncate">
                    {t("details.files", { count: files?.length ?? 0 })}
                  </span>
                  <FileViewToggle />
                </div>
              {head ? (
                <div className="flex shrink-0 flex-wrap items-center gap-1.5 whitespace-nowrap border-b border-subtle px-3 py-1.5 text-xs text-muted">
                  <span>{t("mergeRequests.compareWith")}</span>
                  {(["head", "base"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      title={t(`mergeRequests.compare.${mode}Hint`)}
                      className={`rounded px-1.5 py-0.5 font-mono ${compare === mode ? "bg-selection text-primary" : "hover:bg-raised"}`}
                      onClick={() => {
                        setCompare(mode);
                      }}
                    >
                      {mr.targetBranch} ({mode === "head" ? "HEAD" : "base"})
                    </button>
                  ))}
                </div>
              ) : null}
                <ul
                  className="min-h-0 flex-1 overflow-y-auto py-1 outline-none"
                  tabIndex={0}
                  aria-label={t("files.list")}
                  onKeyDown={onRowListKeyDown}
                >
                  <FileList
                    items={files ?? []}
                    view={fileView}
                    folderSummary={(entries) => (
                      <ChangeSummary marks={entries.map(fileMark)} />
                    )}
                    renderFile={(entry, indent) => {
                      const [directory, name] = splitPath(entry.path);
                      return (
                        <li
                          key={`${entry.oldPath}\n${entry.path}`}
                          style={{ paddingLeft: indent }}
                          data-row="file"
                          tabIndex={-1}
                          className={`flex h-6 cursor-pointer items-center gap-2 pr-3 text-xs outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent ${chosen === entry.path ? "bg-selection" : "hover:bg-raised"}`}
                          title={
                            entry.renamedFile
                              ? `${entry.oldPath} → ${entry.path}`
                              : entry.path
                          }
                          onClick={() => {
                            setFile(entry.path);
                          }}
                        >
                          <ChangeIcon mark={fileMark(entry)} />
                          <FileIcon path={entry.path} />
                          <span className="min-w-0 truncate">
                            {name}
                            {directory && fileView !== "tree" ? (
                              <span className="ml-1.5 text-muted">
                                {directory}
                              </span>
                            ) : null}
                          </span>
                        </li>
                      );
                    }}
                  />
                </ul>
              </div>
              <SplitHandle
                side="left"
                label={t("files.resize")}
                width={filesWidth}
                limits={PANEL_LIMITS.requestFiles}
                defaultWidth={DEFAULT_SETTINGS.requestFilesWidth}
                onPreview={(width) => {
                  preview({ requestFilesWidth: width });
                }}
                onCommit={(width) => {
                  update({ requestFilesWidth: width });
                }}
              />
              <div className="flex min-w-0 flex-1 flex-col">
                {diffTarget ? (
                  <DiffView
                    key={`${diffTarget.file}:${diffTarget.source.kind === "versions" ? `${diffTarget.source.from ?? ""}:${diffTarget.source.to ?? ""}` : ""}`}
                    path={path}
                    target={diffTarget}
                    embedded
                  />
                ) : local !== null && !ready ? (
                  <div className="flex flex-col items-start gap-3 p-6 text-xs text-muted">
                    <p>{t("mergeRequests.notFetched")}</p>
                    <Button
                      variant="primary"
                      onClick={() => {
                        void syncActions.fetch(path);
                      }}
                    >
                      {t("mergeRequests.fetch")}
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
