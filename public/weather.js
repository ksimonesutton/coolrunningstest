/* Cool Runnings weather. 7Timer! CIVIL forecasts via the site's cached proxy.
 * No location request happens until the visitor presses "Use my location".
 * Mthatha data may persist locally; personal coordinates use session storage.
 */
(() => {
  'use strict';

  const HOUR = 60 * 60 * 1000;
  const CACHE_TTL = 3 * HOUR;
  const MAX_CACHE_AGE = 6 * HOUR;
  const REQUEST_TIMEOUT = 14000;
  const DEFAULT = Object.freeze({ lat: -31.59, lon: 28.78, label: 'Mthatha', local: false });
  const memory = new Map();
  const failedRequests = new Map();
  let elements;
  let revision = 0;
  let controller;
  let activePlace = DEFAULT;
  let locating = false;
  let locationRevision = 0;

  function keyFor(place) {
    return place.local
      ? `cr-weather-area-v1:${place.lat.toFixed(2)},${place.lon.toFixed(2)}`
      : 'cr-weather-mthatha-v1';
  }

  function readRecord(place) {
    const key = keyFor(place);
    if (memory.has(key)) return memory.get(key);
    try {
      const storage = place.local ? window.sessionStorage : window.localStorage;
      const record = JSON.parse(storage.getItem(key) || 'null');
      if (record && Number.isFinite(record.fetchedAt) && record.payload) {
        memory.set(key, record);
        return record;
      }
    } catch (_) {
      // Private browsing or disabled storage must not break the page.
    }
    return null;
  }

  function saveRecord(place, record) {
    const key = keyFor(place);
    memory.set(key, record);
    try {
      const storage = place.local ? window.sessionStorage : window.localStorage;
      storage.setItem(key, JSON.stringify(record));
    } catch (_) {
      // In-memory caching still works when browser storage is unavailable.
    }
  }

  function parseForecast(payload, now = Date.now()) {
    const init = String(payload?.init || '');
    if (!/^\d{10}$/.test(init) || !Array.isArray(payload?.dataseries)) {
      throw new Error('The weather service returned an invalid forecast.');
    }
    const year = Number(init.slice(0, 4));
    const month = Number(init.slice(4, 6));
    const day = Number(init.slice(6, 8));
    const hour = Number(init.slice(8, 10));
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23) {
      throw new Error('The weather service returned an invalid date.');
    }
    const modelTime = Date.UTC(year, month - 1, day, hour);
    if (now - modelTime > 24 * HOUR || modelTime - now > 3 * HOUR) {
      throw new Error('The forecast model is out of date.');
    }
    const points = payload.dataseries
      .filter((point) => Number.isFinite(point?.timepoint) && point.timepoint >= 0 &&
        Number.isFinite(point?.temp2m) && point.temp2m >= -100 && point.temp2m <= 65)
      .map((point) => ({ ...point, at: modelTime + point.timepoint * HOUR }));
    if (!points.length) throw new Error('No forecast temperature is available.');
    const point = points.reduce((best, candidate) =>
      Math.abs(candidate.at - now) < Math.abs(best.at - now) ? candidate : best
    );
    if (Math.abs(point.at - now) > 6 * HOUR) {
      throw new Error('The available forecast is out of date.');
    }
    return { temperature: Math.round(point.temp2m), weather: String(point.weather || ''), at: point.at };
  }

  function usableRecord(record, maxAge = MAX_CACHE_AGE) {
    if (!record) return false;
    const age = Date.now() - record.fetchedAt;
    if (age < -60000 || age >= maxAge) return false;
    try { parseForecast(record.payload); return true; } catch (_) { return false; }
  }

  function describeWeather(code) {
    const night = code.endsWith('night');
    const base = code.replace(/(day|night)$/, '');
    const conditions = {
      clear: [night ? 'night' : 'clear', night ? 'Clear night' : 'Clear skies'],
      pcloudy: ['partly', 'Partly cloudy'],
      mcloudy: ['cloud', 'Mostly cloudy'],
      cloudy: ['cloud', 'Cloudy'],
      humid: ['fog', 'Humid conditions'],
      lightrain: ['rain', 'Light rain'],
      oshower: ['rain', 'Scattered showers'],
      ishower: ['rain', 'Isolated showers'],
      rain: ['rain', 'Rain'],
      lightsnow: ['snow', 'Light snow'],
      snow: ['snow', 'Snow'],
      rainsnow: ['snow', 'Rain and snow'],
      ts: ['thunder', 'Thunderstorms'],
      tsrain: ['thunder', 'Rain and thunderstorms'],
    };
    const [kind, description] = conditions[base] || ['cloud', 'Local forecast'];
    return { kind, description, night };
  }

  function setStatus(message = '') {
    if (elements.status) elements.status.textContent = message;
  }

  function setPlace(place) {
    activePlace = place;
    elements.location.textContent = place.label;
    if (elements.reset) elements.reset.hidden = !place.local;
  }

  function render(record, place, stale = false) {
    const forecast = parseForecast(record.payload);
    const condition = describeWeather(forecast.weather);
    setPlace(place);
    elements.temperature.textContent = `${forecast.temperature}°`;
    elements.temperature.setAttribute('aria-label', `${forecast.temperature} degrees Celsius`);
    elements.description.textContent = condition.description;
    if (elements.icon) {
      elements.icon.dataset.kind = condition.kind;
      elements.icon.dataset.period = condition.night ? 'night' : 'day';
    }
    const options = { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false };
    if (!place.local) options.timeZone = 'Africa/Johannesburg';
    const time = new Intl.DateTimeFormat('en-ZA', options).format(new Date(forecast.at));
    if (elements.note) {
      elements.note.textContent = `${time} forecast · 7Timer!${stale ? ' · saved' : ''}`;
      elements.note.title = `${new Date(forecast.at).toUTCString()}. ${place.local ? 'Displayed in your device time zone.' : 'Displayed in South Africa Standard Time.'}`;
    }
  }

  function renderUnavailable(place = DEFAULT) {
    setPlace(place);
    elements.temperature.textContent = '—';
    elements.temperature.setAttribute('aria-label', 'Temperature unavailable');
    elements.description.textContent = 'Forecast unavailable';
    if (elements.note) elements.note.textContent = 'Please check again later';
    if (elements.icon) elements.icon.dataset.kind = 'unavailable';
  }

  async function requestForecast(place, signal) {
    const requestController = new AbortController();
    const abort = () => requestController.abort();
    signal.addEventListener('abort', abort, { once: true });
    const timeout = window.setTimeout(abort, REQUEST_TIMEOUT);
    try {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      const params = new URLSearchParams({ lat: place.lat.toFixed(2), lon: place.lon.toFixed(2) });
      const response = await fetch(`/api/weather?${params}`, {
        credentials: 'same-origin',
        cache: 'no-cache',
        signal: requestController.signal,
      });
      if (!response.ok) throw new Error('Weather is temporarily unavailable.');
      const payload = await response.json();
      parseForecast(payload);
      if (Number.isFinite(payload.retrievedAt) &&
          (Date.now() - payload.retrievedAt >= MAX_CACHE_AGE || payload.retrievedAt > Date.now() + 60000)) {
        throw new Error('The saved weather response is out of date.');
      }
      return payload;
    } finally {
      window.clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
    }
  }

  async function retrieveRecord(place, signal) {
    const cached = readRecord(place);
    if (usableRecord(cached, CACHE_TTL)) return { record: cached, stale: false };
    const key = keyFor(place);
    if (Date.now() - (failedRequests.get(key) || 0) < 60000) {
      if (usableRecord(cached)) return { record: cached, stale: true };
      throw new Error('Weather is temporarily unavailable.');
    }
    try {
      const payload = await requestForecast(place, signal);
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      const record = { fetchedAt: Number.isFinite(payload.retrievedAt) ? Math.min(payload.retrievedAt, Date.now()) : Date.now(), payload };
      saveRecord(place, record);
      failedRequests.delete(key);
      return { record, stale: !usableRecord(record, CACHE_TTL) };
    } catch (error) {
      if (signal.aborted) throw error;
      failedRequests.set(key, Date.now());
      if (usableRecord(cached)) return { record: cached, stale: true };
      throw error;
    }
  }

  async function loadWeather(place, message = '') {
    const requestRevision = ++revision;
    controller?.abort();
    controller = new AbortController();
    const currentController = controller;
    setPlace(place);
    setStatus(message);
    const existing = readRecord(place);
    if (usableRecord(existing)) {
      render(existing, place, !usableRecord(existing, CACHE_TTL));
    } else {
      elements.temperature.textContent = '—';
      elements.temperature.setAttribute('aria-label', 'Loading temperature');
      elements.description.textContent = 'Loading forecast';
      if (elements.note) elements.note.textContent = 'Checking the weather…';
    }
    try {
      const { record, stale } = await retrieveRecord(place, currentController.signal);
      if (requestRevision !== revision) return;
      render(record, place, stale);
      if (stale) setStatus('The weather service is unavailable. Showing a saved forecast.');
    } catch (_) {
      if (requestRevision !== revision || currentController.signal.aborted) return;
      if (place.local) {
        const defaultRecord = readRecord(DEFAULT);
        if (usableRecord(defaultRecord)) {
          render(defaultRecord, DEFAULT, !usableRecord(defaultRecord, CACHE_TTL));
        } else {
          renderUnavailable(DEFAULT);
        }
        setStatus('Your local forecast is unavailable. We have returned to Mthatha.');
      } else {
        renderUnavailable(DEFAULT);
        setStatus(message || 'Weather is temporarily unavailable. You can still contact our team below.');
      }
    } finally {
      if (requestRevision === revision && elements.useLocation && !locating) {
        elements.useLocation.disabled = false;
      }
    }
  }

  function requestLocation() {
    if (locating) return;
    if (!navigator.geolocation || !window.isSecureContext) {
      setStatus('Location is unavailable in this browser. Showing Mthatha.');
      if (activePlace.local) loadWeather(DEFAULT, 'Location is unavailable. Showing Mthatha.');
      return;
    }
    locating = true;
    const currentLocationRevision = ++locationRevision;
    elements.useLocation.disabled = true;
    setStatus('Waiting for your location permission…');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (currentLocationRevision !== locationRevision) return;
        locating = false;
        const lat = Number(position.coords.latitude.toFixed(2));
        const lon = Number(position.coords.longitude.toFixed(2));
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          elements.useLocation.disabled = false;
          setStatus('We could not read your location. Showing Mthatha.');
          return;
        }
        loadWeather({ lat, lon, label: 'Your area', local: true });
      },
      (error) => {
        if (currentLocationRevision !== locationRevision) return;
        locating = false;
        elements.useLocation.disabled = false;
        const message = error.code === 1
          ? 'Location permission was not given. Showing Mthatha.'
          : 'We could not find your location. Showing Mthatha.';
        if (activePlace.local) loadWeather(DEFAULT, message);
        else setStatus(message);
      },
      { enableHighAccuracy: false, timeout: REQUEST_TIMEOUT, maximumAge: HOUR }
    );
  }

  function initialise() {
    elements = {
      location: document.getElementById('weather-location'),
      temperature: document.getElementById('weather-temperature'),
      description: document.getElementById('weather-description'),
      note: document.getElementById('weather-note'),
      icon: document.getElementById('weather-icon'),
      status: document.getElementById('weather-status'),
      useLocation: document.getElementById('weather-use-location'),
      reset: document.getElementById('weather-reset'),
    };
    if (!elements.location || !elements.temperature || !elements.description) return;
    elements.useLocation?.addEventListener('click', requestLocation);
    elements.reset?.addEventListener('click', () => {
      locationRevision += 1;
      locating = false;
      if (elements.useLocation) elements.useLocation.disabled = false;
      loadWeather(DEFAULT);
    });
    window.addEventListener('pagehide', () => {
      locationRevision += 1;
      controller?.abort();
    }, { once: true });
    loadWeather(DEFAULT);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initialise, { once: true });
  } else {
    initialise();
  }
})();
