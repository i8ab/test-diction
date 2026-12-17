/**
 * El-Moasser exercises picker.
 *
 * His school book's questions, organised the way the book is: Vocabulary and
 * Grammar, five units, lessons inside each unit. He picks a branch, a unit and
 * one or more lessons, says how many questions he wants, and the session is
 * drawn at random from exactly those lessons.
 *
 * The import box takes one lesson at a time as JSON. Importing the same file
 * twice does not duplicate anything, and importing one lesson never touches
 * another.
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
import NumberStepper from "../common/NumberStepper";

function ElMoasserModal({ isAr, state: stateProp = null, accountCode = "", onStateChange = null, onClose, onStart, onChanged = null }) {
  const [ownState, setOwnState] = useState(() => loadElMoasser(accountCode));
  const state = stateProp || ownState;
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
  const [unit, setUnit] = useState(1);
  const [selectedLessons, setSelectedLessons] = useState([]);
  const [count, setCount] = useState(10);
  // Grammar can be revised across units; vocabulary stays inside one unit.
  const [allUnits, setAllUnits] = useState(false);
  const [importText, setImportText] = useState("");
  const [importMsg, setImportMsg] = useState("");
  const [error, setError] = useState("");

  const lessons = useMemo(() => {
    if (branch === "grammar" && allUnits) {
      return UNIT_IDS.flatMap((u) => lessonsFor(state, branch, u).map((l) => ({ ...l, key: `${u}:${l.id}`, unit: u })));
    }
    return lessonsFor(state, branch, unit).map((l) => ({ ...l, key: l.id }));
  }, [state, branch, unit, allUnits]);
  // Keyed by the same value the tick uses: a lesson addressed as "unit:slot"
  // when units are combined. Reading `id` here is why a ticked lesson counted
  // as zero available.
  const available = lessons
    .filter((l) => !selectedLessons.length || selectedLessons.includes(l.key))
    .reduce((sum, l) => sum + l.count, 0);

  function toggleLesson(id) {
    setError("");
    setSelectedLessons((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  }

  function changeBranch(id) {
    setBranch(id);
    setSelectedLessons([]);
    setError("");
  }

  function changeUnit(id) {
    setUnit(id);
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
    const result = importLesson(state, parsed.payload);
    setState(result.state);
    setError("");
    setImportMsg(
      tr(
        isAr,
        `Imported into ${parsed.payload.branch} · unit ${parsed.payload.unit} · ${parsed.payload.lesson}: ${result.added} new, ${result.updated} already there, ${result.total} in the lesson.`,
        `اتحفظت في ${parsed.payload.lesson}: ${result.added} جديدة، ${result.updated} كانت موجودة، ${result.total} في الدرس.`
      )
    );
    setImportText("");
    // Show the lesson he just imported.
    setBranch(parsed.payload.branch);
    setUnit(parsed.payload.unit);
    // Select the lesson that was just imported, not the first slot.
    setSelectedLessons([lessonSlot(parsed.payload)]);
  }

  function start() {
    if (!available) {
      setError(
        tr(isAr,
          "There are no questions in this selection yet. Import a lesson first.",
          "مفيش أسئلة في الاختيار ده لسه. استورد درس الأول.")
      );
      return;
    }
    const picked = pickQuestions(state, {
      branch,
      unit,
      units: branch === "grammar" && allUnits ? UNIT_IDS : null,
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

        {/* Unit */}
        {branch === "grammar" && (
          <label style={{ ...labelStyle, display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <input type="checkbox" checked={allUnits} onChange={(e) => { setAllUnits(e.target.checked); setSelectedLessons([]); }} />
            {tr(isAr, "Across all units", "في كل الوحدات")}
          </label>
        )}
        {!(branch === "grammar" && allUnits) && (
          <label style={labelStyle}>{tr(isAr, "Unit", "الوحدة")}</label>
        )}
        {!(branch === "grammar" && allUnits) && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "6px 0 12px" }}>
          {UNIT_IDS.map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => changeUnit(u)}
              style={{
                ...(unit === u ? primaryBtnStyle : secondaryBtnStyle),
                minWidth: 48, padding: "8px 12px", fontWeight: 700,
              }}
            >
              {u}
            </button>
          ))}
        </div>
        )}

        {/* Lessons */}
        <label style={labelStyle}>{tr(isAr, "Lessons", "الدروس")}</label>
        <div style={{ margin: "6px 0 12px", display: "flex", flexDirection: "column", gap: 8 }}>
          {lessons.length === 0 && (
            <p style={{ fontSize: 13, color: "var(--muted)", margin: 0 }}>
              {tr(isAr, "No lessons in this unit yet.", "مفيش دروس في الوحدة دي لسه.")}
            </p>
          )}
          {lessons.map((l) => {
            const on = selectedLessons.includes(l.id);
            const empty = l.count === 0;
            return (
              <button
                key={l.id}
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
                  width: 18, height: 18, borderRadius: 5, flexShrink: 0,
                  border: `1.5px solid ${on ? "var(--accent-1)" : "rgba(var(--border-rgb),0.35)"}`,
                  background: on ? "var(--accent-1)" : "transparent",
                  display: "inline-flex", alignItems: "center", justifyContent: "center",
                  color: "#fff", fontSize: 12, fontWeight: 800,
                }}>{on ? "✓" : ""}</span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600 }}>{l.title}</span>
                <span style={{ fontSize: 12, color: "var(--muted-strong)", whiteSpace: "nowrap" }}>
                  {empty
                    ? tr(isAr, "No questions yet", "مفيش أسئلة لسه")
                    : tr(isAr, `${l.count} question${l.count === 1 ? "" : "s"}`, `${l.count} سؤال`)}
                </span>
              </button>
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

        {/* Import */}
        <details style={{ marginTop: 16 }}>
          <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 700, color: "var(--muted-strong)" }}>
            {tr(isAr, "Import a lesson", "استيراد درس")}
          </summary>
          <p style={{ fontSize: 12, color: "var(--muted)", margin: "8px 0" }}>
            {tr(isAr,
              "Paste one lesson as JSON: branch, unit, lesson, and questions with stem, four options, the correct one, an explanation and a source. Importing it twice changes nothing.",
              "الصق درس واحد بصيغة JSON: الفرع والوحدة والدرس، والأسئلة بنص السؤال وأربع اختيارات والإجابة الصحيحة والتفسير والمصدر. الاستيراد مرتين مش بيغير حاجة.")}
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
      </div>
    </div>
  );
}

export default ElMoasserModal;
