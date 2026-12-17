/**
 * The book's own words, inside the Baccalaureate section.
 *
 * Read-only and separate from his words: nothing here is written into the
 * entries list, so his counts, his study state and his SRS are untouched. The
 * book is the same for every account; only the unit shown follows the unit he
 * has selected in the section.
 *
 * Grouped by the table the book prints the word in (Key Vocabulary, Definitions,
 * Synonyms, Language Notes, …), in the book's order, and inside a group in the
 * order the book prints them.
 */
import { useMemo, useState } from "react";
import { tr } from "../lib/config/i18n";
import { INK, labelStyle } from "../lib/config/theme";
import book from "../data/elMoasser/book.json";

/** "show bias — يُظهر تحيّزًا" → { en: "show bias", ar: "يُظهر تحيّزًا" } */
function splitExample(text) {
  const parts = String(text || "").split(/\s+[—–-]\s+/);
  if (parts.length >= 2) return { en: parts[0].trim(), ar: parts.slice(1).join(" — ").trim() };
  return { en: String(text || "").trim(), ar: "" };
}

function WordCard({ isAr, word }) {
  const senses = Array.isArray(word.senses) ? word.senses : [];
  const pos = [...new Set(senses.map((s) => s.pos).filter(Boolean))].join(", ");
  return (
    // The same card the section already uses for his own words: same width,
    // same spacing, same surface. A book word should look like a word card he
    // already knows, not like a page pasted in.
    <div className="entry-card">
      <div className="entry-card-word-row" style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flexWrap: "wrap" }}>
        <span className="entry-card-word" style={{ fontSize: 17, fontWeight: 700, color: INK }}>{word.word}</span>
        {pos ? (
          <span style={{ fontSize: 12, fontWeight: 600, color: "var(--muted-strong)" }}>({pos})</span>
        ) : null}
      </div>
      {senses.map((sense, i) => (
        <div key={i} style={{ marginTop: 6 }}>
          {sense.meaning ? (
            <div dir="rtl" style={{ fontFamily: "'Amiri', serif", fontSize: 16, color: "var(--meaning)", textAlign: "right", lineHeight: 1.6 }}>
              {sense.meaning}
            </div>
          ) : null}
          {sense.definition ? (
            <div style={{ fontSize: 13, color: "var(--muted-strong)", marginTop: 4, lineHeight: 1.5 }}>
              {tr(isAr, "Definition", "التعريف")}: {sense.definition}
            </div>
          ) : null}
          {(sense.synonyms || []).length ? (
            <div style={{ fontSize: 13, color: "var(--muted-strong)", marginTop: 2 }}>
              {tr(isAr, "Synonyms", "المرادفات")}: {sense.synonyms.join(", ")}
            </div>
          ) : null}
          {(sense.antonyms || []).length ? (
            <div style={{ fontSize: 13, color: "var(--muted-strong)", marginTop: 2 }}>
              {tr(isAr, "Antonyms", "الأضداد")}: {sense.antonyms.join(", ")}
            </div>
          ) : null}
          {(sense.antonyms_arabic || []).length ? (
            <div dir="rtl" style={{ fontSize: 13, color: "var(--muted-strong)", marginTop: 2, textAlign: "right" }}>
              الأضداد: {sense.antonyms_arabic.join("، ")}
            </div>
          ) : null}
        </div>
      ))}
      {(word.collocations || []).slice(0, 2).map((c, i) => {
        const ex = splitExample(c);
        return (
          <div key={i} style={{ marginTop: 6 }}>
            {ex.en ? (
              <div style={{ fontSize: 13, color: "var(--muted-strong)" }}>
                {tr(isAr, "Example", "مثال")}: {ex.en}
              </div>
            ) : null}
            {ex.ar ? (
              <div dir="rtl" style={{ fontSize: 13, color: "var(--muted-strong)", textAlign: "right" }}>
                مثال: {ex.ar}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export default function BookWords({ isAr, unitNumber, accent, accentSoft }) {
  // The book's units are the book's own. His account may hold fewer units than
  // the book has, so the block carries its own unit choice and starts on the
  // unit he is looking at in the section.
  const bookUnits = useMemo(() => {
    const nums = new Set();
    for (const l of book.lessons || []) if ((l.words || []).length) nums.add(Number(l.unit));
    return [...nums].sort((a, b) => a - b);
  }, []);
  const [unit, setUnit] = useState(Number(unitNumber) || bookUnits[0] || 0);
  const shown = bookUnits.includes(unit) ? unit : bookUnits[0] || 0;
  const lessons = useMemo(
    () => (book.lessons || []).filter((l) => Number(l.unit) === shown && (l.words || []).length > 0),
    [shown]
  );
  const sections = useMemo(() => {
    const out = [];
    for (const lesson of lessons) {
      const key = lesson.section || "";
      let group = out.find((g) => g.key === key);
      if (!group) {
        group = { key, lessons: [] };
        out.push(group);
      }
      group.lessons.push(lesson);
    }
    return out;
  }, [lessons]);

  if (!shown || !lessons.length) return null;

  return (
    <div
      style={{ marginBottom: 16 }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
        <span style={{ ...labelStyle, margin: 0, color: accent }}>
          {tr(isAr, "El-Moasser book", "كتاب المعاصر")}
        </span>
        <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
          {tr(isAr, "from the book, read-only", "من الكتاب، للقراءة فقط")}
        </span>
        <span style={{ display: "flex", gap: 6, marginInlineStart: "auto" }}>
          {bookUnits.map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => setUnit(u)}
              style={{
                padding: "4px 10px",
                fontSize: 12,
                fontWeight: 700,
                borderRadius: 999,
                border: u === shown ? `1.5px solid ${accent}` : "1px solid rgba(var(--border-rgb),0.22)",
                background: u === shown ? accentSoft : "transparent",
                color: u === shown ? accent : "var(--icon-muted)",
                cursor: "pointer",
              }}
            >
              {tr(isAr, `Unit ${u}`, `الوحدة ${u}`)}
            </button>
          ))}
        </span>
      </div>
      {sections.map((section) => (
        <div key={section.key || "none"} style={{ marginBottom: 10 }}>
          {section.key ? (
            <div style={{ fontSize: 12, fontWeight: 800, color: "var(--muted-strong)", textTransform: "uppercase", letterSpacing: "0.05em", margin: "6px 0" }}>
              {tr(isAr, `Section ${section.key}`, `القسم ${section.key}`)}
            </div>
          ) : null}
          {section.lessons.map((lesson) => {
            // The book's printed table names, in the order they first appear.
            const groups = [];
            for (const w of lesson.words) {
              const name = w.type || "";
              let g = groups.find((x) => x.name === name);
              if (!g) {
                g = { name, words: [] };
                groups.push(g);
              }
              g.words.push(w);
            }
            return (
              <div key={`${lesson.slot}`} style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 14, fontWeight: 700, fontFamily: "'Fraunces', serif", color: INK, margin: "8px 0 2px" }}>
                  {lesson.title}
                </div>
                {groups.map((group) => (
                  <div key={group.name || "words"} style={{ marginTop: 6 }}>
                    {group.name ? (
                      <div style={{ fontSize: 11.5, fontWeight: 700, color: accent, background: accentSoft, display: "inline-block", padding: "2px 9px", borderRadius: 999 }}>
                        {group.name}
                      </div>
                    ) : null}
                    <div>
                      {group.words.map((w, i) => (
                        <WordCard key={`${w.word}-${i}`} isAr={isAr} word={w} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
