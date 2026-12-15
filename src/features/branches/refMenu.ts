/** Actions on branches and tags shared by the refs panel and the graph labels. */
import { branchActions } from "../../app/branchActions";
import { syncActions } from "../../app/syncActions";
import { staging } from "../../app/stagingActions";
import { tagActions } from "../../app/tagActions";
import {
  branchWebUrl,
  commitWebUrl,
  repositoryWebUrl,
} from "../../utils/remoteLinks";
import { operationActions } from "../../app/operationActions";
import { branchesInOtherWorktrees, useRepoState } from "../../stores/repoState";
import { openRepository } from "../../app/repositoryActions";
import { compareWithHead, useCompare } from "../../stores/compare";
import { useTagDialogs } from "../../stores/tagDialogs";
import type { MenuItem } from "../../components/ui/ContextMenu";
import i18n from "../../i18n";
import { useBranchDialogs } from "../../stores/branchDialogs";
import { useSyncDialogs } from "../../stores/syncDialogs";
import type { PullMode } from "../../types/generated/PullMode";
import type { RefInfo } from "../../types/generated/RefInfo";
import { useGitlab } from "../../stores/gitlab";
import { isAncestorOf, useGraph } from "../../stores/graph";
import { useReleases } from "../../stores/releases";
import { mergeRequestItem } from "../merge-requests/mergeRequestMenu";
import { taskMenuItems } from "../trackers/taskMenu";

/** Double click: check out a local branch, or a remote one as a local branch. */
export function activateRef(path: string, info: RefInfo) {
  // A branch checked out in another worktree opens that worktree (WT-4, WT-5).
  const worktree =
    info.kind === "local"
      ? branchesInOtherWorktrees(
          useRepoState.getState().repos[path]?.worktrees,
        ).get(info.name)
      : undefined;
  if (worktree) void openRepository(worktree);
  else if (info.kind === "local" && !info.isHead)
    void branchActions.checkout(path, info.name);
  else if (info.kind === "remote" && info.remote)
    void branchActions.checkoutRemote(path, info.name, info.remote);
}

/**
 * "Create release from tag…" (GL-REL-2): for a repository linked to a GitLab
 * project; the release of a tag that has one is shown instead.
 */
function releaseItem(path: string, tag: string): MenuItem {
  const t = i18n.t.bind(i18n);
  const linked = Boolean(useGitlab.getState().repos[path]?.link);
  const known = useReleases
    .getState()
    .lists[path]?.items.some((release) => release.tagName === tag);
  return known
    ? {
        label: t("releases.showRelease"),
        onSelect: () => {
          useReleases.getState().show(path, tag);
        },
      }
    : {
        label: t("releases.fromTag"),
        onSelect: linked
          ? () => {
              useReleases.getState().openDialog(path, tag);
            }
          : undefined,
      };
}

/** The context menu of a branch or tag in the refs panel: its actions, then copying. */
export function refMenuItems(path: string, info: RefInfo): MenuItem[] {
  return [...refActions(path, info), ...refCopyItems(path, info)];
}

/** Copy the name, and links to the branch and its commit on the remote's web site. */
function refCopyItems(path: string, info: RefInfo): MenuItem[] {
  const t = i18n.t.bind(i18n);
  const remotes = useRepoState.getState().repos[path]?.remotes ?? [];
  const remoteName =
    info.remote ??
    info.upstream?.split("/")[0] ??
    remotes.find((r) => r.name === "origin")?.name ??
    remotes[0]?.name;
  const remote = remotes.find((r) => r.name === remoteName);
  const web = remote?.fetchUrl ? repositoryWebUrl(remote.fetchUrl) : null;
  const branch =
    info.kind === "remote" && info.remote
      ? info.name.slice(info.remote.length + 1)
      : info.kind === "local"
        ? info.name
        : null;
  const items: MenuItem[] = [];
  if (info.kind !== "tag") {
    items.push({
      label: t("graph.menu.copyBranchName"),
      separatorBefore: true,
      onSelect: () => {
        staging.copyText(info.name, t("graph.copied"));
      },
    });
  }
  if (web && branch && remoteName) {
    items.push({
      label: t("graph.menu.copyBranchLink", {
        name: `${remoteName}/${branch}`,
      }),
      onSelect: () => {
        staging.copyText(branchWebUrl(web, branch), t("graph.copied"));
      },
    });
  }
  if (web && remoteName) {
    items.push({
      label: t("graph.menu.copyCommitLink", { remote: remoteName }),
      onSelect: () => {
        staging.copyText(commitWebUrl(web, info.oid), t("graph.copied"));
      },
    });
  }
  return items;
}

/**
 * The pull modes of a local branch with an upstream. The checked-out branch
 * has the three modes; another branch can only be fast-forwarded, as there is
 * no working tree to merge or rebase in.
 */
function pullItems(path: string, info: RefInfo): MenuItem[] | undefined {
  if (!info.upstream || info.upstreamGone) return undefined;
  const t = i18n.t.bind(i18n);
  const modes: PullMode[] = ["merge", "fastForwardOnly", "rebase"];
  return modes.map((mode) => ({
    label: t(`sync.pullModes.${mode}`),
    onSelect: info.isHead
      ? () => void syncActions.pull(path, mode)
      : mode === "fastForwardOnly"
        ? () => void syncActions.pullBranch(path, info.name)
        : undefined,
  }));
}

function refActions(path: string, info: RefInfo): MenuItem[] {
  const t = i18n.t.bind(i18n);
  const openDialog = useBranchDialogs.getState().open;
  const openSync = useSyncDialogs.getState().open;
  const activate = (ref: RefInfo) => {
    activateRef(path, ref);
  };
  // Merge and rebase with the current branch, as in the reference.
  const head = useRepoState.getState().repos[path]?.snapshot?.head;
  const current = head?.kind === "branch" ? head.name : null;
  const busy = Boolean(
    useRepoState.getState().repos[path]?.snapshot?.info.operation,
  );
  const usable = current !== null && !info.isHead && !busy;
  // As in the commit menu: fast-forward only when HEAD is behind the branch;
  // merge and rebase not onto a branch HEAD already contains. Only the
  // loaded part of the graph is known; unknown counts as "maybe".
  const pages = useGraph.getState().graphs[path]?.pages;
  const headOid = head && head.kind !== "unborn" ? head.oid : null;
  const known = Boolean(
    pages &&
    headOid &&
    [...pages.values()].some((rows) =>
      rows.some((row) => row.kind === "commit" && row.oid === info.oid),
    ),
  );
  const ahead =
    !known ||
    (pages && headOid ? isAncestorOf(pages, headOid, info.oid) : true);
  const contained =
    known && pages && headOid ? isAncestorOf(pages, info.oid, headOid) : false;
  const combine: MenuItem[] = [
    {
      label: t("operations.menu.fastForward", {
        branch: current ?? "HEAD",
        target: info.name,
      }),
      separatorBefore: true,
      onSelect:
        usable && ahead
          ? () =>
              void operationActions.fastForward(path, info.fullName, info.name)
          : undefined,
    },
    {
      label: t("operations.menu.merge", {
        source: info.name,
        target: current ?? "HEAD",
      }),
      onSelect:
        usable && !contained
          ? () => void operationActions.merge(path, info.fullName, info.name)
          : undefined,
    },
    {
      label: t("operations.menu.rebase", {
        branch: current ?? "HEAD",
        onto: info.name,
      }),
      onSelect:
        usable && !contained
          ? () => void operationActions.rebase(path, info.fullName, info.name)
          : undefined,
    },
    // Comparison with the checked-out branch, and of a branch with its upstream (CMP-1).
    {
      label: t("compare.menu.withCurrent", { name: current ?? "HEAD" }),
      onSelect: info.isHead
        ? undefined
        : () => {
            compareWithHead(path, info.fullName, info.name, { name: current });
          },
    },
    ...(info.kind === "local" && info.upstream
      ? [
          {
            label: t("compare.menu.withUpstream", { name: info.upstream }),
            onSelect: () => {
              useCompare.getState().open(path, {
                base: `refs/remotes/${info.upstream ?? ""}`,
                baseLabel: info.upstream ?? "",
                target: info.fullName,
                targetLabel: info.name,
              });
            },
          },
        ]
      : []),
  ];
  const createHere = {
    label: t("branches.menu.createHere"),
    onSelect: () => {
      openDialog(path, {
        kind: "create",
        start: info.fullName,
        startLabel: info.name,
      });
    },
  };
  if (info.kind === "local") {
    return [
      {
        label: t("branches.menu.checkout"),
        onSelect: info.isHead
          ? undefined
          : () => {
              activate(info);
            },
      },
      createHere,
      ...combine,
      {
        label: t("sync.menu.push"),
        separatorBefore: true,
        onSelect: () => void syncActions.push(path, info.name),
      },
      {
        label: t("sync.menu.pull"),
        children: pullItems(path, info),
      },
      mergeRequestItem(path, info.name),
      ...taskMenuItems(info.name),
      {
        label: t("branches.menu.rename"),
        separatorBefore: true,
        onSelect: () => {
          openDialog(path, { kind: "rename", name: info.name });
        },
      },
      {
        label: t("branches.menu.delete"),
        onSelect: info.isHead
          ? undefined
          : () => {
              openDialog(path, {
                kind: "delete",
                name: info.name,
                force: false,
              });
            },
      },
      {
        label: t("branches.menu.setUpstream"),
        separatorBefore: true,
        onSelect: () => {
          openDialog(path, {
            kind: "upstream",
            branch: info.name,
            current: info.upstream,
          });
        },
      },
      {
        label: t("branches.menu.unsetUpstream"),
        onSelect: info.upstream
          ? () => void branchActions.unsetUpstream(path, info.name)
          : undefined,
      },
    ];
  }
  if (info.kind === "remote") {
    return [
      {
        label: t("branches.menu.checkoutRemote"),
        onSelect: () => {
          activate(info);
        },
      },
      createHere,
      ...combine,
      ...taskMenuItems(info.name),
      {
        label: t("sync.menu.deleteRemote"),
        separatorBefore: true,
        onSelect: info.remote
          ? () => {
              const remote = info.remote ?? "";
              openSync(path, {
                kind: "deleteRemoteBranch",
                remote,
                branch: info.name.slice(remote.length + 1),
              });
            }
          : undefined,
      },
    ];
  }
  const openTag = useTagDialogs.getState().open;
  const remotes = useRepoState.getState().repos[path]?.remotes ?? [];
  return [
    {
      label: t("branches.menu.checkoutTag"),
      onSelect: () => {
        openDialog(path, { kind: "detach", oid: info.oid });
      },
    },
    createHere,
    ...combine,
    {
      label: t("tags.menu.details"),
      separatorBefore: true,
      onSelect: () => {
        openTag(path, { kind: "details", name: info.name });
      },
    },
    releaseItem(path, info.name),
    {
      label: t("tags.menu.copyName"),
      onSelect: () => {
        staging.copyText(info.name, t("tags.copied"));
      },
    },
    ...remotes.map((remote, index) => ({
      label: t("tags.menu.push", { remote: remote.name }),
      separatorBefore: index === 0,
      onSelect: () => void tagActions.push(path, remote.name, info.name),
    })),
    {
      label: t("tags.menu.delete"),
      danger: true,
      separatorBefore: true,
      onSelect: () => {
        openTag(path, { kind: "delete", name: info.name });
      },
    },
    ...remotes.map((remote) => ({
      label: t("tags.menu.deleteRemote", { remote: remote.name }),
      danger: true,
      onSelect: () => {
        openTag(path, {
          kind: "deleteRemote",
          name: info.name,
          remote: remote.name,
        });
      },
    })),
  ];
}

/**
 * What only a branch or tag can do, added below the commit menu when a label
 * on the graph is right-clicked: push, pull, rename and upstream of a local
 * branch; details and pushing of a tag.
 */
export function refExtraItems(path: string, info: RefInfo): MenuItem[] {
  const t = i18n.t.bind(i18n);
  const openDialog = useBranchDialogs.getState().open;
  if (info.kind === "local") {
    return [
      {
        label: t("sync.menu.push"),
        separatorBefore: true,
        onSelect: () => void syncActions.push(path, info.name),
      },
      {
        label: t("sync.menu.pull"),
        children: pullItems(path, info),
      },
      {
        label: t("branches.menu.rename"),
        onSelect: () => {
          openDialog(path, { kind: "rename", name: info.name });
        },
      },
      {
        label: t("branches.menu.setUpstream"),
        onSelect: () => {
          openDialog(path, {
            kind: "upstream",
            branch: info.name,
            current: info.upstream,
          });
        },
      },
      {
        label: t("branches.menu.unsetUpstream"),
        onSelect: info.upstream
          ? () => void branchActions.unsetUpstream(path, info.name)
          : undefined,
      },
    ];
  }
  if (info.kind === "tag") {
    const openTag = useTagDialogs.getState().open;
    const remotes = useRepoState.getState().repos[path]?.remotes ?? [];
    return [
      {
        label: t("tags.menu.details"),
        separatorBefore: true,
        onSelect: () => {
          openTag(path, { kind: "details", name: info.name });
        },
      },
      releaseItem(path, info.name),
      ...remotes.map((remote) => ({
        label: t("tags.menu.push", { remote: remote.name }),
        onSelect: () => void tagActions.push(path, remote.name, info.name),
      })),
      ...remotes.map((remote) => ({
        label: t("tags.menu.deleteRemote", { remote: remote.name }),
        danger: true,
        onSelect: () => {
          openTag(path, {
            kind: "deleteRemote",
            name: info.name,
            remote: remote.name,
          });
        },
      })),
    ];
  }
  return [];
}
