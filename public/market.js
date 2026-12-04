export const HOUR = 3600;
export const DAY = HOUR * 24;
const timezone = 'Europe/Prague';
const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
const dateLabel = new Intl.DateTimeFormat('cs-CZ', { timeZone: timezone, day: 'numeric', month: 'numeric' });
export const fullTime = new Intl.DateTimeFormat('cs-CZ', { timeZone: timezone, dateStyle: 'medium', timeStyle: 'short' });
export const quantity = new Intl.NumberFormat('cs-CZ');
const percentFormat = new Intl.NumberFormat('cs-CZ', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });

export const houses = {
  pve: { set: 'B', alliance: 111, horde: 114, neutral: 117 },
  pvp: { set: 'A', alliance: 110, horde: 113, neutral: 116 },
  rp: { set: 'D', alliance: 119, horde: 120, neutral: 121 },
  rppvp: { set: 'E', alliance: 123, horde: 124, neutral: 125 },
};
export const factions = { alliance: 'Alliance', horde: 'Horda', neutral: 'Blackwater' };
export const weekdays = ['Pondělí', 'Úterý', 'Středa', 'Čtvrtek', 'Pátek', 'Sobota', 'Neděle'];
export const feeFor = (faction) => faction === 'neutral' ? 15 : 5;
export const dateKey = (seconds) => calendar.format(seconds * 1000);
export const labelDate = (seconds) => dateLabel.format(seconds * 1000);
export const pct = (ratio) => ratio == null ? '—' : percentFormat.format(ratio);
export const netSale = (price, fee) => price - Math.floor(price * fee / 100);

export function coins(value, signed = false, full = false) {
  if (!Number.isFinite(value)) return '—';
  const amount = Math.abs(Math.round(value));
  const numbers = [Math.floor(amount / 10000), Math.floor(amount / 100) % 100, amount % 100];
  const first = full ? 0 : numbers.findIndex((number, index) => number || index === 2);
  const sign = value < 0 ? '−' : signed && value > 0 ? '+' : '';
  return sign + numbers.slice(first).map((number, index) => `${quantity.format(number)} ${'gsc'[first + index]}`).join(' ');
}

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const center = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[center] : Math.round((sorted[center - 1] + sorted[center]) / 2);
}

export const moverMinimum = { gearAndRecipes: 10, other: 30, auctions: 3 };
const dailyClasses = { 2: 'Weapon', 4: 'Armor', 9: 'Recipe' };
const eligibleGearQuality = new Set(['UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'ARTIFACT', 'HEIRLOOM']);

function hasSufficientSupply(itemClass, quality, stock, auctions) {
  const gear = itemClass === 'Weapon' || itemClass === 'Armor';
  const minimum = gear || itemClass === 'Recipe' ? moverMinimum.gearAndRecipes : moverMinimum.other;
  if (!Number.isSafeInteger(stock) || stock < minimum || !Number.isSafeInteger(auctions) || auctions < moverMinimum.auctions) return false;
  return !gear || (Number.isSafeInteger(quality) ? quality >= 2 : eligibleGearQuality.has(quality));
}

export function marketMovers(payload) {
  const keys = {
    id: 'id', name: 'name', icon: 'icon', variant: 'bkey', price: 'mkt', change: 'chg24',
    itemClass: 'cls', subclass: 'sub', quality: 'q', stock: 'qty', auctions: 'n',
  };
  const columns = Object.entries(keys).map(([key, field]) => [key, payload?.fields?.indexOf(field) ?? -1]);
  if (!Array.isArray(payload?.rows) || columns.some(([, index]) => index === -1)) {
    throw new Error('Aukční přehled má neznámý formát.');
  }
  const items = new Map();
  for (const row of payload.rows) {
    const item = Object.fromEntries(columns.map(([key, index]) => [key, row[index]]));
    if (item.variant || !Number.isSafeInteger(item.id) || item.id < 1 || typeof item.name !== 'string' || !item.name.trim()) continue;
    if (!Number.isSafeInteger(item.price) || item.price < 1 || !Number.isFinite(item.change) || item.change === 0) continue;
    if (!hasSufficientSupply(dailyClasses[item.itemClass], item.quality, item.stock, item.auctions)) continue;
    items.set(item.id, item);
  }
  return { ...rankMovers(payload.ts, items.values()), items: [...items.values()] };
}

const professionNames = {
  alchemy: 'Alchymie', blacksmithing: 'Kovářství', enchanting: 'Očarování', engineering: 'Inženýrství',
  leatherworking: 'Kožedělnictví', tailoring: 'Krejčovství', cooking: 'Vaření', 'first-aid': 'První pomoc',
  herbalism: 'Bylinkářství', mining: 'Těžba', skinning: 'Stahování kůží', fishing: 'Rybaření',
};
const professionOrder = new Map(Object.keys(professionNames).map((key, index) => [key, index]));
const gatheringSubclasses = { herbalism: 9, mining: 7, skinning: 6 };

export function professionCatalog(payload) {
  if (!Array.isArray(payload?.recipes) || !payload.recipes.length) throw new Error('Chybí katalog profesí.');
  const groups = new Map();
  for (const recipe of payload.recipes) {
    const key = recipe.profession;
    if (typeof key !== 'string' || !key) continue;
    const group = groups.get(key) ?? {
      label: Object.hasOwn(professionNames, key) ? professionNames[key] : payload.professions?.[key] ?? key,
      products: new Set(), ingredients: new Set(), recipes: new Set(),
    };
    if (Number.isSafeInteger(recipe.product) && recipe.product > 0) group.products.add(recipe.product);
    for (const [id] of recipe.reagents ?? []) if (Number.isSafeInteger(id) && id > 0) group.ingredients.add(id);
    for (const id of recipe.taught_by ?? []) if (Number.isSafeInteger(id) && id > 0) group.recipes.add(id);
    groups.set(key, group);
  }
  if (!groups.size) throw new Error('Chybí profese v katalogu.');
  return new Map([...groups].sort(([a], [b]) => (professionOrder.get(a) ?? professionOrder.size) - (professionOrder.get(b) ?? professionOrder.size)));
}

export function professionMovers(market, catalog, key) {
  const group = catalog.get(key);
  const items = [];
  if (!group) return items;
  const gatheringSubclass = gatheringSubclasses[key];
  for (const item of market.items) {
    const categories = [];
    if (group.products.has(item.id)) categories.push('Výrobek');
    if (group.recipes.has(item.id)) categories.push('Recept');
    const gatheringMaterial = gatheringSubclass !== undefined && item.itemClass === 7 && item.subclass === gatheringSubclass;
    if (group.ingredients.has(item.id) || gatheringMaterial) categories.push('Surovina');
    if (categories.length) items.push({ ...item, category: categories.join(' · ') });
  }
  const { rises, falls } = rankMovers(market.ts, items);
  return [...rises, ...falls];
}

export function craftingCatalog(payload) {
  if (!Array.isArray(payload?.recipes) || !payload.recipes.length) throw new Error('Chybí katalog receptů.');
  const products = new Set();
  const reagents = new Set();
  for (const recipe of payload.recipes) {
    if (Number.isSafeInteger(recipe.item) && recipe.item > 0) products.add(recipe.item);
    for (const [id] of recipe.r ?? []) if (Number.isSafeInteger(id) && id > 0) reagents.add(id);
  }
  return { products, reagents };
}

const hourlyClasses = { Weapon: 'Zbraň', Armor: 'Zbroj', Recipe: 'Recept', Reagent: 'Surovina' };

export function hourlyMovers(payload, catalog) {
  const ask = payload?.f?.indexOf('ask') ?? -1;
  const listed = payload?.f?.indexOf('listed') ?? -1;
  const listings = payload?.f?.indexOf('listings') ?? -1;
  if ([ask, listed, listings].includes(-1) || !Array.isArray(payload?.items)) throw new Error('Hodinový přehled má neznámý formát.');
  const ts = Number.isSafeInteger(payload.t) && payload.t > 0 ? payload.t / 1000 : null;
  const items = [];
  for (const { id, name, icon, cls, q, o, s } of payload.items) {
    if (!ts || !Number.isSafeInteger(id) || id < 1 || typeof name !== 'string' || !name.trim()) continue;
    const stock = o?.[listed];
    if (!hasSufficientSupply(cls, q, stock, o?.[listings])) continue;
    const category = Object.hasOwn(hourlyClasses, cls) ? hourlyClasses[cls]
      : catalog.products.has(id) ? 'Vyrobený předmět' : catalog.reagents.has(id) ? 'Surovina' : null;
    if (!category || !Array.isArray(s) || s.length !== 24) continue;
    const price = o?.[ask];
    const previous = s.at(-2);
    if (!Number.isSafeInteger(price) || price < 1 || price !== s.at(-1)) continue;
    if (!Number.isSafeInteger(previous) || previous < 1 || previous === price) continue;
    items.push({ id, name, icon, category, price, stock, change: (price - previous) / previous * 100 });
  }
  return rankMovers(ts, items);
}

function rankMovers(ts, items) {
  const ordered = [...items].sort((a, b) => a.change - b.change || a.id - b.id);
  return {
    ts,
    rises: ordered.filter((item) => item.change > 0).slice(-5).reverse(),
    falls: ordered.filter((item) => item.change < 0).slice(0, 5),
  };
}

export function parseHistory(payload) {
  const fields = payload.fields ?? [];
  const time = fields.indexOf('ts');
  const price = fields.indexOf('mkt');
  if (time < 0 || price < 0 || !Array.isArray(payload.points)) throw new Error('Historie má neznámý formát.');
  return payload.points.flatMap((row) => {
    const ts = row[time];
    const value = row[price];
    return Number.isSafeInteger(ts) && ts > 0 && Number.isSafeInteger(value) && value > 0 ? [{ ts, price: value }] : [];
  }).sort((a, b) => a.ts - b.ts);
}

export function daysThrough(points, anchor, count) {
  const byDay = new Map();
  for (const point of points) if (point.ts <= anchor) byDay.set(dateKey(point.ts), point.price);
  const localDay = Date.parse(dateKey(anchor) + 'T12:00:00Z') / 1000;
  return Array.from({ length: count }, (_, i) => {
    const ts = localDay - (count - 1 - i) * DAY;
    return { ts, price: byDay.get(dateKey(ts)) ?? null };
  });
}

export function weekly(points, current, fee) {
  const buckets = weekdays.map(() => []);
  for (const point of points) {
    if (point.price == null) continue;
    const day = new Date(point.ts * 1000).getUTCDay();
    buckets[(day + 6) % 7].push(point.price);
  }
  return buckets.map((bucket) => {
    const count = bucket.length;
    const price = median(bucket);
    if (count < 2) return { count, price, action: 'insufficient', gain: null };
    if (!(current > 0)) return { count, price, action: 'unpriced', gain: null };
    if (price < current) return { count, price, action: 'buy', gain: current - price };
    const gain = netSale(price, fee) - current;
    if (gain > 0) return { count, price, action: 'sell', gain };
    return { count, price, action: 'hold', gain: null };
  });
}

export function recommendation(points, current, fee, fresh) {
  const prices = points.flatMap((point) => point.price == null ? [] : [point.price]);
  if (!fresh || !(current > 0) || prices.length < 7) return { state: 'unknown', label: 'Málo dat', reason: 'Signál potřebuje čerstvou cenu a alespoň 7 dní cenové historie.' };
  const usual = median(prices);
  const buy = (netSale(usual, fee) - current) / current;
  const sell = (netSale(current, fee) - usual) / usual;
  if (buy >= .08) return { state: 'buy', label: 'Nakoupit', reason: `Prodej za typickou cenu z posledních 14 dní by po provizi vynesl ${pct(buy)} na kus.` };
  if (sell >= .08) return { state: 'sell', label: 'Prodávat', reason: `Čistý výnos z aktuální ceny je ${pct(sell)} nad typickou cenou za posledních 14 dní.` };
  return { state: 'hold', label: 'Držet', reason: 'Rozdíl vůči typické ceně za posledních 14 dní po provizi nedosáhl hranice 8 %.' };
}
