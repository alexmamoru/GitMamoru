import { describe, expect, it } from "vitest";

import {
  DEFAULT_SETTINGS,
  PANEL_LIMITS,
  agentHasHooks,
  clamp,
  decodeSettings,
  nextZoom,
  nextUiScale,
} from "./settingsModel";

describe("decodeSettings", () => {
  it("returns defaults for an empty store", () => {
    expect(decodeSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it("reads stored values", () => {
    expect(
      decodeSettings({
        theme: '"light"',
        "appearance.dark_palette": '"soft"',
        language: '"ru"',
        "layout.left_width": "300",
        "layout.right_width": "400",
        "layout.left_visible": "false",
        "layout.right_visible": "true",
        "repositories.default_directory": '"/home/me/src"',
        "graph.style": '"compact"',
        "graph.column_width": "300",
        "graph.columns": '{"refs":220,"author":5,"date":"x"}',
        "graph.show_author": "false",
        "graph.show_date": "true",
        "graph.show_sha": "false",
        "graph.avatars": '"initials"',
        "graph.zoom": "1.3",
        "ui.scale": "1.2",
        "diff.layout": '"split"',
        "diff.ignore_whitespace": "true",
        "diff.word_diff": "false",
        "diff.syntax": "false",
        "diff.annotate": "true",
        "sync.pull_mode": '"rebase"',
        "sync.pull_button": '"fetchAll"',
        "files.view": '"path"',
        "sync.auto_fetch_minutes": "15",
        "tabs.remember": "false",
        "layout.commit_height": "9999",
        "layout.staging_split": "5",
        "layout.request_files_width": "50",
        "files.icons": "false",
        "layout.terminal_height": "400",
        "layout.details_message_height": "200",
        "tabs.confirm_close": "false",
        "merge.delete_orig": "true",
        "conflicts.detect": "false",
        "conflicts.targets": '{"/r/a":"origin/develop","/r/b":false,"/r/c":3}',
        "layout.refs_collapsed": '{"remote":true,"tags":"x"}',
        "layout.dashboard_collapsed": '{"all":false,"x":1}',
        "dashboard.wip": "false",
        "tabs.wrap": "true",
        "layout.refs_heights": '{"local":10,"remote":300}',
        "sync.fetch_prune": "false",
        "commit.push_after": "true",
        "commit.options_open": "true",
        "keys.shortcuts": '{"repo.undo":"Alt+Z","tab.close":null,"bad":"Ctrl+ +"}',
        "notify.success": "false",
        "notify.seconds": "99",
        "agents.commands":
          '[{"name":"Codex","command":"codex"},{"name":"bad","command":""}]',
        "layout.refs_mode": '"agents"',
        "trackers.list":
          '[{"name":"Tracker","pattern":"#(\\\\d+)","url":"https://g/{id}"},{"name":3}]',
        "repo.default_branch": '" trunk "',
        "system.browser": '{"kind":"command","command":"firefox -P work"}',
        "writing.agent":
          '{"command":"codex exec -","global":"Be brief.","commit":{"command":"","instructions":"Use feat:"},"explain":3}',
      }),
    ).toEqual({
      theme: "light",
      darkPalette: "soft",
      language: "ru",
      leftWidth: 300,
      rightWidth: 400,
      leftVisible: false,
      rightVisible: true,
      defaultDirectory: "/home/me/src",
      graphStyle: "compact",
      graphColumnWidth: 300,
      graphColumns: { refs: 220, author: 40, date: 140, sha: 80 },
      graphShowAuthor: false,
      graphShowDate: true,
      graphShowSha: false,
      graphCommitGraph: true,
      graphAvatars: "initials",
      graphZoom: 1.3,
      uiScale: 1.2,
      diffLayout: "split",
      diffIgnoreWhitespace: true,
      diffWordDiff: false,
      diffSyntax: false,
      diffAnnotate: true,
      pullMode: "rebase",
      pullButton: "fetchAll",
      fileListView: "path",
      autoFetchMinutes: 15,
      rememberTabs: false,
      wrapTabs: true,
      commitHeight: 700,
      stagingSplit: 10,
      requestFilesWidth: 180,
      fileIcons: false,
      terminalHeight: 400,
      detailsMessageHeight: 200,
      confirmCloseTab: false,
      deleteOrigFiles: true,
      conflictDetection: false,
      conflictTargets: { "/r/a": "origin/develop", "/r/b": false },
      refsCollapsed: { remote: true },
      dashboardCollapsed: { all: false },
      dashboardWip: false,
      refsHeights: { local: 56, remote: 300 },
      shortcuts: { "repo.undo": "Alt+Z", "tab.close": null },
      notifySuccess: false,
      notifySeconds: 30,
      checkUpdates: true,
      updateMessages: [],
      agents: [{ name: "Codex", command: "codex" }],
      refsMode: "agents",
      taskTrackers: [
        { name: "Tracker", pattern: "#(\\d+)", url: "https://g/{id}" },
      ],
      fetchPrune: false,
      commitPushAfter: true,
      commitOptionsOpen: true,
      defaultBranch: "trunk",
      browser: { kind: "command", command: "firefox -P work" },
      writing: {
        command: "codex exec -",
        global: "Be brief.",
        maxFileLines: 400,
        commit: { command: "", instructions: "Use feat:" },
        mergeRequest: { command: "", instructions: "" },
        explain: { command: "", instructions: "" },
        resolve: { command: "", instructions: "" },
      },
    });
  });

  it("ignores values of the wrong type or shape, key by key", () => {
    const settings = decodeSettings({
      theme: '"neon"',
      language: "42",
      "layout.left_width": '"wide"',
      "layout.left_visible": '"yes"',
      "layout.right_width": "not json",
      "repositories.default_directory": '"relative/dir"',
    });
    expect(settings).toEqual(DEFAULT_SETTINGS);
  });

  it("clamps panel widths to their limits", () => {
    const settings = decodeSettings({
      "layout.left_width": "5",
      "layout.right_width": "99999",
    });
    expect(settings.leftWidth).toBe(PANEL_LIMITS.left.min);
    expect(settings.rightWidth).toBe(PANEL_LIMITS.right.max);
  });
});

describe("clamp", () => {
  it("rounds and bounds", () => {
    expect(clamp(200.6, { min: 100, max: 300 })).toBe(201);
    expect(clamp(-1, { min: 100, max: 300 })).toBe(100);
    expect(clamp(1e9, { min: 100, max: 300 })).toBe(300);
  });
});

describe("graph zoom", () => {
  it("steps by 10 % within limits and resets to 100 %", () => {
    expect(nextZoom(1, 1)).toBe(1.1);
    expect(nextZoom(1.1, -1)).toBe(1);
    expect(nextZoom(2, 1)).toBe(2);
    expect(nextZoom(0.6, -1)).toBe(0.6);
    expect(nextZoom(1.7, 0)).toBe(1);
    expect(decodeSettings({ "graph.zoom": "9" }).graphZoom).toBe(2);
  });
});

describe("interface scale", () => {
  it("steps by 10 % between 80 % and 160 % and resets to 100 %", () => {
    expect(nextUiScale(1, 1)).toBe(1.1);
    expect(nextUiScale(1.6, 1)).toBe(1.6);
    expect(nextUiScale(0.8, -1)).toBe(0.8);
    expect(nextUiScale(1.3, 0)).toBe(1);
    expect(decodeSettings({ "ui.scale": "5" }).uiScale).toBe(1.6);
    expect(decodeSettings({ "ui.scale": "x" }).uiScale).toBe(1);
  });
});

describe("agents", () => {
  it("recognises Claude Code for its hooks", () => {
    expect(agentHasHooks("claude")).toBe(true);
    expect(agentHasHooks(" /usr/local/bin/claude --model x")).toBe(true);
    expect(agentHasHooks("codex")).toBe(false);
    expect(agentHasHooks("claude-like")).toBe(false);
  });
});
