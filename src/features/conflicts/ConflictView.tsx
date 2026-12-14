import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { operationActions } from "../../app/operationActions";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { IconButton } from "../../components/ui/IconButton";
import { ipc, toAppError } from "../../services/ipc";
import { useConflicts } from "../../stores/conflicts";
import { useRepoState } from "../../stores/repoState";
import type { AppError } from "../../types/generated/AppError";
import type { ConflictVersions } from "../../types/generated/ConflictVersions";
import type { Operation } from "../../types/generated/Operation";
import {
  type Choice,
  type ConflictBlock,
  lineOf,
  parseConflicts,
  resolveBlock,
} from "./markers";

/** Names of the two sides: during a rebase "ours" is the branch being rebased onto. */
function sideNames(operation: Operation | null, t: (key: string) => string) {
  if (operation?.kind === "rebase")
    return {
      ours: t("conflicts.sides.upstream"),
      theirs: t("conflicts.sides.yourCommit"),
    };
  return {
    ours: t("conflicts.sides.current"),
    theirs: t("conflicts.sides.incoming"),
  };
}

const LINE_HEIGHT = 18;

function Block({
  block,
  index,
  total,
  names,
  onChoose,
  onFocus,
}: {
  block: ConflictBlock;
  index: number;
  total: number;
  names: { ours: string; theirs: string };
  onChoose: (choice: Choice) => void;
  onFocus: () => void;
}) {
  const { t } = useTranslation();
  const pane = (title: string, text: string, tone: string) => (
    <div className="flex min-w-0 flex-1 flex-col rounded border border-subtle">
      <div
        className={`border-b border-subtle px-2 py-1 text-[11px] font-semibold ${tone}`}
      >
        {title}
      </div>
      <pre className="max-h-48 min-h-6 overflow-auto px-2 py-1 font-mono text-xs leading-[18px]">
        {text || " "}
      </pre>
    </div>
  );
  return (
    <section
      className="rounded-md border border-subtle bg-surface p-2"
      aria-label={t("conflicts.block", { index: index + 1, total })}
    >
      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
        <button
          type="button"
          className="font-semibold hover:text-accent"
          onClick={onFocus}
        >
          {t("conflicts.block", { index: index + 1, total })}
        </button>
        <span className="flex-1" />
        <Button
          className="h-6 border border-accent"
          onClick={() => onChoose("ours")}
        >
          {t("conflicts.use", { side: names.ours })}
        </Button>
        <Button
          className="h-6 border border-success"
          onClick={() => onChoose("theirs")}
        >
          {t("conflicts.use", { side: names.theirs })}
        </Button>
        <Button
          className="h-6 border border-subtle"
          onClick={() => onChoose("both")}
        >
          {t("conflicts.useBoth")}
        </Button>
        <Button
          className="h-6 border border-subtle"
          onClick={() => onChoose("bothTheirsFirst")}
        >
          {t("conflicts.useBothReversed")}
        </Button>
      </div>
      <div className="flex gap-2">
        {pane(`${names.ours} · ${block.oursLabel}`, block.ours, "text-accent")}
        {block.base !== null
          ? pane(t("conflicts.sides.base"), block.base, "text-muted")
          : null}
        {pane(
          `${names.theirs} · ${block.theirsLabel}`,
          block.theirs,
          "text-success",
        )}
      </div>
    </section>
  );
}

/** Graphical resolution of one conflicted file (MERGE-4, CONF-1..8). */
export function ConflictView({ path, file }: { path: string; file: string }) {
  const { t } = useTranslation();
  const close = useConflicts((state) => state.close);
  const openFile = useConflicts((state) => state.open);
  const operation = useRepoState(
    (state) => state.repos[path]?.snapshot?.info.operation ?? null,
  );
  const [versions, setVersions] = useState<ConflictVersions | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmMarkers, setConfirmMarkers] = useState(false);
  const [showFull, setShowFull] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const names = sideNames(operation, t);

  useEffect(() => {
    let live = true;
    ipc.conflictVersions(path, file).then(
      (loaded) => {
        if (!live) return;
        setVersions(loaded);
        setText(loaded.merged ?? "");
      },
      (thrown: unknown) => {
        if (live) setError(toAppError(thrown));
      },
    );
    return () => {
      live = false;
    };
  }, [path, file]);

  const blocks = useMemo(() => parseConflicts(text), [text]);

  /** After a file is resolved, open the next conflicted one, or go back to the graph. */
  const next = async () => {
    await useRepoState.getState().refresh(path);
    const entries =
      useRepoState.getState().repos[path]?.snapshot?.changes?.entries ?? [];
    const other = entries.find(
      (entry) => entry.conflict !== null && entry.path !== file,
    );
    if (other) openFile(path, other.path);
    else close(path);
  };

  const finish = (action: () => Promise<boolean>) => {
    setBusy(true);
    void action().then((done) => {
      setBusy(false);
      if (done) void next();
    });
  };

  const save = () => {
    finish(() => operationActions.save(path, file, text));
  };

  const focusBlock = (block: ConflictBlock) => {
    const area = editor.current;
    if (!area) return;
    area.focus();
    area.setSelectionRange(block.start, block.start);
    area.scrollTop = Math.max(
      0,
      lineOf(text, block.start) * LINE_HEIGHT - area.clientHeight / 3,
    );
  };

  const step = (forward: boolean) => {
    const caret = editor.current?.selectionStart ?? 0;
    const target = forward
      ? (blocks.find((b) => b.start > caret) ?? blocks[0])
      : ([...blocks].reverse().find((b) => b.start < caret) ??
        blocks[blocks.length - 1]);
    if (target) focusBlock(target);
  };

  const header = (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-subtle px-3 py-2 text-xs">
      <span className="min-w-0 truncate font-mono text-sm text-fg" title={file}>
        {file}
      </span>
      <span className={blocks.length > 0 ? "text-caution" : "text-success"}>
        {blocks.length > 0
          ? t("conflicts.left", { count: blocks.length })
          : t("conflicts.noneLeft")}
      </span>
      <IconButton
        label={t("conflicts.previous")}
        disabled={blocks.length === 0}
        onClick={() => step(false)}
      >
        <ChevronUp size={14} />
      </IconButton>
      <IconButton
        label={t("conflicts.next")}
        disabled={blocks.length === 0}
        onClick={() => step(true)}
      >
        <ChevronDown size={14} />
      </IconButton>
      <span className="flex-1" />
      <Button
        className="h-7 border border-accent"
        disabled={busy}
        onClick={() => finish(() => operationActions.take(path, file, "ours"))}
      >
        {t("conflicts.takeFile", { side: names.ours })}
      </Button>
      <Button
        className="h-7 border border-success"
        disabled={busy}
        onClick={() =>
          finish(() => operationActions.take(path, file, "theirs"))
        }
      >
        {t("conflicts.takeFile", { side: names.theirs })}
      </Button>
      {versions && !versions.binary ? (
        <Button
          variant="primary"
          className="h-7"
          disabled={busy}
          onClick={() => {
            if (blocks.length > 0) setConfirmMarkers(true);
            else save();
          }}
        >
          {t("conflicts.save")}
        </Button>
      ) : null}
      <IconButton label={t("conflicts.close")} onClick={() => close(path)}>
        <X size={14} />
      </IconButton>
    </div>
  );

  if (error) {
    return (
      <div className="flex h-full flex-col">
        {header}
        <p role="alert" className="p-4 text-danger">
          {t(`errors.${error.code}`)} {error.detail}
        </p>
      </div>
    );
  }
  if (!versions) return <p className="p-4 text-muted">{t("common.loading")}</p>;

  return (
    <div className="flex h-full flex-col">
      {header}
      {versions.binary ? (
        <p className="p-4 text-muted">
          {t("conflicts.binary", { ours: names.ours, theirs: names.theirs })}
        </p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 basis-0 space-y-2 overflow-y-auto p-3">
            {versions.ours === null || versions.theirs === null ? (
              <p className="text-xs text-caution">
                {t(
                  versions.ours === null
                    ? "conflicts.deletedOurs"
                    : "conflicts.deletedTheirs",
                  {
                    ours: names.ours,
                    theirs: names.theirs,
                  },
                )}
              </p>
            ) : null}
            {blocks.map((block, index) => (
              <Block
                key={`${String(block.start)}-${String(index)}`}
                block={block}
                index={index}
                total={blocks.length}
                names={names}
                onChoose={(choice) => {
                  setText((current) => {
                    const fresh = parseConflicts(current)[index];
                    return fresh
                      ? resolveBlock(current, fresh, choice)
                      : current;
                  });
                }}
                onFocus={() => {
                  focusBlock(block);
                }}
              />
            ))}
            {blocks.length === 0 ? (
              <p className="text-xs text-success">{t("conflicts.allChosen")}</p>
            ) : null}
            <button
              type="button"
              className="text-xs text-muted hover:text-fg"
              aria-expanded={showFull}
              onClick={() => {
                setShowFull((v) => !v);
              }}
            >
              {showFull ? "▾" : "▸"} {t("conflicts.fullVersions")}
            </button>
            {showFull ? (
              <div className="flex gap-2">
                {[
                  [t("conflicts.sides.base"), versions.base],
                  [names.ours, versions.ours],
                  [names.theirs, versions.theirs],
                ].map(([title, content]) => (
                  <div
                    key={title}
                    className="flex min-w-0 flex-1 flex-col rounded border border-subtle"
                  >
                    <div className="border-b border-subtle px-2 py-1 text-[11px] font-semibold text-muted">
                      {title}
                    </div>
                    <pre className="max-h-80 overflow-auto px-2 py-1 font-mono text-xs leading-[18px]">
                      {content ?? t("conflicts.absent")}
                    </pre>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
          <div className="flex min-h-0 flex-1 basis-0 flex-col border-t border-subtle">
            <div className="shrink-0 px-3 py-1 text-[11px] font-semibold text-muted">
              {t("conflicts.result")}
            </div>
            <textarea
              ref={editor}
              aria-label={t("conflicts.result")}
              spellCheck={false}
              className="min-h-0 flex-1 resize-none bg-canvas px-3 py-1 font-mono text-xs leading-[18px] text-fg outline-none"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
              }}
              onKeyDown={(event) => {
                // Escape leaves the editor instead of closing the view with unsaved edits.
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
            />
          </div>
        </div>
      )}
      {confirmMarkers ? (
        <ConfirmDialog
          title={t("conflicts.markersTitle")}
          confirmLabel={t("conflicts.saveAnyway")}
          danger
          onConfirm={() => {
            setConfirmMarkers(false);
            save();
          }}
          onCancel={() => {
            setConfirmMarkers(false);
          }}
        >
          <p>{t("conflicts.markersText", { count: blocks.length })}</p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
