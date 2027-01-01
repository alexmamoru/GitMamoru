/**
 * Comparison of two branches, tags or commits, or of one with the working
 * tree (CMP-1..5, BR-5): the commits only on each side (ahead / behind), the
 * files that differ, and the diff of the chosen file.
 */
import { ArrowLeftRight, ChevronDown, ChevronRight, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { ChangeIcon } from "../../components/files/ChangeIcon";
import { FileIcon } from "../../components/files/FileIcon";
import { IconButton } from "../../components/ui/IconButton";
import { ipc, toAppError } from "../../services/ipc";
import { type CompareTarget, useCompare } from "../../stores/compare";
import type { DiffTarget } from "../../stores/diff";
import { useGraph } from "../../stores/graph";
import { useRepoState } from "../../stores/repoState";
import type { AppError } from "../../types/generated/AppError";
import type { CompareCommit } from "../../types/generated/CompareCommit";
import type { Comparison } from "../../types/generated/Comparison";
import { shortOid } from "../../utils/git";
import { splitPath } from "../../utils/paths";
import { formatDateTime } from "../../utils/time";
import { DiffView } from "../diff/DiffView";
import { errorText } from "../../i18n/errorText";

function CommitList({
  path,
  title,
  commits,
  total,
}: {
  path: string;
  title: string;
  commits: CompareCommit[];
  total: number;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(total > 0 && total <= 50);
  const selected = useGraph((state) => state.graphs[path]?.selected?.key);
  return (
    <section className="border-b border-subtle">
      <button
        type="button"
        aria-expanded={open}
        className="flex h-8 w-full items-center gap-1.5 px-2 text-left text-xs font-semibold uppercase tracking-wide text-muted hover:text-fg"
        onClick={() => {
          setOpen(!open);
        }}
      >
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <span className="flex-1 truncate">{title}</span>
        <span className="text-fg">{total}</span>
      </button>
      {open ? (
        <ul className="pb-1">
          {commits.map((commit) => (
            <li key={commit.oid}>
              <button
                type="button"
                className={`flex h-6 w-full items-center gap-2 px-3 text-left text-xs ${selected === commit.oid ? "bg-selection" : "hover:bg-raised"}`}
                title={`${commit.subject}\n${commit.author}\n${formatDateTime(commit.time, i18n.language)}`}
                onClick={() => {
                  // Shows the commit in the right panel; the graph keeps it selected.
                  void useGraph.getState().revealCommit(path, commit.oid);
                }}
              >
                <span className="shrink-0 font-mono text-muted">
                  {shortOid(commit.oid)}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {commit.subject}
                </span>
              </button>
            </li>
          ))}
          {commits.length < total ? (
            <li className="px-3 py-1 text-xs text-muted">
              {t("compare.more", { count: total - commits.length })}
            </li>
          ) : null}
        </ul>
      ) : null}
    </section>
  );
}

export function CompareView({
  path,
  target,
}: {
  path: string;
  target: CompareTarget;
}) {
  const { t } = useTranslation();
  const close = useCompare((state) => state.close);
  const open = useCompare((state) => state.open);
  const [result, setResult] = useState<Comparison | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [file, setFile] = useState<string | null>(null);
  // Re-read after refs move, and after file changes when the working tree is compared.
  const refs = useRepoState(
    (state) => state.repos[path]?.snapshot?.refsFingerprint,
  );
  const changes = useRepoState((state) =>
    target.target === null ? state.repos[path]?.snapshot?.changes : null,
  );

  useEffect(() => {
    let live = true;
    ipc.compareRefs(path, target.base, target.target).then(
      (loaded) => {
        if (!live) return;
        setError(null);
        setResult(loaded);
        setFile((current) =>
          current && loaded.files.some((f) => f.path === current)
            ? current
            : (loaded.files[0]?.path ?? null),
        );
      },
      (thrown: unknown) => {
        if (live) setError(toAppError(thrown));
      },
    );
    return () => {
      live = false;
    };
  }, [path, target.base, target.target, refs, changes]);

  const diffTarget: DiffTarget | null = useMemo(() => {
    if (!result || !file) return null;
    const entry = result.files.find((f) => f.path === file);
    if (!entry) return null;
    return {
      file: entry.path,
      source: {
        kind: "versions",
        from: result.base,
        to: result.target,
        fromPath: entry.origPath ?? entry.path,
      },
      siblings: [],
    };
  }, [result, file]);

  const swap =
    target.target === null
      ? undefined
      : () => {
          open(path, {
            base: target.target ?? "",
            baseLabel: target.targetLabel,
            target: target.base,
            targetLabel: target.baseLabel,
          });
        };

  return (
    <div
      className="flex h-full flex-col"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) close(path);
      }}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-subtle bg-surface px-2 py-1.5">
        <IconButton
          label={t("compare.close")}
          onClick={() => {
            close(path);
          }}
        >
          <X size={15} />
        </IconButton>
        <span className="min-w-0 truncate">
          {t("compare.title")}{" "}
          <span className="font-semibold">{target.baseLabel}</span>
          {" → "}
          <span className="font-semibold">
            {target.target === null
              ? t("compare.workingTree")
              : target.targetLabel}
          </span>
        </span>
        {swap ? (
          <IconButton label={t("compare.swap")} onClick={swap}>
            <ArrowLeftRight size={14} />
          </IconButton>
        ) : null}
        {result?.mergeBase ? (
          <span className="ml-auto shrink-0 text-xs text-muted">
            {t("compare.mergeBase", { oid: shortOid(result.mergeBase) })}
          </span>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="select-text p-6 text-danger">
          {errorText(error)}
        </p>
      ) : !result ? (
        <p className="p-6 text-muted">{t("common.loading")}</p>
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className="w-[34%] min-w-60 max-w-lg shrink-0 overflow-y-auto border-r border-subtle">
            {target.target !== null ? (
              <>
                <CommitList
                  path={path}
                  title={t("compare.onlyIn", { name: target.targetLabel })}
                  commits={result.ahead}
                  total={result.aheadTotal}
                />
                <CommitList
                  path={path}
                  title={t("compare.onlyIn", { name: target.baseLabel })}
                  commits={result.behind}
                  total={result.behindTotal}
                />
              </>
            ) : null}
            <section>
              <div className="flex h-8 items-center gap-1.5 px-2 text-xs font-semibold uppercase tracking-wide text-muted">
                <span className="flex-1">{t("compare.files")}</span>
                <span className="text-fg">{result.filesTotal}</span>
              </div>
              {result.files.length === 0 ? (
                <p className="px-3 pb-2 text-xs text-muted">
                  {t("compare.same")}
                </p>
              ) : (
                <ul className="pb-2">
                  {result.files.map((entry) => {
                    const [directory, name] = splitPath(entry.path);
                    return (
                      <li key={entry.path}>
                        <button
                          type="button"
                          className={`flex h-6 w-full items-center gap-2 px-3 text-left text-xs ${file === entry.path ? "bg-selection" : "hover:bg-raised"}`}
                          title={
                            entry.origPath
                              ? `${entry.origPath} → ${entry.path}`
                              : entry.path
                          }
                          onClick={() => {
                            setFile(entry.path);
                          }}
                        >
                          <ChangeIcon mark={entry.kind} />
                          <FileIcon path={entry.path} />
                          <span className="min-w-0 truncate">
                            {name}
                            {directory ? (
                              <span className="ml-1.5 text-muted">
                                {directory}
                              </span>
                            ) : null}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                  {result.files.length < result.filesTotal ? (
                    <li className="px-3 py-1 text-xs text-muted">
                      {t("compare.moreFiles", {
                        count: result.filesTotal - result.files.length,
                      })}
                    </li>
                  ) : null}
                </ul>
              )}
            </section>
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            {diffTarget ? (
              <DiffView
                key={`${diffTarget.file}:${result.base}:${result.target ?? ""}`}
                path={path}
                target={diffTarget}
                embedded
              />
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
