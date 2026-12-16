/**
 * The "Releases" section of the left panel (GL-REL-1, 2): the linked
 * project's releases, newest first, and "New release…".
 */
import { Loader2, Plus, Rocket } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { useHosting } from "../../stores/hosting";
import { useReleases } from "../../stores/releases";
import { formatDateTime, formatRelative } from "../../utils/time";
import { errorText } from "../../i18n/errorText";
import { useHostingT } from "../hosting/useHostingT";

function seconds(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

export function ReleaseList({
  path,
  filter,
}: {
  path: string;
  filter: string;
}) {
  const { i18n } = useTranslation();
  const t = useHostingT(path);
  const link = useHosting((state) => state.repos[path]?.link ?? null);
  const list = useReleases((state) => state.lists[path]);
  const shown = useReleases((state) => state.shown[path]);
  const { load, show, openDialog } = useReleases.getState();
  const [now] = useState(() => Math.floor(Date.now() / 1000));
  const linked = link
    ? `${String(link.accountId)}:${link.project.id}`
    : null;

  useEffect(() => {
    if (linked) void load(path);
  }, [linked, load, path]);

  if (!link)
    return (
      <p className="px-7 pb-3 text-xs text-muted">{t("releases.notLinked")}</p>
    );

  const needle = filter.trim().toLocaleLowerCase();
  const items = (list?.items ?? []).filter(
    (release) =>
      !needle ||
      release.tagName.toLocaleLowerCase().includes(needle) ||
      (release.name ?? "").toLocaleLowerCase().includes(needle),
  );

  return (
    <div className="pb-1">
      <button
        type="button"
        className="flex h-6 items-center gap-1.5 pl-7 text-xs text-muted hover:text-fg"
        onClick={() => {
          openDialog(path, null);
        }}
      >
        <Plus size={12} />
        {t("releases.new")}
      </button>
      {list?.error ? (
        <p role="alert" className="select-text px-7 pb-2 text-xs text-danger">
          {errorText(list.error)}
        </p>
      ) : null}
      <ul>
        {items.map((release) => {
          const at = seconds(release.releasedAt ?? release.createdAt);
          return (
            <li key={release.tagName}>
              <button
                type="button"
                className={`flex w-full items-center gap-2 py-1 pl-7 pr-2 text-left text-xs ${shown === release.tagName ? "bg-selection" : "hover:bg-raised"}`}
                onClick={() => {
                  show(path, release.tagName);
                }}
              >
                <Rocket size={12} className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate">
                  {release.name ?? release.tagName}
                  {release.name && release.name !== release.tagName ? (
                    <span className="ml-1.5 font-mono text-[11px] text-muted">
                      {release.tagName}
                    </span>
                  ) : null}
                </span>
                {at !== null ? (
                  <span
                    className="shrink-0 text-muted"
                    title={formatDateTime(at, i18n.language)}
                  >
                    {formatRelative(at, now, i18n.language)}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
      {list?.loading ? (
        <p className="flex items-center gap-1.5 px-7 py-1 text-xs text-muted">
          <Loader2 size={12} className="animate-spin" />
          {t("common.loading")}
        </p>
      ) : list && items.length === 0 && !list.error ? (
        <p className="px-7 pb-2 text-xs text-muted">{t("releases.none")}</p>
      ) : null}
      {list?.next && !list.loading ? (
        <button
          type="button"
          className="px-7 py-1 text-xs text-accent hover:underline"
          onClick={() => {
            void load(path, list.next ?? 1);
          }}
        >
          {t("releases.more")}
        </button>
      ) : null}
    </div>
  );
}
