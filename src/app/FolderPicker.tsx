import { CornerLeftUp, File, Folder, FolderGit2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../components/ui/Button";
import { Dialog } from "../components/ui/Dialog";
import { TextField } from "../components/ui/TextField";
import { ipc, toAppError } from "../services/ipc";
import {
  type FolderPickerRequest,
  useFolderPicker,
} from "../stores/folderPicker";
import type { FolderList } from "../types/generated/FolderList";

/** Our own folder picker, for where the system's cannot be shown. */
export function FolderPicker() {
  const request = useFolderPicker((s) => s.request);
  return request ? <Picker key={request.title} request={request} /> : null;
}

const trimmed = (path: string) => path.trim().replace(/(.)\/+$/, "$1");

function Picker({ request }: { request: FolderPickerRequest }) {
  const { t } = useTranslation();
  const answer = useFolderPicker((s) => s.answer);
  const [path, setPath] = useState(request.start ?? "");
  const [list, setList] = useState<FolderList | null>(null);
  const [problem, setProblem] = useState<"failed" | "outdated" | null>(null);
  const scroller = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let stale = false;
    ipc.folderList(trimmed(path), request.files).then(
      (found) => {
        if (stale) return;
        setList(found);
        setProblem(null);
        scroller.current?.scrollTo(0, 0);
        // The home folder gets its full name.
        if (path === "" || path.startsWith("~")) setPath(found.path);
      },
      (error: unknown) => {
        // An installed application from before this picker does not know the command.
        const outdated = toAppError(error).detail?.includes("folder_list");
        if (!stale) setProblem(outdated ? "outdated" : "failed");
      },
    );
    return () => {
      stale = true;
    };
  }, [path, request.files]);

  // While a name is typed: what is in the folder before it and begins so.
  const rest =
    list && trimmed(path) !== list.path
      ? trimmed(path)
          .slice(list.path === "/" ? 1 : list.path.length + 1)
          .toLowerCase()
      : "";
  const entries = (list?.entries ?? []).filter((entry) =>
    entry.name.toLowerCase().startsWith(rest),
  );
  const chosen = trimmed(path);
  const ready = chosen.startsWith("/") && !(request.files && chosen === list?.path);

  const row =
    "flex h-7 w-full items-center gap-2 rounded px-2 text-left hover:bg-raised focus-visible:bg-raised";
  return (
    <Dialog
      open
      title={request.title}
      onClose={() => {
        answer(null);
      }}
      onSubmit={() => {
        if (ready) answer(chosen);
      }}
      footer={
        <>
          <Button
            onClick={() => {
              answer(null);
            }}
          >
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={!ready}>
            {t("dialogs.picker.choose")}
          </Button>
        </>
      }
    >
      <TextField
        label={t(request.files ? "dialogs.picker.file" : "dialogs.picker.folder")}
        value={path}
        onChange={setPath}
        monospace
        autoFocus
        problem={problem ? t(`dialogs.picker.${problem}`) : null}
      />
      {list ? (
        <ul
          ref={scroller}
          aria-label={t("dialogs.picker.content")}
          className="h-80 overflow-y-auto overscroll-contain rounded border border-subtle p-1"
        >
          {list.parent ? (
            <li>
              <button
                type="button"
                className={`${row} text-muted`}
                onClick={() => {
                  setPath(list.parent ?? "/");
                }}
              >
                <CornerLeftUp size={14} aria-hidden />
                {t("dialogs.picker.up")}
              </button>
            </li>
          ) : null}
          {entries.map((entry) => {
            const Icon = entry.file ? File : entry.repository ? FolderGit2 : Folder;
            return (
              <li key={entry.path}>
                <button
                  type="button"
                  className={`${row} ${entry.name.startsWith(".") ? "text-muted" : ""} ${entry.path === chosen ? "bg-selection/50" : ""}`}
                  onClick={() => {
                    setPath(entry.path);
                  }}
                >
                  <Icon
                    size={14}
                    aria-hidden
                    className={`shrink-0 ${entry.repository ? "text-accent" : "text-muted"}`}
                  />
                  <span className="truncate">{entry.name}</span>
                  {entry.repository ? (
                    <span className="ml-auto shrink-0 text-xs text-muted">
                      {t("dialogs.picker.repository")}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </Dialog>
  );
}
