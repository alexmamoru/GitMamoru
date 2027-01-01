/**
 * Dialogs for merge requests (GL-MR-2, 3, 7): a new one or an edit (title,
 * description, draft, target branch, assignees, reviewers, labels, merge
 * options), and the merge itself.
 */
import { Loader2, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  isDraftTitle,
  mergeRequestActions,
  missingOnRemote,
  pushForRequest,
  useMrDialogs,
  withDraft,
} from "../../app/mergeRequestActions";
import { agentWrite, reportWritingError } from "../../app/agentWriting";
import { syncRunning } from "../../app/syncActions";
import { useTasks } from "../../stores/tasks";
import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { TextField } from "../../components/ui/TextField";
import { ipc } from "../../services/ipc";
import { useHosting } from "../../stores/hosting";
import { useGraph } from "../../stores/graph";
import { detailKey, useMergeRequests } from "../../stores/mergeRequests";
import { useRepoState } from "../../stores/repoState";
import type { MergeRequestDetails } from "../../types/generated/MergeRequestDetails";
import type { User } from "../../types/generated/User";
import type { ProjectLabel } from "../../types/generated/ProjectLabel";
import { HostingAvatar } from "../hosting/HostingAvatar";
import { useHostingT } from "../hosting/useHostingT";
import { capabilities, requestRef } from "../hosting/providers";
import type { MergeMethod } from "../../types/generated/MergeMethod";
import { useLinkedProvider } from "../../stores/hosting";

const field =
  "h-8 rounded border border-subtle bg-raised px-2 text-xs text-fg outline-none focus:border-accent";

/** People chosen by searching the project's members (GL-MR-3). */
export function PeoplePicker({
  label,
  account,
  project,
  chosen,
  onChange,
}: {
  label: string;
  account: number;
  project: string;
  chosen: User[];
  onChange: (people: User[]) => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<User[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    let live = true;
    const timer = setTimeout(() => {
      ipc.hostingProjectUsers(account, project, search).then(
        (users) => {
          if (live) setFound(users);
        },
        () => {
          if (live) setFound([]);
        },
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [account, project, search, open]);
  const ids = new Set(chosen.map((person) => person.id));
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-muted">{label}</span>
      <div className="relative">
        <div className="flex min-h-8 flex-wrap items-center gap-1 rounded border border-subtle bg-raised px-1 py-0.5 focus-within:border-accent">
          {chosen.map((person) => (
            <span
              key={person.id}
              className="inline-flex items-center gap-1 rounded-full bg-surface py-0.5 pl-0.5 pr-1.5 text-xs"
            >
              <HostingAvatar
                account={account}
                url={person.avatarUrl}
                seed={person.username}
                size={16}
                rounded="rounded-full"
              />
              {person.name}
              <button
                type="button"
                aria-label={t("mergeRequests.remove", { name: person.name })}
                className="text-muted hover:text-fg"
                onClick={() => {
                  onChange(chosen.filter((p) => p.id !== person.id));
                }}
              >
                <X size={11} />
              </button>
            </span>
          ))}
          <input
            className="h-6 min-w-24 flex-1 bg-transparent px-1 text-xs outline-none"
            placeholder={t("mergeRequests.searchPeople")}
            value={search}
            onFocus={() => {
              setOpen(true);
            }}
            onBlur={() => {
              // After a click on a suggestion.
              setTimeout(() => {
                setOpen(false);
              }, 150);
            }}
            onChange={(event) => {
              setSearch(event.target.value);
              setOpen(true);
            }}
          />
        </div>
        {open && found.some((person) => !ids.has(person.id)) ? (
          <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-48 overflow-y-auto rounded border border-subtle bg-surface py-1 shadow-xl">
            {found
              .filter((person) => !ids.has(person.id))
              .map((person) => (
                <li key={person.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-2 py-1 text-left text-xs hover:bg-raised"
                    onMouseDown={(event) => {
                      event.preventDefault();
                      onChange([...chosen, person]);
                      setSearch("");
                      setOpen(false);
                    }}
                  >
                    <HostingAvatar
                      account={account}
                      url={person.avatarUrl}
                      seed={person.username}
                      size={16}
                      rounded="rounded-full"
                    />
                    <span className="truncate">{person.name}</span>
                    <span className="truncate text-muted">
                      @{person.username}
                    </span>
                  </button>
                </li>
              ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

/** Labels chosen among the project's (GL-MR-3). */
export function LabelPicker({
  labels,
  chosen,
  onChange,
}: {
  labels: ProjectLabel[];
  chosen: string[];
  onChange: (labels: string[]) => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const color = (name: string) =>
    labels.find((label) => label.name === name)?.color ?? undefined;
  const needle = search.trim().toLocaleLowerCase();
  const offered = labels.filter(
    (label) =>
      !chosen.includes(label.name) &&
      label.name.toLocaleLowerCase().includes(needle),
  );
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-muted">
        {t("mergeRequests.labels")}
      </span>
      <div className="relative">
        <div className="flex min-h-8 flex-wrap items-center gap-1 rounded border border-subtle bg-raised px-1 py-0.5 focus-within:border-accent">
          {chosen.map((name) => (
            <span
              key={name}
              className="inline-flex items-center gap-1 rounded-full border border-subtle px-2 py-0.5 text-xs"
            >
              <span
                className="size-2 rounded-full"
                style={{ background: color(name) ?? "var(--gm-muted)" }}
              />
              {name}
              <button
                type="button"
                aria-label={t("mergeRequests.remove", { name })}
                className="text-muted hover:text-fg"
                onClick={() => {
                  onChange(chosen.filter((label) => label !== name));
                }}
              >
                <X size={11} />
              </button>
            </span>
          ))}
          <input
            className="h-6 min-w-24 flex-1 bg-transparent px-1 text-xs outline-none"
            placeholder={t("mergeRequests.searchLabels")}
            value={search}
            onFocus={() => {
              setOpen(true);
            }}
            onBlur={() => {
              setTimeout(() => {
                setOpen(false);
              }, 150);
            }}
            onChange={(event) => {
              setSearch(event.target.value);
              setOpen(true);
            }}
          />
        </div>
        {open && offered.length > 0 ? (
          <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-48 overflow-y-auto rounded border border-subtle bg-surface py-1 shadow-xl">
            {offered.map((label) => (
              <li key={label.name}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-2 py-1 text-left text-xs hover:bg-raised"
                  onMouseDown={(event) => {
                    event.preventDefault();
                    onChange([...chosen, label.name]);
                    setSearch("");
                    setOpen(false);
                  }}
                >
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ background: label.color ?? undefined }}
                  />
                  <span className="truncate">{label.name}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

/** A new merge request, or an edit of `existing`. */
function MergeRequestForm({
  path,
  source: initialSource,
  target: initialTarget = null,
  existing,
  onClose,
}: {
  path: string;
  source: string | null;
  /** Into which branch, when the menu it came from says (the branch clicked). */
  target?: string | null;
  existing: MergeRequestDetails | null;
  onClose: () => void;
}) {
  const t = useHostingT(path);
  const provider = useLinkedProvider(path);
  const link = useHosting((state) => state.repos[path]?.link ?? null);
  const info = useGraph((state) => state.graphs[path]?.info ?? null);
  const lastCommit = useRepoState(
    (state) => state.repos[path]?.snapshot?.lastCommit?.subject ?? null,
  );
  const current = info?.head.kind === "branch" ? info.head.name : null;
  const remote = link?.remote ?? "origin";
  const locals = useMemo(
    () =>
      (info?.refs ?? []).filter((r) => r.kind === "local").map((r) => r.name),
    [info],
  );
  const remoteBranches = useMemo(
    () =>
      (info?.refs ?? [])
        .filter((r) => r.kind === "remote" && r.remote === remote)
        .map((r) => r.name.slice(remote.length + 1))
        .filter((name) => name !== "HEAD"),
    [info, remote],
  );
  const defaultBranch = link?.project.defaultBranch ?? "main";

  const [source, setSource] = useState(
    existing?.sourceBranch ?? initialSource ?? current ?? locals[0] ?? "",
  );
  // The project's default branch, or a usual one when it is not on the remote.
  const startTarget = remoteBranches.includes(defaultBranch)
    ? defaultBranch
    : (["main", "master", "develop"].find((name) =>
        remoteBranches.includes(name),
      ) ?? defaultBranch);
  const [target, setTarget] = useState(
    existing?.targetBranch ?? initialTarget ?? startTarget,
  );
  const startTitle =
    existing?.title ?? (source === current && lastCommit ? lastCommit : source);
  // GitLab marks drafts by the title; the others by a flag.
  const draftByTitle = (provider ?? "gitlab") === "gitlab";
  const caps = capabilities(provider ?? "gitlab");
  const [title, setTitle] = useState(
    existing && draftByTitle ? withDraft(startTitle, false) : startTitle,
  );
  const [draft, setDraft] = useState(
    existing
      ? draftByTitle
        ? isDraftTitle(existing.title)
        : existing.draft
      : false,
  );
  const [description, setDescription] = useState(existing?.description ?? "");
  const [assignees, setAssignees] = useState<User[]>(
    existing?.assignees ?? [],
  );
  const [reviewers, setReviewers] = useState<User[]>(
    existing?.reviewers ?? [],
  );
  const [labels, setLabels] = useState<string[]>(existing?.labels ?? []);
  const [removeSource, setRemoveSource] = useState(
    existing?.forceRemoveSourceBranch ?? false,
  );
  const [squash, setSquash] = useState(existing?.squash ?? false);
  const [projectLabels, setProjectLabels] = useState<ProjectLabel[]>([]);
  const [busy, setBusy] = useState(false);
  // The agent is writing the title and description (AIW-3).
  const [writing, setWriting] = useState(false);
  const pushing = useTasks((state) => syncRunning(state.running, path));

  useEffect(() => {
    if (!link) return;
    let live = true;
    ipc.hostingProjectLabels(link.accountId, link.project.id).then(
      (found) => {
        if (live) setProjectLabels(found);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [link]);

  if (!link) return null;
  // The server only knows what was pushed. Without the branch there is nothing
  // to create from; without its newest commits they would be left out.
  const missing = existing
    ? null
    : missingOnRemote(info?.refs ?? [], remote, source);
  const ready = missing === null || (missing === "commits" && !pushing);
  const problem = !title.trim()
    ? t("mergeRequests.needTitle")
    : source === target
      ? t("mergeRequests.sameBranches")
      : null;

  const submit = async () => {
    if (problem || !ready || busy) return;
    setBusy(true);
    const fields = {
      sourceBranch: existing ? null : source,
      targetBranch: target,
      title: draftByTitle ? withDraft(title.trim(), draft) : title.trim(),
      description,
      assigneeIds: caps.assignees ? assignees.map((person) => person.id) : null,
      reviewerIds: reviewers.map((person) => person.id),
      labels: caps.requestLabels ? labels : null,
      removeSourceBranch: provider === "github" ? null : removeSource,
      squash: draftByTitle ? squash : null,
      draft: draftByTitle || existing ? null : draft,
    };
    const done = existing
      ? await mergeRequestActions.update(path, existing.iid, fields)
      : await mergeRequestActions.create(path, fields);
    setBusy(false);
    if (done) onClose();
  };

  return (
    <Dialog
      open
      wide
      title={
        existing
          ? t("mergeRequests.editTitle", { ref: requestRef(provider, existing.iid) })
          : t("mergeRequests.newTitle")
      }
      onClose={onClose}
      onSubmit={() => {
        void submit();
      }}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button
            type="submit"
            variant="primary"
            disabled={problem !== null || !ready || busy}
            title={problem ?? undefined}
          >
            {existing ? t("mergeRequests.save") : t("mergeRequests.create")}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">
            {t("mergeRequests.source")}
          </span>
          <select
            className={`${field} font-mono`}
            value={source}
            disabled={existing !== null}
            onChange={(event) => {
              setSource(event.target.value);
            }}
          >
            {(existing ? [existing.sourceBranch] : locals).map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">
            {t("mergeRequests.target")}
          </span>
          <select
            className={`${field} font-mono`}
            value={target}
            onChange={(event) => {
              setTarget(event.target.value);
            }}
          >
            {[...new Set([target, ...remoteBranches])].map((name) => (
              <option key={name} value={name}>
                {name}
                {name === defaultBranch
                  ? ` (${t("mergeRequests.defaultBranch")})`
                  : ""}
              </option>
            ))}
          </select>
        </label>
      </div>
      {missing ? (
        <div className="flex items-center gap-3 rounded border border-warning/60 px-3 py-2 text-xs">
          <span className="flex-1">
            {t(
              missing === "branch"
                ? "mergeRequests.notPushed"
                : "mergeRequests.commitsNotPushed",
              { branch: source, remote },
            )}
          </span>
          <Button
            variant="primary"
            disabled={pushing}
            onClick={() => {
              void pushForRequest(path, source);
            }}
          >
            {pushing
              ? t("mergeRequests.pushing")
              : t("mergeRequests.pushBranch")}
          </Button>
        </div>
      ) : null}
      <TextField
        label={t("mergeRequests.titleField")}
        value={title}
        onChange={setTitle}
        autoFocus
        problem={title.trim() ? null : t("mergeRequests.needTitle")}
        addon={
          <Button
            className="h-8 border border-accent/60 text-accent"
            disabled={writing || !source || !target}
            title={t("writing.mergeRequestHint")}
            onClick={() => {
              setWriting(true);
              agentWrite(path, { kind: "mergeRequest", source, target })
                .then(
                  (written) => {
                    if (written.title) setTitle(written.title);
                    setDescription(written.body);
                  },
                  (thrown: unknown) => {
                    reportWritingError(thrown);
                  },
                )
                .finally(() => {
                  setWriting(false);
                });
            }}
          >
            {writing ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Sparkles size={13} />
            )}
            {t("writing.mergeRequestButton")}
          </Button>
        }
      />
      {draftByTitle || !existing ? (
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={draft}
            onChange={(event) => {
              setDraft(event.target.checked);
            }}
          />
          {t("mergeRequests.markDraft")}
        </label>
      ) : null}
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted">
          {t("mergeRequests.description")}
        </span>
        <textarea
          className="min-h-28 resize-y rounded border border-subtle bg-raised p-2 text-xs text-fg outline-none focus:border-accent"
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
          }}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        {caps.assignees ? (
          <PeoplePicker
            label={t("mergeRequests.assignees")}
            account={link.accountId}
            project={link.project.id}
            chosen={assignees}
            onChange={setAssignees}
          />
        ) : null}
        <PeoplePicker
          label={t("mergeRequests.reviewers")}
          account={link.accountId}
          project={link.project.id}
          chosen={reviewers}
          onChange={setReviewers}
        />
      </div>
      {caps.requestLabels ? (
        <LabelPicker
          labels={projectLabels}
          chosen={labels}
          onChange={setLabels}
        />
      ) : null}
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
        {provider !== "github" ? (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={removeSource}
              onChange={(event) => {
                setRemoveSource(event.target.checked);
              }}
            />
            {t("mergeRequests.removeSource")}
          </label>
        ) : null}
        {draftByTitle ? (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={squash}
              onChange={(event) => {
                setSquash(event.target.checked);
              }}
            />
            {t("mergeRequests.squash")}
          </label>
        ) : null}
      </div>
    </Dialog>
  );
}

function MergeDialog({
  path,
  mr,
  onClose,
}: {
  path: string;
  mr: MergeRequestDetails;
  onClose: () => void;
}) {
  const t = useHostingT(path);
  const provider = useLinkedProvider(path);
  const [squash, setSquash] = useState(mr.squash);
  const [removeSource, setRemoveSource] = useState(
    mr.forceRemoveSourceBranch ?? false,
  );
  const choosesMethod = capabilities(provider ?? "gitlab").mergeMethod;
  const [method, setMethod] = useState<MergeMethod>("merge");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open
      title={t("mergeRequests.mergeTitle", { ref: requestRef(provider, mr.iid) })}
      onClose={onClose}
      onSubmit={() => {
        if (busy) return;
        setBusy(true);
        void mergeRequestActions
          .merge(path, mr.iid, {
            squash,
            shouldRemoveSourceBranch: removeSource,
            sha: mr.sha,
            method: choosesMethod ? method : null,
          })
          .then((done) => {
            setBusy(false);
            if (done) onClose();
          });
      }}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {t("mergeRequests.merge")}
          </Button>
        </>
      }
    >
      <p className="text-sm">
        {t("mergeRequests.mergeInto", {
          source: mr.sourceBranch,
          target: mr.targetBranch,
        })}
      </p>
      <label className="flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={removeSource}
          onChange={(event) => {
            setRemoveSource(event.target.checked);
          }}
        />
        {t("mergeRequests.removeSource")}
      </label>
      {choosesMethod ? (
        <fieldset className="flex flex-col gap-1 text-xs">
          <legend className="mb-1 font-medium text-muted">
            {t("mergeRequests.method.title")}
          </legend>
          {(["merge", "squash", "rebase"] as const).map((choice) => (
            <label key={choice} className="flex items-center gap-2">
              <input
                type="radio"
                name="merge-method"
                checked={method === choice}
                onChange={() => {
                  setMethod(choice);
                }}
              />
              {t(`mergeRequests.method.${choice}`)}
            </label>
          ))}
        </fieldset>
      ) : (
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={squash}
            onChange={(event) => {
              setSquash(event.target.checked);
            }}
          />
          {t("mergeRequests.squash")}
        </label>
      )}
    </Dialog>
  );
}

export function MergeRequestDialogs({ path }: { path: string }) {
  const dialog = useMrDialogs((state) => state.dialogs[path]);
  const details = useMergeRequests((state) =>
    dialog && dialog.kind !== "create"
      ? state.details[detailKey(path, dialog.iid)]?.view?.details
      : undefined,
  );
  const close = () => {
    useMrDialogs.getState().close(path);
  };
  if (!dialog) return null;
  if (dialog.kind === "create")
    return (
      <MergeRequestForm
        path={path}
        source={dialog.source}
        target={dialog.target ?? null}
        existing={null}
        onClose={close}
      />
    );
  if (!details) return null;
  return dialog.kind === "edit" ? (
    <MergeRequestForm
      key={details.iid}
      path={path}
      source={null}
      existing={details}
      onClose={close}
    />
  ) : (
    <MergeDialog path={path} mr={details} onClose={close} />
  );
}
