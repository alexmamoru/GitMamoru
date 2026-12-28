import { describe, expect, it } from "vitest";

import type { MergeRequestView } from "../../types/generated/MergeRequestView";
import { hasMergeConflicts, mergeBlock } from "./MergeRequestView";

const view = (
  hasConflicts: boolean,
  detailedMergeStatus: string | null,
): MergeRequestView =>
  ({
    details: { state: "opened", draft: false, hasConflicts, detailedMergeStatus },
  }) as unknown as MergeRequestView;

describe("merge status", () => {
  it("trusts the detailed status over an old has_conflicts", () => {
    // GitLab keeps has_conflicts while it checks again.
    expect(hasMergeConflicts(view(true, "unchecked").details)).toBe(false);
    expect(mergeBlock(view(true, "unchecked"))).toBe("unchecked");
    expect(mergeBlock(view(true, "mergeable"))).toBeNull();
  });

  it("reports conflicts", () => {
    expect(mergeBlock(view(true, "conflict"))).toBe("conflict");
    expect(mergeBlock(view(false, "conflict"))).toBe("conflict");
    // Without a detailed status (older GitLab, Bitbucket) has_conflicts counts.
    expect(mergeBlock(view(true, null))).toBe("conflict");
    expect(mergeBlock(view(false, null))).toBeNull();
  });

  it("shows statuses GitLab is still preparing as checking", () => {
    expect(mergeBlock(view(false, "preparing"))).toBe("checking");
    expect(mergeBlock(view(false, "approvals_syncing"))).toBe("checking");
  });
});
