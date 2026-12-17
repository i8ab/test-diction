import { describe, it, expect, beforeEach } from "vitest";
import {
  sanitizeAccount,
  sanitizeAccounts,
  publicIdOf,
  containsCredentialFields,
} from "../lib/accountSanitize.js";

const ACCOUNT = {
  code: "ABCD2345",
  passwordHash: "f".repeat(64),
  username: "mohamed",
  name: "Mohamed",
  role: "admin",
  status: "active",
  email: "synthetic@example.test",
  progress: { srs: { w1: 3 } },
  studied: ["w1"],
  favorites: ["w2"],
  sessionId: "sess-1",
};

beforeEach(() => {
  process.env.SESSION_SECRET = "test-secret-that-is-long-enough";
});

describe("sanitizeAccount", () => {
  it("never returns the code or the password hash", () => {
    const out = sanitizeAccount(ACCOUNT);
    expect(out.code).toBeUndefined();
    expect(out.passwordHash).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain(ACCOUNT.code);
    expect(JSON.stringify(out)).not.toContain(ACCOUNT.passwordHash);
  });

  it("keeps the profile fields the UI needs", () => {
    const out = sanitizeAccount(ACCOUNT);
    expect(out.username).toBe("mohamed");
    expect(out.role).toBe("admin");
    expect(out.status).toBe("active");
    expect(out.publicId).toBeTruthy();
  });

  it("hides progress maps unless explicitly asked", () => {
    expect(sanitizeAccount(ACCOUNT).progress).toBeUndefined();
    const own = sanitizeAccount(ACCOUNT, { includePrivateProgress: true });
    expect(own.progress).toEqual(ACCOUNT.progress);
  });

  it("carries the El-Moasser questions to their owner only", () => {
    const row = {
      ...ACCOUNT,
      elMoasser: [{ id: "en:1:L1:q1", kind: "question", stem: "s" }],
      elMoasserDeleted: [{ id: "en:1:L1:q2", at: 1 }],
    };
    const own = sanitizeAccount(row, { includePrivateProgress: true });
    expect(own.elMoasser).toEqual(row.elMoasser);
    expect(own.elMoasserDeleted).toEqual(row.elMoasserDeleted);
    const other = sanitizeAccount(row);
    expect(other.elMoasser).toBeUndefined();
    expect(other.elMoasserDeleted).toBeUndefined();
  });

  it("drops unknown fields instead of passing them through", () => {
    const out = sanitizeAccount({ ...ACCOUNT, futureSecret: "leak" });
    expect(out.futureSecret).toBeUndefined();
  });

  it("gives the same account a stable public id", () => {
    expect(publicIdOf(ACCOUNT)).toBe(publicIdOf({ ...ACCOUNT }));
    expect(publicIdOf(ACCOUNT)).not.toBe(publicIdOf({ ...ACCOUNT, code: "ZZZZ9999" }));
    expect(publicIdOf(ACCOUNT)).not.toContain("ABCD2345");
  });

  it("emits no public id when no secret is configured", () => {
    delete process.env.SESSION_SECRET;
    delete process.env.PUBLIC_ID_SECRET;
    delete process.env.ACCOUNT_ID_HMAC_SECRET;
    expect(publicIdOf(ACCOUNT)).toBe("");
  });

  it("keeps public ids stable when SESSION_SECRET rotates, if a dedicated key is set", () => {
    const before = process.env.SESSION_SECRET;
    const beforeKey = process.env.ACCOUNT_ID_HMAC_SECRET;
    process.env.ACCOUNT_ID_HMAC_SECRET = "dedicated-hmac-key-0123456789";
    process.env.SESSION_SECRET = "first-session-secret-0123456789";
    const first = publicIdOf(ACCOUNT);
    process.env.SESSION_SECRET = "rotated-session-secret-9876543210";
    const afterRotation = publicIdOf(ACCOUNT);
    process.env.ACCOUNT_ID_HMAC_SECRET = beforeKey;
    if (before === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = before;
    if (beforeKey === undefined) delete process.env.ACCOUNT_ID_HMAC_SECRET;
    else process.env.ACCOUNT_ID_HMAC_SECRET = beforeKey;
    expect(first).not.toBe("");
    expect(afterRotation).toBe(first);
  });

  it("still honours the legacy PUBLIC_ID_SECRET name", () => {
    const before = process.env.PUBLIC_ID_SECRET;
    const beforeKey = process.env.ACCOUNT_ID_HMAC_SECRET;
    delete process.env.ACCOUNT_ID_HMAC_SECRET;
    process.env.PUBLIC_ID_SECRET = "legacy-public-id-key-0123456789";
    const legacy = publicIdOf(ACCOUNT);
    process.env.ACCOUNT_ID_HMAC_SECRET = "legacy-public-id-key-0123456789";
    const renamed = publicIdOf(ACCOUNT);
    process.env.PUBLIC_ID_SECRET = before;
    if (beforeKey === undefined) delete process.env.ACCOUNT_ID_HMAC_SECRET;
    else process.env.ACCOUNT_ID_HMAC_SECRET = beforeKey;
    expect(legacy).not.toBe("");
    expect(renamed).toBe(legacy);
  });

  it("handles empty and malformed input", () => {
    expect(sanitizeAccount(null)).toBeNull();
    expect(sanitizeAccount("nope")).toBeNull();
    expect(sanitizeAccounts([null, ACCOUNT, undefined])).toHaveLength(1);
    expect(sanitizeAccounts(null)).toEqual([]);
  });

  it("reports credential fields in a payload", () => {
    expect(containsCredentialFields({ code: "x" })).toBe(true);
    expect(containsCredentialFields({ passwordHash: "x" })).toBe(true);
    expect(containsCredentialFields(sanitizeAccount(ACCOUNT))).toBe(false);
  });
});

describe("leaderboard sharing", () => {
  const CARD = { sectionId: "bac-2026", verified: 12, mastered: 3, avgPct: 81, at: 1766000000000 };

  it("publishes nothing when sharing is off", () => {
    const out = sanitizeAccount({ ...ACCOUNT, leaderboardCard: CARD });
    expect(out.shareProgress).toBeUndefined();
    expect(out.leaderboardCard).toBeUndefined();
  });

  it("publishes only the clamped card when sharing is on", () => {
    const out = sanitizeAccount({ ...ACCOUNT, shareProgress: true, leaderboardCard: CARD });
    expect(out.shareProgress).toBe(true);
    expect(out.leaderboardCard).toEqual(CARD);
    // The underlying study data still never travels with a public view.
    expect(out.srsStats).toBeUndefined();
    expect(out.quizHistory).toBeUndefined();
    expect(out.code).toBeUndefined();
  });

  it("drops a card with no section and clamps absurd numbers", () => {
    const missing = sanitizeAccount({ ...ACCOUNT, shareProgress: true, leaderboardCard: { verified: 4 } });
    expect(missing.shareProgress).toBeUndefined();
    const out = sanitizeAccount({
      ...ACCOUNT,
      shareProgress: true,
      leaderboardCard: { sectionId: "s", verified: -9, mastered: 1e12, avgPct: 900, at: "x", extra: "leak" },
    });
    expect(out.leaderboardCard).toEqual({ sectionId: "s", verified: 0, mastered: 100000, avgPct: 100, at: null });
    expect(out.leaderboardCard.extra).toBeUndefined();
  });
});
