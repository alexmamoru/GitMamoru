/** Finds the repositories of a workspace. */
import { appendFile, mkdir, readFile, readdir, stat } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

const DEPTH = 3;
const MAX_FOLDERS = 5000;
const MAX_REPOSITORIES = 300;
const SKIPPED = new Set(["node_modules", "vendor", "target", "dist", "build"]);

/** Where Git keeps its files for `root`; `own` when that is `root/.git` itself. */
export async function gitFolder(root) {
  const dot = join(root, ".git");
  const found = await stat(dot).catch(() => null);
  if (!found) return null;
  if (found.isDirectory()) return { path: dot, common: dot, own: true };
  const line = (await readFile(dot, "utf8")).replace(/^gitdir:\s*/, "");
  const path = resolve(root, line.trim());
  const common = await readFile(join(path, "commondir"), "utf8").then(
    (text) => resolve(path, text.trim()),
    () => path,
  );
  return { path, common, own: false };
}

/** Keeps the plugin's files in `root` out of what Git lists as new. */
export async function hideFiles(root) {
  const { common } = await gitFolder(root);
  const exclude = join(common, "info", "exclude");
  const listed = await readFile(exclude, "utf8").catch(() => "");
  if (listed.split("\n").includes("/*.gitmamoru")) return;
  await mkdir(dirname(exclude), { recursive: true });
  const gap = listed && !listed.endsWith("\n") ? "\n" : "";
  await appendFile(exclude, `${gap}/*.gitmamoru\n`);
}

/** When something was last done there: Git notes each move of HEAD. Seconds. */
async function activity(root) {
  const git = await gitFolder(root).catch(() => null);
  for (const name of ["logs/HEAD", "HEAD"]) {
    const found = git && (await stat(join(git.path, name)).catch(() => null));
    if (found) return Math.floor(found.mtimeMs / 1000);
  }
  return 0;
}

/**
 * The repositories below `root`, the most recently used first. Does not look
 * inside them, in hidden folders, or in those of packages and builds.
 */
export async function repositoriesIn(root) {
  const found = [];
  let level = [""];
  let visited = 0;
  for (let depth = 0; depth < DEPTH && level.length; depth += 1) {
    const next = [];
    for (let at = 0; at < level.length; at += 32) {
      if (visited > MAX_FOLDERS || found.length >= MAX_REPOSITORIES) break;
      const batch = level.slice(at, at + 32);
      visited += batch.length;
      await Promise.all(
        batch.map(async (parent) => {
          const entries = await readdir(join(root, parent), {
            withFileTypes: true,
          }).catch(() => []);
          for (const entry of entries) {
            const { name } = entry;
            if (
              !entry.isDirectory() ||
              name.startsWith(".") ||
              SKIPPED.has(name)
            )
              continue;
            const rel = join(parent, name);
            if (await stat(join(root, rel, ".git")).catch(() => null))
              found.push(rel);
            else next.push(rel);
          }
        }),
      );
    }
    level = next;
  }
  const repositories = await Promise.all(
    found.slice(0, MAX_REPOSITORIES).map(async (rel) => ({
      path: join(root, rel),
      // Shown in the list, and compared with forward slashes.
      rel: rel.split(sep).join("/"),
      activity: await activity(join(root, rel)),
    })),
  );
  return repositories.sort(
    (a, b) => b.activity - a.activity || a.rel.localeCompare(b.rel),
  );
}
