import { describe, expect, it } from "vitest";

import { tokenPageUrl } from "./gitlab";

describe("GitLab token page", () => {
  it("asks for an api token named GitMamoru on the right instance", () => {
    expect(tokenPageUrl("https://gitlab.com/")).toBe(
      "https://gitlab.com/-/user_settings/personal_access_tokens?name=GitMamoru&scopes=api,read_user",
    );
    expect(tokenPageUrl("code.example.org")).toMatch(
      /^https:\/\/code\.example\.org\/-\/user_settings/,
    );
    expect(tokenPageUrl("")).toMatch(/^https:\/\/gitlab\.com\//);
    expect(tokenPageUrl("https://code.example.org", "legacy")).toBe(
      "https://code.example.org/-/profile/personal_access_tokens?name=GitMamoru&scopes=api,read_user",
    );
  });
});
