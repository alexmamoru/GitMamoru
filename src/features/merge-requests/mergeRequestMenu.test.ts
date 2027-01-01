import { beforeEach, describe, expect, it } from "vitest";

import { useHosting } from "../../stores/hosting";
import { useGraph } from "../../stores/graph";
import { useMergeRequests } from "../../stores/mergeRequests";
import { useRepoState } from "../../stores/repoState";
import type { MergeRequest } from "../../types/generated/MergeRequest";
import type { RefInfo } from "../../types/generated/RefInfo";
import { refMenuItems } from "../branches/refMenu";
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

  it("pushes first a branch with commits that are not on the remote", () => {
    const withLocal = (local: Partial<RefInfo>) => {
      useGraph.setState({
        graphs: {
          [path]: {
            info: {
              refs: [
                { kind: "remote", name: "origin/feature", oid: "a" },
                { kind: "local", name: "feature", oid: "b", ...local },
              ],
            },
          },
        },
      } as unknown as Parameters<typeof useGraph.setState>[0]);
      return mergeRequestItem(path, "prod", "feature").label;
    };
    const push = "Push feature and start a merge request to prod";
    const start = "Start a merge request to prod from feature";
    const upstream = "origin/feature";
    expect(withLocal({ upstream, ahead: 1, behind: 0 })).toBe(push);
    expect(withLocal({ upstream, ahead: 1, behind: 2 })).toBe(push);
    // Only behind, or the same commit: nothing to push.
    expect(withLocal({ upstream, ahead: 0, behind: 2 })).toBe(start);
    expect(withLocal({ oid: "a", upstream: null })).toBe(start);
    // The counts of another upstream say nothing about origin/feature.
    expect(withLocal({ upstream: "origin/prod", ahead: 0 })).toBe(push);
    expect(withLocal({ upstream: null, ahead: null })).toBe(push);
  });

  it("is in the menu of a remote branch in the refs panel", () => {
    useRepoState.setState({
      repos: {
        [path]: {
          snapshot: {
            head: { kind: "branch", name: "local-only", oid: "a" },
            info: { operation: null },
          },
        },
      },
    } as unknown as Parameters<typeof useRepoState.setState>[0]);
    const develop: RefInfo = {
      fullName: "refs/remotes/origin/develop",
      name: "origin/develop",
      kind: "remote",
      oid: "b",
      remote: "origin",
      upstream: null,
      ahead: null,
      behind: null,
      upstreamGone: false,
      isHead: false,
    };
    expect(refMenuItems(path, develop).map((item) => item.label)).toContain(
      "Push local-only and start a merge request to develop",
    );
  });

  it("names the branches also without a connected account", () => {
    useHosting.setState({ repos: {} });
    const item = mergeRequestItem(path, "prod", "feature");
    expect(item.label).toBe("Push feature and start a merge request to prod");
    expect(item.onSelect).toBeUndefined();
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
