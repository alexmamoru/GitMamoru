import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { ipc, toAppError } from "../../services/ipc";
import { useRepoState } from "../../stores/repoState";
import { useSyncDialogs } from "../../stores/syncDialogs";
import type { AppError } from "../../types/generated/AppError";
import type { ConfigEntry } from "../../types/generated/ConfigEntry";
import type { RepositorySnapshot } from "../../types/generated/RepositorySnapshot";
import { headLabel, operationLabel, shortOid } from "../../utils/git";
import { formatDateTime, formatRelative } from "../../utils/time";
import { useNowSeconds } from "../../utils/useNow";
import { IdentityForm } from "./IdentityForm";
import { errorReason } from "../../i18n/errorText";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted">{label}</dt>
          <dd className="min-w-0 select-text break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ConfigTable({ path }: { path: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<ConfigEntry[] | null>(null);
  const [error, setError] = useState<AppError | null>(null);

  const toggle = () => {
    setOpen(!open);
    if (!open && entries === null) {
      ipc.repoConfig(path).then(setEntries, (thrown: unknown) => {
        setError(toAppError(thrown));
      });
    }
  };

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        className="flex items-center gap-1 text-accent"
        onClick={toggle}
      >
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        {t("repository.config.show")}
      </button>
      {open ? (
        <div className="mt-2">
          {error ? (
            <p className="text-danger">{errorReason(error)}</p>
          ) : null}
          {entries === null && !error ? (
            <p className="text-muted">{t("common.loading")}</p>
          ) : null}
          {entries ? (
            <>
              <p className="mb-2 text-xs text-muted">
                {t("repository.config.note")}
              </p>
              <table className="w-full table-fixed select-text text-left text-xs">
                <thead className="text-muted">
                  <tr>
                    <th className="w-20 py-1 font-medium">
                      {t("repository.config.scope")}
                    </th>
                    <th className="w-2/5 py-1 font-medium">
                      {t("repository.config.key")}
                    </th>
                    <th className="py-1 font-medium">
                      {t("repository.config.value")}
                    </th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {entries.map((entry, index) => (
                    <tr
                      key={`${String(index)}:${entry.key}`}
                      className="border-t border-subtle"
                      title={entry.origin}
                    >
                      <td className="py-1 text-muted">{entry.scope}</td>
                      <td className="truncate py-1">{entry.key}</td>
                      <td className="truncate py-1">{entry.value ?? "true"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** What the repository is and how it is set up: remotes, author, configuration. */
export function RepositoryOverview({
  snapshot,
  onClose,
}: {
  snapshot: RepositorySnapshot;
  /** Back to the commit graph. */
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const now = useNowSeconds();
  const remotes = useRepoState(
    (state) => state.repos[snapshot.info.root]?.remotes,
  );
  const openDialog = useSyncDialogs((state) => state.open);
  const { info, head, upstream, lastCommit } = snapshot;
  const yes = t("common.yes");

  const rows: [string, ReactNode][] = [
    [
      t("repository.path"),
      <span className="font-mono text-xs">{info.root}</span>,
    ],
    [t("repository.head"), headLabel(head, t)],
  ];
  if (head.kind !== "unborn")
    rows.push([
      t("repository.commit"),
      <span className="font-mono text-xs">{head.oid}</span>,
    ]);
  if (upstream) {
    rows.push([
      t("repository.upstream"),
      upstream.gone
        ? t("repository.upstreamGone", { name: upstream.name })
        : t("repository.aheadBehind", {
            name: upstream.name,
            ahead: upstream.ahead,
            behind: upstream.behind,
          }),
    ]);
  }
  if (lastCommit) {
    rows.push([
      t("repository.lastCommit"),
      <span title={formatDateTime(lastCommit.time, i18n.language)}>
        <span className="font-mono text-xs text-muted">
          {shortOid(lastCommit.oid)}
        </span>{" "}
        {lastCommit.subject} · {lastCommit.author} ·{" "}
        {formatRelative(lastCommit.time, now, i18n.language)}
      </span>,
    ]);
  }
  if (info.isLinkedWorktree)
    rows.push([
      t("repository.linkedWorktree"),
      <span className="font-mono text-xs">{info.commonDir}</span>,
    ]);
  if (info.isBare) rows.push([t("repository.bare"), yes]);
  if (info.isShallow)
    rows.push([t("repository.shallow"), t("repository.shallowHint")]);
  if (info.hasSubmodules)
    rows.push([t("repository.submodules"), t("repository.detectedOnly")]);
  if (info.usesLfs)
    rows.push([t("repository.lfs"), t("repository.detectedOnly")]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-subtle bg-surface px-2 py-1.5">
        <IconButton label={t("repository.close")} onClick={onClose}>
          <X size={15} />
        </IconButton>
        <span className="min-w-0 truncate">
          <span className="font-semibold">{info.name}</span>
          <span className="text-muted"> · {t("repository.about")}</span>
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
          {info.operation ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded border border-danger p-3"
            >
              <AlertTriangle
                size={16}
                className="mt-0.5 shrink-0 text-danger"
              />
              <p>
                <span className="font-medium text-danger">
                  {operationLabel(info.operation, t)}.
                </span>{" "}
                {t("operation.hint")}
              </p>
            </div>
          ) : null}

          <Section title={t("repository.title")}>
            <Facts rows={rows} />
          </Section>

          <Section title={t("repository.remotes")}>
            {remotes === null || remotes === undefined ? (
              <p className="text-muted">{t("common.loading")}</p>
            ) : remotes.length === 0 ? (
              <p className="text-muted">{t("workspace.noRemotes")}</p>
            ) : (
              <ul className="flex flex-col">
                {remotes.map((remote) => (
                  <li
                    key={remote.name}
                    className="-mx-2 flex items-center gap-3 rounded px-2 py-0.5 hover:bg-raised"
                  >
                    <span className="w-24 shrink-0 truncate text-muted">
                      {remote.name}
                    </span>
                    <span className="min-w-0 flex-1 select-text break-all font-mono text-xs">
                      {remote.fetchUrl ?? "—"}
                      {remote.pushUrl ? (
                        <span className="block text-muted">
                          {t("repository.pushUrl", { url: remote.pushUrl })}
                        </span>
                      ) : null}
                    </span>
                    <IconButton
                      label={t("sync.remote.editTitle", { name: remote.name })}
                      onClick={() => {
                        openDialog(info.root, {
                          kind: "remote",
                          name: remote.name,
                        });
                      }}
                    >
                      <Pencil size={13} />
                    </IconButton>
                    <IconButton
                      label={t("repository.removeRemote", {
                        name: remote.name,
                      })}
                      className="hover:text-danger"
                      onClick={() => {
                        openDialog(info.root, {
                          kind: "removeRemote",
                          name: remote.name,
                        });
                      }}
                    >
                      <Trash2 size={13} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
            <div>
              <Button
                className="border border-subtle"
                onClick={() => {
                  openDialog(info.root, { kind: "remote", name: null });
                }}
              >
                <Plus size={13} />
                {t("sync.menu.add")}
              </Button>
            </div>
          </Section>

          {info.isBare ? null : (
            <Section title={t("repository.identity")}>
              <IdentityForm path={info.root} />
            </Section>
          )}

          <Section title={t("repository.config.title")}>
            <ConfigTable path={info.root} />
          </Section>
        </div>
      </div>
    </div>
  );
}
