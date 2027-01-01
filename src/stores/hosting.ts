/**
 * Accounts of every provider and their state (GL-ACC-1..8, PRV-1), and what
 * the providers know of open repositories. Tokens never reach here.
 */
import { create } from "zustand";

import { ipc, toAppError } from "../services/ipc";
import type { Account } from "../types/generated/Account";
import type { AccountStatus } from "../types/generated/AccountStatus";
import type { ProviderKind } from "../types/generated/ProviderKind";
import type { RepoHosting } from "../types/generated/RepoHosting";
import { notifySuccess, reportError } from "./notifications";

export interface NewAccount {
  provider: ProviderKind;
  instanceUrl: string;
  /** The e-mail Bitbucket's API signs in with; `null` elsewhere. */
  login: string | null;
  token: string;
  sessionOnly: boolean;
}

interface HostingStore {
  /** By repository path: its remotes on connected servers and its project. */
  repos: Record<string, RepoHosting | undefined>;
  loadRepo: (path: string) => Promise<void>;
  accounts: Account[];
  /** By account id; `undefined` while being checked. */
  status: Record<number, AccountStatus | undefined>;
  keyring: boolean | null;
  load: () => Promise<void>;
  check: (id: number) => Promise<void>;
  add: (account: NewAccount) => Promise<Account>;
  remove: (id: number) => Promise<void>;
}

export const useHosting = create<HostingStore>((set, get) => ({
  repos: {},
  loadRepo: async (path) => {
    try {
      const repo = await ipc.hostingRepo(path);
      set((state) => ({ repos: { ...state.repos, [path]: repo } }));
    } catch {
      // Local work never depends on a provider (GL-API-9).
    }
  },
  accounts: [],
  status: {},
  keyring: null,
  load: async () => {
    const [accounts, keyring] = await Promise.all([
      ipc.hostingAccounts(),
      ipc.hostingKeyringAvailable(),
    ]);
    set({ accounts, keyring });
    for (const account of accounts) void get().check(account.id);
  },
  check: async (id) => {
    set((state) => ({ status: { ...state.status, [id]: undefined } }));
    try {
      const status = await ipc.hostingAccountStatus(id);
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
  add: async ({ provider, instanceUrl, login, token, sessionOnly }) => {
    const account = await ipc.hostingAccountAdd(
      provider,
      instanceUrl,
      login,
      token,
      sessionOnly,
    );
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
    await ipc.hostingAccountRemove(id);
    set((state) => ({ accounts: state.accounts.filter((a) => a.id !== id) }));
    for (const path of Object.keys(get().repos)) void get().loadRepo(path);
  },
}));

/** The provider of a repository's linked project, if it has one. */
export function useLinkedProvider(path: string): ProviderKind | undefined {
  return useHosting((state) => state.repos[path]?.link?.provider);
}

/** The provider's project a repository belongs to, if it is known. */
export function linkOf(path: string) {
  return useHosting.getState().repos[path]?.link ?? null;
}

/**
 * Changes something in the linked project, says how it went and calls
 * `reload` in either case. `null` when it failed.
 */
export async function changeHosted<T>(
  path: string,
  work: (account: number, project: string) => Promise<T>,
  done: string | null,
  failed: string,
  reload: () => void,
): Promise<T | null> {
  try {
    const link = linkOf(path);
    if (!link) throw new Error("not linked");
    const result = await work(link.accountId, link.project.id);
    if (done) notifySuccess(done);
    return result;
  } catch (error) {
    reportError(toAppError(error), failed);
    return null;
  } finally {
    reload();
  }
}
