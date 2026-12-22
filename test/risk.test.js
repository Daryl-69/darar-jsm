import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY, LEVELS, LABEL, CADENCE_DAYS, parseMm, fitRate, dayOf, rainJump, evaluate, nextLevel,
} from '../src/engine/risk.js';

const T0 = Date.parse('2026-06-01T04:30:00Z'); // 10:00 IST
const base = { t: T0, x: 0, y: 0 };
const weekly = (xs, start = T0, y = () => 0) =>
  xs.map((x, i) => ({ t: start + (i + 1) * 7 * DAY, x, y: y(i) }));
const at = (readings) => readings.at(-1).t;

test('levels, labels and cadence', () => {
  assert.deepEqual(LEVELS, ['routine', 'watch', 'review', 'urgent']);
  assert.equal(LABEL.review, 'Engineer review');
  assert.equal(CADENCE_DAYS.routine, 30);
  assert.equal(CADENCE_DAYS.watch, 7);
  assert.equal(CADENCE_DAYS.review, 3);
  assert.equal(CADENCE_DAYS.urgent, 1);
});

test('parseMm accepts comma decimals and units, rejects junk', () => {
  assert.equal(parseMm('0,8'), 0.8);
  assert.equal(parseMm('0.8 mm'), 0.8);
  assert.equal(parseMm(' -1.2 '), -1.2);
  assert.equal(parseMm(2), 2);
  assert.equal(parseMm('abc'), null);
  assert.equal(parseMm(''), null);
  assert.equal(parseMm('1.2.3'), null);
  assert.equal(parseMm(undefined), null);
  assert.equal(parseMm(Number.NaN), null);
});

test('dayOf uses the local day (IST boundary)', () => {
  assert.equal(dayOf(Date.parse('2026-07-05T20:00:00Z'), 19800), '2026-07-06');
  assert.equal(dayOf(Date.parse('2026-07-05T18:00:00Z'), 19800), '2026-07-05');
});

test('fitRate returns slope and standard error, null when too few points', () => {
  const r = fitRate([[0, 0], [1, 0.3], [2, 0.6], [3, 0.9]]);
  assert.ok(Math.abs(r.rate - 0.3) < 1e-9);
  assert.ok(r.se < 1e-9);
  assert.equal(fitRate([[0, 0], [1, 0.3]]), null);
});

test('baseline only: routine, no NaN anywhere', () => {
  const v = evaluate([], base, T0 + DAY);
  assert.equal(v.level, 'routine');
  assert.equal(v.opening, 0);
  assert.equal(v.rate.opening, null);
  assert.ok(!JSON.stringify(v).includes('NaN'));
});

test('change inside gauge resolution stays routine', () => {
  const r = weekly([0.4]);
  assert.equal(evaluate(r, base, at(r)).level, 'routine');
});

test('change at resolution moves to closer watch', () => {
  const r = weekly([0.5]);
  assert.equal(evaluate(r, base, at(r)).level, 'watch');
});

test('1.0 mm opening asks for engineer review', () => {
  const r = weekly([1.0]);
  const v = evaluate(r, base, at(r));
  assert.equal(v.level, 'review');
  assert.equal(v.channel, 'opening');
});

test('closing crack is movement too, reported as negative opening', () => {
  const r = weekly([-1.2]);
  const v = evaluate(r, base, at(r));
  assert.equal(v.opening, -1.2);
  assert.equal(v.level, 'review');
});

test('slip only is judged on its own channel', () => {
  const r = weekly([0], T0, () => 1.1);
  const v = evaluate(r, base, at(r));
  assert.equal(v.channel, 'slip');
  assert.equal(v.level, 'review');
  assert.match(v.rule, /slip/i);
});

test('engineer case: 0.4, 0.4, 0.6 a week apart never reaches review', () => {
  const r = weekly([0.4, 0.4, 0.6]);
  const v = evaluate(r, base, at(r));
  assert.equal(v.level, 'watch');
  const r4 = [...r, { t: at(r) + 3 * DAY, x: 0.6, y: 0 }];
  assert.notEqual(evaluate(r4, base, at(r4)).level, 'review');
});

test('rate needs 4 readings over 21 days', () => {
  assert.equal(evaluate(weekly([0.1, 0.2]), base, T0 + 14 * DAY).rate.opening, null);
  const close = [0.1, 0.2, 0.3].map((x, i) => ({ t: T0 + (i + 1) * 3 * DAY, x, y: 0 }));
  assert.equal(evaluate(close, base, at(close)).rate.opening, null);
  const ok = weekly([0.1, 0.2, 0.3]);
  assert.ok(Math.abs(evaluate(ok, base, at(ok)).rate.opening.rate - 0.1) < 1e-9);
});

test('steady creep: review at 1.2 mm, urgent past 2.0 mm', () => {
  const r6 = weekly([0.3, 0.6, 0.9, 1.2, 1.5, 1.8]);
  assert.equal(evaluate(r6, base, at(r6)).level, 'review');
  const r7 = weekly([0.3, 0.6, 0.9, 1.2, 1.5, 1.8, 2.1]);
  assert.equal(evaluate(r7, base, at(r7)).level, 'urgent');
});

test('fast significant rate alone is urgent', () => {
  const r = weekly([0.5, 1.0, 1.5]);
  const v = evaluate(r, base, at(r));
  assert.equal(v.level, 'urgent');
  assert.match(v.rule, /week/);
});

test('seasonal open and close never asks for review', () => {
  const xs = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.6, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.1];
  const r = weekly(xs);
  for (let i = 1; i <= r.length; i++) {
    const level = evaluate(r.slice(0, i), base, r[i - 1].t).level;
    assert.ok(level === 'routine' || level === 'watch', `week ${i}: ${level}`);
  }
});

test('storm step: 0.6 mm across 136.9 mm of rain lifts watch to review', () => {
  const rain = { '2026-07-05': 136.9 };
  const r = [
    { t: Date.parse('2026-06-15T04:30:00Z'), x: 0.1, y: 0 },
    { t: Date.parse('2026-06-29T04:30:00Z'), x: 0.2, y: 0 },
    { t: Date.parse('2026-07-08T04:30:00Z'), x: 0.8, y: 0 },
  ];
  const v = evaluate(r, base, at(r), { rain, utcOffset: 19800 });
  assert.equal(v.level, 'review');
  assert.deepEqual(v.rainJump, { mm: 0.6, day: '2026-07-05', rainMm: 136.9 });
  assert.match(v.rule, /rain/i);
});

test('storm with readings too far apart is not blamed', () => {
  const rain = { '2026-07-05': 136.9 };
  const r = [
    { t: Date.parse('2026-06-15T04:30:00Z'), x: 0.2, y: 0 },
    { t: Date.parse('2026-07-08T04:30:00Z'), x: 0.8, y: 0 },
  ];
  const v = evaluate(r, base, at(r), { rain, utcOffset: 19800 });
  assert.equal(v.rainJump, null);
  assert.equal(v.level, 'watch');
});

test('storm before the baseline is ignored', () => {
  const rain = { '2026-05-20': 120 };
  assert.equal(rainJump(weekly([0.8]), base, rain, { utcOffset: 19800 }), null);
});

test('ties between storm days credit the heavier rain', () => {
  const rain = { '2026-07-04': 78.1, '2026-07-05': 136.9 };
  const r = [
    { t: Date.parse('2026-06-29T04:30:00Z'), x: 0.2, y: 0 },
    { t: Date.parse('2026-07-07T04:30:00Z'), x: 0.8, y: 0 },
  ];
  assert.equal(rainJump(r, base, rain, { utcOffset: 19800 }).day, '2026-07-05');
});

test('per-gauge thresholds override the defaults', () => {
  const r = weekly([1.2]);
  const v = evaluate(r, base, at(r), { thresholds: { review: { change: 1.5 } } });
  assert.equal(v.level, 'watch');
});

test('after an engineer re-baselines, earlier readings no longer count', () => {
  const r = weekly([0.5, 1.0, 1.5, 1.5, 1.6]);
  const rebase = { t: r[3].t, x: 1.5, y: 0 };
  const v = evaluate(r, rebase, at(r));
  assert.equal(v.level, 'routine');
  assert.equal(v.opening, 0.1);
});

test('danger reported forces urgent review', () => {
  const r = weekly([0]);
  assert.equal(evaluate(r, base, at(r), { danger: true }).level, 'urgent');
});

test('debounce: one raw escalation waits for a confirming reading', () => {
  assert.deepEqual(nextLevel('routine', [], { level: 'review', change: 1.1 }), { level: 'routine', unconfirmed: false });
});

test('debounce: two agreeing readings escalate', () => {
  assert.deepEqual(nextLevel('routine', ['review'], { level: 'review', change: 1.1 }), { level: 'review', unconfirmed: false });
  assert.deepEqual(nextLevel('routine', ['watch'], { level: 'review', change: 1.1 }), { level: 'watch', unconfirmed: false });
});

test('debounce: never steps down on its own', () => {
  assert.deepEqual(nextLevel('review', ['routine'], { level: 'routine', change: 0 }), { level: 'review', unconfirmed: false });
});

test('one big jump goes straight to urgent, marked unconfirmed', () => {
  const r = weekly([2.4]);
  const raw = evaluate(r, base, at(r));
  assert.equal(raw.level, 'urgent');
  assert.deepEqual(nextLevel('routine', [], raw), { level: 'urgent', unconfirmed: true });
  assert.deepEqual(nextLevel('routine', ['urgent'], raw), { level: 'urgent', unconfirmed: false });
});

test('danger overrides debounce', () => {
  assert.deepEqual(nextLevel('routine', [], { level: 'urgent', change: 0 }, { danger: true }), { level: 'urgent', unconfirmed: false });
});
