/**
 * Per-account progress mutations (studied, favorites, SRS, quiz, dictation).
 * Extracted from App.jsx — same behavior, less duplication around achievements.
 */
import { unlockAchievements } from "./achievements";
import { reportFailure } from "../utils/failure";
import { srsCardLevel } from "../utils/quizHelpers";
import {
  grantStudyWord,
  grantQuizCorrect,
  grantQuizSession,
  grantSrsPromote,
  grantFavorite,
  grantStreakBonus,
} from "./xp";
import { getTodayTimerMinutes, getTotalTimerMinutes } from "./goals";
import { computeStudyStreak } from "./streak";
import {
  srsLevelFromStats,
  applySm2,
  correctToQuality,
  getCardState,
  loadSrsPrefs,
} from "../utils/quizHelpers";

/** Read local dictation round counter for an account. */
export function loadDictationRounds(accountCode) {
  try {
    return Number(localStorage.getItem("twoTongues.dictationRounds." + accountCode) || 0);
  } catch (_) {
    return 0;
  }
}

/** Bump and persist dictation rounds; returns the new count. */
export function bumpDictationRounds(accountCode) {
  const k = "twoTongues.dictationRounds." + (accountCode || "guest");
  let n = 0;
  try {
    n = Number(localStorage.getItem(k) || 0) + 1;
    localStorage.setItem(k, String(n));
  } catch (e) {
    // This counter feeds the streak and the study achievements.
    reportFailure("study-counter", e);
  }
  return n;
}

/**
 * Attach achievement unlocks based on current account progress.
 * Safe no-op on failure so progress saves never break.
 */
export function applyProgressAchievements(account, accountCode, dictationRounds) {
  try {
    const rounds =
      dictationRounds != null ? dictationRounds : loadDictationRounds(accountCode);
    const box = {};
    // Same rule as the level shown on a card: the scheduler's interval wins
    // when there is one. Counting mastery from the accuracy counter alone
    // marked words "mastered" while the word list showed them at box 0.
    for (const id of Object.keys(account.srsCards || {})) {
      const fromCard = srsCardLevel(account.srsCards[id]);
      if (fromCard != null) box[id] = fromCard;
    }
    for (const id of Object.keys(account.srsStats || {})) {
      if (box[id] == null) box[id] = srsLevelFromStats(account.srsStats[id]);
    }
    return unlockAchievements(account, {
      streak: computeStudyStreak(account.studiedAt || {}),
      srsBox: box,
      timerMinutesTotal: getTotalTimerMinutes(),
      dictationRounds: rounds,
    });
  } catch (_) {
    return account;
  }
}

/** Guest-mode studied toggle (localStorage only). */
export function toggleGuestStudied(entryId, setAccounts) {
  try {
    const raw = localStorage.getItem("twoTongues.guestStudied");
    const data = raw ? JSON.parse(raw) : { studied: [], studiedAt: {} };
    const current = data.studied || [];
    const currentAt = data.studiedAt || {};
    const nowStudying = !current.includes(entryId);
    const nextStudied = nowStudying
      ? [...current, entryId]
      : current.filter((id) => id !== entryId);
    const nextStudiedAt = { ...currentAt };
    if (nowStudying) {
      nextStudiedAt[entryId] = Date.now();
      try {
        grantStudyWord("guest", entryId);
      } catch (e) {
        // The study mark itself still lands; only the achievement did not.
        reportFailure("achievement:study", e, { entryId });
      }
    } else delete nextStudiedAt[entryId];
    localStorage.setItem(
      "twoTongues.guestStudied",
      JSON.stringify({ studied: nextStudied, studiedAt: nextStudiedAt })
    );
    setAccounts((prev) => {
      const others = prev.filter((a) => a.code !== "guest");
      return [
        ...others,
        {
          code: "guest",
          name: "Guest",
          studied: nextStudied,
          studiedAt: nextStudiedAt,
          favorites: [],
        },
      ];
    });
  } catch (e) {
    reportFailure("progress-achievements", e);
  }
}

/**
 * Toggle studied for a signed-in account via persistAccounts.
 * Uses absolute desired state so conflict retries don't double-flip.
 */
export async function toggleStudied({
  entryId,
  accountCode,
  accounts,
  persistAccounts,
}) {
  if (accountCode === "guest") return; // caller should use toggleGuestStudied

  const acct = accounts.find((a) => a.code === accountCode);
  const current = (acct && acct.studied) || [];
  const wantStudied = !current.includes(entryId);
  const stampedAt = Date.now();
  if (wantStudied) {
    try {
      grantStudyWord(accountCode, entryId);
      try {
        grantStreakBonus(
          accountCode,
          computeStudyStreak({ ...((acct && acct.studiedAt) || {}), [entryId]: stampedAt })
        );
      } catch (e) {
        reportFailure("streak-record", e);
      }
    } catch (e) {
      reportFailure("streak-record:outer", e);
    }
  }
  await persistAccounts((curAccounts) =>
    curAccounts.map((a) => {
      if (a.code !== accountCode) return a;
      const studied = a.studied || [];
      const studiedAt = { ...(a.studiedAt || {}) };
      const has = studied.includes(entryId);
      let next = a;
      if (wantStudied && !has) {
        next = {
          ...a,
          studied: [...studied, entryId],
          studiedAt: { ...studiedAt, [entryId]: stampedAt },
        };
      } else if (!wantStudied && has) {
        const nextAt = { ...studiedAt };
        delete nextAt[entryId];
        next = { ...a, studied: studied.filter((id) => id !== entryId), studiedAt: nextAt };
      } else {
        return a;
      }
      return applyProgressAchievements(next, accountCode);
    })
  );
}

export async function toggleFavorite({ entryId, accountCode, accounts, persistAccounts }) {
  const acct = accounts.find((a) => a.code === accountCode);
  const current = (acct && acct.favorites) || [];
  const wantFavorite = !current.includes(entryId);
  if (wantFavorite) {
    try {
      grantFavorite(accountCode, entryId);
    } catch (e) {
      reportFailure("achievement:favorite", e, { entryId });
    }
  }
  await persistAccounts((curAccounts) =>
    curAccounts.map((a) => {
      if (a.code !== accountCode) return a;
      const favorites = a.favorites || [];
      const has = favorites.includes(entryId);
      let next = a;
      if (wantFavorite && !has) next = { ...a, favorites: [...favorites, entryId] };
      else if (!wantFavorite && has)
        next = { ...a, favorites: favorites.filter((id) => id !== entryId) };
      else return a;
      return applyProgressAchievements(next, accountCode);
    })
  );
}

export async function recordSrsAnswer({
  entryId,
  correct,
  qualityOverride,
  accountCode,
  persistAccounts,
}) {
  try {
    let prevBox = 0;
    let nextBox = 0;
    await persistAccounts((curAccounts) =>
      curAccounts.map((a) => {
        if (a.code !== accountCode) return a;
        const prevStats = (a.srsStats && a.srsStats[entryId]) || { correct: 0, total: 0 };
        const isCorrect = qualityOverride != null ? qualityOverride > 0 : !!correct;
        const nextStats = {
          correct: prevStats.correct + (isCorrect ? 1 : 0),
          total: prevStats.total + 1,
        };
        const quality =
          qualityOverride != null ? qualityOverride : correctToQuality(!!correct);
        const prevCard = getCardState(entryId, a.srsCards, a.srsStats, a.srsDueAt);
        const { card, dueAt } = applySm2(prevCard, quality, loadSrsPrefs());
        // The box that moves is the one the person sees, and once a word has a
        // card that is the card's interval. Reading the accuracy counter here
        // meant a word the screen showed at box 0 (just lapsed) could still be
        // credited as a promotion, and a real promotion off a lapse earned
        // nothing.
        prevBox = srsCardLevel(prevCard) ?? srsLevelFromStats(prevStats);
        nextBox = srsCardLevel(card) ?? srsLevelFromStats(nextStats);
        let next = {
          ...a,
          srsStats: { ...(a.srsStats || {}), [entryId]: nextStats },
          srsDueAt: { ...(a.srsDueAt || {}), [entryId]: dueAt },
          srsCards: { ...(a.srsCards || {}), [entryId]: card },
        };
        return applyProgressAchievements(next, accountCode);
      })
    );
    try {
      const isCorrect = qualityOverride != null ? qualityOverride > 0 : !!correct;
      if (isCorrect) grantQuizCorrect(accountCode, entryId);
      if (nextBox > prevBox) grantSrsPromote(accountCode, entryId, nextBox);
    } catch (e) {
      reportFailure("achievement:srs", e, { entryId });
    }
  } catch (e) {
    // An SRS answer that did not record is a review the person will see again
    // tomorrow with no sign that it was ever counted.
    reportFailure("srs-answer", e, { entryId });
  }
}

export async function dictationRoundFinished({ accountCode, persistAccounts }) {
  if (!accountCode || accountCode === "guest") {
    bumpDictationRounds(accountCode || "guest");
    return;
  }
  const rounds = bumpDictationRounds(accountCode);
  try {
    await persistAccounts((curAccounts) =>
      curAccounts.map((a) => {
        if (a.code !== accountCode) return a;
        return applyProgressAchievements(a, accountCode, rounds);
      })
    );
  } catch (e) {
    reportFailure("progress-achievements:rounds", e);
  }
}

/**
 * Whether a finished session was perfect.
 *
 * The quiz screen sends `score`, the exam screen sends `correct`, and this used
 * to read only `correct`, so a perfect quiz never counted as one and the
 * achievement it should have granted never appeared.
 */
export function isPerfectQuiz(result) {
  if (!result) return false;
  const total = Number(result.total) || 0;
  const correct = Number(result.correct != null ? result.correct : result.score) || 0;
  return total >= 5 && correct === total;
}

/**
 * A quiz save that fails must not look like one that worked.
 *
 * This used to end in a bare `catch (_) {}`: the finish screen said the quiz
 * was recorded, nothing was written, and the achievement the session crossed
 * was never granted. The reason now reaches the console and a listener, and
 * the caller keeps its optimistic UI - a thrown error here would leave the
 * person stuck on a result screen they cannot leave.
 */
function reportQuizSaveFailure(stage, error) {
  const reason = String((error && error.message) || error || "unknown");
  try {
    // eslint-disable-next-line no-console
    console.error(`[quiz-save] ${stage} failed: ${reason}`, error);
  } catch (_) {}
  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("twotongues:saveerror", {
          detail: { scope: "quiz", stage, message: reason },
        })
      );
    }
  } catch (_) {}
}

export async function saveQuizResult({ result, accountCode, persistAccounts }) {
  try {
    try {
      const sid = (result && (result.id || result.sessionId || result.at)) || Date.now();
      const perfect = isPerfectQuiz(result);
      grantQuizSession(accountCode, String(sid), {
        perfect,
        questionCount: result && result.total,
      });
    } catch (e) {
      reportQuizSaveFailure("grant", e);
    }
    await persistAccounts((curAccounts) =>
      curAccounts.map((a) => {
        if (a.code !== accountCode) return a;
        const history = a.quizHistory || [];
        // One finished quiz must land once. A second save of the same session
        // (a double finish, a retry after a failed flush) used to append a
        // second row, which counted as a second quiz and minted a second
        // achievement - "1 quiz" and "2 quizzes" for a single quiz.
        const resultId = String((result && (result.id || result.sessionId)) || "");
        const resultAt = Number(result && result.at) || 0;
        const duplicate = history.some((h) => {
          if (!h) return false;
          const hid = String(h.id || h.sessionId || "");
          if (resultId && hid && hid === resultId) return true;
          const hat = Number(h.at) || 0;
          return Boolean(resultAt && hat && Math.abs(hat - resultAt) < 5000);
        });
        if (duplicate) return a;
        const nextHistory = [...history, result].slice(-50);
        const next = { ...a, quizHistory: nextHistory };
        return applyProgressAchievements(next, accountCode);
      })
    );
  } catch (e) {
    reportQuizSaveFailure("persist", e);
  }
}

/** Priority levels for a word: 3 = high, 2 = medium, 1 = low, 0 / missing = none */
export const PRIORITY_LEVELS = [
  { value: 0, en: "None", ar: "بدون", color: "var(--muted)" },
  { value: 1, en: "Low", ar: "منخفضة", color: "#34c759" },
  { value: 2, en: "Medium", ar: "متوسطة", color: "#ff9f0a" },
  { value: 3, en: "High", ar: "عالية", color: "#ff3b30" },
];

export function getWordPriority(account, entryId) {
  if (!account || !entryId) return 0;
  const map = account.wordPriorities || {};
  const v = Number(map[entryId]);
  return v >= 1 && v <= 3 ? v : 0;
}

/**
 * Cycle or set priority for a word on the current account.
 * If `nextValue` is provided, set it; otherwise cycle 0 → 3 → 2 → 1 → 0.
 */
export async function setWordPriority({
  entryId,
  nextValue,
  accountCode,
  persistAccounts,
}) {
  if (!entryId || !accountCode || accountCode === "guest") {
    // guest: localStorage only
    try {
      const key = "twoTongues.guestPriorities";
      const raw = localStorage.getItem(key);
      const map = raw ? JSON.parse(raw) : {};
      let v = nextValue;
      if (v == null) {
        const cur = Number(map[entryId]) || 0;
        v = cur === 0 ? 3 : cur === 3 ? 2 : cur === 2 ? 1 : 0;
      }
      if (v === 0) delete map[entryId];
      else map[entryId] = v;
      localStorage.setItem(key, JSON.stringify(map));
    } catch (e) {
      // An SRS box that does not move is a word stuck in the wrong interval.
      reportFailure("srs-box", e);
    }
    return;
  }
  await persistAccounts((curAccounts) =>
    curAccounts.map((a) => {
      if (a.code !== accountCode) return a;
      const map = { ...(a.wordPriorities || {}) };
      let v = nextValue;
      if (v == null) {
        const cur = Number(map[entryId]) || 0;
        v = cur === 0 ? 3 : cur === 3 ? 2 : cur === 2 ? 1 : 0;
      }
      if (v === 0) delete map[entryId];
      else map[entryId] = v;
      return { ...a, wordPriorities: map };
    })
  );
}
