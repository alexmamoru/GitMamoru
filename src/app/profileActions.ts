/**
 * Switching profiles (PROF-2, PROF-6). The tabs of the profile left behind are
 * closed in the window only: their terminals and agents keep running, out of
 * sight, and are found again when the user comes back.
 */
import {
  disposeTerminals,
  setTerminalScope,
} from "../features/terminal/terminals";
import i18n from "../i18n";
import { dropProviderAnswers, ipc, toAppError } from "../services/ipc";
import { type AgentSession, resumeAgents, useAgents } from "../stores/agents";
import { useEditor } from "../stores/editor";
import { gitReady, useGit } from "../stores/git";
import { useGraph } from "../stores/graph";
import { useHosting } from "../stores/hosting";
import { useIssues } from "../stores/issues";
import { useMergeRequests } from "../stores/mergeRequests";
import { notifyWarning, reportError } from "../stores/notifications";
import { usePipelines } from "../stores/pipelines";
import { useProfiles } from "../stores/profiles";
import { useReleases } from "../stores/releases";
import { useRepoState } from "../stores/repoState";
import { useRepositories } from "../stores/repositories";
import { type TabUi, type View, useTabs } from "../stores/tabs";
import { useTerminalUi } from "../stores/terminalUi";
import { useUi } from "../stores/ui";
import type { RepositoryRecord } from "../types/generated/RepositoryRecord";
import {
  attentionReasons,
  closeTab,
  leaveTabs,
  loadTab,
  restoreTabs,
  saveTabs,
} from "./repositoryActions";

/** What a profile's tabs looked like when it was left, for this run. */
interface Parked {
  ui: Record<string, TabUi>;
  agents: Record<string, AgentSession | undefined>;
  shownAgents: Record<string, string | undefined>;
  terminals: Record<string, boolean | undefined>;
  /** Repositories with an agent: closing their tab must know its worktrees. */
  withAgents: string[];
}
const parked = new Map<number, Parked>();

/** Centres that show something read with an account: not kept over a switch. */
const PROVIDER_CENTRES = new Set<TabUi["centre"]>([
  "mergeRequest",
  "issue",
  "pipeline",
  "release",
]);

let switching = false;

/** Asks first when a file being edited would lose its changes. */
export function requestProfile(id: number) {
  if (switching || id === useProfiles.getState().active) return;
  const { dirty } = useEditor.getState();
  const unsaved = useTabs.getState().tabs.some((tab) => dirty[tab.path]);
  if (unsaved) useUi.getState().setPendingProfile(id);
  else void switchProfile(id);
}

function park(profile: number) {
  const { tabs } = useTabs.getState();
  const { sessions, shown } = useAgents.getState();
  parked.set(profile, {
    ui: Object.fromEntries(
      tabs.map(({ path, ui }) => [
        path,
        PROVIDER_CENTRES.has(ui.centre) ? { ...ui, centre: "graph" } : ui,
      ]),
    ),
    agents: sessions,
    shownAgents: shown,
    terminals: useTerminalUi.getState().open,
    withAgents: tabs
      .map((tab) => tab.path)
      .filter((path) =>
        (useRepoState.getState().repos[path]?.worktrees ?? []).some(
          (w) => sessions[w.path],
        ),
      ),
  });
}

export async function switchProfile(id: number): Promise<boolean> {
  const from = useProfiles.getState().active;
  if (switching || id === from) return false;
  switching = true;
  try {
    // Saved before the switch: the next profile's tabs replace these.
    // Without Git they were never opened, and stay saved as they are.
    if (gitReady(useGit.getState())) await saveTabs();
    await ipc.profileActivate(id);

    const { tabs, view } = useTabs.getState();
    const inSettings = view.kind === "settings";
    park(from);
    for (const { path } of tabs) useEditor.getState().setDirty(path, false);
    leaveTabs();
    const home: View = { kind: "home" };
    useTabs.setState({
      tabs: [],
      view: inSettings ? view : home,
      beforeSettings: home,
    });
    useProfiles.setState({ active: id });

    // Accounts belong to the profile, and so does all that was read with them.
    dropProviderAnswers();
    useHosting.setState({ repos: {}, accounts: [], status: {} });
    useMergeRequests.setState(useMergeRequests.getInitialState(), true);
    useIssues.setState(useIssues.getInitialState(), true);
    usePipelines.setState(usePipelines.getInitialState(), true);
    useReleases.setState(useReleases.getInitialState(), true);

    const back = parked.get(id);
    parked.delete(id);
    setTerminalScope(String(id));
    useAgents.setState({
      sessions: back?.agents ?? {},
      shown: back?.shownAgents ?? {},
    });
    resumeAgents();
    useTerminalUi.setState({ open: back?.terminals ?? {} });

    // Finished before the new tabs: the same repository may be in both.
    await Promise.allSettled(
      tabs.map(({ path }) => {
        useRepoState.getState().drop(path);
        useGraph.getState().close(path);
        return ipc.watchStop(path);
      }),
    );
    await Promise.all([
      useRepositories.getState().load(),
      useHosting.getState().load(),
    ]).catch((error: unknown) => {
      reportError(toAppError(error), i18n.t("profiles.loadFailed"));
    });
    if (gitReady(useGit.getState()))
      // Not waited for: another switch may come while the tabs open.
      void restoreTabs(back?.ui ?? null).then(
        () => {
          for (const tab of useTabs.getState().tabs)
            if (back?.withAgents.includes(tab.path)) void loadTab(tab);
        },
        (error: unknown) => {
          reportError(toAppError(error), i18n.t("repositories.restoreError"));
        },
      );
    return true;
  } catch (error) {
    reportError(toAppError(error), i18n.t("profiles.switchFailed"));
    return false;
  } finally {
    switching = false;
  }
}

/** Agents still running in a profile that is not in use. */
export function parkedAgents(profile: number): string[] {
  return Object.values(parked.get(profile)?.agents ?? {})
    .filter((s): s is AgentSession => s !== undefined && s.state !== "ended")
    .map((s) => s.name);
}

/** Deletes a profile that is not in use, with its terminals and agents. */
export async function deleteProfile(id: number) {
  await ipc.profileDelete(id);
  parked.delete(id);
  disposeTerminals(String(id));
  await useProfiles.getState().load();
}

/** Moves a repository to another profile; its tab here closes. */
export async function moveToProfile(record: RepositoryRecord, to: number) {
  const tab = useTabs.getState().tabs.find((t) => t.repoId === record.id);
  const reasons = tab ? attentionReasons(tab.path) : [];
  if (reasons.length > 0) {
    notifyWarning(
      i18n.t("profiles.moveBusy", { name: record.name }),
      reasons.join("\n"),
    );
    return;
  }
  try {
    await ipc.profileMoveRepository(record.id, to);
    if (tab) closeTab(tab.id);
    await useRepositories.getState().load();
  } catch (error) {
    reportError(
      toAppError(error),
      i18n.t("profiles.moveFailed", { name: record.name }),
    );
  }
}
