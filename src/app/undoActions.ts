/** Recording operations for undo, and undoing / redoing them (UNDO-1..4). */
import i18n from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import {
  notifyInfo,
  notifySuccess,
  reportError,
} from "../stores/notifications";
import { useRepoState } from "../stores/repoState";
import {
  EMPTY_HISTORY,
  type UndoEntry,
  type UndoKind,
  replayable,
  useUndo,
} from "../stores/undo";
import { splitMessage, useCommitDrafts } from "../stores/commitDrafts";
import type { RefState } from "../types/generated/RefState";
import type { UndoMode } from "../types/generated/UndoMode";
import { shortOid } from "../utils/git";

/** Operations whose new commit is only known afterwards; it names the entry. */
const NAMED_BY_RESULT = new Set<UndoKind>(["commit", "amend"]);

/**
 * Runs `action` and records what it changed so it can be undone. A failed
 * operation, or one that stopped on conflicts, is not recorded. Recording
 * problems never affect the operation itself.
 */
export async function recorded<T>(
  path: string,
  kind: UndoKind,
  values: Record<string, string>,
  mode: UndoMode,
  action: () => Promise<T>,
): Promise<T> {
  const before: RefState | null = await ipc.undoSnapshot(path).catch(
    () => null,
  );
  const result = await action();
  if (before) {
    try {
      const step = await ipc.undoFinish(path, before);
      if (step) {
        const commit: Record<string, string> =
          NAMED_BY_RESULT.has(kind) && step.after.headOid
            ? { commit: shortOid(step.after.headOid) }
            : {};
        useUndo
          .getState()
          .record(path, { kind, values: { ...values, ...commit }, mode, step });
      }
    } catch {
      // The operation worked; it only cannot be undone from here.
    }
  }
  return result;
}

/**
 * Discards files with their contents kept, so the discard can be undone.
 * When a file cannot be kept (a folder, a link) the discard still runs and
 * undo stops there.
 */
export async function recordedDiscard(
  path: string,
  files: string[],
  discard: () => Promise<void>,
): Promise<void> {
  const before = await ipc.undoFilesSnapshot(path, files).catch(() => null);
  await discard();
  const after = before
    ? await ipc.undoFilesSnapshot(path, files).catch(() => null)
    : null;
  useUndo.getState().record(path, {
    kind: "discard",
    values: { count: String(files.length) },
    mode: "keep",
    step: null,
    files: before && after ? { before, after } : undefined,
  });
}

/** An operation that cannot be undone: undo stops here and says why. */
export function recordBarrier(path: string, kind: "push" | "pull" | "discard") {
  useUndo
    .getState()
    .record(path, { kind, values: {}, mode: "keep", step: null });
}

/** "commit abc1234", "checkout of main", … */
export function describeEntry(entry: UndoEntry): string {
  return i18n.t(`undo.what.${entry.kind}`, entry.values);
}

/** The tooltip of the Undo or Redo button. */
export function undoTitle(entry: UndoEntry | undefined, redo: boolean) {
  if (!entry) return i18n.t(redo ? "undo.nothingToRedo" : "undo.nothingToUndo");
  if (!replayable(entry)) return i18n.t(`undo.blocked.${entry.kind}`);
  return i18n.t(redo ? "undo.redoTitle" : "undo.undoTitle", {
    what: describeEntry(entry),
  });
}

/**
 * Undoing a commit puts its message back in the commit form, as the
 * reference does; redoing it clears the form if it still holds that message.
 */
async function commitMessageBack(path: string, oid: string, undo: boolean) {
  const drafts = useCommitDrafts.getState();
  const draft = drafts.drafts[path];
  try {
    const { message } = await ipc.commitDetails(path, oid);
    const parts = splitMessage(message.trim());
    if (undo && !draft?.summary.trim() && !draft?.description.trim())
      drafts.update(path, { ...parts, amend: false });
    else if (!undo && draft?.summary.trim() === parts.summary.trim())
      drafts.clear(path);
  } catch {
    // The form only misses a convenience.
  }
}

async function replay(path: string, direction: "undo" | "redo") {
  const store = useUndo.getState();
  const history = store.histories[path] ?? EMPTY_HISTORY;
  if (history.busy) return;
  const entry = (direction === "undo" ? history.past : history.future).at(-1);
  if (!entry) {
    notifyInfo(
      i18n.t(direction === "undo" ? "undo.nothingToUndo" : "undo.nothingToRedo"),
    );
    return;
  }
  if (!replayable(entry)) {
    notifyInfo(i18n.t(`undo.blocked.${entry.kind}`));
    return;
  }
  const what = describeEntry(entry);
  store.setBusy(path, true);
  try {
    const undo = direction === "undo";
    if (entry.files) {
      const { before, after } = entry.files;
      if (undo) await ipc.undoFilesRestore(path, after, before);
      else await ipc.undoFilesRestore(path, before, after);
    } else if (entry.step) {
      const { before, after } = entry.step;
      if (undo) await ipc.undoRestore(path, after, before, entry.mode);
      else await ipc.undoRestore(path, before, after, entry.mode);
    }
    useUndo.getState().moved(path, direction);
    if (entry.kind === "commit" && entry.step?.after.headOid)
      await commitMessageBack(path, entry.step.after.headOid, undo);
    notifySuccess(
      i18n.t(direction === "undo" ? "undo.undone" : "undo.redone", { what }),
    );
  } catch (error) {
    reportError(
      toAppError(error),
      i18n.t(direction === "undo" ? "undo.failedUndo" : "undo.failedRedo", {
        what,
      }),
    );
  } finally {
    useUndo.getState().setBusy(path, false);
    void useRepoState.getState().refresh(path);
  }
}

export const undoActions = {
  undo: (path: string) => replay(path, "undo"),
  redo: (path: string) => replay(path, "redo"),
};
