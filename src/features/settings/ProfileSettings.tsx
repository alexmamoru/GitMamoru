/** Settings > Profiles (PROF-1..7): making, editing, switching and deleting them. */
import { Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
  deleteProfile,
  parkedAgents,
  requestProfile,
} from "../../app/profileActions";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { TextField } from "../../components/ui/TextField";
import { pickSshKey } from "../../app/pickPath";
import { toAppError } from "../../services/ipc";
import { reportError } from "../../stores/notifications";
import {
  PROFILE_COLORS,
  profileName,
  useProfiles,
} from "../../stores/profiles";
import type { AppError } from "../../types/generated/AppError";
import type { Profile } from "../../types/generated/Profile";
import { ProfileMark } from "./ProfileMark";

function ProfileForm({
  profile,
  onDone,
}: {
  /** `null` makes a new profile. */
  profile: Profile | null;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const { profiles, create, update } = useProfiles();
  const [name, setName] = useState(profile?.name ?? "");
  const [color, setColor] = useState(
    profile?.color ?? profiles.length % PROFILE_COLORS.length,
  );
  const [userName, setUserName] = useState(profile?.userName ?? "");
  const [userEmail, setUserEmail] = useState(profile?.userEmail ?? "");
  const [ownKey, setOwnKey] = useState(Boolean(profile?.sshKey));
  const [sshKey, setSshKey] = useState(profile?.sshKey ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  // The first profile has a translated name until the user gives it one.
  const unnamed = profile?.name === "";
  const valid = (name.trim() || unnamed) && (!ownKey || sshKey.trim());

  const save = () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    const fields = {
      name,
      color,
      userName: userName.trim() || null,
      userEmail: userEmail.trim() || null,
      sshKey: ownKey ? sshKey.trim() : null,
    };
    (profile ? update(profile.id, fields) : create(fields)).then(
      onDone,
      (thrown: unknown) => {
        setError(toAppError(thrown));
        setBusy(false);
      },
    );
  };
  const browse = () => {
    setError(null);
    pickSshKey(t("profiles.sshPick")).then(
      (picked) => {
        if (picked) setSshKey(picked);
      },
      (thrown: unknown) => {
        setError(toAppError(thrown));
      },
    );
  };

  return (
    <form
      className="flex flex-col gap-4 rounded border border-accent/60 bg-surface p-4"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <TextField
        label={t("profiles.name")}
        value={name}
        onChange={setName}
        placeholder={unnamed ? t("profiles.main") : t("profiles.nameExample")}
        autoFocus
      />
      <div
        role="radiogroup"
        aria-label={t("profiles.color")}
        className="flex gap-2"
      >
        {PROFILE_COLORS.map((value, index) => (
          <label
            key={value}
            className="flex size-7 items-center justify-center rounded-full border-2 border-transparent has-checked:border-fg has-focus-visible:border-accent"
          >
            <input
              type="radio"
              name="profileColor"
              className="sr-only"
              aria-label={String(index + 1)}
              checked={color === index}
              onChange={() => {
                setColor(index);
              }}
            />
            <span
              className="size-5 rounded-full"
              style={{ backgroundColor: value }}
            />
          </label>
        ))}
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-medium">{t("profiles.identity")}</legend>
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={t("identity.name")}
            value={userName}
            onChange={setUserName}
          />
          <TextField
            label={t("identity.email")}
            value={userEmail}
            onChange={setUserEmail}
          />
        </div>
        <p className="text-xs text-muted">{t("profiles.identityHint")}</p>
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-medium">{t("profiles.ssh")}</legend>
        {[false, true].map((own) => (
          <label key={String(own)} className="flex items-center gap-2">
            <input
              type="radio"
              name="profileSsh"
              checked={ownKey === own}
              onChange={() => {
                setOwnKey(own);
              }}
            />
            {t(own ? "profiles.sshOwn" : "profiles.sshSystem")}
          </label>
        ))}
        {ownKey ? (
          <TextField
            label={t("profiles.sshFile")}
            value={sshKey}
            onChange={setSshKey}
            placeholder="/home/…/.ssh/id_ed25519"
            hint={t("profiles.sshHint")}
            monospace
            addon={
              <Button className="h-8 border border-subtle" onClick={browse}>
                {t("dialogs.browse")}
              </Button>
            }
          />
        ) : null}
      </fieldset>
      {error ? (
        <p role="alert" className="select-text text-xs text-danger">
          {error.code === "already_exists"
            ? t("profiles.nameTaken")
            : `${t(`errors.${error.code}`)} ${error.code === "not_an_ssh_key" ? "" : (error.detail ?? "")}`}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={busy || !valid}>
          {t(profile ? "common.save" : "profiles.create")}
        </Button>
        <Button className="border border-subtle" onClick={onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

function ProfileCard({
  profile,
  onEdit,
  onDelete,
}: {
  profile: Profile;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const active = useProfiles((state) => state.active === profile.id);
  const author = [
    profile.userName,
    profile.userEmail && `<${profile.userEmail}>`,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="flex items-center gap-3 rounded border border-subtle bg-surface p-3">
      <ProfileMark profile={profile} size={36} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2">
          <span className="truncate font-medium">{profileName(profile)}</span>
          {active ? (
            <span className="shrink-0 text-xs text-success">
              {t("profiles.inUse")}
            </span>
          ) : null}
        </p>
        <p className="truncate text-xs text-muted">
          {author || t("profiles.identityFromGit")}
        </p>
        <p
          className="truncate text-xs text-muted"
          title={profile.sshKey ?? undefined}
        >
          {profile.sshKey
            ? t("profiles.sshNamed", { file: profile.sshKey.split("/").pop() })
            : t("profiles.sshSystem")}
        </p>
      </div>
      {active ? null : (
        <Button
          className="border border-subtle"
          onClick={() => {
            requestProfile(profile.id);
          }}
        >
          {t("profiles.switch")}
        </Button>
      )}
      <Button className="border border-subtle" onClick={onEdit}>
        {t("profiles.edit")}
      </Button>
      <Button
        variant="danger"
        disabled={active}
        title={active ? t("profiles.deleteInUse") : undefined}
        onClick={onDelete}
      >
        {t("profiles.delete")}
      </Button>
    </div>
  );
}

export function ProfileSettings() {
  const { t } = useTranslation();
  const profiles = useProfiles((state) => state.profiles);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [deleting, setDeleting] = useState<Profile | null>(null);
  const [busy, setBusy] = useState(false);
  const agents = deleting ? parkedAgents(deleting.id) : [];
  const done = () => {
    setEditing(null);
  };
  return (
    <div className="flex flex-col gap-3 py-4">
      <p className="text-muted">{t("profiles.about")}</p>
      {profiles.map((profile) =>
        editing === profile.id ? (
          <ProfileForm key={profile.id} profile={profile} onDone={done} />
        ) : (
          <ProfileCard
            key={profile.id}
            profile={profile}
            onEdit={() => {
              setEditing(profile.id);
            }}
            onDelete={() => {
              setDeleting(profile);
            }}
          />
        ),
      )}
      {editing === "new" ? (
        <ProfileForm profile={null} onDone={done} />
      ) : (
        <div>
          <Button
            variant="primary"
            onClick={() => {
              setEditing("new");
            }}
          >
            <Plus size={14} />
            {t("profiles.new")}
          </Button>
        </div>
      )}
      {deleting ? (
        <ConfirmDialog
          title={t("profiles.deleteTitle", { name: profileName(deleting) })}
          confirmLabel={t("profiles.delete")}
          danger
          busy={busy}
          onCancel={() => {
            setDeleting(null);
          }}
          onConfirm={() => {
            setBusy(true);
            deleteProfile(deleting.id)
              .catch((error: unknown) => {
                reportError(toAppError(error), t("profiles.deleteFailed"));
              })
              .finally(() => {
                setBusy(false);
                setDeleting(null);
              });
          }}
        >
          <p>{t("profiles.deleteText")}</p>
          {agents.length > 0 ? (
            <p className="mt-2 text-caution">
              {t("profiles.deleteAgents", { names: agents.join(", ") })}
            </p>
          ) : null}
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
