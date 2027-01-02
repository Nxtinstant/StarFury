// Events: goals set from the dashboard (reach a score in a mode before the event ends, win a ship part or item).
import { LW, LH } from "../render.js";
import { drawText, measure, panel, heading } from "./ui.js";
import * as C from "./config.js";
import { Stage, btn, MainMenu } from "./menu.js";
import { cloud } from "./cloud.js";

const left = (secs) => { secs = Math.max(0, Math.floor(secs)); const d = Math.floor(secs / 86400), h = Math.floor(secs % 86400 / 3600), m = Math.floor(secs % 3600 / 60); return d ? `${d}D ${h}H` : h ? `${h}H ${m}M` : `${m}M`; };

/** Call when a run ends: remembers the best score for each running event and hands out the reward when the goal is reached. */
export function eventsProgress(app, mode, score) {
  const d = app.save.d; d.eventBest ??= {}; d.eventsDone ??= []; let changed = false;
  for (const e of cloud.events()) {
    if (e.mode !== "any" && e.mode !== mode) continue;
    if (score > (d.eventBest[e.id] || 0)) { d.eventBest[e.id] = Math.floor(score); changed = true; }
    if (!d.eventsDone.includes(e.id) && d.eventBest[e.id] >= (e.goal || 1)) {
      d.eventsDone.push(e.id); changed = true;
      const it = app.data.items.find((i) => i.id === e.reward); let msg = `EVENT COMPLETE: ${(e.title || "EVENT").toUpperCase()}`;
      if (it) { if (!d.owned.includes(it.id)) { d.owned.push(it.id); msg += ` - YOU WON ${it.name.toUpperCase()}`; } else msg += ` - YOU ALREADY OWN ${it.name.toUpperCase()}`; }
      (app.notes ??= []).push({ text: msg, t: 9 });
    }
  }
  if (changed) app.save.save();
}

export class EventsScreen {
  constructor(app) { this.app = app; this.st = new Stage(app); this.page = 0; }
  update(dt) { this.st.update(dt); for (const c of this.app.input.pressed.splice(0)) if (c === "Escape") this.back(); }
  back() { this.app.scene = new MainMenu(this.app); }
  draw() { this.st.draw(0, 30); }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); const p = this.app.pointer, d = this.app.save.d, evs = cloud.events(); g.fillStyle = "rgba(0,0,12,.55)"; g.fillRect(0, 0, LW, LH);
    heading(g, "EVENTS", LW / 2, 14, 70);
    if (!evs.length) drawText(g, "No events right now. Check back soon.", LW / 2, 330, 28, C.GREY, "center");
    const per = 3, pages = Math.max(1, Math.ceil(evs.length / per)); this.page = Math.min(this.page, pages - 1);
    evs.slice(this.page * per, this.page * per + per).forEach((e, i) => {
      const x = 110, y = 128 + i * 172, w = LW - 220, h = 156, done = (d.eventsDone || []).includes(e.id), col = done ? C.GREEN : C.YELLOW;
      panel(g, x, y, w, h, 16, `rgba(${col[0]},${col[1]},${col[2]},.65)`, 0.9);
      g.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`; g.fillRect(x, y + 20, 5, h - 40);
      drawText(g, (e.title || "EVENT").toUpperCase(), x + 30, y + 14, 36, C.WHITE, "topleft");
      const words = String(e.text || "").split(" "), lines = []; let ln = ""; for (const wd of words) { if (measure(g, ln + wd, 20) > w - 440) { lines.push(ln); ln = ""; } ln += wd + " "; } if (ln) lines.push(ln);
      lines.slice(0, 2).forEach((t, k) => drawText(g, t, x + 30, y + 62 + k * 26, 20, [200, 208, 236], "topleft", 1, "small"));
      drawText(g, e.mode === "any" ? "ANY MODE" : e.mode.toUpperCase(), x + 30, y + 120, 17, col, "topleft", 1, "small");
      if (e.end) drawText(g, `ENDS IN ${left(e.end - cloud.now() / 1000)}`, x + 170, y + 120, 17, C.GREY, "topleft", 1, "small");
      const best = (d.eventBest || {})[e.id] || 0, goal = Math.max(1, e.goal || 1), bx = x + w - 330;
      drawText(g, "GOAL", bx, y + 16, 17, C.GREY, "topleft", 1, "small"); drawText(g, goal.toLocaleString("en-US"), x + w - 26, y + 10, 32, C.WHITE, "topright");
      g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(bx, y + 66, 300, 14); g.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`; g.fillRect(bx, y + 66, 300 * Math.min(1, best / goal), 14);
      drawText(g, `BEST ${best.toLocaleString("en-US")}`, bx, y + 90, 18, C.WHITE, "topleft", 1, "small");
      const it = this.app.data.items.find((q) => q.id === e.reward); if (it) drawText(g, `REWARD: ${it.name.toUpperCase()}`, bx, y + 120, 18, done ? C.GREEN : C.YELLOW, "topleft", 1, "small");
      if (done) drawText(g, "COMPLETE", x + w - 26, y + 120, 20, C.GREEN, "topright");
    });
    if (pages > 1) { if (btn(g, p, "<", LW / 2 - 180, LH - 88, 70, 52, this.page > 0)) this.page--; drawText(g, `${this.page + 1} / ${pages}`, LW / 2, LH - 76, 26, C.WHITE, "center"); if (btn(g, p, ">", LW / 2 + 110, LH - 88, 70, 52, this.page < pages - 1)) this.page++; }
    if (btn(g, p, "BACK", LW - 260, LH - 88, 200, 56)) this.back(); p.clicked = false;
  }
}
