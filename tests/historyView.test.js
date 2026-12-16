import { describe, it, expect } from "vitest";
import { resolveHistoryView } from "../src/lib/utils/historyView.js";

describe("resolveHistoryView", () => {
  it("keeps the section the person is looking at, not the one in the entry", () => {
    const entry = { authStage: "in", section: "en-ar" };
    const view = resolveHistoryView(entry, { signedIn: true, liveSection: "ar-ar" });
    expect(view.section).toBe("ar-ar");
    expect(view.stage).toBe("in");
  });

  it("still restores the modals the entry recorded", () => {
    const view = resolveHistoryView(
      { authStage: "in", showAccount: true, showAdd: false, section: "en-ar" },
      { signedIn: true, liveSection: "ar-ar" }
    );
    expect(view.showAccount).toBe(true);
    expect(view.showAdd).toBe(false);
    expect(view.showAdmin).toBe(false);
  });

  it("never re-enters the app from a ghost entry after sign out", () => {
    const view = resolveHistoryView(
      { authStage: "in", showAccount: true },
      { signedIn: false, liveSection: "en-ar" }
    );
    expect(view.stage).toBe("login");
    expect(view.ghost).toBe(true);
    expect(view.showAccount).toBe(false);
  });

  it("treats a missing entry as the intro screen with no modals", () => {
    const view = resolveHistoryView(null, { signedIn: false, liveSection: "ar-ar" });
    expect(view.stage).toBe("intro");
    expect(view.showAdd).toBe(false);
    expect(view.section).toBe("ar-ar");
  });

  it("closes modals when the entry is not a signed-in screen", () => {
    const view = resolveHistoryView(
      { authStage: "login", showAdmin: true },
      { signedIn: true, liveSection: "en-ar" }
    );
    expect(view.stage).toBe("login");
    expect(view.showAdmin).toBe(false);
  });
});
