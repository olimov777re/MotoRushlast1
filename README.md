# Moto Rush

A canvas motorcycle racer in plain HTML, CSS and JavaScript, with an online
leaderboard on Netlify.

## Play locally
Open `index.html`. The game works; scores stay on the device.

To run the online leaderboard locally: `npm install` then `npm run dev`.

## Deploy to Netlify
The leaderboard needs the function in `netlify/functions` to be built, so use
Git or the Netlify CLI.

**CLI:** `npm install`, then `npm run deploy` (it asks you to log in and pick a site).

**Git:** push this folder to a repository, then in Netlify choose
*Add new project → Import an existing project*. `netlify.toml` already holds
the settings. No environment variables or database setup are needed.

## Controls
W accelerate · S brake (can stop) · A / D steer · Left Shift nitro · Space or F shoot · Esc or P pause
(arrow keys also work; touch buttons appear on phones and tablets)

## Rules
- Overtake: +10. Side gap under 0.9 m: +50 more. Under 0.35 m: +100 more instead.
- 15 overtakes fill the nitro meter (5 s, up to 300 km/h).
- **One life.** Driving into the front of any collision ends the run.
- A side hit costs 25% bike condition, being rear-ended 12%, hitting a person 5%.
  At 0% the bike is wrecked.
- City only: running a red light or hitting a pedestrian starts a police chase.
  Ramming a police car (anywhere) does too.
- Escape: stay 80 m ahead for 3 seconds (+250).


## Garage, shop, coins and levels

* **Vehicles** (`js/catalog.js`): 3 motorcycles and 11 cars (cars, police, sports, SUV, classic,
  hypercars), each with speed, acceleration, handling, nitro, armor, weapon slots, weight, price,
  unlock level and its own engine sound. Cars are fully playable (shooting, police, nitro, damage).
* **Shop and upgrades**: buy vehicles with coins; 10 upgrade parts (engine, turbo, nitro, brakes,
  handling, armor, suspension, weapon, max speed, acceleration), 5 levels each, costs rise each level.
* **Coins and XP** come from distance, near misses, overtakes, police escapes, wrecks, race wins and
  completed levels. **Roads** unlock with player level.
* **Campaign**: 96 levels in 8 tiers (City Beginner … Legend) plus Infinite Mode.
* **Profile** with statistics and achievements.
* **Saving**: hosted, the profile lives on the server (`/api/profile`, Netlify Blobs) under your name,
  protected by a secret kept on your device; the server recomputes rewards and checks purchases.
  Opened from disk, the same rules run on a profile in localStorage.

## Weapons and the police (1–5 stars)

* **Pistol** (`js/weapons.js`): you start with 3 rounds, hold up to 6, and a new round
  appears every 8–10 s. A car takes 5 hits, a bus or truck 8 (a motorcycle takes 3).
  Damage shows as scratches, a dead lamp, smoke and fire, and then the vehicle explodes
  (the shock wave hurts a bike that is close). In a shared multiplayer world bullets hit
  other riders instead: three hits put a rider down.
* **Wanted level** (`js/police.js`): red lights, pedestrians, reckless riding and shooting
  add stars. More stars mean more patrol cars (1, 2, 3, 3, 4), faster cars, roadblocks
  with one open lane (3+ stars) and a helicopter with a searchlight (4+ stars). Shooting
  the police makes them more aggressive, and wrecking a patrol car costs you a star.
* **Escape**: every patrol car must be 100 m behind you for 3 s, and the helicopter must
  have given up. Police do not exist in the shared multiplayer world.

## Multiplayer (up to 5 riders)

Works once the game is hosted (Netlify). Pick **Multiplayer**, then **Create Room**
and share the 5-letter code or the invite link. Up to five riders can join; the host
presses **Start Match** when at least two are in the room.

* **Separate Worlds** – everyone rides their own road; results are ranked and added up.
* **Shared World** – one road and the same traffic for everyone; you see the other riders.

The server (`netlify/functions/room.mjs`) keeps the lobby and the start time and relays
each rider's state, so no extra service is needed.

## Online scores
`GET /api/scores` returns the top results; `POST /api/scores` saves one.
Data is stored in Netlify Blobs (store `motorush`): `board`, `players/<name>`,
`runs/<id>`. Failed uploads are queued on the device and retried.

The server rejects impossible results and limits request rate, but a score is
still reported by the player's browser, so determined cheating is possible.

## Code map
| File | Contents |
|------|----------|
| `script.js` | config, sound, input, player, traffic, renderer, HUD, game rules |
| `js/crash.js` | collision types and the wipe-out |
| `js/city.js` | traffic lights and pedestrians |
| `js/police.js` | pursuit |
| `js/effects.js` | particles, speed lines, camera |
| `js/api.js` | online leaderboard client |
| `netlify/` | serverless function and database logic |
| `tests/` | `npm test` |

Fonts: Orbitron and Rajdhani, SIL Open Font License (see `assets/fonts`).

## Garage turntable, police everywhere, levels

- **Garage**: pick any vehicle card to see it in 3D. Drag to turn it, or use the arrows, Rear / Side / Front / 3/4 / Top buttons and Auto turntable. The models are drawn by `js/showroom.js` (a small software 3D renderer with lighting and reflections). The same renderer pre-draws your car for the road view.
- **Graphics**: bloom on lights, weather colour tint and a vignette (`Renderer.post`); off on the Low quality setting.
- **Multiplayer**: police now chase you in the shared world too (shooting, running a red light, ramming police). They are local to each rider. Riders are drawn slightly in the past and interpolated between updates, so movement is smooth (110 ms sync in the shared world).
- **Lane lines**: you cannot ride along a lane line; without steering the bike slides off it.
- **Levels**: when the goal is reached the level ends at once with the coin reward and **Next level / Retry level / Quit**.
