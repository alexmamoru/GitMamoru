import { beforeEach, describe, expect, it, vi } from "vitest";

interface Call {
  call: number;
  part: number;
  parts: number;
  text: string;
}

/** What the page sends to Orca; the worker is a stand-in that echoes. */
let sent: { name: string; calls?: Call[] }[];
let answer: (calls: Call[]) => unknown;

beforeEach(() => {
  vi.resetModules();
  sent = [];
  answer = (calls) => ({
    answers: calls.map(({ call, text }) => ({
      call,
      ok: true,
      from: 0,
      length: text.length,
      text,
    })),
  });
  vi.stubGlobal("document", {
    visibilityState: "visible",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
  vi.stubGlobal("window", {
    orca: {
      plugin: {
        on: () => undefined,
        request: (name: string, { calls }: { calls?: Call[] }) => {
          sent.push({ name, calls });
          return Promise.resolve().then(() =>
            name === "exchange" ? answer(calls ?? []) : {},
          );
        },
      },
    },
  });
});

const exchanges = () => sent.filter(({ name }) => name === "exchange");

describe("commands of the page", () => {
  it("go together when asked at the same time", async () => {
    const { request } = await import("./host");
    const all = Array.from({ length: 200 }, (_, i) => request("echo", [i]));
    expect(await Promise.all(all)).toEqual(all.map((_, i) => [i]));
    expect(exchanges()).toHaveLength(1);
  });

  it("are put together from pieces and split when long", async () => {
    const { request } = await import("./host");
    const parts: string[] = [];
    const text = "y".repeat(25_000);
    answer = (calls) => {
      for (const { part, text: piece } of calls) parts[part] = piece;
      if (parts.join("").length < text.length + 2) return { answers: [] };
      const whole = parts.join("");
      const piece = (from: number, to: number) => ({
        call: 1,
        ok: false,
        from,
        length: whole.length,
        text: whole.slice(from, to),
      });
      return { answers: [piece(9, whole.length), piece(0, 9)] };
    };
    await expect(request("echo", text)).rejects.toBe(text);
    expect(exchanges().length).toBeGreaterThanOrEqual(3);
  });

  it("fail when the worker cannot be reached", async () => {
    const { request } = await import("./host");
    answer = () => {
      throw Object.assign(new Error("away"), { code: "unavailable" });
    };
    await expect(request("echo", 1)).rejects.toThrow("away");
  });

  it("stay below the 120 requests Orca takes in ten seconds", async () => {
    const { gatherMs } = await import("./host");
    const times: number[] = [];
    let most = 0;
    for (let now = 0; now < 60_000;) {
      const lately = times.filter((at) => now - at < 10_000).length;
      most = Math.max(most, lately);
      now += gatherMs(lately);
      times.push(now);
    }
    expect(most).toBeLessThan(110);
  });
});

describe("the workspace of an empty tab", () => {
  /** What the page asks the worker for; `written` is what its file then says. */
  const asked = async (
    state: unknown,
    written: string,
    visibilityState = "visible",
  ) => {
    vi.stubGlobal("document", {
      visibilityState,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });
    let change: (document: { content: { text: string } }) => void = () =>
      undefined;
    const requests: [string, unknown][] = [];
    window.orca.document = {
      get: () => Promise.resolve({ content: { text: "" } }),
      onDidChange: (handler) => {
        change = handler;
        return { dispose: () => undefined };
      },
      getViewState: () => state,
      setViewState: () => undefined,
    };
    window.orca.plugin.request = (name, input) => {
      requests.push([name, input]);
      if (name === "locate") change({ content: { text: written } });
      return Promise.resolve({});
    };
    await import("./host");
    await new Promise((resolve) => setTimeout(resolve, 5));
    return requests;
  };

  it("is the remembered one", async () => {
    expect(await asked({ workspace: "/own" }, "")).toMatchObject([
      ["start", { document: "", workspace: "/own" }],
    ]);
  });

  it("is read from the file once the worker has written it there", async () => {
    expect(await asked(null, '{"folder":"/own"}')).toMatchObject([
      ["locate", {}],
      ["located", {}],
      ["start", { document: '{"folder":"/own"}' }],
    ]);
  });

  it("is not asked for while the tab is hidden", async () => {
    const requests = await asked(null, "{}", "hidden");
    expect(requests).toEqual([]);
  });
});
