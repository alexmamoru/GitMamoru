/**
 * Runs GitMamoru without its window for each open GitMamoru tab and passes commands,
 * answers and events between them. Orca limits a request to 64 KiB, an answer
 * to 1 MiB and 10,000 objects, and posts to 200 in ten seconds: everything
 * goes as text, long texts in parts and events in groups.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { gitFolder, hideFiles, repositoriesIn } from "./folder.mjs";
import { Program } from "./program.mjs";
import { SidePanels } from "./side-panels.mjs";

/** Characters of one answer; in the worst case six bytes each. */
const ANSWER_CHARS = 160_000;
const EVENT_CHARS = 40_000;
const EVENT_MS = 60;
/** How long a request waits for its command before it says "not yet". */
const WAIT_MS = 20_000;
/** A closed tab says nothing: its backend ends after this silence. */
const SILENCE_MS = 45_000;
const START_MS = 15_000;

/** The name or path of the installed application, unless the user set one. */
const INSTALLED =
  process.platform === "darwin"
    ? "/Applications/GitMamoru.app/Contents/MacOS/gitmamoru"
    : "gitmamoru";

const NOT_FOUND =
  process.platform === "win32"
    ? "GitMamoru does not run on Windows yet."
    : "GitMamoru was not found. Install it from https://github.com/alexmamoru/GitMamoru/releases, or set its path in the plugin's settings.";
const TOO_OLD =
  "This GitMamoru cannot run inside Orca. Update it to 1.3.25 or newer.";

const fail = (code, message) => Object.assign(new Error(message), { code });

const program = new Program(
  JSON.parse(await readFile(new URL("program.json", import.meta.url), "utf8")),
  `${process.platform}-${process.arch}`,
);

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
      this.child.once("error", ({ code }) => {
        this.missing = code === "ENOENT";
        no(fail("unavailable", NOT_FOUND));
      });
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
 * `.git`, unseen by Git: for a folder of repositories, in that of its first
 * one. In a linked worktree `.git` is a file, so there it lies in the worktree
 * and is listed in the repository's `info/exclude`.
 */
async function anchor(root) {
  const git = await gitFolder(root);
  let name = `${basename(root)}.gitmamoru`;
  let content = { repository: root };
  if (git?.own) name = join(".git", "gitmamoru", "GitMamoru");
  else if (git) await hideFiles(root);
  else {
    const found = await repositoriesIn(root);
    if (!found.length)
      throw fail("action_failed", "There is no Git repository in this folder.");
    content = { folder: root };
    for (const { rel } of found)
      if ((await gitFolder(join(root, rel)))?.own) {
        name = join(rel, ".git", "gitmamoru", name);
        break;
      }
  }
  const file = join(root, name);
  const text = `${JSON.stringify(content)}\n`;
  await mkdir(dirname(file), { recursive: true });
  if (!existsSync(file) || (await readFile(file, "utf8")) !== text)
    await writeFile(file, text);
  return name;
}

/** What the tab shows: one repository, or a choice of those in a folder. */
async function shownIn(root) {
  if (await gitFolder(root)) return { repository: root };
  const hash = createHash("sha256").update(root).digest("hex").slice(0, 32);
  return {
    folder: {
      name: basename(root),
      // Names a setting, which has no room for a path.
      key: `orca.folder.${hash}`,
      repositories: await repositoriesIn(root),
    },
  };
}

export default function activate(orca) {
  const backends = new Map();
  const workspaces = async () =>
    (await orca.host.call("workspace.list", {})).workspaces;

  const settings = async () =>
    (await orca.host.call("settings.get", {})).settings;
  const panels = new SidePanels(
    (action) => orca.host.call("commands.run", { action }),
    (moved) => {
      // The backend of a page that has just closed still runs for a while.
      const backend = [...backends.values()].find(({ gone }) => !gone);
      const value = JSON.stringify(moved);
      const args = JSON.stringify({ key: "orca.panels", value });
      backend?.begin(0, "settings_set", args);
    },
    (line) => orca.log(line),
  );

  async function current() {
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
    return workspace;
  }

  async function open() {
    const workspace = await current();
    const path = await anchor(workspace.path);
    await orca.host.call("editor.open", { workspaceId: workspace.id, path });
  }

  orca.commands.register("open", open);
  orca.panels.handle("open", async () => {
    await open();
    return null;
  });

  /**
   * The program the user set; else the installed application, whose database
   * an older program could not read; else the downloaded one. `false`: there
   * is none yet, but it can be downloaded.
   */
  async function launch(client) {
    const run = (executable) => {
      const backend = new Backend(
        executable,
        (events) => orca.panels.post("events", { client, events }),
        (line) => orca.log(line),
      );
      backends.set(client, backend);
      return backend;
    };
    const { executable } = await settings();
    // "gitmamoru" was the default of the first versions.
    const own = executable && executable !== "gitmamoru" ? executable : null;
    const backend = run(own ?? INSTALLED);
    try {
      await backend.ready;
    } catch (error) {
      if (own || !backend.missing || !program.exists) throw error;
      if (!program.downloaded) return false;
      await run(program.path).ready;
    }
    return true;
  }

  orca.panels.handle("start", async ({ client, document }) => {
    let root;
    if (document.trim()) {
      // A file of a repository could name any folder: only workspaces count.
      try {
        const { repository, folder } = JSON.parse(document);
        root = (await workspaces()).find(
          ({ path }) => path === (folder ?? repository),
        )?.path;
      } catch {
        // Not a file written by `anchor`: the tab starts without a repository.
      }
    } else {
      // Made with "+": an empty file, which Orca deletes with its tab.
      root = (await current()).path;
      if (await gitFolder(root)) await hideFiles(root);
    }
    const [shown, running] = await Promise.all([
      root ? shownIn(root) : {},
      launch(client),
    ]);
    if (running) return shown;
    const { version, file } = program;
    return { download: { version, bytes: file.bytes } };
  });
  orca.panels.handle("download", () => program.download());

  orca.panels.handle("panels.enter", async ({ client, moved }) =>
    (await settings()).hidePanels === false
      ? null
      : panels.enter(client, moved),
  );
  orca.panels.handle("panels.toggle", ({ side }) => panels.toggle(side));
  orca.panels.handle("panels.found", ({ side, open, byUser }) =>
    panels.found(side, open, byUser),
  );
  orca.panels.handle("panels.beat", ({ client, hidden }) =>
    panels.beat(client, hidden),
  );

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
    panels.stop();
    for (const backend of backends.values()) backend.stop();
    backends.clear();
  };
}

let stopAll = () => {};
export function deactivate() {
  stopAll();
}
