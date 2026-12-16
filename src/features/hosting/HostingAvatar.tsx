/**
 * Avatars from GitLab (users, projects, groups), as the reference shows them.
 * The backend fetches them (the token goes to the instance only) and returns
 * `data:` URLs; until then, or without one, an identicon stands in.
 */
import { useEffect, useMemo, useState } from "react";

import { ipc } from "../../services/ipc";
import { identiconImage } from "../commit-graph/avatar";

/** By account and address. A failure is not kept, so a later try (with a new
 * token, say) can succeed. */
const cache = new Map<string, Promise<string | null>>();

function load(account: number, url: string): Promise<string | null> {
  const key = `${String(account)}\n${url}`;
  let found = cache.get(key);
  if (!found) {
    found = ipc.hostingAvatar(account, url).catch(() => {
      cache.delete(key);
      return null;
    });
    cache.set(key, found);
  }
  return found;
}

export function HostingAvatar({
  account,
  url,
  seed,
  size,
  rounded = "rounded",
}: {
  account: number;
  url: string | null | undefined;
  /** For the identicon shown without an avatar. */
  seed: string;
  size: number;
  rounded?: "rounded" | "rounded-full";
}) {
  const [image, setImage] = useState<string | null>(null);
  const fallback = useMemo(
    () => identiconImage(seed, size * 2).toDataURL(),
    [seed, size],
  );
  useEffect(() => {
    if (!url) return;
    let live = true;
    void load(account, url).then((loaded) => {
      if (live) setImage(loaded);
    });
    return () => {
      live = false;
    };
  }, [account, url]);
  return (
    <img
      src={url && image ? image : fallback}
      alt=""
      width={size}
      height={size}
      className={`shrink-0 object-cover ${rounded}`}
      style={url && image ? undefined : { imageRendering: "pixelated" }}
    />
  );
}
