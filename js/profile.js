/* ==========================================================================
   Account: the player's coins, vehicles, upgrades, XP and progress.

   Hosted: the server keeps the profile (js/catalog.js rules run there) and
   every call returns the new profile. Opened from disk: the same rules run
   here on a profile kept in localStorage. Either way the UI sees the same
   `{ ok, error, profile, ... }` replies.
   ========================================================================== */
'use strict';

const Account = {
  profile: null,
  mode: 'local',                      // 'online' | 'local'
  name: '',

  /** A random secret that proves the name is yours. Kept on this device. */
  get token() {
    let token = Store.get('token', '');
    if (!/^[a-f0-9]{32,64}$/.test(token)) {
      token = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
      Store.set('token', token);
    }
    return token;
  },

  async call(body) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 8000);
    try {
      const response = await fetch('/api/profile', {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: abort.signal,
        body: JSON.stringify({ name: this.name, token: this.token, ...body }),
      });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.profile) return { ok: true, ...data };
      return { ok: false, offline: !data, status: response.status, error: data?.error || 'No profile server found.' };
    } catch {
      return { ok: false, offline: true, error: 'Could not reach the server.' };
    } finally {
      clearTimeout(timer);
    }
  },

  localKey: (name) => `profile.${name.toLowerCase()}`,

  /** Sign in as `name`. Falls back to this device's own profile. */
  async login(name) {
    this.name = name;
    if (OnlineScores.available) {
      await this.flush();
      const reply = await this.call({ action: 'login' });
      if (reply.ok) { this.mode = 'online'; this.profile = reply.profile; return reply; }
      if (!reply.offline) { this.mode = 'online'; this.profile = this.profile?.name === name ? this.profile : null; return reply; }
    }
    this.mode = 'local';
    this.profile = Store.get(this.localKey(name), null) ?? CATALOG.newProfile(name);
    this.saveLocal();
    return { ok: true, profile: this.profile, local: true };
  },

  saveLocal() { if (this.mode === 'local') Store.set(this.localKey(this.name), this.profile); },

  /** Run one rule (buy, upgrade, select, run) and return the reply. */
  async act(action, body) {
    if (!this.profile) return { ok: false, error: 'Not signed in.' };
    if (this.mode === 'online') {
      const reply = await this.call({ action, ...body });
      if (reply.ok) this.profile = reply.profile;
      return reply;
    }
    const copy = structuredClone(this.profile);
    const rule = { buy: () => CATALOG.buy(copy, body.id), upgrade: () => CATALOG.upgrade(copy, body.id, body.part),
      select: () => CATALOG.select(copy, body.id), run: () => CATALOG.applyRun(copy, body.run) }[action]();
    if (rule.error) return { ok: false, error: rule.error };
    this.profile = copy;
    this.saveLocal();
    return { ok: true, profile: copy, ...rule };
  },

  buy(id) { return this.act('buy', { id }); },
  upgrade(id, part) { return this.act('upgrade', { id, part }); },
  select(id) { return this.act('select', { id }); },

  /** Report a finished run. If the server cannot be reached the run is queued. */
  async report(run) {
    const reply = await this.act('run', { run });
    if (!reply.ok && reply.offline && this.mode === 'online') {
      Store.set('pendingRuns', [...Store.get('pendingRuns', []), { name: this.name, run }].slice(-20));
      return { ...reply, queued: true };
    }
    return reply;
  },

  /** Send queued runs once the server is back. */
  async flush() {
    const queue = Store.get('pendingRuns', []).filter((q) => q.name === this.name);
    if (!queue.length) return;
    const rest = Store.get('pendingRuns', []).filter((q) => q.name !== this.name);
    for (const item of queue) {
      const reply = await this.call({ action: 'run', run: item.run });
      if (!reply.ok && reply.offline) { Store.set('pendingRuns', [...rest, ...queue.slice(queue.indexOf(item))]); return; }
    }
    Store.set('pendingRuns', rest);
  },

  /* --- Convenience for the UI ------------------------------------------ */
  get level() { return CATALOG.levelOf(this.profile?.xp ?? 0); },
  get vehicle() { return CATALOG.vehicle(this.profile?.selected ?? 'street125'); },
  get spec() { return CATALOG.specOf(this.vehicle, this.profile?.owned[this.vehicle.id]?.ups); },
  /** XP progress through the current level, 0–1. */
  get levelProgress() {
    const xp = this.profile?.xp ?? 0, lv = this.level;
    return (xp - CATALOG.xpFor(lv)) / (CATALOG.xpFor(lv + 1) - CATALOG.xpFor(lv));
  },
};
