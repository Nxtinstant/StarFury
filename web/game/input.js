// Keyboard, gamepad and touch input for the game (same mapping as starfury/inputs.py: WASD/arrows, Space/Z fire, B/X bomb, P/Esc pause).
export class Input {
  constructor() {
    this.keys = new Set(); this.touch = { x: 0, y: 0, fire: false }; this.pressed = []; this.padBomb = false; this.padPause = false;
    addEventListener("keydown", (e) => {
      if (e.repeat) return; this.keys.add(e.code); this.pressed.push(e.code);
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
    });
    addEventListener("keyup", (e) => this.keys.delete(e.code));
    addEventListener("blur", () => this.keys.clear());
  }
  down(...codes) { return codes.some((c) => this.keys.has(c)); }
  pad() { const ps = navigator.getGamepads?.() || []; return [...ps].find((p) => p) || null; }
  move() {
    let x = (this.down("ArrowRight", "KeyD") ? 1 : 0) - (this.down("ArrowLeft", "KeyA") ? 1 : 0), y = (this.down("ArrowUp", "KeyW") ? 1 : 0) - (this.down("ArrowDown", "KeyS") ? 1 : 0);
    const p = this.pad();
    if (p) { const ax = p.axes[0] || 0, ay = -(p.axes[1] || 0); if (Math.abs(ax) > 0.15) x += ax; if (Math.abs(ay) > 0.15) y += ay; }
    x += this.touch.x; y += -this.touch.y;                   // touch stick: screen y is down
    x = Math.max(-1, Math.min(1, x)); y = Math.max(-1, Math.min(1, y));
    if (x && y && Math.abs(x) === 1 && Math.abs(y) === 1) { x *= 0.8; y *= 0.8; }
    return [x, y];
  }
  firing() { const p = this.pad(); return this.down("Space", "KeyZ", "KeyJ") || this.touch.fire || !!(p && (p.buttons[0]?.pressed || p.buttons[7]?.pressed)); }
  /** Events since the last call: "bomb", "pause". */
  events() {
    const out = []; for (const c of this.pressed) { if (c === "KeyB" || c === "KeyX") out.push("bomb"); if (c === "KeyP" || c === "Escape") out.push("pause"); }
    this.pressed.length = 0; const p = this.pad();
    if (p) { const b = !!p.buttons[1]?.pressed, s = !!p.buttons[9]?.pressed; if (b && !this.padBomb) out.push("bomb"); if (s && !this.padPause) out.push("pause"); this.padBomb = b; this.padPause = s; }
    if (this.touchBomb) { out.push("bomb"); this.touchBomb = false; }
    return out;
  }
}
