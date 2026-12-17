/* ==========================================================================
   Garage: vehicles, shop, upgrades, campaign levels and the player profile.
   One overlay with four tabs. All data comes from CATALOG and Account.
   ========================================================================== */
'use strict';

const STAT_BARS = [
  ['Speed',    (v) => v.top / 340],
  ['Accel',    (v) => v.accel / 1.8],
  ['Handling', (v) => v.handling / 1.3],
  ['Nitro',    (v) => v.nitro / 7],
  ['Armor',    (v) => v.armor / 100],
  ['Weapons',  (v) => (6 + v.slots) / 9],
];

class Garage {
  constructor(game) {
    this.game = game;
    this.tab = 'garage';
    this.category = 'All';
    this.tier = 0;
    this.view = new ShowroomView();      // turntable preview (drag to turn)
    this.previewId = null;
  }

  get profile() { return Account.profile; }

  open(tab = this.tab) {
    this.tab = tab;
    this.game.openOverlay('garage');
    this.render();
  }

  setTab(tab) { this.tab = tab; this.render(); }
  say(text) { $('garageStatus').textContent = text ?? ''; }

  /** Wallet, level and the tab buttons. */
  renderHead() {
    const p = this.profile;
    $('gCoins').textContent = p ? p.coins.toLocaleString() : '0';
    $('gLevel').textContent = Account.level;
    $('gXp').style.transform = `scaleX(${clamp(Account.levelProgress, 0, 1)})`;
    for (const b of document.querySelectorAll('#garage [data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === this.tab));
    $('gMode').textContent = Account.mode === 'online' ? `Online · ${Account.name}` : `Saved on this device · ${Account.name}`;
  }

  render() {
    this.renderHead();
    if (!this.profile) { $('garageBody').replaceChildren(createElement('p', 'Not signed in yet.')); return; }
    const view = { garage: () => this.renderGarage(), upgrades: () => this.renderUpgrades(),
      levels: () => this.renderLevels(), profile: () => this.renderProfile() }[this.tab]();
    $('garageBody').replaceChildren(view);
    this.game.refreshMenu();
  }

  /** Run a shop action, then show its result. */
  async do(label, promise) {
    this.say(`${label}…`);
    const reply = await promise;
    this.say(reply.ok ? '' : reply.error);
    this.previewId = null;
    this.render();
    if (reply.ok) this.game.sound.play('bonus');
  }

  /* --- Vehicles ---------------------------------------------------------- */

  renderGarage() {
    const p = this.profile;
    const root = createElement('div');
    const cats = ['All', ...new Set(CATALOG.VEHICLES.map((v) => v.cat))];
    const chips = createElement('div', undefined, 'chips');
    for (const cat of cats) {
      const chip = createElement('button', cat, `chip${cat === this.category ? ' on' : ''}`);
      chip.type = 'button';
      chip.onclick = () => { this.category = cat; this.render(); };
      chips.append(chip);
    }
    const grid = createElement('div', undefined, 'cards');
    for (const v of CATALOG.VEHICLES.filter((x) => this.category === 'All' || x.cat === this.category)) {
      grid.append(this.vehicleCard(v, p));
    }
    root.append(this.showcase(this.previewId ? CATALOG.vehicle(this.previewId) : Account.vehicle), chips, grid);
    return root;
  }

  /** The turntable for one vehicle, with what the player has done with it. */
  showcase(v) {
    const p = this.profile, owned = p.owned[v.id];
    const status = p.selected === v.id ? 'Selected' : owned ? 'Owned' : Account.level < v.level ? `Unlocks at level ${v.level}` : `${v.price.toLocaleString()} coins`;
    this.view.show(v, status);
    return this.view.el;
  }

  vehicleCard(v, p) {
    const owned = p.owned[v.id], chosen = p.selected === v.id;
    const locked = !owned && Account.level < v.level;
    const shown = (this.previewId ?? p.selected) === v.id;
    const card = createElement('div', undefined, `card${chosen ? ' chosen' : ''}${locked ? ' locked' : ''}${shown ? ' shown' : ''}`);
    card.title = 'Click to look at it in 3D';
    card.onclick = (e) => {
      if (e.target.closest('button')) return;
      this.previewId = v.id;
      this.render();
      this.view.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    const swatch = createElement('i', undefined, 'swatch');
    swatch.style.background = v.color;
    const head = createElement('div', undefined, 'card-head');
    head.append(swatch, createElement('strong', v.name), createElement('small', `${v.cat} · ${v.weight} kg`));
    card.append(head);

    const spec = CATALOG.specOf(v, owned?.ups);
    const bars = createElement('div', undefined, 'bars');
    for (const [label, fn] of STAT_BARS) {
      const row = createElement('div');
      const fill = createElement('i');
      fill.style.width = `${clamp(fn(v) * 100, 4, 100)}%`;
      const track = createElement('span', undefined, 'track');
      track.append(fill);
      row.append(createElement('small', label), track);
      bars.append(row);
    }
    card.append(bars, createElement('small', `Top ${Math.round(spec.top)} km/h · ${spec.nitroSeconds.toFixed(1)} s nitro · ${spec.magazine} rounds`, 'dim'));

    const button = createElement('button', undefined, 'btn');
    button.type = 'button';
    if (chosen) { button.textContent = 'Selected'; button.disabled = true; }
    else if (owned) { button.textContent = 'Select'; button.onclick = () => this.do('Selecting', Account.select(v.id)); }
    else if (locked) { button.textContent = `Unlocks at level ${v.level}`; button.disabled = true; }
    else {
      button.textContent = `Buy · ${v.price.toLocaleString()}`;
      button.disabled = p.coins < v.price;
      button.onclick = () => this.do('Buying', Account.buy(v.id));
    }
    card.append(button);
    return card;
  }

  /* --- Upgrades ---------------------------------------------------------- */

  renderUpgrades() {
    const p = this.profile, v = Account.vehicle, ups = p.owned[v.id]?.ups ?? {};
    const root = createElement('div');
    root.append(this.showcase(v), createElement('h3', `${v.name} – upgrades`));
    const list = createElement('div', undefined, 'ups');
    for (const [part, info] of Object.entries(CATALOG.UPGRADES)) {
      const level = ups[part] || 0, max = level >= CATALOG.MAX_UPGRADE;
      const cost = CATALOG.upgradeCost(v, part, level);
      const row = createElement('div', undefined, 'up');
      const pips = createElement('span', undefined, 'pips');
      for (let i = 0; i < CATALOG.MAX_UPGRADE; i++) pips.append(createElement('i', undefined, i < level ? 'on' : ''));
      const text = createElement('div');
      text.append(createElement('strong', info.name), createElement('small', info.desc));
      const button = createElement('button', max ? 'Maxed' : `Upgrade · ${cost.toLocaleString()}`, 'btn');
      button.type = 'button';
      button.disabled = max || p.coins < cost;
      button.onclick = () => this.do('Upgrading', Account.upgrade(v.id, part));
      row.append(text, pips, button);
      list.append(row);
    }
    root.append(list);
    return root;
  }

  /* --- Campaign levels --------------------------------------------------- */

  renderLevels() {
    const p = this.profile;
    const root = createElement('div');
    const tiers = createElement('div', undefined, 'chips');
    CATALOG.TIERS.forEach((t, i) => {
      const chip = createElement('button', t.name, `chip${i === this.tier ? ' on' : ''}`);
      chip.type = 'button';
      chip.onclick = () => { this.tier = i; this.render(); };
      tiers.append(chip);
    });
    const grid = createElement('div', undefined, 'levels');
    const from = this.tier * CATALOG.LEVELS_PER_TIER + 1;
    for (let n = from; n < from + CATALOG.LEVELS_PER_TIER; n++) {
      const def = CATALOG.level(n), done = p.campaign.done[n], open = CATALOG.levelUnlocked(p, n);
      const tile = createElement('button', undefined, `level${done ? ' done' : ''}${open ? '' : ' locked'}`);
      tile.type = 'button';
      tile.disabled = !open;
      const why = !p.campaign.done[n - 1] && n > 1 ? `Finish level ${n - 1}` : `Player level ${def.needLevel}`;
      tile.append(createElement('b', String(n)), createElement('small', done ? '✓ ' + def.text : open ? def.text : `🔒 ${why}`));
      tile.title = `${CONFIG.roads[def.road].label} · ${WEATHER[def.weather].label} · +${def.reward.coins} coins`;
      tile.onclick = () => this.game.startCampaign(n);
      grid.append(tile);
    }
    const free = createElement('button', 'Infinite Mode: ride as far as you can', 'btn');
    free.type = 'button';
    free.onclick = () => this.game.startInfinite();
    root.append(createElement('p', `Level ${CATALOG.LEVEL_COUNT} is the end of the campaign. Hover or tap a level for its road, weather and reward.`, 'dim'), tiers, grid, free);
    return root;
  }

  /* --- Profile and statistics ------------------------------------------- */

  renderProfile() {
    const p = this.profile, s = p.stats;
    const root = createElement('div');
    const rows = [
      ['Level', `${Account.level} (${p.xp.toLocaleString()} XP)`], ['Coins', p.coins.toLocaleString()],
      ['Coins earned', s.coinsEarned.toLocaleString()], ['Runs', s.runs],
      ['Distance', `${(s.distance / 1000).toFixed(1)} km`], ['Play time', formatTime(s.time)],
      ['Best score', s.bestScore.toLocaleString()], ['Top speed', `${s.maxSpeed} km/h`],
      ['Overtakes', s.overtakes], ['Near misses', s.nearMisses],
      ['Police escapes', `${s.escapes} / ${s.chases} chases`], ['Vehicles destroyed', s.kills],
      ['Race wins', s.wins], ['Levels finished', Object.keys(p.campaign.done).length],
    ];
    const dl = createElement('dl', undefined, 'results stats');
    for (const [k, v] of rows) { const w = createElement('div'); w.append(createElement('dt', k), createElement('dd', String(v))); dl.append(w); }
    const ach = createElement('div', undefined, 'chips');
    for (const a of CATALOG.ACHIEVEMENTS) ach.append(createElement('span', (p.achievements.includes(a.id) ? '★ ' : '☆ ') + a.name, `chip${p.achievements.includes(a.id) ? ' on' : ''}`));
    root.append(createElement('h3', 'Statistics'), dl, createElement('h3', 'Achievements'), ach);
    return root;
  }
}
