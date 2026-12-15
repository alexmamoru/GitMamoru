import { useState } from "react";
import { useTranslation } from "react-i18next";

import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { useSettings } from "../stores/settings";
import { useTabs } from "../stores/tabs";
import { useUi } from "../stores/ui";
import { attentionReasons, closeTab } from "./repositoryActions";

/** Asks before a repository tab closes, against closing one by accident. */
export function CloseTabDialog() {
  const tabId = useUi((state) => state.closingTab);
  const tab = useTabs((state) => state.tabs.find((t) => t.id === tabId));
  if (!tabId || !tab) return null;
  return (
    <Confirm
      key={tabId}
      tabId={tabId}
      name={tab.name}
      reasons={attentionReasons(tab.path)}
    />
  );
}

function Confirm({
  tabId,
  name,
  reasons,
}: {
  tabId: string;
  name: string;
  /** Unfinished work in the tab (TABS-6). */
  reasons: string[];
}) {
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
      {reasons.length > 0 ? (
        <>
          <p className="text-caution">{t("tabs.attention.intro")}</p>
          <ul className="mt-1 list-disc pl-5 text-caution">
            {reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">{t("tabs.attention.after")}</p>
        </>
      ) : (
        <p>{t("tabs.confirmClose.text")}</p>
      )}
      {reasons.length > 0 ? null : (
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
      )}
    </ConfirmDialog>
  );
}
