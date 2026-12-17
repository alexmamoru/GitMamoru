/**
 * The views that can be searched with Ctrl+F. The one mounted last is asked:
 * a diff inside a file's history before the history itself.
 */
export interface Finder {
  /** Shows the search field, or selects its text when it is shown. */
  open: () => void;
  step: (direction: 1 | -1) => void;
  /** Hides the search field; `false` when it was not shown. */
  close: () => boolean;
}

const finders: Finder[] = [];

export function registerFinder(finder: Finder): () => void {
  finders.push(finder);
  return () => {
    const index = finders.indexOf(finder);
    if (index !== -1) finders.splice(index, 1);
  };
}

export function currentFinder(): Finder | undefined {
  return finders[finders.length - 1];
}
