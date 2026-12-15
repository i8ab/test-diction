/**
 * Small shared pieces of the Adhkar tab: number formatting, the repetition
 * badge and the two style objects used by more than one part.
 */

import { INK } from "../../lib/config/theme";

/* Arabic-Indic digits in Arabic mode, Latin digits otherwise. */
export function num(n, isAr) {
  return isAr ? String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]) : String(n);
}

/** "٣ مرات" / "3×" style text for a dhikr's repetition count. */
export function countBadge(item, isAr, tr) {
  const label = item.countLabel;
  if (label && label[isAr ? "ar" : "en"]) return label[isAr ? "ar" : "en"];
  if (item.count <= 1) return tr(isAr, "once", "مرة واحدة");
  return isAr ? `${num(item.count, true)} مرات` : `${item.count}×`;
}

export const headerBtn = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 4,
  border: "1px solid rgba(var(--border-rgb),0.18)",
  background: "var(--card)",
  color: INK,
  padding: "8px 11px",
  borderRadius: 10,
  cursor: "pointer",
  fontSize: 13,
  fontWeight: 700,
  fontFamily: "var(--font-latin)",
  minHeight: 38,
  WebkitTapHighlightColor: "transparent",
};

export const hintStyle = {
  margin: "2px 2px 12px",
  fontSize: 11.5,
  lineHeight: 1.65,
  color: "var(--muted)",
};
