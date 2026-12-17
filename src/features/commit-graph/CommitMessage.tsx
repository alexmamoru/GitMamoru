/**
 * The message of the selected commit, as in the reference: a resizable box;
 * a click turns it into a form that rewords the commit (COMMIT-3, COMMIT-11),
 * with what the reword would rewrite said before it runs.
 */
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { primaryKey } from "../../utils/platform";

import { recorded } from "../../app/undoActions";
import { ipc, toAppError } from "../../services/ipc";
import { useGraph } from "../../stores/graph";
import { notifySuccess, reportError } from "../../stores/notifications";
import { useRepoState } from "../../stores/repoState";
import { useSettings } from "../../stores/settings";
import { PANEL_LIMITS, clamp } from "../../stores/settingsModel";
import type { RewordImpact } from "../../types/generated/RewordImpact";
import { beginDrag } from "../../utils/drag";
import { shortOid } from "../../utils/git";

/** The first line of a commit message is kept short, as in the commit form. */
const SUMMARY_LIMIT = 72;

export function CommitMessage({
  path,
  oid,
  message,
}: {
  path: string;
  oid: string;
  message: string;
}) {
  const { t } = useTranslation();
  const height = useSettings((state) => state.detailsMessageHeight);
  const preview = useSettings((state) => state.preview);
  const update = useSettings((state) => state.update);
  const [subject = "", ...rest] = message.split("\n");
  const body = rest.join("\n").trim();
  const [editing, setEditing] = useState(false);
  const [summary, setSummary] = useState(subject);
  const [description, setDescription] = useState(body);
  const [impact, setImpact] = useState<RewordImpact | null>(null);
  const [busy, setBusy] = useState(false);
  const summaryRef = useRef<HTMLInputElement>(null);

  const start = () => {
    if (editing) return;
    setSummary(subject);
    setDescription(body);
    setImpact(null);
    setEditing(true);
    ipc.opRewordImpact(path, oid).then(setImpact, () => {
      setImpact({ rebased: null, mergesAfter: false, published: false });
    });
    requestAnimationFrame(() => summaryRef.current?.focus());
  };

  const newMessage = description.trim()
    ? `${summary.trim()}\n\n${description.trim()}`
    : summary.trim();
  const unchanged = newMessage === message.trim();
  const allowed =
    impact !== null && impact.rebased !== null && !impact.mergesAfter;

  const save = () => {
    if (!allowed || unchanged || !summary.trim() || busy) return;
    setBusy(true);
    recorded(path, "reword", { commit: shortOid(oid) }, "keep", () =>
      ipc.opReword(path, oid, newMessage),
    )
      .then(
        async () => {
          notifySuccess(t("operations.reworded"));
          setEditing(false);
          await useRepoState.getState().refresh(path);
          // The reworded commit is HEAD when nothing followed it.
          const head = useRepoState.getState().repos[path]?.snapshot?.head;
          if (impact.rebased === 0 && head && head.kind !== "unborn")
            void useGraph.getState().revealCommit(path, head.oid);
        },
        (thrown: unknown) => {
          reportError(toAppError(thrown), t("details.reword.failed"));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };

  const startResize = (event: React.PointerEvent) => {
    event.preventDefault();
    const end = beginDrag("row-resize");
    const startY = event.clientY;
    let last = height;
    const onMove = (move: PointerEvent) => {
      last = clamp(height + (move.clientY - startY), PANEL_LIMITS.detailsMessage);
      preview({ detailsMessageHeight: last });
    };
    const onUp = () => {
      end();
      update({ detailsMessageHeight: last });
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const notice = () => {
    if (!impact) return t("common.loading");
    if (impact.rebased === null) return t("details.reword.notOnBranch");
    if (impact.mergesAfter) return t("details.reword.mergesAfter");
    return impact.rebased === 0
      ? t("details.reword.amend")
      : t("details.reword.rebase", { count: impact.rebased });
  };

  return (
    <div className="flex flex-col">
      <div
        className={`flex flex-col overflow-hidden rounded border bg-canvas ${editing ? "border-accent" : "border-subtle hover:border-muted"}`}
        style={{ height }}
      >
        {editing ? (
          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setEditing(false);
              } else if (event.key === "Enter" && primaryKey(event)) {
                event.preventDefault();
                save();
              }
            }}
          >
            <div className="flex items-center gap-2 border-b border-subtle px-2">
              <input
                ref={summaryRef}
                aria-label={t("commit.summary")}
                className="h-8 min-w-0 flex-1 bg-transparent text-sm font-medium outline-none"
                value={summary}
                onChange={(event) => {
                  setSummary(event.target.value);
                }}
              />
              <span
                className={`shrink-0 text-xs ${SUMMARY_LIMIT - summary.length < 0 ? "text-danger" : "text-muted"}`}
              >
                {SUMMARY_LIMIT - summary.length}
              </span>
            </div>
            <textarea
              aria-label={t("commit.description")}
              placeholder={t("commit.description")}
              className="min-h-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-xs leading-relaxed outline-none placeholder:text-muted"
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
              }}
            />
          </form>
        ) : (
          <div
            role="button"
            tabIndex={0}
            aria-label={t("details.reword.clickToEdit")}
            className="min-h-0 flex-1 cursor-text select-text overflow-y-auto px-2.5 py-2"
            onClick={() => {
              // A text selection is not an edit request.
              if (!window.getSelection()?.toString()) start();
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") start();
            }}
          >
            <h2 className="text-[15px] font-medium leading-snug">{subject}</h2>
            {body ? (
              <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed">
                {body}
              </p>
            ) : null}
          </div>
        )}
      </div>
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={t("details.resizeMessage")}
        className="group flex h-3 cursor-row-resize items-center justify-center"
        onPointerDown={startResize}
        onDoubleClick={() => {
          update({ detailsMessageHeight: 140 });
        }}
      >
        <span className="h-1 w-24 rounded-full bg-subtle group-hover:bg-muted" />
      </div>
      {editing ? (
        <div className="flex flex-col gap-2 pb-1">
          <p
            className={`text-xs ${allowed || !impact ? "text-muted" : "text-caution"}`}
          >
            {notice()}
            {impact?.published ? (
              <span className="block text-caution">
                {t("operations.rewordDialog.published")}
              </span>
            ) : null}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!allowed || unchanged || !summary.trim() || busy}
              className="h-8 rounded border border-success/70 bg-success/15 text-xs text-fg hover:bg-success/25 disabled:cursor-not-allowed disabled:opacity-50"
              onClick={save}
            >
              {t("details.reword.update")}
            </button>
            <button
              type="button"
              className="h-8 rounded border border-danger/70 bg-danger/15 text-xs text-fg hover:bg-danger/25"
              onClick={() => {
                setEditing(false);
              }}
            >
              {t("details.reword.cancel")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
