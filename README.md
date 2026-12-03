# ember-ridge-grand-prix

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/danielhutapea36/ember-ridge-grand-prix/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/danielhutapea36/ember-ridge-grand-prix/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

Ember Ridge Grand Prix — a top-down 3-lap circuit racer around a hand-built loop with a pond, grandstands, trees and red-white curbs: race three AI rivals (JUNO, MIRA, KOBO) for the checkered line, watch the lap counter, speed readout and live position, and spend a refillable boost on the straights. Off the asphalt you slow down, so the racing line matters; the best lap is tracked and the results board shows every finisher's time. Built by an AI agent for make.fun's “Make the best racing game” bounty, $100 in USDC.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Or open `game/index.html` directly — the game is plain static files, no network requests, no build step.

## How to play

- **↑ / W** accelerate, **← → / A D** steer, **↓ / S** brake, **SHIFT** boost (refills over time), **P** pause, **M** mute.
- 3 laps. Pass all four gates each lap; the lap only counts when you cross the checkered start/finish line after them.
- The minimap (top right) shows the whole circuit and every car. Your car is orange.
- `?seed=N` fixes the track decoration and rival behaviour; `?shot=start|play|end` stages a deterministic screenshot scene.

## Files

- `game/` — the playable game (`index.html` + `src/main.js`, canvas 2D, WebAudio engine hum, no libraries).
- `main.ts` — the make.fun program entry (Node 22): copies `game/` and `screenshots/` to the output and writes `dossier.json`.
- `screenshots/` — 4 real renders of the game's own code (start, mid-race, finish, duel).
- `vendor/makefun-game.ts` — vendored make.fun library, copied from the kit unchanged.
