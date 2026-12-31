// The LANGUAGE settings screen (port of the LANGUAGE choice in the PC settings). The translation engine itself is in i18n.js.
import { LW, LH } from "../render.js";
import { drawText } from "./ui.js";
import { btn, Stage, Settings } from "./menu.js";
import { NAMES, available, applyLanguage, language } from "./i18n.js";
import * as C from "./config.js";

export class LanguageScene {
  constructor(app) { this.app = app; this.st = new Stage(app); this.codes = available(); this.sel = Math.max(0, this.codes.indexOf(language())); }
  update(dt) {
    this.st.update(dt); const n = this.codes.length;
    for (const c of this.app.input.pressed.splice(0)) {
      if (c === "Escape") this.back(); else if (c === "ArrowUp" || c === "KeyW") this.sel = (this.sel + n - 1) % n; else if (c === "ArrowDown" || c === "KeyS") this.sel = (this.sel + 1) % n;
      else if (c === "Enter" || c === "Space") this.pick(this.codes[this.sel]);
    }
  }
  pick(code) { const a = this.app; a.save.d.settings.lang = code; applyLanguage(a); a.save.save(); a.audio.play("select"); }
  back() { this.app.scene = new Settings(this.app); }
  draw() { this.st.draw(-8.5, 0.6); }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); g.fillStyle = "rgba(0,0,12,.45)"; g.fillRect(0, 0, LW, LH);
    const a = this.app, p = a.pointer, cur = language(); drawText(g, "LANGUAGE", LW / 2, 80, 80, C.CYAN, "center");
    this.codes.forEach((code, i) => {
      const on = code === cur, y = 170 + i * 66;
      if (btn(g, p, NAMES[code], LW / 2 - 200, y, 400, 54, true, on || i === this.sel, 30)) this.pick(code);
      if (on) { g.fillStyle = `rgb(${C.GREEN})`; g.beginPath(); g.arc(LW / 2 - 232, y + 27, 8, 0, 6.283); g.fill(); }
    });
    if (btn(g, p, "BACK", LW / 2 - 100, LH - 80, 200, 52)) this.back(); p.clicked = false;
  }
}
