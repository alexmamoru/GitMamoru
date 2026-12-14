import type { KeyboardEvent } from "react";

/**
 * Keyboard navigation of a list of rows marked with `data-row`
 * (`data-row="file"` or `data-row="folder"`):
 * - Up and Down move between rows; reaching a file opens it (clicks it);
 * - Home and End go to the first and last row;
 * - Enter opens the focused row (a folder opens or closes).
 * Folders handle Left and Right themselves. Rows have `tabIndex={-1}`; the
 * list itself is the tab stop.
 */
export function onRowListKeyDown(event: KeyboardEvent<HTMLElement>) {
  const rows = [
    ...event.currentTarget.querySelectorAll<HTMLElement>("[data-row]"),
  ];
  if (rows.length === 0) return;
  const active =
    document.activeElement instanceof HTMLElement
      ? document.activeElement.closest<HTMLElement>("[data-row]")
      : null;
  const index = active ? rows.indexOf(active) : -1;
  let target: HTMLElement | undefined;
  switch (event.key) {
    case "ArrowDown":
      target = rows[Math.min(index + 1, rows.length - 1)];
      break;
    case "ArrowUp":
      target = rows[Math.max(index - 1, 0)];
      break;
    case "Home":
      target = rows[0];
      break;
    case "End":
      target = rows[rows.length - 1];
      break;
    case "Enter":
      if (active && event.target === active) {
        event.preventDefault();
        active.click();
      }
      return;
    default:
      return;
  }
  if (!target) return;
  event.preventDefault();
  target.focus();
  target.scrollIntoView({ block: "nearest" });
  if (target !== active && target.dataset.row === "file") target.click();
}
