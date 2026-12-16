import i18n from "i18next";
import { beforeAll, describe, expect, it } from "vitest";

import en from "../i18n/locales/en.json";
import { headLabel, operationLabel } from "./git";

beforeAll(async () => {
  await i18n.init({ lng: "en", resources: { en: { translation: en } } });
});

describe("git labels", () => {
  it("describes each kind of HEAD", () => {
    const t = i18n.t.bind(i18n);
    expect(headLabel({ kind: "branch", name: "main", oid: "abc" }, t)).toBe("main");
    expect(headLabel({ kind: "detached", oid: "0123456789abcdef" }, t)).toBe("detached at 0123456");
    expect(headLabel({ kind: "unborn", name: "trunk" }, t)).toBe("trunk (no commits yet)");
  });

  it("describes operations in progress", () => {
    const t = i18n.t.bind(i18n);
    expect(operationLabel({ kind: "merge" }, t)).toBe("Merge in progress");
    expect(operationLabel({ kind: "rebase", step: 2, total: 5, interactive: true, branch: "feature" }, t)).toBe(
      "Rebase in progress (step 2 of 5)",
    );
    expect(operationLabel({ kind: "rebase", step: null, total: null, interactive: false, branch: null }, t)).toBe(
      "Rebase in progress",
    );
  });
});
