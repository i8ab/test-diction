/**
 * El-Moasser exercises picker.
 *
 * The book's own exercises ship with the app (see elMoasserBook.js), so they are
 * here the moment the tool opens, on every device, with nothing to import. What
 * he adds himself is his own: it stays on his account and reaches his other
 * devices through the account record.
 *
 * He picks a branch, one or several units, and the lessons he wants. A unit can
 * be taken whole in one tap, and the selection can span units: unit 2's lesson 1
 * and unit 4's lesson 3 in the same session is a normal request, so every lesson
 * is addressed as "unit:slot" rather than by its slot alone.
 */
import { useMemo, useState } from "react";
import { tr } from "../../lib/config/i18n";
import { INK, labelStyle, primaryBtnStyle, secondaryBtnStyle } from "../../lib/config/theme";
import {
  lessonSlot,
  BRANCHES,
  UNIT_IDS,
  lessonsFor,
  parseImport,
  importLesson,
  loadElMoasser,
  pickQuestions,
  saveElMoasser,
  toQuizQuestion,
} from "../../lib/state/elMoasser";
import { bookState, mergeBookAndPersonal } from "../../lib/state/elMoasserBook";
import NumberStepper from "../common/NumberStepper";

/** A lesson is addressed as "unit:slot" once more than one unit can be chosen. */
function lessonKey(unit, slot) {
  return `${unit}:${slot}`;
}

function ElMoasserModal({ isAr, state: stateProp = null, accountCode = "", onStateChange = null, onClose, onStart, onChanged = null }) {
  const [ownState, setOwnState] = useState(() => loadElMoasser(accountCode));
  const personal = stateProp || ownState;
  const setState = (next) => {
    setOwnState(next);
    saveElMoasser(accountCode, next);
    if (typeof onStateChange === "function") onStateChange(next);
    // Hand it to the account record so the other devices get it. A window
    // event as well as the callback: the app listens for it at the top, so the
    // save happens even if this screen is rendered somewhere the callback was
    // not threaded through.
    if (typeof onChanged === "function") onChanged();
    try {
      window.dispatchEvent(new CustomEvent("elmoasser-changed"));
    } catch (_) {}
  };
  const [branch, setBranch] = useState("vocabulary");
  // More than one unit at a time, which is how he revises: two units of
  // vocabulary before an exam, or the grammar of three units together.
  const [selectedUnits, setSelectedUnits] = useState([1]);
  const [selectedLessons, setSelectedLessons] = useState([]);
  const [count, setCount] = useState(10);
  // The lesson whose word list he is reading, if any.
  const [wordView, setWordView] = useState(null);
  const [importText, setImportText] = useState("");
  const [importMsg, setImportMsg] = useState("");
  const [error, setError] = useState("");

  // The book and his own imports, seen as one set of lessons.
  const lessonsByUnit = useMemo(() => {
    const merged = mergeBookAndPersonal(bookState(), personal);
    const out = {};
    for (const u of selectedUnits) {
      out[u] = lessonsFor(merged, branch, u).map((l) => ({ ...l, key: lessonKey(u, l.id), unit: u }));
    }
    return out;
  }, [personal, branch, selectedUnits]);

  const allLessons = useMemo(
    () => selectedUnits.flatMap((u) => lessonsByUnit[u] || []),
    [lessonsByUnit, selectedUnits]
  );
  const available = allLessons
    .filter((l) => !selectedLessons.length || selectedLessons.includes(l.key))
    .reduce((sum, l) => sum + l.count, 0);

  function toggleLesson(key) {
    setError("");
    setSelectedLessons((list) => (list.includes(key) ? list.filter((x) => x !== key) : [...list, key]));
  }

  /** Take a whole unit in one tap: all four of its lessons, or none of them. */
  function toggleWholeUnit(unit) {
    setError("");
    const keys = (lessonsByUnit[unit] || []).filter((l) => l.count > 0).map((l) => l.key);
    setSelectedLessons((list) => {
      const allOn = keys.length > 0 && keys.every((k) => list.includes(k));
      if (allOn) return list.filter((k) => !keys.includes(k));
      return [...new Set([...list, ...keys])];
    });
  }

  function unitIsWhole(unit) {
    const keys = (lessonsByUnit[unit] || []).filter((l) => l.count > 0).map((l) => l.key);
    return keys.length > 0 && keys.every((k) => selectedLessons.includes(k));
  }

  function toggleUnit(id) {
    setSelectedUnits((list) => {
      if (list.includes(id)) {
        if (list.length <= 1) return list;
        return list.filter((u) => u !== id);
      }
      return [...list, id].sort((a, b) => a - b);
    });
    setError("");
  }

  function changeBranch(id) {
    setBranch(id);
    setSelectedLessons([]);
    setError("");
  }

  function runImport() {
    const parsed = parseImport(importText);
    if (!parsed.ok) {
      setImportMsg("");
      setError(parsed.error);
      return;
    }
    const result = importLesson(personal, parsed.payload);
    setState(result.state);
    setError("");
    setImportMsg(
      tr(
        isAr,
        `Imported into ${parsed.payload.branch} · unit ${parsed.payload.unit} · ${parsed.payload.lesson}: ${result.added} new, ${result.updated} already there, ${result.total} in the lesson. It is yours: it syncs to your other devices.`,
        `اتحفظت في ${parsed.payload.lesson}: ${result.added} جديدة، ${result.updated} كانت موجودة، ${result.total} في الدرس. دي بتاعتك وبتتزامن مع أجهزتك.`
      )
    );
    setImportText("");
    // Show the lesson he just imported, in its own unit.
    setBranch(parsed.payload.branch);
    setSelectedUnits([parsed.payload.unit]);
    setSelectedLessons([lessonKey(parsed.payload.unit, lessonSlot(parsed.payload))]);
  }

  function start() {
    if (!available) {
      setError(
        tr(isAr,
          "There are no questions in this selection yet.",
          "مفيش أسئلة في الاختيار ده لسه.")
      );
      return;
    }
    const merged = mergeBookAndPersonal(bookState(), personal);
    const picked = pickQuestions(merged, {
      branch,
      units: selectedUnits,
      lessonIds: selectedLessons,
      count,
    });
    if (!picked.length) {
      setError(tr(isAr, "Nothing to ask from this selection.", "مفيش حاجة تتسأل من الاختيار ده."));
      return;
    }
    onStart(picked.map((q, i) => toQuizQuestion(q, i)));
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(isAr, "El-Moasser exercises", "تمارين المعاصر")}
      style={{
        position: "fixed", inset: 0, zIndex: 6100,
        background: "var(--paper)",
        display: "flex", alignItems: "flex-start", justifyContent: "center",
        padding: "max(12px, env(safe-area-inset-top, 0px)) 12px max(12px, env(safe-area-inset-bottom, 0px))",
        overflowY: "auto",
      }}
    >
      <div
        style={{
          width: "100%", maxWidth: 560, margin: "0 auto",
          background: "var(--card)", color: INK, borderRadius: 18,
          border: "1px solid rgba(var(--border-rgb),0.2)",
          padding: 18,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
          <h2 style={{ margin: 0, flex: 1, fontSize: 18, fontFamily: "'Fraunces', serif", fontWeight: 600 }}>
            {tr(isAr, "El-Moasser exercises", "تمارين المعاصر")}
          </h2>
          <button type="button" onClick={onClose} style={{ ...secondaryBtnStyle, padding: "6px 12px" }}>
            {tr(isAr, "Close", "إغلاق")}
          </button>
        </div>

        {wordView ? (
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <button type="button" onClick={() => setWordView(null)} style={{ ...secondaryBtnStyle, padding: "6px 12px" }}>
                {tr(isAr, "← Back", "→ رجوع")}
              </button>
              <span style={{ flex: 1, fontSize: 14, fontWeight: 700, fontFamily: "'Fraunces', serif" }}>
                {wordView.title}
              </span>
            </div>
            {/* One continuous list, in the book's order. The book's own list
                name is printed beside the word rather than splitting the list. */}
            {(wordView.words || []).length === 0 ? (
              <p style={{ fontSize: 13, color: "var(--muted)" }}>{tr(isAr, "No words in this lesson yet.", "مفيش كلمات في الدرس ده لسه.")}</p>
            ) : (
              <div>
                {(wordView.words || []).map((w, wi) => (
                  <div key={`${w.word}-${wi}`} style={{ padding: "10px 0", borderBottom: "1px solid rgba(var(--border-rgb),0.12)" }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                      <span style={{ fontSize: 15.5, fontWeight: 700 }}>{w.word}</span>
                      {w.type ? (
                        <span style={{ fontSize: 11, color: "var(--muted)", border: "1px solid rgba(var(--border-rgb),0.22)", borderRadius: 999, padding: "1px 8px" }}>
                          {w.type}
                        </span>
                      ) : null}
                      {[...new Set((w.senses || []).map((x) => x.pos).filter(Boolean))].map((pos) => (
                        <span key={pos} style={{ fontSize: 11.5, color: "var(--muted-strong)" }}>{pos}</span>
                      ))}
                    </div>
                    {(w.senses || []).map((sense, si) => (
                      <div key={si} style={{ marginTop: 2 }}>
                        {sense.meaning ? (
                          <div dir="rtl" style={{ fontFamily: "'Amiri', serif", fontSize: 15, color: "var(--meaning)", lineHeight: 1.5 }}>
                            {sense.meaning}
                          </div>
                        ) : null}
                        {sense.definition ? (
                          <div style={{ fontSize: 12.5, color: "var(--muted-strong)", marginTop: 2 }}>{sense.definition}</div>
                        ) : null}
                        {(sense.synonyms || []).length || (sense.antonyms || []).length || (sense.antonyms_arabic || []).length ? (
                          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                            {(sense.synonyms || []).length ? <span>syn: {sense.synonyms.join(", ")}</span> : null}
                            {(sense.antonyms || []).length ? <span>{(sense.synonyms || []).length ? " · " : ""}ant: {sense.antonyms.join(", ")}</span> : null}
                            {(sense.antonyms_arabic || []).length ? <span dir="rtl"> · {sense.antonyms_arabic.join("، ")}</span> : null}
                          </div>
                        ) : null}
                      </div>
                    ))}
                    {(w.collocations || []).length ? (
                      <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 3 }}>{w.collocations.join(" · ")}</div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
        <>
        {/* Branch */}
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          {BRANCHES.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => changeBranch(b.id)}
              style={{
                ...(branch === b.id ? primaryBtnStyle : secondaryBtnStyle),
                flex: 1, padding: "9px 12px", fontWeight: 700,
              }}
            >
              {tr(isAr, b.en, b.ar)}
            </button>
          ))}
        </div>

        {/* Units: several at a time */}
        <label style={labelStyle}>{tr(isAr, "Units", "الوحدات")}</label>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "6px 0 12px" }}>
          {UNIT_IDS.map((u) => {
            const on = selectedUnits.includes(u);
            return (
              <button
                key={u}
                type="button"
                aria-pressed={on}
                onClick={() => toggleUnit(u)}
                style={{
                  ...(on ? primaryBtnStyle : secondaryBtnStyle),
                  // Every chip the same size, whether it is on or off: the
                  // primary button style stretches, which made the selected
                  // units two full-width rows.
                  flex: "0 0 auto", width: "auto",
                  minWidth: 48, padding: "8px 12px", fontWeight: 700,
                }}
              >
                {u}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => { setSelectedUnits([...UNIT_IDS]); setError(""); }}
            style={{ ...secondaryBtnStyle, flex: "0 0 auto", width: "auto", padding: "8px 12px", fontWeight: 700 }}
          >
            {tr(isAr, "All units", "كل الوحدات")}
          </button>
        </div>

        {/* Lessons, grouped by unit, each unit takeable in one tap */}
        <label style={labelStyle}>{tr(isAr, "Lessons", "الدروس")}</label>
        <div style={{ margin: "6px 0 12px", display: "flex", flexDirection: "column", gap: 12 }}>
          {selectedUnits.map((u) => {
            const rows = lessonsByUnit[u] || [];
            const whole = unitIsWhole(u);
            const filled = rows.filter((l) => l.count > 0).length;
            return (
              <div key={u}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "var(--muted-strong)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                    {tr(isAr, `Unit ${u}`, `الوحدة ${u}`)}
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleWholeUnit(u)}
                    disabled={!filled}
                    style={{
                      ...secondaryBtnStyle,
                      flex: "0 0 auto", width: "auto",
                      padding: "3px 10px", fontSize: 12, fontWeight: 700,
                      opacity: filled ? 1 : 0.5,
                      cursor: filled ? "pointer" : "not-allowed",
                    }}
                  >
                    {whole
                      ? tr(isAr, "Whole unit ✓", "الوحدة كلها ✓")
                      : tr(isAr, "Whole unit", "الوحدة كلها")}
                  </button>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {rows.length === 0 && (
                    <p style={{ fontSize: 13, color: "var(--muted)", margin: 0 }}>
                      {tr(isAr, "No lessons in this unit yet.", "مفيش دروس في الوحدة دي لسه.")}
                    </p>
                  )}
                  {rows.map((l) => {
                    const on = selectedLessons.includes(l.key);
                    const empty = l.count === 0;
                    return (
                      <div key={l.key} style={{ display: "flex", gap: 8, alignItems: "stretch" }}>
                      <button
                        type="button"
                        onClick={() => toggleLesson(l.key)}
                        disabled={empty}
                        style={{
                          display: "flex", alignItems: "center", gap: 10,
                          textAlign: "start", padding: "10px 12px", borderRadius: 12,
                          border: `1px solid ${on ? "var(--accent-1)" : "rgba(var(--border-rgb),0.2)"}`,
                          background: on ? "var(--accent-1-soft)" : "var(--input-bg)",
                          color: empty ? "var(--muted)" : INK,
                          opacity: empty ? 0.6 : 1,
                          cursor: empty ? "not-allowed" : "pointer",
                        }}
                      >
                        <span aria-hidden style={{
                          width: 18, height: 18, borderRadius: 5, flexShrink: 0, alignSelf: "flex-start", marginTop: 2,
                          border: `1.5px solid ${on ? "var(--accent-1)" : "rgba(var(--border-rgb),0.35)"}`,
                          background: on ? "var(--accent-1)" : "transparent",
                          display: "inline-flex", alignItems: "center", justifyContent: "center",
                          color: "#fff", fontSize: 12, fontWeight: 800,
                        }}>{on ? "✓" : ""}</span>
                        {/* The book's names are long ("Lesson 1 — Social Media
                            and Self-Image"), so the name gets the full width and
                            the count sits under it rather than squeezing it. */}
                        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                        <span style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.25 }}>{l.title}</span>
                        <span style={{ fontSize: 12, color: "var(--muted-strong)" }}>
                          {empty
                            ? (l.wordCount
                                ? tr(isAr, `${l.wordCount} words · no questions yet`, `${l.wordCount} كلمة · مفيش أسئلة لسه`)
                                : tr(isAr, "No questions yet", "مفيش أسئلة لسه"))
                            : (l.wordCount
                                // What the lesson holds, both halves: the words
                                // it teaches and the questions it can ask.
                                ? tr(
                                    isAr,
                                    `${l.wordCount} words · ${l.count} question${l.count === 1 ? "" : "s"}`,
                                    `${l.wordCount} كلمة · ${l.count} سؤال`
                                  )
                                : tr(isAr, `${l.count} question${l.count === 1 ? "" : "s"}`, `${l.count} سؤال`))}
                        </span>
                        </span>
                      </button>
                      {l.wordCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const lesson = lessonsByUnit[u].find((x) => x.key === l.key);
                            const merged = mergeBookAndPersonal(bookState(), personal);
                            const words = (merged[branch] && merged[branch][String(u)] && merged[branch][String(u)][l.id] && merged[branch][String(u)][l.id].words) || [];
                            setWordView({ unit: u, slot: l.id, title: lesson ? lesson.title : l.title, words });
                          }}
                          style={{ ...secondaryBtnStyle, flex: "0 0 auto", width: "auto", padding: "8px 10px", fontSize: 12, fontWeight: 700 }}
                        >
                          {tr(isAr, "Words", "الكلمات")}
                        </button>
                      )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Count */}
        <label style={labelStyle}>{tr(isAr, "How many questions", "عدد الأسئلة")}</label>
        <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "6px 0 12px" }}>
          <NumberStepper min={1} max={100} value={count} onChange={(v) => setCount(Number(v) || 1)} width={120}
            aria-label={tr(isAr, "How many questions", "عدد الأسئلة")} />
          <span style={{ fontSize: 13, color: "var(--muted-strong)" }}>
            {tr(isAr, `${available} available in this selection`, `${available} متاحين في الاختيار ده`)}
          </span>
        </div>

        {error && <p role="alert" style={{ color: "var(--danger)", fontSize: 13, margin: "0 0 10px" }}>{error}</p>}

        <button type="button" onClick={start} style={{ ...primaryBtnStyle, width: "100%", padding: "12px 16px", fontWeight: 700 }}>
          {tr(isAr, "Start", "ابدأ")}
        </button>

        {/* Import: his own additions, kept on his account */}
        <details style={{ marginTop: 16 }}>
          <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 700, color: "var(--muted-strong)" }}>
            {tr(isAr, "Add your own lesson", "ضيف درس من عندك")}
          </summary>
          <p style={{ fontSize: 12, color: "var(--muted)", margin: "8px 0" }}>
            {tr(isAr,
              "Paste one lesson as JSON: branch, unit, lesson, and questions with stem, four options, the correct one, an explanation and a source. It stays yours and follows your account to your other devices. Importing it twice changes nothing.",
              "الصق درس واحد بصيغة JSON: الفرع والوحدة والدرس، والأسئلة بنص السؤال وأربع اختيارات والإجابة الصحيحة والتفسير والمصدر. الدرس ده بتاعك وبيمشي مع حسابك على أجهزتك. الاستيراد مرتين مش بيغير حاجة.")}
          </p>
          <textarea
            value={importText}
            onChange={(e) => { setImportText(e.target.value); setImportMsg(""); setError(""); }}
            rows={6}
            dir="ltr"
            placeholder={'{"branch":"vocabulary","unit":1,"lesson":"Lesson 1","questions":[{"stem":"...","options":["a","b","c","d"],"correct":"a","explanation":"...","source":"p.12 q3"}]}'}
            style={{
              width: "100%", boxSizing: "border-box", fontFamily: "ui-monospace, monospace",
              fontSize: 12, padding: 10, borderRadius: 10,
              border: "1px solid rgba(var(--border-rgb),0.2)", background: "var(--input-bg)", color: INK,
            }}
          />
          <button type="button" onClick={runImport} style={{ ...secondaryBtnStyle, marginTop: 8, padding: "9px 14px", fontWeight: 700 }}>
            {tr(isAr, "Import", "استيراد")}
          </button>
          {importMsg && (
            <p role="status" style={{ fontSize: 12.5, color: "var(--success, #2d6a4f)", margin: "8px 0 0" }}>{importMsg}</p>
          )}
        </details>
        </>
        )}
      </div>
    </div>
  );
}

export default ElMoasserModal;
