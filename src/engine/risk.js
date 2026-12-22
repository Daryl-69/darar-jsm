// Crack-movement engine. Port of Darar's backend/risk.py with the fixes from the engineer review:
// signed opening/slip, dead band on decisions, rate with its standard error, storm pairs within 7 days.
// Thresholds are illustrative defaults until an engineer sets them per gauge.

export const DAY = 864e5;
const WEEK = 7 * DAY;

export const LEVELS = ['routine', 'watch', 'review', 'urgent'];
export const LABEL = { routine: 'Routine readings', watch: 'Closer watch', review: 'Engineer review', urgent: 'Urgent review' };
export const CADENCE_DAYS = { routine: 30, watch: 7, review: 3, urgent: 1 };
export const DEFAULTS = {
  resolution: 0.5, // mm, what a tell-tale can be read to
  watch: { change: 0.5, rate: 0.10 },
  review: { change: 1.0, rate: 0.25, rainJump: 0.5 },
  urgent: { change: 2.0, rate: 0.50, accel: 2.0, accelMinRate: 0.25 },
  heavyRainMm: 64.5, // IMD "heavy rain", 24 h
  rainPairDays: 7,
  rateWindowDays: 56, rateMinReadings: 4, rateMinSpanDays: 21,
};

const idx = (l) => LEVELS.indexOf(l);
const r2 = (n) => Math.round(n * 100) / 100;
const fmt = (n) => (Math.round(n * 10) / 10).toFixed(1);

export function parseMm(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/\s*mm$/i, '').replace(',', '.');
  return /^[+-]?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

export function dayOf(t, utcOffsetSec = 19800) {
  return new Date(t + utcOffsetSec * 1000).toISOString().slice(0, 10);
}

const dayStart = (day, utcOffsetSec) => Date.parse(`${day}T00:00:00Z`) - utcOffsetSec * 1000;

// Least squares slope with its standard error; points are [weeks, mm].
export function fitRate(points) {
  const n = points.length;
  if (n < 3) return null;
  const mx = points.reduce((s, [x]) => s + x, 0) / n;
  const my = points.reduce((s, [, y]) => s + y, 0) / n;
  const sxx = points.reduce((s, [x]) => s + (x - mx) ** 2, 0);
  if (sxx === 0) return null;
  const rate = points.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / sxx;
  const ssr = points.reduce((s, [x, y]) => s + (y - (my + rate * (x - mx))) ** 2, 0);
  return { rate, se: Math.sqrt(ssr / (n - 2) / sxx) };
}

function channelRate(series, base, key, from, to, T) {
  const pts = [base, ...series].filter((r) => r.t > from && r.t <= to);
  if (base.t > from && base.t <= to && !pts.includes(base)) pts.unshift(base);
  if (pts.length < T.rateMinReadings || pts.at(-1).t - pts[0].t < T.rateMinSpanDays * DAY) return null;
  const fit = fitRate(pts.map((r) => [(r.t - pts[0].t) / WEEK, r[key] - base[key]]));
  return fit && { rate: r2(fit.rate), se: r2(fit.se), significant: Math.abs(fit.rate) >= 2 * fit.se && fit.rate !== 0 };
}

// Movement change across a heavy-rain day, from readings within rainPairDays before and after it.
export function rainJump(readings, base, rain = {}, opts = {}) {
  const T = { ...DEFAULTS, ...opts };
  const off = opts.utcOffset ?? 19800;
  const series = [base, ...readings].sort((a, b) => a.t - b.t);
  const startDay = dayOf(base.t, off);
  let best = null;
  for (const day of Object.keys(rain).filter((d) => rain[d] >= T.heavyRainMm && d >= startDay).sort()) {
    const s = dayStart(day, off);
    const before = series.filter((r) => dayOf(r.t, off) < day && s - r.t <= T.rainPairDays * DAY).at(-1);
    const after = series.find((r) => dayOf(r.t, off) > day && r.t - (s + DAY) <= T.rainPairDays * DAY);
    if (!before || !after) continue;
    const mm = r2(Math.max(after.x - before.x, Math.abs(after.y - before.y)));
    if (!best || mm > best.mm + 1e-9 || (Math.abs(mm - best.mm) < 1e-9 && rain[day] > best.rainMm)) {
      best = { mm, day, rainMm: rain[day] };
    }
  }
  return best;
}

function mergeThresholds(t) {
  t = t ?? {}; // gauges store null until an engineer sets thresholds
  return {
    ...DEFAULTS, ...t,
    watch: { ...DEFAULTS.watch, ...t.watch },
    review: { ...DEFAULTS.review, ...t.review },
    urgent: { ...DEFAULTS.urgent, ...t.urgent },
  };
}

export function evaluate(readings, base, now, opts = {}) {
  const T = mergeThresholds(opts.thresholds);
  const series = [...readings].filter((r) => r.t > base.t && r.t <= now).sort((a, b) => a.t - b.t); // only since the (re)baseline
  const latest = series.at(-1) ?? base;
  const opening = r2(latest.x - base.x);
  const slip = r2(latest.y - base.y);
  const channel = Math.abs(slip) > Math.abs(opening) ? 'slip' : 'opening';
  const change = Math.max(Math.abs(opening), Math.abs(slip));
  const decided = change >= T.resolution ? change : 0; // dead band applies to the decision, not to each reading

  const from = now - T.rateWindowDays * DAY;
  const rate = { opening: channelRate(series, base, 'x', from, now, T), slip: channelRate(series, base, 'y', from, now, T) };
  const sig = ['opening', 'slip'].filter((k) => rate[k]?.significant).map((k) => ({ k, v: Math.abs(rate[k].rate) }));
  const fastest = sig.sort((a, b) => b.v - a.v)[0] ?? null;
  const rateMax = fastest?.v ?? 0;

  const key = channel === 'slip' ? 'y' : 'x';
  const recent = channelRate(series, base, key, now - 28 * DAY, now, { ...T, rateMinReadings: 3, rateMinSpanDays: 14 });
  const older = channelRate(series, base, key, now - 56 * DAY, now - 28 * DAY, { ...T, rateMinReadings: 3, rateMinSpanDays: 14 });
  const acceleration = recent && older && Math.abs(older.rate) >= 0.05 ? r2(Math.abs(recent.rate) / Math.abs(older.rate)) : null;
  const jump = rainJump(series, base, opts.rain, { ...T, utcOffset: opts.utcOffset });

  const moved = `${channel === 'slip' ? 'Slip' : opening < 0 ? 'Closed' : 'Opened'} ${fmt(change)} mm since baseline`;
  const rateText = fastest && `${fastest.k === 'slip' ? 'Slip' : 'Opening'} moving ${rate[fastest.k].rate} ± ${rate[fastest.k].se} mm/week`;
  const rainText = jump && `Moved ${fmt(jump.mm)} mm across ${jump.rainMm} mm of rain on ${jump.day}`;

  let level = 'routine';
  let rule = `No change beyond gauge resolution (${T.resolution} mm)`;
  const lift = (to, why) => { level = to; rule = why; };
  if (decided >= T.watch.change) lift('watch', moved);
  else if (rateMax >= T.watch.rate) lift('watch', rateText);
  if (decided >= T.review.change) lift('review', moved);
  else if (rateMax >= T.review.rate) lift('review', rateText);
  else if (level === 'watch' && jump && jump.mm >= T.review.rainJump) lift('review', rainText);
  if (decided >= T.urgent.change) lift('urgent', moved);
  else if (rateMax >= T.urgent.rate) lift('urgent', rateText);
  else if ((acceleration ?? 0) >= T.urgent.accel && rateMax >= T.urgent.accelMinRate) lift('urgent', `${rateText}, ${acceleration}x faster than the month before`);
  if (opts.danger) lift('urgent', 'Danger reported by the reader');

  return { level, rule, opening, slip, change: r2(change), channel, rate, acceleration, rainJump: jump };
}

// Escalate only when the last two raw levels agree; danger or one urgent-sized change goes at once.
// Never steps down: going back down is the engineer's decision.
export function nextLevel(prev, lastTwo, raw, opts = {}) {
  if (opts.danger) return { level: 'urgent', unconfirmed: false };
  const T = mergeThresholds(opts.thresholds);
  const two = [...lastTwo, raw.level].slice(-2);
  if (raw.level === 'urgent' && raw.change >= T.urgent.change && idx(prev) < idx('urgent')) {
    return { level: 'urgent', unconfirmed: !(two.length === 2 && two[0] === 'urgent') };
  }
  if (two.length < 2) return { level: prev, unconfirmed: false };
  const lo = LEVELS[Math.min(...two.map(idx))];
  return { level: idx(lo) > idx(prev) ? lo : prev, unconfirmed: false };
}
