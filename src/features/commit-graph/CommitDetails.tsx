import { Copy } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { IconButton } from "../../components/ui/IconButton";
import { ContextMenu } from "../../components/ui/ContextMenu";
import { openFileView } from "../../stores/fileView";
import { ipc, toAppError } from "../../services/ipc";
import { useDiff } from "../../stores/diff";
import { useGraph } from "../../stores/graph";
import {
  notifyInfo,
  notifySuccess,
  reportError,
} from "../../stores/notifications";
import type { AppError } from "../../types/generated/AppError";
import type { CommitDetails as Details } from "../../types/generated/CommitDetails";
import type { Signature } from "../../types/generated/Signature";
import { shortOid } from "../../utils/git";
import { splitPath } from "../../utils/paths";
import { treeOrder } from "../../utils/fileTree";
import { onRowListKeyDown } from "../../utils/listKeys";
import { FileList, FileViewToggle } from "../../components/files/FileList";
import { ChangeIcon, ChangeSummary } from "../../components/files/ChangeIcon";
import { FileIcon } from "../../components/files/FileIcon";
import { useSettings } from "../../stores/settings";
import { identiconImage } from "./avatar";
import { useAuthorAvatar } from "./authorAvatars";
import { CommitMessage } from "./CommitMessage";
import { CommitRequests } from "../merge-requests/CommitRequests";
import { TaskLinks } from "../trackers/TaskLinks";
import { ExplainChanges } from "./ExplainChanges";
import { formatDateTime } from "../../utils/time";
import { errorText } from "../../i18n/errorText";

/** Recently shown details; a commit never changes, so entries never go stale. */
const cache = new Map<string, Details>();
const CACHE_SIZE = 100;

function remember(key: string, details: Details) {
  cache.set(key, details);
  if (cache.size > CACHE_SIZE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
}

/** A person with an identicon, as on the graph (and in the reference). */
function Person({
  path,
  verb,
  person,
  large,
}: {
  path: string;
  verb: string;
  person: Signature;
  large: boolean;
}) {
  const { i18n } = useTranslation();
  const size = large ? 40 : 24;
  const avatar = useMemo(
    () =>
      identiconImage(person.email || person.name, size * 2).toDataURL(),
    [person.email, person.name, size],
  );
  const picture = useAuthorAvatar(path, person.email);
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <img
        src={picture ?? avatar}
        alt=""
        width={size}
        height={size}
        className="shrink-0 rounded"
        style={picture ? undefined : { imageRendering: "pixelated" }}
      />
      <div className="flex min-w-0 flex-col">
        <span
          className={`select-text truncate ${large ? "text-sm font-medium" : "text-xs"}`}
          title={person.email}
        >
          {person.name}
        </span>
        <span className="text-xs text-muted">
          {verb} {formatDateTime(person.time, i18n.language)}
        </span>
      </div>
    </div>
  );
}

/** Right panel for a selected commit: message, people, parents and changed files. */
export function CommitDetails({ path, oid }: { path: string; oid: string }) {
  const { t } = useTranslation();
  const view = useSettings((state) => state.fileListView);
  const revealCommit = useGraph((state) => state.revealCommit);
  const openDiff = useDiff((state) => state.open);
  const target = useDiff((state) => state.targets[path]);
  // Branches at this commit: their names may name tasks too.
  const refs = useGraph((state) => state.graphs[path]?.info?.refs);
  const branchesAt = useMemo(
    () =>
      (refs ?? [])
        .filter((ref) => ref.oid === oid && ref.kind !== "tag")
        .map((ref) => ref.name),
    [refs, oid],
  );
  const [fileMenu, setFileMenu] = useState<{
    x: number;
    y: number;
    file: string;
    deleted: boolean;
  } | null>(null);
  const key = `${path}\n${oid}`;
  const [fetched, setFetched] = useState<{
    key: string;
    error: AppError | null;
  } | null>(null);
  const cached = cache.get(key);

  useEffect(() => {
    if (cache.has(key)) return;
    let cancelled = false;
    // Wait a moment so holding an arrow key does not start a request per row.
    const timer = setTimeout(() => {
      ipc.commitDetails(path, oid).then(
        (details) => {
          remember(key, details);
          if (!cancelled) setFetched({ key, error: null });
        },
        (error: unknown) => {
          if (!cancelled) setFetched({ key, error: toAppError(error) });
        },
      );
    }, 80);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, path, oid]);

  const error = fetched?.key === key ? fetched.error : null;
  if (!cached) {
    return error ? (
      <p role="alert" className="select-text p-4 text-danger">
        {errorText(error)}
      </p>
    ) : (
      <p className="p-4 text-muted">{t("common.loading")}</p>
    );
  }

  const details = cached;
  const sameCommitter =
    details.committer.name === details.author.name &&
    details.committer.email === details.author.email &&
    details.committer.time === details.author.time;

  const copySha = () => {
    navigator.clipboard.writeText(details.oid).then(
      () => {
        notifySuccess(t("details.copied"));
      },
      (error: unknown) => {
        reportError(toAppError(error));
      },
    );
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-col gap-2 border-b border-subtle p-3">
        <div className="flex items-center gap-2 text-xs text-muted">
          <span>{t("details.commit")}</span>
          <span className="select-text font-mono text-fg">
            {shortOid(details.oid)}
          </span>
          <IconButton
            label={t("graph.menu.copySha")}
            className="size-5"
            onClick={copySha}
          >
            <Copy size={12} />
          </IconButton>
          {details.parents.length > 0 ? (
            <span className="ml-auto flex items-center gap-1">
              {t("details.parents", { count: details.parents.length })}
              {details.parents.map((parent) => (
                <button
                  key={parent}
                  type="button"
                  className="font-mono text-accent hover:underline"
                  title={parent}
                  onClick={() => {
                    void revealCommit(path, parent).then((found) => {
                      if (!found) notifyInfo(t("details.notInGraph"));
                    });
                  }}
                >
                  {shortOid(parent)}
                </button>
              ))}
            </span>
          ) : null}
        </div>
        <CommitMessage
          key={details.oid}
          path={path}
          oid={details.oid}
          message={details.message}
        />
        <div className="flex flex-col gap-2">
          <Person
            path={path}
            verb={t("details.authored")}
            person={details.author}
            large
          />
          {sameCommitter ? null : (
            <Person
              path={path}
              verb={t("details.committedBy", { name: details.committer.name })}
              person={details.committer}
              large={false}
            />
          )}
          <CommitRequests path={path} oid={details.oid} />
          <TaskLinks texts={[details.message, ...branchesAt]} />
          <ExplainChanges key={details.oid} path={path} oid={details.oid} />
        </div>
      </div>
      <div className="flex h-8 shrink-0 items-center gap-2 px-3 text-xs text-muted">
        <span className="flex-1">
          {details.parents.length > 1
            ? t("details.filesMerge", { count: details.filesTotal })
            : t("details.files", { count: details.filesTotal })}
        </span>
        <FileViewToggle />
      </div>
      <ul
        className="min-h-0 flex-1 overflow-y-auto pb-2 outline-none"
        tabIndex={0}
        aria-label={t("files.list")}
        onKeyDown={onRowListKeyDown}
      >
        <FileList
          items={details.files}
          view={view}
          folderSummary={(files) => (
            <ChangeSummary marks={files.map((f) => f.kind)} />
          )}
          renderFile={(file, indent) => {
            const [directory, name] = splitPath(file.path);
            return (
              <li
                key={file.path}
                style={{ paddingLeft: indent }}
                data-row="file"
                tabIndex={-1}
                className={`flex h-6 cursor-pointer items-center gap-2 pr-3 text-xs outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent ${target?.file === file.path && target.source.kind === "commit" && target.source.oid === details.oid ? "bg-selection" : "hover:bg-raised"}`}
                title={
                  file.origPath ? `${file.origPath} → ${file.path}` : file.path
                }
                onContextMenu={(event) => {
                  event.preventDefault();
                  setFileMenu({
                    x: event.clientX,
                    y: event.clientY,
                    file: file.path,
                    deleted: file.kind === "deleted",
                  });
                }}
                onClick={() => {
                  openDiff(path, {
                    file: file.path,
                    source: { kind: "commit", oid: details.oid },
                    siblings: (view === "tree"
                      ? treeOrder(details.files)
                      : details.files
                    ).map((f) => f.path),
                  });
                }}
              >
                <ChangeIcon mark={file.kind} />
                <FileIcon path={file.path} />
                <span className="min-w-0 truncate">
                  <span>{name}</span>
                  {directory && view !== "tree" ? (
                    <span className="ml-1.5 text-muted">{directory}</span>
                  ) : null}
                </span>
              </li>
            );
          }}
        />
        {details.files.length < details.filesTotal ? (
          <li className="px-3 pt-2 text-xs text-muted">
            {t("workingTree.truncated", {
              shown: details.files.length,
              total: details.filesTotal,
            })}
          </li>
        ) : null}
      </ul>
      {fileMenu ? (
        <ContextMenu
          x={fileMenu.x}
          y={fileMenu.y}
          items={[
            {
              label: t("fileView.menu.history"),
              onSelect: () => {
                openFileView(path, fileMenu.file, "history", null, details.oid);
              },
            },
            {
              label: t("fileView.menu.blameHere"),
              onSelect: fileMenu.deleted
                ? undefined
                : () => {
                    openFileView(path, fileMenu.file, "blame", details.oid);
                  },
            },
            {
              label: t("fileView.menu.openVersion"),
              onSelect: fileMenu.deleted
                ? undefined
                : () =>
                    void ipc
                      .fileVersionOpen(path, details.oid, fileMenu.file)
                      .catch((thrown: unknown) => {
                        reportError(
                          toAppError(thrown),
                          t("fileView.openFailed"),
                        );
                      }),
            },
          ]}
          onClose={() => {
            setFileMenu(null);
          }}
        />
      ) : null}
    </div>
  );
}
