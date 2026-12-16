/**
 * The dialog for a new issue or an edit of one (GL-ISS-2, 3): title,
 * description, assignees, labels, due date, confidential.
 */
import { useEffect, useState } from "react";

import { issueActions, useIssueDialogs } from "../../app/issueActions";
import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { TextField } from "../../components/ui/TextField";
import { ipc } from "../../services/ipc";
import { useHosting } from "../../stores/hosting";
import { issueKey, useIssues } from "../../stores/issues";
import type { Issue } from "../../types/generated/Issue";
import type { User } from "../../types/generated/User";
import type { ProjectLabel } from "../../types/generated/ProjectLabel";
import {
  LabelPicker,
  PeoplePicker,
} from "../merge-requests/MergeRequestDialogs";
import { useHostingT } from "../hosting/useHostingT";
import { capabilities } from "../hosting/providers";
import { useLinkedProvider } from "../../stores/hosting";

function IssueForm({
  path,
  existing,
  onClose,
}: {
  path: string;
  existing: Issue | null;
  onClose: () => void;
}) {
  const t = useHostingT(path);
  const extras = capabilities(useLinkedProvider(path) ?? "gitlab").issueExtras;
  const link = useHosting((state) => state.repos[path]?.link ?? null);
  const [title, setTitle] = useState(existing?.title ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [assignees, setAssignees] = useState<User[]>(
    existing?.assignees ?? [],
  );
  const [labels, setLabels] = useState<string[]>(existing?.labels ?? []);
  const [dueDate, setDueDate] = useState(existing?.dueDate ?? "");
  const [confidential, setConfidential] = useState(
    existing?.confidential ?? false,
  );
  const [projectLabels, setProjectLabels] = useState<ProjectLabel[]>([]);
  const [busy, setBusy] = useState(false);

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
  const ready = title.trim().length > 0 && !busy;

  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    const fields = {
      title: title.trim(),
      description,
      assigneeIds: assignees.map((person) => person.id),
      labels,
      confidential: extras ? confidential : null,
      // Empty clears a due date of an issue being edited.
      dueDate: extras ? dueDate || (existing?.dueDate ? "" : null) : null,
    };
    const done = existing
      ? await issueActions.update(path, existing.iid, fields)
      : await issueActions.create(path, fields);
    setBusy(false);
    if (done) onClose();
  };

  return (
    <Dialog
      open
      wide
      title={
        existing
          ? t("issues.editTitle", { iid: existing.iid })
          : t("issues.newTitle")
      }
      onClose={onClose}
      onSubmit={() => {
        void submit();
      }}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={!ready}>
            {existing ? t("issues.save") : t("issues.create")}
          </Button>
        </>
      }
    >
      <TextField
        label={t("issues.titleField")}
        value={title}
        onChange={setTitle}
        autoFocus
        problem={title.trim() ? null : t("issues.needTitle")}
      />
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted">
          {t("issues.description")}
        </span>
        <textarea
          className="min-h-32 resize-y rounded border border-subtle bg-raised p-2 text-xs text-fg outline-none focus:border-accent"
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
          }}
        />
      </label>
      <PeoplePicker
        label={t("issues.assignees")}
        account={link.accountId}
        project={link.project.id}
        chosen={assignees}
        onChange={setAssignees}
      />
      <LabelPicker
        labels={projectLabels}
        chosen={labels}
        onChange={setLabels}
      />
      {extras ? (
      <div className="flex flex-wrap items-end gap-6">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">
            {t("issues.dueDate")}
          </span>
          <input
            type="date"
            className="h-8 rounded border border-subtle bg-raised px-2 text-xs text-fg outline-none focus:border-accent"
            value={dueDate}
            onChange={(event) => {
              setDueDate(event.target.value);
            }}
          />
        </label>
        <label className="flex h-8 items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={confidential}
            onChange={(event) => {
              setConfidential(event.target.checked);
            }}
          />
          {t("issues.confidentialField")}
        </label>
      </div>
      ) : null}
    </Dialog>
  );
}

export function IssueDialogs({ path }: { path: string }) {
  const dialog = useIssueDialogs((state) => state.dialogs[path]);
  const existing = useIssues((state) =>
    dialog?.kind === "edit"
      ? state.details[issueKey(path, dialog.iid)]?.issue
      : undefined,
  );
  const close = () => {
    useIssueDialogs.getState().close(path);
  };
  if (!dialog) return null;
  if (dialog.kind === "create")
    return <IssueForm path={path} existing={null} onClose={close} />;
  if (!existing) return null;
  return (
    <IssueForm
      key={existing.iid}
      path={path}
      existing={existing}
      onClose={close}
    />
  );
}
