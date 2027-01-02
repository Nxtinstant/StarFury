// STAR FURY web shell: page, canvas, fullscreen, phone detection + touch controls, keyboard and gamepad.
// The game itself is Rust (sf-web, compiled to WebAssembly); this file only gathers input and shows the picture.

import { App } from "./game/app.js";
import { look } from "./game/ui.js";
import { cloud, updater, progress } from "./game/cloud.js";

const W = 1280, H = 720;
const canvas = document.getElementById("game");
const intro = document.getElementById("intro");
const ctx = intro.getContext("2d");
let rd = null;
const err = document.getElementById("err");

// ---- phone / tablet detection: a touch screen with no precise pointer gets the on-screen controls
const isTouch = () => matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0 && !matchMedia("(pointer: fine)").matches;
function layout() {
  document.body.classList.toggle("touch", isTouch()); look.touch = isTouch();
  document.body.classList.toggle("portrait", innerHeight > innerWidth);
  const k = Math.min(innerWidth / W, innerHeight / H);                    // letterbox: always the whole picture, any screen
  intro.style.width = Math.floor(W * k) + "px";
  intro.style.height = Math.floor(H * k) + "px";
  rd?.resize(innerWidth, innerHeight);
}
addEventListener("resize", layout);
addEventListener("orientationchange", layout);
window.visualViewport?.addEventListener("resize", layout);
matchMedia("(pointer: coarse)").addEventListener?.("change", layout);
layout();

// ---- full screen (with the iOS/Safari prefix, and a landscape lock where the browser allows it)
const ICON_ENTER = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
const ICON_EXIT = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
const fsBtn = document.getElementById("fs");
fsBtn.innerHTML = ICON_ENTER; fsBtn.title = "Full screen"; fsBtn.setAttribute("aria-label", "Full screen");
async function toggleFullscreen() {
  const el = document.documentElement;
  try {
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      await (el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.());
      try { await screen.orientation?.lock?.("landscape"); } catch (_) { /* not allowed on this browser: fine */ }
    } else {
      await (document.exitFullscreen?.() ?? document.webkitExitFullscreen?.());
    }
  } catch (e) { err.textContent = "Full screen is not available here: " + e.message; }
}
fsBtn.addEventListener("click", toggleFullscreen);
document.addEventListener("fullscreenchange", () => { fsBtn.innerHTML = document.fullscreenElement ? ICON_EXIT : ICON_ENTER; layout(); });
addEventListener("keydown", (e) => { if (e.key === "f" || e.key === "F") toggleFullscreen(); });
if (!document.documentElement.requestFullscreen && !document.documentElement.webkitRequestFullscreen) fsBtn.style.display = "none"; // iPhone Safari: add to Home Screen instead

// ---- touch controls feed the game's Input (stick = move, FIRE = hold to shoot, BOMB = one bomb)
let app = null;
const stick = document.getElementById("stick"), knob = document.getElementById("knob"), fireBtn = document.getElementById("fire"), bombBtn = document.getElementById("bomb");
let stickId = null, fireId = null;
const T = () => app.input.touch;
function stickMove(t) {
  const r = stick.getBoundingClientRect(), R = r.width / 2;
  let dx = (t.clientX - (r.left + R)) / R, dy = (t.clientY - (r.top + R)) / R; const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
  T().x = dx; T().y = dy; knob.style.transform = `translate(${dx * R * 0.6}px, ${dy * R * 0.6}px)`;
}
stick.addEventListener("touchstart", (e) => { e.preventDefault(); app?.audio.unlock(); stickId = e.changedTouches[0].identifier; stickMove(e.changedTouches[0]); }, { passive: false });
stick.addEventListener("touchmove", (e) => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === stickId) stickMove(t); }, { passive: false });
const stickEnd = (e) => { for (const t of e.changedTouches) if (t.identifier === stickId) { stickId = null; T().x = T().y = 0; knob.style.transform = ""; } };
stick.addEventListener("touchend", stickEnd); stick.addEventListener("touchcancel", stickEnd);
fireBtn.addEventListener("touchstart", (e) => { e.preventDefault(); app?.audio.unlock(); fireId = e.changedTouches[0].identifier; T().fire = true; fireBtn.classList.add("on"); }, { passive: false });
const fireEnd = (e) => { for (const t of e.changedTouches) if (t.identifier === fireId) { fireId = null; T().fire = false; fireBtn.classList.remove("on"); } };
fireBtn.addEventListener("touchend", fireEnd); fireBtn.addEventListener("touchcancel", fireEnd);
bombBtn.addEventListener("touchstart", (e) => { e.preventDefault(); if (app) { app.input.touchBomb = true; app.input.tapped = true; } }, { passive: false });
const pauseBtn = document.getElementById("pause");
pauseBtn.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); if (!app) return; const s = app.scene; if (s?.touchPause) s.touchPause(); else app.input.pressed.push("Escape"); });
document.getElementById("back").addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); app?.input.pressed.push("Escape"); });
addEventListener("pointerdown", () => { if (app) { app.audio.unlock(); app.input.tapped = true; } });
addEventListener("keydown", () => app?.audio.unlock());

// ---- start-up: NextGine logo, then the STAR FURY logo (any key or tap skips). The game loads in the background meanwhile.
const loadImg = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
async function splash() {
  const [ng, sf] = await Promise.all([loadImg("assets/nextgine.png"), loadImg("assets/starfury.png")]);
  let skip = false;
  const onSkip = () => { skip = true; };
  addEventListener("keydown", onSkip); addEventListener("pointerdown", onSkip);
  const shots = [
    { img: ng, size: 360, text: "", sub: "" },
    { img: sf, size: 380, text: "", sub: "", glare: true, T: 3.2 },
  ];
  for (const s of shots) {
    const T = s.T || 2.2, t0 = performance.now(), off = s.glare ? document.createElement("canvas") : null;
    while (!skip) {
      const t = (performance.now() - t0) / 1000; if (t > T) break;
      const a = Math.min(1, t / 0.5, (T - t) / 0.5);                  // fade in and out
      const k = 0.96 + 0.04 * (t / T);                                // slow drift in
      ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = Math.max(0, a);
      if (s.img && s.glare) {                                                 // a band of light sweeps across the logo, with a star flare riding on it
        const z = s.size * k, x0 = W / 2 - z / 2, y0 = H / 2 - z / 2; off.width = W; off.height = H; const o = off.getContext("2d");
        o.drawImage(s.img, x0, y0, z, z);
        const u = Math.max(0, Math.min(1, (t - 0.7) / 1.7)), e = u * u * (3 - 2 * u), bx = x0 - z * 0.3 + e * z * 1.6;
        o.globalCompositeOperation = "source-atop"; const gr = o.createLinearGradient(bx - z * 0.16, y0 + z * 0.16, bx + z * 0.16, y0 - z * 0.16);
        gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(0.5, "rgba(255,255,255,.95)"); gr.addColorStop(1, "rgba(255,255,255,0)"); o.fillStyle = gr; o.fillRect(x0, y0, z, z);
        ctx.drawImage(off, 0, 0);
        if (u > 0 && u < 1) { const fa = Math.sin(u * Math.PI), fx = bx, fy = y0 + z * 0.5; ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = fa * a;
          const rg = ctx.createRadialGradient(fx, fy, 0, fx, fy, z * 0.22); rg.addColorStop(0, "rgba(255,255,255,.85)"); rg.addColorStop(0.3, "rgba(150,220,255,.35)"); rg.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = rg; ctx.fillRect(fx - z * 0.3, fy - z * 0.3, z * 0.6, z * 0.6);
          const sg = ctx.createLinearGradient(fx - z * 0.5, 0, fx + z * 0.5, 0); sg.addColorStop(0, "rgba(0,0,0,0)"); sg.addColorStop(0.5, "rgba(255,255,255,.9)"); sg.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = sg; ctx.fillRect(fx - z * 0.5, fy - 1.5, z, 3);
          const vg = ctx.createLinearGradient(0, fy - z * 0.2, 0, fy + z * 0.2); vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(0.5, "rgba(190,230,255,.7)"); vg.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = vg; ctx.fillRect(fx - 1.5, fy - z * 0.2, 3, z * 0.4); ctx.restore(); }
      } else if (s.img) { const z = s.size * k; ctx.drawImage(s.img, W / 2 - z / 2, H / 2 - z / 2, z, z); }
      ctx.globalAlpha = 1;
      await new Promise(requestAnimationFrame);
    }
    skip = false;
  }
  removeEventListener("keydown", onSkip); removeEventListener("pointerdown", onSkip);
}



try {
  app = new App(canvas); window.__app = app; rd = app.rd; rd.resize(innerWidth, innerHeight);
  const ready = app.load();
  const returning = new URLSearchParams(location.search).has("code");           // back from the Google sign-in page: straight to the menu
  await cloud.finishLogin();
  if (!returning) await splash();
  await ready;
  intro.style.display = "none";
  const who = cloud.user; window.pilot = who ? { id: who.id, name: who.name } : null;
  app.profile(); app.menu(); cloud.opsGet = () => app.save.d.opsDone; cloud.opsSet = (v) => { app.save.d.opsDone = v; app.save.save(); }; updater.start(); progress.start(app); cloud.start(() => { const s = app.scene; return s && s.mode ? (s.role ? "coop" : s.mode) : "menu"; });
  const frame = (now) => { app.frame(now); requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
} catch (e) {
  err.textContent = "Could not start the game: " + e; console.error(e);
}
