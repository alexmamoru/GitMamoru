import { stashActions } from "../../app/stashActions";
import type { MenuItem } from "../../components/ui/ContextMenu";
import i18n from "../../i18n";
import { useStashDialogs } from "../../stores/stashDialogs";
import type { StashEntry } from "../../types/generated/StashEntry";

/** The menu of a stash, in the refs panel and in the graph. */
export function stashMenuItems(path: string, entry: StashEntry): MenuItem[] {
  return [
    {
      label: i18n.t("stash.menu.apply"),
      onSelect: () => void stashActions.apply(path, entry),
    },
    {
      label: i18n.t("stash.menu.pop"),
      onSelect: () => void stashActions.pop(path, entry),
    },
    {
      label: i18n.t("stash.menu.drop"),
      danger: true,
      separatorBefore: true,
      onSelect: () => {
        useStashDialogs.getState().open(path, { kind: "drop", entry });
      },
    },
  ];
}
