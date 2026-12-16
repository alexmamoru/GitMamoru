/**
 * The dialog for a new release (GL-REL-2): an existing tag, or a new one
 * made from a branch; a name and release notes.
 */
import { useMemo, useState } from "react";

import { syncActions } from "../../app/syncActions";
import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { TextField } from "../../components/ui/TextField";
import { ipc, toAppError } from "../../services/ipc";
import { useHosting } from "../../stores/hosting";
import { useGraph } from "../../stores/graph";
import { notifySuccess, reportError } from "../../stores/notifications";
import { useReleases } from "../../stores/releases";
import { useHostingT } from "../hosting/useHostingT";

const field =
  "h-8 rounded border border-subtle bg-raised px-2 font-mono text-xs text-fg outline-none focus:border-accent";

function ReleaseForm({
  path,
  tag: startTag,
  onClose,
}: {
  path: string;
  tag: string | null;
  onClose: () => void;
}) {
  const t = useHostingT(path);
  const link = useHosting((state) => state.repos[path]?.link ?? null);
  const info = useGraph((state) => state.graphs[path]?.info ?? null);
  const tags = useMemo(
    () => (info?.refs ?? []).filter((r) => r.kind === "tag").map((r) => r.name),
    [info],
  );
  const remote = link?.remote ?? "origin";
  const branches = useMemo(
    () =>
      (info?.refs ?? [])
        .filter((r) => r.kind === "remote" && r.remote === remote)
        .map((r) => r.name.slice(remote.length + 1))
        .filter((name) => name !== "HEAD"),
    [info, remote],
  );
  const current = info?.head.kind === "branch" ? info.head.name : null;
  const defaultBranch = link?.project.defaultBranch ?? "main";
  const [tag, setTag] = useState(startTag ?? "");
  const [from, setFrom] = useState(
    current && branches.includes(current) ? current : defaultBranch,
  );
  const [name, setName] = useState(startTag ?? "");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  if (!link) return null;
  const existing = tags.includes(tag.trim());
  const problem = !tag.trim()
    ? t("releases.needTag")
    : /\s/.test(tag.trim())
      ? t("releases.badTag")
      : null;

  const submit = async () => {
    if (problem || busy) return;
    setBusy(true);
    try {
      const release = await ipc.hostingReleaseCreate(
        link.accountId,
        link.project.id,
        {
          tagName: tag.trim(),
          gitRef: existing ? null : from,
          name: name.trim() || null,
          description: notes.trim() || null,
        },
      );
      notifySuccess(t("releases.created", { tag: release.tagName }));
      // A new tag is made on GitLab: bring it into the graph.
      if (!existing) void syncActions.backgroundFetch(path);
      onClose();
      const store = useReleases.getState();
      void store.load(path);
      store.show(path, release.tagName);
    } catch (error) {
      reportError(toAppError(error), t("releases.createFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      wide
      title={t("releases.newTitle")}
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
            disabled={problem !== null || busy}
          >
            {t("releases.create")}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">
            {t("releases.tag")}
          </span>
          <input
            className={field}
            list="release-tags"
            value={tag}
            autoFocus
            onChange={(event) => {
              const value = event.target.value;
              // The name follows the tag until it is typed by hand.
              if (name === tag) setName(value);
              setTag(value);
            }}
          />
          <datalist id="release-tags">
            {tags.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <span className="text-xs text-muted">
            {tag.trim()
              ? existing
                ? t("releases.existingTag")
                : t("releases.newTag")
              : t("releases.tagHint")}
          </span>
        </label>
        {existing ? null : (
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted">
              {t("releases.from")}
            </span>
            <select
              className={field}
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
              }}
            >
              {[...new Set([from, ...branches])].map((branch) => (
                <option key={branch} value={branch}>
                  {branch}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <TextField
        label={t("releases.name")}
        value={name}
        onChange={setName}
        problem={problem}
      />
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted">
          {t("releases.notes")}
        </span>
        <textarea
          className="min-h-32 resize-y rounded border border-subtle bg-raised p-2 text-xs text-fg outline-none focus:border-accent"
          value={notes}
          onChange={(event) => {
            setNotes(event.target.value);
          }}
        />
      </label>
    </Dialog>
  );
}

export function ReleaseDialog({ path }: { path: string }) {
  const dialog = useReleases((state) => state.dialog[path]);
  if (!dialog) return null;
  return (
    <ReleaseForm
      path={path}
      tag={dialog.tag}
      onClose={() => {
        useReleases.getState().closeDialog(path);
      }}
    />
  );
}
