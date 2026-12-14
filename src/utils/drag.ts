/**
 * Turns off text selection in the whole window while something is dragged,
 * and keeps the drag cursor even when the pointer leaves the dragged element.
 * Returns the function that ends the drag.
 */
export function beginDrag(
  cursor: "col-resize" | "row-resize" | "grabbing",
): () => void {
  window.getSelection()?.removeAllRanges();
  const style = document.body.style;
  const previous = { userSelect: style.userSelect, cursor: style.cursor };
  style.userSelect = "none";
  style.cursor = cursor;
  return () => {
    style.userSelect = previous.userSelect;
    style.cursor = previous.cursor;
  };
}
