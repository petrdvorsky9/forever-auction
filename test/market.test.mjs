import assert from 'node:assert/strict';
import test from 'node:test';
import { netSale, daysThrough, weekly, recommendation, parseHistory, coins, marketMovers, craftingCatalog, hourlyMovers } from '../public/market.js';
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

test('homepage ranks up to five growth and decline items by 24-hour market value', () => {
  const rows = Array.from({ length: 14 }, (_, i) => [i < 7 ? i + 1 : -(i - 6), '', 150, `Item ${i + 1}`, i + 1, null]);
  rows.push([900, 'of-the-bear', 500, 'Variant', 1, null], [null, '', 200, 'No history', 15, null], [60, '', 0, 'No price', 16, null]);
  const result = marketMovers({ ts: 120, fields: ['chg24', 'bkey', 'mkt', 'name', 'id', 'icon'], rows });
  assert.equal(result.ts, 120);
  assert.deepEqual(result.rises.map(({ change }) => change), [7, 6, 5, 4, 3]);
  assert.deepEqual(result.falls.map(({ change }) => change), [-7, -6, -5, -4, -3]);
});

test('hourly movers compare adjacent prices and limit results to the requested item categories', () => {
  const catalog = craftingCatalog({ recipes: [{ item: 1, r: [[2, 4]] }] });
  const entry = (id, cls, previous, current, tail = current) => ({
    id, cls, name: `Item ${id}`, o: [17, current], s: [...Array(21).fill(null), 10, previous, tail],
  });
  const result = hourlyMovers({
    t: 1800000000000,
    f: ['listed', 'ask'],
    items: [
      entry(1, 'Consumable', 100, 150),
      entry(2, 'Miscellaneous', 100, 75),
      entry(3, 'Recipe', 100, 110),
      entry(4, 'Armor', 100, 85),
      entry(5, 'Weapon', 100, 80),
      entry(6, 'Quest', 1, 1000),
      entry(7, 'Weapon', null, 1000),
      entry(8, 'Armor', 1, 1000, 900),
    ],
  }, catalog);
  assert.equal(result.ts, 1800000000);
  assert.deepEqual(result.rises.map(({ id, category, change }) => [id, category, change]), [[1, 'Vyrobený předmět', 50], [3, 'Recept', 10]]);
  assert.deepEqual(result.falls.map(({ id, category, change }) => [id, category, change]), [[2, 'Surovina', -25], [5, 'Zbraň', -20], [4, 'Zbroj', -15]]);
});
