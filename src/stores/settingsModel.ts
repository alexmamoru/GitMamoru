/** Typed application settings and their mapping to the backend key/value table. */

export type Theme = "dark" | "light";

export interface Settings {
  theme: Theme;
  language: string;
  leftWidth: number;
  rightWidth: number;
  leftVisible: boolean;
  rightVisible: boolean;
  /** Where open, clone and new-repository dialogs start. */
  defaultDirectory: string | null;
  graphDensity: GraphDensity;
  graphShowAuthor: boolean;
  graphShowDate: boolean;
  graphShowSha: boolean;
}

export type GraphDensity = "compact" | "comfortable";

/** Row height of the commit graph in pixels. */
export const GRAPH_ROW_HEIGHT: Record<GraphDensity, number> = { compact: 24, comfortable: 30 };

export const PANEL_LIMITS = {
  left: { min: 180, max: 480 },
  right: { min: 260, max: 640 },
} as const;

export const DEFAULT_SETTINGS: Settings = {
  theme: "dark",
  language: "en",
  leftWidth: 260,
  rightWidth: 340,
  leftVisible: true,
  rightVisible: true,
  defaultDirectory: null,
  graphDensity: "comfortable",
  graphShowAuthor: true,
  graphShowDate: true,
  graphShowSha: true,
};

export function clamp(value: number, { min, max }: { min: number; max: number }): number {
  return Math.round(Math.min(max, Math.max(min, value)));
}

type Decoder<T> = (value: unknown) => T | undefined;

const bool: Decoder<boolean> = (v) => (typeof v === "boolean" ? v : undefined);
const width =
  (limits: { min: number; max: number }): Decoder<number> =>
  (v) =>
    typeof v === "number" && Number.isFinite(v) ? clamp(v, limits) : undefined;

/** Storage key and decoder for each setting. A value that fails to decode is ignored. */
const SCHEMA: { [K in keyof Settings]: { key: string; decode: Decoder<Settings[K]> } } = {
  theme: { key: "theme", decode: (v) => (v === "dark" || v === "light" ? v : undefined) },
  language: { key: "language", decode: (v) => (typeof v === "string" && v.length <= 35 ? v : undefined) },
  leftWidth: { key: "layout.left_width", decode: width(PANEL_LIMITS.left) },
  rightWidth: { key: "layout.right_width", decode: width(PANEL_LIMITS.right) },
  leftVisible: { key: "layout.left_visible", decode: bool },
  rightVisible: { key: "layout.right_visible", decode: bool },
  defaultDirectory: {
    key: "repositories.default_directory",
    decode: (v) => (v === null || (typeof v === "string" && v.startsWith("/")) ? v : undefined),
  },
  graphDensity: { key: "graph.density", decode: (v) => (v === "compact" || v === "comfortable" ? v : undefined) },
  graphShowAuthor: { key: "graph.show_author", decode: bool },
  graphShowDate: { key: "graph.show_date", decode: bool },
  graphShowSha: { key: "graph.show_sha", decode: bool },
};

export function storageKey(name: keyof Settings): string {
  return SCHEMA[name].key;
}

/** Builds settings from stored `key -> JSON text`, falling back to defaults per key. */
export function decodeSettings(stored: Record<string, string | undefined>): Settings {
  const read = <T,>(key: string, decode: Decoder<T>, fallback: T): T => {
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
      read<Settings[typeof name]>(SCHEMA[name].key, SCHEMA[name].decode, DEFAULT_SETTINGS[name]),
    ]),
  ) as unknown as Settings;
  return settings;
}
