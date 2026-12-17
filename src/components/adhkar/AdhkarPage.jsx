import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { tr } from "../../lib/config/i18n";
import { INK } from "../../lib/config/theme";
import { Z_INDEX } from "../../lib/config/zIndex";
import { XIcon, CheckIcon, SunIcon, MoonIcon } from "../common/Icons";
import { useBodyScrollLock } from "../../lib/utils/useBodyScrollLock";
import { haptic } from "../../lib/utils/useModalDismiss";
import "./adhkar.css";
import DhikrCard from "./DhikrCard";
import TasbihOverlay from "./TasbihOverlay";
import ConfirmSheet from "./ConfirmSheet";
import { num, headerBtn, hintStyle } from "./adhkarUi";
import { ADHKAR_GROUPS, ADHKAR_SOURCE, ADHKAR_TOTAL } from "../../lib/config/adhkar";
import {
  ADHKAR_TEXT_SIZES,
  loadAdhkarProgress,
  bumpAdhkarItem,
  resetAdhkarItem,
  resetAdhkarItems,
  resetAllAdhkar,
  loadTasbih,
  saveTasbih,
  bumpTasbih,
  chooseTasbihPhrase,
  loadAdhkarGroup,
  saveAdhkarGroup,
  loadAdhkarTextSize,
  saveAdhkarTextSize,
} from "../../lib/state/adhkar";

/** One longer buzz when a round finishes, so the rollover is felt, not just seen. */
function vibrateRound() {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate([12, 60, 18]);
    }
  } catch (_) {}
}

/**
 * Adhkar — a full-screen tab of authentic daily adhkar (Hisn al-Muslim) plus
 * an electronic tasbih.
 *
 * Content: every text/count/reference in ../../lib/config/adhkar.js is copied
 * from the published source; this file only renders it.
 * Counters: persisted in localStorage (lib/state/adhkar.js) so they survive
 * leaving the screen, reloading and going offline. Nothing is fetched at
 * runtime, so the tab works with no connection.
 */
export default function AdhkarPage({ isAr, onClose }) {
  const [progress, setProgress] = useState(loadAdhkarProgress);
  const [groupIndex, setGroupIndex] = useState(() => {
    const saved = loadAdhkarGroup(ADHKAR_GROUPS[0].id);
    const i = ADHKAR_GROUPS.findIndex((g) => g.id === saved);
    return i >= 0 ? i : 0;
  });
  const [dayPart, setDayPart] = useState("morning");
  const [textSize, setTextSize] = useState(loadAdhkarTextSize);
  const [expanded, setExpanded] = useState(() => new Set());
  const [tasbih, setTasbih] = useState(loadTasbih);
  const [tasbihOpen, setTasbihOpen] = useState(false);
  const [confirm, setConfirm] = useState(null);

  // Which side of the chips row still hides chips. Computed from the real
  // scroll position so it also works in RTL, where the overflow runs the
  // other way.
  const chipsRef = useRef(null);
  const [chipCue, setChipCue] = useState({ start: false, end: false });
  const updateChipCue = useCallback(() => {
    const el = chipsRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    if (max <= 4) {
      setChipCue((c) => (c.start || c.end ? { start: false, end: false } : c));
      return;
    }
    const rtl = getComputedStyle(el).direction === "rtl";
    const left = rtl ? -el.scrollLeft : el.scrollLeft;
    const next = { start: left > 4, end: left < max - 4 };
    setChipCue((c) => (c.start === next.start && c.end === next.end ? c : next));
  }, []);
  const chipMask = `linear-gradient(to right, ${
    chipCue.start ? "transparent 0, #000 20px" : "#000 0"
  }, ${chipCue.end ? "#000 calc(100% - 20px), transparent 100%" : "#000 100%"})`;

  useEffect(() => {
    updateChipCue();
    const onResize = () => updateChipCue();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [updateChipCue]);

  useBodyScrollLock(!tasbihOpen);

  const group = ADHKAR_GROUPS[groupIndex];

  const items = useMemo(() => {
    if (!group) return [];
    if (group.id !== "morningEvening") return group.items;
    // The book gives one wording for both halves of the day and prints the
    // evening alternative inside the text, so the filter only drops the few
    // items that belong to one half; the wording itself is never rewritten.
    return group.items.filter((it) => !it.when || it.when === dayPart);
  }, [group, dayPart]);

  const doneCount = useMemo(
    () => items.filter((it) => (progress[it.id] || 0) >= it.count).length,
    [items, progress]
  );

  const doneTotal = useMemo(
    () =>
      ADHKAR_GROUPS.reduce(
        (n, g) => n + g.items.filter((it) => (progress[it.id] || 0) >= it.count).length,
        0
      ),
    [progress]
  );

  const countItem = useCallback((item) => {
    haptic(8);
    setProgress((prev) => bumpAdhkarItem(prev, item.id, item.count));
  }, []);

  const clearItem = useCallback((item) => {
    haptic(6);
    setProgress((prev) => resetAdhkarItem(prev, item.id));
  }, []);

  const selectGroup = useCallback((i) => {
    setGroupIndex(i);
    saveAdhkarGroup(ADHKAR_GROUPS[i].id);
    haptic(6);
  }, []);

  const cycleTextSize = useCallback(() => {
    setTextSize((prev) => {
      const i = ADHKAR_TEXT_SIZES.indexOf(prev);
      const next = ADHKAR_TEXT_SIZES[(i + 1) % ADHKAR_TEXT_SIZES.length];
      saveAdhkarTextSize(next);
      return next;
    });
  }, []);

  const toggleExpanded = useCallback((id) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Escape closes the tasbih first, then the tab itself.
  useEffect(() => {
    function onKey(e) {
      if (e.key !== "Escape") return;
      if (confirm) {
        setConfirm(null);
        return;
      }
      if (tasbihOpen) {
        setTasbihOpen(false);
        return;
      }
      onClose?.();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [tasbihOpen, confirm, onClose]);

  const tasbihBump = useCallback(() => {
    haptic(8);
    setTasbih((prev) => {
      const next = bumpTasbih(prev);
      // The tap that finishes a round gets its own, longer buzz: it is the one
      // moment the number jumps back to zero and the round goes up.
      if (next.round > (Number(prev && prev.round) || 1)) vibrateRound();
      return saveTasbih(next);
    });
  }, []);

  return (
    <div
      // A tab, not a modal. Announcing it as a dialog made the keyboard layer
      // trap Tab inside it and put it on the same z-index as the tools, so a
      // tool opened from the More menu rendered behind this page.
      role="region"
      aria-label={tr(isAr, "Adhkar", "أذكار")}
      style={{
        position: "fixed",
        inset: 0,
        // Above the app chrome and below the modals, like the other full-screen
        // tool pages. Dropping it below the chrome hid the bottom nav, which is
        // the only way out of the tab other than its own close button.
        zIndex: Z_INDEX.TOOL_FULL,
        background: "var(--paper)",
        display: "flex",
        flexDirection: "column",
        paddingTop: "env(safe-area-inset-top, 0px)",
        overflow: "hidden",
      }}
    >
      <header
        style={{
          padding: "10px 14px 8px",
          borderBottom: "1px solid rgba(var(--border-rgb),0.12)",
          background: "color-mix(in srgb, var(--paper) 88%, var(--card))",
          backdropFilter: "blur(12px)",
          WebkitBackdropFilter: "blur(12px)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: INK, letterSpacing: "-0.01em" }}>
              {tr(isAr, "Adhkar", "أذكار")}
            </h1>
            <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
              {tr(
                isAr,
                `From Hisn al-Muslim · ${ADHKAR_TOTAL} adhkar`,
                `من حصن المسلم · ${num(ADHKAR_TOTAL, true)} ذكراً`
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={cycleTextSize}
            title={tr(isAr, "Text size", "حجم الخط")}
            aria-label={tr(isAr, "Change text size", "تغيير حجم الخط")}
            style={{ ...headerBtn, fontWeight: 800, fontSize: 13 }}
          >
            Aa
          </button>

          <button
            type="button"
            onClick={() => {
              haptic(6);
              setTasbihOpen(true);
            }}
            aria-label={tr(isAr, "Open tasbih", "فتح السبحة")}
            title={tr(isAr, "Tasbih", "السبحة")}
            style={{
              ...headerBtn,
              gap: 6,
              borderColor: "color-mix(in srgb, var(--accent-1) 34%, transparent)",
              background: "color-mix(in srgb, var(--accent-1) 10%, var(--card))",
              color: "var(--accent-1)",
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
              <circle cx="12" cy="4.5" r="1.7" />
              <circle cx="12" cy="10" r="1.9" />
              <circle cx="12" cy="15.6" r="1.9" />
              <circle cx="12" cy="20.6" r="1.5" />
            </svg>
            <span style={{ fontFamily: "var(--font-latin)", fontSize: 13 }}>
              {tasbih.total > 0 ? num(tasbih.total, isAr) : tr(isAr, "Tasbih", "سبحة")}
            </span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label={tr(isAr, "Close", "إغلاق")}
            style={headerBtn}
          >
            <XIcon size={16} />
          </button>
        </div>

        {/* Situations: one chip per group, horizontally scrollable. */}
        <div
          ref={chipsRef}
          onScroll={updateChipCue}
          className="adhkar-chips"
          role="tablist"
          aria-label={tr(isAr, "Adhkar sections", "أقسام الأذكار")}
          style={{
            display: "flex",
            // One scrolling row, not a block that wraps. The stylesheet already
            // hid the scrollbar and called this a sideways strip; with wrap on
            // it became four rows and pushed the first dhikr most of a screen
            // down on a phone.
            flexWrap: "nowrap",
            overflowX: "auto",
            overflowY: "hidden",
            WebkitOverflowScrolling: "touch",
            scrollbarWidth: "none",
            gap: 7,
            marginTop: 10,
            paddingBottom: 4,
            // A hidden scrollbar with no cue reads as "that is all there is".
            // The row fades on whichever edge still has chips behind it.
            WebkitMaskImage: chipCue.start || chipCue.end ? chipMask : "none",
            maskImage: chipCue.start || chipCue.end ? chipMask : "none",
          }}
        >
          {ADHKAR_GROUPS.map((g, i) => {
            const active = i === groupIndex;
            const allDone = g.items.every((it) => (progress[it.id] || 0) >= it.count);
            return (
              <button
                key={g.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectGroup(i)}
                style={{
                  flex: "0 0 auto",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "7px 11px",
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  color: active ? "var(--on-accent, #fff)" : INK,
                  background: active
                    ? "var(--accent-1)"
                    : "color-mix(in srgb, var(--card) 92%, var(--input-bg))",
                  border: active
                    ? "1px solid color-mix(in srgb, var(--accent-1) 70%, black)"
                    : "1px solid rgba(var(--border-rgb),0.16)",
                  boxShadow: active ? "0 6px 16px -10px rgba(0,0,0,0.5)" : "none",
                  transition: "background 0.16s ease, color 0.16s ease",
                }}
              >
                {isAr ? g.titleAr : g.titleEn}
                {allDone && (
                  <CheckIcon
                    size={12}
                    style={{ color: active ? "var(--on-accent, #fff)" : "var(--success, #30d158)" }}
                  />
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Group progress + morning/evening switch */}
      <div style={{ padding: "10px 14px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            style={{
              flex: 1,
              height: 5,
              borderRadius: 999,
              background: "rgba(var(--border-rgb),0.14)",
              overflow: "hidden",
            }}
            aria-hidden
          >
            <div
              style={{
                width: `${items.length ? Math.round((doneCount / items.length) * 100) : 0}%`,
                height: "100%",
                borderRadius: 999,
                background: "var(--accent-1)",
                transition: "width 0.28s ease",
              }}
            />
          </div>
          <span style={{ fontSize: 11.5, color: "var(--muted-strong)", whiteSpace: "nowrap" }}>
            {num(doneCount, isAr)}/{num(items.length, isAr)}
          </span>
        </div>

        {group?.id === "morningEvening" && (
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            {[
              { id: "morning", icon: <SunIcon size={14} />, label: tr(isAr, "Morning", "الصباح") },
              { id: "evening", icon: <MoonIcon size={14} />, label: tr(isAr, "Evening", "المساء") },
            ].map((part) => {
              const active = dayPart === part.id;
              return (
                <button
                  key={part.id}
                  type="button"
                  onClick={() => {
                    setDayPart(part.id);
                    haptic(6);
                  }}
                  aria-pressed={active}
                  style={{
                    flex: 1,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    padding: "9px 10px",
                    borderRadius: 12,
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: "pointer",
                    color: active ? "var(--accent-1)" : "var(--muted-strong)",
                    background: active
                      ? "color-mix(in srgb, var(--accent-1) 11%, var(--card))"
                      : "transparent",
                    border: active
                      ? "1.5px solid color-mix(in srgb, var(--accent-1) 42%, transparent)"
                      : "1px solid rgba(var(--border-rgb),0.16)",
                  }}
                >
                  {part.icon}
                  {part.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* The list */}
      <div
        className="adhkar-scroll"
        style={{
          flex: 1,
          overflowY: "auto",
          overscrollBehavior: "contain",
          WebkitOverflowScrolling: "touch",
          padding: "12px 14px calc(28px + env(safe-area-inset-bottom, 0px))",
          maxWidth: 560,
          width: "100%",
          margin: "0 auto",
          boxSizing: "border-box",
        }}
      >
        {group?.id === "morningEvening" && (
          <p style={hintStyle}>
            {tr(
              isAr,
              "The wording is the book's own. Where the text gives an evening alternative in brackets, use it after sunset.",
              "اللفظ كما في المصدر. وحيث ورد بدل المساء بين قوسين فاستعمله بعد العصر."
            )}
          </p>
        )}

        {items.map((item) => (
          <DhikrCard
            key={item.id}
            item={item}
            isAr={isAr}
            textSize={textSize}
            done={progress[item.id] || 0}
            expanded={expanded.has(item.id)}
            onToggleExpanded={() => toggleExpanded(item.id)}
            onCount={() => countItem(item)}
            onReset={() => clearItem(item)}
          />
        ))}

        <div style={{ marginTop: 18, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <button
            type="button"
            onClick={() =>
              setConfirm({
                title: tr(isAr, "Reset all counters?", "إعادة ضبط كل العدّادات؟"),
                body: tr(
                  isAr,
                  "Every dhikr count in this tab goes back to zero. The tasbih counter is not affected.",
                  "كل عدّادات الأذكار في الصفحة ترجع صفر. عدّاد السبحة مش هيتأثر."
                ),
                onYes: () => setProgress(resetAllAdhkar(progress)),
              })
            }
            style={{
              border: "1px solid rgba(var(--border-rgb),0.18)",
              background: "transparent",
              color: "var(--muted-strong)",
              borderRadius: 10,
              padding: "8px 14px",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {tr(isAr, "Reset all counters", "إعادة ضبط كل العدّادات")}
          </button>
        </div>

        <p style={{ ...hintStyle, textAlign: "center", marginTop: 14 }}>
          {isAr ? ADHKAR_SOURCE.bookAr : ADHKAR_SOURCE.bookEn}
          {" · "}
          <a
            href={ADHKAR_SOURCE.url}
            target="_blank"
            rel="noreferrer"
            style={{ color: "var(--accent-1)", textDecoration: "none", fontWeight: 700 }}
          >
            sunnah.com
          </a>
          <br />
          {tr(isAr, ADHKAR_SOURCE.noteEn, ADHKAR_SOURCE.noteAr)}
        </p>
      </div>

      {tasbihOpen && (
        <TasbihOverlay
          isAr={isAr}
          state={tasbih}
          onBump={tasbihBump}
          onChangeTarget={(target) =>
            setTasbih((prev) => saveTasbih({ ...prev, target, count: 0 }))
          }
          onChoosePhrase={(id) => setTasbih((prev) => saveTasbih(chooseTasbihPhrase(prev, id)))}
          onClose={() => setTasbihOpen(false)}
          onReset={() =>
            setConfirm({
              title: tr(isAr, "Reset the tasbih?", "تصفير السبحة؟"),
              body: tr(
                isAr,
                "The counter goes back to zero. Nothing else changes.",
                "العدّاد يرجع صفر، ومفيش أي حاجة تانية هتتغير."
              ),
              onYes: () => setTasbih((prev) => saveTasbih({ ...prev, count: 0 })),
            })
          }
        />
      )}

      {confirm && (
        <ConfirmSheet
          isAr={isAr}
          title={confirm.title}
          body={confirm.body}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            confirm.onYes?.();
            setConfirm(null);
          }}
        />
      )}
    </div>
  );
}
