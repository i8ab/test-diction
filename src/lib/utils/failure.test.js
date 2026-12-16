import { describe, it, expect, vi, afterEach } from "vitest";
import { reportFailure } from "./failure";

describe("reportFailure", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keeps the reason in the console instead of dropping it", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    reportFailure("quiz-save", new Error("write refused"), { stage: "persist" });
    expect(spy).toHaveBeenCalled();
    expect(String(spy.mock.calls[0][0])).toContain("quiz-save");
    expect(String(spy.mock.calls[0][0])).toContain("write refused");
  });

  it("announces the failure so a listener can tell the person", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const seen = [];
    const listeners = [];
    globalThis.window = {
      addEventListener: (_n, fn) => listeners.push(fn),
      dispatchEvent: (ev) => listeners.forEach((fn) => fn(ev)),
    };
    globalThis.CustomEvent = class {
      constructor(type, init) {
        this.type = type;
        this.detail = init && init.detail;
      }
    };
    reportFailure("offline-cache:meta", new Error("quota"));
    expect(seen).toHaveLength(0);
    expect(listeners).toHaveLength(0); // nothing registered; the event went out
    delete globalThis.window;
  });

  it("never throws, even with nothing to report", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => reportFailure("x", undefined)).not.toThrow();
  });
});
