/**
 * Today's study plan, worked out on the device from what the app already knows.
 *
 * There is no model and no network call here: the plan comes from the spaced
 * repetition due dates, the words answered wrong most often, and how close the
 * exam is. It can only plan from words that are already in the dictionary.
 */

import { arDigits } from "./formatNum";

const MIN_PER_WORD = 0.6; // answering one word, roughly, in minutes

/**
 * @param {object} args
 * @param {Array<{id: string}>} args.entries words available in this section
 * @param {Set<string>|string[]} [args.studiedIds] words already marked learned
 * @param {Object<string, number>} [args.srsDueAt] word id -> next due timestamp
 * @param {Object<string, number>} [args.wrongCounts] word id -> times answered wrong
 * @param {number|string|null} [args.examDate] exam date, ms or ISO string
 * @param {number} [args.dailyTarget] the person's own daily word target
 * @param {number} [args.now] current time, for tests
 * @returns {{ids: string[], due: string[], weak: string[], fresh: string[],
 *   target: number, minutes: number, daysToExam: number|null,
 *   line: {en: string, ar: string}}}
 */
export function buildStudyPlan({
  entries = [],
  studiedIds = [],
  srsDueAt = {},
  wrongCounts = {},
  examDate = null,
  dailyTarget = 20,
  now = Date.now(),
} = {}) {
  const studied = studiedIds instanceof Set ? studiedIds : new Set(studiedIds || []);
  const ids = (entries || []).map((e) => e && e.id).filter(Boolean);

  const daysToExam = (() => {
    if (!examDate) return null;
    const when = typeof examDate === "number" ? examDate : Date.parse(String(examDate));
    if (!Number.isFinite(when)) return null;
    return Math.max(0, Math.ceil((when - now) / 86400000));
  })();

  // The closer the exam, the more words a day. A fortnight out is the point
  // where adding words starts to pay off; a month out it does not.
  // The person's own target is theirs to set; a floor would quietly override it.
  const base = Math.max(1, Number(dailyTarget) || 20);
  const target = daysToExam === null ? base : daysToExam <= 7 ? base * 2 : daysToExam <= 14 ? Math.round(base * 1.5) : base;

  const due = [];
  const weak = [];
  const fresh = [];
  for (const id of ids) {
    if (studied.has(id)) {
      const at = Number(srsDueAt?.[id]);
      if (Number.isFinite(at) && at <= now) due.push(id);
      else if ((wrongCounts?.[id] || 0) > 0) weak.push(id);
    } else {
      fresh.push(id);
    }
  }

  // Most overdue first, then the words answered wrong most often.
  due.sort((a, b) => Number(srsDueAt?.[a] || 0) - Number(srsDueAt?.[b] || 0));
  weak.sort((a, b) => (wrongCounts?.[b] || 0) - (wrongCounts?.[a] || 0));

  const picked = [];
  const take = (list) => {
    for (const id of list) {
      if (picked.length >= target) return;
      picked.push(id);
    }
  };
  take(due);
  take(weak);
  take(fresh);

  const dueInPlan = picked.filter((id) => due.includes(id)).length;
  const weakInPlan = picked.filter((id) => weak.includes(id)).length;
  const freshInPlan = picked.length - dueInPlan - weakInPlan;
  const minutes = Math.max(1, Math.round(picked.length * MIN_PER_WORD));

  const examNote = daysToExam === null ? "" : ` ${daysToExam}d to the exam.`;
  const examNoteAr = daysToExam === null ? "" : ` فاضل ${daysToExam} يوم للامتحان.`;

  return {
    ids: picked,
    due: picked.filter((id) => due.includes(id)),
    weak: picked.filter((id) => weak.includes(id)),
    fresh: picked.filter((id) => fresh.includes(id)),
    target,
    minutes,
    daysToExam,
    line: {
      en: picked.length
        ? `Today: ${dueInPlan} due + ${weakInPlan} weak + ${freshInPlan} new, about ${minutes} minutes.${examNote}`
        : "Nothing to study yet. Add words or mark a few as studied.",
      ar: picked.length
        ? arDigits(`النهارده: ${dueInPlan} مستحقة + ${weakInPlan} ضعيفة + ${freshInPlan} جديدة، حوالي ${minutes} دقيقة.${examNoteAr}`)
        : "مفيش حاجة للمذاكرة دلوقتي. ضيف كلمات أو علّم شوية كمتعلمة.",
    },
  };
}
