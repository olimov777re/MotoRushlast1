/**
 * Leaderboard rules and storage, kept free of Netlify imports so it can be
 * unit-tested with an in-memory store.
 *
 * Database layout (key → JSON):
 *   board            top results, sorted by score
 *   players/<name>   per-player totals and bests
 *   runs/<runId>     every submitted result, written once
 */

const BOARD_SIZE = 100;
const MAX_BODY = 4096;
const ROADS = ['One Way', 'Opposite Traffic', 'Two Way', 'Four Lane Highway', 'City Streets', 'Mountain Road',
  'Desert Highway', 'Forest Road', 'Bridge', 'Tunnel'];
const LEVELS = ['Easy', 'Medium', 'Hard'];

/* Whole-number fields and their upper limits. */
const NUMBERS = {
  score: 10_000_000, distance: 2_000_000, time: 36_000, maxSpeed: 480,
  overtakes: 100_000, nearMisses: 100_000,
  chases: 10_000, kills: 10_000, redLights: 10_000, pedestriansHit: 10_000, escapes: 10_000,
};

export function cleanName(value) {
  const text = String(value ?? '')
    .normalize('NFKC')
    .replace(/[\p{C}<>]/gu, '')       // control/invisible characters and tags
    .replace(/\s+/g, ' ')
    .trim();
  return [...text].slice(0, 14).join('') || 'Rider';
}

/** Returns { entry } or { error }. Rejects results the game cannot produce. */
export function validate(body) {
  if (!body || typeof body !== 'object') return { error: 'Invalid result.' };
  if (!/^[a-z0-9-]{8,64}$/i.test(body.runId ?? '')) return { error: 'Invalid run id.' };
  if (!ROADS.includes(body.road) || !LEVELS.includes(body.difficulty)) return { error: 'Invalid road or difficulty.' };

  const entry = { runId: body.runId, username: cleanName(body.username), road: body.road, difficulty: body.difficulty };
  for (const [field, max] of Object.entries(NUMBERS)) {
    const value = field === 'kills' ? body.kills ?? 0 : body[field];       // older clients send no kills
    if (!Number.isInteger(value) || value < 0 || value > max) return { error: `Invalid ${field}.` };
    entry[field] = value;
  }

  // Plausibility: ~480 km/h top speed, 110 points per overtake, 250 per escape, 150 per wreck.
  const impossible =
    entry.distance > (entry.time + 1) * 135 ||
    entry.score > entry.overtakes * 110 + entry.escapes * 250 + entry.kills * 150 + entry.nearMisses * 40 ||
    entry.overtakes > entry.time * 8 + 10 ||
    entry.nearMisses > entry.overtakes ||
    entry.escapes > entry.chases;
  return impossible ? { error: 'Result failed the plausibility check.' } : { entry };
}

/**
 * Read-modify-write that is safe when two players save at once: the write only
 * succeeds if nobody changed the key since it was read, otherwise retry.
 */
async function update(store, key, change) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = await store.getWithMetadata(key, { type: 'json' });
    const next = change(current?.data ?? null);
    if (next === undefined) return current?.data;
    const options = current ? { onlyIfMatch: current.etag } : { onlyIfNew: true };
    const { modified } = await store.setJSON(key, next, options);
    if (modified) return next;
    await new Promise((resolve) => setTimeout(resolve, 20 + Math.random() * 60 * (attempt + 1)));
  }
  throw new Error('busy');
}

const publicView = ({ runId, ...rest }) => rest;
const ranking = (a, b) => b.score - a.score || b.distance - a.distance;

export async function submit(store, entry) {
  // 1. The run record is write-once, so a retried request cannot alter it.
  const record = { ...entry, date: new Date().toISOString() };
  const { modified } = await store.setJSON(`runs/${entry.runId}`, record, { onlyIfNew: true });
  const saved = modified ? record : await store.get(`runs/${entry.runId}`, { type: 'json' });

  // 2. Player totals (skipped if this run was already counted).
  await update(store, `players/${encodeURIComponent(saved.username.toLowerCase())}`, (player) => {
    const p = player ?? { username: saved.username, games: 0, bestScore: 0, bestDistance: 0, topSpeed: 0, chases: 0, recent: [] };
    if (p.recent.includes(saved.runId)) return undefined;
    return {
      username: saved.username,
      games: p.games + 1,
      bestScore: Math.max(p.bestScore, saved.score),
      bestDistance: Math.max(p.bestDistance, saved.distance),
      topSpeed: Math.max(p.topSpeed, saved.maxSpeed),
      chases: p.chases + saved.chases,
      recent: [saved.runId, ...p.recent].slice(0, 20),
    };
  });

  // 3. Leaderboard.
  const board = await update(store, 'board', (list) => {
    const current = list ?? [];
    if (current.some((e) => e.runId === saved.runId)) return undefined;
    return [...current, saved].sort(ranking).slice(0, BOARD_SIZE);
  });

  const index = board.findIndex((e) => e.runId === saved.runId);
  return { rank: index < 0 ? null : index + 1, scores: board.slice(0, 10).map(publicView) };
}

export async function top(store, limit = 10) {
  const board = (await store.get('board', { type: 'json' })) ?? [];
  return board.slice(0, Math.min(Math.max(1, limit || 10), 50)).map(publicView);
}

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

export async function handleRequest(request, openStore) {
  try {
    if (request.method === 'GET') {
      const limit = Number(new URL(request.url).searchParams.get('limit'));
      return json(200, { scores: await top(openStore(), limit) });
    }
    if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' });

    const text = await request.text();
    if (text.length > MAX_BODY) return json(413, { error: 'Request too large.' });
    let body;
    try { body = JSON.parse(text); } catch { return json(400, { error: 'Body must be JSON.' }); }

    const { entry, error } = validate(body);
    if (error) return json(400, { error });
    return json(200, await submit(openStore(), entry));
  } catch (error) {
    console.error('leaderboard error:', error);
    return json(503, { error: 'The leaderboard is temporarily unavailable.' });
  }
}
