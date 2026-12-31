// Headless story-mode test: plays missions 1-22 with a god-mode bot and checks each one completes (or fails with a proper reason) without exceptions.
import fs from "node:fs";
const mem = {}; globalThis.addEventListener = globalThis.removeEventListener = () => {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); } };
const { GameScene } = await import("../web/game/game.js");
const { setData } = await import("../web/game/entities.js");
const { makeLoadout } = await import("../web/game/shop.js");
const { Save } = await import("../web/game/menu.js");
const { MissionEnd, StorySelect, Briefing } = await import("../web/game/storymenu.js");
const { MISSIONS, STORY_MISSIONS, missionOpen, CAST, Director, storyRamp } = await import("../web/game/story.js");
const data = JSON.parse(fs.readFileSync(new URL("../web/game/data.json", import.meta.url)));
setData(data);
const sounds = {};
function mkApp() {
  const app = {
    audio: { play: (n) => { sounds[n] = (sounds[n] || 0) + 1; }, startMusic() {}, stopMusic() {}, mode: "", engine: 0, thrust: 0, intensity: 0 },
    input: { move: () => app.mv, firing: () => true, events: () => [], pressed: [] }, mv: [0, 0], settings: { shake: true }, loadout: makeLoadout(data), data,
    cam: { quality: "High", zoom: 1, fg: [], update() {}, speed: 55 }, syncBackground() {}, best: 0, save: new Save("test" + Math.random()), pointer: { x: -1, y: -1 }, menu() { app.scene = "menu"; },
  };
  return app;
}
const fails = [];
function play(n, { healAllies, limit = 1500 }) {
  const app = mkApp(); app.save.d.story = n - 1; const g = new GameScene(app, "story", n); app.scene = g; let t = 0, maxBoss = 0, pods = 0, lines = 0, seen = new Set(); const dt = 1 / 60;
  while (app.scene === g && t < limit) {
    const pod = g.pods.find((p) => p.alive && p.z > -2), tgt = g.enemies.filter((e) => e.alive && e.z > 10).sort((a, b) => a.z - b.z)[0], goal = pod && pod.z < 60 ? pod : tgt;
    app.mv = goal ? [Math.max(-1, Math.min(1, (goal.x - g.player.x) * 0.6)), Math.max(-1, Math.min(1, (goal.y - g.player.y) * 0.6))] : [0, 0];
    g.player.hp = g.player.maxHp; g.player.bombs = Math.max(g.player.bombs, 1);
    if (healAllies) for (const a of g.allies) if (a.vulnerable) a.hp = a.maxHp;
    if (g.story.cur) seen.add(g.story.cur.text);
    try { g.update(dt); } catch (e) { fails.push(`mission ${n}: exception ${e.stack}`); return null; }
    t += dt; if (g.boss()) maxBoss++;
    if (Math.floor(t * 60) % 600 === 0 && g.enemies.length > 4 && g.player.bombs > 0 && g.boss() === null && g.story.t % 30 < 0.02) g.bomb();
  }
  const end = app.scene;
  return { app, g, t, end, seen: seen.size, won: end instanceof MissionEnd ? end.won : null, why: end?.why, pods: g.story.podsGot };
}
for (const heal of [true, false]) {
  console.log(heal ? "--- allies kept alive (god mode + repaired escorts)" : "--- escorts can be destroyed");
  for (let n = 1; n <= STORY_MISSIONS; n++) {
    const r = play(n, { healAllies: heal }); if (!r) continue;
    const m = MISSIONS[n - 1], ok = r.end instanceof MissionEnd;
    console.log(`m${String(n).padStart(2)} ${m.name.padEnd(20)} ${r.t.toFixed(0).padStart(4)}s  ${ok ? (r.won ? "PASSED" : "FAILED: " + r.why) : "NO END"}  score ${r.g.score}  lines ${r.seen}  pods ${r.pods}  save.story=${r.app.save.d.story}`);
    if (!ok) fails.push(`mission ${n}: did not end in ${r.t.toFixed(0)}s`);
    else if (heal && !r.won) fails.push(`mission ${n}: should pass with a god-mode bot but failed: ${r.why}`);
    else if (!r.won && !/destroyed\.|survivors/.test(r.why)) fails.push(`mission ${n}: odd failure reason ${r.why}`);
    if (r.won && heal && r.app.save.d.story < 0) fails.push("no progress saved");
  }
}
// progress rules (save.py): a mission opens after the previous one is passed; scores keep the best
{
  const app = mkApp(); const sv = app.save; if (missionOpen(sv, 2)) fails.push("mission 2 open at start");
  const g = new GameScene(app, "story", 1); app.scene = g; g.score = 1234; g.endMission(true, ""); if (sv.d.story !== 1 || sv.d.story_best["1"] !== 1234 || !missionOpen(sv, 2) || missionOpen(sv, 3)) fails.push("progress wrong " + JSON.stringify(sv.d.story));
  if (!(app.scene instanceof MissionEnd) || !app.scene.items.some((i) => i[0] === "NEXT MISSION")) fails.push("end scene wrong");
  const s2 = new StorySelect(app); if (s2.sel !== 2) fails.push("select starts at next open mission");
  if (storyRamp(1).hp !== 0.85 + 0.07 * 5 || CAST.NOVA[0] !== "Lt. Nair") fails.push("ramp/cast");
}
console.log("sounds used:", Object.keys(sounds).sort().join(", "));
if (fails.length) { console.log("FAILURES:\n" + fails.join("\n")); process.exit(1); }
console.log("OK");
