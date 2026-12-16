import { describe, expect, it } from "vitest";

import type { GraphInfo } from "../../types/generated/GraphInfo";
import type { RefInfo } from "../../types/generated/RefInfo";
import { labelsByCommit } from "./refLabels";

const local = (name: string, oid: string, upstream: string | null = null): RefInfo => ({
  name,
  fullName: `refs/heads/${name}`,
  kind: "local",
  oid,
  isHead: false,
  remote: null,
  upstream,
  ahead: 0,
  behind: 0,
  upstreamGone: false,
});
const remote = (name: string, oid: string): RefInfo => ({
  name,
  fullName: `refs/remotes/${name}`,
  kind: "remote",
  oid,
  isHead: false,
  remote: name.split("/")[0] ?? null,
  upstream: null,
  ahead: 0,
  behind: 0,
  upstreamGone: false,
});
const info = (refs: RefInfo[]) =>
  ({ head: { kind: "unborn", name: "main" }, refs }) as unknown as GraphInfo;
const texts = (refs: RefInfo[]) =>
  [...labelsByCommit(info(refs), new Map()).values()]
    .flat()
    .map((label) => `${label.text} [${label.remotes.join(",")}]`);

describe("graph labels", () => {
  it("shows a remote branch in the label of the local branch tracking it", () => {
    expect(texts([local("feature", "a", "origin/feature"), remote("origin/feature", "a")])).toEqual([
      "feature [origin]",
    ]);
  });

  it("shows a same-name remote branch in the local label without an upstream too", () => {
    expect(texts([local("feature", "a"), remote("origin/feature", "a")])).toEqual(["feature [origin]"]);
  });

  it("keeps them apart on different commits, or with different names", () => {
    expect(texts([local("feature", "a"), remote("origin/feature", "b")])).toEqual([
      "feature []",
      "feature [origin]",
    ]);
    expect(texts([local("feature", "a"), remote("origin/other", "a")])).toEqual([
      "feature []",
      "other [origin]",
    ]);
  });
});
