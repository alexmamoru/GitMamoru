/**
 * A thin strip beside the output with a mark for every conflict, where it is
 * in the file, as in PhpStorm: unresolved ones in the conflict colour,
 * resolved ones green; the current one framed. A click goes to it.
 */
export interface StripMark {
  start: number;
  count: number;
  resolved: boolean;
  current: boolean;
  /** The conflict to go to, when known. */
  index: number | null;
}

export function MarkerStrip({
  marks,
  lines,
  label,
  onSelect,
}: {
  marks: StripMark[];
  lines: number;
  label: string;
  onSelect: (index: number) => void;
}) {
  const total = Math.max(1, lines);
  return (
    <div
      aria-label={label}
      className="relative w-2.5 shrink-0 border-l border-subtle bg-surface"
    >
      {marks.map((mark, i) => (
        <button
          key={`${String(mark.start)}-${String(i)}`}
          type="button"
          tabIndex={-1}
          aria-label={label}
          className={`absolute inset-x-0.5 min-h-[3px] rounded-sm ${mark.resolved ? "bg-success/70" : "bg-[#9b4dca]"} ${mark.current ? "ring-1 ring-fg" : ""}`}
          style={{
            top: `${String((mark.start / total) * 100)}%`,
            height: `${String((Math.max(1, mark.count) / total) * 100)}%`,
          }}
          onClick={() => {
            if (mark.index !== null) onSelect(mark.index);
          }}
        />
      ))}
    </div>
  );
}
