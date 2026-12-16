/**
 * A release in the centre of the tab (GL-REL-1, 3): its name, tag, commit,
 * author and date, description, and its assets (links and source archives).
 */
import { Download, ExternalLink, Link2, Loader2, Tag, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { CopyLinkButton } from "../hosting/CopyLinkButton";
import { ipc } from "../../services/ipc";
import { useHosting } from "../../stores/hosting";
import { useGraph } from "../../stores/graph";
import { isRelease, releaseKey, useReleases } from "../../stores/releases";
import { useTabs } from "../../stores/tabs";
import { formatDateTime, formatRelative } from "../../utils/time";
import { HostingAvatar } from "../hosting/HostingAvatar";
import { errorText } from "../../i18n/errorText";
import { useHostingT } from "../hosting/useHostingT";

function seconds(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

export function ReleaseView({ path, tag }: { path: string; tag: string }) {
  const { i18n } = useTranslation();
  const t = useHostingT(path);
  const link = useHosting((state) => state.repos[path]?.link ?? null);
  const loaded = useReleases((state) => state.details[releaseKey(path, tag)]);
  const { hide } = useReleases.getState();
  const [now] = useState(() => Math.floor(Date.now() / 1000));
  if (!link) return null;
  const release = isRelease(loaded) ? loaded : null;
  const error = loaded && !isRelease(loaded) ? loaded : null;
  const at = seconds(release?.releasedAt ?? release?.createdAt);

  return (
    <div
      className="flex h-full flex-col"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) hide(path);
      }}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-subtle bg-surface px-2 py-1.5">
        <IconButton
          label={t("releases.close")}
          onClick={() => {
            hide(path);
          }}
        >
          <X size={15} />
        </IconButton>
        <span className="min-w-0 flex-1 truncate font-semibold">
          {release?.name ?? tag}
          {release?.upcomingRelease ? (
            <span className="ml-2 font-normal text-warning">
              {t("releases.upcoming")}
            </span>
          ) : null}
        </span>
        {release?.links.web ? (
          <>
            <CopyLinkButton url={release.links.web} />
            <Button
              onClick={() => {
                if (release.links.web) void ipc.openUrl(release.links.web);
              }}
            >
              <ExternalLink size={13} />
              {t("releases.openOnProvider")}
            </Button>
          </>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="select-text p-6 text-danger">
          {errorText(error)}
        </p>
      ) : !release ? (
        <p className="flex items-center gap-2 p-6 text-muted">
          <Loader2 size={14} className="animate-spin" />
          {t("common.loading")}
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-3 text-xs">
          <div className="flex max-w-3xl flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1 rounded bg-raised px-1.5 font-mono text-[11px]">
                <Tag size={11} className="text-muted" />
                {release.tagName}
              </span>
              {release.commit ? (
                <button
                  type="button"
                  className="inline-flex min-w-0 items-center gap-1.5 hover:underline"
                  title={t("releases.showInGraph")}
                  onClick={() => {
                    const oid = release.commit?.id;
                    if (!oid) return;
                    void useGraph
                      .getState()
                      .revealCommit(path, oid)
                      .then((found) => {
                        const tab = useTabs
                          .getState()
                          .tabs.find((x) => x.path === path);
                        if (found && tab)
                          useTabs.getState().setCentre(tab.id, "graph");
                      });
                  }}
                >
                  <span className="font-mono text-muted">
                    {release.commit.shortId}
                  </span>
                  <span className="truncate">{release.commit.title}</span>
                </button>
              ) : null}
              {release.author ? (
                <span className="inline-flex items-center gap-1.5">
                  <HostingAvatar
                    account={link.accountId}
                    url={release.author.avatarUrl}
                    seed={release.author.username}
                    size={16}
                    rounded="rounded-full"
                  />
                  {release.author.name}
                </span>
              ) : null}
              {at !== null ? (
                <span
                  className="text-muted"
                  title={formatDateTime(at, i18n.language)}
                >
                  {formatRelative(at, now, i18n.language)}
                </span>
              ) : null}
            </div>
            <div className="mt-2 border-t border-subtle pt-3">
              {release.description?.trim() ? (
                <p className="select-text whitespace-pre-wrap break-words text-[13px] leading-relaxed text-fg">
                  {release.description}
                </p>
              ) : (
                <p className="text-muted">{t("releases.noDescription")}</p>
              )}
            </div>
            <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted">
              {t("releases.assets")}
            </h3>
            <ul className="flex flex-col gap-1">
              {release.assets.links.map((asset) => (
                <li key={asset.url}>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 text-accent hover:underline"
                    onClick={() => {
                      void ipc.openUrl(asset.url);
                    }}
                  >
                    <Link2 size={12} />
                    {asset.name}
                    {asset.linkType && asset.linkType !== "other" ? (
                      <span className="text-muted">({asset.linkType})</span>
                    ) : null}
                  </button>
                </li>
              ))}
              {release.assets.sources.map((source) => (
                <li key={source.url}>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 text-accent hover:underline"
                    onClick={() => {
                      void ipc.openUrl(source.url);
                    }}
                  >
                    <Download size={12} />
                    {t("releases.source", { format: source.format })}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
