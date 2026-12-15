/** The plan of an interactive rebase as edited in the UI (MERGE-3). */
import type { PlanCommit } from "../../types/generated/PlanCommit";
import type { RebaseAction } from "../../types/generated/RebaseAction";
import type { RebaseStep } from "../../types/generated/RebaseStep";

export interface PlanItem extends PlanCommit {
  action: RebaseAction;
  /** The new first line of a reworded commit; the rest of the message stays. */
  newSummary: string;
}

/** Moves the item `oid` to position `to` (clamped to the list). */
export function moveItem(list: PlanItem[], oid: string, to: number) {
  const from = list.findIndex((item) => item.oid === oid);
  const target = Math.max(0, Math.min(list.length - 1, to));
  if (from < 0 || from === target) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item) next.splice(target, 0, item);
  return next;
}

/** The message of a reworded commit: the new first line and the old body. */
export function rewordMessage(item: PlanItem): string {
  const body = item.message.split("\n").slice(1).join("\n").trim();
  const summary = item.newSummary.trim();
  return body ? `${summary}\n\n${body}` : summary;
}

/** Steps for the backend, oldest first; `items` are shown newest first. */
export function toSteps(items: PlanItem[]): RebaseStep[] {
  return [...items].reverse().map((item) => ({
    oid: item.oid,
    action: item.action,
    message: item.action === "reword" ? rewordMessage(item) : null,
  }));
}

/** Why the plan cannot run, or `null`. */
export function firstKeptError(
  items: PlanItem[],
): "squashFirst" | "emptyMessage" | null {
  let kept = false;
  for (const item of [...items].reverse()) {
    if (item.action === "reword" && !item.newSummary.trim())
      return "emptyMessage";
    if (item.action === "squash" || item.action === "fixup") {
      if (!kept) return "squashFirst";
    } else if (item.action !== "drop") kept = true;
  }
  return null;
}
