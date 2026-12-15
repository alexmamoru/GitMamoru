import { Link } from "lucide-react";
import { useTranslation } from "react-i18next";

import { staging } from "../../app/stagingActions";
import { IconButton } from "../../components/ui/IconButton";

/** Copies the GitLab address of what is shown (a merge request, issue…). */
export function CopyLinkButton({ url }: { url: string }) {
  const { t } = useTranslation();
  return (
    <IconButton
      label={t("gitlab.copyLink")}
      onClick={() => {
        staging.copyText(url, t("gitlab.linkCopied"));
      }}
    >
      <Link size={14} />
    </IconButton>
  );
}
