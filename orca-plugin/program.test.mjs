import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Program } from "./program.mjs";

describe("the downloaded program", () => {
  const data = gzipSync("#!/bin/sh\necho it runs\n");
  const sha256 = createHash("sha256").update(data).digest("hex");
  let into;
  let server;
  let answer;
  let program;
  const file = (more) => ({
    version: "1.2.3",
    "linux-x64": {
      url: `http://127.0.0.1:${server.address().port}/it.gz`,
      bytes: data.length,
      sha256,
      ...more,
    },
  });
  const ended = async () => {
    for (;;) {
      const now = program.download();
      if (now.state !== "running") return now;
      await new Promise((ok) => setTimeout(ok, 5));
    }
  };
  beforeEach(async () => {
    into = join(mkdtempSync(join(tmpdir(), "gitmamoru-program-")), "new");
    answer = (response) => response.end(data);
    server = createServer((_, response) => answer(response));
    await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
    program = new Program(file(), "linux-x64", into);
  });
  afterEach(() => {
    server.close();
    rmSync(join(into, ".."), { recursive: true });
  });

  it("is checked, runnable and replaces that of an earlier version", async () => {
    mkdirSync(into);
    writeFileSync(join(into, "gitmamoru-bridge-1.2.2"), "");
    writeFileSync(join(into, "notes"), "");
    expect(program.downloaded).toBe(false);
    expect(program.download()).toEqual({ state: "running", received: 0 });
    expect(await ended()).toEqual({ state: "done" });
    expect(program.downloaded).toBe(true);
    expect(readFileSync(program.path, "utf8")).toContain("it runs");
    expect(statSync(program.path).mode & 0o777 & ~0o022).toBe(0o755);
    expect(readdirSync(into).sort()).toEqual([
      "gitmamoru-bridge-1.2.3",
      "notes",
    ]);
  });

  it("is not kept when it is another file, and can be asked for again", async () => {
    answer = (response) => response.end(gzipSync("something else"));
    const failed = await ended();
    expect(failed.state).toBe("failed");
    expect(failed.message).toContain("checksum");
    expect(existsSync(program.path)).toBe(false);
    answer = (response) => response.writeHead(404).end();
    expect((await ended()).message).toContain("404");
    answer = (response) => response.end(data);
    expect(await ended()).toEqual({ state: "done" });
  });

  it("is not there for every system", () => {
    const other = new Program(file(), "win32-x64", into);
    expect([other.exists, other.downloaded]).toEqual([false, false]);
    expect(program.exists).toBe(true);
  });
});
