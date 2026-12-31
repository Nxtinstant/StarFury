// Port of starfury/i18n.py: interface languages. Text is translated at the moment it is drawn (ui.js drawText/measure call tr()),
// so every screen follows the chosen language and anything that has no translation simply stays in English.
import { ORDER, T } from "./lang_data.js";

export const NAMES = { en: "ENGLISH", es: "ESPAÑOL", fr: "FRANÇAIS", de: "DEUTSCH", pt: "PORTUGUÊS", hi: "HINDI" };
export const CODES = ["en", "es", "fr", "de", "pt", "hi"];
/** Hindi needs a Devanagari font: a subset of GNU FreeSans is bundled and loaded when Hindi is chosen; system fonts are the fallback. */
export const HINDI_FACE = "SFHindi";
export const HINDI_FILE = "FreeSans-Devanagari.ttf";
export const HINDI_STACK = `${HINDI_FACE}, "Nirmala UI", "Noto Sans Devanagari", "Mangal", "Kohinoor Devanagari", "Lohit Devanagari", system-ui, sans-serif`;

// Strings that only exist in the web version (the PC table does not have them). [es, fr, de, pt, hi]
const EXTRA = {
  "SIGN OUT": ["CERRAR SESIÓN", "DÉCONNEXION", "ABMELDEN", "SAIR DA CONTA", "साइन आउट"],
  "QUALITY": ["CALIDAD", "QUALITÉ", "QUALITÄT", "QUALIDADE", "गुणवत्ता"],
  "VOLUME": ["VOLUMEN", "VOLUME", "LAUTSTÄRKE", "VOLUME", "आवाज़"],
  "AUTO": ["AUTO", "AUTO", "AUTO", "AUTO", "स्वचालित"],
  "MEDIUM": ["MEDIO", "MOYEN", "MITTEL", "MÉDIO", "मध्यम"],
  "OPEN": ["ABIERTO", "OUVERT", "OFFEN", "ABERTO", "खुला"],
  "CLEARED": ["SUPERADO", "RÉUSSI", "GESCHAFFT", "SUPERADO", "पार"],
  "BOSS": ["JEFE", "BOSS", "BOSS", "CHEFE", "बॉस"],
  "PILOT {}": ["PILOTO {}", "PILOTE {}", "PILOT {}", "PILOTO {}", "पायलट {}"],
  "CREDITS {}   BEST {}": ["CRÉDITOS {}   MEJOR {}", "CRÉDITS {}   MEILLEUR {}", "KREDITS {}   BESTE {}", "CRÉDITOS {}   MELHOR {}", "क्रेडिट {}   सर्वश्रेष्ठ {}"],
  "CREDITS {}": ["CRÉDITOS {}", "CRÉDITS {}", "KREDITS {}", "CRÉDITOS {}", "क्रेडिट {}"],
  "{} / {} cleared": ["{} / {} superados", "{} / {} réussis", "{} / {} geschafft", "{} / {} superados", "{} / {} पार"],
  "PAGE {} / {}": ["PÁGINA {} / {}", "PAGE {} / {}", "SEITE {} / {}", "PÁGINA {} / {}", "पृष्ठ {} / {}"],
  "TRAINING": ["ENTRENAMIENTO", "ENTRAÎNEMENT", "TRAINING", "TREINO", "प्रशिक्षण"],
  "Tap here to skip this step": ["Toca aquí para saltar este paso", "Touchez ici pour passer cette étape", "Tippe hier, um den Schritt zu überspringen", "Toque aqui para pular este passo", "यह चरण छोड़ने के लिए यहाँ दबाएँ"],
  "Tap here to finish training": ["Toca aquí para terminar el entrenamiento", "Touchez ici pour terminer l'entraînement", "Tippe hier, um das Training zu beenden", "Toque aqui para terminar o treino", "प्रशिक्षण पूरा करने के लिए यहाँ दबाएँ"],
  "Look at the colour swatches: they show how the filter changes the picture.": ["Mira las muestras de color: muestran cómo el filtro cambia la imagen.", "Regardez les échantillons : ils montrent l'effet du filtre sur l'image.", "Sieh dir die Farbfelder an: Sie zeigen, wie der Filter das Bild verändert.", "Veja as amostras de cor: elas mostram como o filtro muda a imagem.", "रंग के नमूने देखें: वे दिखाते हैं कि फ़िल्टर तस्वीर को कैसे बदलता है।"],
};

let lang = "en";
const cache = new Map(), tables = {}, templates = {}, listeners = [];

function build(code) {
  if (tables[code]) return;
  const i = ORDER.indexOf(code), exact = new Map(), temps = [];
  for (const [en, tr] of Object.entries({ ...T, ...EXTRA })) {
    const v = tr[i];
    if (en.includes("{}")) {
      const pat = "^" + en.split("{}").map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(.+?)") + "$";
      temps.push([en.length, new RegExp(pat, "s"), v]);
    } else exact.set(en, v);
  }
  temps.sort((a, b) => b[0] - a[0]);
  tables[code] = exact; templates[code] = temps.map(([, rx, v]) => [rx, v]);
}

export const language = () => lang;
/** The CSS fallback font stack that supplies the glyphs the game fonts lack (Devanagari for Hindi), or null. */
export const fontOverride = () => (lang === "hi" ? HINDI_STACK : null);
export const onLanguage = (f) => { listeners.push(f); };

/** Switch language. Returns true when it changed. Unknown codes fall back to English. */
export function setLanguage(code) {
  if (!CODES.includes(code)) code = "en";
  if (code === lang) return false;
  lang = code; cache.clear(); if (code !== "en") build(code);
  for (const f of listeners) f(code);
  return true;
}

function translate(s) {
  const ex = tables[lang], hit = ex.get(s);
  if (hit !== undefined) return hit;
  const core = s.trim();
  if (core && core !== s) {
    const h = ex.get(core);
    if (h !== undefined) return s.slice(0, s.length - s.trimStart().length) + h + s.slice(s.trimEnd().length);
  }
  for (const [rx, v] of templates[lang]) {
    const m = rx.exec(s);
    if (m) { let out = v; for (let k = 1; k < m.length; k++) out = out.replace("{}", () => m[k]); return out; }
  }
  // the web menus use Title Case for some labels ("Screen shake"): fall back to the upper-case entry
  if (/[a-z]/.test(s) && s.length < 40) { const up = ex.get(s.toUpperCase()); if (up !== undefined) return up; }
  return s;
}

/** Translate a string (or return anything that is not a string untouched). English and number-only text are returned as is. */
export function tr(s) {
  if (lang === "en" || typeof s !== "string" || s.length === 0 || !/[A-Za-z]/.test(s)) return s;
  let r = cache.get(s);
  if (r === undefined) { if (cache.size > 6000) cache.clear(); r = translate(s); cache.set(s, r); }
  return r;
}

/** Every language that can be chosen. Hindi always can: the bundled font is used, with system fonts as the fallback. */
export const available = () => CODES.slice();

let hindiLoad = null;
/** Load the bundled Devanagari font (once). Text drawn before it arrives uses the system stack; the canvas redraws every frame. */
export function loadHindiFont(base = "assets/fonts/") {
  if (hindiLoad || typeof FontFace === "undefined") return hindiLoad;
  hindiLoad = (async () => { try { const ff = new FontFace(HINDI_FACE, `url(${base}${HINDI_FILE})`); await ff.load(); document.fonts.add(ff); } catch (_) { /* system fonts */ } })();
  return hindiLoad;
}

/** Apply the saved choice (app.save.d.settings.lang). Call after the save is loaded and whenever settings change. */
export function applyLanguage(app) {
  const code = app?.save?.d?.settings?.lang ?? "en"; if (code === "hi") loadHindiFont();
  return setLanguage(code);
}

export const _internals = { EXTRA, T, ORDER };
