/**
 * Runs `gitmamoru --bridge` for each open GitMamoru tab and passes commands,
 * answers and events between them. Orca limits a request to 64 KiB, an answer
 * to 1 MiB and 10,000 objects, and posts to 200 in ten seconds: everything
 * goes as text, long texts in parts and events in groups.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

/** Characters of one answer; in the worst case six bytes each. */
const ANSWER_CHARS = 160_000;
const EVENT_CHARS = 40_000;
const EVENT_MS = 60;
/** How long a request waits for its command before it says "not yet". */
const WAIT_MS = 20_000;
/** A closed tab says nothing: its backend ends after this silence. */
const SILENCE_MS = 45_000;
const START_MS = 15_000;

const NOT_FOUND =
  "GitMamoru was not found. Install it from https://github.com/alexmamoru/GitMamoru/releases, or set its path in the plugin's settings.";
const TOO_OLD =
  "This GitMamoru cannot run inside Orca. Update it to 1.3.24 or newer.";

const fail = (code, message) => Object.assign(new Error(message), { code });

class Backend {
  constructor(executable, post, log) {
    this.post = post;
    this.calls = new Map();
    this.events = [];
    this.seen = Date.now();
    this.child = spawn(executable, ["--bridge"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child.stdin.on("error", () => {});
    this.child.stderr.on("data", (data) => log(String(data).trimEnd()));
    let rest = "";
    this.child.stdout.setEncoding("utf8").on("data", (data) => {
      const lines = (rest + data).split("\n");
      rest = lines.pop();
      for (const line of lines) this.line(line);
    });
    this.ready = new Promise((ok, no) => {
      this.started = ok;
      const timer = setTimeout(
        () => no(fail("unavailable", TOO_OLD)),
        START_MS,
      );
      this.child.once("error", () => no(fail("unavailable", NOT_FOUND)));
      this.child.once("exit", () => no(fail("unavailable", TOO_OLD)));
      this.clear = () => clearTimeout(timer);
    });
    this.ready.catch(() => this.stop());
    this.child.once("exit", () => {
      this.gone = true;
      for (const call of this.calls.values()) call.done({ state: "gone" });
    });
  }

  line(line) {
    // Only the envelope is read here; values pass through as the text they are.
    if (line.startsWith('{"ready"')) {
      this.clear();
      this.started();
      return;
    }
    if (line.startsWith('{"event"')) {
      this.events.push(line);
      this.timer ??= setTimeout(() => this.flush(), EVENT_MS);
      return;
    }
    const match = /^\{"id":(\d+),"ok":/.exec(line);
    const answer = match ? null : JSON.parse(line);
    const call = this.calls.get(match ? Number(match[1]) : answer.id);
    call?.done(
      match
        ? { state: "ok", text: line.slice(match[0].length, -1) }
        : { state: "err", text: JSON.stringify(answer.err) },
    );
  }

  /** One post for what has gathered; the rest waits for the next turn. */
  flush() {
    let size = 0;
    let count = 0;
    while (
      count < this.events.length &&
      (count === 0 || size + this.events[count].length < EVENT_CHARS)
    )
      size += this.events[count++].length;
    this.post(`[${this.events.splice(0, count).join(",")}]`);
    this.timer = this.events.length
      ? setTimeout(() => this.flush(), EVENT_MS)
      : undefined;
  }

  begin(id, cmd, args) {
    const call = {};
    call.answer = new Promise((done) => (call.done = done));
    this.calls.set(id, call);
    this.child.stdin.write(
      `{"id":${id},"cmd":${JSON.stringify(cmd)},"args":${args}}\n`,
    );
  }

  /** The answer from the character `from` on. */
  async next(id, from) {
    const call = this.calls.get(id);
    if (!call || this.gone) return { state: "gone" };
    let timer;
    const answer = await Promise.race([
      call.answer,
      new Promise((ok) => {
        timer = setTimeout(ok, WAIT_MS, { state: "pending" });
      }),
    ]);
    clearTimeout(timer);
    if (answer.text === undefined) return answer;
    const end = from + ANSWER_CHARS;
    const more = end < answer.text.length;
    if (!more) this.calls.delete(id);
    return { state: answer.state, text: answer.text.slice(from, end), more };
  }

  stop() {
    clearTimeout(this.timer);
    this.clear();
    this.gone = true;
    // The bridge ends with its input; the signal is for one that does not.
    this.child.stdin.end();
    setTimeout(() => this.child.kill(), 2000).unref();
  }
}

/**
 * The file whose tab shows GitMamoru, relative to the workspace. It lies in
 * `.git`, unseen by Git. In a linked worktree `.git` is a file, so there it
 * lies in the worktree and is listed in the repository's `info/exclude`.
 */
async function anchor(root) {
  const dot = join(root, ".git");
  const found = await stat(dot).catch(() => null);
  if (!found)
    throw fail("action_failed", "This workspace is not a Git repository.");
  const name = found.isDirectory()
    ? join(".git", "gitmamoru", "GitMamoru")
    : `${basename(root)}.gitmamoru`;
  const file = join(root, name);
  const text = `${JSON.stringify({ repository: root })}\n`;
  if (!found.isDirectory()) {
    const line = (await readFile(dot, "utf8")).replace(/^gitdir:\s*/, "");
    const gitDir = resolve(root, line.trim());
    const common = await readFile(join(gitDir, "commondir"), "utf8").then(
      (path) => resolve(gitDir, path.trim()),
      () => gitDir,
    );
    const exclude = join(common, "info", "exclude");
    const listed = await readFile(exclude, "utf8").catch(() => "");
    if (!listed.split("\n").includes("/*.gitmamoru")) {
      await mkdir(dirname(exclude), { recursive: true });
      const gap = listed && !listed.endsWith("\n") ? "\n" : "";
      await appendFile(exclude, `${gap}/*.gitmamoru\n`);
    }
  }
  await mkdir(dirname(file), { recursive: true });
  if (!existsSync(file) || (await readFile(file, "utf8")) !== text)
    await writeFile(file, text);
  return name;
}

export default function activate(orca) {
  const backends = new Map();
  const workspaces = async () =>
    (await orca.host.call("workspace.list", {})).workspaces;

  async function open() {
    const context = await orca.host.call("workspace.readContext", {});
    const workspace =
      context &&
      (await workspaces()).find(({ id }) => id === context.workspaceId);
    if (!workspace) throw fail("action_failed", "Open a workspace first.");
    if (workspace.hostId && workspace.hostId !== "local")
      throw fail(
        "action_failed",
        "GitMamoru works with workspaces on this computer only.",
      );
    const path = await anchor(workspace.path);
    await orca.host.call("editor.open", { workspaceId: workspace.id, path });
  }

  orca.commands.register("open", open);
  orca.panels.handle("open", async () => {
    await open();
    return null;
  });

  orca.panels.handle("start", async ({ client, document }) => {
    const { executable } = (await orca.host.call("settings.get", {})) ?? {};
    const backend = new Backend(
      executable || "gitmamoru",
      (events) => orca.panels.post("events", { client, events }),
      (line) => orca.log(line),
    );
    backends.set(client, backend);
    await backend.ready;
    // A file of a repository could name any folder: only workspaces count.
    let repository = null;
    try {
      const wanted = JSON.parse(document).repository;
      if ((await workspaces()).some(({ path }) => path === wanted))
        repository = wanted;
    } catch {
      // Not a file written by `anchor`: the tab starts without a repository.
    }
    return { repository };
  });

  orca.panels.handle("ping", ({ client }) => {
    const backend = backends.get(client);
    if (backend) backend.seen = Date.now();
    return null;
  });

  const inputs = new Map();
  orca.panels.handle("call", ({ client, call, cmd, text, last }) => {
    const key = `${client} ${call}`;
    const whole = (inputs.get(key) ?? "") + text;
    if (!last) {
      inputs.set(key, whole);
      return { state: "pending" };
    }
    inputs.delete(key);
    const backend = backends.get(client);
    if (!backend || backend.gone) return { state: "gone" };
    backend.begin(call, cmd, whole);
    return backend.next(call, 0);
  });
  orca.panels.handle(
    "next",
    ({ client, call, from }) =>
      backends.get(client)?.next(call, from) ?? { state: "gone" },
  );

  setInterval(() => {
    for (const [client, backend] of backends)
      if (backend.gone || Date.now() - backend.seen > SILENCE_MS) {
        backend.stop();
        backends.delete(client);
      }
  }, 10_000).unref();

  stopAll = () => {
    for (const backend of backends.values()) backend.stop();
    backends.clear();
  };
}

let stopAll = () => {};
export function deactivate() {
  stopAll();
}
