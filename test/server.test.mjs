import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import { createApp, normalizeQuote, numberOrNull } from '../server.mjs';

async function serve(app) {
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base };
}

test('sample mode searches and serves clearly marked illustrative data', async t => {
  const { server, base } = await serve(createApp({ apiKey: '' }));
  t.after(() => server.close());
  const search = await (await fetch(`${base}/api/search?q=apple`)).json();
  assert.equal(search.mode, 'demo');
  assert.equal(search.results[0].symbol, 'AAPL');
  const stock = await (await fetch(`${base}/api/stock?symbol=AAPL&range=1M`)).json();
  assert.equal(stock.mode, 'demo');
  assert.equal(stock.series.length, 23);
  assert.equal(stock.quote.symbol, 'AAPL');
  const day = await (await fetch(`${base}/api/stock?symbol=TSLA&range=1D`)).json();
  assert.equal(day.series[0].close, day.quote.previousClose);
  assert.equal(day.series.at(-1).close, day.quote.price);
  assert.equal((await fetch(`${base}/api/stock?symbol=UNKNOWN`)).status, 404);
});

test('live responses are normalized and cached; refresh only refetches the quote for a monthly chart', async t => {
  const calls = [];
  const mockFetch = async url => {
    calls.push(url.pathname);
    if (url.pathname.endsWith('/quote')) return Response.json({ symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ', currency: 'USD', close: '101.50', previous_close: '100.00', volume: '1200', fifty_two_week: { low: '80', high: '120' } });
    if (url.pathname.endsWith('/time_series')) return Response.json({ status: 'ok', values: [{ datetime: '2026-10-16', close: '101.50' }, { datetime: '2026-10-15', close: '100.00' }] });
    return Response.json({ status: 'ok', data: [{ symbol: 'AAPL', instrument_name: 'Apple Inc.', exchange: 'NASDAQ', currency: 'USD', access: { plan: 'Basic' } }] });
  };
  const { server, base } = await serve(createApp({ apiKey: 'test-key', fetchImpl: mockFetch }));
  t.after(() => server.close());
  const first = await (await fetch(`${base}/api/stock?symbol=AAPL&range=1M`)).json();
  assert.equal(first.quote.change, 1.5);
  assert.equal(first.quote.percentChange, 1.5);
  assert.deepEqual(first.series.map(point => point.close), [100, 101.5]);
  assert.equal(first.cached, false);
  const second = await (await fetch(`${base}/api/stock?symbol=AAPL&range=1M`)).json();
  assert.equal(second.cached, true);
  assert.equal(calls.length, 2);
  await fetch(`${base}/api/stock?symbol=AAPL&range=1M&refresh=1`);
  assert.deepEqual(calls, ['/quote', '/time_series', '/quote']);
});

test('local budget guard stops new provider calls after seven in a rolling minute', async t => {
  let calls = 0;
  const mockFetch = async () => { calls++; return Response.json({ status: 'ok', data: [] }); };
  const { server, base } = await serve(createApp({ apiKey: 'test-key', fetchImpl: mockFetch, now: () => Date.UTC(2026, 9, 17) }));
  t.after(() => server.close());
  for (let index = 0; index < 7; index++) assert.equal((await fetch(`${base}/api/search?q=T${index}`)).status, 200);
  const response = await fetch(`${base}/api/search?q=T7`);
  assert.equal(response.status, 429);
  assert.equal(calls, 7);
  assert.ok(Number(response.headers.get('retry-after')) > 0);
});

test('missing numeric values stay missing', () => {
  assert.equal(numberOrNull(''), null);
  assert.equal(numberOrNull('not a number'), null);
  assert.equal(normalizeQuote({ symbol: 'TEST', close: '42' }).previousClose, null);
});
