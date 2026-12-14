import { create } from "zustand";

import type { RepositoryEntry } from "./tabs";

interface RepositoriesState {
  /** Repositories listed on the dashboard. Filled from the backend from Phase 2 on. */
  entries: RepositoryEntry[];
  setEntries: (entries: RepositoryEntry[]) => void;
}

export const useRepositories = create<RepositoriesState>((set) => ({
  entries: [],
  setEntries: (entries) => set({ entries }),
}));
