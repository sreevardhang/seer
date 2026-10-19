const $ = id => document.getElementById(id);
const state = {
  mode: 'demo', symbol: 'AAPL', range: '1M', quote: null, series: [],
  watchlist: readStore('seer.watchlist', readStore('market-desk.watchlist', ['AAPL', 'MSFT', 'NVDA', 'GOOGL'])),
  lastQuotes: readStore('seer.last-quotes', readStore('market-desk.last-quotes', {})),
  searchResults: [], searchIndex: -1, searchTimer: null, requestId: 0,
};
const rangeNames = { '1D': 'TODAY', '1W': 'PAST WEEK', '1M': 'PAST MONTH', '3M': 'PAST 3 MONTHS', '1Y': 'PAST YEAR' };
const searchInput = $('search');
const searchBox = $('search-results');
const svgNS = 'http://www.w3.org/2000/svg';

function readStore(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value && typeof value === 'object' ? value : fallback;
  } catch { return fallback; }
}

function writeStore(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage is optional. */ }
}

function validWatchlist() {
  if (!Array.isArray(state.watchlist)) state.watchlist = ['AAPL'];
  state.watchlist = [...new Set(state.watchlist.filter(item => typeof item === 'string' && /^[A-Z0-9.^-]{1,20}$/.test(item)))].slice(0, 25);
}

function money(value, currency = 'USD', digits = 2) {
  if (!Number.isFinite(value)) return '—';
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value); }
  catch { return value.toFixed(digits); }
}

function compact(value) {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(value);
}

function signedMoney(value, currency) {
  if (!Number.isFinite(value)) return '—';
  return `${value >= 0 ? '+' : '−'}${money(Math.abs(value), currency)}`;
}

function percent(value) {
  if (!Number.isFinite(value)) return '—';
  return `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(2)}%`;
}

function formattedTime(value) {
  if (!value) return 'Latest available';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `As of ${value}`;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? `As of ${value}` : `As of ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date)}`;
}

function setNotice(message = '', error = false) {
  const notice = $('notice');
  notice.textContent = message;
  notice.classList.toggle('hidden', !message);
  notice.classList.toggle('error', error);
}

async function getJson(url, signal) {
  const response = await fetch(url, { signal });
  let data;
  try { data = await response.json(); } catch { throw new Error('The server returned an unreadable response.'); }
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}

function renderWatchlist() {
  validWatchlist();
  $('watch-count').textContent = String(state.watchlist.length).padStart(2, '0');
  const list = $('watchlist');
  list.replaceChildren();
  for (const symbol of state.watchlist) {
    const stored = state.lastQuotes[symbol];
    const data = stored?.mode === state.mode ? stored : null;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `watch-row${symbol === state.symbol ? ' active' : ''}`;
    button.setAttribute('aria-label', `View ${symbol}`);
    button.setAttribute('aria-current', symbol === state.symbol ? 'true' : 'false');
    const left = document.createElement('span');
    const ticker = document.createElement('span');
    ticker.className = 'watch-symbol';
    ticker.textContent = symbol;
    const name = document.createElement('span');
    name.className = 'watch-name';
    name.textContent = data?.name || 'Select for quote';
    left.append(ticker, name);
    const right = document.createElement('span');
    right.className = 'watch-right';
    const price = document.createElement('span');
    price.className = 'watch-price';
    price.textContent = data ? money(data.price, data.currency) : '—';
    const change = document.createElement('span');
    change.className = `watch-change${data?.percentChange < 0 ? ' negative' : ''}`;
    change.textContent = data ? `${percent(data.percentChange)}${state.mode === 'live' && symbol !== state.symbol ? ' · saved' : ''}` : '—';
    if (data?.lastSeen) button.title = `Last viewed ${new Date(data.lastSeen).toLocaleString()}`;
    right.append(price, change);
    button.append(left, right);
    button.addEventListener('click', () => selectSymbol(symbol));
    list.append(button);
  }
}

function updateWatchButton() {
  const watching = state.watchlist.includes(state.symbol);
  const button = $('watch-button');
  button.classList.toggle('off', !watching);
  button.setAttribute('aria-pressed', String(watching));
  button.querySelector('span').textContent = watching ? 'Watching' : 'Add to watchlist';
  button.setAttribute('aria-label', watching ? `Remove ${state.symbol} from watchlist` : `Add ${state.symbol} to watchlist`);
}

function renderQuote() {
  const quote = state.quote;
  if (!quote) return;
  $('crumb-symbol').textContent = quote.symbol;
  $('symbol-tile').textContent = quote.symbol[0] || '•';
  $('identity-symbol').firstChild.textContent = `${quote.symbol} `;
  $('exchange').textContent = quote.exchange || 'EQUITY';
  $('stock-name').textContent = quote.name;
  $('price').textContent = money(quote.price, quote.currency);
  const change = $('change');
  change.textContent = `${signedMoney(quote.change, quote.currency)}  (${percent(quote.percentChange)})`;
  change.classList.toggle('negative', quote.change < 0);
  $('currency').textContent = quote.currency || 'USD';
  $('market-state').textContent = state.mode === 'demo' ? 'Sample data' : quote.marketOpen ? 'Market open' : 'Market closed / latest available';
  $('quote-time').textContent = state.mode === 'demo' ? 'Illustrative values' : formattedTime(quote.asOf);
  $('stat-open').textContent = money(quote.open, quote.currency);
  $('stat-prev').textContent = money(quote.previousClose, quote.currency);
  $('stat-day').textContent = `${money(quote.low, quote.currency)}  —  ${money(quote.high, quote.currency)}`;
  $('stat-volume').textContent = compact(quote.volume);
  $('stat-avg-volume').textContent = compact(quote.averageVolume);
  $('stat-year').textContent = `${money(quote.yearLow, quote.currency)}  —  ${money(quote.yearHigh, quote.currency)}`;
  const fraction = Number.isFinite(quote.yearLow) && Number.isFinite(quote.yearHigh) && quote.yearHigh > quote.yearLow
    ? Math.max(0, Math.min(1, (quote.price - quote.yearLow) / (quote.yearHigh - quote.yearLow))) : null;
  $('year-position').textContent = fraction === null ? '—' : `${Math.round(fraction * 100)}%`;
  document.querySelector('.range-track').style.setProperty('--position', `${fraction === null ? 50 : fraction * 100}%`);
  $('year-min').textContent = money(quote.yearLow, quote.currency);
  $('year-max').textContent = money(quote.yearHigh, quote.currency);
  updateWatchButton();
  renderWatchlist();
}

function svgElement(name, attributes) {
  const element = document.createElementNS(svgNS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

function axisLabel(value, range) {
  if (state.mode === 'demo') return value;
  if (range === '1D') return value?.slice(11, 16) || '—';
  return value?.slice(5, 10) || '—';
}

function renderChart() {
  const series = state.series.filter(point => Number.isFinite(point.close));
  const chart = $('price-chart');
  chart.replaceChildren();
  const styles = getComputedStyle(document.documentElement);
  const palette = key => styles.getPropertyValue(`--chart-${key}`).trim();
  const chartFont = document.documentElement.dataset.theme === 'document' ? 'Georgia, Times New Roman, serif' : 'Consolas, monospace';
  $('range-label').textContent = rangeNames[state.range];
  $('chart-note').textContent = state.mode === 'demo'
    ? 'Illustrative sample trend. Add a free API key to view actual price history.'
    : 'Historical prices are shown at the selected interval. Intraday coverage depends on the data plan.';
  if (series.length < 2) {
    chart.setAttribute('aria-label', 'No price history available');
    $('chart-move').textContent = 'NO HISTORY';
    $('axis-start').textContent = '—'; $('axis-middle').textContent = '—'; $('axis-end').textContent = '—';
    return;
  }
  const values = series.map(point => point.close);
  const low = Math.min(...values), high = Math.max(...values);
  const spread = Math.max(high - low, Math.abs(high) * .005, .01);
  const min = low - spread * .18, max = high + spread * .18;
  const x = index => 8 + index / (series.length - 1) * 760;
  const y = value => 16 + (1 - (value - min) / (max - min)) * 238;
  for (let line = 0; line < 4; line++) {
    const at = 22 + line * 74;
    chart.append(svgElement('line', { x1: 8, y1: at, x2: 768, y2: at, stroke: palette('grid'), 'stroke-width': 1, 'stroke-dasharray': '3 5' }));
    const label = svgElement('text', { x: 796, y: at + 4, fill: palette('label'), 'font-size': 10, 'text-anchor': 'end', 'font-family': chartFont });
    label.textContent = money(max - (at - 16) / 238 * (max - min), state.quote?.currency).replace(/^[^0-9.-]+/, '');
    chart.append(label);
  }
  const points = series.map((point, index) => `${x(index).toFixed(2)},${y(point.close).toFixed(2)}`);
  const rising = series.at(-1).close >= series[0].close;
  chart.append(svgElement('line', { x1: 8, y1: 270, x2: 768, y2: 270, stroke: palette('label'), 'stroke-width': 1 }));
  chart.append(svgElement('line', { x1: 8, y1: 16, x2: 8, y2: 270, stroke: palette('label'), 'stroke-width': 1 }));
  const color = rising ? palette('up') : palette('down');
  const gradient = svgElement('linearGradient', { id: 'chart-fill', x1: '0', y1: '0', x2: '0', y2: '1' });
  gradient.append(svgElement('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': '.18' }), svgElement('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': '0' }));
  const defs = svgElement('defs', {}); defs.append(gradient); chart.append(defs);
  chart.append(svgElement('path', { d: `M ${points.join(' L ')} L 768,270 L 8,270 Z`, fill: 'url(#chart-fill)' }));
  chart.append(svgElement('polyline', { points: points.join(' '), fill: 'none', stroke: color, 'stroke-width': 2.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' }));
  chart.append(svgElement('circle', { cx: x(series.length - 1), cy: y(series.at(-1).close), r: 4.2, fill: color, stroke: palette('surface'), 'stroke-width': 2 }));
  chart.setAttribute('aria-label', `${state.symbol} price history, ${state.range}, from ${money(series[0].close, state.quote?.currency)} to ${money(series.at(-1).close, state.quote?.currency)}`);
  const difference = series.at(-1).close - series[0].close;
  const changePercent = series[0].close ? difference / series[0].close * 100 : null;
  $('chart-move').textContent = `${signedMoney(difference, state.quote?.currency)}  (${percent(changePercent)})`;
  $('chart-move').classList.toggle('negative', difference < 0);
  $('axis-start').textContent = axisLabel(series[0].time, state.range);
  $('axis-middle').textContent = axisLabel(series[Math.floor((series.length - 1) / 2)].time, state.range);
  $('axis-end').textContent = axisLabel(series.at(-1).time, state.range);
  if (state.mode === 'demo') {
    $('axis-start').textContent = 'EARLIER'; $('axis-middle').textContent = 'MIDPOINT'; $('axis-end').textContent = 'LATEST';
  }
}

function setRange(range) {
  state.range = range;
  for (const button of document.querySelectorAll('[data-range]')) {
    const active = button.dataset.range === range;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
  loadStock();
}

function setTheme(theme) {
  const selected = theme === 'research' ? 'research' : 'document';
  const href = selected === 'research' ? '/styles-research.css' : '/styles-document.css';
  if ($('theme-stylesheet').getAttribute('href') === href) return;
  document.documentElement.dataset.theme = selected;
  document.querySelector('meta[name="theme-color"]').content = selected === 'research' ? '#171417' : '#ffffff';
  for (const button of document.querySelectorAll('[data-theme-choice]')) button.setAttribute('aria-pressed', String(button.dataset.themeChoice === selected));
  $('theme-stylesheet').onload = renderChart;
  $('theme-stylesheet').href = href;
}

async function loadStock(refresh = false) {
  const requestId = ++state.requestId;
  $('chart-loading').classList.remove('hidden');
  $('data-age').textContent = 'Loading…';
  setNotice();
  try {
    const params = new URLSearchParams({ symbol: state.symbol, range: state.range });
    if (refresh) params.set('refresh', '1');
    const data = await getJson(`/api/stock?${params}`);
    if (requestId !== state.requestId) return;
    state.mode = data.mode;
    state.quote = data.quote;
    state.series = data.series || [];
    state.lastQuotes[state.symbol] = { ...data.quote, mode: data.mode, lastSeen: Date.now() };
    writeStore('seer.last-quotes', state.lastQuotes);
    renderQuote(); renderChart();
    $('data-age').textContent = data.mode === 'demo' ? 'SAMPLE DATA' : data.stale ? 'STALE CACHE' : data.cached ? 'CACHED DATA' : 'JUST UPDATED';
    $('source-label').textContent = data.mode === 'demo' ? 'DATA SOURCE: ILLUSTRATIVE SAMPLE' : 'DATA SOURCE: TWELVE DATA';
    if (data.mode === 'demo') setNotice('Sample mode: figures and charts are illustrative. Add a free Twelve Data API key in .env to search live market data.');
    else if (data.stale) setNotice('Showing saved data because the API budget or provider is temporarily unavailable.');
    else if (data.historyError) setNotice(`Quote loaded, but price history is unavailable: ${data.historyError}`);
  } catch (error) {
    if (requestId !== state.requestId) return;
    $('data-age').textContent = 'DATA UNAVAILABLE';
    setNotice(error.message, true);
    if (!state.quote || state.quote.symbol !== state.symbol) {
      $('crumb-symbol').textContent = state.symbol;
      $('identity-symbol').firstChild.textContent = `${state.symbol} `;
      $('stock-name').textContent = 'Quote unavailable';
      $('price').textContent = '—'; $('change').textContent = '—';
      state.series = []; renderChart();
    }
  } finally { if (requestId === state.requestId) $('chart-loading').classList.add('hidden'); }
}

function selectSymbol(symbol) {
  const normalized = symbol.trim().toUpperCase();
  if (!/^[A-Z0-9.^-]{1,20}$/.test(normalized)) return;
  state.symbol = normalized;
  const url = new URL(location.href);
  url.searchParams.set('symbol', normalized);
  history.replaceState({}, '', url);
  searchInput.value = '';
  hideSearch();
  renderWatchlist(); updateWatchButton();
  loadStock();
}

function hideSearch() {
  searchBox.classList.add('hidden');
  searchInput.setAttribute('aria-expanded', 'false');
  state.searchIndex = -1;
}

function renderSearch(message = '') {
  searchBox.replaceChildren();
  if (message) {
    const row = document.createElement('div');
    row.className = 'search-message'; row.textContent = message; searchBox.append(row);
  } else {
    state.searchResults.forEach((item, index) => {
      const row = document.createElement('button');
      row.type = 'button'; row.className = `search-result${index === state.searchIndex ? ' active' : ''}`;
      row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(index === state.searchIndex));
      const symbol = document.createElement('strong'); symbol.textContent = item.symbol;
      const name = document.createElement('span'); name.className = 'result-name'; name.textContent = item.name || item.symbol;
      const exchange = document.createElement('small'); exchange.textContent = item.exchange || item.type || '';
      row.append(symbol, name, exchange);
      row.addEventListener('click', () => selectSymbol(item.symbol));
      searchBox.append(row);
    });
    if (!state.searchResults.length) return renderSearch('No matching symbols. Try a ticker or company name.');
  }
  searchBox.classList.remove('hidden');
  searchInput.setAttribute('aria-expanded', 'true');
}

let searchSerial = 0;
async function runSearch() {
  const query = searchInput.value.trim();
  const serial = ++searchSerial;
  if (!query) { hideSearch(); return; }
  renderSearch('Searching…');
  try {
    const data = await getJson(`/api/search?q=${encodeURIComponent(query)}`);
    if (serial !== searchSerial || searchInput.value.trim() !== query) return;
    state.searchResults = data.results || [];
    state.searchIndex = -1;
    renderSearch();
  } catch (error) {
    if (serial === searchSerial) renderSearch(error.message);
  }
}

function updateClock() {
  $('clock').textContent = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()) + ' ET';
}

async function init() {
  validWatchlist();
  const initial = new URL(location.href).searchParams.get('symbol');
  if (initial && /^[A-Z0-9.^-]{1,20}$/i.test(initial)) state.symbol = initial.toUpperCase();
  renderWatchlist(); updateWatchButton(); updateClock(); setInterval(updateClock, 60_000);
  try {
    const status = await getJson('/api/status');
    state.mode = status.mode;
    $('mode-chip').innerHTML = `<span class="status-dot"></span> ${status.mode === 'live' ? 'API CONNECTED' : 'SAMPLE MODE'}`;
    $('mode-chip').classList.toggle('live', status.mode === 'live');
  } catch { $('mode-chip').innerHTML = '<span class="status-dot"></span> OFFLINE'; }
  await loadStock();
  if (state.mode === 'demo') {
    for (const symbol of state.watchlist) {
      if (symbol === state.symbol) continue;
      getJson(`/api/stock?symbol=${encodeURIComponent(symbol)}&range=1M`).then(data => {
        state.lastQuotes[symbol] = { ...data.quote, mode: data.mode, lastSeen: Date.now() };
        renderWatchlist();
      }).catch(() => {});
    }
  }
}

searchInput.addEventListener('input', () => {
  clearTimeout(state.searchTimer);
  state.searchResults = [];
  state.searchIndex = -1;
  if (!searchInput.value.trim()) { ++searchSerial; hideSearch(); return; }
  state.searchTimer = setTimeout(runSearch, 300);
});
searchInput.addEventListener('keydown', event => {
  if (event.key === 'Escape') { hideSearch(); searchInput.blur(); return; }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (!state.searchResults.length) return;
    state.searchIndex = (state.searchIndex + (event.key === 'ArrowDown' ? 1 : -1) + state.searchResults.length) % state.searchResults.length;
    renderSearch();
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    const selection = state.searchResults[state.searchIndex] || state.searchResults.find(item => item.symbol.toUpperCase() === searchInput.value.trim().toUpperCase());
    if (selection) selectSymbol(selection.symbol);
    else if (/^[A-Z0-9.^-]{1,20}$/i.test(searchInput.value.trim())) selectSymbol(searchInput.value);
  }
});
document.addEventListener('keydown', event => {
  if (event.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) { event.preventDefault(); searchInput.focus(); }
});
document.addEventListener('click', event => { if (!event.target.closest('.search-wrap')) hideSearch(); });
document.querySelectorAll('[data-range]').forEach(button => button.addEventListener('click', () => setRange(button.dataset.range)));
document.querySelectorAll('[data-theme-choice]').forEach(button => button.addEventListener('click', () => setTheme(button.dataset.themeChoice)));
$('refresh-button').addEventListener('click', () => loadStock(true));
$('watch-button').addEventListener('click', () => {
  if (state.watchlist.includes(state.symbol)) state.watchlist = state.watchlist.filter(symbol => symbol !== state.symbol);
  else state.watchlist = [...state.watchlist, state.symbol].slice(0, 25);
  writeStore('seer.watchlist', state.watchlist);
  updateWatchButton(); renderWatchlist();
});
init();
