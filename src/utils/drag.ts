/**
 * Turns off text selection in the whole window while a divider is dragged,
 * and keeps the resize cursor even when the pointer leaves the divider.
 * Returns the function that ends the drag.
 */
export function beginDrag(cursor: "col-resize" | "row-resize"): () => void {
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
