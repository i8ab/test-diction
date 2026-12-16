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

  const palette =
    tone === "error"
      ? { bg: "rgba(255,59,48,0.12)", border: "rgba(255,59,48,0.45)", fg: "#b3261e" }
      : tone === "warn"
        ? { bg: "rgba(255,159,10,0.14)", border: "rgba(255,159,10,0.5)", fg: "#8a5a00" }
        : { bg: "rgba(91,141,239,0.12)", border: "rgba(91,141,239,0.4)", fg: "#2c5aa0" };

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
      {(stale || failed) && typeof onRetry === "function" && (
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
