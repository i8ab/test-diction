import { useEffect, useMemo, useRef } from "react";
import { tr } from "../../lib/config/i18n";
import { INK } from "../../lib/config/theme";
import { Z_INDEX } from "../../lib/config/zIndex";
import { XIcon } from "../common/Icons";
import { num, headerBtn, hintStyle } from "./adhkarUi";

/**
 * How many beads are on the string.
 *
 * 33 is the traditional round and it is also the largest number that still
 * reads as individual beads on a phone. A 100-count dhikr is counted as three
 * rounds of the same string plus the leftover, and the number in the middle
 * always shows the true total, so the bead ring never has to hold 100 dots.
 */
const BEADS = 33;

const RING_PADDING = 26;

function vibrate(pattern) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(pattern);
    }
  } catch (_) {}
}

/**
 * The electronic tasbih.
 *
 * A string of beads around a legible count: each tap advances the active bead
 * one place, the beads already counted stay filled, and the count itself sits
 * in the middle where it can be read at a glance. Only transform and opacity
 * animate, so a tap never reflows the page.
 *
 * The count lives in lib/state/adhkar.js (localStorage) and is written on
 * every tap, so leaving this screen or closing the app does not lose it.
 */
export default function TasbihOverlay({ isAr, state, onBump, onChangeTarget, onClose, onReset }) {
  const count = Math.max(0, Math.floor(Number(state.count) || 0));
  const target = Math.max(0, Math.floor(Number(state.target) || 0));
  const complete = target > 0 && count >= target;
  const pct = target > 0 ? Math.min(100, Math.round((count / target) * 100)) : 0;

  // The bead that was just counted is the active one; everything up to it in
  // this round is filled. Without a target the string simply keeps going round.
  const inRound = count % BEADS;
  const activeIndex = count === 0 ? -1 : (count - 1) % BEADS;
  const roundNumber = target > 0 ? Math.floor((count - 1) / BEADS) + 1 : Math.floor(count / BEADS) + 1;

  const tapRef = useRef(null);
  const wasComplete = useRef(complete);

  useEffect(() => {
    tapRef.current?.focus?.();
  }, []);

  useEffect(() => {
    // One longer buzz when the target is reached, not on every tap.
    if (complete && !wasComplete.current) vibrate([12, 60, 18]);
    wasComplete.current = complete;
  }, [complete]);

  const beads = useMemo(() => {
    const out = [];
    for (let i = 0; i < BEADS; i++) {
      // Start at the top and go clockwise, which is how a hand moves round a
      // string of beads.
      const angle = (i / BEADS) * Math.PI * 2 - Math.PI / 2;
      out.push({
        i,
        x: 50 + Math.cos(angle) * 50,
        y: 50 + Math.sin(angle) * 50,
      });
    }
    return out;
  }, []);

  function tap() {
    // The tap haptic belongs to the counter's own handler; this only fires the
    // longer buzz when the target is reached.
    onBump();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      dir={isAr ? "rtl" : "ltr"}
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
          gap: 20,
          padding: `16px ${RING_PADDING}px`,
          minHeight: 0,
        }}
      >
        <div
          style={{
            position: "relative",
            width: "min(86vw, 330px)",
            aspectRatio: "1 / 1",
            maxHeight: "52vh",
            margin: "0 auto",
            flexShrink: 0,
          }}
        >
          {/* The string itself: a thin ring the beads sit on. */}
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              borderRadius: "50%",
              border: "1px solid rgba(var(--border-rgb),0.16)",
              background:
                "radial-gradient(circle at 50% 32%, rgba(var(--border-rgb),0.06), transparent 62%)",
            }}
          />

          {beads.map((b) => {
            const done = b.i <= activeIndex;
            const active = b.i === activeIndex;
            return (
              <span
                key={b.i}
                aria-hidden="true"
                style={{
                  position: "absolute",
                  left: `${b.x}%`,
                  top: `${b.y}%`,
                  width: active ? 15 : 11,
                  height: active ? 15 : 11,
                  marginLeft: active ? -7.5 : -5.5,
                  marginTop: active ? -7.5 : -5.5,
                  borderRadius: "50%",
                  background: done
                    ? complete && target > 0
                      ? "var(--success, #30d158)"
                      : "var(--accent-1)"
                    : active
                    ? "var(--accent-1)"
                    : "rgba(var(--border-rgb),0.35)",
                  opacity: active ? 1 : done ? 0.92 : 0.55,
                  transform: active ? "scale(1.35)" : "scale(1)",
                  transformOrigin: "center",
                  transition: "transform 180ms cubic-bezier(0.34,1.56,0.64,1), opacity 180ms ease, background 180ms ease",
                  boxShadow: active
                    ? "0 0 0 4px color-mix(in srgb, var(--accent-1) 22%, transparent)"
                    : "none",
                  willChange: "transform, opacity",
                }}
              />
            );
          })}

          {/* Tap target and the count, in the middle of the string. */}
          <button
            type="button"
            ref={tapRef}
            onClick={tap}
            aria-label={tr(
              isAr,
              `Count one, currently ${count}${target > 0 ? ` of ${target}` : ""}`,
              `زِد واحد، العدّ ${count}${target > 0 ? ` من ${target}` : ""}`
            )}
            style={{
              position: "absolute",
              inset: "17%",
              borderRadius: "50%",
              border: "none",
              padding: 0,
              cursor: "pointer",
              background: "var(--card)",
              boxShadow: "0 18px 44px -30px rgba(0,0,0,0.55)",
              WebkitTapHighlightColor: "transparent",
              touchAction: "manipulation",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 2,
            }}
          >
            <span
              aria-live="polite"
              style={{
                fontSize: "clamp(44px, 13vw, 64px)",
                fontWeight: 800,
                fontFamily: isAr ? "var(--font-arabic, var(--font-latin))" : "var(--font-latin)",
                lineHeight: 1,
                color: complete ? "var(--success, #30d158)" : INK,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {num(count, isAr)}
            </span>
            <span style={{ fontSize: 13, color: "var(--muted)", fontWeight: 600 }}>
              {target > 0
                ? tr(isAr, `of ${num(target, isAr)}`, `من ${num(target, isAr)}`)
                : tr(isAr, "no target", "بلا هدف")}
            </span>

            {/* Progress as a scaled line, so nothing reflows on a tap. */}
            <span
              aria-hidden="true"
              style={{
                display: "block",
                width: 74,
                height: 3,
                borderRadius: 999,
                marginTop: 10,
                background: "rgba(var(--border-rgb),0.18)",
                overflow: "hidden",
                position: "relative",
              }}
            >
              <span
                style={{
                  position: "absolute",
                  inset: 0,
                  borderRadius: 999,
                  background: complete ? "var(--success, #30d158)" : "var(--accent-1)",
                  transform: `scaleX(${target > 0 ? pct / 100 : 0})`,
                  transformOrigin: isAr ? "right center" : "left center",
                  transition: "transform 220ms ease-out",
                }}
              />
            </span>

            {complete && (
              <span style={{ fontSize: 12, color: "var(--success, #30d158)", marginTop: 6, fontWeight: 700 }}>
                {tr(isAr, "Target reached", "تمّ العدد")}
              </span>
            )}
          </button>
        </div>

        <div style={{ fontSize: 12, color: "var(--muted)", textAlign: "center", minHeight: 16 }}>
          {target > 0 && !complete && count > 0
            ? tr(
                isAr,
                `Round ${num(roundNumber, isAr)} · bead ${num(inRound === 0 ? BEADS : inRound, isAr)} of ${num(BEADS, isAr)}`,
                `الدورة ${num(roundNumber, isAr)} · الخرزة ${num(inRound === 0 ? BEADS : inRound, isAr)} من ${num(BEADS, isAr)}`
              )
            : null}
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
          {[33, 100, 0].map((t) => {
            const active = target === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => onChangeTarget(t)}
                aria-pressed={active}
                style={{
                  padding: "9px 18px",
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
            "Tap the number to count, one bead per tap. Your count is kept if you leave the screen or close the app.",
            "اضغط على الرقم للعدّ، خرزة مع كل ضغطة. العدّ محفوظ لو خرجت من الصفحة أو قفلت التطبيق."
          )}
        </p>
      </div>
    </div>
  );
}
