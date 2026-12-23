import { afterEach, expect, it, vi } from "vitest";

import { ipc } from "../services/ipc";
import { useRepoState } from "../stores/repoState";
import { operationActions } from "./operationActions";

afterEach(() => vi.restoreAllMocks());

it("requests a merge commit for Merge and keeps Fast-forward a separate operation", async () => {
  vi.spyOn(ipc, "undoSnapshot").mockRejectedValue(new Error("No undo snapshot"));
  vi.spyOn(useRepoState.getState(), "refresh").mockResolvedValue(undefined);
  const merge = vi.spyOn(ipc, "opMerge").mockResolvedValue(false);
  const ref = "refs/remotes/origin/prod";

  await expect(operationActions.merge("/repo", ref, "origin/prod")).resolves.toBe(true);
  expect(merge).toHaveBeenNthCalledWith(1, "/repo", ref, "noFastForward");

  await expect(operationActions.fastForward("/repo", ref, "origin/prod")).resolves.toBe(true);
  expect(merge).toHaveBeenNthCalledWith(2, "/repo", ref, "fastForwardOnly");
});
