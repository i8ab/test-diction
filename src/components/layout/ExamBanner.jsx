import { useState, useEffect, useMemo } from "react";
import { tr } from "../../lib/config/i18n";
import {
  normalizeExamConfig,
  examCountdownParts,
  examPace,
  loadExamConfigCache,
  getActiveExam,
  getExamQueueInfo,
  examItemTimestamp,
} from "../../lib/state/exam";
import { selectExamPool } from "../../lib/utils/quizHelpers";
import { FlameIcon, CalendarIcon } from "../common/Icons";
import { pickOnAccentColor, hexToRgb } from "../../lib/state/storage";

/**
 * Exam countdown banner — shows the *active* exam from the queue.
 * When that exam passes, the next one becomes active automatically.
 */
export default function ExamBanner({
  examConfig,
  entries,
  studiedIds,
  studiedAt,
  srsDueAt,
  srsBox,
  isAr,
  isAdmin = false,
  onOpenExamMode,
  onOpenExamSettings,
}) {
  const cfg = useMemo(
    () => normalizeExamConfig(examConfig || loadExamConfigCache()),
    [examConfig]
  );

  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!cfg.enabled || !cfg.exams?.length) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [cfg.enabled, cfg.exams]);

  const queue = useMemo(() => getExamQueueInfo(cfg, now), [cfg, now]);
  const active = queue.active;
  const parts = useMemo(() => {
    if (!active) {
      return { totalMs: 0, past: false, weeks: 0, days: 0, hours: 0, minutes: 0, seconds: 0, totalDays: 0 };
    }
    // countdown against the active item only
    return examCountdownParts(
      { enabled: true, exams: [active], date: active.date, time: active.time },
      now
    );
  }, [active, now]);

  const weakCount = useMemo(
    () => selectExamPool(entries, studiedIds, srsDueAt, srsBox, studiedAt, 500).length,
    [entries, studiedIds, srsDueAt, srsBox, studiedAt]
  );

  // What the countdown actually asks of today: words still to learn spread over
  // the days left, and how many were already learned today.
  const pace = useMemo(() => {
    const list = Array.isArray(entries) ? entries : [];
    const studied = studiedIds instanceof Set ? studiedIds : new Set(studiedIds || []);
    const toLearn = list.filter((e) => e && !studied.has(e.id)).length;
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const from = startOfDay.getTime();
    const map = studiedAt || {};
    let doneToday = 0;
    for (const id of Object.keys(map)) {
      const at = Number(map[id]) || 0;
      if (at >= from) doneToday += 1;
    }
    // Pass the countdown's own whole days so the sentence, the strip and Exam
    // Mode all quote one number instead of three roundings of the same fact.
    return examPace({ toLearn, msLeft: parts.totalMs, doneToday, daysLeft: parts.totalDays });
  }, [entries, studiedIds, studiedAt, parts.totalMs]);

  if (!cfg.enabled || !cfg.exams?.length) {
    if (isAdmin && typeof onOpenExamSettings === "function") {
      return (
        <div
          role="region"
          dir={isAr ? "rtl" : "ltr"}
          style={{
            margin: 0,
            padding: "10px 14px",
            borderRadius: 10,
            background: "var(--input-bg)",
            border: "1px dashed rgba(var(--border-rgb),0.3)",
            display: "flex",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <CalendarIcon size={16} color="var(--muted)" />
          <span style={{ flex: 1, fontSize: 13, color: "var(--muted-strong)" }}>
            {tr(isAr, "Exam countdown is off — set a date from Settings.", "عدّاد الامتحان متوقف — حدّد تاريخ من الإعدادات.")}
          </span>
          <button
            type="button"
            onClick={onOpenExamSettings}
            style={{
              padding: "6px 12px", borderRadius: 8, border: "1px solid rgba(var(--border-rgb),0.25)",
              background: "var(--card)", color: "var(--ink)", fontWeight: 600, fontSize: 12.5, cursor: "pointer",
            }}
          >
            {tr(isAr, "Set exam", "تحديد الامتحان")}
          </button>
        </div>
      );
    }
    return null;
  }

  if (!active) return null;

  const accent = active.color || cfg.color || "#e85d04";
  // The card's own colour decides its text colour. It used to inherit
  // --on-accent, which is picked against the app accent, not against a colour
  // someone chose for this exam: white on the teal #2a9d8f is 3.32:1.
  const onAccent =
    typeof accent === "string" && /^#[0-9a-fA-F]{6}$/.test(accent)
      ? pickOnAccentColor(hexToRgb(accent))
      : "var(--on-accent, #fff)";
  const label = isAr
    ? (active.labelAr || active.labelEn || "الامتحان")
    : (active.labelEn || active.labelAr || "Exam");

  const nextUpcoming = queue.sorted?.find((it) => {
    if (it.id === active.id) return false;
    const ts = examItemTimestamp(it);
    return ts != null && ts > now;
  });

  function Unit({ value, unitEn, unitAr }) {
    return (
      <div style={{
        minWidth: 44, textAlign: "center", padding: "6px 4px",
        background: "rgba(255,255,255,0.14)", borderRadius: 8,
      }}>
        <div style={{ fontSize: 18, fontWeight: 800, color: onAccent, fontVariantNumeric: "tabular-nums", lineHeight: 1.1 }}>
          {String(value).padStart(2, "0")}
        </div>
        <div style={{ fontSize: 9.5, fontWeight: 700, color: onAccent, opacity: 0.85, marginTop: 2, letterSpacing: "0.02em" }}>
          {isAr ? unitAr : unitEn}
        </div>
      </div>
    );
  }

  return (
    <div
      className="exam-banner"
      role="region"
      dir={isAr ? "rtl" : "ltr"}
      aria-label={tr(isAr, "Exam countdown", "عدّاد الامتحان")}
      style={{
        margin: 0,
        padding: "14px 14px 12px",
        borderRadius: 12,
        background: `linear-gradient(135deg, ${accent}, ${accent}cc)`,
        border: `1px solid ${accent}`,
        boxShadow: `0 8px 24px -10px ${accent}99`,
        color: onAccent,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <FlameIcon size={18} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase", opacity: 0.9 }}>
            {label}
            {queue.total > 1 && (
              <span style={{ opacity: 0.85, fontWeight: 600 }}>
                {" · "}
                {tr(
                  isAr,
                  `${Math.min(queue.index + 1, queue.total)} of ${queue.total}`,
                  `${Math.min(queue.index + 1, queue.total)} من ${queue.total}`
                )}
              </span>
            )}
          </div>
          <div style={{ fontSize: 13.5, fontWeight: 600, marginTop: 1 }}>
            {parts.past
              ? tr(isAr, "Exam has passed", "الامتحان عدّى")
              : tr(isAr, "Time remaining", "الوقت المتبقي")}
          </div>
        </div>
        {isAdmin && typeof onOpenExamSettings === "function" && (
          <button
            type="button"
            onClick={onOpenExamSettings}
            style={{
              padding: "5px 10px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.35)",
              background: "rgba(255,255,255,0.15)", color: onAccent, fontWeight: 600, fontSize: 11.5, cursor: "pointer",
            }}
          >
            {tr(isAr, "Edit", "تعديل")}
          </button>
        )}
      </div>

      {!parts.past && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
          {(parts.weeks > 0 || parts.totalDays >= 7) && (
            <Unit value={parts.weeks} unitEn="WEEKS" unitAr="أسبوع" />
          )}
          <Unit value={parts.days} unitEn="DAYS" unitAr="يوم" />
          <Unit value={parts.hours} unitEn="HRS" unitAr="ساعة" />
          <Unit value={parts.minutes} unitEn="MIN" unitAr="دقيقة" />
          <span className="exam-unit-sec">
            <Unit value={parts.seconds} unitEn="SEC" unitAr="ثانية" />
          </span>
        </div>
      )}

      {parts.past && nextUpcoming && (
        <div style={{ fontSize: 12.5, marginBottom: 10, opacity: 0.95 }}>
          {tr(
            isAr,
            `Next: ${nextUpcoming.labelAr || nextUpcoming.labelEn || nextUpcoming.date}`,
            `التالي: ${nextUpcoming.labelEn || nextUpcoming.labelAr || nextUpcoming.date}`
          )}
        </div>
      )}

      {!parts.past && nextUpcoming && queue.total > 1 && (
        <div style={{ fontSize: 11.5, marginBottom: 8, opacity: 0.88 }}>
          {tr(
            isAr,
            `After this → ${nextUpcoming.labelAr || nextUpcoming.labelEn || nextUpcoming.date}`,
            `بعده → ${nextUpcoming.labelEn || nextUpcoming.labelAr || nextUpcoming.date}`
          )}
        </div>
      )}

      {!parts.past && pace.perDay > 0 && (
        <div
          style={{
            fontSize: 12.5,
            marginTop: 8,
            paddingTop: 8,
            borderTop: "1px solid rgba(255,255,255,0.25)",
            display: "flex",
            flexWrap: "wrap",
            gap: 6,
            alignItems: "center",
            opacity: 0.98,
          }}
        >
          <span style={{ fontWeight: 700 }}>
            {tr(
              isAr,
              `${pace.perDay} a day to finish`,
              `${pace.perDay} في اليوم وتخلص`
            )}
          </span>
          <span style={{ opacity: 0.9 }}>
            {tr(
              isAr,
              // Three different scopes share this line: words left in this
              // section, days until the exam, and words studied today across
              // every section. Unlabelled, "1 a day to finish · 2 left, 178
              // days" reads as if finishing takes 178 days.
              `· ${pace.remaining} ${pace.remaining === 1 ? "word" : "words"} left · ${pace.daysLeft} ${pace.daysLeft === 1 ? "day" : "days"} to the exam`,
              `· فاضل ${pace.remaining} كلمة · ${pace.daysLeft} ${pace.daysLeft === 1 ? "يوم" : "أيام"} على الامتحان`
            )}
          </span>
          <span style={{ opacity: 0.9, fontWeight: 600 }}>
            {pace.doneToday > 0
              ? tr(isAr, `· today ${pace.doneToday}`, `· النهاردة ${pace.doneToday}`)
              : tr(isAr, "· none today yet", "· ولا كلمة النهاردة")}
          </span>
        </div>
      )}

      {/* One message, not two. The plan line above already says what to do
          today, so "no weak words right now" only appears when there is no
          plan line to carry that thought — never contradicting it. */}
      {(!parts.past && pace.perDay > 0) && weakCount === 0 ? null : (
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <span
          className={weakCount > 0 ? "" : "exam-weak-idle"}
          style={{ fontSize: 12.5, opacity: 0.95 }}
        >
          {weakCount > 0
            ? tr(isAr, `${weakCount} weak/due words`, `${weakCount} كلمة ضعيفة/مستحقة`)
            : tr(isAr, "No weak words right now", "مفيش كلمات ضعيفة دلوقتي")}
        </span>
        {weakCount > 0 && typeof onOpenExamMode === "function" && (
          <button
            type="button"
            onClick={onOpenExamMode}
            style={{
              marginInlineStart: "auto",
              padding: "7px 12px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.4)",
              background: "rgba(255,255,255,0.2)", color: onAccent, fontWeight: 700, fontSize: 12.5, cursor: "pointer",
              display: "inline-flex", alignItems: "center", gap: 5,
            }}
          >
            <FlameIcon size={13} />
            {tr(isAr, "Exam practice", "تدريب الامتحان")}
          </button>
        )}
      </div>
      )}
    </div>
  );
}
