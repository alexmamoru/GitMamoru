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

/** An answer of a command, or a piece of a long one. */
interface Piece {
  call: number;
  ok: boolean;
  from: number;
  /** Characters of the whole answer. */
  length: number;
  text: string;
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
      await sleep(retryAfterMs ?? 1000);
    }
  }
}

/** A command, or a part of one with long arguments. */
interface Outgoing {
  call: number;
  cmd: string;
  part: number;
  parts: number;
  text: string;
}

const outbox: Outgoing[] = [];
const waiting = new Map<
  number,
  {
    pieces: Piece[];
    resolve: (value: unknown) => void;
    reject: (error: unknown) => void;
  }
>();
/** When the last requests were sent. */
let sent: number[] = [];
/** Requests the worker has not returned yet. */
let out = 0;
let planned = false;

/**
 * Orca takes 120 requests of a page in ten seconds and lets it wait for the
 * rest of them after that. So what is asked at the same time goes together,
 * and the more was sent lately, the longer it is gathered.
 */
export function gatherMs(sentLately: number): number {
  if (sentLately < 40) return 2;
  return sentLately < 70 ? 100 : 300;
}

function plan() {
  if (planned) return;
  planned = true;
  const now = performance.now();
  sent = sent.filter((at) => now - at < 10_000);
  setTimeout(() => {
    planned = false;
    void exchange();
  }, gatherMs(sent.length));
}

function receive(piece: Piece) {
  const found = waiting.get(piece.call);
  if (!found) return;
  const pieces = [...found.pieces, piece];
  found.pieces = pieces;
  if (pieces.reduce((sum, { text }) => sum + text.length, 0) < piece.length)
    return;
  waiting.delete(piece.call);
  const text = pieces
    .sort((a, b) => a.from - b.from)
    .map((each) => each.text)
    .join("");
  const value: unknown = JSON.parse(text);
  if (piece.ok) found.resolve(value);
  else found.reject(value);
}

/** Sends the commands gathered and waits for answers, also of earlier ones. */
async function exchange() {
  if (!outbox.length && (out || !waiting.size)) return;
  const calls: Outgoing[] = [];
  let size = 0;
  for (let next = outbox[0]; next; next = outbox[0]) {
    size += next.text.length;
    if (calls.length && size > INPUT_CHARS) break;
    calls.push(next);
    outbox.shift();
  }
  if (outbox.length) plan();
  sent.push(performance.now());
  out += 1;
  try {
    const { gone, answers } = (await ask("exchange", { calls })) as {
      gone?: boolean;
      answers?: Piece[];
    };
    if (gone) {
      // The worker was restarted: what this page shows has no backend.
      window.location.reload();
      return;
    }
    for (const piece of answers ?? []) receive(piece);
  } catch (error) {
    for (const { reject } of waiting.values()) reject(error);
    waiting.clear();
  } finally {
    out -= 1;
  }
  if (waiting.size && !out) plan();
}

/** Runs one backend command; rejects with what the backend rejects with. */
export async function request(cmd: string, args: unknown): Promise<unknown> {
  await started;
  const call = ++calls;
  const text = JSON.stringify(args ?? {});
  const parts = Math.max(1, Math.ceil(text.length / INPUT_CHARS));
  for (let part = 0; part < parts; part += 1)
    outbox.push({
      call,
      cmd,
      part,
      parts,
      text: text.slice(part * INPUT_CHARS, (part + 1) * INPUT_CHARS),
    });
  plan();
  return new Promise((resolve, reject) => {
    waiting.set(call, { pieces: [], resolve, reject });
  });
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
