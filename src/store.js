// Forge KVS storage. Same interface as the in-memory store in test/score.test.js.
import { kvs, WhereConditions } from '@forge/kvs';

const get = async (k) => (await kvs.get(k)) ?? null;

export const getSettings = () => get('settings');
export const saveSettings = (v) => kvs.set('settings', v);
export const getGauge = (label) => get(`gauge:${label}`);
export const saveGauge = (g) => kvs.set(`gauge:${g.label}`, g);
export const getReadings = async (label) => (await get(`readings:${label}`)) ?? [];
export const saveReadings = (label, r) => kvs.set(`readings:${label}`, r);
export const getReq = (key) => get(`req:${key}`);
export const setReq = (key, v) => kvs.set(`req:${key}`, v);
export const getCache = (k) => get(`cache:${k}`);
export const setCache = (k, v) => kvs.set(`cache:${k}`, v);

// Atomic first claim of a request, so the trigger and the portal panel never both score it.
export async function claim(key, now) {
  try {
    await kvs.set(`req:${key}`, { status: 'processing', at: now }, { keyPolicy: 'FAIL_IF_EXISTS' });
    return true;
  } catch (e) {
    const seen = await get(`req:${key}`);
    if (!seen) throw e;
    if (seen.status === 'processing' && now - seen.at >= 60_000) { // a crashed run: take over
      await kvs.set(`req:${key}`, { status: 'processing', at: now });
      return true;
    }
    return false;
  }
}

export async function listGauges() {
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith('gauge:')).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    out.push(...page.results.map((r) => r.value));
    cursor = page.nextCursor;
  } while (cursor);
  return out.sort((a, b) => a.label.localeCompare(b.label));
}
