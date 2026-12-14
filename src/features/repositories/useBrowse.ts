import { useTranslation } from "react-i18next";

import { ipc, toAppError } from "../../services/ipc";
import { reportError } from "../../stores/notifications";

/** Returns a function that opens the folder picker and passes the choice on. */
export function useBrowse(onPicked: (path: string) => void) {
  const { t } = useTranslation();
  return (title: string, start: string | null) => {
    ipc.pickDirectory(title, start).then(
      (path) => {
        if (path) onPicked(path);
      },
      (error: unknown) => {
        reportError(toAppError(error), t("dialogs.browseFailed"));
      },
    );
  };
}
