import { KeyRound } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { ipc, toAppError } from "../../services/ipc";
import { useAskpass } from "../../stores/askpass";
import { reportError } from "../../stores/notifications";
import type { AskpassRequest } from "../../types/generated/AskpassRequest";

function Prompt({ request }: { request: AskpassRequest }) {
  const { t } = useTranslation();
  const remove = useAskpass((state) => state.remove);
  const [answer, setAnswer] = useState("");
  const reply = (value: string | null) => {
    remove(request.id);
    setAnswer("");
    ipc.askpassAnswer(request.id, value).catch((error: unknown) => {
      reportError(toAppError(error));
    });
  };
  // Git and SSH end prompts with ": "; host-key questions span several lines.
  const prompt = request.prompt.trim();
  return (
    <Dialog
      open
      title={t("askpass.title")}
      onClose={() => {
        reply(null);
      }}
      onSubmit={() => {
        reply(answer);
      }}
      footer={
        <>
          <Button
            onClick={() => {
              reply(null);
            }}
          >
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary">
            {t("askpass.submit")}
          </Button>
        </>
      }
    >
      <div className="flex gap-3">
        <KeyRound size={18} className="mt-0.5 shrink-0 text-accent" />
        <p className="min-w-0 select-text whitespace-pre-wrap break-words font-mono text-xs">
          {prompt}
        </p>
      </div>
      <input
        type={request.secret ? "password" : "text"}
        aria-label={prompt}
        className="h-8 rounded border border-subtle bg-raised px-2 text-fg outline-none focus:border-accent"
        autoComplete="off"
        spellCheck={false}
        autoFocus
        value={answer}
        onChange={(event) => {
          setAnswer(event.target.value);
        }}
      />
      <p className="text-xs text-muted">{t("askpass.hint")}</p>
    </Dialog>
  );
}

/** Asks the user what Git or SSH needs: username, password, passphrase, host key (REMOTE-8). */
export function AskpassDialog() {
  const request = useAskpass((state) => state.queue[0]);
  return request ? <Prompt key={request.id} request={request} /> : null;
}
