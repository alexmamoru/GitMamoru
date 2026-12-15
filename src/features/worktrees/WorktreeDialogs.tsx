/** Creating and removing worktrees (WT-2, WT-3, WT-6). */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { closeTab, openRepository } from "../../app/repositoryActions";
import { useTabs } from "../../stores/tabs";
import { useAgents } from "../../stores/agents";
import type { AgentCommand } from "../../stores/settingsModel";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Dialog } from "../../components/ui/Dialog";
import { TextField } from "../../components/ui/TextField";
import { ipc, toAppError } from "../../services/ipc";
import { useGraph } from "../../stores/graph";
import { notifySuccess } from "../../stores/notifications";
import { useRepoState } from "../../stores/repoState";
import { useWorktreeDialogs } from "../../stores/worktreeDialogs";
import type { AppError } from "../../types/generated/AppError";
import type { Worktree } from "../../types/generated/Worktree";

function errorText(t: (key: string) => string, error: AppError | null) {
  if (!error) return null;
  return `${t(`errors.${error.code}`)}${error.detail ? ` ${error.detail}` : ""}`;
}

/** A folder next to the repository: `/work/repo` + `feature/x` -> `/work/repo-feature-x`. */
export function suggestedFolder(repoPath: string, branch: string): string {
  const base = repoPath.replace(/\/+$/, "");
  const slug = branch.trim().replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "");
  return slug ? `${base}-${slug}` : "";
}

function CreateWorktree({
  path,
  initialBranch,
  agent,
  onDone,
}: {
  path: string;
  initialBranch: string | null;
  agent: AgentCommand | undefined;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const refs = useGraph((state) => state.graphs[path]?.info?.refs);
  const worktrees = useRepoState((state) => state.repos[path]?.worktrees);
  // Branches checked out in a worktree cannot be used again (WT-5).
  const used = new Set((worktrees ?? []).map((w) => w.branch));
  const free = (refs ?? [])
    .filter((r) => r.kind === "local" && !used.has(r.name))
    .map((r) => r.name);
  const [mode, setMode] = useState<"existing" | "new">(
    initialBranch && free.includes(initialBranch) ? "existing" : "new",
  );
  const [existing, setExisting] = useState(
    initialBranch && free.includes(initialBranch)
      ? initialBranch
      : (free[0] ?? ""),
  );
  const [name, setName] = useState("");
  const branch = mode === "existing" ? existing : name.trim();
  const [folder, setFolder] = useState<string | null>(null);
  const target = folder ?? suggestedFolder(path, branch);
  const [openAfter, setOpenAfter] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  // The modal focuses its first control (a radio button); the name is what
  // is typed first.
  useEffect(() => {
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLInputElement>("dialog[open] input:not([type])")
        ?.focus();
    });
  }, []);

  const submit = () => {
    if (!branch || !target || busy) return;
    setBusy(true);
    setError(null);
    ipc
      .worktreeAdd(
        path,
        target,
        mode === "existing"
          ? { kind: "existing", name: branch }
          : { kind: "new", name: branch, start: "HEAD" },
      )
      .then(
        async () => {
          notifySuccess(t("worktrees.created", { folder: target }));
          onDone();
          if (agent) useAgents.getState().start(path, target, agent);
          else if (openAfter) await openRepository(target);
        },
        (thrown: unknown) => {
          setError(toAppError(thrown));
        },
      )
      .finally(() => {
        setBusy(false);
        void useRepoState.getState().refresh(path);
      });
  };

  return (
    <Dialog
      open
      title={
        agent
          ? t("agents.startSession", { name: agent.name })
          : t("worktrees.createTitle")
      }
      onClose={onDone}
      onSubmit={submit}
      error={errorText(t, error)}
      footer={
        <>
          <Button onClick={onDone}>{t("common.cancel")}</Button>
          <Button
            type="submit"
            variant="primary"
            disabled={busy || !branch || !target}
          >
            {t("worktrees.create")}
          </Button>
        </>
      }
    >
      <fieldset className="flex gap-4">
        {(["new", "existing"] as const).map((choice) => (
          <label key={choice} className="flex items-center gap-1.5">
            <input
              type="radio"
              name="worktree-branch"
              checked={mode === choice}
              disabled={choice === "existing" && free.length === 0}
              onChange={() => {
                setMode(choice);
              }}
            />
            {t(`worktrees.mode.${choice}`)}
          </label>
        ))}
      </fieldset>
      {mode === "existing" ? (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">
            {t("worktrees.branch")}
          </span>
          <select
            className="h-8 rounded border border-subtle bg-raised px-2 text-fg outline-none focus:border-accent"
            value={existing}
            onChange={(event) => {
              setExisting(event.target.value);
            }}
          >
            {free.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <span className="text-xs text-muted">{t("worktrees.usedHint")}</span>
        </label>
      ) : (
        <TextField
          label={t("worktrees.newBranch")}
          value={name}
          onChange={setName}
          autoFocus
          monospace
          placeholder="feature/…"
          hint={t("worktrees.fromHead")}
        />
      )}
      <TextField
        label={t("worktrees.folder")}
        value={target}
        onChange={setFolder}
        monospace
        hint={t("worktrees.folderHint")}
        addon={
          <Button
            onClick={() => {
              void ipc
                .pickDirectory(t("worktrees.pickFolder"), null)
                .then((picked) => {
                  if (picked) setFolder(picked);
                });
            }}
          >
            {t("dialogs.browse")}
          </Button>
        }
      />
      {agent ? (
        <p className="text-xs text-muted">
          {t("agents.createHint", { name: agent.name, command: agent.command })}
        </p>
      ) : (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={openAfter}
            onChange={(event) => {
              setOpenAfter(event.target.checked);
            }}
          />
          {t("worktrees.openAfter")}
        </label>
      )}
    </Dialog>
  );
}

function RemoveWorktree({
  path,
  worktree,
  onDone,
}: {
  path: string;
  worktree: Worktree;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  return (
    <ConfirmDialog
      title={t("worktrees.removeTitle", { folder: worktree.path })}
      confirmLabel={t("worktrees.remove")}
      danger
      busy={busy}
      onCancel={onDone}
      onConfirm={() => {
        setBusy(true);
        setError(null);
        ipc
          .worktreeRemove(path, worktree.path)
          .then(
            () => {
              // A tab showing the removed folder has nothing left to show.
              for (const tab of useTabs.getState().tabs)
                if (tab.path.replace(/\/+$/, "") === worktree.path)
                  closeTab(tab.id);
              notifySuccess(t("worktrees.removed", { folder: worktree.path }));
              onDone();
            },
            (thrown: unknown) => {
              setError(toAppError(thrown));
            },
          )
          .finally(() => {
            setBusy(false);
            void useRepoState.getState().refresh(path);
          });
      }}
    >
      <p>{t("worktrees.removeText")}</p>
      {worktree.changes ? (
        <p className="mt-2 text-caution">
          {t("worktrees.removeDirty", { count: worktree.changes })}
        </p>
      ) : null}
      {error ? (
        <p className="mt-2 select-text text-danger">{errorText(t, error)}</p>
      ) : null}
    </ConfirmDialog>
  );
}

export function WorktreeDialogs({ path }: { path: string }) {
  const dialog = useWorktreeDialogs((state) => state.dialogs[path]);
  const close = useWorktreeDialogs((state) => state.close);
  if (!dialog) return null;
  const done = () => {
    close(path);
  };
  return dialog.kind === "create" ? (
    <CreateWorktree
      path={path}
      initialBranch={dialog.branch}
      agent={dialog.agent}
      onDone={done}
    />
  ) : (
    <RemoveWorktree path={path} worktree={dialog.worktree} onDone={done} />
  );
}
