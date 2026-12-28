import { createHash } from 'node:crypto';
import { applyNursingSchedule } from './academic-schedule.ts';
import { CATALOG_URL } from './whatsapp-catalog.ts';

// One data correction for the previously verified INTECA catalog. Future uploads are left intact.
const previousCatalogHash = '67f4a6fde0150d2be6447fe0c01a8d4899818eb8bb315089d4c6686ee9be16a7';
export async function correctStoredNursingSchedule(env: NodeJS.ProcessEnv) {
  const catalog = new URL(CATALOG_URL);
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey || env.SUPABASE_URL?.replace(/\/$/, '') !== catalog.origin) return;
  const fileURL = CATALOG_URL.replace('/object/public/', '/object/');
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  const current = await fetch(fileURL.replace('/object/', '/object/authenticated/'), {
    headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000),
  });
  if (!current.ok || Number(current.headers.get('content-length')) > 180_000) throw Error('CATALOG_SOURCE_READ_FAILED');
  const text = await current.text();
  if (createHash('sha256').update(text).digest('hex') !== previousCatalogHash) return;
  const corrected = applyNursingSchedule(text);
  if (corrected === text) return;
  const version = current.headers.get('etag');
  const saved = await fetch(fileURL, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'max-age=0', ...(version ? { 'If-Match': version } : {}) },
    body: corrected, redirect: 'error', signal: AbortSignal.timeout(8000),
  });
  if (!saved.ok) throw Error('CATALOG_SOURCE_UPDATE_FAILED');
}
