// The application: loads the art, sound, fonts and data, owns the renderer and camera, and runs the scene loop.
import { Renderer, LW, LH } from "../render.js";
import { Camera } from "./camera.js";
import { Audio } from "./audio.js";
import { Input } from "./input.js";
import * as C from "./config.js";
import { setData } from "./entities.js";
import { makeLoadout } from "./shop.js";
import { loadFonts, drawText } from "./ui.js";
import { GameScene } from "./game.js";
import { applyLanguage } from "./i18n.js";
import { applyAccess } from "./access.js";
import { Save, MainMenu, LevelEnd, pauseMenu } from "./menu.js";
import { cloud } from "./cloud.js";
import { overlays, LoginScene } from "./cloudui.js";
import { eventsProgress } from "./events.js";

export class App {
  constructor(canvas) {
    this.canvas = canvas; this.rd = new Renderer(canvas); this.cam = new Camera(this.rd); this.audio = new Audio(); this.input = new Input();
    this.settings = { shake: true, reduce_flash: false, show_fps: false }; this.post = { kick: 0, danger: 0 }; this.fps = 60; this.best = 0;
    this.hudCanvas = document.createElement("canvas"); this.hudCanvas.width = LW; this.hudCanvas.height = LH; this.hud = this.hudCanvas.getContext("2d");
    this.rd.onLogicalResize = (w) => { this.hudCanvas.width = w; };
    this.pointer = { x: -1, y: -1, clicked: false }; this.save = new Save(window.pilot?.id); this.scene = null; this.last = 0; this.ft = 1 / 60; this.adaptT = 0; this.calm = 0; this.pending = {}; this.fpsAcc = 0; this.fpsN = 0; this.pointerEvents();
  }
  async load(progress = () => {}) {
    const [data] = await Promise.all([fetch("game/data.json").then((r) => r.json()), loadFonts(), this.rd.loadArt("assets/art/", progress), this.rd.loadMeshes()]);
    const phone = matchMedia("(pointer: coarse)").matches; this.rd.msaa = phone ? false : this.rd.msaa; this.rd.scale = phone ? 1 : Math.min(1.5, this.rd.maxScale || 1); this.rd._targets(); this.data = data; setData(data); this.loadout = makeLoadout(data); this.cam.buildFg(); await this.cam.need("earth"); this.cam.goto("earth", true);
  }
  syncBackground(wave, instant = false) {
    const key = C.STAGES[C.stageForWave(wave)][1], next = C.STAGES[C.stageForWave(wave + 2)][1];
    for (const k of [key, next]) if (!this.cam.bds[k] && !this.pending[k]) this.pending[k] = this.cam.need(k).then(() => { delete this.pending[k]; });
    if (this.cam.bds[key]) this.cam.goto(key, instant);
  }
  applySettings() {
    const s = this.save.d.settings; Object.assign(this.settings, { shake: s.shake, reduce_flash: s.reduce_flash, show_fps: s.show_fps });
    this.autoQuality = s.quality === "Auto"; if (!this.autoQuality) this.cam.setQuality(s.quality);
    applyLanguage(this); applyAccess(this);
  }
  /** Called once the sign-in screen is done: load this pilot's saved progress. */
  profile() { this.save = new Save(window.pilot?.id); this.audio.master = this.save.d.volume ?? 0.8; this.loadout = makeLoadout(this.data, this.save.d.owned, this.save.d.equipped); this.best = this.save.d.best; this.applySettings(); }
  /** The save was replaced by the account's progress: pick up its ship, best score and settings. */
  refreshProfile() { const d = this.save.d; this.audio.master = d.volume ?? 0.8; this.loadout = makeLoadout(this.data, d.owned, d.equipped); this.best = d.best; this.applySettings(); if (this.scene instanceof MainMenu) this.menu(); }
  menu() { this.pointer.clicked = false; this.input.pressed.length = 0; this.scene = cloud.user ? new MainMenu(this) : new LoginScene(this); }
  start() { this.loadout = makeLoadout(this.data, this.save.d.owned, this.save.d.equipped); this.scene = new GameScene(this, "endless"); }
  startLevel(n) { this.loadout = makeLoadout(this.data, this.save.d.owned, this.save.d.equipped); this.scene = new GameScene(this, "levels", n); }
  levelEnd(s, won) { if (this.scene !== s) return; this.scene = new LevelEnd(this, s.level, won, s.score); }
  /** Pay out credits and remember the best score when a run ends. */
  finishRun(s) {
    if (s.paid) return; s.paid = true; const sv = this.save; sv.d.best = Math.max(sv.d.best, s.score); this.best = sv.d.best;
    s.earned = sv.earn(s.score, this.loadout.salvage); sv.save();
    const coop = s.constructor.name.startsWith("Coop"), mode = coop ? "coop" : s.mode;
    if (mode === "endless") cloud.submit("endless", s.score); else if (mode === "levels") cloud.submit("levels", sv.d.cleared);
    eventsProgress(this, mode, s.score); cloud.done = mode || "";
  }
  pointerEvents() {
    const rd = this.rd, p = this.pointer;
    addEventListener("pointermove", (e) => { [p.x, p.y] = rd.toLogical(e.clientX, e.clientY); p.moved = true; });
    addEventListener("pointerdown", (e) => { [p.x, p.y] = rd.toLogical(e.clientX, e.clientY); p.clicked = true; });
  }
  /** The phone's on-screen controls and pause button belong to the flight only (not menus, not while paused or after the run ends). */
  chrome(s) {
    const sub = !!s && !(s instanceof GameScene) && !(s instanceof MainMenu); if (sub !== this._sub) { this._sub = sub; document.body.classList.toggle("sub", sub); }
    const on = !!(s instanceof GameScene && !s.paused && !s.over && s.deadT == null); if (on === this._chrome) return; this._chrome = on; document.body.classList.toggle("playing", on);
    if (!on) { const t = this.input.touch; t.x = t.y = 0; t.fire = false; document.getElementById("fire")?.classList.remove("on"); const k = document.getElementById("knob"); if (k) k.style.transform = ""; }
  }
  /** One frame: update the game, draw the scene, lay the HUD on top, then glow + grade + scale to the window. */
  frame(now) {
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000); this.last = now;
    this.fpsAcc += dt; this.fpsN++; if (this.fpsAcc > 0.5) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; }
    if (this.autoQuality !== false) this.adapt(dt); const s = this.scene, rd = this.rd; this.chrome(s);
    if (s) {
      s.update(dt); rd.begin(); s.draw(this.hud); this.cam.render(); s.drawHud(this.hud);
      if (s.paused && s.drawHud && s instanceof GameScene) pauseMenu(this, this.hud, s);
      if (s.over) { if (s.mode === "levels") this.levelEnd(s, false); else this.gameOver(s); }
      if (s instanceof GameScene) this.audio.tick(); else { this.audio.tick(); } this.postFx(dt, s);
    } else { rd.begin(); rd.present(); return; }
    overlays(this, this.hud, dt); rd.hud(this.hudCanvas); rd.present();
  }
  /** Keep the game smooth: if frames take too long the picture gets a little less sharp, and sharper again when there is room. */
  adapt(dt) {
    const rd = this.rd; this.ft = this.ft * 0.94 + dt * 0.06; this.adaptT += dt; if (this.adaptT < 1.2) return; this.adaptT = 0;
    const fps = 1 / this.ft, lo = 0.75, hi = rd.maxScale || 1;
    if (fps < 47 && rd.scale > lo) { rd.setScale(Math.max(lo, +(rd.scale - 0.25).toFixed(2))); this.calm = 0; }
    else if (fps < 38 && rd.scale <= lo && this.cam.quality !== "Low") { { this.cam.setQuality(this.cam.quality === "High" ? "Medium" : "Low"); rd.setMsaa(false); } this.calm = 0; }
    else if (fps > 57) { if (++this.calm > 5 && rd.scale < Math.min(hi, 2)) { rd.setScale(Math.min(hi, +(rd.scale + 0.25).toFixed(2))); this.calm = 0; } } else this.calm = 0;
  }
  postFx(dt, s) {
    const rd = this.rd, ing = this.audio.mode === "game", k = ing ? Math.min(1, this.post.kick || 0) : 0, thr = ing && this.audio.engine > 0.5 ? this.audio.thrust : 0;
    rd.aber += ((0.0006 + k * 0.006) - rd.aber) * 0.3; rd.warp += (Math.max(thr * 0.012, this.cam.warpNow * 0.045) - rd.warp) * 0.08;
    rd.danger += ((ing ? this.post.danger : 0) - rd.danger) * 0.12; rd.clock = (performance.now() / 1000) % 1000;
  }
  gameOver(s) {
    const g = this.hud; this.finishRun(s);
    g.fillStyle = "rgba(0,0,10,.55)"; g.fillRect(0, 0, LW, LH);
    drawText(g, "GAME OVER", LW / 2, 220, 120, C.RED, "center"); drawText(g, `SCORE ${s.score.toLocaleString("en-US")}`, LW / 2, 330, 56, C.CYAN, "center");
    drawText(g, `WAVE ${s.waves.wave}   +${s.earned || 0} CREDITS`, LW / 2, 394, 32, C.PURPLE, "center"); drawText(g, "ENTER: PLAY AGAIN    ESC: MENU", LW / 2, 470, 28, C.WHITE, "center");
    if (this.input.pressed.includes("Enter") || this.input.pressed.includes("Space") || this.input.tapped) { this.input.pressed.length = 0; this.input.tapped = false; this.start(); } else if (this.input.pressed.includes("Escape")) { this.input.pressed.length = 0; this.menu(); }
  }
}
