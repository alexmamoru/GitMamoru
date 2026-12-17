/** Profiles and the one in use (PROF-1..7). Switching is in `app/profileActions`. */
import { create } from "zustand";

import i18n from "../i18n";
import { ipc } from "../services/ipc";
import type { Profile } from "../types/generated/Profile";
import type { ProfileFields } from "../types/generated/ProfileFields";

interface ProfilesState {
  profiles: Profile[];
  /** Id of the profile in use; 0 until loaded. */
  active: number;
  load: () => Promise<void>;
  create: (fields: ProfileFields) => Promise<Profile>;
  update: (id: number, fields: ProfileFields) => Promise<void>;
}

export const useProfiles = create<ProfilesState>((set) => ({
  profiles: [],
  active: 0,
  load: async () => {
    set(await ipc.profilesList());
  },
  create: async (fields) => {
    const profile = await ipc.profileCreate(fields);
    set((state) => ({ profiles: [...state.profiles, profile] }));
    return profile;
  },
  update: async (id, fields) => {
    const profile = await ipc.profileUpdate(id, fields);
    set((state) => ({
      profiles: state.profiles.map((p) => (p.id === id ? profile : p)),
    }));
  },
}));

/** Mark colours by `Profile.color`; readable under white text in both themes. */
export const PROFILE_COLORS = [
  "#4f6bd8",
  "#1f8a70",
  "#b4540a",
  "#a33ea1",
  "#c0392b",
  "#2d7d9a",
  "#6b7280",
  "#7a5cc9",
] as const;

/** The profile's name; the first one has none until it is renamed. */
export function profileName(profile: Pick<Profile, "name">): string {
  return profile.name || i18n.t("profiles.main");
}
