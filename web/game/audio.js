// Web Audio for the game: the PC game's own pre-made sound clips (audio/*.ogg), played with volume and stereo pan.
export class Audio {
  constructor() { this.ctx = null; this.bufs = {}; this.names = {}; this.master = 0.8; this.sfx = 1; this.mode = "menu"; this.engine = 0; this.thrust = 0; this.intensity = 0.2; this.engine_pan = 0; this.ready = false; }
  /** Call from a click / key press (browsers only allow sound after a user action). */
  unlock() { if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) { return; } this._load(); } if (this.ctx.state === "suspended") this.ctx.resume(); }
  async _load(base = "assets/audio/") {
    try {
      const man = await (await fetch(base + "manifest.json")).json();
      await Promise.all(Object.entries(man).map(async ([k, v]) => {
        const buf = await this.ctx.decodeAudioData(await (await fetch(base + v.file)).arrayBuffer()), [kind, name] = k.split("|");
        (this.names[kind + "|" + name] ||= []).push(buf);
      }));
      this.ready = true; this._startLoops();
    } catch (e) { console.warn("audio", e); }
  }
  play(name, vol = 1, pan = 0) {
    if (!this.ready) return; const list = this.names["fx|" + name]; if (!list) return;
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain(); src.buffer = list[Math.floor(Math.random() * list.length)];
    g.gain.value = Math.max(0, vol) * this.sfx * this.master; src.connect(g);
    if (this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); p.connect(this.ctx.destination); } else g.connect(this.ctx.destination);
    src.start();
  }
  _loop(key) { const l = this.names[key]; if (!l) return null; const src = this.ctx.createBufferSource(), g = this.ctx.createGain(); src.buffer = l[0]; src.loop = true; g.gain.value = 0; src.connect(g); g.connect(this.ctx.destination); src.start(); return g; }
  _startLoops() { this.loops = { idle: this._loop("fx|engine_idle"), boost: this._loop("fx|engine_boost"), pad: this._loop("music|pad"), groove: this._loop("music|groove"), drums: this._loop("music|drums"), lead: this._loop("music|lead") }; this.musicOn = false; }
  startMusic() { this.musicOn = true; } stopMusic() { this.musicOn = false; }
  /** Called every frame: engine hum follows thrust, music layers follow how tense the fight is. */
  tick() {
    if (!this.ready || !this.loops) return; const t = this.ctx.currentTime, L = this.loops, k = 0.12, set = (g, v) => g && g.gain.setTargetAtTime(Math.max(0, v), t, k);
    const eng = this.mode === "game" ? this.engine : 0;
    set(L.idle, eng * (1 - this.thrust) * 0.35 * this.sfx * this.master); set(L.boost, eng * this.thrust * 0.4 * this.sfx * this.master);
    const m = this.musicOn ? 0.6 * this.master : 0, i = this.intensity;
    set(L.pad, m * 0.7); set(L.groove, m * Math.min(1, i * 1.6) * 0.8); set(L.drums, m * Math.max(0, (i - 0.25) * 1.5) * 0.8); set(L.lead, m * Math.max(0, (i - 0.6) * 2.2) * 0.7);
  }
}
