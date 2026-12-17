import { useTranslation } from "react-i18next";

import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { useUi } from "../stores/ui";
import { restart } from "./updateActions";

/** Asks before a restart that would end unfinished work (SET-11). */
export function RestartDialog() {
  const { t } = useTranslation();
  const reasons = useUi((state) => state.restartReasons);
  const setReasons = useUi((state) => state.setRestartReasons);
  if (!reasons) return null;
  return (
    <ConfirmDialog
      title={t("updates.restartTitle")}
      confirmLabel={t("updates.restart")}
      onCancel={() => {
        setReasons(null);
      }}
      onConfirm={() => {
        setReasons(null);
        void restart();
      }}
    >
      <p className="text-caution">{t("updates.restartText")}</p>
      <ul className="mt-1 max-h-60 list-disc overflow-y-auto pl-5 text-caution">
        {reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </ConfirmDialog>
  );
}
