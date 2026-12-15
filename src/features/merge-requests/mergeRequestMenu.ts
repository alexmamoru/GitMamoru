/**
 * The merge request item of branch and commit menus, as in the reference:
 * "Push and start a merge request", or "Open merge request !n" when the
 * branch already has an open one (GL-MR-2).
 */
import { useMrDialogs } from "../../app/mergeRequestActions";
import { syncActions } from "../../app/syncActions";
import type { MenuItem } from "../../components/ui/ContextMenu";
import i18n from "../../i18n";
import { useGitlab } from "../../stores/gitlab";
import { useGraph } from "../../stores/graph";
import { mergeRequestsOf, useMergeRequests } from "../../stores/mergeRequests";

export function mergeRequestItem(
  path: string,
  branch: string | null,
): MenuItem {
  const t = i18n.t.bind(i18n);
  const link = useGitlab.getState().repos[path]?.link;
  if (!branch || !link)
    return {
      label: t("graph.menu.pushAndRequest", { branch: branch ?? "HEAD" }),
      separatorBefore: true,
    };
  const existing = mergeRequestsOf(
    useMergeRequests.getState().lists[path],
    branch,
  ).find((mr) => mr.state === "opened");
  if (existing)
    return {
      label: t("mergeRequests.openExisting", { iid: existing.iid }),
      separatorBefore: true,
      onSelect: () => {
        useMergeRequests.getState().show(path, existing.iid);
      },
    };
  const refs = useGraph.getState().graphs[path]?.info?.refs ?? [];
  const pushed = refs.some(
    (ref) => ref.kind === "remote" && ref.name === `${link.remote}/${branch}`,
  );
  return {
    label: pushed
      ? t("mergeRequests.startFrom", { branch })
      : t("graph.menu.pushAndRequest", { branch }),
    separatorBefore: true,
    onSelect: () => {
      if (!pushed) void syncActions.push(path, branch);
      useMrDialogs.getState().open(path, { kind: "create", source: branch });
    },
  };
}
