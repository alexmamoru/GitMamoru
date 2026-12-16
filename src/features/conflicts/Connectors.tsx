/**
 * The strip between panes A and B: each conflict drawn as a band from its
 * place in A to its place in B, as in PhpStorm's merge view, following both
 * panes as they scroll, in the colours of the A and B backgrounds. A side
 * whose part is empty (the code was removed
 * there) narrows the band to a line at that place.
 */
import { useEffect, useRef, useState } from "react";

import { LINE_HEIGHT } from "./CodePane";

export interface Link {
  a: { start: number; count: number };
  b: { start: number; count: number };
  /** The conflict shown now: drawn stronger. */
  current: boolean;
}

const WIDTH = 28;

export function Connectors({
  links,
  scrollA,
  scrollB,
  onSelect,
}: {
  links: Link[];
  scrollA: number;
  scrollB: number;
  onSelect: (index: number) => void;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [height, setHeight] = useState(400);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      setHeight(element.clientHeight || 400);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  const half = WIDTH / 2;
  return (
    <svg
      ref={ref}
      aria-hidden
      className="block min-h-0 w-7 flex-1 shrink-0"
      width={WIDTH}
    >
      {/* The colours of the A and B backgrounds, from one side to the other. */}
      <defs>
        {[
          ["band", 0.15],
          ["band-current", 0.3],
        ].map(([id, opacity]) => (
          <linearGradient key={id} id={`conflict-${String(id)}`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="var(--color-accent)" stopOpacity={opacity} />
            <stop offset="1" stopColor="var(--color-warning)" stopOpacity={opacity} />
          </linearGradient>
        ))}
        <linearGradient id="conflict-edge" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="var(--color-accent)" />
          <stop offset="1" stopColor="var(--color-warning)" />
        </linearGradient>
      </defs>
      {links.map((link, index) => {
        const aTop = link.a.start * LINE_HEIGHT - scrollA;
        const aBottom = aTop + link.a.count * LINE_HEIGHT;
        const bTop = link.b.start * LINE_HEIGHT - scrollB;
        const bBottom = bTop + link.b.count * LINE_HEIGHT;
        // Off the strip on both sides: nothing to draw.
        if (Math.max(aBottom, bBottom) < -2 || Math.min(aTop, bTop) > height + 2)
          return null;
        const path =
          `M0,${aTop} C${half},${aTop} ${half},${bTop} ${WIDTH},${bTop} ` +
          `L${WIDTH},${bBottom} C${half},${bBottom} ${half},${aBottom} 0,${aBottom} Z`;
        return (
          <path
            key={index}
            d={path}
            fill={`url(#conflict-${link.current ? "band-current" : "band"})`}
            stroke="url(#conflict-edge)"
            strokeOpacity={link.current ? 0.7 : 0.35}
            strokeWidth={1}
            className="cursor-pointer"
            onClick={() => {
              onSelect(index);
            }}
          />
        );
      })}
    </svg>
  );
}
