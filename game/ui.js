// Canvas versions of the PC game's text and bar helpers (starfury/ui.py), using the same two fonts.
import { WHITE } from "./config.js";
import { tr, fontOverride } from "./i18n.js";
// Accessibility hooks (set by access.js): text size multiplier and a dark edge round every letter (high contrast).
export const look = { textScale: 1, outline: false, touch: false };
const FAMILY = { display: "SFAnton", ui: "SFFiraSemi", small: "SFFiraMed" };
export async function loadFonts(base = "assets/fonts/") {
  const files = [["SFAnton", "Anton-Regular.ttf"], ["SFFiraSemi", "FiraSans-SemiBold.ttf"], ["SFFiraMed", "FiraSans-Medium.ttf"]];
  await Promise.all(files.map(async ([n, f]) => { try { const ff = new FontFace(n, `url(${base}${f})`); await ff.load(); document.fonts.add(ff); } catch (_) { /* falls back to system fonts */ } }));
}
export const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
export const font = (size, style = "ui") => `${style === "display" ? Math.trunc(size * 0.92) : size}px ${FAMILY[style]}, ${fontOverride() || "system-ui, sans-serif"}`;   // Hindi: Latin letters keep the game fonts, Devanagari comes from the fallback stack
const sz = (size) => (size >= 60 ? size : (look.touch && size < 28 ? Math.max(size * 1.22, 20) : size) * look.textScale);       // big titles keep their size so they never overflow the screen
const ANCHOR = { topleft: ["left", "top"], topright: ["right", "top"], midtop: ["center", "top"], center: ["center", "middle"], bottomright: ["right", "bottom"], bottomleft: ["left", "bottom"], midbottom: ["center", "bottom"] };
export function drawText(g, text, x, y, size = 32, color = WHITE, anchor = "topleft", alpha = 1, style = null) {
  style = style || (size >= 38 ? "display" : "ui"); const [h, v] = ANCHOR[anchor]; const t = tr(String(text));
  g.save(); g.font = font(sz(size), style); g.textAlign = h; g.textBaseline = v; g.globalAlpha = Math.max(0, Math.min(1, alpha));
  if (look.outline) { g.lineJoin = "round"; g.lineWidth = Math.max(3, size * 0.12); g.strokeStyle = "rgba(0,0,0,.9)"; g.strokeText(t, x, y); }
  else { g.fillStyle = "rgba(0,0,0,.6)"; g.fillText(t, x + 1.5, y + 2); }                       // a soft dark edge keeps letters readable on bright planets
  g.fillStyle = rgb(color); g.fillText(t, x, y); g.restore();
}
export function measure(g, text, size, style = null) { style = style || (size >= 38 ? "display" : "ui"); g.save(); g.font = font(sz(size), style); const w = g.measureText(tr(String(text))).width; g.restore(); return w; }
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
export function bar(g, x, y, w, h, frac, color, back = [30, 24, 56]) {
  frac = Math.max(0, Math.min(1, frac)); const r = Math.max(2, Math.trunc(h / 3));
  g.save(); g.fillStyle = rgb(back); rr(g, x, y, w, h, r); g.fill();
  if (frac > 0) { const fw = Math.max(2 * r, Math.trunc(w * frac)); g.fillStyle = rgb(color); rr(g, x, y, fw, h, r); g.fill(); g.fillStyle = "rgba(255,255,255,.27)"; rr(g, x, y + 2, fw, Math.max(1, Math.trunc(h / 3)), r); g.fill(); }
  g.strokeStyle = rgb(color); g.lineWidth = 2; rr(g, x + 1, y + 1, w - 2, h - 2, r); g.stroke(); g.restore();
}

/** Glass panel used by the menus and the in-game HUD. */
export const panel = (g, x, y, w, h, r = 14, edge = "rgba(120,150,240,.38)", a = 0.78) => {
  const c = Math.min(r + 6, 22, h / 3, w / 3); // angled top-left and bottom-right corners
  g.save(); const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, `rgba(26,38,86,${a})`); gr.addColorStop(1, `rgba(7,11,32,${a})`);
  g.fillStyle = gr; g.beginPath(); g.moveTo(x + c, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h - c); g.lineTo(x + w - c, y + h); g.lineTo(x, y + h); g.lineTo(x, y + c); g.closePath(); g.fill();
  g.strokeStyle = edge; g.lineWidth = 1.5; g.stroke();
  g.strokeStyle = "rgba(255,255,255,.10)"; g.beginPath(); g.moveTo(x + c, y + 1.5); g.lineTo(x + w - 2, y + 1.5); g.stroke();
  // bright corner brackets
  g.strokeStyle = "rgba(0,240,255,.85)"; g.lineWidth = 2.5; const k = Math.min(16, w / 4, h / 4);
  g.beginPath(); g.moveTo(x, y + c + k); g.lineTo(x, y + c); g.lineTo(x + c, y); g.lineTo(x + c + k, y);
  g.moveTo(x + w, y + h - c - k); g.lineTo(x + w, y + h - c); g.lineTo(x + w - c, y + h); g.lineTo(x + w - c - k, y + h); g.stroke(); g.restore();
};

/** Screen title with a glowing accent line under it. */
export const heading = (g, text, cx, y, size = 72, color = [0, 240, 255]) => {
  drawText(g, text, cx, y, size, color, "midtop"); const w = Math.min(measure(g, text, size) * 0.6, 420) ;
  const gr = g.createLinearGradient(cx - w, 0, cx + w, 0); gr.addColorStop(0, "rgba(0,240,255,0)"); gr.addColorStop(.5, "rgba(0,240,255,.9)"); gr.addColorStop(1, "rgba(0,240,255,0)");
  g.fillStyle = gr; g.fillRect(cx - w, y + size * 1.02, w * 2, 3);
};
