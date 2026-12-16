/**
 * An issue in the centre of the tab (GL-ISS-2..5): its state, author,
 * assignees, labels, milestone, due date and description, its comments
 * (GitLab's own notes smaller), a box for a new comment, and Edit, Close or
 * Reopen.
 */
import { ExternalLink, Loader2, RefreshCw, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { issueActions, useIssueDialogs } from "../../app/issueActions";
import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { CopyLinkButton } from "../hosting/CopyLinkButton";
import { ipc } from "../../services/ipc";
import { useHosting } from "../../stores/hosting";
import { issueKey, useIssues } from "../../stores/issues";
import type { User } from "../../types/generated/User";
import { formatDateTime, formatRelative } from "../../utils/time";
import { HostingAvatar } from "../hosting/HostingAvatar";
import { IssueStateIcon } from "./IssueList";
import { errorText } from "../../i18n/errorText";
import { useHostingT } from "../hosting/useHostingT";

function seconds(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

function Person({ account, person }: { account: number; person: User }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <HostingAvatar
        account={account}
        url={person.avatarUrl}
        seed={person.username}
        size={16}
        rounded="rounded-full"
      />
      {person.name}
    </span>
  );
}

export function IssueView({ path, iid }: { path: string; iid: number }) {
  const { i18n } = useTranslation();
  const t = useHostingT(path);
  const link = useHosting((state) => state.repos[path]?.link ?? null);
  const detail = useIssues((state) => state.details[issueKey(path, iid)]);
  const { hide, loadDetail } = useIssues.getState();
  const [now] = useState(() => Math.floor(Date.now() / 1000));
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  if (!link) return null;
  const account = link.accountId;
  const issue = detail?.issue;
  const when = (iso: string | null | undefined) => {
    const s = seconds(iso);
    return s === null ? "" : formatRelative(s, now, i18n.language);
  };
  const whenTitle = (iso: string | null | undefined) => {
    const s = seconds(iso);
    return s === null ? undefined : formatDateTime(s, i18n.language);
  };
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    void work().finally(() => {
      setBusy(false);
    });
  };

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
          label={t("issues.close")}
          onClick={() => {
            hide(path);
          }}
        >
          <X size={15} />
        </IconButton>
        {issue ? <IssueStateIcon issue={issue} size={15} /> : null}
        <span className="min-w-0 flex-1 truncate font-semibold">
          {issue ? issue.title : ""}
          <span className="ml-2 font-normal text-muted">#{iid}</span>
        </span>
        <IconButton
          label={t("issues.refresh")}
          onClick={() => {
            void loadDetail(path, iid);
          }}
        >
          <RefreshCw size={14} />
        </IconButton>
        {issue ? (
          <>
            <CopyLinkButton url={issue.webUrl} />
            <Button
              onClick={() => {
                void ipc.openUrl(issue.webUrl);
              }}
            >
              <ExternalLink size={13} />
              {t("issues.openOnProvider")}
            </Button>
          </>
        ) : null}
      </div>
      {detail?.error ? (
        <p role="alert" className="select-text p-6 text-danger">
          {errorText(detail.error)}
        </p>
      ) : !issue ? (
        <p className="flex items-center gap-2 p-6 text-muted">
          <Loader2 size={14} className="animate-spin" />
          {t("common.loading")}
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-subtle px-3 py-1.5">
            <Button
              className="border border-subtle"
              disabled={busy}
              onClick={() => {
                useIssueDialogs.getState().open(path, { kind: "edit", iid });
              }}
            >
              {t("issues.edit")}
            </Button>
            <Button
              variant={issue.state === "opened" ? "danger" : "ghost"}
              className={issue.state === "opened" ? "" : "border border-subtle"}
              disabled={busy}
              onClick={() => {
                run(() =>
                  issueActions.setOpen(path, iid, issue.state !== "opened"),
                );
              }}
            >
              {issue.state === "opened"
                ? t("issues.closeIssue")
                : t("issues.reopen")}
            </Button>
          </div>
          <div className="flex max-w-3xl flex-col gap-2 p-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Person account={account} person={issue.author} />
              <span className="text-muted" title={whenTitle(issue.createdAt)}>
                {t("issues.opened", { when: when(issue.createdAt) })}
              </span>
              {issue.confidential ? (
                <span className="rounded border border-warning/60 px-1.5 text-warning">
                  {t("issues.confidential")}
                </span>
              ) : null}
            </div>
            {issue.assignees.length > 0 ? (
              <div className="flex items-start gap-3">
                <span className="w-24 shrink-0 text-muted">
                  {t("issues.assignees")}
                </span>
                <span className="flex flex-wrap gap-x-3 gap-y-1">
                  {issue.assignees.map((person) => (
                    <Person key={person.id} account={account} person={person} />
                  ))}
                </span>
              </div>
            ) : null}
            {issue.labels.length > 0 ? (
              <div className="flex items-start gap-3">
                <span className="w-24 shrink-0 text-muted">
                  {t("issues.labels")}
                </span>
                <span className="flex flex-wrap gap-1">
                  {issue.labels.map((label) => (
                    <span
                      key={label}
                      className="rounded-full border border-subtle px-2"
                    >
                      {label}
                    </span>
                  ))}
                </span>
              </div>
            ) : null}
            {issue.milestone ? (
              <div className="flex items-start gap-3">
                <span className="w-24 shrink-0 text-muted">
                  {t("issues.milestone")}
                </span>
                <span>{issue.milestone.title}</span>
              </div>
            ) : null}
            {issue.dueDate ? (
              <div className="flex items-start gap-3">
                <span className="w-24 shrink-0 text-muted">
                  {t("issues.dueDate")}
                </span>
                <span>{issue.dueDate}</span>
              </div>
            ) : null}
            <div className="mt-2 border-t border-subtle pt-3">
              {issue.description?.trim() ? (
                <p className="select-text whitespace-pre-wrap break-words text-[13px] leading-relaxed text-fg">
                  {issue.description}
                </p>
              ) : (
                <p className="text-muted">{t("issues.noDescription")}</p>
              )}
            </div>
            <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted">
              {t("issues.comments")}
            </h3>
            <ul className="flex flex-col gap-2">
              {(detail.notes ?? []).map((note) =>
                note.system ? (
                  <li
                    key={note.id}
                    className="flex items-center gap-1.5 pl-1 text-muted"
                  >
                    <span>{note.author.name}</span>
                    <span className="select-text">{note.body}</span>
                    <span title={whenTitle(note.createdAt)}>
                      · {when(note.createdAt)}
                    </span>
                  </li>
                ) : (
                  <li
                    key={note.id}
                    className="rounded border border-subtle bg-surface p-2"
                  >
                    <div className="mb-1 flex items-center gap-2">
                      <Person account={account} person={note.author} />
                      <span
                        className="text-muted"
                        title={whenTitle(note.createdAt)}
                      >
                        {when(note.createdAt)}
                      </span>
                    </div>
                    <p className="select-text whitespace-pre-wrap break-words text-[13px] text-fg">
                      {note.body}
                    </p>
                  </li>
                ),
              )}
            </ul>
            <form
              className="mt-2 flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const text = comment.trim();
                if (!text || busy) return;
                run(async () => {
                  const added = await issueActions.comment(path, iid, text);
                  if (added) setComment("");
                });
              }}
            >
              <textarea
                aria-label={t("issues.newComment")}
                placeholder={t("issues.newComment")}
                className="min-h-20 resize-y rounded border border-subtle bg-raised p-2 text-xs text-fg outline-none focus:border-accent"
                value={comment}
                onChange={(event) => {
                  setComment(event.target.value);
                }}
              />
              <div>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={busy || !comment.trim()}
                >
                  {t("issues.comment")}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
