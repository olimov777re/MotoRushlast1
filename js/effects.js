/* ==========================================================================
   Effects: world-space particles, rain, speed streaks, and the chase camera.
   Particle positions use road coordinates relative to the camera anchor, so
   sparks and smoke stay on the road while the camera moves on.
   ========================================================================== */
'use strict';

const PARTICLES = {
  spark:   { gravity: 13,   drag: 0.6, life: [0.25, 0.8], size: [0.02, 0.045], grow: 0,   bounce: 0.45 },
  smoke:   { gravity: -0.7, drag: 1.8, life: [0.7, 1.6],  size: [0.18, 0.35],  grow: 0.9, rgb: '165,170,180', alpha: 0.5 },
  dust:    { gravity: -0.2, drag: 2.4, life: [0.5, 1.2],  size: [0.14, 0.3],   grow: 1.1, rgb: '170,145,110', alpha: 0.55 },
  exhaust: { gravity: -0.4, drag: 3,   life: [0.2, 0.45], size: [0.04, 0.08],  grow: 0.5, rgb: '190,195,205', alpha: 0.3 },
  fire:    { gravity: -3,   drag: 2,   life: [0.3, 0.8],  size: [0.3, 0.5],    grow: 1.0, rgb: '255,140,30', alpha: 0.85 },
  debris:  { gravity: 13,   drag: 0.4, life: [0.7, 1.6],  size: [0.04, 0.1],   grow: 0,   bounce: 0.35 },
};

class Effects {
  constructor() {
    this.particles = [];
    this.max = 320;
    this.shake = 0;
    this.sprites = new Map();
    this.drops = Array.from({ length: 260 }, () => ({ x: Math.random(), y: Math.random(), v: rand(0.9, 1.6) }));
    this.streaks = Array.from({ length: 54 }, () => ({ a: rand(0, Math.PI * 2), r: Math.random(), v: rand(0.8, 1.7), w: rand(1, 2.6) }));
  }

  /**
   * Emit `count` particles at road position (x, y, z), moving at (vx, vy, vz)
   * plus a random `spread` in every direction.
   */
  emit(type, count, { x, y = 0.05, z = 0, vx = 0, vy = 0, vz = 0, spread = 1 }) {
    const spec = PARTICLES[type];
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.max) this.particles.shift();
      const life = rand(...spec.life);
      this.particles.push({
        type, spec, x, y, z, life, age: 0, size: rand(...spec.size),
        vx: vx + rand(-spread, spread), vy: vy + rand(0, spread), vz: vz + rand(-spread, spread),
      });
    }
  }

  update(dt, camSpeed) {
    this.shake = Math.max(0, this.shake - dt * 30);
    let alive = 0;
    for (const p of this.particles) {
      p.age += dt;
      if (p.age >= p.life) continue;
      const keep = Math.max(0, 1 - p.spec.drag * dt);
      p.vx *= keep;
      p.vz *= keep;
      p.vy = p.vy * keep - p.spec.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += (p.vz - camSpeed) * dt;
      if (p.y < 0.02 && p.spec.bounce) { p.y = 0.02; p.vy = -p.vy * p.spec.bounce; }
      if (p.z > -CONFIG.camBack + 1.7) this.particles[alive++] = p;
    }
    this.particles.length = alive;
  }

  /** Soft round puff, cached per colour. */
  puff(rgb) {
    let sprite = this.sprites.get(rgb);
    if (!sprite) {
      sprite = document.createElement('canvas');
      sprite.width = sprite.height = 64;
      const g = sprite.getContext('2d');
      const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
      grad.addColorStop(0, `rgba(${rgb},0.95)`);
      grad.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      this.sprites.set(rgb, sprite);
    }
    return sprite;
  }

  draw(renderer) {
    const ctx = renderer.ctx;
    for (const p of this.particles) {
      const d = CONFIG.camBack + p.z;
      const [sx, sy, s] = renderer.project(p.x, p.y, d);
      const t = p.age / p.life;
      if (p.type === 'spark') {
        const tail = renderer.project(p.x - p.vx * 0.035, p.y - p.vy * 0.035, Math.max(1.6, d - (p.vz - renderer.camSpeed) * 0.035));
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 1 - t * t;
        ctx.strokeStyle = t < 0.35 ? '#fff3c4' : '#ff9a2e';
        ctx.lineWidth = Math.max(1, p.size * s);
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(tail[0], tail[1]);
        ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
      } else if (p.type === 'debris') {
        ctx.globalAlpha = 1 - t * t;
        ctx.fillStyle = '#c9d1d9';
        ctx.fillRect(sx, sy, p.size * s, p.size * s * (0.4 + Math.abs(Math.sin(p.age * 14))));
      } else {
        const radius = Math.min(110, (p.size + p.spec.grow * p.age) * s);   // cap overdraw
        ctx.globalAlpha = p.spec.alpha * (1 - t) * Math.min(1, p.age * 12);
        ctx.drawImage(this.puff(p.spec.rgb), sx - radius, sy - radius, radius * 2, radius * 2);
      }
    }
    ctx.globalAlpha = 1;
  }

  drawRain(ctx, W, H, dt, kmh, count) {
    ctx.strokeStyle = 'rgba(200,225,255,0.4)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const d = this.drops[i];
      d.y += d.v * dt * (1 + kmh / 250);
      const slant = (d.x - 0.5) * kmh / 300;      // rain streams outward at speed
      d.x += slant * dt;
      if (d.y > 1 || d.x < 0 || d.x > 1) { d.y = 0; d.x = Math.random(); }
      ctx.moveTo(d.x * W, d.y * H);
      ctx.lineTo((d.x + slant * 0.06) * W, (d.y + 0.035) * H);
    }
    ctx.stroke();
  }

  /** Snow: slow white flakes that swirl a little and rush past at speed. */
  drawSnow(ctx, W, H, dt, kmh, count) {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < count * 0.6; i++) {
      const d = this.drops[i];
      d.y += (0.07 + d.v * 0.05) * dt * (1 + kmh / 200);
      d.x += Math.sin(d.y * 14 + i) * 0.02 * dt;
      if (d.y > 1) { d.y = 0; d.x = Math.random(); }
      ctx.beginPath();
      ctx.arc(d.x * W, d.y * H, 1.2 + (i % 3), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Dust storm: tan streaks blown across the screen. */
  drawDust(ctx, W, H, dt, kmh, count) {
    ctx.strokeStyle = 'rgba(214,170,110,0.35)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < count * 0.7; i++) {
      const d = this.drops[i];
      d.x -= (0.3 + d.v * 0.2) * dt * (1 + kmh / 300);
      if (d.x < -0.1) { d.x = 1.05; d.y = Math.random(); }
      ctx.moveTo(d.x * W, d.y * H);
      ctx.lineTo((d.x + 0.06) * W, d.y * H + 2);
    }
    ctx.stroke();
  }

  /** Streaks fly outward from the vanishing point and stretch with speed. */
  drawSpeedLines(ctx, W, H, cx, cy, strength, dt) {
    const reach = Math.hypot(W, H) / 2;
    ctx.strokeStyle = '#bdf1ff';
    for (const s of this.streaks) {
      s.r += dt * s.v * (0.6 + s.r * 2);
      if (s.r > 1) { s.r = rand(0, 0.12); s.a = rand(0, Math.PI * 2); }
      const r0 = reach * (0.35 + s.r * 0.8), r1 = r0 + reach * (0.04 + s.r * 0.22) * strength;
      const cos = Math.cos(s.a), sin = Math.sin(s.a);
      ctx.globalAlpha = clamp(s.r * 1.6, 0, 0.65) * strength;
      ctx.lineWidth = s.w;
      ctx.beginPath();
      ctx.moveTo(cx + cos * r0, cy + sin * r0);
      ctx.lineTo(cx + cos * r1, cy + sin * r1);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

/** Chase camera that eases toward its target instead of snapping to it. */
class Camera {
  constructor(x) {
    this.x = x * 0.78;
    this.height = CONFIG.camHeight;
    this.zoom = 1;
    this.roll = 0;
  }

  ease(target, dt) {
    for (const [key, [value, rate]] of Object.entries(target)) {
      this[key] += (value - this[key]) * (1 - Math.exp(-rate * dt));
    }
  }

  /** Normal riding: lag behind steering, widen with speed, dip on braking. */
  follow(player, dt) {
    const pace = player.kmh / CONFIG.speed.nitro;
    this.ease({
      x: [player.x * 0.78, 9],
      zoom: [1.04 - pace * 0.1 - (player.nitroActive ? 0.07 : 0), 3],
      height: [CONFIG.camHeight - (player.braking ? 0.18 : 0) - pace * 0.12, 4],
      roll: [-player.lean * 0.055, 6],
    }, dt);
  }
}
