// Checks the translation table (every key resolves, placeholders survive, nothing crashes) and the accessibility colour maths.
import { tr, setLanguage, language, CODES, _internals, available } from "../web/game/i18n.js";
import { matrix, recolor, filterCss, ACCESS_DEFAULTS } from "../web/game/access.js";
const { T, ORDER, EXTRA } = _internals; let n = 0;
const fail = (m) => { throw new Error(m); };
const all = { ...T, ...EXTRA };
if (setLanguage("zz") !== false || language() !== "en") fail("unknown code must stay English");
if (tr("PLAY") !== "PLAY") fail("English must be identity");
for (const code of ORDER) {
  const i = ORDER.indexOf(code); if (!setLanguage(code) || language() !== code) fail("cannot switch to " + code);
  for (const [en, row] of Object.entries(all)) {
    if (row.length !== ORDER.length) fail(`row length ${en}`);
    const want = row[i], ph = (en.match(/\{\}/g) || []).length;
    if ((want.match(/\{\}/g) || []).length !== ph) fail(`placeholder count ${code} ${en}`);
    if (/https?:|\bowner\b/i.test(want)) fail(`forbidden word in ${en}`);
    const samples = ph ? ["12", "Ana", "3,450", "x y"] : [null];
    for (const sv of samples) {
      let src = en, exp = want; if (ph) { for (let k = 0; k < ph; k++) { src = src.replace("{}", sv); exp = exp.replace("{}", sv); } }
      const got = tr(src); n++;
      // a longer template may legitimately win over a shorter one for the same text; it must still contain the sample values
      if (got !== exp && !(ph && got.includes(sv))) fail(`${code} "${src}" -> "${got}" expected "${exp}"`);
      if (!ph && got !== exp) fail(`${code} "${src}" -> "${got}"`);
    }
  }
  // robustness: odd inputs never throw, untranslated text stays English, whitespace is kept
  for (const odd of ["", "   ", "{}", "(((", "\\", "ÄÖÜ", "12345", "x".repeat(5000), "a{}b{}c"]) tr(odd);
  for (const nv of [null, undefined, 5, {}, []]) if (tr(nv) !== nv) fail("non-string changed");
  if (tr("Totally unknown sentence here") !== "Totally unknown sentence here") fail("unknown text changed");
  if (tr("  PLAY  ") !== "  " + all.PLAY[i] + "  ") fail("whitespace handling " + code);
  if (tr("Screen shake") !== all["SCREEN SHAKE"][i]) fail("case fallback " + code);
  if (tr("1,250") !== "1,250") fail("numbers changed");
}
setLanguage("en"); if (tr("PLAY") !== "PLAY") fail("back to English");
if (!available().includes("hi") || CODES.length !== 6) fail("language list");
console.log(`i18n: ${n} lookups over ${Object.keys(all).length} entries x ${ORDER.length} languages OK`);
// accessibility
const id = matrix("OFF"); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) if (id[r][c] !== (r === c ? 1 : 0)) fail("OFF is not identity");
for (const m of ["PROTANOPIA", "DEUTERANOPIA", "TRITANOPIA"]) { const a = matrix(m); if (a.some((r) => r.some((v) => !Number.isFinite(v)))) fail("matrix " + m); const w = recolor(m, [255, 255, 255]); if (w.some((v) => v < 235)) fail(m + " should keep white near white: " + w); }
const rg = recolor("DEUTERANOPIA", [255, 0, 0]).join() !== recolor("DEUTERANOPIA", [0, 255, 0]).join(); if (!rg) fail("red and green must differ after the filter");
if (filterCss("OFF", false) !== "" || !filterCss("PROTANOPIA", true).includes("contrast")) fail("filterCss");
if (ACCESS_DEFAULTS.text_size !== "NORMAL") fail("defaults");
console.log("access: matrices OK");
