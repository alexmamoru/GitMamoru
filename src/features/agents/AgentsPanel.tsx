/**
 * The "Agents" view of the left panel (AGENT-1, AGENT-2): one card per
 * worktree with its branch, folder, changes and agent session.
 */
import {
  GitBranch,
  House,
  Lock,
  MoreVertical,
  TreeDeciduous,
  Pencil,
  Plus,
  Zap,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { openRepository } from "../../app/repositoryActions";
import { staging } from "../../app/stagingActions";
import { ContextMenu, type MenuItem } from "../../components/ui/ContextMenu";
import { IconButton } from "../../components/ui/IconButton";
import { useHoverTip } from "../../components/ui/hoverTip";
import { useAgents } from "../../stores/agents";
import { useRepoState } from "../../stores/repoState";
import { useSettings } from "../../stores/settings";
import { useWorktreeDialogs } from "../../stores/worktreeDialogs";
import type { Worktree } from "../../types/generated/Worktree";
import { AgentStateLabel } from "./AgentStateLabel";

const folderName = (w: Worktree) =>
  w.path.split("/").filter(Boolean).pop() ?? w.path;

function Card({ path, worktree }: { path: string; worktree: Worktree }) {
  const { t } = useTranslation();
  const session = useAgents((state) => state.sessions[worktree.path]);
  const shown = useAgents((state) => state.shown[path] === worktree.path);
  const agents = useSettings((state) => state.agents);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const hover = useHoverTip(t("graph.worktreeFolder", { path: worktree.path }));
  const { start, show, stop, close } = useAgents.getState();
  const added = worktree.added ?? 0;
  const modified = (worktree.changes ?? 0) - added;
  const running = session !== undefined && session.state !== "ended";

  const items: MenuItem[] = [
    ...agents.map((agent, index) => ({
      label: t("agents.startNamed", { name: agent.name }),
      separatorBefore: index === 0 ? false : undefined,
      onSelect:
        running || worktree.prunable
          ? undefined
          : () => {
              start(path, worktree.path, agent);
            },
    })),
    {
      label: t("agents.stop"),
      onSelect: running
        ? () => {
            stop(worktree.path);
          }
        : undefined,
    },
    {
      label: t("agents.closeSession"),
      onSelect: session
        ? () => {
            close(worktree.path);
            useAgents.getState().hide(path);
          }
        : undefined,
    },
    {
      label: t("worktrees.menu.open"),
      separatorBefore: true,
      onSelect:
        worktree.current || worktree.prunable
          ? undefined
          : () => void openRepository(worktree.path),
    },
    {
      label: t("worktrees.menu.copyPath"),
      onSelect: () => {
        staging.copyText(worktree.path, t("worktrees.pathCopied"));
      },
    },
    {
      label: t("worktrees.menu.remove"),
      danger: true,
      separatorBefore: true,
      onSelect:
        worktree.main || worktree.current || worktree.prunable || running
          ? undefined
          : () => {
              useWorktreeDialogs
                .getState()
                .open(path, { kind: "remove", worktree });
            },
    },
  ];

  return (
    <li>
      {hover.tip}
      <div
        role="button"
        tabIndex={0}
        aria-pressed={shown}
        onMouseEnter={hover.show}
        onMouseLeave={hover.hide}
        className={`group mx-2 mb-2 flex cursor-pointer flex-col gap-1 rounded border p-2 text-xs ${shown ? "border-fg bg-raised" : "border-subtle bg-surface hover:bg-raised"}`}
        onClick={() => {
          show(path, worktree.path);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") show(path, worktree.path);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenu({ x: event.clientX, y: event.clientY });
        }}
      >
        <div className="flex items-center gap-1.5">
          {worktree.locked !== null ? (
            <Lock
              size={13}
              className="shrink-0 text-muted"
              aria-label={t("worktrees.locked")}
            />
          ) : worktree.main ? (
            <House size={13} className="shrink-0 text-muted" />
          ) : null}
          <GitBranch size={13} className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">
            {worktree.branch ?? folderName(worktree)}
          </span>
          <IconButton
            label={t("agents.more")}
            className="size-5"
            onClick={(event) => {
              event.stopPropagation();
              const box = event.currentTarget.getBoundingClientRect();
              setMenu({ x: box.left, y: box.bottom });
            }}
          >
            <MoreVertical size={13} />
          </IconButton>
        </div>
        <div className="flex items-center gap-1.5 text-muted">
          <TreeDeciduous size={12} className="shrink-0" />
          <span className="truncate">{folderName(worktree)}</span>
        </div>
        {added > 0 || modified > 0 ? (
          <div className="flex gap-2">
            {added > 0 ? <span className="text-success">+{added}</span> : null}
            {modified > 0 ? (
              <span className="flex items-center gap-0.5 text-warning">
                <Pencil size={10} />
                {modified}
              </span>
            ) : null}
          </div>
        ) : null}
        {session ? (
          <div className="mt-1 border-t border-subtle pt-1.5">
            <AgentStateLabel state={session.state} />
          </div>
        ) : null}
      </div>
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={items}
          onClose={() => {
            setMenu(null);
          }}
        />
      ) : null}
    </li>
  );
}

export function AgentsPanel({ path }: { path: string }) {
  const { t } = useTranslation();
  const worktrees = useRepoState((state) => state.repos[path]?.worktrees);
  const agents = useSettings((state) => state.agents);
  const defaultAgent = agents[0];
  const current = worktrees?.find((w) => w.current);
  const sessions = useAgents((state) => state.sessions);
  const busyHere = current
    ? sessions[current.path] !== undefined &&
      sessions[current.path]?.state !== "ended"
    : true;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-2 px-3 text-sm font-semibold">
        {t("workspace.sections.worktrees")}
        <span className="text-muted">{worktrees?.length ?? 0}</span>
      </div>
      {defaultAgent ? (
        <div className="mx-2 mb-2 flex shrink-0 overflow-hidden rounded border border-subtle">
          <button
            type="button"
            className="flex h-9 min-w-0 flex-1 items-center justify-center gap-2 text-sm hover:bg-raised"
            onClick={() => {
              useWorktreeDialogs.getState().open(path, {
                kind: "create",
                branch: null,
                agent: defaultAgent,
              });
            }}
          >
            <Plus size={14} />
            <span className="truncate">
              {t("agents.startSession", { name: defaultAgent.name })}
            </span>
          </button>
          <button
            type="button"
            title={t("agents.quickStart", { name: defaultAgent.name })}
            aria-label={t("agents.quickStart", { name: defaultAgent.name })}
            disabled={busyHere}
            className="flex w-9 items-center justify-center border-l border-subtle hover:bg-raised disabled:opacity-40"
            onClick={() => {
              if (current)
                useAgents.getState().start(path, current.path, defaultAgent);
            }}
          >
            <Zap size={14} />
          </button>
        </div>
      ) : null}
      <ul className="min-h-0 flex-1 overflow-y-auto pb-2">
        {(worktrees ?? []).map((worktree) => (
          <Card key={worktree.path} path={path} worktree={worktree} />
        ))}
      </ul>
    </div>
  );
}
