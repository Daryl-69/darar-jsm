import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scoreRequest, readProperty } from '../src/score.js';
import { DAY } from '../src/engine/risk.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/openmeteo-mumbai-2026.json', import.meta.url), 'utf8'));
const BANNED = /\b(safe|stable|all clear|no risk)\b/i;
const T0 = Date.parse('2026-06-01T04:30:00Z');
const NOW = Date.parse('2026-07-08T05:00:00Z');

function memoryStore(init = {}) {
  const m = new Map(Object.entries(init));
  const get = async (k) => structuredClone(m.get(k) ?? null);
  const set = async (k, v) => { m.set(k, structuredClone(v)); };
  return {
    m,
    getSettings: () => get('settings'), saveSettings: (v) => set('settings', v),
    getGauge: (l) => get(`gauge:${l}`), saveGauge: (g) => set(`gauge:${g.label}`, g),
    listGauges: async () => [...m.entries()].filter(([k]) => k.startsWith('gauge:')).map(([, v]) => structuredClone(v)),
    getReadings: async (l) => (await get(`readings:${l}`)) ?? [], saveReadings: (l, r) => set(`readings:${l}`, r),
    getReq: (k) => get(`req:${k}`), setReq: (k, v) => set(`req:${k}`, v),
    claim: async (k, now) => {
      const seen = m.get(`req:${k}`);
      if (seen && !(seen.status === 'processing' && now - seen.at >= 60_000)) return false;
      m.set(`req:${k}`, { status: 'processing', at: now });
      return true;
    },
    getCache: (k) => get(`cache:${k}`), setCache: (k, v) => set(`cache:${k}`, v),
  };
}

function fakeJira(props, created = '2026-07-08T04:30:00.000+0000') {
  const calls = { comments: [], reviews: [], updates: [], links: [] };
  return {
    calls,
    getIssue: async (key) => ({ key, created, projectKey: 'FAC', statusCategory: 'new' }),
    getDararProperty: async (key) => props[key] ?? null,
    publicComment: async (key, text) => { calls.comments.push({ key, text }); },
    createReview: async (r) => { calls.reviews.push(r); return `FAC-${100 + calls.reviews.length}`; },
    updateReview: async (key, u) => { calls.updates.push({ key, ...u }); },
    getStatusCategory: async () => 'new',
    link: async (a, b) => { calls.links.push([a, b]); },
  };
}

const settings = { deskId: '1', projectKey: 'FAC', building: { name: 'Sample building', lat: 19.08, lon: 72.88 }, emergencyNumber: '112' };
const gauge = (over = {}) => ({
  label: 'G-07', place: 'Tower B stairwell, 3rd floor', element: 'wall',
  baseline: { t: T0, x: 0, y: 0 }, thresholds: null, calibratedBy: null, calibratedAt: null,
  level: 'routine', lastTwo: [], unconfirmed: false, nextDueAt: 0, reviewKey: null, requestKeys: [], ...over,
});
const okFetch = async () => ({ ok: true, json: async () => fixture });
const deps = (store, jira, fetch = okFetch) => ({ store, jira, fetch, now: NOW });

test('readProperty accepts both stored shapes', () => {
  assert.deepEqual(readProperty({ fields: [{ key: 'gauge', value: 'G-07' }, { key: 'opening', value: '1.2' }] }), { gauge: 'G-07', opening: '1.2' });
  assert.deepEqual(readProperty({ gauge: 'G-07', opening: '1.2' }), { gauge: 'G-07', opening: '1.2' });
  assert.equal(readProperty(null), null);
});

test('a request without Darar data is ignored', async () => {
  const store = memoryStore({ settings });
  const jira = fakeJira({});
  assert.equal((await scoreRequest('FAC-1', deps(store, jira))).status, 'ignored');
  assert.equal(jira.calls.comments.length, 0);
});

test('a request whose Darar form was left empty is ignored, with no reply', async () => {
  const store = memoryStore({ settings, 'gauge:G-07': gauge() });
  const jira = fakeJira({ 'FAC-11': { fields: [] }, 'FAC-12': { gauge: '', opening: '', slip: '0', danger: [] } });
  assert.equal((await scoreRequest('FAC-11', deps(store, jira))).status, 'ignored');
  assert.equal((await scoreRequest('FAC-12', deps(store, jira))).status, 'ignored');
  assert.equal(jira.calls.comments.length, 0);
});

test('an unreadable value gets one re-read reply, never two', async () => {
  const store = memoryStore({ settings, 'gauge:G-07': gauge() });
  const jira = fakeJira({ 'FAC-2': { gauge: 'G-07', opening: 'abc', slip: '0' } });
  assert.equal((await scoreRequest('FAC-2', deps(store, jira))).status, 'invalid');
  assert.equal((await scoreRequest('FAC-2', deps(store, jira))).status, 'already');
  assert.equal(jira.calls.comments.length, 1);
  assert.match(jira.calls.comments[0].text, /read the gauge again/i);
});

test('a valid reading is stored once and answered once with facts only', async () => {
  const store = memoryStore({ settings, 'gauge:G-07': gauge() });
  const jira = fakeJira({ 'FAC-3': { gauge: 'G-07', opening: '0.3', slip: '0' } });
  assert.equal((await scoreRequest('FAC-3', deps(store, jira))).status, 'scored');
  assert.equal((await scoreRequest('FAC-3', deps(store, jira))).status, 'already');
  assert.equal((await store.getReadings('G-07')).length, 1);
  assert.equal(jira.calls.comments.length, 1);
  const text = jira.calls.comments[0].text;
  assert.match(text, /G-07/);
  assert.match(text, /Next reading due/);
  assert.doesNotMatch(text, BANNED);
});

test('a confirmed move opens one engineer review, the next escalation updates it', async () => {
  const store = memoryStore({ settings, 'gauge:G-07': gauge({ lastTwo: ['review'], requestKeys: ['FAC-4'] }) });
  const jira = fakeJira({ 'FAC-5': { gauge: 'G-07', opening: '1.1', slip: '0' }, 'FAC-6': { gauge: 'G-07', opening: '2.3', slip: '0' } });
  const r = await scoreRequest('FAC-5', deps(store, jira));
  assert.equal(r.gauge.level, 'review');
  assert.equal(jira.calls.reviews.length, 1);
  assert.match(jira.calls.reviews[0].summary, /Engineer review: G-07/);
  assert.deepEqual(jira.calls.links.map(([, b]) => b).sort(), ['FAC-4', 'FAC-5']);
  assert.match(jira.calls.comments.find((c) => c.key === 'FAC-5').text, /asked the structural engineer/);
  assert.ok(jira.calls.comments.some((c) => c.key === 'FAC-4'), 'earlier reporter told too');
  await scoreRequest('FAC-6', { ...deps(store, jira), now: NOW + DAY });
  assert.equal(jira.calls.reviews.length, 1);
  assert.equal(jira.calls.updates.length, 1);
  assert.equal((await store.getGauge('G-07')).level, 'urgent');
});

test('danger reported goes straight to urgent review with the emergency line', async () => {
  const store = memoryStore({ settings, 'gauge:G-07': gauge() });
  const jira = fakeJira({ 'FAC-7': { gauge: 'G-07', opening: '0', slip: '0', danger: ['exposed_steel'] } });
  const r = await scoreRequest('FAC-7', deps(store, jira));
  assert.equal(r.gauge.level, 'urgent');
  assert.match(jira.calls.reviews[0].summary, /Urgent review/);
  assert.match(jira.calls.comments[0].text, /call 112/);
});

test('a closing crack is described as closing', async () => {
  const store = memoryStore({ settings, 'gauge:G-07': gauge() });
  const jira = fakeJira({ 'FAC-8': { gauge: 'G-07', opening: '-0.6', slip: '0' } });
  await scoreRequest('FAC-8', deps(store, jira));
  assert.match(jira.calls.comments[0].text, /closed 0\.6 mm/);
});

test('rainfall outage still answers and says so', async () => {
  const store = memoryStore({ settings, 'gauge:G-07': gauge() });
  const jira = fakeJira({ 'FAC-9': { gauge: 'G-07', opening: '0.3', slip: '0' } });
  await scoreRequest('FAC-9', deps(store, jira, async () => { throw new Error('down'); }));
  assert.match(jira.calls.comments[0].text, /Rainfall data was unavailable/);
});

test('the storm is named in the reply when it explains the move', async () => {
  const store = memoryStore({
    settings, 'gauge:G-07': gauge({ lastTwo: ['watch'] }),
    'readings:G-07': [{ t: Date.parse('2026-06-29T04:30:00Z'), x: 0.2, y: 0, source: 'logbook' }],
  });
  const jira = fakeJira({ 'FAC-10': { gauge: 'G-07', opening: '0.8', slip: '0' } });
  const r = await scoreRequest('FAC-10', deps(store, jira));
  assert.equal(r.verdict.level, 'review');
  assert.match(jira.calls.comments[0].text, /136\.9 mm of rain on 5 Jul 2026/);
});
