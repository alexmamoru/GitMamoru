import { beforeEach, describe, expect, it, vi } from "vitest";

/** A backend with two profiles; `/shared` is open in both. */
interface Backend {
  active: number;
  tabs: Record<number, number[]>;
  saved: [number, number[], number | null][];
  log: string[];
  /** Repositories open once this settles. */
  gate: Promise<void> | null;
}
const backend = vi.hoisted<Backend>(() => ({
  active: 1,
  tabs: { 1: [1, 2], 2: [1] },
  saved: [],
  log: [],
  gate: null,
}));
const PATHS: Record<number, string> = { 1: "/shared", 2: "/work" };
const record = (id: number) => ({
  id,
  path: PATHS[id] ?? "",
  name: PATHS[id] ?? "",
  lastOpenedAt: null,
  favorite: false,
  groupId: null,
});

vi.mock("../features/terminal/terminals", () => ({
  setTerminalScope: (scope: string) => backend.log.push(`scope ${scope}`),
  disposeTerminals: vi.fn(),
  disposeTerminal: vi.fn(),
  existingTerminal: () => ({ id: 1, exited: undefined }),
  terminalFor: vi.fn(),
  stopShell: vi.fn(),
}));
vi.mock(import("../services/ipc"), async (original) => {
  const real = await original();
  const ipc = {
    tabsSave: (profile: number, ids: number[], active: number | null) => {
      backend.saved.push([profile, ids, active]);
      backend.tabs[profile] = ids;
      return Promise.resolve();
    },
    profileActivate: (id: number) => {
      backend.active = id;
      return Promise.resolve({ id });
    },
    tabsLoad: () =>
      Promise.resolve(
        (backend.tabs[backend.active] ?? []).map((id, index) => ({
          repository: record(id),
          active: index === 0,
        })),
      ),
    repoOpen: async (path: string) => {
      backend.log.push(`read ${path}`);
      await backend.gate;
      const id = Number(Object.keys(PATHS).find((k) => PATHS[Number(k)] === path));
      return { record: record(id), snapshot: { info: {}, changes: null } };
    },
    watchStart: (path: string) => {
      backend.log.push(`watch ${path}`);
      return Promise.resolve({ partial: false });
    },
    watchStop: (path: string) => {
      backend.log.push(`unwatch ${path}`);
      return Promise.resolve();
    },
    reposList: () => Promise.resolve([]),
    repoGroupsList: () => Promise.resolve([]),
    hostingAccounts: () => Promise.resolve([]),
    hostingKeyringAvailable: () => Promise.resolve(true),
  };
  return {
    ...real,
    ipc: new Proxy(ipc, {
      get: (target, key) =>
        (target as Record<string | symbol, unknown>)[key] ??
        (() => Promise.reject(new Error(String(key)))),
    }) as never,
  };
});

import { useAgents } from "../stores/agents";
import { useEditor } from "../stores/editor";
import { useGit } from "../stores/git";
import { useMergeRequests } from "../stores/mergeRequests";
import { useProfiles } from "../stores/profiles";
import { useRepoState } from "../stores/repoState";
import { useTabs } from "../stores/tabs";
import { useUi } from "../stores/ui";
import { parkedAgents, requestProfile, switchProfile } from "./profileActions";
import {
  followActiveTab,
  repositoryChanged,
  restoreTabs,
} from "./repositoryActions";

const paths = () => useTabs.getState().tabs.map((tab) => tab.path);
const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(async () => {
  backend.gate = null;
  useGit.setState({ state: { status: "ready" } as never });
  if (useProfiles.getState().active === 0) {
    useProfiles.setState({ active: 1 });
    followActiveTab();
    await restoreTabs();
  } else if (useProfiles.getState().active !== 1) await switchProfile(1);
  await settled();
  backend.saved = [];
  backend.log = [];
});

describe("tabs", () => {
  it("read a repository when its tab is first shown, and again when it changed", async () => {
    await switchProfile(2);
    await settled();
    backend.log = [];
    await switchProfile(1);
    await settled();
    const read = () => backend.log.filter((line) => line.startsWith("read"));
    const [shared, work] = useTabs.getState().tabs;
    expect(read()).toEqual(["read /shared"]);
    expect(backend.log).not.toContain("watch /work");

    useTabs.getState().activate(work?.id ?? "");
    await settled();
    expect(read()).toEqual(["read /shared", "read /work"]);
    useTabs.getState().activate(shared?.id ?? "");
    await settled();
    expect(read()).toHaveLength(2);

    // A change of the one behind waits until it is in front.
    const refresh = vi.spyOn(useRepoState.getState(), "refresh");
    const refreshed = () => refresh.mock.calls.map(([path]) => path);
    repositoryChanged("/work");
    expect(refreshed()).toEqual([]);
    repositoryChanged("/shared");
    useTabs.getState().activate(work?.id ?? "");
    useTabs.getState().activate(shared?.id ?? "");
    useTabs.getState().activate(work?.id ?? "");
    expect(refreshed()).toEqual(["/shared", "/work"]);
    refresh.mockRestore();
    useTabs.getState().activate(shared?.id ?? "");
  });
});

describe("switchProfile", () => {
  it("shows each profile's own tabs and brings them back as they were", async () => {
    expect(paths()).toEqual(["/shared", "/work"]);
    const work = useTabs.getState().tabs[1]?.id ?? "";
    useTabs.getState().setCentre(work, "overview");
    useTabs.getState().activate(work);

    await switchProfile(2);
    await settled();
    expect(paths()).toEqual(["/shared"]);
    expect(backend.saved[0]).toEqual([1, [1, 2], 2]);
    // The watch of the former tab ends before the new one starts.
    expect(backend.log.indexOf("unwatch /shared")).toBeLessThan(
      backend.log.indexOf("watch /shared"),
    );
    expect(backend.log).toContain("scope 2");

    await switchProfile(1);
    await settled();
    expect(paths()).toEqual(["/shared", "/work"]);
    expect(useTabs.getState().tabs[1]?.ui.centre).toBe("overview");
    expect(backend.tabs).toMatchObject({ 1: [1, 2], 2: [1] });
  });

  it("keeps agents running out of sight and forgets what accounts showed", async () => {
    useAgents.setState({
      sessions: {
        "/shared": {
          worktree: "/shared",
          name: "Claude",
          hooks: false,
          state: "running",
        },
      },
    });
    useMergeRequests.setState({ shown: { "/shared": 5 } });
    await switchProfile(2);
    await settled();
    expect(useAgents.getState().sessions).toEqual({});
    expect(useMergeRequests.getState().shown).toEqual({});
    expect(parkedAgents(1)).toEqual(["Claude"]);
    await switchProfile(1);
    expect(useAgents.getState().sessions["/shared"]?.name).toBe("Claude");
    useAgents.setState({ sessions: {}, shown: {} });
  });

  it("never mixes or loses tabs when switched again while they open", async () => {
    let release = () => {};
    backend.gate = new Promise((resolve) => {
      release = resolve;
    });
    await switchProfile(2);
    await switchProfile(1);
    await switchProfile(2);
    // The tabs are there at once, also while their repository is read.
    await settled();
    expect(paths()).toEqual(["/shared"]);
    release();
    await settled();
    expect(paths()).toEqual(["/shared"]);
    expect(backend.tabs).toMatchObject({ 1: [1, 2], 2: [1] });
  });

  it("asks before unsaved edits are lost", () => {
    useEditor.getState().setDirty("/shared", true);
    requestProfile(2);
    expect(useUi.getState().pendingProfile).toBe(2);
    expect(useProfiles.getState().active).toBe(1);
    useUi.getState().setPendingProfile(null);
    useEditor.getState().setDirty("/shared", false);
  });
});
