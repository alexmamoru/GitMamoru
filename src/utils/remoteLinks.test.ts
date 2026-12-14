import { describe, expect, it } from "vitest";

import { branchWebUrl, commitWebUrl, repositoryWebUrl } from "./remoteLinks";

describe("remote links", () => {
  it("turns remote URLs into web pages without credentials", () => {
    expect(repositoryWebUrl("git@gitlab.example.com:group/project.git")).toBe(
      "https://gitlab.example.com/group/project",
    );
    expect(
      repositoryWebUrl("ssh://git@gitlab.example.com:2222/a/b/c.git"),
    ).toBe("https://gitlab.example.com/a/b/c");
    expect(
      repositoryWebUrl(
        "https://user:secret@github.com/alexmamoru/GitMamoru.git/",
      ),
    ).toBe("https://github.com/alexmamoru/GitMamoru");
    expect(repositoryWebUrl("/srv/git/repo.git")).toBeNull();
    expect(repositoryWebUrl("file:///srv/git/repo.git")).toBeNull();
  });

  it("uses the GitHub or GitLab layout", () => {
    expect(branchWebUrl("https://github.com/a/b", "feature/x")).toBe(
      "https://github.com/a/b/tree/feature/x",
    );
    expect(branchWebUrl("https://code.example/a/b", "#324869")).toBe(
      "https://code.example/a/b/-/tree/%23324869",
    );
    expect(commitWebUrl("https://code.example/a/b", "abc")).toBe(
      "https://code.example/a/b/-/commit/abc",
    );
    expect(commitWebUrl("https://github.com/a/b", "abc")).toBe(
      "https://github.com/a/b/commit/abc",
    );
  });
});
