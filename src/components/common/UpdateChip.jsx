import { useEffect, useState } from "react";
import { bundleFromDocument, serverBundle, isStaleBuild } from "../../lib/state/buildVersion";

/**
 * A visible way out of an old build.
 *
 * The app already reloads itself when a new build lands, but only at a quiet
 * moment - backgrounded, or a couple of seconds with no tapping. Somebody using
 * the app in short bursts never gets that moment, and then a fix that is live is
 * not on their phone. This is the chip that says so and takes one tap.
 */
export default function UpdateChip() {
  const [stale, setStale] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    let cancelled = false;
    let timer = null;

    const check = async () => {
      if (cancelled) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      const running = bundleFromDocument();
      const served = await serverBundle();
      if (!cancelled) setStale(isStaleBuild(running, served));
    };

    const first = window.setTimeout(check, 20000);
    timer = window.setInterval(check, 5 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (!stale || dismissed) return null;

  return (
    <div
      dir="rtl"
      style={{
        position: "fixed",
        left: "50%",
        bottom: "calc(env(safe-area-inset-bottom, 0px) + 84px)",
        transform: "translateX(-50%)",
        zIndex: 4000,
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "10px 12px",
        borderRadius: 14,
        background: "var(--card, #fff)",
        border: "1px solid var(--line, #e3dccd)",
        boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
        fontFamily: "'Source Sans 3', sans-serif",
        maxWidth: "calc(100vw - 32px)",
      }}
    >
      <button
        type="button"
        onClick={() => {
          try {
            window.location.reload();
          } catch (_) {}
        }}
        style={{
          border: 0,
          borderRadius: 10,
          padding: "8px 14px",
          background: "var(--accent, #0f6f6c)",
          color: "#fff",
          fontWeight: 700,
          fontSize: 14,
          cursor: "pointer",
        }}
      >
        نسخة جديدة — اضغط للتحديث
      </button>
      <button
        type="button"
        aria-label="إغلاق"
        onClick={() => setDismissed(true)}
        style={{ border: 0, background: "transparent", color: "var(--muted, #6b6255)", fontSize: 16, cursor: "pointer" }}
      >
        ✕
      </button>
    </div>
  );
}
