/**
 * The "Issues" section of the left panel (GL-ISS-1): the linked project's
 * issues with a state and a "whose" filter; the panel's search box filters
 * them by title, number, author, assignee and label.
 */
import { CircleCheck, CircleDot, Loader2, Plus } from "lucide-react";
import { useEffect } from "react";

import { useIssueDialogs } from "../../app/issueActions";
import { useHosting } from "../../stores/hosting";
import { useIssues } from "../../stores/issues";
import type { Issue } from "../../types/generated/Issue";
import type { IssueScope } from "../../types/generated/IssueScope";
import type { IssueState } from "../../types/generated/IssueState";
import { HostingAvatar } from "../hosting/HostingAvatar";
import { errorText } from "../../i18n/errorText";
import { useHostingT } from "../hosting/useHostingT";

const STATES: IssueState[] = ["opened", "closed", "all"];
const SCOPES: IssueScope[] = ["all", "createdByMe", "assignedToMe"];

/** The icon of an issue's state, as on GitLab. */
export function IssueStateIcon({
  issue,
  size = 13,
}: {
  issue: Pick<Issue, "state">;
  size?: number;
}) {
  return issue.state === "closed" ? (
    <CircleCheck size={size} className="shrink-0 text-accent" />
  ) : (
    <CircleDot size={size} className="shrink-0 text-success" />
  );
}

export function issueMatches(issue: Issue, needle: string): boolean {
  if (!needle) return true;
  return [
    issue.title,
    `#${String(issue.iid)}`,
    issue.author.name,
    issue.author.username,
    ...issue.assignees.flatMap((person) => [person.name, person.username]),
    ...issue.labels,
  ].some((text) => text.toLocaleLowerCase().includes(needle));
}

export function IssueList({ path, filter }: { path: string; filter: string }) {
  const t = useHostingT(path);
  const link = useHosting((state) => state.repos[path]?.link ?? null);
  const list = useIssues((state) => state.lists[path]);
  const shown = useIssues((state) => state.shown[path]);
  const { load, more, setFilter, show } = useIssues.getState();
  const linked = link
    ? `${String(link.accountId)}:${link.project.id}`
    : null;

  const trackerOn = link?.project.issuesEnabled !== false;
  useEffect(() => {
    if (linked && trackerOn) void load(path);
  }, [linked, trackerOn, load, path]);

  if (!link)
    return (
      <p className="px-7 pb-3 text-xs text-muted">{t("issues.notLinked")}</p>
    );
  // Bitbucket repositories have no issue tracker unless it is turned on.
  if (link.project.issuesEnabled === false)
    return (
      <p className="px-7 pb-3 text-xs text-muted">{t("issues.trackerOff")}</p>
    );

  const needle = filter.trim().toLocaleLowerCase();
  const items = (list?.items ?? []).filter((issue) =>
    issueMatches(issue, needle),
  );
  const select =
    "h-6 min-w-0 flex-1 rounded border border-subtle bg-raised px-1 text-xs text-fg outline-none focus:border-accent";

  return (
    <div className="pb-1">
      <div className="flex gap-1 px-2 pb-1 pl-7">
        <select
          className={select}
          aria-label={t("issues.stateFilter")}
          value={list?.state ?? "opened"}
          onChange={(event) => {
            setFilter(path, { state: event.target.value as IssueState });
          }}
        >
          {STATES.map((state) => (
            <option key={state} value={state}>
              {t(`issues.states.${state}`)}
            </option>
          ))}
        </select>
        <select
          className={select}
          aria-label={t("issues.scopeFilter")}
          value={list?.scope ?? "all"}
          onChange={(event) => {
            setFilter(path, { scope: event.target.value as IssueScope });
          }}
        >
          {SCOPES.map((scope) => (
            <option key={scope} value={scope}>
              {t(`issues.scopes.${scope}`)}
            </option>
          ))}
        </select>
      </div>
      <button
        type="button"
        className="flex h-6 items-center gap-1.5 pl-7 text-xs text-muted hover:text-fg"
        onClick={() => {
          useIssueDialogs.getState().open(path, { kind: "create" });
        }}
      >
        <Plus size={12} />
        {t("issues.new")}
      </button>
      {list?.error ? (
        <p role="alert" className="select-text px-7 pb-2 text-xs text-danger">
          {errorText(list.error)}
        </p>
      ) : null}
      <ul>
        {items.map((issue) => (
          <li key={issue.iid}>
            <button
              type="button"
              className={`flex w-full items-start gap-2 py-1 pl-7 pr-2 text-left text-xs ${shown === issue.iid ? "bg-selection" : "hover:bg-raised"}`}
              onClick={() => {
                show(path, issue.iid);
              }}
            >
              <span className="mt-0.5">
                <HostingAvatar
                  account={link.accountId}
                  url={issue.author.avatarUrl}
                  seed={issue.author.username}
                  size={16}
                  rounded="rounded-full"
                />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-1">
                  <IssueStateIcon issue={issue} size={12} />
                  <span className="truncate text-fg">{issue.title}</span>
                </span>
                <span className="truncate text-muted">
                  #{issue.iid}
                  {issue.labels.length > 0
                    ? ` · ${issue.labels.join(", ")}`
                    : ""}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {list?.loading ? (
        <p className="flex items-center gap-1.5 px-7 py-1 text-xs text-muted">
          <Loader2 size={12} className="animate-spin" />
          {t("common.loading")}
        </p>
      ) : list && items.length === 0 && !list.error ? (
        <p className="px-7 pb-2 text-xs text-muted">{t("issues.none")}</p>
      ) : null}
      {list?.next && !list.loading ? (
        <button
          type="button"
          className="px-7 py-1 text-xs text-accent hover:underline"
          onClick={() => {
            void more(path);
          }}
        >
          {t("issues.more")}
        </button>
      ) : null}
    </div>
  );
}
