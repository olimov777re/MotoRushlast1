/**
 * /api/scores – the online leaderboard.
 *   GET  ?limit=10   → { scores: [...] }
 *   POST {result}    → { rank, scores: [...] }
 * Data lives in Netlify Blobs, which needs no setup or credentials.
 */
import { getStore } from '@netlify/blobs';
import { handleRequest } from '../lib/leaderboard.mjs';

export default async (request) =>
  handleRequest(request, () => getStore({ name: 'motorush', consistency: 'strong' }));

export const config = {
  path: '/api/scores',
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
