/** Choosing a folder or file: with the system's dialog, or with our own. */
import { ipc, toAppError } from "../services/ipc";
import { useFolderPicker } from "../stores/folderPicker";

async function pick(
  system: () => Promise<string | null>,
  own: () => Promise<string | null>,
): Promise<string | null> {
  try {
    return await system();
  } catch (error) {
    // Shown inside another program there is no window for a dialog.
    if (toAppError(error).code === "unsupported") return own();
    throw error;
  }
}

/** `null` when the user cancels. */
export const pickFolder = (title: string, start: string | null) =>
  pick(
    () => ipc.pickDirectory(title, start),
    () => useFolderPicker.getState().ask(title, start, false),
  );

/** An SSH key, starting in `~/.ssh`. */
export const pickSshKey = (title: string) =>
  pick(
    () => ipc.pickSshKey(title),
    () => useFolderPicker.getState().ask(title, "~/.ssh", true),
  );
