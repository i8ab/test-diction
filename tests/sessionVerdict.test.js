import { describe, it, expect } from "vitest";
import {
  sessionVerdict,
  SESSION_OK,
  SESSION_STALE,
  SESSION_UNKNOWN,
} from "../src/lib/state/sessionVerdict.js";

const withStatus = (status, message = "failed") => {
  const error = new Error(message);
  error.status = status;
  return error;
};

describe("sessionVerdict", () => {
  it("is ok when the account loaded", () => {
    expect(sessionVerdict(null)).toBe(SESSION_OK);
    expect(sessionVerdict(undefined)).toBe(SESSION_OK);
  });

  it("is stale on a 401, which is the server saying there is no session", () => {
    expect(sessionVerdict(withStatus(401))).toBe(SESSION_STALE);
  });

  it("is stale on a typed no_session error even without a status", () => {
    const error = new Error("no_session");
    error.code = "no_session";
    expect(sessionVerdict(error)).toBe(SESSION_STALE);
  });

  it("never treats a network failure as a dead session", () => {
    expect(sessionVerdict(new TypeError("Failed to fetch"))).toBe(SESSION_UNKNOWN);
  });

  it("never treats a server error as a dead session", () => {
    expect(sessionVerdict(withStatus(500))).toBe(SESSION_UNKNOWN);
    expect(sessionVerdict(withStatus(503))).toBe(SESSION_UNKNOWN);
  });

  it("never treats a 403 or an unknown error shape as a dead session", () => {
    expect(sessionVerdict(withStatus(403))).toBe(SESSION_UNKNOWN);
    expect(sessionVerdict({})).toBe(SESSION_UNKNOWN);
    expect(sessionVerdict("boom")).toBe(SESSION_UNKNOWN);
  });
});
