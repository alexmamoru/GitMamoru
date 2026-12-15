/** The tasks named in a text, as links that open them in their tracker. */
import { ExternalLink } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { ipc } from "../../services/ipc";
import { useSettings } from "../../stores/settings";
import { type TaskLink, taskLinks } from "../../utils/trackers";

export function TaskLinks({ texts }: { texts: (string | null | undefined)[] }) {
  const { t } = useTranslation();
  const trackers = useSettings((state) => state.taskTrackers);
  const key = texts.join("\n");
  const links = useMemo(() => {
    const seen = new Set<string>();
    const found: TaskLink[] = [];
    for (const text of key.split("\n"))
      for (const link of taskLinks(text, trackers))
        if (!seen.has(link.url)) {
          seen.add(link.url);
          found.push(link);
        }
    return found;
  }, [key, trackers]);
  if (links.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-wrap gap-1.5">
      {links.map((link) => (
        <button
          key={link.url}
          type="button"
          aria-label={t("trackers.open", {
            id: link.id,
            tracker: link.tracker,
          })}
          className="inline-flex shrink-0 items-center gap-1 rounded border border-subtle px-1.5 py-0.5 text-xs leading-4 text-accent hover:bg-raised"
          onClick={() => {
            void ipc.openUrl(link.url);
          }}
        >
          <ExternalLink size={11} />
          {link.tracker} #{link.id}
        </button>
      ))}
    </div>
  );
}
