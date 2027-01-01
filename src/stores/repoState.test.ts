import { beforeEach, describe, expect, it, vi } from "vitest";

const { repoSnapshot, repoRemotes } = vi.hoisted(() => ({
  repoSnapshot: vi.fn(),
  repoRemotes: vi.fn(),
}));
vi.mock(import("../services/ipc"), async (original) => ({
  ...(await original()),
  ipc: { ...(await original()).ipc, repoSnapshot, repoRemotes },
}));

import { useRepoState } from "./repoState";

const snapshot = (name: string) => ({ info: { name } }) as never;

beforeEach(() => {
  useRepoState.setState({ repos: {} });
  repoSnapshot.mockReset();
  repoRemotes.mockReset().mockResolvedValue([]);
});

describe("repoState.refresh", () => {
  it("merges calls made while a refresh runs into one more run", async () => {
    let release: () => void = () => undefined;
    repoSnapshot
      .mockImplementationOnce(
        () =>
          new Promise(
            (resolve) => (release = () => resolve(snapshot("first"))),
          ),
      )
      .mockResolvedValue(snapshot("second"));
    useRepoState.getState().put("/r", snapshot("initial"));

    const first = useRepoState.getState().refresh("/r");
    void useRepoState.getState().refresh("/r");
    void useRepoState.getState().refresh("/r");
    expect(useRepoState.getState().repos["/r"]?.refreshing).toBe(true);
    release();
    await first;

    expect(repoSnapshot).toHaveBeenCalledTimes(2);
    const view = useRepoState.getState().repos["/r"];
    expect(view?.snapshot).toEqual(snapshot("second"));
    expect(view?.refreshing).toBe(false);
  });

  it("keeps the last snapshot and records the error when a refresh fails", async () => {
    useRepoState.getState().put("/r", snapshot("kept"));
    repoSnapshot.mockRejectedValue({
      code: "not_found",
      message: "gone",
      detail: null,
    });
    await useRepoState.getState().refresh("/r");
    const view = useRepoState.getState().repos["/r"];
    expect(view?.snapshot).toEqual(snapshot("kept"));
    expect(view?.error?.code).toBe("not_found");
  });

  it("does not resurrect a dropped repository", async () => {
    useRepoState.getState().put("/r", snapshot("a"));
    let release: () => void = () => undefined;
    repoSnapshot.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve(snapshot("b")))),
    );
    const pending = useRepoState.getState().refresh("/r");
    useRepoState.getState().drop("/r");
    release();
    await pending;
    expect(useRepoState.getState().repos["/r"]).toBeUndefined();
  });

  it("keeps what did not change, so nothing is drawn or read again", async () => {
    const shown = snapshot("same");
    useRepoState.getState().put("/r", shown);
    repoSnapshot.mockImplementation(() => Promise.resolve(snapshot("same")));
    await useRepoState.getState().refresh("/r");
    const first = useRepoState.getState().repos["/r"];
    expect(first?.snapshot).toBe(shown);
    await useRepoState.getState().refresh("/r");
    const second = useRepoState.getState().repos["/r"];
    expect(second?.remotes).toBe(first?.remotes);
    expect(second?.reads).toBe(2);
  });
});
