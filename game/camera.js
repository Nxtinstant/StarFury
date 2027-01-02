// Port of starfury/engine3d.py (Renderer) + the scene parts of glscene.py: a perspective camera looking down +z, a depth-sorted
// sprite queue, the star field, drifting clouds, twinkles, shooting stars, backdrops with the planet-to-planet flight, and lights.
// World space: x right, y up, z forward (away from the camera). The player sits on z = 0.
import { LW, LH, NORMAL, ADD } from "../render.js";
import { NEAR, QUALITY } from "./config.js";
import { clamp, pymod, uniform } from "./util.js";

export const FADE_SECONDS = 9.0;
const APPROACH_SECONDS = 80.0;
const sm = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const CLOUD = { earth: [70, 110, 170], moon: [110, 110, 125], gas: [190, 120, 70], mars: [190, 80, 55], nebula: [150, 70, 190], deepfield: [80, 90, 200] };

export class Camera {
  constructor(rd) {
    this.rd = rd;
    this.cx = LW / 2; this.cy = LH * 0.42; this.f = this.f0 = 820; this.zoom = 1;
    this.cam = [0, 3, -16]; this.roll = 0; this.nearFade = 0;
    this.q = []; this.lights = []; this._litN = 0; this.time = 0; this.speed = 60; this.speedEff = 60; this.warpNow = 0;
    this.quality = "High"; this.cfg = QUALITY.High; this.perf = 0;
    this.nStars = 520; this.stars = new Float32Array(this.nStars * 3);
    for (let i = 0; i < this.nStars; i++) { this.stars[i * 3] = uniform(-260, 260); this.stars[i * 3 + 1] = uniform(-40, 200); this.stars[i * 3 + 2] = uniform(15, 420); }
    this.key = "earth"; this.prev = null; this.fade = 1; this.keyT0 = 0; this.prevAge = 0; this.fadeLen = FADE_SECONDS;
    this.bds = {}; this.fg = []; this.fgT = -9;
    this.tw = Array.from({ length: 24 }, () => [uniform(0, LW), uniform(0, LH * 0.9), uniform(0, 6.28)]);
    this.meteors = []; this.meteorT = 3.0; this.lastT = 0;
    this._cloudSheets = null;
    this.px = 0; this.py = 0;
  }
  setQuality(name) { if (!QUALITY[name]) name = "High"; this.quality = name; this.cfg = QUALITY[name]; }

  // ------------------------------------------------------------- backdrops
  async need(key) { if (!this.bds[key]) this.bds[key] = await this.rd.loadBackdrop(key); return this.bds[key]; }
  goto(key, instant = false, seconds = FADE_SECONDS) {
    if (key === this.key && (this.prev === null || instant)) { if (instant) { this.prev = null; this.fade = 1; this.keyT0 = this.time; } return; }
    if (instant) { this.key = key; this.prev = null; this.fade = 1; this.keyT0 = this.time; return; }
    if (key === this.key) return;
    this.prevAge = this.time - this.keyT0; this.prev = this.key; this.key = key; this.fade = 0; this.keyT0 = this.time; this.fadeLen = seconds;
  }
  grow(age) { return 1 + 0.14 * sm(age / APPROACH_SECONDS); }
  transit() {
    if (this.prev === null || this.fade >= 1) return null;
    const f = this.fade, e = sm(f / 0.55), g = sm((f - 0.30) / 0.70);
    return { oldZp: 1 + 1.6 * e * e, oldZb: 1 + 0.25 * e, dark: sm((f - 0.25) / 0.30), newZp: 0.28 + 0.72 * (1 - (1 - g) ** 2), alpha: sm((f - 0.36) / 0.34), warp: Math.sin(Math.PI * f) ** 1.3 };
  }
  /** The point a planet shrinks towards (so a planet cut by its picture edge never shows the cut). */
  anchor(rect, size, zp, pad = 48) {
    const [x, y, rw, rh] = rect, [bw, bh] = size, ax = 640, ay = 360, s = clamp((1 - zp) * 8, 0, 1);
    if (s <= 0) return [ax, ay];
    let tx = ax, ty = ay;
    if (x <= 2) tx = x - pad; else if (x + rw >= bw - 2) tx = x + rw - pad;
    if (y <= 2) ty = y - pad; else if (y + rh >= bh - 2) ty = y + rh - pad;
    return [ax + (tx - ax) * s, ay + (ty - ay) * s];
  }
  _backdrop(key, age, zp = 1, zb = 1) {
    const bd = this.bds[key]; if (!bd) return;
    const anchor = bd.rect ? this.anchor(bd.rect, [bd.bw, bd.bh], zp) : null;
    this.rd.backdrop(bd, this.cam, this.time, { zp, zb, grow: this.grow(age), anchor });
  }
  sky() {
    const rd = this.rd, tr = this.transit();
    if (tr) {
      this._backdrop(this.prev, this.prevAge, tr.oldZp, tr.oldZb);
      if (tr.dark > 0.005) rd.quad(rd.white, 0, LW / 2, LH / 2, LW, LH, 0, NORMAL, tr.dark, null, true, null, [0, 0, 0]);
      if (tr.alpha > 0.005) { rd.beginLayer(); this._backdrop(this.key, this.time - this.keyT0, tr.newZp); rd.endLayer(); rd.compositeFade(tr.alpha); }
    } else this._backdrop(this.key, this.time - this.keyT0);
  }

  // ------------------------------------------------------------- lights, projection
  begin() { this.q.length = 0; this.lights.length = 0; this._litN = 0; this.cx = LW / 2; this.cy = LH * 0.42; this.f = this.f0 * this.zoom * Math.min(1, LW / 1280); }
  addLight(pos, color, radius, k = 1) { if (this.lights.length < 10 && k > 0.03) this.lights.push([pos, color, radius, k]); }
  _lightAt(x, y, z) {
    let r = 0, g = 0, b = 0;
    for (const [lp, col, rad, k] of this.lights) {
      const dx = x - lp[0], dy = y - lp[1], dz = z - lp[2], d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < rad * rad) { const f = (1 - Math.sqrt(d2) / rad) ** 2 * k; r += col[0] * f; g += col[1] * f; b += col[2] * f; }
    }
    if (r + g + b < 40) return null;
    const q = (v) => Math.min(150, Math.trunc(v) - (Math.trunc(v) % 12));
    return [q(r), q(g), q(b)];
  }
  /** Project a world point. Returns the depth; screen position in this.px / this.py. Depth <= NEAR means behind the camera. */
  project(x, y, z) {
    let px = x - this.cam[0], py = y - this.cam[1];
    const pz = z - this.cam[2];
    if (this.roll) { const c = Math.cos(this.roll), s = Math.sin(this.roll), nx = px * c - py * s; py = px * s + py * c; px = nx; }
    if (pz <= NEAR || !isFinite(px + py + pz)) return pz === pz ? Math.min(pz, 0) : 0;
    this.px = this.cx + this.f * px / pz; this.py = this.cy - this.f * py / pz;
    return pz;
  }
  static depthFade(z) { return clamp((135 - z) / 35, 0, 1); }

  /** Place a square sprite spanning `units` world units. sheet = name, frame = index. */
  addSprite(sheet, frame, x, y, z, units, o = {}) {
    const zz = this.project(x, y, z); if (zz <= NEAR) return;
    const sx = this.px, sy = this.py, px = units * this.f / zz;
    if (px < 2 || px > 1600) return;
    let alpha = o.alpha ?? 1, level = o.level ?? 1; const additive = !!o.additive;
    if (this.nearFade && zz < 2.5 + this.nearFade) {
      const nk = (zz - 2.5) / this.nearFade; if (nk <= 0.02) return;
      if (additive) level *= nk; else alpha *= nk;
    }
    if (o.fade !== false) { const k = Camera.depthFade(zz); if (k <= 0.01) return; if (additive) level *= k; else alpha *= k; }
    const sid = typeof sheet === "number" ? sheet : this.rd.sheetIdx[sheet];
    if (additive) { this.q.push([zz, sid, frame, sx, sy, px, px, 0, ADD, level, null, true, o.rgb || null]); return; }
    const ang = o.angle || 0;
    const lit = (this.lights.length && px >= 30 && this._litN < 6 && this.perf < 2) ? this._lightAt(x, y, z) : null;
    if (lit) this._litN++;
    const v = 105 * clamp(o.flash || 0, 0, 1);
    this.q.push([zz, sid, frame, sx, sy, px, px, ang, NORMAL, alpha, [(v + (lit ? lit[0] : 0)) / 255, (v + (lit ? lit[1] : 0)) / 255, (v + (lit ? lit[2] : 0)) / 255], true, null]);
  }
  /** A lit 3D model. rot = row-major 3x3 (model -> world), scale = world units per model unit. */
  addMesh(name, x, y, z, rot, scale, o = {}) {
    const zz = this.project(x, y, z); if (zz <= NEAR) return;
    let alpha = 1;
    if (this.nearFade && zz < 2.5 + this.nearFade) { const nk = (zz - 2.5) / this.nearFade; if (nk <= 0.02) return; alpha *= nk; }
    const k = Camera.depthFade(zz); if (k <= 0.01) return; alpha *= k;
    const lit = (this.lights.length && this._litN < 6 && this.perf < 2) ? this._lightAt(x, y, z) : null; if (lit) this._litN++;
    const v = 105 / 255 * clamp(o.flash || 0, 0, 1);
    this.q.push([zz, -1, name, [x, y, z], new Float32Array([rot[0], rot[3], rot[6], rot[1], rot[4], rot[7], rot[2], rot[5], rot[8]]), scale, alpha,
      [v + (lit ? lit[0] / 255 : 0), v + (lit ? lit[1] / 255 : 0), v + (lit ? lit[2] / 255 : 0)], o.base || null, o.accent || null, o.ice || 0, o.seed || 0]);
  }
  /** A soft round light of any colour. */
  addGlow(color, x, y, z, units, level = 1) {
    const zz = this.project(x, y, z); if (zz <= NEAR) return;
    const sx = this.px, sy = this.py, px = units * this.f / zz;
    if (px < 2 || px > 1600) return;
    if (this.nearFade && zz < 2.5 + this.nearFade) { const nk = (zz - 2.5) / this.nearFade; if (nk <= 0.02) return; level *= nk; }
    const k = Camera.depthFade(zz); if (k <= 0.01) return; level *= k;
    const qz = (v) => Math.min(255, Math.trunc(v) - (Math.trunc(v) % 20) + 10) / 255;
    this.q.push([zz, this.rd.glowMask, 0, sx, sy, px, px, 0, ADD, level, null, 2, [qz(color[0]), qz(color[1]), qz(color[2])]]);
  }
  /** Elongated shot between two world points (the plasma sprite, optionally recoloured). */
  addBolt(head, tail, width, level = 1, color = null) {
    const hz = this.project(head[0], head[1], head[2]); const hx = this.px, hy = this.py;
    const tz = this.project(tail[0], tail[1], tail[2]); const tx = this.px, ty = this.py;
    if (hz <= NEAR || tz <= NEAR) return;
    const dx = hx - tx, dy = hy - ty; let length = Math.hypot(dx, dy);
    const wpx = Math.max(3, this.f * width / ((hz + tz) / 2));
    length = Math.max(length * 1.25, wpx * 1.6);
    const k = Camera.depthFade(hz); if (k <= 0.01) return;
    const ang = Math.atan2(-dx, -dy) * 180 / Math.PI;
    const sid = this.rd.sheetIdx.bolt;
    if (!color || (color[0] === 90 && color[1] === 220 && color[2] === 255)) this.q.push([(hz + tz) / 2, sid, 0, (hx + tx) / 2, (hy + ty) / 2, wpx, length, ang, ADD, level * k, null, true, null]);
    else { const q = (v) => (Math.trunc(v) - (Math.trunc(v) % 24) + 12) / 255; this.q.push([(hz + tz) / 2, sid, 0, (hx + tx) / 2, (hy + ty) / 2, wpx, length, ang, ADD, level * k, null, 3, [q(color[0]), q(color[1]), q(color[2])]]); }
  }
  /** Tinted ring/flare (additive sprite multiplied by a colour). */
  addTinted(sheet, frame, color, x, y, z, units, level, fade = false) {
    const c = color.map((v) => (Math.min(255, Math.trunc(v) - (Math.trunc(v) % 12) + 6)) / 255);
    this.addSprite(sheet, frame, x, y, z, units, { additive: true, level, fade, rgb: c });
  }
  addStreak() { /* lens streak: added with the explosion polish pass */ }
  addDistortion() { /* heat-haze ring: added with the explosion polish pass */ }

  // ------------------------------------------------------------- background update
  update(dt, speed) {
    this.time += dt; if (speed !== undefined) this.speed = speed;
    if (this.fade < 1) { this.fade = Math.min(1, this.fade + dt / this.fadeLen); if (this.fade >= 1) this.prev = null; }
    const tr = this.transit(); this.warpNow = tr ? tr.warp : 0;
    this.speedEff = this.speed * (1 + 5 * this.warpNow);
    const s = this.stars;
    for (let i = 0; i < this.nStars; i++) {
      s[i * 3 + 2] -= this.speedEff * dt * 1.6;
      if (s[i * 3 + 2] < 6) { s[i * 3 + 2] += 414; s[i * 3] = uniform(-260, 260); s[i * 3 + 1] = uniform(-40, 200); }
    }
  }
  updateFg(dt, speed) {
    const want = this.perf < 1 ? this.cfg.fg : 0; this.fgT = this.time;
    this.fg = this.fg.filter((o) => o[2] > 3); for (const o of this.fg) { o[2] -= (speed * 0.45 + 8) * dt; o[0] += o[5] * dt; }
    if (this.fg.length < want && Math.random() < dt * 1.3) { const side = Math.random() < 0.5 ? 1 : -1; this.fg.push([side * uniform(15, 30), uniform(-10, 16), 70, Math.floor(Math.random() * 4), uniform(5, 11), side * uniform(0.5, 3)]); }
  }

  // ------------------------------------------------------------- scene layers
  _cloudTiles() {
    if (this._cloudSheets) return;
    const mk = (seed, p) => {
      const w = 320, h = 180; let st = seed * 7919 + 1; const rnd = () => (st = (st * 16807) % 2147483647) / 2147483647;
      const out = new Float32Array(w * h);
      for (let o = 0; o < 6; o++) {                                   // periodic value noise, amplitude falling like 1/f^p
        const gw = 2 << o, gh = Math.max(2, Math.round(gw * h / w)), lat = new Float32Array(gw * gh).map(() => rnd() * 2 - 1), amp = Math.pow(2, -o * (p - 1));
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const fx = x / w * gw, fy = y / h * gh, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
          const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty), g = (a, b) => lat[(b % gh) * gw + (a % gw)];
          out[y * w + x] += amp * ((g(x0, y0) * (1 - sx) + g(x0 + 1, y0) * sx) * (1 - sy) + (g(x0, y0 + 1) * (1 - sx) + g(x0 + 1, y0 + 1) * sx) * sy);
        }
      }
      let m = 0, v = 0; for (const a of out) m += a; m /= out.length; for (const a of out) v += (a - m) ** 2; const sd = Math.sqrt(v / out.length) + 1e-6;
      const px = new Uint8Array(w * h * 4);
      for (let i = 0; i < out.length; i++) { const a = Math.pow(clamp((((out[i] - m) / sd) + 0.4) / 2.6, 0, 1), 1.6), b = Math.round(a * 255); px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = b; px[i * 4 + 3] = 255; }
      return this.rd.addSheet("_cloud" + seed, [px], w, h, { repeat: true });
    };
    this._cloudSheets = [mk(1, 2.2), mk(2, 1.6)];
  }
  clouds() {
    if (this.quality === "Low") return;
    this._cloudTiles(); const t = this.time, c = CLOUD[this.key] || [100, 100, 150];
    [[16, 5, 7], [-10, 3, 14]].forEach(([sx, sy, par], i) => {
      const lvl = [0.09, 0.06][i], ox = pymod(Math.trunc(t * sx - this.cam[0] * par), LW), oy = pymod(Math.trunc(t * sy - (this.cam[1] - 3) * par), LH);
      this.rd.quad(this._cloudSheets[i], 0, LW / 2, LH / 2, LW, LH, 0, ADD, 1, null, false, [-ox / LW, -oy / LH, 1 - ox / LW, 1 - oy / LH], [c[0] / 255 * lvl, c[1] / 255 * lvl, c[2] / 255 * lvl]);
    });
  }
  stars_() {
    const n = this.cfg.stars, s = this.stars, streak = Math.max(0.4, this.speedEff * 0.03), rd = this.rd;
    const roll = this.roll, c = Math.cos(roll), sn = Math.sin(roll);
    const proj = (i, zadd) => {
      let x = s[i * 3] - this.cam[0], y = s[i * 3 + 1] - this.cam[1]; const z = s[i * 3 + 2] - this.cam[2] + zadd;
      if (roll) { const nx = x * c - y * sn; y = x * sn + y * c; x = nx; }
      const zz = Math.max(z, 1e-3); return [this.cx + this.f * x / zz, this.cy - this.f * y / zz, z];
    };
    for (let i = 0; i < n; i++) {
      const a = proj(i, 0), b = proj(i, streak);
      if (!(a[2] > 1 && b[2] > 1 && a[0] >= 0 && a[0] < LW && a[1] >= 0 && a[1] < LH)) continue;
      const zs = s[i * 3 + 2], br = clamp((120 + 135 * (1 - Math.min(zs, 420) / 420)) / 255, 0, 1), bl = Math.min(1, br + 30 / 255), wid = zs > 120 ? 1.2 : 2.2;
      rd.line(a[0], a[1], b[0], b[1], wid, br, br, bl);
      if (br > 0.82) { const v = br * 0.55 * 0.35; rd.line(a[0] - 2.5, a[1], a[0] + 2.5, a[1], 5, v, v, bl * 0.55 * 0.35); rd.line(a[0], a[1] - 2.5, a[0], a[1] + 2.5, 5, v, v, bl * 0.55 * 0.35); }
    }
  }
  live() {
    if (this.quality === "Low") return;
    const t = this.time, rd = this.rd;
    for (const [x, y, ph] of this.tw) { const k = 0.5 + 0.5 * Math.sin(t * 2.2 + ph); if (k > 0.55) { const v = (80 + 175 * k) / 255; rd.line(x - 3.5, y, x + 3.5, y, 1.2, v, v, v); rd.line(x, y - 3.5, x, y + 3.5, 1.2, v, v, v); } }
    const dt = Math.max(0, t - (this.lastT || t)); this.lastT = t; this.meteorT -= dt;
    if (this.meteorT <= 0) { this.meteorT = uniform(4, 9); this.meteors.push([uniform(100, LW), uniform(20, 220), 0]); }
    for (const m of this.meteors) {
      m[2] += dt; const k = m[2] / 0.55, hx = m[0] - 520 * m[2], hy = m[1] + 240 * m[2], al = Math.max(0, 1 - k);
      for (let j = 0; j < 12; j++) { const f = j / 12, v = al * (1 - f); if (v > 0.03) rd.line(hx + f * 90, hy - f * 42, hx + (f + 0.07) * 90, hy - (f + 0.07) * 42, j < 4 ? 3 : 2, v, v, Math.min(1, v + 0.1)); }
    }
    this.meteors = this.meteors.filter((m) => m[2] < 0.55);
  }
  _drawFg() {
    for (const [x, y, z, v, units] of this.fg) {
      const zz = this.project(x, y, z); if (zz <= NEAR) continue;
      const px = units * this.f / zz; if (px < 40 || px > 520) continue;
      const fade = clamp((zz - 3) / 6, 0, 1) * clamp((70 - zz) / 12, 0, 1);
      if (fade > 0.03 && this.rd.sheetIdx["_fgrock" + (v % 3)] !== undefined) this.q.push([zz, this.rd.sheetIdx["_fgrock" + (v % 3)], 0, this.px, this.py, px, px, 0, NORMAL, 190 / 255 * fade, [0, 0, 0], true, null]);
    }
  }
  /** Build blurred, darkened copies of an asteroid frame for the out-of-focus rocks that drift past the edges. */
  buildFg() {
    for (let v = 0; v < 3; v++) {
      const raw = this.rd.raw?.["asteroid" + v]; if (!raw) continue;
      const m = raw.m, c1 = new OffscreenCanvas(m.w, m.h), g1 = c1.getContext("2d"), i = 3, r = Math.floor(i / m.cols), q = i % m.cols;
      const small = new OffscreenCanvas(Math.max(8, m.w / 9 | 0), Math.max(8, m.w / 9 | 0)), gs = small.getContext("2d");
      gs.imageSmoothingQuality = "high"; gs.drawImage(raw.img, q * m.w, r * m.h, m.w, m.h, 0, 0, small.width, small.height);
      g1.imageSmoothingQuality = "high"; g1.drawImage(small, 0, 0, m.w, m.h);
      g1.globalCompositeOperation = "multiply"; g1.fillStyle = "rgb(150,150,165)"; g1.fillRect(0, 0, m.w, m.h);
      g1.globalCompositeOperation = "destination-in"; g1.drawImage(small, 0, 0, m.w, m.h);          // keep the soft outline of the blurred rock
      const id = g1.getImageData(0, 0, m.w, m.h); this.rd.addSheet("_fgrock" + v, [new Uint8Array(id.data.buffer)], m.w, m.h);
    }
  }

  /** Draw the whole scene for this frame: backdrop, clouds, stars, twinkles, then every queued sprite far to near. */
  render() {
    const rd = this.rd;
    this.sky(); this.clouds(); this.stars_(); this.live();
    if (this.fg.length && this.time - this.fgT < 0.25) this._drawFg();
    this.q.sort((a, b) => b[0] - a[0]);
    for (const it of this.q) { if (it[1] === -1) { rd.drawMesh(it[2], it[3], this, { rot: it[4], scale: it[5], alpha: it[6], tint: it[7], base: it[8], accent: it[9], ice: it[10], seed: it[11] }); continue; } rd.quad(it[1], it[2], it[3], it[4], it[5], it[6], it[7], it[8], it[9], it[10], it[11], null, it[12]); }
  }
}
