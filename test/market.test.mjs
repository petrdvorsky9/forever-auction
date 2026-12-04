import assert from 'node:assert/strict';
import test from 'node:test';
import { netSale, daysThrough, weekly, recommendation, parseHistory, coins, marketMovers, craftingCatalog, hourlyMovers, professionCatalog, professionMovers } from '../public/market.js';
import { summarize } from '../server/blizzard.mjs';

const ts = (date) => Date.parse(date) / 1000;

test('auction commission rounds down, including Blackwater', () => {
  assert.equal(netSale(198, 5), 189);
  assert.equal(netSale(198, 15), 169);
  assert.equal(coins(-10108, true, true), '−1 g 1 s 8 c');
});

test('weekday median uses independent day observations and absolute gains', () => {
  const points = [
    { ts: ts('2026-11-23T00:00:00Z'), price: 180 },
    { ts: ts('2026-11-30T00:00:00Z'), price: 220 },
    { ts: ts('2026-12-01T00:00:00Z'), price: 320 },
    { ts: ts('2026-12-02T00:00:00Z'), price: 90 },
  ];
  const days = daysThrough(points, ts('2026-12-02T19:00:00Z'), 10);
  const heat = weekly(days, 150, 5);
  assert.deepEqual(heat[0], { count: 2, price: 200, action: 'sell', gain: 40 });
  assert.equal(heat[1].action, 'insufficient');
  assert.equal(weekly(days, 150, 15)[0].gain, 20);
  assert.equal(days.filter(({price}) => price === null).length, 6);
});

test('one weekly action per day only shows a positive gain after fees', () => {
  const points = [23, 24, 25, 30].map((day, i) => ({ ts: ts(`2026-11-${day}T12:00:00Z`), price: [140, 155, 171, 140][i] }));
  points.push({ ts: ts('2026-12-01T12:00:00Z'), price: 155 }, { ts: ts('2026-12-02T12:00:00Z'), price: 171 });
  const result = weekly(points, 150, 15);
  assert.deepEqual(result.slice(0, 3).map(({ action, gain }) => [action, gain]), [['buy', 10], ['hold', null], ['hold', null]]);
  assert.deepEqual(weekly(points, 150, 5)[2], { count: 2, price: 171, action: 'sell', gain: 13 });
  assert.equal(weekly(points, null, 5)[0].action, 'unpriced');
});

test('recommendation accounts for fees, freshness and missing history', () => {
  const typical = Array.from({ length: 14 }, () => ({ price: 200 }));
  assert.equal(recommendation(typical, 160, 5, true).state, 'buy');
  assert.equal(recommendation(typical, 165, 15, true).state, 'hold');
  assert.equal(recommendation(typical, 260, 15, true).state, 'sell');
  assert.equal(recommendation(typical, 260, 15, false).state, 'unknown');
  assert.equal(recommendation(typical.slice(0, 6), 260, 15, true).state, 'unknown');
});

test('Blizzard snapshot combines stack buyouts and per-unit commodity prices', () => {
  const totals = summarize([
    { item: { id: 2770 }, buyout: 999, quantity: 3 },
    { item: { id: 2770 }, unit_price: 200, quantity: 100 },
    { item: { id: 2770 }, bid: 100, quantity: 8 },
  ]);
  assert.deepEqual(totals.get(2770), { qty: 111, count: 3, min: 200 });
});

test('history fields are read by name and missing prices are discarded', () => {
  const one = ts('2026-12-01T00:00:00Z');
  assert.deepEqual(parseHistory({ fields: ['mkt', 'ts'], points: [[null, one - 86400], [100, one]] }), [{ ts: one, price: 100 }]);
});

test('daily movers rank five results per direction after filtering by stock and gear quality', () => {
  const entry = (id, change, { price = 150, variant = '', itemClass = 7, quality = 1, units = 30, auctions = 3 } = {}) =>
    [change, variant, price, `Item ${id}`, id, null, itemClass, quality, units, auctions, 7];
  const rows = Array.from({ length: 14 }, (_, i) => entry(i + 1, i < 7 ? i + 1 : -(i - 6)));
  rows.push(
    entry(1, 900, { variant: 'of-the-bear' }), entry(15, null), entry(16, 60, { price: 0 }),
    entry(17, 1000, { units: 29 }), entry(18, -95, { auctions: 2 }),
    entry(19, 800, { itemClass: 2, quality: 0 }), entry(20, -90, { itemClass: 4, quality: 1 }),
    entry(21, 8, { itemClass: 2, quality: 2, units: 10 }), entry(22, -8, { itemClass: 9, units: 10 }),
  );
  const result = marketMovers({ ts: 120, fields: ['chg24', 'bkey', 'mkt', 'name', 'id', 'icon', 'cls', 'q', 'qty', 'n', 'sub'], rows });
  assert.equal(result.ts, 120);
  assert.deepEqual(result.rises.map(({ change }) => change), [8, 7, 6, 5, 4]);
  assert.deepEqual(result.falls.map(({ change }) => change), [-8, -7, -6, -5, -4]);
  assert.equal(result.rises[0].stock, 10);
});

test('hourly movers compare adjacent prices and limit results to the requested item categories', () => {
  const catalog = craftingCatalog({ recipes: [{ item: 1, r: [[2, 4]] }] });
  const entry = (id, cls, previous, current, { tail = current, units = 30, auctions = 3, quality = 'UNCOMMON' } = {}) => ({
    id, cls, q: quality, name: `Item ${id}`, o: [units, current, auctions], s: [...Array(21).fill(null), 10, previous, tail],
  });
  const result = hourlyMovers({
    t: 1800000000000,
    f: ['listed', 'ask', 'listings'],
    items: [
      entry(1, 'Consumable', 100, 150),
      entry(2, 'Miscellaneous', 100, 75),
      entry(3, 'Recipe', 100, 110, { units: 10, quality: 'COMMON' }),
      entry(4, 'Armor', 100, 85, { units: 10 }),
      entry(5, 'Weapon', 100, 80, { units: 10, quality: 'RARE' }),
      entry(6, 'Quest', 1, 1000),
      entry(7, 'Weapon', null, 1000),
      entry(8, 'Armor', 1, 1000, { tail: 900 }),
      entry(9, 'Weapon', 1, 1000, { units: 9 }),
      entry(10, 'Armor', 100, 1, { auctions: 2 }),
      entry(11, 'Weapon', 1, 1000, { quality: 'COMMON' }),
      entry(12, 'Armor', 1000, 1, { quality: 'POOR' }),
    ],
  }, catalog);
  assert.equal(result.ts, 1800000000);
  assert.deepEqual(result.rises.map(({ id, category, change }) => [id, category, change]), [[1, 'Vyrobený předmět', 50], [3, 'Recept', 10]]);
  assert.deepEqual(result.falls.map(({ id, category, change }) => [id, category, change]), [[2, 'Surovina', -25], [5, 'Zbraň', -20], [4, 'Zbroj', -15]]);
  assert.equal(result.falls[1].stock, 10);
});

test('profession movers include reagents, crafted products, and teachable recipe items without duplicates', () => {
  const catalog = professionCatalog({ recipes: [
    { profession: 'alchemy', recipe: 50, product: 10, reagents: [[20, 1], [21, 2]], taught_by: [30] },
    { profession: 'alchemy', recipe: 51, product: 11, reagents: [[10, 1]], taught_by: [] },
    { profession: 'mining', recipe: 52, product: 40, reagents: [[41, 1]], taught_by: [] },
  ] });
  const market = { ts: 120, items: [
    { id: 10, change: 40 }, { id: 20, change: -30 }, { id: 21, change: 10 }, { id: 30, change: 25 },
    { id: 40, change: 15 }, { id: 42, change: -12, itemClass: 7, subclass: 7 }, { id: 50, change: 100 },
  ] };
  assert.equal(catalog.get('alchemy').label, 'Alchymie');
  assert.deepEqual(professionMovers(market, catalog, 'alchemy').map(({ id, category }) => [id, category]), [
    [10, 'Výrobek · Surovina'], [30, 'Recept'], [21, 'Surovina'], [20, 'Surovina'],
  ]);
  assert.deepEqual(professionMovers(market, catalog, 'mining').map(({ id, category }) => [id, category]), [[40, 'Výrobek'], [42, 'Surovina']]);
});
