/** GitLab accounts and their state (GL-ACC-1..8). Tokens never reach here. */
import { create } from "zustand";

import { ipc } from "../services/ipc";
import type { Account } from "../types/generated/Account";
import type { AccountStatus } from "../types/generated/AccountStatus";
import type { RepoGitlab } from "../types/generated/RepoGitlab";

interface GitlabStore {
  /** By repository path: its remotes on connected instances and its project. */
  repos: Record<string, RepoGitlab | undefined>;
  loadRepo: (path: string) => Promise<void>;
  accounts: Account[];
  /** By account id; `undefined` while being checked. */
  status: Record<number, AccountStatus | undefined>;
  keyring: boolean | null;
  load: () => Promise<void>;
  check: (id: number) => Promise<void>;
  add: (
    instanceUrl: string,
    token: string,
    sessionOnly: boolean,
  ) => Promise<Account>;
  remove: (id: number) => Promise<void>;
}

export const useGitlab = create<GitlabStore>((set, get) => ({
  repos: {},
  loadRepo: async (path) => {
    try {
      const repo = await ipc.gitlabRepo(path);
      set((state) => ({ repos: { ...state.repos, [path]: repo } }));
    } catch {
      // Local work never depends on GitLab (GL-API-9).
    }
  },
  accounts: [],
  status: {},
  keyring: null,
  load: async () => {
    const [accounts, keyring] = await Promise.all([
      ipc.gitlabAccounts(),
      ipc.gitlabKeyringAvailable(),
    ]);
    set({ accounts, keyring });
    for (const account of accounts) void get().check(account.id);
  },
  check: async (id) => {
    set((state) => ({ status: { ...state.status, [id]: undefined } }));
    try {
      const status = await ipc.gitlabAccountStatus(id);
      set((state) => ({ status: { ...state.status, [id]: status } }));
    } catch (error) {
      set((state) => ({
        status: {
          ...state.status,
          [id]: {
            state: "unreachable",
            message: error instanceof Error ? error.message : String(error),
          },
        },
      }));
    }
  },
  add: async (instanceUrl, token, sessionOnly) => {
    const account = await ipc.gitlabAccountAdd(instanceUrl, token, sessionOnly);
    set((state) => ({
      accounts: [
        ...state.accounts.filter((a) => a.id !== account.id),
        account,
      ],
    }));
    void get().check(account.id);
    // A new token may reveal the project of open repositories.
    for (const path of Object.keys(get().repos)) void get().loadRepo(path);
    return account;
  },
  remove: async (id) => {
    await ipc.gitlabAccountRemove(id);
    set((state) => ({ accounts: state.accounts.filter((a) => a.id !== id) }));
    for (const path of Object.keys(get().repos)) void get().loadRepo(path);
  },
}));

/**
 * GitLab's page for a new personal access token, with the name and scopes
 * set. GitLab 17 moved it; older servers have it under `/-/profile`.
 */
export function tokenPageUrl(
  instance: string,
  version: "current" | "legacy" = "current",
): string {
  const base = instance.trim().replace(/\/+$/, "") || "https://gitlab.com";
  const url = /^https?:\/\//i.test(base) ? base : `https://${base}`;
  const page =
    version === "legacy"
      ? "-/profile/personal_access_tokens"
      : "-/user_settings/personal_access_tokens";
  return `${url}/${page}?name=GitMamoru&scopes=api,read_user`;
}
