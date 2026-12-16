/**
 * Git's commit-graph cache for long histories (PERF-11): without it Git walks
 * the whole history before showing the first commits. When the first page of
 * a graph comes slowly and the cache is missing, it is written in the
 * background (Settings > Commit graph), once per repository and session.
 */
import i18n from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import { notifyInfo, notifySuccess, reportError } from "../stores/notifications";
import { useSettings } from "../stores/settings";

/** A first page slower than this suggests the cache is missing. */
export const SLOW_FIRST_PAGE_MS = 1500;

const tried = new Set<string>();

export async function ensureCommitGraph(path: string, firstPageMs: number) {
  if (firstPageMs < SLOW_FIRST_PAGE_MS || tried.has(path)) return;
  if (!useSettings.getState().graphCommitGraph) return;
  tried.add(path);
  try {
    if (await ipc.graphHasCommitGraph(path)) return;
    notifyInfo(i18n.t("graph.commitGraph.building"));
    await ipc.graphWriteCommitGraph(path);
    notifySuccess(i18n.t("graph.commitGraph.built"));
  } catch (error) {
    reportError(toAppError(error), i18n.t("graph.commitGraph.failed"));
  }
}
