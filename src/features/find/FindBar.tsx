import { ArrowDown, ArrowUp, CaseSensitive, Search, X } from "lucide-react";
import type { ReactNode, RefObject } from "react";
import { useTranslation } from "react-i18next";
import { shortcutLabel } from "../../app/shortcuts";

import { IconButton } from "../../components/ui/IconButton";
import { MAX_MATCHES } from "./matches";
import type { Find } from "./useFind";

/** Opens the search of a view; Ctrl+F does the same. */
export function FindButton({ find }: { find: Find }) {
  const { t } = useTranslation();
  return (
    <IconButton
      label={`${t("find.title")} (${shortcutLabel("Ctrl+F")})`}
      pressed={find.shown}
      onClick={find.shown ? find.close : find.open}
    >
      <Search size={14} />
    </IconButton>
  );
}

/** The search field of a diff or a file, under its header (DIFF-12). */
export function FindBar({
  find,
  input,
  children,
}: {
  find: Find;
  input: RefObject<HTMLInputElement | null>;
  /** Shown when nothing is found, e.g. where else to look. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  if (!find.shown) return null;
  const none = find.query !== "" && find.count === 0;
  const total = `${String(find.count)}${find.count >= MAX_MATCHES ? "+" : ""}`;
  return (
    <div
      role="search"
      className="flex h-9 shrink-0 items-center gap-1 border-b border-subtle bg-surface px-2"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          // Closes the search only, not the view under it.
          event.preventDefault();
          event.stopPropagation();
          find.close();
        } else if (
          event.key === "Enter" &&
          event.target instanceof HTMLInputElement
        ) {
          event.preventDefault();
          find.step(event.shiftKey ? -1 : 1);
        }
      }}
    >
      <input
        ref={input}
        type="text"
        spellCheck={false}
        aria-label={t("find.title")}
        placeholder={t("find.title")}
        aria-invalid={none || undefined}
        className={`h-6 w-72 rounded border bg-raised px-2 font-mono text-xs text-fg outline-none placeholder:text-muted focus:border-accent ${none ? "border-danger" : "border-subtle"}`}
        value={find.query}
        onChange={(event) => {
          find.search(event.target.value);
        }}
      />
      <IconButton
        label={t("find.matchCase")}
        className="size-6"
        pressed={find.matchCase}
        onClick={() => {
          find.setMatchCase(!find.matchCase);
        }}
      >
        <CaseSensitive size={16} />
      </IconButton>
      <IconButton
        label={`${t("find.previous")} (Shift+F3)`}
        className="size-6"
        disabled={find.count === 0}
        onClick={() => {
          find.step(-1);
        }}
      >
        <ArrowUp size={14} />
      </IconButton>
      <IconButton
        label={`${t("find.next")} (F3)`}
        className="size-6"
        disabled={find.count === 0}
        onClick={() => {
          find.step(1);
        }}
      >
        <ArrowDown size={14} />
      </IconButton>
      <span role="status" className="px-1 text-xs text-muted">
        {none
          ? t("find.none")
          : find.count > 0
            ? t("find.position", { index: find.index + 1, total })
            : null}
      </span>
      {none ? children : null}
      <IconButton
        label={t("find.close")}
        className="ml-auto size-6"
        onClick={find.close}
      >
        <X size={14} />
      </IconButton>
    </div>
  );
}
