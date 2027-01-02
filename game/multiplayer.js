// Online co-op: the host runs the whole battle, the guest sends its controls and draws what the host describes (about 14 times a second).
import { LW, LH } from "../render.js";
import { drawText, rgb, panel, heading } from "./ui.js";
import { cloud } from "./cloud.js";
import { eventsProgress } from "./events.js";
import * as C from "./config.js";
import { Player, Boss } from "./entities.js";
import { GameScene } from "./game.js";
import { Stage, btn, MainMenu } from "./menu.js";
import { Link, newCode, cleanCode, ALPHABET, CODE_LEN } from "./net.js";
import { Encoder, Decoder, PathBuffer, LISTS } from "./netsync.js";

const q = (v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v);
const SOUNDS = new Set(["laser", "hit", "explosion", "big_explosion", "bomb", "pickup", "powerup", "hurt", "combo0", "alarm", "enemy_laser", "warn", "wave"]);
const playerRow = (p) => [q(p.x), q(p.y), q(p.z), q(p.vx), q(p.vy), q(p.rot[0]), q(p.rot[2]), Math.round(p.hp), Math.round(p.maxHp), p.alive ? 1 : 0, q(p.flash), p.bombs, p.power, q(p.inv)];
const readRow = (p, r) => { [p.x, p.y, p.z, p.vx, p.vy, p.rot[0], p.rot[2], p.hp, p.maxHp] = r; p.alive = !!r[9]; p.flash = r[10]; p.bombs = r[11]; p.power = r[12]; p.inv = r[13]; };
const loSafe = (lo) => { try { return JSON.parse(JSON.stringify(lo)); } catch (_) { return null; } };
const friendly = (l) => l?.via || "";

/** Shared pieces of both co-op scenes. */
const Mixin = (Base) => class extends Base {
  constructor(app, link, mateLo) {
    super(app, "endless", 1); this.coop = true; this.link = link; this.mate = new Player(mateLo || app.loadout); this.mate.alive = true; this.allies = [this.mate]; this.paid = true; this.lostT = 0;
    this.player.x = -3; this.mate.x = 3; link.onstate = (s) => { if (s === "lost" || s === "failed") this.lost = true; };
  }
  drawHud(g) {
    super.drawHud(g); const m = this.mate, x = 28, y = 150;
    drawText(g, this.role === "h" ? "PARTNER" : "HOST", x, y, 20, C.GREY); g.fillStyle = "rgba(10,12,34,.7)"; g.fillRect(x, y + 26, 160, 12); g.fillStyle = rgb(m.alive ? C.CYAN : C.RED); g.fillRect(x, y + 26, 160 * Math.max(0, m.hp / m.maxHp), 12);
    if (!m.alive) drawText(g, "DOWN", x + 170, y + 22, 18, C.RED);
    if (!this.player.alive && this.mate.alive) drawText(g, "YOU ARE DOWN - YOUR PARTNER IS STILL FIGHTING", LW / 2, 200, 28, C.RED, "center");
    if (this.lost) drawText(g, "CONNECTION LOST", LW / 2, 140, 40, C.RED, "center");
  }
  touchPause() { if (typeof confirm === "function" && !confirm("Leave the co-op game?")) return; if (this.role === "h") this.finish(); else { try { this.link.send({ t: "bye" }); } catch (_) {} this.finish({ score: this.score, wave: this.stub.wave }); } }
  leave() { try { this.link.send({ t: "bye" }); } catch (_) {} setTimeout(() => this.link.close(), 150); this.audio.stopMusic(); }
};

export class CoopHost extends Mixin(GameScene) {
  constructor(app, link, mateLo) {
    super(app, link, mateLo); this.role = "h"; this.in = { mx: 0, my: 0, f: 0, b: 0 }; this.bombSeen = 0; this.seq = 0; this.sendT = 0; this.enc = new Encoder(); this.ev = []; this.noteT = 0;
    link.onmsg = (m) => { if (m.t === "i") this.in = m; else if (m.t === "bye") { this.mate.alive = false; this.mate.hp = 0; this.toast("PARTNER LEFT", C.RED); this.gone = true; } };
    this.realPlay = app.audio.play.bind(app.audio); this.n = 0; const self = this;
    app.audio.play = (name, ...a) => { self.realPlay(name, ...a); if (SOUNDS.has(name) && self.ev.length < 14) self.ev.push(["a", name, a[0] ?? 1, a[1] ?? 0]); };
    this.link.send({ t: "go", lo: loSafe(app.loadout) });
  }
  boom(pos, size, delay = 0) { super.boom(pos, size, delay); if (this.ev.length < 14) this.ev.push(["b", pos.map(q), size]); }
  toast(text, color, s) { super.toast(text, color, s); this.ev.push(["t", text, color]); }
  hurtMate(dmg) {
    const m = this.mate; if (!m.alive || !m.takeDamage(dmg)) return false; this.fx.burst(m.pos, 25, 16, C.RED, 0.35);
    if (m.hp <= 0) { m.alive = false; this.boom(m.pos, 7); this.boom(m.pos, 9, 0.12); if (!this.player.alive) super.die(); } return true;
  }
  hurtPlayer(dmg, at) { return super.hurtPlayer(dmg, at); }
  die() {
    const p = this.player; if (this.mate.alive) { p.alive = false; this.boom(p.pos, 7); this.boom(p.pos, 9, 0.12); this.fx.burst(p.pos, 50, 30, C.CYAN, 0.4); this.audio.play("big_explosion"); return; }
    super.die();
  }
  mateBomb() {
    const m = this.mate; if (m.bombs <= 0 || !m.alive) return; m.bombs--; this.flash = Math.max(this.flash, 0.6); this.audio.play("bomb");
    this.ring([m.x, m.y, m.z + 6], 80, [255, 120, 220], 1.1); this.ebullets.length = 0; for (const e of [...this.enemies]) if (e.alive) this.damageEnemy(e, 12, e.pos);
  }
  update(dt) {
    dt = Math.min(dt, 0.05); this.paused = false;
    if (this.deadT !== null) { super.update(dt); if (this.over) this.finish(); return; }
    const m = this.mate, i = this.in;
    if (m.alive) { const n0 = this.pbullets.length; m.update(dt, this, [i.mx || 0, i.my || 0], !!i.f); for (let k = n0; k < this.pbullets.length; k++) this.pbullets[k].owner = 2; if ((i.b | 0) > this.bombSeen) { this.bombSeen = i.b; this.mateBomb(); } }
    super.update(dt); this.mateCollide();
    this.sendT -= dt; if (this.sendT <= 0) { this.sendT = 1 / 20; this.snapshot(); }
    if (this.over) this.finish();
  }
  mateCollide() {
    const m = this.mate; if (!m.alive) return;
    for (const b of this.ebullets) if (b.alive && b.dist(m) < b.radius + m.radius) { if (this.hurtMate(b.dmg)) b.alive = false; }
    for (const e of this.enemies) if (e.alive && !(e instanceof Boss) && e.dist(m) < e.radius + m.radius) { if (this.hurtMate(22 * this.diff.dmg)) this.killEnemy(e); }
    for (const pk of this.pickups) if (pk.alive && pk.dist(m) < pk.radius + m.radius + 0.8) {
      pk.alive = false; if (pk.kind === "power") m.power = Math.min(3, m.power + 1); else if (pk.kind === "health") m.hp = Math.min(m.maxHp, m.hp + 35); else m.bombs = Math.min(5, m.bombs + 1); this.audio.play("pickup");
    }
  }
  snapshot() {
    const now = performance.now() / 1000;
    const o = { t: "s", n: ++this.seq, ts: q(now), sc: this.score, st: this.streak, ct: q(this.comboT), w: this.waves.wave, wb: this.waves.banner || null, wt: q(this.waves.timer || 0), pl: [playerRow(this.player), playerRow(this.mate)], ev: this.ev.splice(0), ...this.enc.snapshot(this, now) };
    this.link.send(o);
  }
  finish() { if (this.done) return; this.done = true; this.app.audio.play = this.realPlay; this.link.send({ t: "over", score: this.score, wave: this.waves.wave }); this.app.finishRun(this); this.leave(); this.app.scene = new CoopEnd(this.app, this.score, this.waves.wave, this.app.save.d.coopBest); }
}

export class CoopGuest extends Mixin(GameScene) {
  constructor(app, link, hostLo) {
    super(app, link, hostLo); this.role = "g"; this.mate.x = -3; this.player.x = 3; this.dec = new Decoder(); this.path = new PathBuffer(); this.snap = null; this.sendT = 0; this.bombN = 0; this.stub = { wave: 1, banner: null, timer: 0, state: "run", progress: 0, update() {} }; this.waves = this.stub;
    this.audio.stopMusic(); this.audio.startMusic(); this.last = performance.now(); this.paid = true;
    link.onmsg = (m) => { if (m.t === "s") this.apply(m); else if (m.t === "over") { this.finish(m); } else if (m.t === "bye") { this.finish({ score: this.score, wave: this.stub.wave }); } };
  }
  apply(m) {
    if (m.n < (this.lastSeq || 0)) return; this.lastSeq = m.n; this.score = m.sc; this.streak = m.st; this.comboT = m.ct; this.stub.wave = m.w; this.stub.banner = m.wb; this.stub.timer = m.wt;
    const mr0 = m.pl[0], p = this.player, row = m.pl[1]; const hx = row[0], hy = row[1]; readRowSoft(p, row, hx, hy); readRow(this.mate, mr0);
    if (!p.alive && this.deadT === null) { this.fx.burst(p.pos, 40, 26, C.CYAN, 0.4); }
    this.dec.apply(this, m); const mr = m.pl[0]; this.path.add(performance.now() / 1000, mr[0], mr[1], mr[3], mr[4], m.ts);
    for (const ev of m.ev) {
      if (ev[0] === "b") this.boom(ev[1], ev[2]); else if (ev[0] === "t") this.toasts.push([ev[1], ev[2], 2.2, 2.2]); else if (ev[0] === "a") this.audio.play(ev[1], ev[2], ev[3]);
    }
    this.hadSnap = true;
  }
  update(dt) {
    dt = Math.min(dt, 0.05); this.t += dt; this._dt = dt; this.paused = false; const inp = this.app.input, p = this.player, mv = inp.move();
    for (const ev of inp.events()) if (ev === "bomb") this.bombN++;
    if (p.alive) {                                                   // own shots appear at once; the host still decides what they hit
      const n0 = this.pbullets.length; p.update(dt, this, mv, inp.firing());
      for (let k = n0; k < this.pbullets.length; k++) { this.pbullets[k].owner = 2; this.pbullets[k]._local = true; }
    } else { p.vx = p.vy = 0; }
    for (const b of this.pbullets) if (b._local && b.alive) {
      b.update(dt, this); for (const e of this.enemies) { const dx = e.x - b.x, dy = e.y - b.y, dz = e.z - b.z, r = (e.radius || 1.5) + b.radius; if (dx * dx + dy * dy < r * r && Math.abs(dz) < r + 6 && !b.pierce) { b.alive = false; break; } }
    }
    this.mate.age += dt; this.mate.inv = Math.max(0, this.mate.inv - dt); this.mate.flash = Math.max(0, this.mate.flash - dt * 6);
    this.dec.advance(dt); for (const name of LISTS) if (this[name].some((e) => !e.alive)) this[name] = this[name].filter((e) => e.alive);
    const mp = this.path.get(performance.now() / 1000); if (mp) { this.mate.x = mp[0]; this.mate.y = mp[1]; }
    if (this.stub.timer > 0) this.stub.timer -= dt;
    this.sendT -= dt; if (this.sendT <= 0) { this.sendT = 1 / 20; this.link.send({ t: "i", mx: q(mv[0]), my: q(mv[1]), f: inp.firing() && p.alive ? 1 : 0, b: this.bombN }); }
    this.updateFx(dt); this.syncBg();
  }
  collide() {}
  finish(m) { if (this.done) return; this.done = true; this.audio.stopMusic(); this.link.close(); this.app.scene = new CoopEnd(this.app, m.score ?? this.score, m.wave ?? this.stub.wave, null); }
  leave() { super.leave(); }
}
function readRowSoft(p, r, hx, hy) {                       // the guest's own ship is moved by its own controls; the host's version only nudges it
  const dx = hx - p.x, dy = hy - p.y; if (dx * dx + dy * dy > 16) { p.x = hx; p.y = hy; } else { p.x += dx * 0.08; p.y += dy * 0.08; }
  [p.z, ] = [r[2]]; p.hp = r[7]; p.maxHp = r[8]; p.alive = !!r[9]; p.flash = Math.max(p.flash, r[10] * 0.5); p.bombs = r[11]; p.power = r[12]; p.inv = r[13];
}

// ------------------------------------------------------------------ screens
class Base {
  constructor(app) { this.app = app; this.st = new Stage(app); }
  update(dt) { this.st.update(dt); this.keys(this.app.input.pressed.splice(0)); }
  keys() {}
  draw() { this.st.draw(-8, 0.5); }
  head(g, t, sub) { g.clearRect(0, 0, LW, LH); g.fillStyle = "rgba(0,0,12,.4)"; g.fillRect(0, 0, LW, LH); heading(g, t, LW / 2, 16, 76); if (sub) drawText(g, sub, LW / 2, 116, 26, C.GREY, "center"); }
}

export class MultiplayerMenu extends Base {
  constructor(app) { super(app); this.note = ""; }
  keys(k) { if (k.includes("Escape")) this.app.scene = new MainMenu(this.app); }
  join() {
    const raw = typeof prompt === "function" ? prompt("Enter the 6-letter room code from your friend:") : ""; const code = cleanCode(raw);
    if (code.length === CODE_LEN) this.app.scene = new Joining(this.app, code); else if (raw) this.note = "That code does not look right.";
  }
  drawHud(g) {
    const p = this.app.pointer; this.head(g, "CO-OP ONLINE", "Two pilots, one battle. Play with a friend anywhere.");
    const x = LW / 2 - 200; panel(g, x - 40, 230, 480, 320, 22);
    if (btn(g, p, "HOST A GAME", x, 262, 400, 64)) this.app.scene = new HostLobby(this.app);
    if (btn(g, p, "JOIN WITH A CODE", x, 346, 400, 64)) this.join();
    if (btn(g, p, "BACK", x, 446, 400, 56)) this.app.scene = new MainMenu(this.app);
    if (this.note) drawText(g, this.note, LW / 2, 540, 24, C.RED, "center");
    drawText(g, "Needs an internet connection. No account or setup.", LW / 2, LH - 60, 20, C.GREY, "center", 1, "small"); p.clicked = false;
  }
}

export class HostLobby extends Base {
  constructor(app) {
    super(app); this.code = newCode(); this.link = new Link(this.code, "h"); this.mateInfo = null; this.t = 0;
    this.link.onmsg = (m) => { if (m.t === "hello") { this.mateInfo = m; this.link.send({ t: "welcome", name: window.pilot?.name || "Pilot" }); } else if (m.t === "bye") this.mateInfo = null; };
  }
  keys(k) { if (k.includes("Escape")) this.back(); else if (k.includes("Enter") && this.mateInfo) this.begin(); }
  back() { this.link.close(); this.app.scene = new MultiplayerMenu(this.app); }
  begin() { this.link.onmsg = () => {}; this.app.loadout = this.app.loadout; this.app.scene = new CoopHost(this.app, this.link, this.mateInfo.lo); }
  drawHud(g) {
    const p = this.app.pointer, l = this.link; this.head(g, "HOST A GAME", "Give this code to your friend");
    panel(g, LW / 2 - 330, 170, 660, 140, 22, "rgba(255,220,60,.5)"); drawText(g, this.code.split("").join(" "), LW / 2, 242, 120, C.YELLOW, "center");
    const st = l.state === "ready" ? (this.mateInfo ? `${(this.mateInfo.name || "Pilot").toUpperCase()} HAS JOINED` : "WAITING FOR YOUR FRIEND...") : l.state === "failed" ? "COULD NOT REACH THE ONLINE RELAY. CHECK YOUR CONNECTION." : "CONNECTING...";
    drawText(g, st, LW / 2, 380, 34, this.mateInfo ? C.GREEN : l.state === "failed" ? C.RED : C.WHITE, "center");
    if (l.state === "ready") drawText(g, `Connected via ${friendly(l)}`, LW / 2, 430, 20, C.GREY, "center", 1, "small");
    if (btn(g, p, "START", LW / 2 - 200, 480, 190, 56, !!this.mateInfo)) this.begin();
    if (btn(g, p, "BACK", LW / 2 + 10, 480, 190, 56)) this.back(); p.clicked = false;
  }
}

export class Joining extends Base {
  constructor(app, code) {
    super(app); this.code = code; this.link = new Link(code, "g"); this.msg = "CONNECTING..."; this.t = 0; this.sent = 0; this.err = false;
    this.link.onmsg = (m) => {
      if (m.t === "welcome") this.msg = "CONNECTED - WAITING FOR THE HOST TO START";
      else if (m.t === "go") { this.link.onmsg = () => {}; this.app.scene = new CoopGuest(this.app, this.link, m.lo); }
    };
  }
  keys(k) { if (k.includes("Escape")) this.back(); }
  back() { this.link.close(); this.app.scene = new MultiplayerMenu(this.app); }
  update(dt) {
    super.update(dt); this.t += dt;
    if (this.link.state === "ready" && this.t - this.sent > 1.5 && this.msg.startsWith("CONNECT") && this.sent < 40) { this.sent = this.t; this.link.send({ t: "hello", name: window.pilot?.name || "Pilot", lo: loSafe(this.app.loadout) }); }
    if (this.link.state === "ready" && this.msg.startsWith("CONNECT") && this.t - (this.swT || 0) > 7 && this.sent > 0) { this.swT = this.t; this.sent = 0; this.link.cycle(); }
    if (this.link.state === "failed") { this.msg = "COULD NOT REACH THE ONLINE RELAY. CHECK YOUR CONNECTION."; this.err = true; }
    else if (this.t > 25 && this.msg === "CONNECTING...") { this.msg = "NO ONE ANSWERED. CHECK THE CODE AND THAT YOUR FRIEND IS HOSTING."; this.err = true; }
  }
  drawHud(g) {
    const p = this.app.pointer; this.head(g, "JOINING", `Room ${this.code.split("").join(" ")}`); drawText(g, this.msg, LW / 2, 300, 32, this.err ? C.RED : C.WHITE, "center");
    if (btn(g, p, "BACK", LW / 2 - 100, 450, 200, 56)) this.back(); p.clicked = false;
  }
}

export class CoopEnd extends Base {
  constructor(app, score, wave) {
    super(app); this.score = score; this.wave = wave; const sv = app.save; sv.d.coopBest = Math.max(sv.d.coopBest || 0, score); this.earned = sv.earn(score, 1); cloud.submit("coop", score); eventsProgress(app, "coop", score); app.audio.stopMusic(); app.audio.play("gameover");
  }
  keys(k) { if (k.includes("Enter") || k.includes("Escape")) this.app.menu(); }
  drawHud(g) {
    const p = this.app.pointer; this.head(g, "MISSION OVER"); panel(g, LW / 2 - 400, 180, 800, 290, 22); drawText(g, `TEAM SCORE ${this.score.toLocaleString("en-US")}`, LW / 2, 220, 56, C.CYAN, "center");
    drawText(g, `WAVE ${this.wave}    +${this.earned} CREDITS    BEST ${(this.app.save.d.coopBest || 0).toLocaleString("en-US")}`, LW / 2, 300, 28, C.PURPLE, "center");
    if (btn(g, p, "MAIN MENU", LW / 2 - 150, 400, 300, 58)) this.app.menu(); p.clicked = false;
  }
}
