import { describe, it, expect } from "vitest";
import { CONFLICT_ATTEMPTS, conflictDelayMs, nextFlushDelayMs } from "./writeBackoff";

describe("retrying a cloud write", () => {
  it("backs off exponentially instead of ten flat 50ms tries", () => {
    const noJitter = () => 0;
    expect(conflictDelayMs(0, noJitter)).toBe(150);
    expect(conflictDelayMs(1, noJitter)).toBe(300);
    expect(conflictDelayMs(2, noJitter)).toBe(600);
    expect(conflictDelayMs(9, noJitter)).toBe(1200); // capped
    expect(CONFLICT_ATTEMPTS).toBeLessThan(10);
  });

  it("waits out a rate limit instead of knocking inside its window", () => {
    expect(nextFlushDelayMs({ status: 429, retryAfter: 60 })).toBe(60000);
    expect(nextFlushDelayMs({ status: 429 })).toBe(60000);
    expect(nextFlushDelayMs({ status: 429, payload: { retryAfter: 30 } })).toBe(30000);
    // an ordinary failure keeps the short backoff
    expect(nextFlushDelayMs({ status: 500 }, 4000)).toBe(4000);
    expect(nextFlushDelayMs(new Error("network"), 4000)).toBe(4000);
  });
});
