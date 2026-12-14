import type { TFunction } from "i18next";

import type { ChangeKind } from "../types/generated/ChangeKind";
import type { Head } from "../types/generated/Head";
import type { Operation } from "../types/generated/Operation";

export function shortOid(oid: string): string {
  return oid.slice(0, 7);
}

export function headLabel(head: Head, t: TFunction): string {
  switch (head.kind) {
    case "branch":
      return head.name;
    case "detached":
      return t("head.detached", { oid: shortOid(head.oid) });
    case "unborn":
      return t("head.unborn", { name: head.name });
  }
}

export function operationLabel(operation: Operation, t: TFunction): string {
  if (operation.kind === "rebase" && operation.step !== null && operation.total !== null) {
    return t("operation.rebaseStep", { step: operation.step, total: operation.total });
  }
  return t(`operation.${operation.kind}`);
}

/** One-letter code shown next to a changed file, as in `git status -s`. */
export const CHANGE_LETTER: Record<ChangeKind, string> = {
  modified: "M",
  typeChanged: "T",
  added: "A",
  deleted: "D",
  renamed: "R",
  copied: "C",
};
