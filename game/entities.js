// Port of starfury/entities.py: the player, shots, all enemies, the eight bosses and pickups. Everything lives in 3D world space.
import * as C from "./config.js";
import { TAU, uniform, choice, randrange, clamp, hsv2rgb, rotX, rotY, rotZ, mul3, app3, tr3 } from "./util.js";

// ---- shared data exported from the PC game (shop catalogue, nozzle positions, sprite sizes)
export const D = { units: {}, nozzles: [], bank: [], bossUnits: [], bossYaw: [] };
export function setData(data) {
  D.units = data.units; D.nozzles = data.nozzles; D.bank = data.bank; D.bossUnits = data.boss_units; D.bossYaw = data.boss_yaw;
}
const AST_VARIANTS = 3;
export function bankIndex(angle) {
  const b = D.bank, a = clamp(angle, b[0], b[b.length - 1]);
  return Math.round((a - b[0]) / (b[b.length - 1] - b[0]) * (b.length - 1));
}
/** Tilt of the models towards the camera (the PC game baked its sprites with the same tilts). */
const TILT = { player: -0.30, enemy: -0.25, boss: -0.35 };
export const shipMatrix = (bank, pitch = 0, tilt = TILT.player) => mul3(rotX(tilt + pitch), rotZ(bank));
let nozModel = null;                 // nozzle points in model space, recovered from the player sprite data (bank 0 = middle entry)
/** Real engine nozzle positions (and flame direction) for any bank angle. */
export function nozzles(bank, pitch = 0) {
  if (!nozModel) { const i = (D.bank.length - 1) >> 1, inv = tr3(rotX(TILT.player)); nozModel = { p: D.nozzles[i].p.map((p) => app3(inv, p)), d: app3(inv, D.nozzles[i].d) }; }
  const R = shipMatrix(bank, pitch);
  return { p: nozModel.p.map((p) => app3(R, p)), d: app3(R, nozModel.d) };
}
const enemyMatrix = (bank) => mul3(rotX(TILT.enemy), rotZ(clamp(bank, -0.6, 0.6)), rotY(Math.PI));
/** A paint = hull tint + accent hue (see the shop). Returns the shader colours, or null for the factory finish. */
export function paintColors(p) {
  const d = p?.data || p || {}, hull = d.hull, hue = d.hue;
  const base = hull ? hull.map((v) => v / 255 * 0.55) : null, accent = hue != null ? hsv2rgb(((hue % 360) + 360) % 360 / 360, 0.92, 0.9).map((v) => v * 0.95) : null;
  return { base, accent };
}
export const flameColor = (fl, t, speed = 0) => {
  const m = fl.mode;
  if (m === "rainbow") { const [r, g, b] = hsv2rgb((t * 0.35) % 1, 0.65, 1); return [Math.trunc(r * 255), Math.trunc(g * 255), Math.trunc(b * 255)]; }
  if (m === "pulse") { const k = 0.5 + 0.5 * Math.sin(t * 6); return fl.color.map((v) => Math.trunc(255 * k + v * (1 - k))); }
  if (m === "speed") { const k = clamp(speed, 0, 1); return fl.color.map((a) => Math.trunc(a + (255 - a) * k)); }
  return fl.color;
};

export class Entity {
  constructor(x, y, z) {
    this.x = +x; this.y = +y; this.z = +z; this.vx = this.vy = this.vz = 0; this.rot = [0, 0, 0]; this.spin = [0, 0, 0];
    this.scale = 1; this.hp = 1; this.flash = 0; this.alive = true; this.age = 0; this.radius = 1; this.score = 0;
  }
  get pos() { return [this.x, this.y, this.z]; }
  move(dt) {
    this.age += dt; this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
    for (let i = 0; i < 3; i++) this.rot[i] += this.spin[i] * dt;
    this.flash = Math.max(0, this.flash - dt * 6);
  }
  hit(dmg) { this.hp -= dmg; this.flash = 1; return this.hp <= 0; }
  dist(o) { return Math.sqrt((this.x - o.x) ** 2 + (this.y - o.y) ** 2 + (this.z - o.z) ** 2); }
}

/** Engine flames on the real nozzle positions of the ship sprite. */
export function exhaust(r, pos, nz, age, power = 1, tint = [70, 170, 255], seed = 0, scale = 1, vel = [0, 0]) {
  const [x, y, z] = pos, s = scale;
  const d = [nz.d[0] - vel[0] * 0.035, nz.d[1] - vel[1] * 0.035, nz.d[2]];
  nz.p.forEach(([nx, ny, nzz], k) => {
    const fl = 0.82 + 0.18 * Math.sin(age * 61 + seed + k * 2.1) + 0.08 * Math.sin(age * 23 + k);
    const bx = x + nx * scale, by = y + ny * scale, bz = z + nzz * scale;
    r.addGlow([255, 255, 255], bx, by, bz, 0.34 * s * fl, 0.95);
    r.addGlow(tint, bx, by, bz, 0.85 * s * fl, 0.85);
    for (let i = 1; i < 13; i++) {
      const f = i / 12, L = f * 0.85 * s * power * (0.9 + 0.2 * fl);
      r.addGlow(tint, bx + d[0] * L, by + d[1] * L, bz - 0.02 * i, (0.95 - 0.55 * f) * s * fl, 0.85 * (1 - f) ** 1.3 * fl);
    }
  });
}

// ------------------------------------------------------------------ player
export class Player extends Entity {
  constructor(lo) {
    super(0, 0, 0);
    this.radius = 1.1; this.SPEED = 26; this.lo = lo;
    this.hp = this.maxHp = lo.hull; this.bombs = lo.bombs; this.power = lo.power; this.cool = 0; this.inv = 0;
    this.speed = this.SPEED * lo.speed; this.invTime = 1.3 * lo.inv; this.volley = 0; this.wpn = lo.weapon; this.paint = lo.paint;
  }
  update(dt, g, move, firing) {
    const tx = move[0] * this.speed, ty = move[1] * this.speed, k = Math.min(1, 15 * dt);
    this.vx += (tx - this.vx) * k; this.vy += (ty - this.vy) * k;
    this.x = clamp(this.x + this.vx * dt, -C.PLAY_X, C.PLAY_X); this.y = clamp(this.y + this.vy * dt, -C.PLAY_Y, C.PLAY_Y);
    this.rot[2] = -this.vx * 0.045; this.rot[0] = -this.vy * 0.02; this.age += dt;
    this.inv = Math.max(0, this.inv - dt); this.flash = Math.max(0, this.flash - dt * 6); this.cool -= dt;
    if (this.lo.regen && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + this.lo.regen * dt);
    if (g.mode !== "story" && Math.random() < 0.35 * g.fx.amount) {
      const nz = nozzles(clamp(this.rot[2] * 0.55, -0.6, 0.6), this.rot[0]);
      for (const [nx, ny] of nz.p) g.fx.emit([this.x + nx, this.y + ny, this.z - 0.4], [this.vx * 0.95, this.vy * 0.95, -4], this.flameRgb(), 0.05, 0.09, 0.15);
    }
    if (this.hp < 35 && Math.random() < 0.5) {
      g.fx.emit([this.x + uniform(-.5, .5), this.y + .15, this.z - 0.8], [uniform(-1, 1), 2.5, -7], [255, 120, 40], 0.3, 0.6, 0.6);
      if (Math.random() < 0.15) g.fx.spark([this.x, this.y, this.z], 3, 10, [255, 200, 120]);
    }
    if (firing && this.cool <= 0) this.shoot(g);
  }
  flameRgb() { return flameColor(this.lo.flame, this.age, Math.min(1, Math.hypot(this.vx, this.vy) / 24)); }
  shoot(g) {
    const w = this.wpn, pw = Math.min(3, this.power) - 1;
    this.cool = w.rate[pw] * this.lo.rate;
    if (w.burst) { this.volley = (this.volley + 1) % w.burst; this.cool = w.rate[pw] * this.lo.rate * (this.volley === 0 ? 1 : 0.18); }
    const z = this.z + 2.4, col = this.lo.bolt;
    for (const [ox, vx0, dmg] of w.shots[pw]) {
      let vx = vx0; if (w.jitter) vx += uniform(-w.jitter, w.jitter);
      const b = new PlayerBullet(this.x + ox, this.y, z, vx, w, dmg, col);
      if (g.mode === "story") g.aimAssist(b);
      g.pbullets.push(b);
      g.fx.emit([this.x + ox, this.y, z + 0.3], [0, 0, 6], col.color, 0.55, 0.07, 0);
    }
    g.audio.play(w.sfx || "laser", 0.55, this.x / C.PLAY_X * 0.6);
  }
  takeDamage(amount) { if (this.inv > 0) return false; this.hp -= amount; this.inv = this.invTime; this.flash = 1; return true; }
  draw(r) {
    if (this.inv > 0 && Math.trunc(this.inv * 18) % 2) return;
    const bank = clamp(this.rot[2] * 0.55, -0.6, 0.6), pitch = this.rot[0];
    exhaust(r, this.pos, nozzles(bank, pitch), this.age, 1 + 0.5 * Math.min(1, Math.abs(this.vx) / 20 + Math.abs(this.vy) / 20), this.flameRgb(), 0, 1, [this.vx, this.vy]);
    const pt = paintColors(this.paint);
    r.addMesh("player", this.x, this.y, this.z, shipMatrix(bank, pitch), 1, { flash: this.flash, base: pt.base, accent: pt.accent });
  }
}
let paintSheets = null;
export const setPaintSheets = (f) => { paintSheets = f; };
const g_paintSheet = (p) => (paintSheets ? paintSheets(p.paint) : "player");

export class PlayerBullet extends Entity {
  constructor(x, y, z, vx = 0, w = {}, dmg = 1, col = null) {
    super(x, y, z);
    this.radius = 0.4; this.vx = vx; this.vz = w.speed ?? 170; this.prevZ = z; this.DAMAGE = dmg; this.pierce = w.pierce | 0; this.hitIds = new Set();
    this.homing = w.homing || 0; this.weave = w.weave || 0; this.width = w.width ?? 0.9; this.life = w.life ?? 9999; this.z0 = z; this.baseX = x;
    this.col = col || { color: [90, 220, 255] }; this.target = null;
    if (this.width > 1.2) this.radius = 0.4 + (this.width - 0.9) * 0.3;
    this.ph = this.weave ? uniform(0, 6.28) : 0;
  }
  update(dt, g) {
    this.prevZ = this.z;
    if (this.homing) {
      let tgt = this.target;
      if (!tgt || !tgt.alive) {
        let best = null, bd = 1e9;
        for (const e of g.enemies) if (e.alive && e.z > this.z + 4) { const d = Math.abs(e.x - this.x) + Math.abs(e.y - this.y) + 0.12 * (e.z - this.z); if (d < bd) { best = e; bd = d; } }
        this.target = tgt = best;
      }
      if (tgt) {
        const dz = Math.max(4, tgt.z - this.z), k = Math.min(1, this.homing * dt);
        this.vx += ((tgt.x - this.x) / dz * this.vz - this.vx) * k; this.vy += ((tgt.y - this.y) / dz * this.vz - this.vy) * k;
      }
    }
    if (this.weave) {
      this.x = this.baseX + Math.sin((this.z - this.z0) * 0.22 + this.ph) * this.weave;
      this.baseX += this.vx * dt; this.z += this.vz * dt; this.y += this.vy * dt;
    } else this.move(dt);
    if (this.z > C.SPAWN_Z + 40 || this.z - this.z0 > this.life) this.alive = false;
  }
  draw(r) {
    const c = this.col; let col = c.color;
    if (c.mode === "rainbow") { const [a, b, d] = hsv2rgb(((this.z * 0.02 + this.age * 2) % 1 + 1) % 1, 0.7, 1); col = [Math.trunc(a * 255), Math.trunc(b * 255), Math.trunc(d * 255)]; }
    const tail = this.vz < 250 ? 3.6 : 9;
    r.addBolt([this.x, this.y, this.z + 1.2], [this.x - this.vx * 0.012, this.y - this.vy * 0.012, this.z - tail], this.width, 1, col);
  }
}

export class EnemyBullet extends Entity {
  constructor(pos, vel, dmg = 10, size = 1.9, color = null, homing = 0) {
    super(pos[0], pos[1], pos[2]);
    this.radius = 0.5; [this.vx, this.vy, this.vz] = vel; this.dmg = dmg; this.size = size; this.color = color; this.homing = homing;
    this.speed = Math.sqrt(this.vx ** 2 + this.vy ** 2 + this.vz ** 2);
    if (size > 2.4) this.radius = 0.5 + (size - 1.9) * 0.22;
  }
  update(dt, g) {
    if (this.homing && g.player.alive && this.z > 6) {
      const p = g.player, d = [p.x - this.x, p.y - this.y, p.z - this.z], n = Math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) || 1, k = Math.min(1, this.homing * dt);
      let vx = this.vx + (d[0] / n * this.speed - this.vx) * k, vy = this.vy + (d[1] / n * this.speed - this.vy) * k, vz = this.vz + (d[2] / n * this.speed - this.vz) * k;
      const m = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1; this.vx = vx / m * this.speed; this.vy = vy / m * this.speed; this.vz = vz / m * this.speed;
    }
    this.move(dt);
    if (this.z < C.DESPAWN_Z || Math.abs(this.x) > 60 || Math.abs(this.y) > 40) this.alive = false;
  }
  draw(r) {
    const pulse = 1 + 0.12 * Math.sin(this.age * 24);
    if (this.color) { r.addGlow(this.color, this.x, this.y, this.z, this.size * 1.5 * pulse, 0.9); r.addGlow([255, 255, 255], this.x, this.y, this.z, this.size * 0.38 * pulse, 0.9); }
    else r.addSprite("orb", 0, this.x, this.y, this.z, this.size * pulse, { additive: true });
    if (!this.homing && this.age > 0.05 && this.speed > 1) {
      const k = 0.05 / Math.max(1, this.speed);
      for (const n of [1, 2, 3]) r.addGlow(this.color || [255, 70, 140], this.x - this.vx * k * n * 2.2, this.y - this.vy * k * n * 2.2, this.z - this.vz * k * n * 2.2, this.size * (1.15 - 0.26 * n), 0.42 / n);
    }
    if (this.homing) r.addGlow(this.color || [255, 70, 140], this.x - this.vx * 0.04, this.y - this.vy * 0.04, this.z - this.vz * 0.04, this.size * 1.1, 0.5);
  }
}

// ------------------------------------------------------------------ enemies
class Enemy extends Entity { passed() { return this.z < C.DESPAWN_Z; } }
export class Drone extends Enemy {
  constructor(x, y, z, g, amp = 4, phase = 0) {
    super(x, y, z);
    this.kind = "drone"; this.radius = 1.3; this.score = 100;
    this.hp = 2 * g.diff.hp; this.speedK = g.diff.speed; this.vz = -24 * this.speedK;
    this.baseX = x; this.amp = amp; this.phase = phase; this.baseY = y; this.spin = [0, 0.9, 0]; this.px = x;
    this.mode = "form"; this.lockZ = uniform(48, 84); this.tMode = 0; this.diveSpeed = 0;
  }
  draw(r) {
    const i = Math.trunc(((this.rot[1] / TAU) % 1 + 1) % 1 * 24), warn = this.mode === "charge", pulse = 0.5 + 0.5 * Math.sin(this.age * (warn ? 30 : 9));
    const col = warn || this.mode === "dive" ? [255, 50, 50] : [255, 90, 160];
    r.addGlow(col, this.x, this.y, this.z + 0.9, warn ? 1.7 + 0.8 * pulse : 1.4 + 0.3 * Math.sin(this.age * 9), warn ? 0.7 : 0.5);
    if (this.mode === "dive") for (let k = 1; k < 4; k++) r.addGlow([255, 120, 60], this.x - this.vx * 0.03 * k, this.y - this.vy * 0.03 * k, this.z - this.vz * 0.03 * k, 1.5 - 0.3 * k, 0.45 / k);
    r.addSprite("drone", i, this.x, this.y, this.z, D.units.drone, { flash: this.flash, angle: this.rot[2] * 57.3 });
  }
  update(dt, g) {
    this.move(dt); const p = g.player; this.px = this.x;
    if (this.mode === "form") {
      this.x = this.baseX + Math.sin(this.age * 1.6 + this.phase) * this.amp; this.y = this.baseY + Math.sin(this.age * 2.1 + this.phase * 1.7) * 1.2; this.vx = this.vy = 0;
      this.baseX += (p.x - this.baseX) * 0.25 * dt; this.baseY += (p.y - this.baseY) * 0.2 * dt;
      if (this.z < this.lockZ && p.alive) { this.mode = "charge"; this.tMode = 0; }
    } else if (this.mode === "charge") {
      this.tMode += dt; this.vz += (-4 - this.vz) * Math.min(1, 6 * dt);
      this.vx += ((p.x - this.x) * 0.6 - this.vx) * Math.min(1, 4 * dt); this.vy += ((p.y - this.y) * 0.6 - this.vy) * Math.min(1, 4 * dt);
      if (this.tMode > 0.55) { this.mode = "dive"; this.diveSpeed = 30 * this.speedK; g.audio.play("flyby", 0.6, clamp(this.x / 10, -1, 1)); }
    } else {
      this.diveSpeed = Math.min(66 * this.speedK, this.diveSpeed + 60 * dt);
      if (p.alive && this.z > 3) {
        const dx = p.x - this.x, dy = p.y - this.y, dz = Math.max(1, this.z - p.z), n = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, k = Math.min(1, 2.6 * dt);
        this.vx += (dx / n * this.diveSpeed - this.vx) * k; this.vy += (dy / n * this.diveSpeed - this.vy) * k; this.vz += (-dz / n * this.diveSpeed - this.vz) * k;
      }
    }
    this.rot[2] = clamp(this.mode !== "form" ? -this.vx * 0.05 : -(this.x - this.px) / Math.max(dt, 1e-3) * 0.06, -0.8, 0.8);
    this.rot[1] += (this.mode === "dive" ? this.diveSpeed * 0.02 : 0) * dt;
    if (this.passed() || Math.abs(this.x) > 60 || Math.abs(this.y) > 40) this.alive = false;
  }
}

export class Fighter extends Enemy {
  constructor(x, y, z, g) {
    super(x, y, z); this.kind = "fighter"; this.radius = 1.7; this.score = 250; this.hp = 5 * g.diff.hp; this.vz = -38; this.rot[1] = Math.PI;
    this.shootT = uniform(0.6, 1.4); this.interval = 1.5 / g.diff.fire;
  }
  update(dt, g) {
    this.move(dt); const p = g.player;
    if (this.z > 52) this.vz = -38;
    else {
      this.vz = -3; this.vx += (clamp((p.x - this.x) * 0.9, -9, 9) - this.vx) * Math.min(1, 3 * dt); this.vy += (clamp((p.y - this.y) * 0.9, -5, 5) - this.vy) * Math.min(1, 3 * dt);
      this.shootT -= dt;
      if (this.shootT <= 0 && this.z > 12) { this.shootT = this.interval; g.enemyShot(this.pos, p.pos, 42); }
    }
    this.rot[2] = -this.vx * 0.05; if (this.passed()) this.alive = false;
  }
  draw(r) { r.addGlow([255, 120, 40], this.x, this.y + 0.2, this.z + 1.6, 1.6, 0.8); r.addMesh("raider", this.x, this.y, this.z, enemyMatrix(this.rot[2] * 1.2), 1, { flash: this.flash }); }
}

export class Interceptor extends Enemy {
  constructor(x, y, z, g) {
    super(x, y, z); this.kind = "interceptor"; this.radius = 1.3; this.score = 220; this.hp = 3 * g.diff.hp; this.vz = -64; this.rot[1] = Math.PI;
    this.homeX = x; this.shootT = uniform(0.5, 1); this.interval = 1.05 / g.diff.fire; this.ph = uniform(0, 6.28); this.diveAt = uniform(5.5, 8);
  }
  update(dt, g) {
    this.move(dt); const p = g.player;
    if (this.age > this.diveAt) { this.vz = -48; this.vx += (clamp((p.x - this.x) * 1.8, -18, 18) - this.vx) * Math.min(1, 4 * dt); }
    else if (this.z > 46) this.vz = -64;
    else {
      this.vz = -2; this.vx = Math.cos(this.age * 1.7 + this.ph) * 15; this.vy += (clamp((p.y - this.y) * 0.8, -6, 6) - this.vy) * Math.min(1, 3 * dt);
      this.shootT -= dt;
      if (this.shootT <= 0 && this.z > 14) { this.shootT = this.interval; for (const side of [-0.9, 0.9]) g.enemyShot([this.x + side, this.y, this.z - 1.5], [p.x, p.y, p.z], 66); }
    }
    this.rot[2] = -this.vx * 0.045; if (this.passed()) this.alive = false;
  }
  draw(r) { r.addGlow([90, 200, 255], this.x, this.y + 0.1, this.z + 1.2, 1.4, 0.8); r.addMesh("interceptor", this.x, this.y, this.z, enemyMatrix(this.rot[2] * 1.2), 1, { flash: this.flash }); }
}

export class Bomber extends Enemy {
  constructor(x, y, z, g) {
    super(x, y, z); this.kind = "bomber"; this.radius = 2.7; this.score = 650; this.hp = 16 * g.diff.hp; this.vz = -20; this.rot[1] = Math.PI;
    this.shootT = uniform(1.4, 2.2); this.interval = 3 / g.diff.fire; this.dmg = 9 * g.diff.dmg; this.dir = choice([-1, 1]);
  }
  update(dt, g) {
    this.move(dt);
    if (this.z > 64) this.vz = -20;
    else {
      this.vz = -2.2; this.vx = this.dir * 3.2; if (Math.abs(this.x) > 13) this.dir *= -1; this.shootT -= dt;
      if (this.shootT <= 0 && this.z > 16) {
        this.shootT = this.interval; const o = [this.x, this.y - 0.8, this.z - 3];
        for (const k of [-1, 1]) g.ebullets.push(new EnemyBullet([o[0] + k * 2.4, o[1], o[2]], [k * 4, 0, -22], this.dmg * 1.2, 3.0, [255, 150, 50], 1.1));
        for (let k = -2; k < 3; k++) { const a = k * 0.16; g.ebullets.push(new EnemyBullet(o, [Math.sin(a) * 30, 0, -Math.cos(a) * 30], this.dmg, 2.0)); }
        g.audio.play("enemy_laser", 0.6);
      }
    }
    this.rot[2] = -this.vx * 0.03; if (this.passed()) this.alive = false;
  }
  draw(r) { for (const sx of [-1, 1]) r.addGlow([255, 120, 40], this.x + sx * 2.6, this.y - 0.3, this.z + 2.6, 1.6, 0.6); r.addMesh("bomber", this.x, this.y, this.z, enemyMatrix(this.rot[2]), 1, { flash: this.flash }); }
}

export class Sniper extends Enemy {
  constructor(x, y, z, g) {
    super(x, y, z); this.kind = "sniper"; this.radius = 1.6; this.score = 420; this.hp = 5 * g.diff.hp; this.vz = -34; this.rot[1] = Math.PI;
    this.side = x >= 0 ? 1 : -1; this.cycle = uniform(1, 2); this.cool = 3.4 / g.diff.fire; this.charge = 0; this.lock = [0, 0, 0]; this.dmg = 16 * g.diff.dmg;
  }
  update(dt, g) {
    this.move(dt); const p = g.player; if (this.z > 78) return;
    this.vz = 0; this.vx += (this.side * 12 - this.vx) * Math.min(1, 1.5 * dt); this.vy += (clamp((p.y - this.y) * 0.5, -5, 5) - this.vy) * Math.min(1, 2 * dt);
    if (Math.abs(this.x) > 13) this.side = this.x > 0 ? -1 : 1;
    if (this.charge > 0) {
      this.charge -= dt; if (this.charge > 0.4) this.lock = p.pos;
      if (this.charge <= 0) {
        const o = [this.x, this.y, this.z - 3], d = [this.lock[0] - o[0], this.lock[1] - o[1], this.lock[2] - o[2]], n = Math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) || 1;
        g.ebullets.push(new EnemyBullet(o, d.map((c) => c / n * 110), this.dmg, 3.4, [255, 80, 220]));
        g.audio.play("enemy_laser", 0.9, this.x / C.PLAY_X * 0.5); this.cycle = this.cool;
      }
    } else { this.cycle -= dt; if (this.cycle <= 0) { this.charge = 1.2; g.audio.play("warn", 0.4); } }
    this.rot[2] = -this.vx * 0.04; if (this.passed()) this.alive = false;
  }
  draw(r) {
    if (this.charge > 0) {
      const k = 1 - this.charge / 1.2, tip = [this.x, this.y, this.z - 3];
      r.addGlow([255, 80, 220], tip[0], tip[1], tip[2], 1.5 + 3 * k, 0.5 + 0.5 * k);
      r.addBolt(tip, [tip[0] + (this.lock[0] - tip[0]) * 0.9, tip[1] + (this.lock[1] - tip[1]) * 0.9, tip[2] + (this.lock[2] - tip[2]) * 0.9], 0.18 + 0.25 * k, 0.4 + 0.6 * k);
    }
    r.addMesh("sniper", this.x, this.y, this.z, enemyMatrix(this.rot[2]), 1, { flash: this.flash });
  }
}

const AST_SIZES = { L: [2.7, 6, 50], M: [1.5, 3, 30], S: [0.8, 1, 20] };
export class Asteroid extends Enemy {
  constructor(x, y, z, g, size = "L") {
    super(x, y, z); this.kind = "asteroid"; this.size = size; const [rad, hp, sc] = AST_SIZES[size]; this.radius = rad; this.score = sc;
    this.hp = hp * (size === "L" ? g.diff.hp : 1); this.vz = -uniform(14, 22); this.vx = uniform(-2.5, 2.5); this.vy = uniform(-1, 1); this.idx = randrange(5); this.scale = this.radius;
    this.spin = [uniform(-1.6, 1.6), choice([-1, 1]) * uniform(1.2, 2.8), uniform(-1.4, 1.4)]; this.sway = uniform(0.8, 2.2); this.swayPh = uniform(0, 6.28);
  }
  draw(r) {
    r.addMesh("asteroid" + (this.idx % AST_VARIANTS), this.x, this.y, this.z, mul3(rotX(this.rot[0] + 0.3), rotY(this.rot[1]), rotZ(this.rot[2])), this.scale * 0.95, { flash: this.flash, ice: this.isComet ? 1 : 0, seed: this.idx * 1.7 + (this.swayPh || 0) });
  }
  update(dt, g) {
    this.move(dt); this.vx += Math.sin(this.age * 0.8 + this.swayPh) * this.sway * dt; this.vy += Math.cos(this.age * 0.6 + this.swayPh) * 0.6 * dt;
    this.vz = Math.max(this.vz - 1.6 * dt, -44);
    if (this.z < 90 && Math.random() < 0.25 * g.fx.amount) g.fx.emit([this.x + uniform(-.4, .4) * this.radius, this.y, this.z + this.radius * 0.5], [this.vx * 0.2, this.vy * 0.2, 5], [150, 130, 115], 0.2, 0.5, 0.4);
    if (this.passed()) this.alive = false;
  }
}

const ICE = [150, 215, 255], DUST = [255, 220, 170];
export class Comet extends Asteroid {
  constructor(x, y, z, g, size = "M") {
    super(x, y, z, g, size); this.isComet = true; this.vz = -uniform(32, 42); this.vx = uniform(-4, 4); this.vy = uniform(-1.5, 1.5); this.score += 60;
    this.spin = [uniform(-.8, .8), uniform(-.8, .8), uniform(-.8, .8)]; this.tail = uniform(0.85, 1.15); this.weave = uniform(5, 9); this.baseX = x;
  }
  update(dt, g) {
    super.update(dt, g); const p = g.player;
    this.x += Math.sin(this.age * 2.6 + this.swayPh) * this.weave * dt; this.y += Math.cos(this.age * 2.6 + this.swayPh) * this.weave * 0.45 * dt;
    if (this.z < 75) { this.vx += (p.x - this.x) * 0.55 * dt; this.vy += (p.y - this.y) * 0.4 * dt; this.vx *= 1 - 0.8 * dt; this.vy *= 1 - 0.8 * dt; }
    if (this.alive && this.z < 125 && Math.random() < 0.9 * g.fx.amount + 0.2)
      for (const [col, sz, life] of [[ICE, 0.5, 0.7], [DUST, 0.32, 0.5], [[255, 255, 255], 0.14, 0.9]]) g.fx.emit([this.x + uniform(-.5, .5) * this.radius, this.y + uniform(-.5, .5) * this.radius, this.z + this.radius * 0.7], [7, 4, 12], col, sz * 1.4, life * 1.3, 0.6);
  }
  draw(r) {
    const s = this.radius, k = 0.85 + 0.15 * Math.sin(this.age * 9), n = 34, tl = this.tail;
    // dust tail: wide, yellow-white, bends away from the flight line
    for (let i = 1; i <= n; i++) { const f = i / n, bend = f * f; r.addGlow(i % 2 ? DUST : [255, 200, 140], this.x + (f * 4.2 + bend * 5) * s * tl, this.y + (f * 2.6 + bend * 2.5) * s * tl, this.z + s + f * 13 * s, s * (2.9 - 2.0 * f), 0.24 * (1 - f) ** 1.6 * k); }
    // ion tail: thin, straight, blue, a little longer and brighter
    for (let i = 1; i <= n; i++) { const f = i / n, flick = 0.75 + 0.25 * Math.sin(this.age * 14 + i * 1.7); r.addGlow(i % 3 ? ICE : [120, 190, 255], this.x + f * 1.6 * s, this.y + f * 1.0 * s, this.z + s + f * 17 * s, s * (1.5 - 1.1 * f), 0.34 * (1 - f) ** 1.3 * k * flick); }
    // coma around the nucleus, and two jets that flicker
    r.addGlow(ICE, this.x, this.y, this.z + s * 0.3, s * 5.2, 0.34 * k); r.addGlow([235, 250, 255], this.x, this.y, this.z, s * 2.4, 0.2 * k);
    for (let j = 0; j < 2; j++) { const a = this.age * 1.3 + j * 3.1, f = 0.55 + 0.45 * Math.sin(this.age * 7 + j * 2); r.addGlow([210, 240, 255], this.x + Math.cos(a) * s * 0.7, this.y + Math.sin(a) * s * 0.7, this.z + s * 0.6, s * 1.3, 0.22 * f); }
    super.draw(r); r.addGlow([200, 235, 255], this.x, this.y, this.z - s * 0.4, s * 3, 0.2 * k);
  }
}

// ------------------------------------------------------------------ bosses
export const BOSS_NAMES = ["DREADNOUGHT", "SKY CARRIER", "HYDRA CORE", "THE WARDEN", "LEVIATHAN", "PHANTOM", "COLOSSUS", "ECLIPSE"];
const BOSS_GLOW = [[255, 120, 40], [255, 190, 50], [255, 70, 200], [150, 210, 255], [70, 255, 170], [170, 90, 255], [255, 60, 60], [255, 200, 110]];
const N_BOSS = 8;
export class Boss extends Enemy {
  constructor(tier, g) {
    super(0, 5, 120); this.kind = "boss"; this.radius = 8; this.tier = Math.max(1, tier); this.power = Math.min(this.tier, 14) + 5; this.bspd = 1.28;
    this.pv = [0, 0]; this.pl = [0, 0]; this.smokeT = 0; this.novaT = 11; this.arrived = false; this.model = (this.tier - 1) % N_BOSS; this.mk = Math.floor((this.tier - 1) / N_BOSS) + 1;
    this.maxHp = this.hp = (260 + 90 * Math.min(this.tier, 25)) * g.diff.hp * 2.4; this.scale = 2; this.vz = -32; this.fireMult = g.diff.fire;
    this.dmg = 9.5 * g.diff.dmg * (1 + 0.03 * this.power); this.phase = 1; this.shiftT = 0; this.charge = 0; this.rest = 1.8; this.scripts = [];
    this.score = 4000 + 1000 * this.tier; this.baseX = 0; this.blinkT = 0; this._shift = false;
    this.name = BOSS_NAMES[this.model] + (this.mk > 1 ? ` MK ${this.mk}` : "");
  }
  get enraged() { return this.phase >= 3; }
  hit(dmg) {
    if (this.shiftT > 0 || this.z > 60) return false;
    this.hp -= dmg; this.flash = 1; const frac = this.hp / this.maxHp, nw = frac < 0.34 ? 3 : frac < 0.67 ? 2 : 1;
    if (nw > this.phase && this.hp > 0) { this.phase = nw; this._shift = true; }
    return this.hp <= 0;
  }
  origin() { return [this.x, this.y, this.z - 10]; }
  shoot(g, vel, o = {}) {
    const k = !o.homing ? this.bspd : 1;
    g.ebullets.push(new EnemyBullet(this.origin(), [vel[0] * k, vel[1] * k, vel[2] * k], o.dmg ?? this.dmg, o.size ?? 1.9, o.color ?? null, o.homing ?? 0));
  }
  aim(g, speed, lead = 0) {
    const o = this.origin(), p = g.player.pos, tx = p[0] + this.pv[0] * lead, ty = p[1] + this.pv[1] * lead, d = [tx - o[0], ty - o[1], p[2] - o[2]], n = Math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) || 1;
    return d.map((c) => c / n * speed);
  }
  *tele(g, t) { g.audio.play("warn", 0.7); this.charge = t; while (this.charge > 0) yield 0.05; }
  *aFan(g) { const n = Math.min(19, 5 + (this.power >> 1)) | 1; for (let i = -(n >> 1); i <= (n >> 1); i++) { const a = i * 0.12; this.shoot(g, [Math.sin(a) * 40, 0, -Math.cos(a) * 40]); } g.audio.play("enemy_laser", 0.8); yield 0.4; }
  *aBurst(g) {
    for (let k = 0; k < 4 + Math.floor(this.power / 3); k++) {
      const p = g.player.pos, o = this.origin(), d = [p[0] - o[0], p[1] - o[1], p[2] - o[2]], n = Math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) || 1;
      this.shoot(g, d.map((c) => c / n * 56)); g.audio.play("enemy_laser", 0.5); yield 0.15;
    }
  }
  *aRing(g) { yield* this.tele(g, 0.7); const n = Math.min(44, 14 + this.power * 2); for (let i = 0; i < n; i++) { const a = i / n * TAU; this.shoot(g, [Math.cos(a) * 15, Math.sin(a) * 10, -34], { color: [255, 120, 60], size: 2.1 }); } g.audio.play("enemy_laser", 0.9); yield 0.3; }
  *aWall(g) {
    yield* this.tele(g, 0.9);
    const gap = uniform(-C.PLAY_X * 0.7, C.PLAY_X * 0.7), gy = uniform(-C.PLAY_Y * 0.6, C.PLAY_Y * 0.6), o = this.origin();
    for (let x = -C.PLAY_X - 2; x <= C.PLAY_X + 2; x += 3.4) for (const y of [-8, -4, 0, 4, 8]) if ((x - gap) ** 2 + ((y - gy) * 1.4) ** 2 > 40) g.ebullets.push(new EnemyBullet([this.x + (x - this.x) * 0.9, y, o[2]], [0, 0, -32 - this.power], this.dmg, 2.2, [255, 90, 90]));
    g.audio.play("enemy_laser", 1); yield 0.5;
  }
  *aSpiral(g) {
    yield* this.tele(g, 0.6); const arms = 2 + Math.floor(this.power / 5), steps = 30 + this.power;
    for (let s = 0; s < steps; s++) { for (let k = 0; k < arms; k++) { const a = s * 0.33 + k * TAU / arms; this.shoot(g, [Math.cos(a) * 16, Math.sin(a) * 11, -36], { color: [255, 90, 220], size: 2 }); } if (s % 3 === 0) g.audio.play("enemy_laser", 0.4); yield 0.075; }
  }
  *aHoming(g) { yield* this.tele(g, 0.7); for (let i = 0; i < 2 + Math.floor(this.power / 4); i++) { const a = (i - 1) * 0.5; this.shoot(g, [Math.sin(a) * 20, 3, -22], { homing: 1.3, color: [120, 255, 190], size: 3, dmg: this.dmg * 1.3 }); yield 0.35; } g.audio.play("enemy_laser", 0.9); }
  *aSummon(g) {
    yield* this.tele(g, 0.8); const n = 3 + (this.power >> 1);
    for (let i = 0; i < Math.min(n, 8); i++) { const side = i % 2 ? -1 : 1, d = new Drone(side * 16, uniform(-4, 7), this.z - 8, g, 3, i); d.vz = -26; g.enemies.push(d); g.fx.burst(d.pos, 18, 10, [120, 200, 255], 0.3); yield 0.25; }
  }
  *aSweep(g) {
    yield* this.tele(g, 0.8); const o = this.origin(), d = choice([-1, 1]), steps = 18;
    for (let i = 0; i < steps; i++) { const x = d * (-C.PLAY_X + 2 * C.PLAY_X * i / (steps - 1)); for (const y of [-6, -2, 2, 6]) g.ebullets.push(new EnemyBullet([x, y, o[2]], [0, 0, -34 - this.power], this.dmg * 0.8, 2.2, [70, 255, 170])); if (i % 4 === 0) g.audio.play("enemy_laser", 0.5); yield 0.07; }
  }
  *aBlink(g) {
    yield* this.tele(g, 0.5); this.blinkT = 0.35; yield 0.35; this.x = clamp(g.player.x, -C.PLAY_X, C.PLAY_X); this.baseX = this.x; g.fx.burst([this.x, this.y, this.z - 6], 18, 12, [170, 90, 255], 0.3);
    for (let i = 0; i < 3; i++) {
      const o = this.origin();
      for (const k of [-1, 0, 1]) { const [tx, ty, tz] = g.player.pos, d = [tx - o[0] + k * 4, ty - o[1], tz - o[2]], n = Math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) || 1; this.shoot(g, d.map((c) => c / n * 62), { color: [190, 120, 255], size: 2.3 }); }
      g.audio.play("enemy_laser", 0.7); yield 0.28;
    }
  }
  *aBarrage(g) {
    yield* this.tele(g, 0.6); const pts = [[-9, 3], [9, 3], [-5, 6], [5, 6], [-3, -2], [3, -2]];
    for (let rnd = 0; rnd < 2 + Math.floor(this.power / 8); rnd++) { for (const [dx, dy] of pts) { const o = [this.x + dx, this.y + dy, this.z - 8], [tx, ty, tz] = g.player.pos, d = [tx - o[0], ty - o[1], tz - o[2]], n = Math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) || 1; g.ebullets.push(new EnemyBullet(o, d.map((c) => c / n * 52), this.dmg * 0.9, 2.1, [255, 90, 60])); g.audio.play("enemy_laser", 0.35); yield 0.09; } yield 0.25; }
  }
  *aPulse(g) {
    yield* this.tele(g, 0.7); let gap = uniform(0, TAU);
    for (let ring = 0; ring < 3 + Math.floor(this.power / 6); ring++) { for (let i = 0; i < 28; i++) { const a = i / 28 * TAU, da = Math.abs((((a - gap + Math.PI) % TAU) + TAU) % TAU - Math.PI); if (da < 0.34) continue; this.shoot(g, [Math.cos(a) * 17, Math.sin(a) * 11, -30 - ring * 2], { color: [255, 210, 110], size: 2.2 }); } gap += 1.1; g.audio.play("enemy_laser", 0.7); yield 0.55; }
  }
  *aPredict(g) {
    yield* this.tele(g, 0.45);
    for (let n = 0; n < 3; n++) { const v = this.aim(g, 58, 0.55), base = Math.atan2(v[0], -v[2]); for (let k = -3; k < 4; k++) { const a = base + k * 0.085; this.shoot(g, [Math.sin(a) * 58, v[1], -Math.cos(a) * 58], { color: [255, 200, 80], size: 2.2 }); } g.audio.play("enemy_laser", 0.7); yield 0.42; }
  }
  *aRain(g) {
    yield* this.tele(g, 0.5); let x = uniform(-C.PLAY_X, C.PLAY_X); const o = this.origin();
    for (let i = 0; i < 26; i++) { x += choice([-1, 1]) * uniform(2.2, 5); x = clamp(x, -C.PLAY_X - 1, C.PLAY_X + 1); for (const y of [-6.5, -3.2, 0, 3.2, 6.5]) g.ebullets.push(new EnemyBullet([x, y, o[2]], [0, 0, -36 * this.bspd], this.dmg * 0.8, 2.1, [120, 190, 255])); if (i % 4 === 0) g.audio.play("enemy_laser", 0.4); yield 0.1; }
  }
  *aFlower(g) {
    yield* this.tele(g, 0.6); let off = 0;
    for (let ring = 0; ring < 5 + Math.floor(this.power / 8); ring++) { for (let i = 0; i < 26; i++) { if (i % 5 === 0) continue; const a = off + i / 26 * TAU; this.shoot(g, [Math.cos(a) * 18, Math.sin(a) * 12, -31], { color: [255, 120, 190], size: 2.1 }); } off += 0.31; g.audio.play("enemy_laser", 0.55); yield 0.3; }
  }
  *aStream(g) { yield* this.tele(g, 0.9); for (let i = 0; i < 12; i++) { this.shoot(g, this.aim(g, 82, 0.2), { color: [255, 255, 255], size: 2, dmg: this.dmg * 0.9 }); g.audio.play("enemy_laser", 0.4); yield 0.085; } }
  *aNova(g) { yield* this.aRing(g); yield 0.2; yield* this.aFlower(g); }
  pool() {
    const p = [this.aFan, this.aBurst, this.aRing, this.aWall, this.aPredict, this.aRain];
    if (this.tier >= 2) p.push(this.aSpiral, this.aFlower);
    if (this.tier >= 3) p.push(this.aHoming, this.aStream);
    if (this.tier >= 4) p.push(this.aSummon);
    const sig = { 4: this.aSweep, 5: this.aBlink, 6: this.aBarrage, 7: this.aPulse }[this.model];
    if (sig) p.push(sig, sig);
    return p;
  }
  update(dt, g) {
    this.age += dt; this.flash = Math.max(0, this.flash - dt * 6); this.charge = Math.max(0, this.charge - dt);
    if (dt > 0) { const pp = g.player.pos; this.pv = [(pp[0] - this.pl[0]) / dt * 0.35 + this.pv[0] * 0.65, (pp[1] - this.pl[1]) / dt * 0.35 + this.pv[1] * 0.65]; this.pl = [pp[0], pp[1]]; }
    if (this.z > 60) { this.z += this.vz * dt; g.shake.add(0.006 + (120 - this.z) * 0.0001); return; }
    this.z = 60;
    if (!this.arrived) { this.arrived = true; g.shake.add(0.7); g.ring([this.x, this.y, this.z - 8], 60, [255, 120, 90], 1); g.audio.play("alarm", 0.8); }
    this.wreck(g, dt);
    if (this._shift) {
      this._shift = false; this.shiftT = 1.7; g.ebullets.length = 0; this.scripts.length = 0; g.toast(`PHASE ${this.phase}`, C.RED, 2); g.audio.play("alarm", 0.9); g.shake.add(0.8);
      g.pickups.push(new Pickup(this.x, this.y, this.z - 10, "health"));
      for (let k = 0; k < 4; k++) g.boom([this.x + uniform(-6, 6), this.y + uniform(-3, 3), this.z - 6], uniform(6, 9), k * 0.12);
      if (this.phase >= 2 && this.tier >= 2) for (const side of [-1, 1]) { const d = new Drone(side * 15, 2, this.z - 8, g, 3); d.vz = -24; g.enemies.push(d); }
    }
    this.shiftT = Math.max(0, this.shiftT - dt);
    const sp = 1 + 0.35 * (this.phase - 1), a = this.age, m = this.model;
    if (m === 0) { this.x = Math.sin(a * 0.7 * sp) * 11; this.y = 5 + Math.sin(a * 1.1 * sp) * 3; }
    else if (m === 1) { this.x = Math.sin(a * 0.45 * sp) * 13; this.y = 6 + Math.sin(a * 0.8) * 1.5; }
    else if (m === 2) { this.x = Math.sin(a * 0.8 * sp) * 8; this.y = 4 + Math.cos(a * 0.8 * sp) * 4; }
    else if (m === 3) { this.x = Math.sin(a * 0.6 * sp) * 12 * (Math.trunc(a * 0.3) % 2 ? 1 : 0.5); this.y = 4.5 + Math.sin(a * 1.7 * sp) * 2.5; }
    else if (m === 4) { this.x = Math.sin(a * 0.5 * sp) * 14; this.y = 5 + Math.sin(a * 1.3 * sp + Math.sin(a * 0.5)) * 3.2; }
    else if (m === 5) { this.x = this.baseX + Math.sin(a * 1.2 * sp) * 3.5; this.y = 4 + Math.sin(a * 0.9 * sp) * 3; }
    else if (m === 6) { this.x = Math.sin(a * 0.28 * sp) * 7; this.y = 4.5 + Math.sin(a * 0.5); }
    else { this.x = Math.cos(a * 0.55 * sp) * 8; this.y = 4.5 + Math.sin(a * 0.55 * sp) * 3.5; }
    if (this.phase >= 2 && this.model !== 5) { const pull = this.phase === 2 ? 0.3 : 0.5; this.x = clamp(this.x * (1 - pull) + g.player.x * pull, -15, 15); }
    this.rot[1] = -0.25 * Math.sin(this.age * 0.7) + Math.PI;
    if (this.shiftT > 0) return;
    for (const s of [...this.scripts]) { s[1] -= dt; if (s[1] <= 0) { const n = s[0].next(); if (n.done) this.scripts.splice(this.scripts.indexOf(s), 1); else s[1] = n.value; } }
    this.rest -= dt * this.fireMult * (1 + 0.35 * (this.phase - 1));
    const limit = this.phase >= 3 ? 3 : 2;
    if (this.phase >= 3) { this.novaT -= dt; if (this.novaT <= 0 && this.scripts.length < limit + 1) { this.novaT = uniform(9, 13); this.scripts.push([this.aNova(g), 0]); } }
    if (this.rest <= 0 && this.scripts.length < limit) { const atk = choice(this.pool()); this.scripts.push([atk.call(this, g), 0]); this.rest = Math.max(0.3, 1.35 - 0.05 * this.power); }
  }
  wreck(g, dt) {
    const frac = this.hp / this.maxHp; if (frac > 0.72) return;
    this.smokeT -= dt; if (this.smokeT > 0) return;
    const bad = frac < 0.34; this.smokeT = bad ? 0.07 : 0.16;
    const at = [this.x + uniform(-6, 6), this.y + uniform(-3, 3), this.z - uniform(2, 8)];
    g.fx.burst(at, bad ? 5 : 3, 9, bad ? C.ORANGE : [255, 190, 90], 0.5, [0.4, 1.0]);
    if (bad && Math.random() < 0.25) { g.fx.spark(at, 6, 26, [255, 230, 160]); g.boom(at, uniform(2.5, 4.5)); }
  }
  draw(r) {
    const yaw = clamp(this.rot[1] - Math.PI, -0.45, 0.45);
    const col = BOSS_GLOW[this.model]; let k = 0.5 + 0.2 * Math.sin(this.age * 6);
    if (this.charge > 0) { k = 1; r.addGlow(col, this.x, this.y, this.z - 5, 12 + 8 * (1 - this.charge), 0.9); }
    r.addGlow(col, this.x, this.y + 0.5, this.z + 6.5, 10, k);
    const flash = this.shiftT <= 0 ? this.flash : 0.5 + 0.5 * Math.sin(this.age * 30);
    if (this.blinkT > 0) { this.blinkT -= 0.016; return; }
    r.addMesh("boss" + this.model, this.x, this.y, this.z, mul3(rotX(TILT.boss), rotY(Math.PI + yaw)), 1.75, { flash });
  }
}

// ------------------------------------------------------------------ pickups
export const PICKUP_STYLE = { power: C.YELLOW, health: C.GREEN, bomb: C.PINK };
export class Pickup extends Entity {
  constructor(x, y, z, kind) { super(x, y, z); this.radius = 1; this.kind = kind; this.vz = -13; this.spin = [1.5, 2.4, 0]; }
  update(dt, g) {
    const p = g.player, d = this.dist(p);
    if (d < 12) { const k = (1 - d / 12) * 30 * dt; this.x += (p.x - this.x) * k * 0.1; this.y += (p.y - this.y) * k * 0.1; }
    this.move(dt); if (this.z < C.DESPAWN_Z) this.alive = false;
  }
  draw(r) {
    r.addGlow(PICKUP_STYLE[this.kind], this.x, this.y, this.z, 3.4 + 0.4 * Math.sin(this.age * 6), 0.55);
    r.addMesh("crystal", this.x, this.y, this.z, mul3(rotX(-0.3), rotY(this.rot[1])), 1, { base: PICKUP_STYLE[this.kind].map((v) => v / 255) });
  }
}
