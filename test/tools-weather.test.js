const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createWeather, unitFor, describeCode } = require('../tools/weather.js');
const { fitSize } = require('../tools/screen.js');

function fakeFetch() {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    if (url.includes('geocoding')) {
      return { ok: true, json: async () => (url.includes('Nowhere') ? {} : { results: [{ name: 'Tokyo', country: 'Japan', latitude: 35.69, longitude: 139.69 }] }) };
    }
    return {
      ok: true,
      json: async () => ({
        current: { temperature_2m: 12.3, apparent_temperature: 10.1, weather_code: 2, wind_speed_10m: 8, relative_humidity_2m: 60 },
        daily: { time: ['2026-12-11', '2026-12-12', '2026-12-13'], weather_code: [2, 61, 0], temperature_2m_max: [14, 11, 13], temperature_2m_min: [6, 5, 4], precipitation_probability_max: [10, 80, 0] }
      })
    };
  };
  fn.calls = calls;
  return fn;
}

test('geocode', async () => {
  const w = createWeather({ fetch: fakeFetch() });
  assert.deepEqual(await w.geocode('Tokyo'), { name: 'Tokyo', country: 'Japan', lat: 35.69, lon: 139.69 });
  assert.equal(await w.geocode('Nowhere'), null);
});

test('report, cached for 15 minutes', async () => {
  const f = fakeFetch();
  let now = 0;
  const w = createWeather({ fetch: f, now: () => now });
  const place = { name: 'Tokyo', country: 'Japan', lat: 35.69, lon: 139.69 };
  const r = await w.report({ place, unit: 'c' });
  assert.match(r, /Tokyo, Japan/);
  assert.match(r, /12°C/);
  assert.match(r, /partly cloudy/);
  assert.match(r, /2026-12-12.*rain.*80%/);
  assert.equal(f.calls.length, 1);
  now = 14 * 60000;
  await w.report({ place, unit: 'c' });
  assert.equal(f.calls.length, 1);
  now = 16 * 60000;
  await w.report({ place, unit: 'c' });
  assert.equal(f.calls.length, 2);
  await w.report({ place, unit: 'f' });
  assert.ok(f.calls[2].includes('temperature_unit=fahrenheit'));
});

test('a failed fetch throws a plain message', async () => {
  const w = createWeather({ fetch: async () => { throw new Error('offline'); } });
  await assert.rejects(w.report({ place: { name: 'X', lat: 0, lon: 0 }, unit: 'c' }), /weather/i);
});

test('units and codes', () => {
  assert.equal(unitFor('auto', 'en-US'), 'f');
  assert.equal(unitFor('auto', 'en-GB'), 'c');
  assert.equal(unitFor('c', 'en-US'), 'c');
  assert.equal(unitFor('f', 'de-DE'), 'f');
  assert.equal(describeCode(0), 'clear');
  assert.equal(describeCode(95), 'thunderstorm');
});

test('screenshot size', () => {
  assert.deepEqual(fitSize(3840, 2160), { width: 1568, height: 882 });
  assert.deepEqual(fitSize(1080, 1920), { width: 882, height: 1568 });
  assert.deepEqual(fitSize(1280, 720), { width: 1280, height: 720 });
});
