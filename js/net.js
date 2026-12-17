/* ==========================================================================
   RoomLink – the connection to a multiplayer room.

   The Netlify function keeps the lobby and the shared clock, and relays each
   rider's state to the others. Every call is a small POST, repeated a few
   times a second while a match runs.
   ========================================================================== */
'use strict';

class RoomLink {
  /** handlers: onRoom(reply), onState(slot, state), onLost(message) */
  constructor(handlers) {
    this.handlers = handlers;
    this.reset();
  }

  reset() {
    clearTimeout(this.timer);
    Object.assign(this, { code: null, token: null, slot: 0, offset: 0, bestRtt: Infinity,
      state: null, interval: 1000, failures: 0, busy: false, again: false, timer: null });
  }

  get connected() { return this.code !== null; }
  /** The server's clock, so everyone starts at the same moment. */
  now() { return Date.now() + this.offset; }

  async call(body) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 8000);
    const sent = Date.now();
    try {
      const response = await fetch('/api/room', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body), signal: abort.signal,
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) {
        return { ok: false, status: response.status, message: data?.error || 'No multiplayer server found.' };
      }
      // Keep the clock estimate from the quickest round trip.
      const rtt = Date.now() - sent;
      if (data.now && rtt <= this.bestRtt) {
        this.bestRtt = rtt;
        this.offset = data.now - (sent + rtt / 2);
      }
      return { ok: true, ...data };
    } catch {
      return { ok: false, status: 0, message: 'Could not reach the server.' };
    } finally {
      clearTimeout(timer);
    }
  }

  async enter(action, extra) {
    this.reset();
    const reply = await this.call({ action, ...extra });
    if (reply.ok) {
      Object.assign(this, { code: reply.code, token: reply.token, slot: reply.slot });
      this.poll();
    }
    return reply;
  }

  create(name) { return this.enter('create', { name }); }
  join(code, name) { return this.enter('join', { code, name }); }
  start(settings) { return this.call({ action: 'start', code: this.code, token: this.token, settings }); }

  leave() {
    if (this.connected) this.call({ action: 'leave', code: this.code, token: this.token });
    this.reset();
  }

  /** Sync now instead of waiting for the next tick. */
  poke() {
    if (this.busy) { this.again = true; return; }
    clearTimeout(this.timer);
    this.poll();
  }

  async poll() {
    if (!this.connected) return;
    const { code } = this;
    this.busy = true;
    const began = performance.now();
    const reply = await this.call({ action: 'sync', code, token: this.token, state: this.state });
    if (this.code !== code) return;               // left or switched rooms meanwhile
    this.busy = false;
    if (reply.ok) {
      this.failures = 0;
      for (const other of reply.others) if (other.state) this.handlers.onState(other.slot, other.state);
      this.handlers.onRoom(reply);
    } else if (reply.status === 403 || reply.status === 404 || ++this.failures > 8) {
      this.reset();
      this.handlers.onLost(reply.message);
      return;
    }
    const delay = this.again ? 0 : Math.max(0, this.interval - (performance.now() - began));   // keep a steady rhythm
    this.again = false;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.poll(), delay);
  }

  /** Publish my latest state; it goes out with the next sync. */
  send(state) { this.state = state; }
}
