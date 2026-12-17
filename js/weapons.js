/* ==========================================================================
   Weapons: the pistol, its ammunition, bullets, vehicle damage and blasts.

   Everything is measured in the same road coordinates as the rest of the
   game: x across the road, z in metres ahead of the bike (negative behind).
   A bullet flies at a fixed speed relative to the bike, so it reaches the
   same distance whether you are crawling or doing 220 km/h.
   ========================================================================== */
'use strict';

const WEAPONS = {
  pistol: {
    name: 'Pistol',
    magazine: 6,          // most rounds you can carry
    start: 3,             // rounds at the start of a run
    regen: [8, 10],       // seconds until the next round appears
    cooldown: 0.3,        // seconds between shots
    speed: 85,            // m/s relative to the bike
    range: 180,           // m
  },
};

/** Bullets a vehicle can take before it explodes. */
const HEALTH = { motorcycle: 3, car: 5, heavy: 8 };
const healthOf = (type) => (type === 'bus' || type === 'truck' ? HEALTH.heavy : HEALTH.car);

/** The shock wave of an exploding vehicle hurts a bike that is close by. */
const BLAST = { radius: 8, cost: 18, keepSpeed: 0.85, limit: 175, seconds: 1.2, wobble: 0.6 };

/** 0 = untouched … 3 = on fire, from how much health is left. */
function damageStage(vehicle) {
  if (vehicle.hp >= vehicle.maxHp) return 0;
  if (vehicle.hp <= 1) return 3;
  return vehicle.hp / vehicle.maxHp <= 0.5 ? 2 : 1;
}

class Weapons {
  /** `magazine`: rounds this vehicle can carry (more weapon slots and upgrades add to it). */
  constructor(kind = 'pistol', magazine = WEAPONS[kind].magazine) {
    this.spec = { ...WEAPONS[kind], magazine };
    this.reset();
  }

  reset() {
    this.ammo = this.spec.start;
    this.interval = rand(...this.spec.regen);
    this.timer = this.interval;
    this.cooldown = 0;
    this.flash = 0;                 // muzzle flash, seconds left
    this.bullets = [];
    this.blasts = [];
    this.stats = { shots: 0, hits: 0, kills: 0 };
    this.rivalHits = {};            // shared world: hits landed on each rider
    this.pool = [];                 // spent bullets, reused
  }

  /** Progress (0–1) of the next round being made. */
  get progress() {
    return this.ammo >= this.spec.magazine ? 1 : 1 - this.timer / this.interval;
  }

  /* --- Per frame --------------------------------------------------------- */

  update(dt, game, trigger) {
    const { spec } = this;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.flash = Math.max(0, this.flash - dt);

    // New ammunition every 8–10 seconds, up to a full magazine.
    if (this.ammo < spec.magazine) {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.ammo++;
        this.interval = rand(...spec.regen);
        this.timer = this.interval;
        game.sound.play('reload');
      }
    }

    if (trigger && this.cooldown <= 0) this.fire(game);
    this.moveBullets(dt, game);
    this.moveBlasts(dt, game);
  }

  fire(game) {
    const { player, effects } = game;
    this.cooldown = this.spec.cooldown;
    if (this.ammo <= 0) {
      game.sound.play('empty');
      game.hud.popup('NO AMMO', 'close', game.renderer.W / 2, game.renderer.H * 0.62);
      return;
    }
    this.ammo--;
    this.stats.shots++;
    this.flash = 0.07;
    const b = this.pool.pop() || {};
    Object.assign(b, { x: player.x, z: 1.2, travelled: 0 });
    this.bullets.push(b);
    effects.emit('spark', 4, { x: player.x, y: 0.9, z: 1.4, vz: player.speed + 8, spread: 1.2 });
    effects.emit('smoke', 1, { x: player.x, y: 0.9, z: 1.5, vz: player.speed * 0.9, spread: 0.3 });
    effects.shake = Math.max(effects.shake, 2);
    game.sound.play('shot');
  }

  moveBullets(dt, game) {
    const targets = game.targets();
    let alive = 0;
    for (const b of this.bullets) {
      const step = this.spec.speed * dt;
      const from = b.z;
      b.z += step;
      b.travelled += step;
      const hit = b.travelled < this.spec.range ? this.firstHit(targets, b, from) : null;
      if (hit) {
        this.stats.hits++;
        game.onBulletHit(hit, b);
        this.pool.push(b);
      } else if (b.travelled < this.spec.range) {
        this.bullets[alive++] = b;
      } else {
        this.pool.push(b);
      }
    }
    this.bullets.length = alive;
  }

  /** The nearest target the bullet crossed this frame, or null. */
  firstHit(targets, b, from) {
    let best = null;
    for (const t of targets) {
      if (t.dead) continue;
      const back = t.z - t.len / 2, front = t.z + t.len / 2;
      if (b.z < back || from > front) continue;
      if (Math.abs(t.x - b.x) > t.w / 2 + 0.1) continue;
      if (!best || t.z < best.z) best = t;
    }
    return best;
  }

  /* --- Explosions -------------------------------------------------------- */

  /** A destroyed vehicle: fireball, smoke, debris, and a shock wave. */
  explode(target, game) {
    const { effects, player } = game;
    const vz = (target.speed || 0) * (target.dir || 1);
    const at = { x: target.x, z: target.z, vz };
    effects.emit('fire', 26, { ...at, y: 0.8, vy: 2, spread: 3.2 });
    effects.emit('smoke', 16, { ...at, y: 1.2, vy: 1.5, spread: 3 });
    effects.emit('spark', 36, { ...at, y: 0.9, vy: 4, spread: 7 });
    effects.emit('debris', 16, { ...at, y: 0.9, vy: 5, spread: 6 });
    this.blasts.push({ x: target.x, z: target.z, vz, age: 0, size: Math.max(target.len, 4.5) });
    game.sound.play('boom');
    effects.shake = Math.max(effects.shake, Math.max(0, 16 - Math.abs(target.z) * 0.5));

    const close = Math.hypot(target.x - player.x, target.z) < BLAST.radius;
    if (close && game.state === 'playing') {
      game.hud.warn('SHOCK WAVE', `Bike condition ${Math.max(0, Math.round(player.condition - BLAST.cost))}%`);
      if (player.damage(BLAST)) game.die(target, 'Caught in an explosion');
    }
  }

  moveBlasts(dt, game) {
    let alive = 0;
    for (const blast of this.blasts) {
      blast.age += dt;
      blast.z += (blast.vz - game.player.speed) * dt;
      if (blast.age < 0.7) this.blasts[alive++] = blast;
    }
    this.blasts.length = alive;
  }

  /* --- Drawing ----------------------------------------------------------- */

  addSprites(renderer, sprites, game) {
    for (const b of this.bullets) {
      const d = CONFIG.camBack + b.z;
      sprites.push({ d, draw: () => this.drawBullet(renderer, b, d) });
    }
    for (const blast of this.blasts) {
      const d = CONFIG.camBack + blast.z;
      if (d > 2) sprites.push({ d, draw: () => this.drawBlast(renderer, blast, d) });
    }
    if (this.flash > 0) {
      sprites.push({ d: 1.5, draw: () => {
        const [x, y, s] = renderer.project(game.player.x, 0.95, CONFIG.camBack - 0.6);
        renderer.glow(x, y, 0.5 * s * (0.8 + this.flash * 6), '255,220,120');
        renderer.glow(x, y, 0.2 * s, '255,255,235');
      } });
    }
  }

  drawBullet(renderer, b, d) {
    const ctx = renderer.ctx;
    const head = renderer.project(b.x, 0.75, d);
    const tail = renderer.project(b.x, 0.75, Math.max(1.8, d - 5));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#ffd37a';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, head[2] * 0.09);
    ctx.beginPath();
    ctx.moveTo(head[0], head[1]);
    ctx.lineTo(tail[0], tail[1]);
    ctx.stroke();
    ctx.restore();
    renderer.glow(head[0], head[1], Math.max(4, head[2] * 0.35), '255,200,90');
  }

  drawBlast(renderer, blast, d) {
    const t = blast.age / 0.7;
    const [x, y, s] = renderer.project(blast.x, 1.0, d);
    const prev = renderer.ctx.globalAlpha;
    renderer.ctx.globalAlpha = prev * (1 - t * t);
    renderer.glow(x, y, blast.size * s * (0.6 + t * 1.6), '255,150,40');
    renderer.glow(x, y, blast.size * s * (0.3 + t * 0.7), '255,240,190');
    renderer.ctx.globalAlpha = prev;
  }
}
