/** /api/room – multiplayer rooms (see ../lib/rooms.mjs). */
import { getStore } from '@netlify/blobs';
import { handleRoom } from '../lib/rooms.mjs';

export default async (request) =>
  handleRoom(request, () => getStore({ name: 'motorush', consistency: 'strong' }));

export const config = {
  path: '/api/room',
  // Generous: the relay fallback polls a few times a second per player.
  rateLimit: { windowLimit: 2400, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
