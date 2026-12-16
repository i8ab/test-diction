import { describe, it, expect } from "vitest";
import { PROGRESS_KEYS } from "./storage";
import { mergeLearningProgress } from "../../../lib/progressMerge";

describe("a finished quiz reaches the server", () => {
  it("carries quizHistory in the progress patch", () => {
    // The quiz count is read back from this list. While it was missing from
    // PROGRESS_KEYS the save returned 200 and stored nothing, so every session
    // started from zero and no quiz achievement could ever be crossed.
    expect(PROGRESS_KEYS).toContain("quizHistory");
  });

  it("unions quiz history across devices instead of replacing it", () => {
    const prev = { quizHistory: [{ id: "a", at: 100 }, { id: "b", at: 200 }] };
    const incoming = { quizHistory: [{ id: "b", at: 200 }, { id: "c", at: 300 }] };
    const merged = mergeLearningProgress(prev, incoming);
    expect(merged.quizHistory.map((q) => q.id)).toEqual(["a", "b", "c"]);
  });

  it("never lets a shorter list erase a stored session", () => {
    const prev = { quizHistory: [{ id: "a", at: 100 }] };
    const merged = mergeLearningProgress(prev, { quizHistory: [] });
    expect(merged.quizHistory).toHaveLength(1);
  });
});

describe("the stored quiz list comes back to the client", () => {
  it("travels with the account row's private progress", async () => {
    const { sanitizeAccount } = await import("../../../lib/accountSanitize.js");
    const row = {
      publicId: "abc",
      username: "u",
      quizHistory: [{ id: "a", at: 1 }],
      achievements: ["quiz_1"],
    };
    const sent = sanitizeAccount(row, { includePrivateProgress: true });
    expect(sent.quizHistory).toHaveLength(1);
  });
});
