import {
  ChevronDown,
  ChevronUp,
  CircleCheck,
  Loader2,
  Save,
  Sparkles,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { agentWrite, reportWritingError } from "../../app/agentWriting";
import { operationActions } from "../../app/operationActions";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { IconButton } from "../../components/ui/IconButton";
import { ipc, toAppError } from "../../services/ipc";
import { useConflicts } from "../../stores/conflicts";
import { notifyInfo } from "../../stores/notifications";
import { useSettings } from "../../stores/settings";
import { highlightLines, languageFor } from "../diff/highlight";
import { useRepoState } from "../../stores/repoState";
import type { AppError } from "../../types/generated/AppError";
import type { ConflictVersions } from "../../types/generated/ConflictVersions";
import type { Operation } from "../../types/generated/Operation";
import { alignedLine, type PaneId, stretches } from "./align";
import { CodePane, type CodePaneHandle, type Marked } from "./CodePane";
import { Connectors } from "./Connectors";
import { MarkerStrip, type StripMark } from "./MarkerStrip";
import { originBands, OriginLegend } from "./OriginBands";
import { provenance, wordChanges } from "./provenance";
import {
  type Band,
  type LineChange,
  OutputEditor,
  type OutputHandle,
} from "./OutputEditor";
import {
  type Pick,
  type Side,
  composeResult,
  withBase,
  conflictLines,
  conflictResult,
  lineMap,
  replaceRegion,
  fromWindows,
  parseConflicts,
  segments,
  sideText,
  togglePick,
  toggleLine,
  lineTaken,
  samePick,
} from "./markers";
import { errorText } from "../../i18n/errorText";

/** Names of the two sides: during a rebase "ours" is the branch being rebased onto. */
/** A ref name from a conflict marker label, without refs/heads/ or refs/remotes/. */
function shortRef(label: string): string {
  return label.replace(/^refs\/(heads|remotes|tags)\//, "");
}

/**
 * Who is who in a conflict, in words: short names for buttons, a title for
 * each pane, and a sentence for the whole file. Git's own marker labels
 * ("Updated upstream", "Stashed changes", "HEAD") say little, so the names
 * come from the operation and the branch.
 */
function describeSides(
  operation: Operation | null,
  branch: string,
  oid: string | null,
  theirsLabel: string,
  t: TFunction,
) {
  const kind = operation?.kind ?? "stash";
  const theirs = shortRef(theirsLabel);
  const current = oid
    ? t("conflicts.panes.current", { branch, oid: oid.slice(0, 7) })
    : t("conflicts.panes.currentNoCommit", { branch });
  switch (kind) {
    case "rebase":
      return {
        ours: t("conflicts.sides.upstream"),
        theirs: t("conflicts.sides.yourCommit"),
        paneA: t("conflicts.panes.rebaseBase"),
        paneB: t("conflicts.panes.rebaseCommit", { commit: theirs }),
        context: t("conflicts.context.rebase", { branch }),
      };
    case "cherryPick":
    case "revert":
      return {
        ours: t("conflicts.sides.current"),
        theirs: t("conflicts.sides.incoming"),
        paneA: current,
        paneB: t(`conflicts.panes.${kind}`, { commit: theirs }),
        context: t(`conflicts.context.${kind}`, { branch, commit: theirs }),
      };
    case "merge":
      return {
        ours: t("conflicts.sides.current"),
        theirs: t("conflicts.sides.incoming"),
        paneA: current,
        paneB: t("conflicts.panes.merge", { source: theirs }),
        context: t("conflicts.context.merge", { source: theirs, branch }),
      };
    default:
      return {
        ours: t("conflicts.sides.current"),
        theirs: t("conflicts.sides.stash"),
        paneA: current,
        paneB: t("conflicts.panes.stash"),
        context: t("conflicts.context.stash", { branch }),
      };
  }
}

/** Lines of a conflict side; the last line may lack its newline. */
const lineCount = (text: string) =>
  (text.match(/\n/g)?.length ?? 0) +
  (text !== "" && !text.endsWith("\n") ? 1 : 0);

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
  /** The file has Windows line endings. */
  const [windows, setWindows] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmMarkers, setConfirmMarkers] = useState(false);
  const [current, setCurrent] = useState(0);
  const paneA = useRef<CodePaneHandle>(null);
  const paneB = useRef<CodePaneHandle>(null);
  // Scroll positions of A and B, for the bands between them: read from both
  // panes at once and drawn before the next paint, so bands stay attached to
  // their places even when scrolling fast.
  const [scrolls, setScrolls] = useState({ a: 0, b: 0 });
  const updateBands = () => {
    flushSync(() => {
      setScrolls({
        a: paneA.current?.top() ?? 0,
        b: paneB.current?.top() ?? 0,
      });
    });
  };
  const output = useRef<OutputHandle>(null);
  // During a rebase HEAD is detached: the rebased branch has the name.
  const branchName =
    operation?.kind === "rebase" && operation.branch
      ? operation.branch
      : head?.kind === "branch"
        ? head.name
        : "HEAD";
  const headOid = head && head.kind !== "unborn" ? head.oid : null;

  useEffect(() => {
    let live = true;
    ipc.conflictVersions(path, file).then(
      (loaded) => {
        if (!live) return;
        const { merged, mergedBase } = loaded;
        const plain = fromWindows(merged ?? "");
        // Worked on with "\n", as the text field gives it; saved as it was.
        setWindows(plain !== null);
        setVersions(
          plain === null
            ? loaded
            : {
                ...loaded,
                merged: plain,
                mergedBase: mergedBase?.replaceAll("\r\n", "\n") ?? null,
                ours: loaded.ours?.replaceAll("\r\n", "\n") ?? null,
                theirs: loaded.theirs?.replaceAll("\r\n", "\n") ?? null,
              },
        );
        setPicks(parseConflicts(merged ?? "").map(() => []));
      },
      (thrown: unknown) => {
        if (live) setError(toAppError(thrown));
      },
    );
    return () => {
      live = false;
    };
  }, [path, file]);

  const parts = useMemo(
    () =>
      versions
        ? withBase(
            segments(versions.merged ?? "", versions),
            versions.mergedBase,
            versions,
          )
        : [],
    [versions],
  );
  const blocks = useMemo(
    () => parts.flatMap((p) => (p.kind === "conflict" ? [p.block] : [])),
    [parts],
  );
  const names = describeSides(
    operation,
    branchName,
    headOid,
    blocks[0]?.theirsLabel ?? "",
    t,
  );
  const linesA = useMemo(() => splitLines(sideText(parts, "ours")), [parts]);
  const linesB = useMemo(() => splitLines(sideText(parts, "theirs")), [parts]);
  // Syntax colours, as in diffs (Settings > Diff); a whole side at once so
  // block comments and strings keep their colours across lines.
  const syntax = useSettings((state) => state.diffSyntax);
  const language = syntax ? languageFor(file) : null;
  const htmlA = useMemo(
    () => (language ? highlightLines(linesA.join("\n"), language) : undefined),
    [linesA, language],
  );
  const htmlB = useMemo(
    () => (language ? highlightLines(linesB.join("\n"), language) : undefined),
    [linesB, language],
  );
  const where = useMemo(
    () => ({
      a: conflictLines(parts, (b) => b.ours),
      b: conflictLines(parts, (b) => b.theirs),
    }),
    [parts],
  );
  // Shown as the reference does: an unresolved conflict as the common
  // ancestor's lines; saved with its markers, so it is not lost.
  const composed = useMemo(
    () => composeResult(parts, picks, "base"),
    [parts, picks],
  );
  const result = edited ?? composed;
  const plainResult = edited ?? composeResult(parts, picks, "markers");
  const toSave = windows ? plainResult.replaceAll("\n", "\r\n") : plainResult;
  const left =
    edited === null
      ? picks.filter((pick) => pick.length === 0).length
      : parseConflicts(edited).length;
  const outputStarts = useMemo(
    () =>
      conflictLines(parts, (block, i) =>
        conflictResult(block, picks[i] ?? [], "base"),
      ),
    [parts, picks],
  );
  /** Where each line of the composed result is in the hand-edited one; null when edited. */
  const editedMap = useMemo(
    () =>
      edited === null
        ? null
        : lineMap(composed.split("\n"), edited.split("\n")),
    [composed, edited],
  );

  /**
   * Output highlights, as in the reference: lines taken from A in its colour
   * with "A" in the gutter, from B likewise, and unresolved conflicts (still
   * with markers) in purple. After a hand edit, unchanged lines keep their
   * highlight and edited lines lose it.
   */
  const settled = useDeferredValue(edited);
  // Typing goes first: the marks follow as soon as there is time.
  const marked = edited === null ? null : (settled ?? edited);
  const origins = useMemo(
    () => (marked === null ? null : provenance(parts, marked)),
    [parts, marked],
  );
  /** Lines taken from a side and changed: what changed in them. */
  const lineChanges = useMemo(() => {
    const map = new Map<number, LineChange>();
    if (!origins || marked === null) return map;
    const lines = marked.split("\n");
    origins.forEach((item, line) => {
      if (item?.source === undefined) return;
      map.set(line, {
        source: item.source,
        ...wordChanges(item.source, lines[line] ?? ""),
      });
    });
    return map;
  }, [origins, marked]);
  /** The marks beside the output: each conflict, or after an edit each changed stretch. */
  const stripMarks = useMemo((): StripMark[] => {
    if (edited === null)
      return blocks.map((_, i) => ({
        start: outputStarts[i]?.start ?? 0,
        count: outputStarts[i]?.count ?? 1,
        resolved: (picks[i] ?? []).length > 0,
        current: i === current,
        index: i,
      }));
    return originBands(origins ?? []).map((band) => ({
      start: band.start,
      count: band.count,
      resolved: band.letter !== undefined,
      current: false,
      index: null,
    }));
  }, [edited, blocks, outputStarts, picks, current, origins]);
  const outputBands = useMemo((): Band[] => {
    const bands: Band[] = [];
    blocks.forEach((block, i) => {
      const pick = picks[i] ?? [];
      const start = outputStarts[i]?.start ?? 0;
      const strong = i === current;
      if (pick.length === 0) {
        bands.push({
          start,
          count: outputStarts[i]?.count ?? 0,
          tone: strong ? "bg-[#9b4dca]/40" : "bg-[#9b4dca]/25",
        });
        return;
      }
      let line = start;
      for (const item of pick) {
        const side = typeof item === "string" ? item : item.side;
        const count = typeof item === "string" ? lineCount(block[item]) : 1;
        bands.push({
          start: line,
          count,
          letter: side === "ours" ? "A" : "B",
          tone:
            side === "ours"
              ? strong
                ? "bg-accent/30"
                : "bg-accent/15"
              : strong
                ? "bg-warning/30"
                : "bg-warning/15",
        });
        line += count;
      }
    });
    if (edited === null) return bands;
    // Edited by hand or by the agent: each changed line shows where it
    // comes from, so the resolution can be checked line by line.
    return originBands(origins ?? []);
  }, [blocks, outputStarts, picks, current, edited, origins]);

  /**
   * Scrolling one pane scrolls the other two to the matching lines, so the
   * place of a conflict stays in view on every side (as in the reference).
   * After a hand edit the output follows through the map of unchanged lines,
   * and scrolling the output moves nothing else.
   */
  const aligned = useMemo(() => stretches(parts, picks), [parts, picks]);
  const follow = (from: PaneId, line: number) => {
    if (from === "output" && editedMap) return;
    const targets: PaneId[] = ["a", "b", "output"];
    for (const to of targets) {
      if (to === from) continue;
      let target = alignedLine(aligned, from, to, line);
      if (to === "output" && editedMap) {
        const whole = Math.floor(target);
        const moved = editedMap[whole];
        target = (moved ?? whole) + (target - whole);
      }
      if (to === "a") paneA.current?.followLine(target);
      else if (to === "b") paneB.current?.followLine(target);
      else output.current?.followLine(target);
    }
  };

  // Opening a file shows its first conflict, in the three panes.
  const shownFirst = useRef<ConflictVersions | null>(null);
  useEffect(() => {
    if (!versions || shownFirst.current === versions || blocks.length === 0)
      return;
    const frame = requestAnimationFrame(() => {
      shownFirst.current = versions;
      setCurrent(0);
      paneA.current?.scrollToLine(where.a[0]?.start ?? 0);
      paneB.current?.scrollToLine(where.b[0]?.start ?? 0);
      output.current?.scrollToLine(outputStarts[0]?.start ?? 0);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [versions, blocks, where, outputStarts]);

  /**
   * Applies new picks. After a hand edit only the changed conflicts are
   * rewritten in the edited text, so edits elsewhere are kept.
   */
  const applyPicks = (next: Pick[]) => {
    if (edited !== null) {
      const oldLines = composed.split("\n");
      let lines = edited.split("\n");
      for (let i = blocks.length - 1; i >= 0; i--) {
        const before = picks[i] ?? [];
        const after = next[i] ?? [];
        const block = blocks[i];
        if (!block || samePick(before, after)) continue;
        const range = outputStarts[i] ?? { start: 0, count: 0 };
        const replacement = conflictResult(block, after, "base")
          .replace(/\n$/, "")
          .split("\n");
        lines = replaceRegion(
          oldLines,
          lines,
          range.start,
          range.count,
          replacement,
        );
      }
      setEdited(lines.join("\n"));
    }
    setPicks(next);
  };
  const toggle = (index: number, side: Side) => {
    applyPicks(
      picks.map((pick, i) => (i === index ? togglePick(pick, side) : pick)),
    );
  };
  /** One line of a side of a conflict, in or out of the result. */
  const toggleLineAt = (index: number, side: Side, line: number) => {
    const block = blocks[index];
    if (!block) return;
    applyPicks(
      picks.map((pick, i) =>
        i === index ? toggleLine(pick, block, side, line) : pick,
      ),
    );
  };
  /** The check box of a pane: this side in every conflict, or in none. */
  const toggleAll = (side: Side) => {
    const every = picks.every((pick) => pick.includes(side));
    applyPicks(
      picks.map((pick) =>
        every
          ? pick.filter(
              (item) =>
                item !== side &&
                !(typeof item !== "string" && item.side === side),
            )
          : pick.includes(side)
            ? pick
            : togglePick(pick, side),
      ),
    );
  };
  const sideState = (side: Side) => {
    const count = picks.filter((pick) => pick.includes(side)).length;
    return {
      all: count > 0 && count === picks.length,
      some: count > 0 && count < picks.length,
    };
  };
  const reset = () => {
    setEdited(null);
    setPicks(blocks.map(() => []));
  };

  const go = (index: number) => {
    if (blocks.length === 0) return;
    const i = ((index % blocks.length) + blocks.length) % blocks.length;
    setCurrent(i);
    paneA.current?.scrollToLine(where.a[i]?.start ?? 0);
    paneB.current?.scrollToLine(where.b[i]?.start ?? 0);
    const line = outputStarts[i]?.start ?? 0;
    output.current?.scrollToLine(editedMap ? (editedMap[line] ?? line) : line);
  };

  /**
   * Asks the user's agent to resolve every conflict (AIW-7); its answer goes
   * to the output, to check and save as usual.
   */
  const [resolving, setResolving] = useState(false);
  const resolveWithAgent = () => {
    const around = 15;
    const lastLines = (text: string) =>
      text.split("\n").slice(-around - 1).join("\n");
    const firstLines = (text: string) =>
      text.split("\n").slice(0, around).join("\n");
    const conflicts = parts.flatMap((part, index) => {
      if (part.kind !== "conflict") return [];
      const before = parts[index - 1];
      const after = parts[index + 1];
      return [
        {
          before: before?.kind === "text" ? lastLines(before.text) : "",
          ours: part.block.ours,
          base: part.block.base,
          theirs: part.block.theirs,
          after: after?.kind === "text" ? firstLines(after.text) : "",
        },
      ];
    });
    setResolving(true);
    agentWrite(path, {
      kind: "resolve",
      file,
      oursLabel: `${names.ours}: ${branchName}`,
      theirsLabel: `${names.theirs}: ${blocks[0]?.theirsLabel ?? ""}`,
      conflicts,
    })
      .then((written) => {
        let conflict = 0;
        const text = parts
          .map((part) =>
            part.kind === "text" ? part.text : (written.parts[conflict++] ?? ""),
          )
          .join("");
        setEdited(text);
        notifyInfo(t("conflicts.resolvedByAgent", { count: conflicts.length }));
      }, reportWritingError)
      .finally(() => {
        setResolving(false);
      });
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
    finish(() => operationActions.save(path, file, toSave));
  };

  const box = (index: number, side: Side) => {
    const checked = picks[index]?.includes(side) ?? false;
    return (
      <span className="flex items-center gap-0.5">
        <input
          type="checkbox"
          aria-label={t("conflicts.include", {
            side: side === "ours" ? names.ours : names.theirs,
            index: index + 1,
          })}
          checked={checked}
          onChange={() => {
            toggle(index, side);
          }}
        />
        {/* A fixed slot, so the check box does not move when the mark appears. */}
        <span className="flex w-3.5 shrink-0 justify-center">
          {checked ? (
            <CircleCheck size={12} className="text-success" aria-hidden />
          ) : null}
        </span>
      </span>
    );
  };
  /**
   * "»" takes this side into the result, "×" leaves it out (with nothing
   * chosen yet, the other side is taken), as in PhpStorm's merge view.
   */
  const sideActions = (index: number, side: Side) => {
    const pick = picks[index] ?? [];
    const taken = pick.includes(side);
    const other: Side = side === "ours" ? "theirs" : "ours";
    const name = side === "ours" ? names.ours : names.theirs;
    const button =
      "flex size-4 items-center justify-center rounded border border-subtle bg-surface text-[11px] leading-none text-fg hover:border-accent disabled:opacity-40";
    return (
      <>
        <button
          type="button"
          className={button}
          title={t("conflicts.applySide", { side: name })}
          aria-label={t("conflicts.applySide", { side: name })}
          disabled={taken}
          onClick={() => {
            toggle(index, side);
          }}
        >
          »
        </button>
        <button
          type="button"
          className={button}
          title={t("conflicts.ignoreSide", { side: name })}
          aria-label={t("conflicts.ignoreSide", { side: name })}
          disabled={!taken && pick.length > 0}
          onClick={() => {
            if (taken) toggle(index, side);
            else toggle(index, other);
          }}
        >
          ×
        </button>
      </>
    );
  };
  const marksFor = (side: Side): Marked[] =>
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
      onClick: () => {
        toggle(index, side);
      },
      onLine: (line) => {
        toggleLineAt(index, side, line);
      },
      taken: (line) => lineTaken(picks[index] ?? [], side, line),
      lineLabels: {
        take: t("conflicts.takeLine"),
        drop: t("conflicts.dropLine"),
      },
      edge: side === "ours" ? "bg-accent" : "bg-warning",
      actions: sideActions(index, side),
    }));

  const header = (
    <div className="flex shrink-0 items-center gap-2 whitespace-nowrap border-b border-subtle px-3 py-2 text-xs">
      <TriangleAlert size={14} className="shrink-0 text-caution" />
      <span className="min-w-0 truncate font-mono text-sm text-fg" title={file}>
        {file}
      </span>
      <span className="shrink-0 text-muted">
        ({t("conflicts.count", { count: blocks.length })})
      </span>
      <span className="min-w-0 truncate text-muted" title={names.context}>
        · {names.context}
      </span>
      <span className="flex-1" />
      {blocks.length > 0 && versions && !versions.binary ? (
        <Button
          className="h-7 border border-[#9b4dca] text-fg"
          disabled={busy || resolving}
          title={t("conflicts.resolveWithAgentHint")}
          onClick={resolveWithAgent}
        >
          {resolving ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <Sparkles size={13} />
          )}
          {resolving
            ? t("conflicts.resolving")
            : t("conflicts.resolveWithAgent")}
        </Button>
      ) : null}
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
          {errorText(error)}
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

  const paneTitle = (
    side: Side,
    letter: string,
    title: string,
    tone: string,
  ) => {
    const state = sideState(side);
    return (
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-subtle px-2 text-xs">
        <input
          type="checkbox"
          aria-label={t("conflicts.includeAll", { side: letter })}
          checked={state.all}
          ref={(element) => {
            if (element) element.indeterminate = state.some;
          }}
          disabled={blocks.length === 0}
          onChange={() => {
            toggleAll(side);
          }}
        />
        <span
          className={`flex size-5 items-center justify-center rounded border font-bold ${tone}`}
        >
          {letter}
        </span>
        <span className="truncate text-fg">{title}</span>
      </div>
    );
  };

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
          aria-label={names.paneA}
        >
          {paneTitle("ours", "A", names.paneA, "border-accent text-accent")}
          <CodePane
            ref={paneA}
            lines={linesA}
            html={htmlA}
            marks={marksFor("ours")}
            onScrollLine={(line) => {
              follow("a", line);
            }}
            onViewport={updateBands}
          />
        </section>
        <div className="flex shrink-0 flex-col border-r border-subtle">
          <div className="h-8 shrink-0 border-b border-subtle" />
          <Connectors
            links={where.a.map((a, index) => ({
              a,
              b: where.b[index] ?? { start: 0, count: 0 },
              current: index === current,
            }))}
            scrollA={scrolls.a}
            scrollB={scrolls.b}
            onSelect={go}
          />
        </div>
        <section
          className="flex min-w-0 flex-1 flex-col"
          aria-label={names.paneB}
        >
          {paneTitle("theirs", "B", names.paneB, "border-warning text-warning")}
          <CodePane
            ref={paneB}
            lines={linesB}
            html={htmlB}
            marks={marksFor("theirs")}
            onScrollLine={(line) => {
              follow("b", line);
            }}
            onViewport={updateBands}
          />
        </section>
      </div>
      <div className="flex min-h-0 flex-1 basis-0 flex-col border-t border-subtle">
        <div className="flex h-8 shrink-0 items-center gap-2 px-3 text-xs">
          <span className="text-sm font-semibold text-fg">
            {t("conflicts.output")}
          </span>
          <span className="flex-1" />
          {edited !== null ? <OriginLegend /> : null}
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
          <Button
            className="h-6 border border-accent"
            disabled={blocks.length === 0}
            onClick={reset}
          >
            {t("conflicts.reset")}
          </Button>
        </div>
        <div className="flex min-h-0 flex-1">
        <OutputEditor
          ref={output}
          label={t("conflicts.output")}
          value={result}
          language={language}
          bands={outputBands}
          changes={lineChanges}
          onScrollLine={(line) => {
            follow("output", line);
          }}
          onChange={setEdited}
          onKeyDown={(event) => {
            // Escape leaves the editor instead of closing the view with unsaved edits.
            if (event.key === "Escape") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
        <MarkerStrip
          marks={stripMarks}
          lines={result.split("\n").length}
          label={t("conflicts.stripLabel")}
          onSelect={go}
        />
        </div>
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
