/**
 * Editing a working tree file inside the application (EDIT-1..3): CodeMirror
 * with syntax colours, line numbers and search (Ctrl+F). Ctrl+S saves in
 * place, keeping line endings and the byte order mark. A file changed on
 * disk is never overwritten without a confirmation.
 */
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  HighlightStyle,
  LanguageDescription,
  bracketMatching,
  foldGutter,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
  searchPanelOpen,
} from "@codemirror/search";
import { Compartment, EditorState } from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { Save, X } from "lucide-react";
import type { TFunction } from "i18next";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { IconButton } from "../../components/ui/IconButton";
import { ipc, toAppError } from "../../services/ipc";
import { registerFinder } from "../find/finders";
import { useEditor } from "../../stores/editor";
import { notifySuccess, reportError } from "../../stores/notifications";
import { useRepoState } from "../../stores/repoState";
import type { AppError } from "../../types/generated/AppError";
import type { TextFile } from "../../types/generated/TextFile";
import { errorText } from "../../i18n/errorText";

/** Colours from the application theme, so both themes work. */
const theme = EditorView.theme({
  "&": {
    height: "100%",
    backgroundColor: "var(--gm-canvas)",
    color: "var(--gm-text)",
    fontSize: "13px",
  },
  ".cm-scroller": {
    fontFamily:
      '"JetBrains Mono", "Fira Code", "DejaVu Sans Mono", "Liberation Mono", Menlo, monospace',
  },
  ".cm-gutters": {
    backgroundColor: "var(--gm-surface)",
    color: "var(--gm-muted)",
    borderRight: "1px solid var(--gm-border)",
  },
  ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--gm-raised) 60%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--gm-raised)" },
  ".cm-cursor": { borderLeftColor: "var(--gm-accent)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "var(--gm-selection) !important",
  },
  ".cm-panels": { backgroundColor: "var(--gm-surface)", color: "var(--gm-text)" },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--gm-border)" },
  ".cm-panel.cm-search": { padding: "6px 28px 6px 8px", fontSize: "12px" },
  ".cm-panel.cm-search label": { fontSize: "12px", marginLeft: "4px" },
  ".cm-panel.cm-search input[type=checkbox]": {
    accentColor: "var(--gm-accent)",
    verticalAlign: "middle",
  },
  ".cm-panel.cm-search [name=close]": {
    top: "6px",
    right: "8px",
    color: "var(--gm-muted)",
    fontSize: "16px",
    cursor: "pointer",
  },
  ".cm-textfield": {
    backgroundColor: "var(--gm-raised)",
    color: "var(--gm-text)",
    border: "1px solid var(--gm-border)",
    borderRadius: "4px",
    fontSize: "12px",
    padding: "3px 6px",
    outline: "none",
  },
  ".cm-textfield:focus": { borderColor: "var(--gm-accent)" },
  ".cm-textfield::placeholder": { color: "var(--gm-muted)" },
  ".cm-button": {
    backgroundImage: "none",
    backgroundColor: "var(--gm-surface)",
    color: "var(--gm-text)",
    border: "1px solid var(--gm-border)",
    borderRadius: "4px",
    fontSize: "12px",
    padding: "3px 8px",
  },
  ".cm-button:hover, .cm-button:active": {
    backgroundImage: "none",
    backgroundColor: "var(--gm-raised)",
  },
  ".cm-searchMatch": { backgroundColor: "color-mix(in srgb, var(--gm-warning) 35%, transparent)" },
  ".cm-searchMatch-selected": {
    backgroundColor: "#ffc83d",
    color: "#16181d",
  },
  ".cm-searchMatch-selected *": { color: "#16181d !important" },
});

const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: "#c792ea" },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: "#a5d6a7" },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: "#f78c6c" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "var(--gm-muted)", fontStyle: "italic" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "#82aaff" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "#ffcb6b" },
  { tag: [tags.propertyName, tags.attributeName], color: "#89ddff" },
  { tag: [tags.tagName, tags.heading], color: "#f07178", fontWeight: "bold" },
  { tag: tags.link, color: "var(--gm-accent)", textDecoration: "underline" },
  { tag: tags.invalid, color: "var(--gm-danger)" },
]);

/** The words of CodeMirror's search panel and their translations. */
function searchPhrases(t: TFunction): Record<string, string> {
  return {
    Find: t("find.title"),
    Replace: t("find.replaceWith"),
    next: t("find.nextShort"),
    previous: t("find.previousShort"),
    all: t("find.selectAll"),
    "match case": t("find.matchCase"),
    regexp: t("find.regexp"),
    "by word": t("find.byWord"),
    replace: t("find.replace"),
    "replace all": t("find.replaceAll"),
    close: t("find.close"),
  };
}

export function FileEditor({ path, file }: { path: string; file: string }) {
  const { t } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const loaded = useRef<TextFile | null>(null);
  const language = useRef(new Compartment());
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [dirty, setDirtyState] = useState(false);
  const [changedOnDisk, setChangedOnDisk] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [info, setInfo] = useState<Pick<TextFile, "lineEnding" | "bom"> | null>(null);
  const setDirty = useEditor((state) => state.setDirty);
  const close = useEditor((state) => state.close);
  // Also an ignored file is read again, which is in no list of changes.
  const reads = useRepoState((state) => state.repos[path]?.reads);

  const markDirty = useCallback(
    (value: boolean) => {
      setDirtyState(value);
      setDirty(path, value);
    },
    [path, setDirty],
  );

  const save = useCallback(
    async (force = false) => {
      const editor = view.current;
      const file0 = loaded.current;
      if (!editor || !file0) return;
      const content = editor.state.doc.toString();
      try {
        const version = await ipc.fileWriteText(
          path,
          file,
          content,
          file0.lineEnding,
          file0.bom,
          force ? null : file0.version,
        );
        loaded.current = { ...file0, content, version };
        markDirty(false);
        setChangedOnDisk(false);
        notifySuccess(t("editor.saved", { file }));
        void useRepoState.getState().refresh(path);
      } catch (thrown) {
        const appError = toAppError(thrown);
        if (appError.code === "stale") setChangedOnDisk(true);
        else reportError(appError, t("editor.saveFailed", { file }));
      }
    },
    [file, markDirty, path, t],
  );

  // Ctrl+S inside the editor, through a ref so the keymap stays stable.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  const load = useCallback(async () => {
    try {
      const result = await ipc.fileReadText(path, file);
      if ("Err" in result) {
        setProblem(t(`editor.notEditable.${result.Err}`));
        return null;
      }
      return result.Ok;
    } catch (thrown) {
      setError(toAppError(thrown));
      return null;
    }
  }, [file, path, t]);

  useEffect(() => {
    // An object, so the check after an await reads the current value.
    const alive = { current: true };
    const isAlive = () => alive.current;
    const start = async (text: TextFile) => {
      if (!alive.current || !host.current) return;
      loaded.current = text;
      setInfo({ lineEnding: text.lineEnding, bom: text.bom });
      const editor = new EditorView({
        parent: host.current,
        state: EditorState.create({
          doc: text.content,
          extensions: [
            lineNumbers(),
            highlightActiveLineGutter(),
            foldGutter(),
            history(),
            drawSelection(),
            indentOnInput(),
            bracketMatching(),
            highlightActiveLine(),
            highlightSelectionMatches(),
            search({ top: true }),
            EditorState.phrases.of(searchPhrases(t)),
            syntaxHighlighting(highlight),
            language.current.of([]),
            keymap.of([
              {
                key: "Mod-s",
                preventDefault: true,
                run: () => {
                  void saveRef.current();
                  return true;
                },
              },
              indentWithTab,
              ...searchKeymap,
              ...historyKeymap,
              ...defaultKeymap,
            ]),
            theme,
            EditorView.updateListener.of((update) => {
              if (update.docChanged)
                markDirty(update.state.doc.toString() !== loaded.current?.content);
            }),
          ],
        }),
      });
      view.current = editor;
      editor.focus();
      const description = LanguageDescription.matchFilename(languages, file);
      if (description) {
        const support = await description.load();
        if (isAlive())
          editor.dispatch({ effects: language.current.reconfigure(support) });
      }
    };
    ipc.fileReadText(path, file).then(
      (result) => {
        if (!alive.current) return;
        if ("Err" in result)
          setProblem(t(`editor.notEditable.${result.Err}`));
        else void start(result.Ok);
      },
      (thrown: unknown) => {
        if (alive.current) setError(toAppError(thrown));
      },
    );
    return () => {
      alive.current = false;
      view.current?.destroy();
      view.current = null;
    };
  }, [file, markDirty, path, t]);

  // After any change in the repository: a clean editor follows the file on
  // disk; an edited one says that the file changed and offers a reload.
  useEffect(() => {
    const editor = view.current;
    const current = loaded.current;
    if (!editor || !current) return;
    let live = true;
    void ipc.fileReadText(path, file).then((result) => {
      if (!live || !("Ok" in result) || result.Ok.version === current.version) return;
      if (editor.state.doc.toString() === current.content) {
        loaded.current = result.Ok;
        editor.dispatch({
          changes: { from: 0, to: editor.state.doc.length, insert: result.Ok.content },
        });
        markDirty(false);
      } else setChangedOnDisk(true);
    }, () => undefined);
    return () => {
      live = false;
    };
  }, [reads, file, markDirty, path]);

  // Ctrl+F and F3 search the file also when the focus is elsewhere.
  useEffect(
    () =>
      registerFinder({
        open: () => {
          if (view.current) openSearchPanel(view.current);
        },
        step: (direction) => {
          const editor = view.current;
          if (editor) (direction === 1 ? findNext : findPrevious)(editor);
        },
        close: () => {
          const editor = view.current;
          if (!editor || !searchPanelOpen(editor.state)) return false;
          closeSearchPanel(editor);
          editor.focus();
          return true;
        },
      }),
    [],
  );

  const reload = async () => {
    const text = await load();
    const editor = view.current;
    if (!text || !editor) return;
    loaded.current = text;
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: text.content },
    });
    markDirty(false);
    setChangedOnDisk(false);
  };

  const requestClose = () => {
    if (dirty) setConfirmClose(true);
    else close(path);
  };

  return (
    <div
      className="flex h-full flex-col"
      onKeyDown={(event) => {
        // Escape closes unless the search panel uses it.
        if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector(".cm-search"))
          requestClose();
      }}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-subtle bg-surface px-2 py-1.5">
        <IconButton label={t("editor.close")} onClick={requestClose}>
          <X size={15} />
        </IconButton>
        <span className="min-w-0 truncate font-semibold" title={file}>
          {file}
          {dirty ? <span className="ml-1 text-warning">●</span> : null}
        </span>
        {info ? (
          <span className="shrink-0 rounded border border-subtle px-1.5 text-[11px] text-muted">
            UTF-8{info.bom ? " BOM" : ""} · {info.lineEnding === "crlf" ? "CRLF" : "LF"}
          </span>
        ) : null}
        <span className="ml-auto text-xs text-muted">{t("editor.hint")}</span>
        <Button
          variant="primary"
          className="h-6"
          disabled={!dirty}
          onClick={() => void save()}
        >
          <Save size={13} />
          {t("editor.save")}
        </Button>
      </div>
      {changedOnDisk ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-subtle bg-caution/15 px-3 py-1 text-xs">
          <span className="text-caution">{t("editor.changedOnDisk")}</span>
          <Button className="h-6 border border-subtle" onClick={() => void reload()}>
            {t("editor.reload")}
          </Button>
          <Button className="h-6 border border-subtle" onClick={() => void save(true)}>
            {t("editor.overwrite")}
          </Button>
        </div>
      ) : null}
      {problem ? (
        <p className="p-6 text-muted">{problem}</p>
      ) : error ? (
        <p role="alert" className="select-text p-6 text-danger">
          {errorText(error)}
        </p>
      ) : null}
      <div ref={host} className="min-h-0 flex-1 overflow-hidden" />
      {confirmClose ? (
        <ConfirmDialog
          title={t("editor.discardTitle", { file })}
          confirmLabel={t("editor.discard")}
          danger
          onCancel={() => {
            setConfirmClose(false);
          }}
          onConfirm={() => {
            setConfirmClose(false);
            close(path);
          }}
        >
          <p>{t("editor.discardText")}</p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
