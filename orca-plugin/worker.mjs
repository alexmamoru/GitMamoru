/**
 * Runs GitMamoru without its window for each open GitMamoru tab and passes commands,
 * answers and events between them. Orca limits a request to 64 KiB, an answer
 * to 1 MiB and 10,000 objects, and a page to 120 requests and the worker to 200
 * posts in ten seconds; who goes beyond waits for seconds. So everything goes
 * as text, long texts in parts, and commands, answers and events in groups.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { gitFolder, hideFiles, repositoriesIn } from "./folder.mjs";
import { Program } from "./program.mjs";

/** Characters of the answers sent together; in the worst case six bytes each. */
const ANSWER_CHARS = 160_000;
const EVENT_CHARS = 40_000;
const EVENT_MS = 60;
/** How long a request waits for an answer before it returns without one. */
const WAIT_MS = 20_000;
/** How long the first answer waits for others to go with it. */
const GATHER_MS = 5;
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
    /** Parts of commands that have not fully arrived. */
    this.parts = new Map();
    this.running = 0;
    this.answers = [];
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
      this.release?.();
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
    this.running -= 1;
    this.answers.push(
      match
        ? {
            call: Number(match[1]),
            ok: true,
            text: line.slice(match[0].length, -1),
            from: 0,
          }
        : {
            call: answer.id,
            ok: false,
            text: JSON.stringify(answer.err),
            from: 0,
          },
    );
    if (this.release) this.gather ??= setTimeout(this.release, GATHER_MS);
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

  /** Starts a command once all parts of its arguments are here. */
  accept({ call, cmd, part, parts, text }) {
    const args = this.parts.get(call) ?? [];
    args[part] = text;
    // Counted one by one: a later part may come first.
    if (args.filter((each) => each !== undefined).length < parts) {
      this.parts.set(call, args);
      return;
    }
    this.parts.delete(call);
    this.running += 1;
    this.child.stdin.write(
      `{"id":${call},"cmd":${JSON.stringify(cmd)},"args":${args.join("")}}\n`,
    );
  }

  /** What is answered, as much as one answer to the page may hold. */
  take() {
    if (this.gone) return { gone: true };
    const answers = [];
    let room = ANSWER_CHARS;
    while (room > 0 && this.answers.length) {
      const answer = this.answers[0];
      const { call, ok, text, from } = answer;
      const piece = text.slice(from, from + room);
      room -= piece.length;
      answers.push({ call, ok, from, length: text.length, text: piece });
      answer.from += piece.length;
      if (answer.from >= text.length) this.answers.shift();
    }
    return { answers };
  }

  /**
   * Starts `calls` and waits until something is answered. One request of the
   * page waits at a time: a new one sends the one before home.
   */
  async exchange(calls) {
    this.seen = Date.now();
    this.release?.();
    if (this.gone) return { gone: true };
    for (const call of calls) this.accept(call);
    if (!this.answers.length && this.running)
      await new Promise((done) => {
        const timer = setTimeout(() => this.release(), WAIT_MS);
        this.release = () => {
          clearTimeout(timer);
          clearTimeout(this.gather);
          this.gather = undefined;
          this.release = undefined;
          done();
        };
      });
    return this.take();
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
 * The file whose tab shows GitMamoru, relative to the workspace. Its name is
 * the title of the tab, which Orca does not let a plugin set. It lies in
 * `.git`, unseen by Git: for a folder of repositories, in that of its first
 * one. In a linked worktree `.git` is a file, so there it lies in the worktree
 * and is listed in the repository's `info/exclude`.
 */
async function anchor(root) {
  const git = await gitFolder(root);
  let name = "Git.gitmamoru";
  let content = { repository: root };
  if (git?.own) name = join(".git", "gitmamoru", "Git");
  else if (git) await hideFiles(root);
  else {
    const found = await repositoriesIn(root);
    if (!found.length)
      throw fail("action_failed", "There is no Git repository in this folder.");
    content = { folder: root };
    for (const { rel } of found)
      if ((await gitFolder(join(root, rel)))?.own) {
        // Not the file of that repository itself.
        name = join(rel, ".git", "gitmamoru", "folder", "Git");
        break;
      }
  }
  const file = join(root, name);
  const text = `${JSON.stringify(content)}\n`;
  await mkdir(dirname(file), { recursive: true });
  const there = await lstat(file).catch(() => null);
  if (there && !there.isFile())
    throw fail("action_failed", `${name} is not a file of GitMamoru.`);
  if (!there || (await readFile(file, "utf8")) !== text)
    await writeTab(file, text);
  return name;
}

/**
 * Writes a tab's file. A repository can bring a link of that name, which
 * would lead to another file: it is never followed.
 */
const writeTab = (file, text) =>
  writeFile(file, text, {
    flag:
      constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_TRUNC |
      constants.O_NOFOLLOW,
  });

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

  /** The empty files of tabs that say where they are, and for how many pages. */
  const marked = new Map();
  let locating = 0;
  orca.panels.handle("locate", async () => {
    locating += 1;
    for (const { path, hostId } of await workspaces()) {
      if (hostId && hostId !== "local") continue;
      const text = `${JSON.stringify({ folder: path })}\n`;
      for (const name of await readdir(path).catch(() => [])) {
        const file = join(path, name);
        if (!name.endsWith(".gitmamoru") || marked.has(file)) continue;
        const found = await lstat(file).catch(() => null);
        if (!found?.isFile() || found.size !== 0) continue;
        marked.set(file, text);
        // First: Orca asks Git about the file again once it is written.
        if (await gitFolder(path)) await hideFiles(path).catch(() => {});
        await writeTab(file, text).catch(() => marked.delete(file));
      }
    }
    return null;
  });
  orca.panels.handle("located", async () => {
    locating -= 1;
    if (locating > 0) return null;
    locating = 0;
    // Empty again: Orca deletes such a file with its tab.
    const files = [...marked];
    marked.clear();
    for (const [file, text] of files)
      if ((await readFile(file, "utf8").catch(() => null)) === text)
        await writeTab(file, "").catch(() => {});
    return null;
  });

  orca.panels.handle("start", async ({ client, document, workspace }) => {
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
      // The page knows its workspace, unless it could not find out.
      root = (await workspaces()).find(({ path }) => path === workspace)?.path;
      root ??= (await current()).path;
      if (await gitFolder(root)) await hideFiles(root);
    }
    const [shown, running] = await Promise.all([
      root ? shownIn(root) : {},
      launch(client),
    ]);
    if (running) return root ? { workspace: root, ...shown } : shown;
    const { version, file } = program;
    return { download: { version, bytes: file.bytes } };
  });
  orca.panels.handle("download", () => program.download());

  orca.panels.handle("ping", ({ client }) => {
    const backend = backends.get(client);
    if (backend) backend.seen = Date.now();
    return null;
  });

  orca.panels.handle(
    "exchange",
    ({ client, calls }) =>
      backends.get(client)?.exchange(calls) ?? { gone: true },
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
