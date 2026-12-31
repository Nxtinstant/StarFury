// Port of starfury/cockpit.py: the first-person cockpit view for Story mode: canopy frame, instrument dash, radar, subtitles and mission cards.
// Everything is drawn on the transparent 2D HUD canvas (logical size LW x LH) over the 3D scene.
import { LW, LH } from "../render.js";
import { drawText, measure, rgb, font, bar } from "./ui.js";
import * as C from "./config.js";
import { CAST } from "./story.js";

const DASH_Y = 560, MARGIN = 16;          // MARGIN: extra frame past each screen edge, so the sway never shows a gap

function seededRand(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const poly = (g, pts) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
const line = (g, pts, style, w) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.strokeStyle = style; g.lineWidth = w; g.stroke(); };
function fillGrad(g, pts, top, bot) {
  const ys = pts.map((p) => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys), gr = g.createLinearGradient(0, y0, 0, y1);
  gr.addColorStop(0, `rgb(${top})`); gr.addColorStop(1, `rgb(${bot})`); g.fillStyle = gr; poly(g, pts); g.fill();
}
/** Text with a soft glow (the PC game's glow=True). */
function glowText(g, text, x, y, size, col, anchor = "topleft", alpha = 1, blur = 14) {
  g.save(); g.shadowColor = rgb(col, 0.85 * Math.max(0, Math.min(1, alpha))); g.shadowBlur = blur; drawText(g, text, x, y, size, col, anchor, alpha); g.restore();
}
function gradText(g, text, x, y, size, top, bot, glow, alpha = 1) {
  g.save(); g.font = font(size, "display"); g.textAlign = "center"; g.textBaseline = "middle"; g.globalAlpha = Math.max(0, Math.min(1, alpha));
  const gr = g.createLinearGradient(0, y - size * 0.5, 0, y + size * 0.5); gr.addColorStop(0, rgb(top)); gr.addColorStop(1, rgb(bot));
  g.shadowColor = rgb(glow, 0.8); g.shadowBlur = 24; g.fillStyle = gr; g.fillText(text, x, y); g.shadowBlur = 0; g.fillText(text, x, y); g.restore();
}
/** Word-wrap to the width in pixels (the PC game wrapped by 52 characters and cut everything after 2 lines; here nothing is cut). */
function wrap(g, text, maxW, size) {
  const lines = []; let cur = "";
  for (const w of text.split(/\s+/)) { const t = cur ? cur + " " + w : w; if (cur && measure(g, t, size) > maxW) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur); return lines;
}

export class Cockpit {
  constructor() { this.W = 0; this._sway = 0; this.frame = null; this.scan = null; this.cracks = []; }
  /** (Re)build the static canopy for the current logical width. */
  build() {
    const W = this.W = LW, H = LH, m = MARGIN, ox = (W - 1280) / 2, cv = document.createElement("canvas"); cv.width = W + 2 * m; cv.height = H + 2 * m;
    const g = cv.getContext("2d"); g.translate(m, m); const mid = [46, 52, 68], dark = [14, 16, 24], cx = W / 2;
    const header = [[-m, -m], [W + m, -m], [W + m, 56], [cx + 240, 76], [cx - 240, 76], [-m, 56]];
    const left = [[-m, -m], [150, -m], [250, 330], [190, 560], [-m, H + m]], right = [[W + m, -m], [W - 150, -m], [W - 250, 330], [W - 190, 560], [W + m, H + m]];
    for (const p of [header, left, right]) fillGrad(g, p, mid, dark);
    const dash = [[-m, 650], [-m, H + m], [W + m, H + m], [W + m, 650], [W + m, 636]], curve = [];
    for (let i = 0; i <= 40; i++) curve.push([W - W * i / 40, DASH_Y + 62 * (1 - Math.sin(Math.PI * i / 40) ** 0.6) + 14]);
    curve.push([-m, curve[curve.length - 1][1]]); fillGrad(g, [...dash, ...curve], [58, 64, 82], [8, 9, 14]);
    line(g, [[-m, 56], [cx - 240, 76], [cx + 240, 76], [W + m, 56]], "rgba(150,170,200,.78)", 2);
    line(g, [[150, 0], [250, 330], [190, 560]], "rgba(120,140,175,.67)", 3); line(g, [[W - 150, 0], [W - 250, 330], [W - 190, 560]], "rgba(120,140,175,.67)", 3);
    line(g, curve, "rgba(200,220,255,.75)", 2);
    const rnd = seededRand(3); g.fillStyle = "rgba(90,100,120,.86)";                       // rivets
    for (let i = 0; i < 60; i++) {
      const pick = rnd(), x = pick < 0.34 ? 20 + rnd() * 100 : pick < 0.67 ? W - 120 + rnd() * 100 : cx - 220 + rnd() * 440, y = rnd() < 0.4 ? 8 + rnd() * 40 : 100 + rnd() * 400;
      if (x < 150 || x > W - 150 || y < 50) { g.beginPath(); g.arc(Math.trunc(x), Math.trunc(y), 2, 0, 7); g.fill(); }
    }
    g.fillStyle = "rgba(200,230,255,.08)"; poly(g, [[cx - 380 + 0, 70], [cx - 220, 70], [cx - 340, 420], [cx - 390, 420]]); g.fill();       // glass reflections
    g.fillStyle = "rgba(200,230,255,.05)"; poly(g, [[cx - 170, 70], [cx - 120, 70], [cx - 240, 420], [cx - 270, 420]]); g.fill();
    this.frame = cv; void ox;
    const rng = seededRand(7); this.cracks = [];
    for (let k = 0; k < 3; k++) { let x = cx - 340 + rng() * 680, y = 120 + rng() * 300; const pts = [[x, y]]; for (let j = 0; j < 7; j++) { x += (rng() * 2 - 1) * 60; y += (rng() * 2 - 1) * 45; pts.push([x, y]); } this.cracks.push(pts); }
    const sc = document.createElement("canvas"); sc.width = 1; sc.height = 3; const sg = sc.getContext("2d"); sg.fillStyle = "rgba(0,0,0,.055)"; sg.fillRect(0, 0, 1, 1); this.scan = sc;
  }

  drawFrame(g, game) {
    if (this.W !== LW) this.build(); const p = game.player;
    this._sway += (Math.max(-1, Math.min(1, p.vx / 26)) * -7 - this._sway) * 0.12;
    g.drawImage(this.frame, Math.round(this._sway) - MARGIN, -MARGIN);
    if (p.hp < 35) { const a = Math.max(0, Math.min(1, 1 - Math.max(0, p.hp) / 35)); for (const pts of this.cracks) line(g, pts, `rgba(225,235,255,${a})`, 2); }
    g.save(); g.fillStyle = g.createPattern(this.scan, "repeat"); g.fillRect(0, 0, LW, LH); g.restore();
  }

  reticle(g, game) {
    const cx = LW / 2, cy = Math.trunc(LH * 0.42), col = "rgb(120,255,200)";
    g.save(); g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, 20, 0, 7); g.stroke(); g.lineWidth = 2; g.beginPath();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(cx + dx * 26, cy + dy * 26); g.lineTo(cx + dx * 38, cy + dy * 38); } g.stroke(); g.beginPath(); g.arc(cx, cy, 2, 0, 7); g.fill();
    const r = game.app.cam, t = game.aimTarget();
    if (t) {
      const z = r.project(t.x, t.y, t.z);
      if (z > 1) {
        const s = Math.max(18, Math.min(120, Math.trunc(r.f * t.radius * 1.6 / z))), l = r.px - s / 2, rr = r.px + s / 2, tp = r.py - s / 2, bt = r.py + s / 2;
        g.strokeStyle = "rgb(255,90,90)"; g.lineWidth = 2; g.beginPath();
        for (const [ax, ay, bx, by] of [[l, tp, 1, 1], [rr, tp, -1, 1], [l, bt, 1, -1], [rr, bt, -1, -1]]) { g.moveTo(ax, ay); g.lineTo(ax + bx * 10, ay); g.moveTo(ax, ay); g.lineTo(ax, ay + by * 10); } g.stroke();
      }
    }
    g.restore();
  }

  markers(g, game) {
    const r = game.app.cam;
    for (const a of game.allies) {
      const z = r.project(a.x, a.y + (a.kind === "wingman" ? 2.5 : 7), a.z), sx = r.px, sy = r.py;
      if (z <= 2 || !(sx >= 0 && sx <= LW && sy >= 0 && sy <= LH)) continue;
      g.fillStyle = rgb(a.color); poly(g, [[sx - 7, sy - 14], [sx + 7, sy - 14], [sx, sy - 3]]); g.fill();
      drawText(g, a.name, sx, sy - 34, 18, a.color, "midtop");
      if (a.vulnerable) bar(g, sx - 40, sy - 52, 80, 6, Math.max(0, a.hp) / a.maxHp, [90, 255, 150]);
    }
  }

  drawDash(g, game) {
    const d = game.story, p = game.player, t = game.t, ox = (LW - 1280) / 2, c = [230 + ox, 640], R = 58;
    g.save(); g.fillStyle = "rgb(4,22,20)"; g.beginPath(); g.arc(c[0], c[1], R, 0, 7); g.fill();                                   // radar (left)
    g.strokeStyle = "rgb(40,150,120)"; g.lineWidth = 2; g.stroke(); g.strokeStyle = "rgb(24,90,74)"; g.lineWidth = 1; g.beginPath(); g.arc(c[0], c[1], R / 2, 0, 7); g.moveTo(c[0] - R, c[1]); g.lineTo(c[0] + R, c[1]); g.moveTo(c[0], c[1] - R); g.lineTo(c[0], c[1] + R); g.stroke();
    const ang = t * 2.4; line(g, [c, [c[0] + Math.sin(ang) * R, c[1] - Math.cos(ang) * R]], "rgb(80,255,190)", 1);
    if (!d.radarOn || d.jam > 0) {
      g.fillStyle = "rgb(90,200,160)"; for (let i = 0; i < 28; i++) { const a = Math.random() * 6.28, rr = Math.random() * (R - 3); g.fillRect(Math.trunc(c[0] + Math.cos(a) * rr), Math.trunc(c[1] + Math.sin(a) * rr), 1, 1); }
      drawText(g, "NO SIGNAL", c[0], c[1], 16, [255, 120, 90], "center");
    } else {
      for (const e of game.enemies) if (e.alive && e.z > -2) {
        const x = c[0] + (e.x - p.x) / 34 * R, y = c[1] - e.z / 125 * R;
        if ((x - c[0]) ** 2 + (y - c[1]) ** 2 < R * R) { g.fillStyle = e.kind === "boss" ? "rgb(255,220,90)" : "rgb(255,80,80)"; g.beginPath(); g.arc(Math.trunc(x), Math.trunc(y), e.kind !== "boss" ? 3 : 5, 0, 7); g.fill(); }
      }
      for (const a of game.allies) { const x = c[0] + (a.x - p.x) / 34 * R, y = c[1] - a.z / 125 * R; if ((x - c[0]) ** 2 + (y - c[1]) ** 2 < R * R) { g.fillStyle = rgb(a.color); g.beginPath(); g.arc(Math.trunc(x), Math.trunc(y), 3, 0, 7); g.fill(); } }
      g.fillStyle = "rgb(120,235,255)"; poly(g, [[c[0], c[1] - 5], [c[0] + 4, c[1] + 4], [c[0] - 4, c[1] + 4]]); g.fill();
    }
    g.restore();
    const hp = p.hp / p.maxHp, col = p.hp > 50 ? C.GREEN : p.hp > 25 ? C.YELLOW : C.RED, x0 = 420 + ox;                           // hull, bombs, weapon (right)
    drawText(g, "HULL", x0, 612, 18, C.GREY); bar(g, x0, 634, 260, 16, hp, col);
    const bt = `BOMBS ${p.bombs}`; drawText(g, bt, x0, 662, 18, C.PINK); drawText(g, `WEAPON ${p.power}`, x0 + measure(g, bt, 18) + 28, 662, 18, C.YELLOW);
    drawText(g, `SCORE ${game.score.toLocaleString("en-US")}`, 710 + ox, 612, 22, C.CYAN);
    const thr = game.audio.thrust ?? 0.3; drawText(g, "THRUST", 710 + ox, 646, 16, C.GREY); bar(g, 710 + ox, 666, 180, 10, 0.35 + 0.65 * thr, [90, 170, 255]);
    const c2 = [1040 + ox, 640], roll = -p.vx * 0.0015;                                                                       // attitude indicator (right)
    g.save(); g.fillStyle = "rgb(10,20,40)"; g.beginPath(); g.arc(c2[0], c2[1], 54, 0, 7); g.fill();
    line(g, [[c2[0] - 48 * Math.cos(roll), c2[1] + 48 * Math.sin(roll)], [c2[0] + 48 * Math.cos(roll), c2[1] - 48 * Math.sin(roll)]], "rgb(110,190,255)", 2);
    g.strokeStyle = "rgb(110,190,255)"; g.lineWidth = 2; g.beginPath(); g.arc(c2[0], c2[1], 54, 0, 7); g.stroke(); line(g, [[c2[0] - 12, c2[1]], [c2[0] + 12, c2[1]]], "#fff", 2); g.restore();
  }

  hudTop(g, game) {
    const d = game.story;
    if (d.objective) { drawText(g, "OBJECTIVE", LW / 2, 84, 16, C.GREY, "midtop"); glowText(g, d.objective, LW / 2, 102, 26, C.YELLOW, "midtop"); }
    let y = 150;
    if (d.timer !== null) { const s = Math.trunc(d.timer); glowText(g, `HOLD  ${Math.trunc(s / 60)}:${String(s % 60).padStart(2, "0")}`, LW / 2, y, 34, C.CYAN, "midtop"); y += 40; }
    if (d.counter) { const [lab, have, tot] = d.counter; glowText(g, `${lab}  ${have}/${tot}`, LW / 2, y, 30, C.GREEN, "midtop"); }
    const boss = game.boss(); if (boss) game.bossBar(g, boss, LW / 2, 186, 460, 14);
  }

  subtitle(g, game) {
    const ln = game.story.cur; if (!ln) return;
    const [name, col] = CAST[ln.who] || [ln.who, C.WHITE], a = Math.max(0, Math.min(1, ln.t / 0.2, (ln.dur - ln.t) / 0.3)), bw = 860, textW = bw - 124 - 18;
    const lines = wrap(g, ln.text, textW, 26), extra = Math.max(0, lines.length - 2) * 28, bh = 118 + extra, x0 = (LW - bw) / 2, y0 = 430 - extra;
    g.save(); g.fillStyle = `rgba(4,6,14,${0.725 * a})`; g.strokeStyle = rgb(col, 0.63 * a); g.lineWidth = 2; g.beginPath(); g.roundRect(x0, y0, bw, bh, 10); g.fill(); g.stroke();
    const px = x0 + 10, py = y0 + 10, pw = 98;                                                                                  // portrait
    g.fillStyle = "rgb(12,18,30)"; g.beginPath(); g.roundRect(px, py, pw, pw, 6); g.fill();
    const pcx = px + pw / 2, pcy = py + pw / 2; g.fillStyle = rgb(col); g.beginPath(); g.arc(pcx, pcy - 6, 24, 0, 7); g.fill();
    g.fillStyle = "rgb(10,14,24)"; g.beginPath(); g.ellipse(pcx, pcy - 9, 17, 9, 0, 0, 7); g.fill();
    g.fillStyle = rgb(col); poly(g, [[px + 8, py + pw], [pcx - 28, pcy + 24], [pcx + 28, pcy + 24], [px + pw - 8, py + pw]]); g.fill();
    g.fillStyle = "#000"; for (let yy = py; yy < py + pw; yy += 4) g.fillRect(px, yy, pw, 1);
    g.strokeStyle = rgb(col); g.beginPath(); g.roundRect(px, py, pw, pw, 6); g.stroke(); g.restore();
    drawText(g, name.toUpperCase(), x0 + 124, y0 + 12, 22, col, "topleft", a);
    lines.forEach((l, i) => drawText(g, l, x0 + 124, y0 + 42 + i * 28, 26, [245, 245, 255], "topleft", a));
  }

  titleCard(g, game) {
    const d = game.story, t = d.titleT; if (t <= 0) return;
    const a = Math.min(1, t / 0.6, (4.2 - t) / 0.5), h = 90 * Math.min(1, (4.2 - t) / 0.4, t / 0.4);
    g.fillStyle = "#000"; g.fillRect(0, 0, LW, h); g.fillRect(0, LH - h, LW, h);
    drawText(g, `MISSION ${d.number}`, LW / 2, 250, 34, C.GREY, "center", a); gradText(g, d.mission.name, LW / 2, 320, 96, [255, 245, 215], [255, 160, 40], [230, 120, 20], a);
    drawText(g, d.mission.place.toUpperCase(), LW / 2, 390, 30, C.CYAN, "center", a);
  }

  passed(g, game) {
    const a = Math.min(1, game.passT / 0.5); gradText(g, "MISSION PASSED", LW / 2, 250, 120, [255, 245, 200], [255, 190, 60], [230, 150, 20], a);
    glowText(g, `+${Math.trunc(game.score).toLocaleString("en-US")}`, LW / 2, 340, 54, C.YELLOW, "center", a);
  }
}
