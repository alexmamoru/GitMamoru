/** Room left beside a match that was scrolled to sideways, in pixels. */
const MARGIN = 48;

/** How far `box` must scroll sideways for `element` to be in sight; 0 when it is. */
export function inlineOffset(element: HTMLElement, box: HTMLElement): number {
  const inner = element.getBoundingClientRect();
  const outer = box.getBoundingClientRect();
  if (inner.left < outer.left) return inner.left - outer.left - MARGIN;
  if (inner.right > outer.right) return inner.right - outer.right + MARGIN;
  return 0;
}

export function revealInline(element: HTMLElement, box: HTMLElement | null) {
  if (box) box.scrollLeft += inlineOffset(element, box);
}
