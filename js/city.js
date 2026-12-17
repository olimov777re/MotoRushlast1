/* ==========================================================================
   City life: signalised crossings and pedestrians (city scenery only).

   Positions along the road are absolute distances in metres (`at`, `s`);
   subtract game.distance to get metres ahead of the bike.
   ========================================================================== */
'use strict';

const SIGNAL = { green: 8, yellow: 3, red: 8 };
const SIGNAL_CYCLE = SIGNAL.green + SIGNAL.yellow + SIGNAL.red;

/* Layout of one junction, measured from your stop line. */
const JUNCTION = {
  walk: [[1, 4], [16, 19]],   // zebra crossings
  road: [5, 15],              // cross street
  gantry: 4.5,                // traffic-light bridge
  farStop: 20,                // stop line for oncoming traffic
};

const SHIRTS = ['#e63946', '#4895ef', '#f4a261', '#8ac926', '#b5179e', '#f1faee'];

class City {
  constructor(active) {
    this.active = active;
    this.crossings = [];
    this.pedestrians = [];
    this.nextCrossing = 300;
    this.nextWalker = 20;
    this.jaywalkTimer = rand(5, 9);
    this.clock = 0;
  }

  /** Colour of a junction's light for your road. */
  state(crossing) {
    const t = (this.clock + crossing.offset) % SIGNAL_CYCLE;
    return t < SIGNAL.green ? 'green' : t < SIGNAL.green + SIGNAL.yellow ? 'yellow' : 'red';
  }

  /** The next junction whose stop line is still ahead. */
  upcoming(distance) {
    const front = distance + CONFIG.bike.length / 2;
    return this.crossings.find((c) => c.at > front) || null;
  }

  blocks(from, to) {
    return this.crossings.some((c) => to > c.at - 1 && from < c.at + JUNCTION.farStop + 1);
  }

  addPedestrian(props) {
    this.pedestrians.push({ color: pick(SHIRTS), phase: rand(0, 6), vx: 0, vs: 0, down: 0, ...props });
  }

  /** Move signals and people. Returns the offences committed this frame. */
  update(dt, distance, prevDistance, player) {
    const events = [];
    if (!this.active) return events;
    this.clock += dt;

    while (this.nextCrossing < distance + 430) {
      this.crossings.push({ at: this.nextCrossing, offset: rand(0, SIGNAL_CYCLE), last: null });
      this.nextCrossing += rand(360, 520);
    }
    this.crossings = this.crossings.filter((c) => c.at + JUNCTION.farStop > distance - 45);

    const front = CONFIG.bike.length / 2;
    for (const c of this.crossings) {
      const state = this.state(c);
      // People step onto the zebra when your light turns red.
      if (state === 'red' && c.last !== 'red' && c.at - distance > 25) {
        for (let i = Math.floor(rand(1, 4)); i > 0; i--) {
          const side = Math.random() < 0.5 ? -1 : 1;
          const walk = pick(JUNCTION.walk);
          this.addPedestrian({ s: c.at + rand(...walk), x: side * rand(8, 9.5), vx: -side * rand(2.2, 2.8), crossing: true });
        }
      }
      c.last = state;
      if (state === 'red' && prevDistance + front < c.at && distance + front >= c.at) events.push('redLight');
    }

    this.spawnSidewalk(distance);

    // Now and then somebody crosses mid-block.
    this.jaywalkTimer -= dt;
    if (this.jaywalkTimer <= 0) {
      this.jaywalkTimer = rand(6, 12);
      const s = distance + rand(110, 170);
      if (!this.blocks(s - 4, s + 4)) {
        const side = Math.random() < 0.5 ? -1 : 1;
        this.addPedestrian({ s, x: side * 8.2, vx: -side * rand(1.5, 2.1), crossing: true });
      }
    }

    for (const p of this.pedestrians) {
      const prevRel = p.s - prevDistance;
      p.phase += dt * 7;
      p.s += p.vs * dt;
      p.x += p.vx * dt;
      if (p.crossing && Math.abs(p.x) > 10) p.vx = 0;
      if (p.down) {
        p.down += dt;
        p.vx *= Math.exp(-2.5 * dt);
        continue;
      }
      const rel = p.s - distance;
      const reach = front + 0.25;
      const passing = rel < reach && prevRel > -reach;
      if (passing && Math.abs(p.x - player.x) < 0.65 && player.kmh > 4) {
        p.down = 0.001;                       // knocked clear of the bike
        p.vx = (Math.sign(p.x - player.x) || 1) * 6;
        p.vs = 0;
        events.push('pedestrian');
      }
    }
    this.pedestrians = this.pedestrians.filter((p) => p.s > distance - 12 && p.s < distance + 450 && p.down < 2.5);
    return events;
  }

  spawnSidewalk(distance) {
    while (this.nextWalker < distance + 220) {
      const side = Math.random() < 0.5 ? -1 : 1;
      this.addPedestrian({ s: this.nextWalker, x: side * rand(8.4, 10), vs: rand(-1.4, 1.4), crossing: false });
      this.nextWalker += rand(9, 22);
    }
  }

  /**
   * Fastest a vehicle may drive given red lights and people ahead of it.
   * Uses braking distance, so traffic slows smoothly and queues at the line.
   */
  speedLimit(car, distance) {
    let limit = Infinity;
    if (!this.active) return limit;
    const nose = distance + car.z + car.dir * car.len / 2;
    const stopIn = (gap) => Math.sqrt(2 * 7 * Math.max(0, gap));

    for (const c of this.crossings) {
      if (this.state(c) === 'green') continue;
      const line = car.dir > 0 ? c.at : c.at + JUNCTION.farStop;
      const gap = (line - nose) * car.dir - 0.8;
      // Too close to stop comfortably: carry on through, as a driver would.
      if (gap > -0.8 && car.speed * car.speed < 2 * 11 * Math.max(gap, 0.5)) limit = Math.min(limit, stopIn(gap));
    }
    for (const p of this.pedestrians) {
      if (p.down || Math.abs(p.x - car.x) > car.w / 2 + 1) continue;
      const gap = (p.s - nose) * car.dir - 2;
      if (gap > -2 && gap < 60) limit = Math.min(limit, stopIn(gap));
    }
    return limit;
  }

  /* ---------------------------- Drawing ---------------------------------- */

  /** Cross street, zebra crossings and stop lines (drawn over the road). */
  drawRoad(renderer, distance) {
    const half = CONFIG.roadHalf, k = renderer.env.light;
    const band = (x0, x1, from, to, color) => {
      const d0 = Math.max(1.6, from - distance + CONFIG.camBack);
      const d1 = to - distance + CONFIG.camBack;
      if (d1 > d0) renderer.strip(x0, x1, d0, d1, color);
    };
    for (let i = this.crossings.length - 1; i >= 0; i--) {
      const c = this.crossings[i];
      if (c.at - distance > renderer.quality.draw) continue;
      band(-90, 90, c.at + JUNCTION.road[0], c.at + JUNCTION.road[1], shade('#41454f', k));
      for (const [a, b] of JUNCTION.walk) {
        band(-half, half, c.at + a - 0.3, c.at + b + 0.3, shade('#41454f', k));
        for (let x = -half + 0.4; x < half - 0.6; x += 1.3) band(x, x + 0.65, c.at + a, c.at + b, shade('#eef1f5', k));
      }
      band(0.15, half - 0.4, c.at - 0.5, c.at, shade('#ffffff', k));
      band(-half + 0.4, -0.15, c.at + JUNCTION.farStop, c.at + JUNCTION.farStop + 0.5, shade('#ffffff', k));
    }
  }

  addSprites(renderer, sprites, distance) {
    for (const c of this.crossings) {
      const d = c.at + JUNCTION.gantry - distance + CONFIG.camBack;
      if (d > 2 && d < renderer.quality.draw) sprites.push({ d, draw: () => this.drawSignals(renderer, c, d) });
    }
    for (const p of this.pedestrians) {
      const d = p.s - distance + CONFIG.camBack;
      if (d > 2 && d < 130) sprites.push({ d, draw: () => this.drawPedestrian(renderer, p, d) });
    }
  }

  drawSignals(renderer, crossing, d) {
    const k = renderer.env.light, edge = CONFIG.roadHalf + 0.9;
    const state = this.state(crossing);
    for (const side of [-1, 1]) renderer.box(side * edge, 0.14, 0, 6.4, d, d + 0.25, '#5b6472', k);
    renderer.box(0, edge, 6.2, 6.4, d, d + 0.25, '#5b6472', k);

    const lamps = [['red', '#ff2b3d', '255,45,60'], ['yellow', '#ffc21a', '255,190,30'], ['green', '#2dff7a', '45,255,120']];
    for (const x of [-3.5, 3.5, -edge, edge]) {
      const face = renderer.box(x, 0.34, 4.35, 6.2, d - 0.1, d, '#161a24', Math.max(k, 0.8));
      if (!face) continue;
      const ctx = renderer.ctx;
      lamps.forEach(([name, color, rgb], i) => {
        const cx = face.x + face.w / 2, cy = face.y + face.h * (0.18 + i * 0.32);
        const radius = face.w * 0.3;
        const on = name === state;
        ctx.fillStyle = on ? color : '#2c303b';
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
        if (on) renderer.glow(cx, cy, Math.max(7, radius * 4), rgb);
      });
    }
  }

  drawPedestrian(renderer, p, d) {
    const ctx = renderer.ctx, k = Math.max(0.6, renderer.env.light);
    const [x, y, s] = renderer.project(p.x, 0, d);
    const walking = p.vx || p.vs;
    const swing = walking && !p.down ? Math.sin(p.phase) * 0.22 : 0.08;
    ctx.save();
    ctx.translate(x, y);
    if (p.down) {                               // tumbles aside and fades out
      ctx.globalAlpha *= clamp(2.5 - p.down, 0, 1);
      ctx.rotate(Math.sign(p.vx || 1) * Math.min(1.5, p.down * 5));
    }
    ctx.scale(s, s);
    ctx.lineCap = 'round';
    const limb = (points, width, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(points[0], points[1]);
      ctx.lineTo(points[2], points[3]);
      ctx.stroke();
    };
    limb([-0.06, -0.85, -swing, -0.07], 0.14, shade('#2b3350', k));
    limb([0.06, -0.85, swing, -0.07], 0.14, shade('#2b3350', k));
    limb([0, -0.9, 0, -1.4], 0.34, shade(p.color, k));
    limb([-0.17, -1.38, -0.28 + swing * 0.6, -0.92], 0.09, shade(p.color, k * 0.85));
    limb([0.17, -1.38, 0.28 - swing * 0.6, -0.92], 0.09, shade(p.color, k * 0.85));
    ctx.fillStyle = shade('#e0ac82', k);
    ctx.beginPath();
    ctx.arc(0, -1.68, 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
