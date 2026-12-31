// Port of starfury/fx.py: 3D particles, explosions, shockwaves, debris, screen shake, floating text.
import { normal3, uniform, choice } from "./util.js";
import { D } from "./entities.js";

export class Particles {
  constructor(cap = 1400) { this.cap = cap; this.amount = 1; this.userScale = 1; this.perfScale = 1; this.p = []; this.sparks = []; }
  setQuality(cfg) { this.cap = cfg.cap; this.amount = cfg.particles; }
  burst(pos, n, speed, color, size = 0.3, life = [0.4, 1.0], colors = null) {
    n = Math.max(1, Math.trunc(n * this.amount * this.perfScale * this.userScale));
    for (let i = 0; i < n; i++) {
      const v = normal3(), nm = Math.hypot(...v) || 1, s = speed * uniform(0.25, 1), lf = uniform(life[0], life[1]);
      this.p.push([pos[0], pos[1], pos[2], v[0] / nm * s, v[1] / nm * s, v[2] / nm * s, lf, lf, size * 0.6 * uniform(0.6, 1.3), colors ? choice(colors) : color]);
    }
    if (this.p.length > this.cap) this.p.splice(0, this.p.length - this.cap);
  }
  spark(pos, n, speed, color = [255, 200, 120], life = [0.25, 0.6]) {
    n = Math.max(1, Math.trunc(n * this.amount * this.perfScale * this.userScale));
    for (let i = 0; i < n; i++) {
      const v = normal3(), nm = Math.hypot(...v) || 1, s = speed * uniform(0.4, 1), lf = uniform(life[0], life[1]);
      this.sparks.push([pos[0], pos[1], pos[2], v[0] / nm * s, v[1] / nm * s, v[2] / nm * s, lf, lf, color]);
    }
    if (this.sparks.length > 260) this.sparks.splice(0, this.sparks.length - 260);
  }
  emit(pos, vel, color, size = 0.25, life = 0.35, spread = 1) {
    this.p.push([pos[0], pos[1], pos[2], vel[0] + uniform(-spread, spread), vel[1] + uniform(-spread, spread), vel[2], life, life, size, color]);
    if (this.p.length > this.cap) this.p.shift();
  }
  update(dt) {
    const drag = Math.max(0, 1 - 1.8 * dt), alive = [];
    for (const q of this.p) { q[6] -= dt; if (q[6] <= 0) continue; q[0] += q[3] * dt; q[1] += q[4] * dt; q[2] += q[5] * dt; q[3] *= drag; q[4] *= drag; alive.push(q); }
    this.p = alive; const keep = [];
    for (const q of this.sparks) { q[6] -= dt; if (q[6] <= 0) continue; q[0] += q[3] * dt; q[1] += q[4] * dt - 9 * dt * dt; q[2] += q[5] * dt; q[4] -= 9 * dt; keep.push(q); }
    this.sparks = keep;
  }
  draw(r) {
    for (const [x, y, z, , , , life, mx, size, col] of this.p) { const k = life / mx; r.addGlow(col, x, y, z, size * (1.4 + 2.4 * k), 0.35 + 0.65 * k); }
    for (const [x, y, z, vx, vy, vz, life, mx, col] of this.sparks) {
      const k = life / mx;
      [[0.55, 1.0], [0.4, 0.6], [0.28, 0.35]].forEach(([sz, lv], j) => { const t = j * 0.035; r.addGlow(j ? col : [255, 255, 255], x - vx * t, y - vy * t, z - vz * t, sz * (0.5 + k), lv * k + 0.1); });
    }
  }
}

export class Explosion {
  constructor(pos, size, duration = 0.85, delay = 0) { this.pos = pos; this.size = size; this.dur = duration; this.age = -delay; this.alive = true; }
  update(dt) { this.age += dt; if (this.age >= this.dur) this.alive = false; }
  draw(r) {
    if (this.age < 0) return;
    const t = this.age / this.dur, i = Math.min(23, Math.trunc(t * 24)), [x, y, z] = this.pos;
    r.addSprite("smoke", i, x, y, z, this.size * 1.15, { fade: false });
    r.addSprite("fire", i, x, y, z - 0.05, this.size, { additive: true, fade: false });
    if (t < 0.35) {
      r.addGlow([255, 220, 160], x, y, z, this.size * 2.2, (1 - t / 0.35) * 0.9);
      if (this.size >= 5) r.addStreak([255, 190, 120], this.pos, this.size * 7.5, (1 - t / 0.35) * 0.8);
    }
  }
}
export class Shockwave {
  constructor(pos, size, color = [255, 190, 120], duration = 0.7, delay = 0) { this.pos = pos; this.size = size; this.color = color; this.dur = duration; this.age = -delay; this.alive = true; }
  update(dt) { this.age += dt; if (this.age >= this.dur) this.alive = false; }
  draw(r) {
    if (this.age < 0) return;
    const t = this.age / this.dur, grow = 1 - (1 - t) ** 3, [x, y, z] = this.pos;
    r.addTinted("ring", 0, this.color, x, y, z, this.size * (0.15 + grow), (1 - t) ** 1.3, false);
  }
}
export class Debris {
  constructor(pos, vel, size, variant) { [this.x, this.y, this.z] = pos; this.v = vel; this.size = size; this.sheet = "asteroid" + variant; this.life = this.max = uniform(0.9, 1.6); this.ph = Math.random(); this.spin = uniform(-1.5, 1.5); this.alive = true; }
  update(dt) { this.life -= dt; if (this.life <= 0) this.alive = false; this.x += this.v[0] * dt; this.y += this.v[1] * dt; this.z += this.v[2] * dt; }
  draw(r) {
    const k = this.life / this.max, i = Math.trunc((((this.ph + this.spin * (1 - k) * 2) % 1) + 1) % 1 * 20);
    r.addSprite(this.sheet, i, this.x, this.y, this.z, this.size * (0.5 + 0.5 * k), { alpha: Math.min(1, k * 2.2), fade: false });
  }
}
export class Shake {
  constructor() { this.trauma = 0; }
  add(a) { this.trauma = Math.min(1, this.trauma + a); }
  update(dt) { this.trauma = Math.max(0, this.trauma - dt * 1.6); }
  offset() { const k = this.trauma ** 2; return [uniform(-1, 1) * k * 1.4, uniform(-1, 1) * k, uniform(-1, 1) * k * 0.05]; }
}
export class Popups {
  constructor() { this.items = []; this.on = true; }
  add(text, pos, color) { if (this.on) this.items.push([text, pos[0], pos[1], pos[2], 0, color]); }
  update(dt) { for (const it of this.items) { it[4] += dt; it[2] += dt * 2.5; } this.items = this.items.filter((i) => i[4] < 1.1); }
}
