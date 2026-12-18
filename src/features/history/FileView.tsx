/**
 * File history (HIST-1..5) and blame (BLAME-1..4) in the centre of a tab.
 * History: the commits that changed the file, following renames, with the
 * change of the selected commit; a second commit chosen with Ctrl or Shift
 * compares the two versions. Blame: every line with the commit that last
 * changed it; a click on a line selects its commit.
 */
import { Search, X } from "lucide-react";
import {
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { primaryKey } from "../../utils/platform";
import { shortcutLabel } from "../../app/shortcuts";

import { Button } from "../../components/ui/Button";
import i18n from "../../i18n";
import { ContextMenu, type MenuItem } from "../../components/ui/ContextMenu";
import { IconButton } from "../../components/ui/IconButton";
import { ipc, toAppError } from "../../services/ipc";
import { type FileViewTarget, useFileView } from "../../stores/fileView";
import { useEditor } from "../../stores/editor";
import { useGraph } from "../../stores/graph";
import { notifyInfo, reportError } from "../../stores/notifications";
import { useRepoState } from "../../stores/repoState";
import type { AppError } from "../../types/generated/AppError";
import type { Blame } from "../../types/generated/Blame";
import type { BlameCommit } from "../../types/generated/BlameCommit";
import type { FileCommit } from "../../types/generated/FileCommit";
import { shortOid } from "../../utils/git";
import { formatDateTime } from "../../utils/time";
import { DiffView } from "../diff/DiffView";
import { highlightLine, languageFor } from "../diff/highlight";
import { FindBar } from "../find/FindBar";
import { currentFinder } from "../find/finders";
import { revealInline } from "../find/reveal";
import { useFind } from "../find/useFind";
import { versionsTarget } from "./fileHistory";

const ROW = 20;
const OVERSCAN = 30;
const UNCOMMITTED = /^0+$/;

function ErrorText({ error }: { error: AppError }) {
  const { t } = useTranslation();
  return (
    <p role="alert" className="select-text p-6 text-danger">
      {t(`errors.${error.code}`)} {error.detail}
    </p>
  );
}

/** Selects a commit in the graph and shows the graph (HIST-5, BLAME-2). */
function showInGraph(path: string, oid: string) {
  useFileView.getState().close(path);
  void useGraph
    .getState()
    .revealCommit(path, oid)
    .then((found) => {
      if (!found) notifyInfo(i18n.t("fileView.notInGraph"));
    });
}

function History({
  path,
  target,
}: {
  path: string;
  target: FileViewTarget;
}) {
  const { t, i18n } = useTranslation();
  const [commits, setCommits] = useState<FileCommit[] | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [selected, setSelected] = useState<string | null>(target.focus);
  const [compare, setCompare] = useState<string | null>(null);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    commit: FileCommit;
  } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const refreshed = useRepoState(
    (state) => state.repos[path]?.snapshot?.refsFingerprint,
  );

  useEffect(() => {
    let live = true;
    ipc.fileHistory(path, target.file).then(
      (list) => {
        if (!live) return;
        setError(null);
        setCommits(list);
        setSelected((current) =>
          current && list.some((c) => c.oid === current)
            ? current
            : (list[0]?.oid ?? null),
        );
      },
      (thrown: unknown) => {
        if (live) setError(toAppError(thrown));
      },
    );
    return () => {
      live = false;
    };
  }, [path, target.file, refreshed]);

  // The focused commit scrolls into view once the list is there.
  useEffect(() => {
    if (!commits || !target.focus) return;
    const index = commits.findIndex((c) => c.oid === target.focus);
    if (index >= 0 && listRef.current)
      listRef.current.scrollTop = Math.max(0, index * 44 - 120);
  }, [commits, target.focus]);

  const diffTarget = useMemo(() => {
    if (!commits || !selected) return null;
    const newer = commits.find((c) => c.oid === selected);
    if (!newer) return null;
    const older = compare ? commits.find((c) => c.oid === compare) : null;
    return versionsTarget(commits, newer, older ?? null);
  }, [commits, selected, compare]);

  const choose = (event: MouseEvent, commit: FileCommit) => {
    if ((primaryKey(event) || event.shiftKey) && selected && selected !== commit.oid) {
      setCompare(commit.oid === compare ? null : commit.oid);
      return;
    }
    setSelected(commit.oid);
    setCompare(null);
  };

  const onKey = (event: KeyboardEvent) => {
    if (!commits || (event.key !== "ArrowDown" && event.key !== "ArrowUp"))
      return;
    event.preventDefault();
    const index = commits.findIndex((c) => c.oid === selected);
    const next = commits[index + (event.key === "ArrowDown" ? 1 : -1)];
    if (next) {
      setSelected(next.oid);
      setCompare(null);
    }
  };

  const menuItems = (commit: FileCommit): MenuItem[] => [
    {
      label: t("fileView.menu.showInGraph"),
      onSelect: () => {
        showInGraph(path, commit.oid);
      },
    },
    {
      label: t("fileView.menu.openVersion"),
      onSelect:
        commit.status === "D"
          ? undefined
          : () =>
              void ipc
                .fileVersionOpen(path, commit.oid, commit.path)
                .catch((thrown: unknown) => {
                  reportError(toAppError(thrown), t("fileView.openFailed"));
                }),
    },
    {
      label: t("fileView.menu.blameHere"),
      onSelect:
        commit.status === "D"
          ? undefined
          : () => {
              useFileView.getState().open(path, {
                file: commit.path,
                mode: "blame",
                rev: commit.oid,
                focus: null,
              });
            },
    },
    {
      label: t("fileView.menu.compare"),
      separatorBefore: true,
      onSelect:
        selected && selected !== commit.oid
          ? () => {
              setCompare(commit.oid);
            }
          : undefined,
    },
  ];

  if (error) return <ErrorText error={error} />;
  if (!commits) return <p className="p-6 text-muted">{t("common.loading")}</p>;
  if (commits.length === 0)
    return <p className="p-6 text-muted">{t("fileView.noHistory")}</p>;
  return (
    <div className="flex min-h-0 flex-1">
      <div
        ref={listRef}
        role="listbox"
        aria-label={t("fileView.commits")}
        tabIndex={0}
        className="w-[38%] min-w-60 max-w-xl shrink-0 overflow-y-auto border-r border-subtle focus:outline-none"
        onKeyDown={onKey}
      >
        {commits.map((commit) => {
          const isSelected = commit.oid === selected;
          const isCompared = commit.oid === compare;
          return (
            <div
              key={commit.oid}
              role="option"
              aria-selected={isSelected || isCompared}
              className={`flex h-11 cursor-pointer flex-col justify-center border-b border-subtle px-3 ${
                isSelected
                  ? "bg-selection"
                  : isCompared
                    ? "bg-accent/15"
                    : "hover:bg-raised"
              }`}
              title={`${commit.subject}\n${commit.author} <${commit.email}>\n${formatDateTime(commit.time, i18n.language)}${commit.oldPath ? `\n${commit.oldPath} → ${commit.path}` : ""}`}
              onClick={(event) => {
                choose(event, commit);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                setMenu({ x: event.clientX, y: event.clientY, commit });
              }}
              onDoubleClick={() => {
                showInGraph(path, commit.oid);
              }}
            >
              <span className="flex items-center gap-2">
                {commit.status ? (
                  <span
                    className="w-4 shrink-0 text-center font-mono text-[11px] text-muted"
                    title={t(`fileView.status.${commit.status}`, {
                      defaultValue: commit.status,
                    })}
                  >
                    {commit.status}
                  </span>
                ) : null}
                <span className="min-w-0 flex-1 truncate">
                  {commit.subject}
                </span>
              </span>
              <span className="flex gap-2 pl-6 text-[11px] text-muted">
                <span className="truncate">{commit.author}</span>
                <span className="shrink-0">
                  {formatDateTime(commit.time, i18n.language)}
                </span>
                <span className="ml-auto shrink-0 font-mono">
                  {shortOid(commit.oid)}
                </span>
              </span>
            </div>
          );
        })}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        {compare ? (
          <p className="shrink-0 border-b border-subtle bg-surface px-3 py-1 text-xs text-muted">
            {t("fileView.comparing")}{" "}
            <button
              type="button"
              className="text-accent hover:underline"
              onClick={() => {
                setCompare(null);
              }}
            >
              {t("fileView.stopComparing")}
            </button>
          </p>
        ) : null}
        {diffTarget ? (
          <DiffView
            key={JSON.stringify(diffTarget.source)}
            path={path}
            target={diffTarget}
            embedded
          />
        ) : null}
      </div>
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems(menu.commit)}
          onClose={() => {
            setMenu(null);
          }}
        />
      ) : null}
    </div>
  );
}

/** A stable colour per commit age: newer lines are brighter. */
function ageAlpha(time: number, newest: number, oldest: number): number {
  if (newest <= oldest) return 0.9;
  return 0.25 + (0.65 * (time - oldest)) / (newest - oldest);
}

function BlameView({
  path,
  target,
}: {
  path: string;
  target: FileViewTarget;
}) {
  const { t, i18n } = useTranslation();
  const [blame, setBlame] = useState<Blame | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(600);
  const scrollRef = useRef<HTMLDivElement>(null);
  const status = useRepoState((state) =>
    target.rev ? null : state.repos[path]?.snapshot?.changes,
  );

  useEffect(() => {
    let live = true;
    ipc.fileBlame(path, target.file, target.rev).then(
      (loaded) => {
        if (!live) return;
        setError(null);
        setBlame(loaded);
      },
      (thrown: unknown) => {
        if (live) setError(toAppError(thrown));
      },
    );
    return () => {
      live = false;
    };
  }, [path, target.file, target.rev, status]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      setViewport(element.clientHeight);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [blame]);

  const root = useRef<HTMLDivElement>(null);
  const { find, mark, input } = useFind({
    lines: useCallback(
      () =>
        (blame?.lines ?? []).map(({ text }, row) => ({
          row,
          column: "one",
          text,
        })),
      [blame],
    ),
    topRow: () => Math.floor(scrollTop / ROW),
    reveal: (row) => {
      const element = scrollRef.current;
      if (!element) return;
      const top = row * ROW;
      if (
        top < element.scrollTop ||
        top + ROW > element.scrollTop + element.clientHeight
      )
        element.scrollTop = Math.max(0, top - element.clientHeight / 3);
    },
    revealSideways: (found) => {
      revealInline(found, scrollRef.current);
    },
    container: root,
  });

  const language = languageFor(target.file);
  const range = useMemo(() => {
    const times = (blame?.commits ?? [])
      .filter((c) => !UNCOMMITTED.test(c.oid))
      .map((c) => c.time);
    return { newest: Math.max(0, ...times), oldest: Math.min(...times) };
  }, [blame]);

  if (error) return <ErrorText error={error} />;
  if (!blame) return <p className="p-6 text-muted">{t("common.loading")}</p>;

  const commitOf = (index: number): BlameCommit | undefined => {
    const line = blame.lines[index];
    return line ? blame.commits[line.commit] : undefined;
  };
  const selectedCommit = chosen !== null ? blame.commits[chosen] : undefined;
  const first = Math.max(0, Math.floor(scrollTop / ROW) - OVERSCAN);
  const last = Math.min(
    blame.lines.length,
    Math.ceil((scrollTop + viewport) / ROW) + OVERSCAN,
  );
  const digits = String(blame.lines.length).length;
  const rows = [];
  for (let index = first; index < last; index++) {
    const line = blame.lines[index];
    if (!line) continue;
    const commit = blame.commits[line.commit];
    if (!commit) continue;
    const startsRun = blame.lines[index - 1]?.commit !== line.commit;
    const local = UNCOMMITTED.test(commit.oid);
    const active = chosen === line.commit;
    rows.push(
      <div
        key={index}
        className={`absolute inset-x-0 flex ${active ? "bg-selection" : ""}`}
        style={{ top: index * ROW, height: ROW }}
      >
        <button
          type="button"
          className={`flex w-80 shrink-0 items-center gap-2 border-r border-subtle px-2 text-left text-[11px] ${startsRun ? "border-t border-t-subtle/60" : ""} hover:bg-raised`}
          style={{
            boxShadow: local
              ? "inset 3px 0 0 var(--gm-warning, #e5a50a)"
              : `inset 3px 0 0 rgba(96,165,250,${ageAlpha(commit.time, range.newest, range.oldest).toFixed(2)})`,
          }}
          title={
            local
              ? t("fileView.notCommitted")
              : `${commit.summary}\n${commit.author} <${commit.email}>\n${formatDateTime(commit.time, i18n.language)}\n${commit.oid}`
          }
          onClick={() => {
            setChosen(active ? null : line.commit);
          }}
        >
          {startsRun ? (
            local ? (
              <span className="italic text-warning">
                {t("fileView.notCommitted")}
              </span>
            ) : (
              <>
                <span className="shrink-0 font-mono text-muted">
                  {shortOid(commit.oid)}
                </span>
                <span className="w-20 shrink-0 truncate text-muted">
                  {commit.author}
                </span>
                <span className="min-w-0 flex-1 truncate text-fg">
                  {commit.summary}
                </span>
              </>
            )
          ) : null}
        </button>
        <span
          className="shrink-0 select-none px-2 text-right font-mono text-[11px] leading-5 text-muted"
          style={{ width: `${digits + 2}ch` }}
        >
          {index + 1}
        </span>
        <span
          className="whitespace-pre pr-4 font-mono text-xs leading-5"
          // highlightLine escapes all text; mark adds only <mark> tags.
          dangerouslySetInnerHTML={{
            __html: mark
              ? mark(index, "one", highlightLine(line.text, language))
              : highlightLine(line.text, language),
          }}
        />
      </div>,
    );
  }

  return (
    <div
      ref={root}
      tabIndex={-1}
      className="relative flex min-h-0 flex-1 flex-col outline-none"
    >
      <FindBar find={find} input={input} />
      {selectedCommit ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-subtle bg-surface px-3 py-1 text-xs">
          {UNCOMMITTED.test(selectedCommit.oid) ? (
            <span className="text-warning">{t("fileView.notCommitted")}</span>
          ) : (
            <>
              <span className="font-mono text-muted">
                {shortOid(selectedCommit.oid)}
              </span>
              <span className="min-w-0 truncate font-medium">
                {selectedCommit.summary}
              </span>
              <span className="text-muted">
                {selectedCommit.author} ·{" "}
                {formatDateTime(selectedCommit.time, i18n.language)}
              </span>
              <span className="ml-auto flex gap-1">
                <Button
                  className="h-6 border border-subtle"
                  onClick={() => {
                    showInGraph(path, selectedCommit.oid);
                  }}
                >
                  {t("fileView.menu.showInGraph")}
                </Button>
                <Button
                  className="h-6 border border-subtle"
                  onClick={() => {
                    // The change of the file in that commit (BLAME-3).
                    useFileView.getState().open(path, {
                      file: target.file,
                      mode: "history",
                      rev: null,
                      focus: selectedCommit.oid,
                    });
                  }}
                >
                  {t("fileView.showChange")}
                </Button>
                {selectedCommit.previous ? (
                  <Button
                    className="h-6 border border-subtle"
                    title={t("fileView.blameBeforeHint")}
                    onClick={() => {
                      const [oid, file] = selectedCommit.previous ?? ["", ""];
                      setChosen(null);
                      useFileView.getState().open(path, {
                        file,
                        mode: "blame",
                        rev: oid,
                        focus: null,
                      });
                    }}
                  >
                    {t("fileView.blameBefore")}
                  </Button>
                ) : null}
              </span>
            </>
          )}
        </div>
      ) : null}
      <div
        ref={scrollRef}
        className="relative min-h-0 flex-1 overflow-auto"
        onScroll={(event) => {
          setScrollTop(event.currentTarget.scrollTop);
        }}
      >
        <div
          className="relative min-w-full"
          style={{ height: blame.lines.length * ROW }}
        >
          {rows}
        </div>
      </div>
      {commitOf(0) === undefined ? (
        <p className="p-6 text-muted">{t("fileView.empty")}</p>
      ) : null}
    </div>
  );
}

export function FileView({
  path,
  target,
}: {
  path: string;
  target: FileViewTarget;
}) {
  const { t } = useTranslation();
  const close = useFileView((state) => state.close);
  const open = useFileView((state) => state.open);
  const [directory, name] = (() => {
    const at = target.file.lastIndexOf("/");
    return at < 0
      ? ["", target.file]
      : [target.file.slice(0, at + 1), target.file.slice(at + 1)];
  })();
  return (
    <div
      className="flex h-full flex-col"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        if (currentFinder()?.close()) {
          event.preventDefault();
          event.stopPropagation();
        } else close(path);
      }}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-subtle bg-surface px-2 py-1.5">
        <IconButton
          label={t("fileView.close")}
          onClick={() => {
            close(path);
          }}
        >
          <X size={15} />
        </IconButton>
        <span className="min-w-0 truncate" title={target.file}>
          <span className="text-muted">{directory}</span>
          <span className="font-semibold">{name}</span>
        </span>
        {target.mode === "blame" ? (
          <span className="shrink-0 rounded border border-subtle px-1.5 text-[11px] text-muted">
            {target.rev
              ? t("fileView.atCommit", { oid: shortOid(target.rev) })
              : t("fileView.workingFile")}
          </span>
        ) : null}
        <span className="ml-auto" />
        {/* In the history the shown change has its own. */}
        {target.mode === "blame" ? (
          <IconButton
            label={`${t("find.title")} (${shortcutLabel("Ctrl+F")})`}
            onClick={() => {
              currentFinder()?.open();
            }}
          >
            <Search size={14} />
          </IconButton>
        ) : null}
        <Button
          className="h-6"
          title={t("editor.editWorkingFile")}
          onClick={() => {
            useEditor.getState().open(path, target.file);
          }}
        >
          {t("files.menu.edit")}
        </Button>
        <span
          role="tablist"
          className="flex rounded border border-subtle"
        >
          {(["history", "blame"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={target.mode === mode}
              className={`h-6 px-3 text-xs ${target.mode === mode ? "bg-raised text-fg" : "text-muted hover:text-fg"}`}
              onClick={() => {
                open(path, { ...target, mode, focus: null });
              }}
            >
              {t(`fileView.${mode}`)}
            </button>
          ))}
        </span>
      </div>
      {target.mode === "history" ? (
        <History key={target.file} path={path} target={target} />
      ) : (
        <BlameView
          key={`${target.file}:${target.rev ?? ""}`}
          path={path}
          target={target}
        />
      )}
    </div>
  );
}
