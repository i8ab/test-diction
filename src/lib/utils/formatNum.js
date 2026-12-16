/** Arabic-Indic digits in Arabic mode, Latin digits otherwise. */
export function num(n, isAr) {
  return isAr ? String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]) : String(n);
}

/** Replace every Latin digit in a finished sentence with Arabic-Indic ones. */
export function arDigits(text) {
  return String(text).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
}
