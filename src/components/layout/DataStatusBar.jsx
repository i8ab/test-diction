import { useEffect, useState } from "react";
import { tr } from "../../lib/config/i18n";
import { subscribe, getDataStatus } from "../../lib/state/dataStatus";

/**
 * A slim strip that says whether what is on screen is current.
 *
 * Three states, all of them things the app already knew and never said:
 *   - showing the saved copy because a load could not reach the server
 *   - a write still waiting for the server
 *   - the last write failed (with the reason, when we have one)
 *
 * It renders nothing when everything is current, so a healthy app looks
 * exactly as it did before.
 */
export default function DataStatusBar({ isAr, onRetry }) {
  const [state, setState] = useState(() => getDataStatus());

  useEffect(() => subscribe(setState), []);

  const [dismissed, setDismissed] = useState(false);
  const stale = state.staleAccount || state.staleEntries;
  const failed = state.lastError;

  // Dismissing one message must not silence the next one. This used to stay
  // dismissed for the life of the mount, so the second failure, or the same
  // failure happening again an hour later, was never shown: the screen went
  // quiet while the app was still not saving.
  const noticeKey = failed
    ? `error:${failed.at || 0}:${failed.status || 0}:${failed.scope || ""}`
    : stale
      ? `stale:${state.staleAt || 0}`
      : "clear";
  useEffect(() => {
    setDismissed(false);
  }, [noticeKey]);

  // A save that is still on its way is not the user's problem: the app keeps
  // retrying in the background. Only a state that has actually gone wrong is
  // worth a line on screen, and even that can be put away.
  if (!stale && !failed) return null;
  if (dismissed) return null;

  let tone = "info";
  let text = "";
  if (stale) {
    tone = "warn";
    text = tr(
      isAr,
      "Showing your saved copy — the server has not answered yet.",
      "بنعرض نسختك المحفوظة — السيرفر لسه ما ردّش."
    );
  } else if (failed && failed.kind === "local") {
    // Nothing reached the device, so there is nothing to retry: the strip says
    // what happened and offers no button that could not help.
    tone = "error";
    text = tr(
      isAr,
      "Your last change was not saved on this device: storage is full or blocked. It will be lost when you reload.",
      "آخر تغيير ما اتحفظش على الجهاز: المساحة مليانة أو التخزين مقفول. هيتضيع لو عملت ريفريش."
    );
  } else if (failed) {
    tone = "error";
    const status = Number(failed.status) || 0;
    const scope = failed.scope ? ` (${failed.scope})` : "";
    const why = status ? `HTTP ${status}` : tr(isAr, "no response", "مفيش رد");
    text = tr(
      isAr,
      `Your last change did not reach the server${scope}: ${why}. It is still here and will be retried.`,
      `آخر تغيير ما وصلش للسيرفر${scope}: ${why}. التغيير محفوظ هنا وهنحاول تاني.`
    );
  }

  // The app's own tokens, not system colours. This strip was the only place in
  // the product using iOS blue, amber and red, so it read as a piece of another
  // app bolted on top of this one.
  const palette =
    tone === "error"
      ? { bg: "var(--danger-bg)", border: "var(--danger-border)", fg: "var(--danger)" }
      : tone === "warn"
        ? {
            bg: "var(--accent-2-soft)",
            border: "color-mix(in srgb, var(--accent-2) 45%, transparent)",
            // The tinted background carries the tone; the text stays the app's
            // ink so it keeps its contrast in both themes.
            fg: "var(--ink)",
          }
        : {
            bg: "var(--accent-1-soft)",
            border: "color-mix(in srgb, var(--accent-1) 30%, transparent)",
            fg: "var(--ink)",
          };

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        margin: "0 0 10px",
        padding: "9px 12px",
        borderRadius: 10,
        background: palette.bg,
        border: `1px solid ${palette.border}`,
        color: palette.fg,
        fontSize: 13,
        lineHeight: 1.4,
      }}
    >
      <span style={{ flex: 1 }}>{text}</span>
      {(stale || (failed && failed.kind !== "local")) && typeof onRetry === "function" && (
        <button
          type="button"
          onClick={onRetry}
          style={{
            flexShrink: 0,
            padding: "6px 12px",
            borderRadius: 8,
            border: `1px solid ${palette.border}`,
            background: "transparent",
            color: palette.fg,
            fontWeight: 700,
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          {tr(isAr, "Retry", "إعادة المحاولة")}
        </button>
      )}
      <button
        type="button"
        aria-label={tr(isAr, "Dismiss", "إغلاق")}
        onClick={() => setDismissed(true)}
        style={{
          flexShrink: 0,
          padding: "2px 8px",
          borderRadius: 8,
          border: "none",
          background: "transparent",
          color: palette.fg,
          fontSize: 16,
          lineHeight: 1,
          cursor: "pointer",
        }}
      >
        ×
      </button>
    </div>
  );
}
