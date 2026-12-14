import { useTranslation } from "react-i18next";

/**
 * Marks a control or area as not implemented yet and names the development
 * phase that delivers it (UI-17). Removed from each feature as it lands.
 */
export function PhaseBadge({ phase }: { phase: number }) {
  const { t } = useTranslation();
  return (
    <span
      className="shrink-0 rounded border border-subtle px-1 text-[10px] font-medium uppercase leading-4 tracking-wide text-muted"
      title={t("common.unavailable", { phase })}
    >
      {t("common.phase", { phase })}
    </span>
  );
}

/** Marks development-only sample data so it is never mistaken for real data. */
export function DevBadge() {
  const { t } = useTranslation();
  return (
    <span className="shrink-0 rounded bg-danger px-1 text-[10px] font-semibold uppercase leading-4 tracking-wide text-accent-contrast">
      {t("common.devFixture")}
    </span>
  );
}
