// Story mode screens (port of StoryMenuScene / MissionEndScene in starfury/scenes.py): mission list, mission briefing, mission result.
// Exports app-level helpers too, so the main menu only needs `new StorySelect(app)` (see startMission / openStory).
import { LW, LH } from "../render.js";
import { drawText, rgb, panel, heading } from "./ui.js";
import * as C from "./config.js";
import { R } from "./registry.js";
import { makeLoadout } from "./shop.js";
import { GameScene } from "./game.js";
import { Stage, btn, MainMenu } from "./menu.js";
import { cloud } from "./cloud.js";
import { MISSIONS, STORY_MISSIONS, UNLOCK_AFTER, missionOpen } from "./story.js";

/** Start story mission n (1..22). */
export function startMission(app, n) {
  app.loadout = makeLoadout(app.data, app.save.d.owned, app.save.d.equipped); app.save.d.story ??= 0; app.save.d.story_best ??= {};
  app.scene = new GameScene(app, "story", n);
}
/** Open the mission list (what the main menu's STORY item does). */
export function openStory(app) { app.scene = new StorySelect(app); }
export const storyProgress = (app) => app.save.d.story || 0;

const bgOf = (n) => 1 + MISSIONS[n - 1].bg * C.WAVES_PER_STAGE;

/** Pick a story mission. Each opens after the one before it is done. */
export class StorySelect {
  constructor(app, sel = null) {
    this.app = app; this.st = new Stage(app); app.save.d.story ??= 0; app.save.d.story_best ??= {}; app.audio.stopMusic();
    this.sel = sel ?? Math.min(STORY_MISSIONS, app.save.d.story + 1); this.bgSel = 0; this.syncBg(true);
    this.onWheel = (e) => { if (app.scene !== this) { removeEventListener("wheel", this.onWheel); return; } this.sel = Math.max(1, Math.min(STORY_MISSIONS, this.sel + (e.deltaY > 0 ? 1 : -1))); };
    addEventListener("wheel", this.onWheel, { passive: true });
  }
  syncBg(instant = false) { if (this.bgSel !== this.sel) { this.bgSel = this.sel; this.app.syncBackground(bgOf(this.sel), instant); } }
  isOpen(i) { return missionOpen(this.app.save, i) && !cloud.storyClosed(i); }
  get first() { return Math.max(1, Math.min(this.sel - 3, STORY_MISSIONS - 6)); }
  update(dt) {
    this.st.update(dt); const a = this.app; this.syncBg();
    for (const c of a.input.pressed.splice(0)) {
      if (c === "Escape") this.back();
      else if (c === "ArrowUp" || c === "KeyW") { this.sel = Math.max(1, this.sel - 1); a.audio.play("move", 0.5); }
      else if (c === "ArrowDown" || c === "KeyS") { this.sel = Math.min(STORY_MISSIONS, this.sel + 1); a.audio.play("move", 0.5); }
      else if (c === "Enter" || c === "Space") this.launch(this.sel);
    }
  }
  back() { removeEventListener("wheel", this.onWheel); this.app.scene = new MainMenu(this.app); }
  launch(n) { if (this.isOpen(n)) { this.app.audio.play("select"); removeEventListener("wheel", this.onWheel); this.app.scene = new Briefing(this.app, n); } else this.app.audio.play("hit", 0.4); }
  draw() { this.st.draw(0, 14); }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); g.fillStyle = "rgba(0,0,12,.55)"; g.fillRect(0, 0, LW, LH);
    const a = this.app, p = a.pointer, sv = a.save.d, first = this.first, x0 = (LW - 980) / 2;
    heading(g, "STORY MODE", LW / 2, 8, 64);
    for (let i = first; i <= Math.min(STORY_MISSIONS, first + 7); i++) {
      const m = MISSIONS[i - 1], y = 120 + (i - first) * 62, open = this.isOpen(i), sel = i === this.sel, col = sel ? C.YELLOW : open ? C.WHITE : [110, 110, 140], done = i <= sv.story;
      const over = p.x >= x0 && p.x <= x0 + 980 && p.y >= y - 4 && p.y <= y + 50;
      if (over && p.moved && this.sel !== i) { this.sel = i; a.audio.play("move", 0.4); }
      if (sel) panel(g, x0, y - 4, 980, 54, 12, rgb(C.YELLOW, .9), 0.9); else panel(g, x0, y - 4, 980, 54, 12, "rgba(120,150,240,.2)", 0.5);
      drawText(g, String(i).padStart(2, "0"), x0 + 30, y + 6, 34, col); drawText(g, open ? m.name : "LOCKED", x0 + 100, y + 6, 34, col); drawText(g, open ? m.place : "", x0 + 570, y + 12, 24, C.GREY);
      if (done) drawText(g, `PASSED  ${(sv.story_best[String(i)] || 0).toLocaleString("en-US")}`, x0 + 950, y + 12, 22, C.GREEN, "topright");
      if (over && p.clicked) { this.sel = i; this.launch(i); }
    }
    if (this.isOpen(this.sel)) drawText(g, MISSIONS[this.sel - 1].brief, LW / 2, 618, 26, C.GREY, "midtop");
    drawText(g, `${sv.story} / ${STORY_MISSIONS} missions passed`, LW / 2, 100 - 2, 20, C.GREY, "midtop", 1, "small");
    drawText(g, "UP/DOWN choose   ENTER play   ESC back", LW / 2, 676, 22, C.GREY, "midtop");
    if (btn(g, p, "BACK", 40, LH - 72, 160, 48)) this.back();
    if (btn(g, p, "PLAY", LW - 200, LH - 72, 160, 48, this.isOpen(this.sel))) this.launch(this.sel);
    p.clicked = false; p.moved = false;
  }
}

/** Mission briefing: what the mission is about, your best score, then launch. */
export class Briefing {
  constructor(app, n) { this.app = app; this.n = n; this.st = new Stage(app); this.sel = 0; app.syncBackground(bgOf(n)); }
  update(dt) {
    this.st.update(dt);
    for (const c of this.app.input.pressed.splice(0)) { if (c === "Escape") this.back(); else if (c === "Enter" || c === "Space") this.go(); }
  }
  back() { this.app.scene = new StorySelect(this.app, this.n); }
  go() { this.app.audio.play("select"); startMission(this.app, this.n); }
  draw() { this.st.draw(0, 14); }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); g.fillStyle = "rgba(0,0,12,.55)"; g.fillRect(0, 0, LW, LH); const a = this.app, p = a.pointer, m = MISSIONS[this.n - 1], best = a.save.d.story_best?.[String(this.n)] || 0;
    panel(g, LW / 2 - 520, 90, 1040, 560, 26); drawText(g, `MISSION ${this.n}`, LW / 2, 150, 34, C.GREY, "center"); drawText(g, m.name, LW / 2, 210, 96, C.YELLOW, "center"); drawText(g, m.place.toUpperCase(), LW / 2, 290, 30, C.CYAN, "center");
    drawText(g, m.brief, LW / 2, 370, 28, C.WHITE, "center", 1, "ui"); if (best) drawText(g, `BEST ${best.toLocaleString("en-US")}`, LW / 2, 420, 26, C.PINK, "center");
    if (btn(g, p, "LAUNCH", LW / 2 - 160, 480, 320, 58, true, true)) this.go(); if (btn(g, p, "BACK", LW / 2 - 160, 556, 320, 58)) this.back(); p.clicked = false;
  }
}

/** Result screen after a mission (won or failed). */
export class MissionEnd {
  constructor(app, number, won, score, why) {
    this.app = app; this.st = new Stage(app); this.number = number; this.won = won; this.score = score; this.why = why; this.sel = 0; app.audio.stopMusic();
    this.earned = app.save.earn(score, app.loadout.salvage); if (won) app.audio.play("victory");
    this.items = []; if (won && number < STORY_MISSIONS) this.items.push(["NEXT MISSION", () => startMission(app, number + 1)]);
    this.items.push([won ? "REPLAY" : "RETRY", () => startMission(app, number)], ["MISSION LIST", () => { app.scene = new StorySelect(app, number); }], ["MAIN MENU", () => app.menu()]);
  }
  update(dt) { this.st.update(dt); for (const c of this.app.input.pressed.splice(0)) { if (c === "ArrowUp" || c === "KeyW") this.sel = (this.sel + this.items.length - 1) % this.items.length; else if (c === "ArrowDown" || c === "KeyS") this.sel = (this.sel + 1) % this.items.length; else if (c === "Enter" || c === "Space") this.items[this.sel][1](); } }
  draw() { this.st.draw(0, 14); }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); g.fillStyle = "rgba(0,0,12,.5)"; g.fillRect(0, 0, LW, LH); const p = this.app.pointer, cx = LW / 2;
    if (this.won) drawText(g, "MISSION PASSED", cx, 100, 100, C.YELLOW, "center"); else { drawText(g, "MISSION FAILED", cx, 100, 100, C.RED, "center"); drawText(g, this.why, cx, 330, 30, C.WHITE, "center"); }
    drawText(g, `Mission ${this.number}: ${MISSIONS[this.number - 1].name}`, cx, 196, 40, C.WHITE, "center"); drawText(g, `Score ${this.score.toLocaleString("en-US")}`, cx, 246, 32, C.CYAN, "center");
    const note = this.won && this.number === STORY_MISSIONS ? "THE STORY IS DONE." : this.won && this.number === UNLOCK_AFTER ? "ENDLESS AND CO-OP ARE NOW OPEN." : null;
    if (note) drawText(g, note, cx, 300, 34, C.GREEN, "center"); drawText(g, `+${this.earned} credits`, cx, note ? 345 : 292, 26, C.YELLOW, "center");
    const y0 = this.won ? 400 : 380; this.items.forEach(([t, f], i) => { if (btn(g, p, t, cx - 200, y0 + i * 62, 400, 52, true, i === this.sel)) f(); }); p.clicked = false;
  }
}
R.MissionEnd = MissionEnd;
