// Port of starfury/netsync.py: keeps the two players' views of the battle in step.
// The host runs the whole battle. About 20 times a second it describes what changed (new things, things that left their predicted
// path, health changes) and the guest fills in the gaps by moving everything along its last known velocity.
import { Drone, Fighter, Interceptor, Bomber, Sniper, Asteroid, Comet, Boss, Pickup, EnemyBullet, PlayerBullet } from "./entities.js";

export const CLASSES = { Drone, Fighter, Interceptor, Bomber, Sniper, Asteroid, Comet, Boss, Pickup, EnemyBullet, PlayerBullet };
export const LISTS = ["enemies", "ebullets", "pbullets", "pickups"];
const LCODE = Object.fromEntries(LISTS.map((n, i) => [n, i]));
// attributes the drawing code reads, per class. ALWAYS ones change every frame (timers) and go with every snapshot.
const EXTRA = {
  PlayerBullet: ["width", "col"], EnemyBullet: ["color", "homing", "speed", "size"], Drone: ["mode"], Sniper: ["lock"], Asteroid: ["idx", "size", "scale", "radius"],
  Comet: ["idx", "size", "scale", "radius", "tail", "isComet"], Boss: ["model", "maxHp", "name", "phase", "mk"], Pickup: ["kind"],
};
const ALWAYS = { Sniper: ["charge"], Boss: ["charge", "blinkT", "shiftT"] };
const OWN_RADIUS = ["Fighter", "Interceptor", "Bomber", "Sniper", "Drone", "Boss"];
let counter = 0;
export const nid = (e) => (e._nid ??= ++counter);

export const q = (v) => {
  if (typeof v === "number") return Math.round(v * 1000) / 1000;
  if (Array.isArray(v)) return v.map(q);
  if (v && typeof v === "object") { const o = {}; for (const k of Object.keys(v)) o[k] = q(v[k]); return o; }
  return v;
};
const simple = (v) => { try { const s = JSON.stringify(v); return s !== undefined && s.length < 260; } catch (_) { return false; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const r2 = (v) => Math.round(v * 100) / 100;

/** Host side. One call to snapshot() per outgoing packet. */
export class Encoder {
  constructor() { this.sent = new Map(); this.keyframeT = -9; }
  /** Forget what the guest knows: the next snapshot describes every object in full (used after a broker switch). */
  resync() { this.sent.clear(); this.keyframeT = -9; }
  snapshot(g, now) {
    const key = now - this.keyframeT > 2.0; if (key) this.keyframeT = now;
    const ents = {}, live = new Set();
    for (const lname of LISTS) for (const e of g[lname]) {
      if (!e.alive || (lname === "pbullets" && (e.owner ?? 1) !== 1)) continue;
      const name = e.constructor.name; if (!CLASSES[name] || CLASSES[name] !== e.constructor) continue;
      const id = nid(e); live.add(id); let rec = this.sent.get(id); const d = {};
      if (!rec) {
        d.c = name; d.l = LCODE[lname]; d.age = r2(e.age); d.k = e.kind; d.p = [r2(e.x), r2(e.y), r2(e.z), r2(e.vx), r2(e.vy), r2(e.vz)]; d.rot = q(e.rot); d.spin = q(e.spin); d.hp = q(e.hp); d.flash = q(e.flash);
        if (OWN_RADIUS.includes(name)) d.radius = e.radius;
        const attrs = {};
        for (const a of [...(EXTRA[name] || []), ...(ALWAYS[name] || [])]) if (e[a] !== undefined && simple(e[a])) { d[a] = q(e[a]); if ((EXTRA[name] || []).includes(a)) attrs[a] = d[a]; }
        this.sent.set(id, { t: now, pos: [e.x, e.y, e.z], v: [e.vx, e.vy, e.vz], rot: [...e.rot], spin: [...e.spin], hp: e.hp, flash: e.flash, attrs });
      } else {
        const t = now - rec.t, px = rec.pos[0] + rec.v[0] * t, py = rec.pos[1] + rec.v[1] * t, pz = rec.pos[2] + rec.v[2] * t;
        const err = Math.abs(px - e.x) + Math.abs(py - e.y) + Math.abs(pz - e.z), dv = Math.abs(rec.v[0] - e.vx) + Math.abs(rec.v[1] - e.vy) + Math.abs(rec.v[2] - e.vz);
        if (key || err > 0.4 || dv > 0.8) { d.p = [r2(e.x), r2(e.y), r2(e.z), r2(e.vx), r2(e.vy), r2(e.vz)]; rec.t = now; rec.pos = [e.x, e.y, e.z]; rec.v = [e.vx, e.vy, e.vz]; }
        let rerr = 0; for (let i = 0; i < 3; i++) rerr += Math.abs(rec.rot[i] + rec.spin[i] * t - e.rot[i]);
        if (key || rerr > 0.25 || e.spin.some((s, i) => s !== rec.spin[i])) { d.rot = q(e.rot); d.spin = q(e.spin); rec.rot = [...e.rot]; rec.spin = [...e.spin]; }
        if (e.hp !== rec.hp) { d.hp = q(e.hp); rec.hp = e.hp; }
        if (e.flash > rec.flash + 0.3 || key) d.flash = q(e.flash); rec.flash = e.flash;
        for (const a of EXTRA[name] || []) if (e[a] !== undefined) { const v = q(e[a]); if (!same(rec.attrs[a], v) && simple(v)) { d[a] = v; rec.attrs[a] = v; } }
        for (const a of ALWAYS[name] || []) if (e[a] !== undefined) d[a] = q(e[a]);
        if (key) d.age = r2(e.age);
      }
      if (Object.keys(d).length) ents[id] = d;
    }
    const gone = []; for (const id of this.sent.keys()) if (!live.has(id)) gone.push(id); for (const id of gone) this.sent.delete(id);
    return { e: ents, rm: gone, key: key ? 1 : 0, live: key ? [...live] : null };
  }
}

/** Guest side: applies packets to the guest scene's entity lists. */
export class Decoder {
  constructor() { this.objs = new Map(); this.where = new Map(); this.unknown = 0; }
  apply(g, snap) {
    for (const id of snap.rm || []) this._remove(id);
    for (const [sid, d] of Object.entries(snap.e || {})) {
      const id = +sid; let o = this.objs.get(id);
      if (!o) {
        if (!("c" in d)) { this.unknown++; continue; }                    // an update for something we never saw; the next keyframe fixes it
        o = this._make(d); const lname = LISTS[d.l]; g[lname].push(o); this.objs.set(id, o); this.where.set(id, lname);
      }
      this._update(o, d);
    }
    if (snap.live) { const live = new Set(snap.live); for (const id of [...this.objs.keys()]) if (!live.has(id)) this._remove(id); }
  }
  _make(d) {
    const o = Object.create(CLASSES[d.c].prototype);
    Object.assign(o, { alive: true, hitIds: new Set(), target: null, _net: true, owner: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rot: [0, 0, 0], spin: [0, 0, 0], scale: 1, hp: 1, flash: 0, age: 0, prevZ: 0, radius: 1, score: 0, charge: 0, blinkT: 0, shiftT: 0, lock: [0, 0, 0] });
    if (d.c === "PlayerBullet") Object.assign(o, { radius: 0.4, col: { color: [90, 220, 255] } }); else if (d.c === "EnemyBullet") o.radius = 0.5;
    return o;
  }
  _update(o, d) {
    for (const [k, v] of Object.entries(d)) {
      if (k === "c" || k === "l") continue;
      if (k === "k") o.kind = v;
      else if (k === "p") {
        const [nx, ny, nz, vx, vy, vz] = v; o.vx = vx; o.vy = vy; o.vz = vz;
        if (!o._fresh) { o.x = nx; o.y = ny; o.z = nz; o._fresh = true; o._cx = o._cy = o._cz = 0; }
        else { o._cx = nx - o.x; o._cy = ny - o.y; o._cz = nz - o.z; }       // ease toward the corrected path instead of snapping
      } else if (k === "rot" || k === "spin") o[k] = [...v];
      else o[k] = v;
    }
    o.prevZ = o.z;
  }
  _remove(id) { const o = this.objs.get(id); this.objs.delete(id); this.where.delete(id); if (o) o.alive = false; }
  /** Dead-reckoning between packets, plus the gentle correction toward the last packet. */
  advance(dt) {
    for (const o of this.objs.values()) {
      const cx = o._cx || 0, cy = o._cy || 0, cz = o._cz || 0, k = Math.min(1, 14 * dt), sx = cx * k, sy = cy * k, sz = cz * k;
      o._cx = cx - sx; o._cy = cy - sy; o._cz = cz - sz; o.prevZ = o.z; o.age += dt;
      o.x += o.vx * dt + sx; o.y += o.vy * dt + sy; o.z += o.vz * dt + sz;
      for (let i = 0; i < 3; i++) o.rot[i] += o.spin[i] * dt;
      o.flash = Math.max(0, o.flash - dt * 6);
      if (o.blinkT > 0) o.blinkT = Math.max(0, o.blinkT - dt);
    }
  }
}

/** Shows the other player's ship smoothly however unevenly its positions arrive. Every position carries the sender's clock; the
 *  buffer learns the fastest trip and the jitter, and draws the ship that much in the past on the sender's timeline (Hermite
 *  interpolation using velocities). If the link goes quiet it carries on along its last motion, slowing, for up to 0.4 s. */
export class PathBuffer {
  constructor() { this.s = []; this.off = null; this.peak = 0; this.jit = 0.01; this._d = null; this._gt = 0; }
  get delay() { return Math.max(0.06, Math.min(0.45, 0.04 + this.jit * 2, 0.04 + this.peak * 1.3)); }
  add(now, x, y, vx = 0, vy = 0, ts = null) {
    if (ts === null || ts === undefined) ts = this.off !== null ? now - this.off : now;
    const o = now - ts;
    if (this.off === null) this.off = o; else if (o < this.off) this.off += (o - this.off) * 0.04; else this.off += 0.004;
    const ex = Math.max(0, o - this.off); this.jit += (ex - this.jit) * 0.08; this.peak = Math.max(ex, this.peak * 0.985);
    if (this.s.length && ts <= this.s[this.s.length - 1][0]) return;
    this.s.push([ts, x, y, vx, vy]); if (this.s.length > 64) this.s.splice(0, this.s.length - 64);
  }
  get(now) {
    if (!this.s.length || this.off === null) return null;
    const tgt = this.delay; if (this._d === null) this._d = tgt; else { const lim = 0.25 * Math.max(0, now - this._gt); this._d += Math.max(-lim, Math.min(lim, tgt - this._d)); }
    this._gt = now; const T = now - this.off - this._d, s = this.s;
    while (s.length > 2 && s[1][0] < T - 0.5) s.shift();
    if (T <= s[0][0]) return [s[0][1], s[0][2]];
    for (let i = 0; i < s.length - 1; i++) {
      const a = s[i], b = s[i + 1];
      if (a[0] <= T && T <= b[0]) {
        const h = Math.max(1e-4, b[0] - a[0]), u = (T - a[0]) / h, u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
        return [h00 * a[1] + h10 * h * a[3] + h01 * b[1] + h11 * h * b[3], h00 * a[2] + h10 * h * a[4] + h01 * b[2] + h11 * h * b[4]];
      }
    }
    const [t, x, y, vx, vy] = s[s.length - 1], ex = Math.min(0.4, T - t), k = ex - ex * ex / 0.8;
    return [x + vx * k, y + vy * k];
  }
}

export const pack = (obj) => JSON.stringify(obj);
export const unpack = (text) => JSON.parse(text);
