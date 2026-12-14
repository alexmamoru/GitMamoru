import {
  ArrowRight,
  Copy,
  Minus,
  Pencil,
  Plus,
  TriangleAlert,
  Type,
} from "lucide-react";

import type { ChangeKind } from "../../types/generated/ChangeKind";

/** A change as shown in file lists: a Git change kind, untracked, or conflicted. */
export type ChangeMark = ChangeKind | "untracked" | "conflict";

const STYLE: Record<ChangeMark, { Icon: typeof Pencil; className: string }> = {
  modified: { Icon: Pencil, className: "text-warning" },
  typeChanged: { Icon: Type, className: "text-warning" },
  added: { Icon: Plus, className: "text-success" },
  untracked: { Icon: Plus, className: "text-success" },
  deleted: { Icon: Minus, className: "text-danger" },
  renamed: { Icon: ArrowRight, className: "text-accent" },
  copied: { Icon: Copy, className: "text-accent" },
  conflict: { Icon: TriangleAlert, className: "text-danger" },
};

/** Icon of one change: pencil for modified, plus for new, minus for deleted. */
export function ChangeIcon({
  mark,
  title,
}: {
  mark: ChangeMark;
  title?: string;
}) {
  const { Icon, className } = STYLE[mark];
  return (
    <span
      className={`flex w-3.5 shrink-0 justify-center ${className}`}
      title={title}
    >
      <Icon size={12} strokeWidth={2.5} aria-hidden />
    </span>
  );
}

/** Counts per kind of change, e.g. on a folder row: ✎ 2  + 1  − 1. */
export function ChangeSummary({ marks }: { marks: readonly ChangeMark[] }) {
  const counts = new Map<ChangeMark, number>();
  for (const mark of marks) {
    // Untracked files count with added ones, as both are new files.
    const key = mark === "untracked" ? "added" : mark;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const order: ChangeMark[] = [
    "conflict",
    "modified",
    "typeChanged",
    "added",
    "deleted",
    "renamed",
    "copied",
  ];
  return (
    <span className="flex shrink-0 items-center gap-2 text-[11px] text-muted">
      {order
        .filter((mark) => counts.has(mark))
        .map((mark) => (
          <span key={mark} className="flex items-center gap-0.5">
            <ChangeIcon mark={mark} />
            {counts.get(mark)}
          </span>
        ))}
    </span>
  );
}
