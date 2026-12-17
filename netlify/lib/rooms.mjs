/**
 * Rooms of up to five players: lobby, shared start time and a relay that
 * passes each rider's state to the others.
 *
 * Keys:  rooms/<CODE>/meta      members and the current match
 *        rooms/<CODE>/p0..p4    written only by that player, so players
 *                               never overwrite each other
 */
import { cleanName } from './leaderboard.mjs';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no look-alikes
const LIFETIME = 3 * 60 * 60 * 1000;
const STALE = 20_000;                                  // silent this long = gone
const START_DELAY = 5000;
const MAX_PLAYERS = 5;

class Refused extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const randomId = () => crypto.randomUUID();
const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (n) => ALPHABET[n % ALPHABET.length]).join('');
const metaKey = (code) => `rooms/${code}/meta`;
const playerKey = (code, slot) => `rooms/${code}/p${slot}`;

/** Accept a small plain object, otherwise nothing. */
const small = (value, limit) =>
  value && typeof value === 'object' && JSON.stringify(value).length <= limit ? value : null;

async function readMeta(store, code, now) {
  if (!/^[A-Z0-9]{5}$/.test(code ?? '')) throw new Refused(404, 'Room not found.');
  const entry = await store.getWithMetadata(metaKey(code), { type: 'json' });
  if (!entry || now - entry.data.created > LIFETIME) throw new Refused(404, 'Room not found or expired.');
  return entry;
}

function slotOf(meta, token) {
  const slot = meta.players.findIndex((p) => p && p.token === token);
  if (slot < 0) throw new Refused(403, 'You are no longer in this room.');
  return slot;
}

const actions = {
  async create(store, body, now) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = makeCode();
      const player = { id: randomId(), token: randomId(), name: cleanName(body.name) };
      const meta = { code, created: now, players: [player, ...Array(MAX_PLAYERS - 1).fill(null)], match: null };
      const { modified } = await store.setJSON(metaKey(code), meta, { onlyIfNew: true });
      if (modified) return { code, token: player.token, slot: 0, now };
    }
    throw new Refused(503, 'Could not create a room. Try again.');
  },

  /** Take the first free seat, or the seat of someone who went silent. */
  async join(store, body, now) {
    const code = String(body.code ?? '').toUpperCase();
    const { data: meta, etag } = await readMeta(store, code, now);
    let seat = -1;
    for (let i = 1; i < MAX_PLAYERS && seat < 0; i++) {
      if (!meta.players[i]) { seat = i; break; }
      const state = await store.get(playerKey(code, i), { type: 'json' });
      if (!state || now - state.seen > STALE) seat = i;
    }
    if (seat < 0) throw new Refused(409, `That room is full (${MAX_PLAYERS} players).`);
    const player = { id: randomId(), token: randomId(), name: cleanName(body.name) };
    meta.players[seat] = player;
    await store.delete(playerKey(code, seat));
    const { modified } = await store.setJSON(metaKey(code), meta, { onlyIfMatch: etag });
    if (!modified) throw new Refused(409, 'Someone else joined first. Try again.');
    return { code, token: player.token, slot: seat, now };
  },

  /** Heartbeat: store my state, return the room and everyone else's state. */
  async sync(store, body, now) {
    const { data: meta } = await readMeta(store, body.code, now);
    const slot = slotOf(meta, body.token);
    await store.setJSON(playerKey(body.code, slot), { seen: now, state: small(body.state, 1500) });
    const others = [];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (i === slot || !meta.players[i]) continue;
      const entry = await store.get(playerKey(body.code, i), { type: 'json' });
      others.push({ slot: i, state: entry?.state ?? null, silent: entry ? now - entry.seen : Infinity });
    }
    return {
      now, slot,
      players: meta.players.map((p) => p && { id: p.id, name: p.name }),
      match: meta.match,
      others,
    };
  },

  async start(store, body, now) {
    const { data: meta, etag } = await readMeta(store, body.code, now);
    if (slotOf(meta, body.token) !== 0) throw new Refused(403, 'Only the host can start.');
    // Everyone who has been heard from recently takes part.
    const roster = [];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (!meta.players[i]) continue;
      const entry = await store.get(playerKey(body.code, i), { type: 'json' });
      if (i === 0 || (entry && now - entry.seen < STALE)) roster.push(i);
    }
    if (roster.length < 2) throw new Refused(409, 'Waiting for another player.');
    const settings = small(body.settings, 300);
    if (!settings) throw new Refused(400, 'Missing settings.');
    meta.match = {
      id: randomId(),
      seed: crypto.getRandomValues(new Uint32Array(1))[0],
      startAt: now + START_DELAY,
      settings, roster,
    };
    const { modified } = await store.setJSON(metaKey(body.code), meta, { onlyIfMatch: etag });
    if (!modified) throw new Refused(409, 'The room changed. Try again.');
    return { now, match: meta.match };
  },

  async leave(store, body, now) {
    const { data: meta, etag } = await readMeta(store, body.code, now);
    const slot = slotOf(meta, body.token);
    await store.delete(playerKey(body.code, slot));
    if (slot === 0) {
      await store.delete(metaKey(body.code));            // host leaving closes the room
      for (let i = 1; i < MAX_PLAYERS; i++) await store.delete(playerKey(body.code, i));
    } else {
      meta.players[slot] = null;
      await store.setJSON(metaKey(body.code), meta, { onlyIfMatch: etag });
    }
    return { now };
  },
};

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function handleRoom(request, openStore, clock = Date.now) {
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' });
  try {
    const text = await request.text();
    if (text.length > 6_000) return json(413, { error: 'Request too large.' });
    let body;
    try { body = JSON.parse(text); } catch { return json(400, { error: 'Body must be JSON.' }); }
    if (!Object.hasOwn(actions, body?.action)) return json(400, { error: 'Unknown action.' });
    return json(200, await actions[body.action](openStore(), body, clock()));
  } catch (error) {
    if (error instanceof Refused) return json(error.status, { error: error.message });
    console.error('room error:', error);
    return json(503, { error: 'Multiplayer is temporarily unavailable.' });
  }
}
