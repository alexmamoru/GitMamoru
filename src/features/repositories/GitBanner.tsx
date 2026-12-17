import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { useGit } from "../../stores/git";
import { useTabs } from "../../stores/tabs";
import { isMac } from "../../utils/platform";

/** Explains why Git operations are unavailable when no usable Git was found. */
export function GitBanner() {
  const { t } = useTranslation();
  const state = useGit((store) => store.state);
  const showSettings = useTabs((store) => store.showSettings);
  if (state.status !== "error") return null;
  return (
    <div
      role="alert"
      className="flex items-center gap-3 border-b border-danger bg-surface px-4 py-2"
    >
      <p className="flex-1 text-danger">
        {t(
          `git.problem.${state.error.code === "git_unsupported" ? "unsupported" : "missing"}`,
          { context: isMac ? "macos" : undefined },
        )}
        {state.error.detail ? (
          <span className="ml-2 font-mono text-xs text-muted">
            {state.error.detail}
          </span>
        ) : null}
      </p>
      <Button className="border border-subtle" onClick={showSettings}>
        {t("git.openSettings")}
      </Button>
    </div>
  );
}
