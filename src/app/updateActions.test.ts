import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const backend = vi.hoisted(() => ({
  installed: false,
  restarts: 0,
  shells: 0,
  checks: 0,
  install: (): Promise<void> => Promise.resolve(),
}));
vi.mock("../features/terminal/terminals", () => ({
  runningShells: () => backend.shells,
  existingTerminal: vi.fn(),
  disposeTerminal: vi.fn(),
  disposeTerminals: vi.fn(),
  setTerminalScope: vi.fn(),
  terminalFor: vi.fn(),
  stopShell: vi.fn(),
}));
vi.mock(import("../services/ipc"), async (original) => {
  const real = await original();
  return {
    ...real,
    events: {
      ...real.events,
      onUpdateProgress: () => Promise.resolve(() => undefined),
    },
    ipc: {
      ...real.ipc,
      updateCheck: () => {
        backend.checks += 1;
        return Promise.resolve(null);
      },
      appInfo: () => Promise.reject(new Error()),
      updateInstall: () => backend.install(),
      updateInstalled: () => Promise.resolve(backend.installed),
      appRestart: () => {
        backend.restarts += 1;
        return Promise.resolve();
      },
    },
  };
});

import { useNotifications } from "../stores/notifications";
import { useUi } from "../stores/ui";
import { useUpdates } from "../stores/updates";
import { installUpdate, requestRestart, startUpdateChecks } from "./updateActions";

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(backend, { installed: false, restarts: 0, shells: 0 });
  useNotifications.setState({ items: [] });
  useUi.setState({ restartReasons: null });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("installing a new version", () => {
  it("offers a restart once the system's installer is done", async () => {
    useUpdates.setState({
      download: { state: "ready", version: "1.3.0", path: "/d.deb" },
    });
    await installUpdate();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(useUpdates.getState().download?.state).toBe("ready");
    backend.installed = true;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(useUpdates.getState().download?.state).toBe("installed");
    // The notice is there also when it was closed before.
    expect(useNotifications.getState().items).toMatchObject([
      { update: "1.3.0" },
    ]);
  });

  it("can be tried again after the password window was closed", async () => {
    const download = { state: "ready", version: "1.3.0", path: "/d.rpm" } as const;
    useUpdates.setState({ download });
    let close: (reason: unknown) => void = () => undefined;
    backend.install = () =>
      new Promise((_, reject) => {
        close = reject;
      });
    const done = installUpdate();
    expect(useUpdates.getState().download?.state).toBe("installing");
    close({ code: "cancelled", message: "The operation was cancelled." });
    await done;
    backend.install = () => Promise.resolve();
    expect(useUpdates.getState().download).toEqual(download);
    expect(useNotifications.getState().items).toHaveLength(0);
  });

  it("restarts at once, or asks when something would end", async () => {
    backend.shells = 2;
    requestRestart();
    expect(useUi.getState().restartReasons).toHaveLength(1);
    expect(backend.restarts).toBe(0);
    backend.shells = 0;
    useUi.setState({ restartReasons: null });
    requestRestart();
    await vi.advanceTimersByTimeAsync(0);
    expect(backend.restarts).toBe(1);
  });
});

describe("looking for new versions", () => {
  it("checks at the start, every ten minutes and after a sleep", async () => {
    backend.checks = 0;
    startUpdateChecks();
    expect(backend.checks).toBe(1);
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    expect(backend.checks).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(backend.checks).toBe(2);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(backend.checks).toBe(8);
    // The computer slept: the clock moved on, the timers did not.
    vi.setSystemTime(Date.now() + 8 * 60 * 60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(backend.checks).toBe(9);
  });
});
