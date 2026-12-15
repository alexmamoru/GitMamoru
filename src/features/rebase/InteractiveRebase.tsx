/**
 * Interactive rebase (MERGE-3): the commits after a base, newest at the top as
 * in the reference, each with an action. Rows are reordered by dragging the
 * handle or with Alt+Up / Alt+Down; P, R, E, S, F and D choose the action of
 * the focused row.
 */
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { recorded } from "../../app/undoActions";
import { ipc, toAppError } from "../../services/ipc";
import {
  notifyInfo,
  notifySuccess,
  notifyWarning,
} from "../../stores/notifications";
import { useRepoState } from "../../stores/repoState";
import type { AppError } from "../../types/generated/AppError";
import type { PlanCommit } from "../../types/generated/PlanCommit";
import type { RebaseAction } from "../../types/generated/RebaseAction";
import type { RebaseStep } from "../../types/generated/RebaseStep";
import { beginDrag } from "../../utils/drag";
import { shortOid } from "../../utils/git";
import {
  type PlanItem,
  firstKeptError,
  moveItem,
  toSteps,
} from "./interactivePlan";

const ACTIONS: RebaseAction[] = [
  "pick",
  "reword",
  "edit",
  "squash",
  "fixup",
  "drop",
];

const KEYS: Record<string, RebaseAction> = {
  p: "pick",
  r: "reword",
  e: "edit",
  s: "squash",
  f: "fixup",
  d: "drop",
};

const ROW_HEIGHT = 36;

function toItem(commit: PlanCommit): PlanItem {
  return { ...commit, action: "pick", newSummary: commit.subject };
}

export function InteractiveRebase({
  path,
  base,
  baseLabel,
  branch,
  onDone,
}: {
  path: string;
  base: string;
  baseLabel: string;
  branch: string;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  /** Newest first, as shown. */
  const [items, setItems] = useState<PlanItem[] | null>(null);
  const [original, setOriginal] = useState<PlanItem[]>([]);
  const [published, setPublished] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    let live = true;
    ipc.rebasePlan(path, base).then(
      (plan) => {
        if (!live) return;
        const shown = plan.map(toItem).reverse();
        setItems(shown);
        setOriginal(shown);
        // The oldest commit is published when any of them is.
        const oldest = plan[0];
        if (oldest)
          void ipc.opIsPublished(path, oldest.oid).then((onRemote) => {
            if (live) setPublished(onRemote);
          });
      },
      (thrown: unknown) => {
        if (live) setError(toAppError(thrown));
      },
    );
    return () => {
      live = false;
    };
  }, [path, base]);

  const problem = items ? firstKeptError(items) : null;
  const update = (oid: string, change: Partial<PlanItem>) => {
    setItems((list) =>
      list
        ? list.map((item) => (item.oid === oid ? { ...item, ...change } : item))
        : list,
    );
  };
  const move = (oid: string, to: number) => {
    setItems((list) => (list ? moveItem(list, oid, to) : list));
  };

  const focusRow = (oid: string) => {
    requestAnimationFrame(() => {
      listRef.current
        ?.querySelector<HTMLElement>(`[data-oid="${oid}"]`)
        ?.focus();
    });
  };

  const focusMessage = (oid: string) => {
    requestAnimationFrame(() => {
      listRef.current
        ?.querySelector<HTMLInputElement>(`[data-oid="${oid}"] input`)
        ?.select();
    });
  };

  const onRowKey = (event: KeyboardEvent, item: PlanItem, index: number) => {
    if (event.target !== event.currentTarget) return;
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      move(item.oid, index + (event.key === "ArrowUp" ? -1 : 1));
      focusRow(item.oid);
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const next = items?.[index + (event.key === "ArrowUp" ? -1 : 1)];
      if (next) focusRow(next.oid);
      return;
    }
    const action = KEYS[event.key.toLowerCase()];
    if (action && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      update(item.oid, { action });
      if (action === "reword") focusMessage(item.oid);
    }
  };

  /** Dragging by the handle: the row follows the pointer between the others. */
  const startDrag = (event: PointerEvent, oid: string) => {
    if (event.button !== 0 || !listRef.current) return;
    event.preventDefault();
    const top = listRef.current.getBoundingClientRect().top;
    const end = beginDrag("grabbing");
    setDragging(oid);
    const onMove = (moveEvent: globalThis.PointerEvent) => {
      const index = Math.floor((moveEvent.clientY - top) / ROW_HEIGHT);
      move(oid, index);
    };
    const onUp = () => {
      end();
      setDragging(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const start = () => {
    if (!items || problem || busy) return;
    const steps: RebaseStep[] = toSteps(items);
    setBusy(true);
    setError(null);
    recorded(path, "interactiveRebase", { onto: baseLabel }, "keep", () =>
      ipc.rebaseInteractive(path, base, steps),
    )
      .then(
        async (kept) => {
          if (kept) notifyWarning(t("operations.autostashKept"));
          await useRepoState.getState().refresh(path);
          const stopped =
            useRepoState.getState().repos[path]?.snapshot?.info.operation;
          if (stopped) notifyInfo(t("rebaseEditor.stoppedToEdit"));
          else notifySuccess(t("rebaseEditor.done", { branch }));
          onDone();
        },
        (thrown: unknown) => {
          const appError = toAppError(thrown);
          if (appError.code === "conflict") {
            notifyWarning(t("operations.stoppedOnConflicts"));
            onDone();
          } else setError(appError);
        },
      )
      .finally(() => {
        setBusy(false);
        void useRepoState.getState().refresh(path);
      });
  };

  const errorText = error
    ? `${t(`errors.${error.code}`)}${error.detail ? ` ${error.detail}` : ""}`
    : problem
      ? t(`rebaseEditor.problems.${problem}`)
      : null;

  return (
    <Dialog
      open
      wide
      title={t("rebaseEditor.title", { branch, base: baseLabel })}
      onClose={onDone}
      onSubmit={start}
      error={errorText}
      footer={
        <>
          <Button
            className="mr-auto"
            disabled={busy || !items}
            onClick={() => {
              setItems(original);
            }}
          >
            {t("rebaseEditor.reset")}
          </Button>
          <Button onClick={onDone}>{t("common.cancel")}</Button>
          <Button
            type="submit"
            variant="primary"
            disabled={busy || !items || items.length === 0 || problem !== null}
          >
            {t("rebaseEditor.start")}
          </Button>
        </>
      }
    >
      <p className="text-xs text-muted">{t("rebaseEditor.hint")}</p>
      {items ? (
        <ol
          ref={listRef}
          className="max-h-[55vh] overflow-y-auto rounded border border-subtle"
          aria-label={t("rebaseEditor.list")}
        >
          {items.map((item, index) => {
            const dropped = item.action === "drop";
            const melded = item.action === "squash" || item.action === "fixup";
            return (
              <li
                key={item.oid}
                data-oid={item.oid}
                tabIndex={0}
                className={`flex items-center gap-2 border-b border-subtle px-2 outline-none last:border-b-0 focus:bg-raised ${
                  dragging === item.oid ? "bg-raised" : ""
                }`}
                style={{ height: ROW_HEIGHT }}
                onKeyDown={(event) => {
                  onRowKey(event, item, index);
                }}
              >
                <span
                  className="cursor-grab text-muted hover:text-fg"
                  title={t("rebaseEditor.drag")}
                  onPointerDown={(event) => {
                    startDrag(event, item.oid);
                  }}
                >
                  <GripVertical size={14} aria-hidden />
                </span>
                <select
                  aria-label={t("rebaseEditor.action")}
                  className="h-7 w-24 shrink-0 rounded border border-subtle bg-raised px-1 text-xs text-fg outline-none focus:border-accent"
                  value={item.action}
                  onChange={(event) => {
                    const action = event.target.value as RebaseAction;
                    update(item.oid, { action });
                    if (action === "reword") focusMessage(item.oid);
                  }}
                >
                  {ACTIONS.map((action) => (
                    <option key={action} value={action}>
                      {t(`rebaseEditor.actions.${action}`)}
                    </option>
                  ))}
                </select>
                <span className="w-16 shrink-0 font-mono text-xs text-muted">
                  {shortOid(item.oid)}
                </span>
                {item.action === "reword" ? (
                  <input
                    aria-label={t("rebaseEditor.newMessage")}
                    className="h-7 min-w-0 flex-1 rounded border border-subtle bg-raised px-2 text-fg outline-none focus:border-accent"
                    value={item.newSummary}
                    onChange={(event) => {
                      update(item.oid, { newSummary: event.target.value });
                    }}
                  />
                ) : (
                  <span
                    className={`min-w-0 flex-1 truncate ${
                      dropped
                        ? "text-muted line-through"
                        : melded
                          ? "pl-4 text-muted"
                          : "text-fg"
                    }`}
                    title={item.message}
                  >
                    {melded ? "↓ " : ""}
                    {item.subject}
                  </span>
                )}
                <span className="w-28 shrink-0 truncate text-xs text-muted">
                  {item.author}
                </span>
                <span className="flex shrink-0">
                  <button
                    type="button"
                    className="rounded p-0.5 text-muted hover:bg-raised hover:text-fg disabled:opacity-30"
                    aria-label={t("rebaseEditor.up")}
                    disabled={index === 0}
                    onClick={() => {
                      move(item.oid, index - 1);
                    }}
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    className="rounded p-0.5 text-muted hover:bg-raised hover:text-fg disabled:opacity-30"
                    aria-label={t("rebaseEditor.down")}
                    disabled={index === items.length - 1}
                    onClick={() => {
                      move(item.oid, index + 1);
                    }}
                  >
                    <ArrowDown size={13} />
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
      ) : error ? null : (
        <p className="text-muted">{t("common.loading")}</p>
      )}
      <p className="text-xs text-muted">
        {t("rebaseEditor.base", { base: baseLabel })}
      </p>
      {published ? (
        <p className="text-xs text-caution">{t("rebaseEditor.published")}</p>
      ) : null}
    </Dialog>
  );
}
