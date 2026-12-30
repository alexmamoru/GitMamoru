/** Typed application settings and their mapping to the backend key/value table. */

import type { BrowserChoice } from "../types/generated/BrowserChoice";
import type { PullMode } from "../types/generated/PullMode";

export type { PullMode };

/** How lists of changed files are shown. */
export type FileListView = "path" | "tree";

/** What the toolbar Pull button does: fetch everything or pull with a mode. */
export type PullButton = "fetchAll" | PullMode;

export type Theme = "dark" | "light";
/** Colours of the dark theme: the original contrast, or softer, as in the reference. */
export type DarkPalette = "contrast" | "soft";

export interface Settings {
  theme: Theme;
  darkPalette: DarkPalette;
  language: string;
  leftWidth: number;
  rightWidth: number;
  leftVisible: boolean;
  rightVisible: boolean;
  /** Where open, clone and new-repository dialogs start. */
  defaultDirectory: string | null;
  graphStyle: GraphStyle;
  /** Width of the graph column at 100 % zoom; `null` sizes it automatically. */
  graphColumnWidth: number | null;
  /** Widths of the other fixed graph columns at 100 % zoom. */
  graphColumns: GraphColumnWidths;
  graphShowAuthor: boolean;
  graphShowDate: boolean;
  graphShowSha: boolean;
  /**
   * When a long history opens slowly for lack of Git's commit-graph cache,
   * write it in the background (PERF-11).
   */
  graphCommitGraph: boolean;
  graphAvatars: AvatarStyle;
  /** Scale of the commit graph area, 1 = 100 %. */
  graphZoom: number;
  /** Scale of the whole window: text, panels and menus, 1 = 100 %. */
  uiScale: number;
  diffLayout: DiffLayout;
  diffIgnoreWhitespace: boolean;
  diffWordDiff: boolean;
  diffSyntax: boolean;
  /** Date and author of each line in diffs. */
  diffAnnotate: boolean;
  /** How Pull merges the remote work (toolbar and branch menus). */
  pullMode: PullMode;
  /** The default action of the toolbar Pull button. */
  pullButton: PullButton;
  /** Fetch removes remote-tracking branches deleted on the remote. */
  fetchPrune: boolean;
  /** Branch name proposed for new repositories; empty uses Git's default. */
  defaultBranch: string;
  /** Changed files as full paths or as a folder tree. */
  fileListView: FileListView;
  /** Minutes between background fetches of open repositories; 0 turns it off. */
  autoFetchMinutes: number;
  /** Reopen the repository tabs of the previous session at start. */
  rememberTabs: boolean;
  /** Tabs that do not fit go on further lines instead of scrolling (TABS-8). */
  wrapTabs: boolean;
  /** Height of the commit message area, in pixels. */
  commitHeight: number;
  /**
   * Share of the unstaged files list, in percent of the height it splits
   * with the staged files list.
   */
  stagingSplit: number;
  /** Width of the changed files of a merge request. */
  requestFilesWidth: number;
  /** Icons for the kinds of files in file lists. */
  fileIcons: boolean;
  /** Push right after a commit succeeds. */
  commitPushAfter: boolean;
  /** The "Commit options" part of the commit form is open. */
  commitOptionsOpen: boolean;
  /** Height of the terminal panel, in pixels (TERM-1). */
  terminalHeight: number;
  /** Height of the commit message box in the commit details, in pixels. */
  detailsMessageHeight: number;
  /** Ask before closing a repository tab. */
  confirmCloseTab: boolean;
  /** Left panel sections folded by the user, by section id. */
  refsCollapsed: Record<string, boolean>;
  /** Dashboard sections folded or unfolded by the user, by section key. */
  dashboardCollapsed: Record<string, boolean>;
  /** The dashboard shows the uncommitted changes of each repository. */
  dashboardWip: boolean;
  /** Heights the user gave to left panel sections, in pixels, by section id. */
  refsHeights: Record<string, number>;
  /** Delete untracked *.orig files left by merge tools after a merge (SET-5f). */
  deleteOrigFiles: boolean;
  /** Warn when the current branch would conflict with its merge target (CONF-10). */
  conflictDetection: boolean;
  /** Per repository path: the merge target chosen by the user, or false to turn the check off. */
  conflictTargets: Record<string, string | false>;
  /** Keyboard shortcuts changed by the user, by command id; `null` removes one (SET-8). */
  shortcuts: Record<string, string | null>;
  /** Show a notice when an operation succeeds (SET-10). Errors are always shown. */
  notifySuccess: boolean;
  /** Seconds a notice other than an error stays (SET-10). */
  notifySeconds: number;
  /** Look for new versions of the application every ten minutes (SET-11). */
  checkUpdates: boolean;
  /** Messages about new versions, newest first. */
  updateMessages: UpdateMessage[];
  /** Coding agents that can be started in a worktree; the first is the default (AGENT-3). */
  agents: AgentCommand[];
  /** What the left panel shows: branches, or worktrees with their agents (AGENT-1). */
  refsMode: "list" | "agents";
  /** Task trackers whose task numbers are found in commit titles and branch names. */
  taskTrackers: TaskTracker[];
  /** What opens web links: the system default, an installed browser or a command. */
  browser: BrowserChoice;
  /** Writing with the user's own agent (AIW-1..6). */
  writing: WritingSettings;
}

/** A message about a new version of the application (SET-11). */
export interface UpdateMessage {
  version: string;
  /** When it was released, in Unix seconds; when it was found if not known. */
  time: number;
  pageUrl: string;
  hasPackage: boolean;
  read: boolean;
  /** Deleted by the user; kept so the same version is not told again. */
  deleted: boolean;
}

/** Messages kept, deleted ones included. */
export const MAX_UPDATE_MESSAGES = 50;

function flags(value: unknown): Record<string, boolean> | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, boolean] => typeof entry[1] === "boolean",
    ),
  );
}

function updateMessages(value: unknown): UpdateMessage[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return (value as unknown[])
    .filter((item): item is UpdateMessage => {
      if (typeof item !== "object" || item === null) return false;
      const m = item as Record<string, unknown>;
      return (
        typeof m.version === "string" &&
        typeof m.time === "number" &&
        typeof m.pageUrl === "string" &&
        typeof m.hasPackage === "boolean" &&
        typeof m.read === "boolean" &&
        typeof m.deleted === "boolean"
      );
    })
    .slice(0, MAX_UPDATE_MESSAGES);
}

/** One kind of writing: its own agent command (empty: the main one) and instructions. */
export interface WritingKind {
  command: string;
  instructions: string;
}

export interface WritingSettings {
  /** The agent's command line in non-interactive mode; the request goes to its stdin. */
  command: string;
  /** Instructions for every kind of writing. */
  global: string;
  /**
   * Files with more changed lines are given to the agent by name only, as
   * images and binary files always are; 0: no limit.
   */
  maxFileLines: number;
  commit: WritingKind;
  mergeRequest: WritingKind;
  explain: WritingKind;
  resolve: WritingKind;
}

/** Changed lines per file given to the agent; 0 turns the limit off. */
export const MAX_FILE_LINES = { min: 0, max: 100000 } as const;

export const WRITING_KINDS = [
  "commit",
  "mergeRequest",
  "explain",
  "resolve",
] as const;
export type WritingKindId = (typeof WRITING_KINDS)[number];

export const DEFAULT_WRITING: WritingSettings = {
  command: "claude -p",
  global: "",
  maxFileLines: 400,
  commit: { command: "", instructions: "" },
  mergeRequest: { command: "", instructions: "" },
  explain: { command: "", instructions: "" },
  resolve: { command: "", instructions: "" },
};

/**
 * A task tracker (e.g. a company's own): a regular expression finds a task
 * id in a commit title or branch name (its first group, or the whole match),
 * and the link template gets it in place of `{id}`.
 */
export interface TaskTracker {
  name: string;
  pattern: string;
  url: string;
}

export interface AgentCommand {
  name: string;
  /** The command line, e.g. `claude` or `codex`. */
  command: string;
}

export const DEFAULT_AGENTS: AgentCommand[] = [
  { name: "Claude Code", command: "claude" },
];

/** Claude Code reports its state through hooks (AGENT-4); other programs do not. */
export function agentHasHooks(command: string): boolean {
  const program = command.trim().split(/\s+/)[0] ?? "";
  return (program.split("/").pop() ?? "") === "claude";
}

/** Shortest and longest time a notice stays, in seconds. */
export const NOTIFY_SECONDS = { min: 2, max: 30 } as const;

/** `Ctrl+Shift+P`, `F5`, `Alt+Left`: modifiers in this order, then one key. */
const SHORTCUT = /^((Ctrl|Shift|Alt)\+)*[^+\s]+$/;

/** Height limits of a left panel section set by dragging. */
export const REFS_SECTION_LIMITS = { min: 56, max: 2000 } as const;

/** Allowed range of the auto-fetch interval, in minutes. */
export const AUTO_FETCH = { min: 0, max: 60 } as const;

export type DiffLayout = "unified" | "split";

export const GRAPH_ZOOM = { min: 0.6, max: 2, step: 0.1 } as const;

/** The next zoom level in `direction`, or 1 for 0; kept on the 10 % grid. */
export function nextZoom(current: number, direction: 1 | -1 | 0): number {
  if (direction === 0) return 1;
  const value = Math.round((current + direction * GRAPH_ZOOM.step) * 10) / 10;
  return Math.min(GRAPH_ZOOM.max, Math.max(GRAPH_ZOOM.min, value));
}

export const UI_SCALE = { min: 0.8, max: 1.6, step: 0.1 } as const;

/** The next interface scale in `direction`, or 1 for 0; kept on the 10 % grid. */
export function nextUiScale(current: number, direction: 1 | -1 | 0): number {
  if (direction === 0) return 1;
  const value = Math.round((current + direction * UI_SCALE.step) * 10) / 10;
  return Math.min(UI_SCALE.max, Math.max(UI_SCALE.min, value));
}

export type AvatarStyle = "identicon" | "initials";

/** "full": author pictures, row bands, rounded lane changes; "compact": the earlier, denser look. */
export type GraphStyle = "full" | "compact";

/** Row height of the commit graph in pixels. */
export const GRAPH_ROW_HEIGHT: Record<GraphStyle, number> = {
  full: 30,
  compact: 26,
};

export const GRAPH_COLUMN_LIMITS = { min: 60, max: 1200 } as const;

export interface GraphColumnWidths {
  refs: number;
  author: number;
  date: number;
  sha: number;
}

export const DEFAULT_GRAPH_COLUMNS: GraphColumnWidths = {
  refs: 190,
  author: 150,
  date: 140,
  sha: 80,
};
export const TEXT_COLUMN_LIMITS = { min: 40, max: 800 } as const;

export const PANEL_LIMITS = {
  left: { min: 180, max: 480 },
  right: { min: 260, max: 640 },
  /** Height of the commit message area under the changed files. */
  commit: { min: 150, max: 700 },
  terminal: { min: 100, max: 900 },
  detailsMessage: { min: 48, max: 600 },
  /** Percent of the file lists' height for the unstaged files. */
  stagingSplit: { min: 10, max: 90 },
  /** The changed files of a merge request, beside their diff. */
  requestFiles: { min: 180, max: 1000 },
} as const;

export const DEFAULT_SETTINGS: Settings = {
  theme: "dark",
  darkPalette: "contrast",
  language: "en",
  leftWidth: 260,
  rightWidth: 340,
  leftVisible: true,
  rightVisible: true,
  defaultDirectory: null,
  graphStyle: "full",
  graphColumnWidth: null,
  graphColumns: DEFAULT_GRAPH_COLUMNS,
  graphShowAuthor: true,
  graphShowDate: true,
  graphShowSha: true,
  graphCommitGraph: true,
  graphAvatars: "identicon",
  graphZoom: 1,
  uiScale: 1,
  diffLayout: "unified",
  diffIgnoreWhitespace: false,
  diffWordDiff: true,
  diffSyntax: true,
  diffAnnotate: false,
  pullMode: "merge",
  pullButton: "merge",
  fileListView: "tree",
  autoFetchMinutes: 1,
  rememberTabs: true,
  wrapTabs: false,
  commitHeight: 230,
  stagingSplit: 50,
  requestFilesWidth: 340,
  fileIcons: true,
  commitPushAfter: false,
  commitOptionsOpen: false,
  terminalHeight: 260,
  detailsMessageHeight: 140,
  confirmCloseTab: true,
  refsCollapsed: {},
  dashboardCollapsed: {},
  dashboardWip: true,
  shortcuts: {},
  notifySuccess: true,
  notifySeconds: 6,
  checkUpdates: true,
  updateMessages: [],
  agents: DEFAULT_AGENTS,
  taskTrackers: [],
  browser: { kind: "default" },
  writing: DEFAULT_WRITING,
  refsMode: "list",
  refsHeights: {},
  deleteOrigFiles: false,
  conflictDetection: true,
  conflictTargets: {},
  fetchPrune: true,
  defaultBranch: "",
};

export function clamp(
  value: number,
  { min, max }: { min: number; max: number },
): number {
  return Math.round(Math.min(max, Math.max(min, value)));
}

type Decoder<T> = (value: unknown) => T | undefined;

const bool: Decoder<boolean> = (v) => (typeof v === "boolean" ? v : undefined);
const width =
  (limits: { min: number; max: number }): Decoder<number> =>
  (v) =>
    typeof v === "number" && Number.isFinite(v) ? clamp(v, limits) : undefined;

/** Storage key and decoder for each setting. A value that fails to decode is ignored. */
const SCHEMA: {
  [K in keyof Settings]: { key: string; decode: Decoder<Settings[K]> };
} = {
  theme: {
    key: "theme",
    decode: (v) => (v === "dark" || v === "light" ? v : undefined),
  },
  darkPalette: {
    key: "appearance.dark_palette",
    decode: (v) => (v === "contrast" || v === "soft" ? v : undefined),
  },
  language: {
    key: "language",
    decode: (v) => (typeof v === "string" && v.length <= 35 ? v : undefined),
  },
  leftWidth: { key: "layout.left_width", decode: width(PANEL_LIMITS.left) },
  rightWidth: { key: "layout.right_width", decode: width(PANEL_LIMITS.right) },
  leftVisible: { key: "layout.left_visible", decode: bool },
  rightVisible: { key: "layout.right_visible", decode: bool },
  defaultDirectory: {
    key: "repositories.default_directory",
    decode: (v) =>
      v === null || (typeof v === "string" && v.startsWith("/"))
        ? v
        : undefined,
  },
  graphStyle: {
    key: "graph.style",
    decode: (v) => (v === "full" || v === "compact" ? v : undefined),
  },
  graphColumnWidth: {
    key: "graph.column_width",
    decode: (v) => (v === null ? null : width(GRAPH_COLUMN_LIMITS)(v)),
  },
  graphColumns: {
    key: "graph.columns",
    decode: (v) => {
      if (typeof v !== "object" || v === null) return undefined;
      const record = v as Record<string, unknown>;
      const one = (key: keyof GraphColumnWidths) =>
        width(TEXT_COLUMN_LIMITS)(record[key]) ?? DEFAULT_GRAPH_COLUMNS[key];
      return {
        refs: one("refs"),
        author: one("author"),
        date: one("date"),
        sha: one("sha"),
      };
    },
  },
  graphShowAuthor: { key: "graph.show_author", decode: bool },
  graphShowDate: { key: "graph.show_date", decode: bool },
  graphShowSha: { key: "graph.show_sha", decode: bool },
  graphCommitGraph: { key: "graph.commit_graph", decode: bool },
  graphAvatars: {
    key: "graph.avatars",
    decode: (v) => (v === "identicon" || v === "initials" ? v : undefined),
  },
  graphZoom: {
    key: "graph.zoom",
    decode: (v) =>
      typeof v === "number" && Number.isFinite(v)
        ? Math.min(
            GRAPH_ZOOM.max,
            Math.max(GRAPH_ZOOM.min, Math.round(v * 10) / 10),
          )
        : undefined,
  },
  uiScale: {
    key: "ui.scale",
    decode: (v) =>
      typeof v === "number" && Number.isFinite(v)
        ? Math.min(UI_SCALE.max, Math.max(UI_SCALE.min, Math.round(v * 10) / 10))
        : undefined,
  },
  diffLayout: {
    key: "diff.layout",
    decode: (v) => (v === "unified" || v === "split" ? v : undefined),
  },
  diffIgnoreWhitespace: { key: "diff.ignore_whitespace", decode: bool },
  diffWordDiff: { key: "diff.word_diff", decode: bool },
  diffSyntax: { key: "diff.syntax", decode: bool },
  diffAnnotate: { key: "diff.annotate", decode: bool },
  pullMode: {
    key: "sync.pull_mode",
    decode: (v) =>
      v === "merge" || v === "fastForwardOnly" || v === "rebase"
        ? v
        : undefined,
  },
  pullButton: {
    key: "sync.pull_button",
    decode: (v) =>
      v === "fetchAll" ||
      v === "merge" ||
      v === "fastForwardOnly" ||
      v === "rebase"
        ? v
        : undefined,
  },
  fileListView: {
    key: "files.view",
    decode: (v) => (v === "path" || v === "tree" ? v : undefined),
  },
  autoFetchMinutes: {
    key: "sync.auto_fetch_minutes",
    decode: (v) =>
      typeof v === "number" &&
      Number.isInteger(v) &&
      v >= AUTO_FETCH.min &&
      v <= AUTO_FETCH.max
        ? v
        : undefined,
  },
  rememberTabs: { key: "tabs.remember", decode: bool },
  confirmCloseTab: { key: "tabs.confirm_close", decode: bool },
  deleteOrigFiles: { key: "merge.delete_orig", decode: bool },
  conflictDetection: { key: "conflicts.detect", decode: bool },
  conflictTargets: {
    key: "conflicts.targets",
    decode: (v) => {
      if (typeof v !== "object" || v === null) return undefined;
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>).filter(
          (entry): entry is [string, string | false] =>
            entry[1] === false ||
            (typeof entry[1] === "string" && entry[1] !== ""),
        ),
      );
    },
  },
  shortcuts: {
    key: "keys.shortcuts",
    decode: (v) => {
      if (typeof v !== "object" || v === null) return undefined;
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>).filter(
          (entry): entry is [string, string | null] =>
            entry[1] === null ||
            (typeof entry[1] === "string" && SHORTCUT.test(entry[1])),
        ),
      );
    },
  },
  notifySuccess: { key: "notify.success", decode: bool },
  agents: {
    key: "agents.commands",
    decode: (v) => {
      if (!Array.isArray(v)) return undefined;
      const list = v.filter(
        (item): item is AgentCommand =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as AgentCommand).name === "string" &&
          typeof (item as AgentCommand).command === "string" &&
          (item as AgentCommand).command.trim() !== "" &&
          !/[\n\r\0]/.test((item as AgentCommand).command),
      );
      return list.length > 0 ? list : undefined;
    },
  },
  browser: {
    // Read by the backend too, when it opens a link.
    key: "system.browser",
    decode: (v) => {
      if (typeof v !== "object" || v === null) return undefined;
      const r = v as Record<string, unknown>;
      if (r.kind === "default") return { kind: "default" };
      if (r.kind === "app" && typeof r.id === "string")
        return { kind: "app", id: r.id };
      if (r.kind === "command" && typeof r.command === "string")
        return { kind: "command", command: r.command };
      return undefined;
    },
  },
  writing: {
    key: "writing.agent",
    decode: (v) => {
      if (typeof v !== "object" || v === null) return undefined;
      const r = v as Record<string, unknown>;
      const text = (x: unknown, fallback: string) =>
        typeof x === "string" ? x : fallback;
      const kind = (x: unknown): WritingKind => {
        const k = (typeof x === "object" && x !== null ? x : {}) as Record<
          string,
          unknown
        >;
        return {
          command: text(k.command, ""),
          instructions: text(k.instructions, ""),
        };
      };
      return {
        command: text(r.command, DEFAULT_WRITING.command),
        global: text(r.global, ""),
        maxFileLines:
          typeof r.maxFileLines === "number" && Number.isFinite(r.maxFileLines)
            ? clamp(r.maxFileLines, MAX_FILE_LINES)
            : DEFAULT_WRITING.maxFileLines,
        commit: kind(r.commit),
        mergeRequest: kind(r.mergeRequest),
        explain: kind(r.explain),
        resolve: kind(r.resolve),
      };
    },
  },
  taskTrackers: {
    key: "trackers.list",
    decode: (v) => {
      if (!Array.isArray(v)) return undefined;
      return v.filter(
        (item): item is TaskTracker =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as TaskTracker).name === "string" &&
          typeof (item as TaskTracker).pattern === "string" &&
          typeof (item as TaskTracker).url === "string",
      );
    },
  },
  refsMode: {
    key: "layout.refs_mode",
    decode: (v) => (v === "list" || v === "agents" ? v : undefined),
  },
  wrapTabs: { key: "tabs.wrap", decode: bool },
  checkUpdates: { key: "updates.check", decode: bool },
  updateMessages: { key: "updates.messages", decode: updateMessages },
  notifySeconds: {
    key: "notify.seconds",
    decode: (v) =>
      typeof v === "number" && Number.isFinite(v)
        ? clamp(v, NOTIFY_SECONDS)
        : undefined,
  },
  refsCollapsed: { key: "layout.refs_collapsed", decode: flags },
  dashboardCollapsed: { key: "layout.dashboard_collapsed", decode: flags },
  dashboardWip: { key: "dashboard.wip", decode: bool },
  refsHeights: {
    key: "layout.refs_heights",
    decode: (v) => {
      if (typeof v !== "object" || v === null) return undefined;
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>).flatMap(([key, value]) =>
          typeof value === "number" && Number.isFinite(value)
            ? [[key, clamp(value, REFS_SECTION_LIMITS)] as const]
            : [],
        ),
      );
    },
  },
  commitHeight: {
    key: "layout.commit_height",
    decode: width(PANEL_LIMITS.commit),
  },
  stagingSplit: {
    key: "layout.staging_split",
    decode: width(PANEL_LIMITS.stagingSplit),
  },
  requestFilesWidth: {
    key: "layout.request_files_width",
    decode: width(PANEL_LIMITS.requestFiles),
  },
  fileIcons: { key: "files.icons", decode: bool },
  terminalHeight: {
    key: "layout.terminal_height",
    decode: width(PANEL_LIMITS.terminal),
  },
  detailsMessageHeight: {
    key: "layout.details_message_height",
    decode: width(PANEL_LIMITS.detailsMessage),
  },
  fetchPrune: { key: "sync.fetch_prune", decode: bool },
  commitPushAfter: { key: "commit.push_after", decode: bool },
  commitOptionsOpen: { key: "commit.options_open", decode: bool },
  defaultBranch: {
    key: "repo.default_branch",
    decode: (v) => (typeof v === "string" ? v.trim() : undefined),
  },
};

export function storageKey(name: keyof Settings): string {
  return SCHEMA[name].key;
}

/** Builds settings from stored `key -> JSON text`, falling back to defaults per key. */
export function decodeSettings(
  stored: Record<string, string | undefined>,
): Settings {
  const read = <T>(key: string, decode: Decoder<T>, fallback: T): T => {
    const raw = stored[key];
    if (raw === undefined) return fallback;
    try {
      return decode(JSON.parse(raw)) ?? fallback;
    } catch {
      // Unreadable value: keep the default.
      return fallback;
    }
  };
  const settings = Object.fromEntries(
    (Object.keys(SCHEMA) as (keyof Settings)[]).map((name) => [
      name,
      read<Settings[typeof name]>(
        SCHEMA[name].key,
        SCHEMA[name].decode,
        DEFAULT_SETTINGS[name],
      ),
    ]),
  ) as unknown as Settings;
  return settings;
}
