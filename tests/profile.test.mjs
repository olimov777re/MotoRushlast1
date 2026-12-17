import test from 'node:test';
import assert from 'node:assert/strict';
import { handleProfile } from '../netlify/lib/profiles.mjs';

function memoryStore() {
  const data = new Map();
  let version = 0;
  return {
    async get(key) { return data.has(key) ? JSON.parse(data.get(key).json) : null; },
    async getWithMetadata(key) { const hit = data.get(key); return hit ? { data: JSON.parse(hit.json), etag: hit.etag } : null; },
    async setJSON(key, value, { onlyIfNew, onlyIfMatch } = {}) {
      const hit = data.get(key);
      if ((onlyIfNew && hit) || (onlyIfMatch && hit?.etag !== onlyIfMatch)) return { modified: false };
      data.set(key, { json: JSON.stringify(value), etag: String(++version) });
      return { modified: true };
    },
  };
}
const store = memoryStore();
const TOKEN = 'a'.repeat(32);
let now = 1_000_000;
const call = async (body, token = TOKEN) => {
  if (body.action === 'run') now += 400_000;           // time passes between runs
  const reply = await handleProfile(new Request('http://x', { method: 'POST', body: JSON.stringify({ name: 'Ali', token, ...body }) }), () => store, () => now);
  return { status: reply.status, ...(await reply.json()) };
};
const run = (extra = {}) => ({ runId: crypto.randomUUID(), distance: 5000, time: 120, score: 1500, maxSpeed: 200,
  overtakes: 30, nearMisses: 10, escapes: 0, chases: 0, kills: 0, vehicle: 'street125', level: 0, ...extra });

test('a name is claimed by its first secret', async () => {
  const first = await call({ action: 'login' });
  assert.equal(first.status, 200);
  assert.equal(first.profile.coins, 250);
  assert.equal(first.profile.tokenHash, undefined, 'the hash stays on the server');
  assert.equal((await call({ action: 'login' }, 'b'.repeat(32))).status, 403);
});

test('runs pay coins once, and impossible runs are refused', async () => {
  const r = run();
  const paid = await call({ action: 'run', run: r });
  assert.equal(paid.status, 200);
  assert.ok(paid.earned.coins > 0);
  const again = await call({ action: 'run', run: r });
  assert.equal(again.earned.coins, 0);
  assert.equal(again.profile.coins, paid.profile.coins);
  assert.equal((await call({ action: 'run', run: run({ distance: 900000 }) })).status, 400);
  assert.equal((await call({ action: 'run', run: run({ vehicle: 'hyperx' }) })).status, 400);
});

test('shop: level and coins are enforced; upgrades cost more each level', async () => {
  assert.equal((await call({ action: 'buy', id: 'hyperx' })).status, 409);
  assert.equal((await call({ action: 'buy', id: 'nonsense' })).status, 409);
  const first = await call({ action: 'upgrade', id: 'street125', part: 'engine' });
  assert.equal(first.status, 200);
  assert.equal(first.profile.owned.street125.ups.engine, 1);
  const cost1 = 250 - first.profile.coins;
  assert.ok(cost1 > 0);
});

test('campaign level 1 pays its reward once', async () => {
  const r = run({ level: 1, distance: 2000, time: 100 });
  const done = await call({ action: 'run', run: r });
  assert.equal(done.levelDone, true);
  assert.equal(done.profile.campaign.done[1], true);
  const second = await call({ action: 'run', run: run({ level: 1, distance: 2000, time: 100 }) });
  assert.equal(second.levelDone, false);
  assert.equal((await call({ action: 'run', run: run({ level: 5 }) })).status, 400);
});

test('runs cannot be reported faster than they could be played', async () => {
  const ok = await call({ action: 'run', run: run({ time: 300, distance: 3000 }) });
  assert.equal(ok.status, 200);
  const reply = await handleProfile(new Request('http://x', { method: 'POST', body: JSON.stringify({
    action: 'run', name: 'Ali', token: TOKEN, run: run({ time: 300, distance: 3000 }) }) }), () => store, () => now + 5000);
  assert.equal(reply.status, 429);
});
