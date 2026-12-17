/* ==========================================================================
   MOTO RUSH – a pseudo-3D highway racer in vanilla JavaScript.

   Contents
     1. Configuration      (tune the game here)
     2. Utilities & storage
     3. SoundManager       (synthesized audio + optional files)
     4. Input
     5. Environment        (weather + scenery themes)
     6. Player
     7. Vehicle & Traffic  (spawning, driving, lane changes)
     8. Renderer           (projection and all canvas drawing)
     9. HUD
    10. Game               (state machine, rules, menus, main loop)

   Other modules (js/): api.js (online scores), effects.js (particles, camera),
   crash.js (collisions, wipe-out), city.js (lights, pedestrians), police.js,
   net.js and multiplayer.js (rooms of up to five riders).

   World units are metres. A vehicle's `z` is its distance ahead of the bike
   and `x` is its offset from the road centre.
   ========================================================================== */
'use strict';

/* ========================= 1. CONFIGURATION ============================== */

const CONFIG = {
  laneWidth: 3.5,
  lanes: [-5.25, -1.75, 1.75, 5.25],
  roadHalf: 7.4,
  camBack: 6.5,          // camera distance behind the bike
  camHeight: 2.7,
  bike: { width: 0.75, length: 2.0 },
  dividers: [],                // x of every line between two lanes (set per road)

  speed: { min: 30, start: 60, max: 220, nitro: 300 },  // km/h
  accel: 42, brake: 120, coast: 7, nitroAccel: 110,     // km/h per second
  steer: 8.5,                                           // lateral m/s

  // One life. Side and rear hits wear the bike down; a head-on hit ends the run.
  damage: {
    side:       { cost: 25, keepSpeed: 0.72, limit: 150, seconds: 2.5, wobble: 1.0 },
    rear:       { cost: 12, keepSpeed: 0.82, limit: 175, seconds: 1.5, wobble: 0.65 },
    pedestrian: { cost: 5,  keepSpeed: 0.7,  limit: 170, seconds: 1.5, wobble: 0.5 },
  },
  nitroOvertakes: 15,
  nitroDuration: 5,

  score: { overtake: 10, close: 50, perfect: 100 },
  nearMiss: { close: 0.9, perfect: 0.35 },              // side gap in metres

  rampDistance: 6000,      // metres until dynamic difficulty peaks

  difficulty: {
    easy:   { label: 'Easy',   interval: 1.05, maxCars: 11, speed: 0.88, lanes: 0.4 },
    medium: { label: 'Medium', interval: 0.80, maxCars: 15, speed: 1.00, lanes: 0.8 },
    hard:   { label: 'Hard',   interval: 0.60, maxCars: 19, speed: 1.15, lanes: 1.2 },
  },

  // `directions` lists the travel direction of each lane: 1 = with you, -1 = oncoming.
  roads: {
    oneway:   { label: 'One Way',          directions: [1, 1, 1, 1] },
    opposite: { label: 'Opposite Traffic', directions: [-1, -1, -1, -1] },
    twoway:   { label: 'Two Way',          directions: [-1, -1, 1, 1] },
    // Themed roads. `directions` 0 = no lane there (a narrower road, `half` = half-width in m).
    // scenery: fixed look; rails / lights / signs / sidewalks: roadside furniture;
    // curve, hills: how winding and how hilly (1 = normal);
    // tunnel: [period, from, to] in metres, where the road runs underground.
    fourlane: { label: 'Four Lane Highway', directions: [1, 1, 1, 1], scenery: 'highway', rails: true, lights: true, signs: true, curve: 0.7, hills: 0.5 },
    city:     { label: 'City Streets',      directions: [-1, -1, 1, 1], scenery: 'city', sidewalks: true, lights: true, signs: true, curve: 0.3, hills: 0.3 },
    mountain: { label: 'Mountain Road',     directions: [0, -1, 1, 0], half: 3.9, scenery: 'forest', rails: true, signs: true, curve: 2.6, hills: 2.2 },
    desert:   { label: 'Desert Highway',    directions: [-1, -1, 1, 1], scenery: 'desert', signs: true, curve: 0.5, hills: 1.0 },
    forest:   { label: 'Forest Road',       directions: [0, -1, 1, 0], half: 3.9, scenery: 'forest', signs: true, curve: 1.6, hills: 1.0 },
    bridge:   { label: 'Bridge',            directions: [-1, -1, 1, 1], scenery: 'bridge', rails: true, lights: true, curve: 0.2, hills: 0.2 },
    tunnel:   { label: 'Tunnel',            directions: [1, 1, -1, -1], scenery: 'highway', rails: true, lights: true, tunnel: [2400, 250, 2050], curve: 0.6, hills: 0.4 },
  },

  quality: {
    low:    { dpr: 0.75, draw: 240, props: 2, rain: 90,  blur: false, bloom: 0 },
    medium: { dpr: 1.0,  draw: 320, props: 1, rain: 180, blur: true, bloom: 1 },
    high:   { dpr: 2.0,  draw: 380, props: 1, rain: 260, blur: true, bloom: 1.25 },
  },
};

/* Add file paths here to replace the built-in synthesized sounds,
   e.g. engine: 'assets/sounds/engine.mp3'                                   */
const SOUND_FILES = {
  engine: null, nitro: null, crash: null, horn: null, click: null, music: null,
  damage: null, siren: null,
};

/* Vehicle catalogue: size in metres, cruise speed range in km/h. */
const VEHICLE_TYPES = {
  sedan:  { w: 1.85, len: 4.5,  speed: [75, 125], weight: 30, colors: ['#d7263d', '#2e86de', '#e8e8ee', '#2b2d42', '#27ae60', '#8e44ad'] },
  suv:    { w: 2.05, len: 4.8,  speed: [70, 115], weight: 22, colors: ['#34495e', '#c0392b', '#ecf0f1', '#16a085', '#7f8c8d', '#1f4e8c'] },
  taxi:   { w: 1.85, len: 4.5,  speed: [70, 110], weight: 16, colors: ['#ffc400'] },
  bus:    { w: 2.55, len: 11.0, speed: [55, 85],  weight: 9,  colors: ['#e67e22', '#2980b9', '#c0392b', '#2ecc71'] },
  truck:  { w: 2.5,  len: 10.0, speed: [50, 80],  weight: 13, colors: ['#bdc3c7', '#d35400', '#3d5a80', '#6a994e'] },
  police: { w: 1.9,  len: 4.7,  speed: [100, 140], weight: 6, colors: ['#1c2433'] },
};

/* ====================== 2. UTILITIES & STORAGE =========================== */

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const approach = (v, target, step) => (v < target ? Math.min(v + step, target) : Math.max(v - step, target));
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const formatTime = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const formatDistance = (m) => `${(m / 1000).toFixed(2)} km`;

/** Multiply a #rrggbb colour by a brightness factor (results are cached). */
const shadeCache = new Map();
function shade(hex, k) {
  const key = hex + k.toFixed(2);
  let out = shadeCache.get(key);
  if (!out) {
    const n = parseInt(hex.slice(1), 16);
    const ch = (shift) => Math.min(255, Math.round(((n >> shift) & 255) * k));
    out = `rgb(${ch(16)},${ch(8)},${ch(0)})`;
    shadeCache.set(key, out);
  }
  return out;
}

/** Re-run a CSS animation class that may already be applied. */
function restartAnimation(element, name) {
  element.classList.remove(name);
  void element.offsetWidth;               // forces the browser to notice
  element.classList.add(name);
}

/** Small DOM helper; text is never parsed as HTML. */
function createElement(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

/** localStorage wrapper that never throws (private mode, blocked storage…). */
const Store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(`motorush.${key}`)) ?? fallback; }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`motorush.${key}`, JSON.stringify(value)); return true; }
    catch { return false; }
  },
};

const Leaderboard = {
  all() {
    const list = Store.get('scores', []);
    return Array.isArray(list) ? list : [];
  },
  add(entry) {
    const list = [...this.all(), entry].sort((a, b) => b.score - a.score).slice(0, 10);
    const stored = Store.set('scores', list);
    return { list, stored, rank: list.indexOf(entry) };
  },
};

/* ========================== 3. SOUND MANAGER ============================= */

class SoundManager {
  constructor(settings) {
    this.settings = settings;   // shared object: sound, music, sfx
    this.ctx = null;
    this.files = {};
    this.musicStep = 0;
    this.nextNote = 0;
    this.playing = false;       // true while the engine and music should run
  }

  /** Audio may only start after a user gesture, so call this from a click. */
  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.gainNode(1, this.ctx.destination);
      this.musicBus = this.gainNode(0, this.master);
      this.sfxBus = this.gainNode(0, this.master);
      this.noise = this.makeNoise();
      this.buildEngine();
      this.buildSiren();
      for (const [name, src] of Object.entries(SOUND_FILES)) {
        if (!src) continue;
        const audio = new Audio(src);
        audio.loop = ['engine', 'music', 'siren'].includes(name);
        this.files[name] = audio;
      }
      this.applyVolumes();
      setInterval(() => this.scheduleMusic(), 100);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  gainNode(value, destination) {
    const g = this.ctx.createGain();
    g.gain.value = value;
    g.connect(destination);
    return g;
  }

  makeNoise() {
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  applyVolumes() {
    const on = this.settings.sound ? 1 : 0;
    if (this.ctx) {
      this.master.gain.value = on;
      this.musicBus.gain.value = this.settings.music / 100 * 0.35;
      this.sfxBus.gain.value = this.settings.sfx / 100;
    }
    for (const [name, audio] of Object.entries(this.files)) {
      const volume = name === 'music' ? this.settings.music : this.settings.sfx;
      audio.volume = on * volume / 100;
    }
  }

  /* --- Continuous engine: two detuned oscillators through a low-pass --- */
  buildEngine() {
    this.engineGain = this.gainNode(0, this.sfxBus);
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.connect(this.engineGain);
    this.engineOsc = [this.engineWave ?? 'sawtooth', 'square'].map((type) => {
      const osc = this.ctx.createOscillator();
      osc.type = type;
      osc.connect(this.engineFilter);
      osc.start();
      return osc;
    });
  }

  /** Each vehicle has its own engine voice: pitch multiplier and wave shape. */
  setVehicle([pitch, wave]) {
    this.enginePitch = pitch;
    if (this.engineOsc) this.engineOsc[0].type = wave;
    this.engineWave = wave;
  }

  updateEngine(kmh, nitro) {
    const file = this.files.engine;
    if (file) { file.playbackRate = 0.6 + kmh / 220; return; }
    if (!this.ctx) return;
    const gear = (kmh % 55) / 55;                       // fake gear shifts
    const pitch = (42 + gear * 55 + kmh * 0.28 + (nitro ? 45 : 0)) * (this.enginePitch ?? 1);
    const t = this.ctx.currentTime;
    this.engineOsc[0].frequency.setTargetAtTime(pitch, t, 0.05);
    this.engineOsc[1].frequency.setTargetAtTime(pitch * 0.502, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(280 + kmh * 3 + (nitro ? 1400 : 0), t, 0.08);
    this.engineGain.gain.setTargetAtTime(this.playing ? (nitro ? 0.2 : 0.09) : 0, t, 0.08);
  }

  /* --- Police siren: one oscillator swept up and down --- */
  buildSiren() {
    this.sirenGain = this.gainNode(0, this.sfxBus);
    this.sirenOsc = this.ctx.createOscillator();
    this.sirenOsc.type = 'triangle';
    this.sirenOsc.connect(this.sirenGain);
    this.sirenOsc.start();
  }

  /** `closeness` 0..1 sets the volume; 0 silences the siren. */
  updateSiren(closeness) {
    const file = this.files.siren;
    if (file) {
      if (!closeness) file.pause();
      else {
        file.volume = this.settings.sound ? closeness * this.settings.sfx / 100 : 0;
        if (file.paused) file.play().catch(() => {});
      }
      return;
    }
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.sirenOsc.frequency.setTargetAtTime(Math.floor(t * 1.6) % 2 ? 960 : 640, t, 0.12);
    this.sirenGain.gain.setTargetAtTime(closeness * 0.22, t, 0.08);
  }

  /** Start or stop the looping sounds (engine + music). */
  setPlaying(playing) {
    this.playing = playing;
    for (const name of ['engine', 'music']) {
      const audio = this.files[name];
      if (!audio) continue;
      if (playing) audio.play().catch(() => {}); else audio.pause();
    }
    if (!playing) {
      this.updateSiren(0);
      this.engineGain?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  /* --- One-shot building blocks --- */
  tone(freq, duration, { type = 'square', volume = 0.2, to, when = 0, bus = this.sfxBus } = {}) {
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const g = this.gainNode(0, bus);
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + duration);
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(g);
    osc.start(t);
    osc.stop(t + duration);
  }

  hiss(duration, { volume = 0.4, from = 1000, to = 200 } = {}) {
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const g = this.gainNode(0, this.sfxBus);
    src.buffer = this.noise;
    src.loop = true;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + duration);
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(filter).connect(g);
    src.start(t);
    src.stop(t + duration);
  }

  play(name) {
    if (!this.ctx || !this.settings.sound) return;
    if (this.files[name]) {
      this.files[name].currentTime = 0;
      this.files[name].play().catch(() => {});
      return;
    }
    const synth = {
      click: () => this.tone(660, 0.08, { to: 990, volume: 0.15 }),
      score: () => this.tone(880, 0.1, { type: 'triangle', to: 1320 }),
      bonus: () => [880, 1175, 1568].forEach((f, i) => this.tone(f, 0.14, { type: 'triangle', when: i * 0.06 })),
      ready: () => [523, 784, 1047].forEach((f, i) => this.tone(f, 0.22, { when: i * 0.1, volume: 0.12 })),
      horn:  () => { this.tone(392, 0.45, { volume: 0.1 }); this.tone(494, 0.45, { volume: 0.1 }); },
      crash: () => { this.hiss(0.9, { volume: 0.9, from: 3000, to: 80 }); this.tone(140, 0.6, { type: 'sine', to: 30, volume: 0.8 }); },
      damage: () => { this.hiss(0.3, { volume: 0.5, from: 2500, to: 300 }); this.tone(220, 0.25, { type: 'sawtooth', to: 70, volume: 0.35 }); },
      alert: () => [0, 0.18, 0.36].forEach((when) => this.tone(740, 0.12, { when, to: 520, volume: 0.2 })),
      shot:   () => { this.hiss(0.12, { volume: 0.55, from: 5000, to: 600 }); this.tone(520, 0.1, { to: 90, volume: 0.3 }); },
      hit:    () => { this.tone(1800, 0.05, { to: 900, volume: 0.18 }); this.hiss(0.06, { volume: 0.25, from: 6000, to: 2000 }); },
      boom:   () => { this.hiss(1.2, { volume: 1, from: 2500, to: 50 }); this.tone(90, 0.9, { type: 'sine', to: 25, volume: 0.9 }); },
      reload: () => { this.tone(1200, 0.05, { type: 'triangle', volume: 0.12 }); this.tone(1700, 0.06, { type: 'triangle', volume: 0.12, when: 0.07 }); },
      empty:  () => this.tone(300, 0.05, { volume: 0.12 }),
      rotor:  () => this.tone(70, 0.08, { type: 'triangle', to: 45, volume: 0.22 }),
      nitro: () => { this.hiss(1.6, { volume: 0.5, from: 400, to: 5000 }); this.tone(120, 1.2, { type: 'sawtooth', to: 520 }); },
    }[name];
    if (synth) synth();
  }

  /** Small synthwave loop, scheduled slightly ahead of the audio clock. */
  scheduleMusic() {
    if (!this.playing || this.files.music || this.ctx.state !== 'running') return;
    const roots = [55, 43.65, 65.41, 49];       // A, F, C, G
    const arp = [4, 6, 8, 12, 8, 6, 4, 6];
    if (this.nextNote < this.ctx.currentTime) this.nextNote = this.ctx.currentTime + 0.05;
    while (this.nextNote < this.ctx.currentTime + 0.25) {
      const step = this.musicStep++;
      const root = roots[Math.floor(step / 16) % roots.length];
      const when = this.nextNote - this.ctx.currentTime;
      const bus = this.musicBus;
      if (step % 2 === 0) this.tone(root * 2, 0.2, { type: 'sawtooth', volume: 0.22, when, bus });
      if (step % 4 === 0) this.tone(130, 0.14, { type: 'sine', to: 40, volume: 0.8, when, bus });
      this.tone(root * arp[step % 8], 0.12, { type: 'triangle', volume: 0.16, when, bus });
      this.nextNote += 0.13;
    }
  }
}

/* ============================== 4. INPUT ================================= */

class Input {
  constructor(onPause) {
    this.keys = new Set();
    const alias = { ArrowUp: 'KeyW', ArrowDown: 'KeyS', ArrowLeft: 'KeyA', ArrowRight: 'KeyD' };
    const typing = (e) => e.target.matches('input[type="text"], input[type="range"], select');

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' || (e.code === 'KeyP' && !typing(e))) {
        if (!e.repeat) onPause();
        e.preventDefault();
        return;
      }
      if (typing(e)) return;
      if (e.code === 'Space') e.preventDefault();      // fire, not scroll
      this.keys.add(alias[e.code] || e.code);
      if (e.code.startsWith('Arrow')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(alias[e.code] || e.code));
    window.addEventListener('blur', () => this.keys.clear());

    // On-screen buttons feed the same key set.
    for (const button of document.querySelectorAll('[data-key]')) {
      const key = button.dataset.key;
      button.addEventListener('pointerdown', (e) => { e.preventDefault(); this.keys.add(key); });
      for (const type of ['pointerup', 'pointerleave', 'pointercancel']) {
        button.addEventListener(type, () => this.keys.delete(key));
      }
    }
  }

  down(code) { return this.keys.has(code); }
}

/* =========================== 5. ENVIRONMENT ============================== */

const WEATHER = {
  sunny: { label: 'Sunny', sky: ['#2f7fd6', '#a9dcff'], light: 1.0,  haze: '#bfe3ff', fogStart: 220, fogRange: 260 },
  night: { label: 'Night', sky: ['#03040d', '#1b2150'], light: 0.45, haze: '#141938', fogStart: 180, fogRange: 260 },
  rain:  { label: 'Rain',  sky: ['#2c3644', '#6f7e8e'], light: 0.68, haze: '#66737f', fogStart: 110, fogRange: 260 },
  fog:   { label: 'Fog',   sky: ['#8f99a6', '#c3cad2'], light: 0.85, haze: '#bcc3cc', fogStart: 45,  fogRange: 220 },
  sunset: { label: 'Sunset', sky: ['#4b2a7a', '#ff9a52'], light: 0.82, haze: '#ffb27a', fogStart: 230, fogRange: 260 },
  snow:  { label: 'Snow',  sky: ['#9fb0c4', '#dfe8f2'], light: 0.95, haze: '#e4ecf4', fogStart: 120, fogRange: 240 },
  dust:  { label: 'Dust storm', sky: ['#a8794a', '#e8c58f'], light: 0.86, haze: '#d9b27c', fogStart: 90, fogRange: 200 },
};

const SCENERY = {
  highway: { label: 'Highway', ground: '#3f7d3a', spacing: 22, skyline: 'hills' },
  city:    { label: 'City',    ground: '#3b4252', spacing: 17, skyline: 'towers' },
  forest:  { label: 'Forest',  ground: '#24562c', spacing: 9,  skyline: 'hills' },
  desert:  { label: 'Desert',  ground: '#d4a35c', spacing: 24, skyline: 'mesas' },
  bridge:  { label: 'Bridge',  ground: '#1d5d86', spacing: 12, skyline: 'islands' },
};

class Environment {
  constructor(weather = pick(Object.keys(WEATHER)), scenery = pick(Object.keys(SCENERY))) {
    if (!SCENERY[scenery]) scenery = pick(Object.keys(SCENERY));   // 'random'
    this.weatherKey = weather;
    this.sceneryKey = scenery;
    this.weather = WEATHER[weather];
    this.scenery = SCENERY[scenery];
  }
  get light() { return this.weather.light; }
  /** Ground colour: snow covers whatever the scenery is. */
  get ground() { return this.weatherKey === 'snow' ? '#dfe7ef' : this.scenery.ground; }
  get dark() { return this.weatherKey === 'night' || this.weatherKey === 'rain'; }
  get label() { return `${this.weather.label} · ${this.scenery.label}`; }

  /** Opacity of an object at camera depth `d` (distance fog). */
  visibility(d) {
    return clamp(1 - (d - this.weather.fogStart) / this.weather.fogRange, 0.08, 1);
  }
}

/* ============================== 6. PLAYER ================================ */

class Player {
  /** `spec` comes from CATALOG.specOf(vehicle, upgrades). */
  constructor(spec = CATALOG.specOf(CATALOG.vehicle('street125'))) {
    this.spec = spec;
    this.x = CONFIG.lanes[2];
    this.vx = 0;
    this.kmh = CONFIG.speed.start;
    this.condition = 100;       // bike health, percent
    this.nitroTimer = 0;
    this.nitroCharge = 0;       // overtakes collected, 0..nitroOvertakes
    this.braking = false;
    // Animation state
    this.lean = 0;
    this.leanV = 0;
    this.steer = 0;             // smoothed handlebar input, -1..1
    this.susp = 0;              // suspension travel in metres
    this.suspV = 0;
    this.wobble = 0;            // shake after a hit, decays to 0
    this.limit = Infinity;      // temporary top speed after damage
    this.limitTimer = 0;
  }

  get speed() { return this.kmh / 3.6; }           // m/s
  get nitroActive() { return this.nitroTimer > 0; }
  get nitroReady() { return this.nitroCharge >= CONFIG.nitroOvertakes; }
  get nitroPercent() {
    return this.nitroActive
      ? this.nitroTimer / this.spec.nitroSeconds
      : this.nitroCharge / CONFIG.nitroOvertakes;
  }

  startNitro() {
    if (!this.nitroReady || this.nitroActive) return false;
    this.nitroTimer = this.spec.nitroSeconds;
    this.nitroCharge = 0;
    return true;
  }

  /** Apply one of the CONFIG.damage entries. Returns true if the bike is destroyed. */
  damage({ cost, keepSpeed, limit, seconds, wobble }) {
    this.condition = Math.max(0, this.condition - cost * this.spec.damageTaken / 0.9);   // armor softens it
    this.kmh *= keepSpeed;
    this.limit = limit;
    this.limitTimer = seconds;
    this.nitroTimer = 0;
    this.wobble = wobble;
    this.suspV -= 0.9;
    return this.condition === 0;
  }

  update(dt, input) {
    const speed = { ...CONFIG.speed, max: this.spec.top, nitro: this.spec.nitroTop };
    const before = this.kmh;
    this.nitroTimer = Math.max(0, this.nitroTimer - dt);
    this.limitTimer = Math.max(0, this.limitTimer - dt);
    this.wobble = Math.max(0, this.wobble - dt * 0.75);
    const top = this.limitTimer > 0 ? this.limit : speed.max;

    // Throttle, brake and nitro. Braking can stop the bike (for red lights);
    // coasting never drops below the rolling minimum.
    this.braking = input.down('KeyS');
    if (this.braking) {
      this.kmh -= CONFIG.brake * this.spec.brake * dt;
    } else if (this.nitroActive) {
      this.kmh = approach(this.kmh, speed.nitro, CONFIG.nitroAccel * dt);
    } else if (this.kmh > top) {
      this.kmh = approach(this.kmh, top, 45 * dt);
    } else if (input.down('KeyW')) {
      this.kmh = Math.min(top, this.kmh + CONFIG.accel * this.spec.accel * (1 - 0.65 * this.kmh / speed.max) * dt);
    } else if (this.kmh > speed.min) {
      this.kmh = Math.max(speed.min, this.kmh - CONFIG.coast * dt);
    }
    this.kmh = clamp(this.kmh, 0, speed.nitro);

    // Steering with inertia; a stationary bike cannot slide sideways.
    const steer = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0);
    this.steer += (steer - this.steer) * (1 - Math.exp(-12 * dt));
    const grip = this.kmh < 40 ? this.kmh / 73 : clamp(0.55 + this.kmh / 200, 0.55, 1.1);
    this.vx += (this.steer * CONFIG.steer * this.spec.steer * grip - this.vx) * (1 - Math.exp(-11 * dt));
    const limit = CONFIG.roadHalf - 0.7;
    this.x = clamp(this.x + this.vx * dt, -limit, limit);
    if (Math.abs(this.x) >= limit) this.vx = 0;
    // Nobody can ride along a lane line: without steering the bike slides off it.
    if (Math.abs(steer) < 0.3) {
      for (const line of CONFIG.dividers) {
        const off = this.x - line;
        if (Math.abs(off) < 0.5) {
          const way = Math.abs(off) > 0.04 ? Math.sign(off) : (Math.sign(this.vx) || 1);
          this.x = clamp(this.x + way * 2.6 * dt * (1.15 - Math.abs(off)), -limit, limit);
        }
      }
    }

    // Lean is a spring, so the bike tips in and settles with a little overshoot.
    const leanTarget = this.vx / (CONFIG.steer * this.spec.steer) * 0.4;
    this.leanV += ((leanTarget - this.lean) * 120 - this.leanV * 15) * dt;
    this.lean += this.leanV * dt;

    // Suspension: dives under braking, squats under power, ripples with the road.
    const accel = dt > 0 ? (this.kmh - before) / dt : 0;
    const bumps = (Math.random() - 0.5) * this.kmh * 0.004 / this.spec.steady;
    this.suspV += (-this.susp * 190 - this.suspV * 13 + accel * 0.006 + bumps) * dt;
    this.susp = clamp(this.susp + this.suspV * dt, -0.09, 0.09);
  }
}

/* ========================= 7. VEHICLES & TRAFFIC ========================= */

class Vehicle {
  constructor(typeKey, lane, dir, z, speedScale) {
    const type = VEHICLE_TYPES[typeKey];
    const range = type.speed;
    // Oncoming traffic is slower so the closing speed stays playable.
    const kmh = rand(range[0], range[1]) * speedScale * (dir < 0 ? 0.55 : 1);
    Object.assign(this, {
      type: typeKey, w: type.w, len: type.len, color: pick(type.colors),
      lane, targetLane: lane, x: CONFIG.lanes[lane], z, dir,
      cruise: kmh / 3.6, speed: kmh / 3.6,
      signalTimer: 0, changeCooldown: rand(2, 7), braking: false,
      wasAhead: z > 0, passed: false, minGap: Infinity, honked: false,
      prevZ: z, prevGap: Infinity, pursuing: false, graceUntil: 0,
      hp: healthOf(typeKey), maxHp: healthOf(typeKey), dead: false, shotAt: false, rest: 0,
    });
  }

  /** Lanes the vehicle currently claims (two while changing lane). */
  occupies(lane) { return this.lane === lane || this.targetLane === lane; }
}

class Traffic {
  constructor(roadKey, difficulty) {
    this.directions = CONFIG.roads[roadKey].directions;
    this.openLanes = this.directions.map((d, i) => (d ? i : -1)).filter((i) => i >= 0);
    this.diff = difficulty;
    this.cars = [];
    this.obstacles = [];          // parked roadblock cars (owned by PoliceChase)
    this.timer = 0;
  }

  /** Fill the road before the run starts. */
  prefill() {
    for (let z = 55; z < 340; z += rand(22, 38)) this.spawn(z, 0);
  }

  randomType() {
    const entries = Object.entries(VEHICLE_TYPES);
    let roll = Math.random() * entries.reduce((sum, [, t]) => sum + t.weight, 0);
    for (const [key, type] of entries) {
      roll -= type.weight;
      if (roll <= 0) return key;
    }
    return 'sedan';
  }

  spawn(z, level) {
    const lane = pick(this.openLanes);
    const car = new Vehicle(this.randomType(), lane, this.directions[lane], z, this.diff.speed * (1 + 0.3 * level));

    // Keep spacing in the lane, and never build a wall across the road.
    const crowdedLanes = new Set();
    for (const other of this.cars) {
      const gap = Math.abs(other.z - z) - (other.len + car.len) / 2;
      if (other.occupies(lane) && gap < 26 - 10 * level) return false;
      if (gap < 18) crowdedLanes.add(other.lane);
    }
    crowdedLanes.add(lane);
    if (crowdedLanes.size > 2 + (level > 0.6 ? 1 : 0)) return false;

    this.cars.push(car);
    return true;
  }

  /** Is the target lane clear ahead and behind, allowing for closing speed? */
  laneIsFree(car, lane, player, overtaking) {
    const nearPlayer = car.z > -30 && car.z < 45 && Math.abs(CONFIG.lanes[lane] - player.x) < 4;
    if (nearPlayer) return false;
    const x = CONFIG.lanes[lane];
    if (this.obstacles.some((o) => Math.abs(o.x - x) < (o.w + car.w) / 2 + 0.4 && o.z - car.z > -10 && o.z - car.z < 60)) return false;
    return this.cars.every((o) => {
      if (o === car || o.dir !== car.dir) return true;
      if (!o.occupies(lane) && Math.abs(o.x - x) > (o.w + car.w) / 2 + 0.4) return true;
      const ahead = (o.z - car.z) * car.dir;
      const room = (o.len + car.len) / 2;
      // A faster car coming up behind needs more room than a slower one.
      const behind = 12 + Math.max(0, (o.speed - car.speed)) * 2.2;
      const front = 10 + Math.max(0, (car.speed - o.speed)) * 1.8 + (overtaking ? 6 : 0);
      return ahead > 0 ? ahead - room > front : -ahead - room > behind;
    });
  }

  /** Pull out (to overtake when `overtaking`) if a neighbouring lane is free. */
  tryLaneChange(car, player, overtaking) {
    if (car.targetLane !== car.lane) return false;
    const options = [car.lane - 1, car.lane + 1]
      .filter((l) => this.directions[l] === car.dir && this.laneIsFree(car, l, player, overtaking));
    if (!options.length) return false;
    car.targetLane = pick(options);
    car.signalTimer = overtaking ? 0.5 : 0.9;      // indicate before moving
    car.changeCooldown = rand(4, 10);
    return true;
  }

  /** Car following: returns the speed this car should aim for. */
  desiredSpeed(car, player, city, distance) {
    let target = Math.min(car.cruise, city.speedLimit(car, distance));
    car.blocked = false;
    for (const list of [this.cars, this.obstacles]) for (const other of list) {
      if (other === car || other.dir !== car.dir) continue;
      // Real side-to-side overlap, so a car sitting on a lane line still blocks
      // whoever is behind it (and cars changing lane cannot drive through others).
      const reach = (other.w + car.w) / 2 + 0.15;
      const steer = CONFIG.lanes[car.targetLane];
      if (Math.abs(other.x - car.x) > reach && Math.abs(other.x - steer) > reach) continue;
      const ahead = (other.z - car.z) * car.dir;
      const gap = ahead - (other.len + car.len) / 2;
      if (ahead > 0 && gap < 30) {
        target = Math.min(target, other.speed + Math.sqrt(2 * 5 * Math.max(0, gap - 4)) - (gap < 4 ? 2 : 0));
        if (gap < 26 && other.speed < car.cruise - 0.8) car.blocked = true;
        if (gap < 1) car.z = other.z - car.dir * ((other.len + car.len) / 2 + 1);   // never overlap
      }
    }
    // Drivers brake for the bike. Cut in too close and they cannot stop in time.
    const gap = Math.abs(car.z) - (car.len + CONFIG.bike.length) / 2;
    if (Math.abs(car.x - player.x) < 2.1 && gap < 70) {
      if (car.dir > 0 && car.z < 0) {
        target = Math.min(target, player.speed + Math.sqrt(2 * 7 * Math.max(0, gap - 1.5)) - 0.5);
      } else if (car.dir < 0 && car.z > 0 && player.kmh < 15) {
        target = Math.min(target, Math.sqrt(2 * 7 * Math.max(0, gap - 3)));   // waiting at a light
      }
    }
    return Math.max(0, target);
  }

  update(dt, player, level, city, distance) {
    for (const car of this.cars) {
      const target = this.desiredSpeed(car, player, city, distance);
      car.braking = target < car.speed - 0.5 || car.speed < 0.5;
      car.speed = approach(car.speed, target, (target < car.speed ? 12 : 5) * dt);
      car.z += (car.speed * car.dir - player.speed) * dt;

      // Lane changes
      car.changeCooldown -= dt * this.diff.lanes;
      // Stuck behind a slower vehicle: look for a gap and overtake it.
      car.stuck = car.blocked ? (car.stuck || 0) + dt : 0;
      if (car.speed > 5 && car.targetLane === car.lane) {
        if (car.stuck > 0.6) {
          if (!this.tryLaneChange(car, player, true)) car.stuck = 0.3;   // try again soon
        } else if (car.changeCooldown <= 0 && car.z > 45) {
          this.tryLaneChange(car, player, false);
          car.changeCooldown = rand(3, 8);
        }
      }
      if (car.targetLane !== car.lane) {
        car.signalTimer -= dt;
        if (car.signalTimer <= 0 && car.speed > 2) {
          car.x = approach(car.x, CONFIG.lanes[car.targetLane], 2.8 * dt);
          if (car.x === CONFIG.lanes[car.targetLane]) car.lane = car.targetLane;
        }
      }
    }

    this.cars = this.cars.filter((c) => c.z > -45 && c.z < 520);
    // Nothing may pile up behind a roadblock far ahead of you: those cars simply
    // turn off the road. Closer than 35 m they brake as normal.
    if (this.obstacles.length) {
      this.cars = this.cars.filter((c) => c.dir < 0 || !this.obstacles.some((o) =>
        o.z > 35 && Math.abs(o.x - c.x) < (o.w + c.w) / 2 + 0.3 && o.z - c.z > -2 && o.z - c.z < 16));
    }

    // Spawning gets faster and denser with distance.
    this.timer -= dt * clamp(player.kmh / 110, 0.5, 2.2);
    const maxCars = this.diff.maxCars + Math.round(8 * level);
    if (this.timer <= 0 && this.cars.length < maxCars) {
      const ok = this.spawn(rand(300, 420), level);
      this.timer = ok ? this.diff.interval * (1 - 0.45 * level) : 0.1;
    }
  }
}

/* ============================= 8. RENDERER =============================== */

class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.quality = CONFIG.quality.medium;
    this.glows = new Map();
    this.resize();
  }

  setQuality(name) {
    this.quality = CONFIG.quality[name] || CONFIG.quality.medium;
    this.resize();
  }

  resize() {
    const dpr = Math.min(this.quality.dpr, window.devicePixelRatio || 1);
    this.W = this.canvas.clientWidth || window.innerWidth;
    this.H = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(this.W * dpr);
    this.canvas.height = Math.round(this.H * dpr);
    this.dpr = dpr;
    this.horizon = this.H * 0.4;
    this.baseFocal = Math.min(this.H * 0.9, this.W * 1.25);
    this.focal = this.baseFocal;
    this.camHeight = CONFIG.camHeight;
  }

  /* --- Projection ------------------------------------------------------- */

  /** World (x, height y, camera depth d) → screen [sx, sy, scale]. */
  project(x, y, d) {
    const s = this.focal / d;
    const ahead = Math.max(0, d - CONFIG.camBack);
    const bend = this.curve * ahead * ahead;
    return [this.W / 2 + (x + bend - this.camX) * s, this.horizon + (this.camHeight - y - this.hill * ahead * ahead) * s, s];
  }

  poly(points, color) {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
    ctx.closePath();
    ctx.fill();
  }

  /** Flat strip on the ground between lateral positions a..b. */
  strip(a, b, d0, d1, color, y = 0) {
    this.poly([this.project(a, y, d0), this.project(b, y, d0), this.project(b, y, d1), this.project(a, y, d1)], color);
  }

  /**
   * 3D box (optionally tapered at the top). Draws the visible top, side and
   * near faces, and returns the near face as a screen rectangle for details.
   */
  box(x, halfW, y0, y1, d0, d1, color, light, topInset = 0, topShrink = 0) {
    d0 = Math.max(d0, 1.6);
    if (d1 <= d0) return null;
    const t0 = Math.min(d0 + topShrink, d1), t1 = Math.max(d1 - topShrink, t0);
    const hw = halfW - topInset;
    const p = (px, py, pd) => this.project(px, py, pd);
    const A = p(x - halfW, y0, d0), B = p(x + halfW, y0, d0), C = p(x + hw, y1, t0), D = p(x - hw, y1, t0);
    const E = p(x - halfW, y0, d1), F = p(x + halfW, y0, d1), G = p(x + hw, y1, t1), I = p(x - hw, y1, t1);
    if (y1 < this.camHeight) this.poly([D, C, G, I], shade(color, light * 1.18));
    if (A[0] > E[0]) this.poly([A, E, I, D], shade(color, light * 0.65));
    if (B[0] < F[0]) this.poly([B, F, G, C], shade(color, light * 0.65));
    this.poly([A, B, C, D], shade(color, light * 0.92));
    return { x: A[0], y: D[1], w: B[0] - A[0], h: A[1] - D[1], s: A[2], top: C[0] - D[0] };
  }

  /** Rectangle positioned in fractions of a face. */
  detail(face, fx, fy, fw, fh, color) {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(face.x + face.w * fx, face.y + face.h * fy, face.w * fw, face.h * fh);
  }

  /** Soft additive light, using a cached radial-gradient sprite. */
  glow(x, y, radius, rgb, alpha = 1) {
    let sprite = this.glows.get(rgb);
    if (!sprite) {
      sprite = document.createElement('canvas');
      sprite.width = sprite.height = 64;
      const g = sprite.getContext('2d');
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, `rgba(${rgb},1)`);
      grad.addColorStop(0.35, `rgba(${rgb},0.45)`);
      grad.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      this.glows.set(rgb, sprite);
    }
    const ctx = this.ctx;
    const prevAlpha = ctx.globalAlpha, prevMode = ctx.globalCompositeOperation;
    ctx.globalAlpha = prevAlpha * alpha;
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
    ctx.globalAlpha = prevAlpha;
    ctx.globalCompositeOperation = prevMode;
  }

  /* --- Frame ------------------------------------------------------------ */

  render(game, dt) {
    const { ctx, W, H } = this;
    const { player, traffic, env, effects, camera, city, crash } = game;
    const frozen = game.state === 'paused';
    this.env = env;
    this.time = game.clock;
    this.camX = camera.x;
    this.camHeight = camera.height;
    this.focal = this.baseFocal * camera.zoom;
    this.camSpeed = crash ? crash.camSpeed : player.speed;
    const road = this.road = CONFIG.roads[game.roadKey];
    this.curve = (Math.sin(game.distance / 520) * 0.00016 + Math.sin(game.distance / 210) * 0.00005) * (road.curve ?? 1);
    // Gentle hills: the road climbs and dips ahead of you.
    this.hill = (Math.sin(game.distance / 700) * 0.00011 + Math.sin(game.distance / 260) * 0.00003) * (road.hills ?? 0.6);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.save();
    // Camera roll and shake, zoomed slightly so no empty edges show.
    const shake = frozen ? 0 : effects.shake + (player.nitroActive ? 3 : 0);
    const cover = 1 + Math.abs(camera.roll) * 2 + shake * 0.003;
    ctx.translate(W / 2 + rand(-shake, shake), H / 2 + rand(-shake, shake));
    ctx.rotate(camera.roll);
    ctx.scale(cover, cover);
    ctx.translate(-W / 2, -H / 2);

    this.drawSky(game.distance);
    this.drawRoad(game.distance, traffic.directions);
    city.drawRoad(this, game.distance);
    if (env.weatherKey === 'night' && !crash) this.drawHeadlight(player);
    crash?.drawMarks(this);
    this.drawSprites(game);
    effects.draw(this);
    ctx.restore();

    // Screen-space weather, motion blur and speed streaks
    const step = frozen ? 0 : dt;
    if (env.weatherKey === 'rain') effects.drawRain(ctx, W, H, step, player.kmh, this.quality.rain);
    else if (env.weatherKey === 'snow') effects.drawSnow(ctx, W, H, step, player.kmh, this.quality.rain);
    else if (env.weatherKey === 'dust') effects.drawDust(ctx, W, H, step, player.kmh, this.quality.rain);
    if (game.state !== 'playing') return;
    if (player.nitroActive && this.quality.blur) {
      // Only the screen edges are smeared: that is where it shows, and it is cheap.
      ctx.globalAlpha = 0.32;
      const edge = 0.2, z = 0.04, sw = this.canvas.width * edge;
      for (const left of [0, 1 - edge]) {
        ctx.drawImage(this.canvas, this.canvas.width * left, 0, sw, this.canvas.height,
          (left - 0.5) * W * (1 + z) + W / 2, -H * z / 2, W * edge * (1 + z), H * (1 + z));
      }
      ctx.globalAlpha = 1;
    }
    const rush = player.nitroActive ? 1 : clamp((player.kmh - 150) / 110, 0, 0.7);
    if (rush > 0) effects.drawSpeedLines(ctx, W, H, W / 2, this.horizon, rush, step);
  }

  /** Final pass: bloom on bright lights, a weather tint and a soft vignette. */
  post(game) {
    const { ctx, canvas } = this, q = this.quality;
    if (!q.bloom) return;
    const bw = 96, bh = Math.max(24, Math.round(bw * canvas.height / canvas.width));
    if (!this.bloomA || this.bloomA.height !== bh) {
      this.bloomA = document.createElement('canvas');
      this.bloomB = document.createElement('canvas');
      for (const c of [this.bloomA, this.bloomB]) { c.width = bw; c.height = bh; }
    }
    const a = this.bloomA.getContext('2d'), b = this.bloomB.getContext('2d');
    a.globalCompositeOperation = 'copy';
    a.drawImage(canvas, 0, 0, bw, bh);
    // Cubing the picture keeps only the brightest parts (lamps, sun, flames).
    b.globalCompositeOperation = 'copy';
    b.drawImage(this.bloomA, 0, 0);
    b.globalCompositeOperation = 'multiply';
    b.drawImage(this.bloomA, 0, 0);
    b.drawImage(this.bloomA, 0, 0);
    const key = game.env.weatherKey, night = key === 'night' || key === 'fog';
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = (night ? 0.85 : key === 'sunset' ? 0.4 : 0.22) * q.bloom;
    ctx.drawImage(this.bloomB, 0, 0, canvas.width, canvas.height);

    const tint = { sunset: ['#ff8a3a', 0.16], night: ['#2a3cff', 0.12], rain: ['#6a88a8', 0.1], dust: ['#d9a05a', 0.14], snow: ['#9fc4ff', 0.06], sunny: ['#ffd9a0', 0.07] }[key];
    if (tint) {
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = 1;
      ctx.fillStyle = tint[0] + Math.round(tint[1] * 255).toString(16).padStart(2, '0');
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.globalCompositeOperation = 'source-over';
    if (!this.vignette || this.vignetteW !== canvas.width || this.vignetteH !== canvas.height) {
      const w = canvas.width, h = canvas.height;
      this.vignette = ctx.createRadialGradient(w / 2, h * 0.55, Math.min(w, h) * 0.45, w / 2, h * 0.55, Math.hypot(w, h) * 0.62);
      this.vignette.addColorStop(0, 'rgba(0,0,0,0)');
      this.vignette.addColorStop(1, 'rgba(0,0,0,0.5)');
      this.vignetteW = w; this.vignetteH = h;
    }
    ctx.fillStyle = this.vignette;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  drawSky(distance) {
    const { ctx, W, horizon: hz, env } = this;
    const sky = ctx.createLinearGradient(0, 0, 0, hz);
    sky.addColorStop(0, env.weather.sky[0]);
    sky.addColorStop(1, env.weather.sky[1]);
    ctx.fillStyle = sky;
    ctx.fillRect(-20, -20, W + 40, hz + 22);

    if (env.weatherKey === 'sunny') {
      this.glow(W * 0.78, hz * 0.35, hz * 0.55, '255,226,140');
      ctx.fillStyle = '#fff6cf';
      ctx.beginPath();
      ctx.arc(W * 0.78, hz * 0.35, hz * 0.09, 0, Math.PI * 2);
      ctx.fill();
    } else if (env.weatherKey === 'night') {
      for (let i = 0; i < 90; i++) {
        ctx.globalAlpha = 0.35 + hash(i + 9) * 0.6;
        ctx.fillStyle = '#dfe8ff';
        ctx.fillRect(hash(i) * W, hash(i + 50) * hz * 0.85, 1.6, 1.6);
      }
      ctx.globalAlpha = 1;
      this.glow(W * 0.2, hz * 0.3, hz * 0.3, '190,210,255', 0.8);
    }

    // Distant skyline, drifting slightly with the road's curve.
    const kind = env.scenery.skyline;
    const drift = -this.curve * 260000 - this.camX * 3 - (distance % 1);
    const step = kind === 'towers' ? 46 : 150;
    ctx.fillStyle = shade({ hills: '#3d6b62', towers: '#26324f', mesas: '#a8704a', islands: '#3a5f78' }[kind], env.light);
    const first = Math.floor((-drift - 200) / step);
    for (let i = first; i < first + (W + 400) / step + 1; i++) {
      const x = i * step + drift;
      const h = hz * (0.08 + hash(i) * (kind === 'towers' ? 0.34 : 0.2));
      ctx.beginPath();
      if (kind === 'towers') {
        ctx.rect(x, hz - h, step * 0.8, h);
      } else if (kind === 'mesas') {
        ctx.moveTo(x, hz); ctx.lineTo(x + 25, hz - h); ctx.lineTo(x + 100, hz - h); ctx.lineTo(x + 130, hz);
      } else {
        ctx.ellipse(x + 75, hz + 2, kind === 'islands' ? 65 : 130, h * (kind === 'islands' ? 0.5 : 1), 0, Math.PI, 0);
      }
      ctx.fill();
    }
  }

  drawRoad(distance, directions) {
    const { ctx, W, H, horizon: hz, env } = this;
    const k = env.light, half = CONFIG.roadHalf;
    const ground = env.ground;
    ctx.fillStyle = shade(ground, k);
    ctx.fillRect(-20, hz, W + 40, H - hz + 20);

    const SEG = 6;
    const first = Math.floor((distance - CONFIG.camBack) / SEG);
    const last = Math.floor((distance + this.quality.draw) / SEG);
    const median = directions.includes(1) && directions.includes(-1);

    for (let i = last; i >= first; i--) {
      const z = i * SEG - distance;
      const d0 = Math.max(1.6, z + CONFIG.camBack);
      const d1 = z + SEG + CONFIG.camBack + 0.08;     // tiny overlap hides seams
      if (d1 <= d0) continue;
      const even = ((i % 2) + 2) % 2 === 0;

      if (even) this.strip(-90, 90, d0, d1, shade(ground, k * 1.09));
      this.strip(-half, half, d0, d1, shade(even ? '#454a55' : '#40444f', k));
      for (const side of [-1, 1]) {
        this.strip(side * half, side * (half + 0.45), d0, d1, shade(even ? '#e8e8e8' : '#c73b3b', k));
        this.strip(side * (half - 0.35), side * (half - 0.2), d0, d1, shade('#e8e8e8', k));
      }
      // Lane markings: only between two lanes that both exist
      if (even) {
        for (const [x, a, b] of [[-3.5, 0, 1], [3.5, 2, 3]]) {
          if (directions[a] && directions[b]) this.strip(x - 0.08, x + 0.08, d0, d0 + (d1 - d0) * 0.7, shade('#f1f1f1', k));
        }
      }
      if (this.road.sidewalks) {
        for (const side of [-1, 1]) {
          this.strip(side * (half + 0.45), side * (half + 3), d0, d1, shade('#8d929c', k));
          this.strip(side * (half + 0.45), side * (half + 0.75), d0, d1, shade('#b9bdc6', k));
        }
      }
      if (this.inTunnel(distance + z)) this.drawTunnelSegment(i, d0, d1, half, k);
      if (median) {
        for (const x of [-0.18, 0.18]) this.strip(x - 0.07, x + 0.07, d0, d1, shade('#ffc21a', Math.max(k, 0.75)));
      } else if (even) {
        this.strip(-0.08, 0.08, d0, d0 + (d1 - d0) * 0.7, shade('#f1f1f1', k));
      }
      // Asphalt grain: streaks that stretch with speed to sell the motion.
      if (z < 60 && this.quality.blur) {
        const length = 0.12 + this.camSpeed * 0.035;
        for (let n = 0; n < 4; n++) {
          const gx = (hash(i * 7 + n) - 0.5) * half * 1.9;
          const gd = d0 + hash(i * 13 + n) * SEG;
          this.strip(gx, gx + 0.05, gd, gd + length, 'rgba(255,255,255,0.09)');
        }
      }
      // Wet-road sheen
      if (env.weatherKey === 'rain' && hash(i) > 0.55) {
        const x = (hash(i + 3) - 0.5) * 11;
        this.strip(x, x + 1.4 + hash(i + 7) * 2, d0, d1, 'rgba(170,200,235,0.14)');
      }
    }

    // Horizon haze blends the far road into the sky (not inside a tunnel).
    if (this.inTunnel(distance + 20)) return;
    const depth = (H - hz) * (env.weatherKey === 'fog' ? 0.45 : 0.14);
    const haze = ctx.createLinearGradient(0, hz - 8, 0, hz + depth);
    haze.addColorStop(0, env.weather.haze);
    haze.addColorStop(1, `${env.weather.haze}00`);
    ctx.fillStyle = haze;
    ctx.fillRect(-20, hz - 8, W + 40, depth + 8);
  }

  /** Is the road underground at this distance? (Tunnel roads, and some highways.) */
  inTunnel(at) {
    const t = this.road.tunnel;
    if (!t) return false;
    const m = ((at % t[0]) + t[0]) % t[0];
    return m > t[1] && m < t[2];
  }

  /** Walls, roof and ceiling lamps for one 6 m slice of tunnel. */
  drawTunnelSegment(i, d0, d1, half, k) {
    const wall = half + 0.5, roof = 5.6;
    const dark = shade('#2b2f38', k * 0.7), mid = shade('#3a3f4a', k * 0.7);
    for (const side of [-1, 1]) {
      this.poly([this.project(side * wall, 0, d0), this.project(side * wall, roof, d0),
        this.project(side * wall, roof, d1), this.project(side * wall, 0, d1)], i % 2 ? dark : mid);
    }
    this.poly([this.project(-wall, roof, d0), this.project(wall, roof, d0),
      this.project(wall, roof, d1), this.project(-wall, roof, d1)], shade('#1c1f26', k * 0.8));
    if (i % 2 === 0) {
      this.strip(-0.5, 0.5, d0, d0 + (d1 - d0) * 0.5, '#fff3c4', roof - 0.02);
      const [sx, sy, s] = this.project(0, roof - 0.1, (d0 + d1) / 2);
      this.glow(sx, sy, 1.6 * s, '255,225,150', 0.8);
    }
  }

  drawHeadlight(player) {
    const ctx = this.ctx;
    ctx.globalCompositeOperation = 'lighter';
    for (const [width, far, alpha] of [[3.2, 48, 0.07], [2.0, 32, 0.08], [1.1, 18, 0.09]]) {
      this.poly([
        this.project(player.x - 0.3, 0, CONFIG.camBack + 1),
        this.project(player.x + 0.3, 0, CONFIG.camBack + 1),
        this.project(player.x + width, 0, CONFIG.camBack + far),
        this.project(player.x - width, 0, CONFIG.camBack + far),
      ], `rgba(255,240,190,${alpha})`);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  /** Scenery, vehicles and the bike, painted back to front. */
  drawSprites(game) {
    const { env } = this;
    const sprites = [];
    const spacing = env.scenery.spacing * this.quality.props;
    const first = Math.floor((game.distance - 4) / spacing);
    const last = Math.floor((game.distance + this.quality.draw) / spacing);

    for (let i = first; i <= last; i++) {
      const d = i * spacing - game.distance + CONFIG.camBack;
      if (d < 2.2) continue;
      if (game.city.blocks(i * spacing, i * spacing + 8)) continue;   // keep junctions clear
      if (this.inTunnel(i * spacing)) continue;                       // nothing grows underground
      for (const side of [-1, 1]) sprites.push({ d, draw: () => this.drawProp(i, side, d) });
    }
    for (const car of game.vehicles()) {
      const d = car.z - car.len / 2 + CONFIG.camBack;
      if (d + car.len > 2 && car.z < this.quality.draw) sprites.push({ d, draw: () => this.drawVehicle(car, d) });
    }
    game.city.addSprites(this, sprites, game.distance);
    game.weapons.addSprites(this, sprites, game);
    game.police.addSprites(this, sprites, game);
    game.net.addSprites(this, sprites);
    if (game.crash) {
      game.crash.addSprites(this, sprites);
      game.crash.addWreck?.(this, sprites);
    }
    else if (game.playerCar) sprites.push({ d: CONFIG.camBack - CONFIG.bike.length / 2, draw: () => this.drawPlayerCar(game) });
    else sprites.push({ d: CONFIG.camBack - CONFIG.bike.length / 2, draw: () => this.drawBike(game) });

    sprites.sort((a, b) => b.d - a.d);
    for (const sprite of sprites) {
      this.ctx.globalAlpha = env.visibility(sprite.d);
      sprite.draw();
    }
    this.ctx.globalAlpha = 1;
  }

  /* --- Roadside scenery -------------------------------------------------- */

  drawProp(i, side, d) {
    const { ctx, env } = this;
    const k = env.light;
    const seed = i * 2 + (side > 0 ? 1 : 0);
    const r = hash(seed), r2 = hash(seed + 1000);
    const edge = CONFIG.roadHalf;
    const lit = env.dark;
    const key = env.sceneryKey;

    // Guard rail on open roads
    if (this.road.rails ?? (key === 'highway' || key === 'bridge')) {
      const rx = side * (edge + 0.8);
      const height = key === 'bridge' ? 1.1 : 0.7;
      this.box(rx, 0.08, 0, height, d, d + 0.25, '#9aa3ad', k);
      const next = d + env.scenery.spacing * this.quality.props;
      this.poly([this.project(rx, height, d), this.project(rx, height, next),
        this.project(rx, height - 0.22, next), this.project(rx, height - 0.22, d)], shade('#c9d1d9', k));
    }

    if (this.road.lights && key !== 'city' && key !== 'highway' && i % 3 === 0) this.drawLamp(side, d);
    if (this.road.signs && key !== 'highway' && i % 11 === 0 && side > 0) this.drawSign(i, d);

    if (key === 'city') {
      const w = 2.5 + r * 2.5, h = 6 + r2 * 16;
      const face = this.box(side * (edge + 3 + w + r2 * 2), w, 0, h, d, d + 8,
        ['#4a5578', '#6b4f6e', '#3e6275', '#6d6a75'][Math.floor(r * 4)], k);
      if (face && face.w > 26) {          // skip windows too small to read
        for (let row = 0; row < 7; row++) {
          for (let col = 0; col < 4; col++) {
            const on = hash(seed * 31 + row * 4 + col) > 0.55;
            this.detail(face, 0.1 + col * 0.22, 0.05 + row * 0.13, 0.13, 0.07,
              on && lit ? '#ffd98a' : shade('#9fc4e8', k * (on ? 0.95 : 0.55)));
          }
        }
      }
      if (i % 2 === 0) this.drawLamp(side, d);
    } else if (key === 'forest') {
      const [x, y, s] = this.project(side * (edge + 2.2 + r * 9), 0, d);
      const h = (4 + r2 * 4) * s;
      ctx.fillStyle = shade('#5b3a22', k);
      ctx.fillRect(x - 0.18 * s, y - h * 0.25, 0.36 * s, h * 0.25);
      for (let tier = 0; tier < 3; tier++) {
        const top = y - h * (0.62 + tier * 0.19), base = y - h * (0.18 + tier * 0.21);
        const half = (1.7 - tier * 0.38) * s;
        this.poly([[x, top], [x + half, base], [x - half, base]], shade(r > 0.5 ? '#1f6b3a' : '#2f7d32', k * (1 + tier * 0.08)));
      }
    } else if (key === 'desert') {
      const [x, y, s] = this.project(side * (edge + 2 + r * 12), 0, d);
      if (r2 > 0.45) {                                        // cactus
        const h = (2 + r * 2) * s;
        ctx.fillStyle = shade('#3c7a45', k);
        ctx.fillRect(x - 0.22 * s, y - h, 0.44 * s, h);
        ctx.fillRect(x - 0.95 * s, y - h * 0.62, 0.95 * s, 0.26 * s);
        ctx.fillRect(x - 0.95 * s, y - h * 0.85, 0.28 * s, h * 0.25);
        ctx.fillRect(x, y - h * 0.48, 0.9 * s, 0.26 * s);
        ctx.fillRect(x + 0.64 * s, y - h * 0.72, 0.28 * s, h * 0.26);
      } else {                                                // rock
        const w = (0.8 + r * 1.8) * s;
        this.poly([[x - w, y], [x - w * 0.5, y - w * 0.7], [x + w * 0.2, y - w * 0.9], [x + w, y]], shade('#a8693f', k));
      }
    } else if (key === 'bridge') {
      if (i % 6 === 0) {                                      // suspension tower
        const tx = side * (edge + 1.5);
        this.box(tx, 0.35, 0, 15, d, d + 0.8, '#d0452c', k);
        const span = d + 6 * env.scenery.spacing * this.quality.props;
        const a = this.project(tx, 14.5, d), m = this.project(tx, 4, (d + span) / 2), b = this.project(tx, 14.5, span);
        ctx.strokeStyle = shade('#e0603f', k);
        ctx.lineWidth = Math.max(1, 0.12 * a[2]);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.quadraticCurveTo(m[0], m[1], b[0], b[1]);
        ctx.stroke();
      }
    } else {                                                  // highway
      if (i % 3 === 0) this.drawLamp(side, d);
      if (i % 11 === 0 && side > 0) {                          // road sign
        this.drawSign(i, d);
      } else if (r > 0.7) {                                    // bush
        const [x, y, s] = this.project(side * (edge + 3 + r2 * 10), 0, d);
        ctx.fillStyle = shade('#2f6b2f', k);
        ctx.beginPath();
        ctx.ellipse(x, y, 1.3 * s, 0.9 * s, 0, Math.PI, 0);
        ctx.fill();
      }
    }
  }

  /** Green overhead-style road sign beside the road. */
  drawSign(i, d) {
    const { ctx } = this, k = this.env.light, x = CONFIG.roadHalf + 3.2;
    this.box(x, 0.12, 0, 2.4, d, d + 0.2, '#8d96a0', k);
    const face = this.box(x, 1.6, 2.4, 4.2, d, d + 0.2, '#146c43', k);
    if (face && face.h > 12) {
      ctx.fillStyle = '#fff';
      ctx.font = `700 ${face.h * 0.34}px Rajdhani, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('MOTO RUSH', face.x + face.w / 2, face.y + face.h * 0.45);
      ctx.fillText(`EXIT ${1 + (Math.abs(i) % 60)}`, face.x + face.w / 2, face.y + face.h * 0.85);
    }
  }

  drawLamp(side, d) {
    const x = side * (CONFIG.roadHalf + 1.2);
    this.box(x, 0.08, 0, 6, d, d + 0.18, '#707985', this.env.light);
    this.box(x - side * 0.6, 0.65, 5.85, 6.05, d, d + 0.18, '#707985', this.env.light);
    if (this.env.dark) {
      const [sx, sy, s] = this.project(x - side * 1.15, 5.85, d);
      this.glow(sx, sy, 2.2 * s, '255,205,120');
    }
  }

  /* --- Vehicles ---------------------------------------------------------- */

  drawVehicle(car, d) {
    const { ctx, env } = this;
    const k = env.light;
    const hw = car.w / 2, far = d + car.len;
    const oncoming = car.dir < 0;
    const x = car.x;
    // Contact shadow
    this.strip(x - hw - 0.15, x + hw + 0.15, Math.max(1.6, d - 0.2), Math.max(1.7, far + 0.2), 'rgba(0,0,0,0.38)');

    // Wheels
    for (const wd of [far - 1.0, d + 0.25]) {
      this.box(x - hw + 0.22, 0.22, 0, 0.7, wd, wd + 0.7, '#14161c', k);
      this.box(x + hw - 0.22, 0.22, 0, 0.7, wd, wd + 0.7, '#14161c', k);
    }

    const glass = shade('#8fc7ee', k * 0.75);
    let face;

    if (car.type === 'truck') {
      // Cab leads in the direction of travel; the cargo box trails it.
      const cab = oncoming ? [d, d + 2.4] : [far - 2.4, far];
      const cargo = oncoming ? [d + 2.7, far] : [d, far - 2.7];
      const drawCab = () => this.box(x, hw, 0.55, 2.8, cab[0], cab[1], car.color, k);
      const drawCargo = () => this.box(x, hw, 0.9, 3.6, cargo[0], cargo[1], '#d9dde3', k);
      if (oncoming) { drawCargo(); face = drawCab(); } else { drawCab(); face = drawCargo(); }
      if (face) {
        if (oncoming) this.detail(face, 0.08, 0.1, 0.84, 0.34, glass);
        else {
          this.detail(face, 0.49, 0.04, 0.02, 0.92, shade('#7d848e', k));
          this.detail(face, 0.05, 0.4, 0.9, 0.14, shade(car.color, k));
        }
      }
    } else if (car.type === 'bus') {
      face = this.box(x, hw, 0.45, 3.2, d, far, car.color, k);
      if (face) {
        this.detail(face, 0.07, 0.12, 0.86, 0.34, glass);
        this.detail(face, 0.25, 0.03, 0.5, 0.07, '#ffb020');
        this.drawSideWindows(car, x, hw, d, far, glass);
      }
    } else {
      const suv = car.type === 'suv';
      const waist = suv ? 1.15 : 0.98;
      const roof = suv ? 1.98 : 1.55;
      const body = car.type === 'police' ? '#e9eef5' : car.color;
      // Cabin first, then the boot/bonnet box that sits in front of it.
      const cabin = this.box(x, hw * 0.92, waist, roof, d + (suv ? 0.2 : 1.05), far - 1.2, car.color, k, 0.16, suv ? 0.25 : 0.55);
      if (cabin) {
        this.poly([
          [cabin.x + cabin.w * 0.08, cabin.y + cabin.h * 0.94], [cabin.x + cabin.w * 0.92, cabin.y + cabin.h * 0.94],
          [cabin.x + cabin.w / 2 + cabin.top * 0.45, cabin.y + cabin.h * 0.12], [cabin.x + cabin.w / 2 - cabin.top * 0.45, cabin.y + cabin.h * 0.12],
        ], glass);
      }
      face = this.box(x, hw, 0.34, waist, d, far, body, k);
      if (car.type === 'taxi') {
        this.box(x, 0.35, roof, roof + 0.28, d + 2, d + 2.4, '#fff3b0', Math.max(k, 0.9));
        if (face) for (let c = 0; c < 8; c++) this.detail(face, c / 8, c % 2 ? 0.45 : 0.57, 1 / 8, 0.12, '#15161a');
      }
      if (car.type === 'police') {
        const flash = car.pursuing ? Math.floor(this.time * 7) % 2 : -1;
        const bar = [['#ff2b3d', '255,40,60', -0.32], ['#2f6bff', '50,110,255', 0.32]];
        bar.forEach(([color, rgb, off], n) => {
          const on = flash === n;
          this.box(x + off, 0.3, roof, roof + 0.2, d + 1.8, d + 2.2, color, on ? 1.25 : 0.55);
          if (on) {
            const [gx, gy, gs] = this.project(x + off, roof + 0.15, Math.max(d + 1.8, 1.6));
            this.glow(gx, gy, 2.6 * gs, rgb);
          }
        });
        if (face) this.detail(face, 0, 0.5, 1, 0.22, shade('#1c2433', k));
      }
    }

    if (face) {
      this.drawLights(car, face, oncoming, d);
      if (car.hp < car.maxHp) this.drawWear(car, face);
    }
  }

  /** The player's car, drawn like any other car, plus boost flames. */
  drawPlayerCar(game) {
    const p = game.player, car = game.playerCar;
    car.x = p.x;
    car.braking = p.braking;
    car.hp = Math.max(1, Math.ceil(p.condition / 20));
    const d = CONFIG.camBack - car.len / 2;
    if (this.drawCarSprite(game, car, d)) return;
    this.drawVehicle(car, d);
    if (p.nitroActive) {
      for (const side of [-0.55, 0.55]) {
        const [x, y, s] = this.project(p.x + side, 0.5, d);
        this.glow(x, y, (1.1 + Math.random() * 0.4) * s, '30,150,255');
      }
    }
  }

  /** The player's car as a pre-rendered 3D model (lit, with reflections). */
  drawCarSprite(game, car, d) {
    const def = game.vehicleDef, p = game.player;
    if (!def || typeof Showroom === 'undefined') return false;
    const { ctx, env } = this;
    const frame = Showroom.sprite(def, -p.steer * 12 + p.lean * 6, p.braking && game.state === 'playing');
    const [gx, gy, s] = this.project(car.x, 0, CONFIG.camBack);
    const k = s / frame.ppm, w = frame.canvas.width * k, h = frame.canvas.height * k;
    ctx.save();
    ctx.globalAlpha = env.visibility(CONFIG.camBack);
    // Contact shadow
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.ellipse(gx, gy, car.w * 0.62 * s, 0.34 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    const lit = Math.max(0.55, env.light);
    let img = frame.canvas;
    if (lit < 0.98) {                              // dusk and night: darken only the car's own pixels
      const t = this.tintCanvas || (this.tintCanvas = document.createElement('canvas'));
      if (t.width !== img.width || t.height !== img.height) { t.width = img.width; t.height = img.height; }
      const c = t.getContext('2d');
      c.globalCompositeOperation = 'copy';
      c.drawImage(img, 0, 0);
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = `rgba(8,14,40,${(1 - lit) * 0.9})`;
      c.fillRect(0, 0, t.width, t.height);
      img = t;
    }
    ctx.translate(gx, gy);
    ctx.rotate(p.lean * 0.1);
    ctx.drawImage(img, -frame.ax * k, -frame.ay * k, w, h);
    ctx.restore();
    if (p.nitroActive) {
      for (const side of [-0.55, 0.55]) {
        const [x, y, sc] = this.project(p.x + side, 0.5, d);
        this.glow(x, y, (1.1 + Math.random() * 0.4) * sc, '30,150,255');
      }
    }
    if (env.dark || (p.braking && game.state === 'playing')) {
      for (const side of [-0.6, 0.6]) {
        const [x, y, sc] = this.project(p.x + side * car.w / 1.8, 0.8, CONFIG.camBack - car.len / 2);
        this.glow(x, y, 0.5 * sc, '255,35,55', 0.7);
      }
    }
    return true;
  }

  /** Bullet damage: scratches, then a dead lamp, then fire. */
  drawWear(car, face) {
    const stage = damageStage(car);
    const seed = car.seed ?? (car.seed = Math.random());
    for (let i = 0; i < stage * 2; i++) {
      const r = (seed * 97.13 * (i + 1)) % 1, q = (seed * 31.7 * (i + 5)) % 1;
      this.detail(face, 0.08 + r * 0.7, 0.3 + q * 0.4, 0.14 + r * 0.1, 0.035, i % 2 ? 'rgba(15,15,15,.75)' : 'rgba(255,255,255,.5)');
    }
    if (stage >= 2) this.detail(face, 0.05, 0.66, 0.18, 0.12, '#0c0c10');
    if (stage >= 3) {
      this.detail(face, 0.77, 0.66, 0.18, 0.12, '#0c0c10');
      this.glow(face.x + face.w * 0.5, face.y + face.h * 0.15, face.s * 1.3 * (0.8 + Math.random() * 0.4), '255,120,30', 0.7);
    }
  }

  drawSideWindows(car, x, hw, d, far, glass) {
    const side = x - hw > this.camX ? x - hw : x + hw < this.camX ? x + hw : null;
    if (side === null) return;
    for (let z = d + 0.8; z < far - 1; z += 1.7) {
      const a = Math.max(z, 1.6), b = Math.max(z + 1.3, 1.7);
      this.poly([this.project(side, 2.6, a), this.project(side, 2.6, b),
        this.project(side, 1.7, b), this.project(side, 1.7, a)], glass);
    }
  }

  /** Head/tail lights, brake glow, indicators and number plate. */
  drawLights(car, face, oncoming, d) {
    const color = oncoming ? '#fff7d6' : car.braking ? '#ff2335' : '#b3162a';
    const rgb = oncoming ? '255,244,200' : '255,35,55';
    const lampY = 0.66;
    for (const fx of [0.05, 0.77]) this.detail(face, fx, lampY, 0.18, 0.12, color);
    this.detail(face, 0.38, 0.74, 0.24, 0.11, '#f4f4f4');

    if (this.env.dark || this.env.weatherKey === 'fog' || (!oncoming && car.braking)) {
      const r = Math.max(3, (oncoming ? 1.0 : 0.6) * face.s);
      const prev = this.ctx.globalAlpha;
      this.ctx.globalAlpha = Math.max(prev, 0.55);      // lights cut through fog
      for (const fx of [0.14, 0.86]) this.glow(face.x + face.w * fx, face.y + face.h * (lampY + 0.06), r, rgb);
      this.ctx.globalAlpha = prev;
    }

    if (car.targetLane !== car.lane && Math.floor(this.time * 5) % 2 === 0) {
      const goingRight = car.targetLane > car.lane;
      const fx = goingRight ? 0.93 : 0.07;
      this.glow(face.x + face.w * fx, face.y + face.h * 0.62, Math.max(4, 0.55 * face.s), '255,160,0');
    }
  }

  /* --- Player motorcycle (rear view, drawn in metres) --------------------- */

  drawBike(game, player = game.player, depth = CONFIG.camBack, colors = { fairing: '#ff7a14', helmet: '#19d3ff' }) {
    const { ctx, env } = this;
    const [x, y, s] = this.project(player.x, 0, depth);
    const k = Math.max(0.65, env.light);
    const idle = Math.sin(this.time * 38) * 0.006;

    ctx.save();
    ctx.globalAlpha = env.visibility(depth);
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.62 * s, 0.16 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    const wobble = Math.sin(this.time * 24) * 0.22 * player.wobble;
    ctx.rotate(player.lean + wobble);
    ctx.scale(s, s);
    // The sprung parts ride on the suspension; the rider also leans into turns.
    const sprung = player.susp + idle;
    const hang = player.lean * 0.22 + wobble * 0.12;
    const turn = player.steer * 0.06;

    const shape = (points, color) => this.poly(points, color);
    const limb = (points, width, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(points[0][0], points[0][1]);
      for (const p of points.slice(1)) ctx.lineTo(p[0], p[1]);
      ctx.stroke();
    };
    const oval = (cx, cy, rx, ry, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    };

    // Rear tyre and swing arm (stays planted); tread scrolls with speed
    limb([[0, -0.14], [0, -0.52]], 0.27, '#0d0f14');
    limb([[0, -0.12], [0, -0.52]], 0.04, '#343a46');
    for (let t = 0; t < 3; t++) {
      const ty = -0.14 - ((game.distance * 0.9 + t / 3) % 1) * 0.36;
      limb([[-0.1, ty], [0.1, ty]], 0.018, '#2b303c');
    }
    ctx.translate(0, sprung);

    // Legs and boots
    for (const side of [-1, 1]) {
      limb([[side * 0.14, -0.9], [side * 0.36, -0.68], [side * 0.3, -0.34]], 0.15, shade('#252b3a', k));
      limb([[side * 0.3, -0.34], [side * 0.33, -0.27]], 0.14, shade('#ff8a1f', k));
    }

    // Exhaust pipes
    for (const side of [-1, 1]) {
      oval(side * 0.24, -0.52, 0.09, 0.08, shade('#9aa4b5', k));
      oval(side * 0.24, -0.52, 0.055, 0.05, '#17191f');
    }

    // Tail fairing, number plate and brake light
    shape([[-0.27, -0.88], [0.27, -0.88], [0.16, -0.56], [-0.16, -0.56]], shade(colors.fairing, k));
    shape([[-0.1, -0.68], [0.1, -0.68], [0.09, -0.58], [-0.09, -0.58]], '#e9eef5');
    const braking = player.braking && game.state === 'playing';
    shape([[-0.14, -0.83], [0.14, -0.83], [0.11, -0.76], [-0.11, -0.76]], braking ? '#ff3043' : '#b5142a');

    // Rider torso with neon stripes
    ctx.save();
    ctx.translate(hang, 0);
    shape([[-0.2, -0.88], [0.2, -0.88], [0.31, -1.36], [0.16, -1.47], [-0.16, -1.47], [-0.31, -1.36]], shade('#1a2236', k));
    limb([[-0.23, -1.33], [-0.1, -0.96]], 0.04, '#19d3ff');
    limb([[0.23, -1.33], [0.1, -0.96]], 0.04, '#19d3ff');
    limb([[0, -1.38], [0, -0.98]], 0.05, '#ff8a1f');

    // Arms, handlebars and mirrors
    for (const side of [-1, 1]) {
      const tip = side * turn;                       // handlebars turn with steering
      limb([[side * 0.27, -1.34], [side * 0.45 - hang / 2, -1.14], [side * 0.43 - hang, -0.99 + tip]], 0.12, shade('#202a42', k));
      limb([[side * 0.35 - hang, -1.0 + tip], [side * 0.54 - hang, -0.98 + tip]], 0.05, '#0d0f14');
      limb([[side * 0.46 - hang, -1.02 + tip], [side * 0.55 - hang, -1.15 + tip]], 0.025, '#0d0f14');
      oval(side * 0.57 - hang, -1.17 + tip, 0.07, 0.045, shade('#8fc7ee', k));
    }

    // Helmet looks into the turn
    ctx.translate(turn, 0);
    oval(0, -1.62, 0.18, 0.19, shade(colors.helmet, k));
    limb([[0, -1.79], [0, -1.5]], 0.055, '#eaf4ff');
    oval(0, -1.48, 0.13, 0.035, '#0d0f14');
    ctx.restore();

    // Nitro flames
    if (player.nitroActive) {
      ctx.globalCompositeOperation = 'lighter';
      for (const side of [-1, 1]) {
        const len = rand(0.35, 0.7);
        shape([[side * 0.24 - 0.09, -0.51], [side * 0.24 + 0.09, -0.51], [side * 0.27, -0.51 + len]], 'rgba(30,140,255,0.85)');
        shape([[side * 0.24 - 0.045, -0.51], [side * 0.24 + 0.045, -0.51], [side * 0.25, -0.51 + len * 0.6]], 'rgba(200,250,255,0.95)');
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();

    if (player.nitroActive) this.glow(x, y - 0.4 * s, 1.1 * s, '30,150,255');
    if (env.dark || braking) this.glow(x, y - 0.8 * s, 0.42 * s, '255,35,55', 0.8);
  }
}

/* ================================= 9. HUD ================================ */

class Hud {
  constructor() { this.cache = {}; }

  /** Only touch the DOM when a value actually changes. */
  set(id, text) {
    if (this.cache[id] === text) return false;
    this.cache[id] = text;
    $(id).textContent = text;
    return true;
  }

  update(game) {
    const p = game.player;
    this.set('hudSpeed', String(Math.round(p.kmh)));
    this.set('hudDistance', formatDistance(game.distance));
    this.set('hudTime', formatTime(game.time));
    this.set('hudOvertakes', String(game.stats.overtakes));
    this.set('hudCondition', `${Math.round(p.condition)}%`);
    $('conditionBar').style.transform = `scaleX(${p.condition / 100})`;
    $('conditionBar').classList.toggle('low', p.condition <= 30);
    if (this.set('hudScore', String(game.stats.score))) restartAnimation($('hudScore'), 'bump');
    this.updateSignal(game);
    this.updateChase(game);
    this.updateAmmo(game);
    game.updateGoal();
    this.set('hudNitro', `${Math.round(p.nitroPercent * 100)}%`);
    this.set('nitroHint', p.nitroActive ? 'BOOSTING!'
      : p.nitroReady ? 'READY — press Left Shift'
      : `Overtake ${CONFIG.nitroOvertakes - p.nitroCharge} more to charge`);
    $('nitroBar').style.transform = `scaleX(${p.nitroPercent})`;
    $('nitroBox').classList.toggle('ready', p.nitroReady && !p.nitroActive);
    $('speedo').style.setProperty('--fill', `${(Math.min(1, p.kmh / p.spec.nitroTop) * 270).toFixed(1)}deg`);
  }

  /** Upcoming traffic light, so a red never comes as a surprise. */
  updateSignal(game) {
    const next = game.city.upcoming(game.distance);
    const ahead = next ? Math.round(next.at - game.distance - CONFIG.bike.length / 2) : Infinity;
    const box = $('signal');
    box.classList.toggle('hidden', ahead > 220);
    if (ahead > 220) return;
    const state = game.city.state(next);
    box.dataset.state = state;
    this.set('signalText', `${state.toUpperCase()} · ${ahead} m`);
  }

  updateChase(game) {
    const { police } = game;
    $('chase').classList.toggle('hidden', !police.active);
    $('app').classList.toggle('chased', police.active && game.state === 'playing');
    if (!police.active) return;
    this.set('wantedStars', '★'.repeat(police.wanted) + '☆'.repeat(PURSUIT.maxWanted - police.wanted));
    const escaping = police.escape > 0;
    const info = [`${police.cars.length} car${police.cars.length === 1 ? '' : 's'}`];
    if (Number.isFinite(police.gap)) info.push(`${Math.round(police.gap)} m behind`);
    if (police.heli) info.push('HELICOPTER');
    if (police.blockers.some((b) => b.z > 0)) info.push('ROADBLOCK');
    this.set('chaseText', escaping ? 'Losing them, keep going!' : info.join(' · '));
    $('escapeBar').style.transform = `scaleX(${police.escape / PURSUIT.escapeHold})`;
    police.drawMirror($('mirror'), game.player, game.clock);
  }

  /** Rounds in the magazine and progress toward the next one. */
  updateAmmo(game) {
    const { weapons } = game;
    this.set('ammoCount', `${weapons.ammo}/${weapons.spec.magazine}`);
    const box = $('ammoPips');
    if (box.children.length !== weapons.spec.magazine) {
      box.replaceChildren(...Array.from({ length: weapons.spec.magazine }, () => document.createElement('i')));
    }
    for (let i = 0; i < box.children.length; i++) box.children[i].classList.toggle('on', i < weapons.ammo);
    $('ammoBar').style.transform = `scaleX(${weapons.progress})`;
    $('ammo').classList.toggle('empty', weapons.ammo === 0);
  }

  /** Large centre-screen warning. */
  warn(title, detail) {
    const box = $('warning');
    box.replaceChildren(createElement('strong', title), createElement('span', detail));
    restartAnimation(box, 'show');
  }

  popup(text, kind, x, y) {
    const el = createElement('div', text, `popup ${kind}`);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.addEventListener('animationend', () => el.remove());
    $('popups').append(el);
  }
}

/* =============================== 10. GAME ================================ */

class Game {
  constructor() {
    this.settings = Object.assign(
      { sound: true, music: 60, sfx: 70, quality: 'medium', fps: true, name: '', road: 'oneway', difficulty: 'medium', location: 'random' },
      Store.get('settings', {}),
    );
    this.sound = new SoundManager(this.settings);
    this.input = new Input(() => this.togglePause());
    this.renderer = new Renderer($('game'));
    this.hud = new Hud();
    this.clock = 0;               // animation clock, frozen while paused
    this.fpsFrames = 0;
    this.fpsTime = 0;
    this.lastFrame = performance.now();

    this.net = new Multiplayer(this);
    this.garage = new Garage(this);
    this.campaign = 0;               // campaign level being played (0 = free ride)
    this.bindUi();
    this.applySettings();
    this.showMenu();
    OnlineScores.flush();         // send results saved while offline
    if (!this.settings.name) {
      // Every profile name is unique online, so new players get their own guest name.
      this.settings.name = `Rider${Math.floor(1000 + Math.random() * 9000)}`;
      $('playerName').value = this.settings.name;
      Store.set('settings', this.settings);
    }
    this.signIn();
    requestAnimationFrame((t) => this.loop(t));
  }

  /* --- Setup ------------------------------------------------------------- */

  bindUi() {
    const actions = {
      pause: () => this.togglePause(),
      resume: () => this.togglePause(),
      restart: () => (this.net.playing ? this.net.showLobby() : this.campaign ? this.startCampaign(this.campaign) : this.start()),
      next: () => this.startCampaign(this.campaign + 1),
      quit: () => this.showMenu(),
      save: () => this.saveScore(),
      scores: () => this.showScores(),
      online: () => this.renderOnline(),
      local: () => this.renderLocal(),
      settings: () => this.openOverlay('settings'),
      back: () => this.closeOverlay(),
      single: () => this.net.setTab('single'),
      multi: () => this.net.setTab('multi'),
      createRoom: () => this.net.open('create'),
      joinRoom: () => this.net.open('join'),
      copyInvite: () => this.net.copyInvite(),
      startMatch: () => this.net.startMatch(),
      leaveRoom: () => this.showMenu(),
      fullscreen: () => this.toggleFullscreen(),
      garage: () => this.garage.open('garage'),
      levels: () => this.garage.open('levels'),
      gtab: (b) => this.garage.setTab(b.dataset.tab),
    };

    document.addEventListener('click', (e) => {
      const button = e.target.closest('button');
      if (!button || button.dataset.key) return;
      this.sound.unlock();
      this.sound.play('click');
      button.blur();                          // keep game keys away from buttons
      actions[button.dataset.action]?.(button);
    });

    $('startForm').addEventListener('submit', (e) => {
      e.preventDefault();
      this.sound.unlock();
      if ($('startForm').dataset.tab !== 'multi') this.start();
      else this.net.open($('joinCode').value.trim() ? 'join' : 'create');
    });

    $('soundToggle').addEventListener('click', () => {
      this.settings.sound = !this.settings.sound;
      this.applySettings();
    });

    const inputs = { musicVolume: 'music', sfxVolume: 'sfx', quality: 'quality', showFps: 'fps' };
    for (const [id, key] of Object.entries(inputs)) {
      $(id).addEventListener('input', (e) => {
        const el = e.target;
        this.settings[key] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
        this.applySettings();
      });
    }

    // A crash cinematic can be skipped once the impact has played.
    const skip = () => { if (this.state === 'crashed' && this.crash.age > 1.2) this.crash.age = this.crash.duration; };
    $('game').addEventListener('pointerdown', skip);
    window.addEventListener('keydown', (e) => { if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) skip(); });

    // Restore the last-used menu choices.
    $('playerName').value = this.settings.name;
    $('playerName').onchange = () => this.signIn();
    $('location').value = this.settings.location;
    for (const name of ['road', 'difficulty']) {
      const radio = document.querySelector(`input[name="${name}"][value="${this.settings[name]}"]`);
      if (radio) radio.checked = true;
    }

    window.addEventListener('resize', () => this.renderer.resize());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });
    window.addEventListener('blur', () => this.pause());
    // In fullscreen the browser keeps Esc for itself, so leaving it pauses.
    document.addEventListener('fullscreenchange', () => {
      this.renderer.resize();
      if (!document.fullscreenElement) this.pause();
    });
  }

  applySettings() {
    const s = this.settings;
    $('musicVolume').value = s.music;
    $('sfxVolume').value = s.sfx;
    $('quality').value = s.quality;
    $('showFps').checked = s.fps;
    $('soundToggle').textContent = s.sound ? 'ON' : 'OFF';
    $('soundToggle').setAttribute('aria-pressed', String(s.sound));
    $('fps').style.visibility = s.fps ? 'visible' : 'hidden';
    $('app').classList.toggle('low', s.quality === 'low');
    if (this.appliedQuality !== s.quality) {
      this.appliedQuality = s.quality;
      this.renderer.setQuality(s.quality);
    }
    this.sound.applyVolumes();
    Store.set('settings', s);
  }

  toggleFullscreen() {
    const request = document.fullscreenElement
      ? document.exitFullscreen()
      : $('app').requestFullscreen?.();
    request?.catch(() => {});
  }

  /* --- Screens ----------------------------------------------------------- */

  show(...visible) {
    for (const id of ['menu', 'lobby', 'pause', 'gameover', 'leaderboard', 'settings', 'garage']) {
      $(id).classList.toggle('hidden', !visible.includes(id));
    }
    $('hud').classList.toggle('hidden', !(this.state === 'playing' || this.state === 'paused'));
    $('touch').classList.toggle('hidden', !(this.state === 'playing' && matchMedia('(pointer: coarse)').matches));
  }

  openOverlay(id) {
    this.returnTo = ['menu', 'lobby', 'pause', 'gameover', 'garage'].find((s) => !$(s).classList.contains('hidden')) || 'menu';
    this.show(id);
  }

  closeOverlay() { this.show(this.returnTo || 'menu'); }

  /** Reset the world. Used by the menu backdrop and by every new run. */
  resetWorld(road, difficulty, location, weather) {
    this.roadKey = road;
    this.difficultyKey = difficulty;
    this.menuOpen = false;
    const road_ = CONFIG.roads[road];
    CONFIG.dividers = [];
    for (let i = 0; i < road_.directions.length - 1; i++) {
      if (road_.directions[i] && road_.directions[i + 1]) CONFIG.dividers.push((CONFIG.lanes[i] + CONFIG.lanes[i + 1]) / 2);
    }
    CONFIG.roadHalf = road_.half ?? 7.4;           // narrow roads shrink the drivable width
    this.env = new Environment(weather, road_.scenery ?? location);
    // The chosen vehicle sets the bike's size, the camera distance and the engine voice.
    const veh = this.vehicleDef = Account.vehicle;
    const spec = Account.spec;
    const car = veh.kind === 'car';
    Object.assign(CONFIG.bike, car ? { width: VEHICLE_TYPES[veh.body].w - 0.1, length: VEHICLE_TYPES[veh.body].len } : { width: 0.75, length: 2.0 });
    CONFIG.camBack = car ? 9.5 : 6.5;
    CONFIG.camHeight = car ? 3.3 : 2.7;
    this.sound.setVehicle(veh.engine);
    if (car && typeof Showroom !== 'undefined') Showroom.warm(veh);   // pre-render the car sprite once
    this.player = new Player(spec);
    this.playerCar = car ? { type: veh.body, w: CONFIG.bike.width, len: CONFIG.bike.length, color: veh.color, x: 0, dir: 1,
      lane: 2, targetLane: 2, signalTimer: 0, braking: false, hp: 5, maxHp: 5, pursuing: false, shotAt: false } : null;
    this.camera = new Camera(this.player.x);
    this.effects = new Effects();
    this.city = new City(this.env.sceneryKey === 'city');
    this.police = new PoliceChase();
    this.weapons = new Weapons('pistol', spec.magazine);
    this.vehicleList = [];
    this.targetList = [];
    this.taken = 0;                               // bullets that hit me (shared world)
    this.crash = null;
    this.traffic = new Traffic(road, CONFIG.difficulty[difficulty]);
    this.traffic.obstacles = this.police.blockers;
    this.traffic.prefill();
    this.distance = 0;
    this.time = 0;
    this.countdown = 0;
    this.stats = { score: 0, overtakes: 0, nearMisses: 0, maxSpeed: 0, chases: 0, redLights: 0, pedestriansHit: 0, escapes: 0, destroyed: 0 };
    this.input.keys.clear();
    $('popups').replaceChildren();
    $('countdown').replaceChildren();
    $('app').classList.remove('nitro', 'chased', 'crashing');
    for (const id of ['flash', 'warning']) $(id).classList.remove('hit', 'graze', 'amber', 'show');
  }

  showMenu() {
    this.net.leave();             // the main menu is outside any room
    this.state = 'menu';
    this.sound.setPlaying(false);
    this.resetWorld('twoway', 'easy');
    this.setMatchUi(false);
    this.show('menu');
  }

  /** The room's waiting screen, with the road rolling behind it. */
  toLobby() {
    this.state = 'menu';
    this.sound.setPlaying(false);
    this.resetWorld('twoway', 'easy');
    this.setMatchUi(false);
    this.show('lobby');
  }

  /** Remember what is selected on the menu. */
  saveChoices() {
    const form = new FormData($('startForm'));
    Object.assign(this.settings, {
      name: $('playerName').value.trim(),
      road: form.get('road'),
      difficulty: form.get('difficulty'),
      location: $('location').value,
    });
    Store.set('settings', this.settings);
    this.playerName = this.settings.name || 'Rider';
  }

  /** Buttons and HUD pieces that differ in a two-player match. */
  setMatchUi(inMatch) {
    $('app').classList.toggle('match', inMatch);
    $('againBtn').textContent = inMatch ? 'Back to Room' : 'Play Again';
    $('nextBtn').classList.add('hidden');
    $('againBtn').disabled = inMatch;
    $('matchResult').replaceChildren();
  }

  start() {
    if (($('playerName').value.trim() || 'Rider').slice(0, 14) !== Account.name) {
      this.signIn().then(() => this.start());          // a different name has its own profile
      return;
    }
    this.saveChoices();
    this.campaign = 0;
    this.setMatchUi(false);
    this.run(this.settings.road, this.settings.difficulty, this.settings.location);
  }

  /** Sign in (or switch) to the profile for the name on the menu. */
  async signIn() {
    const name = ($('playerName').value.trim() || this.settings.name || 'Rider').slice(0, 14);
    if (name === Account.name && Account.profile) return;
    const reply = await Account.login(name);
    this.garage.say(reply.ok ? '' : reply.error);
    if (!reply.ok) $('menuStatus').textContent = `${reply.error} Choose another name.`;
    this.refreshMenu();
  }

  /** Wallet line on the menu, and lock roads the player has not reached yet. */
  refreshMenu() {
    const p = Account.profile;
    $('menuLevel').textContent = `Lv ${Account.level}`;
    $('menuCoins').textContent = p ? p.coins.toLocaleString() : '0';
    $('menuVehicle').textContent = Account.vehicle.name;
    let moved = false;
    for (const input of document.querySelectorAll('input[name="road"]')) {
      const need = CATALOG.ROAD_LEVEL[input.value] ?? 1;
      const locked = need > Account.level;
      input.disabled = locked;
      const label = input.nextElementSibling;
      label.title = locked ? `Unlocks at level ${need}` : '';
      label.dataset.lock = locked ? `Lv ${need}` : '';
      if (locked && input.checked) moved = true;
    }
    if (moved) document.querySelector('input[name="road"]:not(:disabled)').checked = true;
  }

  /** Start campaign level `n` with its own road, weather and goal. */
  startCampaign(n) {
    const def = CATALOG.level(n);
    this.saveChoices();
    this.campaign = n;
    this.setMatchUi(false);
    this.run(def.road, def.difficulty, 'random', def.weather);
  }

  /** Infinite mode: ride as far as you can on the menu's road. */
  startInfinite() { this.start(); }

  /** Progress toward the campaign goal, shown while playing. */
  goalProgress(def) {
    return { distance: this.distance, overtakes: this.stats.overtakes, nearMisses: this.stats.nearMisses,
      score: this.stats.score, topSpeed: this.stats.maxSpeed, kills: this.stats.destroyed, escapes: this.stats.escapes }[def.goal];
  }

  updateGoal() {
    const box = $('goal');
    box.classList.toggle('hidden', !this.campaign);
    if (!this.campaign) return;
    const def = CATALOG.level(this.campaign);
    const have = this.goalProgress(def);
    const done = have >= def.target;
    const text = `Level ${this.campaign}: ${def.text} — ${done ? 'GOAL REACHED' : `${Math.floor(have)} / ${def.target}`}`;
    if (text === this.goalText) return;
    this.goalText = text;
    box.classList.toggle('done', done);
    box.textContent = text;
  }

  /** Begin a multiplayer match with the host's settings and a common seed. */
  startMatch(match, slot) {
    const { mode, road, difficulty, location } = match.settings;
    const pickBy = (object, n) => Object.keys(object)[n % Object.keys(object).length];
    const place = SCENERY[location] ? location : pickBy(SCENERY, match.seed >>> 8);
    this.playerName = $('playerName').value.trim() || 'Rider';
    this.campaign = 0;
    this.setMatchUi(true);
    this.run(CONFIG.roads[road] ? road : 'twoway', CONFIG.difficulty[difficulty] ? difficulty : 'medium',
      place, pickBy(WEATHER, match.seed >>> 3));
    this.countdown = Math.max(0.001, this.net.untilStart());
    if (mode !== 'shared') return;
    // One world: identical traffic; local-only extras are switched off.
    this.traffic = new SharedTraffic(this.roadKey, CONFIG.difficulty[this.difficultyKey], match.seed, () => this.net.time());
    this.traffic.obstacles = this.police.blockers;
    this.traffic.prefill();
    // Signals and police are local: running a red light or shooting still sends YOUR police.
    this.city = new City(this.env.sceneryKey === 'city');
    this.player.x = CONFIG.lanes[START_LANES[slot]] + (slot === 4 ? 0.9 : 0);
    this.camera = new Camera(this.player.x);
  }

  run(road, difficulty, location, weather) {
    this.resetWorld(road, difficulty, location, weather);
    this.state = 'playing';
    this.countdown = 2.99;
    this.countShown = null;
    document.activeElement?.blur();
    this.goalText = null;
    $('earned').textContent = '';
    this.show();
    this.hud.set('hudName', this.playerName);
    this.hud.set('hudRoad', CONFIG.roads[this.roadKey].label);
    this.hud.set('hudEnv', `${this.env.label} · ${CONFIG.difficulty[this.difficultyKey].label}`);
    this.hud.update(this);
    this.updateGoal();
    this.sound.setPlaying(true);
  }

  pause() {
    if (this.state !== 'playing' || this.net.playing) return;   // a match never stops
    this.state = 'paused';
    this.input.keys.clear();
    this.sound.setPlaying(false);
    $('app').classList.remove('chased');          // stop the strobe while paused
    this.show('pause');
  }

  togglePause() {
    // Esc first closes any open settings or leaderboard overlay.
    if (!$('settings').classList.contains('hidden') || !$('leaderboard').classList.contains('hidden')) {
      this.closeOverlay();
    } else if (this.state === 'playing' && this.net.playing) {
      this.menuOpen = !this.menuOpen;            // menu over a running race
      this.input.keys.clear();
      this.show(...(this.menuOpen ? ['pause'] : []));
    } else if (this.state === 'playing') {
      this.pause();
    } else if (this.state === 'paused') {
      this.state = 'playing';
      this.sound.setPlaying(true);
      this.show();
    }
  }

  gameOver(victory = false) {
    this.state = 'over';
    this.victory = victory;
    this.sound.setPlaying(false);
    const { stats } = this;
    this.result = {
      runId: OnlineScores.newRunId(),
      username: this.playerName,
      score: stats.score,
      distance: Math.round(this.finalDistance),
      time: Math.floor(this.time),
      maxSpeed: Math.round(stats.maxSpeed),
      overtakes: stats.overtakes,
      nearMisses: stats.nearMisses,
      chases: stats.chases,
      redLights: stats.redLights,
      pedestriansHit: stats.pedestriansHit,
      escapes: stats.escapes,
      kills: stats.destroyed,
      vehicle: this.vehicleDef.id,
      level: this.campaign,
      road: CONFIG.roads[this.roadKey].label,
      difficulty: CONFIG.difficulty[this.difficultyKey].label,
    };
    const levelDef = this.campaign ? CATALOG.level(this.campaign) : null;
    $('overTitle').textContent = victory ? `Level ${this.campaign} complete!` : 'Game Over';
    $('overTitle').className = victory ? 'win' : 'danger';
    $('deathCause').textContent = victory ? levelDef.text : this.deathCause;
    $('againBtn').textContent = this.net.playing ? 'Back to Room' : this.campaign ? 'Retry level' : 'Play Again';
    $('nextBtn').classList.toggle('hidden', !victory || this.campaign >= CATALOG.LEVEL_COUNT);
    $('nextBtn').disabled = true;
    $('nextBtn').textContent = 'Next level ▶';
    const rows = [
      ['Player', this.result.username], ['Road type', this.result.road],
      ['Distance', formatDistance(this.finalDistance)], ['Time', formatTime(this.time)],
      ['Maximum speed', `${this.result.maxSpeed} km/h`], ['Vehicles overtaken', stats.overtakes],
      ['Near misses', stats.nearMisses], ['Difficulty', this.result.difficulty],
      ['Police chases', `${stats.chases} (${stats.escapes} escaped)`],
      ['Shots / hits / destroyed', `${this.weapons.stats.shots} / ${this.weapons.stats.hits} / ${stats.destroyed}`],
      ['Red lights / people hit', `${stats.redLights} / ${stats.pedestriansHit}`],
    ];
    $('results').replaceChildren(...rows.map(([label, value], i) => {
      const wrap = createElement('div');
      wrap.style.animationDelay = `${0.15 + i * 0.05}s`;
      wrap.append(createElement('dt', label), createElement('dd', value));
      return wrap;
    }));
    this.scoreShown = 0;
    $('finalScore').textContent = '0';
    $('app').classList.remove('crashing');
    this.show('gameover');

    // Keep a copy on this device, then send it to the online board.
    const local = Leaderboard.add({ ...this.result, name: this.result.username });
    this.localRank = local.stored ? local.rank : -1;
    this.saveScore();
    this.reportRun();
    this.net.finish(this.result);
  }

  /** Pay out coins and XP for the finished run and show what was earned. */
  async reportRun() {
    const line = $('earned');
    line.textContent = 'Counting your coins…';
    const run = { ...this.result };
    const reply = await Account.report(run);
    if (this.result !== undefined && this.result.runId !== run.runId) return;     // a newer run began
    if (!reply.ok) {
      line.textContent = reply.queued ? 'Offline: your coins will be added when the server is back.' : `Coins not added: ${reply.error}`;
      return;
    }
    const { earned = { coins: 0, xp: 0 } } = reply;
    const parts = [`+${earned.coins} coins`, `+${earned.xp} XP`];
    if (reply.levelDone) parts.push(`LEVEL ${run.level} COMPLETE`);
    else if (run.level) parts.push(`Level ${run.level} goal not reached`);
    if (reply.levelUp) parts.push(`LEVEL UP → ${reply.levelUp}`);
    for (const id of reply.achievements ?? []) parts.push(`★ ${CATALOG.ACHIEVEMENTS.find((a) => a.id === id).name}`);
    line.textContent = parts.join(' · ');
    line.classList.toggle('reward', earned.coins > 0);
    this.refreshMenu();
    if (this.victory && this.state === 'over' && run.level === this.campaign) {
      const next = run.level + 1, p = Account.profile;
      if (next <= CATALOG.LEVEL_COUNT && p) {
        const open = CATALOG.levelUnlocked(p, next);
        $('nextBtn').disabled = !open;
        $('nextBtn').textContent = open ? `Next level ${next} ▶` : `Level ${next}: reach player level ${CATALOG.level(next).needLevel}`;
      }
    }
  }

  /** Upload the last result; the button reports progress and offers a retry. */
  async saveScore() {
    const button = $('saveBtn'), status = $('saveStatus');
    const result = this.result;
    if (!result) return;
    button.disabled = true;
    button.textContent = 'Saving…';
    status.textContent = 'Uploading your result…';
    const reply = await OnlineScores.save(result);
    if (this.result !== result) return;            // a newer run has finished
    if (reply.ok) {
      button.textContent = 'Saved';
      status.textContent = reply.rank ? `Online rank #${reply.rank}` : 'Saved online (outside the top 100).';
    } else {
      button.disabled = !reply.retry;
      button.textContent = reply.retry ? 'Retry Save' : 'Saved Locally';
      status.textContent = `${reply.message} Your score is kept on this device.`;
    }
  }

  showScores() {
    this.openOverlay('leaderboard');
    if (OnlineScores.available) this.renderOnline();
    else this.renderLocal('Open the hosted game to see the online board.');
  }

  setScoreTab(tab, message) {
    this.scoreTab = tab;
    for (const button of document.querySelectorAll('.tabs button')) {
      button.setAttribute('aria-selected', String(button.dataset.action === tab));
    }
    $('scoreStatus').textContent = message;
  }

  async renderOnline() {
    this.setScoreTab('online', 'Loading…');
    this.renderScores([], -1, 'Loading…');
    const reply = await OnlineScores.top();
    if (this.scoreTab !== 'online') return;          // user switched tabs meanwhile
    if (!reply.ok) {
      this.renderLocal(`${reply.message} Showing this device's scores.`);
      return;
    }
    this.setScoreTab('online', '');
    this.renderScores(reply.scores, -1, 'No online scores yet. Be the first!');
  }

  renderLocal(message = '') {
    this.setScoreTab('local', message);
    this.renderScores(Leaderboard.all(), this.localRank ?? -1, 'No scores yet. Finish a run.');
  }

  renderScores(list, highlight, emptyText) {
    const known = (value, format) => (value === undefined ? '—' : format(value));
    const rows = list.map((e, i) => {
      const tr = createElement('tr', undefined, i === highlight ? 'fresh' : '');
      const cells = [
        i + 1, e.username ?? e.name, e.score, formatDistance(e.distance), known(e.time, formatTime),
        known(e.maxSpeed, String), known(e.chases, String), e.road, e.difficulty,
      ];
      tr.append(...cells.map((value) => createElement('td', value)));
      return tr;
    });
    if (!rows.length) {
      const tr = createElement('tr');
      const td = createElement('td', emptyText, 'empty');
      td.colSpan = 9;
      tr.append(td);
      rows.push(tr);
    }
    $('scoreRows').replaceChildren(...rows);
  }

  /* --- Rules ------------------------------------------------------------- */

  get level() { return clamp(this.distance / CONFIG.rampDistance, 0, 1); }

  updateCountdown(dt) {
    // In a match both browsers count down to the same server moment.
    this.countdown = this.net.playing ? this.net.untilStart() : this.countdown - dt;
    const label = this.countdown > 0 ? String(Math.ceil(this.countdown)) : 'GO';
    if (label !== this.countShown) {
      this.countShown = label;
      const span = document.createElement('span');
      span.textContent = label;
      span.addEventListener('animationend', () => span.remove());
      $('countdown').replaceChildren(span);
      this.sound.play(label === 'GO' ? 'ready' : 'click');
    }
  }

  updateRun(dt) {
    const { player, input } = this;
    if (this.countdown > 0) {
      this.updateCountdown(dt);
      this.sound.updateEngine(player.kmh, false);
      return;
    }

    this.time += dt;
    if (input.down('ShiftLeft') && player.startNitro()) {
      this.sound.play('nitro');
      this.effects.shake = 10;
    }
    player.update(dt, input);
    const before = this.distance;
    this.distance += player.speed * dt;
    this.stats.maxSpeed = Math.max(this.stats.maxSpeed, player.kmh);

    this.traffic.update(dt, player, this.level, this.city, this.distance);
    for (const offence of this.city.update(dt, this.distance, before, player)) this.commit(offence);
    if (this.state !== 'playing') return;
    const event = this.police.update(dt, player, this.traffic);
    if (event === 'escaped') this.escaped();
    else if (event === 'roadblock') {
      this.sound.play('alert');
      this.hud.warn('ROADBLOCK AHEAD!', 'Find the open lane');
    }
    this.weapons.update(dt, this, input.down('Space') || input.down('KeyF'));
    this.checkIncoming();
    if (this.state !== 'playing') return;
    this.checkTraffic();
    if (this.state !== 'playing') return;
    if (this.campaign && this.goalProgress(CATALOG.level(this.campaign)) >= CATALOG.level(this.campaign).target) {
      this.finalDistance = this.distance;
      this.sound.play('bonus');
      this.gameOver(true);                         // level goal reached: show the reward screen
      return;
    }

    this.emitRideParticles(dt);
    this.emitDamageSmoke(dt);
    this.camera.follow(player, dt);
    this.effects.update(dt, player.speed);
    this.sound.updateEngine(player.kmh, player.nitroActive);
    this.sound.updateSiren(this.police.active ? clamp(1 - this.police.gap / 110, 0.12, 1) : 0);
    $('app').classList.toggle('nitro', player.nitroActive);
    if (this.police.heli) {
      this.rotorTimer = (this.rotorTimer ?? 0) - dt;
      if (this.rotorTimer <= 0) { this.sound.play('rotor'); this.rotorTimer = 0.11; }
    }
  }

  /** Exhaust, tyre smoke under hard braking, and spray in the rain. */
  emitRideParticles(dt) {
    const { player, effects } = this;
    const rear = { x: player.x, z: -0.8, vz: player.speed * 0.8 };
    if (Math.random() < dt * (player.nitroActive ? 40 : 10)) {
      effects.emit('exhaust', 1, { ...rear, x: player.x + pick([-0.22, 0.22]), y: 0.5, spread: 0.2 });
    }
    if (player.braking && player.kmh > 70 && Math.random() < dt * 30) effects.emit('smoke', 1, { ...rear, spread: 0.4 });
    if (player.condition < 50 && Math.random() < dt * (player.condition < 25 ? 22 : 9)) {
      effects.emit('smoke', 1, { ...rear, x: player.x, y: 0.7, z: 0.6, spread: 0.25 });
    }
    if (this.env.weatherKey === 'rain' && Math.random() < dt * player.kmh * 0.12) {
      effects.emit('exhaust', 1, { ...rear, y: 0.15, vy: 0.8, spread: 0.7 });
    }
  }

  /** Collisions, near misses and overtakes for every vehicle. */
  checkTraffic() {
    const { player } = this;
    for (const car of this.vehicles()) {
      const touch = (car.len + CONFIG.bike.length) / 2;
      const gap = Math.abs(car.x - player.x) - (car.w + CONFIG.bike.width) / 2;
      const hit = classifyCollision(car.prevZ, car.prevGap, car.z, gap, touch);
      if (Math.abs(car.z) < touch) car.minGap = Math.min(car.minGap, gap);
      if (hit) this.collide(car, hit);
      // Still overlapping a vehicle (for example it drifted onto the lane line
      // beside you): keep pushing apart so nobody can ride through anybody.
      else if (gap < -0.02 && Math.abs(car.z) < touch - 0.3) this.shove(car);
      if (this.state !== 'playing') return;
      car.prevZ = car.z;
      car.prevGap = Math.abs(car.x - player.x) - (car.w + CONFIG.bike.width) / 2;
      if (car.pursuing) continue;                 // the police car scores nothing

      // A warning horn from vehicles you are bearing down on.
      if (!car.honked && car.z > touch && car.z < 28 && gap < 0 && player.kmh > 90) {
        car.honked = true;
        if (Math.random() < 0.6) this.sound.play('horn');
      }

      if (car.z > touch) car.wasAhead = true;
      else if (car.z < -touch && car.wasAhead && !car.passed) {
        car.passed = true;
        this.awardOvertake(car);
      }
    }
  }

  /**
   * Push the bike and a vehicle apart sideways. The bike moves; if the road
   * edge stops it, the vehicle gives way (except in the shared world, where
   * traffic is fixed by the seed and only the bike may move).
   */
  shove(car) {
    const { player } = this;
    const away = Math.sign(player.x - car.x) || 1;
    const clearance = (car.w + CONFIG.bike.width) / 2 + 0.06;
    const edge = CONFIG.roadHalf - 0.7;
    player.x = clamp(car.x + away * clearance, -edge, edge);
    if (!this.net.shared && Math.abs(player.x - car.x) < clearance) car.x = player.x - away * clearance;
    player.vx = away * 3.5;
  }

  /** Front hits are fatal; side and rear hits damage the bike. */
  collide(car, kind) {
    const { player, effects } = this;
    if (kind === 'front') {
      this.die(car, car.dir < 0 ? 'Head-on collision' : 'Front collision');
      return;
    }

    const away = Math.sign(player.x - car.x) || 1;
    const touch = (car.len + CONFIG.bike.length) / 2;
    const policeNearby = this.traffic.cars.some((c) => c.type === 'police' && Math.abs(c.z) < 60);
    car.passed = true;                            // no points for a bumped car
    if (kind === 'side') {
      this.shove(car);
      // Still leaning on the same vehicle: bounce off without more damage.
      if (this.time < car.graceUntil) return;
    } else {
      car.z = -touch - 0.15;
      car.speed = Math.min(car.speed, player.speed * CONFIG.damage.rear.keepSpeed * 0.8);
    }

    car.graceUntil = this.time + 1.5;
    const destroyed = player.damage(CONFIG.damage[kind]);
    effects.emit('spark', kind === 'side' ? 30 : 18, {
      x: player.x - (kind === 'side' ? away * 0.45 : 0), y: 0.6,
      z: kind === 'side' ? 0 : -1, vz: player.speed * 0.8, vy: 1.5, spread: 3.5,
    });
    effects.shake = kind === 'side' ? 14 : 10;
    this.flash('graze');
    this.sound.play('damage');
    this.hud.warn(kind === 'side' ? 'SIDE IMPACT' : 'REAR-ENDED', `Bike condition ${player.condition}%`);

    if (car.pursuing) this.police.backOff(player, car);
    if (destroyed) this.die(car, 'Bike destroyed by damage');
    // Hitting a police car, or crashing about in front of one, is an offence.
    else if (kind === 'side' && !car.pursuing && (car.type === 'police' || policeNearby)) this.commit('reckless');
  }

  /** Every vehicle on the road: traffic, patrol cars and roadblock cars (one reused list). */
  vehicles() {
    const list = this.vehicleList;
    list.length = 0;
    for (const c of this.traffic.cars) list.push(c);
    for (const c of this.police.cars) list.push(c);
    for (const c of this.police.blockers) list.push(c);
    return list;
  }

  /** What a bullet can hit: other riders in a shared world, otherwise vehicles. */
  targets() {
    if (!this.net.shared) return this.vehicles();
    const list = this.targetList;                  // shared world: rivals first, then everything on the road
    list.length = 0;
    for (const r of this.net.rivalTargets()) list.push(r);
    for (const v of this.vehicles()) list.push(v);
    return list;
  }

  /** A bullet reached `target`: damage it and apply the consequences. */
  onBulletHit(target, bullet) {
    const { effects, sound, stats } = this;
    const dir = target.dir || 1;
    effects.emit('spark', 8, { x: bullet.x, y: 0.9, z: target.z - target.len / 2, vz: (target.speed || 0) * dir, spread: 3 });
    sound.play('hit');
    if (target.rival) {
      this.weapons.rivalHits[target.slot] = (this.weapons.rivalHits[target.slot] || 0) + 1;
      this.hud.popup('HIT', 'close', this.renderer.W / 2, this.renderer.H * 0.4);
      return;
    }

    target.hp--;
    const first = !target.shotAt;
    target.shotAt = true;
    const police = target.type === 'police';
    if (police) this.police.provoke();
    if (first && !this.police.active) this.commit(police ? 'assault' : 'shooting');
    if (target.hp > 0) return;

    target.dead = true;
    this.weapons.stats.kills++;
    stats.destroyed++;
    stats.score += 150;
    this.hud.popup('DESTROYED +150', 'perfect', this.renderer.W / 2, this.renderer.H * 0.4);
    if (police || this.police.blockers.includes(target)) this.police.destroy(target);
    else {
      this.traffic.cars.splice(this.traffic.cars.indexOf(target), 1);
      if (this.police.active) this.commit('shooting');     // wrecking a civilian adds a star
    }
    this.weapons.explode(target, this);
  }

  /** Bullets from other riders (shared world): three hits and you are down. */
  checkIncoming() {
    if (!this.net.playing) return;
    const total = this.net.hitsOnMe();
    while (this.taken < total && this.state === 'playing') {
      this.taken++;
      const { player, effects } = this;
      effects.emit('spark', 14, { x: player.x, y: 0.7, z: 0, vz: player.speed, vy: 1, spread: 2.5 });
      effects.shake = 12;
      this.sound.play('damage');
      this.flash('hit');
      player.condition = Math.max(0, 100 - this.taken * Math.ceil(100 / HEALTH.motorcycle));
      if (this.taken >= HEALTH.motorcycle) this.die({ x: player.x - 1 }, 'Shot down');
      else this.hud.warn('YOU WERE SHOT', `${HEALTH.motorcycle - this.taken} more and you are down`);
    }
  }

  /** Smoke and flames from vehicles that have taken several bullets. */
  emitDamageSmoke(dt) {
    for (const car of this.vehicles()) {
      const stage = damageStage(car);
      if (stage < 2 || car.z > 160 || car.z < -25) continue;
      if (Math.random() > dt * (stage === 2 ? 8 : 24)) continue;
      this.effects.emit(stage === 3 && Math.random() < 0.4 ? 'fire' : 'smoke', 1, {
        x: car.x, y: 1.0, z: car.z + (car.dir > 0 ? 1 : -1) * car.len * 0.3,
        vz: (car.speed || 0) * car.dir, vy: 1, spread: 0.3,
      });
    }
  }

  flash(name) {
    const flash = $('flash');
    flash.classList.remove('hit', 'graze', 'amber');
    restartAnimation(flash, name);
  }

  /** An illegal act: record it and send the police. */
  commit(offence) {
    const { player, stats } = this;
    const title = { redLight: 'RED LIGHT!', pedestrian: 'PEDESTRIAN HIT!', reckless: 'RECKLESS RIDING!',
      shooting: 'SHOTS FIRED!', assault: 'ATTACKING POLICE!' }[offence];
    if (offence === 'redLight') stats.redLights++;
    if (offence === 'pedestrian') {
      stats.pedestriansHit++;
      const destroyed = player.damage(CONFIG.damage.pedestrian);
      this.flash('amber');
      this.effects.shake = 12;
      this.sound.play('damage');
      if (destroyed) {
        this.die({ x: player.x - 1 }, 'Bike destroyed by damage');
        return;
      }
    }
    if (this.police.alert(this.traffic, player)) stats.chases++;
    this.sound.play('alert');
    this.hud.warn(title, `Wanted level ${this.police.wanted} · Police are after you`);
  }

  escaped() {
    this.stats.escapes++;
    this.stats.score += PURSUIT.escapeBonus;
    this.sound.play('bonus');
    this.hud.popup(`ESCAPED +${PURSUIT.escapeBonus}`, 'close', this.renderer.W / 2, this.renderer.H * 0.45);
  }

  /** The single life is over: play the wipe-out, then show the results. */
  die(car, cause) {
    this.state = 'crashed';
    this.finalDistance = this.distance;           // the wipe-out does not count
    this.deathCause = cause;
    this.player.condition = 0;
    this.player.nitroTimer = 0;
    this.crash = this.playerCar ? new CarCrash(this, car) : new CrashSequence(this, car);
    this.sound.setPlaying(false);
    this.sound.play('crash');
    this.flash('hit');
    this.input.keys.clear();
    $('popups').replaceChildren();
    $('warning').classList.remove('show');
    $('app').classList.remove('nitro', 'chased');
    $('app').classList.add('crashing');           // letterbox + "WRECKED"
    this.show();
  }

  awardOvertake(car) {
    const { player, stats, renderer } = this;
    let points = CONFIG.score.overtake;
    let label = `+${points}`;
    let kind = '';

    if (car.minGap < CONFIG.nearMiss.perfect) {
      points += CONFIG.score.perfect;
      label = `PERFECT NEAR MISS +${points}`;
      kind = 'perfect';
    } else if (car.minGap < CONFIG.nearMiss.close) {
      points += CONFIG.score.close;
      label = `CLOSE +${points}`;
      kind = 'close';
    }
    stats.score += points;
    stats.overtakes++;
    if (kind) stats.nearMisses++;
    this.sound.play(kind ? 'bonus' : 'score');

    if (!player.nitroActive && !player.nitroReady) {
      player.nitroCharge++;
      if (player.nitroReady) {
        this.sound.play('ready');
        this.hud.popup('NITRO READY', 'perfect', renderer.W / 2, renderer.H * 0.3);
      }
    }

    const side = Math.sign(car.x - player.x) || 1;
    const x = clamp(renderer.W / 2 + side * renderer.W * 0.17, 120, renderer.W - 120);
    this.hud.popup(label, kind, x, renderer.H * (0.5 + rand(-0.03, 0.03)));
  }

  /* --- Main loop --------------------------------------------------------- */

  loop(now) {
    const elapsed = (now - this.lastFrame) / 1000;
    const dt = clamp(elapsed, 0, 0.05);     // avoid huge jumps after tab switches
    this.lastFrame = now;

    let simDt = this.state === 'paused' ? 0 : dt;
    if (this.state === 'playing') {
      // Fixed sub-steps keep physics and collisions stable on slow frames.
      const steps = Math.max(1, Math.ceil(dt * 60 - 0.2));
      for (let i = 0; i < steps && this.state === 'playing'; i++) this.updateRun(dt / steps);
      this.hud.update(this);
    } else if (this.state === 'menu') {
      // Attract mode: the road rolls by behind the menu.
      this.distance += this.player.speed * dt;
      this.player.kmh = 90;
      this.traffic.update(dt, this.player, 0, this.city, this.distance);
      this.camera.follow(this.player, dt);
    } else if (this.state === 'crashed' || (this.state === 'over' && this.crash)) {
      simDt = this.crash.update(dt, this);        // slow motion lives here
      if (this.state === 'crashed' && this.crash.done) this.gameOver();
    }
    if (this.state === 'over' && this.result && this.scoreShown < this.result.score) {
      this.scoreShown = Math.min(this.result.score, this.scoreShown + Math.ceil(this.result.score * dt * 1.4));
      $('finalScore').textContent = this.scoreShown;
    }
    this.clock += simDt;
    this.net.update(dt);

    this.renderer.render(this, dt);
    this.renderer.post(this);

    this.fpsFrames++;
    this.fpsTime += elapsed;
    if (this.fpsTime >= 0.5) {
      this.hud.set('fps', `${Math.round(this.fpsFrames / this.fpsTime)} FPS`);
      this.fpsFrames = this.fpsTime = 0;
    }
    requestAnimationFrame((t) => this.loop(t));
  }
}

/* Boot. `window.motoRush` is handy for debugging from the console. */
window.motoRush = new Game();
