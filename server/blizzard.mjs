const houseIds = new Set([110, 111, 113, 114, 116, 117, 119, 120, 121, 123, 124, 125]);
const tokens = new Map();
const snapshots = new Map();
const timeout = () => AbortSignal.timeout(18000);

export function directConfigured(env) {
  return Boolean(env.BLIZZARD_CLIENT_ID && env.BLIZZARD_CLIENT_SECRET);
}

async function tokenFor(env) {
  const key = env.BLIZZARD_CLIENT_ID;
  const cached = tokens.get(key);
  if (cached?.expires > Date.now()) return cached.token;
  const response = await fetch('https://oauth.battle.net/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + btoa(`${key}:${env.BLIZZARD_CLIENT_SECRET}`),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: timeout(),
  });
  if (!response.ok) throw new Error('Blizzard OAuth unavailable');
  const body = await response.json();
  if (!body.access_token) throw new Error('Blizzard OAuth returned no token');
  tokens.set(key, { token: body.access_token, expires: Date.now() + Math.max(0, body.expires_in - 60) * 1000 });
  return body.access_token;
}

export function summarize(listings) {
  const totals = new Map();
  for (const auction of listings) {
    const id = auction.item?.id;
    const qty = auction.quantity;
    if (!Number.isSafeInteger(id) || !Number.isSafeInteger(qty) || qty < 1) continue;
    const price = auction.unit_price ?? (auction.buyout ? auction.buyout / qty : null);
    const stat = totals.get(id) ?? { qty: 0, count: 0, min: null };
    stat.qty += qty;
    stat.count += 1;
    if (Number.isFinite(price) && price > 0) stat.min = Math.min(price, stat.min ?? Infinity);
    totals.set(id, stat);
  }
  return totals;
}

async function readMarket(env, region, house) {
  const token = await tokenFor(env);
  const path = `https://${region}.api.blizzard.com/data/wow/ruleset/2/auctions/${house}`;
  const options = { headers: { Authorization: `Bearer ${token}` }, signal: timeout() };
  const query = `?namespace=dynamic-forever-${region}`;
  const read = async (suffix) => {
    const response = await fetch(path + suffix + query, options);
    if (!response.ok) {
      if (response.status === 401) tokens.delete(env.BLIZZARD_CLIENT_ID);
      throw new Error('Blizzard auction snapshot unavailable');
    }
    const time = Date.parse(response.headers.get('Last-Modified') ?? '') / 1000;
    const document = await response.json();
    if (document.auctions !== undefined && !Array.isArray(document.auctions)) throw new Error('Unexpected auction data');
    return { time, totals: summarize(document.auctions ?? []) };
  };
  const [auctions, commodities] = await Promise.all([read(''), read('/commodities')]);
  const published = Math.min(auctions.time, commodities.time);
  if (!Number.isFinite(published) || Math.abs(auctions.time - commodities.time) > 3600) throw new Error('Snapshot timestamps do not match');
  return { published, auctions: auctions.totals, commodities: commodities.totals };
}

export async function currentAuction(env, url) {
  if (!directConfigured(env)) return Response.json({ error: 'Direct Blizzard access is unconfigured.' }, { status: 503 });
  const { searchParams } = url;
  const id = Number(searchParams.get('id'));
  const house = Number(searchParams.get('house'));
  const region = searchParams.get('region');
  if (!Number.isSafeInteger(id) || id < 1 || !houseIds.has(house) || !['eu', 'us'].includes(region)) {
    return Response.json({ error: 'Invalid market or item.' }, { status: 400 });
  }
  const key = `${region}-${house}`;
  let slot = snapshots.get(key);
  if (!slot || slot.expires < Date.now()) {
    const pending = readMarket(env, region, house);
    slot = { pending, expires: Date.now() + 5 * 60 * 1000 };
    snapshots.set(key, slot);
  }
  try {
    const { published, auctions, commodities } = await slot.pending;
    const a = auctions.get(id);
    const c = commodities.get(id);
    const lowest = Math.min(a?.min ?? Infinity, c?.min ?? Infinity);
    return Response.json({ ts: published, minp: Number.isFinite(lowest) ? Math.ceil(lowest) : null, qty: (a?.qty ?? 0) + (c?.qty ?? 0), n: (a?.count ?? 0) + (c?.count ?? 0) }, { headers: { 'Cache-Control': 'private, max-age=60' } });
  } catch {
    if (snapshots.get(key) === slot) snapshots.delete(key);
    return Response.json({ error: 'Blizzard auction snapshot unavailable.' }, { status: 502 });
  }
}
