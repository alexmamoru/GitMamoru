/** Multiple selection in a list, as in file managers: Ctrl toggles, Shift selects a range. */

export interface Selection {
  paths: ReadonlySet<string>;
  /** Where a Shift range starts: the last row clicked without Shift. */
  anchor: string | null;
}

export const EMPTY_SELECTION: Selection = { paths: new Set(), anchor: null };

/**
 * The selection after a click on `path`. `order` is the list in display order.
 * Ctrl adds or removes one row; Shift selects from the anchor to the row
 * (Ctrl+Shift adds that range); a plain click selects the row alone.
 */
export function clickSelection(
  current: Selection,
  path: string,
  order: readonly string[],
  modifiers: { ctrl: boolean; shift: boolean },
): Selection {
  if (modifiers.shift && current.anchor !== null) {
    const from = order.indexOf(current.anchor);
    const to = order.indexOf(path);
    if (from !== -1 && to !== -1) {
      const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
      const paths = new Set(modifiers.ctrl ? current.paths : []);
      for (const p of range) paths.add(p);
      return { paths, anchor: current.anchor };
    }
  }
  if (modifiers.ctrl) {
    const paths = new Set(current.paths);
    if (!paths.delete(path)) paths.add(path);
    return { paths, anchor: path };
  }
  return { paths: new Set([path]), anchor: path };
}
