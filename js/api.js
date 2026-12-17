/* ==========================================================================
   Online leaderboard client.
   Every call resolves (never throws) with { ok, ... } so the UI can always
   explain what happened. Results that could not be sent are queued in
   localStorage and re-sent later; the server ignores duplicates by runId.
   ========================================================================== */
'use strict';

const OnlineScores = {
  url: '/api/scores',
  timeout: 8000,
  /** Opening index.html from disk has no server to talk to. */
  get available() { return location.protocol.startsWith('http'); },

  newRunId() {
    return crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  },

  async request(options) {
    if (!this.available) return { ok: false, retry: false, message: 'Online scores work once the game is hosted.' };
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), this.timeout);
    try {
      const response = await fetch(this.url, { ...options, signal: abort.signal });
      const data = await response.json().catch(() => null);
      if (response.ok && Array.isArray(data?.scores)) return { ok: true, ...data };
      if (response.status === 429) return { ok: false, retry: true, message: 'Too many requests. Try again shortly.' };
      if (response.status === 404 || response.ok) return { ok: false, retry: true, message: 'No leaderboard server found.' };
      return { ok: false, retry: response.status >= 500, message: data?.error || `Server error ${response.status}.` };
    } catch {
      return { ok: false, retry: true, message: 'Could not reach the server.' };
    } finally {
      clearTimeout(timer);
    }
  },

  top() { return this.request({ method: 'GET' }); },

  post(result) {
    return this.request({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(result) });
  },

  pending() {
    const list = Store.get('pending', []);
    return Array.isArray(list) ? list : [];
  },

  forget(runId) {
    Store.set('pending', this.pending().filter((r) => r.runId !== runId));
  },

  /** Queue first, then send, so closing the tab never loses a result. */
  async save(result) {
    this.forget(result.runId);
    Store.set('pending', [...this.pending(), result].slice(-20));
    const reply = await this.post(result);
    if (reply.ok || !reply.retry) this.forget(result.runId);
    return reply;
  },

  /** Re-send anything left over from an offline session. */
  async flush() {
    if (!this.available) return;
    for (const result of this.pending()) {
      const reply = await this.post(result);
      if (!reply.ok && reply.retry) return;
      this.forget(result.runId);
    }
  },
};
