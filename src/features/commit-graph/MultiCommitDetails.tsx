/**
 * The right panel when several commits are chosen, as in the reference: the
 * commits, and for an unbroken line of them (with the uncommitted changes
 * when chosen) the files they change together.
 */
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { isUnbroken } from "../../app/multiCommits";
import { ChangeIcon, ChangeSummary } from "../../components/files/ChangeIcon";
import { FileIcon } from "../../components/files/FileIcon";
import { FileList, FileViewToggle } from "../../components/files/FileList";
import { ipc, toAppError } from "../../services/ipc";
import { useDiff } from "../../stores/diff";
import { WORKING_TREE, graphRow, useGraph } from "../../stores/graph";
import { useRepoState } from "../../stores/repoState";
import { useSettings } from "../../stores/settings";
import type { AppError } from "../../types/generated/AppError";
import type { Comparison } from "../../types/generated/Comparison";
import type { GraphRow } from "../../types/generated/GraphRow";
import { shortOid } from "../../utils/git";
import { onRowListKeyDown } from "../../utils/listKeys";
import { splitPath } from "../../utils/paths";
import { formatDateTime } from "../../utils/time";
import { identiconImage } from "./avatar";
import { useAuthorAvatar } from "./authorAvatars";
import { errorText } from "../../i18n/errorText";

function Avatar({
  path,
  email,
  seed,
}: {
  path: string;
  email: string;
  seed: string;
}) {
  const src = useMemo(() => identiconImage(seed, 48).toDataURL(), [seed]);
  const picture = useAuthorAvatar(path, email);
  return (
    <img
      src={picture ?? src}
      alt=""
      width={24}
      height={24}
      className="shrink-0 rounded"
      style={picture ? undefined : { imageRendering: "pixelated" }}
    />
  );
}

export function MultiCommitDetails({
  path,
  keys,
}: {
  path: string;
  keys: readonly string[];
}) {
  const { t, i18n } = useTranslation();
  const view = useGraph((state) => state.graphs[path]);
  const fileView = useSettings((state) => state.fileListView);
  const openDiff = useDiff((state) => state.open);
  const target = useDiff((state) => state.targets[path]);
  const changes = useRepoState(
    (state) => state.repos[path]?.snapshot?.changes,
  );
  const withWorkingTree = keys.includes(WORKING_TREE);

  // The chosen commits, newest first, among the loaded rows.
  const rows = useMemo(() => {
    if (!view) return [];
    const found: GraphRow[] = [];
    for (let index = 0; index < view.loaded; index++) {
      const row = graphRow(view, index);
      if (row?.kind === "commit" && keys.includes(row.oid)) found.push(row);
    }
    return found;
  }, [view, keys]);

  // One line of commits, and, with the uncommitted changes, ending at HEAD.
  const head = view?.info?.head;
  const headOid = head && head.kind !== "unborn" ? head.oid : null;
  const combinable =
    rows.length > 0 &&
    isUnbroken(rows) &&
    rows.at(-1)?.parents[0] !== undefined &&
    (!withWorkingTree || rows[0]?.oid === headOid);
  const base = combinable ? (rows.at(-1)?.parents[0] ?? null) : null;
  const newest = withWorkingTree ? null : (rows[0]?.oid ?? null);

  const [result, setResult] = useState<Comparison | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  useEffect(() => {
    if (!base) return;
    let live = true;
    ipc.compareRefs(path, base, newest).then(
      (loaded) => {
        if (live) setResult(loaded);
      },
      (thrown: unknown) => {
        if (live) setError(toAppError(thrown));
      },
    );
    return () => {
      live = false;
    };
  }, [path, base, newest, changes]);

  const kinds = result?.files.map((f) => f.kind) ?? [];
  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 border-b border-subtle px-3 py-2 text-center text-xs text-muted">
        {withWorkingTree
          ? t("multi.selectedWithChanges", { count: rows.length })
          : t("multi.selected", { count: rows.length })}
      </div>
      <ul className="max-h-64 shrink-0 overflow-y-auto border-b border-subtle p-2">
        {rows.map((row) => (
          <li
            key={row.oid}
            className="mb-1 flex items-start gap-2 rounded bg-raised px-2 py-1.5 text-xs"
          >
            <Avatar
              path={path}
              email={row.authorEmail}
              seed={row.authorEmail || row.authorName}
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{row.subject}</span>
              <span className="text-[11px] text-muted">
                {formatDateTime(row.committerTime, i18n.language)} ·{" "}
                {row.authorName}
              </span>
            </span>
            <span className="shrink-0 font-mono text-[11px] text-muted">
              {shortOid(row.oid)}
            </span>
          </li>
        ))}
      </ul>
      {!combinable ? (
        <p className="p-3 text-xs text-muted">{t("multi.noCombinedDiff")}</p>
      ) : error ? (
        <p role="alert" className="select-text p-3 text-xs text-danger">
          {errorText(error)}
        </p>
      ) : !result ? (
        <p className="p-3 text-xs text-muted">{t("common.loading")}</p>
      ) : (
        <>
          <div className="flex shrink-0 flex-col gap-1 px-3 pt-2 text-xs">
            <span>
              {withWorkingTree
                ? t("multi.viewingWithChanges", { count: rows.length })
                : t("multi.viewing", { count: rows.length })}
            </span>
            <span className="flex items-center gap-2">
              <ChangeSummary marks={kinds} />
              <span className="ml-auto">
                <FileViewToggle />
              </span>
            </span>
          </div>
          <ul
            className="min-h-0 flex-1 overflow-y-auto pb-2 outline-none"
            tabIndex={0}
            aria-label={t("files.list")}
            onKeyDown={onRowListKeyDown}
          >
            <FileList
              items={result.files}
              view={fileView}
              folderSummary={(files) => (
                <ChangeSummary marks={files.map((f) => f.kind)} />
              )}
              renderFile={(file, indent) => {
                const [directory, name] = splitPath(file.path);
                const active =
                  target?.file === file.path &&
                  target.source.kind === "versions" &&
                  target.source.from === result.base;
                return (
                  <li
                    key={file.path}
                    style={{ paddingLeft: indent }}
                    data-row="file"
                    tabIndex={-1}
                    className={`flex h-6 cursor-pointer items-center gap-2 pr-3 text-xs outline-none ${active ? "bg-selection" : "hover:bg-raised"}`}
                    onClick={() => {
                      openDiff(path, {
                        file: file.path,
                        source: {
                          kind: "versions",
                          from: result.base,
                          to: result.target,
                          fromPath: file.origPath ?? file.path,
                        },
                        siblings: result.files.map((f) => f.path),
                      });
                    }}
                  >
                    <ChangeIcon mark={file.kind} />
                    <FileIcon path={file.path} />
                    <span className="min-w-0 truncate">
                      <span>{name}</span>
                      {directory && fileView !== "tree" ? (
                        <span className="ml-1.5 text-muted">{directory}</span>
                      ) : null}
                    </span>
                  </li>
                );
              }}
            />
          </ul>
        </>
      )}
    </div>
  );
}
