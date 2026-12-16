/**
 * The labels of the graph's references, one list per commit: local branches
 * with the remote branches shown in them, remote branches, tags, a detached
 * HEAD (as in the reference).
 */
import type { GraphInfo } from "../../types/generated/GraphInfo";
import type { RefInfo } from "../../types/generated/RefInfo";

export interface Label {
  key: string;
  text: string;
  kind: RefInfo["kind"] | "head";
  current: boolean;
  /** Full names shown on hover, e.g. "refs/heads/test, refs/remotes/origin/test". */
  title: string;
  /**
   * Remotes that have this branch at the same commit, shown as one icon each,
   * as in the reference: a local branch and its upstream (and namesakes on
   * other remotes), or, without an upstream, the remote branches of the same
   * name at the same commit; or one remote branch found on several remotes.
   */
  remotes: string[];
  /** Folder of the other worktree where this local branch is checked out. */
  worktree: string | null;
}

/**
 * The name shown for a reference: remote branches without "origin/", as in
 * the reference (the cloud icon says it is remote; the full name is in the tooltip).
 */
export function shownName(ref: RefInfo): string {
  return ref.kind === "remote" &&
    ref.remote &&
    ref.name.startsWith(`${ref.remote}/`)
    ? ref.name.slice(ref.remote.length + 1)
    : ref.name;
}

export function labelsByCommit(
  info: GraphInfo | null | undefined,
  inWorktrees: Map<string, string>,
): Map<string, Label[]> {
  const map = new Map<string, Label[]>();
  const add = (oid: string, label: Label) => {
    map.set(oid, [...(map.get(oid) ?? []), label]);
  };
  if (!info) return map;
  if (info.head.kind === "detached")
    add(info.head.oid, {
      key: "HEAD",
      text: "HEAD",
      kind: "head",
      current: true,
      title: "HEAD",
      remotes: [],
      worktree: null,
    });
  const order = { local: 0, remote: 1, tag: 2 } as const;
  // Remote branches with the same name on the same commit (two remotes with
  // one URL, e.g. "origin" and "composer") are one label, as in the reference.
  const groupKey = (ref: RefInfo) => `${ref.oid}\n${shownName(ref)}`;
  const groups = new Map<string, RefInfo[]>();
  for (const ref of info.refs) {
    if (ref.kind !== "remote") continue;
    groups.set(groupKey(ref), [...(groups.get(groupKey(ref)) ?? []), ref]);
  }
  // A name found on several commits keeps its remote ("composer/x"), except
  // for origin, so the labels can be told apart.
  const commitsOfName = new Map<string, Set<string>>();
  for (const ref of info.refs) {
    if (ref.kind !== "remote") continue;
    const name = shownName(ref);
    commitsOfName.set(
      name,
      (commitsOfName.get(name) ?? new Set()).add(ref.oid),
    );
  }
  const remoteText = (ref: RefInfo) =>
    (commitsOfName.get(shownName(ref))?.size ?? 0) > 1 &&
    ref.remote !== "origin"
      ? ref.name
      : shownName(ref);
  // Remote branches that a local branch at the same commit tracks are shown
  // in that local branch's label (with their namesakes on other remotes).
  const merged = new Set<string>();
  const byName = new Map(info.refs.map((ref) => [ref.name, ref]));
  const sharedOf = new Map<string, RefInfo[]>();
  for (const ref of info.refs) {
    if (ref.kind !== "local" || !ref.upstream) continue;
    const remote = byName.get(ref.upstream);
    if (remote?.kind !== "remote" || remote.oid !== ref.oid) continue;
    const group = groups.get(groupKey(remote)) ?? [remote];
    for (const member of group) merged.add(member.fullName);
    sharedOf.set(ref.fullName, group);
  }
  // Without an upstream (a branch pushed without -u, or one created from a
  // remote branch by hand), a remote branch of the same name at the same
  // commit is shown in the local label too, as in the reference.
  for (const ref of info.refs) {
    if (ref.kind !== "local" || sharedOf.has(ref.fullName)) continue;
    const group = groups.get(`${ref.oid}\n${ref.name}`);
    if (!group || group.some((member) => merged.has(member.fullName))) continue;
    for (const member of group) merged.add(member.fullName);
    sharedOf.set(ref.fullName, group);
  }
  const shown = new Set<string>();
  [...info.refs]
    .filter((ref) => !merged.has(ref.fullName))
    .sort(
      (a, b) =>
        Number(b.isHead) - Number(a.isHead) ||
        order[a.kind] - order[b.kind] ||
        Number(b.remote === "origin") - Number(a.remote === "origin"),
    )
    .forEach((ref) => {
      if (ref.kind === "remote") {
        const group = groups.get(groupKey(ref)) ?? [ref];
        if (shown.has(groupKey(ref))) return;
        shown.add(groupKey(ref));
        add(ref.oid, {
          key: ref.fullName,
          text: group.length > 1 ? shownName(ref) : remoteText(ref),
          kind: "remote",
          current: false,
          title: group.map((r) => r.fullName).join("\n"),
          remotes: group.map((r) => r.remote ?? ""),
          worktree: null,
        });
        return;
      }
      const shared = sharedOf.get(ref.fullName) ?? [];
      add(ref.oid, {
        key: ref.fullName,
        text: shownName(ref),
        kind: ref.kind,
        current: ref.isHead,
        title: [ref.fullName, ...shared.map((r) => r.fullName)].join("\n"),
        remotes: shared.map((r) => r.remote ?? ""),
        worktree:
          ref.kind === "local" ? (inWorktrees.get(ref.name) ?? null) : null,
      });
    });
  return map;
}
