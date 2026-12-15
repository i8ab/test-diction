import { describe, expect, it } from "vitest";
import { describeReadiness, summarizeAccounts } from "../scripts/release/account-readiness.mjs";
import { buildSeededAccount } from "../scripts/release/seed-admin-password.mjs";
import { hashPasswordServer } from "../lib/passwordVerify.js";

// Synthetic rows only. The codes and hashes here exist so the test can prove
// they never appear in any output.
const rows = [
  { code: "CODE-ADMIN-1", data: { code: "CODE-ADMIN-1", role: "admin", status: "active", socialId: "google-1" } },
  { code: "CODE-ADMIN-2", data: { code: "CODE-ADMIN-2", role: "admin", status: "active" } },
  { code: "CODE-USER-1", data: { code: "CODE-USER-1", role: "student", status: "active", passwordHash: "scrypt$deadbeef" } },
  { code: "CODE-USER-2", data: { code: "CODE-USER-2", role: "student", status: "blocked" } },
  { code: "CODE-USER-3", data: { code: "CODE-USER-3", role: "teacher", status: "active", socialId: "google-3" } },
];

describe("account readiness check", () => {
  it("counts accounts by factor without exposing identifiers", () => {
    const counts = summarizeAccounts(rows);
    expect(counts).toMatchObject({
      total: 5,
      usablePassword: 1,
      passwordIsCode: 0,
      googleLinked: 0,
      socialUnknownProvider: 2,
      noFactor: 2,
      admins: 2,
      adminsWithoutUsableFactor: 2,
      blocked: 1,
    });
    const text = JSON.stringify(counts) + describeReadiness(counts).join("\n");
    for (const secretish of ["CODE-ADMIN-1", "CODE-ADMIN-2", "CODE-USER-1", "CODE-USER-2", "CODE-USER-3", "scrypt$deadbeef", "google-1"]) {
      expect(text).not.toContain(secretish);
    }
  });

  it("accepts a flat array of account objects", () => {
    const counts = summarizeAccounts([
      { role: "student", passwordHash: hashPasswordServer("chosen-password-1") },
      { role: "student" },
    ]);
    expect(counts.total).toBe(2);
    expect(counts.usablePassword).toBe(1);
    expect(counts.noFactor).toBe(1);
  });

  it("accepts an object wrapping an accounts array", () => {
    const counts = summarizeAccounts({ accounts: rows });
    expect(counts.total).toBe(5);
  });

  it("returns zeroes for empty or unusable input", () => {
    for (const payload of [null, undefined, {}, [], "nope"]) {
      const counts = summarizeAccounts(payload);
      expect(counts.total).toBe(0);
      expect(counts.noFactor).toBe(0);
    }
  });

  it("flags a stored password that is the account code as unusable", () => {
    const counts = summarizeAccounts([
      { code: "ABC123", role: "admin", passwordHash: hashPasswordServer("ABC123") },
    ]);
    expect(counts.passwordIsCode).toBe(1);
    expect(counts.usablePassword).toBe(0);
    expect(counts.adminsWithoutUsableFactor).toBe(1);
  });

  it("counts a social id with no provider as unknown, not usable", () => {
    const counts = summarizeAccounts([{ role: "student", socialId: "1234567890" }]);
    expect(counts.googleLinked).toBe(0);
    expect(counts.socialUnknownProvider).toBe(1);
  });

  it("counts a social id explicitly marked google as linked", () => {
    const counts = summarizeAccounts([{ role: "student", socialId: "1234567890", socialProvider: "google" }]);
    expect(counts.googleLinked).toBe(1);
    expect(counts.socialUnknownProvider).toBe(0);
  });

  it("seeds a verifiable password and keeps the rest of the account intact", () => {
    const existing = { code: "ADMIN1", name: "Owner", role: "admin", status: "active", words: 3 };
    const seeded = buildSeededAccount(existing, "chosen-password-1", "2026-01-01T00:00:00.000Z");
    expect(seeded.name).toBe("Owner");
    expect(seeded.words).toBe(3);
    expect(seeded.passwordSetAt).toBe("2026-01-01T00:00:00.000Z");
    expect(JSON.stringify(seeded)).not.toContain("chosen-password-1");
    const { verifyPasswordServer } = require("../lib/passwordVerify.js");
    expect(verifyPasswordServer("chosen-password-1", "ADMIN1", seeded.passwordHash).ok).toBe(true);
    expect(verifyPasswordServer("wrong-password", "ADMIN1", seeded.passwordHash).ok).toBe(false);
  });

  it("refuses to seed a password equal to the account code or a short one", () => {
    const existing = { code: "ADMIN-CODE-1", role: "admin" };
    expect(() => buildSeededAccount(existing, "ADMIN-CODE-1")).toThrow(/account code/i);
    expect(() => buildSeededAccount(existing, "short")).toThrow(/at least 8/i);
  });

  it("warns when an admin has no independent factor", () => {
    const lines = describeReadiness(summarizeAccounts(rows));
    expect(lines.join(" ")).toMatch(/at least one admin has no usable factor/i);
    expect(lines.join(" ")).toMatch(/Admin Panel/i);
  });

  it("says nothing about resets when every account has a factor", () => {
    const lines = describeReadiness(
      summarizeAccounts([{ role: "admin", passwordHash: "x" }, { role: "student", socialId: "g" }])
    );
    expect(lines.join(" ")).not.toMatch(/cannot sign in after the cutover/i);
  });
});
