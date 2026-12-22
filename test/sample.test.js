import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSample, replay, TRY_IT } from '../src/sample.js';
import { evaluate, nextLevel, DAY } from '../src/engine/risk.js';
import { parseRain } from '../src/engine/rain.js';

const rain = parseRain(JSON.parse(readFileSync(new URL('./fixtures/openmeteo-mumbai-2026.json', import.meta.url), 'utf8')));
const NOW = Date.parse('2026-12-22T06:00:00Z');
const run = (now = NOW) => {
  const s = buildSample(now);
  return Object.fromEntries(s.gauges.map((g) => [g.label, replay(g, s.readings[g.label], rain)]));
};

test('sample has four gauges with weekly logbook readings up to 3 days ago', () => {
  const s = buildSample(NOW);
  assert.deepEqual(s.gauges.map((g) => g.label), ['G-01', 'G-04', 'G-07', 'G-12']);
  for (const g of s.gauges) {
    const r = s.readings[g.label];
    assert.ok(r.length >= 25, `${g.label} has ${r.length}`);
    assert.ok(r.at(-1).t <= NOW - 3 * DAY && r.at(-1).t > NOW - 10 * DAY);
    assert.ok(r.every((x) => x.source === 'sample'));
  }
  assert.equal(s.settings.building.lat, 19.08);
});

test('replay: G-07 crossed the review line in July and nobody noticed', () => {
  const g = run()['G-07'];
  assert.equal(g.gauge.level, 'review');
  assert.equal(new Date(g.escalation.at).toISOString().slice(0, 10), '2026-07-13');
  assert.match(g.escalation.rule, /136\.9 mm of rain on 2026-07-05/);
});

test('replay: G-01 routine, G-04 closer watch, G-12 one reading from review', () => {
  const r = run();
  assert.equal(r['G-01'].gauge.level, 'routine');
  assert.equal(r['G-04'].gauge.level, 'watch');
  assert.equal(r['G-12'].gauge.level, 'watch');
  assert.deepEqual(r['G-12'].gauge.lastTwo, ['watch', 'review']);
});

test('try-it reading on G-12 opens a review live, on any later date', () => {
  for (const now of [NOW, Date.parse('2027-01-20T06:00:00Z')]) {
    const s = buildSample(now);
    const g = s.gauges.find((x) => x.label === 'G-12');
    const { gauge, readings } = replay(g, s.readings['G-12'], rain);
    const all = [...readings, { t: now, x: TRY_IT.opening, y: TRY_IT.slip }];
    const v = evaluate(all, gauge.baseline, now, { rain: rain.days, utcOffset: rain.utcOffset });
    assert.equal(v.level, 'review');
    assert.equal(nextLevel(gauge.level, gauge.lastTwo, v).level, 'review');
  }
});
