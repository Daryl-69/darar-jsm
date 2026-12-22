import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyCheck } from '../src/daily.js';

const NOW = Date.parse('2026-12-22T06:00:00Z');
function setup(forecast) {
  const m = new Map();
  m.set('settings', { building: { lat: 19.08, lon: 72.88 } });
  m.set('gauge:G-12', { label: 'G-12', place: 'Flat 302', nextDueAt: NOW - 86400e3, requestKeys: ['FAC-9'] });
  m.set('gauge:G-01', { label: 'G-01', place: 'Lobby', nextDueAt: NOW + 86400e3, requestKeys: [] });
  const store = {
    getSettings: async () => structuredClone(m.get('settings')), saveSettings: async (v) => m.set('settings', v),
    listGauges: async () => [...m].filter(([k]) => k.startsWith('gauge:')).map(([, v]) => structuredClone(v)),
    saveGauge: async (g) => m.set(`gauge:${g.label}`, g),
  };
  const comments = [];
  const jira = { publicComment: async (key, text) => comments.push({ key, text }) };
  const fetch = async () => (forecast instanceof Error ? Promise.reject(forecast) : { ok: true, json: async () => forecast });
  return { deps: { store, jira, fetch, now: NOW }, comments };
}
const fc = (pairs) => ({ utc_offset_seconds: 19800, daily: { time: pairs.map((p) => p[0]), precipitation_sum: pairs.map((p) => p[1]) } });

test('overdue gauge gets one reminder, not one a day', async () => {
  const { deps, comments } = setup(fc([['2026-12-23', 0]]));
  const r = await dailyCheck(deps);
  assert.deepEqual(r.reminders.map((x) => x.label), ['G-12']);
  await dailyCheck(deps);
  assert.equal(comments.filter((c) => /was due/.test(c.text)).length, 1);
  assert.equal(comments[0].key, 'FAC-9');
});

test('heavy rain forecast asks for readings before and after, once', async () => {
  const { deps, comments } = setup(fc([['2026-12-21', 90], ['2026-12-23', 70.2], ['2026-12-24', 10]]));
  const r = await dailyCheck(deps);
  assert.deepEqual(r.forecast, { day: '2026-12-23', mm: 70.2 });
  assert.ok(comments.some((c) => /before the rain and once after/.test(c.text)));
  const n = comments.length;
  await dailyCheck(deps);
  assert.equal(comments.length, n);
});

test('no heavy rain or no forecast: says so, asks nothing', async () => {
  assert.equal((await dailyCheck(setup(fc([['2026-12-23', 12]])).deps)).forecast, 'none');
  assert.equal((await dailyCheck(setup(new Error('down')).deps)).forecast, 'unavailable');
});
