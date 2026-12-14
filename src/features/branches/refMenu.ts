/** Actions on branches and tags shared by the refs panel and the graph labels. */
import { branchActions } from "../../app/branchActions";
import { syncActions } from "../../app/syncActions";
import { staging } from "../../app/stagingActions";
import { tagActions } from "../../app/tagActions";
import { operationActions } from "../../app/operationActions";
import { useRepoState } from "../../stores/repoState";
import { useTagDialogs } from "../../stores/tagDialogs";
import type { MenuItem } from "../../components/ui/ContextMenu";
import i18n from "../../i18n";
import { useBranchDialogs } from "../../stores/branchDialogs";
import { useSyncDialogs } from "../../stores/syncDialogs";
import type { RefInfo } from "../../types/generated/RefInfo";

/** Double click: check out a local branch, or a remote one as a local branch. */
export function activateRef(path: string, info: RefInfo) {
  if (info.kind === "local" && !info.isHead)
    void branchActions.checkout(path, info.name);
  else if (info.kind === "remote" && info.remote)
    void branchActions.checkoutRemote(path, info.name, info.remote);
}

/** The context menu of a branch or tag, in the refs panel and on graph labels. */
export function refMenuItems(path: string, info: RefInfo): MenuItem[] {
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
  const combine: MenuItem[] = [
    {
      label: t("operations.menu.merge", {
        source: info.name,
        target: current ?? "HEAD",
      }),
      separatorBefore: true,
      onSelect: usable
        ? () => void operationActions.merge(path, info.fullName, info.name)
        : undefined,
    },
    {
      label: t("operations.menu.rebase", {
        branch: current ?? "HEAD",
        onto: info.name,
      }),
      onSelect: usable
        ? () => void operationActions.rebase(path, info.fullName, info.name)
        : undefined,
    },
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
        onSelect:
          info.isHead && info.upstream
            ? () => void syncActions.pull(path)
            : undefined,
      },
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
