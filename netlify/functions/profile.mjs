/** /api/profile – coins, vehicles, upgrades and progress (see ../lib/profiles.mjs). */
import { getStore } from '@netlify/blobs';
import { handleProfile } from '../lib/profiles.mjs';

export default async (request) =>
  handleProfile(request, () => getStore({ name: 'motorush', consistency: 'strong' }));

export const config = {
  path: '/api/profile',
  rateLimit: { windowLimit: 120, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
