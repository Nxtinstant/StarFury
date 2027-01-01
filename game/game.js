// Port of starfury/game.py: the main gameplay scene (Endless mode first): combat, scoring, pickups, bombs, camera, HUD.
import * as C from "./config.js";
import { Player, Asteroid, Boss, Comet, Fighter, EnemyBullet, Pickup, PICKUP_STYLE, D } from "./entities.js";
import { Particles, Explosion, Shockwave, Debris, Shake, Popups } from "./fx.js";
import { WaveManager } from "./waves.js";
import { uniform, clamp } from "./util.js";
import { drawText, bar, measure, rgb, panel } from "./ui.js";
import { LW, LH } from "../render.js";
import { Director, NullWaves, storyRamp, completeMission } from "./story.js";
import { Cockpit } from "./cockpit.js";
import { R } from "./registry.js";

export class GameScene {
  constructor(app, mode = "endless", level = 1) {
    this.app = app; this.mode = mode; this.level = level; this.audio = app.audio; this.player = new Player(app.loadout);
    app.cam.zoom = 1; app.cam.fg = [];
    this.pbullets = []; this.ebullets = []; this.enemies = []; this.pickups = []; this.fx = new Particles(); this.shake = new Shake(); this.popups = new Popups();
    this.fx.setQuality(C.QUALITY[app.cam.quality]); this.booms = []; this.wavesFx = []; this.debris = []; this.toasts = [];
    this.score = 0; this.streak = 0; this.comboT = 0; this.kills = 0; this.t = 0; this.flash = 0; this.hurt = 0; this.deadT = null; this.bonus = 0;
    this.camS = [0, 0, 0]; this._dt = 1 / 60; this.intensity = 0.2; this.warnT = 0; this.over = false; this.paused = false;
    this.allies = []; this.pods = []; this.story = null; this.passT = null; this.failT = null; this.failWhy = "";
    if (mode === "story") {                                                  // Story mode: the Director script spawns everything; first-person cockpit view
      this.story = new Director(this, level); this.waves = new NullWaves(level); const p = this.player, lo = p.lo;
      p.hp = p.maxHp; p.power = Math.min(3, lo.power + (level >= 4) + (level >= 8)); p.bombs = lo.bombs; this.paid = true;   // paid: a story run never touches the Endless best score or credits here
      this.cockpit = app.cockpit ??= new Cockpit();
    } else this.waves = new WaveManager(this);
    this.audio.startMusic(); this.syncBg(true);
  }
  get diff() { if (this.mode === "story") return storyRamp(this.level); return this.mode === "levels" ? C.levelRamp(this.level) : C.ramp(this.waves ? this.waves.wave : 1); }
  get mult() { return Math.min(8, 1 + Math.floor(this.streak / 4)); }
  syncBg(instant = false) { if (this.story) return this.app.syncBackground(this.story.bgN, instant); this.app.syncBackground(this.mode === "levels" ? 1 + Math.floor((this.level - 1) / 5) * C.WAVES_PER_STAGE : this.waves.wave, instant); }
  levelWon() { this.audio.stopMusic(); this.app.levelEnd(this, true); }

  audioState(dt) {
    const au = this.audio, p = this.player; au.mode = "game";
    if (p.alive) { const mv = this.app.input.move(); au.engine = 1; au.thrust = Math.min(1, Math.hypot(mv[0], mv[1]) * 0.9 + (this.app.input.firing() ? 0.25 : 0)); }
    const near = this.enemies.filter((e) => e.z < 85); let target = 0.16 + 0.06 * near.length + 0.025 * this.ebullets.length;
    if (this.boss()) target = 1;
    if (p.alive && p.hp < 30) target += 0.25;
    if (this.waves.state !== "run") target = Math.min(target, 0.2);
    this.intensity += (Math.min(1, target) - this.intensity) * Math.min(1, dt * 1.3); au.intensity = this.intensity;
    for (const e of this.enemies) if (!e._swish && e.z < 3) { e._swish = true; const dx = e.x - p.x; if (p.alive && Math.abs(dx) < 11) au.play("flyby", 0.9 * (1 - Math.abs(dx) / 13), clamp(dx / 9, -1, 1)); }
    this.warnT -= dt; if (p.alive && p.hp < 30 && this.warnT <= 0) { au.play("warn", 0.6); this.warnT = 0.9; }
  }
  // ---------------------------------------------------------------- story hooks (game.py: _story_update, _story_collide, aim assist, mission pass/fail)
  /** Nearest enemy close to the crosshair (used for aim assist and the lock brackets). */
  aimTarget() {
    const p = this.player; let best = null, bd = 1e9;
    for (const e of this.enemies) if (e.alive && e.z > 8 && e.z < 110) { const dx = e.x - p.x, dy = e.y - p.y, lim = 2 + e.radius + e.z * 0.04, d = dx * dx + dy * dy; if (Math.abs(dx) < lim && Math.abs(dy) < lim && d < bd) { best = e; bd = d; } }
    return best;
  }
  aimAssist(b) { const t = this.aimTarget(); if (t) { const dt = Math.max(0.05, (t.z - b.z) / b.vz); b.vx = b.vx + ((t.x - b.x) / dt - b.vx) * 0.7; b.vy = ((t.y - b.y) / dt) * 0.7; } }
  missionPass() { if (this.passT === null && this.deadT === null) { this.passT = 0; this.audio.play("victory"); this.audio.stopMusic(); this.addScore(2000 + 500 * this.level, false); } }
  missionFail(why) { if (this.failT === null && this.passT === null) { this.failT = 0; this.failWhy = why; this.audio.play("gameover"); this.audio.stopMusic(); } }
  endMission(won, why) {
    if (this.ended) return; this.ended = true; this.audio.stopMusic();
    if (won) completeMission(this.app.save, this.level, this.score);
    this.app.scene = new R.MissionEnd(this.app, this.level, won, this.score, why);
  }
  storyUpdate(dt) {
    const s = this.story; s.update(dt);
    for (const lst of [this.allies, this.pods]) for (const o of lst) this.guard(o, "update", dt);
    this.allies = this.allies.filter((a) => a.alive);
    if (s.failed) this.missionFail(s.failed);
    if (s.finished && this.deadT === null) this.missionPass();
    if (this.passT !== null) { this.passT += dt; if (this.passT > 4.5) this.endMission(true, ""); }
    if (this.failT !== null) { this.failT += dt; if (this.failT > 3.0) this.endMission(false, this.failWhy); }
  }
  storyCollide() {
    const p = this.player;
    for (const b of this.ebullets) {
      if (!b.alive) continue;
      for (const a of this.allies) if (a.vulnerable && a.alive && b.dist(a) < b.radius + a.radius) {
        b.alive = false; a.hit(b.dmg * 0.2); this.fx.burst(b.pos, 8, 12, C.ORANGE, 0.25); this.fx.spark(b.pos, 6, 18, [255, 200, 120]); break;
      }
    }
    for (const e of this.enemies) {
      if (!e.alive || e instanceof Boss) continue;
      for (const a of this.allies) if (a.vulnerable && a.alive && e.dist(a) < e.radius + a.radius * 0.55) { a.hit((e.kind === "asteroid" || e.kind === "drone" ? 3 : 10) * this.diff.dmg); this.killEnemy(e); break; }
    }
    for (const pd of this.pods) {
      if (pd.alive && p.alive && pd.dist(p) < pd.radius + p.radius + 1.2) { pd.alive = false; this.story.podsGot++; this.popups.add("SURVIVOR", pd.pos, C.GREEN); this.audio.play("pickup"); this.fx.burst(pd.pos, 14, 12, [60, 255, 200], 0.2); }
      else if (pd.alive && pd.z < C.DESPAWN_Z + 1) { pd.alive = false; this.story.podsLost++; }
    }
    this.pods = this.pods.filter((x) => x.alive);
  }
  boss() { return this.enemies.find((e) => e instanceof Boss && e.alive) || null; }
  toast(text, color = C.WHITE, seconds = 2.2) { this.toasts.push([text, color, seconds, seconds]); }
  ring(pos, size, color = [255, 190, 120], seconds = 0.7, delay = 0) { this.wavesFx.push(new Shockwave(pos, size, color, seconds, delay)); if (this.wavesFx.length > 20) this.wavesFx.shift(); }
  rocks(e, n) {
    for (let i = 0; i < n; i++) this.debris.push(new Debris(e.pos, [uniform(-9, 9), uniform(-6, 9), uniform(-8, 6)], e.radius * uniform(0.5, 0.9) * D.units.asteroid * 0.5, e.idx % 3));
    if (this.debris.length > 60) this.debris.splice(0, this.debris.length - 60);
  }
  boom(pos, size, delay = 0) { this.booms.push(new Explosion(pos, size, 0.55 + 0.05 * size, delay)); if (this.booms.length > 40) this.booms.shift(); }
  addScore(pts, show = true, pos = null) { pts = Math.trunc(pts); this.score += pts; if (show && pos) this.popups.add(`+${pts}`, pos, this.mult === 1 ? C.CYAN : C.YELLOW); }
  enemyShot(src, dst, speed) {
    const d = [dst[0] - src[0], dst[1] - src[1], dst[2] - src[2]], n = Math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) || 1;
    this.ebullets.push(new EnemyBullet(src, d.map((c) => c / n * speed), 10 * this.diff.dmg)); this.audio.play("enemy_laser", 0.5, src[0] / C.PLAY_X * 0.5);
  }

  bomb() {
    const p = this.player; if (p.bombs <= 0 || this.deadT !== null) return;
    p.bombs--; this.flash = 1; this.shake.add(0.9); this.audio.play("bomb");
    this.ring([p.x, p.y, p.z + 6], 80, [255, 120, 220], 1.1); this.ring([p.x, p.y, p.z + 10], 110, [255, 220, 255], 1.4, 0.12);
    for (const b of this.ebullets) this.fx.burst(b.pos, 3, 8, C.PINK, 0.2);
    this.ebullets.length = 0;
    for (const e of [...this.enemies]) if (e.alive) this.damageEnemy(e, 12, e.pos);
  }
  damageEnemy(e, dmg, at) {
    const killed = e.hit(dmg); this.fx.burst(at, 3, 14, C.CYAN, 0.2, [0.2, 0.5]); this.fx.spark(at, 7, 24, [255, 210, 140]); this.audio.play("hit", 0.45, e.x / C.PLAY_X * 0.5);
    if (killed) this.killEnemy(e);
  }
  killEnemy(e) {
    if (!e.alive) return; e.alive = false; this.kills++; const before = this.mult; this.streak++;
    if (this.mult > before) this.audio.play(`combo${Math.min(5, this.mult - 2)}`, 0.8);
    this.comboT = 2.5; this.addScore(e.score * this.mult, true, e.pos);
    const isBoss = e instanceof Boss, isAst = e instanceof Asteroid, big = isBoss || e instanceof Fighter || (isAst && e.size === "L");
    const cols = [C.ORANGE, C.YELLOW, C.PINK, [255, 255, 255]];
    if (isBoss) {
      for (let k = 0; k < 16; k++) { const off = [e.x + uniform(-7, 7), e.y + uniform(-4, 4), e.z + uniform(-5, 5)]; this.boom(off, uniform(6, 13), k * 0.15); this.fx.burst(off, 50, 40, C.ORANGE, 0.5, [0.7, 1.7], cols); }
      this.boom(e.pos, 22, 2.4); this.fx.burst(e.pos, 140, 60, [255, 240, 200], 0.8, [1, 2.4], cols);
      for (let k = 0; k < 5; k++) this.ring(e.pos, 40 + 16 * k, [255, 170, 90], 1 + 0.2 * k, k * 0.35);
      this.shake.add(1); this.flash = 0.6; this.audio.play("big_explosion");
      for (const kind of ["power", "health", "bomb"]) this.pickups.push(new Pickup(e.x + uniform(-4, 4), e.y, e.z, kind));
    } else {
      this.boom(e.pos, big ? 6.5 : 3.6); if (big) this.ring(e.pos, e instanceof Fighter ? 14 : 11, [255, 170, 90], 0.55);
      this.fx.spark(e.pos, big ? 22 : 10, 30, [255, 200, 120]); if (isAst) this.rocks(e, e.size === "L" ? 6 : 3);
      this.fx.burst(e.pos, big ? 36 : 18, big ? 26 : 18, C.ORANGE, 0.35, [0.4, 1.0], cols); this.shake.add(big ? 0.35 : 0.15); this.audio.play("explosion", big ? 0.95 : 0.6); this.maybeDrop(e);
    }
    if (e.isComet) { this.fx.burst(e.pos, 30, 22, [170, 225, 255], 0.35, [0.5, 1.2], [[200, 240, 255], [255, 255, 255], [150, 210, 255]]); this.ring(e.pos, 9, [170, 225, 255], 0.5); }
    if (isAst && (e.size === "L" || e.size === "M")) {
      const nxt = e.size === "L" ? "M" : "S";
      for (const s of [-1, 1]) { const c = new Asteroid(e.x + s * e.radius * 0.5, e.y, e.z, this, nxt); c.vx = s * uniform(3, 6); c.vz = e.vz; this.enemies.push(c); }
    }
  }
  maybeDrop(e) {
    let chance = { fighter: 0.28, drone: 0.07, asteroid: 0.04, interceptor: 0.14, bomber: 0.6, sniper: 0.3 }[e.kind] || 0;
    if (this.mode === "levels") chance *= 1.6;
    if (Math.random() < chance) { const r = Math.random(); this.pickups.push(new Pickup(e.x, e.y, e.z, r < 0.4 ? "power" : r < 0.75 ? "health" : "bomb")); }
  }
  hurtPlayer(dmg, at) {
    const p = this.player;
    if (p.takeDamage(dmg)) { this.streak = 0; this.hurt = 1; this.shake.add(0.55); this.fx.burst(p.pos, 25, 16, C.RED, 0.35); this.audio.play("hurt", 1); if (p.hp <= 0) this.die(); return true; }
    return false;
  }
  die() {
    const p = this.player; this.deadT = 0; p.alive = false; const cols = [C.CYAN, C.PINK, C.WHITE, C.YELLOW];
    for (let k = 0; k < 3; k++) { this.boom([p.x + uniform(-1, 1), p.y + uniform(-.5, .5), p.z], 6 + k, k * 0.12); this.fx.burst(p.pos, 50, 30, C.CYAN, 0.4, [0.6, 1.5], cols); }
    this.shake.add(1); this.audio.play("big_explosion"); this.audio.stopMusic();
  }

  // ---------------------------------------------------------------- update
  update(dt) {
    dt = Math.min(dt, 0.05) * (this.app.gameSpeed ?? 1); this.t += dt;   // gameSpeed: Settings > Accessibility > Game speed
    for (const ev of this.app.input.events()) { if (ev === "bomb") this.bomb(); else if (ev === "pause" && this.deadT === null) { this.paused = !this.paused; this.audio.play("select"); } }
    if (this.paused) return;
    if (this.deadT !== null) { this.deadT += dt; dt *= 0.3; if (this.deadT > 2.6) { if (this.story) { this.endMission(false, "Your ship was destroyed."); return; } this.over = true; return; } }
    const p = this.player;
    if (p.alive) p.update(dt, this, this.app.input.move(), this.app.input.firing());
    this._dt = dt; this.waves.update(dt); if (this.story) { this.storyUpdate(dt); if (this.ended) return; } this.syncBg(); this.audioState(dt);
    for (const lst of [this.pbullets, this.ebullets, this.pickups, this.enemies]) for (const o of lst) this.guard(o, "update", dt);
    this.collide();
    this.pbullets = this.pbullets.filter((o) => o.alive); this.ebullets = this.ebullets.filter((o) => o.alive); this.enemies = this.enemies.filter((o) => o.alive); this.pickups = this.pickups.filter((o) => o.alive);
    this.updateFx(dt);
  }
  updateFx(dt) {
    this.fx.update(dt);
    for (const lst of [this.booms, this.wavesFx, this.debris]) for (const b of lst) b.update(dt);
    this.booms = this.booms.filter((b) => b.alive); this.wavesFx = this.wavesFx.filter((b) => b.alive); this.debris = this.debris.filter((b) => b.alive);
    this.shake.update(dt); this.popups.update(dt); for (const t of this.toasts) t[2] -= dt; this.toasts = this.toasts.filter((t) => t[2] > 0);
    this.flash = Math.max(0, this.flash - dt * 2.2); this.hurt = Math.max(0, this.hurt - dt * 2.5);
    if (this.app.settings.reduce_flash) { this.flash = Math.min(this.flash, 0.25); this.hurt = Math.min(this.hurt, 0.35); }
    if (this.comboT > 0) { this.comboT -= dt; if (this.comboT <= 0) this.streak = 0; }
    this.app.cam.update(dt, 55 + (this.waves.state === "run" ? 20 : 0));
  }
  guard(o, method, ...args) { try { o[method](...args, this); } catch (e) { if (!(o instanceof Boss) && o !== this.player) { o.alive = false; console.warn("dropped", o.constructor.name, e); } else throw e; } }
  collide() {
    const p = this.player; if (this.story) this.storyCollide();
    for (const b of this.pbullets) for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = b.x - e.x, dy = b.y - e.y, rr = e.radius + b.radius;
      if (dx * dx + dy * dy < rr * rr && Math.min(b.prevZ, b.z) - rr <= e.z && e.z <= Math.max(b.prevZ, b.z) + rr) {
        if (b.hitIds.has(e)) continue; b.hitIds.add(e);
        if (b.pierce > 0) b.pierce--; else b.alive = false;
        this.damageEnemy(e, b.DAMAGE, b.pos); if (!b.alive) break;
      }
    }
    if (!p.alive) return;
    for (const b of this.ebullets) if (b.alive && b.dist(p) < b.radius + p.radius) { if (this.hurtPlayer(b.dmg, b.pos)) b.alive = false; }
    for (const e of this.enemies) if (e.alive && !(e instanceof Boss) && e.dist(p) < e.radius + p.radius) { if (this.hurtPlayer(22 * this.diff.dmg, e.pos)) this.killEnemy(e); }
    for (const pk of this.pickups) if (pk.alive && pk.dist(p) < pk.radius + p.radius + 0.8) { pk.alive = false; this.collect(pk); }
  }
  collect(pk) {
    const p = this.player;
    if (pk.kind === "power") { if (p.power < 3) { p.power++; this.popups.add("WEAPON UP", pk.pos, C.YELLOW); this.audio.play("powerup"); } else { this.addScore(500, true, pk.pos); this.audio.play("pickup"); } }
    else if (pk.kind === "health") { p.hp = Math.min(p.maxHp, p.hp + 35); this.popups.add("+HULL", pk.pos, C.GREEN); this.audio.play("pickup"); }
    else { p.bombs = Math.min(Math.max(5, p.lo.bombs + 2), p.bombs + 1); this.popups.add("+BOMB", pk.pos, C.PINK); this.audio.play("pickup"); }
    this.fx.burst(pk.pos, 14, 12, PICKUP_STYLE[pk.kind], 0.2);
  }

  // ------------------------------------------------------------------ draw
  draw(g) {
    const app = this.app, r = app.cam, p = this.player, s = app.settings;
    const [ox, oy, oroll] = s.shake ? this.shake.offset() : [0, 0, 0];
    const pov = !!this.story;
    if (pov) {                                                               // pilot's eyes; the view lags the ship slightly so it feels smooth
      const k = Math.min(1, 7 * this._dt), cs = this.camS; cs[0] += (p.x - cs[0]) * k; cs[1] += (p.y - cs[1]) * k; cs[2] += (-p.vx * 0.0022 - cs[2]) * Math.min(1, 5 * this._dt);
      r.nearFade = 9; r.cam = [cs[0] + ox, cs[1] + 0.5 + oy, -1.2]; r.roll = cs[2] + oroll;
    } else { r.nearFade = 0; r.cam = [p.x * 0.5 + ox, p.y * 0.7 + 3 + oy, -16]; r.roll = -p.vx * 0.0015 + oroll; }
    r.zoom += (1 + 0.012 * Math.min(1, Math.hypot(p.vx, p.vy) / 24) - r.zoom) * Math.min(1, 5 * this._dt);
    r.zoom += this.flash * 0.05 * Math.min(1, this._dt * 30); r.zoom = clamp(r.zoom, 0.97, 1.12);
    r.updateFg(this._dt, r.speed); r.begin();
    for (const b of this.booms) if (b.age >= 0) { const t = b.age / b.dur; r.addLight(b.pos, [255, 150, 70], 6 + b.size * 1.3, (1 - t) ** 1.5 * (t < 0.3 ? 1.4 : 0.8)); }
    if (this.flash > 0.05) r.addLight([p.x, p.y, p.z + 8], [230, 230, 255], 60, this.flash);
    if (p.alive) { const bc = p.lo.bolt.color || [90, 220, 255]; if (app.input.firing()) r.addLight([p.x, p.y, p.z + 6], bc, 14, 0.55); r.addLight([p.x, p.y, p.z - 3], [80, 150, 255], 9, 0.4); }
    if (p.alive && !pov) p.draw(r);
    for (const lst of [this.allies, this.pods, this.enemies, this.pickups, this.pbullets, this.ebullets]) for (const o of lst) this.guard(o, "draw", r);
    for (const b of this.booms) b.draw(r); for (const w of this.wavesFx) w.draw(r); for (const d of this.debris) d.draw(r);
    this.fx.draw(r);
    app.post.danger = p.alive && p.hp < 30 ? 1 : 0; app.post.kick = this.hurt + 0.5 * this.flash + 0.4 * this.shake.trauma;
  }
  /** The HUD, banners, popups and screen flashes are drawn on a transparent 1280x720 canvas laid over the scene. */
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); const r = this.app.cam;
    for (const [amt, col] of [[this.flash, [255, 255, 255]], [this.hurt, [255, 30, 40]]]) if (amt > 0.02) { g.fillStyle = rgb(col, 110 * amt / 255); g.fillRect(0, 0, LW, LH); }
    for (const [text, x, y, z, age, col] of this.popups.items) { const d = r.project(x, y, z); if (d > C.NEAR) drawText(g, text, r.px, r.py, 26, col, "center", 1 - age / 1.1); }
    if (this.story) { const ck = this.cockpit; ck.drawFrame(g, this); ck.reticle(g, this); ck.markers(g, this); ck.drawDash(g, this); ck.hudTop(g, this); ck.subtitle(g, this); ck.titleCard(g, this); if (this.passT !== null) ck.passed(g, this);
      if (this.failT !== null) { drawText(g, "MISSION FAILED", LW / 2, 250, 110, C.RED, "center"); drawText(g, this.failWhy, LW / 2, 330, 36, C.WHITE, "center"); }
      if (this.app.settings.show_fps) drawText(g, `${this.app.fps.toFixed(0)} FPS`, LW - 20, 20, 22, C.GREY, "topright"); }
    else { this.hud(g); this.banner(g); }
    for (const [text, col, left, total] of this.toasts) drawText(g, text, LW / 2, 250, 64, col, "center", Math.min(1, left / 0.5, (total - left) / 0.15 + 0.01));
  }
  hud(g) {
    const p = this.player, d = (t, x, y, sz, col, an) => drawText(g, t, x, y, sz, col, an);
    panel(g, 14, 10, 300, 92, 16); d("SCORE", 30, 18, 22, C.GREY); d(this.score.toLocaleString("en-US"), 30, 40, 52, C.CYAN);
    if (this.mult > 1) { panel(g, 14, 110, 220, 56, 14, "rgba(255,220,60,.5)"); d(`COMBO x${this.mult}`, 28, 114, 28, C.YELLOW); bar(g, 28, 148, 190, 8, this.comboT / 2.5, C.YELLOW); }
    panel(g, LW - 234, 10, 220, 92, 16); d("BEST", LW - 30, 18, 22, C.GREY, "topright"); d(Math.max(this.score, this.mode === "levels" ? (this.app.save.d.levelBest[this.level] || 0) : (this.app.best || 0)).toLocaleString("en-US"), LW - 30, 44, 40, C.PINK, "topright");
    const boss = this.boss(), wl = this.mode === "levels" ? `LEVEL ${this.level}` : `WAVE ${this.waves.wave}`, ww = Math.max(190, measure(g, wl, 28) + 50);
    if (!boss) { panel(g, LW / 2 - ww / 2, 10, ww, this.mode === "levels" ? 66 : 50, 16, "rgba(170,110,255,.5)"); d(wl, LW / 2, 17, 28, C.PURPLE, "midtop"); if (this.mode === "levels") bar(g, LW / 2 - ww / 2 + 22, 54, ww - 44, 8, this.waves.progress, C.PURPLE); }
    else { d(wl, LW / 2, 14, 22, C.PURPLE, "midtop"); this.bossBar(g, boss, LW / 2, 58, 560, 18); }
    const n = Math.max(5, p.lo.bombs + 2), step = 22, k = 9, bx = 28 + 320 + 36, wx = bx + Math.max(measure(g, "BOMBS", 22), k + (n - 1) * step + k) + 40, pw = wx + 3 * 30 + 14 - 14, y0 = LH - 88;
    panel(g, 14, y0 - 10, pw, 90, 16);
    d("HULL", 30, y0, 22, C.GREY); bar(g, 30, LH - 54, 320, 22, p.hp / p.maxHp, p.hp > 50 ? C.GREEN : p.hp > 25 ? C.YELLOW : C.RED); d(`${Math.max(0, Math.ceil(p.hp))}`, 190, LH - 43, 19, C.WHITE, "center");
    d("BOMBS", bx, y0, 22, C.GREY);
    for (let i = 0; i < n; i++) { const x = bx + k + i * step, y = LH - 40; g.fillStyle = rgb(i < p.bombs ? C.PINK : [50, 30, 70]); g.beginPath(); g.moveTo(x, y - k); g.lineTo(x + k - 1, y); g.lineTo(x, y + k); g.lineTo(x - k + 1, y); g.closePath(); g.fill(); }
    d("WEAPON", wx, y0, 22, C.GREY);
    for (let i = 0; i < 3; i++) { g.fillStyle = rgb(i < p.power ? C.YELLOW : [50, 40, 30]); g.beginPath(); g.roundRect(wx + 2 + i * 30, LH - 52, 22, 20, 4); g.fill(); }
    if (this.app.settings.show_fps) d(`${this.app.fps.toFixed(0)} FPS`, LW - 20, LH - 20, 22, C.GREY, "bottomright");
  }
  bossBar(g, boss, cx, y, w, h) {
    const x = cx - w / 2, frac = Math.max(0, boss.hp / boss.maxHp); g.save();
    g.fillStyle = "rgb(10,6,16)"; g.beginPath(); g.roundRect(x - 3, y - 3, w + 6, h + 6, 4); g.fill();
    g.fillStyle = "rgb(60,16,26)"; g.beginPath(); g.roundRect(x, y, w, h, 3); g.fill();
    if (frac > 0) { const fw = Math.max(3, Math.trunc(w * frac)); g.fillStyle = boss.phase < 3 ? "rgb(230,40,50)" : "rgb(255,90,30)"; g.beginPath(); g.roundRect(x, y, fw, h, 3); g.fill(); g.fillStyle = "rgb(255,150,150)"; g.beginPath(); g.roundRect(x, y, fw, Math.max(2, Math.trunc(h / 3)), 3); g.fill();
      if (boss.flash > 0.05) { g.fillStyle = `rgba(255,255,255,${0.59 * Math.min(1, boss.flash)})`; g.fillRect(x, y, fw, h); } }
    g.fillStyle = "#fff"; for (const k of [1 / 3, 2 / 3]) g.fillRect(x + Math.trunc(w * k) - 1, y - 4, 2, h + 8);
    g.strokeStyle = "rgb(255,190,190)"; g.lineWidth = 2; g.beginPath(); g.roundRect(x - 2, y - 2, w + 4, h + 4, 4); g.stroke(); g.restore();
    drawText(g, boss.name, cx, y + h + 8, 26, C.WHITE, "midtop"); drawText(g, `PHASE ${boss.phase}/3`, x + w, y + h + 12, 18, C.RED, "topright");
  }
  banner(g) {
    const b = this.waves.banner; if (!b || this.deadT !== null) return; const [text, sub] = b, timer = this.waves.timer;
    const a = Math.max(0, Math.min(1, timer / 0.5, text.startsWith("WAVE ") ? (2.4 - timer) / 0.3 : 1)), col = text === "WARNING" ? C.RED : C.CYAN;
    drawText(g, text, LW / 2, 250, 120, col, "center", a); if (sub) drawText(g, sub, LW / 2, 330, 48, C.YELLOW, "center", a);
  }
}
