import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
    handlers = new Map();
    activate({
      host: {
        call: async (name) =>
          name === "settings.get" ? { settings } : { workspaces: [] },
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
});
