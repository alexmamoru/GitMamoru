/**
 * The only module that talks to the Rust backend (ARCH-P4). Every command and
 * event is wrapped here with its types, and every failure is normalised to an
 * `AppError`.
 */
import { invoke } from "@tauri-apps/api/core";
import { type UnlistenFn, listen } from "@tauri-apps/api/event";

import type { BranchTrace } from "../types/generated/BranchTrace";
import type { IgnoreRule } from "../types/generated/IgnoreRule";
import type { StashEntry } from "../types/generated/StashEntry";
import type { TagDetails } from "../types/generated/TagDetails";
import type { ConflictVersions } from "../types/generated/ConflictVersions";
import type { FileContent } from "../types/generated/FileContent";
import type { Worktree } from "../types/generated/Worktree";
import type { WorktreeBranch } from "../types/generated/WorktreeBranch";
import type { Blame } from "../types/generated/Blame";
import type { FileCommit } from "../types/generated/FileCommit";
import type { Comparison } from "../types/generated/Comparison";
import type { RepoGroup } from "../types/generated/RepoGroup";
import type { LineEnding } from "../types/generated/LineEnding";
import type { NotEditable } from "../types/generated/NotEditable";
import type { TextFile } from "../types/generated/TextFile";
import type { RewordImpact } from "../types/generated/RewordImpact";
import type { Account } from "../types/generated/Account";
import type { AccountStatus } from "../types/generated/AccountStatus";
import type { Group } from "../types/generated/Group";
import type { Paged } from "../types/generated/Paged";
import type { Project } from "../types/generated/Project";
import type { RemoteCheckout } from "../types/generated/RemoteCheckout";
import type { Issue } from "../types/generated/Issue";
import type { IssueFields } from "../types/generated/IssueFields";
import type { IssueScope } from "../types/generated/IssueScope";
import type { IssueState } from "../types/generated/IssueState";
import type { Note } from "../types/generated/Note";
import type { CiAction } from "../types/generated/CiAction";
import type { Pipeline } from "../types/generated/Pipeline";
import type { PipelineView } from "../types/generated/PipelineView";
import type { NewRelease } from "../types/generated/NewRelease";
import type { Release } from "../types/generated/Release";
import type { MergeRequest } from "../types/generated/MergeRequest";
import type { MergeRequestView } from "../types/generated/MergeRequestView";
import type { MrCommit } from "../types/generated/MrCommit";
import type { Browser } from "../types/generated/Browser";
import type { WriteRequest } from "../types/generated/WriteRequest";
import type { Written } from "../types/generated/Written";
import type { HeadChanges } from "../types/generated/HeadChanges";
import type { MrFile } from "../types/generated/MrFile";
import type { MrFields } from "../types/generated/MrFields";
import type { User } from "../types/generated/User";
import type { MergeOptions } from "../types/generated/MergeOptions";
import type { ProjectLabel } from "../types/generated/ProjectLabel";
import type { MrScope } from "../types/generated/MrScope";
import type { MrState } from "../types/generated/MrState";
import type { ProjectDetails } from "../types/generated/ProjectDetails";
import type { RepoHosting } from "../types/generated/RepoHosting";
import type { PlanCommit } from "../types/generated/PlanCommit";
import type { RebaseStep } from "../types/generated/RebaseStep";
import type { RefState } from "../types/generated/RefState";
import type { UndoMode } from "../types/generated/UndoMode";
import type { UndoStep } from "../types/generated/UndoStep";
import type { ConflictCheck } from "../types/generated/ConflictCheck";
import type { MergeMode } from "../types/generated/MergeMode";
import type { ResetMode } from "../types/generated/ResetMode";
import type { Side } from "../types/generated/Side";
import type { Step } from "../types/generated/Step";
import type { TagRequest } from "../types/generated/TagRequest";
import type { StashRequest } from "../types/generated/StashRequest";
import type { AppError } from "../types/generated/AppError";
import type { AppInfo } from "../types/generated/AppInfo";
import type { CommitDetails } from "../types/generated/CommitDetails";
import type { CommitResult } from "../types/generated/CommitResult";
import type { ConfigEntry } from "../types/generated/ConfigEntry";
import type { DiffRequest } from "../types/generated/DiffRequest";
import type { FolderList } from "../types/generated/FolderList";
import type { ErrorCode } from "../types/generated/ErrorCode";
import type { FileDiff } from "../types/generated/FileDiff";
import type { FileVersion } from "../types/generated/FileVersion";
import type { GitInfo } from "../types/generated/GitInfo";
import type { GraphOpened } from "../types/generated/GraphOpened";
import type { Changes } from "../types/generated/Changes";
import type { Edge } from "../types/generated/Edge";
import type { GraphPage } from "../types/generated/GraphPage";
import type { GraphRow } from "../types/generated/GraphRow";
import type { GraphQuery } from "../types/generated/GraphQuery";
import type { HunkSelection } from "../types/generated/HunkSelection";
import type { Identity } from "../types/generated/Identity";
import type { ImageData } from "../types/generated/ImageData";
import type { AskpassRequest } from "../types/generated/AskpassRequest";
import type { PullMode } from "../types/generated/PullMode";
import type { PushRequest } from "../types/generated/PushRequest";
import type { Profile } from "../types/generated/Profile";
import type { ProfileFields } from "../types/generated/ProfileFields";
import type { ProfileList } from "../types/generated/ProfileList";
import type { OpenTab } from "../types/generated/OpenTab";
import type { OpenedRepository } from "../types/generated/OpenedRepository";
import type { Remote } from "../types/generated/Remote";
import type { ProviderKind } from "../types/generated/ProviderKind";
import type { RepoChanged } from "../types/generated/RepoChanged";
import type { RepositoryRecord } from "../types/generated/RepositoryRecord";
import type { RepositorySummary } from "../types/generated/RepositorySummary";
import type { RepositorySnapshot } from "../types/generated/RepositorySnapshot";
import type { TaskSnapshot } from "../types/generated/TaskSnapshot";
import type { UpdateInfo } from "../types/generated/UpdateInfo";
import type { UserLocales } from "../types/generated/UserLocales";
import type { WatchStatus } from "../types/generated/WatchStatus";

const ERROR_CODES: Record<ErrorCode, true> = {
  internal: true,
  invalid_input: true,
  io: true,
  database: true,
  git_not_found: true,
  git_unsupported: true,
  not_found: true,
  not_a_repository: true,
  unsafe_repository: true,
  inside_git_dir: true,
  already_exists: true,
  git_failed: true,
  cancelled: true,
  auth_failed: true,
  network: true,
  identity_missing: true,
  local_changes: true,
  not_merged: true,
  rejected: true,
  conflict: true,
  diverged: true,
  tag_differs: true,
  nothing_to_commit: true,
  pick_conflicts: true,
  unmerged: true,
  stale: true,
  in_other_worktree: true,
  worktree_dirty: true,
  forbidden: true,
  rate_limited: true,
  provider_failed: true,
  secrets_unavailable: true,
  no_token: true,
  token_refused: true,
  provider_not_found: true,
  provider_unreachable: true,
  unsupported: true,
  not_an_ssh_key: true,
  no_package: true,
  wrong_checksum: true,
  agent_failed: true,
};

function isAppError(value: unknown): value is AppError {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === "string" &&
    candidate.code in ERROR_CODES &&
    typeof candidate.message === "string"
  );
}

/** Converts anything thrown by `invoke` into an `AppError`. */
export function toAppError(thrown: unknown): AppError {
  if (isAppError(thrown)) return { ...thrown, detail: thrown.detail ?? null };
  const detail =
    thrown instanceof Error
      ? thrown.message
      : typeof thrown === "string"
        ? thrown
        : null;
  return {
    code: "internal",
    message: "Unexpected error while calling the backend.",
    detail,
  };
}

/** Reads made with an account, which belongs to the profile in use. */
const PROVIDER_READS =
  /^hosting_(accounts|account_status|repo|merge_requests?|mr_(commits|files|head_files)|issues?|issue_notes|pipelines?|job_log|releases?|project_(labels|users))$/;

let providerTurn = 0;

/**
 * Called when the profile changes: answers to provider reads made before never
 * arrive, so nothing of one profile's accounts shows up in another.
 */
export function dropProviderAnswers() {
  providerTurn += 1;
}

async function call<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const turn = providerTurn;
  const stale = () => turn !== providerTurn && PROVIDER_READS.test(command);
  const never = () => new Promise<T>(() => undefined);
  try {
    const answer = await invoke<T>(command, args);
    return stale() ? await never() : answer;
  } catch (thrown) {
    if (stale()) return never();
    // Rejections are plain `AppError` data, the same shape the backend sends.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw toAppError(thrown);
  }
}

async function run(
  command: string,
  args?: Record<string, unknown>,
): Promise<void> {
  await call<null>(command, args);
}

/** A page of the graph as it is sent: four numbers for each edge. */
type PageSent = Omit<GraphPage, "rows"> & {
  rows: (Omit<GraphRow, "edges"> & { edges: number[] | Edge[] })[];
};
const EDGE_KINDS = ["through", "in", "out"] as const;

const areEdges = (sent: number[] | Edge[]): sent is Edge[] =>
  typeof sent[0] === "object";

/**
 * Reads edges written by `compact` in `graph.rs`. The Orca plugin may run with
 * an installed application up to 1.3.25, which sends them as objects.
 */
export function edgesOf(sent: number[] | Edge[]): Edge[] {
  if (areEdges(sent)) return sent;
  const edges: Edge[] = [];
  for (let i = 0; i + 3 < sent.length; i += 4) {
    const [from = 0, to = 0, color = 0, kind = 0] = sent.slice(i, i + 4);
    edges.push({
      from,
      to,
      color,
      kind: EDGE_KINDS[kind % 4] ?? "through",
      dashed: kind >= 4,
    });
  }
  return edges;
}

let unstamped = 0;

/** Applications up to 1.3.25 send no stamp: each of their answers is new. */
export function stamped(snapshot: RepositorySnapshot): RepositorySnapshot {
  const changes = snapshot.changes as
    | (Omit<Changes, "stamp"> & { stamp?: string })
    | null;
  if (!changes || changes.stamp !== undefined) return snapshot;
  const stamp = `#${String(++unstamped)}`;
  return { ...snapshot, changes: { ...changes, stamp } };
}

export const ipc = {
  appInfo: () => call<AppInfo>("app_info"),
  /** The application menu of macOS, with its labels by item. */
  /** The theme of the title bar (macOS). */
  windowTheme: (dark: boolean) => run("window_theme", { dark }),
  windowZoom: (scale: number) => run("window_zoom", { scale }),
  menuSet: (labels: Record<string, string>) => run("menu_set", { labels }),
  /** All stored settings as `key -> JSON text`. */
  settingsLoad: () => call<Record<string, string>>("settings_load"),
  /** Stores `value`, which must be JSON text, under `key`. */
  settingsSet: (key: string, value: string) =>
    run("settings_set", { key, value }),
  localesLoadUser: () => call<UserLocales>("locales_load_user"),

  gitInfo: () => call<GitInfo>("git_info"),
  /** `null` uses `git` from PATH. */
  gitConfigure: (executable: string | null) =>
    call<GitInfo>("git_configure", { executable }),
  /** Identity in a repository, or the global one for `null`. */
  identityGet: (path: string | null) =>
    call<Identity>("identity_get", { path }),
  identitySet: (path: string | null, name: string, email: string) =>
    run("identity_set", { path, name, email }),

  profilesList: () => call<ProfileList>("profiles_list"),
  profileCreate: (fields: ProfileFields) =>
    call<Profile>("profile_create", { fields }),
  profileUpdate: (id: number, fields: ProfileFields) =>
    call<Profile>("profile_update", { id, fields }),
  /** Git commands, accounts and the dashboard follow from here on. */
  profileActivate: (id: number) => call<Profile>("profile_activate", { id }),
  profileDelete: (id: number) => run("profile_delete", { id }),
  profileMoveRepository: (repository: number, to: number) =>
    run("profile_move_repository", { repository, to }),
  pickSshKey: (title: string) =>
    call<string | null>("pick_ssh_key", { title }),

  reposList: () => call<RepositoryRecord[]>("repos_list"),
  reposSetFavorite: (id: number, favorite: boolean) =>
    run("repos_set_favorite", { id, favorite }),
  reposSetGroup: (id: number, group: number | null) =>
    run("repos_set_group", { id, group }),
  repoGroupsList: () => call<RepoGroup[]>("repo_groups_list"),
  repoGroupCreate: (name: string) =>
    call<RepoGroup>("repo_group_create", { name }),
  repoGroupRename: (id: number, name: string) =>
    run("repo_group_rename", { id, name }),
  repoGroupDelete: (id: number) => run("repo_group_delete", { id }),
  reposForget: (id: number) => run("repos_forget", { id }),
  repoOpen: (path: string) => call<OpenedRepository>("repo_open", { path }),
  /** `entryLimit` 0 returns status counts only. */
  repoSnapshot: (path: string, entryLimit: number | null = null) =>
    call<RepositorySnapshot>("repo_snapshot", { path, entryLimit }).then(
      stamped,
    ),
  /** A repository's line on the dashboard; `wip` reads its changes too. */
  repoSummary: (path: string, wip: boolean) =>
    call<RepositorySummary>("repo_summary", { path, wip }),
  /** Takes them out of the recent ones; they stay on the dashboard. */
  reposClearRecent: (ids: number[]) => run("repos_clear_recent", { ids }),
  repoRemotes: (path: string) => call<Remote[]>("repo_remotes", { path }),
  repoConfig: (path: string) => call<ConfigEntry[]>("repo_config", { path }),
  repoInit: (directory: string, initialBranch: string | null) =>
    call<OpenedRepository>("repo_init", { directory, initialBranch }),
  /** Starts a clone task and returns its id. */
  repoClone: (url: string, directory: string, branch: string | null) =>
    call<number>("repo_clone", { url, directory, branch }),
  taskCancel: (id: number) => call<boolean>("task_cancel", { id }),
  tasksRunning: () => call<TaskSnapshot[]>("tasks_running"),

  tabsSave: (profile: number, ids: number[], active: number | null) =>
    run("tabs_save", { profile, ids, active }),
  tabsLoad: () => call<OpenTab[]>("tabs_load"),
  watchStart: (path: string) => call<WatchStatus>("watch_start", { path }),
  watchStop: (path: string) => run("watch_stop", { path }),

  graphOpen: (path: string, query: GraphQuery) =>
    call<GraphOpened>("graph_open", { path, query }),
  graphRows: (session: number, start: number, end: number) =>
    call<PageSent>("graph_rows", { session, start, end }).then(
      (page): GraphPage => ({
        ...page,
        rows: page.rows.map((row) => ({ ...row, edges: edgesOf(row.edges) })),
      }),
    ),
  /** Next (or previous) row matching the filter after `from`. */
  graphFind: (session: number, from: number | null, forward: boolean) =>
    call<number | null>("graph_find", { session, from, forward }),
  graphLocate: (session: number, oid: string) =>
    call<number | null>("graph_locate", { session, oid }),
  graphTraceBranch: (session: number, oid: string, branch: string | null) =>
    call<BranchTrace | null>("graph_trace_branch", { session, oid, branch }),
  graphClose: (session: number) => run("graph_close", { session }),
  commitDetails: (path: string, oid: string) =>
    call<CommitDetails>("commit_details", { path, oid }),

  branchCreate: (
    path: string,
    name: string,
    start: string | null,
    checkout: boolean,
  ) => run("branch_create", { path, name, start, checkout }),
  branchCheckout: (path: string, name: string) =>
    run("branch_checkout", { path, name }),
  /** Creates `local` tracking `remoteBranch` (e.g. `origin/x`) and switches to it. */
  /** Fast-forwards `branch` (not checked out) to the local branch `to`. */
  branchFastForward: (path: string, branch: string, to: string) =>
    run("branch_fast_forward", { path, branch, to }),
  branchCheckoutRemote: (path: string, remoteBranch: string, local: string) =>
    call<RemoteCheckout>("branch_checkout_remote", {
      path,
      remoteBranch,
      local,
    }),
  branchCheckoutDetached: (path: string, oid: string) =>
    run("branch_checkout_detached", { path, oid }),
  branchRename: (path: string, old: string, newName: string) =>
    run("branch_rename", { path, old, new: newName }),
  branchDelete: (path: string, name: string, force: boolean) =>
    run("branch_delete", { path, name, force }),
  branchSetUpstream: (path: string, branch: string, upstream: string | null) =>
    run("branch_set_upstream", { path, branch, upstream }),
  diffFile: (path: string, request: DiffRequest) =>
    call<FileDiff>("diff_file", { path, request }),
  /** Stages (unstaged diff) or unstages (staged diff) the selected lines. */
  diffApply: (
    path: string,
    request: DiffRequest,
    fingerprint: string,
    selection: HunkSelection[],
  ) => run("diff_apply", { path, request, fingerprint, selection }),
  fileImage: (path: string, file: string, version: FileVersion) =>
    call<ImageData | null>("file_image", { path, file, version }),
  stagePaths: (path: string, files: string[]) =>
    run("stage_paths", { path, files }),
  unstagePaths: (path: string, files: string[]) =>
    run("unstage_paths", { path, files }),
  stageAll: (path: string) => run("stage_all", { path }),
  unstageAll: (path: string) => run("unstage_all", { path }),
  /** Throws away unstaged changes; ask the user first. */
  discardPaths: (path: string, files: string[]) =>
    run("discard_paths", { path, files }),
  stashList: (path: string) => call<StashEntry[]>("stash_list", { path }),
  stashPush: (path: string, request: StashRequest) =>
    run("stash_push", { path, request }),
  stashApply: (path: string, oid: string, index: boolean) =>
    run("stash_apply", { path, oid, index }),
  stashPop: (path: string, oid: string, index: boolean) =>
    run("stash_pop", { path, oid, index }),
  stashDrop: (path: string, oid: string) => run("stash_drop", { path, oid }),
  tagCreate: (path: string, request: TagRequest) =>
    run("tag_create", { path, request }),
  tagDelete: (path: string, name: string) => run("tag_delete", { path, name }),
  tagDetails: (path: string, name: string) =>
    call<TagDetails>("tag_details", { path, name }),
  /** Starts pushing a tag; returns the task id. */
  tagPush: (path: string, remote: string, name: string) =>
    call<number>("tag_push", { path, remote, name }),
  tagDeleteRemote: (path: string, remote: string, name: string) =>
    call<number>("tag_delete_remote", { path, remote, name }),
  /** Resolves to true when local changes could not be restored and stay in a stash. */
  opMerge: (path: string, target: string, mode: MergeMode) =>
    call<boolean>("op_merge", { path, target, mode }),
  opRebase: (path: string, onto: string) =>
    call<boolean>("op_rebase", { path, onto }),
  opCherryPick: (
    path: string,
    oid: string,
    mergeCommit: boolean,
    commit: boolean,
  ) => call<boolean>("op_cherry_pick", { path, oid, mergeCommit, commit }),
  opCherryPickMany: (path: string, oids: string[], commit: boolean) =>
    call<boolean>("op_cherry_pick_many", { path, oids, commit }),
  opRevert: (path: string, oid: string, mergeCommit: boolean) =>
    call<boolean>("op_revert", { path, oid, mergeCommit }),
  opReset: (path: string, oid: string, mode: ResetMode) =>
    run("op_reset", { path, oid, mode }),
  /** Saves a patch of uncommitted file changes; returns the file, or null when cancelled. */
  patchFilesSave: (
    path: string,
    files: string[],
    staged: boolean,
    fileName: string,
    title: string,
  ) =>
    call<string | null>("patch_files_save", {
      path,
      files,
      staged,
      fileName,
      title,
    }),
  /** Would the current branch conflict with `target` (or its default)? */
  undoSnapshot: (path: string) => call<RefState>("undo_snapshot", { path }),
  undoFinish: (path: string, before: RefState) =>
    call<UndoStep | null>("undo_finish", { path, before }),
  undoRestore: (
    path: string,
    expect: RefState,
    target: RefState,
    mode: UndoMode,
  ) => run("undo_restore", { path, expect, target, mode }),
  rebasePlan: (path: string, base: string) =>
    call<PlanCommit[]>("rebase_plan", { path, base }),
  rebaseInteractive: (path: string, base: string, steps: RebaseStep[]) =>
    call<boolean>("rebase_interactive", { path, base, steps }),
  undoFilesSnapshot: (path: string, files: string[]) =>
    call<FileContent[] | null>("undo_files_snapshot", { path, files }),
  undoFilesRestore: (
    path: string,
    expect: FileContent[],
    target: FileContent[],
  ) => run("undo_files_restore", { path, expect, target }),
  worktreeList: (path: string) => call<Worktree[]>("worktree_list", { path }),
  worktreeAdd: (path: string, target: string, branch: WorktreeBranch) =>
    run("worktree_add", { path, target, branch }),
  worktreeRemove: (path: string, target: string) =>
    run("worktree_remove", { path, target }),
  worktreePrune: (path: string) => run("worktree_prune", { path }),
  commitsPresent: (path: string, oids: string[]) =>
    call<boolean[]>("commits_present", { path, oids }),
  mergePreview: (path: string, ours: string, theirs: string) =>
    call<string | null>("merge_preview", { path, ours, theirs }),
  fileHistory: (path: string, file: string) =>
    call<FileCommit[]>("file_history", { path, file }),
  fileBlame: (path: string, file: string, rev: string | null) =>
    call<Blame>("file_blame", { path, file, rev }),
  fileAnnotate: (
    path: string,
    file: string,
    version: FileVersion,
    oldPath: string | null,
    parents: string[],
  ) => call<Blame>("file_annotate", { path, file, version, oldPath, parents }),
  fileVersionOpen: (path: string, rev: string, file: string) =>
    run("file_version_open", { path, rev, file }),
  compareRefs: (path: string, base: string, target: string | null) =>
    call<Comparison>("compare_refs", { path, base, target }),
  fileReadText: (path: string, file: string) =>
    call<{ Ok: TextFile } | { Err: NotEditable }>("file_read_text", {
      path,
      file,
    }),
  fileWriteText: (
    path: string,
    file: string,
    content: string,
    lineEnding: LineEnding,
    bom: boolean,
    expected: string | null,
  ) =>
    call<string>("file_write_text", {
      path,
      file,
      content,
      lineEnding,
      bom,
      expected,
    }),
  conflictCheck: (path: string, target: string | null) =>
    call<ConflictCheck | null>("conflict_check", { path, target }),
  opRemoveOrig: (path: string) => call<string[]>("op_remove_orig", { path }),
  opRewordImpact: (path: string, oid: string) =>
    call<RewordImpact>("op_reword_impact", { path, oid }),
  opIsPublished: (path: string, oid: string) =>
    call<boolean>("op_is_published", { path, oid }),
  opReword: (path: string, oid: string, message: string) =>
    run("op_reword", { path, oid, message }),
  opMessage: (path: string) => call<string | null>("op_message", { path }),
  /** `true` when changes stashed before the operation could not be put back cleanly. */
  opStep: (path: string, step: Step) =>
    call<boolean>("op_step", { path, step }),
  /** Saves the patch of a commit; returns the file, or null when cancelled. */
  patchSave: (path: string, oid: string, fileName: string, title: string) =>
    call<string | null>("patch_save", { path, oid, fileName, title }),
  conflictVersions: (path: string, file: string) =>
    call<ConflictVersions>("conflict_versions", { path, file }),
  conflictTake: (path: string, file: string, side: Side) =>
    run("conflict_take", { path, file, side }),
  conflictSave: (path: string, file: string, content: string) =>
    run("conflict_save", { path, file, content }),
  ignoreAdd: (path: string, rule: IgnoreRule) =>
    call<string>("ignore_add", { path, rule }),
  fileDelete: (path: string, file: string) =>
    run("file_delete", { path, file }),
  fileOpen: (path: string, file: string, folder: boolean) =>
    run("file_open", { path, file, folder }),
  commitCreate: (
    path: string,
    message: string,
    amend: boolean,
    skipHooks = false,
  ) => call<CommitResult>("commit_create", { path, message, amend, skipHooks }),
  commitLastMessage: (path: string) =>
    call<string | null>("commit_last_message", { path }),

  /** Starts a fetch task of one remote, or of all of them for `null`; returns the task id. */
  remoteFetch: (
    path: string,
    remote: string | null,
    prune: boolean,
    interactive = true,
  ) => call<number>("remote_fetch", { path, remote, prune, interactive }),
  remotePull: (path: string, mode: PullMode) =>
    call<number>("remote_pull", { path, mode }),
  remotePullBranch: (path: string, branch: string) =>
    call<number>("remote_pull_branch", { path, branch }),
  remotePush: (path: string, request: PushRequest) =>
    call<number>("remote_push", { path, request }),
  remoteBranchDelete: (path: string, remote: string, branch: string) =>
    call<number>("remote_branch_delete", { path, remote, branch }),
  remoteAdd: (path: string, name: string, url: string) =>
    run("remote_add", { path, name, url }),
  /** `push`: sets the push URL; an empty push URL removes it. */
  remoteSetUrl: (path: string, name: string, url: string, push: boolean) =>
    run("remote_set_url", { path, name, url, push }),
  remoteRename: (path: string, old: string, newName: string) =>
    run("remote_rename", { path, old, new: newName }),
  remoteRemove: (path: string, name: string) =>
    run("remote_remove", { path, name }),
  /** Answers a Git or SSH prompt; `null` cancels it. */
  askpassAnswer: (id: number, answer: string | null) =>
    run("askpass_answer", { id, answer }),

  terminalOpen: (
    path: string,
    cols: number,
    rows: number,
    agent: { command: string; hooks: boolean } | null,
  ) => call<number>("terminal_open", { path, cols, rows, agent }),
  terminalAgentStatus: (id: number) =>
    call<string | null>("terminal_agent_status", { id }),
  terminalWrite: (id: number, data: string) =>
    run("terminal_write", { id, data }),
  terminalResize: (id: number, cols: number, rows: number) =>
    run("terminal_resize", { id, cols, rows }),
  terminalClose: (id: number) => run("terminal_close", { id }),

  /** The newest version, when it is newer than the running one (SET-11). */
  updateCheck: () => call<UpdateInfo | null>("update_check"),
  /** Downloads and checks the package; gives its path. */
  updateDownload: (version: string) =>
    call<string>("update_download", { version }),
  /** Opens the downloaded package in the system's installer. */
  updateInstall: () => run("update_install"),
  /** Whether the system's installer has finished installing the version. */
  updateInstalled: (version: string) =>
    call<boolean>("update_installed", { version }),
  /** Starts the installed program and ends this one. */
  appRestart: () => run("app_restart"),
  hostingAccounts: () => call<Account[]>("hosting_accounts"),
  hostingKeyringAvailable: () => call<boolean>("hosting_keyring_available"),
  /** The token goes to the backend once and is never sent back (GL-SEC-8). */
  hostingAccountAdd: (
    provider: ProviderKind,
    instanceUrl: string,
    login: string | null,
    tokenValue: string,
    sessionOnly: boolean,
  ) =>
    call<Account>("hosting_account_add", {
      provider,
      instanceUrl,
      login,
      tokenValue,
      sessionOnly,
    }),
  hostingAccountStatus: (id: number) =>
    call<AccountStatus>("hosting_account_status", { id }),
  hostingAccountRemove: (id: number) => run("hosting_account_remove", { id }),
  hostingAvatar: (id: number, url: string) =>
    call<string>("hosting_avatar", { id, url }),
  hostingAuthorAvatar: (id: number, email: string) =>
    call<string | null>("hosting_author_avatar", { id, email }),
  hostingProjects: (id: number, search: string, page: number) =>
    call<Paged<Project>>("hosting_projects", { id, search, page }),
  hostingGroups: (id: number, parent: string | null, page: number) =>
    call<Paged<Group>>("hosting_groups", { id, parent, page }),
  hostingGroupProjects: (id: number, group: string, page: number) =>
    call<Paged<Project>>("hosting_group_projects", { id, group, page }),
  hostingRepo: (path: string) => call<RepoHosting>("hosting_repo", { path }),
  hostingMergeRequests: (
    id: number,
    project: string,
    mrState: MrState,
    scope: MrScope,
    search: string,
    page: number,
  ) =>
    call<Paged<MergeRequest>>("hosting_merge_requests", {
      id,
      project,
      mrState,
      scope,
      search,
      page,
    }),
  hostingMergeRequest: (id: number, project: string, iid: number) =>
    call<MergeRequestView>("hosting_merge_request", { id, project, iid }),
  hostingMrCommits: (id: number, project: string, iid: number) =>
    call<MrCommit[]>("hosting_mr_commits", { id, project, iid }),
  hostingMrFiles: (id: number, project: string, iid: number) =>
    call<MrFile[]>("hosting_mr_files", { id, project, iid }),
  hostingMrHeadFiles: (
    id: number,
    project: string,
    iid: number,
    headSha: string,
  ) =>
    call<HeadChanges | null>("hosting_mr_head_files", {
      id,
      project,
      iid,
      headSha,
    }),
  hostingMrCreate: (id: number, project: string, fields: MrFields) =>
    call<MergeRequest>("hosting_mr_create", { id, project, fields }),
  hostingMrUpdate: (
    id: number,
    project: string,
    iid: number,
    fields: MrFields,
  ) => call<MergeRequest>("hosting_mr_update", { id, project, iid, fields }),
  hostingMrSetOpen: (id: number, project: string, iid: number, open: boolean) =>
    call<MergeRequest>("hosting_mr_set_open", { id, project, iid, open }),
  hostingMrApprove: (
    id: number,
    project: string,
    iid: number,
    approve: boolean,
  ) => run("hosting_mr_approve", { id, project, iid, approve }),
  hostingMrMerge: (
    id: number,
    project: string,
    iid: number,
    options: MergeOptions,
  ) => call<MergeRequest>("hosting_mr_merge", { id, project, iid, options }),
  hostingProjectLabels: (id: number, project: string) =>
    call<ProjectLabel[]>("hosting_project_labels", { id, project }),
  hostingIssues: (
    id: number,
    project: string,
    issueState: IssueState,
    scope: IssueScope,
    search: string,
    page: number,
  ) =>
    call<Paged<Issue>>("hosting_issues", {
      id,
      project,
      issueState,
      scope,
      search,
      page,
    }),
  hostingIssue: (id: number, project: string, iid: number) =>
    call<Issue>("hosting_issue", { id, project, iid }),
  hostingIssueNotes: (id: number, project: string, iid: number) =>
    call<Note[]>("hosting_issue_notes", { id, project, iid }),
  hostingIssueNoteAdd: (
    id: number,
    project: string,
    iid: number,
    body: string,
  ) => call<Note>("hosting_issue_note_add", { id, project, iid, body }),
  hostingIssueCreate: (id: number, project: string, fields: IssueFields) =>
    call<Issue>("hosting_issue_create", { id, project, fields }),
  hostingIssueUpdate: (
    id: number,
    project: string,
    iid: number,
    fields: IssueFields,
  ) => call<Issue>("hosting_issue_update", { id, project, iid, fields }),
  hostingIssueSetOpen: (
    id: number,
    project: string,
    iid: number,
    open: boolean,
  ) => call<Issue>("hosting_issue_set_open", { id, project, iid, open }),
  hostingPipelines: (
    id: number,
    project: string,
    gitRef: string | null,
    page: number,
  ) =>
    call<Paged<Pipeline>>("hosting_pipelines", { id, project, gitRef, page }),
  hostingPipeline: (id: number, project: string, pipeline: string) =>
    call<PipelineView>("hosting_pipeline", { id, project, pipeline }),
  /** `pipeline` is the run the job belongs to (Bitbucket needs it). */
  hostingJobLog: (id: number, project: string, pipeline: string, job: string) =>
    call<string>("hosting_job_log", { id, project, pipeline, job }),
  hostingPipelineRun: (id: number, project: string, gitRef: string) =>
    call<Pipeline | null>("hosting_pipeline_run", { id, project, gitRef }),
  hostingPipelineAction: (
    id: number,
    project: string,
    pipeline: string,
    action: CiAction,
  ) => run("hosting_pipeline_action", { id, project, pipeline, action }),
  hostingJobAction: (
    id: number,
    project: string,
    job: string,
    action: CiAction,
  ) => run("hosting_job_action", { id, project, job, action }),
  hostingReleases: (id: number, project: string, page: number) =>
    call<Paged<Release>>("hosting_releases", { id, project, page }),
  hostingRelease: (id: number, project: string, tag: string) =>
    call<Release>("hosting_release", { id, project, tag }),
  hostingReleaseCreate: (id: number, project: string, release: NewRelease) =>
    call<Release>("hosting_release_create", { id, project, release }),
  hostingProjectUsers: (id: number, project: string, search: string) =>
    call<User[]>("hosting_project_users", { id, project, search }),
  hostingProject: (id: number, project: string) =>
    call<ProjectDetails>("hosting_project", { id, project }),
  openUrl: (url: string) => run("open_url", { url }),
  browsersList: () => call<Browser[]>("browsers_list"),
  systemDateLocale: () => call<string | null>("system_date_locale"),
  graphHasCommitGraph: (path: string) =>
    call<boolean>("graph_has_commit_graph", { path }),
  graphWriteCommitGraph: (path: string) =>
    run("graph_write_commit_graph", { path }),
  agentWrite: (path: string, request: WriteRequest) =>
    call<Written>("agent_write", { path, request }),

  /** Native folder picker; `null` when cancelled. */
  /** What is in a folder; the home folder when `path` is empty. */
  folderList: (path: string, files: boolean) =>
    call<FolderList>("folder_list", { path, files }),
  pickDirectory: (title: string, directory: string | null) =>
    call<string | null>("pick_directory", { title, directory }),
};

export const events = {
  /** An item of the application menu was chosen (macOS): a command's id. */
  onMenuCommand: (handler: (id: string) => void): Promise<UnlistenFn> =>
    listen<string>("menu-command", (event) => {
      handler(event.payload);
    }),
  onTaskUpdated: (handler: (task: TaskSnapshot) => void): Promise<UnlistenFn> =>
    listen<TaskSnapshot>("task-updated", (event) => {
      handler(event.payload);
    }),
  onAskpassRequest: (
    handler: (request: AskpassRequest) => void,
  ): Promise<UnlistenFn> =>
    listen<AskpassRequest>("askpass-request", (event) => {
      handler(event.payload);
    }),
  onUpdateProgress: (
    handler: (progress: {
      version: string;
      received: number;
      total: number;
    }) => void,
  ): Promise<UnlistenFn> =>
    listen<{ version: string; received: number; total: number }>(
      "update-progress",
      (event) => {
        handler(event.payload);
      },
    ),
  onAskpassClosed: (handler: (id: number) => void): Promise<UnlistenFn> =>
    listen<number>("askpass-closed", (event) => {
      handler(event.payload);
    }),
  onTerminalOutput: (
    handler: (output: { id: number; data: string }) => void,
  ): Promise<UnlistenFn> =>
    listen<{ id: number; data: string }>("terminal-output", (event) => {
      handler(event.payload);
    }),
  onTerminalExit: (
    handler: (exit: { id: number; code: number | null }) => void,
  ): Promise<UnlistenFn> =>
    listen<{ id: number; code: number | null }>("terminal-exit", (event) => {
      handler(event.payload);
    }),
  onRepoChanged: (
    handler: (change: RepoChanged) => void,
  ): Promise<UnlistenFn> =>
    listen<RepoChanged>("repo-changed", (event) => {
      handler(event.payload);
    }),
};
