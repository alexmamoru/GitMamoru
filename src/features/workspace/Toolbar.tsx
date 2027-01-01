import {
  GitPullRequest,
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronDown,
  ChevronRight,
  Command,
  Loader2,
  Info,
  GitBranchPlus,
  PackageMinus,
  PackagePlus,
  PanelLeft,
  PanelRight,
  RefreshCw,
  Redo2,
  SquareTerminal,
  Undo2,
} from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { shortcutLabel } from "../../app/shortcuts";

import { IconButton } from "../../components/ui/IconButton";
import { useRepoState } from "../../stores/repoState";
import { useSettings } from "../../stores/settings";
import { type RepoTab, useTabs } from "../../stores/tabs";
import { useUi } from "../../stores/ui";
import type { RepositorySnapshot } from "../../types/generated/RepositorySnapshot";
import { headLabel, shortOid } from "../../utils/git";
import { useBranchDialogs } from "../../stores/branchDialogs";
import { WORKING_TREE, useGraph } from "../../stores/graph";
import { syncActions, syncRunning } from "../../app/syncActions";
import { stashActions, stashName } from "../../app/stashActions";
import type { PullButton } from "../../stores/settingsModel";
import { useTasks } from "../../stores/tasks";
import { useTerminalUi } from "../../stores/terminalUi";
import { useHosting } from "../../stores/hosting";
import { useMergeRequests } from "../../stores/mergeRequests";
import { HostingAvatar } from "../hosting/HostingAvatar";
import { ipc } from "../../services/ipc";
import { EMPTY_HISTORY, replayable, useUndo } from "../../stores/undo";
import { undoActions, undoTitle } from "../../app/undoActions";
import { useLinkedProvider } from "../../stores/hosting";
import { requestRef } from "../hosting/providers";
import { useHostingT } from "../hosting/useHostingT";

/** A toolbar action with its label above the icon. */
function Action({
  label,
  icon,
  onClick,
  disabled,
  title,
  count,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  /** Commits waiting to be pulled or pushed, shown next to the icon. */
  count?: number;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      className="flex h-9 flex-col items-center justify-center gap-0.5 rounded px-2 text-fg hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
      onClick={onClick}
    >
      <span className="text-[11px]">{label}</span>
      <span className="flex items-center gap-1">
        {icon}
        {count ? (
          <span className="text-[10px] leading-none text-accent">{count}</span>
        ) : null}
      </span>
    </button>
  );
}

const PULL_CHOICES: PullButton[] = [
  "fetchAll",
  "merge",
  "fastForwardOnly",
  "rebase",
];

function pullChoiceLabel(
  t: (key: string) => string,
  choice: PullButton,
): string {
  return choice === "fetchAll"
    ? t("sync.fetchAll")
    : t(`sync.pullModes.${choice}`);
}

/** Runs the chosen default operation: fetch everything or pull with a mode. */
function runPullButton(path: string, choice: PullButton) {
  return choice === "fetchAll"
    ? syncActions.fetch(path)
    : syncActions.pull(path, choice);
}

/** Choosing the default action of the Pull button; it does not run anything. */
function PullChoiceMenu({
  anchor,
  current,
  onChoose,
  onRun,
  onClose,
}: {
  anchor: DOMRect;
  current: PullButton;
  /** Makes the choice the button's default; the menu stays open. */
  onChoose: (choice: PullButton) => void;
  /** Runs the operation once, without changing the default. */
  onRun: (choice: PullButton) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current
      ?.querySelector<HTMLButtonElement>("[data-choice=true]")
      ?.focus();
    const close = (event: Event) => {
      if (event.target instanceof Node && ref.current?.contains(event.target))
        return;
      onClose();
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  const onKeyDown = (event: KeyboardEvent) => {
    const buttons = [
      ...(ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? []),
    ];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step =
      event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (step !== 0 && buttons.length > 0) {
      event.preventDefault();
      buttons[(index + step + buttons.length) % buttons.length]?.focus();
    }
  };

  const left = Math.max(8, Math.min(anchor.left - 40, window.innerWidth - 336));
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={t("sync.pullMenu")}
      className="fixed z-50 w-80 rounded-md border border-subtle bg-raised py-2 shadow-xl"
      style={{ left, top: anchor.bottom + 4 }}
      onKeyDown={onKeyDown}
    >
      <p className="px-3 pb-2 text-xs text-muted">
        {t("sync.pullDefaultHint")}
      </p>
      {PULL_CHOICES.map((choice) => {
        const selected = choice === current;
        const label = pullChoiceLabel(t, choice);
        return (
          <div
            key={choice}
            className={`flex h-8 items-center ${selected ? "bg-success/25" : "hover:bg-surface"}`}
          >
            {/* The radio sets the default and keeps the menu open. */}
            <button
              type="button"
              role="menuitemradio"
              aria-checked={selected}
              aria-label={`${t("sync.setDefault")}: ${label}`}
              title={t("sync.setDefault")}
              className="flex h-full w-9 shrink-0 items-center justify-center rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent"
              onClick={() => {
                onChoose(choice);
              }}
            >
              <span
                className={`flex size-3.5 items-center justify-center rounded-full border ${
                  selected ? "border-fg" : "border-muted hover:border-fg"
                }`}
              >
                {selected ? (
                  <span className="size-1.5 rounded-full bg-fg" />
                ) : null}
              </span>
            </button>
            {/* The title runs the operation once, without changing the default. */}
            <button
              type="button"
              role="menuitem"
              data-choice={selected}
              title={t("sync.runOnce")}
              className="flex h-full min-w-0 flex-1 items-center pr-3 text-left text-fg hover:underline focus:outline-none focus-visible:underline"
              onClick={() => {
                onClose();
                onRun(choice);
              }}
            >
              <span className="truncate">{label}</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** Runs the default pull/fetch operation; the arrow chooses that operation. */
function PullAction({
  path,
  busy,
  behind,
  bare,
}: {
  path: string;
  busy: boolean;
  behind: number;
  /** A bare repository has no working tree to pull into: the button fetches. */
  bare: boolean;
}) {
  const t = useHostingT(path);
  const chosen = useSettings((state) => state.pullButton);
  const pullButton = bare ? "fetchAll" : chosen;
  const update = useSettings((state) => state.update);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const close = useCallback(() => {
    setAnchor(null);
  }, []);
  return (
    <div className="flex items-stretch">
      <Action
        label={t("toolbar.pull")}
        title={pullChoiceLabel(t, pullButton)}
        icon={
          busy ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <ArrowDownToLine size={15} />
          )
        }
        count={behind}
        disabled={busy}
        onClick={() => void runPullButton(path, pullButton)}
      />
      {/* No pull modes in a bare repository: only fetching makes sense. */}
      {bare ? null : (
        <button
          type="button"
          aria-label={t("sync.pullMenu")}
          aria-haspopup="menu"
          aria-expanded={anchor !== null}
          className="flex w-4 items-end justify-center rounded pb-1.5 text-muted hover:bg-raised hover:text-fg"
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setAnchor((open) => (open ? null : box));
          }}
        >
          <ChevronDown size={12} />
        </button>
      )}
      {anchor ? (
        <PullChoiceMenu
          anchor={anchor}
          current={pullButton}
          onClose={close}
          onRun={(choice) => void runPullButton(path, choice)}
          onChoose={(choice) => {
            update(
              choice === "fetchAll"
                ? { pullButton: choice }
                : { pullButton: choice, pullMode: choice },
            );
          }}
        />
      ) : null}
    </div>
  );
}

/** Undo and Redo of the operations made here (UNDO-1, UNDO-3). */
function UndoActions({ path }: { path: string }) {
  const t = useHostingT(path);
  const history = useUndo((state) => state.histories[path] ?? EMPTY_HISTORY);
  const last = history.past.at(-1);
  const next = history.future.at(-1);
  return (
    <>
      <Action
        label={t("toolbar.undo")}
        title={undoTitle(last, false)}
        icon={<Undo2 size={15} />}
        disabled={history.busy || !replayable(last)}
        onClick={() => void undoActions.undo(path)}
      />
      <Action
        label={t("toolbar.redo")}
        title={undoTitle(next, true)}
        icon={<Redo2 size={15} />}
        disabled={history.busy || !replayable(next)}
        onClick={() => void undoActions.redo(path)}
      />
    </>
  );
}

/** The project of the repository (GL-PROJ-5); a click opens it there. */
function LinkedProject({ path }: { path: string }) {
  const t = useHostingT(path);
  const link = useHosting((state) => state.repos[path]?.link);
  if (!link) return null;
  return (
    <button
      type="button"
      className="ml-2 flex min-w-0 shrink items-center gap-1.5 rounded px-1.5 py-0.5 text-xs text-muted hover:bg-raised hover:text-fg"
      aria-label={t("projects.openOnProvider")}
      onClick={() => void ipc.openUrl(link.project.webUrl)}
    >
      <HostingAvatar
        account={link.accountId}
        url={link.project.avatarUrl}
        seed={link.project.pathWithNamespace}
        size={16}
      />
      <span className="truncate">{link.project.pathWithNamespace}</span>
    </button>
  );
}

/**
 * The open merge requests of the checked-out branch, as in the reference: a
 * click shows one (with several, each says where it goes).
 */
function HeadRequests({
  path,
  branch,
}: {
  path: string;
  branch: string | null;
}) {
  const open = useMergeRequests((state) => state.open[path]);
  const provider = useLinkedProvider(path);
  const mrs = (open ?? []).filter((mr) => mr.sourceBranch === branch);
  if (!branch || mrs.length === 0) return null;
  return (
    <span className="ml-1 flex shrink-0 items-center gap-1">
      {mrs.map((mr) => (
        <button
          key={mr.iid}
          type="button"
          className="flex items-center gap-1 rounded border border-subtle px-1.5 py-0.5 text-xs text-muted hover:bg-raised hover:text-fg"
          aria-label={`!${String(mr.iid)} ${mr.title} → ${mr.targetBranch}`}
          onClick={() => {
            useMergeRequests.getState().show(path, mr.iid);
          }}
        >
          <GitPullRequest size={12} className="text-success" />
          {requestRef(provider, mr.iid)}
          {mrs.length > 1 ? (
            <span className="font-mono text-[11px]">→ {mr.targetBranch}</span>
          ) : null}
        </button>
      ))}
    </span>
  );
}

function HeadInfo({ snapshot }: { snapshot: RepositorySnapshot }) {
  const { t } = useTranslation();
  const upstream = snapshot.upstream;
  return (
    <>
      <span
        className="truncate"
        title={snapshot.head.kind === "branch" ? snapshot.head.oid : undefined}
      >
        {headLabel(snapshot.head, t)}
      </span>
      {upstream ? (
        <span
          className="shrink-0 text-xs text-muted"
          title={
            upstream.gone
              ? t("repository.upstreamGone", { name: upstream.name })
              : upstream.name
          }
        >
          {upstream.gone
            ? t("repository.gone")
            : `↑${String(upstream.ahead)} ↓${String(upstream.behind)}`}
        </span>
      ) : null}
    </>
  );
}

export function Toolbar({ tab }: { tab: RepoTab }) {
  const { t } = useTranslation();
  const leftVisible = useSettings((state) => state.leftVisible);
  const rightVisible = useSettings((state) => state.rightVisible);
  const update = useSettings((state) => state.update);
  const setPaletteOpen = useUi((state) => state.setPaletteOpen);
  const view = useRepoState((state) => state.repos[tab.path]);
  const refresh = useRepoState((state) => state.refresh);
  const setCentre = useTabs((state) => state.setCentre);
  const overview = tab.ui.centre === "overview";
  const busy = useTasks((state) => syncRunning(state.running, tab.path));
  const upstream = view?.snapshot?.upstream;

  return (
    <div className="flex h-11 shrink-0 items-center gap-2 border-b border-subtle bg-surface px-2">
      <IconButton
        label={t("commands.items.toggleLeftPanel")}
        pressed={leftVisible}
        onClick={() => {
          update({ leftVisible: !leftVisible });
        }}
      >
        <PanelLeft size={15} />
      </IconButton>
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="truncate font-semibold" title={tab.path}>
          {tab.name}
        </span>
        <ChevronRight size={14} className="shrink-0 text-muted" />
        {view?.snapshot ? <HeadInfo snapshot={view.snapshot} /> : null}
        <LinkedProject path={tab.path} />
        <HeadRequests
          path={tab.path}
          branch={
            view?.snapshot?.head.kind === "branch"
              ? view.snapshot.head.name
              : null
          }
        />
      </div>
      <div className="mx-auto flex items-center gap-1">
        <UndoActions path={tab.path} />
        <PullAction
          path={tab.path}
          busy={busy}
          behind={upstream?.behind ?? 0}
          bare={view?.snapshot?.info.isBare ?? false}
        />
        <Action
          label={t("toolbar.push")}
          icon={<ArrowUpFromLine size={15} />}
          count={upstream?.ahead ?? 0}
          disabled={busy}
          onClick={() => void syncActions.push(tab.path)}
        />
        <Action
          label={t("toolbar.branch")}
          icon={<GitBranchPlus size={15} />}
          onClick={() => {
            // From the commit selected in the graph, or from HEAD.
            const selected =
              useGraph.getState().graphs[tab.path]?.selected?.key;
            const commit =
              selected && selected !== WORKING_TREE ? selected : null;
            useBranchDialogs.getState().open(tab.path, {
              kind: "create",
              start: commit,
              startLabel: commit ? shortOid(commit) : null,
            });
          }}
        />
        <Action
          label={t("toolbar.stash")}
          title={
            view?.snapshot?.changes?.conflicted
              ? t("stash.resolveFirst")
              : t("stash.toolbarHint")
          }
          icon={<PackagePlus size={15} />}
          disabled={
            !view?.snapshot?.changes ||
            view.snapshot.changes.total === 0 ||
            view.snapshot.changes.conflicted > 0
          }
          onClick={() => void stashActions.stashAll(tab.path)}
        />
        <Action
          label={t("toolbar.pop")}
          title={
            view?.stashes?.[0]
              ? t("stash.popHint", { name: stashName(view.stashes[0]) })
              : t("stash.none")
          }
          icon={<PackageMinus size={15} />}
          disabled={!view?.stashes?.length}
          onClick={() => void stashActions.popLatest(tab.path)}
        />
        <Action
          label={t("toolbar.terminal")}
          title={`${t("terminal.toggle")} (${shortcutLabel("Ctrl+`")})`}
          icon={<SquareTerminal size={15} />}
          onClick={() => {
            useTerminalUi.getState().toggle(tab.path);
          }}
        />
      </div>
      <IconButton
        label={t("commands.items.toggleOverview")}
        pressed={overview}
        onClick={() => {
          setCentre(tab.id, overview ? "graph" : "overview");
        }}
      >
        <Info size={15} />
      </IconButton>
      <IconButton
        label={`${t("commands.items.refresh")} (F5)`}
        disabled={view?.refreshing}
        onClick={() => void refresh(tab.path)}
      >
        <RefreshCw
          size={15}
          className={view?.refreshing ? "animate-spin" : undefined}
        />
      </IconButton>
      <IconButton
        label={`${t("commands.items.openPalette")} (${shortcutLabel("Ctrl+P")})`}
        onClick={() => {
          setPaletteOpen(true);
        }}
      >
        <Command size={15} />
      </IconButton>
      <IconButton
        label={t("commands.items.toggleRightPanel")}
        pressed={rightVisible}
        onClick={() => {
          update({ rightVisible: !rightVisible });
        }}
      >
        <PanelRight size={15} />
      </IconButton>
    </div>
  );
}
