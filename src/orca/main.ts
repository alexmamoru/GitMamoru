import "./clipboard";
import "./DownloadScreen";
import "./FolderButton";
import "../main";

import { hidePanels } from "./panels";

// Without it the tab only has less room.
void hidePanels().catch(() => undefined);
