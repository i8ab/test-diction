/**
 * El-Moasser exercises: the questions from his school book, organised the way
 * the book is.
 *
 * Two branches, Vocabulary and Grammar, each with five units, each unit with
 * lessons, each lesson with questions. A question belongs to exactly one
 * lesson, which keeps the import simple and the selection predictable.
 *
 * The questions live on this device, per account. They are his own revision
 * set, not the shared dictionary, so they are stored beside the app's other
 * local state rather than in the word table.
 */

export const BRANCHES = [
  { id: "vocabulary", en: "Vocabulary", ar: "المفردات" },
  { id: "grammar", en: "Grammar", ar: "القواعد" },
];

export const UNIT_IDS = [1, 2, 3, 4, 5];
/** Every unit has the same four lesson slots, whether or not they are filled. */
export const LESSON_SLOTS = ["lesson-1", "lesson-2", "lesson-3", "lesson-4"];
export const QUESTION_TYPES = ["mcq", "complete", "passage"];

const STORAGE_PREFIX = "twoTongues.elMoasser.v1";

function storageKey(accountCode) {
  return `${STORAGE_PREFIX}.${accountCode || "local"}`;
}

function emptyState() {
  const state = {};
  for (const b of BRANCHES) state[b.id] = {};
  return state;
}

/** Read the stored set. Anything unreadable reads as empty rather than throwing. */
export function loadElMoasser(accountCode) {
  const base = emptyState();
  try {
    const raw = localStorage.getItem(storageKey(accountCode));
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return base;
    for (const b of BRANCHES) {
      const units = parsed[b.id];
      if (!units || typeof units !== "object") continue;
      for (const [unitId, lessons] of Object.entries(units)) {
        if (!lessons || typeof lessons !== "object") continue;
        base[b.id][unitId] = {};
        for (const [lessonId, lesson] of Object.entries(lessons)) {
          const questions = Array.isArray(lesson && lesson.questions) ? lesson.questions : [];
          base[b.id][unitId][lessonId] = {
            title: String((lesson && lesson.title) || lessonId),
            questions: questions.filter(Boolean),
          };
        }
      }
    }
  } catch (_) {
    return emptyState();
  }
  return base;
}

export function saveElMoasser(accountCode, state) {
  try {
    localStorage.setItem(storageKey(accountCode), JSON.stringify(state));
    return true;
  } catch (_) {
    return false;
  }
}

/** A stable key for one question, so importing the same question twice is a no-op. */
export function questionKey(q) {
  const stem = String((q && q.stem) || "").trim().toLowerCase().replace(/\s+/g, " ");
  const options = (Array.isArray(q && q.options) ? q.options : [])
    .map((o) => String(o || "").trim().toLowerCase())
    .join("|");
  const correct = String((q && q.correct) || "").trim().toLowerCase();
  return `${stem}::${options}::${correct}`;
}

/**
 * One question, checked.
 *
 * Shared by the import box and the shipped book, so a question from either
 * source is held to the same rule: four filled options and an answer that is
 * one of them, or the question cannot be asked.
 */
/** The grammar name a book question carries, kept with the question. */
function grammarFields(row) {
  const topic = String((row && row.grammar_topic) || "").trim();
  const heading = String((row && row.grammar_heading) || "").trim();
  const source = String((row && row.grammar_topic_source) || "").trim();
  return topic || heading || source
    ? { grammar_topic: topic, grammar_heading: heading, grammar_topic_source: source }
    : {};
}

export function cleanQuestion(q, index = 0) {
  const row = q || {};
  const stem = String(row.stem || "").trim();
  const options = (Array.isArray(row.options) ? row.options : []).map((o) => String(o || "").trim());
  // A typed question has no options by design: he writes the answer and it is
  // checked against the book's key, so the answer is what must be present.
  if (String(row.type || "").toLowerCase() === "typed") {
    const expected = String(row.correct || "").trim();
    if (!stem) return { ok: false, error: `Question ${index + 1} has no stem.` };
    if (!expected) return { ok: false, error: `Question ${index + 1} has no answer.` };
    return {
      ok: true,
      value: {
        stem,
        options: [],
        correct: expected,
        type: "typed",
        passage: String(row.passage || "").trim(),
        explanation: String(row.explanation || "").trim(),
        source: String(row.source || "").trim(),
        instruction: String(row.instruction || "").trim(),
        ...grammarFields(row),
      },
    };
  }
  // A "which of these four sentences is correct" question has no printed stem:
  // the four sentences are the question. That is not a broken row.
  if (options.length !== 4 || options.some((o) => !o)) {
    if (!stem) return { ok: false, error: `Question ${index + 1} has no stem.` };
    return { ok: false, error: `Question ${index + 1} needs exactly four filled options.` };
  }
  const correctText = String(row.correct || "").trim();
  const correctIndex = Number(row.correctIndex);
  const hasIndex = Number.isInteger(correctIndex) && correctIndex >= 0 && correctIndex < 4;
  const match = correctText ? options.find((o) => o.toLowerCase() === correctText.toLowerCase()) : null;
  if (!match && !hasIndex) {
    return { ok: false, error: `Question ${index + 1}: the correct answer must be one of the options.` };
  }
  const type = QUESTION_TYPES.includes(String(row.type || "").toLowerCase())
    ? String(row.type).toLowerCase()
    : "mcq";
  return {
    ok: true,
    value: {
      stem,
      options,
      correct: match || options[correctIndex],
      type,
      passage: String(row.passage || "").trim(),
      explanation: String(row.explanation || "").trim(),
      source: String(row.source || "").trim(),
      instruction: String(row.instruction || "").trim(),
      ...grammarFields(row),
      // The grammar name and the banner the book printed over the exercise.
      // They ride with the question so the picker can name a grammar set by
      // what it teaches instead of by the vocabulary lesson's title.
      grammar_topic: String(row.grammar_topic || "").trim(),
      grammar_heading: String(row.grammar_heading || "").trim(),
      grammar_topic_source: String(row.grammar_topic_source || "").trim(),
    },
  };
}

/**
 * Validate what came in from the import box.
 *
 * Everything is checked before anything is written: a file that is half right
 * would otherwise leave a lesson with questions that cannot be asked.
 */
export function parseImport(text) {
  let payload;
  try {
    payload = JSON.parse(String(text || ""));
  } catch (_) {
    return { ok: false, error: "That is not valid JSON." };
  }
  if (!payload || typeof payload !== "object") return { ok: false, error: "The file is empty." };
  const branch = String(payload.branch || "").toLowerCase();
  if (!BRANCHES.some((b) => b.id === branch)) {
    return { ok: false, error: "branch must be vocabulary or grammar." };
  }
  const unit = Number(payload.unit);
  if (!UNIT_IDS.includes(unit)) return { ok: false, error: "unit must be a number from 1 to 5." };
  const lesson = String(payload.lesson || "").trim();
  if (!lesson) return { ok: false, error: "lesson is required." };
  const questions = Array.isArray(payload.questions) ? payload.questions : [];
  const rawWords = Array.isArray(payload.words) ? payload.words : [];
  if (!questions.length && !rawWords.length) {
    return { ok: false, error: "There are no questions and no words in this file." };
  }
  const words = [];
  for (let i = 0; i < rawWords.length; i += 1) {
    const w = rawWords[i] || {};
    const word = String(w.word || "").trim();
    if (!word) return { ok: false, error: `Word ${i + 1} has no word.` };
    const family = (Array.isArray(w.family) ? w.family : [])
      .map((f) => ({
        word: String((f && f.word) || "").trim(),
        pos: String((f && f.pos) || "").trim(),
        meaning: String((f && f.meaning) || "").trim(),
      }))
      .filter((f) => f.word);
    words.push({
      word,
      pos: String(w.pos || "").trim(),
      meaning: String(w.meaning || "").trim(),
      family,
    });
  }
  const cleaned = [];
  for (let i = 0; i < questions.length; i += 1) {
    const checked = cleanQuestion(questions[i], i);
    if (!checked.ok) return { ok: false, error: checked.error };
    // A passage question shows the passage above every question that belongs
    // to it, so the passage travels with the question.
    cleaned.push(checked.value);
  }
  return { ok: true, payload: { branch, unit, lesson, questions: cleaned, words } };
}

/**
 * Merge one lesson's questions into the stored set.
 *
 * Idempotent per question: a question already stored (same stem, options and
 * answer) is updated in place rather than added again. Other lessons, other
 * units and the other branch are not touched at all.
 */
/** Which of the four lesson slots a lesson belongs to. */
export function lessonSlot(payload) {
  const explicit = Number(payload && payload.slot);
  if (Number.isInteger(explicit) && explicit >= 1 && explicit <= 4) return `lesson-${explicit}`;
  const m = String((payload && payload.lesson) || "").match(/lesson\s*(\d+)/i);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 4) return `lesson-${n}`;
  }
  return "lesson-1";
}

export function importLesson(state, payload) {
  const next = { ...(state || emptyState()) };
  const branch = payload.branch;
  const unitId = String(payload.unit);
  const lessonId = lessonSlot(payload);
  const branchState = { ...(next[branch] || {}) };
  const unitState = { ...(branchState[unitId] || {}) };
  const existing = unitState[lessonId] && Array.isArray(unitState[lessonId].questions)
    ? unitState[lessonId].questions
    : [];
  const existingWords = unitState[lessonId] && Array.isArray(unitState[lessonId].words)
    ? unitState[lessonId].words
    : [];
  const byKey = new Map(existing.map((q) => [q.key || questionKey(q), q]));
  let added = 0;
  let updated = 0;
  for (const q of payload.questions) {
    const key = questionKey(q);
    const row = {
      id: key,
      key,
      stem: q.stem,
      options: q.options,
      correct: q.correct,
      type: q.type || "mcq",
      passage: q.passage || "",
      explanation: q.explanation || "",
      source: q.source || "",
      addedAt: Date.now(),
    };
    if (byKey.has(key)) {
      byKey.set(key, { ...byKey.get(key), ...row });
      updated += 1;
    } else {
      byKey.set(key, row);
      added += 1;
    }
  }
  // Words keep their family, so a vocabulary lesson holds the same shape the
  // dictionary uses rather than a second one invented here.
  const wordMap = new Map(existingWords.map((w) => [String(w.word || "").toLowerCase(), w]));
  for (const w of payload.words || []) {
    const key = String(w.word).toLowerCase();
    wordMap.set(key, { ...(wordMap.get(key) || {}), ...w });
  }
  unitState[lessonId] = {
    title: payload.lesson,
    questions: [...byKey.values()],
    words: [...wordMap.values()],
  };
  branchState[unitId] = unitState;
  next[branch] = branchState;
  return { state: next, added, updated, total: unitState[lessonId].questions.length };
}

/**
 * The name a grammar set shows in the picker.
 *
 * The book prints a banner over each exercise (grammar_heading) and, on most
 * pages, a grammar heading above it (grammar_topic). What he is picking is the
 * grammar point, so the topic wins and the banner names a page the book prints
 * no topic for. A lesson's own name is not used for a grammar set: "Social
 * Media and Self-Image" is the vocabulary lesson's title and says nothing about
 * the grammar in it. Two topics in one slot are both printed rather than one
 * silently winning.
 */
export function grammarSetLabel(questions) {
  const list = Array.isArray(questions) ? questions : [];
  const topics = [];
  const headings = [];
  for (const q of list) {
    const topic = String((q && q.grammar_topic) || "").trim();
    const heading = String((q && q.grammar_heading) || "").trim();
    if (topic && !topics.includes(topic)) topics.push(topic);
    if (heading && !headings.includes(heading)) headings.push(heading);
  }
  if (topics.length) return topics.join(" · ");
  if (headings.length) return headings.join(" · ");
  return "";
}

/** Every lesson of one unit, with its question count, for the picker. */
export function lessonsFor(state, branch, unit) {
  const unitState = (state && state[branch] && state[branch][String(unit)]) || {};
  const rows = LESSON_SLOTS.map((slot, i) => {
    const lesson = unitState[slot];
    const questions = (lesson && lesson.questions) || [];
    const words = (lesson && lesson.words) || [];
    return {
      id: slot,
      unit: Number(unit),
      // The book supplies the real name ("Lesson 1 — Social Media and
      // Self-Image"). Without one, grammar says which kind of lesson it is,
      // because a bare "Lesson 1" does not say what he is picking.
      title:
        (branch === "grammar" ? grammarSetLabel(questions) : "") ||
        (lesson && lesson.title) ||
        (branch === "grammar" ? `Grammar Lesson ${i + 1}` : `Lesson ${i + 1}`),
      count: questions.length,
      wordCount: words.length,
    };
  });
  // A grammar slot the book prints no grammar in is not a choice: it used to
  // sit in the picker as "Grammar Lesson 3 — no questions yet", which says
  // nothing about grammar and is a placeholder where a name should be.
  return branch === "grammar" ? rows.filter((r) => r.count > 0) : rows;
}

export function countFor(state, branch, unit) {
  return lessonsFor(state, branch, unit).reduce((sum, l) => sum + l.count, 0);
}

/**
 * Draw a session: the chosen lessons, shuffled, cut to the count he asked for.
 * A lesson with no questions contributes nothing, which is what the picker
 * says on the screen rather than starting an empty session.
 */
export function pickQuestions(state, { branch, unit, lessonIds, count = 10, units = null }) {
  // Several units at once is the normal case now. A lesson is addressed as
  // "unit:slot" ("3:lesson-2") so the same slot number in two units stays two
  // different lessons; a bare slot is still accepted for one unit.
  const unitList = (Array.isArray(units) && units.length ? units : [unit]).map(Number).filter(Boolean);
  const wanted = Array.isArray(lessonIds) && lessonIds.length ? new Set(lessonIds) : null;
  const pool = [];
  for (const u of unitList) {
    const unitState = (state && state[branch] && state[branch][String(u)]) || {};
    for (const [lessonId, lesson] of Object.entries(unitState)) {
      if (wanted && !wanted.has(`${u}:${lessonId}`) && !wanted.has(lessonId)) continue;
      for (const q of lesson.questions || []) {
        pool.push({ ...q, lessonId, lessonTitle: lesson.title, unit: Number(u) });
      }
    }
  }
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const take = Math.max(0, Math.min(Number(count) || 0, shuffled.length));
  return shuffled.slice(0, take);
}

/** One stored question as a question the quiz runner can ask. */
export function toQuizQuestion(q, index = 0) {
  if (q.type === "typed") {
    // A question the book does not print options for: he writes the answer and
    // it is checked against the key. The passage, when the book prints one, is
    // shown above the question.
    return {
      id: `elmoasser:${q.key || q.id || index}`,
      entryId: null,
      word: q.stem,
      type: "elmoasser_typed",
      // The grammar this question belongs to, so the quiz can name it.
      grammar_topic: q.grammar_topic || "",
      grammar_heading: q.grammar_heading || "",
      mode: "typing",
      passage: q.passage || "",
      pos: "",
      promptText: q.stem,
      promptDir: "ltr",
      promptFont: "'Fraunces', serif",
      promptMeaning: "",
      explanation: q.explanation || "",
      optionDir: "ltr",
      optionFont: "'Fraunces', serif",
      options: [],
      correct: q.correct,
      correctAnswer: q.correct,
      correctAnswers: [q.correct],
      acceptedAnswers: [q.correct],
      // Checked against the key, not against a paraphrase: a small typo is
      // wrong, and he is shown the expected answer next to his.
      strictCheck: true,
      selectCount: 1,
      multi: false,
      source: q.source || "",
      lessonTitle: q.lessonTitle || "",
      typeLabel: q.instruction ? { en: q.instruction, ar: q.instruction } : undefined,
    };
  }
  return {
    id: `elmoasser:${q.key || q.id || index}`,
    entryId: null,
    word: q.stem,
    type: q.type === "passage" ? "elmoasser_passage" : q.type === "complete" ? "elmoasser_complete" : "elmoasser",
    grammar_topic: q.grammar_topic || "",
    grammar_heading: q.grammar_heading || "",
    passage: q.passage || "",
    mode: "mcq",
    pos: "",
    promptText: q.stem,
    promptDir: "ltr",
    promptFont: "'Fraunces', serif",
    // Never the explanation here: it is shown after the answer instead.
    promptMeaning: "",
    explanation: q.explanation || "",
    optionDir: "ltr",
    optionFont: "'Fraunces', serif",
    options: [...q.options],
    correct: q.correct,
    correctAnswers: [q.correct],
    correctAnswer: q.correct,
    selectCount: 1,
    multi: false,
    source: q.source || "",
    lessonTitle: q.lessonTitle || "",
    // The book's own heading for this exercise, in place of the app's generic
    // "choose the correct answer" line.
    typeLabel: q.instruction ? { en: q.instruction, ar: q.instruction } : undefined,
  };
}
