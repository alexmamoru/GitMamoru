/** Output bands and legend for the origin of edited lines. */
import { useTranslation } from "react-i18next";

import type { Band } from "./OutputEditor";
import type { Origin } from "./provenance";

const STYLE: Record<Origin, Omit<Band, "start" | "count">> = {
  a: { tone: "bg-accent/15", letter: "A" },
  b: { tone: "bg-warning/15", letter: "B" },
  both: { tone: "bg-fg/5", letter: "=" },
  aModified: { tone: "bg-accent/10", letter: "A*", pattern: "var(--color-accent)" },
  bModified: { tone: "bg-warning/10", letter: "B*", pattern: "var(--color-warning)" },
  new: { tone: "bg-success/15", letter: "+" },
  unresolved: { tone: "bg-[#9b4dca]/25" },
};

/** Consecutive lines of one origin become one band. */
export function originBands(origins: readonly (Origin | null)[]): Band[] {
  const bands: Band[] = [];
  origins.forEach((origin, line) => {
    if (origin === null) return;
    const last = bands.at(-1);
    const style = STYLE[origin];
    if (last && last.start + last.count === line && last.letter === style.letter && last.tone === style.tone) {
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
    ["aModified", "A*"],
    ["bModified", "B*"],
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
            className={`rounded px-1 font-mono ${STYLE[origin].tone}`}
            style={
              STYLE[origin].pattern
                ? { backgroundImage: stripes(STYLE[origin].pattern) }
                : undefined
            }
          >
            {letter}
          </span>
          {t(`conflicts.origins.${origin}`)}
        </span>
      ))}
    </span>
  );
}

/** Diagonal stripes of a colour, for lines taken from a side and changed. */
export function stripes(colour: string): string {
  return `repeating-linear-gradient(135deg, color-mix(in srgb, ${colour} 28%, transparent) 0 3px, transparent 3px 8px)`;
}
