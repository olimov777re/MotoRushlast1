/**
 * Player profiles: coins, vehicles, upgrades, XP, campaign progress, statistics.
 *
 * The server is the authority. The client sends what happened (a finished run,
 * "buy this", "upgrade that") and the same rules the game uses offline
 * (js/catalog.js) decide the result, so coins cannot simply be typed in.
 *
 * Database layout (key → JSON):
 *   profiles/<name>   the profile plus a hash of the player's secret token
 *
 * Sign-in: a name plus a random secret the game keeps on the device. The first
 * sign-in claims the name; afterwards only that secret works.
 */
import { createRequire } from 'node:module';
import { cleanName } from './leaderboard.mjs';

const require = createRequire(import.meta.url);
const C = require('../../js/catalog.js');

const MAX_BODY = 4096;
const key = (name) => `profiles/${encodeURIComponent(name.toLowerCase())}`;

const sha256 = async (text) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
    .map((b) => b.toString(16).padStart(2, '0')).join('');

class Refused extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Read-modify-write that retries if another request changed the profile first. */
async function mutate(store, name, change) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = await store.getWithMetadata(key(name), { type: 'json' });
    const next = await change(current?.data ?? null);
    if (next === undefined) return current?.data;
    const options = current ? { onlyIfMatch: current.etag } : { onlyIfNew: true };
    const { modified } = await store.setJSON(key(name), next, options);
    if (modified) return next;
    await new Promise((resolve) => setTimeout(resolve, 20 + Math.random() * 60 * (attempt + 1)));
  }
  throw new Refused(503, 'Busy. Try again.');
}

const publicView = ({ tokenHash, ...profile }) => profile;

/** Check the secret (claiming the name if it is new) and return the stored record. */
async function authenticate(record, name, token) {
  const hash = await sha256(token);
  if (!record) return { ...C.newProfile(name), tokenHash: hash };
  if (record.tokenHash !== hash) throw new Refused(403, 'That name belongs to someone else.');
  return record;
}

const actions = {
  login: () => ({}),
  run: (profile, body) => {
    const result = C.applyRun(profile, body.run);
    if (result.error) throw new Refused(400, result.error);
    return result;
  },
  buy: (profile, body) => {
    const result = C.buy(profile, String(body.id));
    if (result.error) throw new Refused(409, result.error);
    return result;
  },
  upgrade: (profile, body) => {
    const result = C.upgrade(profile, String(body.id), String(body.part));
    if (result.error) throw new Refused(409, result.error);
    return result;
  },
  select: (profile, body) => {
    const result = C.select(profile, String(body.id));
    if (result.error) throw new Refused(409, result.error);
    return result;
  },
};

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

export async function handleProfile(request, openStore, clock = Date.now) {
  try {
    if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' });
    const text = await request.text();
    if (text.length > MAX_BODY) return json(413, { error: 'Request too large.' });
    let body;
    try { body = JSON.parse(text); } catch { return json(400, { error: 'Body must be JSON.' }); }

    const act = actions[body?.action];
    if (!act) return json(400, { error: 'Unknown action.' });
    if (!/^[a-f0-9]{32,64}$/i.test(body.token ?? '')) return json(400, { error: 'Missing sign-in secret.' });
    const name = cleanName(body.name);

    let outcome = {};
    let saved = null;
    saved = await mutate(openStore(), name, async (record) => {
      const profile = await authenticate(record, name, body.token);
      if (body.action === 'run') {
        // A run cannot be paid out sooner than it took to play.
        const wait = Math.max(10, (Number(body.run?.time) || 0) * 0.7) * 1000;
        if (profile.lastRunAt && clock() - profile.lastRunAt < wait && !profile.runs.includes(body.run?.runId)) {
          throw new Refused(429, 'That run was reported too quickly.');
        }
      }
      outcome = act(profile, body) ?? {};
      if (body.action === 'run' && !outcome.duplicate) profile.lastRunAt = clock();
      return profile;
    });
    return json(200, { profile: publicView(saved), ...outcome });
  } catch (error) {
    if (error instanceof Refused) return json(error.status, { error: error.message });
    console.error('profile error:', error);
    return json(503, { error: 'Profiles are temporarily unavailable.' });
  }
}
