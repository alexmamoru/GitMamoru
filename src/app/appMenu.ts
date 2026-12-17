/** The application menu of macOS (MAC-3). */
import i18n from "../i18n";
import { events, ipc } from "../services/ipc";
import { useTabs } from "../stores/tabs";
import { useUi } from "../stores/ui";
import { allCommands, isEnabled } from "./commands";
import { isTextField } from "./useGlobalShortcuts";

/** Items that are commands of the application, named as in the palette. */
const COMMANDS = [
  "repo.open",
  "repo.clone",
  "repo.init",
  "repo.undo",
  "repo.redo",
  "tab.close",
  "view.settings",
];
const ITEMS = [
  "file",
  "edit",
  "window",
  "services",
  "hide",
  "hideOthers",
  "showAll",
  "quit",
  "cut",
  "copy",
  "paste",
  "selectAll",
  "minimize",
  "zoom",
  "fullscreen",
] as const;

function labels(): Record<string, string> {
  return Object.fromEntries([
    ...ITEMS.map((item) => [item, i18n.t(`menu.${item}`)]),
    ...allCommands()
      .filter((command) => COMMANDS.includes(command.id))
      .map((command) => [command.id, i18n.t(command.titleKey)]),
    ["app.about", i18n.t("menu.about")],
    ["view.settings", i18n.t("menu.settings")],
  ]) as Record<string, string>;
}

function run(id: string) {
  if (id === "app.about") {
    useUi.getState().setSettingsSection("about");
    useTabs.getState().showSettings();
    return;
  }
  // The menu takes the key before the window: text is undone in its field.
  if (
    (id === "repo.undo" || id === "repo.redo") &&
    isTextField(document.activeElement)
  ) {
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    document.execCommand(id === "repo.undo" ? "undo" : "redo");
    return;
  }
  const command = allCommands().find((each) => each.id === id);
  if (command && isEnabled(command)) command.run();
}

export async function startAppMenu() {
  const build = () => {
    // Without the menu the window works as before.
    void ipc.menuSet(labels()).catch(() => undefined);
  };
  await events.onMenuCommand(run);
  i18n.on("languageChanged", build);
  build();
}
