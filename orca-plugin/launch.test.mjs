import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import activate, { deactivate } from "./worker.mjs";

/** Which program a tab gets; Orca and the programs are stand-ins. */
describe.runIf(process.platform === "linux")("the program of a tab", () => {
  const READY = `#!/bin/sh\necho '{"ready":"9.9.9"}'\nexec /bin/cat >/dev/null\n`;
  const path = process.env.PATH;
  let bin;
  let settings;
  let workspaces;
  let handlers;
  const start = () => handlers.get("start")({ client: "a", document: "{}" });
  const script = (name, text) => {
    writeFileSync(join(bin, name), text);
    chmodSync(join(bin, name), 0o755);
  };
  beforeEach(() => {
    bin = mkdtempSync(join(tmpdir(), "gitmamoru-launch-"));
    // An application installed on this computer must not count.
    process.env.PATH = bin;
    settings = {};
    workspaces = [];
    handlers = new Map();
    activate({
      host: {
        call: async (name) =>
          ({
            "settings.get": { settings },
            "workspace.list": { workspaces },
            "workspace.readContext": { workspaceId: "front" },
          })[name],
      },
      commands: { register: () => undefined },
      panels: {
        handle: (name, handler) => handlers.set(name, handler),
        post: () => undefined,
      },
      log: () => undefined,
    });
  });
  afterEach(() => {
    deactivate();
    process.env.PATH = path;
    rmSync(bin, { recursive: true });
  });

  it("is the installed application", async () => {
    script("gitmamoru", READY);
    expect(await start()).toEqual({});
  });

  it("opens an empty tab in its own workspace, else in the one in front", async () => {
    script("gitmamoru", READY);
    workspaces = ["front", "own"].map((id) => ({ id, path: join(bin, id) }));
    const opened = async (workspace) =>
      (await handlers.get("start")({ client: "a", document: "", workspace }))
        .workspace;
    expect(await opened(undefined)).toBe(join(bin, "front"));
    expect(await opened(join(bin, "own"))).toBe(join(bin, "own"));
    expect(await opened("/removed")).toBe(join(bin, "front"));
  });

  it("is told where its tab is by the tab's own empty file", async () => {
    workspaces = ["one", "two"].map((id) => ({ id, path: join(bin, id) }));
    const file = (id) => join(bin, id, "untitled.gitmamoru");
    for (const { id, path } of workspaces) {
      mkdirSync(path);
      writeFileSync(file(id), "");
    }
    writeFileSync(join(bin, "one", "named.gitmamoru"), "{}");
    const read = (id) => readFileSync(file(id), "utf8");
    // Two pages look at the same time; the files wait for both.
    await handlers.get("locate")({});
    await handlers.get("locate")({});
    await handlers.get("located")({});
    for (const { id, path } of workspaces)
      expect(JSON.parse(read(id))).toEqual({ folder: path });
    await handlers.get("located")({});
    expect([read("one"), read("two")]).toEqual(["", ""]);
    expect(readFileSync(join(bin, "one", "named.gitmamoru"), "utf8")).toBe(
      "{}",
    );
  });

  it("keeps the empty file of a tab out of what Git lists as new", async () => {
    const path = join(bin, "one");
    workspaces = [{ id: "front", path }];
    mkdirSync(join(path, ".git"), { recursive: true });
    writeFileSync(join(path, "untitled.gitmamoru"), "");
    await handlers.get("locate")({});
    await handlers.get("located")({});
    expect(readFileSync(join(path, ".git", "info", "exclude"), "utf8")).toBe(
      "/*.gitmamoru\n",
    );
  });

  it("does not write through a link of the repository", async () => {
    const outside = join(bin, "outside");
    const path = join(bin, "linked");
    workspaces = [{ id: "front", path }];
    // A linked worktree, where the tab's file lies among those of the repository.
    mkdirSync(path);
    mkdirSync(join(bin, "main", ".git", "worktrees", "linked"), {
      recursive: true,
    });
    writeFileSync(
      join(path, ".git"),
      `gitdir: ${join(bin, "main", ".git", "worktrees", "linked")}\n`,
    );
    writeFileSync(outside, "");
    symlinkSync(outside, join(path, "Git.gitmamoru"));
    await handlers.get("locate")({});
    expect(readFileSync(outside, "utf8")).toBe("");
    await handlers.get("located")({});
    writeFileSync(outside, "mine");
    await expect(handlers.get("open")({})).rejects.toThrow(
      "Git.gitmamoru is not a file",
    );
    expect(readFileSync(outside, "utf8")).toBe("mine");
  });

  it("is offered for download when there is none", async () => {
    const { download } = await start();
    expect(download.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(download.bytes).toBeGreaterThan(1_000_000);
  });

  it("is not replaced by a download when the user chose it or it is old", async () => {
    settings = { executable: join(bin, "nowhere") };
    await expect(start()).rejects.toThrow("was not found");
    settings = { executable: "gitmamoru" };
    script("gitmamoru", "#!/bin/sh\nexit 1\n");
    await expect(start()).rejects.toThrow("Update it");
  });

  describe("once it runs", () => {
    /** Answers each command with its arguments; "slow" ones a little later. */
    const ECHO = `#!${process.execPath}
      console.log('{"ready":"9.9.9"}');
      require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
        const { id, cmd, args } = JSON.parse(line);
        if (cmd === "end") process.exit(0);
        const answer = cmd === "fail" ? { id, err: args } : { id, ok: args };
        setTimeout(() => console.log(JSON.stringify(answer)), cmd === "slow" ? 150 : 0);
      });`;
    const exchange = (...calls) =>
      handlers.get("exchange")({ client: "a", calls });
    const call = (id, cmd, text, part = 0, parts = 1) => ({
      call: id,
      cmd,
      part,
      parts,
      text,
    });
    beforeEach(async () => {
      script("gitmamoru", ECHO);
      await start();
    });

    it("answers what was asked together in one go", async () => {
      const { answers } = await exchange(
        call(1, "echo", "1"),
        call(2, "fail", "2"),
      );
      expect(answers.map(({ call: id, ok, text }) => [id, ok, text])).toEqual([
        [1, true, "1"],
        [2, false, "2"],
      ]);
    });

    it("lets a later request bring the answers of an earlier one", async () => {
      const first = exchange(call(1, "slow", "1"));
      const second = exchange(call(2, "slow", "2"));
      expect(await first).toEqual({ answers: [] });
      const { answers } = await second;
      expect(answers.map(({ call: id }) => id)).toEqual([1, 2]);
    });

    it("takes and gives long texts in parts, whatever their order", async () => {
      const text = JSON.stringify("x".repeat(200_000));
      expect(await exchange(call(1, "echo", text.slice(9), 1, 2))).toEqual({
        answers: [],
      });
      const pieces = [
        ...(await exchange(call(1, "echo", text.slice(0, 9), 0, 2))).answers,
        ...(await exchange()).answers,
      ];
      expect(pieces.map(({ from, length }) => [from, length])).toEqual([
        [0, text.length],
        [160_000, text.length],
      ]);
      expect(pieces.map((piece) => piece.text).join("")).toBe(text);
    });

    it("says so when it has ended", async () => {
      expect(await exchange(call(1, "end", "1"))).toEqual({ gone: true });
      expect(await exchange(call(2, "echo", "1"))).toEqual({ gone: true });
    });
  });
});
