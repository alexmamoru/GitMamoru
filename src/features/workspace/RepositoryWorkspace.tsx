import { AlertTriangle } from "lucide-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { closeTab, loadTab } from "../../app/repositoryActions";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { SplitHandle } from "../../components/ui/SplitHandle";
import { CommitDetails } from "../commit-graph/CommitDetails";
import { SyncDialogs } from "../sync/SyncDialogs";
import { BranchDialogs } from "../branches/BranchDialogs";
import { DiffView } from "../diff/DiffView";
import { FileView } from "../history/FileView";
import { CompareView } from "../compare/CompareView";
import { TerminalPanel } from "../terminal/TerminalPanel";
import { FileEditor } from "../editor/FileEditor";
import { AgentView } from "../agents/AgentView";
import { useAgents } from "../../stores/agents";
import { useEditor } from "../../stores/editor";
import { useTerminalUi } from "../../stores/terminalUi";
import { useCompare } from "../../stores/compare";
import { useFileView } from "../../stores/fileView";
import { diffGone, useDiff } from "../../stores/diff";
import { GraphView } from "../commit-graph/GraphView";
import {
  WORKING_TREE,
  WORKTREE_KEY,
  defaultQuery,
  useGraph,
} from "../../stores/graph";
import { WorktreeRowPanel } from "../worktrees/WorktreeRowPanel";
import { MergeRequestView } from "../merge-requests/MergeRequestView";
import { MergeRequestDialogs } from "../merge-requests/MergeRequestDialogs";
import { IssueView } from "../issues/IssueView";
import { IssueDialogs } from "../issues/IssueDialogs";
import { PipelineView } from "../pipelines/PipelineView";
import { ReleaseView } from "../releases/ReleaseView";
import { ReleaseDialog } from "../releases/ReleaseDialog";
import { useReleases } from "../../stores/releases";
import { usePipelines } from "../../stores/pipelines";
import { useIssues } from "../../stores/issues";
import { useMergeRequests } from "../../stores/mergeRequests";
import { useRepoState } from "../../stores/repoState";
import { useSettings } from "../../stores/settings";
import { DEFAULT_SETTINGS, PANEL_LIMITS } from "../../stores/settingsModel";
import { type RepoTab, useTabs } from "../../stores/tabs";
import { RefsPanel } from "./RefsPanel";
import { RepositoryOverview } from "./RepositoryOverview";
import { Toolbar } from "./Toolbar";
import { StashDialogs, StashFilesBar } from "../stash/StashDialogs";
import { WorktreeDialogs } from "../worktrees/WorktreeDialogs";
import { TagDialogs } from "../tags/TagDialogs";
import { ConflictView } from "../conflicts/ConflictView";
import { OperationBanner } from "../conflicts/OperationBanner";
import { CherryPickPrompt } from "../conflicts/CherryPickPrompt";
import { ConflictCheckBar } from "../conflicts/ConflictCheckBar";
import { OperationDialogs } from "../conflicts/OperationDialogs";
import { useConflicts } from "../../stores/conflicts";
import { WorkingTreePanel } from "./WorkingTreePanel";
import { useHosting } from "../../stores/hosting";
import { MultiCommitDetails } from "../commit-graph/MultiCommitDetails";
import { errorReason, errorText } from "../../i18n/errorText";

/** One repository tab: toolbar and three resizable columns (ARCHITECTURE.md §8). */
export function RepositoryWorkspace({ tab }: { tab: RepoTab }) {
  const { t } = useTranslation();
  const leftWidth = useSettings((state) => state.leftWidth);
  const rightWidth = useSettings((state) => state.rightWidth);
  const leftVisible = useSettings((state) => state.leftVisible);
  const rightVisible = useSettings((state) => state.rightVisible);
  const preview = useSettings((state) => state.preview);
  const update = useSettings((state) => state.update);
  const view = useRepoState((state) => state.repos[tab.path]);
  const snapshot = view?.snapshot ?? null;
  const graph = useGraph((state) => state.graphs[tab.path]);
  const diffTarget = useDiff((state) => state.targets[tab.path]);
  const shownMergeRequest = useMergeRequests((state) => state.shown[tab.path]);
  const shownIssue = useIssues((state) => state.shown[tab.path]);
  const shownPipeline = usePipelines((state) => state.shown[tab.path]);
  const shownRelease = useReleases((state) => state.shown[tab.path]);
  const conflictFile = useConflicts((state) => state.files[tab.path]);
  const fileTarget = useFileView((state) => state.targets[tab.path]);
  const compareTarget = useCompare((state) => state.targets[tab.path]);
  const editorFile = useEditor((state) => state.files[tab.path]);
  const agentWorktree = useAgents((state) => state.shown[tab.path]);
  const terminalOpen = useTerminalUi((state) => state.open[tab.path] ?? false);
  const openGraph = useGraph((state) => state.open);
  const reactedTo = useRef<string | null>(null);

  // A diff of uncommitted changes closes, back to the graph, once the file
  // has no such changes left: staged (or unstaged) whole, discarded.
  const changes = snapshot?.changes ?? null;
  const diffFile = diffTarget?.file ?? null;
  const diffSide = diffTarget?.source.kind ?? null;
  useEffect(() => {
    if (!changes || !diffFile || tab.ui.centre !== "diff") return;
    if (diffSide !== "unstaged" && diffSide !== "staged") return;
    // A cut-down list cannot tell that a file is gone.
    if (changes.entries.length < changes.total) return;
    if (!diffGone(changes.entries, diffFile, diffSide)) return;
    useDiff.getState().close(tab.path);
  }, [changes, diffFile, diffSide, tab.ui.centre, tab.path]);

  // Its GitLab side (GL-PROJ-5): read again when remotes or accounts change.
  const remoteUrls = (view?.remotes ?? [])
    .map((r) => `${r.name}=${r.fetchUrl ?? ""}`)
    .join(" ");
  const accountCount = useHosting((state) => state.accounts.length);
  useEffect(() => {
    void useHosting.getState().loadRepo(tab.path);
  }, [tab.path, remoteUrls, accountCount]);
  useEffect(() => {
    if (useHosting.getState().keyring === null) void useHosting.getState().load();
  }, []);

  // Load the graph, and reload it when branches, tags or HEAD moved, or when
  // the working tree becomes dirty or clean (its row appears or goes).
  const fingerprint = snapshot?.refsFingerprint ?? null;
  const wantWorkingTree = (snapshot?.changes?.total ?? 0) > 0;
  useEffect(() => {
    if (fingerprint === null) return;
    const current = useGraph.getState().graphs[tab.path];
    if (!current) {
      reactedTo.current = fingerprint;
      void openGraph(tab.path, defaultQuery(wantWorkingTree));
      return;
    }
    if (current.status === "loading") return;
    const moved =
      current.info !== null &&
      current.info.fingerprint !== fingerprint &&
      reactedTo.current !== fingerprint;
    if (moved || current.query.workingTree !== wantWorkingTree) {
      reactedTo.current = fingerprint;
      void openGraph(tab.path, {
        ...current.query,
        workingTree: wantWorkingTree,
      });
    }
  }, [fingerprint, wantWorkingTree, openGraph, tab.path, graph?.status]);

  if (!snapshot) {
    if (view?.error) {
      return (
        <EmptyState
          icon={<AlertTriangle size={36} strokeWidth={1.25} />}
          title={t("workspace.unavailable", { name: tab.name })}
          description={errorText(view.error)}
        >
          <Button
            className="border border-subtle"
            onClick={() => void loadTab(tab)}
          >
            {t("common.retry")}
          </Button>
          <Button
            className="border border-subtle"
            onClick={() => {
              closeTab(tab.id);
            }}
          >
            {t("commands.items.closeTab")}
          </Button>
        </EmptyState>
      );
    }
    return <EmptyState title={t("common.loading")} />;
  }

  return (
    <div className="flex h-full flex-col">
      <Toolbar tab={tab} />
      {view?.error ? (
        <p
          role="alert"
          className="shrink-0 border-b border-danger px-3 py-1 text-xs text-danger"
        >
          {t("workspace.refreshFailed")} {errorReason(view.error)}
        </p>
      ) : null}
      <OperationBanner path={tab.path} snapshot={snapshot} />
      <CherryPickPrompt path={tab.path} />
      <StashFilesBar path={tab.path} />
      <ConflictCheckBar path={tab.path} snapshot={snapshot} />
      {view?.watch === "partial" || view?.watch === "off" ? (
        <p className="shrink-0 border-b border-subtle px-3 py-1 text-xs text-muted">
          {t(`workspace.watch.${view.watch}`)}
        </p>
      ) : null}
      <div className="flex min-h-0 flex-1">
        {leftVisible ? (
          <>
            <aside className="shrink-0 bg-surface" style={{ width: leftWidth }}>
              <RefsPanel tab={tab} />
            </aside>
            <SplitHandle
              side="left"
              label={t("workspace.resizeLeft")}
              width={leftWidth}
              limits={PANEL_LIMITS.left}
              defaultWidth={DEFAULT_SETTINGS.leftWidth}
              onPreview={(width) => {
                preview({ leftWidth: width });
              }}
              onCommit={(width) => {
                update({ leftWidth: width });
              }}
            />
          </>
        ) : null}
        <main className="min-w-0 flex-1 bg-canvas">
          {tab.ui.centre === "overview" ? (
            <RepositoryOverview
              snapshot={snapshot}
              onClose={() => {
                useTabs.getState().setCentre(tab.id, "graph");
              }}
            />
          ) : tab.ui.centre === "conflict" && conflictFile ? (
            <ConflictView
              key={conflictFile}
              path={tab.path}
              file={conflictFile}
            />
          ) : tab.ui.centre === "agent" && agentWorktree ? (
            <AgentView path={tab.path} worktree={agentWorktree} />
          ) : tab.ui.centre === "editor" && editorFile ? (
            <FileEditor key={editorFile} path={tab.path} file={editorFile} />
          ) : tab.ui.centre === "compare" && compareTarget ? (
            <CompareView path={tab.path} target={compareTarget} />
          ) : tab.ui.centre === "file" && fileTarget ? (
            <FileView path={tab.path} target={fileTarget} />
          ) : tab.ui.centre === "mergeRequest" &&
            shownMergeRequest !== undefined ? (
            <MergeRequestView
              key={shownMergeRequest}
              path={tab.path}
              iid={shownMergeRequest}
            />
          ) : tab.ui.centre === "issue" && shownIssue !== undefined ? (
            <IssueView key={shownIssue} path={tab.path} iid={shownIssue} />
          ) : tab.ui.centre === "pipeline" && shownPipeline !== undefined ? (
            <PipelineView
              key={shownPipeline}
              path={tab.path}
              id={shownPipeline}
            />
          ) : tab.ui.centre === "release" && shownRelease !== undefined ? (
            <ReleaseView key={shownRelease} path={tab.path} tag={shownRelease} />
          ) : tab.ui.centre === "diff" && diffTarget ? (
            <DiffView
              key={`${diffTarget.source.kind}:${diffTarget.file}`}
              path={tab.path}
              target={diffTarget}
            />
          ) : (
            <GraphView tab={tab} changes={snapshot.changes} />
          )}
        </main>
        {rightVisible ? (
          <>
            <SplitHandle
              side="right"
              label={t("workspace.resizeRight")}
              width={rightWidth}
              limits={PANEL_LIMITS.right}
              defaultWidth={DEFAULT_SETTINGS.rightWidth}
              onPreview={(width) => {
                preview({ rightWidth: width });
              }}
              onCommit={(width) => {
                update({ rightWidth: width });
              }}
            />
            <aside
              className="shrink-0 bg-surface"
              style={{ width: rightWidth }}
            >
              {graph && graph.multi.length > 1 ? (
                <MultiCommitDetails path={tab.path} keys={graph.multi} />
              ) : graph?.selected?.key.startsWith(WORKTREE_KEY) ? (
                <WorktreeRowPanel
                  path={tab.path}
                  folder={graph.selected.key.slice(WORKTREE_KEY.length)}
                />
              ) : graph?.selected &&
                graph.selected.key !== WORKING_TREE &&
                tab.ui.centre !== "overview" &&
                !(
                  tab.ui.centre === "diff" &&
                  diffTarget &&
                  diffTarget.source.kind !== "commit"
                ) ? (
                <CommitDetails path={tab.path} oid={graph.selected.key} />
              ) : (
                <WorkingTreePanel
                  path={tab.path}
                  changes={snapshot.changes}
                  canAmend={snapshot.head.kind !== "unborn"}
                />
              )}
            </aside>
          </>
        ) : null}
      </div>
      {terminalOpen ? <TerminalPanel path={tab.path} /> : null}
      <BranchDialogs path={tab.path} />
      <SyncDialogs path={tab.path} />
      <StashDialogs path={tab.path} />
      <TagDialogs path={tab.path} />
      <WorktreeDialogs path={tab.path} />
      <MergeRequestDialogs path={tab.path} />
      <IssueDialogs path={tab.path} />
      <ReleaseDialog path={tab.path} />
      <OperationDialogs path={tab.path} />
    </div>
  );
}
