/**
 * Links to task trackers: the task ids found in a text (a commit title, a
 * branch name) by each tracker's regular expression, and the link made from
 * its template.
 */
import type { TaskTracker } from "../stores/settingsModel";

export interface TaskLink {
  tracker: string;
  id: string;
  url: string;
}

/** Most ids taken from one text, against runaway patterns. */
const MAX_LINKS = 10;

/** The regular expression of a tracker, or `null` when it is not valid. */
export function trackerPattern(pattern: string): RegExp | null {
  if (!pattern.trim()) return null;
  try {
    return new RegExp(pattern, "g");
  } catch {
    return null;
  }
}

/** Whether a link template makes a web address. */
export function validTemplate(url: string): boolean {
  return /^https?:\/\/\S+$/i.test(url.trim()) && url.includes("{id}");
}

/** The task links of `text`, in order, each id once per tracker. */
export function taskLinks(
  text: string,
  trackers: readonly TaskTracker[],
): TaskLink[] {
  const links: TaskLink[] = [];
  for (const tracker of trackers) {
    const pattern = trackerPattern(tracker.pattern);
    if (!pattern || !validTemplate(tracker.url)) continue;
    const seen = new Set<string>();
    for (const match of text.matchAll(pattern)) {
      if (match[0] === "") break;
      const id = (match[1] ?? match[0]).trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      links.push({
        tracker: tracker.name.trim() || "tracker",
        id,
        url: tracker.url.trim().replaceAll("{id}", encodeURIComponent(id)),
      });
      if (links.length >= MAX_LINKS) return links;
    }
  }
  return links;
}
