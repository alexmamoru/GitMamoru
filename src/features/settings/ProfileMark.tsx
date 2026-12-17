import { PROFILE_COLORS, profileName } from "../../stores/profiles";
import type { Profile } from "../../types/generated/Profile";

/** A profile's mark: the first letter of its name on its colour. */
export function ProfileMark({
  profile,
  size = 18,
}: {
  profile: Pick<Profile, "name" | "color">;
  size?: number;
}) {
  const [letter = "?"] = profileName(profile);
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.55),
        backgroundColor: PROFILE_COLORS[profile.color] ?? PROFILE_COLORS[0],
      }}
    >
      {letter.toLocaleUpperCase()}
    </span>
  );
}
