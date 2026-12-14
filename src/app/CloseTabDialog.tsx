import { useState } from "react";
import { useTranslation } from "react-i18next";

import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { useSettings } from "../stores/settings";
import { useTabs } from "../stores/tabs";
import { useUi } from "../stores/ui";
import { closeTab } from "./repositoryActions";

/** Asks before a repository tab closes, against closing one by accident. */
export function CloseTabDialog() {
  const tabId = useUi((state) => state.closingTab);
  const tab = useTabs((state) => state.tabs.find((t) => t.id === tabId));
  if (!tabId || !tab) return null;
  return <Confirm key={tabId} tabId={tabId} name={tab.name} />;
}

function Confirm({ tabId, name }: { tabId: string; name: string }) {
  const { t } = useTranslation();
  const setClosingTab = useUi((state) => state.setClosingTab);
  const update = useSettings((state) => state.update);
  const [dontAsk, setDontAsk] = useState(false);
  return (
    <ConfirmDialog
      title={t("tabs.confirmClose.title", { name })}
      confirmLabel={t("tabs.confirmClose.confirm")}
      onConfirm={() => {
        if (dontAsk) update({ confirmCloseTab: false });
        setClosingTab(null);
        closeTab(tabId);
      }}
      onCancel={() => {
        setClosingTab(null);
      }}
    >
      <p>{t("tabs.confirmClose.text")}</p>
      <label className="mt-3 flex items-center gap-2 text-xs text-muted">
        <input
          type="checkbox"
          checked={dontAsk}
          onChange={(event) => {
            setDontAsk(event.target.checked);
          }}
        />
        {t("tabs.confirmClose.dontAsk")}
      </label>
    </ConfirmDialog>
  );
}
