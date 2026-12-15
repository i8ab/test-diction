import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import {
  verifyPasswordServer,
  hashPasswordServer,
  isCurrentHash,
} from "../lib/passwordVerify.js";

const CODE = "ABCD2345";

describe("scrypt password hashing", () => {
  it("round-trips a password and reports no upgrade needed", () => {
    const hash = hashPasswordServer("correct horse battery");
    expect(isCurrentHash(hash)).toBe(true);
    expect(verifyPasswordServer("correct horse battery", CODE, hash)).toEqual({
      ok: true,
      needsUpgrade: false,
    });
  });

  it("uses a fresh salt every time", () => {
    const a = hashPasswordServer("same password");
    const b = hashPasswordServer("same password");
    expect(a).not.toBe(b);
    expect(verifyPasswordServer("same password", CODE, a).ok).toBe(true);
    expect(verifyPasswordServer("same password", CODE, b).ok).toBe(true);
  });

  it("is not a plain digest of the code and password", () => {
    const hash = hashPasswordServer("pw-123456");
    const naive = crypto
      .createHash("sha256")
      .update(`${CODE}::pw-123456`)
      .digest("hex");
    expect(hash).not.toContain(naive);
  });

  it("rejects a wrong password", () => {
    const hash = hashPasswordServer("right-password");
    expect(verifyPasswordServer("wrong-password", CODE, hash).ok).toBe(false);
  });

  it("rejects a malformed scrypt verifier instead of throwing", () => {
    expect(verifyPasswordServer("x", CODE, "scrypt$1$notbase64$alsonot").ok).toBe(false);
    expect(verifyPasswordServer("x", CODE, "scrypt$1$").ok).toBe(false);
  });
});

describe("legacy verifier compatibility", () => {
  it("accepts the old canonical sha256(code::password) and asks for an upgrade", () => {
    const legacy = crypto
      .createHash("sha256")
      .update(`${CODE}::secret1`)
      .digest("hex");
    expect(verifyPasswordServer("secret1", CODE, legacy)).toEqual({
      ok: true,
      needsUpgrade: true,
    });
  });

  it("accepts older salt layouts and asks for an upgrade", () => {
    const legacy = crypto
      .createHash("sha256")
      .update(`${CODE}:secret1`)
      .digest("hex");
    expect(verifyPasswordServer("secret1", CODE, legacy)).toEqual({
      ok: true,
      needsUpgrade: true,
    });
  });

  it("accepts a PBKDF2 verifier", () => {
    const pbkdf2 = crypto.pbkdf2Sync("secret2", CODE, 10000, 32, "sha256").toString("hex");
    expect(verifyPasswordServer("secret2", CODE, pbkdf2).ok).toBe(true);
  });

  it("accepts an uppercase hex verifier", () => {
    const legacy = crypto
      .createHash("sha256")
      .update(`${CODE}::mixed`)
      .digest("hex")
      .toUpperCase();
    expect(verifyPasswordServer("mixed", CODE, legacy).ok).toBe(true);
  });

  it("never matches when the stored verifier is missing", () => {
    expect(verifyPasswordServer("anything", CODE, "").ok).toBe(false);
    expect(verifyPasswordServer("anything", CODE, null).ok).toBe(false);
  });
});
