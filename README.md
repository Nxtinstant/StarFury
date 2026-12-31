# STAR FURY

### [▶ PLAY NOW](https://nxtinstant.github.io/StarFury/)

(Open the link above in your browser. This page is only the project description.)

# STAR FURY - web version

The whole game in the browser. Phones get on-screen controls automatically, and there is a full-screen button.I dont know hpw Github works so I asked Claude to upload it!

## Run it
```
python -m http.server -d web 8080
```
then open http://localhost:8080 . There is nothing to compile any more: the game and the renderer are JavaScript (WebGL2).

## Layout
- `web/render.js` - NextGine web renderer (HDR scene, 3-level bloom, filmic grade, vignette, grain, warp, 4K).
- `web/game/` - the game, ported from the PC code: `camera.js` (engine3d), `entities.js`, `waves.js`, `fx.js`, `game.js`, `shop.js`, `audio.js`, `input.js`, `ui.js`.
- `web/assets/` - the PC game's own pre-built art and sound (made by `tools/export_assets.py`), so ships, planets and sounds are identical.
- `web/game/data.json` - shop catalogue and ship numbers exported from the PC game (`tools/export_data.py`).
- `tests/sim_test.mjs` - plays the game with a bot and checks waves, bosses and scoring (`node tests/sim_test.mjs`).

## Status
Endless mode plays with all enemies, bosses, weapons and pickups. Still to port: menus, shop screen, levels, story, tutorial, settings, languages, saving, co-op, leaderboard and the dashboard.


## Publishing
Push the repository to GitHub and enable Pages (Settings → Pages → GitHub Actions). `.github/workflows/pages.yml` publishes `web/`.

## What is in the game
Story (22 missions, cockpit view, allies), Levels (600, boss every 10), Endless, online Co-op (free public MQTT relays over WebSocket,
join with a room code), shop (paints, flames, bolts, weapons, upgrades), tutorial, 6 languages, accessibility options.
Everything is saved in the browser (localStorage), per account.

## Tests (node 20+)
`node tests/sim_test.mjs`, `story_test.mjs`, `tutorial_test.mjs`, `i18n_test.mjs`, `net_test.mjs`.
Co-op end-to-end: `npm i aedes ws` next to `tests/local_broker.mjs`, run it, and point `globalThis.SF_BROKERS` at `ws://127.0.0.1:18830`.

## Running it (no build, no compile)
* **Windows:** double-click `Play.bat`. It starts a small local server and opens the game (uses Python if you have it, otherwise Windows PowerShell).
* **Online (best):** push the folder to GitHub and turn on Pages (Settings -> Pages -> GitHub Actions). Every push updates the live game; nothing to run locally.
