/**
 * The merge request item of branch and commit menus, as in the reference:
 * from the checked-out branch into the branch clicked ("Start a merge
 * request to prod from feature"), or from the branch itself into the default
 * one when it is the checked-out branch; "Push … and start" when the source
 * or its newest commits are not on the remote yet; "Open merge request !n" when it already has an
 * open one into that branch (GL-MR-2).
 */
import {
  missingOnRemote,
  pushForRequest,
  useMrDialogs,
} from "../../app/mergeRequestActions";
import type { MenuItem } from "../../components/ui/ContextMenu";
import { useHosting } from "../../stores/hosting";
import { useGraph } from "../../stores/graph";
import { useMergeRequests } from "../../stores/mergeRequests";
import { requestRef } from "../hosting/providers";
import { hostingT } from "../hosting/useHostingT";

export function mergeRequestItem(
  path: string,
  clicked: string | null,
  current: string | null,
): MenuItem {
  const t = hostingT(path);
  const link = useHosting.getState().repos[path]?.link;
  // Into the branch clicked, from the checked-out one; or, on the
  // checked-out branch (or detached), from it into the default branch.
  const into = clicked !== null && current !== null && clicked !== current;
  const source = into ? current : (clicked ?? current);
  const target = into ? clicked : null;
  if (!source || !link)
    return {
      label:
        source && target
          ? t("mergeRequests.pushAndStartInto", { source, target })
          : t("graph.menu.pushAndRequest", { branch: source ?? "HEAD" }),
      separatorBefore: true,
    };
  const existing = (useMergeRequests.getState().open[path] ?? []).find(
    (mr) =>
      mr.sourceBranch === source &&
      (target === null || mr.targetBranch === target),
  );
  if (existing)
    return {
      label: t("mergeRequests.openExisting", {
        ref: requestRef(link.provider, existing.iid),
      }),
      separatorBefore: true,
      onSelect: () => {
        useMergeRequests.getState().show(path, existing.iid);
      },
    };
  const refs = useGraph.getState().graphs[path]?.info?.refs ?? [];
  const pushed = missingOnRemote(refs, link.remote, source) === null;
  const label = target
    ? pushed
      ? t("mergeRequests.startInto", { source, target })
      : t("mergeRequests.pushAndStartInto", { source, target })
    : pushed
      ? t("mergeRequests.startFrom", { branch: source })
      : t("graph.menu.pushAndRequest", { branch: source });
  return {
    label,
    separatorBefore: true,
    onSelect: () => {
      if (!pushed) void pushForRequest(path, source);
      useMrDialogs.getState().open(path, { kind: "create", source, target });
    },
  };
}
