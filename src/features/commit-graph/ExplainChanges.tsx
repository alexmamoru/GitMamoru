/** "Explain changes" with the user's own agent (AIW-4). */
import { Loader2, Sparkles } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { agentWrite, reportWritingError } from "../../app/agentWriting";
import { staging } from "../../app/stagingActions";
import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";

export function ExplainChanges({ path, oid }: { path: string; oid: string }) {
  const { t } = useTranslation();
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState<string | null>(null);
  return (
    <>
      <Button
        className="self-start border border-accent/60 text-accent"
        disabled={writing}
        title={t("writing.explainHint")}
        onClick={() => {
          setWriting(true);
          agentWrite(path, { kind: "explain", oid })
            .then(
              (written) => {
                setText(written.body);
              },
              reportWritingError,
            )
            .finally(() => {
              setWriting(false);
            });
        }}
      >
        {writing ? (
          <Loader2 size={13} className="animate-spin" />
        ) : (
          <Sparkles size={13} />
        )}
        {writing ? t("writing.explaining") : t("writing.explainButton")}
      </Button>
      <Dialog
        open={text !== null}
        wide
        title={t("writing.explainTitle")}
        onClose={() => {
          setText(null);
        }}
        onSubmit={() => {
          setText(null);
        }}
        footer={
          <>
            <Button
              onClick={() => {
                if (text) staging.copyText(text, t("writing.copied"));
              }}
            >
              {t("writing.copy")}
            </Button>
            <Button type="submit" variant="primary">
              {t("writing.close")}
            </Button>
          </>
        }
      >
        <div className="max-h-[60vh] select-text overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed">
          {text}
        </div>
      </Dialog>
    </>
  );
}
