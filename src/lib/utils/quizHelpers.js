import { getEntrySenses, posLabel } from "./wordTypes";
import { familyMembers } from "./wordFamily";
import { entryHasMeaning } from "./wordQuality";
// SRS + quiz helpers shared across Quiz, Stats, MainView, App.

export function uid() {
  return (
    Date.now().toString(36) +
    Math.random().toString(36).slice(2, 10)
  );
}

/** Fisher–Yates shuffle (returns a new array). */
export function shuffleArray(arr) {
  const a = [...(arr || [])];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Local calendar day key: "YYYY-M-D" (month is 0-based like Date#getMonth). */
// Day key convention: UNPADDED and 0-BASED month (2026-11-17 is 17 Dec
// 2026). To-do dates, achievements and the schedule use the padded 1-based
// form instead; keep a store on one convention and never compare across them.
export function dateKey(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** Intervals (ms) for SRS boxes 0..5 */
export const SRS_LEVEL_INTERVALS_MS = [
  10 * 60 * 1000, // 0 — 10 min (relearn)
  1 * 60 * 60 * 1000, // 1 — 1 hour
  24 * 60 * 60 * 1000, // 2 — 1 day
  3 * 24 * 60 * 60 * 1000, // 3 — 3 days
  7 * 24 * 60 * 60 * 1000, // 4 — 1 week
  30 * 24 * 60 * 60 * 1000, // 5 — ~1 month
];

export const SRS_BOX_LABELS = [
  { en: "Relearn", ar: "إعادة" },
  { en: "1 hour", ar: "ساعة" },
  { en: "1 day", ar: "يوم" },
  { en: "3 days", ar: "٣ أيام" },
  { en: "1 week", ar: "أسبوع" },
  { en: "Mastered", ar: "متقن" },
];

/**
 * Map cumulative correct/total stats to an SRS box level 0..5.
 * Never decreases on correct answers; level is based on accuracy + volume.
 */
/**
 * Map cumulative correct/total (+ optional consecutive correct) to SRS box 0..5.
 * Mastery-focused: higher accuracy and volume required; streak of correct
 * answers can accelerate progress, while low accuracy keeps the item low.
 */
export function srsLevelFromStats(stats) {
  if (!stats || !stats.total) return 0;
  const { correct = 0, total = 0, streak = 0 } = stats;
  const ratio = correct / total;
  // Hard floor on weak accuracy
  if (total < 2 || ratio < 0.5) return 0;
  if (total < 4 || ratio < 0.65) return 1;
  if (total < 6 || ratio < 0.75) return streak >= 2 ? 3 : 2;
  if (total < 10 || ratio < 0.85) return streak >= 3 ? 4 : 3;
  if (ratio < 0.92) return streak >= 4 ? 5 : 4;
  // Mastered only with strong accuracy and repeated success
  return streak >= 3 || (total >= 12 && ratio >= 0.95) ? 5 : 4;
}

/**
 * The level a word is shown at, from the scheduler's own view of it.
 *
 * There are two things called "level" in this app: the SM-2 card
 * (account.srsCards[id], which decides when a word comes back) and the plain
 * accuracy counter (account.srsStats[id], which srsLevelFromStats turns into a
 * 0-5 level). Only the card knows about lapses, ease and intervals, so once a
 * word has a card its level comes from the card's interval. Words that have
 * never been through the scheduler keep the accuracy level, which is all an
 * old account has.
 */
export function srsCardLevel(card) {
  if (!card) return null;
  const interval = Number(card.interval) || 0;
  if (interval <= 0) return 0;
  if (interval < 1) return 1;
  if (interval < 3) return 2;
  if (interval < 7) return 3;
  if (interval < 21) return 4;
  return 5;
}

/** Level for one word: the card's when there is one, accuracy otherwise. */
export function entryLevel(entryId, srsCards, srsStats) {
  const card = srsCards && srsCards[entryId];
  const fromCard = srsCardLevel(card);
  if (fromCard != null) return fromCard;
  return srsLevelFromStats(srsStats && srsStats[entryId]);
}

export function isSrsDue(entryId, srsDueAt, studiedAt = null) {
  if (!srsDueAt || srsDueAt[entryId] == null) {
    // Never scheduled: treat as due only if never studied, or studied long enough ago
    if (studiedAt && studiedAt[entryId]) {
      const ago = Date.now() - Number(studiedAt[entryId]);
      // Grace: at least 30 minutes after last study before prompting again
      if (ago < 30 * 60 * 1000) return false;
    }
    return true;
  }
  const due = Number(srsDueAt[entryId]);
  // Hard grace: even if due time passed, wait at least 20 min after last study
  if (studiedAt && studiedAt[entryId]) {
    const ago = Date.now() - Number(studiedAt[entryId]);
    if (ago < 20 * 60 * 1000) return false;
  }
  return due <= Date.now();
}

export function formatDueIn(dueMs, isAr) {
  if (dueMs == null) return isAr ? "مستحق" : "Due";
  const diff = dueMs - Date.now();
  if (diff <= 0) return isAr ? "الآن" : "Now";
  const mins = Math.round(diff / 60000);
  if (mins < 60) return isAr ? `${mins} د` : `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return isAr ? `${hours} س` : `${hours}h`;
  const days = Math.round(hours / 24);
  return isAr ? `${days} ي` : `${days}d`;
}

/** Consecutive days ending today (or yesterday if today empty) from studiedAt map */
export function computeStreak(studiedAt, nowMs = Date.now()) {
  const days = new Set();
  for (const t of Object.values(studiedAt || {})) {
    if (typeof t !== "number") continue;
    const d = new Date(t);
    days.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
  }
  if (!days.size) return 0;
  let streak = 0;
  const cursor = new Date(nowMs);
  cursor.setHours(0, 0, 0, 0);
  // Allow streak to count if last activity was yesterday (still "active")
  const todayKey = `${cursor.getFullYear()}-${cursor.getMonth()}-${cursor.getDate()}`;
  if (!days.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
    const yKey = `${cursor.getFullYear()}-${cursor.getMonth()}-${cursor.getDate()}`;
    if (!days.has(yKey)) return 0;
  }
  while (true) {
    const key = `${cursor.getFullYear()}-${cursor.getMonth()}-${cursor.getDate()}`;
    if (!days.has(key)) break;
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function quizRangeStart(rangeKey, customMinutes, sessionStart) {
  const now = Date.now();
  if (rangeKey === "all") return 0;
  if (rangeKey === "session") return sessionStart || 0;
  if (rangeKey === "today") {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  if (rangeKey === "custom") {
    const m = Math.max(1, Number(customMinutes) || 60);
    return now - m * 60 * 1000;
  }
  const mins = Number(rangeKey) || 60;
  return now - mins * 60 * 1000;
}

/**
 * Select quiz candidate entries.
 * @param studiedFilter "studied" | "not_studied" | "both"
 * @param selectedIds optional Set of entry ids to restrict to (manual word pick)
 */
export function selectQuizEntries(entries, studiedIds, studiedAt, rangeStart, studiedFilter = "studied", selectedIds = null) {
  const set = studiedIds instanceof Set ? studiedIds : new Set(studiedIds || []);
  const pick = selectedIds instanceof Set ? selectedIds : (selectedIds ? new Set(selectedIds) : null);
  return (entries || []).filter((e) => {
    // A word with no meaning can never make a question: the answer side would
    // be empty. It stays in the dictionary so a meaning can be added, but it
    // does not enter a quiz.
    if (!entryHasMeaning(e)) return false;
    if (pick && !pick.has(e.id)) return false;
    const isStudied = set.has(e.id);
    if (studiedFilter === "studied" && !isStudied) return false;
    if (studiedFilter === "not_studied" && isStudied) return false;
    // "both" accepts either
    if (studiedFilter === "studied" || studiedFilter === "both") {
      const at = studiedAt && studiedAt[e.id];
      // Only apply time-range when filtering studied words that have a timestamp
      if (isStudied && rangeStart && typeof at === "number" && at < rangeStart) return false;
    }
    return true;
  });
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pairWords(pairs) {
  if (!Array.isArray(pairs)) return [];
  return pairs
    .map((p) => (typeof p === "string" ? p : (p && p.word) || ""))
    .map((w) => String(w || "").trim())
    .filter(Boolean);
}

function uniqueStrings(list) {
  const seen = new Set();
  const out = [];
  for (const s of list) {
    const t = String(s || "").trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

/** Build 5 options with exactly 2 correct answers (for multi-select). */
function buildMultiOptions(corrects, distractorPool, sameEntrySet) {
  const two = shuffle(corrects).slice(0, 2);
  const distractors = shuffle(
    distractorPool.filter((m) => m && !two.includes(m) && !sameEntrySet.has(m))
  ).slice(0, 3);
  // pad if pool is thin
  while (distractors.length < 3 && distractorPool.length > distractors.length) {
    const extra = distractorPool[Math.floor(Math.random() * distractorPool.length)];
    if (extra && !two.includes(extra) && !distractors.includes(extra) && !sameEntrySet.has(extra)) {
      distractors.push(extra);
    } else break;
  }
  return { corrects: two, options: shuffle([...two, ...distractors]).slice(0, 5) };
}

/** Build 4 options with 1 correct answer (single-choice MCQ). */
function buildSingleOptions(correct, distractorPool, excludeSet) {
  const distractors = shuffle(
    distractorPool.filter((m) => m && m !== correct && !excludeSet.has(m))
  ).slice(0, 3);
  while (distractors.length < 3 && distractorPool.length > distractors.length) {
    const extra = distractorPool[Math.floor(Math.random() * distractorPool.length)];
    if (extra && extra !== correct && !distractors.includes(extra) && !excludeSet.has(extra)) {
      distractors.push(extra);
    } else break;
  }
  return shuffle([correct, ...distractors]).slice(0, 4);
}

/**
 * Emit word-family questions for one entry: given one member, pick another.
 *
 * The prompt is the word he is studying and the right answer is one of its
 * family; the wrong answers are words from other entries, never another
 * member of the same family. Needs three distractors, so a thin dictionary
 * simply produces no family question instead of a two-option one.
 */
function pushFamilyQuestions(questions, { entry, allPool, allDerivatives, wordDir, wordFont, mode }) {
  if (mode !== "mcq") return;
  const members = familyMembers(entry).filter((m) => m.word);
  if (!members.length) return;
  const familyKeys = new Set([String(entry.word || "").trim().toLowerCase(), ...members.map((m) => m.word.toLowerCase())]);
  const promptMeaning = String(entry.meaning || (getEntrySenses(entry)[0] || {}).meaning || "").trim();

  // Forms of other words, never of this one. Same type as the answer first, so
  // the choice is between adjectives and not between an adjective and a noun.
  const seen = new Set();
  const derivatives = [];
  for (const d of Array.isArray(allDerivatives) ? allDerivatives : []) {
    const key = String((d && d.word) || "").trim().toLowerCase();
    if (!key || familyKeys.has(key) || seen.has(key)) continue;
    seen.add(key);
    derivatives.push({ word: String(d.word).trim(), pos: String((d && d.pos) || "") });
  }

  const asked = members.slice(0, 2);
  for (const member of asked) {
    const type = member.pos || "";
    // The question names the form it wants, so a member with no type stored
    // cannot be asked for; it still shows in the zoom view.
    if (!type) continue;

    // The options are mostly other forms of the same word: that is the skill
    // being tested — knowing which form is the adjective — and shape alone
    // cannot settle it, because the wrong answers come from the same stem.
    const siblingForms = members
      .filter((m) => m.word !== member.word && m.word)
      .map((m) => m.word)
      .slice(0, 2);
    const chosen = new Set([member.word.toLowerCase(), ...siblingForms.map((w) => w.toLowerCase())]);
    // Fill the rest from other families' forms first, so the options still look
    // like derivatives, then from ordinary words. Never a valid answer: every
    // word of this family is excluded from the fill.
    const otherForms = shuffle(derivatives.filter((d) => !familyKeys.has(d.word.toLowerCase())))
      .map((d) => d.word)
      .filter((w) => !chosen.has(w.toLowerCase()));
    const ordinary = uniqueStrings(allPool)
      .filter((w) => {
        const key = String(w).trim().toLowerCase();
        return key && !familyKeys.has(key) && !chosen.has(key);
      })
      .filter((w) => !otherForms.some((f) => f.toLowerCase() === w.toLowerCase()));
    const fill = [...otherForms, ...ordinary].filter((w) => !chosen.has(w.toLowerCase()));
    const need = Math.max(0, 3 - siblingForms.length);
    const distractors = fill.slice(0, need);
    if (distractors.length < need) continue; // cannot fill the row: skip the question
    const options = shuffle([member.word, ...siblingForms, ...distractors]);

    const typeEn = posLabel(type, false);
    const typeAr = posLabel(type, true);
    questions.push({
      id: `${entry.id}:family-${member.id || member.word}`,
      entryId: entry.id,
      word: entry.word,
      type: "family",
      mode: "mcq",
      pos: "",
      promptText: entry.word,
      promptDir: wordDir,
      promptFont: wordFont,
      // The meaning under the prompt is what makes the question answerable:
      // he reads what the word means, then picks the form asked for.
      promptMeaning,
      // The question itself names the form it wants: "What is the adjective of
      // resilience?" — "choose the word from the same family" left him guessing
      // which form was being asked for.
      typeLabel: {
        en: `What is the ${String(typeEn).toLowerCase()} of ${entry.word}?`,
        ar: `إيه ${typeAr} كلمة «${entry.word}»؟`,
      },
      optionDir: wordDir,
      optionFont: wordFont,
      options,
      correct: member.word,
      correctAnswers: [member.word],
      correctAnswer: member.word,
      selectCount: 1,
      multi: false,
      familyWord: member.word,
      familyPos: type,
      familyMeaning: member.meaning || "",
    });
  }
}

/**
 * Emit synonym / antonym questions for one entry.
 * - 1 pair word  → single-choice (only if ≥2 options; never one-option MCQ)
 * - 2+ pair words → multi-select pairs (pick both). Odd leftover is paired
 *   with the first word so every related word is tested without orphan singles.
 */
function pushPairQuestions(questions, {
  entry, list, allPool, type, wordDir, wordFont, mode,
}) {
  if (mode !== "mcq" || !list.length) return;
  const sameSet = new Set(list);
  const base = {
    entryId: entry.id,
    word: entry.word,
    promptText: entry.word,
    promptDir: wordDir,
    promptFont: wordFont,
    optionDir: wordDir,
    optionFont: wordFont,
    wordDir,
    wordFont,
    pos: "",
    mode: "mcq",
    type,
  };

  if (list.length === 1) {
    const correct = list[0];
    const options = buildSingleOptions(correct, allPool, sameSet);
    if (options.length < 2) return;
    questions.push({
      ...base,
      id: `${entry.id}:single-${type}`,
      meaning: correct,
      correct,
      correctAnswers: [correct],
      correctAnswer: correct,
      acceptedAnswers: list,
      options,
      selectCount: 1,
      multi: false,
    });
    return;
  }

  // 2+ → chunk into multi-select pairs (pick both of ~5).
  // Odd leftover is paired with the first word so it still gets tested —
  // never emit a one-option MCQ.
  const shuffledList = shuffle([...list]);
  let multiIdx = 0;
  for (let i = 0; i < shuffledList.length; i += 2) {
    let pair;
    if (i + 1 < shuffledList.length) {
      pair = [shuffledList[i], shuffledList[i + 1]];
    } else {
      pair = [shuffledList[i], shuffledList[0]];
    }
    const { corrects, options } = buildMultiOptions(pair, allPool, sameSet);
    if (corrects.length === 2 && options.length >= 4) {
      questions.push({
        ...base,
        id: `${entry.id}:multi-${type}-${multiIdx}`,
        meaning: corrects.join(" / "),
        correct: corrects[0],
        correctAnswers: corrects,
        correctAnswer: corrects.join(" | "),
        acceptedAnswers: list,
        options,
        selectCount: 2,
        multi: true,
      });
      multiIdx += 1;
    } else {
      // Multi failed → single per item only when ≥2 real options exist.
      for (const c of pair) {
        if (i + 1 >= shuffledList.length && c === shuffledList[0] && multiIdx > 0) continue;
        const opts = buildSingleOptions(c, allPool, sameSet);
        if (opts.length < 2) continue;
        questions.push({
          ...base,
          id: `${entry.id}:single-${type}-${c}`,
          meaning: c,
          correct: c,
          correctAnswers: [c],
          correctAnswer: c,
          acceptedAnswers: list,
          options: opts,
          selectCount: 1,
          multi: false,
        });
      }
    }
  }
}

export function buildQuiz(matchingEntries, allEntries, mode, distractorEntries = null) {
  // Guard here as well as in selectQuizEntries: buildQuiz is also called with
  // lists that were not selected through it (exam mode, cloze, unit quizzes),
  // and a meaning-less word there would produce a question with no answer.
  matchingEntries = (matchingEntries || []).filter(entryHasMeaning);
  allEntries = (Array.isArray(allEntries) ? allEntries : []).filter(entryHasMeaning);
  if (!matchingEntries || matchingEntries.length < 1) return [];
  if (mode === "cloze") return buildClozeQuiz(matchingEntries, allEntries, 25);
  const pool = matchingEntries.length >= 4 ? matchingEntries : allEntries || matchingEntries;

  // Collect global pools for distractors
  const allMeanings = [];
  const allSynonyms = [];
  const allAntonyms = [];
  // Every word the pool holds, plus every family member it names, so a family
  // question can be answered against a real choice of words.
  const allWords = [];
  // Every derivative the dictionary holds, with its type: the wrong answers for
  // a family question are forms of other words, so the choice tests knowing the
  // form rather than recognising the one word that looks related.
  const allDerivatives = [];
  // The words a family question can offer as wrong answers come from the whole
  // dictionary when it is handed to us, not only from the selection: a quiz of
  // one word has no other word in it to be wrong with, and that used to drop
  // the family question silently.
  const distractorSource = Array.isArray(distractorEntries) && distractorEntries.length ? distractorEntries : pool;
  for (const e of distractorSource) {
    const w = String((e && e.word) || "").trim();
    if (w) allWords.push(w);
    for (const m of familyMembers(e)) {
      allWords.push(m.word);
      allDerivatives.push({ word: m.word, pos: m.pos || "" });
    }
  }
  for (const e of pool) {
    const w = String((e && e.word) || "").trim();
    if (w) allWords.push(w);
    for (const m of familyMembers(e)) allWords.push(m.word);
  }
  for (const e of pool) {
    for (const s of getEntrySenses(e)) {
      if (s.meaning) allMeanings.push(s.meaning);
    }
    if (e.meaning && !allMeanings.includes(e.meaning)) allMeanings.push(e.meaning);
    for (const w of pairWords(e.synonyms)) allSynonyms.push(w);
    for (const w of pairWords(e.antonyms)) allAntonyms.push(w);
  }

  // Build per-entry question groups so related Qs (meaning + syn + ant) stay together
  // and the learner is not bounced between unrelated words.
  const entryGroups = [];

  // The 40-word sample used to be a plain shuffle of the selection, so a word
  // with a family was only asked about if it happened to fall inside it: with
  // two hundred studied words that is a one-in-five chance, which reads as
  // "the family question does not exist". The words that can produce one are
  // taken first, then the rest fill the sample.
  const familyEntries = matchingEntries.filter((e) => familyMembers(e).length);
  const plainEntries = matchingEntries.filter((e) => !familyMembers(e).length);
  const sample = [
    ...shuffle(familyEntries).slice(0, 8),
    ...shuffle(plainEntries).slice(0, Math.max(0, 40 - Math.min(8, familyEntries.length))),
  ];

  for (const entry of shuffle(sample)) {
    const isArWord = entry.section === "ar-ar";
    const wordDir = isArWord ? "rtl" : "ltr";
    const wordFont = isArWord ? "'Amiri', serif" : "'Fraunces', serif";
    const meaningDir = "rtl";
    const meaningFont = "'Amiri', serif";
    const senses = getEntrySenses(entry);
    const senseMeanings = uniqueStrings(senses.map((s) => s.meaning));
    if (entry.meaning) {
      const m = String(entry.meaning).trim();
      if (m && !senseMeanings.includes(m)) senseMeanings.push(m);
    }
    const sameEntryMeanings = new Set(senseMeanings);
    const syns = uniqueStrings(pairWords(entry.synonyms));
    const ants = uniqueStrings(pairWords(entry.antonyms));
    const group = [];

    // ——— Meanings (MCQ) ———
    // Rules for the learner:
    // - Never show a one-option "MCQ" (useless / confusing).
    // - Every meaning should be tested when possible.
    // - 2+ meanings → multi-select pairs (pick both). An odd leftover is
    //   paired with another meaning of the same word so it still appears,
    //   instead of a lonely single-choice that may have no distractors.
    if (mode === "mcq" && senseMeanings.length >= 1) {
      const meaningBase = {
        entryId: entry.id,
        word: entry.word,
        acceptedAnswers: senseMeanings,
        type: "meaning",
        mode: "mcq",
        pos: (senses[0] && senses[0].pos) || "",
        promptText: entry.word,
        promptDir: wordDir,
        promptFont: wordFont,
        optionDir: meaningDir,
        optionFont: meaningFont,
        wordDir,
        wordFont,
      };

      if (senseMeanings.length >= 2) {
        const shuffledMeanings = shuffle([...senseMeanings]);
        let pairIdx = 0;
        for (let i = 0; i < shuffledMeanings.length; i += 2) {
          let pair;
          if (i + 1 < shuffledMeanings.length) {
            pair = [shuffledMeanings[i], shuffledMeanings[i + 1]];
          } else {
            // Odd leftover: attach it next to the first meaning so it is still tested.
            pair = [shuffledMeanings[i], shuffledMeanings[0]];
          }
          const { corrects, options } = buildMultiOptions(pair, allMeanings, sameEntryMeanings);
          if (corrects.length === 2 && options.length >= 4) {
            group.push({
              ...meaningBase,
              id: `${entry.id}:multi-meaning-${pairIdx}`,
              meaning: corrects.join(" / "),
              correct: corrects[0],
              correctAnswers: corrects,
              correctAnswer: corrects.join(" | "),
              options,
              selectCount: 2,
              multi: true,
            });
            pairIdx += 1;
          } else {
            // Multi failed (thin distractor pool) → try single per meaning, only if ≥2 options.
            for (const c of pair) {
              // Avoid duplicating the recycled first meaning as its own single.
              if (i + 1 >= shuffledMeanings.length && c === shuffledMeanings[0] && pairIdx > 0) continue;
              const opts = buildSingleOptions(c, allMeanings, sameEntryMeanings);
              if (opts.length < 2) continue;
              group.push({
                ...meaningBase,
                id: `${entry.id}:single-meaning-${c}`,
                meaning: c,
                correct: c,
                correctAnswers: [c],
                correctAnswer: c,
                options: opts,
                selectCount: 1,
                multi: false,
                pos: (senses.find((s) => (s.meaning || "").trim() === c) || {}).pos || meaningBase.pos,
              });
            }
          }
        }
      } else {
        // Exactly one meaning → single-choice only when we have real distractors.
        const correct = senseMeanings[0];
        const options = buildSingleOptions(correct, allMeanings, sameEntryMeanings);
        if (options.length >= 2) {
          group.push({
            ...meaningBase,
            id: `${entry.id}:single-meaning`,
            meaning: correct,
            correct,
            correctAnswers: [correct],
            correctAnswer: correct,
            options,
            selectCount: 1,
            multi: false,
          });
        }
        // If options.length < 2: skip — better no question than a one-option MCQ.
      }
    } else if (mode !== "mcq" && senseMeanings.length >= 1) {
      // Typing / other modes: one prompt per sense (user types the answer).
      for (const sense of senses) {
        const correct = (sense.meaning || "").trim();
        if (!correct) continue;
        group.push({
          id: `${entry.id}:${sense.id || correct}`,
          entryId: entry.id,
          word: entry.word,
          meaning: correct,
          correct,
          correctAnswers: [correct],
          correctAnswer: correct,
          acceptedAnswers: senseMeanings.length ? senseMeanings : [correct],
          options: [correct],
          selectCount: 1,
          multi: false,
          type: "meaning",
          mode,
          pos: sense.pos || "",
          promptText: entry.word,
          promptDir: wordDir,
          promptFont: wordFont,
          optionDir: meaningDir,
          optionFont: meaningFont,
          wordDir,
          wordFont,
        });
      }
    }

    // ——— Synonyms (1 → single, 2 → multi, 3+ → multi + singles for leftovers) ———
    pushPairQuestions(group, {
      entry, list: syns, allPool: allSynonyms, type: "synonym",
      wordDir, wordFont, mode,
    });

    // ——— Antonyms (same rules — prioritized so every antonym is tested) ———
    pushPairQuestions(group, {
      entry, list: ants, allPool: allAntonyms, type: "antonym",
      wordDir, wordFont, mode,
    });

    // ——— Word family ———
    // Only a word that actually carries a family produces this question, so
    // the type can never fill a session with empty prompts. Two members are
    // asked at most, so a word with a big family does not take over the quiz.
    pushFamilyQuestions(group, {
      entry, allPool: allWords, allDerivatives, wordDir, wordFont, mode,
    });

    if (group.length) entryGroups.push(group);
  }

  // Shuffle entry order, but keep each entry's questions consecutive
  // so meaning → synonym → antonym for the same word stay in one block.
  const ordered = [];
  for (const g of shuffle(entryGroups)) {
    for (const q of g) ordered.push(q);
  }
  return ordered.slice(0, 40);
}

/**
 * Flexible answer normalization for Arabic + English.
 * - strips tashkeel / diacritics
 * - unifies أ/إ/آ → ا , ة → ه , ى → ي
 * - strips leading ال (and common prefixes وال/بال/…) from each token
 * - strips English articles the/a/an
 * - lowercases, drops punctuation, collapses spaces
 */
export function normalizeAnswer(s) {
  let t = String(s || "")
    .trim()
    .toLowerCase()
    // Arabic diacritics + tatweel
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    // Alef variants → ا
    .replace(/[أإآٱ]/g, "ا")
    // ة → ه , ى → ي
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    // Drop punctuation (keep letters/numbers/spaces)
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!t) return "";

  // Per-token: strip Arabic ال and English articles
  t = t
    .split(" ")
    .map((tok) => {
      if (!tok) return "";
      // Arabic definite article / common clitics
      if (/^(وال|بال|كال|فال|لل|ال)/.test(tok) && tok.length > 3) {
        tok = tok.replace(/^(وال|بال|كال|فال|لل|ال)/, "");
      } else if (tok.startsWith("ال") && tok.length > 2) {
        tok = tok.slice(2);
      }
      if (tok === "the" || tok === "a" || tok === "an") return "";
      return tok;
    })
    .filter(Boolean)
    .join(" ");

  return t;
}

/**
 * True if the typed answer matches any accepted answer flexibly:
 * exact (after norm), or either side contains the other (min length 2).
 */
export function isTypingCorrect(typed, correct) {
  if (!typed || !correct) return false;
  const t = normalizeAnswer(typed);
  if (!t) return false;
  const list = Array.isArray(correct) ? correct : [correct];
  return list.some((c) => {
    if (!c) return false;
    const n = normalizeAnswer(c);
    if (!n) return false;
    if (t === n) return true;
    if (t.length >= 2 && n.length >= 2) {
      if (t.includes(n) || n.includes(t)) return true;
      const ts = t.replace(/\s+/g, "");
      const ns = n.replace(/\s+/g, "");
      if (ts === ns) return true;
      if (ts.length >= 3 && ns.length >= 3 && (ts.includes(ns) || ns.includes(ts))) return true;
    }
    return false;
  });
}

export function quizQuestionLabel(modeOrType, isAr, pos, multi = false) {
  let base;
  const t = modeOrType || "mcq";
  // Every choice-based question is explicitly labeled "اختر" / "Choose"
  if (t === "reverse_meaning") {
    base = isAr ? "اختر الكلمة اللي معناها اللي فوق" : "Choose the word that matches this meaning";
  } else if (t === "cloze" || t === "sentence_completion") {
    base = isAr ? "اختر: أكمل الجملة بالكلمة المناسبة" : "Choose: complete the sentence with the suitable word";
  } else if (t === "typing") {
    base = isAr ? "اكتب المعنى" : "Type the meaning";
  } else if (t === "open_define") {
    base = isAr ? "اكتب معنى الكلمة بأسلوبك" : "Write the meaning of the word in your own words";
  } else if (t === "synonym") {
    base = multi
      ? (isAr ? "اختر مرادفين صحيحين" : "Choose two correct synonyms")
      : (isAr ? "اختر المرادف الصحيح" : "Choose the correct synonym");
  } else if (t === "family") {
    base = isAr ? "اختر الكلمة اللي من نفس عائلة الكلمة" : "Choose the word from the same family";
  } else if (t === "antonym") {
    base = multi
      ? (isAr ? "اختر مضادين صحيحين" : "Choose two correct antonyms")
      : (isAr ? "اختر المضاد الصحيح" : "Choose the correct antonym");
  } else if (t === "meaning" || t === "mcq") {
    base = multi
      ? (isAr ? "اختر معنيين صحيحين" : "Choose two correct meanings")
      : (isAr ? "اختر المعنى الصحيح" : "Choose the correct meaning");
  } else {
    // Default for any remaining choice question
    base = isAr ? "اختر الإجابة الصحيحة" : "Choose the correct answer";
  }
  // "unclassified" is the app's own placeholder for a word whose class was
  // never set. Saying "choose the meaning — as an unclassified" reads as if
  // the word were a class of its own, so it stays out of the label.
  if (!pos || /^unclassified$/i.test(String(pos).trim())) return base;
  const tag = posLabel(pos, isAr);
  if (!tag) return base;
  if (isAr) return `${base} — (${tag})`;
  // "as a adjective" was the old output for every vowel-initial part of
  // speech. Pick the article properly, and when the stored tag is not a known
  // word class (a bare "adj", say) show it in brackets instead of pretending
  // it is a noun phrase.
  const known = /^(noun|verb|adjective|adverb|preposition|conjunction|pronoun|interjection|phrase|other|unclassified)$/i.test(String(pos));
  if (!known) return `${base} — (${tag})`;
  const article = /^[aeiou]/i.test(tag) ? "an" : "a";
  return `${base} — as ${article} ${tag.toLowerCase()}`;
}

export const QUIZ_RESULT_CATEGORIES = [
  { key: "perfect", min: 0.95, en: "Perfect", ar: "ممتاز" },
  { key: "great", min: 0.8, en: "Great", ar: "رائع" },
  { key: "good", min: 0.6, en: "Good", ar: "جيد" },
  { key: "ok", min: 0.4, en: "Keep going", ar: "كمّل" },
  { key: "retry", min: 0, en: "Try again", ar: "حاول تاني" },
];

export function quizResultCategory(correct, total) {
  if (!total) return QUIZ_RESULT_CATEGORIES[QUIZ_RESULT_CATEGORIES.length - 1];
  const r = correct / total;
  return QUIZ_RESULT_CATEGORIES.find((c) => r >= c.min) || QUIZ_RESULT_CATEGORIES[QUIZ_RESULT_CATEGORIES.length - 1];
}

export function formatQuizDuration(ms, isAr) {
  if (!ms || ms < 0) return isAr ? "—" : "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return isAr ? `${s} ث` : `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return isAr ? `${m}:${String(rem).padStart(2, "0")}` : `${m}:${String(rem).padStart(2, "0")}`;
}

/**
 * Words that still need work: studied + SRS box 0 or 1 (or never quizzed).
 * Sorted weakest / oldest-studied first.
 */
export function selectWeakEntries(entries, studiedIds, srsBox, studiedAt, limit = 40) {
  const set = studiedIds instanceof Set ? studiedIds : new Set(studiedIds || []);
  const list = (entries || []).filter((e) => {
    if (!set.has(e.id)) return false;
    const box = (srsBox && srsBox[e.id]) || 0;
    return box <= 1;
  });
  list.sort((a, b) => {
    const ba = (srsBox && srsBox[a.id]) || 0;
    const bb = (srsBox && srsBox[b.id]) || 0;
    if (ba !== bb) return ba - bb;
    return (studiedAt?.[a.id] || 0) - (studiedAt?.[b.id] || 0);
  });
  return limit ? list.slice(0, limit) : list;
}

/**
 * Due + weak combined pool for Exam Mode (unique by id).
 */
export function selectExamPool(entries, studiedIds, srsDueAt, srsBox, studiedAt, limit = 40) {
  const set = studiedIds instanceof Set ? studiedIds : new Set(studiedIds || []);
  const map = new Map();
  for (const e of entries || []) {
    if (!set.has(e.id)) continue;
    const due = isSrsDue(e.id, srsDueAt);
    const box = (srsBox && srsBox[e.id]) || 0;
    if (due || box <= 1) map.set(e.id, e);
  }
  const list = [...map.values()];
  list.sort((a, b) => {
    const ba = (srsBox && srsBox[a.id]) || 0;
    const bb = (srsBox && srsBox[b.id]) || 0;
    if (ba !== bb) return ba - bb;
    const da = isSrsDue(a.id, srsDueAt) ? 0 : 1;
    const db = isSrsDue(b.id, srsDueAt) ? 0 : 1;
    if (da !== db) return da - db;
    return (studiedAt?.[a.id] || 0) - (studiedAt?.[b.id] || 0);
  });
  return limit ? list.slice(0, limit) : list;
}

/** Pick a usable example sentence from an entry (primary or extra). */
export function pickEntryExample(entry) {
  if (!entry) return "";
  const primary = String(entry.example || "").trim();
  if (primary) return primary;
  const extras = Array.isArray(entry.examples) ? entry.examples : [];
  for (const ex of extras) {
    const t = String(ex || "").trim();
    if (t) return t;
  }
  return "";
}

/**
 * Build a cloze (fill-in-the-blank) sentence from an example.
 * Replaces the target word (case-insensitive, whole-ish word) with a blank.
 * Returns { sentence, blanked, ok } — ok=false if no good blank could be made.
 */
export function makeClozeFromExample(example, word) {
  const ex = String(example || "").trim();
  const w = String(word || "").trim();
  if (!ex || !w) return { sentence: ex, blanked: "", ok: false };

  // Escape regex special chars in the word
  const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Match whole word-ish (allow Arabic/Latin letters around boundaries loosely)
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${escaped})([^\\p{L}\\p{N}]|$)`, "iu");
  if (!re.test(ex)) {
    // Fallback: simple includes (first occurrence)
    const lower = ex.toLowerCase();
    const idx = lower.indexOf(w.toLowerCase());
    if (idx < 0) return { sentence: ex, blanked: "", ok: false };
    const blanked =
      ex.slice(0, idx) + "______" + ex.slice(idx + w.length);
    return { sentence: ex, blanked, ok: true };
  }
  const blanked = ex.replace(re, (_, a, _w, b) => `${a}______${b}`);
  return { sentence: ex, blanked, ok: true };
}

/**
 * Build cloze questions. Falls back to typing-the-word if no example works.
 * Correct answer is the word itself (not the meaning).
 */
export function buildClozeQuiz(matchingEntries, allEntries, limit = 20) {
  if (!matchingEntries || matchingEntries.length < 1) return [];
  const pool = matchingEntries.length >= 4 ? matchingEntries : allEntries || matchingEntries;

  const items = shuffle([...matchingEntries]).slice(0, Math.min(40, matchingEntries.length));
  const questions = [];

  for (const entry of items) {
    if (questions.length >= limit) break;
    const isArWord = entry.section === "ar-ar";
    const wordDir = isArWord ? "rtl" : "ltr";
    const wordFont = isArWord ? "'Amiri', serif" : "'Fraunces', serif";
    const example = pickEntryExample(entry);
    const cloze = makeClozeFromExample(example, entry.word);

    if (cloze.ok) {
      questions.push({
        id: `${entry.id}:cloze`,
        entryId: entry.id,
        word: entry.word,
        meaning: (getEntrySenses(entry)[0] || {}).meaning || entry.meaning || "",
        correct: entry.word,
        correctAnswer: entry.word,
        acceptedAnswers: [entry.word],
        options: [],
        type: "cloze",
        mode: "cloze",
        pos: entry.pos || "",
        promptText: cloze.blanked,
        promptDir: wordDir,
        promptFont: wordFont,
        optionDir: wordDir,
        optionFont: wordFont,
        wordDir,
        wordFont,
        clozeSentence: cloze.blanked,
        fullExample: cloze.sentence,
      });
    } else {
      // No usable example → ask to type the word from its meaning (reverse)
      const sense = getEntrySenses(entry)[0];
      const meaning = (sense && sense.meaning) || entry.meaning || "";
      if (!meaning) continue;
      questions.push({
        id: `${entry.id}:cloze-fallback`,
        entryId: entry.id,
        word: entry.word,
        meaning,
        correct: entry.word,
        correctAnswer: entry.word,
        acceptedAnswers: [entry.word],
        options: [],
        type: "cloze",
        mode: "cloze",
        pos: (sense && sense.pos) || entry.pos || "",
        promptText: meaning,
        promptDir: "rtl",
        promptFont: "'Amiri', serif",
        optionDir: wordDir,
        optionFont: wordFont,
        wordDir,
        wordFont,
        clozeSentence: "",
        fullExample: "",
        clozeFallback: true,
      });
    }
  }
  return shuffle(questions);
}



/**
 * Egyptian Baccalaureate–style English quiz builder.
 * Separates multiple-choice (Part A) from open / productive questions (Part B).
 * Question types mirror common Thanaweya Amma English paper patterns:
 *   - MCQ meaning / synonym / antonym
 *   - Sentence completion (cloze)
 *   - Contextual choice
 *   - Open: write a sentence using the word / give definition
 */
export function buildBaccalaureateQuiz(matchingEntries, allEntries, opts = {}) {
  const {
    mcqLimit = 12,
    openLimit = 6,
    includeCloze = true,
    distractorEntries = null,
  } = opts;
  if (!matchingEntries || matchingEntries.length < 1) {
    return { mcq: [], open: [], all: [] };
  }

  // The default path builds the Baccalaureate pack, not buildQuiz's list
  // directly, and a plain slice of the first twelve questions cut the family
  // questions off the end of their group — they were built and then thrown
  // away, which is why the type looked like it did not exist. Two slots are
  // held for them when the selection has any.
  const built = buildQuiz(matchingEntries, allEntries, "mcq", distractorEntries);
  const familyQs = built.filter((q) => q.type === "family").slice(0, 2);
  const otherQs = built.filter((q) => q.type !== "family");
  const mcq = shuffle([
    ...otherQs.slice(0, Math.max(0, mcqLimit - familyQs.length)),
    ...familyQs,
  ]);

  // Enrich MCQ with a few cloze items when examples exist
  if (includeCloze) {
    const cloze = buildClozeQuiz(matchingEntries, allEntries, Math.min(4, Math.ceil(mcqLimit / 3)));
    for (const q of cloze) {
      // Convert cloze to MCQ-style when possible by offering word options
      const distractors = shuffle(
        (allEntries || matchingEntries)
          .filter((e) => e.id !== q.entryId && e.word)
          .map((e) => e.word)
      ).slice(0, 3);
      if (distractors.length >= 2) {
        const options = shuffle([q.correct, ...distractors]).slice(0, 4);
        mcq.push({
          ...q,
          mode: "mcq",
          // With no usable example there is no sentence to complete: the stem
          // is the meaning and the options are words, so it gets its own type
          // and its own label instead of the cloze wording.
          type: q.clozeFallback || !q.clozeSentence ? "reverse_meaning" : "sentence_completion",
          options,
          multi: false,
          selectCount: 1,
        });
      }
    }
  }

  // Open / productive questions (essay-style / free response)
  const open = [];
  const openCandidates = shuffle([...matchingEntries]).slice(0, Math.min(matchingEntries.length, openLimit * 2));
  for (const entry of openCandidates) {
    if (open.length >= openLimit) break;
    const isArWord = entry.section === "ar-ar";
    const wordDir = isArWord ? "rtl" : "ltr";
    const wordFont = isArWord ? "'Amiri', serif" : "'Fraunces', serif";
    const senses = getEntrySenses(entry);
    const meaning = (senses[0] && senses[0].meaning) || entry.meaning || "";
    const example = pickEntryExample(entry);

    // Open productive: write / recall the meaning (no "put the word in a sentence")
    // Type: define in your own words
    if (meaning) {
      open.push({
        id: `${entry.id}:open-define`,
        entryId: entry.id,
        word: entry.word,
        meaning,
        correct: meaning,
        correctAnswer: meaning,
        acceptedAnswers: [meaning, ...(senses.map((s) => s.meaning).filter(Boolean))],
        options: [],
        type: "open_define",
        mode: "open",
        pos: (senses[0] && senses[0].pos) || entry.pos || "",
        promptText: entry.word,
        promptDir: wordDir,
        promptFont: wordFont,
        wordDir,
        wordFont,
        openInstruction: true,
      });
    }
  }

  // Cloze items are pushed onto the end above, so the limit is applied here
  // with the family questions first: they are the rarest kind and the one that
  // silently vanished when the list was simply cut.
  const finalMcq = [...familyQs, ...mcq.filter((q) => q.type !== "family")].slice(0, mcqLimit);
  const all = [...finalMcq, ...open.slice(0, openLimit)];
  return { mcq: finalMcq, open: open.slice(0, openLimit), all };
}


// ─── SM-2 style SRS (backward-compatible with box levels) ───────────────────
// Per-card state shape stored in account.srsCards[id]:
//   { ease: number, interval: number /*days*/, reps: number, lapses: number, dueAt: number }

export const SRS_DEFAULT_EASE = 2.5;
export const SRS_MIN_EASE = 1.3;

/** Load custom interval multipliers (user preference). Keys: learning, graduating, easyBonus */
const SRS_PREFS_KEY = "twoTongues.srsPrefs";

export function loadSrsPrefs() {
  try {
    const raw = localStorage.getItem(SRS_PREFS_KEY);
    if (!raw) return { learningMinutes: 10, graduatingDays: 1, easyBonus: 1.3, hardFactor: 1.2 };
    const p = JSON.parse(raw);
    return {
      learningMinutes: Math.max(1, Number(p.learningMinutes) || 10),
      graduatingDays: Math.max(1, Number(p.graduatingDays) || 1),
      easyBonus: Math.max(1.1, Number(p.easyBonus) || 1.3),
      hardFactor: Math.max(1.05, Number(p.hardFactor) || 1.2),
    };
  } catch (_) {
    return { learningMinutes: 10, graduatingDays: 1, easyBonus: 1.3, hardFactor: 1.2 };
  }
}

export function saveSrsPrefs(prefs) {
  try {
    localStorage.setItem(SRS_PREFS_KEY, JSON.stringify(prefs));
  } catch (_) {}
}

/**
 * Apply SM-2-like update.
 * quality: 0 = again (fail), 1 = hard, 2 = good, 3 = easy
 * Returns { card, dueAt, boxLevel }
 */
export function applySm2(prevCard, quality, prefs) {
  const p = prefs || loadSrsPrefs();
  const q = Math.max(0, Math.min(3, Number(quality) || 0));
  let ease = (prevCard && prevCard.ease) || SRS_DEFAULT_EASE;
  let interval = (prevCard && prevCard.interval) || 0; // days
  let reps = (prevCard && prevCard.reps) || 0;
  let lapses = (prevCard && prevCard.lapses) || 0;

  if (q === 0) {
    // Again — reset to learning
    reps = 0;
    lapses += 1;
    interval = 0;
    ease = Math.max(SRS_MIN_EASE, ease - 0.2);
    // Honour the learning interval the person set. A hard 30-minute floor
    // silently overrode anything shorter, so the setting did nothing below 30.
    const dueAt = Date.now() + Math.max(1, p.learningMinutes || 10) * 60 * 1000;
    return {
      card: { ease, interval, reps, lapses, dueAt },
      dueAt,
      boxLevel: 0,
    };
  }

  // Adjust ease (SM-2 formula variant)
  // quality mapped: 1→hard(2), 2→good(3), 3→easy(4) in classic SM-2 0-5 scale
  const sm2q = q + 1; // 2, 3, 4
  ease = ease + (0.1 - (5 - sm2q) * (0.08 + (5 - sm2q) * 0.02));
  ease = Math.max(SRS_MIN_EASE, ease);

  if (reps === 0) {
    // Graduating from learning
    interval = q === 3 ? Math.max(p.graduatingDays, 2) : p.graduatingDays;
  } else if (reps === 1) {
    interval = q === 1 ? Math.max(1, Math.round(interval * p.hardFactor)) : (q === 3 ? 6 : 3);
  } else {
    const factor = q === 1 ? p.hardFactor : ease;
    interval = Math.max(1, Math.round(interval * factor * (q === 3 ? p.easyBonus : 1)));
  }
  reps += 1;

  const dueAt = Date.now() + interval * 24 * 60 * 60 * 1000;
  // Map interval days → display box 0..5 for UI compatibility
  let boxLevel = 0;
  if (interval < 0.1) boxLevel = 0;
  else if (interval < 1) boxLevel = 1;
  else if (interval < 3) boxLevel = 2;
  else if (interval < 7) boxLevel = 3;
  else if (interval < 21) boxLevel = 4;
  else boxLevel = 5;

  return {
    card: { ease, interval, reps, lapses, dueAt },
    dueAt,
    boxLevel,
  };
}

/** Convert boolean correct (legacy callers) → SM-2 quality */
export function correctToQuality(correct) {
  return correct ? 2 : 0; // good vs again
}

/**
 * Prefer srsCards[id] when present; fall back to legacy srsStats + srsDueAt.
 */
export function getCardState(entryId, srsCards, srsStats, srsDueAt) {
  if (srsCards && srsCards[entryId]) return srsCards[entryId];
  const stats = srsStats && srsStats[entryId];
  const due = srsDueAt && srsDueAt[entryId];
  const level = srsLevelFromStats(stats);
  const intervalDays = [0, 0, 1, 3, 7, 30][level] || 0;
  return {
    ease: SRS_DEFAULT_EASE,
    interval: intervalDays,
    reps: stats ? stats.correct || 0 : 0,
    lapses: stats ? Math.max(0, (stats.total || 0) - (stats.correct || 0)) : 0,
    dueAt: due != null ? Number(due) : Date.now(),
  };
}

/**
 * Free-text answers are paraphrases, not copies. Containment matching calls a
 * correct Arabic paraphrase wrong, so an open answer is graded on how much of
 * the meaning it actually carries: a good share of the model answer's words, or
 * an answer whose words are mostly the model answer's.
 */
const OPEN_STOP = new Set([
  "من", "في", "على", "الي", "عن", "هو", "هي", "ان", "الذي", "التي", "مع", "او",
  "the", "and", "that", "this", "with", "then", "of", "to", "is", "are", "be",
  "it", "a", "an", "very", "something", "someone", "means", "meaning",
]);

function openTokens(s) {
  return normalizeAnswer(s)
    .split(" ")
    .filter((t) => t && !OPEN_STOP.has(t));
}

export function isOpenAnswerClose(typed, accepted) {
  const said = openTokens(typed);
  if (!said.length) return false;
  const list = Array.isArray(accepted) ? accepted : [accepted];
  return list.some((c) => {
    const model = openTokens(c);
    if (!model.length) return false;
    const saidSet = new Set(said);
    const modelSet = new Set(model);
    const hits = said.filter((t) => modelSet.has(t)).length;
    if (model.length <= 2) return hits === model.length;
    if (hits / model.length >= 0.6) return true;
    const back = model.filter((t) => saidSet.has(t)).length / said.length;
    return back >= 0.6;
  });
}
