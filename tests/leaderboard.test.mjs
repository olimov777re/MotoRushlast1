import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest, cleanName } from '../netlify/lib/leaderboard.mjs';

/** In-memory stand-in for a Netlify Blobs store, including conditional writes. */
function memoryStore() {
  const data = new Map();
  let version = 0;
  const tick = () => new Promise((r) => setImmediate(r));
  return {
    data,
    async get(key) { await tick(); return data.has(key) ? JSON.parse(data.get(key).json) : null; },
    async getWithMetadata(key) {
      await tick();
      const hit = data.get(key);
      return hit ? { data: JSON.parse(hit.json), etag: hit.etag } : null;
    },
    async setJSON(key, value, { onlyIfNew, onlyIfMatch } = {}) {
      await tick();
      const hit = data.get(key);
      if ((onlyIfNew && hit) || (onlyIfMatch && hit?.etag !== onlyIfMatch)) return { modified: false };
      data.set(key, { json: JSON.stringify(value), etag: String(++version) });
      return { modified: true };
    },
  };
}

let n = 0;
const result = (extra = {}) => ({
  runId: `run-${String(++n).padStart(8, '0')}`, username: 'Ace', score: 500, distance: 1200, time: 40,
  maxSpeed: 220, overtakes: 20, nearMisses: 3, chases: 1, redLights: 1, pedestriansHit: 0, escapes: 0,
  road: 'Two Way', difficulty: 'Medium', ...extra,
});
const post = (store, body) => handleRequest(
  new Request('http://x/api/scores', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }),
  () => store,
);
const get = async (store) => (await handleRequest(new Request('http://x/api/scores'), () => store)).json();

test('saves a result and lists it, highest first, without internal ids', async () => {
  const store = memoryStore();
  await post(store, result({ score: 100 }));
  const reply = await (await post(store, result({ score: 900, username: 'Bo' }))).json();
  assert.equal(reply.rank, 1);
  const { scores } = await get(store);
  assert.deepEqual(scores.map((s) => s.score), [900, 100]);
  assert.equal(scores[0].runId, undefined);
  assert.equal(scores[0].chases, 1);
});

test('a retried upload is counted once', async () => {
  const store = memoryStore();
  const run = result();
  await post(store, run);
  await post(store, { ...run, score: 1 });
  assert.equal((await get(store)).scores.length, 1);
  assert.equal((await get(store)).scores[0].score, 500);
  assert.equal((await store.get('players/ace')).games, 1);
});

test('simultaneous saves are all kept', async () => {
  const store = memoryStore();
  const replies = await Promise.all([1, 2, 3, 4, 5].map((i) => post(store, result({ score: i * 10 }))));
  assert.ok(replies.every((r) => r.status === 200));
  assert.equal((await get(store)).scores.length, 5);
  assert.equal((await store.get('players/ace')).games, 5);
});

test('rejects bad or impossible input', async () => {
  const store = memoryStore();
  for (const body of ['nope', result({ score: 999999 }), result({ maxSpeed: 900 }), result({ distance: 999999 }),
    result({ road: 'Sky' }), result({ time: 1.5 }), result({ runId: '../x' })]) {
    assert.equal((await post(store, body)).status, 400);
  }
  assert.equal((await post(store, 'x'.repeat(5000))).status, 413);
  assert.equal(store.data.size, 0);
});

test('database failures become a 503, other methods a 405', async () => {
  const broken = () => { throw new Error('down'); };
  const original = console.error;
  console.error = () => {};
  const reply = await handleRequest(new Request('http://x/api/scores'), broken);
  console.error = original;
  assert.equal(reply.status, 503);
  assert.equal((await handleRequest(new Request('http://x', { method: 'DELETE' }), broken)).status, 405);
});

test('names are cleaned', () => {
  assert.equal(cleanName('  <b>Max\u0000   Power</b>  '), 'bMax Power/b');
  assert.equal(cleanName(''), 'Rider');
  assert.equal([...cleanName('🏍️'.repeat(30))].length, 14);
});
