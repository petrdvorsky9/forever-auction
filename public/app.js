import { HOUR, coins, craftingCatalog, daysThrough, factions, feeFor, fullTime, houses, hourlyMovers, labelDate, marketMovers, moverMinimum, parseHistory, pct, professionCatalog, professionMovers, quantity, recommendation, weekdays, weekly } from './market.js';

const $ = (id) => document.getElementById(id);
const api = 'https://umbralmarket.com/api/forever/v1';
const hourlyApi = 'https://auctionhouse.tk.gg/api';
const hourlyMarkets = new Map();
let recipeCatalog;
let professionsRequest;
const cleanId = (id) => /^\d{1,9}$/.test(id ?? '') && Number(id) > 0 ? Number(id) : null;
const choice = (value, options, fallback) => Object.hasOwn(options, value) ? value : fallback;
const defaults = { region: 'eu', realm: 'pve', faction: 'horde' };
const marketKeys = Object.keys(defaults);
const state = {
  id: null,
  ...defaults,
  days: 30,
  report: null,
  movers: null,
  moversUnavailable: false,
  profession: 'alchemy',
  professions: null,
  professionsUnavailable: false,
  updated: 0,
};
let marketRequest;
let searchRequest;
let drawing = [];

async function get(url, signal) {
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(24000)]) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Zdroj aukčních dat neodpovídá.');
  return response.json();
}

const config = get('/api/config', new AbortController().signal).catch(() => null);
const money = (id, value) => { $(id).textContent = coins(value); };

function showNotice(message = '') {
  $('notice').textContent = message;
  $('notice').hidden = !message;
}

function marketUrl(id = state.id) {
  const url = new URL(location.href);
  if (id == null) url.searchParams.delete('item');
  else url.searchParams.set('item', id);
  for (const key of marketKeys) {
    if (state[key] === defaults[key]) url.searchParams.delete(key);
    else url.searchParams.set(key, state[key]);
  }
  return url;
}

function updateUrl(push = false) {
  const url = marketUrl();
  if (url.href !== location.href) history[push ? 'pushState' : 'replaceState'](null, '', url);
  $('home-link').href = marketUrl(null).href;
}

function restoreLocation() {
  const params = new URLSearchParams(location.search);
  state.id = cleanId(params.get('item'));
  state.region = choice(params.get('region'), { eu: true, us: true }, defaults.region);
  state.realm = choice(params.get('realm'), houses, defaults.realm);
  state.faction = choice(params.get('faction'), factions, defaults.faction);
  for (const key of marketKeys) $(key).value = state[key];
  $('home-link').href = marketUrl(null).href;
  showView();
}

function showView(item, focus = false) {
  const report = state.id != null;
  const slot = $(report ? 'header-search' : 'home-search');
  if ($('search').parentElement !== slot) slot.append($('search'));
  $('header-search').hidden = !report;
  $('home-view').hidden = report;
  $('report-view').hidden = !report;
  $('fee').hidden = !report;
  $('query').placeholder = report ? 'Vyhledat item…' : 'Např. Copper Ore nebo 2770';
  if (report) heading(item ?? (state.id === 2770 ? { name: 'Copper Ore', icon: 'inv_ore_copper_01' } : null));
  if (focus) $(report ? 'item-name' : 'home-title').focus();
  loadMarket({ clear: true });
}

function heading(item) {
  $('item-name').textContent = item?.name ?? `Item #${state.id}`;
  $('item-meta').textContent = `Item #${state.id}`;
  const img = $('item-icon');
  img.hidden = true;
  const icon = itemIcon(item?.icon, 'large');
  if (icon) img.src = icon;
  else img.removeAttribute('src');
}

function itemIcon(icon, size) {
  if (/^[a-z0-9_]+$/i.test(icon ?? '')) return `https://wow.zamimg.com/images/wow/icons/${size}/${icon}.jpg`;
  if (/^https:\/\/render\.worldofwarcraft\.com\/[a-z0-9-]+\/icons\/\d+\/[a-z0-9_]+\.jpg$/i.test(icon ?? '')) return icon;
  return null;
}

function snapshotStatus(report) {
  const node = $('status');
  const fresh = report?.ts > 0 && Date.now() / 1000 - report.ts < HOUR * 2.5;
  node.className = fresh ? 'fresh' : 'stale';
  node.textContent = report?.ts ? `${fresh ? 'Snímek' : 'Starší snímek'} ${fullTime.format(report.ts * 1000)}` : 'Čekám na aukční snímek';
  if (report?.ts) node.textContent += report.source === 'direct' ? ' · Blizzard přímo' : ' · hodinová data';
  return fresh;
}

function beginMarketRequest(section) {
  marketRequest?.abort();
  marketRequest = new AbortController();
  $('refresh').disabled = true;
  $(section).setAttribute('aria-busy', 'true');
  showNotice();
  $('status').className = '';
  $('status').textContent = 'Načítám aukční data…';
  return marketRequest.signal;
}

function endMarketRequest(section) {
  $(section).setAttribute('aria-busy', 'false');
  $('refresh').disabled = false;
}

function loadMarket(options) {
  return state.id != null ? loadReport(options) : loadMovers(options);
}

function renderMovers(movers, { prefix = '', unavailable = false } = {}) {
  for (const direction of ['rises', 'falls']) {
    const body = $(`${prefix}${direction}`);
    body.replaceChildren();
    const entries = movers?.[direction] ?? [];
    if (!entries.length) {
      const cell = body.insertRow().insertCell();
      cell.colSpan = 3;
      const noChange = direction === 'rises' ? 'Žádný růst splňující filtr.' : 'Žádný pokles splňující filtr.';
      cell.textContent = unavailable ? 'Ceny se nepodařilo načíst.' : movers
        ? (movers.ts ? noChange : 'Pro tuto aukci zatím chybí údaje.') : 'Načítám ceny…';
      continue;
    }
    for (const item of entries) appendMoverRow(body, item);
  }
}

function appendMoverRow(body, item) {
  const row = body.insertRow();
  const link = document.createElement('a');
  link.href = marketUrl(item.id).href;
  const iconUrl = itemIcon(item.icon, 'medium');
  if (iconUrl) {
    const icon = document.createElement('img');
    icon.src = iconUrl;
    icon.alt = '';
    icon.width = 28;
    icon.height = 28;
    icon.addEventListener('error', () => icon.remove(), { once: true });
    link.append(icon);
  }
  const label = document.createElement('span');
  label.textContent = item.name;
  if (item.category) {
    const category = document.createElement('small');
    category.className = 'mover-meta';
    category.textContent = item.category;
    label.append(category);
  }
  link.append(label);
  link.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    selectItem(item);
  });
  row.insertCell().append(link);
  const price = row.insertCell();
  price.textContent = coins(item.price);
  const stock = document.createElement('small');
  stock.className = 'mover-meta';
  stock.textContent = `${quantity.format(item.stock)} ks na aukci`;
  price.append(stock);
  const quote = row.insertCell();
  quote.textContent = pct(item.change / 100);
  quote.className = item.change > 0 ? 'good' : 'bad';
}

function renderProfession() {
  const body = $('profession-rows');
  const ready = state.professions && state.movers;
  const error = state.professionsUnavailable || state.moversUnavailable;
  $('profession-movers').setAttribute('aria-busy', String(!ready && !error));
  body.replaceChildren();
  const items = ready ? professionMovers(state.movers, state.professions, state.profession) : [];
  if (items.length) {
    for (const item of items) appendMoverRow(body, item);
    return;
  }
  const cell = body.insertRow().insertCell();
  cell.colSpan = 3;
  cell.textContent = error ? 'Přehled profesí se nepodařilo načíst.' : ready
    ? 'Pro tuto profesi zatím žádný pohyb nesplňuje filtr.' : 'Načítám přehled profesí…';
}

function mountProfessionFilters(catalog) {
  const filters = $('profession-filters');
  if (!catalog.has(state.profession)) state.profession = catalog.keys().next().value;
  for (const [key, { label }] of catalog) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.setAttribute('aria-controls', 'profession-rows');
    button.setAttribute('aria-pressed', String(key === state.profession));
    button.addEventListener('click', () => {
      state.profession = key;
      for (const option of filters.children) option.setAttribute('aria-pressed', String(option === button));
      renderProfession();
    });
    filters.append(button);
  }
}

async function loadProfessions(signal) {
  if (state.professions) return;
  state.professionsUnavailable = false;
  if (!professionsRequest) {
    professionsRequest = get(`${api}/recipes`, new AbortController().signal).then(professionCatalog).catch((error) => {
      professionsRequest = null;
      throw error;
    });
  }
  try {
    const catalog = await professionsRequest;
    if (signal.aborted) return;
    state.professions = catalog;
    mountProfessionFilters(catalog);
  } catch {
    if (signal.aborted) return;
    state.professionsUnavailable = true;
  }
  renderProfession();
}

function loadRecipeCatalog() {
  if (!recipeCatalog) {
    recipeCatalog = get(`${hourlyApi}/recipes`, new AbortController().signal).then(craftingCatalog).catch((error) => {
      recipeCatalog = null;
      throw error;
    });
  }
  return recipeCatalog;
}

function showHourlyMovers(movers, unavailable = false) {
  renderMovers(movers, { prefix: 'hour-', unavailable });
  const stale = movers?.ts && Date.now() / 1000 - movers.ts > 2.5 * HOUR;
  $('hourly-status').textContent = movers?.ts ? `${stale ? 'Starší snímek' : 'Snímek'} ${fullTime.format(movers.ts * 1000)} · ` : '';
}

async function loadHourlyMarket(key, signal) {
  $('hourly-movers').setAttribute('aria-busy', 'true');
  const cached = hourlyMarkets.get(key);
  const requestedAt = Date.now();
  showHourlyMovers(cached?.data);
  try {
    if (cached && requestedAt < cached.expires) return;
    const [payload, catalog] = await Promise.all([get(`${hourlyApi}/m/${key}`, signal), loadRecipeCatalog()]);
    if (signal.aborted) return;
    if (payload?.house?.key !== key) throw new Error('Zdroj vrátil jinou hodinovou aukci.');
    const data = hourlyMovers(payload, catalog);
    hourlyMarkets.set(key, { data, expires: requestedAt + HOUR * 1000 });
    showHourlyMovers(data);
  } catch {
    if (signal.aborted) return;
    if (!cached?.data.ts) showHourlyMovers(null, true);
    else $('hourly-status').textContent = `Obnova nedostupná · Snímek ${fullTime.format(cached.data.ts * 1000)} · `;
  } finally {
    if (!signal.aborted) $('hourly-movers').setAttribute('aria-busy', 'false');
  }
}

async function loadMovers({ clear = false } = {}) {
  const { region, faction, realm } = state;
  const house = houses[realm];
  const signal = beginMarketRequest('market-movers');
  const hourly = loadHourlyMarket(`${region}-2-${house[faction]}`, signal);
  const professions = loadProfessions(signal);
  state.moversUnavailable = false;
  if (clear) {
    state.movers = null;
    renderMovers();
    renderProfession();
  }
  try {
    const query = new URLSearchParams({ region, set: house.set, faction });
    const payload = await get(`${api}/items?${query}`, signal);
    if (signal.aborted) return;
    if (payload?.house !== house[faction]) throw new Error('Zdroj vrátil jinou aukci.');
    state.movers = marketMovers(payload);
    state.updated = Date.now();
    renderMovers(state.movers);
    renderProfession();
    snapshotStatus(state.movers);
  } catch {
    if (signal.aborted) return;
    if (!state.movers) renderMovers(null, { unavailable: true });
    state.moversUnavailable = !state.movers;
    renderProfession();
    $('status').className = 'stale';
    $('status').textContent = state.movers ? 'Obnova se nezdařila · poslední načtený snímek' : 'Zdroj je nedostupný';
  } finally {
    await Promise.all([hourly, professions]);
    if (!signal.aborted) endMarketRequest('market-movers');
  }
}

function renderReport() {
  const report = state.report;
  const fee = feeFor(state.faction);
  $('fee').textContent = `Provize ${fee} %`;
  const fresh = snapshotStatus(report);
  money('current', report?.current);
  $('stock').textContent = report?.qty == null ? '—' : `${quantity.format(report.qty)} ks`;
  $('listings').textContent = report?.n == null ? 'Aktuálně vystavené kusy' : `${quantity.format(report.n)} aukčních nabídek`;
  const anchor = report?.ts ?? report?.points?.at(-1)?.ts ?? Math.floor(Date.now() / 1000);
  const days = daysThrough(report?.points ?? [], anchor, 31);
  const completed = days.slice(0, -1);
  const advice = recommendation(completed.slice(-14), report?.current, fee, fresh);
  $('signal').dataset.state = advice.state;
  $('advice').textContent = report ? advice.label : '—';
  $('reason').textContent = report ? advice.reason : 'Podle cen za posledních 14 dní';
  renderChart(days.slice(-state.days));
  const current = fresh ? report?.current : null;
  renderHeat(weekly(completed, current, fee), current, fee, Boolean(report));
}

async function loadReport({ clear = false } = {}) {
  const { id, region, faction, realm } = state;
  const house = houses[realm][faction];
  if (clear) {
    state.report = null;
    renderReport();
  }
  const signal = beginMarketRequest('summary');
  if (!state.report) $('chart-empty').textContent = 'Načítám historii…';
  try {
    const [itemResponse, historyResponse, directResponse, regionResponse] = await Promise.allSettled([
      get(`${api}/item/${id}?region=${region}`, signal),
      get(`${api}/history/${id}?region=${region}&house=${house}&period=all`, signal),
      config.then((settings) => settings?.direct ? get(`/api/blizzard?region=${region}&house=${house}&id=${id}`, signal) : null),
      get(`${api}/houses?region=${region}`, signal),
    ]);
    if (signal.aborted) return;
    const archive = itemResponse.value;
    const found = archive?.prices?.filter((row) => row.house === house) ?? [];
    const plain = found.find((row) => !row.bkey);
    const priced = found.filter((row) => Number.isSafeInteger(row.minp) && row.minp > 0);
    const aggregate = priced.length ? Math.min(...priced.map((row) => row.minp)) : null;
    const set = regionResponse.value?.sets?.find((row) => row.houses?.[faction] === house);
    let ts = Math.max(0, ...found.map((row) => row.ts ?? 0)) || set?.updated || null;
    let current = aggregate;
    let qty = archive?.prices && ts ? found.reduce((sum, row) => sum + (row.qty ?? 0), 0) : null;
    let n = qty == null ? null : found.reduce((sum, row) => sum + (row.n ?? 0), 0);
    let source = 'archive';
    const direct = directResponse.value;
    if (direct?.ts && direct.ts >= (ts ?? 0)) {
      ({ ts, minp: current, qty, n } = direct);
      source = 'direct';
    }
    if (itemResponse.status === 'rejected' && source !== 'direct') throw itemResponse.reason;
    let points = [];
    let historyError = historyResponse.status === 'rejected';
    if (historyResponse.value) {
      try { points = parseHistory(historyResponse.value); }
      catch { historyError = true; }
    }
    if (historyError && state.report) points = state.report.points;
    // Variant-only items can have quotes but their base item history is unavailable.
    if (found.some((row) => row.bkey) && !plain) points = [];
    state.report = { ts, current, qty, n, points, source };
    state.updated = Date.now();
    if (archive?.item) heading(archive.item);
    renderReport();
    if (historyError) showNotice('Cenovou historii se teď nepodařilo načíst.');
    else if (!archive && source !== 'direct') showNotice('Pro toto ID teď zdroj neposkytuje aukční report.');
    else if (current == null && qty > 0) showNotice('V této aukci zatím není k dispozici výkupní cena.');
    else if (current == null && qty === 0) showNotice('V této aukci teď tento item není vystavený.');
  } catch {
    if (signal.aborted) return;
    renderReport();
    $('status').textContent = state.report ? 'Obnova se nezdařila · poslední načtený snímek' : 'Zdroj je nedostupný';
    $('status').className = 'stale';
    showNotice('Aukční data se nepodařilo načíst. Zkus obnovit report.');
  } finally {
    if (!signal.aborted) endMarketRequest('summary');
  }
}

function selectItem(item) {
  searchRequest?.abort();
  state.id = item.id;
  $('results').hidden = true;
  $('query').value = '';
  updateUrl(true);
  showView(item, true);
}

$('home-link').addEventListener('click', (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (state.id == null) return;
  state.id = null;
  searchRequest?.abort();
  $('results').hidden = true;
  $('query').value = '';
  updateUrl(true);
  showView(null, true);
});

$('search').addEventListener('submit', async (event) => {
  event.preventDefault();
  const q = $('query').value.trim();
  if (!q) return;
  searchRequest?.abort();
  $('results').hidden = true;
  showNotice();
  if (/^\d{1,9}$/.test(q) && Number(q) > 0) return selectItem({ id: Number(q) });
  const controller = new AbortController();
  searchRequest = controller;
  $('search').setAttribute('aria-busy', 'true');
  try {
    const matches = (await get(`${api}/search?${new URLSearchParams({ q, limit: 8 })}`, controller.signal))?.items ?? [];
    if (controller.signal.aborted) return;
    const exact = matches.find((item) => item.name.toLowerCase() === q.toLowerCase());
    if (exact || matches.length === 1) return selectItem(exact ?? matches[0]);
    if (!matches.length) return showNotice(`Pro „${q}“ jsem v aukčním katalogu nenašel žádný item.`);
    $('results').replaceChildren();
    for (const item of matches) {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = item.name;
      const meta = document.createElement('small');
      meta.textContent = `#${item.id}`;
      button.append(meta);
      button.addEventListener('click', () => selectItem(item));
      li.append(button);
      $('results').append(li);
    }
    $('results').hidden = false;
    $('results').querySelector('button').focus();
  } catch {
    if (!controller.signal.aborted) showNotice('Vyhledávání se nepodařilo. Zkus to znovu.');
  } finally {
    if (searchRequest === controller) $('search').setAttribute('aria-busy', 'false');
  }
});

$('query').addEventListener('input', () => {
  $('results').hidden = true;
  searchRequest?.abort();
});
$('search').addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  $('results').hidden = true;
  $('query').focus();
});
$('item-icon').addEventListener('load', () => { $('item-icon').hidden = false; });
$('item-icon').addEventListener('error', () => { $('item-icon').hidden = true; });

for (const name of marketKeys) {
  $(name).addEventListener('change', () => {
    state[name] = $(name).value;
    updateUrl();
    loadMarket({ clear: true });
  });
}
for (const button of document.querySelectorAll('[data-days]')) {
  button.addEventListener('click', () => {
    state.days = Number(button.dataset.days);
    for (const option of document.querySelectorAll('[data-days]')) option.setAttribute('aria-pressed', option === button);
    renderReport();
  });
}
$('refresh').addEventListener('click', () => loadMarket());

function renderHeat(days, current, fee, hasReport) {
  const list = $('week-days');
  const hasHistory = days.some((day) => day.count >= 2);
  const canCompare = hasHistory && current > 0;
  $('week-summary').hidden = !canCompare;
  list.hidden = !canCompare;
  if (!canCompare) {
    $('heat-note').textContent = !hasReport ? 'Čekám na aukční data.' : !hasHistory
      ? 'Pro doporučení potřebuju alespoň dvě historické ceny pro stejný den v týdnu.'
      : 'Pro doporučení potřebuju čerstvou výkupní cenu.';
    return;
  }
  const best = {};
  for (const action of ['buy', 'sell']) {
    best[action] = Math.max(0, ...days.map((day) => day.action === action ? day.gain : 0));
    const names = weekdays.filter((_, index) => days[index].action === action && days[index].gain === best[action]);
    $(`best-${action}`).textContent = names.join(', ') || 'Žádný výhodný den';
  }
  const actionLabels = { buy: 'Nakoupit', sell: 'Prodat', hold: 'Počkat', insufficient: 'Málo dat' };
  list.replaceChildren();
  days.forEach(({ action, count, price, gain }, index) => {
    const tile = document.createElement('li');
    const name = document.createElement('span');
    const label = document.createElement('strong');
    tile.dataset.action = action;
    name.textContent = weekdays[index];
    label.textContent = actionLabels[action];
    tile.append(name, label);
    tile.title = count < 2 ? `Dostupných dní ${count} ze 2 potřebných` : `Obvyklá cena ${coins(price)} · ${count} pozorování`;
    if (gain != null) {
      const percent = document.createElement('span');
      const amount = document.createElement('small');
      percent.textContent = `${pct(gain / current)} ${action === 'buy' ? 'úspora' : 'zisk'}`;
      amount.textContent = coins(gain, true, true);
      tile.append(percent, amount);
      if (gain === best[action]) tile.classList.add('best');
    }
    list.append(tile);
  });
  $('heat-note').textContent = `Úspora a čistý zisk na kus vůči aktuální výkupní ceně ${coins(current)}. Prodej po provizi ${fee} %.`;
}

function renderChart(points) {
  state.chart = points;
  const shown = points.filter(({ price }) => price != null);
  const current = shown.at(-1)?.price;
  const difference = shown.length > 1 ? current / shown[0].price - 1 : null;
  money('market-price', current);
  $('change').textContent = difference == null ? '' : pct(difference);
  $('change').className = difference > 0 ? 'good' : difference < 0 ? 'bad' : '';
  $('coverage').textContent = shown.length ? `${shown.length} z ${points.length} dní` : '';
  $('chart-empty').hidden = shown.length > 0;
  $('chart-empty').textContent = 'Pro tento trh zatím nemám cenovou historii.';
  $('prices-table').hidden = !shown.length;
  const rows = $('price-rows');
  rows.replaceChildren();
  shown.forEach(({ ts, price }) => {
    const row = rows.insertRow();
    row.insertCell().textContent = labelDate(ts);
    row.insertCell().textContent = coins(price);
  });
  $('chart').setAttribute('aria-label', shown.length ? `Graf ceny za ${points.length} dní, ${shown.length} dostupných hodnot, poslední cena ${coins(current)}` : 'Cenový graf bez dostupných hodnot');
  $('chart-tooltip').hidden = true;
  drawChart();
}

function drawChart() {
  const canvas = $('chart');
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const dpr = devicePixelRatio || 1;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const points = state.chart ?? [];
  const values = points.flatMap(({ price }) => price == null ? [] : [price]);
  drawing = [];
  if (!values.length || width < 100) return;
  const colors = getComputedStyle(canvas);
  const gridColor = colors.getPropertyValue('--line').trim();
  const labelColor = colors.getPropertyValue('--muted').trim();
  const priceColor = colors.getPropertyValue('--gold').trim();
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = Math.max(1, Math.ceil((max - min) * .14));
  const rawStep = Math.max(1, (max - min + 2 * pad) / 4);
  const factor = 10 ** Math.floor(Math.log10(rawStep));
  const step = Math.ceil(rawStep / factor) * factor;
  const low = Math.max(0, Math.floor((min - pad) / step) * step);
  const high = Math.ceil((max + pad) / step) * step;
  const bottom = height - 33;
  const top = 14;
  ctx.font = '12px system-ui';
  const left = Math.max(58, ctx.measureText(coins(high)).width + 13);
  const right = width - 18;
  const y = (price) => bottom - (price - low) / (high - low) * (bottom - top);
  const x = (index) => left + index / Math.max(1, points.length - 1) * (right - left);
  for (let tick = low; tick <= high; tick += step) {
    ctx.strokeStyle = gridColor;
    ctx.beginPath(); ctx.moveTo(left, y(tick)); ctx.lineTo(right, y(tick)); ctx.stroke();
    ctx.fillStyle = labelColor; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillText(coins(tick), left - 11, y(tick));
  }
  const tickCount = width < 500 ? 3 : 6;
  for (let i = 0; i < tickCount; i++) {
    const index = Math.round(i / (tickCount - 1) * (points.length - 1));
    ctx.fillStyle = labelColor; ctx.textAlign = i === 0 ? 'left' : i === tickCount - 1 ? 'right' : 'center';
    ctx.fillText(labelDate(points[index].ts), x(index), bottom + 19);
  }
  const gradient = ctx.createLinearGradient(0, top, 0, bottom);
  gradient.addColorStop(0, colors.getPropertyValue('--chart-fill').trim());
  gradient.addColorStop(1, 'transparent');
  const groups = [[]];
  points.forEach((point, index) => {
    if (point.price == null) {
      if (groups.at(-1).length) groups.push([]);
    } else {
      const location = { ...point, x: x(index), y: y(point.price) };
      drawing.push(location);
      groups.at(-1).push(location);
    }
  });
  for (const group of groups.filter((segment) => segment.length)) {
    const [first] = group;
    const last = group.at(-1);
    if (group.length > 1) {
      ctx.beginPath(); ctx.moveTo(first.x, first.y);
      for (const point of group.slice(1)) ctx.lineTo(point.x, point.y);
      ctx.lineWidth = 2; ctx.strokeStyle = priceColor; ctx.stroke();
      ctx.lineTo(last.x, bottom); ctx.lineTo(first.x, bottom); ctx.closePath();
      ctx.fillStyle = gradient; ctx.fill();
    }
    ctx.beginPath(); ctx.arc(last.x, last.y, 3.2, 0, 2 * Math.PI);
    ctx.fillStyle = priceColor; ctx.fill();
  }
}

$('chart').addEventListener('pointermove', (event) => {
  if (!drawing.length) return;
  const x = event.clientX - $('chart').getBoundingClientRect().left;
  const closest = drawing.reduce((best, point) => Math.abs(point.x - x) < Math.abs(best.x - x) ? point : best);
  const tip = $('chart-tooltip');
  tip.textContent = `${labelDate(closest.ts)} · ${coins(closest.price)}`;
  tip.hidden = false;
  tip.style.left = `${Math.max(0, Math.min($('chart').clientWidth - tip.offsetWidth, closest.x - tip.offsetWidth / 2))}px`;
});
$('chart').addEventListener('pointerleave', () => { $('chart-tooltip').hidden = true; });
new ResizeObserver(drawChart).observe($('chart-space'));

$('mover-filters').textContent = `Žebříčky vyžadují alespoň ${moverMinimum.auctions} aukční nabídky a ${moverMinimum.gearAndRecipes} ks u zbraní, zbroje a receptů nebo ${moverMinimum.other} ks u ostatních. Zbraně a zbroj od kvality Uncommon.`;
restoreLocation();
window.addEventListener('popstate', () => {
  searchRequest?.abort();
  $('results').hidden = true;
  $('query').value = '';
  restoreLocation();
});
setInterval(() => loadMarket(), HOUR * 1000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - state.updated >= HOUR * 1000 && !$('refresh').disabled) loadMarket();
});
