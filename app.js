/* Solana Long-Tail Radar
 * Static app, no build step, no API key, no backend.
 * Data: CoinGecko public demo API (api.coingecko.com/api/v3).
 *
 * Two quirks verified live on 2026-12-07 — do not "fix" them:
 *  1. /coins/markets?category=solana-ecosystem returns market_cap = 0 for
 *     (almost) every long-tail token, because circulating supply is
 *     unreported. fully_diluted_valuation IS populated, so FDV is the size
 *     proxy everywhere in this app, and the UI says so.
 *  2. The onchain endpoints (/onchain/networks/solana/trending_pools and
 *     /new_pools) work keyless ONLY with zero query parameters — even
 *     ?page=1 makes them answer 401 "Requests without API key are not
 *     allowed". They also flap: the same no-param call returns 200
 *     sometimes and 401 other times. Both panels therefore degrade
 *     gracefully instead of breaking the page.
 */
'use strict';

const API = 'https://api.coingecko.com/api/v3';
const CACHE_KEY = 'ltr_cache_v1';
const CACHE_TTL_MS = 5 * 60 * 1000;
const STABLES = new Set(['usdt', 'usdc', 'dai', 'usde', 'usds', 'fdusd', 'tusd', 'pyusd', 'usdd', 'usdx', 'usdy']);

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const state = {
  mode: 'live',            // 'live' | 'sample'
  markets: [],             // /coins/markets rows (solana-ecosystem, mcap asc)
  trending: [],            // /search/trending coins
  poolsTrending: [],       // onchain trending pools (may be empty)
  poolsNew: [],            // onchain new pools (may be empty)
  onchainOk: false,
  updatedAt: null,
  sampleDate: null,
};

/* ---------- formatting ---------- */
function fmtUSD(n) {
  if (n == null || isNaN(n)) return '–';
  if (n === 0) return '$0';
  if (n < 0.0001) return '$' + n.toExponential(1);
  if (n < 1) return '$' + n.toFixed(4);
  if (n < 1000) return '$' + n.toFixed(2);
  return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 0 });
}
function fmtNum(n) {
  if (n == null || isNaN(n)) return '–';
  return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
}
function fmtPct(n) {
  if (n == null || isNaN(n)) return '–';
  return (n >= 0 ? '+' : '') + n.toFixed(1) + '%';
}
function fmtPrice(n) {
  if (n == null || isNaN(n)) return '–';
  if (n < 0.000001) return '$' + n.toExponential(2);
  if (n < 0.01) return '$' + n.toFixed(6);
  if (n < 1) return '$' + n.toFixed(4);
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function timeAgo(iso) {
  if (!iso) return 'unknown';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return Math.floor(s) + 's ago';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------- fetching ---------- */
async function fetchJSON(url, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally { clearTimeout(t); }
}

function loadCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw);
    if (Date.now() - c.ts > CACHE_TTL_MS) return null;
    return c.data;
  } catch (e) { return null; }
}
function saveCache(data) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data })); } catch (e) { /* private mode */ }
}

/* Onchain endpoints: NO query parameters at all (see header comment). */
async function fetchOnchain(kind) {
  const url = API + '/onchain/networks/solana/' + kind;
  try { return await fetchJSON(url); }
  catch (e) {
    await sleep(5000);
    try { return await fetchJSON(url); } catch (e2) { return null; }
  }
}

function trimPool(p) {
  const a = p.attributes || {};
  const vol = a.volume_usd || {};
  const tx = a.transactions || {};
  const chg = a.price_change_percentage || {};
  return {
    name: a.name, address: a.address,
    price_usd: a.base_token_price_usd ? parseFloat(a.base_token_price_usd) : null,
    fdv_usd: a.fdv_usd ? parseFloat(a.fdv_usd) : null,
    volume_24h: vol.h24 ? parseFloat(vol.h24) : null,
    txns_24h: tx.h24 || null,
    change_24h: chg.h24 != null ? parseFloat(chg.h24) : null,
    created_at: a.pool_created_at || null,
    reserve_usd: a.reserve_in_usd ? parseFloat(a.reserve_in_usd) : null,
  };
}

async function loadSample() {
  const s = await fetchJSON('sample-data.json');
  state.mode = 'sample';
  state.markets = s.markets || [];
  // Sample pools were stored with numeric strings; normalize to numbers.
  const norm = (p) => ({
    name: p.name, address: p.address,
    price_usd: p.price_usd != null ? parseFloat(p.price_usd) : null,
    fdv_usd: p.fdv_usd != null ? parseFloat(p.fdv_usd) : null,
    volume_24h: p.volume_24h != null ? parseFloat(p.volume_24h) : null,
    txns_24h: p.txns_24h || null,
    change_24h: p.change_24h != null ? parseFloat(p.change_24h) : null,
    created_at: p.created_at || null,
    reserve_usd: p.reserve_usd != null ? parseFloat(p.reserve_usd) : null,
  });
  state.poolsNew = (s.new_pools || []).map(norm);
  state.poolsTrending = (s.trending_pools || []).map(norm);
  state.sampleDate = s.captured_at_utc || null;
  state.updatedAt = new Date();
  state.onchainOk = state.poolsNew.length > 0 || state.poolsTrending.length > 0;
}

async function loadLive() {
  // 1) Core: Solana-ecosystem markets, smallest first (the long tail).
  const markets = await fetchJSON(
    API + '/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_asc&per_page=250&page=1&price_change_percentage=24h'
  );
  if (!Array.isArray(markets) || !markets.length) throw new Error('empty markets response');
  state.markets = markets;
  state.mode = 'live';
  state.updatedAt = new Date();
  saveCache({ markets, ts: Date.now() });

  await sleep(1500);
  // 2) Trending searches — independent; failure must not kill the page.
  try {
    const tr = await fetchJSON(API + '/search/trending');
    state.trending = (tr.coins || []).slice(0, 7).map((c) => ({
      id: c.item.id, name: c.item.name, symbol: c.item.symbol,
      thumb: c.item.thumb, rank: c.item.market_cap_rank,
      price: c.item.data ? c.item.data.price : null,
      change_24h: c.item.data && c.item.data.price_change_percentage_24h
        ? c.item.data.price_change_percentage_24h.usd : null,
    }));
  } catch (e) { state.trending = []; }

  await sleep(1500);
  // 3) Onchain new pools (no params — see header comment).
  try {
    const np = await fetchOnchain('new_pools');
    state.poolsNew = np && np.data ? np.data.slice(0, 10).map(trimPool) : [];
  } catch (e) { state.poolsNew = []; }

  await sleep(1500);
  // 4) Onchain trending pools (no params).
  try {
    const tp = await fetchOnchain('trending_pools');
    state.poolsTrending = tp && tp.data ? tp.data.slice(0, 10).map(trimPool) : [];
  } catch (e) { state.poolsTrending = []; }

  state.onchainOk = state.poolsNew.length > 0 || state.poolsTrending.length > 0;
}

/* ---------- derived data ---------- */
function fdv(c) { return c.fully_diluted_valuation || 0; }
function vol(c) { return c.total_volume || 0; }
function chg(c) { return c.price_change_percentage_24h; }

function longTail() {
  // The long tail: real trading, real size, not a stablecoin.
  return state.markets.filter((c) =>
    !STABLES.has((c.symbol || '').toLowerCase()) &&
    fdv(c) > 0 && vol(c) > 0
  );
}
function inBand(list, band) {
  const ranges = { micro: [1e4, 1e6], small: [1e5, 1e7], mid: [1e6, 1e8], all: [1e4, 1e8] };
  const r = ranges[band] || ranges.small;
  return list.filter((c) => fdv(c) >= r[0] && fdv(c) <= r[1]);
}
function riskFlags(c) {
  const flags = [];
  const ratio = fdv(c) > 0 ? vol(c) / fdv(c) : 0;
  if (ratio < 0.02) flags.push({ t: 'Thin volume', cls: '' });
  if (c.ath_change_percentage != null && c.ath_change_percentage <= -90) flags.push({ t: '−90% from ATH', cls: 'amber' });
  if (fdv(c) > 5e7 && ratio < 0.05) flags.push({ t: 'Low turnover', cls: 'amber' });
  return flags;
}

/* ---------- rendering ---------- */
function setModeUI() {
  const badge = $('modeBadge');
  if (state.mode === 'live') {
    badge.textContent = '● LIVE DATA';
    badge.className = 'badge live';
    $('sampleBanner').classList.add('hidden');
  } else {
    badge.textContent = '● SAMPLE DATA';
    badge.className = 'badge sample';
    $('sampleBanner').classList.remove('hidden');
    if (state.sampleDate) $('sampleDate').textContent = state.sampleDate.replace('T', ' ').replace('+00:00', ' UTC');
  }
  $('updatedAt').textContent = state.updatedAt
    ? 'Updated ' + state.updatedAt.toLocaleString() + (state.mode === 'live' ? ' · CoinGecko demo API' : ' · sample snapshot')
    : '';
  const note = $('onchainNote');
  if (!state.onchainOk && state.mode === 'live') {
    note.textContent = '⛓️ Onchain pool panels are empty right now: CoinGecko’s free demo API intermittently refuses the onchain endpoints without a key (HTTP 401). The screener and trending panels above are live. The free Analyst key (claim by 12 Dec) unlocks these panels.';
    note.classList.remove('hidden');
  } else {
    note.classList.add('hidden');
  }
}

function renderInsights() {
  const all = longTail();
  const band = inBand(all, 'all');
  const changes = band.map(chg).filter((x) => x != null);
  const ups = changes.filter((x) => x > 0).length;
  const downs = changes.filter((x) => x < 0).length;
  const sorted = changes.slice().sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
  const gainer = band.slice().sort((a, b) => (chg(b) || -1e9) - (chg(a) || -1e9))[0];
  const bandVol = band.reduce((s, c) => s + vol(c), 0);
  const hourAgo = Date.now() - 3600 * 1000;
  const fresh = state.poolsNew.filter((p) => p.created_at && new Date(p.created_at).getTime() > hourAgo).length;

  $('insScanned').textContent = fmtNum(all.length);
  $('insBand').textContent = fmtNum(band.length);
  $('insUpDown').textContent = ups + ' up / ' + downs + ' down';
  $('insMedian').textContent = median == null ? '–' : fmtPct(median);
  $('insGainer').textContent = gainer ? gainer.symbol.toUpperCase() + ' ' + fmtPct(chg(gainer)) : '–';
  $('insVol').textContent = fmtUSD(bandVol);
  $('insNewPools').textContent = state.poolsNew.length
    ? (fresh + ' in last hour · ' + state.poolsNew.length + ' newest shown')
    : (state.onchainOk ? '0' : 'n/a — onchain gated');

  const line = state.mode === 'live'
    ? 'Live read: of ' + band.length + ' long-tail Solana tokens with real trading, ' + ups + ' are up and ' + downs + ' are down over 24h (median ' + fmtPct(median) + '). ' +
      (gainer ? 'The sharpest mover is ' + gainer.name + ' (' + gainer.symbol.toUpperCase() + ') at ' + fmtPct(chg(gainer)) + '. ' : '') +
      (state.poolsNew.length ? fresh + ' new Solana pools appeared in the last hour — fresh launches are the riskiest corner of the tail; check the pool’s liquidity before anything else.' : 'Onchain new-pool data is gated right now, so treat the “new” corner as unknown, not quiet.')
    : 'Sample read (snapshot, not live): same math, older data — hit Refresh for the live picture.';
  $('insightLine').textContent = line;
}

function renderTrending() {
  const el = $('trendingStrip');
  if (!state.trending.length) { el.innerHTML = '<span class="muted">Trending data unavailable right now.</span>'; return; }
  el.innerHTML = state.trending.map((t) => {
    const cls = t.change_24h == null ? '' : (t.change_24h >= 0 ? 'up' : 'down');
    return '<span class="chip"><b>' + esc(t.symbol.toUpperCase()) + '</b> ' + esc(t.name) +
      (t.rank ? ' <span class="muted">#' + t.rank + '</span>' : '') +
      (t.change_24h != null ? ' <span class="' + cls + '">' + fmtPct(t.change_24h) + '</span>' : '') + '</span>';
  }).join('');
}

function currentFilter() {
  return {
    band: $('bandSel').value,
    minVol: parseFloat($('volSel').value),
    sort: $('sortSel').value,
    q: ($('searchInput').value || '').trim().toLowerCase(),
    hideThin: $('thinChk').checked,
  };
}

function renderScreener() {
  const f = currentFilter();
  let rows = inBand(longTail(), f.band)
    .filter((c) => vol(c) >= f.minVol)
    .filter((c) => !f.q || (c.name + ' ' + c.symbol).toLowerCase().includes(f.q))
    .filter((c) => !f.hideThin || (fdv(c) > 0 && vol(c) / fdv(c) >= 0.02));
  const sorts = {
    chg_desc: (a, b) => (chg(b) ?? -1e9) - (chg(a) ?? -1e9),
    chg_asc: (a, b) => (chg(a) ?? 1e9) - (chg(b) ?? 1e9),
    vol_desc: (a, b) => vol(b) - vol(a),
    fdv_asc: (a, b) => fdv(a) - fdv(b),
    fdv_desc: (a, b) => fdv(b) - fdv(a),
  };
  rows.sort(sorts[f.sort] || sorts.chg_desc);
  const shown = rows.slice(0, 50);

  $('resultCount').textContent = rows.length + ' tokens match · showing top ' + shown.length + ' · FDV $' +
    ({ micro: '10k–$1M', small: '100k–$10M', mid: '1M–$100M', all: '10k–$100M' })[f.band];

  const body = $('screenerBody');
  if (!shown.length) {
    body.innerHTML = '<tr><td colspan="7" class="muted">No tokens match these filters. Loosen the volume or size band.</td></tr>';
    return;
  }
  body.innerHTML = shown.map((c) => {
    const ratio = fdv(c) > 0 ? vol(c) / fdv(c) : 0;
    const flags = riskFlags(c).map((fl) => '<span class="flag ' + fl.cls + '">' + esc(fl.t) + '</span>').join(' ');
    const cls = chg(c) == null ? '' : (chg(c) >= 0 ? 'up' : 'down');
    return '<tr data-id="' + esc(c.id) + '">' +
      '<td><span class="tok">' + (c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy">' : '') +
      '<span><b>' + esc(c.name) + '</b><br><span class="sym">' + esc(c.symbol.toUpperCase()) + '</span></span></span></td>' +
      '<td class="r">' + fmtPrice(c.current_price) + '</td>' +
      '<td class="r ' + cls + '">' + fmtPct(chg(c)) + '</td>' +
      '<td class="r">' + fmtUSD(vol(c)) + '</td>' +
      '<td class="r">' + fmtUSD(fdv(c)) + '</td>' +
      '<td class="r">' + (ratio * 100).toFixed(1) + '%</td>' +
      '<td>' + (flags || '<span class="muted">—</span>') + '</td></tr>';
  }).join('');
  body.querySelectorAll('tr[data-id]').forEach((tr) => {
    tr.addEventListener('click', () => openDrawer(tr.getAttribute('data-id')));
  });
}

function poolHTML(p) {
  const tx = p.txns_24h ? (p.txns_24h.buys + p.txns_24h.sells) + ' txns' : '';
  const cls = p.change_24h == null ? '' : (p.change_24h >= 0 ? 'up' : 'down');
  return '<div class="pool"><div class="pname">' +
    (p.address
      ? '<a href="https://www.geckoterminal.com/solana/pools/' + esc(p.address) + '" target="_blank" rel="noopener">' + esc(p.name || 'Unknown pool') + '</a>'
      : esc(p.name || 'Unknown pool')) + '</div>' +
    '<div class="pmeta">' +
    (p.price_usd != null ? 'Price ' + fmtPrice(p.price_usd) + ' · ' : '') +
    (p.fdv_usd != null ? 'FDV ' + fmtUSD(p.fdv_usd) + ' · ' : '') +
    (p.volume_24h != null ? 'Vol 24h ' + fmtUSD(p.volume_24h) + ' · ' : '') +
    (p.change_24h != null ? '<span class="' + cls + '">' + fmtPct(p.change_24h) + ' 24h</span> · ' : '') +
    (tx ? tx + ' · ' : '') +
    (p.created_at ? 'created ' + timeAgo(p.created_at) : '') +
    '</div></div>';
}

function renderPools() {
  const tp = $('trendingPools'), np = $('newPools');
  tp.innerHTML = state.poolsTrending.length
    ? state.poolsTrending.map(poolHTML).join('')
    : '<p class="muted">Trending pools unavailable — CoinGecko demo API gated this endpoint on this load (see note below). Refresh to retry.</p>';
  np.innerHTML = state.poolsNew.length
    ? state.poolsNew.map(poolHTML).join('')
    : '<p class="muted">New pools unavailable — CoinGecko demo API gated this endpoint on this load (see note below). Refresh to retry.</p>';
}

function renderAll() {
  setModeUI();
  renderInsights();
  renderTrending();
  renderScreener();
  renderPools();
}

/* ---------- detail drawer ---------- */
async function openDrawer(id) {
  const c = state.markets.find((x) => x.id === id);
  if (!c) return;
  const body = $('drawerBody');
  const flags = riskFlags(c).map((fl) => '<span class="flag ' + fl.cls + '">' + esc(fl.t) + '</span>').join(' ');
  const ratio = fdv(c) > 0 ? vol(c) / fdv(c) : 0;
  body.innerHTML =
    '<h2>' + esc(c.name) + ' <span class="muted">(' + esc(c.symbol.toUpperCase()) + ')</span></h2>' +
    '<p class="muted">7-day price chart — CoinGecko /coins/' + esc(c.id) + '/market_chart · ' +
    (state.mode === 'live' ? 'live' : 'sample mode — chart may be stale') + '</p>' +
    '<canvas id="chartCanvas" class="chart" width="560" height="180"></canvas>' +
    '<p id="chartNote" class="muted small"></p>' +
    '<div class="kv">' +
    '<div><div class="k">Price</div><div class="v">' + fmtPrice(c.current_price) + '</div></div>' +
    '<div><div class="k">24h change</div><div class="v ' + (chg(c) >= 0 ? 'up' : 'down') + '">' + fmtPct(chg(c)) + '</div></div>' +
    '<div><div class="k">24h volume</div><div class="v">' + fmtUSD(vol(c)) + '</div></div>' +
    '<div><div class="k">FDV (size proxy)</div><div class="v">' + fmtUSD(fdv(c)) + '</div></div>' +
    '<div><div class="k">Volume / FDV</div><div class="v">' + (ratio * 100).toFixed(1) + '%</div></div>' +
    '<div><div class="k">All-time high</div><div class="v">' + fmtPrice(c.ath) + ' (' + fmtPct(c.ath_change_percentage) + ')</div></div>' +
    '<div><div class="k">24h range</div><div class="v">' + fmtPrice(c.low_24h) + ' – ' + fmtPrice(c.high_24h) + '</div></div>' +
    '<div><div class="k">Risk flags</div><div class="v">' + (flags || '—') + '</div></div>' +
    '</div>' +
    '<p><a href="https://www.coingecko.com/en/coins/' + esc(c.id) + '" target="_blank" rel="noopener">View on CoinGecko ↗</a></p>' +
    '<p class="note">Market cap is shown as FDV here because CoinGecko reports market cap as 0 for this token (circulating supply unreported). Not financial advice.</p>';
  $('drawer').classList.remove('hidden');
  try {
    const mc = await fetchJSON(API + '/coins/' + encodeURIComponent(id) + '/market_chart?vs_currency=usd&days=7');
    drawChart($('chartCanvas'), (mc.prices || []).map((p) => p[1]));
  } catch (e) {
    const n = $('chartNote');
    if (n) n.textContent = 'Chart unavailable — CoinGecko rate-limited this request. Stats above are still from the loaded data.';
  }
}

function drawChart(canvas, prices) {
  if (!canvas || prices.length < 2) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height, pad = 8;
  const min = Math.min.apply(null, prices), max = Math.max.apply(null, prices);
  const span = (max - min) || 1;
  ctx.clearRect(0, 0, W, H);
  ctx.beginPath();
  prices.forEach((p, i) => {
    const x = pad + (i / (prices.length - 1)) * (W - pad * 2);
    const y = H - pad - ((p - min) / span) * (H - pad * 2);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  const up = prices[prices.length - 1] >= prices[0];
  ctx.strokeStyle = up ? '#2fd08c' : '#ff6b6b';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#8fa0b8';
  ctx.font = '12px sans-serif';
  ctx.fillText(fmtPrice(max), pad, 16);
  ctx.fillText(fmtPrice(min), pad, H - 6);
}

function closeDrawer() { $('drawer').classList.add('hidden'); }

/* ---------- boot ---------- */
async function boot() {
  const cached = loadCache();
  if (cached && cached.markets) {
    state.markets = cached.markets; state.mode = 'live'; state.updatedAt = new Date(cached.ts);
    renderAll();
  }
  try {
    await loadLive();
  } catch (e) {
    if (!state.markets.length) {
      try { await loadSample(); }
      catch (e2) {
        $('screenerBody').innerHTML = '<tr><td colspan="7">Could not load CoinGecko data or the bundled sample. Check your connection and refresh.</td></tr>';
        return;
      }
    }
    // Markets loaded from cache but live refresh failed: keep cached data,
    // stay in live mode, note it in the timestamp line.
    if (state.mode === 'live' && cached) {
      $('updatedAt').textContent += ' · refresh failed, showing cache';
    }
  }
  renderAll();
}

['bandSel', 'volSel', 'sortSel', 'searchInput', 'thinChk'].forEach((id) => {
  $(id).addEventListener('input', renderScreener);
  $(id).addEventListener('change', renderScreener);
});
$('refreshBtn').addEventListener('click', async () => {
  $('refreshBtn').textContent = '↻ Loading…';
  try { localStorage.removeItem(CACHE_KEY); } catch (e) { /* ignore */ }
  try { await loadLive(); } catch (e) { if (!state.markets.length) await loadSample(); }
  renderAll();
  $('refreshBtn').textContent = '↻ Refresh';
});
$('drawerClose').addEventListener('click', closeDrawer);
$('drawer').addEventListener('click', (e) => { if (e.target === $('drawer')) closeDrawer(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });

boot();
