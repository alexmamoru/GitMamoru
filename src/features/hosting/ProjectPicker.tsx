/**
 * Choosing a GitLab project to clone (GL-PROJ-1..4, 6, 7): the user's
 * projects with search, or groups and subgroups to browse; the chosen
 * project's details, branches and members.
 */
import { openLink } from "../../app/openLink";
import {
  ChevronRight,
  ExternalLink,
  Folder,
  Globe,
  Loader2,
  Lock,
  Shield,
  Star,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { ipc, toAppError } from "../../services/ipc";
import { useHosting } from "../../stores/hosting";
import type { AppError } from "../../types/generated/AppError";
import type { Group } from "../../types/generated/Group";
import type { Project } from "../../types/generated/Project";
import type { ProjectDetails } from "../../types/generated/ProjectDetails";
import { providerName } from "./providers";
import { HostingAvatar } from "./HostingAvatar";
import { errorText } from "../../i18n/errorText";

export interface PickedProject {
  account: number;
  details: ProjectDetails;
}

const SEARCH_DELAY_MS = 350;

function VisibilityIcon({ visibility }: { visibility: string | null }) {
  const { t } = useTranslation();
  const label = t(`projects.visibility.${visibility ?? "private"}`, {
    defaultValue: visibility ?? "",
  });
  const Icon =
    visibility === "public" ? Globe : visibility === "internal" ? Shield : Lock;
  return (
    <Icon size={12} className="shrink-0 text-muted" aria-label={label} />
  );
}

export function ProjectPicker({
  onPick,
}: {
  onPick: (picked: PickedProject | null) => void;
}) {
  const { t } = useTranslation();
  const accounts = useHosting((state) => state.accounts);
  const load = useHosting((state) => state.load);
  const [account, setAccount] = useState<number | null>(null);
  const [mode, setMode] = useState<"mine" | "groups">("mine");
  const [search, setSearch] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [path, setPath] = useState<Group[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [details, setDetails] = useState<ProjectDetails | null>(null);
  const current = account ?? accounts[0]?.id ?? null;
  const currentAccount = accounts.find((entry) => entry.id === current);

  useEffect(() => {
    void load();
  }, [load]);

  // The list for the current account, mode, search or group.
  const group = path.at(-1) ?? null;
  useEffect(() => {
    if (current === null) return;
    let live = true;
    const timer = setTimeout(
      () => {
        setBusy(true);
        setError(null);
        const loading =
          mode === "mine"
            ? ipc.hostingProjects(current, search, 1).then((page) => {
                if (!live) return;
                setProjects(page.items);
                setGroups([]);
                setNext(page.next);
              })
            : Promise.all([
                ipc.hostingGroups(current, group?.id ?? null, 1),
                group
                  ? ipc.hostingGroupProjects(current, group.id, 1)
                  : Promise.resolve(null),
              ]).then(([found, inGroup]) => {
                if (!live) return;
                setGroups(found.items);
                setProjects(inGroup?.items ?? []);
                setNext(inGroup?.next ?? null);
              });
        loading
          .catch((thrown: unknown) => {
            if (live) setError(toAppError(thrown));
          })
          .finally(() => {
            if (live) setBusy(false);
          });
      },
      mode === "mine" ? SEARCH_DELAY_MS : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [current, mode, search, group]);

  const more = () => {
    if (current === null || next === null) return;
    const loading =
      mode === "mine"
        ? ipc.hostingProjects(current, search, next)
        : group
          ? ipc.hostingGroupProjects(current, group.id, next)
          : null;
    void loading?.then((page) => {
      setProjects((list) => [...list, ...page.items]);
      setNext(page.next);
    });
  };

  const choose = (project: Project) => {
    if (current === null) return;
    setChosen(project.id);
    setDetails(null);
    onPick(null);
    ipc.hostingProject(current, project.id).then(
      (loaded) => {
        setDetails(loaded);
        onPick({ account: current, details: loaded });
      },
      (thrown: unknown) => {
        setError(toAppError(thrown));
      },
    );
  };

  if (accounts.length === 0)
    return <p className="text-muted">{t("projects.noAccount")}</p>;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        {accounts.length > 1 ? (
          <select
            aria-label={t("projects.account")}
            className="h-8 rounded border border-subtle bg-raised px-2 text-xs text-fg outline-none focus:border-accent"
            value={current ?? ""}
            onChange={(event) => {
              setAccount(Number(event.target.value));
              setPath([]);
            }}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.username} · {a.instanceUrl.replace(/^https?:\/\//, "")}
              </option>
            ))}
          </select>
        ) : null}
        <span className="flex overflow-hidden rounded border border-subtle text-xs">
          {(["mine", "groups"] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={`h-8 px-3 ${mode === m ? "bg-raised text-fg" : "text-muted hover:text-fg"}`}
              onClick={() => {
                setMode(m);
                setPath([]);
              }}
            >
              {t(`projects.mode.${m}`, { context: currentAccount?.provider })}
            </button>
          ))}
        </span>
        {mode === "mine" ? (
          <input
            type="search"
            aria-label={t("projects.search")}
            placeholder={t("projects.search")}
            className="h-8 min-w-0 flex-1 rounded border border-subtle bg-raised px-2 text-xs text-fg outline-none placeholder:text-muted focus:border-accent"
            value={search}
            autoFocus
            onChange={(event) => {
              setSearch(event.target.value);
            }}
          />
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-1 text-xs text-muted">
            <button
              type="button"
              className="hover:text-fg"
              onClick={() => {
                setPath([]);
              }}
            >
              {t("projects.allGroups", { context: currentAccount?.provider })}
            </button>
            {path.map((g, index) => (
              <span key={g.id} className="flex min-w-0 items-center gap-1">
                <ChevronRight size={12} />
                <button
                  type="button"
                  className="truncate hover:text-fg"
                  onClick={() => {
                    setPath(path.slice(0, index + 1));
                  }}
                >
                  {g.name}
                </button>
              </span>
            ))}
          </span>
        )}
        {busy ? <Loader2 size={14} className="animate-spin text-muted" /> : null}
      </div>
      {error ? (
        <p role="alert" className="select-text text-xs text-danger">
          {errorText(error)}
        </p>
      ) : null}
      <div className="grid h-72 grid-cols-[1fr_16rem] gap-2">
        <ul className="overflow-y-auto rounded border border-subtle">
          {groups.map((g) => (
            <li key={`g${g.id}`}>
              <button
                type="button"
                className="flex h-10 w-full items-center gap-2 px-2 text-left text-xs hover:bg-raised"
                onClick={() => {
                  setPath([...path, g]);
                }}
              >
                {current !== null ? (
                  <HostingAvatar
                    account={current}
                    url={g.avatarUrl}
                    seed={g.fullPath}
                    size={22}
                  />
                ) : null}
                <Folder size={12} className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate font-medium">
                  {g.name}
                </span>
                <ChevronRight size={13} className="text-muted" />
              </button>
            </li>
          ))}
          {projects.map((project) => (
            <li key={project.id}>
              <button
                type="button"
                aria-pressed={chosen === project.id}
                className={`flex h-10 w-full items-center gap-2 px-2 text-left text-xs ${chosen === project.id ? "bg-selection" : "hover:bg-raised"}`}
                onClick={() => {
                  choose(project);
                }}
              >
                {current !== null ? (
                  <HostingAvatar
                    account={current}
                    url={project.avatarUrl}
                    seed={project.pathWithNamespace}
                    size={22}
                  />
                ) : null}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{project.name}</span>
                  <span className="truncate text-muted">
                    {project.namespace.fullPath}
                  </span>
                </span>
                <VisibilityIcon visibility={project.visibility} />
              </button>
            </li>
          ))}
          {!busy && projects.length === 0 && groups.length === 0 ? (
            <li className="p-3 text-xs text-muted">{t("projects.none")}</li>
          ) : null}
          {next !== null ? (
            <li>
              <button
                type="button"
                className="h-8 w-full text-xs text-accent hover:underline"
                onClick={more}
              >
                {t("projects.more")}
              </button>
            </li>
          ) : null}
        </ul>
        <aside className="overflow-y-auto rounded border border-subtle p-2 text-xs">
          {details && current !== null ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <HostingAvatar
                  account={current}
                  url={details.project.avatarUrl}
                  seed={details.project.pathWithNamespace}
                  size={32}
                />
                <span className="min-w-0 font-medium">
                  {details.project.nameWithNamespace}
                </span>
              </div>
              {details.project.description ? (
                <p className="text-muted">{details.project.description}</p>
              ) : null}
              <p className="flex items-center gap-3 text-muted">
                <span className="flex items-center gap-1">
                  <VisibilityIcon visibility={details.project.visibility} />
                  {t(
                    `projects.visibility.${details.project.visibility ?? "private"}`,
                  )}
                </span>
                <span className="flex items-center gap-1">
                  <Star size={12} />
                  {details.project.starCount}
                </span>
              </p>
              <p className="text-muted">
                {t("projects.branches", { count: details.branches.length })}
                {" · "}
                {t("projects.tags", { count: details.tags.length })}
              </p>
              <button
                type="button"
                className="flex items-center gap-1 self-start text-accent hover:underline"
                onClick={() => openLink(details.project.webUrl)}
              >
                <ExternalLink size={12} />
                {t("projects.openOnProvider", {
                  provider: providerName(currentAccount?.provider),
                })}
              </button>
              {details.members ? (
                <div className="flex flex-col gap-1">
                  <span className="text-muted">
                    {t("projects.members", {
                      count: details.members.length,
                    })}
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {details.members.slice(0, 24).map((member) => (
                      <span key={member.id} aria-label={member.name}>
                        <HostingAvatar
                          account={current}
                          url={member.avatarUrl}
                          seed={member.username}
                          size={22}
                          rounded="rounded-full"
                        />
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : chosen !== null ? (
            <Loader2 size={14} className="animate-spin text-muted" />
          ) : (
            <p className="text-muted">{t("projects.choose")}</p>
          )}
        </aside>
      </div>
    </div>
  );
}
