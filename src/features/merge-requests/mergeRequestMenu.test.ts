import { beforeEach, describe, expect, it } from "vitest";

import { useHosting } from "../../stores/hosting";
import { useGraph } from "../../stores/graph";
import { useMergeRequests } from "../../stores/mergeRequests";
import type { MergeRequest } from "../../types/generated/MergeRequest";
import { mergeRequestItem } from "./mergeRequestMenu";

const path = "/r";

beforeEach(() => {
  useHosting.setState({
    repos: { [path]: { link: { remote: "origin" } } },
  } as unknown as Parameters<typeof useHosting.setState>[0]);
  useGraph.setState({
    graphs: {
      [path]: {
        info: { refs: [{ kind: "remote", name: "origin/feature" }] },
      },
    },
  } as unknown as Parameters<typeof useGraph.setState>[0]);
  useMergeRequests.setState({ open: {} });
});

describe("the merge request item of branch menus", () => {
  it("goes from the checked-out branch into the branch clicked", () => {
    expect(mergeRequestItem(path, "prod", "feature").label).toBe(
      "Start a merge request to prod from feature",
    );
  });

  it("goes from the checked-out branch itself into the default one", () => {
    expect(mergeRequestItem(path, "feature", "feature").label).toBe(
      "Start a merge request from feature",
    );
  });

  it("pushes first a branch that is not on the remote", () => {
    expect(mergeRequestItem(path, "prod", "local-only").label).toMatch(
      /^Push local-only/,
    );
  });

  it("opens the existing merge request into that branch", () => {
    useMergeRequests.setState({
      open: {
        [path]: [
          { iid: 7, sourceBranch: "feature", targetBranch: "prod" },
        ] as MergeRequest[],
      },
    });
    expect(mergeRequestItem(path, "prod", "feature").label).toBe(
      "Open merge request !7",
    );
    // Into another branch it is a new one.
    expect(mergeRequestItem(path, "develop", "feature").label).toBe(
      "Start a merge request to develop from feature",
    );
  });
});
