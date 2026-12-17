/**
 * The book's own words, inside the Baccalaureate section.
 *
 * They render in the site's own word card — the one his personal words use, with
 * Study, Zoom and the same surface — so a book word looks and behaves like a card
 * he already knows. The difference is scope: a book word's study state is kept
 * against the book (unit, branch, lesson, word) in its own store, so nothing of
 * the book enters his personal studied list, his counts or his SRS.
 */
import { useEffect, useMemo, useState } from "react";
import { tr } from "../lib/config/i18n";
import { INK, labelStyle } from "../lib/config/theme";
import { SECTIONS } from "../lib/config/sections";
import EntryCard from "./common/EntryCard";
import book from "../data/elMoasser/book.json";
import {
  bookWordKey,
  loadBookProgress,
  isBookWordStudied,
  isBookWordFavorite,
  toggleBookWordStudied,
  toggleBookWordFavorite,
  subscribeBookProgress,
} from "../lib/state/bookProgress";

/** "show bias — يُظهر تحيّزًا" → { en: "show bias", ar: "يُظهر تحيّزًا" } */
function splitExample(text) {
  const parts = String(text || "").split(/\s+[—–-]\s+/);
  if (parts.length >= 2) return { en: parts[0].trim(), ar: parts.slice(1).join(" — ").trim() };
  return { en: String(text || "").trim(), ar: "" };
}

/** A book word in the shape the site's word card takes. */
function toEntry(word, { unit, branch, slot }) {
  const senses = (word.senses || []).map((s) => ({
    pos: s.pos || "",
    meaning: s.meaning || "",
    definition: s.definition || "",
    synonyms: s.synonyms || [],
    antonyms: s.antonyms || [],
    antonyms_arabic: s.antonyms_arabic || [],
  }));
  const first = senses[0] || {};
  return {
    id: bookWordKey({ unit, branch, slot, word: word.word }),
    word: word.word,
    pos: first.pos || "",
    meaning: first.meaning || "",
    definition: first.definition || "",
    synonyms: senses.flatMap((s) => s.synonyms || []),
    antonyms: senses.flatMap((s) => s.antonyms || []),
    examples: (word.collocations || []).map((c) => splitExample(c).en).filter(Boolean),
    senses,
  };
}

export default function BookWords({ isAr, unitNumber, accent, accentSoft }) {
  const bookUnits = useMemo(() => {
    const nums = new Set();
    for (const l of book.lessons || []) if ((l.words || []).length) nums.add(Number(l.unit));
    return [...nums].sort((a, b) => a - b);
  }, []);
  const [unit, setUnit] = useState(Number(unitNumber) || bookUnits[0] || 0);
  const shown = bookUnits.includes(unit) ? unit : bookUnits[0] || 0;
  const [progress, setProgress] = useState(() => loadBookProgress());
  const [zoom, setZoom] = useState(null);

  useEffect(() => subscribeBookProgress(() => setProgress(loadBookProgress())), []);

  const sections = useMemo(() => {
    const lessons = (book.lessons || []).filter((l) => Number(l.unit) === shown && (l.words || []).length);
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
  }, [shown]);

  if (!shown || !sections.length) return null;
  const cfg = SECTIONS.academic;

  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
        <span style={{ ...labelStyle, margin: 0, color: accent }}>
          {tr(isAr, "El-Moasser book", "كتاب المعاصر")}
        </span>
        <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
          {tr(isAr, "from the book", "من الكتاب")}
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
        <div key={section.key || "none"}>
          {section.key ? (
            <div style={{ fontSize: 12, fontWeight: 800, color: "var(--muted-strong)", textTransform: "uppercase", letterSpacing: "0.05em", margin: "8px 0 4px" }}>
              {tr(isAr, `Section ${section.key}`, `القسم ${section.key}`)}
            </div>
          ) : null}
          {section.lessons.map((lesson) => {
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
              <div key={lesson.slot} style={{ marginBottom: 10 }}>
                <div style={{ fontSize: 14, fontWeight: 700, fontFamily: "'Fraunces', serif", color: INK, margin: "8px 0 2px" }}>
                  {lesson.title}
                </div>
                {groups.map((group) => (
                  <div key={group.name || "words"} style={{ marginTop: 6 }}>
                    {group.name ? (
                      <div style={{ fontSize: 11.5, fontWeight: 700, color: accent, background: accentSoft, display: "inline-block", padding: "2px 9px", borderRadius: 999, marginBottom: 4 }}>
                        {group.name}
                      </div>
                    ) : null}
                    {group.words.map((w) => {
                      const entry = toEntry(w, { unit: shown, branch: lesson.branch, slot: lesson.slot });
                      return (
                        <EntryCard
                          key={entry.id}
                          entry={entry}
                          cfg={cfg}
                          isAr={isAr}
                          isStudied={isBookWordStudied(entry.id, progress)}
                          onToggleStudied={(id) => toggleBookWordStudied(id)}
                          isFavorite={isBookWordFavorite(entry.id, progress)}
                          onToggleFavorite={(id) => toggleBookWordFavorite(id)}
                          onOpenZoom={(id) => setZoom(entry.id === id ? entry : entry)}
                          canEdit={false}
                          isAdmin={false}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      ))}
      {zoom ? (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setZoom(null)}
          style={{ position: "fixed", inset: 0, zIndex: 6200, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ background: "var(--card)", borderRadius: 16, padding: 18, maxWidth: 520, width: "100%", maxHeight: "80vh", overflowY: "auto" }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
              <span style={{ fontSize: 22, fontWeight: 700, fontFamily: "'Fraunces', serif" }}>{zoom.word}</span>
              <span style={{ fontSize: 13, color: "var(--muted-strong)" }}>
                {[...new Set(zoom.senses.map((s) => s.pos).filter(Boolean))].map((p) => `(${p})`).join(" ")}
              </span>
              <button type="button" onClick={() => setZoom(null)} style={{ marginInlineStart: "auto", border: "none", background: "transparent", fontSize: 20, cursor: "pointer", color: "var(--muted-strong)" }}>×</button>
            </div>
            {zoom.senses.map((s, i) => (
              <div key={i} style={{ marginTop: 10 }}>
                {s.meaning ? (
                  <div dir="rtl" style={{ fontFamily: "'Amiri', serif", fontSize: 20, color: "var(--meaning)", textAlign: "right" }}>{s.meaning}</div>
                ) : null}
                {s.definition ? <div style={{ fontSize: 14, marginTop: 4 }}>{tr(isAr, "Definition", "التعريف")}: {s.definition}</div> : null}
                {(s.synonyms || []).length ? <div style={{ fontSize: 13, color: "var(--muted-strong)", marginTop: 2 }}>{tr(isAr, "Synonyms", "المرادفات")}: {s.synonyms.join(", ")}</div> : null}
                {(s.antonyms || []).length ? <div style={{ fontSize: 13, color: "var(--muted-strong)", marginTop: 2 }}>{tr(isAr, "Antonyms", "الأضداد")}: {s.antonyms.join(", ")}</div> : null}
                {(s.antonyms_arabic || []).length ? (
                  <div dir="rtl" style={{ fontSize: 13, color: "var(--muted-strong)", marginTop: 2, textAlign: "right" }}>الأضداد: {s.antonyms_arabic.join("، ")}</div>
                ) : null}
              </div>
            ))}
            {(zoom.examples || []).length ? (
              <div style={{ marginTop: 10, fontSize: 13, color: "var(--muted-strong)" }}>
                {tr(isAr, "Example", "مثال")}: {zoom.examples.join(" · ")}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
