// "Load sample building": a facilities team imports its paper logbook. Readings are sample data;
// rainfall is real Open-Meteo data for Mumbai. Every level comes from replaying the engine, not from fixtures.
import { evaluate, nextLevel, LEVELS, CADENCE_DAYS, DAY } from './engine/risk.js';

const BASE_T = Date.parse('2026-06-01T04:30:00Z'); // installed 1 Jun 2026, 10:00 IST
export const TRY_IT = { gauge: 'G-12', opening: 1.1, slip: 0.0 };

const GAUGES = [
  { label: 'G-01', place: 'Entrance lobby, ground floor', element: 'infill wall' },
  { label: 'G-04', place: 'Terrace parapet, east side', element: 'parapet wall' },
  { label: 'G-07', place: 'Tower B stairwell, 3rd floor', element: 'load-bearing wall' },
  { label: 'G-12', place: 'Flat 302 bedroom, over the window lintel', element: 'lintel beam' },
];

// Value of each gauge at week w after baseline; `fromEnd` counts weeks back from the last reading.
const SHAPE = {
  'G-01': (w) => [0, 0.1, 0.1, 0.2, 0.1][w % 5],
  'G-04': (w) => Math.min(0.6, 0.025 * w),
  'G-07': (w) => {
    const pre = [0, 0.1, 0.1, 0.2, 0.2]; // 1 Jun .. 29 Jun
    if (w < pre.length) return pre[w];
    if (w <= 7) return 0.8; // 6, 13, 20 Jul: after the 4-6 Jul storms
    return Math.min(1.5, 1.2 + 0.015 * (w - 8)); // after the 22-23 Jul storms, slow creep
  },
  'G-12': (w, fromEnd) => Math.max(0, Math.round((1.0 - 0.05 * fromEnd) * 100) / 100),
};

export function buildSample(now) {
  const last = Math.floor((now - 3 * DAY - BASE_T) / (7 * DAY)); // weekly, up to 3 days ago
  const readings = {};
  for (const g of GAUGES) {
    readings[g.label] = [];
    for (let w = 1; w <= last; w++) {
      readings[g.label].push({ t: BASE_T + w * 7 * DAY, x: SHAPE[g.label](w, last - w), y: 0, source: 'sample' });
    }
  }
  return {
    settings: { building: { name: 'Sample building, Mumbai', lat: 19.08, lon: 72.88 }, emergencyNumber: '112', sample: true },
    gauges: GAUGES.map((g) => ({
      ...g, baseline: { t: BASE_T, x: 0, y: 0 }, thresholds: null, calibratedBy: null, calibratedAt: null,
      level: 'routine', lastTwo: [], unconfirmed: false, nextDueAt: 0, reviewKey: null, requestKeys: [], sample: true,
    })),
    readings,
  };
}

// Replay readings in date order, exactly as if each had arrived on its day.
export function replay(gauge, readings, rain) {
  const g = structuredClone(gauge);
  const done = [];
  let escalation = null;
  for (const r of [...readings].sort((a, b) => a.t - b.t)) {
    done.push({ ...r });
    const v = evaluate(done, g.baseline, r.t, { thresholds: g.thresholds, rain: rain.days, utcOffset: rain.utcOffset });
    const next = nextLevel(g.level, g.lastTwo, v, { thresholds: g.thresholds });
    done.at(-1).level = v.level;
    if (!escalation && LEVELS.indexOf(next.level) >= LEVELS.indexOf('review')) escalation = { at: r.t, rule: v.rule };
    const due = LEVELS[Math.max(LEVELS.indexOf(next.level), LEVELS.indexOf(v.level))];
    Object.assign(g, {
      level: next.level, unconfirmed: next.unconfirmed, lastTwo: [...g.lastTwo, v.level].slice(-2),
      lastVerdict: v, lastReadingAt: r.t, nextDueAt: r.t + CADENCE_DAYS[due] * DAY,
    });
  }
  return { gauge: g, readings: done, escalation };
}
