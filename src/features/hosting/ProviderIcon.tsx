/**
 * The marks shown next to remotes, accounts and links of each provider
 * (PRV-3): the providers' own marks, in one colour and otherwise unchanged.
 * They are trademarks of their owners and only name the service an account,
 * remote or link belongs to.
 */
import type { ProviderKind } from "../../types/generated/ProviderKind";

const PATHS: Record<ProviderKind, string> = {
  gitlab:
    "m23.6 9.6-.03-.09L20.3 1a.85.85 0 0 0-1.62.06l-2.2 6.75H7.52L5.32 1.06A.85.85 0 0 0 3.7 1L.43 9.5l-.03.1a6.07 6.07 0 0 0 2.01 7.01l.01.01.03.02 4.99 3.74 2.47 1.87 1.5 1.14a1.01 1.01 0 0 0 1.22 0l1.5-1.14 2.47-1.87 5.02-3.76.01-.01a6.07 6.07 0 0 0 2-7z",
  github:
    "M10.226 17.284c-2.965-.36-5.054-2.493-5.054-5.256 0-1.123.404-2.336 1.078-3.144-.292-.741-.247-2.314.09-2.965.898-.112 2.111.36 2.83 1.01.853-.269 1.752-.404 2.853-.404 1.1 0 1.999.135 2.807.382.696-.629 1.932-1.1 2.83-.988.315.606.36 2.179.067 2.942.72.854 1.101 2 1.101 3.167 0 2.763-2.089 4.852-5.098 5.234.763.494 1.28 1.572 1.28 2.807v2.336c0 .674.561 1.056 1.235.786 4.066-1.55 7.255-5.615 7.255-10.646C23.5 6.188 18.334 1 11.978 1 5.62 1 .5 6.188.5 12.545c0 4.986 3.167 9.12 7.435 10.669.606.225 1.19-.18 1.19-.786V20.63a2.9 2.9 0 0 1-1.078.224c-1.483 0-2.359-.808-2.987-2.313-.247-.607-.517-.966-1.034-1.033-.27-.023-.359-.135-.359-.27 0-.27.45-.471.898-.471.652 0 1.213.404 1.797 1.235.45.651.921.943 1.483.943.561 0 .92-.202 1.437-.719.382-.381.674-.718.944-.943",
  bitbucket:
    "M.778 1.213a.768.768 0 00-.768.892l3.263 19.81c.084.5.515.868 1.022.873H19.95a.772.772 0 00.77-.646l3.27-20.03a.768.768 0 00-.768-.891zM14.52 15.53H9.522L8.17 8.466h7.561z",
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
