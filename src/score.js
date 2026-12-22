// Score one portal reading. Shared by the created-issue trigger and the portal panel, so it must be idempotent.
import { parseMm, evaluate, nextLevel, LEVELS, CADENCE_DAYS, DAY, dayOf } from './engine/risk.js';
import { getRain } from './engine/rain.js';
import * as text from './text.js';

export const DANGER = {
  falling_concrete: 'Concrete or plaster falling',
  exposed_steel: 'Steel bars showing',
  new_structural_crack: 'New crack in a column or beam',
  jammed: 'Doors or windows suddenly jamming',
  sagging: 'Floor or ceiling sagging',
  sounds: 'Cracking sounds',
};
const PRIORITY = { urgent: 'Highest', review: 'High' };
const idx = (l) => LEVELS.indexOf(l);

export function readProperty(v) {
  if (!v || typeof v !== 'object') return null;
  if (Array.isArray(v.fields)) return Object.fromEntries(v.fields.map((f) => [f.key, f.value]));
  return v;
}

export async function rainFor(settings, startT, { store, fetch, now }) {
  const { lat, lon } = settings?.building ?? {};
  if (lat == null || lon == null) return { days: {}, utcOffset: 19800, unavailable: true };
  const key = `rain:${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`;
  const today = dayOf(now);
  const start = dayOf(startT);
  const cached = await store.getCache(key);
  if (cached && cached.fetchedDay === today && cached.start <= start) return cached;
  const rain = await getRain(fetch, lat, lon, start, dayOf(now - DAY));
  if (!rain.unavailable) await store.setCache(key, { ...rain, fetchedDay: today, start });
  return rain;
}

async function escalate(gauge, verdict, readings, before, rain, danger, settings, issue, { jira }) {
  const open = gauge.reviewKey && (await jira.getStatusCategory(gauge.reviewKey)) !== 'done';
  const raised = idx(gauge.level) > idx(before);
  if (open && !raised) return 'open';
  const summary = text.reviewSummary(gauge);
  if (open) {
    await jira.updateReview(gauge.reviewKey, { priority: PRIORITY[gauge.level], comment: `${summary}\nWhy: ${verdict.rule}` });
    return gauge.level === 'urgent' ? 'urgent' : 'open';
  }
  gauge.reviewKey = await jira.createReview({
    projectKey: settings.reviewProjectKey || issue.projectKey, summary, priority: PRIORITY[gauge.level],
    description: text.reviewDescription({ gauge, verdict, readings, rain, danger: danger.map((d) => DANGER[d]) }),
  });
  for (const k of gauge.requestKeys) await jira.link(gauge.reviewKey, k);
  for (const k of gauge.requestKeys.filter((k) => k !== issue.key).slice(-10)) await jira.publicComment(k, text.reporterUpdate(gauge));
  return gauge.level === 'urgent' ? 'urgent' : 'opened';
}

export async function scoreRequest(key, deps) {
  const { store, jira, now } = deps;
  const seen = await store.getReq(key);
  if (seen && (seen.status !== 'processing' || now - seen.at < 60_000)) return { ...seen, status: 'already' };
  const prop = readProperty(await jira.getDararProperty(key));
  if (!prop) return { status: 'ignored' };
  // shortcut: check-then-set guard; a trigger and a panel landing in the same second could both score. Upgrade to a KVS transaction if seen.
  await store.setReq(key, { status: 'processing', at: now });

  const settings = (await store.getSettings()) ?? {};
  const danger = (Array.isArray(prop.danger) ? prop.danger : []).filter((d) => d in DANGER);
  const label = String(prop.gauge ?? '').trim().toUpperCase();
  const gauge = label ? await store.getGauge(label) : null;
  const x = parseMm(prop.opening);
  const y = parseMm(prop.slip ?? 0);
  const valid = Boolean(gauge) && x !== null && y !== null && Math.abs(x) <= 25 && Math.abs(y) <= 25;

  if (!valid && !danger.length) {
    const reply = text.rereadReply(label, Boolean(gauge));
    await jira.publicComment(key, reply);
    await store.setReq(key, { status: 'invalid', at: now, reply });
    return { status: 'invalid', reply };
  }

  const issue = await jira.getIssue(key);
  if (!gauge) { // danger with no known gauge: urgent review for the building
    const reviewKey = await jira.createReview({
      projectKey: settings.reviewProjectKey || issue.projectKey, summary: 'Urgent review: danger reported', priority: 'Highest',
      description: `Danger reported on ${key}: ${danger.map((d) => DANGER[d]).join(', ')}.`,
    });
    await jira.link(reviewKey, key);
    const reply = text.dangerReply(settings);
    await jira.publicComment(key, reply);
    const result = { status: 'scored', at: now, level: 'urgent', reviewKey, reply };
    await store.setReq(key, result);
    return result;
  }

  const t = Math.min(Date.parse(issue.created) || now, now);
  let readings = await store.getReadings(gauge.label);
  if (valid) readings = [...readings, { t, x, y, requestKey: key, source: 'portal' }].sort((a, b) => a.t - b.t);
  const rain = await rainFor(settings, gauge.baseline.t, deps);
  const opts = { thresholds: gauge.thresholds, danger: danger.length > 0 };
  const verdict = evaluate(readings, gauge.baseline, now, { ...opts, rain: rain.days, utcOffset: rain.utcOffset });
  const next = nextLevel(gauge.level, gauge.lastTwo, verdict, opts);
  const mine = readings.find((r) => r.requestKey === key);
  if (mine) mine.level = verdict.level;

  const before = gauge.level;
  Object.assign(gauge, {
    lastTwo: [...gauge.lastTwo, verdict.level].slice(-2),
    level: next.level, unconfirmed: next.unconfirmed, lastVerdict: verdict, lastReadingAt: t,
    requestKeys: [...new Set([...gauge.requestKeys, key])].slice(-20),
    nextDueAt: now + CADENCE_DAYS[LEVELS[Math.max(idx(next.level), idx(verdict.level))]] * DAY,
  });
  const review = idx(gauge.level) >= idx('review')
    ? await escalate(gauge, verdict, readings, before, rain, danger, settings, issue, deps) : null;
  await store.saveReadings(gauge.label, readings);
  await store.saveGauge(gauge);

  const pending = idx(verdict.level) >= idx('review') && idx(verdict.level) > idx(gauge.level);
  const reply = text.residentReply({ gauge, verdict, readings, rain, t, review, pending, danger, settings });
  await jira.publicComment(key, reply);
  const result = { status: 'scored', at: now, label: gauge.label, verdict, level: gauge.level, unconfirmed: gauge.unconfirmed, nextDueAt: gauge.nextDueAt, reviewKey: gauge.reviewKey, reply };
  await store.setReq(key, result);
  return { ...result, gauge };
}
