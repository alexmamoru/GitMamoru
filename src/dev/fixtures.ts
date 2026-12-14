/**
 * DEVELOPMENT-ONLY sample data. These entries are not repositories and no Git
 * command is ever run for them. They exist so the Phase 1 shell (tabs,
 * workspace layout) can be exercised before repositories can be opened.
 *
 * This module must only be loaded behind `import.meta.env.DEV`, so it is not
 * part of release builds. Remove it when Phase 2 provides real repositories.
 */
import type { RepositoryEntry } from "../stores/tabs";

export const FIXTURE_REPOSITORIES: RepositoryEntry[] = [
  { path: "/dev-fixture/alpha", name: "fixture-alpha", branch: "main", fixture: true },
  { path: "/dev-fixture/beta", name: "fixture-beta", branch: "feature/sample", fixture: true },
  { path: "/dev-fixture/gamma", name: "fixture-gamma", branch: null, fixture: true },
];
