/**
 * The "Merge requests" section of the left panel (GL-MR-1): the linked
 * project's merge requests with a state and a "whose" filter; the panel's
 * search box filters them by title, number, author and branch.
 */
import {
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  Loader2,
  Plus,
} from "lucide-react";
import { useEffect } from "react";

import { useMrDialogs, withDraft } from "../../app/mergeRequestActions";
import { useHosting } from "../../stores/hosting";
import { useMergeRequests } from "../../stores/mergeRequests";
import type { MergeRequest } from "../../types/generated/MergeRequest";
import type { MrScope } from "../../types/generated/MrScope";
import type { MrState } from "../../types/generated/MrState";
import { HostingAvatar } from "../hosting/HostingAvatar";
import { errorText } from "../../i18n/errorText";
import { useLinkedProvider } from "../../stores/hosting";
import { requestRef } from "../hosting/providers";
import { useHostingT } from "../hosting/useHostingT";

const STATES: MrState[] = ["opened", "merged", "closed", "all"];
const SCOPES: MrScope[] = [
  "all",
  "createdByMe",
  "assignedToMe",
  "reviewRequested",
];

/** The icon of a merge request's state, as on GitLab. */
export function MrStateIcon({
  mr,
  size = 13,
}: {
  mr: Pick<MergeRequest, "state" | "draft">;
  size?: number;
}) {
  if (mr.state === "merged")
    return <GitMerge size={size} className="shrink-0 text-accent" />;
  if (mr.state === "closed" || mr.state === "locked")
    return (
      <GitPullRequestClosed size={size} className="shrink-0 text-danger" />
    );
  return (
    <GitPullRequest
      size={size}
      className={`shrink-0 ${mr.draft ? "text-muted" : "text-success"}`}
    />
  );
}

export function matchesFilter(mr: MergeRequest, needle: string): boolean {
  if (!needle) return true;
  return [
    mr.title,
    `!${String(mr.iid)}`,
    mr.author.name,
    mr.author.username,
    mr.sourceBranch,
    mr.targetBranch,
  ].some((text) => text.toLocaleLowerCase().includes(needle));
}

export function MergeRequestList({
  path,
  filter,
}: {
  path: string;
  filter: string;
}) {
  const t = useHostingT(path);
  const provider = useLinkedProvider(path);
  const link = useHosting((state) => state.repos[path]?.link ?? null);
  const list = useMergeRequests((state) => state.lists[path]);
  const shown = useMergeRequests((state) => state.shown[path]);
  const { load, more, setFilter, show } = useMergeRequests.getState();
  const linked = link
    ? `${String(link.accountId)}:${link.project.id}`
    : null;

  useEffect(() => {
    if (linked) void load(path);
  }, [linked, load, path]);

  if (!link)
    return (
      <p className="px-7 pb-3 text-xs text-muted">
        {t("mergeRequests.notLinked")}
      </p>
    );

  const needle = filter.trim().toLocaleLowerCase();
  const items = (list?.items ?? []).filter((mr) => matchesFilter(mr, needle));
  const select =
    "h-6 min-w-0 flex-1 rounded border border-subtle bg-raised px-1 text-xs text-fg outline-none focus:border-accent";

  return (
    <div className="pb-1">
      <div className="flex gap-1 px-2 pb-1 pl-7">
        <select
          className={select}
          aria-label={t("mergeRequests.stateFilter")}
          value={list?.state ?? "opened"}
          onChange={(event) => {
            setFilter(path, { state: event.target.value as MrState });
          }}
        >
          {STATES.map((state) => (
            <option key={state} value={state}>
              {t(`mergeRequests.states.${state}`)}
            </option>
          ))}
        </select>
        <select
          className={select}
          aria-label={t("mergeRequests.scopeFilter")}
          value={list?.scope ?? "all"}
          onChange={(event) => {
            setFilter(path, { scope: event.target.value as MrScope });
          }}
        >
          {SCOPES.map((scope) => (
            <option key={scope} value={scope}>
              {t(`mergeRequests.scopes.${scope}`)}
            </option>
          ))}
        </select>
      </div>
      <button
        type="button"
        className="flex h-6 items-center gap-1.5 pl-7 text-xs text-muted hover:text-fg"
        onClick={() => {
          useMrDialogs.getState().open(path, { kind: "create", source: null });
        }}
      >
        <Plus size={12} />
        {t("mergeRequests.new")}
      </button>
      {list?.error ? (
        <p role="alert" className="select-text px-7 pb-2 text-xs text-danger">
          {errorText(list.error)}
        </p>
      ) : null}
      <ul>
        {items.map((mr) => (
          <li key={mr.iid}>
            <button
              type="button"
              className={`flex w-full items-start gap-2 py-1 pl-7 pr-2 text-left text-xs ${shown === mr.iid ? "bg-selection" : "hover:bg-raised"}`}
              onClick={() => {
                show(path, mr.iid);
              }}
            >
              <span className="mt-0.5">
                <HostingAvatar
                  account={link.accountId}
                  url={mr.author.avatarUrl}
                  seed={mr.author.username}
                  size={16}
                  rounded="rounded-full"
                />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-1">
                  <MrStateIcon mr={mr} size={12} />
                  {mr.draft ? (
                    <span className="shrink-0 text-muted">
                      {t("mergeRequests.draft")}
                    </span>
                  ) : null}
                  <span className="truncate text-fg">
                    {mr.draft ? withDraft(mr.title, false) : mr.title}
                  </span>
                </span>
                <span className="truncate text-muted">
                  {requestRef(provider, mr.iid)} · {mr.sourceBranch} → {mr.targetBranch}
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
        <p className="px-7 pb-2 text-xs text-muted">
          {t("mergeRequests.none")}
        </p>
      ) : null}
      {list?.next && !list.loading ? (
        <button
          type="button"
          className="px-7 py-1 text-xs text-accent hover:underline"
          onClick={() => {
            void more(path);
          }}
        >
          {t("mergeRequests.more")}
        </button>
      ) : null}
    </div>
  );
}
