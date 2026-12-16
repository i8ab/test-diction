import { useMemo } from "react";
import { tr } from "../../lib/config/i18n";
import { INK } from "../../lib/config/theme";
import { Z_INDEX } from "../../lib/config/zIndex";
import { XIcon } from "../common/Icons";
import { buildStudyPlan } from "../../lib/utils/studyPlan";
import { num } from "../../lib/utils/formatNum";

/**
 * Today's plan, worked out on the device.
 *
 * Everything here comes from data the app already holds: the spaced-repetition
 * due dates, the words sitting at the lowest level, and the exam countdown. No
 * model, no network call, nothing per use. It can only plan from words that are
 * already in the dictionary, and it says so.
 */
export default function StudyCoachModal({
  entries,
  studiedIds,
  srsDueAt,
  srsBox,
  examDate,
  dailyTarget,
  isAr,
  onClose,
  onStartQuiz,
}) {
  // "Weak" means the word is sitting at the bottom of the box. Level 0 counts
  // for more than level 1, which is why the weight falls as the level rises.
  const wrongCounts = useMemo(() => {
    const m = {};
    for (const [id, level] of Object.entries(srsBox || {})) {
      const n = Number(level);
      if (Number.isFinite(n) && n <= 1) m[id] = 3 - n;
    }
    return m;
  }, [srsBox]);

  const plan = useMemo(
    () =>
      buildStudyPlan({
        entries,
        studiedIds,
        srsDueAt,
        wrongCounts,
        examDate,
        dailyTarget,
      }),
    [entries, studiedIds, srsDueAt, wrongCounts, examDate, dailyTarget]
  );

  const rows = [
    { label: tr(isAr, "due today", "مستحقة النهارده"), value: plan.due.length, tone: "#0f7f9c", bg: "rgba(25,167,206,0.12)" },
    { label: tr(isAr, "weak", "ضعيفة"), value: plan.weak.length, tone: "#8a5a0f", bg: "rgba(201,130,26,0.14)" },
    { label: tr(isAr, "new", "جديدة"), value: plan.fresh.length, tone: "#2f7d4f", bg: "rgba(47,158,88,0.12)" },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(isAr, "Study coach", "مساعد المذاكرة")}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: Z_INDEX.MODAL,
        background: "var(--paper)",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "10px 14px",
          borderBottom: "1px solid rgba(var(--border-rgb),0.12)",
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: INK }}>
            {tr(isAr, "Study coach", "مساعد المذاكرة")}
          </h1>
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
            {plan.daysToExam === null
              ? tr(isAr, "No exam date set", "مفيش تاريخ امتحان متحدد")
              : tr(isAr, `${plan.daysToExam} days to the exam`, `فاضل ${num(plan.daysToExam, true)} يوم للامتحان`)}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr(isAr, "Close", "إغلاق")}
          style={{
            width: 38,
            height: 38,
            borderRadius: 10,
            border: "1px solid rgba(var(--border-rgb),0.16)",
            background: "transparent",
            color: INK,
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
          }}
        >
          <XIcon size={18} />
        </button>
      </header>

      <div style={{ flex: 1, overflowY: "auto", padding: "18px 16px 100px" }}>
        <p
          style={{
            margin: 0,
            fontFamily: "var(--font-display)",
            fontSize: 19,
            lineHeight: 1.55,
            fontWeight: 600,
            color: INK,
          }}
        >
          {isAr ? plan.line.ar : plan.line.en}
        </p>

        <div style={{ display: "flex", gap: 8, marginTop: 18, flexWrap: "wrap" }}>
          {rows.map((r) => (
            <span
              key={r.label}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "6px 12px",
                borderRadius: 999,
                fontSize: 12.5,
                fontWeight: 700,
                background: r.bg,
                color: r.tone,
              }}
            >
              {num(r.value, isAr)} {r.label}
            </span>
          ))}
        </div>

        <p style={{ marginTop: 20, fontSize: 12.5, lineHeight: 1.65, color: "var(--muted)" }}>
          {tr(
            isAr,
            "It plans from the words already in this dictionary: what is due, what is weakest, and what you have not started. It does not add words and it does not fetch anything.",
            "بيخطّط من الكلمات اللي في القاموس أصلًا: اللي مستحق، واللي أضعف، واللي لسه ما بدأتهوش. مش بيضيف كلمات ومش بيجيب حاجة من النت."
          )}
        </p>
      </div>

      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          padding: "12px 14px calc(12px + env(safe-area-inset-bottom, 0px))",
          background: "color-mix(in srgb, var(--paper) 92%, transparent)",
          borderTop: "1px solid rgba(var(--border-rgb),0.12)",
        }}
      >
        <button
          type="button"
          disabled={!plan.ids.length}
          onClick={() => {
            if (!plan.ids.length) return;
            onStartQuiz?.(plan.ids);
            onClose?.();
          }}
          style={{
            width: "100%",
            padding: "13px 16px",
            borderRadius: 12,
            border: "none",
            background: plan.ids.length ? "var(--accent-1)" : "rgba(0,0,0,0.08)",
            color: plan.ids.length ? "var(--on-accent, #fff)" : "var(--muted)",
            fontSize: 15,
            fontWeight: 800,
            cursor: plan.ids.length ? "pointer" : "not-allowed",
          }}
        >
          {tr(
            isAr,
            `Start a quiz on these ${plan.ids.length} word${plan.ids.length === 1 ? "" : "s"}`,
            `ابدأ اختبار على ${num(plan.ids.length, true)} كلمة`
          )}
        </button>
      </div>
    </div>
  );
}
