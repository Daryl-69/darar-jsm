// Once a day (and from the "Run daily check now" button): chase overdue readings, and ask for
// readings before and after forecast heavy rain. Replies go on each gauge's latest portal request,
// so JSM's own customer notifications deliver them.
import { getForecast } from './engine/rain.js';
import { DEFAULTS, dayOf } from './engine/risk.js';
import { fmtDate, fmtDay } from './text.js';

export async function dailyCheck({ store, jira, fetch, now }) {
  const settings = (await store.getSettings()) ?? {};
  const gauges = await store.listGauges();
  const out = { reminders: [], forecast: null, at: now };

  for (const g of gauges) {
    if (!g.nextDueAt || g.nextDueAt > now || g.remindedFor === g.nextDueAt) continue;
    const latest = g.requestKeys?.at(-1) ?? null;
    if (latest) await jira.publicComment(latest, `Reading for ${g.label} (${g.place}) was due on ${fmtDate(g.nextDueAt)}. Please read the gauge and send it through the portal.`);
    await store.saveGauge({ ...g, remindedFor: g.nextDueAt });
    out.reminders.push({ label: g.label, requestKey: latest });
  }

  const { lat, lon } = settings.building ?? {};
  if (lat != null && lon != null) {
    const f = await getForecast(fetch, lat, lon);
    const today = dayOf(now, f.utcOffset);
    const line = settings.heavyRainMm ?? DEFAULTS.heavyRainMm;
    const heavy = Object.entries(f.days).filter(([d, mm]) => d > today && mm >= line).sort()[0];
    out.forecast = f.unavailable ? 'unavailable' : heavy ? { day: heavy[0], mm: heavy[1] } : 'none';
    if (heavy && settings.forecastNotice !== heavy[0]) {
      for (const g of gauges) {
        const latest = g.requestKeys?.at(-1);
        if (latest) await jira.publicComment(latest, `Heavy rain (${heavy[1]} mm) is forecast for ${fmtDay(heavy[0])}. Please read ${g.label} once before the rain and once after it.`);
      }
      settings.forecastNotice = heavy[0];
    }
  }
  await store.saveSettings({ ...settings, lastDaily: out });
  return out;
}
