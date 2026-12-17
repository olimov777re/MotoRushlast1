/* ==========================================================================
   Police pursuit with a five-star wanted level.

   An offence raises the wanted level. More stars bring:
     - more patrol cars (reinforcements arrive if you wreck them),
     - faster cars that ram harder,
     - roadblocks across the road ahead (3 stars and up),
     - a helicopter with a searchlight (4 stars and up).
   To get away, every patrol car must be at least `escapeGap` metres behind
   you for `escapeHold` seconds, and the helicopter must have given up.
   ========================================================================== */
'use strict';

const PURSUIT = {
  maxWanted: 5,
  spawnBehind: 32,
  escapeGap: 100,                       // metres
  escapeHold: 3,                        // seconds
  escapeBonus: 250,
  ramPause: 3,                          // seconds between rams
  units: [0, 1, 2, 3, 3, 4],            // patrol cars chasing you, by stars
  reinforce: 6,                         // seconds until a wrecked car is replaced
  blockEvery: [0, 0, 0, 34, 26, 20],    // seconds between roadblocks, by stars
  blockAt: 330,                         // metres ahead where a roadblock appears
  heliFrom: 4,
  heliTime: [0, 0, 0, 0, 30, 50],       // seconds the helicopter stays, by stars
  heliPause: 15,                        // seconds before it comes back
};

class PoliceChase {
  constructor() {
    this.cars = [];                     // patrol cars chasing the bike
    this.blockers = [];                 // parked roadblock cars
    this.heli = null;
    this.all = [];                      // cars + blockers (reused list)
    this.nearest = null;
    this.reset();
    this.mirrorAt = 0;
  }

  reset() {
    this.cars.length = 0;
    this.heli = null;
    this.nearest = null;
    this.wanted = 0;
    this.time = 0;
    this.escape = 0;
    this.rage = 0;                      // grows when you shoot the police
    this.reinforceTimer = 0;
    this.blockTimer = 0;
    this.heliPause = 0;
  }

  get active() { return this.wanted > 0; }
  get car() { return this.nearest; }
  get gap() { return this.nearest ? Math.max(0, -this.nearest.z) : Infinity; }

  /** Top speed in km/h: slower than you at one star, faster at five. */
  get topSpeed() {
    return 190 + (this.wanted - 1) * 9 + Math.min(18, this.time * 0.6);
  }

  /** Every police vehicle on the road, in one reused array. */
  vehicles() {
    const list = this.all;
    list.length = 0;
    for (const c of this.cars) list.push(c);
    for (const c of this.blockers) list.push(c);
    return list;
  }

  /** Register an offence. Returns true if it started a new pursuit. */
  alert(traffic, player) {
    const started = !this.active;
    this.wanted = Math.min(PURSUIT.maxWanted, this.wanted + 1);
    this.escape = 0;
    if (started) {
      this.time = 0;
      this.blockTimer = PURSUIT.blockEvery[Math.max(3, this.wanted)] * 0.6;
    }
    if (this.heli && !this.heli.leaving) this.heli.left = Math.max(this.heli.left, PURSUIT.heliTime[this.wanted]);
    while (this.cars.length < PURSUIT.units[this.wanted]) this.addUnit(traffic, player);
    return started;
  }

  /** Shooting the police makes the rest of them meaner. */
  provoke() { this.rage = Math.min(3, this.rage + 0.4); }

  /** Remove a wrecked police vehicle. Destroying a patrol car costs you a star. */
  destroy(car) {
    this.provoke();
    const at = this.cars.indexOf(car);
    if (at >= 0) {
      this.cars.splice(at, 1);
      this.wanted = Math.min(PURSUIT.maxWanted, this.wanted + 1);
      this.reinforceTimer = PURSUIT.reinforce;
      this.escape = 0;
    } else if (this.blockers.includes(car)) {
      this.blockers.splice(this.blockers.indexOf(car), 1);
    }
  }

  /** Use a patrol car already on the road for the first unit, otherwise call one in. */
  addUnit(traffic, player) {
    const index = this.cars.length;
    let car;
    if (index === 0) {
      car = traffic.cars
        .filter((c) => c.type === 'police' && c.dir > 0 && c.z > -45 && c.z < 60)
        .sort((a, b) => Math.abs(a.z) - Math.abs(b.z))[0];
      if (car) traffic.cars.splice(traffic.cars.indexOf(car), 1);
    }
    if (!car) {
      const side = player.x > 0 ? -1 : 1;
      car = new Vehicle('police', 2, 1, -PURSUIT.spawnBehind - index * 9, 1);
      car.x = clamp(player.x + [0, side * 3.5, -side * 3.5, side * 7][index % 4], -(CONFIG.roadHalf - 1.2), CONFIG.roadHalf - 1.2);
      car.speed = player.speed;
      car.wasAhead = false;
    }
    car.pursuing = true;
    car.targetLane = car.lane;
    car.rest = 0;
    this.cars.push(car);
    return car;
  }

  /** Call a patrol car off the bike after it has made contact. */
  backOff(player, car) {
    if (!this.cars.includes(car)) return;
    car.rest = PURSUIT.ramPause / (1 + this.rage);
    car.speed = player.speed * 0.8;
  }

  /** Stop the chase: the cars leave, roadblocks already on the road scroll past. */
  clear() { this.reset(); }

  /* --- Per frame --------------------------------------------------------- */

  /** Returns 'escaped' on the frame you get away, 'roadblock' when one appears. */
  update(dt, player, traffic) {
    // Parked roadblock cars stand still, so they slide toward you at your speed.
    let kept = 0;
    for (const b of this.blockers) {
      b.z -= player.speed * dt;
      if (b.z > -40) this.blockers[kept++] = b;
    }
    this.blockers.length = kept;

    if (!this.active) return null;
    this.time += dt;
    this.rage = Math.max(0, this.rage - dt * 0.02);

    this.cars.forEach((car, i) => this.drive(car, i, dt, player, traffic));
    this.separate();
    this.nearest = this.cars.reduce((best, c) => (c.z < 4 && (!best || c.z > best.z) ? c : best), null)
      ?? this.cars[0] ?? null;

    // Replacements for wrecked cars.
    if (this.cars.length < PURSUIT.units[this.wanted]) {
      this.reinforceTimer -= dt;
      if (this.reinforceTimer <= 0) { this.addUnit(traffic, player); this.reinforceTimer = PURSUIT.reinforce; }
    }

    this.updateHeli(dt, player);

    let event = null;
    if (this.wanted >= 3) {
      this.blockTimer -= dt;
      if (this.blockTimer <= 0) {
        this.blockTimer = PURSUIT.blockEvery[this.wanted];
        if (this.placeRoadblock(traffic)) event = 'roadblock';
      }
    }

    const clear = this.cars.every((c) => -c.z > PURSUIT.escapeGap) && !this.heli;
    this.escape = clear ? this.escape + dt : Math.max(0, this.escape - dt * 2);
    if (this.escape < PURSUIT.escapeHold) return event;
    this.clear();
    return 'escaped';
  }

  /** Steer and accelerate one patrol car toward the bike. */
  drive(car, index, dt, player, traffic) {
    car.rest = Math.max(0, car.rest - dt);
    const behind = -car.z;
    const beside = behind < 6;
    const holdBack = car.rest > 0 && behind < 10;
    let closing = behind > 25 ? 14 : 3 + this.wanted + Math.min(5, this.time * 0.2) + this.rage * 4;
    if (holdBack) closing = -5;
    if (car.z > -4) closing = -Math.max(6, player.speed * 0.2);
    let target = clamp(player.speed + closing, 0, this.topSpeed / 3.6);

    // Each car takes its own line, so a pack spreads across the road.
    const side = player.x > 0 ? -1 : 1;
    const offset = [0, side * 3.5, -side * 3.5, side * 7][index % 4];
    const limit = CONFIG.roadHalf - 1.2;
    let aim = clamp(player.x + offset, -limit, limit);
    if (car.z > -4 && index === 0) aim = player.x + side * 3.5;

    const blocker = this.inWay(car, aim, traffic);
    if (blocker) {
      const free = [blocker.x - 3.5, blocker.x + 3.5].find((x) => Math.abs(x) < CONFIG.roadHalf - 1 && !this.inWay(car, x, traffic));
      if (free !== undefined) aim = free;
      else target = Math.min(target, blocker.speed);
    }
    car.x = approach(car.x, aim, (2.6 + this.wanted * 0.6 + (beside ? 0 : 1)) * dt);
    car.braking = target < car.speed - 1;
    car.speed = approach(car.speed, target, (car.braking ? 22 : 13) * dt);
    car.z = Math.max(-160, car.z + (car.speed - player.speed) * dt);
  }

  /** The first vehicle ahead of `car` that would block lateral position x. */
  inWay(car, x, traffic) {
    const hit = (o) => o !== car && o.dir > 0 && Math.abs(o.x - x) < (o.w + car.w) / 2 &&
      o.z - car.z > 0 && o.z - car.z < 16;
    return traffic.cars.find(hit) ?? this.cars.find(hit) ?? this.blockers.find(hit);
  }

  /** Patrol cars never overlap each other. */
  separate() {
    for (const a of this.cars) {
      for (const b of this.cars) {
        if (a === b || b.z < a.z || Math.abs(a.x - b.x) > (a.w + b.w) / 2) continue;
        const room = (a.len + b.len) / 2 + 0.6;
        if (b.z - a.z < room) {                 // `a` is behind `b`: hold it back
          a.z = b.z - room;
          a.speed = Math.min(a.speed, b.speed);
        }
      }
    }
  }

  /* --- Roadblocks -------------------------------------------------------- */

  /** Parked police cars across your direction of travel, with one lane left open. */
  placeRoadblock(traffic) {
    const lanes = traffic.directions.map((d, i) => (d > 0 ? i : -1)).filter((i) => i >= 0);
    if (lanes.length < 2 || this.blockers.some((b) => b.z > 60)) return false;
    const gap = pick(lanes);
    for (const lane of lanes) {
      if (lane === gap) continue;
      const car = new Vehicle('police', lane, 1, PURSUIT.blockAt + rand(-1.5, 1.5), 1);
      Object.assign(car, { speed: 0, cruise: 0, pursuing: true, blockade: true, wasAhead: true, passed: true });
      this.blockers.push(car);
    }
    return true;
  }

  /* --- Helicopter -------------------------------------------------------- */

  updateHeli(dt, player) {
    this.heliPause = Math.max(0, this.heliPause - dt);
    let h = this.heli;
    if (!h && this.wanted >= PURSUIT.heliFrom && this.heliPause <= 0) {
      h = this.heli = { x: player.x, z: 90, y: 9, left: PURSUIT.heliTime[this.wanted], phase: 0, leaving: false };
    }
    if (!h) return;
    h.phase += dt;
    if (!h.leaving) {
      h.left -= dt;
      if (h.left <= 0) h.leaving = true;
      h.x = approach(h.x, player.x, 7 * dt);
      h.z = approach(h.z, 22 + Math.sin(h.phase * 0.8) * 4, 30 * dt);
      h.y = approach(h.y, 9 + Math.sin(h.phase * 1.3), 6 * dt);
    } else {
      h.z += 30 * dt;
      h.y += 5 * dt;
      if (h.z > 220) { this.heli = null; this.heliPause = PURSUIT.heliPause; }
    }
  }

  /* --- Drawing ----------------------------------------------------------- */

  addSprites(renderer, sprites, game) {
    const h = this.heli;
    if (!h) return;
    const d = CONFIG.camBack + h.z;
    sprites.push({ d, draw: () => this.drawHeli(renderer, h, game.player, d) });
  }

  drawHeli(renderer, h, player, d) {
    const ctx = renderer.ctx;
    const [x, y, s] = renderer.project(h.x, h.y, d);
    const [gx, gy, gs] = renderer.project(player.x, 0, CONFIG.camBack + 1);

    // Searchlight: a beam down to a bright patch on the road around you.
    const dark = renderer.env.dark;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(255,250,225,${dark ? 0.2 : 0.1})`;
    const rx = 1.7 * gs;
    ctx.beginPath();
    ctx.moveTo(x - 0.25 * s, y + 0.5 * s);
    ctx.lineTo(x + 0.25 * s, y + 0.5 * s);
    ctx.lineTo(gx + rx, gy);
    ctx.lineTo(gx - rx, gy);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = `rgba(255,250,225,${dark ? 0.28 : 0.14})`;
    ctx.beginPath();
    ctx.ellipse(gx, gy, rx, rx * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Body, seen from behind.
    ctx.save();
    ctx.translate(x, y);
    const u = s;
    ctx.fillStyle = '#1b2230';
    ctx.beginPath(); ctx.ellipse(0, 0, 1.25 * u, 0.8 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2b3750';
    ctx.beginPath(); ctx.ellipse(0, -0.15 * u, 0.9 * u, 0.5 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1b2230';
    ctx.fillRect(-0.1 * u, -0.1 * u, 0.2 * u, -1.0 * u);                 // tail fin
    ctx.fillRect(-0.9 * u, 0.85 * u, 1.8 * u, 0.07 * u);                 // skids
    ctx.fillRect(-0.7 * u, 0.6 * u, 0.06 * u, 0.3 * u);
    ctx.fillRect(0.64 * u, 0.6 * u, 0.06 * u, 0.3 * u);
    // Rotor: two blades and a faint disc.
    ctx.fillStyle = 'rgba(200,210,225,0.18)';
    ctx.beginPath(); ctx.ellipse(0, -0.9 * u, 2.5 * u, 0.3 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0d1118';
    ctx.lineWidth = Math.max(1.5, 0.06 * u);
    const spin = Math.cos(h.phase * 40) * 2.4 * u;
    ctx.beginPath(); ctx.moveTo(-spin, -0.9 * u); ctx.lineTo(spin, -0.9 * u); ctx.stroke();
    ctx.restore();
    const red = Math.floor(h.phase * 5) % 2 === 0;
    renderer.glow(x + (red ? -1.1 : 1.1) * u, y + 0.1 * u, 0.5 * u, red ? '255,40,60' : '50,110,255');
    renderer.glow(x, y + 0.6 * u, 0.5 * u, '255,250,225');
  }

  /** Rear-view mirror shown inside the chase indicator. */
  drawMirror(canvas, player, clock) {
    // 15 updates a second is plenty for a mirror and saves frame time.
    if (clock >= this.mirrorAt - 0.07 && clock < this.mirrorAt) return;
    this.mirrorAt = clock + 0.066;
    const g = canvas.getContext('2d');
    const { width: W, height: H } = canvas;
    g.fillStyle = '#0a1020';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,.25)';
    g.beginPath();
    for (const x of [-0.5, -0.17, 0.17, 0.5]) {
      g.moveTo(W / 2 + x * W * 0.12, H * 0.2);
      g.lineTo(W / 2 + x * W * 1.5, H);
    }
    g.stroke();

    // Up to four cars, the farthest first so close ones are drawn on top.
    const red = Math.floor(clock * 7) % 2 === 0;
    const behind = this.cars.filter((c) => c.z < 4).sort((a, b) => a.z - b.z);
    for (const car of behind) {
      const gap = Math.max(0, -car.z);
      const near = clamp(16 / (gap + 10), 0.15, 1);
      const w = W * 0.34 * near + 12, h = w * 0.5;
      const cx = W / 2 - clamp((car.x - player.x) * 18 * near, -W / 2.6, W / 2.6);
      const base = H * 0.25 + H * 0.7 * near;
      g.fillStyle = '#e9eef5';
      g.fillRect(cx - w / 2, base - h * 0.6, w, h * 0.55);
      g.fillStyle = '#1c2433';
      g.fillRect(cx - w * 0.36, base - h, w * 0.72, h * 0.42);
      g.fillStyle = red ? '#ff2b3d' : '#2f6bff';
      g.fillRect(cx + (red ? -w * 0.32 : w * 0.06), base - h * 1.16, w * 0.26, h * 0.18);
      g.globalAlpha = 0.3;                        // halo around the lit lamp
      g.fillRect(cx + (red ? -w * 0.44 : -w * 0.06), base - h * 1.35, w * 0.5, h * 0.56);
      g.globalAlpha = 1;
    }
  }
}
