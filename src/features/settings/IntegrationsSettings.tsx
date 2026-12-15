/**
 * Settings > Integrations, as in the reference: a list of integrations, then
 * the chosen one. GitLab (GitLab.com) and GitLab Self-Managed work; the
 * providers the architecture leaves room for are listed as planned (ARCH-C1).
 */
import { Cloud, GitFork, Server, Waypoints } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { PhaseBadge } from "../../components/ui/PhaseBadge";
import { useGitlab } from "../../stores/gitlab";
import { GitlabSettings, isGitlabCom } from "./GitlabSettings";

/** The GitLab mark: a simple tanuki outline. */
export function GitlabIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path
        fill="currentColor"
        d="m23.6 9.6-.03-.09L20.3 1a.85.85 0 0 0-1.62.06l-2.2 6.75H7.52L5.32 1.06A.85.85 0 0 0 3.7 1L.43 9.5l-.03.1a6.07 6.07 0 0 0 2.01 7.01l.01.01.03.02 4.99 3.74 2.47 1.87 1.5 1.14a1.01 1.01 0 0 0 1.22 0l1.5-1.14 2.47-1.87 5.02-3.76.01-.01a6.07 6.07 0 0 0 2-7z"
      />
    </svg>
  );
}

type IntegrationId = "gitlab" | "gitlabSelf";

const PLANNED: { key: string; icon: ReactNode }[] = [
  { key: "github", icon: <GitFork size={15} /> },
  { key: "githubEnterprise", icon: <Server size={15} /> },
  { key: "bitbucket", icon: <Cloud size={15} /> },
  { key: "bitbucketDataCenter", icon: <Server size={15} /> },
  { key: "gitea", icon: <Waypoints size={15} /> },
  { key: "forgejo", icon: <Waypoints size={15} /> },
  { key: "azureDevops", icon: <Cloud size={15} /> },
];

export function IntegrationsSettings() {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<IntegrationId>("gitlab");
  const accounts = useGitlab((state) => state.accounts);
  const count = (self: boolean) =>
    accounts.filter((a) => isGitlabCom(a) !== self).length;
  const item = (id: IntegrationId, label: string, self: boolean) => (
    <button
      key={id}
      type="button"
      aria-current={chosen === id}
      className={`flex h-9 w-full items-center gap-2.5 px-3 text-left ${chosen === id ? "bg-selection text-fg" : "text-fg hover:bg-raised"}`}
      onClick={() => {
        setChosen(id);
      }}
    >
      <GitlabIcon />
      <span className="flex-1 truncate">{label}</span>
      {count(self) > 0 ? (
        <span className="text-xs text-success">{count(self)}</span>
      ) : null}
    </button>
  );
  return (
    <div className="flex h-full">
      <nav
        aria-label={t("integrations.list")}
        className="w-64 shrink-0 overflow-y-auto border-r border-subtle bg-surface py-2"
      >
        {item("gitlab", t("integrations.gitlab"), false)}
        {item("gitlabSelf", t("integrations.gitlabSelf"), true)}
        <p className="mt-3 px-3 pb-1 text-[11px] uppercase tracking-wide text-muted">
          {t("integrations.later")}
        </p>
        {PLANNED.map(({ key, icon }) => (
          <div
            key={key}
            className="flex h-9 items-center gap-2.5 px-3 text-muted"
            aria-disabled
          >
            {icon}
            <span className="flex-1 truncate">
              {t(`integrations.planned.${key}`)}
            </span>
            <PhaseBadge phase={11} />
          </div>
        ))}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="max-w-4xl p-6">
          <GitlabSettings
          key={chosen}
          selfManaged={chosen === "gitlabSelf"}
          />
        </div>
      </div>
    </div>
  );
}
