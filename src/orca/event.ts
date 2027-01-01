/** Stands in for `@tauri-apps/api/event` in an Orca tab (see host.ts). */
import { subscribe } from "./host";

export type UnlistenFn = () => void;

// The signature of Tauri, which names the payload type at the call.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
export function listen<T>(
  event: string,
  handler: (event: { payload: T }) => void,
): Promise<UnlistenFn> {
  return Promise.resolve(
    subscribe(event, (payload) => {
      handler({ payload: payload as T });
    }),
  );
}
