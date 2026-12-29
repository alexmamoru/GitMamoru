/** Download, install and release page of a new version (SET-11). */
import { Download, ExternalLink, Loader2, PackageCheck, RotateCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "../components/ui/Button";
import { ipc } from "../services/ipc";
import type { UpdateMessage } from "../stores/settingsModel";
import { useUpdates } from "../stores/updates";
import { systemText } from "../utils/platform";
import {
  changeMessage,
  downloadUpdate,
  installUpdate,
  requestRestart,
} from "./updateActions";

export function UpdateButtons({
  message,
  offered,
}: {
  message: UpdateMessage;
  /** The package can be downloaded: the newest version, not installed yet. */
  offered: boolean;
}) {
  const { t } = useTranslation();
  const download = useUpdates((state) => state.download);
  const mine = download?.version === message.version ? download : null;
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {mine?.state === "installed" ? (
          <Button variant="primary" onClick={requestRestart}>
            <RotateCw size={14} />
            {t("updates.restart")}
          </Button>
        ) : offered && message.hasPackage ? (
          mine?.state === "ready" || mine?.state === "installing" ? (
            <Button
              variant="primary"
              disabled={mine.state === "installing"}
              onClick={() => void installUpdate()}
            >
              {mine.state === "installing" ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <PackageCheck size={14} />
              )}
              {mine.state === "installing"
                ? t("updates.installing")
                : t("updates.install", systemText)}
            </Button>
          ) : (
            <Button
              className="border border-success/60 text-success"
              disabled={
                download?.state === "running" ||
                download?.state === "installing"
              }
              onClick={() => void downloadUpdate(message.version)}
            >
              {mine ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Download size={14} />
              )}
              {mine
                ? t("updates.downloading", { percent: mine.percent })
                : t("updates.download", systemText)}
            </Button>
          )
        ) : null}
        <button
          type="button"
          className="flex items-center gap-1 text-xs text-accent hover:underline"
          onClick={() => {
            changeMessage(message.version, { read: true });
            void ipc.openUrl(message.pageUrl);
          }}
        >
          <ExternalLink size={12} />
          {t("updates.release")}
        </button>
      </div>
      {mine?.state === "installed" ? (
        <p className="text-xs text-muted">{t("updates.restartHint")}</p>
      ) : null}
      {mine?.state === "ready" ? (
        <p className="select-text break-words text-xs text-muted">
          {t("updates.saved", { path: mine.path, ...systemText })}
        </p>
      ) : null}
    </>
  );
}
