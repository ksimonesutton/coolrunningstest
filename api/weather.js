/** Shared forecast proxy: visitors' IPs are not forwarded to the weather provider. */
const CACHE_SECONDS = 3 * 60 * 60;
const memoryCache = new Map();
const inFlight = new Map();
const recentFailures = new Map();
const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": `public, max-age=${CACHE_SECONDS}`,
  "X-Content-Type-Options": "nosniff",
};

function coordinate(value, limit) {
  if (value === null || !/^-?\d+(?:\.\d+)?$/.test(value)) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || Math.abs(number) > limit) return null;
  // Forecast resolution is about 10 km; do not send precise device coordinates.
  return Math.round(number * 10) / 10;
}

function error(message, status) {
  return Response.json({ error: message }, { status, headers: {
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
  } });
}

async function retrieve(lat, lon) {
  const target = new URL("https://www.7timer.info/bin/api.pl");
  target.searchParams.set("lat", String(lat));
  target.searchParams.set("lon", String(lon));
  target.searchParams.set("product", "civil");
  target.searchParams.set("output", "json");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const upstream = await fetch(target.toString(), {
      redirect: "follow", signal: controller.signal,
      headers: {
        "Accept": "application/json",
        "User-Agent": "CoolRunningsHVAC/1.0 (contact +27740904335)",
      },
    });
    if (!upstream.ok) throw new Error(`Forecast provider returned ${upstream.status}`);
    const data = await upstream.json();
    if (!/^\d{10}$/.test(data.init || "") || !Array.isArray(data.dataseries) ||
      !data.dataseries.length || data.dataseries.length > 200) {
      throw new Error("Invalid forecast response");
    }
    const series = data.dataseries.filter(point =>
      Number.isFinite(point.timepoint) && Number.isFinite(point.temp2m) &&
      Number(point.timepoint) >= 0 && Number(point.timepoint) <= 240 &&
      Number(point.temp2m) >= -100 && Number(point.temp2m) <= 70 &&
      typeof point.weather === "string" && point.weather.length < 40
    ).map(({ timepoint, temp2m, weather }) => ({ timepoint, temp2m, weather }));
    if (!series.length) throw new Error("No usable forecast");
    return JSON.stringify({ product: "civil", init: data.init, dataseries: series, retrievedAt: Date.now() });
  } finally { clearTimeout(timer); }
}

async function GET(request) {
  const url = new URL(request.url);
  const lat = coordinate(url.searchParams.get("lat"), 90);
  const lon = coordinate(url.searchParams.get("lon"), 180);
  if (lat === null || lon === null) return error("Valid latitude and longitude are required.", 400);
  const key = `${lat},${lon}`;
  const now = Date.now();
  const cached = memoryCache.get(key);
  if (cached && cached.expires > now) return new Response(cached.body, { headers });
  const cacheUrl = new URL("/api/weather", url.origin);
  cacheUrl.searchParams.set("lat", String(lat));
  cacheUrl.searchParams.set("lon", String(lon));
  const cacheKey = new Request(cacheUrl, { method: "GET" });
  const edgeCache = undefined;
  if (edgeCache) {
    try {
      const hit = await edgeCache.match(cacheKey);
      if (hit) return hit;
    } catch { /* Memory caching still protects repeated requests in this isolate. */ }
  }
  if ((recentFailures.get(key) || 0) > now) return error("Forecast temporarily unavailable. Please try later.", 503);
  try {
    let pending = inFlight.get(key);
    if (!pending) {
      pending = retrieve(lat, lon);
      inFlight.set(key, pending);
    }
    const body = await pending;
    if (memoryCache.size >= 100) memoryCache.delete(memoryCache.keys().next().value);
    memoryCache.set(key, { expires: now + CACHE_SECONDS * 1000, body });
    const response = new Response(body, { headers });
    if (edgeCache) {
      try { await edgeCache.put(cacheKey, response.clone()); } catch { /* Nonfatal. */ }
    }
    return response;
  } catch (cause) {
    if (recentFailures.size >= 100) recentFailures.delete(recentFailures.keys().next().value);
    recentFailures.set(key, now + 60_000);
    return error("Forecast temporarily unavailable. Please try later.", 503);
  } finally { inFlight.delete(key); }
}

export default async function handler(req, res) {
 const url = new URL(req.url, "https://localhost");
 const response = await GET(new Request(url));
 res.statusCode = response.status;
 response.headers.forEach((value,key)=>res.setHeader(key,value));
 res.end(await response.text());
}
