/**
 * Offline author pictures for graph nodes: a symmetric 5×5 identicon or the
 * author's initials, both derived from the author alone, so the same person
 * always looks the same. No network access (Gravatar) is involved.
 */

/** FNV-1a, 32 bits. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Cells of a 5×5 identicon, mirrored left to right; `true` is filled. */
export function identiconCells(seed: string): boolean[][] {
  const h = hash(seed);
  return Array.from({ length: 5 }, (_, row) =>
    Array.from({ length: 5 }, (_, col) => {
      const source = col < 3 ? col : 4 - col;
      return ((h >>> (row * 3 + source)) & 1) === 1;
    }),
  );
}

export function identiconColor(seed: string): string {
  const h = hash(seed);
  return `hsl(${String(h % 360)} 65% 55%)`;
}

/** Up to two initials: "Ann Lee" → "AL", "ann" → "A". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length > 1 ? [words[0], words[words.length - 1]] : words;
  const first = (word: string | undefined) => {
    const code = word?.codePointAt(0);
    return code === undefined ? "" : String.fromCodePoint(code).toUpperCase();
  };
  return letters.map(first).join("");
}

const cache = new Map<string, HTMLCanvasElement>();
const CACHE_LIMIT = 500;

/** A pre-rendered identicon of `size` device pixels, cached. */
export function identiconImage(seed: string, size: number): HTMLCanvasElement {
  const key = `${seed}\n${String(size)}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f2f2f4";
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = identiconColor(seed);
    // A margin keeps the pattern inside the round clip.
    const margin = size * 0.18;
    const cell = (size - margin * 2) / 5;
    identiconCells(seed).forEach((row, y) => {
      row.forEach((filled, x) => {
        if (filled)
          ctx.fillRect(
            margin + x * cell,
            margin + y * cell,
            Math.ceil(cell),
            Math.ceil(cell),
          );
      });
    });
  }
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(key, canvas);
  return canvas;
}
