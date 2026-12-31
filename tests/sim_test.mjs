// Headless logic test: plays the game with a bot for a few simulated minutes and checks nothing breaks.
import fs from "node:fs";
import { GameScene } from "../web/game/game.js";
import { setData, Boss } from "../web/game/entities.js";
import { makeLoadout } from "../web/game/shop.js";
const data = JSON.parse(fs.readFileSync(new URL("../web/game/data.json", import.meta.url)));
setData(data);
let sounds = {}; 
const app = {
  audio: { play: (n) => { sounds[n] = (sounds[n] || 0) + 1; }, startMusic() {}, stopMusic() {}, mode: "", engine: 0, thrust: 0, intensity: 0 },
  input: { move: () => app.mv, firing: () => true, events: () => [] }, mv: [0, 0], settings: { shake: true }, loadout: makeLoadout(data),
  cam: { quality: "High", zoom: 1, fg: [], update() {}, speed: 55 }, syncBackground() {}, best: 0,
};
function run(seconds, { god = false, label = "" } = {}) {
  const g = new GameScene(app, "endless"); let t = 0, maxWave = 1, boss = false, bosses = 0; const dt = 1 / 60;
  while (t < seconds && !g.over) {
    const tgt = g.enemies.filter((e) => e.alive && e.z > 10).sort((a, b) => a.z - b.z)[0];
    app.mv = tgt ? [Math.max(-1, Math.min(1, (tgt.x - g.player.x) * 0.5)), Math.max(-1, Math.min(1, (tgt.y - g.player.y) * 0.5))] : [0, 0];
    if (god) g.player.hp = g.player.maxHp;
    g.update(dt); t += dt; maxWave = Math.max(maxWave, g.waves.wave);
    if (g.boss()) { if (!boss) bosses++; boss = true; } else boss = false;
  }
  console.log(`${label}: ${t.toFixed(0)}s simulated, score ${g.score}, wave ${maxWave}, kills ${g.kills}, bosses ${bosses}, hp ${g.player.hp.toFixed(0)}, over=${g.over}`);
  return { g, maxWave, bosses };
}
const a = run(90, { label: "normal play" });
if (a.g.score <= 0 || a.g.kills <= 0) throw new Error("no kills in 90 s");
const b = run(600, { god: true, label: "god mode 10 min" });
if (b.maxWave < 5) throw new Error("did not reach a boss wave: " + b.maxWave);
if (b.bosses < 1) throw new Error("no boss appeared");
console.log("sounds used:", Object.keys(sounds).sort().join(", "));
console.log("OK");
