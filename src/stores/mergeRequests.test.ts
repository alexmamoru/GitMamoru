import { describe, expect, it } from "vitest";

import type { MergeRequest } from "../types/generated/MergeRequest";
import { requestsByBranch } from "./mergeRequests";

describe("merge requests by source branch", () => {
  it("groups the open ones, several per branch when they go to several targets", () => {
    const open = [
      { iid: 1, sourceBranch: "feature", targetBranch: "develop" },
      { iid: 2, sourceBranch: "feature", targetBranch: "prod" },
      { iid: 3, sourceBranch: "hotfix", targetBranch: "prod" },
    ] as MergeRequest[];
    const map = requestsByBranch(open);
    expect(map.get("feature")?.map((mr) => mr.iid)).toEqual([1, 2]);
    expect(map.get("hotfix")?.map((mr) => mr.iid)).toEqual([3]);
    expect(map.has("develop")).toBe(false);
    expect(requestsByBranch(undefined).size).toBe(0);
  });
});
