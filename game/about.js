// About screen: who made the game, what is in it, and how to reach the author.
import { LW, LH } from "../render.js";
import { drawText, measure, panel, heading } from "./ui.js";
import * as C from "./config.js";
import { Stage, btn, MainMenu } from "./menu.js";

const EMAIL = "aryanwankhede1211@gmail.com";

export class AboutScene {
  constructor(app) { this.app = app; this.st = new Stage(app); this.t = 0; }
  update(dt) { this.t += dt; this.st.update(dt); for (const c of this.app.input.pressed.splice(0)) if (c === "Escape" || c === "Enter") this.back(); }
  back() { this.app.scene = new MainMenu(this.app); }
  draw() { this.st.draw(0, 30); }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); const p = this.app.pointer; g.fillStyle = "rgba(0,0,12,.5)"; g.fillRect(0, 0, LW, LH);
    heading(g, "ABOUT", LW / 2, 16, 72); panel(g, LW / 2 - 400, 140, 800, 440, 22);
    drawText(g, "STAR FURY", LW / 2, 166, 54, C.CYAN, "midtop");
    const lines = ["A space shooter made by Aryan Wankhede.", "", "Fly through 22 story missions and 600 levels, or hold out", "as long as you can in endless mode. You can also fly", "with a friend online.", "", "Found a bug, or have an idea for the game? Write to me:"];
    lines.forEach((t, i) => drawText(g, t, LW / 2, 240 + i * 34, 26, C.WHITE, "midtop"));
    const w = measure(g, EMAIL, 34) + 60, x = LW / 2 - w / 2, y = 496, hit = p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + 56;
    panel(g, x, y, w, 56, 14, hit ? "rgba(0,240,255,.95)" : "rgba(0,240,255,.5)", hit ? 1 : 0.85); drawText(g, EMAIL, LW / 2, y + 10, 34, C.CYAN, "midtop");
    if (hit && p.clicked) { try { location.href = "mailto:" + EMAIL; } catch (_) {} }
    if (btn(g, p, "BACK", LW / 2 - 100, LH - 88, 200, 56)) this.back(); p.clicked = false;
  }
}
