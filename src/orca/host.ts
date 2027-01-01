/**
 * The interface inside an Orca editor tab. There is no Tauri: the plugin's
 * worker runs `gitmamoru --bridge` and passes commands, answers and events.
 * `core.ts` and `event.ts` stand in for `@tauri-apps/api` in that build
 * (vite.orca.config.mjs), so nothing else of the interface knows about it.
 */
interface OrcaError {
  code?: string;
  retryAfterMs?: number;
}

interface OrcaFrame {
  plugin: {
    request: (
      name: string,
      input: unknown,
      options?: { timeoutMs?: number },
    ) => Promise<unknown>;
    on: (name: string, handler: (payload: unknown) => void) => unknown;
  };
  shell?: { openExternal: (url: string) => Promise<unknown> };
  document?: { get: () => Promise<{ content: { text?: string } }> };
}

declare global {
  interface Window {
    orca: OrcaFrame;
  }
}

/** One answer of the worker: a part of the JSON text, or "not yet". */
interface Part {
  state: "pending" | "ok" | "err" | "gone";
  text?: string;
  more?: boolean;
}

/** A request holds 64 KiB of JSON, in which a character may take six bytes. */
const INPUT_CHARS = 10_000;
/** Each page has a backend of its own, as each window has. */
const client = crypto.randomUUID();
/** The worker ends a backend whose page has been silent for a while. */
const PING_MS = 10_000;

const handlers = new Map<string, Set<(payload: unknown) => void>>();
let calls = 0;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** Calls a handler of the plugin's worker (orca-plugin/worker.mjs). */
export async function ask(name: string, input: Record<string, unknown>) {
  for (;;) {
    try {
      return await window.orca.plugin.request(
        name,
        { client, ...input },
        { timeoutMs: 60_000 },
      );
    } catch (error) {
      const { code, retryAfterMs } = error as OrcaError;
      if (code !== "rate_limited") throw error;
      await sleep(retryAfterMs ?? 250);
    }
  }
}

/** Runs one backend command; rejects with what the backend rejects with. */
export async function request(cmd: string, args: unknown): Promise<unknown> {
  await started;
  const call = ++calls;
  const text = JSON.stringify(args ?? {});
  const parts = Math.max(1, Math.ceil(text.length / INPUT_CHARS));
  let part: Part = { state: "pending" };
  for (let index = 0; index < parts; index += 1)
    part = (await ask("call", {
      call,
      cmd,
      last: index === parts - 1,
      text: text.slice(index * INPUT_CHARS, (index + 1) * INPUT_CHARS),
    })) as Part;
  let answer = "";
  for (;;) {
    if (part.state === "gone") {
      // The worker was restarted: what this page shows has no backend.
      window.location.reload();
      return new Promise(() => undefined);
    }
    answer += part.text ?? "";
    if (part.state !== "pending" && !part.more) break;
    part = (await ask("next", { call, from: answer.length })) as Part;
  }
  const value: unknown = JSON.parse(answer);
  if (part.state === "err") throw value;
  return value;
}

export function subscribe(
  event: string,
  handler: (payload: unknown) => void,
): () => void {
  const set = handlers.get(event) ?? new Set();
  handlers.set(event, set.add(handler));
  return () => set.delete(handler);
}

/** A folder of repositories, such as a workspace that is not one itself. */
export interface Folder {
  name: string;
  /** The setting that holds which of them are open. */
  key: string;
  /** The most recently used first. */
  repositories: FolderRepository[];
}

export interface FolderRepository {
  path: string;
  /** Its path in the folder. */
  rel: string;
  /** Unix seconds. */
  activity: number;
}

/** What this tab was opened for. */
interface Opened {
  repository?: string;
  folder?: Folder;
}

/** The program to download first, on a computer without GitMamoru. */
export interface Download {
  version: string;
  bytes: number;
}

let offer: (download: Download) => Promise<void> = () =>
  Promise.reject(new Error("GitMamoru was not found."));
/** `show` asks the user, and ends once the program is there (DownloadScreen.tsx). */
export function onDownload(show: typeof offer) {
  offer = show;
}

async function start() {
  window.orca.plugin.on("events", (message) => {
    const { client: to, events } = message as {
      client: string;
      events: string;
    };
    if (to !== client) return;
    for (const { event, payload } of JSON.parse(events) as {
      event: string;
      payload: unknown;
    }[])
      for (const handler of handlers.get(event) ?? []) handler(payload);
  });
  const text = await window.orca.document
    ?.get()
    .then((document) => document.content.text ?? "")
    .catch(() => "");
  const run = () =>
    ask("start", { document: text ?? "" }) as Promise<
      Opened & { download?: Download }
    >;
  let opened = await run();
  if (opened.download) {
    await offer(opened.download);
    opened = await run();
  }
  setInterval(() => void ask("ping", {}).catch(() => undefined), PING_MS);
  return opened;
}

const started = start();
export const opened = () => started;
