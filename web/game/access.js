// Port of starfury/access.py (colour-blind correction, high contrast) plus the accessibility settings of the PC game
// (text size, game speed, screen shake, reduce flashes). The picture filter is an SVG feColorMatrix on the game canvas.
import { LW, LH } from "../render.js";
import { drawText, look } from "./ui.js";
import { btn, Stage, Settings } from "./menu.js";
import * as C from "./config.js";

export const COLORBLIND_MODES = ["OFF", "PROTANOPIA", "DEUTERANOPIA", "TRITANOPIA"];
export const GAME_SPEEDS = { "100%": 1.0, "85%": 0.85, "70%": 0.7, "50%": 0.5 };
export const TEXT_SIZES = { SMALL: 0.88, NORMAL: 1.0, LARGE: 1.15, HUGE: 1.3 };
export const ACCESS_DEFAULTS = { colorblind: "OFF", contrast: false, game_speed: "100%", text_size: "NORMAL" };

// how a person with each kind of colour blindness sees (linear approximation) ...
const SIM = {
  PROTANOPIA: [[.152286, 1.052583, -.204868], [.114503, .786281, .099216], [-.003882, -.048116, 1.051998]],
  DEUTERANOPIA: [[.367322, .860646, -.227968], [.280085, .672501, .047413], [-.011820, .042940, .968881]],
  TRITANOPIA: [[1.255528, -.076749, -.178779], [-.078411, .930809, .147602], [.004733, .691367, .303900]],
};
// ... and where the colours they miss are moved to, so red/green (or blue/yellow) differences show up as light/dark and blue/yellow
const SHIFT = {
  PROTANOPIA: [[0, 0, 0], [.7, 1, 0], [.7, 0, 1]],
  DEUTERANOPIA: [[0, 0, 0], [.7, 1, 0], [.7, 0, 1]],
  TRITANOPIA: [[1, 0, .7], [0, 1, .7], [0, 0, 0]],
};
const EYE = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/** A 3x3 colour matrix (identity when the filter is off): I + SHIFT * (I - SIM). */
export function matrix(mode) {
  const s = SIM[mode], h = SHIFT[mode]; if (!s) return EYE.map((r) => r.slice());
  return EYE.map((row, i) => row.map((e, j) => e + h[i].reduce((a, hv, k) => a + hv * (EYE[k][j] - s[k][j]), 0)));
}
/** Apply the matrix to one [r, g, b] colour (0..255), clamped. */
export const recolor = (mode, c) => { const m = matrix(mode); return m.map((r) => Math.max(0, Math.min(255, Math.round(r[0] * c[0] + r[1] * c[1] + r[2] * c[2])))); };

/** Make sure the settings object has every accessibility field (older saves do not). */
export function ensureAccess(settings) { for (const [k, v] of Object.entries(ACCESS_DEFAULTS)) settings[k] ??= v; return settings; }

/** The CSS filter string for the canvas (empty when nothing is on). The SVG filter itself is created by applyAccess. */
export function filterCss(mode, contrast) { return [mode !== "OFF" && SIM[mode] ? "url(#sf-colorblind)" : "", contrast ? "contrast(1.18)" : ""].filter(Boolean).join(" "); }

function svgFilter(mode) {
  let svg = document.getElementById("sf-cb-svg");
  if (!svg) { svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); svg.id = "sf-cb-svg"; svg.setAttribute("width", "0"); svg.setAttribute("height", "0"); svg.style.cssText = "position:absolute;width:0;height:0";
    svg.innerHTML = '<filter id="sf-colorblind" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%"><feColorMatrix id="sf-cm" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0"/></filter>'; document.body.appendChild(svg); }
  const m = matrix(mode); svg.querySelector("#sf-cm").setAttribute("values", m.map((r) => r.map((v) => v.toFixed(4)).join(" ") + " 0 0").concat(["0 0 0 1 0"]).join("  "));
}

/** Apply every accessibility setting: picture filter, high contrast, text size, game speed. Call from app.applySettings() and app.profile(). */
export function applyAccess(app) {
  const s = ensureAccess(app.save.d.settings); look.textScale = TEXT_SIZES[s.text_size] ?? 1; look.outline = !!s.contrast; app.gameSpeed = GAME_SPEEDS[s.game_speed] ?? 1;
  if (typeof document !== "undefined" && app.canvas) {
    if (SIM[s.colorblind]) svgFilter(s.colorblind); app.canvas.style.filter = filterCss(s.colorblind, s.contrast);
  }
}

const next = (list, v) => list[(list.indexOf(v) + 1) % list.length];

/** Settings sub-screen: ACCESSIBILITY. */
export class AccessScene {
  constructor(app) { this.app = app; this.st = new Stage(app); ensureAccess(app.save.d.settings); }
  update(dt) { this.st.update(dt); for (const c of this.app.input.pressed.splice(0)) if (c === "Escape") this.back(); }
  back() { this.app.scene = new Settings(this.app); }
  draw() { this.st.draw(-8.5, 0.6); }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); g.fillStyle = "rgba(0,0,12,.45)"; g.fillRect(0, 0, LW, LH);
    const a = this.app, p = a.pointer, s = a.save.d.settings; drawText(g, "ACCESSIBILITY", LW / 2, 76, 80, C.CYAN, "center");
    const tog = (k) => () => { s[k] = !s[k]; }, onoff = (v) => (v ? "ON" : "OFF");
    const rows = [["COLOUR-BLIND FILTER", s.colorblind, () => { s.colorblind = next(COLORBLIND_MODES, s.colorblind); }], ["HIGH CONTRAST", onoff(s.contrast), tog("contrast")],
      ["GAME SPEED", s.game_speed, () => { s.game_speed = next(Object.keys(GAME_SPEEDS), s.game_speed); }], ["TEXT SIZE", s.text_size, () => { s.text_size = next(Object.keys(TEXT_SIZES), s.text_size); }],
      ["SCREEN SHAKE", onoff(s.shake), tog("shake")], ["REDUCE FLASHES", onoff(s.reduce_flash), tog("reduce_flash")]];
    rows.forEach(([n, v, f], i) => { const y = 150 + i * 62; drawText(g, n, LW / 2 - 380, y + 10, 28, C.WHITE); if (btn(g, p, v, LW / 2 + 70, y, 260, 50)) { f(); a.applySettings?.(); applyAccess(a); a.save.save(); } });
    // colour swatches: the filter is applied to the whole picture, so these show its effect
    [C.RED, C.GREEN, C.YELLOW, C.CYAN, C.PINK, C.ORANGE].forEach((c, i) => { g.fillStyle = `rgb(${c})`; g.beginPath(); g.roundRect(LW / 2 - 330 + i * 56, 526, 44, 30, 6); g.fill(); });
    drawText(g, "Look at the colour swatches: they show how the filter changes the picture.", LW / 2 - 330, 570, 18, C.GREY, "topleft", 1, "small");
    if (btn(g, p, "BACK", LW / 2 - 100, LH - 80, 200, 52)) this.back(); p.clicked = false;
  }
}
