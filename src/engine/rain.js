// Daily rainfall from Open-Meteo (no key). Only the building's rounded coordinates leave Atlassian.
// Weather data by Open-Meteo.com (CC BY 4.0).

const coords = (lat, lon) => `latitude=${Number(lat).toFixed(2)}&longitude=${Number(lon).toFixed(2)}`;

export const rainUrl = (lat, lon, startDay, endDay) =>
  `https://archive-api.open-meteo.com/v1/archive?${coords(lat, lon)}&start_date=${startDay}&end_date=${endDay}&daily=precipitation_sum&timezone=auto`;

export const forecastUrl = (lat, lon) =>
  `https://api.open-meteo.com/v1/forecast?${coords(lat, lon)}&daily=precipitation_sum&past_days=7&forecast_days=3&timezone=auto`;

export function parseRain(json) {
  const days = {};
  (json?.daily?.time ?? []).forEach((d, i) => {
    const mm = json.daily.precipitation_sum?.[i];
    if (typeof mm === 'number') days[d] = mm;
  });
  return { days, utcOffset: json?.utc_offset_seconds ?? 19800 };
}

async function load(fetchFn, url) {
  try {
    const res = await fetchFn(url);
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
    return parseRain(await res.json());
  } catch {
    return { days: {}, utcOffset: 19800, unavailable: true };
  }
}

export const getRain = (fetchFn, lat, lon, startDay, endDay) => load(fetchFn, rainUrl(lat, lon, startDay, endDay));
export const getForecast = (fetchFn, lat, lon) => load(fetchFn, forecastUrl(lat, lon));

export function imdCategory(mm) {
  if (mm >= 204.5) return 'extremely heavy';
  if (mm >= 115.6) return 'very heavy';
  if (mm >= 64.5) return 'heavy';
  return 'normal';
}
