// Port of starfury/tutorial.py: the training flight (a real game with no waves, an indestructible ship and six lessons)
// and the offer shown to new pilots.
import * as C from "./config.js";
import { GameScene } from "./game.js";
import { NullWaves } from "./story.js";
import { Drone, Pickup } from "./entities.js";
import { drawText, bar, measure, rgb } from "./ui.js";
import { tr } from "./i18n.js";
import { LW, LH } from "../render.js";
import { Stage } from "./menu.js";

export const LESSONS = [
  ["MOVE", "Fly your ship with W A S D or the arrow keys."],
  ["FIRE YOUR BLASTER", "Hold SPACE to fire. Keep the button down for a steady stream."],
  ["DESTROY THE TARGETS", "Shoot the three drones flying towards you."],
  ["COLLECT CRYSTALS", "Fly into the glowing crystals. Yellow upgrades your weapon, green repairs your hull, pink gives a bomb."],
  ["USE A BOMB", "Press B to set off a bomb. It destroys everything on the screen."],
  ["READY FOR TAKE-OFF", "You know everything you need. Good luck, pilot!"],
];

/** Split text into lines no wider than maxW (measured in the current language, so Hindi and German wrap correctly). */
export function wrap(g, text, size, maxW) {
  const lines = []; let cur = "";
  for (const w of tr(text).split(" ")) { const t = cur ? cur + " " + w : w; if (cur && measure(g, t, size) > maxW) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur); return lines;
}
const panel = (g, x, y, w, h, edge, fill, lw = 2, r = 14) => { g.save(); g.fillStyle = fill; g.strokeStyle = rgb(edge); g.lineWidth = lw; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); g.stroke(); g.restore(); };

/** A real game with no waves. The ship cannot be destroyed, and each lesson finishes when you have done what it asks. */
export class TutorialScene extends GameScene {
  constructor(app) {
    super(app, "endless", 1);
    this.waves = new NullWaves(1); this.tutorial = true;
    this.step = 0; this.stepT = 0; this.moved = 0; this.fired = 0; this.got = 0; this.kills0 = 0; this.bombs0 = 0; this.lastPos = [this.player.x, this.player.y]; this.prog = 0; this.okT = 0; this.finished = false;
    this.skipRect = null; this._enter();
  }
  // ---- lessons
  _enter() {
    this.stepT = 0; this.okT = 0; this.prog = 0; const p = this.player;
    for (const e of this.enemies) e.alive = false;
    this.enemies = []; this.pickups = [];
    if (this.step === 2) { this.kills0 = this.kills; this._targets(3); }
    else if (this.step === 3) { this.got = 0; this._crystals(); }
    else if (this.step === 4) { p.bombs = Math.max(p.bombs, 3); this.bombs0 = p.bombs; this._targets(6, 1.7); }
  }
  _targets(n, spread = 3.4) { for (let i = 0; i < n; i++) this.enemies.push(new Drone((i - (n - 1) / 2) * spread, (i % 2 ? -1 : 1) * 1.2, C.SPAWN_Z * 0.55 + i * 6, this, 0.5)); }
  _crystals() { for (const [x, kind] of [[-4.5, "power"], [0.0, "health"], [4.5, "bomb"]]) this.pickups.push(new Pickup(x, 0.0, 55.0, kind)); }
  hurtPlayer(dmg, at) { const p = this.player; p.hp = p.maxHp; const r = super.hurtPlayer(Math.min(dmg, p.maxHp * 0.4), at); p.hp = p.maxHp; return r; }   // the flash and sparks still show, the hull never drops
  collect(pk) { super.collect(pk); this.got++; }
  _next() {
    this.step++; if (this.step >= LESSONS.length) return this.finish();
    this.audio.play("powerup", 0.6); this._enter();
  }
  finish() {
    if (this.finished) return; this.finished = true; const sv = this.app.save; sv.d.settings.tutorial_done = true; sv.save(); this.audio.stopMusic(); this.app.menu();
  }
  _progress(dt) {
    const p = this.player;
    if (this.step === 0) { this.moved += Math.abs(p.x - this.lastPos[0]) + Math.abs(p.y - this.lastPos[1]); this.prog = this.moved / 14.0; }
    else if (this.step === 1) { if (this.app.input.firing()) this.fired += dt; this.prog = this.fired / 1.5; }
    else if (this.step === 2) { this.prog = (this.kills - this.kills0) / 3.0; if (!this.enemies.some((e) => e.alive) && this.prog < 1) this._targets(3 - (this.kills - this.kills0)); }
    else if (this.step === 3) { this.prog = this.got / 2.0; if (!this.pickups.length && this.prog < 1) this._crystals(); }
    else if (this.step === 4) this.prog = p.bombs < this.bombs0 ? 1.0 : 0.0;
    else this.prog = 1.0;
    this.lastPos = [p.x, p.y];
  }
  update(dt) {
    const p = this.player, pr = this.app.input.pressed;
    if (pr && !this.paused) { const i = pr.indexOf("Enter"); if (i >= 0) { pr.splice(i, 1); if (this.step < LESSONS.length - 1) this._next(); else this.finish(); if (this.finished) return; } }
    p.hp = p.maxHp;                                                   // nothing can hurt you in training
    super.update(dt); p.hp = p.maxHp; if (this.paused || this.finished) return;
    dt = Math.min(dt, 0.05); this.stepT += dt;
    if (this.step < LESSONS.length - 1) {
      if (this.okT > 0) { this.okT += dt; if (this.okT > 1.0) this._next(); }
      else { this._progress(dt); if (this.prog >= 1.0 && this.stepT > 0.4) { this.okT = 0.001; this.audio.play("pickup", 0.7); } }
    }
  }
  drawHud(g) {
    super.drawHud(g); const [title, text] = LESSONS[Math.min(this.step, LESSONS.length - 1)], x = LW / 2 - 420, y = 118, w = 840, h = 152, last = this.step >= LESSONS.length - 1;
    panel(g, x, y, w, h, C.CYAN, "rgba(6,10,28,.88)");
    drawText(g, "TRAINING FLIGHT", x + 22, y + 12, 16, C.GREY); drawText(g, `STEP ${this.step + 1} / ${LESSONS.length}`, x + w - 22, y + 12, 16, C.CYAN, "topright");
    const done = this.okT > 0 || last; drawText(g, title, x + 22, y + 32, 40, done ? C.GREEN : C.WHITE);
    let ty = y + 82; for (const ln of wrap(g, text, 22, w - 44).slice(0, 2)) { drawText(g, ln, x + 22, ty, 22, [205, 212, 240]); ty += 27; }
    if (!last) { bar(g, x + 22, y + h - 22, w - 44, 8, Math.max(this.prog, this.okT > 0 ? 1 : 0), done ? C.GREEN : C.CYAN); drawText(g, "ENTER  skip this step", x + w - 22, y + h - 44, 16, C.GREY, "topright"); }
    else drawText(g, "ENTER  finish training", x + w - 22, y + h - 36, 20, C.YELLOW, "topright");
    drawText(g, "Your ship cannot be destroyed in training.", LW / 2, LH - 120, 18, C.GREY, "center");
    // tap/click the hint to skip (phones have no Enter key); the hint area is the right part of the panel's bottom row
    const p = this.app.pointer, r = (this.skipRect = [x + w - 330, y + h - 52, 330, 52]);
    if (p && p.clicked && !this.paused && p.x >= r[0] && p.x <= r[0] + r[2] && p.y >= r[1] && p.y <= r[1] + r[3]) { p.clicked = false; if (last) this.finish(); else this._next(); }
  }
}

/** Shown once to a new pilot when they press PLAY. `next` is called when they skip (default: back to the main menu). */
export class TutorialOffer {
  constructor(app, next = null) { this.app = app; this.st = new Stage(app); this.sel = 0; this.next = next; }
  _done() { const sv = this.app.save; sv.d.settings.tutorial_done = true; sv.save(); }
  choose(i) {
    this._done(); this.app.audio.play("select"); this.app.pointer.clicked = false;
    if (i === 0) { this.app.audio.stopMusic(); this.app.scene = new TutorialScene(this.app); } else if (this.next) this.next(); else this.app.menu();
  }
  rects() { return [[LW / 2 - 330, 440, 320, 70], [LW / 2 + 10, 440, 320, 70]]; }
  update(dt) {
    this.st.update(dt);
    for (const c of this.app.input.pressed.splice(0)) {
      if (["ArrowLeft", "ArrowRight", "KeyA", "KeyD", "ArrowUp", "ArrowDown"].includes(c)) { this.sel = 1 - this.sel; this.app.audio.play("move"); }
      else if (c === "Enter" || c === "Space") { this.choose(this.sel); return; } else if (c === "Escape") { this.choose(1); return; }
    }
  }
  draw() { this.st.draw(-8.5, 0.6); }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); g.fillStyle = "rgba(0,0,10,.67)"; g.fillRect(0, 0, LW, LH); const p = this.app.pointer;
    drawText(g, "NEW PILOT?", LW / 2, 150, 84, C.CYAN, "center");
    wrap(g, "Learn the controls in a short training flight. It takes about a minute.", 30, 820).forEach((ln, k) => drawText(g, ln, LW / 2, 290 + k * 38, 30, C.WHITE, "center"));
    const labels = ["START TRAINING", "SKIP"];
    this.rects().forEach(([x, y, w, h], i) => {
      const on = i === this.sel, over = p && p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h; if (over && p.moved) this.sel = i;
      panel(g, x, y, w, h, on ? C.GREEN : [90, 100, 150], "rgba(8,14,34,.9)", on ? 3 : 2);
      drawText(g, labels[i], x + w / 2, y + h / 2, 30, on ? C.WHITE : [170, 180, 220], "center", 1, "ui");
      if (over && p.clicked) this.choose(i);
    });
    p.clicked = false; p.moved = false;
  }
}
