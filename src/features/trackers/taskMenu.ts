/**
 * Menu items that open the tasks named in a commit title or branch name in
 * their tracker: "Open task #123456 in Jira".
 */
import type { MenuItem } from "../../components/ui/ContextMenu";
import i18n from "../../i18n";
import { ipc } from "../../services/ipc";
import { useSettings } from "../../stores/settings";
import { type TaskLink, taskLinks } from "../../utils/trackers";

export function taskLinksOf(
  ...texts: (string | null | undefined)[]
): TaskLink[] {
  const trackers = useSettings.getState().taskTrackers;
  if (trackers.length === 0) return [];
  const seen = new Set<string>();
  const links: TaskLink[] = [];
  for (const text of texts) {
    for (const link of taskLinks(text ?? "", trackers)) {
      if (seen.has(link.url)) continue;
      seen.add(link.url);
      links.push(link);
    }
  }
  return links;
}

export function taskMenuItems(
  ...texts: (string | null | undefined)[]
): MenuItem[] {
  return taskLinksOf(...texts).map((link, index) => ({
    label: i18n.t("trackers.open", { id: link.id, tracker: link.tracker }),
    separatorBefore: index === 0,
    onSelect: () => void ipc.openUrl(link.url),
  }));
}
