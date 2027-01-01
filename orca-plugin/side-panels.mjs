/**
 * Hides Orca's sidebars while a GitMamoru tab is in front. Orca offers only
 * "toggle" and does not say what is open, so the page finds out by its own
 * width (src/orca/panels.ts); this side keeps how far each panel is from where
 * the user had it, and puts it back when no page is left.
 */
const SIDES = ["left", "right"];
/** Pages say nothing when they close; they are gone after this silence. */
const SILENCE_MS = 1000;
/** A minimized window slows the timers of its pages. */
const HIDDEN_MS = 120_000;

export class SidePanels {
  /** Whether each panel is open, as far as the pages have found out. */
  open = {};
  /** Whether each differs from how it was before the first page came. */
  moved = { left: false, right: false };
  pages = new Map();
  queue = Promise.resolve();

  constructor(run, save, log) {
    this.run = run;
    this.save = save;
    this.log = log;
    this.timer = setInterval(() => this.check(), 200);
    this.timer.unref();
  }

  /** One at a time: a page that comes must not meet one being put back. */
  then(work) {
    const result = this.queue.then(work);
    this.queue = result.catch((error) => this.log(String(error)));
    return result;
  }

  /** `moved`: what an earlier run of Orca ended without putting back. */
  enter(client, moved) {
    return this.then(() => {
      const first = this.pages.size === 0;
      this.beat(client, false, true);
      return { open: this.open, resume: first ? (moved ?? null) : null };
    });
  }

  toggle(side) {
    return this.then(async () => {
      await this.run(`sidebar.${side}.toggle`);
      this.moved[side] = !this.moved[side];
      if (this.open[side] !== undefined) this.open[side] = !this.open[side];
      this.save(this.moved);
      return null;
    });
  }

  /** `byUser`: it was not a page that changed it. Two pages may both say so. */
  found(side, open, byUser) {
    if (this.open[side] === open) return null;
    this.open[side] = open;
    if (byUser) this.moved[side] = !this.moved[side];
    this.save(this.moved);
    return null;
  }

  /** False for a page taken for closed: it has to enter again. */
  beat(client, hidden, entering = false) {
    if (!entering && !this.pages.has(client)) return false;
    this.pages.set(client, Date.now() + (hidden ? HIDDEN_MS : SILENCE_MS));
    return true;
  }

  check() {
    if (!this.pages.size) return;
    for (const [client, until] of this.pages)
      if (Date.now() > until) this.pages.delete(client);
    if (!this.pages.size) void this.then(() => this.putBack());
  }

  async putBack() {
    // Another page came meanwhile and goes on from here.
    if (this.pages.size) return;
    this.open = {};
    for (const side of SIDES)
      if (this.moved[side]) {
        this.moved[side] = false;
        await this.run(`sidebar.${side}.toggle`);
      }
    this.save(this.moved);
  }

  stop() {
    clearInterval(this.timer);
  }
}
