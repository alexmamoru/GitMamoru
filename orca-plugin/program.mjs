/**
 * The program without a window, for a computer without GitMamoru: downloaded
 * once, when the user asks for it, from the releases of the application. The
 * plugin names its size and checksum (program.json), so nothing else is run.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

/** Without a byte for this long the connection counts as lost. */
const STALLED_MS = 30_000;

/** Of its own: the package manager and the application know nothing of it. */
function folder() {
  const data = process.env.XDG_DATA_HOME;
  const base =
    data && isAbsolute(data) ? data : join(homedir(), ".local", "share");
  return join(base, "gitmamoru-bridge");
}

export class Program {
  /** `program`: what program.json says; `system`: e.g. "linux-x64". */
  constructor(program, system, into = folder()) {
    this.version = program.version;
    this.file = program[system];
    this.path = join(into, `gitmamoru-bridge-${program.version}`);
  }

  /** Whether there is one for this system. */
  get exists() {
    return Boolean(this.file);
  }

  get downloaded() {
    return this.exists && existsSync(this.path);
  }

  /** Starts the download unless it runs, and tells how far it is. */
  download() {
    if (this.downloaded && !this.running) return { state: "done" };
    if (!this.running) {
      this.received = 0;
      this.problem = undefined;
      this.running = this.fetch().then(
        () => (this.running = undefined),
        (error) => {
          this.problem = error.cause?.message ?? error.message;
        },
      );
    }
    if (this.problem) {
      // Told once; the next call tries again.
      this.running = undefined;
      return { state: "failed", message: this.problem };
    }
    return { state: "running", received: this.received };
  }

  async fetch() {
    const { url, bytes, sha256 } = this.file;
    const stalled = new AbortController();
    let timer;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => stalled.abort(new Error("The server does not answer.")),
        STALLED_MS,
      );
    };
    const parts = [];
    try {
      alive();
      const response = await fetch(url, { signal: stalled.signal });
      if (!response.ok)
        throw new Error(`The server answered ${response.status}.`);
      for await (const part of response.body) {
        alive();
        parts.push(part);
        this.received += part.length;
        if (this.received > bytes) break;
      }
    } finally {
      clearTimeout(timer);
    }
    const data = Buffer.concat(parts);
    if (createHash("sha256").update(data).digest("hex") !== sha256)
      throw new Error("The downloaded file is damaged: its checksum differs.");
    await this.install(await promisify(gunzip)(data));
  }

  /** Whole or not at all: another window may be waiting for the same file. */
  async install(content) {
    const into = dirname(this.path);
    await mkdir(into, { recursive: true, mode: 0o700 });
    const part = `${this.path}.${process.pid}.part`;
    try {
      await writeFile(part, content, { mode: 0o755 });
      await rename(part, this.path);
    } finally {
      await rm(part, { force: true });
    }
    // Those of earlier versions of the plugin.
    for (const name of await readdir(into)) {
      const old = join(into, name);
      if (/^gitmamoru-bridge-[\d.]+$/.test(name) && old !== this.path)
        await rm(old, { force: true });
    }
  }
}
