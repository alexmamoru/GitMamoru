/**
 * Hides Orca's sidebars while this tab is in front (the plugin's setting
 * "hidePanels"). Orca can only toggle them and does not tell which are open,
 * but the tab gets wider when one closes and narrower when one opens, at once
 * and without an animation. `orca-plugin/side-panels.mjs` puts them back.
 */
import { ask, request } from "./host";

export const SIDES = ["left", "right"] as const;
export type Side = (typeof SIDES)[number];
type Moved = Record<Side, boolean>;

/** Written by the worker; what is left there was not put back before Orca quit. */
const SAVED = "orca.panels";
const BEAT_MS = 250;
/** Narrower changes are not a panel. */
const MIN_WIDTH = 60;
/** How close a change must be to a known width of a panel, in pixels. */
const SAME = 3;
/** Dragging an edge resizes again and again; a toggle does it once or twice. */
const DRAG_MS = 100;

/**
 * Which panel a change of the tab's width by `change` comes from, when that is
 * clear from the widths the panels had; `null` when it has to be tried out.
 */
export function movedPanel(
  change: number,
  open: Partial<Record<Side, boolean>>,
  widths: Partial<Record<Side, number>>,
): Side | null {
  const fits = SIDES.filter((side) => {
    const width = widths[side];
    return (
      open[side] === change > 0 &&
      width !== undefined &&
      Math.abs(Math.abs(change) - width) <= SAME
    );
  });
  return fits.length === 1 ? (fits[0] ?? null) : null;
}

const open: Partial<Record<Side, boolean>> = {};
const widths: Partial<Record<Side, number>> = {};
let busy = false;

/** Toggles a panel; how much wider the tab is then. */
async function toggle(side: Side): Promise<number> {
  const before = window.innerWidth;
  const changed = new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("resize", done);
      resolve();
    };
    const timer = setTimeout(done, 400);
    window.addEventListener("resize", done);
  });
  await ask("panels.toggle", { side });
  await changed;
  const change = window.innerWidth - before;
  if (Math.abs(change) >= MIN_WIDTH) widths[side] = Math.abs(change);
  return change;
}

const found = async (side: Side, now: boolean, byUser: boolean) => {
  open[side] = now;
  await ask("panels.found", { side, open: now, byUser });
};

/** Tries a panel out, and leaves it closed or as it was. True if it was open. */
async function probe(side: Side, leaveClosed: boolean): Promise<boolean> {
  const wasOpen = (await toggle(side)) >= MIN_WIDTH;
  if (!wasOpen || !leaveClosed) await toggle(side);
  return wasOpen;
}

async function enter(before: Moved | null): Promise<boolean> {
  const answer = (await ask("panels.enter", { moved: before })) as {
    open: Partial<Record<Side, boolean>>;
    resume: Moved | null;
  } | null;
  if (!answer) return false;
  for (const side of SIDES) {
    const known = answer.open[side];
    const wasOpen = known ?? (await probe(side, true));
    if (known) await toggle(side);
    // Closed by an earlier run, which did not get to open it again.
    await found(side, false, !wasOpen && (answer.resume?.[side] ?? false));
  }
  return true;
}

/** The user opened or closed a panel: it is not to be toggled for them later. */
async function follow(change: number) {
  const side = movedPanel(change, open, widths);
  if (side) await found(side, !open[side], true);
  else
    for (const each of SIDES) {
      const now = await probe(each, false);
      if (now !== open[each]) await found(each, now, true);
    }
}

async function exclusively(work: () => Promise<unknown>) {
  if (busy) return;
  busy = true;
  try {
    await work();
  } finally {
    last = window.innerWidth;
    busy = false;
  }
}

let last = 0;

function watch() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let first = 0;
  let outer = window.outerWidth;
  let ratio = window.devicePixelRatio;
  window.addEventListener("resize", () => {
    if (busy) return;
    const now = performance.now();
    if (timer === undefined) first = now;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      const change = window.innerWidth - last;
      last = window.innerWidth;
      const window_ =
        window.outerWidth !== outer || window.devicePixelRatio !== ratio;
      outer = window.outerWidth;
      ratio = window.devicePixelRatio;
      if (window_ || now - first > DRAG_MS || Math.abs(change) < MIN_WIDTH)
        return;
      void exclusively(() => follow(change));
    }, 150);
  });
}

/** Called once, as early as possible. */
export async function hidePanels() {
  const stored = (await request("settings_load", {})) as Record<
    string,
    string | undefined
  >;
  let before: Moved | null = null;
  try {
    before = JSON.parse(stored[SAVED] ?? "null") as Moved | null;
  } catch {
    // Not written by this file.
  }
  let hides = false;
  const come = async () => {
    hides = await enter(before);
    before = null;
  };
  // Beats go on while the panels are tried out: that may take a while.
  const beat = async () => {
    const hidden = document.visibilityState === "hidden";
    const known = await ask("panels.beat", { hidden });
    if (!known && hides && !hidden) await exclusively(come);
  };
  const say = () => void beat().catch(() => undefined);
  const timer = setInterval(say, BEAT_MS);
  document.addEventListener("visibilitychange", say);
  await exclusively(come);
  const entered = () => hides;
  if (!entered()) {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", say);
    return;
  }
  watch();
}
