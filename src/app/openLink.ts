/** Opens a web page in the browser, and says so when that fails. */
import { ipc, toAppError } from "../services/ipc";
import { reportError } from "../stores/notifications";

export function openLink(url: string): void {
  ipc.openUrl(url).catch((error: unknown) => {
    reportError(toAppError(error));
  });
}
