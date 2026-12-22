// Everything people read. Occupants get facts and the engineer's decision, never a safety verdict.
import { DEFAULTS, LABEL } from './engine/risk.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const local = (t, off = 19800) => new Date(t + off * 1000);
export const fmtDate = (t, off) => { const d = local(t, off); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
export const fmtTime = (t, off) => local(t, off).toISOString().slice(11, 16);
export const fmtDay = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MON[m - 1]} ${y}`; };
const mm = (n) => (Math.round(Math.abs(n) * 10) / 10).toFixed(1);

export const DECISIONS = {
  keep: 'Keep reading the gauge on schedule',
  repair: 'Repair work is being arranged',
  restrict: 'Access to this area is restricted until further notice',
  vacate: 'This area must be vacated',
};

export function thresholdsLine(gauge, off) {
  return gauge.calibratedBy
    ? `Thresholds set by ${gauge.calibratedBy}, ${fmtDate(gauge.calibratedAt, off)}.`
    : 'Uncalibrated defaults (illustrative). Escalations go to the engineer only.';
}

export function residentReply({ gauge, verdict, readings, rain, t, review, pending, danger = [], settings = {} }) {
  const off = rain?.utcOffset ?? 19800;
  const res = gauge.thresholds?.resolution ?? DEFAULTS.resolution;
  const lines = [`Recorded ${gauge.label} (${gauge.place}) at ${fmtTime(t, off)} on ${fmtDate(t, off)}.`];
  const since = fmtDate(gauge.baseline.t, off);
  if (verdict.change < res) lines.push(`Change since ${since}: within what the gauge can show (${res} mm).`);
  else {
    const slip = Math.abs(verdict.slip) >= 0.05 ? `, slip ${mm(verdict.slip)} mm` : '';
    lines.push(`Since ${since} it has ${verdict.opening < 0 ? 'closed' : 'opened'} ${mm(verdict.opening)} mm${slip}.`);
  }
  const k = ['opening', 'slip'].find((c) => verdict.rate[c]?.significant);
  if (k) {
    const r = verdict.rate[k];
    const dir = k === 'slip' ? 'slipping' : r.rate < 0 ? 'closing' : 'opening';
    const n = readings.filter((x) => x.t >= t - 56 * 864e5).length;
    lines.push(`Over the last ${n} readings it has been ${dir} about ${mm(r.rate)} ± ${mm(r.se)} mm a week.`);
  }
  if (verdict.rainJump) lines.push(`It moved ${mm(verdict.rainJump.mm)} mm across the ${verdict.rainJump.rainMm} mm of rain on ${fmtDay(verdict.rainJump.day)}.`);
  if (rain?.unavailable) lines.push('Rainfall data was unavailable for this check.');
  if (review === 'urgent') lines.push('This has been marked urgent. The engineer and the facilities team have been told now.');
  else if (review === 'opened') lines.push(`We've asked the structural engineer to review it (target ${gauge.level === 'urgent' ? 24 : 72} hours).`);
  else if (review === 'open') lines.push('An engineer review is already open for this gauge.');
  else if (pending) lines.push('If the next reading confirms this change, the structural engineer will be asked to review it.');
  if (gauge.unconfirmed) lines.push('Please add a photo and take another reading so the engineer can confirm it.');
  lines.push(`Next reading due ${fmtDate(gauge.nextDueAt, off)}.`);
  lines.push(danger.length
    ? `If you feel unsafe, leave the building and call ${settings.emergencyNumber ?? '112'}.`
    : 'If you see falling concrete, steel bars showing or a new crack in a column or beam, use "Report danger now" on the form.');
  return lines.join('\n');
}

export const rereadReply = (label, known) => known
  ? `We couldn't read this reading for ${label}. Please read the gauge again and enter both numbers in millimetres (for example 1.5 and 0.0).`
  : `We couldn't find gauge "${label || '?'}". Check the label on the sticker, then read the gauge again.`;

export const dangerReply = (settings = {}) =>
  `Thank you. This has been marked urgent and the engineer and the facilities team have been told now.\nIf you feel unsafe, leave the building and call ${settings.emergencyNumber ?? '112'}.`;

export const reporterUpdate = (gauge) =>
  `Update on ${gauge.label} (${gauge.place}): readings from this crack have been sent to the structural engineer for review. The engineer's decision will be posted here.`;

export const reviewSummary = (gauge) => `${gauge.level === 'urgent' ? 'Urgent review' : 'Engineer review'}: ${gauge.label} ${gauge.place}`;

export function reviewDescription({ gauge, verdict, readings, rain, danger = [] }) {
  const off = rain?.utcOffset ?? 19800;
  const r = verdict.rate;
  const rate = (c) => (r[c] ? `${r[c].rate} ± ${r[c].se} mm/week${r[c].significant ? '' : ' (not significant)'}` : 'not enough readings');
  return [
    `${LABEL[gauge.level]} for gauge ${gauge.label}, ${gauge.place} (${gauge.element ?? 'element not recorded'}).`,
    `Why: ${verdict.rule}.`,
    gauge.unconfirmed ? 'Unconfirmed: one reading crossed the urgent line. Check the photo and ask for a confirming reading.' : null,
    danger.length ? `Danger reported: ${danger.join(', ')}.` : null,
    thresholdsLine(gauge, off),
    `Since baseline (${fmtDate(gauge.baseline.t, off)}): opening ${verdict.opening} mm, slip ${verdict.slip} mm.`,
    `Rate: opening ${rate('opening')}; slip ${rate('slip')}.`,
    verdict.acceleration ? `Acceleration: ${verdict.acceleration}x the month before.` : null,
    verdict.rainJump ? `Rain: moved ${verdict.rainJump.mm} mm across ${verdict.rainJump.rainMm} mm on ${fmtDay(verdict.rainJump.day)} (Open-Meteo).` : null,
    'Last readings (observed, opening mm, slip mm, source):',
    ...readings.slice(-8).map((x) => `- ${fmtDate(x.t, off)}: ${x.x}, ${x.y}, ${x.source}${x.requestKey ? ` (${x.requestKey})` : ''}`),
    'Record the decision in the Darar panel on this work item. It is sent to every reporter of this gauge.',
  ].filter(Boolean).join('\n');
}

export function decisionReply(gauge, decision, note, engineer, off) {
  return [
    `The structural engineer has reviewed ${gauge.label} (${gauge.place}).`,
    `Decision: ${DECISIONS[decision]}.`,
    note ? `Note from the engineer: ${note}` : null,
    `Reviewed by ${engineer}. Next reading due ${fmtDate(gauge.nextDueAt, off)}.`,
  ].filter(Boolean).join('\n');
}
