import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rainUrl, forecastUrl, parseRain, getRain, getForecast, imdCategory } from '../src/engine/rain.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/openmeteo-mumbai-2026.json', import.meta.url), 'utf8'));
const ok = (body) => async () => ({ ok: true, json: async () => body });

test('rainUrl rounds coordinates to 2 decimals and asks for local days', () => {
  const u = new URL(rainUrl(19.07612, 72.877656, '2026-06-01', '2026-12-21'));
  assert.equal(u.host, 'archive-api.open-meteo.com');
  assert.equal(u.searchParams.get('latitude'), '19.08');
  assert.equal(u.searchParams.get('longitude'), '72.88');
  assert.equal(u.searchParams.get('daily'), 'precipitation_sum');
  assert.equal(u.searchParams.get('timezone'), 'auto');
  assert.equal(new URL(forecastUrl(19.076, 72.877)).host, 'api.open-meteo.com');
});

test('parseRain reads the real Mumbai monsoon', () => {
  const r = parseRain(fixture);
  assert.equal(r.utcOffset, 19800);
  assert.equal(r.days['2026-07-05'], 136.9);
  assert.equal(Object.keys(r.days).length, 204);
});

test('getRain returns parsed days', async () => {
  const r = await getRain(ok(fixture), 19.08, 72.88, '2026-06-01', '2026-12-21');
  assert.equal(r.days['2026-07-23'], 107);
  assert.equal(r.unavailable, undefined);
});

test('getRain never throws: network error or bad status means unavailable', async () => {
  const down = await getRain(async () => { throw new Error('timeout'); }, 19.08, 72.88, '2026-06-01', '2026-12-21');
  assert.deepEqual(down, { days: {}, utcOffset: 19800, unavailable: true });
  const bad = await getRain(async () => ({ ok: false, status: 500 }), 19.08, 72.88, '2026-06-01', '2026-12-21');
  assert.equal(bad.unavailable, true);
  const f = await getForecast(async () => { throw new Error('x'); }, 19.08, 72.88);
  assert.equal(f.unavailable, true);
});

test('IMD categories', () => {
  assert.equal(imdCategory(64.4), 'normal');
  assert.equal(imdCategory(64.5), 'heavy');
  assert.equal(imdCategory(115.6), 'very heavy');
  assert.equal(imdCategory(204.5), 'extremely heavy');
});
