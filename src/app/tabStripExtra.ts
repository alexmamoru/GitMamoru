import type { ReactNode } from "react";

/** What another build of the interface adds after the "+" of the tabs (src/orca). */
export const tabStripExtra: { render: (() => ReactNode) | null } = {
  render: null,
};
