// Port of starfury/story.py + allies.py: the cast, the mission director and the 22 story missions, plus the friendly ships
// (wingmen, escorted freighters), rescue pods and the raiders that hunt the convoy.
// A mission is a generator. It `yield`s to wait: a number waits that many seconds, a function waits until it returns true,
// and null/undefined waits one frame. The Director runs it from GameScene each frame, so a mission reads like a script.
import * as C from "./config.js";
import { Entity, Fighter, PlayerBullet, Boss, Pickup, exhaust, nozzles, shipMatrix } from "./entities.js";
import { WaveManager } from "./waves.js";
import { uniform, clamp, rotX, rotY, mul3 } from "./util.js";

export const STORY_MISSIONS = 22;
export const UNLOCK_AFTER = 6;                 // Endless and Co-op open after this many story missions (the PC rule)

// callsign -> [full name, colour]
export const CAST = {
  ROOK: ["Rook (you)", [120, 235, 255]], COMMAND: ["Commander Vasquez", [130, 190, 255]], CHIEF: ["Chief Okafor", [255, 170, 80]], NOVA: ["Lt. Nair", [255, 120, 200]],
  TANK: ["Sgt. Halvorsen", [120, 255, 150]], PETROV: ["Dr. Petrov", [255, 230, 110]], MBEKI: ["Captain Mbeki", [190, 220, 170]], DRAX: ["General Drax", [255, 80, 80]], RADIO: ["Radio", [170, 170, 200]],
};

// ------------------------------------------------------------------ save progress (same rules as save.py)
export const missionOpen = (save, n) => n >= 1 && n <= Math.min(STORY_MISSIONS, (save.d.story || 0) + 1);
export function completeMission(save, n, score) {
  if (!missionOpen(save, n)) return;
  const d = save.d; d.story = Math.max(d.story || 0, n); d.story_best ??= {}; const k = String(n); d.story_best[k] = Math.max(d.story_best[k] || 0, Math.trunc(score)); save.save();
}

export class Line { constructor(who, text, dur) { this.who = who; this.text = text; this.dur = dur; this.t = 0; this.started = false; this.done = false; } }

/** Stands in for the wave manager in Story mode (the director spawns everything). */
export class NullWaves { constructor(n) { this.wave = n; this.state = "run"; this.timer = 0; this.progress = 0; this.banner = null; this.finished = false; } update() {} }

// ------------------------------------------------------------------ friendly ships and pods (allies.py)
export class Ally extends Entity {
  /** kind: 'wingman' (flies with you and shoots, cannot die), 'freighter' (a ship you protect). */
  constructor(kind, name, x, y, z, color = [90, 255, 150], hp = 300, slot = 0) {
    super(x, y, z); this.kind = kind; this.name = name; this.color = color; this.hp = this.maxHp = hp; this.radius = kind === "wingman" ? 1.2 : 7.0; this.slot = slot;
    this.cool = uniform(0.2, 0.8); this.target = null; this.home = [x, y, z]; this.vulnerable = kind !== "wingman"; this.model = 3; this.calm = 0;
  }
  update(dt, g) {
    this.age += dt; this.flash = Math.max(0, this.flash - dt * 6);
    if (this.kind === "wingman") this._wing(dt, g);
    else {
      this.calm += dt;
      if (this.calm > 6 && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + 4 * dt);       // crew patch the hull when it is quiet
      this.y = this.home[1] + Math.sin(this.age * 0.5) * 0.6; this.x = this.home[0] + Math.sin(this.age * 0.23 + this.slot) * 1.5;
    }
  }
  _pick(g) {
    let best = null, bd = 1e9;
    for (const e of g.enemies) if (e.alive && e.z > 14 && e.z < 110 && Math.abs(e.x - this.x) < 30) {
      const d = Math.abs(e.x - this.x) + Math.abs(e.z - this.z) * 0.4 + (e.kind === "asteroid" ? 25 : e.kind === "fighter" ? -30 : 0);
      if (d < bd) { best = e; bd = d; }
    }
    return best;
  }
  _wing(dt, g) {
    const p = g.player; if (this.target === null || !this.target.alive || this.target.z < 8) this.target = this._pick(g);
    const side = this.slot % 2 === 0 ? -1 : 1, hx = p.x * 0.4 + side * (7 + 2 * (this.slot >> 1)), hy = p.y * 0.4 + 1.5 + 0.8 * (this.slot >> 1) + Math.sin(this.age * 1.3 + this.slot) * 0.8;
    let tx = hx, ty = hy; if (this.target) { tx = hx * 0.4 + this.target.x * 0.6; ty = hy * 0.4 + this.target.y * 0.6; }
    tx = clamp(tx, -C.PLAY_X, C.PLAY_X); ty = clamp(ty, -C.PLAY_Y, C.PLAY_Y); const k = Math.min(1, 2.2 * dt);
    this.vx += ((tx - this.x) * 2 - this.vx) * k; this.vy += ((ty - this.y) * 2 - this.vy) * k; this.x += this.vx * dt; this.y += this.vy * dt;
    this.z += (this.home[2] + 3 * Math.sin(this.age * 0.7 + this.slot) - this.z) * Math.min(1, dt); this.rot[2] = -this.vx * 0.045; this.cool -= dt;
    if (this.target && this.cool <= 0) {
      this.cool = uniform(0.35, 0.7); const b = new PlayerBullet(this.x, this.y, this.z + 2); const t = Math.max(0.1, (this.target.z - b.z) / b.vz);
      b.vx = (this.target.x - this.x) / t; b.vy = (this.target.y - this.y) / t; g.pbullets.push(b); g.audio.play("laser", 0.22, clamp(this.x / C.PLAY_X, -1, 1));
    }
  }
  hit(dmg) { if (!this.vulnerable) return false; this.hp -= dmg; this.flash = 1; this.calm = 0; return this.hp <= 0; }
  draw(r) {
    if (this.kind === "wingman") {
      const bank = clamp(this.rot[2] * 0.55, -0.6, 0.6);
      exhaust(r, this.pos, nozzles(bank, 0), this.age, 1.1, this.color, this.slot * 1.7);
      r.addMesh("player", this.x, this.y, this.z, shipMatrix(bank, 0), 1, { flash: this.flash });
    } else {                                                           // the freighters are the boss hulls (models 0 and 1), a little larger
      const fl = 0.6 + 0.2 * Math.sin(this.age * 3), m = { 0: 0, 1: 1, 2: 0, 3: 1 }[this.model];
      r.addGlow(this.color, this.x, this.y, this.z - 6, 7.0, 0.16 * fl);
      r.addMesh("boss" + m, this.x, this.y, this.z, mul3(rotX(-0.35), rotY(Math.PI)), 1.75 * 1.15, { flash: this.flash });
    }
  }
}

/** A raider that goes after the escorted ship (or the player when there is nothing to escort). */
export class Striker extends Fighter {
  constructor(x, y, z, g) { super(x, y, z, g); this.hover = uniform(10, 22); this.score = 300; }
  update(dt, g) {
    const tgt = g.allies.find((a) => a.vulnerable && a.alive); if (!tgt) return super.update(dt, g);
    this.move(dt); const stop = tgt.z + this.hover;
    if (this.z > stop + 6) this.vz = -38;
    else {
      this.vz = (stop - this.z) * 0.8;
      this.vx += (clamp((tgt.x - this.x + Math.sin(this.age) * 6) * 0.7, -9, 9) - this.vx) * Math.min(1, 2 * dt); this.vy += (clamp((tgt.y - this.y) * 0.7, -5, 5) - this.vy) * Math.min(1, 2 * dt);
      this.shootT -= dt;
      if (this.shootT <= 0) { this.shootT = this.interval * 1.2; g.enemyShot(this.pos, [tgt.x + uniform(-3, 3), tgt.y + uniform(-1, 1), tgt.z], 40); }
    }
    this.rot[2] = -this.vx * 0.05;
  }
}

/** A rescue pod. Fly into it to pick up the survivor. */
export class Pod extends Entity {
  constructor(x, y, z) { super(x, y, z); this.kind = "pod"; this.radius = 1.3; this.vz = -13; this.vx = uniform(-0.8, 0.8); }
  update(dt) { this.move(dt); if (this.z < C.DESPAWN_Z) this.alive = false; }
  draw(r) {
    const k = 0.7 + 0.3 * Math.sin(this.age * 6);
    r.addGlow([60, 255, 200], this.x, this.y, this.z, 3.4, k); r.addGlow([255, 255, 255], this.x, this.y, this.z, 1.2, 0.95); r.addGlow([60, 200, 255], this.x, this.y, this.z, 6 + Math.sin(this.age * 3), 0.3);
  }
}

// ------------------------------------------------------------------ the director
export class Director {
  constructor(game, number) {
    this.g = game; this.number = number; this.mission = MISSIONS[number - 1]; this.t = 0; this.pending = []; this.lines = []; this.cur = null; this.gap = 0;
    this.objective = ""; this.counter = null; this.timer = null; this.radarOn = true; this.jam = 0; this.podsGot = 0; this.podsLost = 0; this.bgN = 1 + this.mission.bg * C.WAVES_PER_STAGE;
    this.finished = false; this.failed = null; this.titleT = 4.2; this._wait = null; this._gen = this.mission.fn(this); this._stub = { g: game };
  }
  // ---- talking
  /** Queue a subtitle. `yield d.say(...)` waits for it to finish; without yield the script carries on. */
  say(who, text, secs = null) { const ln = new Line(who, text, secs || Math.max(2.4, 0.9 + text.length * 0.052)); this.lines.push(ln); return () => ln.done; }
  talkDone() { return !this.lines.length && this.cur === null; }
  // ---- objectives
  obj(text) { this.objective = text; this.g.audio.play("select", 0.5); }
  scene(key) { this.bgN = 1 + key * C.WAVES_PER_STAGE; }
  // ---- spawning
  spawn(items, delay = 0) { for (const [dt, fn] of items) this.pending.push([this.t + delay + dt, fn]); this.pending.sort((a, b) => a[0] - b[0]); }
  form(kind, n, delay = 0) { n = Math.trunc(n * 1.4 + 0.5); this.spawn(WaveManager.prototype["_" + kind].call(this._stub, n), delay); }   // story waves are bigger than the numbers in the script
  strikers(n, delay = 0) { n = Math.trunc(n * 1.4 + 0.5); const g = this.g; this.spawn(Array.from({ length: n }, (_, i) => [i * 1.1, () => new Striker(uniform(-12, 12), uniform(-4, 5), C.SPAWN_Z, g)]), delay); }
  boss(tier) { this.spawn([[0.5, () => new Boss(tier, this.g)]]); }
  pods(n, gap = 3.2) { const g = this.g; this.spawn(Array.from({ length: n }, (_, i) => [i * gap, () => new Pod(uniform(-9, 9), uniform(-3, 4), C.SPAWN_Z, g)])); }
  supply(n = 1, kinds = ["health", "power", "bomb"]) {
    n = n > 1 ? Math.max(1, n - 1) : n;                                   // fewer drops than before
    for (let i = 0; i < n; i++) this.g.pickups.push(new Pickup(uniform(-8, 8), uniform(-3, 3), 90 + i * 14, kinds[i % kinds.length]));
  }
  clear() { return () => !this.pending.length && !this.g.enemies.some((e) => e.alive); }
  wingmen(...names) {
    for (const n of names) {
      const have = this.g.allies.filter((a) => a.kind === "wingman"), a = new Ally("wingman", n, this.g.player.x + (have.length % 2 === 0 ? -8 : 8), 1.0, 30.0, CAST[n][1], 300, have.length);
      a.home = [a.x, a.y, 26 + 3 * have.length]; this.g.allies.push(a);
    }
  }
  dismiss(name) { for (const a of this.g.allies) if (a.name === name) a.alive = false; }
  freighter(name, hp = 320, { model = 3, color = [90, 255, 150], x = 0, y = 1.5, z = 52 } = {}) { const a = new Ally("freighter", name, x, y, z, color, hp, this.g.allies.length); a.model = model; this.g.allies.push(a); return a; }
  /** Hold on for `secs` seconds while `make()` keeps sending raiders. */
  *protect(secs, make, every = [3, 5]) {
    every = [every[0] * 0.72, every[1] * 0.72];                           // raiders come more often
    const end = this.t + secs; let nxt = this.t;
    while (this.t < end) { if (this.t >= nxt) { make(); nxt = this.t + uniform(every[0], every[1]); } this.timer = end - this.t; yield null; }
    this.timer = null;
  }
  /** Pods drift in; collect at least `need` of them. */
  *rescue(n, need, gap = 3.2) {
    this.podsGot = this.podsLost = 0; this.pods(n, gap);
    while (this.podsGot + this.podsLost < n) { this.counter = ["SURVIVORS", this.podsGot, n]; yield null; }
    this.counter = null;
    if (this.podsGot < need) { this.fail("Too many survivors were lost."); yield 99.0; }
  }
  fail(why) { if (!this.failed && !this.finished) this.failed = why; }

  // ---- update
  update(dt) {
    const g = this.g; this.t += dt; this.titleT = Math.max(0, this.titleT - dt);
    while (this.pending.length && this.pending[0][0] <= this.t) { const obj = this.pending.shift()[1](); (obj instanceof Pod ? g.pods : g.enemies).push(obj); }
    if (this.cur === null) {                                              // subtitles
      this.gap = Math.max(0, this.gap - dt);
      if (this.lines.length && this.gap <= 0 && this.titleT < 1.5) { this.cur = this.lines.shift(); g.audio.play("move", 0.35); }
    } else { this.cur.t += dt; if (this.cur.t >= this.cur.dur) { this.cur.done = true; this.cur = null; this.gap = 0.2; } }
    for (const a of g.allies) if (a.vulnerable && a.alive && a.hp <= 0) this.fail(`${a.name} was destroyed.`);
    this.jam = Math.max(0, this.jam - dt);
    if (this.finished || this.failed) return;
    for (;;) {                                                            // the script
      const w = this._wait;
      if (typeof w === "number") { this._wait = w - dt; if (this._wait > 0) return; dt = 0; }
      else if (typeof w === "function") { if (!w()) return; }
      if (this.titleT > 1.0 && w == null && this.t < 3.0) return;         // let the title card play first
      const r = this._gen.next();
      if (r.done) {
        if (this.talkDone()) this.finished = true; else { this._wait = () => this.talkDone(); this._gen = { next: () => ({ done: true }) }; continue; }
        return;
      }
      this._wait = r.value ?? null; if (this._wait === null) return;
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// THE STORY.  Earth is attacked by the Invaders. They came through a gate beyond Neptune. You fly from Earth out to the
// gate, planet by planet, and close it. Chapters: Earth (1-2), Moon (3-4), Mars (5-7), Asteroid Belt (8-9), Jupiter (10-12),
// Saturn (13-15), Neptune (16-18), Deep Space (19-22).
// ---------------------------------------------------------------------------------------------------------------------
function* m1(d) { // EARTH: first flight
  d.scene(0);
  yield d.say("COMMAND", "Rook, this is Command. Enemy ships are coming toward Earth. You are our pilot in the air. Launch now.");
  yield d.say("ROOK", "Copy, Command. Launching.");
  d.obj("Fly with the arrow keys or WASD. Hold SPACE to fire.");
  yield d.say("COMMAND", "First, practice. Shoot the rocks ahead.");
  d.form("rocks", 4);
  yield d.clear();
  yield d.say("COMMAND", "Good. Now ships that move. Shoot them and dodge their fire.");
  d.form("line", 5);
  yield 6.0;
  d.form("vee", 5);
  yield d.clear();
  yield d.say("CHIEF", "Bombs are on the B key. Use them when there are too many ships.");
  yield 2.0;
  d.say("COMMAND", "Enemy ships are here. They are not training drones. Fight!");
  d.obj("The Invaders are attacking. Destroy them.");
  d.supply(2);
  d.strikers(3);
  d.form("line", 6, 4);
  yield d.clear();
  yield d.say("COMMAND", "That was only their first group. More are coming. We will meet them in orbit.");
}

function* m2(d) { // EARTH ORBIT: stop the bombers
  d.scene(0);
  yield d.say("COMMAND", "Rook, bombers are heading for Earth's cities. Fighters are escorting them. Shoot the bombers before they get close.");
  d.obj("Destroy the BOMBERS before they reach Earth.");
  d.supply(1);
  d.form("bombers", 3);
  d.strikers(2, 3);
  yield d.clear();
  yield d.say("NOVA", "Lieutenant Nair, joining you. Call me Nova. I will fly on your wing.");
  d.wingmen("NOVA");
  d.obj("More bombers. Hold the line with Nova.");
  d.form("bombers", 3);
  d.form("vee", 6, 4);
  d.strikers(3, 6);
  yield d.clear();
  d.supply(2);
  d.form("interceptors", 5);
  d.form("bombers", 4, 5);
  d.form("snake", 8, 8);
  yield d.clear();
  yield d.say("COMMAND", "The bombers are down. Earth is safe for now. Next stop: the Moon.");
}

function* m3(d) { // MOON: rescue the miners
  d.scene(1);
  yield d.say("CHIEF", "Rook, the Invaders hit the mining crews on the Moon. Their pods are drifting through the rock field.");
  yield d.say("COMMAND", "Pick up as many pods as you can. We need at least five people alive.");
  d.obj("Fly into the rescue pods. Shoot the rocks that block you.");
  d.form("rocks", 8);
  yield 5;
  yield* d.rescue(8, 5, 4.0);
  yield d.say("CHIEF", "Pods are aboard. But the Invaders are coming back for them.");
  d.obj("The Invaders are back. Clear them out.");
  d.supply(2);
  d.strikers(3);
  d.form("snake", 8, 3);
  d.form("rocks", 6, 6);
  yield d.clear();
  d.form("vee", 7);
  d.strikers(4, 4);
  yield d.clear();
  yield d.say("COMMAND", "The survivors are safe. They say the Invaders came through a gate far out, past Neptune. We must close it.");
}

function* m4(d) { // MOON: the blockade and General Drax
  d.scene(1);
  d.wingmen("NOVA", "TANK");
  yield d.say("COMMAND", "The Invaders have blocked the way to Mars around the Moon. Break the blockade.");
  yield d.say("TANK", "Sergeant Halvorsen. Call me Tank. I will cover your back.");
  d.obj("Break the blockade.");
  d.supply(1);
  for (let i = 0; i < 3; i++) {
    d.strikers(3, 0);
    d.form("vee", 6, 2);
    yield d.clear();
    if (i === 1) {
      yield d.say("DRAX", "I am General Drax. This sky is ours now. Go home.");
      yield d.say("COMMAND", "Drax leads the Invaders. He is coming here himself.");
    }
  }
  d.supply(3);
  d.obj("General Drax's ship is here. Destroy it.");
  d.boss(1);
  yield d.clear();
  yield d.say("TANK", "His ship is down. The way to Mars is open.");
  yield d.say("COMMAND", "Drax got away in a small ship. He will be back. Go to Mars.");
}

function* m5(d) { // MARS: the radar is jammed
  d.scene(3);
  d.wingmen("NOVA", "TANK");
  d.jam = 0;
  yield d.say("COMMAND", "Rook, the Invaders are jamming our radar over Mars. The Chief needs about a minute and a half to fix it.");
  d.radarOn = false;
  d.obj("Radar is down. Survive until it comes back.");
  yield* d.protect(55, () => (d.form("vee", 6), d.strikers(1)), [5, 7]);
  yield d.say("NOVA", "I cannot tell which ships are enemies. Shoot what is in front of you.");
  yield* d.protect(45, () => (d.strikers(2), d.form("snake", 8)), [5, 7]);
  d.radarOn = true;
  d.supply(2);
  yield d.clear();
  yield d.say("CHIEF", "Radar is back. Good work.");
  yield d.say("COMMAND", "Dr. Petrov is on Mars. He studied the Invaders' gate. We must bring him to safety.");
}

function* m6(d) { // MARS: clear the canyon defences
  d.scene(3);
  d.wingmen("NOVA", "TANK");
  yield d.say("PETROV", "This is Dr. Petrov, inside the Mars base. I know how the gate works and how to close it. The Invaders have gun nests in the canyons around me.");
  yield d.say("COMMAND", "Rook, clear the canyons. Without Petrov we cannot close the gate.");
  d.obj("Clear the canyon defences. Watch out for rocks.");
  d.form("rocks", 5);
  yield 8;
  for (let i = 0; i < 3; i++) {
    d.strikers(2 + i);
    d.form("rocks", 4 + i * 2, 2);
    d.form("snipers", 2 + i, 5);
    d.form("vee", 5 + i, 8);
    yield d.clear();
    if (i === 0) {
      yield d.say("PETROV", "Good. Two more nests. They have snipers on the ridge.");
    }
  }
  d.supply(3);
  d.obj("A heavy ship is coming. Destroy it.");
  yield d.say("NOVA", "Big ship ahead. Everyone move!");
  d.boss(2);
  yield d.clear();
  yield d.say("PETROV", "The canyons are clear. Thank you. I am sending my plan to Command now.");
}

function* m7(d) { // MARS ORBIT: protect Command One
  d.scene(3);
  d.wingmen("NOVA", "TANK");
  d.freighter("COMMAND ONE", 520, { model: 1, color: [130, 190, 255], z: 56 });
  yield d.say("COMMAND", "Petrov's plan needs our carrier, Command One, to reach the Asteroid Belt. The Invaders know it.");
  d.obj("Protect COMMAND ONE.");
  yield* d.protect(60, () => (d.strikers(3), d.form("vee", 6)), [4, 6]);
  yield d.say("TANK", "Heavy ships! Four of them!");
  yield* d.protect(50, () => (d.strikers(3), d.form("snake", 9)), [4, 6]);
  d.supply(3);
  yield d.clear();
  yield d.say("DRAX", "You cannot protect everything. Meet my battleship.");
  d.obj("Drax's battleship has arrived. Destroy it.");
  d.boss(3);
  yield d.clear();
  yield d.say("TANK", "Rook, I will hold them here while Command One jumps. Go. That is an order.");
  yield d.say("NOVA", "Tank, no!");
  yield d.say("TANK", "Take care of her, Nova. Go!");
  yield d.say("COMMAND", "Jumping in three. Two. Rook, I am sorry.");
  d.dismiss("TANK");
}

function* m8(d) { // ASTEROID BELT: survivors in the dust
  d.scene(1);
  d.wingmen("NOVA");
  d.radarOn = false;
  yield d.say("COMMAND", "We are in the Asteroid Belt. The dust blocks the radar for us and for the Invaders.");
  yield d.say("CHIEF", "Our beacons found ships from the Mars fight drifting here. About eight pods.");
  d.obj("Collect the survivors. The radar is blind in here.");
  d.form("rocks", 6);
  yield* d.rescue(8, 5, 4.0);
  yield d.say("NOVA", "Contacts! They followed the beacon!");
  d.obj("Ambush. Survive.");
  d.supply(2);
  yield* d.protect(60, () => (d.strikers(3), d.form("vee", 6)), [4, 6]);
  yield d.clear();
  d.radarOn = true;
  yield d.say("PETROV", "The gate is fed by a big ship far out. If we find it, we can break the gate. Let me scan the Invader fleet.");
}

function* m9(d) { // ASTEROID BELT: Petrov scans the fleet
  d.scene(1);
  d.wingmen("NOVA");
  d.freighter("PETROV SHUTTLE", 380, { model: 2, color: [255, 230, 110] });
  yield d.say("PETROV", "To scan the Invader fleet I must fly through the belt. I need cover.");
  d.obj("Cover the PETROV SHUTTLE while it scans.");
  yield* d.protect(60, () => (d.strikers(3), d.form("snake", 8)), [4, 6]);
  yield d.say("PETROV", "Scan is thirty percent. Keep them off me!");
  yield* d.protect(60, () => (d.strikers(3), d.form("vee", 7), d.form("interceptors", 3)), [4, 6]);
  yield d.say("PETROV", "Almost done. Do not let anything reach me.");
  d.supply(3);
  yield d.clear();
  yield d.say("DRAX", "You will not leave the belt alive!");
  d.obj("Drax is back with a new ship.");
  d.boss(4);
  yield d.clear();
  yield d.say("PETROV", "Scan complete. Their fleet is gathering around Jupiter. Their big ships stay behind a ring of guns.");
}

function* m10(d) { // JUPITER: break the defence line
  d.scene(2);
  d.wingmen("NOVA");
  yield d.say("COMMAND", "Every ship we have is following you to Jupiter. This is our best chance.");
  yield d.say("CHIEF", "I put a new gun on your wing. Use it well.");
  d.supply(1, ["power"]);
  d.obj("Break through the defence line.");
  for (let i = 0; i < 3; i++) {
    d.strikers(3 + i);
    d.form("vee", 6 + i, 2);
    d.form("snake", 8, 6);
    yield d.clear();
    if (i === 0) {
      yield d.say("NOVA", "First line is down. More are coming.");
    }
  }
  d.supply(3);
  d.obj("The guard ship is here. Destroy it.");
  d.boss(5);
  yield d.clear();
  yield d.say("COMMAND", "The line is broken. Keep going.");
}

function* m11(d) { // JUPITER: hold until the drive is ready
  d.scene(2);
  d.wingmen("NOVA");
  d.freighter("COMMAND ONE", 800, { model: 1, color: [130, 190, 255], z: 56 });
  yield d.say("COMMAND", "Command One cannot jump until its drive is ready. Hold them off for ninety seconds.");
  d.obj("Hold the line until the drive is ready.");
  yield* d.protect(50, () => (d.strikers(3), d.form("vee", 7)), [4, 5]);
  yield d.say("CHIEF", "Drive is at forty percent. Keep going!");
  yield* d.protect(50, () => (d.strikers(4), d.form("snake", 9), d.form("interceptors", 3)), [3.5, 5]);
  yield d.say("CHIEF", "Seventy percent!");
  d.supply(3);
  yield* d.protect(40, () => (d.strikers(4), d.form("vee", 8)), [3.5, 5]);
  yield d.clear();
  d.obj("Two heavy ships. Destroy them.");
  d.boss(6);
  d.boss(7);
  yield d.clear();
  yield d.say("COMMAND", "The drive is ready. We jump when you say, Rook.");
}

function* m12(d) { // JUPITER: the Invader flagship
  d.scene(2);
  d.wingmen("NOVA");
  yield d.say("COMMAND", "The Invader flagship is straight ahead. If it falls, their fleet around Jupiter falls with it.");
  d.obj("Destroy the escort fighters first.");
  d.supply(2);
  for (let i = 0; i < 2; i++) {
    d.strikers(4);
    d.form("vee", 8, 2);
    d.form("snake", 10, 6);
    yield d.clear();
  }
  yield d.say("DRAX", "Enough. Flagship, open fire!");
  d.supply(3);
  d.obj("Destroy the Invader FLAGSHIP.");
  d.boss(9);
  yield d.clear();
  yield d.say("DRAX", "Impossible. I will find you at the gate.");
  yield d.say("COMMAND", "Jupiter is ours. Saturn is next, then Neptune and the gate.");
}

function* m13(d) { // SATURN: the relay station
  d.scene(2);
  d.wingmen("NOVA");
  yield d.say("COMMAND", "The Invaders have a relay near Saturn's rings. It calls their ships through the gate. Destroy it.");
  d.obj("Clear the way to the relay.");
  for (let i = 0; i < 3; i++) {
    d.strikers(2 + i);
    d.form("vee", 6, 2);
    d.form("rocks", 4, 5);
    yield d.clear();
  }
  d.supply(2);
  d.obj("The relay guard ship is here.");
  d.boss(5);
  yield d.clear();
  yield d.say("NOVA", "The relay is destroyed. Fewer ships will come through the gate now.");
}

function* m14(d) { // SATURN: ice hauler through the rings
  d.scene(2);
  d.wingmen("NOVA");
  d.freighter("ICE HAULER", 450, { model: 3, color: [160, 220, 255] });
  d.radarOn = false;
  yield d.say("MBEKI", "This is the Ice Hauler. I carry fuel for the whole fleet. I must cross Saturn's rings.");
  yield d.say("COMMAND", "Radar is jammed here. Keep the Hauler alive by eye.");
  d.obj("Protect the ICE HAULER through the rings.");
  yield* d.protect(45, () => (d.form("rocks", 8), d.strikers(2), d.form("snipers", 2)), [4, 6]);
  yield d.say("NOVA", "The ice is moving fast. Watch out!");
  yield* d.protect(50, () => (d.form("rocks", 10), d.strikers(3), d.form("snake", 8)), [4, 5]);
  d.radarOn = true;
  yield d.clear();
  yield d.say("MBEKI", "Fuel delivered. Thank you.");
}

function* m15(d) { // SATURN: stolen crews
  d.scene(2);
  d.wingmen("NOVA");
  d.radarOn = false;
  yield d.say("CHIEF", "The Invaders took prisoners from our ships. Their pods are floating near Saturn.");
  d.obj("Collect the pods. The Invaders guard them.");
  d.strikers(3);
  yield* d.rescue(10, 8, 3.6);
  d.radarOn = true;
  d.supply(2);
  d.obj("They know we are here. Hold on.");
  yield* d.protect(60, () => (d.strikers(3), d.form("vee", 8), d.form("bombers", 2)), [3.5, 5]);
  yield d.clear();
  yield d.say("CHIEF", "The crews are safe. One of them says the Invaders are building a shield around the gate.");
}

function* m16(d) { // NEPTUNE: defend the outpost
  d.scene(4);
  d.wingmen("NOVA");
  d.freighter("NEPTUNE OUTPOST", 950, { model: 1, color: [130, 190, 255], z: 58 });
  yield d.say("COMMAND", "Neptune Outpost is the last human base before the gate. The Invaders want it gone. Three waves are coming.");
  d.obj("Defend NEPTUNE OUTPOST. Wave one.");
  yield* d.protect(40, () => (d.strikers(3), d.form("vee", 8)), [3.5, 5]);
  yield d.clear();
  yield d.say("NOVA", "Wave two. Bigger ships this time.");
  d.obj("Wave two.");
  yield* d.protect(45, () => (d.strikers(4), d.form("snake", 10), d.form("snipers", 3)), [3, 4.5]);
  yield d.clear();
  d.supply(3);
  d.obj("Wave three: the siege ship.");
  d.boss(7);
  d.strikers(4, 6);
  yield d.clear();
  yield d.say("COMMAND", "The outpost is safe. Eleven thousand people are alive because of you.");
}

function* m17(d) { // NEPTUNE: Nova's brother
  d.scene(4);
  d.wingmen("NOVA");
  yield d.say("NOVA", "Rook, the Invaders have a prison ship near Neptune. My brother is on it.");
  yield d.say("COMMAND", "Nova, it could be a trap.");
  yield d.say("NOVA", "I know. I am going anyway.");
  yield d.say("ROOK", "I am with you.");
  d.obj("Cut through the ambush to reach the prison ship.");
  for (let i = 0; i < 3; i++) {
    d.strikers(3 + i);
    d.form("vee", 8);
    d.form("snake", 8, 5);
    yield d.clear();
  }
  d.supply(3);
  d.obj("Two hunter ships block the way.");
  d.boss(6);
  d.boss(6);
  yield d.clear();
  yield d.say("NOVA", "He is alive. My brother is alive. Thank you, Rook.");
}

function* m18(d) { // NEPTUNE: the storm
  d.scene(4);
  d.wingmen("NOVA");
  yield d.say("CHIEF", "A storm of ice and rock surrounds Neptune. The gate is on the other side. You have to fly through.");
  d.obj("Survive the storm.");
  yield* d.protect(50, () => (d.form("rocks", 14), d.strikers(1)), [2.5, 3.5]);
  yield d.say("NOVA", "There is more rock than space in here!");
  d.supply(2);
  yield* d.protect(50, () => (d.form("rocks", 16), d.form("vee", 6), d.strikers(2)), [2.5, 3.5]);
  yield d.clear();
  d.boss(6);
  yield d.clear();
  yield d.say("COMMAND", "You are through. The gate is just ahead.");
}

function* m19(d) { // DEEP SPACE: two flagships
  d.scene(5);
  d.wingmen("NOVA");
  yield d.say("DRAX", "You made it to my gate. I have two flagships waiting for you.");
  d.obj("Destroy both Invader flagships.");
  d.supply(1);
  d.strikers(3);
  d.form("vee", 8, 3);
  yield d.clear();
  d.boss(8);
  d.strikers(3, 8);
  yield d.clear();
  yield d.say("NOVA", "One down!");
  d.supply(3);
  d.strikers(4);
  d.boss(9);
  yield d.clear();
  yield d.say("COMMAND", "Both flagships are gone. Their fleet is breaking apart.");
}

function* m20(d) { // DEEP SPACE: the convoy
  d.scene(5);
  d.wingmen("NOVA");
  d.freighter("COMMAND ONE", 850, { model: 1, color: [130, 190, 255], z: 56 });
  d.freighter("SUPPLY SHIP", 420, { model: 3, color: [90, 255, 150], x: -9.0, z: 50 });
  yield d.say("COMMAND", "Command One carries Petrov's machine. The supply ship carries the fuel for it. Both must reach the gate.");
  d.obj("Keep COMMAND ONE and the SUPPLY SHIP alive.");
  yield* d.protect(50, () => (d.strikers(4), d.form("vee", 8), d.form("bombers", 2)), [3, 4]);
  yield d.say("NOVA", "They are going for the supply ship!");
  yield* d.protect(55, () => (d.strikers(4), d.form("interceptors", 5), d.form("snipers", 3)), [2.8, 4]);
  d.supply(3);
  yield d.clear();
  d.boss(8);
  yield d.clear();
  yield d.say("MBEKI", "The gate is in sight.");
}

function* m21(d) { // DEEP SPACE: the gate rings
  d.scene(5);
  d.wingmen("NOVA");
  yield d.say("PETROV", "The gate has four defence rings. Break all four and I can reach the core.");
  for (let i = 0; i < 4; i++) {
    d.obj(`Break ring ${i + 1} of 4.`);
    d.strikers(4 + i);
    d.form("vee", 8 + i);
    d.form("snake", 9, 5);
    d.form("rocks", 4, 8);
    yield d.clear();
    if (i === 1) {
      d.boss(8);
      yield d.clear();
    }
    if (i < 3) {
      d.supply(2);
      yield d.say(i !== 2 ? "NOVA" : "COMMAND", ["Ring one is down!", "Ring two is down. I can see the core!", "Ring three is down. One more."][i]);
    }
  }
  d.boss(10);
  yield d.clear();
  yield d.say("PETROV", "The core is open. But the Mothership is coming through the gate. It must be stopped first.");
}

function* m22(d) { // DEEP SPACE: the Mothership
  d.scene(5);
  d.wingmen("NOVA");
  yield d.say("COMMAND", "This is the Mothership. It is their last ship and it is huge. If it falls, the gate falls.");
  yield d.say("NOVA", "I will take the escorts. You take the Mothership.");
  yield d.say("DRAX", "Earth was only the beginning. Nothing stops the Invaders.");
  yield d.say("ROOK", "Watch me.");
  d.obj("Destroy the escorts.");
  for (let i = 0; i < 3; i++) {
    d.strikers(5);
    d.form("vee", 10);
    d.form("snake", 10, 4);
    d.form("bombers", 2, 8);
    d.form("interceptors", 5, 12);
    yield d.clear();
    d.supply(2);
  }
  d.obj("Destroy the MOTHERSHIP.");
  d.boss(12);
  d.strikers(4, 12);
  d.form("vee", 8, 20);
  yield d.clear();
  yield d.say("PETROV", "The gate is closing. It is working!");
  yield d.say("DRAX", "No. This cannot be.");
  yield d.say("COMMAND", "The gate is closed. The Invaders are cut off. Earth is safe, Rook. You did it.");
  yield d.say("NOVA", "We did it together.");
  yield d.say("ROOK", "Command, this is Rook. Heading home.");
  yield d.say("COMMAND", "Welcome home, pilot. Not every Invader is gone. Endless Mode and Co-op are now open to you.");
  yield d.say("RADIO", "STAR FURY. Thank you for playing.", 4.0);
}

const mk = (name, place, bg, fn, brief) => ({ name, place, bg, fn, brief });
export const MISSIONS = [
  mk("FIRST FLIGHT", "Earth", 0, m1, "Learn the controls. Then stop the first attack on Earth."),
  mk("BOMBER ALERT", "Earth Orbit", 0, m2, "Shoot down the bombers heading for Earth."),
  mk("MINERS IN TROUBLE", "The Moon", 1, m3, "Save the mining crews drifting in the rock field."),
  mk("THE BLOCKADE", "The Moon", 1, m4, "Break the blockade and meet General Drax."),
  mk("JAMMED", "Mars", 3, m5, "No radar. Survive until the Chief fixes it."),
  mk("CANYON RUN", "Mars", 3, m6, "Clear the gun nests around Dr. Petrov's base."),
  mk("HOLD THE LINE", "Mars Orbit", 3, m7, "Protect the carrier while it prepares to jump."),
  mk("LOST IN THE DUST", "Asteroid Belt", 1, m8, "Find the survivors in the dust. Radar is blind."),
  mk("THE SCAN", "Asteroid Belt", 1, m9, "Cover Dr. Petrov while he scans the enemy fleet."),
  mk("BREAK THE LINE", "Jupiter", 2, m10, "Punch a hole through the Invader defence line."),
  mk("THE LONG MINUTE", "Jupiter", 2, m11, "Hold on while the carrier's drive gets ready."),
  mk("THE FLAGSHIP", "Jupiter", 2, m12, "Destroy the Invader flagship."),
  mk("THE RELAY", "Saturn", 2, m13, "Destroy the relay that calls ships through the gate."),
  mk("THROUGH THE RINGS", "Saturn", 2, m14, "No radar and fast ice. Keep the fuel ship alive."),
  mk("THE PRISONERS", "Saturn", 2, m15, "Pull stolen crews out of the pods."),
  mk("LAST OUTPOST", "Neptune", 4, m16, "Three waves against the last human base."),
  mk("NOVA'S BROTHER", "Neptune", 4, m17, "Cut through an ambush to a prison ship."),
  mk("THE STORM", "Neptune", 4, m18, "Fly through a storm of ice and rock."),
  mk("TWO FLAGSHIPS", "Deep Space", 5, m19, "Two flagships, one after the other."),
  mk("THE CONVOY", "Deep Space", 5, m20, "Two ships to guard at once."),
  mk("THE GATE", "Deep Space", 5, m21, "Four defence rings and a core."),
  mk("THE MOTHERSHIP", "Deep Space", 5, m22, "The last fight. Close the gate."),
];
if (MISSIONS.length !== STORY_MISSIONS) throw new Error("story: mission count");

/** Story enemies start at about wave 6 strength and get tougher with every mission. */
export const storyRamp = (number) => C.ramp(6 + Math.trunc((number - 1) * 2.0));
