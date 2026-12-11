// Weather from Open-Meteo (free, no key): place search for the city, then now, today and the next 2 days.
// Results are cached for 15 minutes per place and unit.

const CACHE_MS = 15 * 60000;

const CODES = [
  [[0], 'clear'], [[1], 'mostly clear'], [[2], 'partly cloudy'], [[3], 'overcast'], [[45, 48], 'fog'],
  [[51, 53, 55], 'drizzle'], [[56, 57], 'freezing drizzle'], [[61, 63, 65], 'rain'], [[66, 67], 'freezing rain'],
  [[71, 73, 75, 77], 'snow'], [[80, 81, 82], 'rain showers'], [[85, 86], 'snow showers'], [[95], 'thunderstorm'],
  [[96, 99], 'thunderstorm with hail']
];
const describeCode = (c) => (CODES.find(([list]) => list.includes(Number(c))) || [null, 'unknown'])[1];

// Fahrenheit only where people use it (the US); a setting can force either.
function unitFor(setting, locale = '') {
  if (setting === 'c' || setting === 'f') return setting;
  return /^en-US$/i.test(String(locale)) ? 'f' : 'c';
}

function createWeather({ fetch, now = Date.now }) {
  const cache = new Map();

  async function getJson(url) {
    let res;
    try { res = await fetch(url); } catch (err) { throw new Error('Could not get the weather (' + err.message + ').'); }
    if (!res.ok) throw new Error('Could not get the weather (error ' + res.status + ').');
    return res.json();
  }

  async function geocode(city) {
    const q = String(city || '').trim().slice(0, 100);
    if (!q) return null;
    const j = await getJson('https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=' + encodeURIComponent(q));
    const r = j && j.results && j.results[0];
    return r ? { name: r.name, country: r.country || '', lat: r.latitude, lon: r.longitude } : null;
  }

  async function report({ place, unit = 'c' }) {
    const key = [place.lat, place.lon, unit].join(',');
    const hit = cache.get(key);
    if (hit && now() - hit.at < CACHE_MS) return hit.text;
    const f = unit === 'f';
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + place.lat + '&longitude=' + place.lon +
      '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=auto&forecast_days=3' + (f ? '&temperature_unit=fahrenheit&wind_speed_unit=mph' : '');
    const j = await getJson(url);
    const deg = f ? '°F' : '°C', wind = f ? 'mph' : 'km/h';
    const r = (n) => Math.round(Number(n));
    const c = j.current || {}, d = j.daily || {};
    const lines = [`Weather for ${place.name}${place.country ? ', ' + place.country : ''}:`];
    if (c.temperature_2m !== undefined) {
      lines.push(`Now: ${r(c.temperature_2m)}${deg} (feels like ${r(c.apparent_temperature)}${deg}), ${describeCode(c.weather_code)}, ` +
        `wind ${r(c.wind_speed_10m)} ${wind}, humidity ${r(c.relative_humidity_2m)}%.`);
    }
    (d.time || []).forEach((day, i) => {
      lines.push(`${i === 0 ? 'Today, ' : ''}${day}: ${describeCode(d.weather_code[i])}, ${r(d.temperature_2m_min[i])} to ` +
        `${r(d.temperature_2m_max[i])}${deg}, ${r(d.precipitation_probability_max[i] || 0)}% chance of rain or snow.`);
    });
    const text = lines.join('\n');
    cache.set(key, { at: now(), text });
    return text;
  }

  return { geocode, report };
}

module.exports = { createWeather, unitFor, describeCode };
