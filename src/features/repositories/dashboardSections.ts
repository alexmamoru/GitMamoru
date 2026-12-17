/** What the dashboard lists, and in which order (DASH-1..5). */
import type { RepoGroup } from "../../types/generated/RepoGroup";
import type { RepositoryRecord } from "../../types/generated/RepositoryRecord";

export type SectionKind =
  "open" | "favorites" | "group" | "recent" | "all" | "found";

export interface DashboardSection {
  key: string;
  kind: SectionKind;
  group: RepoGroup | null;
  records: RepositoryRecord[];
}

/** Repositories shown as recent. */
export const MAX_RECENT = 20;

/** Sections folded until the user opens them. */
const FOLDED = new Set<SectionKind>(["all"]);

export function isCollapsed(
  section: Pick<DashboardSection, "key" | "kind">,
  chosen: Record<string, boolean>,
): boolean {
  return chosen[section.key] ?? FOLDED.has(section.kind);
}

export function matches(
  record: RepositoryRecord,
  owner: string | null | undefined,
  query: string,
): boolean {
  const text = `${record.name}\n${record.path}\n${owner ?? ""}/${record.name}`;
  return text
    .toLocaleLowerCase()
    .includes(query.trim().toLocaleLowerCase());
}

/**
 * The sections, by name within each; recent ones latest first. A repository
 * is in every section it belongs to.
 */
export function dashboardSections(
  records: readonly RepositoryRecord[],
  groups: readonly RepoGroup[],
  openPaths: ReadonlySet<string>,
): DashboardSection[] {
  const byName = [...records].sort(
    (a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true }) ||
      a.path.localeCompare(b.path),
  );
  const recent = records
    .filter((r) => r.lastOpenedAt !== null)
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
    .slice(0, MAX_RECENT);
  const section = (
    kind: SectionKind,
    list: RepositoryRecord[],
    group: RepoGroup | null = null,
  ): DashboardSection => ({
    key: group ? `group-${String(group.id)}` : kind,
    kind,
    group,
    records: list,
  });
  return [
    section(
      "open",
      byName.filter((r) => openPaths.has(r.path)),
    ),
    section(
      "favorites",
      byName.filter((r) => r.favorite),
    ),
    ...groups.map((group) =>
      section(
        "group",
        byName.filter((r) => r.groupId === group.id),
        group,
      ),
    ),
    section("recent", recent),
    section("all", byName),
  ];
}
