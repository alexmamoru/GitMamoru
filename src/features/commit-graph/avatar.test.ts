import { describe, expect, it } from "vitest";

import { hash, identiconCells, initials } from "./avatar";

describe("avatars", () => {
  it("hashes deterministically", () => {
    expect(hash("ann@example.org")).toBe(hash("ann@example.org"));
    expect(hash("ann@example.org")).not.toBe(hash("bob@example.org"));
  });

  it("builds mirrored identicons", () => {
    const cells = identiconCells("ann@example.org");
    expect(cells).toHaveLength(5);
    for (const row of cells) expect(row).toEqual([...row].reverse());
    expect(identiconCells("ann@example.org")).toEqual(cells);
  });

  it("takes initials of the first and last word", () => {
    expect(initials("Ann Lee")).toBe("AL");
    expect(initials("Nikolai Rimsky Korsakov")).toBe("NK");
    expect(initials("ann")).toBe("A");
    expect(initials("  ")).toBe("");
    expect(initials("Ölga Ünal")).toBe("ÖÜ");
  });
});
