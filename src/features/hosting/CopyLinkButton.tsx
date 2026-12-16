import { Link } from "lucide-react";
import { useTranslation } from "react-i18next";

import { staging } from "../../app/stagingActions";
import { Button } from "../../components/ui/Button";

/** Copies the GitLab address of what is shown (a merge request, issue…). */
export function CopyLinkButton({ url }: { url: string }) {
  const { t } = useTranslation();
  return (
    <Button
      onClick={() => {
        staging.copyText(url, t("accounts.linkCopied"));
      }}
    >
      <Link size={13} />
      {t("accounts.copyLink")}
    </Button>
  );
}
