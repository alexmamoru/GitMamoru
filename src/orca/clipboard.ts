/**
 * Plugin frames may not use the asynchronous clipboard; the old copy command
 * still works during a click or a key press.
 */
function writeText(text: string): Promise<void> {
  const before = document.activeElement;
  const area = document.createElement("textarea");
  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  // Inside an open dialog, which makes the rest of the page inert.
  (document.querySelector("dialog[open]") ?? document.body).append(area);
  area.select();
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  const copied = document.execCommand("copy");
  area.remove();
  if (before instanceof HTMLElement) before.focus();
  return copied
    ? Promise.resolve()
    : Promise.reject(new Error("The text could not be copied."));
}

Object.defineProperty(navigator, "clipboard", {
  value: {
    writeText,
    readText: () => Promise.reject(new Error("Not available in this tab.")),
  },
});
