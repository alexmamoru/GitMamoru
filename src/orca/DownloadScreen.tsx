/** The first start on a computer without GitMamoru: offers its program. */
import { useState } from "react";
import { createRoot } from "react-dom/client";

import { Button } from "../components/ui/Button";
import i18n, { isAvailableLanguage } from "../i18n";
import { ask, type Download, onDownload } from "./host";

const POLL_MS = 300;
const RELEASES = "https://github.com/alexmamoru/GitMamoru/releases";

/** What the worker says of the download (orca-plugin/program.mjs). */
type Progress =
  | { state: "running"; received: number }
  | { state: "done" }
  | { state: "failed"; message: string };

// The settings of the application cannot be read yet, so the system's language.
const language = navigator.language.split("-")[0] ?? "en";
const lng = isAvailableLanguage(language) ? language : "en";
const t = i18n.getFixedT(lng);

const megabytes = (bytes: number) =>
  new Intl.NumberFormat(lng, {
    style: "unit",
    unit: "megabyte",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(bytes / 1_000_000);

function DownloadScreen({
  download,
  done,
}: {
  download: Download;
  done: () => void;
}) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const size = megabytes(download.bytes);

  const start = async () => {
    setProgress({ state: "running", received: 0 });
    try {
      for (;;) {
        const now = (await ask("download", {})) as Progress;
        setProgress(now);
        if (now.state === "done") done();
        if (now.state !== "running") return;
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      }
    } catch (error) {
      const message = (error as { message?: string }).message ?? String(error);
      setProgress({ state: "failed", message });
    }
  };

  const received = progress?.state === "running" ? progress.received : 0;
  const isWhole = progress?.state === "done" || received >= download.bytes;
  return (
    <main
      lang={lng}
      className="bg-canvas text-fg fixed inset-0 z-50 flex justify-center overflow-auto px-6 pt-[18vh] pb-6"
    >
      <div className="flex w-full max-w-md flex-col items-start gap-4">
        <h1 className="text-base font-semibold">{t("orca.setup.title")}</h1>
        <p className="text-muted text-sm leading-relaxed">
          {t("orca.setup.intro")}
        </p>
        {progress && progress.state !== "failed" ? (
          <div className="flex w-full flex-col gap-2">
            <progress
              aria-labelledby="setup-progress"
              className="bg-subtle [&::-webkit-progress-value]:bg-accent h-1.5 w-full appearance-none overflow-clip rounded-full border-0 [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:transition-[inline-size] [&::-webkit-progress-value]:duration-300"
              max={download.bytes}
              value={isWhole ? download.bytes : received}
            />
            <p id="setup-progress" className="text-muted text-xs tabular-nums">
              {isWhole
                ? t("orca.setup.starting")
                : t("orca.setup.progress", {
                    received: megabytes(received),
                    size,
                  })}
            </p>
          </div>
        ) : (
          <Button variant="primary" onClick={() => void start()}>
            {progress
              ? t("orca.setup.again")
              : t("orca.setup.button", { size })}
          </Button>
        )}
        <div role="alert" className="text-danger text-sm empty:hidden">
          {progress?.state === "failed" &&
            t("orca.setup.failed", { message: progress.message })}
        </div>
        <button
          type="button"
          className="text-muted hover:text-fg text-xs underline"
          onClick={() => void window.orca.shell?.openExternal(RELEASES)}
        >
          {t("orca.setup.manual")}
        </button>
      </div>
    </main>
  );
}

// Over the interface, which waits for the program: it has nothing to show yet.
onDownload(
  (download) =>
    new Promise((resolve) => {
      const place = document.createElement("div");
      document.body.append(place);
      const root = createRoot(place);
      const done = () => {
        root.unmount();
        place.remove();
        resolve();
      };
      root.render(<DownloadScreen download={download} done={done} />);
    }),
);
