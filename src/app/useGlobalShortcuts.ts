import { useEffect } from "react";

import { useConflicts } from "../stores/conflicts";
import { useDiff } from "../stores/diff";
import { useFileView } from "../stores/fileView";
import { useCompare } from "../stores/compare";
import { activeTab, useTabs } from "../stores/tabs";
import { allCommands, commandKeys, isEnabled } from "./commands";
import { currentFinder } from "../features/find/finders";
import { matchesShortcut } from "./shortcuts";

/** Runs the command bound to a pressed shortcut, anywhere in the window. */
export function useGlobalShortcuts() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeDiff(event);
        return;
      }
      // A key the text editor has used, e.g. F3 in its own search.
      if (
        event.defaultPrevented &&
        event.target instanceof Element &&
        event.target.closest(".cm-editor")
      )
        return;
      // Plain keys belong to text fields, except function keys such as F5.
      if (
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !/^F\d{1,2}$/.test(event.code)
      )
        return;
      // Ctrl+F belongs to the application even inside text fields; other Ctrl keys too.
      // A shortcut being recorded in the settings is not a command.
      if (document.querySelector("[data-recording-shortcut]")) return;
      const command = allCommands().find((c) =>
        commandKeys(c).some((s) => matchesShortcut(event, s)),
      );
      if (!command) return;
      if (command.notInText && isTextField(event.target)) return;
      // The shortcut belongs to the application even when the command cannot
      // run now, so the webview's own binding (e.g. print) never fires.
      event.preventDefault();
      if (isEnabled(command)) command.run();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

/**
 * Escape anywhere closes the diff of the current repository and brings the
 * graph back, unless a dialog or menu is open: Escape closes that first.
 */
function closeDiff(event: KeyboardEvent) {
  if (event.defaultPrevented) return;
  if (
    document.querySelector(
      'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"]',
    )
  )
    return;
  if (useTabs.getState().view.kind === "settings") {
    event.preventDefault();
    useTabs.getState().closeSettings();
    return;
  }
  // The search of a diff or a file goes first.
  if (currentFinder()?.close()) {
    event.preventDefault();
    return;
  }
  const tab = activeTab(useTabs.getState());
  if (!tab) return;
  if (tab.ui.centre === "conflict" && useConflicts.getState().files[tab.path]) {
    event.preventDefault();
    useConflicts.getState().close(tab.path);
    return;
  }
  if (tab.ui.centre === "compare" && useCompare.getState().targets[tab.path]) {
    event.preventDefault();
    useCompare.getState().close(tab.path);
    return;
  }
  if (tab.ui.centre === "file" && useFileView.getState().targets[tab.path]) {
    event.preventDefault();
    useFileView.getState().close(tab.path);
    return;
  }
  if (tab.ui.centre === "overview") {
    // Not while an author's name or e-mail is being typed there.
    if (isTextField(event.target)) return;
    event.preventDefault();
    useTabs.getState().setCentre(tab.id, "graph");
    return;
  }
  const diff = useDiff.getState();
  if (!diff.targets[tab.path]) return;
  event.preventDefault();
  diff.close(tab.path);
}

/** Text inputs keep their own editing shortcuts, such as Ctrl+Z. */
export function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  return (
    target instanceof HTMLInputElement &&
    !["checkbox", "radio", "button", "submit", "range"].includes(target.type)
  );
}
