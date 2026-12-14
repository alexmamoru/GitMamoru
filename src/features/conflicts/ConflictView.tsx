import { ChevronDown, ChevronUp, Save, TriangleAlert, X } from "lucide-react";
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
import { CodePane, type CodePaneHandle, type Marked } from "./CodePane";
import { OutputEditor, type OutputHandle } from "./OutputEditor";
import {
  type Pick,
  composeResult,
  conflictLines,
  parseConflicts,
  segments,
  sideText,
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

const splitLines = (text: string) => {
  const lines = text.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
};

/**
 * Graphical resolution of one conflicted file (MERGE-4, CONF-1..8), laid out
 * as in the reference: the current side (A) and the incoming side (B) as
 * whole files on top, each conflict with a check box; the result below.
 */
export function ConflictView({ path, file }: { path: string; file: string }) {
  const { t } = useTranslation();
  const close = useConflicts((state) => state.close);
  const openFile = useConflicts((state) => state.open);
  const operation = useRepoState(
    (state) => state.repos[path]?.snapshot?.info.operation ?? null,
  );
  const head = useRepoState((state) => state.repos[path]?.snapshot?.head);
  const [versions, setVersions] = useState<ConflictVersions | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  /** Text typed by the user; while set, the check boxes no longer rebuild the result. */
  const [edited, setEdited] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmMarkers, setConfirmMarkers] = useState(false);
  const [current, setCurrent] = useState(0);
  const paneA = useRef<CodePaneHandle>(null);
  const paneB = useRef<CodePaneHandle>(null);
  const output = useRef<OutputHandle>(null);
  const names = sideNames(operation, t);

  useEffect(() => {
    let live = true;
    ipc.conflictVersions(path, file).then(
      (loaded) => {
        if (!live) return;
        setVersions(loaded);
        setPicks(
          parseConflicts(loaded.merged ?? "").map(() => ({
            ours: false,
            theirs: false,
          })),
        );
      },
      (thrown: unknown) => {
        if (live) setError(toAppError(thrown));
      },
    );
    return () => {
      live = false;
    };
  }, [path, file]);

  const parts = useMemo(() => segments(versions?.merged ?? ""), [versions]);
  const blocks = useMemo(
    () => parts.flatMap((p) => (p.kind === "conflict" ? [p.block] : [])),
    [parts],
  );
  const linesA = useMemo(() => splitLines(sideText(parts, "ours")), [parts]);
  const linesB = useMemo(() => splitLines(sideText(parts, "theirs")), [parts]);
  const where = useMemo(
    () => ({
      a: conflictLines(parts, (b) => b.ours),
      b: conflictLines(parts, (b) => b.theirs),
    }),
    [parts],
  );
  const result = edited ?? composeResult(parts, picks);
  const left = parseConflicts(result).length;
  const outputStarts = useMemo(
    () =>
      conflictLines(parts, (block, i) => {
        const pick = picks[i] ?? { ours: false, theirs: false };
        return composeResult([{ kind: "conflict", block }], [pick]);
      }),
    [parts, picks],
  );

  /** Chosen conflicts in purple, unresolved ones (still with markers) in orange. */
  const outputBands = useMemo(() => {
    if (edited !== null) {
      return parseConflicts(edited).map((block) => ({
        start: edited.slice(0, block.start).split("\n").length - 1,
        count: edited.slice(block.start, block.end).split("\n").length - 1,
        tone: "bg-caution/20",
      }));
    }
    return outputStarts.map((range, i) => {
      const pick = picks[i];
      const chosen = Boolean(pick && (pick.ours || pick.theirs));
      const strong = i === current;
      return {
        start: range.start,
        count: range.count,
        tone: chosen
          ? strong
            ? "bg-[#9b4dca]/40"
            : "bg-[#9b4dca]/25"
          : strong
            ? "bg-caution/30"
            : "bg-caution/15",
      };
    });
  }, [edited, outputStarts, picks, current]);

  const toggle = (index: number, side: "ours" | "theirs") => {
    setPicks((all) =>
      all.map((pick, i) =>
        i === index ? { ...pick, [side]: !pick[side] } : pick,
      ),
    );
  };

  const go = (index: number) => {
    if (blocks.length === 0) return;
    const i = ((index % blocks.length) + blocks.length) % blocks.length;
    setCurrent(i);
    paneA.current?.scrollToLine(where.a[i]?.start ?? 0);
    paneB.current?.scrollToLine(where.b[i]?.start ?? 0);
    if (edited === null)
      output.current?.scrollToLine(outputStarts[i]?.start ?? 0);
  };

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
    finish(() => operationActions.save(path, file, result));
  };

  const box = (index: number, side: "ours" | "theirs") => (
    <input
      type="checkbox"
      aria-label={t("conflicts.include", {
        side: side === "ours" ? names.ours : names.theirs,
        index: index + 1,
      })}
      checked={picks[index]?.[side] ?? false}
      disabled={edited !== null}
      onChange={() => {
        toggle(index, side);
      }}
    />
  );
  const marksFor = (side: "ours" | "theirs"): Marked[] =>
    (side === "ours" ? where.a : where.b).map((range, index) => ({
      start: range.start,
      count: range.count,
      tone:
        index === current
          ? side === "ours"
            ? "bg-accent/30"
            : "bg-warning/30"
          : side === "ours"
            ? "bg-accent/15"
            : "bg-warning/15",
      gutter: box(index, side),
    }));

  const headLabel =
    head && head.kind !== "unborn"
      ? t("conflicts.paneCommit", {
          oid: head.oid.slice(0, 7),
          branch: head.kind === "branch" ? head.name : "HEAD",
        })
      : names.ours;

  const header = (
    <div className="flex shrink-0 items-center gap-2 border-b border-subtle px-3 py-2 text-xs">
      <TriangleAlert size={14} className="shrink-0 text-caution" />
      <span className="min-w-0 truncate font-mono text-sm text-fg" title={file}>
        {file}
      </span>
      <span className="shrink-0 text-muted">
        ({t("conflicts.count", { count: blocks.length })})
      </span>
      <span className="flex-1" />
      <Button
        className="h-7 border border-accent"
        disabled={busy}
        onClick={() => {
          finish(() => operationActions.take(path, file, "ours"));
        }}
      >
        {t("conflicts.takeFile", { side: names.ours })}
      </Button>
      <Button
        className="h-7 border border-warning"
        disabled={busy}
        onClick={() => {
          finish(() => operationActions.take(path, file, "theirs"));
        }}
      >
        {t("conflicts.takeFile", { side: names.theirs })}
      </Button>
      {versions && !versions.binary ? (
        <Button
          className="h-7 border border-success bg-success/15 hover:bg-success/30"
          disabled={busy}
          title={t("conflicts.save")}
          onClick={() => {
            if (left > 0) setConfirmMarkers(true);
            else save();
          }}
        >
          <Save size={13} />
          {t("conflicts.saveShort")}
        </Button>
      ) : null}
      <IconButton
        label={t("conflicts.close")}
        onClick={() => {
          close(path);
        }}
      >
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
  if (versions.binary) {
    return (
      <div className="flex h-full flex-col">
        {header}
        <p className="p-4 text-muted">
          {t("conflicts.binary", { ours: names.ours, theirs: names.theirs })}
        </p>
      </div>
    );
  }

  const paneTitle = (letter: string, title: string, tone: string) => (
    <div className="flex h-8 shrink-0 items-center gap-2 border-b border-subtle px-3 text-xs">
      <span
        className={`flex size-5 items-center justify-center rounded border font-bold ${tone}`}
      >
        {letter}
      </span>
      <span className="truncate text-fg">{title}</span>
    </div>
  );

  return (
    <div className="flex h-full flex-col">
      {header}
      {versions.ours === null || versions.theirs === null ? (
        <p className="shrink-0 border-b border-subtle px-3 py-1 text-xs text-caution">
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
      <div className="flex min-h-0 flex-1 basis-0">
        <section
          className="flex min-w-0 flex-1 flex-col border-r border-subtle"
          aria-label={headLabel}
        >
          {paneTitle(
            "A",
            `${headLabel} · ${blocks[0]?.oursLabel ?? ""}`,
            "border-accent text-accent",
          )}
          <CodePane ref={paneA} lines={linesA} marks={marksFor("ours")} />
        </section>
        <section
          className="flex min-w-0 flex-1 flex-col"
          aria-label={names.theirs}
        >
          {paneTitle(
            "B",
            `${names.theirs} · ${blocks[0]?.theirsLabel ?? ""}`,
            "border-warning text-warning",
          )}
          <CodePane ref={paneB} lines={linesB} marks={marksFor("theirs")} />
        </section>
      </div>
      <div className="flex min-h-0 flex-1 basis-0 flex-col border-t border-subtle">
        <div className="flex h-8 shrink-0 items-center gap-2 px-3 text-xs">
          <span className="text-sm font-semibold text-fg">
            {t("conflicts.output")}
          </span>
          <span className="flex-1" />
          {edited !== null ? (
            <>
              <span className="text-muted">{t("conflicts.editedHint")}</span>
              <Button
                className="h-6 border border-subtle"
                onClick={() => {
                  setEdited(null);
                }}
              >
                {t("conflicts.resetOutput")}
              </Button>
            </>
          ) : null}
          <span className={left > 0 ? "text-caution" : "text-success"}>
            {blocks.length > 0
              ? t("conflicts.position", {
                  index: current + 1,
                  total: blocks.length,
                })
              : t("conflicts.noneLeft")}
          </span>
          <IconButton
            label={t("conflicts.previous")}
            disabled={blocks.length === 0}
            onClick={() => go(current - 1)}
          >
            <ChevronUp size={14} />
          </IconButton>
          <IconButton
            label={t("conflicts.next")}
            disabled={blocks.length === 0}
            onClick={() => go(current + 1)}
          >
            <ChevronDown size={14} />
          </IconButton>
        </div>
        <OutputEditor
          ref={output}
          label={t("conflicts.output")}
          value={result}
          bands={outputBands}
          onChange={setEdited}
          onKeyDown={(event) => {
            // Escape leaves the editor instead of closing the view with unsaved edits.
            if (event.key === "Escape") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
      </div>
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
          <p>{t("conflicts.markersText", { count: left })}</p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
