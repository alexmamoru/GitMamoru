/**
 * The marks shown next to remotes, accounts and links of each provider
 * (PRV-3): simple outlines in the current colour.
 */
import type { ProviderKind } from "../../types/generated/ProviderKind";

const PATHS: Record<ProviderKind, string> = {
  // A fox head outline.
  gitlab:
    "m23.6 9.6-.03-.09L20.3 1a.85.85 0 0 0-1.62.06l-2.2 6.75H7.52L5.32 1.06A.85.85 0 0 0 3.7 1L.43 9.5l-.03.1a6.07 6.07 0 0 0 2.01 7.01l.01.01.03.02 4.99 3.74 2.47 1.87 1.5 1.14a1.01 1.01 0 0 0 1.22 0l1.5-1.14 2.47-1.87 5.02-3.76.01-.01a6.07 6.07 0 0 0 2-7z",
  // A round head with two ears.
  github:
    "M12 3.5c1.3 0 2.5.25 3.6.7L19 1.5l.6 5a9 9 0 0 1 1.9 5.6c0 5.2-4.25 9.4-9.5 9.4S2.5 17.3 2.5 12.1A9 9 0 0 1 4.4 6.5l.6-5 3.4 2.7A9.6 9.6 0 0 1 12 3.5zm-3.4 8a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zm6.8 0a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8z",
  // A bucket.
  bitbucket:
    "M1.6 2.5h20.8a.8.8 0 0 1 .79.93l-2.9 17.4a.8.8 0 0 1-.79.67H4.5a.8.8 0 0 1-.79-.67L.81 3.43a.8.8 0 0 1 .79-.93zm7 6 1.1 6h4.6l1.1-6H8.6z",
};

export function ProviderIcon({
  provider,
  size = 15,
}: {
  provider: ProviderKind;
  size?: number;
}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path fill="currentColor" fillRule="evenodd" d={PATHS[provider]} />
    </svg>
  );
}
