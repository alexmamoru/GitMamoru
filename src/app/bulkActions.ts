/**
 * Actions on several repositories of the dashboard at once (DASH-8): fetch,
 * pull, open and close. Each ends with one message for all of them.
 */
import i18n from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import {
  notifySuccess,
  notifyWarning,
  reportError,
} from "../stores/notifications";
import { useProfiles } from "../stores/profiles";
import { useRepositories } from "../stores/repositories";
import { useSettings } from "../stores/settings";
import type { PullMode } from "../stores/settingsModel";
import { useTabs } from "../stores/tabs";
import type { AppError } from "../types/generated/AppError";
import type { RepositoryRecord } from "../types/generated/RepositoryRecord";
import { attentionReasons, closeTab, openRepository } from "./repositoryActions";
import { quietTask } from "./syncActions";

/** Repositories worked on at the same time. */
const CONCURRENCY = 4;

type Outcome = "done" | { skipped: string } | { failed: string };

const reason = (error: AppError) => i18n.t(`errors.${error.code}`);

/**
 * Runs `work` for each repository. Stops when the profile changes: commands
 * started after that would run with another author, key and accounts.
 */
async function forEach(
  records: readonly RepositoryRecord[],
  work: (record: RepositoryRecord) => Promise<Outcome>,
): Promise<{ record: RepositoryRecord; outcome: Outcome }[]> {
  const profile = useProfiles.getState().active;
  const queue = [...records];
  const results: { record: RepositoryRecord; outcome: Outcome }[] = [];
  const worker = async () => {
    for (let r = queue.shift(); r !== undefined; r = queue.shift()) {
      if (useProfiles.getState().active !== profile) return;
      const outcome = await work(r).catch(
        (error: unknown): Outcome => ({ failed: reason(toAppError(error)) }),
      );
      results.push({ record: r, outcome });
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return results;
}

/** One message: what was done, and by name what was not. */
function report(
  kind: "fetch" | "pull",
  results: { record: RepositoryRecord; outcome: Outcome }[],
) {
  const done = results.filter((r) => r.outcome === "done").length;
  const rest = results.flatMap(({ record, outcome }) =>
    outcome === "done"
      ? []
      : [
          `${record.name}: ${"failed" in outcome ? outcome.failed : outcome.skipped}`,
        ],
  );
  const text = i18n.t(`dashboard.bulk.${kind}Done`, { count: done });
  if (rest.length === 0) notifySuccess(text);
  else
    notifyWarning(
      `${text} ${i18n.t("dashboard.bulk.notDone", { count: rest.length })}`,
      rest.sort().join("\n"),
    );
}

async function outcomeOf(
  path: string,
  start: () => Promise<number>,
): Promise<Outcome> {
  const task = await quietTask(path, start);
  if (task === "busy") return { skipped: i18n.t("dashboard.bulk.busy") };
  if (task.state === "succeeded") return "done";
  return task.error
    ? { failed: reason(task.error) }
    : { skipped: i18n.t("sync.cancelled") };
}

export async function fetchMany(records: readonly RepositoryRecord[]) {
  const prune = useSettings.getState().fetchPrune;
  report(
    "fetch",
    await forEach(records, ({ path }) =>
      outcomeOf(path, () => ipc.remoteFetch(path, null, prune)),
    ),
  );
}

/** Pulls the current branch of each; those without an upstream are named. */
export async function pullMany(
  records: readonly RepositoryRecord[],
  mode: PullMode,
) {
  report(
    "pull",
    await forEach(records, async ({ path }) => {
      const { head, upstream, operation } = await ipc.repoSummary(path, true);
      if (operation) return { skipped: i18n.t("dashboard.bulk.inOperation") };
      if (head.kind !== "branch")
        return { skipped: i18n.t("dashboard.bulk.noBranch") };
      if (!upstream || upstream.gone)
        return { skipped: i18n.t("dashboard.bulk.noUpstream") };
      return outcomeOf(path, () => ipc.remotePull(path, mode));
    }),
  );
}

/** Opens tabs for the repositories without leaving the dashboard. */
export async function openMany(records: readonly RepositoryRecord[]) {
  const profile = useProfiles.getState().active;
  for (const { path } of records) {
    if (useProfiles.getState().active !== profile) return;
    await openRepository(path, false);
  }
}

/** Closes their tabs, except those with unfinished work, which are named. */
export function closeMany(records: readonly RepositoryRecord[]) {
  const kept: string[] = [];
  for (const record of records) {
    const tab = useTabs.getState().tabs.find((t) => t.path === record.path);
    if (!tab) continue;
    const reasons = attentionReasons(tab.path);
    if (reasons.length > 0) kept.push(`${record.name}: ${reasons.join(", ")}`);
    else closeTab(tab.id);
  }
  if (kept.length > 0)
    notifyWarning(
      i18n.t("dashboard.bulk.keptOpen", { count: kept.length }),
      kept.join("\n"),
    );
}

/** Applies a change of the list to each repository; the first failure is reported. */
export async function changeMany(
  records: readonly RepositoryRecord[],
  change: (record: RepositoryRecord) => Promise<void>,
) {
  try {
    for (const record of records) await change(record);
  } catch (error) {
    reportError(toAppError(error), i18n.t("dashboard.groups.failed"));
    await useRepositories.getState().load();
  }
}
