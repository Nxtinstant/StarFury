// Port of starfury/waves.py: the endless wave scheduler (a boss every 5th wave).
import * as C from "./config.js";
import { Asteroid, Bomber, Boss, Comet, Drone, Fighter, Interceptor, Sniper } from "./entities.js";
import { uniform, choice, rng, seeded } from "./util.js";
const BOSS_EVERY = 5;
export class WaveManager {
  constructor(game) {
    this.g = game; this.levelMode = game.mode === "levels"; this.wave = this.levelMode ? game.level - 1 : 0; this.finished = false; this.total = 1;
    this.state = "intro"; this.timer = 2.4; this.schedule = []; this.t = 0; this.bossWave = false; this.wave += 1; this._build();
  }
  _line(n) { n = Math.min(12, Math.max(3, Math.trunc(n * this.g.diff.count))); const y = uniform(-3, 3); return Array.from({ length: n }, (_, i) => [0, () => new Drone(-C.PLAY_X + 2 * C.PLAY_X * i / (n - 1), y, C.SPAWN_Z, this.g, 2)]); }
  _vee(n) { n = Math.min(11, Math.max(3, Math.trunc(n * this.g.diff.count))); return Array.from({ length: n }, (_, i) => { const side = i % 2 ? -1 : 1, row = Math.floor((i + 1) / 2); return [0, () => new Drone(side * row * 3.2, row * 1.4 - 2, C.SPAWN_Z + row * 8, this.g, 0.5)]; }); }
  _snake(n) { n = Math.min(14, Math.max(4, Math.trunc(n * this.g.diff.count))); const x0 = uniform(-8, 8); return Array.from({ length: n }, (_, i) => [i * 0.45, () => new Drone(x0, uniform(-4, 4), C.SPAWN_Z, this.g, 7, 0)]); }
  _fighters(n) { n = Math.min(6, Math.max(1, Math.round(n * this.g.diff.count))); return Array.from({ length: n }, (_, i) => [i * 1.2, () => new Fighter(uniform(-11, 11), uniform(-5, 5), C.SPAWN_Z, this.g)]); }
  _interceptors(n) { n = Math.min(6, Math.max(2, Math.round(n * this.g.diff.count))); return Array.from({ length: n }, (_, i) => [i * 0.7, () => new Interceptor(uniform(-12, 12), uniform(-5, 5), C.SPAWN_Z + i * 6, this.g)]); }
  _bombers(n) { n = Math.min(3, Math.max(1, Math.round(n * this.g.diff.count * 0.6))); return Array.from({ length: n }, (_, i) => [i * 2, () => new Bomber(uniform(-9, 9), uniform(-2, 3), C.SPAWN_Z, this.g)]); }
  _snipers(n) { n = Math.min(4, Math.max(1, Math.round(n * this.g.diff.count * 0.7))); return Array.from({ length: n }, (_, i) => [i * 1.6, () => new Sniper((i % 2 ? -1 : 1) * uniform(8, 13), uniform(-3, 4), C.SPAWN_Z, this.g)]); }
  _rocks(n) {
    n = Math.min(10, Math.max(3, Math.trunc(n * this.g.diff.count)));
    return Array.from({ length: n }, (_, i) => { const Cls = (i % 3 === 2 || (this.wave > 3 && i % 5 === 1)) ? Comet : Asteroid; return [i * 0.55, () => new Cls(uniform(-C.PLAY_X, C.PLAY_X), uniform(-C.PLAY_Y, C.PLAY_Y), C.SPAWN_Z, this.g)]; });
  }
  _build() {
    const old = rng.f; try { this._build2(); } finally { rng.f = old; }
  }
  _build2() {
    const w = this.wave; this.schedule = []; this.t = 0; let s, fighters;
    if (this.levelMode) { rng.f = seeded(w * 7919 + 13); this.bossWave = w % C.BOSS_LEVEL_EVERY === 0; s = C.levelStrength(w); fighters = w >= 4; }
    else {
      this.bossWave = w % BOSS_EVERY === 0;
      if (this.bossWave) { this.schedule = [[1.0, () => new Boss(Math.floor(w / BOSS_EVERY), this.g)]]; return; }
      s = w; fighters = w >= 2;
    }
    const pool = [this._line, this._vee, this._snake, this._rocks]; if (fighters) pool.push(this._fighters);
    const small = new Set([this._fighters, this._interceptors, this._bombers, this._snipers]);
    if (s >= 2) pool.push(this._interceptors); if (s >= 4) pool.push(this._snipers); if (s >= 6) pool.push(this._bombers);
    let groups = 3 + Math.floor(s / 2.5), gap = [1.8, 3.0]; let t = 0.5;
    if (this.levelMode) { groups = Math.min(52, 20 + Math.floor(this.wave / 5)) - (this.bossWave ? 6 : 0); gap = [2.8, 4.0]; }
    for (let i = 0; i < groups; i++) {
      const maker = choice(pool), size = !small.has(maker) ? 4 + Math.floor(s / 2) : 1 + Math.floor(s / 3);
      for (const [dt, fn] of maker.call(this, size)) this.schedule.push([t + dt, fn]);
      t += uniform(gap[0], gap[1]);
    }
    if (this.levelMode && this.bossWave) this.schedule.push([t + 3.0, () => new Boss(Math.floor(this.wave / C.BOSS_LEVEL_EVERY), this.g)]);
    this.schedule.sort((a, b) => a[0] - b[0]); this.total = this.schedule.length;
  }
  update(dt) {
    const g = this.g;
    if (this.state === "intro") { this.timer -= dt; if (this.timer <= 0) { this.state = "run"; this.t = 0; if (this.bossWave) g.audio.play("alarm"); } }
    else if (this.state === "run") {
      this.t += dt;
      if (this.levelMode && !g.enemies.length && this.schedule.length && this.schedule[0][0] - this.t > 1.4) this.t = this.schedule[0][0] - 1.4;
      while (this.schedule.length && this.schedule[0][0] <= this.t) { const [, fn] = this.schedule.shift(); g.enemies.push(fn()); }
      if (!this.schedule.length && !g.enemies.length) { this.state = "clear"; this.timer = 2.6; const bonus = 500 * (this.levelMode ? 1 : this.wave); g.addScore(bonus, false); g.bonus = bonus; g.audio.play("wave"); }
    } else if (this.levelMode) { this.timer -= dt; if (this.timer <= 0 && !this.finished) { this.finished = true; g.levelWon(); } }
    else { this.timer -= dt; if (this.timer <= 0) { this.wave += 1; this._build(); this.state = "intro"; this.timer = 2.4; } }
  }
  get progress() { return 1 - this.schedule.length / Math.max(1, this.total); }
  get banner() {
    if (this.state === "intro") {
      if (this.levelMode) return [`LEVEL ${this.wave}`, this.bossWave ? "BOSS AT THE END" : null];
      if (this.bossWave) return ["WARNING", "BOSS INCOMING"];
      const first = (this.wave - 1) % C.WAVES_PER_STAGE === 0;
      return [`WAVE ${this.wave}`, first ? C.STAGE_NAMES[C.stageForWave(this.wave)].toUpperCase() : null];
    }
    if (this.state === "clear") return [this.levelMode ? "LEVEL CLEARED" : "WAVE CLEARED", `+${this.g.bonus || 0}`];
    return null;
  }
}
