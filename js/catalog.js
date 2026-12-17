/* ==========================================================================
   Catalogue: vehicles, upgrades, rewards and levels.

   One plain script that works in the browser (global `CATALOG`) and on the
   server (`require`), so the shop prices, rewards and level rules are the same
   in both places and the server can check what the client claims.
   ========================================================================== */
'use strict';

(function (root) {
  /* ------------------------------ Vehicles ------------------------------- */
  // kind: 'bike' or 'car'. body: the car shape drawn (sedan / suv / police).
  // top: km/h · accel: relative (1 = standard) · handling: relative
  // nitro: seconds of boost · armor: 0–100 · slots: extra ammunition capacity
  // weight: kg · engine: sound (pitch multiplier, wave)
  const VEHICLES = [
    { id: 'street125', name: 'Street 125',     cat: 'Motorcycles', kind: 'bike', top: 200, accel: 0.95, handling: 1.00, nitro: 4.0, armor: 10, slots: 0, weight: 120, price: 0,       level: 1,  engine: [1.25, 'sawtooth'], color: '#ff7a14' },
    { id: 'sport600',  name: 'Sport 600',      cat: 'Motorcycles', kind: 'bike', top: 225, accel: 1.10, handling: 1.08, nitro: 4.5, armor: 12, slots: 0, weight: 190, price: 4500,    level: 3,  engine: [1.05, 'sawtooth'], color: '#19d3ff' },
    { id: 'superbike', name: 'Superbike R',    cat: 'Motorcycles', kind: 'bike', top: 255, accel: 1.28, handling: 1.15, nitro: 5.0, armor: 14, slots: 1, weight: 200, price: 16000,   level: 9,  engine: [0.95, 'sawtooth'], color: '#e63946' },
    { id: 'hatch',     name: 'City Hatch',     cat: 'Cars',        kind: 'car',  body: 'sedan', top: 190, accel: 0.85, handling: 0.85, nitro: 4.0, armor: 30, slots: 0, weight: 1100, price: 3000,  level: 2,  engine: [1.00, 'square'],   color: '#2e86de' },
    { id: 'sedan',     name: 'Family Sedan',   cat: 'Cars',        kind: 'car',  body: 'sedan', top: 205, accel: 0.92, handling: 0.88, nitro: 4.0, armor: 38, slots: 0, weight: 1400, price: 7000,  level: 5,  engine: [0.85, 'square'],   color: '#27ae60' },
    { id: 'police',    name: 'Patrol Cruiser', cat: 'Police',      kind: 'car',  body: 'police', top: 240, accel: 1.12, handling: 0.98, nitro: 5.0, armor: 55, slots: 1, weight: 1800, price: 22000, level: 12, engine: [0.9, 'sawtooth'],  color: '#1c2433' },
    { id: 'interceptor', name: 'Interceptor',  cat: 'Police',      kind: 'car',  body: 'police', top: 270, accel: 1.30, handling: 1.05, nitro: 5.5, armor: 62, slots: 2, weight: 1750, price: 48000, level: 22, engine: [0.8, 'sawtooth'],  color: '#0b1a3a' },
    { id: 'gt',        name: 'GT Coupe',       cat: 'Sports cars', kind: 'car',  body: 'sedan', top: 250, accel: 1.22, handling: 1.05, nitro: 5.0, armor: 34, slots: 0, weight: 1450, price: 30000, level: 14, engine: [0.78, 'sawtooth'], color: '#e63946' },
    { id: 'roadster',  name: 'Roadster S',     cat: 'Sports cars', kind: 'car',  body: 'sedan', top: 275, accel: 1.38, handling: 1.12, nitro: 5.5, armor: 30, slots: 1, weight: 1300, price: 62000, level: 26, engine: [0.72, 'sawtooth'], color: '#ffc400' },
    { id: 'suv',       name: 'Trail SUV',      cat: 'SUV',         kind: 'car',  body: 'suv',   top: 200, accel: 0.88, handling: 0.80, nitro: 4.0, armor: 70, slots: 1, weight: 2100, price: 12000, level: 7,  engine: [0.7, 'square'],    color: '#34495e' },
    { id: 'suvx',      name: 'Titan SUV',      cat: 'SUV',         kind: 'car',  body: 'suv',   top: 235, accel: 1.05, handling: 0.90, nitro: 4.5, armor: 85, slots: 2, weight: 2500, price: 38000, level: 18, engine: [0.62, 'square'],   color: '#7f8c8d' },
    { id: 'classic',   name: 'Classic 66',     cat: 'Classic cars', kind: 'car', body: 'sedan', top: 185, accel: 0.80, handling: 0.82, nitro: 3.5, armor: 28, slots: 0, weight: 1500, price: 9000,  level: 6,  engine: [0.88, 'square'],   color: '#8e44ad' },
    { id: 'muscle',    name: 'Muscle V8',      cat: 'Classic cars', kind: 'car', body: 'sedan', top: 232, accel: 1.20, handling: 0.84, nitro: 4.5, armor: 40, slots: 1, weight: 1650, price: 27000, level: 16, engine: [0.6, 'sawtooth'],  color: '#c0392b' },
    { id: 'hyper',     name: 'Hypercar One',   cat: 'Hypercars',   kind: 'car',  body: 'sedan', top: 290, accel: 1.60, handling: 1.20, nitro: 6.0, armor: 40, slots: 2, weight: 1400, price: 150000, level: 40, engine: [0.55, 'sawtooth'], color: '#19d3ff' },
    { id: 'hyperx',    name: 'Phantom X',      cat: 'Hypercars',   kind: 'car',  body: 'sedan', top: 320, accel: 1.80, handling: 1.28, nitro: 7.0, armor: 50, slots: 3, weight: 1350, price: 320000, level: 60, engine: [0.5, 'sawtooth'],  color: '#b44dff' },
  ];

  /* ------------------------------ Upgrades ------------------------------- */
  const MAX_UPGRADE = 5;
  // Each level adds `per` to that part (fractions, except weapon = extra rounds).
  const UPGRADES = {
    engine:   { name: 'Engine',        desc: 'Faster acceleration',  per: 0.04, base: 400 },
    turbo:    { name: 'Turbo',         desc: 'Stronger pull at speed', per: 0.03, base: 500 },
    nitro:    { name: 'Nitro',         desc: 'Longer boost',         per: 0.12, base: 450 },
    brakes:   { name: 'Brakes',        desc: 'Stops sooner',         per: 0.08, base: 300 },
    handling: { name: 'Handling',      desc: 'Sharper steering',     per: 0.05, base: 350 },
    armor:    { name: 'Armor',         desc: 'Less crash damage',    per: 0.08, base: 500 },
    suspension: { name: 'Suspension',  desc: 'Steadier ride',        per: 0.10, base: 300 },
    weapon:   { name: 'Weapon',        desc: '+1 round per level',   per: 1,    base: 600 },
    maxspeed: { name: 'Maximum speed', desc: 'Higher top speed',     per: 0.03, base: 700 },
    accel:    { name: 'Acceleration',  desc: 'Quicker getaway',      per: 0.04, base: 400 },
  };

  const vehicle = (id) => VEHICLES.find((v) => v.id === id);

  /** Price of the next level of `part` for a vehicle. Costs grow every level. */
  function upgradeCost(veh, part, level) {
    const base = UPGRADES[part].base;
    const scale = 1 + Math.sqrt(Math.max(veh.price, 500)) / 120;
    return Math.round(base * 0.45 * scale * Math.pow(1.7, level) / 10) * 10;
  }

  const this_top = (veh, u) => veh.top * (1 + u('maxspeed') * UPGRADES.maxspeed.per) * (1 + u('turbo') * UPGRADES.turbo.per * 0.5);

  /** Everything the game needs to know about a vehicle with its upgrades. */
  function specOf(veh, ups = {}) {
    const u = (p) => Math.min(MAX_UPGRADE, ups[p] || 0);
    return {
      id: veh.id, kind: veh.kind,
      top: this_top(veh, u),
      nitroTop: this_top(veh, u) + 70,
      accel: veh.accel * (1 + u('engine') * UPGRADES.engine.per + u('accel') * UPGRADES.accel.per + u('turbo') * UPGRADES.turbo.per),
      steer: veh.handling * (1 + u('handling') * UPGRADES.handling.per),
      brake: 1 + u('brakes') * UPGRADES.brakes.per,
      nitroSeconds: veh.nitro * (1 + u('nitro') * UPGRADES.nitro.per),
      damageTaken: Math.max(0.25, 1 - veh.armor / 200 - u('armor') * UPGRADES.armor.per),
      magazine: 6 + veh.slots + u('weapon'),
      steady: 1 + u('suspension') * UPGRADES.suspension.per,
      weight: veh.weight,
    };
  }

  /* ------------------------------- Rewards ------------------------------- */
  /** What a finished run earns. The server runs this same function. */
  function reward(run) {
    const km = Math.max(0, run.distance) / 1000;
    const coins = Math.floor(
      km * 12 + (run.overtakes || 0) * 1 + (run.nearMisses || 0) * 2 +
      (run.escapes || 0) * 50 + (run.kills || 0) * 10 + (run.won ? 100 : 0) + (run.bonus || 0));
    const xp = Math.floor(km * 30 + (run.overtakes || 0) * 2 + (run.nearMisses || 0) * 3 +
      (run.escapes || 0) * 60 + (run.kills || 0) * 15 + (run.won ? 120 : 0) + (run.bonus || 0) * 2);
    return { coins, xp };
  }

  /** Total XP needed to reach `level` (level 1 = 0). */
  const xpFor = (level) => Math.round(80 * Math.pow(level - 1, 1.6));
  function levelOf(xp) {
    let level = 1;
    while (xp >= xpFor(level + 1)) level++;
    return level;
  }

  /* -------------------------- Unlocks by level --------------------------- */
  const ROAD_LEVEL = { oneway: 1, twoway: 1, opposite: 2, fourlane: 3, city: 4, forest: 6, desert: 8, bridge: 10, mountain: 13, tunnel: 16 };
  const WEATHER_LEVEL = { sunny: 1, sunset: 2, fog: 4, night: 6, rain: 9, snow: 12, dust: 15 };

  /* ------------------------------ Campaign ------------------------------- */
  const TIERS = [
    { name: 'City Beginner',  roads: ['oneway', 'city'],               weather: ['sunny'] },
    { name: 'Traffic Rookie', roads: ['twoway', 'fourlane', 'city'],   weather: ['sunny', 'sunset'] },
    { name: 'Speed Hunter',   roads: ['fourlane', 'forest', 'desert'], weather: ['sunny', 'fog'] },
    { name: 'Highway Master', roads: ['fourlane', 'bridge', 'tunnel'], weather: ['sunset', 'sunny'] },
    { name: 'Night Rider',    roads: ['city', 'tunnel', 'fourlane'],   weather: ['night'] },
    { name: 'Mountain Racer', roads: ['mountain', 'forest'],           weather: ['fog', 'rain'] },
    { name: 'Elite Driver',   roads: ['opposite', 'twoway', 'bridge'], weather: ['rain', 'night', 'sunset'] },
    { name: 'Legend',         roads: ['mountain', 'tunnel', 'opposite', 'desert'], weather: ['night', 'rain', 'snow', 'dust'] },
  ];
  const LEVELS_PER_TIER = 12;
  const LEVEL_COUNT = TIERS.length * LEVELS_PER_TIER;          // 96, then Infinite Mode

  // Goal kinds. `base` is the target at the start; it grows with the level.
  const GOALS = [
    { kind: 'distance',  text: (n) => `Ride ${(n / 1000).toFixed(1)} km`,       base: 1500, grow: 0.045 },
    { kind: 'overtakes', text: (n) => `Overtake ${n} vehicles`,                 base: 12,   grow: 0.035 },
    { kind: 'nearMisses', text: (n) => `${n} near misses`,                      base: 5,    grow: 0.03 },
    { kind: 'score',     text: (n) => `Score ${n} points`,                      base: 2500, grow: 0.05 },
    { kind: 'topSpeed',  text: (n) => `Reach ${n} km/h`,                        base: 150,  grow: 0.012, cap: 300 },
    { kind: 'kills',     text: (n) => `Destroy ${n} vehicles`,                  base: 2,    grow: 0.02 },
    { kind: 'escapes',   text: (n) => `Escape the police ${n > 1 ? n + ' times' : 'once'}`, base: 1, grow: 0.012 },
  ];

  /** The definition of campaign level `n` (1-based). Deterministic. */
  function level(n) {
    const index = n - 1;
    const tier = TIERS[Math.min(TIERS.length - 1, Math.floor(index / LEVELS_PER_TIER))];
    const goal = GOALS[index % GOALS.length];
    // Goals (and their rewards) scale with the level so every step is a little harder.
    const target = Math.round(goal.base * (1 + index * goal.grow));
    const amount = goal.cap ? Math.min(goal.cap, Math.round(goal.base + index * 1.4)) : target;
    const road = tier.roads[index % tier.roads.length];
    const weather = tier.weather[(index >> 1) % tier.weather.length];
    return {
      n, tier: tier.name, goal: goal.kind, target: amount, text: goal.text(amount),
      road, weather, difficulty: n <= 24 ? 'easy' : n <= 60 ? 'medium' : 'hard',
      reward: { coins: 60 + n * 18, xp: 80 + n * 10 },
      needLevel: Math.max(1, Math.floor(index / 2)),              // player level that unlocks it
    };
  }

  /** Did a finished run meet the goal of campaign level `def`? */
  function goalMet(def, run) {
    const value = { distance: run.distance, overtakes: run.overtakes, nearMisses: run.nearMisses,
      score: run.score, topSpeed: run.maxSpeed, kills: run.kills, escapes: run.escapes }[def.goal] || 0;
    return value >= def.target;
  }

  /* --------------------------- Achievements ------------------------------ */
  const ACHIEVEMENTS = [
    { id: 'first_ride', name: 'First ride',     test: (s) => s.runs >= 1 },
    { id: 'ten_km',     name: 'Ten kilometres', test: (s) => s.distance >= 10000 },
    { id: 'hundred_km', name: 'Hundred club',   test: (s) => s.distance >= 100000 },
    { id: 'overtaker',  name: '100 overtakes',  test: (s) => s.overtakes >= 100 },
    { id: 'escape',     name: 'Slippery',       test: (s) => s.escapes >= 1 },
    { id: 'escape10',   name: 'Untouchable',    test: (s) => s.escapes >= 10 },
    { id: 'destroyer',  name: 'Demolition',     test: (s) => s.kills >= 25 },
    { id: 'rich',       name: '10,000 coins earned', test: (s) => s.coinsEarned >= 10000 },
    { id: 'speed',      name: 'Triple digits+', test: (s) => s.maxSpeed >= 250 },
    { id: 'winner',     name: 'Race winner',    test: (s) => s.wins >= 1 },
  ];

  /* --------------------------- Profile rules ----------------------------- */
  // Pure functions on a profile object. The server runs them to keep the
  // authoritative copy; the game runs the same ones when playing offline.

  function newProfile(name) {
    return {
      name, coins: 250, xp: 0, selected: 'street125',
      owned: { street125: { ups: {} } },
      campaign: { done: {} }, achievements: [], runs: [],
      stats: { runs: 0, distance: 0, time: 0, overtakes: 0, nearMisses: 0, escapes: 0, chases: 0,
        kills: 0, wins: 0, crashes: 0, maxSpeed: 0, bestScore: 0, coinsEarned: 0 },
    };
  }

  const RUN_FIELDS = { distance: 2e6, time: 36000, score: 1e7, maxSpeed: 480, overtakes: 1e5, nearMisses: 1e5, escapes: 1e4, chases: 1e4, kills: 1e4 };

  /** Returns an error text if the run could not have happened. */
  function checkRun(run) {
    if (!run || typeof run !== 'object') return 'Invalid run.';
    if (!/^[a-z0-9-]{8,64}$/i.test(run.runId || '')) return 'Invalid run id.';
    for (const [k, max] of Object.entries(RUN_FIELDS)) {
      if (!Number.isInteger(run[k]) || run[k] < 0 || run[k] > max) return `Invalid ${k}.`;
    }
    if (!Number.isInteger(run.level ?? 0) || run.level < 0 || run.level > 100000) return 'Invalid level.';
    if (run.distance > (run.time + 1) * 135) return 'Run failed the plausibility check.';
    if (run.overtakes > run.time * 8 + 10 || run.nearMisses > run.overtakes + 5) return 'Run failed the plausibility check.';
    if (run.escapes > run.chases || run.kills > run.time / 2 + 2) return 'Run failed the plausibility check.';
    if (run.score > run.overtakes * 110 + run.escapes * 250 + run.kills * 150 + run.nearMisses * 40 + run.distance * 0.2) return 'Run failed the plausibility check.';
    return null;
  }

  const levelOfProfile = (p) => levelOf(p.xp);
  const levelUnlocked = (p, n) => n >= 1 && levelOfProfile(p) >= level(n).needLevel && (n === 1 || !!p.campaign.done[n - 1]);

  function applyRun(p, run) {
    const bad = checkRun(run);
    if (bad) return { error: bad };
    if (p.runs.includes(run.runId)) return { duplicate: true, earned: { coins: 0, xp: 0 } };
    if (!p.owned[run.vehicle]) return { error: 'You do not own that vehicle.' };
    const before = levelOfProfile(p);
    if (run.bonusOnly) {                       // a race win reported after the run itself
      if (run.distance || run.score) return { error: 'Invalid bonus.' };
      const win = reward({ ...run, won: true });
      p.stats.wins++; p.coins += win.coins; p.xp += win.xp; p.stats.coinsEarned += win.coins;
      p.runs = [...p.runs, run.runId].slice(-60);
      return { earned: win, levelUp: levelOfProfile(p) > before ? levelOfProfile(p) : 0, achievements: [] };
    }
    const base = reward(run);
    let { coins, xp } = base;
    let levelDone = false;
    if (run.level > 0) {
      if (!levelUnlocked(p, run.level)) return { error: 'That level is still locked.' };
      const def = level(run.level);
      if (goalMet(def, run) && !p.campaign.done[run.level]) {
        p.campaign.done[run.level] = true;
        coins += def.reward.coins; xp += def.reward.xp; levelDone = true;
      }
    }
    const st = p.stats;
    st.runs++; st.crashes++; st.distance += run.distance; st.time += run.time; st.overtakes += run.overtakes;
    st.nearMisses += run.nearMisses; st.escapes += run.escapes; st.chases += run.chases; st.kills += run.kills;
    if (run.won) st.wins++;
    st.maxSpeed = Math.max(st.maxSpeed, run.maxSpeed);
    st.bestScore = Math.max(st.bestScore, run.score);
    st.coinsEarned += coins;
    p.coins += coins; p.xp += xp;
    p.runs = [...p.runs, run.runId].slice(-60);
    const fresh = ACHIEVEMENTS.filter((a) => !p.achievements.includes(a.id) && a.test(st)).map((a) => a.id);
    p.achievements.push(...fresh);
    return { earned: { coins, xp }, levelDone, levelUp: levelOfProfile(p) > before ? levelOfProfile(p) : 0, achievements: fresh };
  }

  function buy(p, id) {
    const v = vehicle(id);
    if (!v) return { error: 'Unknown vehicle.' };
    if (p.owned[id]) return { error: 'Already owned.' };
    if (levelOfProfile(p) < v.level) return { error: `Unlocks at level ${v.level}.` };
    if (p.coins < v.price) return { error: 'Not enough coins.' };
    p.coins -= v.price;
    p.owned[id] = { ups: {} };
    return {};
  }

  function upgrade(p, id, part) {
    const v = vehicle(id);
    if (!v || !p.owned[id]) return { error: 'You do not own that vehicle.' };
    if (!UPGRADES[part]) return { error: 'Unknown upgrade.' };
    const have = p.owned[id].ups[part] || 0;
    if (have >= MAX_UPGRADE) return { error: 'Already at the maximum.' };
    const cost = upgradeCost(v, part, have);
    if (p.coins < cost) return { error: 'Not enough coins.' };
    p.coins -= cost;
    p.owned[id].ups[part] = have + 1;
    return {};
  }

  function select(p, id) {
    if (!p.owned[id]) return { error: 'You do not own that vehicle.' };
    p.selected = id;
    return {};
  }

  const CATALOG = {
    VEHICLES, UPGRADES, MAX_UPGRADE, TIERS, LEVELS_PER_TIER, LEVEL_COUNT, ROAD_LEVEL, WEATHER_LEVEL, ACHIEVEMENTS,
    vehicle, upgradeCost, specOf, reward, xpFor, levelOf, level, goalMet,
    newProfile, checkRun, applyRun, buy, upgrade, select, levelUnlocked,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = CATALOG;
  else root.CATALOG = CATALOG;
})(typeof window !== 'undefined' ? window : globalThis);
