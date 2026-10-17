import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.join(root, 'public');
const ranges = {
  '1D': { interval: '5min', outputsize: 78, ttl: 2 * 60_000 },
  '1W': { interval: '1h', outputsize: 42, ttl: 10 * 60_000 },
  '1M': { interval: '1day', outputsize: 23, ttl: 30 * 60_000 },
  '3M': { interval: '1day', outputsize: 66, ttl: 60 * 60_000 },
  '1Y': { interval: '1week', outputsize: 53, ttl: 3 * 60 * 60_000 },
};
const samples = {
  AAPL: { name: 'Apple Inc.', exchange: 'NASDAQ', price: 184.32, previousClose: 182.67, open: 182.98, high: 185.04, low: 181.86, volume: 52_840_000, averageVolume: 58_110_000, yearLow: 164.08, yearHigh: 199.62, seed: 3 },
  MSFT: { name: 'Microsoft Corporation', exchange: 'NASDAQ', price: 423.81, previousClose: 420.26, open: 421.14, high: 425.4, low: 419.88, volume: 21_400_000, averageVolume: 23_700_000, yearLow: 348.12, yearHigh: 468.35, seed: 7 },
  NVDA: { name: 'NVIDIA Corporation', exchange: 'NASDAQ', price: 136.42, previousClose: 132.18, open: 133.01, high: 138.6, low: 131.91, volume: 189_300_000, averageVolume: 172_000_000, yearLow: 86.62, yearHigh: 153.13, seed: 11 },
  GOOGL: { name: 'Alphabet Inc.', exchange: 'NASDAQ', price: 174.66, previousClose: 175.39, open: 175.03, high: 176.44, low: 173.2, volume: 25_920_000, averageVolume: 27_360_000, yearLow: 140.53, yearHigh: 191.75, seed: 15 },
  AMZN: { name: 'Amazon.com Inc.', exchange: 'NASDAQ', price: 209.48, previousClose: 207.67, open: 208.3, high: 211.2, low: 206.9, volume: 36_710_000, averageVolume: 41_200_000, yearLow: 151.61, yearHigh: 221.65, seed: 19 },
  TSLA: { name: 'Tesla, Inc.', exchange: 'NASDAQ', price: 246.87, previousClose: 251.04, open: 250.18, high: 252.71, low: 244.56, volume: 93_580_000, averageVolume: 101_100_000, yearLow: 138.8, yearHigh: 299.29, seed: 23 },
};

function loadEnv(text) {
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z_][A-Z_0-9]*)\s*=\s*(.*?)\s*$/);
    if (!match || process.env[match[1]] !== undefined) continue;
    process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

try { loadEnv(await fs.readFile(path.join(root, '.env'), 'utf8')); } catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

export function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function normalizeQuote(data) {
  const price = numberOrNull(data.close);
  const previousClose = numberOrNull(data.previous_close);
  const change = numberOrNull(data.change) ?? (price !== null && previousClose !== null ? price - previousClose : null);
  const percentChange = numberOrNull(data.percent_change) ?? (change !== null && previousClose ? change / previousClose * 100 : null);
  return {
    symbol: data.symbol,
    name: data.name || data.symbol,
    exchange: data.exchange || '',
    currency: data.currency || 'USD',
    price,
    previousClose,
    change,
    percentChange,
    open: numberOrNull(data.open),
    high: numberOrNull(data.high),
    low: numberOrNull(data.low),
    volume: numberOrNull(data.volume),
    averageVolume: numberOrNull(data.average_volume),
    yearLow: numberOrNull(data.fifty_two_week?.low),
    yearHigh: numberOrNull(data.fifty_two_week?.high),
    marketOpen: Boolean(data.is_market_open),
    asOf: data.last_quote_at ? new Date(data.last_quote_at * 1000).toISOString() : data.datetime || null,
  };
}

function sampleQuote(symbol) {
  const sample = samples[symbol];
  return normalizeQuote({
    symbol, name: sample.name, exchange: sample.exchange, currency: 'USD',
    close: sample.price, previous_close: sample.previousClose,
    open: sample.open, high: sample.high, low: sample.low,
    volume: sample.volume, average_volume: sample.averageVolume,
    fifty_two_week: { low: sample.yearLow, high: sample.yearHigh },
    is_market_open: false,
  });
}

function sampleSeries(symbol, range) {
  const sample = samples[symbol];
  const count = { '1D': 78, '1W': 42, '1M': 23, '3M': 66, '1Y': 53 }[range];
  const spread = { '1D': 0.02, '1W': 0.045, '1M': 0.085, '3M': 0.15, '1Y': 0.28 }[range];
  return Array.from({ length: count }, (_, index) => {
    const progress = index / (count - 1);
    const wave = Math.sin((index + sample.seed) * 0.43) * 0.2 + Math.sin((index + sample.seed) * 1.13) * 0.075;
    const baseline = range === '1D'
      ? sample.previousClose + (sample.price - sample.previousClose) * progress
      : sample.price * (1 + spread * (progress - 1) * 0.52);
    const close = baseline + sample.price * spread * wave * Math.sin(Math.PI * progress);
    return { time: String(index + 1), close: index === count - 1 ? sample.price : Math.round(close * 100) / 100, volume: null };
  });
}

function json(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

function problem(status, message, extra = {}) {
  return { status, message, ...extra };
}

export function createApp({ apiKey = process.env.TWELVE_DATA_API_KEY?.trim(), fetchImpl = fetch, now = Date.now } = {}) {
  const mode = apiKey ? 'live' : 'demo';
  const cache = new Map();
  const inFlight = new Map();
  const minuteCalls = [];
  let day = new Date(now()).toISOString().slice(0, 10);
  let dayCalls = 0;

  async function upstream(endpoint, params, key, ttl, bypass = false) {
    const current = now();
    const saved = cache.get(key);
    if (!bypass && saved && saved.expires > current) return { value: saved.value, cached: true, fetchedAt: saved.fetchedAt };
    if (inFlight.has(key)) return inFlight.get(key);
    const request = (async () => {
      const today = new Date(now()).toISOString().slice(0, 10);
      if (today !== day) { day = today; dayCalls = 0; }
      while (minuteCalls.length && minuteCalls[0] <= now() - 60_000) minuteCalls.shift();
      if (minuteCalls.length >= 7 || dayCalls >= 780) {
        if (saved) return { value: saved.value, cached: true, stale: true, fetchedAt: saved.fetchedAt };
        const retryAfter = dayCalls >= 780 ? 3600 : Math.max(1, Math.ceil((minuteCalls[0] + 60_000 - now()) / 1000));
        throw problem(429, 'Local API budget reached. Try again shortly or use cached data.', { retryAfter });
      }
      minuteCalls.push(now());
      dayCalls += 1;
      const url = new URL(`https://api.twelvedata.com/${endpoint}`);
      for (const [name, value] of Object.entries(params)) url.searchParams.set(name, String(value));
      url.searchParams.set('apikey', apiKey);
      let response;
      try { response = await fetchImpl(url, { signal: AbortSignal.timeout(10_000) }); }
      catch { if (saved) return { value: saved.value, cached: true, stale: true, fetchedAt: saved.fetchedAt }; throw problem(502, 'Could not reach the market data provider.'); }
      let data;
      try { data = await response.json(); } catch { throw problem(502, 'Market data returned an unreadable response.'); }
      if (!response.ok || data.status === 'error' || data.code) {
        if (saved && (response.status === 429 || response.status >= 500 || data.code === 429)) return { value: saved.value, cached: true, stale: true, fetchedAt: saved.fetchedAt };
        const status = response.status === 429 || data.code === 429 ? 429 : response.status >= 500 ? 502 : 422;
        throw problem(status, data.message || 'Market data is unavailable for this symbol.');
      }
      const fetchedAt = new Date(now()).toISOString();
      cache.set(key, { value: data, expires: now() + ttl, fetchedAt });
      return { value: data, cached: false, fetchedAt };
    })();
    inFlight.set(key, request);
    try { return await request; } finally { inFlight.delete(key); }
  }

  async function handleApi(req, res, url) {
    if (url.pathname === '/api/status') return json(res, 200, { mode, provider: mode === 'live' ? 'Twelve Data' : 'Sample data', cache: 'memory', refresh: 'manual' });

    if (url.pathname === '/api/search') {
      const query = (url.searchParams.get('q') || '').trim();
      if (!query || query.length > 40) return json(res, 400, { error: 'Enter a stock name or symbol (up to 40 characters).' });
      if (mode === 'demo') {
        const matches = Object.entries(samples).filter(([symbol, item]) => `${symbol} ${item.name}`.toLowerCase().includes(query.toLowerCase()))
          .map(([symbol, item]) => ({ symbol, name: item.name, exchange: item.exchange, currency: 'USD', type: 'Common Stock' }));
        return json(res, 200, { results: matches, mode, cached: true });
      }
      const result = await upstream('symbol_search', { symbol: query, outputsize: 10, show_plan: true }, `search:${query.toLowerCase()}`, 24 * 60 * 60_000);
      const results = (result.value.data || []).filter(item => item.access?.plan === undefined || item.access.plan === 'Basic')
        .map(item => ({ symbol: item.symbol, name: item.instrument_name, exchange: item.exchange, currency: item.currency, type: item.instrument_type }));
      return json(res, 200, { results, mode, cached: result.cached });
    }

    if (url.pathname === '/api/stock') {
      const symbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
      const range = (url.searchParams.get('range') || '1M').toUpperCase();
      if (!/^[A-Z0-9.^-]{1,20}$/.test(symbol)) return json(res, 400, { error: 'Enter a valid stock symbol.' });
      if (!ranges[range]) return json(res, 400, { error: 'Choose a supported chart range.' });
      if (mode === 'demo') {
        if (!samples[symbol]) return json(res, 404, { error: 'This sample symbol is unavailable. Add a Twelve Data key to search more stocks.' });
        return json(res, 200, { quote: sampleQuote(symbol), series: sampleSeries(symbol, range), range, mode, cached: true, fetchedAt: null });
      }
      const settings = ranges[range];
      const refresh = url.searchParams.get('refresh') === '1';
      const quoteResult = await upstream('quote', { symbol }, `quote:${symbol}`, 60_000, refresh);
      let seriesResult, historyError;
      try { seriesResult = await upstream('time_series', { symbol, interval: settings.interval, outputsize: settings.outputsize }, `series:${symbol}:${range}`, settings.ttl, refresh && range === '1D'); }
      catch (error) { historyError = error.message; }
      const series = (seriesResult?.value.values || []).map(point => ({ time: point.datetime, close: numberOrNull(point.close), volume: numberOrNull(point.volume) }))
        .filter(point => point.close !== null).reverse();
      return json(res, 200, {
        quote: normalizeQuote(quoteResult.value), series, range, mode,
        cached: quoteResult.cached && (seriesResult?.cached ?? false),
        stale: Boolean(quoteResult.stale || seriesResult?.stale),
        historyError,
        fetchedAt: quoteResult.fetchedAt,
      });
    }
    return json(res, 404, { error: 'API route not found.' });
  }

  return async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed.' });
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      const relative = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const file = path.resolve(publicRoot, relative);
      if (!file.startsWith(publicRoot + path.sep) && file !== path.join(publicRoot, 'index.html')) return json(res, 403, { error: 'Forbidden.' });
      const content = await fs.readFile(file);
      const extension = path.extname(file);
      const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
      res.writeHead(200, { 'Content-Type': `${types[extension] || 'application/octet-stream'}; charset=utf-8`, 'Cache-Control': 'no-cache' });
      res.end(content);
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'EISDIR') return json(res, 404, { error: 'Page not found.' });
      const status = Number.isInteger(error.status) ? error.status : 502;
      const headers = error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : {};
      json(res, status, { error: error.message || 'Market data is temporarily unavailable.', retryAfter: error.retryAfter }, headers);
    }
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  http.createServer(createApp()).listen(port, '127.0.0.1', () => {
    console.log(`Stock Tracker running at http://127.0.0.1:${port}`);
    console.log(process.env.TWELVE_DATA_API_KEY ? 'Live Twelve Data mode' : 'Sample data mode — add TWELVE_DATA_API_KEY to .env for live data');
  });
}
