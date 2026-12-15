import { describe, expect, it } from "vitest";

import { taskLinks, trackerPattern, validTemplate } from "./trackers";

const tracker = {
  name: "Tracker",
  pattern: "#(\\d{6,})",
  url: "https://tracker.example.org/tasks/{id}",
};

describe("taskLinks", () => {
  it("finds the task ids of a title and makes their links", () => {
    expect(
      taskLinks("#123456 - #98765 - Fix the menu #123456", [tracker]),
    ).toEqual([
      {
        tracker: "Tracker",
        id: "123456",
        url: "https://tracker.example.org/tasks/123456",
      },
    ]);
  });
  it("takes the whole match without a group, and encodes it", () => {
    const jira = {
      name: "Jira",
      pattern: "[A-Z]+-\\d+",
      url: "https://j/{id}",
    };
    expect(
      taskLinks("feature/ABC-12 and ABC-13", [jira]).map((l) => l.id),
    ).toEqual(["ABC-12", "ABC-13"]);
    const odd = { name: "X", pattern: "id=(\\S+)", url: "https://x/?q={id}" };
    expect(taskLinks("id=a&b", [odd])[0]?.url).toBe("https://x/?q=a%26b");
  });
  it("leaves out trackers that are not usable", () => {
    expect(taskLinks("#123456", [{ ...tracker, pattern: "(" }])).toEqual([]);
    expect(taskLinks("#123456", [{ ...tracker, url: "tracker/{id}" }])).toEqual([]);
    expect(taskLinks("#123456", [{ ...tracker, pattern: "x*" }])).toEqual([]);
    expect(trackerPattern("")).toBeNull();
    expect(validTemplate("https://g/{id}")).toBe(true);
    expect(validTemplate("https://g/")).toBe(false);
  });
});
