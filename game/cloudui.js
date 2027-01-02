// Screens and overlays for the online features: leaderboard, announcements, maintenance and removal notices, account chip.
import { LW, LH } from "../render.js";
import { drawText, measure, rgb, panel, heading } from "./ui.js";
import * as C from "./config.js";
import { cloud, updater } from "./cloud.js";
import { Stage, btn, MainMenu } from "./menu.js";

export class LeaderboardScreen {
  constructor(app) { this.app = app; this.st = new Stage(app); this.tab = "endless"; cloud.loadBoard("endless"); cloud.loadBoard("levels"); }
  update(dt) { this.st.update(dt); for (const c of this.app.input.pressed.splice(0)) if (c === "Escape") this.back(); }
  back() { this.app.scene = new MainMenu(this.app); }
  draw() { this.st.draw(0, 30); }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); const p = this.app.pointer, me = cloud.user; g.fillStyle = "rgba(0,0,12,.45)"; g.fillRect(0, 0, LW, LH);
    heading(g, "LEADERBOARD", LW / 2, 14, 66);
    [["endless", "ENDLESS SCORE"], ["levels", "LEVELS CLEARED"]].forEach(([k, n], i) => { if (btn(g, p, n, LW / 2 - 290 + i * 300, 118, 280, 44, true, this.tab === k, 22)) this.tab = k; });
    panel(g, LW / 2 - 400, 176, 800, 420, 18);
    const d = cloud.boards[this.tab];
    if (!cloud.boardVisible()) drawText(g, "The leaderboard is hidden for now.", LW / 2, 370, 28, C.GREY, "center");
    else if (d === null || d === undefined) drawText(g, "LOADING...", LW / 2, 370, 32, C.GREY, "center");
    else if (d.error) drawText(g, "Could not reach the game server.", LW / 2, 370, 28, C.RED, "center");
    else {
      const rows = (d.top || d.rows || d.list || []).slice(0, 10); if (!rows.length) drawText(g, "No scores yet. Be the first!", LW / 2, 370, 28, C.GREY, "center");
      rows.forEach((r, i) => {
        const y = 192 + i * 39, mine = me && (r.sub === me.id || r.me), name = String(r.name || "PILOT").slice(0, 22), score = Number(r.score || 0);
        if (mine) { g.fillStyle = "rgba(0,240,255,.16)"; g.beginPath(); g.roundRect(LW / 2 - 384, y - 3, 768, 36, 8); g.fill(); }
        drawText(g, `${i + 1}`, LW / 2 - 350, y, 26, i < 3 ? C.YELLOW : C.GREY, "topleft"); drawText(g, name, LW / 2 - 290, y, 26, mine ? C.CYAN : C.WHITE, "topleft"); drawText(g, score.toLocaleString("en-US"), LW / 2 + 370, y, 26, C.PINK, "topright");
      });
      if (d.me && d.me.rank) drawText(g, `YOUR RANK  ${d.me.rank}   ${Number(d.me.score || 0).toLocaleString("en-US")}`, LW / 2, 560, 22, C.CYAN, "center");
    }
    if (!me) drawText(g, "Sign in with Google on the main menu to get on the board.", LW / 2, 620, 22, C.GREY, "center");
    if (btn(g, p, "BACK", LW / 2 - 100, LH - 80, 200, 52)) this.back(); p.clicked = false;
  }
}

/** Top-right account area of the main menu: sign in / name + sign out, and the dashboard link for the game's admin. Returns nothing. */
export function accountChip(g, p, app, e = 1) {
  const u = cloud.user; let x = LW - 24, y = 22;
  g.save(); g.globalAlpha = e;
  if (!u) { const w = 270; if (btn(g, p, "SIGN IN WITH GOOGLE", x - w, y, w, 44, true, false, 20)) cloud.login(); }
  else {
    const nm = u.name.toUpperCase().slice(0, 18), w = Math.max(180, measure(g, nm, 22) + 40), px = x - 118 - 8 - w;
    panel(g, px, y, w, 46, 12, "rgba(0,240,255,.4)", 0.8); drawText(g, nm, px + w / 2, y + 23, 22, C.CYAN, "center");
    if (btn(g, p, "SIGN OUT", x - 118, y, 118, 46, true, false, 18)) cloud.logout();
    if (cloud.admin) { if (btn(g, p, "DASHBOARD", x - 220, y + 56, 220, 44, true, false, 22)) cloud.openDashboard(); }
  }
  if (cloud.error) drawText(g, cloud.error.slice(0, 60), x, y + 110, 16, C.RED, "topright", 1, "small");
  g.restore();
}

/** Drawn over everything: announcements, the news banner's toast, maintenance and removal screens. Returns true when the game is blocked. */
export function overlays(app, g, dt) {
  const a = app; a.notes ??= [];
  for (const o of cloud.drain()) {
    if (o.say) a.notes.push({ text: o.say, t: 9 });
    else if (o.op) applyOp(app, o.op);
  }
  const n = a.notes[0]; if (n) { n.t -= dt; const w = Math.min(LW - 160, measure(g, n.text, 26) + 80), al = Math.min(1, n.t / 0.5, (9 - n.t) / 0.4 + 0.01); g.save(); g.globalAlpha = Math.max(0, Math.min(1, al)); panel(g, LW / 2 - w / 2, LH - 190, w, 60, 14, "rgba(255,220,60,.6)", 0.92); drawText(g, n.text, LW / 2, LH - 160, 26, C.YELLOW, "center"); g.restore(); if (n.t <= 0) a.notes.shift(); }
  if (updater.ready) {
    const idle = !(a.scene && a.scene.player);       // menus only, never a flight
    a.upT = (a.upT || 0) + dt; g.save(); panel(g, LW / 2 - 230, 18, 460, 50, 14, "rgba(120,255,160,.6)", 0.92); drawText(g, idle ? "NEW UPDATE - RELOADING..." : "NEW UPDATE - RELOADS AFTER THIS RUN", LW / 2, 43, 24, C.GREEN, "center"); g.restore();
    if (idle && a.upT > 1.5) { try { location.reload(); } catch (_) {} }
  }
  const kick = cloud.kick, m = cloud.maintenance();
  if (kick !== null || m) {
    g.fillStyle = "rgba(0,0,10,.9)"; g.fillRect(0, 0, LW, LH); panel(g, LW / 2 - 380, 200, 760, 300, 22, kick !== null ? "rgba(255,60,90,.6)" : "rgba(255,220,60,.6)");
    drawText(g, kick !== null ? "REMOVED FROM THE GAME" : "UNDER MAINTENANCE", LW / 2, 250, 64, kick !== null ? C.RED : C.YELLOW, "center"); drawText(g, (kick !== null ? kick : m).slice(0, 90), LW / 2, 340, 28, C.WHITE, "center");
    if (a.scene && a.scene.paused === false) a.scene.paused = true; a.pointer.clicked = false; a.input.pressed.length = 0; a.input.tapped = false; return true;
  }
  return false;
}

function applyOp(app, op) {
  const u = cloud.user; if (op.sub !== "all" && !(u && op.sub === u.id)) return; const d = app.save.d, amt = Number(op.amount) || 0;
  if (op.action === "add") d.credits += amt; else if (op.action === "set") d.credits = amt; else if (op.action === "reset") { d.credits = 0; d.owned = []; d.equipped = {}; }
  else if (op.action === "gift" && op.item && !d.owned.includes(op.item)) d.owned.push(op.item);
  app.save.save(); app.loadout = app.loadout; app.notes.push({ text: op.action === "gift" ? "A GIFT ARRIVED IN YOUR HANGAR" : "YOUR CREDITS WERE UPDATED", t: 6 });
}

/** Shown until the player signs in with Google: there is no guest play. */
export class LoginScene {
  constructor(app) { this.app = app; this.st = new Stage(app); this.t = 0; this.busy = false; }
  update(dt) { this.t += dt; this.st.update(dt); for (const c of this.app.input.pressed.splice(0)) if (c === "Enter" || c === "Space") this.go(); }
  go() { if (this.busy) return; this.busy = true; cloud.login().catch(() => { this.busy = false; cloud.error = "Could not open the sign-in page."; }); }
  draw() { this.st.draw(Math.min(10, 6.5 + (LW - 1280) / 140), 0.3); }
  drawHud(g) {
    g.clearRect(0, 0, LW, LH); const p = this.app.pointer, e = Math.min(1, this.t / 0.7); g.fillStyle = "rgba(2,5,18,.55)"; g.fillRect(0, 0, LW, LH);
    g.save(); g.globalAlpha = e;
    if (!MainMenu.emblem) { MainMenu.emblem = new Image(); MainMenu.emblem.src = "assets/starfury.png"; }
    const cx = LW / 2; if (MainMenu.emblem.complete) g.drawImage(MainMenu.emblem, cx - 70, 70, 140, 140);
    const tw = measure(g, "STAR FURY", 110), lg = g.createLinearGradient(cx - tw / 2, 0, cx + tw / 2, 0); lg.addColorStop(0, "#7ff3ff"); lg.addColorStop(0.5, "#b9a6ff"); lg.addColorStop(1, "#ff8ac8");
    g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = 12; g.shadowOffsetY = 3; g.font = `${Math.trunc(110 * 0.92)}px SFAnton, sans-serif`; g.textBaseline = "top"; g.textAlign = "center"; g.fillStyle = lg; g.fillText("STAR FURY", cx, 216); g.restore();
    drawText(g, "O R B I T A L   C O M B A T", cx, 330, 20, [150, 175, 215], "midtop", e, "small");
    panel(g, cx - 330, 390, 660, 190, 22);
    drawText(g, "SIGN IN TO PLAY", cx, 408, 34, C.WHITE, "midtop");
    drawText(g, "Your progress is saved to your account, so it follows you to any device.", cx, 456, 20, [170, 185, 220], "midtop", 1, "small");
    if (btn(g, p, this.busy ? "OPENING GOOGLE..." : "SIGN IN WITH GOOGLE", cx - 230, 500, 460, 60, true, true, 28)) this.go();
    if (cloud.error) drawText(g, String(cloud.error).slice(0, 90), cx, 600, 20, C.RED, "midtop", 1, "small");
    drawText(g, "by Aryan Wankhede", LW - 24, LH - 22, 15, [120, 140, 185], "bottomright", e, "small");
    p.clicked = false;
  }
}
