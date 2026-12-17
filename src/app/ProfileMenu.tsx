/** The profile in use, at the end of the tab strip, and the switch to another (PROF-2). */
import { Check, ChevronDown, UserCog } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { ProfileMark } from "../features/settings/ProfileMark";
import { profileName, useProfiles } from "../stores/profiles";
import { useTabs } from "../stores/tabs";
import { useUi } from "../stores/ui";
import { requestProfile, switchProfile } from "./profileActions";

export function ProfileMenu() {
  const { t } = useTranslation();
  const { profiles, active } = useProfiles();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPress = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Element)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const current = profiles.find((p) => p.id === active);
  if (!current) return null;
  const item =
    "flex h-9 w-full items-center gap-2.5 px-3 text-left hover:bg-raised focus-visible:bg-raised";
  return (
    <div ref={ref} className="relative ml-1 flex items-center">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title={
          open
            ? undefined
            : t("profiles.current", { name: profileName(current) })
        }
        className="flex h-7 items-center gap-1.5 rounded px-1.5 text-fg hover:bg-raised aria-expanded:bg-raised"
        onClick={() => {
          setOpen(!open);
        }}
      >
        <ProfileMark profile={current} />
        <span className="max-w-32 truncate">{profileName(current)}</span>
        <ChevronDown size={13} className="text-muted" />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label={t("profiles.title")}
          className="absolute right-0 top-full z-40 mt-1 w-64 rounded-md border border-subtle bg-surface py-1 shadow-xl"
        >
          <div className="max-h-[60vh] overflow-y-auto">
            {profiles.map((profile) => (
              <button
                key={profile.id}
                type="button"
                role="menuitemradio"
                aria-checked={profile.id === active}
                className={item}
                onClick={() => {
                  setOpen(false);
                  requestProfile(profile.id);
                }}
              >
                <ProfileMark profile={profile} />
                <span className="min-w-0 flex-1 truncate">
                  {profileName(profile)}
                </span>
                {profile.id === active ? (
                  <Check size={14} className="text-accent" />
                ) : null}
              </button>
            ))}
          </div>
          <button
            type="button"
            role="menuitem"
            className={`${item} mt-1 border-t border-subtle`}
            onClick={() => {
              setOpen(false);
              useUi.getState().setSettingsSection("profiles");
              useTabs.getState().showSettings();
            }}
          >
            <UserCog size={16} className="mx-px text-muted" />
            {t("profiles.manage")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Asks before a switch that would lose edits in the built-in editor. */
export function SwitchProfileDialog() {
  const { t } = useTranslation();
  const pending = useUi((state) => state.pendingProfile);
  const setPending = useUi((state) => state.setPendingProfile);
  const target = useProfiles((state) =>
    state.profiles.find((p) => p.id === pending),
  );
  if (!target) return null;
  return (
    <ConfirmDialog
      title={t("profiles.unsavedTitle", { name: profileName(target) })}
      confirmLabel={t("profiles.switch")}
      danger
      onCancel={() => {
        setPending(null);
      }}
      onConfirm={() => {
        setPending(null);
        void switchProfile(target.id);
      }}
    >
      <p>{t("profiles.unsavedText")}</p>
    </ConfirmDialog>
  );
}
