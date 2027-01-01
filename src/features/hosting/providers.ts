/**
 * What the interface knows of each provider (PRV-2, PRV-3): its name, the
 * integrations it is offered as in the settings, how a token is made, and
 * which features it has. The backend refuses what a provider lacks; this
 * table hides or disables it first, with the reason.
 */
import type { Account } from "../../types/generated/Account";
import type { ProviderKind } from "../../types/generated/ProviderKind";

export const PROVIDER_NAMES: Record<ProviderKind, string> = {
  gitlab: "GitLab",
  github: "GitHub",
  bitbucket: "Bitbucket",
};

/** The provider's name; GitLab's when not known (accounts made before 1.1). */
export function providerName(provider: ProviderKind | null | undefined) {
  return PROVIDER_NAMES[provider ?? "gitlab"];
}

/** The features a provider has. */
export interface Capabilities {
  /** Groups inside groups (GitLab's subgroups). */
  nestedGroups: boolean;
  /** Merge request assignees. */
  assignees: boolean;
  /** Labels on merge requests. */
  requestLabels: boolean;
  /** Reopening a closed merge request. */
  reopen: boolean;
  /** Taking an approval back. */
  unapprove: boolean;
  /** The merge method is chosen per merge (not set by the project). */
  mergeMethod: boolean;
  /** Issues are confidential, have due dates. */
  issueExtras: boolean;
  /** Releases. */
  releases: boolean;
  /** Starting a manual CI job. */
  playJob: boolean;
  /** Cancelling a single CI job. */
  cancelJob: boolean;
  /** Retrying a CI run, and a single job. */
  retryRun: boolean;
  retryJob: boolean;
  /** Commit authors' pictures by e-mail. */
  authorAvatars: boolean;
}

export const CAPABILITIES: Record<ProviderKind, Capabilities> = {
  gitlab: {
    nestedGroups: true,
    assignees: true,
    requestLabels: true,
    unapprove: true,
    reopen: true,
    mergeMethod: false,
    issueExtras: true,
    releases: true,
    cancelJob: true,
    retryRun: true,
    retryJob: true,
    playJob: true,
    authorAvatars: true,
  },
  github: {
    nestedGroups: false,
    assignees: true,
    requestLabels: true,
    unapprove: false,
    reopen: true,
    mergeMethod: true,
    issueExtras: false,
    releases: true,
    cancelJob: false,
    retryRun: true,
    retryJob: true,
    playJob: false,
    authorAvatars: false,
  },
  bitbucket: {
    nestedGroups: false,
    assignees: false,
    requestLabels: false,
    unapprove: true,
    reopen: false,
    mergeMethod: true,
    issueExtras: false,
    releases: false,
    cancelJob: false,
    retryRun: false,
    retryJob: false,
    playJob: false,
    authorAvatars: false,
  },
};

/** What a provider can do; GitLab's until it is known which one it is. */
export function capabilities(
  provider: ProviderKind | null | undefined,
): Capabilities {
  return CAPABILITIES[provider ?? "gitlab"];
}

/** An entry of Settings > Integrations. */
export type IntegrationId =
  | "gitlab"
  | "gitlabSelf"
  | "github"
  | "githubEnterprise"
  | "bitbucket";

export interface Integration {
  id: IntegrationId;
  provider: ProviderKind;
  /** The cloud service's address; `null` for a server the user names. */
  instance: string | null;
  /** What a token looks like, as the field's placeholder. */
  tokenPlaceholder: string;
  /** The API signs in with an e-mail and the token (Bitbucket). */
  needsLogin: boolean;
  /** Offered in this build: a provider shows up once it fully works (RULE-6). */
  available: boolean;
}

export const INTEGRATIONS: Integration[] = [
  {
    id: "gitlab",
    provider: "gitlab",
    instance: "https://gitlab.com",
    tokenPlaceholder: "glpat-…",
    needsLogin: false,
    available: true,
  },
  {
    id: "gitlabSelf",
    provider: "gitlab",
    instance: null,
    tokenPlaceholder: "glpat-…",
    needsLogin: false,
    available: true,
  },
  {
    id: "github",
    provider: "github",
    instance: "https://github.com",
    tokenPlaceholder: "github_pat_… / ghp_…",
    needsLogin: false,
    available: true,
  },
  {
    id: "githubEnterprise",
    provider: "github",
    instance: null,
    tokenPlaceholder: "github_pat_… / ghp_…",
    needsLogin: false,
    available: true,
  },
  {
    id: "bitbucket",
    provider: "bitbucket",
    instance: "https://bitbucket.org",
    tokenPlaceholder: "ATATT…",
    needsLogin: true,
    available: true,
  },
];

export function integration(id: IntegrationId): Integration {
  const found = INTEGRATIONS.find((entry) => entry.id === id);
  if (!found) throw new Error(`unknown integration ${id}`);
  return found;
}

function bare(url: string) {
  return url.trim().replace(/\/+$/, "").toLowerCase();
}

/** The settings entry an account belongs to. */
export function integrationOf(account: Account): IntegrationId {
  const cloud = INTEGRATIONS.find(
    (entry) =>
      entry.provider === account.provider &&
      entry.instance !== null &&
      bare(entry.instance) === bare(account.instanceUrl),
  );
  if (cloud) return cloud.id;
  return account.provider === "github" ? "githubEnterprise" : "gitlabSelf";
}

function base(instance: string, fallback: string) {
  const trimmed = instance.trim().replace(/\/+$/, "") || fallback;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/**
 * The provider's page for a new token, with the name and scopes set where
 * the provider takes them. GitLab 17 moved its page; older servers have it
 * under `/-/profile` (`legacy`).
 */
export function tokenPageUrl(
  provider: ProviderKind,
  instance: string,
  legacy = false,
): string {
  switch (provider) {
    case "gitlab": {
      const page = legacy
        ? "-/profile/personal_access_tokens"
        : "-/user_settings/personal_access_tokens";
      return `${base(instance, "https://gitlab.com")}/${page}?name=GitMamoru&scopes=api,read_user`;
    }
    case "github":
      return `${base(instance, "https://github.com")}/settings/tokens/new?description=GitMamoru&scopes=repo,workflow,read:org`;
    case "bitbucket":
      return "https://id.atlassian.com/manage-profile/security/api-tokens";
  }
}

/** The scopes or permissions a token needs, as the form lists them. */
export const TOKEN_SCOPES: Record<ProviderKind, string[]> = {
  gitlab: ["api", "read_user"],
  github: ["repo", "workflow", "read:org"],
  bitbucket: [
    "read:user:bitbucket",
    "read:workspace:bitbucket",
    "read:repository:bitbucket",
    "write:repository:bitbucket",
    "read:pullrequest:bitbucket",
    "write:pullrequest:bitbucket",
    "read:issue:bitbucket",
    "write:issue:bitbucket",
    "read:pipeline:bitbucket",
    "write:pipeline:bitbucket",
  ],
};

/** How a merge request is referred to: `!12` on GitLab, `#12` elsewhere. */
export function requestRef(
  provider: ProviderKind | null | undefined,
  iid: number,
): string {
  return `${provider === "github" || provider === "bitbucket" ? "#" : "!"}${String(iid)}`;
}
