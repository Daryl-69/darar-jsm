import Resolver from '@forge/resolver';
import { fetch } from '@forge/api';
import * as store from './store.js';
import * as jira from './jira.js';
import { scoreRequest, rainFor, DANGER } from './score.js';
import { dailyCheck } from './daily.js';
import { buildSample, replay, TRY_IT } from './sample.js';
import { LABEL, LEVELS, CADENCE_DAYS, DAY } from './engine/risk.js';
import * as text from './text.js';

const deps = () => ({ store, jira, fetch, now: Date.now() });
const idx = (l) => LEVELS.indexOf(l);

export async function onCreated(event) {
  const key = event?.issue?.key;
  if (!key) return;
  try { await scoreRequest(key, deps()); } catch (e) { console.error(`score ${key}: ${e.message}`); }
}

export async function onDaily() {
  try { await dailyCheck(deps()); } catch (e) { console.error(`daily: ${e.message}`); }
}

const series = (readings, off) => readings.flatMap((r) => [
  { date: text.fmtDate(r.t, off), mm: r.x, series: 'Opening (mm)' },
  { date: text.fmtDate(r.t, off), mm: r.y, series: 'Slip (mm)' },
]);

async function gaugeForIssue(key) {
  return (await store.listGauges()).find((g) => g.reviewKey === key || g.requestKeys?.includes(key)) ?? null;
}

async function requireAdmin() {
  const s = (await store.getSettings()) ?? {};
  const allowed = s.projectKey ? await jira.userCan('ADMINISTER_PROJECTS', { projectKey: s.projectKey }) : await jira.userCan('ADMINISTER');
  if (!allowed && !(await jira.userCan('ADMINISTER'))) throw new Error('Only a Jira or project admin can change Darar settings.');
  return s;
}

// Relative portal path; the page adds the site URL it gets from its own context.
const qrUrl = (s, label) => (s.deskId && s.requestTypeId
  ? `/servicedesk/customer/portal/${s.deskId}/create/${s.requestTypeId}?summary=${encodeURIComponent(`Reading ${label}`)}&gauge=${label}`
  : null);

const resolver = new Resolver();

// Portal create panel: gauge list only (no readings, no names).
resolver.define('gauges', async () => {
  const s = (await store.getSettings()) ?? {};
  return { requestTypeId: s.requestTypeId ?? null, gauges: (await store.listGauges()).map((g) => ({ label: g.label, place: g.place })), danger: DANGER };
});

// Portal detail panel: the resident's own request, scored on first view if the trigger hasn't run yet.
resolver.define('verdict', async ({ context }) => {
  const key = context.extension?.request?.key;
  if (!key) return { status: 'ignored' };
  let r = await store.getReq(key);
  if (!r || r.status === 'processing') r = await scoreRequest(key, deps());
  if (r.status !== 'scored' || !r.label) return { status: r.status, reply: r.reply ?? null };
  const g = await store.getGauge(r.label);
  const readings = await store.getReadings(r.label);
  return {
    status: 'scored', label: g.label, place: g.place, action: LABEL[g.level], reply: r.reply,
    chart: series(readings.slice(-16), 19800), decision: g.decision ? text.DECISIONS[g.decision.decision] : null,
    decisionNote: g.decision?.note ?? null, decisionBy: g.decision?.by ?? null,
  };
});

// Agent / engineer panel on review items and reading requests.
resolver.define('evidence', async ({ context }) => {
  const key = context.extension?.issue?.key;
  const g = key && (await gaugeForIssue(key));
  if (!g) return { found: false };
  const s = (await store.getSettings()) ?? {};
  const readings = await store.getReadings(g.label);
  const rain = await rainFor(s, g.baseline.t, deps());
  const rainBars = Object.entries(rain.days).filter(([d, mm]) => mm >= 20 && Date.parse(d) >= g.baseline.t - DAY)
    .map(([d, mm]) => ({ day: text.fmtDay(d), mm }));
  return {
    found: true, isReview: g.reviewKey === key, label: g.label, place: g.place, element: g.element,
    action: LABEL[g.level], level: g.level, unconfirmed: g.unconfirmed, rule: g.lastVerdict?.rule ?? 'No readings yet',
    thresholds: text.thresholdsLine(g, rain.utcOffset), calibrated: Boolean(g.calibratedBy), sample: Boolean(g.sample),
    chart: series(readings, rain.utcOffset), rainBars, rainUnavailable: Boolean(rain.unavailable),
    readings: readings.slice(-8).reverse().map((r) => ({ date: text.fmtDate(r.t, rain.utcOffset), x: r.x, y: r.y, source: r.source, key: r.requestKey ?? '' })),
    decision: g.decision ?? null, canDecide: g.reviewKey === key && (await jira.userCan('EDIT_ISSUES', { issueKey: key })),
    decisions: text.DECISIONS,
  };
});

// The engineer's decision: recorded, sent to every reporter of the gauge, review closed.
resolver.define('decide', async ({ payload, context }) => {
  const key = context.extension?.issue?.key;
  const g = key && (await gaugeForIssue(key));
  if (!g || g.reviewKey !== key) throw new Error('This work item is not a Darar review.');
  if (!(payload?.decision in text.DECISIONS)) throw new Error('Pick a decision.');
  if (!(await jira.userCan('EDIT_ISSUES', { issueKey: key }))) throw new Error('You need permission to edit this work item.');
  const now = Date.now();
  const by = await jira.myName();
  const note = String(payload.note ?? '').slice(0, 1000).trim();
  const latest = (await store.getReadings(g.label)).at(-1) ?? g.baseline;
  // The engineer accepts the reviewed state: change is measured from it from now on, so a crack that
  // stays where the engineer saw it doesn't reopen a review every two readings.
  Object.assign(g, {
    history: [...(g.history ?? []), { baseline: g.baseline, decision: payload.decision, by, at: now }].slice(-10),
    baseline: { t: latest.t, x: latest.x, y: latest.y },
    decision: { decision: payload.decision, note, by, at: now },
    level: 'watch', lastTwo: [], unconfirmed: false, nextDueAt: now + CADENCE_DAYS.watch * DAY,
  });
  const reply = `${text.decisionReply(g, payload.decision, note, by)}\nFrom now on, change is measured from the reading the engineer reviewed (${text.fmtDate(latest.t)}).`;
  await jira.internalComment(key, `Decision recorded by ${by}: ${text.DECISIONS[payload.decision]}.${note ? ` ${note}` : ''}`);
  for (const k of g.requestKeys.slice(-20)) await jira.publicComment(k, reply);
  await jira.closeReview(key);
  g.reviewKey = null;
  await store.saveGauge(g);
  return { ok: true, told: Math.min(g.requestKeys.length, 20) };
});

// Darar page: what needs action first.
resolver.define('attention', async () => {
  const s = (await store.getSettings()) ?? {};
  const now = Date.now();
  const gauges = await store.listGauges();
  const rows = gauges.map((g) => ({
    label: g.label, place: g.place, element: g.element ?? '', level: g.level, action: LABEL[g.level],
    rule: g.lastVerdict?.rule ?? 'No readings yet', reviewKey: g.reviewKey, unconfirmed: g.unconfirmed,
    lastReading: g.lastReadingAt ? text.fmtDate(g.lastReadingAt) : '-', nextDue: g.nextDueAt ? text.fmtDate(g.nextDueAt) : '-',
    overdueDays: g.nextDueAt && g.nextDueAt < now ? Math.floor((now - g.nextDueAt) / DAY) : 0,
    calibrated: Boolean(g.calibratedBy), qr: qrUrl(s, g.label), sample: Boolean(g.sample),
  }));
  const needs = rows.filter((r) => idx(r.level) >= idx('review') || r.overdueDays > 0)
    .sort((a, b) => idx(b.level) - idx(a.level) || b.overdueDays - a.overdueDays);
  return {
    configured: Boolean(s.deskId && s.requestTypeId), building: s.building ?? null, needs, rows,
    onSchedule: rows.length - needs.length, lastDaily: s.lastDaily ?? null, tryIt: TRY_IT,
  };
});

resolver.define('settings.get', async () => {
  const s = (await store.getSettings()) ?? {};
  const desks = await jira.listDesks().catch(() => []);
  const types = s.deskId ? await jira.listRequestTypes(s.deskId).catch(() => []) : [];
  return { settings: s, desks, types };
});

resolver.define('settings.save', async ({ payload }) => {
  const s = await requireAdmin();
  const desk = payload.deskId ? (await jira.listDesks()).find((d) => d.id === payload.deskId) : null;
  const lat = Number(payload.lat);
  const lon = Number(payload.lon);
  if (payload.lat !== undefined && !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new Error('Latitude/longitude look wrong.');
  const next = {
    ...s,
    ...(desk ? { deskId: desk.id, projectKey: desk.projectKey } : {}),
    ...(payload.requestTypeId ? { requestTypeId: String(payload.requestTypeId) } : {}),
    ...(payload.lat !== undefined ? { building: { name: String(payload.name ?? 'Building').slice(0, 80), lat, lon } } : {}),
    ...(payload.emergencyNumber ? { emergencyNumber: String(payload.emergencyNumber).slice(0, 12) } : {}),
  };
  await store.saveSettings(next);
  return next;
});

resolver.define('requestType.create', async () => {
  const s = await requireAdmin();
  if (!s.deskId) throw new Error('Pick the service project first.');
  const t = await jira.createGaugeRequestType(s.deskId, s.projectKey);
  await store.saveSettings({ ...s, requestTypeId: t.id });
  return t;
});

resolver.define('gauge.save', async ({ payload }) => {
  await requireAdmin();
  const label = String(payload.label ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{1,12}$/.test(label)) throw new Error('Use a short label like G-07.');
  const old = await store.getGauge(label);
  const num = (v, d) => (v === '' || v === undefined || v === null ? d : Number(v));
  const thresholds = payload.reviewChange || payload.urgentChange
    ? { review: { change: num(payload.reviewChange, 1.0) }, urgent: { change: num(payload.urgentChange, 2.0) } } : old?.thresholds ?? null;
  const g = {
    level: 'routine', lastTwo: [], unconfirmed: false, nextDueAt: Date.now() + 30 * DAY, reviewKey: null, requestKeys: [],
    ...old, label, place: String(payload.place ?? old?.place ?? '').slice(0, 80), element: String(payload.element ?? old?.element ?? '').slice(0, 40),
    baseline: old?.baseline ?? { t: Date.now(), x: num(payload.baseX, 0), y: num(payload.baseY, 0) },
    thresholds,
    calibratedBy: payload.engineer ? String(payload.engineer).slice(0, 60) : old?.calibratedBy ?? null,
    calibratedAt: payload.engineer ? Date.now() : old?.calibratedAt ?? null,
  };
  await store.saveGauge(g);
  return { label };
});

resolver.define('sample.load', async () => {
  const s = await requireAdmin();
  const now = Date.now();
  const sample = buildSample(now);
  const settings = { ...s, ...sample.settings, emergencyNumber: s.emergencyNumber ?? '112' };
  await store.saveSettings(settings);
  const rain = await rainFor(settings, sample.gauges[0].baseline.t, { store, fetch, now });
  const found = [];
  for (const g of sample.gauges) {
    const old = await store.getGauge(g.label);
    const { gauge, readings, escalation } = replay({ ...g, requestKeys: old?.requestKeys ?? [] }, sample.readings[g.label], rain);
    const openReview = old?.reviewKey && (await jira.getStatusCategory(old.reviewKey)) !== 'done' ? old.reviewKey : null;
    if (openReview) gauge.reviewKey = openReview; // reloading the sample must not duplicate reviews
    else if (idx(gauge.level) >= idx('review') && settings.projectKey) {
      gauge.reviewKey = await jira.createReview({
        projectKey: settings.projectKey, summary: `${text.reviewSummary(gauge)} (found on logbook import)`, priority: gauge.level === 'urgent' ? 'Highest' : 'High',
        description: `Found on logbook import: this gauge crossed the line on ${text.fmtDate(escalation.at)} (${escalation.rule}) and nobody was told.\n${text.reviewDescription({ gauge, verdict: gauge.lastVerdict, readings, rain })}\nSample building: readings are sample data; rainfall is real Open-Meteo data.`,
      });
      found.push({ label: gauge.label, reviewKey: gauge.reviewKey, since: text.fmtDate(escalation.at) });
    }
    await store.saveReadings(g.label, readings);
    await store.saveGauge(gauge);
  }
  return { gauges: sample.gauges.length, found, rainUnavailable: Boolean(rain.unavailable), tryIt: TRY_IT };
});

resolver.define('daily.run', async () => {
  await requireAdmin();
  return dailyCheck(deps());
});

export const handler = resolver.getDefinitions();
