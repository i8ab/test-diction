import { useEffect, useMemo, useRef, useState } from "react";
import { tr } from "../../lib/config/i18n";
import { INK } from "../../lib/config/theme";
import { Z_INDEX } from "../../lib/config/zIndex";
import { XIcon } from "../common/Icons";
import { num, headerBtn, hintStyle } from "./adhkarUi";
import { TASBIH_PHRASES, tasbihPhrase } from "../../lib/state/adhkar";

/**
 * How many beads are on the string.
 *
 * 33 is the traditional round and it is also the largest number that still
 * reads as individual beads on a phone. A 100-count dhikr is counted as three
 * rounds of the same string plus the leftover, and the number in the middle
 * always shows the true total, so the bead ring never has to hold 100 dots.
 */
const BEADS = 33;
const STEP = (Math.PI * 2) / BEADS;
const RING_PADDING = 22;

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
 * Counting is a tap, and only a tap: tap the number in the middle, tap a bead,
 * tap anywhere on the string. One tap is one bead, every time, with a tick of
 * haptic feedback, and the bead just counted is the enlarged one.
 *
 * A drag round the string was tried and taken out: on a phone it swallowed taps
 * that were meant to be single counts, and a misbaha is counted by pressing,
 * not by sliding. Nothing here listens for pointer movement any more, so no
 * gesture can eat a tap.
 *
 * The count lives in lib/state/adhkar.js (localStorage) and is written on every
 * bead, so leaving this screen or closing the app does not lose it.
 */
export default function TasbihOverlay({ isAr, state, onBump, onChangeTarget, onChoosePhrase, onClose, onReset }) {
  const count = Math.max(0, Math.floor(Number(state.count) || 0));
  const target = Math.max(0, Math.floor(Number(state.target) || 0));
  const round = Math.max(1, Math.floor(Number(state.round) || 1));
  const total = Math.max(0, Math.floor(Number(state.total) || 0));
  const phrase = tasbihPhrase(state.phrase);
  // A round never sits at "complete": the tap that reaches the target rolls it
  // over, so the count is always inside the round and the string always has
  // room for the next bead.
  const pct = target > 0 ? Math.min(100, Math.round((count / target) * 100)) : 0;
  const filledBeads = target > 0 ? Math.round((count / target) * BEADS) : count % BEADS;
  const countedIndex = count === 0 ? -1 : filledBeads - 1;

  const activeIndex = countedIndex;

  const ringRef = useRef(null);
  const tapRef = useRef(null);

  useEffect(() => {
    tapRef.current?.focus?.();
  }, []);

  const beads = useMemo(() => {
    const out = [];
    for (let i = 0; i < BEADS; i++) {
      // Start at the top and go clockwise (anti-clockwise in RTL, so the
      // string runs the way the reader's hand does).
      const step = (isAr ? -i : i) * STEP;
      const angle = step - Math.PI / 2;
      out.push({ i, x: 50 + Math.cos(angle) * 50, y: 50 + Math.sin(angle) * 50 });
    }
    return out;
  }, [isAr]);

  /**
   * One tap on the string is one bead. The middle of the ring is its own
   * button, so a tap there is left to it; a tap in the square's corners, which
   * are outside the circle, is not a tap on the string and does nothing.
   */
  function onRingClick(e) {
    if (e.target && e.target.closest && e.target.closest("button")) return;
    const el = ringRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    if (Math.sqrt(dx * dx + dy * dy) > r.width / 2) return;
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
          gap: 16,
          padding: `14px ${RING_PADDING}px`,
          minHeight: 0,
          overflowY: "auto",
        }}
      >
        <div
          ref={ringRef}
          onClick={onRingClick}
          style={{
            position: "relative",
            width: "min(88vw, 340px)",
            aspectRatio: "1 / 1",
            maxHeight: "48vh",
            margin: "0 auto",
            flexShrink: 0,
            // No touch-action lock and no pointer capture: the page still
            // scrolls through the ring, and a tap is never held back.
            userSelect: "none",
            WebkitUserSelect: "none",
            cursor: "pointer",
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
            const done = b.i < filledBeads;
            const active = b.i === activeIndex;
            return (
              <span
                key={b.i}
                aria-hidden="true"
                style={{
                  position: "absolute",
                  left: `${b.x}%`,
                  top: `${b.y}%`,
                  width: active ? 16 : 11,
                  height: active ? 16 : 11,
                  marginLeft: active ? -8 : -5.5,
                  marginTop: active ? -8 : -5.5,
                  borderRadius: "50%",
                  background: done
                    ? "var(--accent-1)"
                    : active
                    ? "var(--accent-1)"
                    : "rgba(var(--border-rgb),0.35)",
                  opacity: active ? 1 : done ? 0.92 : 0.55,
                  transform: active ? "scale(1.3)" : "scale(1)",
                  transformOrigin: "center",
                  transition: "transform 150ms cubic-bezier(0.34,1.56,0.64,1), opacity 150ms ease, background 150ms ease",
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
            onClick={() => onBump()}
            aria-label={tr(
              isAr,
              `Count one, ${phrase.en}, currently ${count}${target > 0 ? ` of ${target}` : ""}, round ${round}, ${total} in total`,
              `زِد واحد، ${phrase.ar}، العدّ ${count}${target > 0 ? ` من ${target}` : ""}، الدورة ${round}، الإجمالي ${total}`
            )}
            style={{
              position: "absolute",
              inset: "18%",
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
                fontSize: "clamp(40px, 12vw, 60px)",
                fontWeight: 800,
                fontFamily: isAr ? "var(--font-arabic, var(--font-latin))" : "var(--font-latin)",
                lineHeight: 1,
                color: INK,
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

            {/* Progress as a scaled line, so nothing reflows on a bead. */}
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
                  background: "var(--accent-1)",
                  transform: `scaleX(${target > 0 ? pct / 100 : 0})`,
                  transformOrigin: isAr ? "right center" : "left center",
                  transition: "transform 220ms ease-out",
                }}
              />
            </span>
          </button>
        </div>

        {/* Which dhikr, which round, and the total that never resets. */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
          <div
            style={{
              fontSize: 17,
              fontWeight: 700,
              color: INK,
              fontFamily: isAr ? "var(--font-arabic, var(--font-latin))" : "var(--font-latin)",
            }}
          >
            {isAr ? phrase.ar : phrase.en}
          </div>
          <div style={{ fontSize: 12.5, color: "var(--muted)", fontWeight: 600 }}>
            {tr(
              isAr,
              `Round ${num(round, isAr)} · ${num(total, isAr)} in total`,
              `الدورة ${num(round, isAr)} · الإجمالي ${num(total, isAr)}`
            )}
          </div>
        </div>

        {/* The dhikr to count. Choosing one sets its own target. */}
        <div
          role="group"
          aria-label={tr(isAr, "Choose the dhikr", "اختار الذكر")}
          style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center", maxWidth: 420 }}
        >
          {TASBIH_PHRASES.map((p) => {
            const active = p.id === phrase.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onChoosePhrase?.(p.id)}
                aria-pressed={active}
                style={{
                  padding: "7px 12px",
                  borderRadius: 999,
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  fontFamily: isAr ? "var(--font-arabic, var(--font-latin))" : "var(--font-latin)",
                  color: active ? "var(--on-accent, #fff)" : INK,
                  background: active ? "var(--accent-1)" : "var(--card)",
                  border: active
                    ? "1px solid color-mix(in srgb, var(--accent-1) 70%, black)"
                    : "1px solid rgba(var(--border-rgb),0.18)",
                }}
              >
                {isAr ? p.ar : p.en}
              </button>
            );
          })}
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
            "Tap the number or any bead. One tap, one count, and your count is kept if you leave the screen.",
            "اضغط على الرقم أو على أي خرزة. ضغطة واحدة بحساب واحد، والعدّ محفوظ لو خرجت من الصفحة."
          )}
        </p>
      </div>
    </div>
  );
}
