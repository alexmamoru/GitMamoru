import { useSettings } from "../../stores/settings";
import { fileIconName, fileIconUrl } from "./fileIcons";

/** Icon of a file's kind, before its name in file lists; can be turned off. */
export function FileIcon({ path }: { path: string }) {
  const onLight = useSettings((state) => state.theme === "light");
  const shown = useSettings((state) => state.fileIcons);
  if (!shown) return null;
  return (
    <img
      src={fileIconUrl(fileIconName(path, onLight))}
      alt=""
      draggable={false}
      className="size-4 shrink-0"
    />
  );
}
