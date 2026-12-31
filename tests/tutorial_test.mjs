// Plays the training flight headlessly (same stub approach as sim_test.mjs) and checks each lesson's check, the skip key and the offer.
import fs from "node:fs";
import { TutorialScene, TutorialOffer, LESSONS } from "../web/game/tutorial.js";
import { setData } from "../web/game/entities.js";
import { makeLoadout } from "../web/game/shop.js";
const data = JSON.parse(fs.readFileSync(new URL("../web/game/data.json", import.meta.url))); setData(data);
const fail = (m) => { throw new Error(m); };
let menus = 0, saves = 0, sounds = {};
const app = {
  audio: { play: (n) => { sounds[n] = (sounds[n] || 0) + 1; }, startMusic() {}, stopMusic() {}, mode: "", engine: 0, thrust: 0, intensity: 0 },
  input: { pressed: [], move: () => app.mv, firing: () => app.fire, events() { const o = []; for (const c of this.pressed) if (c === "KeyB") o.push("bomb"); this.pressed.length = 0; return o; } },
  mv: [0, 0], fire: false, settings: { shake: true }, loadout: makeLoadout(data), pointer: { x: -1, y: -1, clicked: false },
  cam: { quality: "High", zoom: 1, fg: [], update() {}, speed: 55 }, syncBackground() {}, best: 0,
  save: { d: { settings: {} }, save() { saves++; } }, menu() { menus++; }, scene: null,
};
const dt = 1 / 60, tick = (g, s) => { for (let i = 0; i < s * 60; i++) g.update(dt); };
if (LESSONS.length !== 6) fail("six lessons");
const g = new TutorialScene(app);
if (g.waves.state !== "run" || g.enemies.length) fail("no waves, nothing spawned at step 0");
// step 0: idle makes no progress, moving does
tick(g, 2); if (g.step !== 0 || g.prog > 0.01) fail("idle must not progress");
app.mv = [1, 0]; tick(g, 1.2); app.mv = [-1, 1]; tick(g, 1.2); app.mv = [0, 0]; if (g.okT <= 0 && g.step === 0) fail("move lesson did not complete: prog " + g.prog);
tick(g, 1.5); if (g.step !== 1) fail("did not advance to step 1: " + g.step);
// step 1: fire for 1.5 s
tick(g, 1); if (g.step !== 1 || g.prog > 0.01) fail("no fire, no progress"); app.fire = true; tick(g, 3.2); if (g.step !== 2) fail("fire lesson: step " + g.step);
// step 2: three drones; the bot shoots the nearest
const killer = () => { for (let i = 0; i < 60 * 40 && g.step === 2; i++) { const t = g.enemies.filter((e) => e.alive).sort((a, b) => a.z - b.z)[0]; app.mv = t ? [Math.max(-1, Math.min(1, (t.x - g.player.x) * 0.6)), Math.max(-1, Math.min(1, (t.y - g.player.y) * 0.6))] : [0, 0]; g.update(dt); } };
if (g.enemies.length !== 3) fail("three drones expected, got " + g.enemies.length); killer(); if (g.step < 3) fail("target lesson stuck, kills " + (g.kills - g.kills0));
// the ship is indestructible: hp is full whatever happens
g.player.hp = 1; g.hurtPlayer(500, g.player.pos); g.update(dt); if (g.player.hp !== g.player.maxHp || g.deadT !== null || g.over) fail("ship must be indestructible");
// step 3: crystals are re-spawned when missed, two collected completes the lesson
tick(g, 0.1); if (g.step === 3) { if (g.pickups.length !== 3) fail("three crystals"); for (const pk of [...g.pickups]) pk.z = -20; tick(g, 0.2); if (g.pickups.length !== 3) fail("crystals must respawn"); }
for (let i = 0; i < 60 * 30 && g.step === 3; i++) { const pk = g.pickups.filter((p) => p.alive).sort((a, b) => a.z - b.z)[0]; app.mv = pk ? [Math.max(-1, Math.min(1, (pk.x - g.player.x))), Math.max(-1, Math.min(1, (pk.y - g.player.y)))] : [0, 0]; g.update(dt); }
app.mv = [0, 0]; if (g.step < 4) fail("crystal lesson stuck, got " + g.got);
// step 4: bomb
app.fire = false; tick(g, 0.2); if (g.step !== 4 || g.enemies.length < 1 || g.player.bombs < 3) fail("bomb lesson setup " + [g.step, g.enemies.length, g.player.bombs]); app.input.pressed.push("KeyB"); tick(g, 2); if (g.step !== 5) fail("bomb lesson: step " + g.step);
// last step: Enter finishes, saves the flag and returns to the menu
if (g.okT > 0) fail("last step has no timer"); app.input.pressed.push("Enter"); g.update(dt); if (menus !== 1 || !app.save.d.settings.tutorial_done || !saves) fail("finish");
g.update(dt); if (menus !== 1) fail("finish must run once");
// skipping with Enter
const g2 = new TutorialScene(app); for (let k = 1; k < 6; k++) { app.input.pressed.push("Enter"); g2.update(dt); if (g2.step !== k) fail("Enter skip " + k); }
// the offer
app.save.d.settings = {}; let skipped = 0; const o = new TutorialOffer(app, () => skipped++);
app.input.pressed.push("ArrowRight"); o.update(dt); app.input.pressed.push("Enter"); o.update(dt); if (!skipped || !app.save.d.settings.tutorial_done) fail("offer skip");
app.save.d.settings = {}; const o2 = new TutorialOffer(app); app.input.pressed.push("Enter"); o2.update(dt); if (!(app.scene instanceof TutorialScene) || !app.save.d.settings.tutorial_done) fail("offer start");
const o3 = new TutorialOffer(app); const m0 = menus; app.input.pressed.push("Escape"); o3.update(dt); if (menus !== m0 + 1) fail("offer Escape = skip to menu");
console.log("tutorial: OK, sounds", Object.keys(sounds).join(","));
