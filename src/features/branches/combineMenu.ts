/**
 * Fast-forward, merge and rebase between the checked-out branch and another
 * branch or commit, oriented as the reference does: when the other is a
 * local branch behind the checked-out one, it is that branch that moves
 * ("Fast-forward prod to <current>", "Merge <current> into prod");
 * otherwise the checked-out branch does. Items that would change nothing are
 * disabled. Only the loaded part of the graph is known.
 */
import { operationActions } from "../../app/operationActions";
import type { MenuItem } from "../../components/ui/ContextMenu";
import i18n from "../../i18n";
import { type GraphView, isAncestorOf } from "../../stores/graph";

export interface CombineTarget {
  /** What Git is given: a full ref name or a commit id. */
  ref: string;
  /** What the menu shows. */
  label: string;
  oid: string;
  /** The local branch's name when the target is one. */
  localBranch: string | null;
}

export function combineItems(
  path: string,
  target: CombineTarget,
  current: string | null,
  headOid: string | null,
  pages: GraphView["pages"] | undefined,
  busy: boolean,
): MenuItem[] {
  const t = i18n.t.bind(i18n);
  const branch = current ?? "HEAD";
  const usable = current !== null && !busy && headOid !== target.oid;
  const known = (oid: string) =>
    pages !== undefined &&
    [...pages.values()].some((rows) =>
      rows.some((row) => row.kind === "commit" && row.oid === oid),
    );
  const relation = (ancestor: string, of: string): boolean | null =>
    pages && known(ancestor) && known(of)
      ? isAncestorOf(pages, ancestor, of)
      : null;
  // null: not loaded, so not known; the action is offered and Git decides.
  const targetBehind =
    headOid === null ? false : relation(target.oid, headOid) === true;
  const headBehind = headOid === null ? null : relation(headOid, target.oid);

  if (usable && targetBehind && target.localBranch !== null && current) {
    // The other branch is behind: it is the one that can move forward.
    const other = target.localBranch;
    const forward = () =>
      void operationActions.fastForwardBranch(path, other, current);
    return [
      {
        label: t("operations.menu.fastForward", {
          branch: other,
          target: current,
        }),
        separatorBefore: true,
        onSelect: forward,
      },
      {
        label: t("operations.menu.merge", { source: current, target: other }),
        onSelect: forward,
      },
      {
        label: t("operations.menu.rebase", { branch, onto: target.label }),
      },
    ];
  }
  return [
    {
      label: t("operations.menu.fastForward", {
        branch,
        target: target.label,
      }),
      separatorBefore: true,
      onSelect:
        usable && headBehind !== false
          ? () =>
              void operationActions.fastForward(path, target.ref, target.label)
          : undefined,
    },
    {
      label: t("operations.menu.merge", {
        source: target.label,
        target: branch,
      }),
      onSelect:
        usable && !targetBehind
          ? () => void operationActions.merge(path, target.ref, target.label)
          : undefined,
    },
    {
      label: t("operations.menu.rebase", { branch, onto: target.label }),
      onSelect:
        usable && !targetBehind
          ? () => void operationActions.rebase(path, target.ref, target.label)
          : undefined,
    },
  ];
}
