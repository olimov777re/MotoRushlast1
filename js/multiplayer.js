/* ==========================================================================
   Multiplayer for up to five riders.

   duel    each rider has their own world; results are compared and added up.
   shared  one road: everyone sees the same traffic and each other. Traffic is a
           pure function of (seed, match time), so nothing about it needs to
           be sent over the network. Riders pass through each other.
   ========================================================================== */
'use strict';

const MODE_NAMES = { duel: 'Separate Worlds', shared: 'Shared World' };
const RIVAL_COLORS = [          // one look per seat; seat 0 is the host
  { fairing: '#ff7a14', helmet: '#19d3ff' }, { fairing: '#b44dff', helmet: '#ff3d9a' },
  { fairing: '#2ecc71', helmet: '#f1c40f' }, { fairing: '#e74c3c', helmet: '#ecf0f1' },
  { fairing: '#3498db', helmet: '#e67e22' },
];
const START_LANES = [2, 3, 1, 0, 2];

/** Small repeatable random number in 0..1 for a set of integers. */
function seeded(seed, a, b = 0) {
  let n = (seed ^ Math.imul(a + 1013, 374761393) ^ Math.imul(b + 7, 668265263)) >>> 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/* -------------------------- Traffic for one world ------------------------- */

class SharedTraffic {
  /**
   * Each lane is an endless convoy moving at its own constant speed, so cars
   * never overlap and every browser computes identical positions.
   */
  constructor(roadKey, difficulty, seed, clock) {
    this.directions = CONFIG.roads[roadKey].directions;
    this.seed = seed;
    this.clock = clock;                 // seconds since the match started
    this.cars = [];
    this.obstacles = [];                 // roadblock cars (local police)
    this.byKey = new Map();
    this.timer = 0;
    this.spacing = 42 + difficulty.interval * 45;        // metres between cars
    this.laneSpeed = this.directions.map((dir, lane) => {
      const kmh = dir > 0 ? 52 + seeded(seed, lane) * 38 : 32 + seeded(seed, lane) * 30;
      return kmh * difficulty.speed / 3.6 * dir;
    });
  }

  prefill() { this.place(0); }

  build(lane, k) {
    const entries = Object.entries(VEHICLE_TYPES);
    let roll = seeded(this.seed, k, lane) * entries.reduce((sum, [, t]) => sum + t.weight, 0);
    const [type, spec] = entries.find(([, t]) => (roll -= t.weight) <= 0) || entries[0];
    const car = new Vehicle(type, lane, this.directions[lane], 999, 1);
    car.color = spec.colors[Math.floor(seeded(this.seed, k, lane + 20) * spec.colors.length)];
    car.speed = car.cruise = Math.abs(this.laneSpeed[lane]);
    return car;
  }

  /** Create, move and retire the cars around `distance`. */
  place(distance) {
    const time = Math.max(0, this.clock());
    const live = new Set();
    this.directions.forEach((dir, lane) => {
      if (!dir) return;                          // no lane here on narrow roads
      const shift = this.laneSpeed[lane] * time;
      const first = Math.floor((distance - 60 - shift) / this.spacing);
      const last = Math.ceil((distance + 430 - shift) / this.spacing);
      for (let k = first; k <= last; k++) {
        const start = k * this.spacing + seeded(this.seed, k, lane + 40) * this.spacing * 0.5 + lane * 11;
        // Leave gaps, and keep the starting line clear.
        if (seeded(this.seed, k, lane + 60) < 0.28 || (start > -70 && start < 70)) continue;
        const z = start + shift - distance;
        const key = `${lane}:${k}`;
        let car = this.byKey.get(key);
        if (!car) {
          car = this.build(lane, k);
          car.z = car.prevZ = z;
          car.wasAhead = z > 0;
          this.byKey.set(key, car);
        } else if (Math.abs(z - car.z) > 8) {        // tab was in the background
          car.prevZ = z;
          car.prevGap = -9;
        }
        car.z = z;
        live.add(key);
      }
    });
    for (const key of this.byKey.keys()) if (!live.has(key)) this.byKey.delete(key);
    // Wrecked cars stay gone, and nothing drives through a roadblock.
    this.cars = [...this.byKey.values()].filter((c) => !c.dead && !this.obstacles.some((o) =>
      Math.abs(o.x - c.x) < (o.w + c.w) / 2 + 0.3 && Math.abs(o.z - c.z) < (o.len + c.len) / 2 + 6));
  }

  update(dt, player, level, city, distance) { this.place(distance); }
}

/* ------------------------------ Match control ----------------------------- */

class Multiplayer {
  constructor(game) {
    this.game = game;
    this.link = new RoomLink({
      onRoom: (room) => this.onRoom(room),
      onState: (slot, state) => this.onState(slot, state),
      onLost: (message) => this.onLost(message),
    });
    this.clearMatch();
    this.room = null;
    this.seenMatch = null;
    this.sendTimer = 0;

    window.addEventListener('pagehide', () => this.link.leave());
    // Opening an invite link goes straight to the Join form.
    const invite = new URLSearchParams(location.search).get('room');
    if (invite) {
      $('joinCode').value = invite.toUpperCase().slice(0, 5);
      this.setTab('multi');
    }
  }

  clearMatch() {
    this.match = null;
    this.peers = new Map();       // seat → latest state of that rider
    this.final = null;
    this.sentCount = 0;
    this.winPaid = false;
  }

  get playing() { return this.match !== null; }
  get shared() { return this.match?.settings.mode === 'shared'; }
  time() { return (this.link.now() - this.match.startAt) / 1000; }
  untilStart() { return -this.time(); }
  nameOf(slot) { return this.room?.players[slot]?.name ?? `Rider ${slot + 1}`; }

  /** Riders who started this match, other than me. */
  rivals() { return this.match.roster.filter((slot) => slot !== this.link.slot); }

  /** How long ago the server last heard from a seat (ms). */
  silence(slot) { return this.room?.others.find((o) => o.slot === slot)?.silent ?? Infinity; }

  /* --- Menu and lobby ---------------------------------------------------- */

  setTab(tab) {
    $('startForm').dataset.tab = tab;
    for (const button of document.querySelectorAll('.menu-tabs button')) {
      button.setAttribute('aria-selected', String(button.dataset.action === tab));
    }
    $('menuStatus').textContent = tab === 'multi' && !OnlineScores.available
      ? 'Multiplayer works once the game is hosted (for example on Netlify).' : '';
  }

  async open(action) {
    const name = $('playerName').value.trim() || 'Rider';
    const code = $('joinCode').value.trim().toUpperCase();
    if (!OnlineScores.available) return this.setTab('multi');
    if (action === 'join' && code.length !== 5) { $('menuStatus').textContent = 'Enter the 5-character room code.'; return; }
    if (this.opening) return;
    this.opening = true;
    $('menuStatus').textContent = 'Connecting…';
    this.room = null;
    this.seenMatch = null;
    this.clearMatch();
    const reply = action === 'join' ? await this.link.join(code, name) : await this.link.create(name);
    this.opening = false;
    if (!reply.ok) { $('menuStatus').textContent = reply.message; return; }
    this.game.saveChoices();
    $('menuStatus').textContent = '';
    this.showLobby();
  }

  showLobby() {
    this.clearMatch();
    this.link.interval = 1000;
    this.link.state = null;
    this.game.toLobby();
    $('roomCode').textContent = this.link.code;
    this.renderLobby();
  }

  /** Seats that answered recently (always includes me). */
  present() {
    return [0, 1, 2, 3, 4].filter((i) => i === this.link.slot
      || (this.room?.players[i] && this.silence(i) < 12000));
  }

  renderLobby() {
    const host = this.link.slot === 0;
    const here = this.present();
    const items = [0, 1, 2, 3, 4].map((i) => {
      const who = here.includes(i) ? (i === this.link.slot ? $('playerName').value.trim() || 'Rider' : this.nameOf(i)) : null;
      const label = who ? `${who}${i === this.link.slot ? ' (you)' : ''}${i === 0 ? ' · host' : ''}` : 'Open seat';
      return createElement('li', label, who ? '' : 'empty');
    });
    $('lobbyPlayers').replaceChildren(...items);

    const ready = here.length >= 2;
    $('startMatch').classList.toggle('hidden', !host);
    $('startMatch').disabled = !ready;
    const mode = document.querySelector('input[name="mpMode"]:checked').value;
    $('lobbyStatus').textContent = !ready ? 'Send the code or the invite link to your friends (up to 5 riders).'
      : host ? `${here.length} riders ready: ${MODE_NAMES[mode]}. Press Start.`
      : 'Waiting for the host to start…';
  }

  async copyInvite() {
    const url = `${location.origin}${location.pathname}?room=${this.link.code}`;
    try {
      await navigator.clipboard.writeText(url);
      $('lobbyStatus').textContent = 'Invite link copied.';
    } catch {
      $('lobbyStatus').textContent = url;
    }
  }

  async startMatch() {
    const form = new FormData($('startForm'));
    const reply = await this.link.start({
      mode: form.get('mpMode'), road: form.get('road'),
      difficulty: form.get('difficulty'), location: $('location').value,
    });
    if (reply.ok) this.link.poke();
    else $('lobbyStatus').textContent = reply.message;
  }

  /** Called on every server sync. */
  onRoom(room) {
    this.room = room;
    if (room.match && room.match.id !== this.seenMatch) {
      this.seenMatch = room.match.id;
      // Ignore a match that was already running when we arrived.
      if (room.match.roster.includes(this.link.slot) && this.link.now() - room.match.startAt < 8000) this.begin(room.match);
    }
    if (!$('lobby').classList.contains('hidden')) this.renderLobby();
    this.renderResult();
  }

  onState(slot, state) {
    if (!this.match || state?.match !== this.match.id) return;
    const old = this.peers.get(slot);
    if (old && state.n <= old.n) return;                   // older than what we have
    const samples = old?.samples ?? [];
    samples.push({ t: state.t, s: state.s, x: state.x, lean: state.lean, kmh: state.kmh });
    while (samples.length > 10) samples.shift();
    this.peers.set(slot, { ...state, samples, shownS: old?.shownS ?? state.s, shownX: old?.shownX ?? state.x,
      shownLean: old?.shownLean ?? state.lean });
    this.renderResult();
  }

  onLost(message) {
    this.clearMatch();
    this.game.showMenu();
    this.setTab('multi');
    $('menuStatus').textContent = message;
  }

  leave() {
    this.link.leave();
    this.clearMatch();
    this.room = null;
  }

  /* --- During a match ---------------------------------------------------- */

  begin(match) {
    this.clearMatch();
    this.match = match;
    this.game.startMatch(match, this.link.slot);
  }

  snapshot() {
    const { game } = this;
    const p = game.player;
    const alive = game.state === 'playing';
    return this.final ?? {
      match: this.match.id, n: ++this.sentCount, t: +this.time().toFixed(3),
      s: +game.distance.toFixed(2), x: +p.x.toFixed(2), kmh: Math.round(alive ? p.kmh : 0), v: game.vehicleDef.id,
      lean: +p.lean.toFixed(2), score: game.stats.score, alive, sh: { ...game.weapons.rivalHits },
    };
  }

  /** The run ended: publish a final result that cannot be overwritten. */
  finish(result) {
    if (!this.match) return;
    this.final = {
      ...this.snapshot(), n: Number.MAX_SAFE_INTEGER, alive: false, kmh: 0, done: true,
      s: result.distance, score: result.score, time: result.time, overtakes: result.overtakes,
    };
    this.link.send(this.final);
    this.link.interval = 1000;
    this.link.poke();
    this.renderResult();
  }

  update(dt) {
    if (!this.match) return;
    const playing = this.game.state === 'playing' || this.game.state === 'crashed';
    this.sendTimer -= dt;
    if (playing && this.sendTimer <= 0) {
      this.sendTimer = 0.05;
      this.link.send(this.snapshot());
      // Shared worlds need quick updates so riders appear where they are.
      this.link.interval = this.shared ? 110 : 400;
    }
    for (const peer of this.peers.values()) this.smooth(peer, dt);
    if (playing) this.updateHud();
  }

  /** Other riders as bullet targets, in the same coordinates as vehicles. */
  rivalTargets() {
    const list = [];
    for (const [slot, p] of this.peers) {
      const z = p.shownS - this.game.distance;
      if (p.alive && z > -4 && z < 200) {
        list.push({ rival: true, slot, x: p.shownX, z, len: 2, w: CONFIG.bike.width, dead: false, prevZ: z, prevGap: Infinity });
      }
    }
    return list;
  }

  /** How many bullets other riders have landed on me so far. */
  hitsOnMe() {
    let total = 0;
    for (const p of this.peers.values()) total += p.sh?.[this.link.slot] || 0;
    return total;
  }

  /**
   * Show every rider slightly in the past (0.2 s), interpolating between the last
   * two updates we received. That is smooth even though updates arrive in bursts;
   * if the newest update is older than that, extrapolate with the rider's speed.
   */
  smooth(p, dt) {
    const rt = this.time() - 0.2, a = p.samples;
    let k = a.length - 1;
    while (k > 0 && a[k].t > rt) k--;
    let s, x, lean;
    if (k === a.length - 1 || a[k].t > rt) {
      const last = a[a.length - 1], ahead = p.alive ? clamp(rt - last.t, 0, 0.45) : 0;
      s = last.s + last.kmh / 3.6 * ahead; x = last.x; lean = last.lean;
    } else {
      const from = a[k], to = a[k + 1], f = clamp((rt - from.t) / Math.max(0.001, to.t - from.t), 0, 1);
      s = from.s + (to.s - from.s) * f; x = from.x + (to.x - from.x) * f; lean = from.lean + (to.lean - from.lean) * f;
    }
    const blend = 1 - Math.exp(-28 * dt);
    p.shownS = Math.abs(s - p.shownS) > 40 ? s : p.shownS + (s - p.shownS) * blend;
    p.shownX += (x - p.shownX) * blend;
    p.shownLean += (lean - p.shownLean) * blend;
  }

  /** One line per rival: name, score and (shared world) the gap to you. */
  updateHud() {
    const lines = this.rivals().map((slot) => {
      const p = this.peers.get(slot);
      const name = this.nameOf(slot);
      if (this.silence(slot) > 12000) return `${name}: lost`;
      if (!p) return `${name}: connecting…`;
      if (!p.alive) return `${name}: out · ${p.score} pts`;
      const gap = Math.round(p.shownS - this.game.distance);
      return this.shared ? `${name}: ${p.score} · ${gap >= 0 ? '▲' : '▼'}${Math.abs(gap)} m` : `${name}: ${p.score} pts · ${formatDistance(p.shownS)}`;
    });
    this.game.hud.set('rivalName', `RIVALS (${lines.length})`);
    this.game.hud.set('rivalDetail', lines.join('\n'));
  }

  addSprites(renderer, sprites) {
    if (!this.shared) return;
    for (const [slot, p] of this.peers) {
      if (!p.alive) continue;
      const z = p.shownS - this.game.distance;
      const d = CONFIG.camBack + z;
      if (d < 2.5 || z > 250) continue;
      const def = CATALOG.vehicle(p.v);
      const type = def?.kind === 'car' ? VEHICLE_TYPES[def.body] : null;
      const len = type ? type.len : CONFIG.bike.length;
      sprites.push({ d: d - len / 2, draw: () => {
        let labelY = 2.35;
        if (type) {
          const car = { type: def.body, w: type.w, len, color: def.color, x: p.shownX, dir: 1, lane: 2, targetLane: 2,
            braking: false, hp: 5, maxHp: 5, pursuing: false, shotAt: false };
          renderer.drawVehicle(car, d - len / 2);
          labelY = 2.8;
        } else {
          const bike = { x: p.shownX, lean: p.shownLean, steer: p.shownLean * 2, susp: 0, wobble: 0,
            braking: false, nitroActive: p.kmh > 230, kmh: p.kmh };
          renderer.drawBike(this.game, bike, d, RIVAL_COLORS[slot]);
        }
        const [x, y, s] = renderer.project(p.shownX, labelY, d);
        const ctx = renderer.ctx;
        ctx.font = `700 ${clamp(s * 0.28, 12, 22)}px Rajdhani, sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#000';
        ctx.fillStyle = RIVAL_COLORS[slot].helmet;
        ctx.strokeText(this.nameOf(slot), x, y);
        ctx.fillText(this.nameOf(slot), x, y);
      } });
    }
  }

  /* --- Results ----------------------------------------------------------- */

  /** The winner's coin bonus, reported once as its own small run. */
  async payWin() {
    this.winPaid = true;
    const reply = await Account.report({ runId: crypto.randomUUID(), bonusOnly: true, won: true, vehicle: Account.vehicle.id,
      distance: 0, time: 0, score: 0, maxSpeed: 0, overtakes: 0, nearMisses: 0, escapes: 0, chases: 0, kills: 0, level: 0 });
    if (!reply.ok && reply.status === 429) { setTimeout(() => { this.winPaid = false; }, 11000); return; }
    if (reply.ok) {
      $('earned').textContent = `${$('earned').textContent} · Winner bonus +${reply.earned.coins} coins`;
      this.game.refreshMenu();
    }
  }

  /** Standings of everyone in the match, shown on the game-over screen. */
  renderResult() {
    const box = $('matchResult');
    if (!this.match || !this.final || this.game.state !== 'over') return;
    const rows = [{ slot: this.link.slot, name: 'You', r: this.final, me: true }];
    for (const slot of this.rivals()) {
      const p = this.peers.get(slot);
      const done = p?.done ? p : null;
      const gone = !done && (this.silence(slot) > 20000 || !this.room?.players[slot]);
      rows.push({ slot, name: this.nameOf(slot), r: done, gone });
    }
    const finished = rows.filter((row) => row.r);
    finished.sort((a, b) => b.r.score - a.r.score || b.r.s - a.r.s);
    const waiting = rows.filter((row) => !row.r && !row.gone);

    let title = `Waiting for ${waiting.length} rider${waiting.length > 1 ? 's' : ''} to finish…`;
    if (!waiting.length) {
      const best = finished[0], tie = finished[1] && finished[1].r.score === best.r.score && finished[1].r.s === best.r.s;
      title = tie ? "It's a draw" : best.me ? 'You win!' : `${best.name} wins`;
      if (!tie && best.me && !this.winPaid) this.payWin();
    }
    const line = (row, place) => {
      const el = createElement('div', undefined, row.me ? 'me' : '');
      el.append(createElement('span', `${place ? `${place}. ` : ''}${row.name}${row.gone ? ' (left)' : ''}`),
        createElement('b', row.r ? `${row.r.score} pts` : '…'),
        createElement('small', row.r ? formatDistance(row.r.s) : ''));
      return el;
    };
    const parts = [createElement('strong', title),
      ...finished.map((row, i) => line(row, i + 1)), ...rows.filter((row) => !row.r).map((row) => line(row, 0))];
    if (finished.length > 1) {
      const total = createElement('div', undefined, 'total');
      total.append(createElement('span', 'Together'),
        createElement('b', `${finished.reduce((n, row) => n + row.r.score, 0)} pts`),
        createElement('small', formatDistance(finished.reduce((n, row) => n + row.r.s, 0))));
      parts.push(total);
    }
    box.replaceChildren(...parts);
    // A new match may only begin once everyone is done.
    $('againBtn').disabled = waiting.length > 0;
  }
}
