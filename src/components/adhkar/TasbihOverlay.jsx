import { useEffect, useRef } from "react";
import { tr } from "../../lib/config/i18n";
import { INK } from "../../lib/config/theme";
import { Z_INDEX } from "../../lib/config/zIndex";
import { XIcon } from "../common/Icons";
import { num, headerBtn, hintStyle } from "./adhkarUi";

/**
 * The electronic tasbih: one big target, a few common targets, and a reset
 * that asks first. The count itself lives in lib/state/adhkar.js, so leaving
 * this screen (or closing the app) keeps it.
 */
export default function TasbihOverlay({ isAr, state, onBump, onChangeTarget, onClose, onReset }) {
  const complete = state.target > 0 && state.count >= state.target;
  const pct =
    state.target > 0 ? Math.min(100, Math.round((state.count / state.target) * 100)) : 0;
  const circleRef = useRef(null);

  useEffect(() => {
    circleRef.current?.focus?.();
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(isAr, "Tasbih", "السبحة")}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: Z_INDEX.MODAL,
        background: "var(--paper)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "12px 14px",
          borderBottom: "1px solid rgba(var(--border-rgb),0.12)",
        }}
      >
        <div style={{ flex: 1 }}>
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: INK }}>
            {tr(isAr, "Tasbih", "السبحة")}
          </h2>
          <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
            {tr(isAr, "Saved on this device", "محفوظة على جهازك")}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr(isAr, "Close tasbih", "إغلاق السبحة")}
          style={headerBtn}
        >
          <XIcon size={16} />
        </button>
      </header>

      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 18,
          padding: 16,
        }}
      >
        <button
          type="button"
          ref={circleRef}
          onClick={onBump}
          onKeyDown={(e) => {
            if (e.key === " " || e.key === "Enter") {
              e.preventDefault();
              onBump();
            }
          }}
          aria-label={tr(isAr, "Add one", "زِد واحد")}
          style={{
            width: "min(74vw, 280px)",
            height: "min(74vw, 280px)",
            position: "relative",
            borderRadius: "50%",
            border: "none",
            padding: 0,
            cursor: "pointer",
            background: `conic-gradient(var(--accent-1) ${pct}%, rgba(var(--border-rgb),0.14) ${pct}%)`,
            boxShadow: "0 24px 60px -34px rgba(0,0,0,0.6)",
            WebkitTapHighlightColor: "transparent",
            touchAction: "manipulation",
            transition: "transform 0.08s ease",
          }}
        >
          <span
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              width: "calc(100% - 14px)",
              height: "calc(100% - 14px)",
              margin: 7,
              borderRadius: "50%",
              background: "var(--card)",
              color: complete ? "var(--success, #30d158)" : INK,
            }}
          >
            <span
              aria-live="polite"
              style={{ fontSize: 56, fontWeight: 800, fontFamily: "var(--font-latin)", lineHeight: 1 }}
            >
              {num(state.count, isAr)}
            </span>
            <span style={{ fontSize: 13, color: "var(--muted)", marginTop: 8, fontWeight: 600 }}>
              {state.target > 0
                ? tr(isAr, `of ${num(state.target, isAr)}`, `من ${num(state.target, isAr)}`)
                : tr(isAr, "no target", "بلا هدف")}
            </span>
            {complete && (
              <span style={{ fontSize: 12, color: "var(--success, #30d158)", marginTop: 6, fontWeight: 700 }}>
                {tr(isAr, "Target reached", "تمّ العدد")}
              </span>
            )}
          </span>
        </button>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
          {[33, 100, 0].map((t) => {
            const active = state.target === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => onChangeTarget(t)}
                aria-pressed={active}
                style={{
                  padding: "8px 16px",
                  borderRadius: 999,
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: "pointer",
                  color: active ? "var(--on-accent, #fff)" : INK,
                  background: active ? "var(--accent-1)" : "var(--card)",
                  border: active
                    ? "1px solid color-mix(in srgb, var(--accent-1) 70%, black)"
                    : "1px solid rgba(var(--border-rgb),0.18)",
                }}
              >
                {t === 0 ? tr(isAr, "No target", "بلا هدف") : num(t, isAr)}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onReset}
          style={{
            border: "1px solid color-mix(in srgb, var(--danger, #ff3b30) 40%, transparent)",
            background: "color-mix(in srgb, var(--danger, #ff3b30) 8%, transparent)",
            color: "var(--danger, #ff3b30)",
            borderRadius: 12,
            padding: "11px 22px",
            fontSize: 13.5,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          {tr(isAr, "Reset counter", "تصفير العدّاد")}
        </button>

        <p style={{ ...hintStyle, textAlign: "center", maxWidth: 340 }}>
          {tr(
            isAr,
            "Tap the circle to count. Your count is kept if you leave the screen or close the app.",
            "اضغط على الدايرة للعدّ. العدّ محفوظ لو خرجت من الصفحة أو قفلت التطبيق."
          )}
        </p>
      </div>
    </div>
  );
}
