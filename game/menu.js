// Menus: title screen, ship shop, settings, how-to-play, pause. Progress (credits, owned items, best score, settings) is saved in this browser.
import { LW, LH } from "../render.js";
import { drawText, measure, rgb, panel, heading } from "./ui.js";
import * as C from "./config.js";
import { Player, paintColors } from "./entities.js";
import { makeLoadout } from "./shop.js";
import { GameScene } from "./game.js";
import { openStory } from "./storymenu.js";
import { LanguageScene } from "./language.js";
import { AccessScene } from "./access.js";
import { MultiplayerMenu } from "./multiplayer.js";
import { TutorialScene, TutorialOffer } from "./tutorial.js";
import { cloud, progress } from "./cloud.js";
import { LeaderboardScreen, accountChip } from "./cloudui.js";
import { AboutScene } from "./about.js";
import { EventsScreen } from "./events.js";

export class Save {
  constructor(id) {
    this.key = "sf_save_" + (id || "guest"); this.d = { credits: 0, owned: [], equipped: {}, best: 0, cleared: 0, levelBest: {}, settings: { shake: true, reduce_flash: false, show_fps: false, quality: "Auto", lang: "en", tutorial_done: false, colorblind: "OFF", contrast: false, game_speed: "100%", text_size: "NORMAL" } };
    try { const r = JSON.parse(localStorage.getItem(this.key) || "null"); if (r) Object.assign(this.d, r, { settings: { ...this.d.settings, ...(r.settings || {}) } }); } catch (_) {}
  }
  persist() { try { localStorage.setItem(this.key, JSON.stringify(this.d)); } catch (_) {} }
  save() { this.d.unsynced = true; this.persist(); progress.dirty(); }
  levelOpen(n) { return n >= 1 && n <= Math.min(C.LEVEL_COUNT, this.d.cleared + 1) || (n >= 1 && n <= C.LEVEL_COUNT && cloud.levelForced(n)); }
  completeLevel(n, score) { if (this.levelOpen(n)) this.d.cleared = Math.max(this.d.cleared, n); this.d.levelBest[n] = Math.max(this.d.levelBest[n] || 0, score); this.save(); }
  buy(it) { if (this.d.credits < it.price) return false; this.d.credits -= it.price; this.d.owned.push(it.id); this.save(); return true; }
  /** Credits for a finished run: 2, or 3 for a strong score (same rule as the PC game), plus the Salvage Rig bonus. */
  earn(score, mult = 1) { const R = cloud.rewards; if (score < R.min_score) return 0; const n = Math.max(0, Math.round((score >= R.good_score ? R.good : R.base) * mult * cloud.creditMult)); this.d.credits += n; this.save(); return n; }
}

/** Shared look: live space behind a slowly turning ship. */
export class Stage {
  constructor(app) { this.app = app; this.t = 0; this.ship = new Player(app.loadout); this.ship.alive = true; this.hits = []; }
  update(dt) {
    this.t += dt; const a = this.app, r = a.cam; this.ship.age += dt; this.ship.vx = Math.sin(this.t * 0.8) * 8; this.ship.rot[2] = -this.ship.vx * 0.045; this.ship.rot[0] = 0;
    a.audio.mode = "menu"; a.audio.engine = 0; this.p = a.pointer; this.dt = dt;
  }
  draw(x = 0, y = -0.4) {
    const r = this.app.cam, s = this.ship; s.x = x; s.y = y; s.z = 0;
    r.nearFade = 0; r.roll = 0; r.cam = [Math.sin(this.t * 0.3) * 1.2, 3 + Math.sin(this.t * 0.22) * 0.4, -16]; r.zoom = 1;
    r.updateFg(this.dt || 0.016, 18); r.begin(); s.draw(r); r.render();
  }
}

export const btn = (g, p, label, x, y, w, h, on = true, hot = false, fs = 30) => {
  const over = p && p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h, lit = (over || hot) && on;
  g.save();
  if (lit) {
    g.shadowColor = "rgba(0,240,255,.55)"; g.shadowBlur = 16; const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, "rgba(0,200,235,.42)"); gr.addColorStop(1, "rgba(0,110,170,.34)");
    g.fillStyle = gr; g.beginPath(); g.roundRect(x, y, w, h, 12); g.fill(); g.shadowBlur = 0; g.strokeStyle = rgb(C.CYAN); g.lineWidth = 2; g.stroke();
  } else { g.globalAlpha = on ? 1 : 0.5; panel(g, x, y, w, h, 12, on ? "rgba(120,150,240,.45)" : "rgba(90,100,150,.3)", 0.7); }
  g.restore();
  drawText(g, label, x + w / 2, y + h / 2, fs, on ? (lit ? C.WHITE : [200, 210, 240]) : C.GREY, "center", 1, "ui");
  return over && p.clicked && on;
};

export class MainMenu {
  constructor(app) {
    this.app = app; this.st = new Stage(app); this.sel = 0; this.t = 0;
    
    app.audio.stopMusic(); app.syncBackground(1, true);
  }
  /** Story and Levels appear on Sundays only; Events appear while the game has one running. */
  get items() { const a = []; if (cloud.sunday()) a.push("STORY", "LEVELS"); a.push("PLAY ENDLESS", "CO-OP ONLINE", "SHOP", "TUTORIAL"); if (cloud.events().length) a.push("EVENTS"); a.push("LEADERBOARD", "HOW TO PLAY", "SETTINGS", "ABOUT"); return a; }
  update(dt) {
    this.t += dt; this.st.update(dt); const a = this.app, n = this.items.length; if (this.sel >= n) this.sel = n - 1;
    for (const c of a.input.pressed.splice(0)) {
      if (c === "ArrowUp" || c === "KeyW") { this.sel = (this.sel + n - 1) % n; a.audio.play("move", 0.5); }
      else if (c === "ArrowDown" || c === "KeyS") { this.sel = (this.sel + 1) % n; a.audio.play("move", 0.5); }
      else if (c === "Enter" || c === "Space") this.pick(this.sel);
    }
  }
  pick(i) {
    const a = this.app, k = this.items[i]; a.audio.play("select");
    if (["STORY", "LEVELS", "PLAY ENDLESS"].includes(k) && !a.save.d.settings.tutorial_done) { a.save.d.settings.tutorial_done = "offered"; a.save.save(); a.scene = new TutorialOffer(a, () => this.go(k)); return; }
    this.go(k);
  }
  go(k) {
    const a = this.app, mode = { "STORY": "story", "LEVELS": "levels", "PLAY ENDLESS": "endless", "CO-OP ONLINE": "coop" }[k], shut = (mode === "story" || mode === "levels") && !cloud.sunday() ? "Story and Levels open on Sundays" : mode && cloud.modeClosed(mode);
    if (shut) { this.note = shut; this.noteT = 3; a.audio.play("hit", 0.4); return; }
    if (k === "LEADERBOARD") { a.scene = new LeaderboardScreen(a); return; }
    if (k === "EVENTS") { a.scene = new EventsScreen(a); return; }
    if (k === "ABOUT") { a.scene = new AboutScene(a); return; }
    if (k === "STORY") openStory(a); else if (k === "LEVELS") a.scene = new LevelSelect(a); else if (k === "PLAY ENDLESS") a.start(); else if (k === "SHOP") a.scene = new Shop(a); else if (k === "SETTINGS") a.scene = new Settings(a);
    else if (k === "CO-OP ONLINE") a.scene = new MultiplayerMenu(a); else if (k === "TUTORIAL") a.scene = new TutorialScene(a); else if (k === "HOW TO PLAY") a.scene = new HowTo(a);
  }
  draw() { const s = this.st.ship; this.st.draw(Math.min(9.5, 5 + (LW - 1280) / 160), 0.9 + Math.sin(this.t * 0.9) * 0.25); }
  sub(k) {
    const d = this.app.save.d;
    return k === "STORY" ? `MISSION ${Math.min(22, (+d.story || 0) + 1)} OF 22` : k === "LEVELS" ? `LEVEL ${Math.min(600, d.cleared + 1)}` : k === "PLAY ENDLESS" ? `BEST ${d.best.toLocaleString("en-US")}` : k === "EVENTS" ? `${cloud.events().length} RUNNING` : k === "CO-OP ONLINE" ? "FLY WITH A FRIEND" : "";
  }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); const p = this.app.pointer, t = this.t, d = this.app.save.d, ease = (x) => 1 - (1 - Math.max(0, Math.min(1, x))) ** 3;
    const grad = g.createLinearGradient(0, 0, 520, 0); grad.addColorStop(0, "rgba(2,5,18,.82)"); grad.addColorStop(1, "rgba(2,5,18,0)"); g.fillStyle = grad; g.fillRect(0, 0, 520, LH);
    const bot = g.createLinearGradient(0, LH - 120, 0, LH); bot.addColorStop(0, "rgba(2,5,18,0)"); bot.addColorStop(1, "rgba(2,5,18,.7)"); g.fillStyle = bot; g.fillRect(0, LH - 120, LW, 120);
    // logo: the hexagon emblem, STAR FURY in cyan-to-pink, and the tagline
    const e0 = ease(t / 0.6); g.save(); g.globalAlpha = e0; if (!MainMenu.emblem) { MainMenu.emblem = new Image(); MainMenu.emblem.src = "assets/starfury.png"; }
    if (MainMenu.emblem.complete) g.drawImage(MainMenu.emblem, 40, 24, 96, 96);
    const tw = measure(g, "STAR FURY", 84), lg = g.createLinearGradient(150, 0, 150 + tw, 0); lg.addColorStop(0, "#7ff3ff"); lg.addColorStop(0.5, "#b9a6ff"); lg.addColorStop(1, "#ff8ac8");
    g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = 10; g.shadowOffsetY = 3; g.font = `${Math.trunc(84 * 0.92)}px SFAnton, sans-serif`; g.textBaseline = "top"; g.fillStyle = lg; g.fillText("STAR FURY", 150, 24); g.restore();
    drawText(g, "O R B I T A L   C O M B A T", 154, 104, 18, [150, 175, 215], "topleft", e0, "small");
    g.fillStyle = "rgba(0,240,255,.55)"; g.fillRect(40, 140, 360 * e0, 2);
    // the list
    const items = this.items, step = items.length > 10 ? 42 : 48;
    items.forEach((k, i) => {
      const e = ease((t - 0.15 - i * 0.05) / 0.35), y = 168 + i * step, hot = this.sel === i, hit = p.x >= 30 && p.x <= 470 && p.y >= y - 3 && p.y <= y + step - 6, ox = (1 - e) * -60;
      if (hit && p.moved && this.sel !== i) { this.sel = i; this.app.audio.play("move", 0.4); }
      g.save(); g.globalAlpha = e; g.translate(ox, 0);
      if (hot) {
        const gr = g.createLinearGradient(40, 0, 440, 0); gr.addColorStop(0, "rgba(0,170,220,.55)"); gr.addColorStop(1, "rgba(0,80,150,.12)");
        g.beginPath(); g.moveTo(48, y - 2); g.lineTo(450, y - 2); g.lineTo(438, y + 38); g.lineTo(36, y + 38); g.closePath(); g.fillStyle = gr; g.fill(); g.strokeStyle = rgb(C.CYAN, .95); g.lineWidth = 2; g.stroke();
        g.fillStyle = rgb(C.CYAN); g.fillRect(36, y - 2, 5, 40);
      }
      g.restore();
      drawText(g, String(i + 1).padStart(2, "0"), 62 + ox, y + 10, 16, hot ? C.CYAN : [90, 110, 160], "topleft", e, "small");
      drawText(g, k, 106 + ox + (hot ? 6 : 0), y + 3, 28, hot ? C.WHITE : [190, 205, 240], "topleft", e, "ui");
      const sub = this.sub(k); if (sub && hot) drawText(g, sub, 440 + ox, y + 11, 16, C.CYAN, "topright", e, "small");
      if (hit && p.clicked) this.pick(i);
    });
    // pilot record
    const px = LW - 24 - 350, py = LH - 50 - 150, gs = d.story || 0, rows = cloud.sunday() ? [["STORY", `${Math.min(22, gs)} / 22`], ["LEVELS CLEARED", `${d.cleared} / ${C.LEVEL_COUNT}`], ["BEST SCORE", (d.best || 0).toLocaleString("en-US")], ["CREDITS", `${d.credits}`]] : [["BEST SCORE", (d.best || 0).toLocaleString("en-US")], ["CO-OP BEST", (d.coopBest || 0).toLocaleString("en-US")], ["EVENTS WON", `${(d.eventsDone || []).length}`], ["CREDITS", `${d.credits}`]];
    g.save(); g.globalAlpha = ease((t - 0.5) / 0.5); panel(g, px, py, 350, 150, 12, "rgba(0,240,255,.35)", 0.82); drawText(g, "PILOT RECORD", px + 18, py + 14, 15, C.CYAN, "topleft", 1, "small");
    rows.forEach(([a, b], j) => { drawText(g, a, px + 18, py + 42 + j * 26, 17, [160, 178, 215], "topleft", 1, "small"); drawText(g, b, px + 332, py + 40 + j * 26, 19, j === 3 ? C.YELLOW : C.WHITE, "topright", 1, "ui"); }); g.restore();
    if (!cloud.sunday()) drawText(g, "STORY AND LEVELS OPEN EVERY SUNDAY", 40, LH - 62, 16, C.CYAN, "topleft", e0, "small");
    drawText(g, "UP / DOWN  select      ENTER  confirm      or click / tap", 40, LH - 34, 16, [120, 140, 185], "topleft", e0, "small");
    drawText(g, "by Aryan Wankhede", LW - 24, LH - 22, 15, [120, 140, 185], "bottomright", e0, "small");
    const bn = cloud.banner(); if (bn) { const txt = [bn.title, bn.text].filter(Boolean).join(" - ").slice(0, 110), w = Math.min(LW - 120, measure(g, txt, 22) + 60); panel(g, LW - 24 - w, 150, w, 44, 12, "rgba(255,220,60,.5)", 0.85); drawText(g, txt, LW - 24 - w / 2, 162, 22, C.YELLOW, "midtop"); }
    if (this.noteT > 0) { this.noteT -= this.dt || 0.016; drawText(g, this.note, 40, LH - 70, 24, C.RED, "topleft"); }
    accountChip(g, p, this.app, e0);
    p.clicked = false; p.moved = false;
  }
}

const CATS = [["paint", "PAINTS"], ["flame", "FLAMES"], ["bolt", "BOLTS"], ["weapon", "WEAPONS"], ["upgrade", "UPGRADES"]];
export class Shop {
  constructor(app) { this.app = app; this.st = new Stage(app); this.cat = 0; this.page = 0; this.msg = ""; this.mt = 0; }
  items() { return this.app.data.items.filter((i) => i.cat === CATS[this.cat][0] && !cloud.itemOff(i)).map((i) => ({ ...i, price: cloud.price(i) })); }
  owned(it) { const s = this.app.save.d, d = this.app.data.defaults; return s.owned.includes(it.id) || d[it.cat] === it.id; }
  refresh() { const a = this.app, s = a.save.d; a.loadout = makeLoadout(a.data, s.owned, s.equipped); this.st.ship = new Player(a.loadout); this.st.ship.alive = true; }
  update(dt) { this.st.update(dt); this.mt -= dt; for (const c of this.app.input.pressed.splice(0)) if (c === "Escape") this.back(); }
  back() { this.app.scene = new MainMenu(this.app); }
  draw() { this.st.draw(-7.5, 1.2); }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); const a = this.app, p = a.pointer, sv = a.save, its = this.items(), per = 7, pages = Math.ceil(its.length / per);
    drawText(g, "SHOP", 40, 22, 64, C.CYAN); drawText(g, `CREDITS ${sv.d.credits}`, LW - 40, 34, 36, C.YELLOW, "topright");
    CATS.forEach(([, n], i) => { if (btn(g, p, n, 40 + i * 150, 104, 142, 44, true, i === this.cat, 22)) { this.cat = i; this.page = 0; } });
    its.slice(this.page * per, this.page * per + per).forEach((it, k) => {
      const x = 420, y = 170 + k * 62, own = this.owned(it), eq = sv.d.equipped[it.cat] === it.id || (!sv.d.equipped[it.cat] && a.data.defaults[it.cat] === it.id);
      g.fillStyle = "rgba(10,12,34,.7)"; g.beginPath(); g.roundRect(x, y, LW - x - 40, 54, 10); g.fill();
      drawText(g, it.name, x + 16, y + 6, 26, eq ? C.GREEN : C.WHITE); drawText(g, it.desc, x + 16, y + 32, 17, C.GREY, "topleft", 1, "small");
      if (it.cat === "paint" && it.data) { const c = it.data.hull || [120, 130, 150], h = it.data.hue; g.fillStyle = rgb(c); g.fillRect(x + 440, y + 14, 26, 26); if (h != null) { g.fillStyle = `hsl(${h},90%,55%)`; g.fillRect(x + 470, y + 14, 14, 26); } }
      const label = eq ? "EQUIPPED" : own ? "EQUIP" : `BUY ${it.price}`, bx = LW - 40 - 150, can = eq ? false : own || sv.d.credits >= it.price;
      if (btn(g, p, label, bx, y + 5, 140, 44, can)) {
        if (own) { if (it.cat !== "upgrade") { sv.d.equipped[it.cat] = it.id; sv.save(); this.refresh(); a.audio.play("select"); } }
        else if (sv.buy(it)) { if (it.cat !== "upgrade") sv.d.equipped[it.cat] = it.id; sv.save(); this.refresh(); a.audio.play("powerup"); this.msg = "PURCHASED " + it.name.toUpperCase(); this.mt = 2; }
      }
    });
    if (pages > 1) { if (btn(g, p, "◀", 420, LH - 70, 70, 44, this.page > 0)) this.page--; drawText(g, `${this.page + 1} / ${pages}`, 560, LH - 62, 26, C.GREY, "center"); if (btn(g, p, "▶", 630, LH - 70, 70, 44, this.page < pages - 1)) this.page++; }
    if (btn(g, p, "BACK", 40, LH - 70, 160, 48)) this.back();
    if (this.mt > 0) drawText(g, this.msg, 40, 200, 26, C.GREEN);
    drawText(g, "Credits are earned by scoring in a run.", 40, 170, 20, C.GREY, "topleft", 1, "small");
    p.clicked = false;
  }
}

export class Settings {
  constructor(app) { this.app = app; this.st = new Stage(app); }
  update(dt) { this.st.update(dt); for (const c of this.app.input.pressed.splice(0)) if (c === "Escape") this.back(); }
  back() { this.app.scene = new MainMenu(this.app); }
  draw() { this.st.draw(Math.min(10, 6.5 + (LW - 1280) / 140), 0.3); }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); const a = this.app, p = a.pointer, s = a.save.d.settings; heading(g, "SETTINGS", LW / 2, 18, 72); panel(g, LW / 2 - 340, 146, 680, 330, 18);
    const rows = [["Screen shake", s.shake ? "ON" : "OFF", () => { s.shake = !s.shake; }], ["Reduce flashes", s.reduce_flash ? "ON" : "OFF", () => { s.reduce_flash = !s.reduce_flash; }],
      ["Show FPS", s.show_fps ? "ON" : "OFF", () => { s.show_fps = !s.show_fps; }], ["Quality", s.quality, () => { const q = ["Auto", "High", "Medium", "Low"]; s.quality = q[(q.indexOf(s.quality) + 1) % 4]; }],
      ["Volume", Math.round(a.audio.master * 100) + "%", () => { a.audio.master = a.audio.master >= 1 ? 0 : Math.min(1, +(a.audio.master + 0.2).toFixed(1)); a.save.d.volume = a.audio.master; }]];
    rows.forEach(([n, v, f], i) => { const y = 160 + i * 62; drawText(g, n, LW / 2 - 300, y + 8, 30, C.WHITE); if (btn(g, p, v, LW / 2 + 100, y, 200, 52, true, false, 26)) { f(); a.applySettings(); a.save.save(); } });
    if (btn(g, p, "LANGUAGE", LW / 2 - 300, LH - 170, 280, 52)) a.scene = new LanguageScene(a);
    if (btn(g, p, "ACCESSIBILITY", LW / 2 + 20, LH - 170, 280, 52, true, false, 26)) a.scene = new AccessScene(a);
    if (btn(g, p, "BACK", LW / 2 - 100, LH - 100, 200, 52)) this.back(); p.clicked = false;
  }
}

export class HowTo {
  constructor(app) { this.app = app; this.st = new Stage(app); }
  update(dt) { this.st.update(dt); for (const c of this.app.input.pressed.splice(0)) if (c === "Escape" || c === "Enter") this.back(); }
  back() { this.app.scene = new MainMenu(this.app); }
  draw() { this.st.draw(0, 30); }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); const p = this.app.pointer; heading(g, "HOW TO PLAY", LW / 2, 18, 72); panel(g, 150, 150, LW - 300, 6 * 64 + 40, 18);
    const lines = [["MOVE", "WASD or arrow keys  ·  touch stick on phones"], ["FIRE", "Space or Z  ·  hold the FIRE button"], ["BOMB", "B or X  ·  the BOMB button (clears the screen)"], ["PAUSE", "P or Esc"],
      ["GOAL", "Survive the waves, collect crystals, beat a boss every 5th wave."], ["PICKUPS", "Gold = weapon power, green = repair, pink = bomb"]];
    lines.forEach(([a, b], i) => { panel(g, 176, 176 + i * 64, 150, 44, 10, "rgba(255,220,60,.5)", 0.9); drawText(g, a, 251, 198 + i * 64, 26, C.YELLOW, "center"); drawText(g, b, 350, 184 + i * 64, 26, C.WHITE, "topleft", 1, "ui"); });
    if (btn(g, p, "BACK", LW / 2 - 100, LH - 100, 200, 52)) this.back(); p.clicked = false;
  }
}

/** Pause overlay drawn by the app on top of a paused GameScene. */
export function pauseMenu(app, g, s) {
  const p = app.pointer; g.fillStyle = "rgba(0,0,10,.6)"; g.fillRect(0, 0, LW, LH); panel(g, LW / 2 - 240, 120, 480, 390, 22); heading(g, "PAUSED", LW / 2, 140, 96);
  if (btn(g, p, "RESUME", LW / 2 - 160, 300, 320, 64)) s.paused = false; if (btn(g, p, "QUIT TO MENU", LW / 2 - 160, 384, 320, 64)) { app.finishRun(s); app.scene = new MainMenu(app); } p.clicked = false;
}

export class LevelSelect {
  constructor(app) { this.app = app; this.st = new Stage(app); this.sel = Math.min(C.LEVEL_COUNT, app.save.d.cleared + 1); this.COLS = 10; this.per = 40; }
  get page() { return Math.floor((this.sel - 1) / this.per); }
  update(dt) {
    this.st.update(dt); const s = this.app.save;
    for (const c of this.app.input.pressed.splice(0)) {
      const mv = (d) => { this.sel = Math.max(1, Math.min(C.LEVEL_COUNT, this.sel + d)); };
      if (c === "Escape") this.back(); else if (c === "ArrowLeft" || c === "KeyA") mv(-1); else if (c === "ArrowRight" || c === "KeyD") mv(1);
      else if (c === "ArrowUp" || c === "KeyW") mv(-this.COLS); else if (c === "ArrowDown" || c === "KeyS") mv(this.COLS); else if (c === "PageUp") mv(-this.per); else if (c === "PageDown") mv(this.per);
      else if (c === "Home") this.sel = Math.min(C.LEVEL_COUNT, s.d.cleared + 1); else if (c === "Enter" || c === "Space") this.launch(this.sel);
    }
  }
  back() { this.app.scene = new MainMenu(this.app); }
  launch(n) { if (cloud.levelClosed(n)) { this.app.audio.play("hit", 0.4); this.shut = cloud.levelText(); return; } if (this.app.save.levelOpen(n)) { this.app.audio.play("select"); this.app.startLevel(n); } else this.app.audio.play("hit", 0.4); }
  draw() { this.st.draw(0, 30); }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); g.fillStyle = "rgba(0,0,12,.55)"; g.fillRect(0, 0, LW, LH);
    const a = this.app, p = a.pointer, sv = a.save, first = this.page * this.per + 1, CW = 110, CH = 84, x0 = (LW - this.COLS * CW) / 2, y0 = 150;
    heading(g, "LEVELS", LW / 2, 14, 70); drawText(g, `${sv.d.cleared} / ${C.LEVEL_COUNT} cleared`, LW / 2, 100, 24, C.GREY, "midtop");
    for (let lv = first; lv < Math.min(C.LEVEL_COUNT, first + this.per - 1) + 1; lv++) {
      const i = lv - first, x = x0 + (i % this.COLS) * CW + 5, y = y0 + Math.floor(i / this.COLS) * CH + 5, w = CW - 10, h = CH - 10, open = sv.levelOpen(lv), done = lv <= sv.d.cleared, boss = lv % C.BOSS_LEVEL_EVERY === 0;
      const over = p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h; if (over && p.moved) this.sel = lv;
      const ec = boss ? C.PINK : done ? C.GREEN : open ? C.CYAN : [60, 60, 90], sel = lv === this.sel;
      g.save(); if (sel) { g.shadowColor = rgb(ec, .8); g.shadowBlur = 18; }
      const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, sel ? "rgba(0,200,235,.42)" : "rgba(26,38,86,.78)"); gr.addColorStop(1, sel ? "rgba(0,110,170,.34)" : "rgba(7,11,32,.78)");
      g.fillStyle = gr; g.strokeStyle = rgb(ec, open ? 1 : 0.6); g.lineWidth = sel ? 3 : 1.5; g.beginPath(); g.roundRect(x, y, w, h, 12); g.fill(); g.stroke(); g.restore();
      drawText(g, lv, x + w / 2, y + 24, 34, open ? C.WHITE : [90, 90, 120], "center");
      drawText(g, !open ? "LOCKED" : boss ? "BOSS" : done ? "CLEARED" : "OPEN", x + w / 2, y + 58, 14, !open ? [90, 90, 120] : boss ? C.PINK : done ? C.GREEN : C.CYAN, "center", 1, "small");
      if (over && p.clicked) { this.sel = lv; this.launch(lv); }
    }
    const pages = Math.ceil(C.LEVEL_COUNT / this.per);
    if (btn(g, p, "◀", LW / 2 - 200, LH - 72, 70, 44, this.page > 0, false, 26)) this.sel = Math.max(1, this.sel - this.per);
    drawText(g, `PAGE ${this.page + 1} / ${pages}`, LW / 2, LH - 62, 24, C.GREY, "center");
    if (btn(g, p, "▶", LW / 2 + 130, LH - 72, 70, 44, this.page < pages - 1, false, 26)) this.sel = Math.min(C.LEVEL_COUNT, this.sel + this.per);
    if (btn(g, p, "BACK", 40, LH - 72, 160, 48)) this.back();
    if (btn(g, p, "PLAY", LW - 200, LH - 72, 160, 48, sv.levelOpen(this.sel))) this.launch(this.sel);
    drawText(g, `BEST ${(sv.d.levelBest[this.sel] || 0).toLocaleString("en-US")}`, LW - 40, 34, 26, C.PINK, "topright"); if (cloud.levelClosed(this.sel)) drawText(g, cloud.levelText(), LW / 2, LH - 120, 24, C.YELLOW, "center"); p.clicked = false; p.moved = false;
  }
}

export class LevelEnd {
  constructor(app, level, won, score) {
    this.app = app; this.st = new Stage(app); this.level = level; this.won = won; this.score = score; this.sel = 0; app.audio.stopMusic();
    const sv = app.save; if (won) { sv.completeLevel(level, score); cloud.submit("levels", sv.d.cleared); } this.earned = sv.earn(score, app.loadout.salvage); app.audio.play(won ? "victory" : "gameover");
    this.items = []; if (won && level < C.LEVEL_COUNT) this.items.push(["NEXT LEVEL", () => app.startLevel(level + 1)]);
    this.items.push([won ? "PLAY AGAIN" : "TRY AGAIN", () => app.startLevel(level)], ["LEVEL LIST", () => { app.scene = new LevelSelect(app); }], ["MAIN MENU", () => app.menu()]);
  }
  update(dt) { this.st.update(dt); for (const c of this.app.input.pressed.splice(0)) { if (c === "ArrowUp") this.sel = (this.sel + this.items.length - 1) % this.items.length; else if (c === "ArrowDown") this.sel = (this.sel + 1) % this.items.length; else if (c === "Enter" || c === "Space") this.items[this.sel][1](); } }
  draw() { this.st.draw(0, 30); }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); g.fillStyle = "rgba(0,0,12,.5)"; g.fillRect(0, 0, LW, LH); const p = this.app.pointer;
    panel(g, LW / 2 - 330, 40, 660, 560, 24); drawText(g, this.won ? "LEVEL COMPLETE" : "LEVEL FAILED", LW / 2, 110, 84, this.won ? C.GREEN : C.RED, "center");
    drawText(g, `Level ${this.level}   Score ${this.score.toLocaleString("en-US")}`, LW / 2, 200, 38, C.WHITE, "center");
    drawText(g, `Best on this level: ${(this.app.save.d.levelBest[this.level] || 0).toLocaleString("en-US")}    +${this.earned} credits`, LW / 2, 250, 26, C.GREY, "center");
    this.items.forEach(([t, f], i) => { if (btn(g, p, t, LW / 2 - 200, 320 + i * 66, 400, 54, true, i === this.sel)) f(); }); p.clicked = false;
  }
}
