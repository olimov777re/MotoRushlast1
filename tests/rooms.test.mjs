import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRoom } from '../netlify/lib/rooms.mjs';

function memoryStore() {
  const data = new Map();
  let version = 0;
  return {
    async get(key) { return data.has(key) ? JSON.parse(data.get(key).json) : null; },
    async getWithMetadata(key) {
      const hit = data.get(key);
      return hit ? { data: JSON.parse(hit.json), etag: hit.etag } : null;
    },
    async setJSON(key, value, { onlyIfNew, onlyIfMatch } = {}) {
      const hit = data.get(key);
      if ((onlyIfNew && hit) || (onlyIfMatch && hit?.etag !== onlyIfMatch)) return { modified: false };
      data.set(key, { json: JSON.stringify(value), etag: String(++version) });
      return { modified: true };
    },
    async delete(key) { data.delete(key); },
  };
}

const store = memoryStore();
let now = 1_000_000;
const call = async (body) => {
  const reply = await handleRoom(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }), () => store, () => now);
  return { status: reply.status, ...(await reply.json()) };
};

test('players meet, exchange state and start together', async () => {
  const host = await call({ action: 'create', name: 'Ali' });
  assert.match(host.code, /^[A-Z0-9]{5}$/);
  assert.equal((await call({ action: 'start', code: host.code, token: host.token, settings: {} })).status, 409);
  const guest = await call({ action: 'join', code: host.code.toLowerCase(), name: 'Vali' });
  assert.equal(guest.slot, 1);
  await call({ action: 'sync', code: host.code, token: host.token, state: { score: 7 } });
  await call({ action: 'sync', code: host.code, token: guest.token });
  const seen = await call({ action: 'sync', code: host.code, token: guest.token });
  assert.equal(seen.others[0].state.score, 7);
  assert.deepEqual(seen.players.filter(Boolean).map((p) => p.name), ['Ali', 'Vali']);
  assert.equal(seen.players[0].token, undefined, 'tokens must stay private');

  assert.equal((await call({ action: 'start', code: host.code, token: guest.token, settings: {} })).status, 403);
  const started = await call({ action: 'start', code: host.code, token: host.token, settings: { mode: 'duel' } });
  assert.equal(started.match.startAt, now + 5000);
  assert.deepEqual(started.match.roster, [0, 1]);
  await call({ action: 'leave', code: host.code, token: host.token });
  assert.equal((await call({ action: 'join', code: host.code, name: 'Late' })).status, 404);
});

test('five players fit, a sixth is refused, a silent seat is reused', async () => {
  const host = await call({ action: 'create', name: 'Host' });
  const guests = [];
  for (let i = 1; i < 5; i++) {
    const g = await call({ action: 'join', code: host.code, name: `G${i}` });
    assert.equal(g.slot, i);
    await call({ action: 'sync', code: host.code, token: g.token });
    guests.push(g);
  }
  assert.equal((await call({ action: 'join', code: host.code, name: 'Sixth' })).status, 409);
  const view = await call({ action: 'sync', code: host.code, token: host.token });
  assert.equal(view.others.length, 4);
  const started = await call({ action: 'start', code: host.code, token: host.token, settings: { mode: 'shared' } });
  assert.deepEqual(started.match.roster, [0, 1, 2, 3, 4]);

  now += 60_000;                                        // everyone but the host goes silent
  await call({ action: 'sync', code: host.code, token: host.token });
  const late = await call({ action: 'join', code: host.code, name: 'Late' });
  assert.equal(late.status, 200);
  assert.equal(late.slot, 1);
  assert.equal((await call({ action: 'sync', code: host.code, token: guests[0].token })).status, 403);
});

test('rejects unknown rooms and actions', async () => {
  assert.equal((await call({ action: 'join', code: '../..', name: 'x' })).status, 404);
  assert.equal((await call({ action: '__proto__' })).status, 400);
  assert.equal((await call({ action: 'toString' })).status, 400);
});
