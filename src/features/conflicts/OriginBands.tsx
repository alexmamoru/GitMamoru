/** Output bands and legend for the origin of edited lines. */
import { useTranslation } from "react-i18next";

import type { Band } from "./OutputEditor";
import { Pencil } from "lucide-react";

import type { LineOrigin, Origin } from "./provenance";

const STYLE: Record<Origin, Omit<Band, "start" | "count">> = {
  a: { tone: "bg-accent/15", letter: "A" },
  b: { tone: "bg-warning/15", letter: "B" },
  both: { tone: "bg-fg/5", letter: "=" },
  aModified: { tone: "bg-accent/15", letter: "A", edited: true },
  bModified: { tone: "bg-warning/15", letter: "B", edited: true },
  new: { tone: "bg-success/15", letter: "+" },
  unresolved: { tone: "bg-[#9b4dca]/25" },
};

/** Consecutive lines of one origin become one band. */
export function originBands(origins: readonly (LineOrigin | null)[]): Band[] {
  const bands: Band[] = [];
  origins.forEach((item, line) => {
    if (item === null) return;
    const last = bands.at(-1);
    const style = STYLE[item.origin];
    if (
      last &&
      last.start + last.count === line &&
      last.letter === style.letter &&
      last.tone === style.tone &&
      last.edited === style.edited
    ) {
      last.count++;
      return;
    }
    bands.push({ start: line, count: 1, ...style });
  });
  return bands;
}

/** What the colours and letters of the output mean. */
export function OriginLegend() {
  const { t } = useTranslation();
  const items: [Origin, string][] = [
    ["a", "A"],
    ["b", "B"],
    ["aModified", "A"],
    ["bModified", "B"],
    ["new", "+"],
  ];
  return (
    <span className="flex min-w-0 items-center gap-2 overflow-hidden text-muted">
      {items.map(([origin, letter]) => (
        <span
          key={origin}
          className="flex items-center gap-1"
          title={t(`conflicts.origins.${origin}Hint`)}
        >
          <span
            className={`flex items-center gap-0.5 rounded px-1 font-mono ${STYLE[origin].tone}`}
          >
            {letter}
            {STYLE[origin].edited ? <Pencil size={9} aria-hidden /> : null}
          </span>
          {t(`conflicts.origins.${origin}`)}
        </span>
      ))}
    </span>
  );
}
