import { describe, expect, it } from "vitest";

import {
  integrationOf,
  tokenPageUrl,
} from "../features/hosting/providers";
import type { Account } from "../types/generated/Account";

describe("token pages", () => {
  it("asks GitLab for an api token named GitMamoru on the right instance", () => {
    expect(tokenPageUrl("gitlab", "https://gitlab.com/")).toBe(
      "https://gitlab.com/-/user_settings/personal_access_tokens?name=GitMamoru&scopes=api,read_user",
    );
    expect(tokenPageUrl("gitlab", "code.example.org")).toMatch(
      /^https:\/\/code\.example\.org\/-\/user_settings/,
    );
    expect(tokenPageUrl("gitlab", "")).toMatch(/^https:\/\/gitlab\.com\//);
    expect(tokenPageUrl("gitlab", "https://code.example.org", true)).toBe(
      "https://code.example.org/-/profile/personal_access_tokens?name=GitMamoru&scopes=api,read_user",
    );
  });

  it("opens GitHub's and Atlassian's token pages", () => {
    expect(tokenPageUrl("github", "")).toMatch(
      /^https:\/\/github\.com\/settings\/tokens\/new\?description=GitMamoru&scopes=repo,workflow/,
    );
    expect(tokenPageUrl("github", "ghe.example.org")).toMatch(
      /^https:\/\/ghe\.example\.org\/settings\/tokens\/new/,
    );
    expect(tokenPageUrl("bitbucket", "")).toMatch(/^https:\/\/id\.atlassian\.com\//);
  });
});

describe("integrations", () => {
  const account = (provider: Account["provider"], instanceUrl: string) =>
    ({ provider, instanceUrl }) as Account;
  it("puts cloud accounts and self-hosted ones apart", () => {
    expect(integrationOf(account("gitlab", "https://gitlab.com"))).toBe("gitlab");
    expect(integrationOf(account("gitlab", "https://code.example.org"))).toBe(
      "gitlabSelf",
    );
    expect(integrationOf(account("github", "https://github.com/"))).toBe("github");
    expect(integrationOf(account("github", "https://ghe.example.org"))).toBe(
      "githubEnterprise",
    );
    expect(integrationOf(account("bitbucket", "https://bitbucket.org"))).toBe(
      "bitbucket",
    );
  });
});
