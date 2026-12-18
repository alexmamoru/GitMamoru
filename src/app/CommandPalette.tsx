import {
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { useUi } from "../stores/ui";
import {
  allCommands,
  effectiveShortcut,
  filterCommands,
  isEnabled,
} from "./commands";
import { shortcutLabel } from "./shortcuts";

/** Searchable list of every command that can run right now. */
export function CommandPalette() {
  const { t } = useTranslation();
  const { paletteOpen, setPaletteOpen } = useUi();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (paletteOpen && !element.open) {
      setQuery("");
      setSelected(0);
      element.showModal();
    } else if (!paletteOpen && element.open) {
      element.close();
    }
  }, [paletteOpen]);

  const matches = useMemo(() => {
    if (!paletteOpen) return [];
    const runnable = allCommands()
      .filter((command) => command.id !== "palette.open" && isEnabled(command))
      .map((command) => ({ command, title: t(command.titleKey) }));
    return filterCommands(runnable, query);
  }, [paletteOpen, query, t]);

  const run = (index: number) => {
    const match = matches[index];
    if (!match) return;
    setPaletteOpen(false);
    match.command.run();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const step =
      event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step !== 0 && matches.length > 0) {
      event.preventDefault();
      setSelected(
        (current) => (current + step + matches.length) % matches.length,
      );
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(selected);
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-label={t("commands.palette.title")}
      className="m-0 mx-auto mt-24 w-[36rem] max-w-[90vw] rounded-lg border border-subtle bg-surface p-0 text-fg shadow-2xl backdrop:bg-black/40"
      onClose={() => setPaletteOpen(false)}
      onClick={(event) =>
        event.target === dialog.current && setPaletteOpen(false)
      }
      onKeyDown={onKeyDown}
    >
      <input
        autoFocus
        role="combobox"
        aria-expanded="true"
        aria-controls="command-palette-list"
        aria-activedescendant={
          matches[selected]
            ? `command-${matches[selected].command.id}`
            : undefined
        }
        className="h-10 w-full border-b border-subtle bg-transparent px-3 text-sm outline-none placeholder:text-muted"
        placeholder={t("commands.palette.placeholder")}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setSelected(0);
        }}
      />
      <ul
        id="command-palette-list"
        role="listbox"
        className="max-h-80 overflow-y-auto p-1"
      >
        {matches.map(({ command, title }, index) => (
          <li
            key={command.id}
            id={`command-${command.id}`}
            role="option"
            aria-selected={index === selected}
            className="flex h-8 cursor-pointer items-center gap-2 rounded px-2 aria-selected:bg-raised"
            onPointerMove={() => setSelected(index)}
            onClick={() => run(index)}
          >
            <span className="truncate">{title}</span>
            {effectiveShortcut(command) ? (
              <kbd className="ml-auto font-mono text-xs text-muted">
                {shortcutLabel(effectiveShortcut(command) ?? "")}
              </kbd>
            ) : null}
          </li>
        ))}
        {matches.length === 0 ? (
          <li className="px-2 py-3 text-center text-muted">
            {t("commands.palette.empty")}
          </li>
        ) : null}
      </ul>
    </dialog>
  );
}
