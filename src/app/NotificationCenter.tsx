/**
 * The bell in the tab strip and its list of messages (SET-11): new versions,
 * each with its date, a download of the package and a link to the release.
 */
import {
  Bell,
  CheckCheck,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  PackageCheck,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../components/ui/Button";
import { IconButton } from "../components/ui/IconButton";
import { ipc } from "../services/ipc";
import { useSettings } from "../stores/settings";
import type { UpdateMessage } from "../stores/settingsModel";
import { isNewer, useUpdates } from "../stores/updates";
import { formatDateTime } from "../utils/time";
import {
  changeAllMessages,
  changeMessage,
  checkForUpdate,
  downloadUpdate,
  installUpdate,
} from "./updateActions";

function Message({
  message,
  newest,
}: {
  message: UpdateMessage;
  /** Only the newest version is offered for download. */
  newest: boolean;
}) {
  const { t, i18n } = useTranslation();
  const current = useUpdates((state) => state.current);
  const download = useUpdates((state) => state.download);
  const mine = download?.version === message.version ? download : null;
  const installed = current !== null && !isNewer(message.version, current);
  return (
    <li className="border-b border-subtle px-3 py-3 last:border-b-0">
      <div className="flex items-center gap-2 text-xs text-muted">
        <span
          aria-hidden
          className={`size-2 shrink-0 rounded-full ${message.read ? "bg-transparent" : "bg-accent"}`}
        />
        <span className="font-medium">GitMamoru</span>
        <span className="flex-1">
          {formatDateTime(message.time, i18n.language)}
        </span>
        <IconButton
          label={t(message.read ? "updates.markUnread" : "updates.markRead")}
          className="size-6"
          onClick={() => {
            changeMessage(message.version, { read: !message.read });
          }}
        >
          {message.read ? <EyeOff size={14} /> : <Eye size={14} />}
        </IconButton>
        <IconButton
          label={t("updates.delete")}
          className="size-6"
          onClick={() => {
            changeMessage(message.version, { deleted: true, read: true });
          }}
        >
          <Trash2 size={14} />
        </IconButton>
      </div>
      <div className="flex flex-col gap-2 pl-4">
        <p className={message.read ? "text-muted" : "text-fg"}>
          {t("updates.available", { version: message.version })}
        </p>
        {installed ? (
          <p className="text-xs text-muted">{t("updates.installed")}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {newest && !installed && message.hasPackage ? (
            mine?.state === "ready" ? (
              <Button variant="primary" onClick={() => void installUpdate()}>
                <PackageCheck size={14} />
                {t("updates.install")}
              </Button>
            ) : (
              <Button
                className="border border-success/60 text-success"
                disabled={download?.state === "running"}
                onClick={() => void downloadUpdate(message.version)}
              >
                {mine ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Download size={14} />
                )}
                {mine
                  ? t("updates.downloading", { percent: mine.percent })
                  : t("updates.download")}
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
        {mine?.state === "ready" ? (
          <p className="select-text break-words text-xs text-muted">
            {t("updates.saved", { path: mine.path })}
          </p>
        ) : null}
      </div>
    </li>
  );
}

export function NotificationCenter() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const all = useSettings((state) => state.updateMessages);
  const checking = useUpdates((state) => state.checking);
  const messages = all.filter((m) => !m.deleted);
  const unread = messages.filter((m) => !m.read).length;
  const shown = unreadOnly ? messages.filter((m) => !m.read) : messages;
  const newest = messages.reduce<string | null>(
    (found, m) =>
      found === null || isNewer(m.version, found) ? m.version : found,
    null,
  );

  useEffect(() => {
    if (!open) return;
    const onPress = (event: PointerEvent) => {
      const target = event.target as Element;
      if (!ref.current?.contains(target) && !target.closest("[data-toasts]"))
        setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative flex items-center">
      <IconButton
        label={
          unread > 0
            ? t("updates.bellUnread", { count: unread })
            : t("updates.bell")
        }
        pressed={open}
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <Bell size={15} />
        {unread > 0 ? (
          <span
            aria-hidden
            className="absolute right-1 top-1 size-2 rounded-full bg-accent"
          />
        ) : null}
      </IconButton>
      {open ? (
        <section
          aria-label={t("updates.title")}
          className="absolute right-0 top-full z-40 mt-1 flex max-h-[min(40rem,80vh)] w-[26rem] max-w-[90vw] flex-col rounded-md border border-subtle bg-surface shadow-xl"
        >
          <header className="flex shrink-0 items-center gap-1 border-b border-subtle px-3 py-2">
            <h2 className="font-semibold">{t("updates.title")}</h2>
            <select
              aria-label={t("updates.title")}
              className="ml-2 h-6 rounded border border-subtle bg-raised px-1 text-xs text-fg outline-none focus:border-accent"
              value={unreadOnly ? "unread" : "all"}
              onChange={(event) => {
                setUnreadOnly(event.target.value === "unread");
              }}
            >
              <option value="all">{t("updates.all")}</option>
              <option value="unread">{t("updates.unread")}</option>
            </select>
            <span className="flex-1" />
            <IconButton
              label={t("updates.checkNow")}
              className="size-6"
              disabled={checking}
              onClick={() => void checkForUpdate(true)}
            >
              <RefreshCw size={14} className={checking ? "animate-spin" : ""} />
            </IconButton>
            <IconButton
              label={t("updates.markAllRead")}
              className="size-6"
              disabled={unread === 0}
              onClick={() => {
                changeAllMessages(() => ({ read: true }));
              }}
            >
              <CheckCheck size={14} />
            </IconButton>
            <IconButton
              label={t("updates.deleteAll")}
              className="size-6"
              disabled={messages.length === 0}
              onClick={() => {
                changeAllMessages(() => ({ deleted: true, read: true }));
              }}
            >
              <Trash2 size={14} />
            </IconButton>
          </header>
          {shown.length === 0 ? (
            <p className="p-6 text-center text-muted">
              {t(unreadOnly ? "updates.emptyUnread" : "updates.empty")}
            </p>
          ) : (
            <ul className="overflow-y-auto">
              {shown.map((message) => (
                <Message
                  key={message.version}
                  message={message}
                  newest={message.version === newest}
                />
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
