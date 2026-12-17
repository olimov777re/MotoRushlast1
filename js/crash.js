/* ==========================================================================
   Collisions and the fatal crash.

   classifyCollision()  decides whether a contact is front, side or rear.
   CrashSequence        slow-motion wipe-out: a 3D motorcycle and rider that
                        tumble, slide, throw sparks and come to rest.
   ========================================================================== */
'use strict';

/**
 * Compare this frame with the last one. `z` is the vehicle's distance ahead of
 * the bike, `gap` the side-to-side clearance (negative = overlapping) and
 * `touch` the distance at which the two overlap lengthwise.
 * Returns 'front' | 'side' | 'rear', or null when there is no new contact.
 */
function classifyCollision(prevZ, prevGap, z, gap, touch) {
  const MARGIN = -0.08;                       // forgive paint-scraping
  const GLANCE = 0.3;                         // less overlap than this is a side swipe
  const wasLong = Math.abs(prevZ) < touch, wasSide = prevGap < MARGIN;
  const sweptThrough = prevZ >= touch && z <= -touch;   // very fast closing speed
  if (gap >= MARGIN || (Math.abs(z) >= touch && !sweptThrough)) return null;
  if (wasLong && wasSide) return null;        // already in contact
  if (wasLong) return 'side';                 // one of you moved sideways into the other
  if (!wasSide) {                             // diagonal: the shallower axis was hit
    const depthLong = touch - Math.abs(z);
    if (-gap < depthLong) return 'side';
  }
  if (-gap < GLANCE) return 'side';
  return prevZ > 0 ? 'front' : 'rear';
}

/* ---------------- 3D models (metres: x right, y up, z forward) ------------ */

function wheel(z) {
  const points = [];
  for (let i = 0; i <= 14; i++) {
    const a = i / 14 * Math.PI * 2;
    points.push([0, 0.32 + Math.sin(a) * 0.27, z + Math.cos(a) * 0.27]);
  }
  return [
    { pts: points, width: 0.13, color: '#0d0f14' },
    { pts: [[0, 0.32, z - 0.2], [0, 0.32, z + 0.2]], width: 0.05, color: '#8d96a8' },
    { pts: [[0, 0.12, z], [0, 0.52, z]], width: 0.05, color: '#8d96a8' },
  ];
}

const BIKE_MODEL = [
  ...wheel(-0.68), ...wheel(0.7),
  { pts: [[0, 0.32, -0.68], [0, 0.55, -0.2], [0, 0.4, 0.25], [0, 0.85, 0.45]], width: 0.1, color: '#3a4356' },
  { pts: [[-0.1, 0.32, 0.7], [-0.09, 0.98, 0.42]], width: 0.06, color: '#aab4c6' },
  { pts: [[0.1, 0.32, 0.7], [0.09, 0.98, 0.42]], width: 0.06, color: '#aab4c6' },
  { pts: [[-0.2, 0.42, -0.9], [-0.19, 0.46, -0.1]], width: 0.11, color: '#9aa4b5' },
  { pts: [[0.2, 0.42, -0.9], [0.19, 0.46, -0.1]], width: 0.11, color: '#9aa4b5' },
  { pts: [[-0.46, 1.02, 0.38], [0.46, 1.02, 0.38]], width: 0.05, color: '#0d0f14' },
  { face: true, pts: [[-0.2, 0.55, 0.45], [-0.17, 0.95, 0.25], [-0.17, 0.86, -0.15], [-0.18, 0.45, -0.05]], color: '#ff7a14' },
  { face: true, pts: [[0.2, 0.55, 0.45], [0.17, 0.95, 0.25], [0.17, 0.86, -0.15], [0.18, 0.45, -0.05]], color: '#ff7a14' },
  { face: true, pts: [[-0.17, 0.95, 0.25], [0.17, 0.95, 0.25], [0.17, 0.86, -0.15], [-0.17, 0.86, -0.15]], color: '#ffa13d' },
  { face: true, pts: [[-0.15, 0.82, -0.15], [0.15, 0.82, -0.15], [0.12, 0.8, -0.55], [-0.12, 0.8, -0.55]], color: '#151a28' },
  { face: true, pts: [[-0.15, 0.82, -0.5], [0.15, 0.82, -0.5], [0.07, 0.95, -0.95], [-0.07, 0.95, -0.95]], color: '#ff7a14' },
  { face: true, pts: [[-0.17, 0.9, 0.62], [0.17, 0.9, 0.62], [0.12, 1.12, 0.48], [-0.12, 1.12, 0.48]], color: '#19d3ff' },
  { pts: [[-0.06, 0.86, 0.65], [0.06, 0.86, 0.65]], width: 0.09, color: '#fff3c4' },
  { pts: [[-0.06, 0.9, -0.96], [0.06, 0.9, -0.96]], width: 0.07, color: '#ff2b40' },
];

const RIDER_MODEL = [
  { pts: [[0, 0.9, -0.3], [0, 1.4, 0.02]], width: 0.38, color: '#1a2236' },
  { pts: [[0, 0.98, -0.34], [0, 1.38, -0.08]], width: 0.06, color: '#ff8a1f' },
  { pts: [[-0.2, 1.34, 0], [-0.38, 1.1, 0.16], [-0.38, 1.02, 0.38]], width: 0.12, color: '#202a42' },
  { pts: [[0.2, 1.34, 0], [0.38, 1.1, 0.16], [0.38, 1.02, 0.38]], width: 0.12, color: '#202a42' },
  { pts: [[-0.12, 0.88, -0.32], [-0.3, 0.72, 0.1], [-0.27, 0.34, -0.02]], width: 0.15, color: '#252b3a' },
  { pts: [[0.12, 0.88, -0.32], [0.3, 0.72, 0.1], [0.27, 0.34, -0.02]], width: 0.15, color: '#252b3a' },
  { ball: true, pts: [[0, 1.63, 0.12]], width: 0.36, color: '#19d3ff' },
];

/* ---------------------------- Rigid body ---------------------------------- */

class TumblingBody {
  constructor(model, centreY, state) {
    this.model = model;
    this.centreY = centreY;
    Object.assign(this, { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, roll: 0, pitch: 0, yaw: 0,
      rollV: 0, pitchV: 0, yawV: 0, grounded: false, contact: null }, state);
  }

  /** Local model point → road coordinates (roll, then pitch, then yaw). */
  transform([px, py, pz]) {
    const y0 = py - this.centreY;
    const cr = Math.cos(this.roll), sr = Math.sin(this.roll);
    const x1 = px * cr + y0 * sr, y1 = -px * sr + y0 * cr;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const y2 = y1 * cp - pz * sp, z2 = y1 * sp + pz * cp;
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    return [this.x + x1 * cy + z2 * sy, this.y + this.centreY + y2, this.z - x1 * sy + z2 * cy];
  }

  lowestPoint() {
    let low = null;
    for (const part of this.model) {
      for (const p of part.pts) {
        const world = this.transform(p);
        world[1] -= part.width * 0.5;
        if (!low || world[1] < low[1]) low = world;
      }
    }
    return low;
  }

  /** Returns the impact speed when the body strikes the road this step. */
  step(dt, rest) {
    this.vy -= 11 * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;
    this.roll += this.rollV * dt;
    this.pitch += this.pitchV * dt;
    this.yaw += this.yawV * dt;

    const low = this.lowestPoint();
    let impact = 0;
    this.grounded = low[1] <= 0.02;
    this.contact = this.grounded ? low : null;
    if (low[1] < 0) {
      this.y -= low[1];
      if (this.vy < -1.2) { impact = -this.vy; this.vy *= -0.28; } else this.vy = 0;
    }
    if (this.grounded) {
      // Friction slows the slide; gravity settles the body onto its side.
      const slide = Math.hypot(this.vx, this.vz);
      const keep = slide > 0 ? Math.max(0, slide - 8.5 * dt) / slide : 0;
      this.vx *= keep;
      this.vz *= keep;
      this.yawV *= Math.exp(-1.4 * dt);
      for (const [angle, target] of Object.entries(rest(this))) {
        const rate = `${angle}V`;
        this[rate] += ((target - this[angle]) * 26 - this[rate] * 7) * dt;
      }
    }
    // Keep the wreck on the road.
    const edge = CONFIG.roadHalf + 0.4;
    if (Math.abs(this.x) > edge) { this.x = Math.sign(this.x) * edge; this.vx *= -0.3; }
    return impact;
  }

  /** Paint the model back to front. */
  draw(renderer, light) {
    const ctx = renderer.ctx;
    const parts = this.model.map((part) => {
      const world = part.pts.map((p) => this.transform(p));
      return { part, world, depth: world.reduce((sum, p) => sum + p[2], 0) / world.length };
    }).sort((a, b) => b.depth - a.depth);

    ctx.lineCap = ctx.lineJoin = 'round';
    for (const { part, world } of parts) {
      const screen = world.map(([x, y, z]) => renderer.project(x, y, Math.max(1.6, CONFIG.camBack + z)));
      const color = shade(part.color, light);
      if (part.face) {
        renderer.poly(screen, color);
      } else if (part.ball) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(screen[0][0], screen[0][1], part.width / 2 * screen[0][2], 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = part.width * screen[0][2];
        ctx.beginPath();
        ctx.moveTo(screen[0][0], screen[0][1]);
        for (let i = 1; i < screen.length; i++) ctx.lineTo(screen[i][0], screen[i][1]);
        ctx.stroke();
      }
    }
  }
}

/* --------------------------- Crash sequence ------------------------------- */

class CrashSequence {
  constructor(game, car) {
    const { player } = game;
    this.age = 0;                 // real seconds
    this.duration = 3.8;
    this.travel = 0;              // how far the camera has rolled since impact
    this.marks = [];              // scrape trail on the asphalt

    // Fall away from the side that took the hit.
    this.side = Math.sign(player.x - car.x) || Math.sign(player.vx) || (Math.random() < 0.5 ? -1 : 1);
    const pace = clamp(player.kmh / 220, 0.25, 1.2);
    const forward = 5 + pace * 11;
    this.camSpeed = forward * 0.8;

    this.bike = new TumblingBody(BIKE_MODEL, 0.55, {
      x: player.x, vx: this.side * (1.5 + pace * 2), vy: 1.8 + pace * 1.8, vz: forward,
      roll: player.lean, rollV: this.side * (3.5 + pace * 3), pitchV: -(0.8 + pace * 2.2),
      yawV: this.side * (2 + pace * 4),
    });
    this.rider = new TumblingBody(RIDER_MODEL, 1.15, {
      x: player.x, y: 0.15, vx: -this.side * (0.8 + pace), vy: 3.4 + pace * 2.2, vz: forward * 1.15,
      pitchV: 5 + pace * 5, rollV: -this.side * 2.5,
    });

    const impactZ = CONFIG.bike.length / 2;
    game.effects.emit('spark', 70, { x: player.x, y: 0.6, z: impactZ, vz: forward * 0.6, vy: 2, spread: 7 });
    game.effects.emit('debris', 26, { x: player.x, y: 0.8, z: impactZ, vz: forward * 0.7, vy: 3, spread: 4 });
    game.effects.emit('smoke', 18, { x: player.x, y: 0.5, z: impactZ, spread: 1.6 });
    game.effects.shake = 24;
  }

  get done() { return this.age >= this.duration; }

  /** Deep slow motion at impact, easing back to normal speed. */
  get timeScale() {
    return 0.26 + 0.74 * clamp((this.age - 1.5) / 0.9, 0, 1);
  }

  update(realDt, game) {
    this.age += realDt;
    const dt = realDt * this.timeScale;
    const { effects, traffic, camera } = game;

    const rest = (side) => (body) => ({
      roll: side * (Math.PI / 2 - 0.12),
      pitch: Math.round(body.pitch / (Math.PI * 2)) * Math.PI * 2,
    });
    const riderRest = (body) => ({
      pitch: (Math.round(body.pitch / Math.PI - 0.5) + 0.5) * Math.PI,
      roll: Math.round(body.roll / Math.PI) * Math.PI,
    });

    for (const [body, settle] of [[this.bike, rest(this.side)], [this.rider, riderRest]]) {
      const impact = body.step(dt, settle);
      const low = body.contact;
      if (!low) continue;
      const slide = Math.hypot(body.vx, body.vz);
      const at = { x: low[0], z: low[2] };
      if (impact) {
        effects.shake = Math.max(effects.shake, impact * 2.6);
        effects.emit('dust', 8, { ...at, spread: 1.5 });
      }
      if (slide > 1.2) {
        if (body === this.bike) {
          effects.emit('spark', Math.round(slide * dt * 22 + Math.random()), { ...at, vz: body.vz * 0.4, vy: 1.4, spread: 2.5 });
          this.marks.push([low[0], low[2] + this.travel]);
          effects.shake = Math.max(effects.shake, Math.min(5, slide * 0.4));
        }
        if (Math.random() < dt * 28) effects.emit(Math.random() < 0.5 ? 'smoke' : 'dust', 1, { ...at, spread: 0.6 });
      }
    }
    if (Math.random() < dt * 5) effects.emit('smoke', 1, { x: this.bike.x, y: 0.4, z: this.bike.z, spread: 0.3 });

    // The camera brakes behind the wreck and pans with it.
    this.camSpeed = Math.max(0, this.camSpeed - 7 * dt);
    this.camSpeed = clamp(this.camSpeed + (this.bike.z - 3) * 2.2 * dt, 0, 30);
    const moved = this.camSpeed * dt;
    this.travel += moved;
    this.bike.z -= moved;
    this.rider.z -= moved;
    game.distance += moved;
    camera.ease({ x: [this.bike.x * 0.9, 2.5], height: [3.5, 1.6], zoom: [1.16, 1.4], roll: [this.side * 0.05, 2] }, realDt);

    // Everyone else brakes hard. Whatever is in the wreck's path (including the
    // vehicle you hit) is knocked or swerves aside, so nothing drives through it.
    const vehicles = game.police.car ? [...traffic.cars, game.police.car] : traffic.cars;
    for (const car of vehicles) {
      car.speed = approach(car.speed, 0, 16 * dt);
      car.braking = true;
      car.z += car.speed * car.dir * dt - moved;
      const clear = car.w / 2 + 1.5;
      const offset = car.x - this.bike.x;
      const inPath = car.z + car.len / 2 > -CONFIG.camBack && car.z - car.len / 2 < this.bike.z + 14;
      if (inPath && Math.abs(offset) < clear) {
        const away = Math.sign(offset) || -this.side;
        car.x += away * Math.min(clear - Math.abs(offset), 11 * dt);
      }
    }
    effects.update(dt, this.camSpeed);
    return dt;
  }

  drawMarks(renderer) {
    const ctx = renderer.ctx;
    ctx.strokeStyle = 'rgba(10,10,12,0.65)';
    ctx.lineCap = 'round';
    for (let i = 1; i < this.marks.length; i++) {
      const [ax, az] = this.marks[i - 1], [bx, bz] = this.marks[i];
      const a = renderer.project(ax, 0.01, Math.max(1.6, CONFIG.camBack + az - this.travel));
      const b = renderer.project(bx, 0.01, Math.max(1.6, CONFIG.camBack + bz - this.travel));
      ctx.lineWidth = Math.max(1, 0.09 * a[2]);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
  }

  addSprites(renderer, sprites) {
    const light = Math.max(0.65, renderer.env.light);
    for (const body of [this.bike, this.rider]) {
      sprites.push({ d: CONFIG.camBack + body.z - 0.5, draw: () => body.draw(renderer, light) });
    }
  }
}

/* ==========================================================================
   CarCrash – the wipe-out for a player in a car. A car does not tumble like a
   rider: it ploughs on, slides sideways on its tyres with sparks and smoke,
   then catches fire and blows up. Same interface as CrashSequence.
   ========================================================================== */
class CarCrash {
  constructor(game, car) {
    const { player } = game;
    this.age = 0;
    this.duration = 4.2;
    this.travel = 0;
    this.marks = [];
    this.side = Math.sign(player.x - car.x) || Math.sign(player.vx) || (Math.random() < 0.5 ? -1 : 1);
    const pace = clamp(player.kmh / 220, 0.25, 1.3);
    this.camSpeed = (6 + pace * 12) * 0.8;
    this.body = {
      x: player.x, z: 0, vx: this.side * (1.2 + pace * 1.6), vz: 6 + pace * 12,
      spin: this.side * (0.5 + pace), yaw: 0, exploded: false,
      def: { ...game.playerCar },
    };
    game.effects.emit('spark', 80, { x: player.x, y: 0.6, z: CONFIG.bike.length / 2, vz: this.body.vz * 0.6, vy: 2, spread: 6 });
    game.effects.emit('debris', 30, { x: player.x, y: 0.8, z: CONFIG.bike.length / 2, vz: this.body.vz * 0.7, vy: 3, spread: 4 });
    game.effects.shake = 26;
  }

  get done() { return this.age >= this.duration; }
  get timeScale() { return 0.26 + 0.74 * clamp((this.age - 1.5) / 0.9, 0, 1); }

  update(realDt, game) {
    this.age += realDt;
    const dt = realDt * this.timeScale;
    const { effects, camera } = game;
    const b = this.body;
    const edge = CONFIG.roadHalf - 0.9;

    // Slides to a halt, drifting toward the side it was hit from.
    b.vz = Math.max(0, b.vz - 7 * dt);
    b.vx *= Math.exp(-1.4 * dt);
    b.x = clamp(b.x + b.vx * dt, -edge, edge);
    b.z += b.vz * dt;
    b.yaw = clamp(b.yaw + b.spin * dt, -0.7, 0.7);
    b.spin *= Math.exp(-0.9 * dt);
    const slide = Math.hypot(b.vx, b.vz);
    if (slide > 1.5) {
      effects.emit('spark', Math.round(slide * dt * 12 + Math.random()), { x: b.x, y: 0.2, z: b.z, vz: b.vz * 0.4, vy: 1.2, spread: 2 });
      this.marks.push([b.x, b.z + this.travel]);
      if (Math.random() < dt * 24) effects.emit('smoke', 1, { x: b.x, y: 0.4, z: b.z, spread: 0.8 });
    }
    // A couple of seconds after the impact the fuel goes up.
    if (!b.exploded && this.age > 1.0) {
      b.exploded = true;
      b.def.hp = 1;
      b.def.color = '#16171b';
      effects.emit('fire', 30, { x: b.x, y: 0.8, z: b.z, vy: 2, spread: 3 });
      effects.emit('smoke', 20, { x: b.x, y: 1.2, z: b.z, vy: 1.5, spread: 3 });
      effects.emit('spark', 40, { x: b.x, y: 0.9, z: b.z, vy: 4, spread: 7 });
      effects.shake = 30;
      game.sound.play('boom');
    }
    if (b.exploded && Math.random() < dt * 14) effects.emit(Math.random() < 0.5 ? 'fire' : 'smoke', 1, { x: b.x, y: 1.0, z: b.z, vy: 1.5, spread: 0.7 });

    this.camSpeed = Math.max(0, this.camSpeed - 7 * dt);
    this.camSpeed = clamp(this.camSpeed + (b.z - 3) * 2.2 * dt, 0, 30);
    const moved = this.camSpeed * dt;
    this.travel += moved;
    b.z -= moved;
    game.distance += moved;
    camera.ease({ x: [b.x * 0.9, 2.5], height: [4.4, 1.6], zoom: [1.1, 1.4], roll: [this.side * 0.03, 2] }, realDt);

    // Traffic brakes and steers around the wreck, as for the bike.
    for (const other of game.vehicles()) {
      other.speed = approach(other.speed, 0, 16 * dt);
      other.braking = true;
      other.z += other.speed * other.dir * dt - moved;
      const clear = other.w / 2 + 1.7, offset = other.x - b.x;
      const inPath = other.z + other.len / 2 > -CONFIG.camBack && other.z - other.len / 2 < b.z + 14;
      if (inPath && Math.abs(offset) < clear) other.x += (Math.sign(offset) || -this.side) * Math.min(clear - Math.abs(offset), 11 * dt);
    }
    effects.update(dt, this.camSpeed);
    return dt;
  }

  drawMarks(renderer) { CrashSequence.prototype.drawMarks.call(this, renderer); }

  addSprites(renderer) {}               // the wreck is drawn by addWreck, below

  /** Called by the renderer: the wreck as a normal car sprite, slightly skewed. */
  addWreck(renderer, sprites) {
    const b = this.body;
    const d = CONFIG.camBack + b.z - b.def.len / 2;
    sprites.push({ d, draw: () => {
      const ctx = renderer.ctx;
      const [x, y] = renderer.project(b.x, 0, d + b.def.len / 2);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(b.yaw * 0.35);
      ctx.translate(-x, -y);
      b.def.x = b.x;
      b.def.braking = true;
      renderer.drawVehicle(b.def, d);
      ctx.restore();
    } });
  }
}
