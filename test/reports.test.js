import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildReport, periodRange, pairOrders, etDay } from '../src/reports/engine.js';
import { sampleTrades, SAMPLE, STRATEGIES, TIMEFRAMES } from '../src/reports/sample.js';
import { ReportService } from '../src/reports/service.js';
import { etToMs } from '../src/time.js';

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'reports-test-'));

test('default sample report reproduces the design numbers', () => {
  const { from, to } = periodRange('3m', SAMPLE.anchor);
  const r = buildReport(sampleTrades('momentum-v2', '5m'), { capital: 25_000, from, to, now: Infinity });
  const s = r.summary;
  assert.equal(s.trades, 482);
  assert.equal(s.wins, 284);
  assert.equal(s.losses, 198);
  assert.equal(s.netProfit, 8100);
  assert.equal(s.totalReturn.toFixed(1), '32.4');
  assert.equal(s.winRate.toFixed(1), '58.9');
  assert.equal(s.maxDrawdown.toFixed(1), '-8.6');
  assert.equal(s.rr.toFixed(2), '1.67');
  assert.equal(s.volatility.toFixed(1), '14.3');
  assert.deepEqual(
    r.monthly.map((m) => [m.month, m.pct.toFixed(1)]),
    [
      ['2026-09', '6.8'],
      ['2026-10', '11.9'],
      ['2026-11', '13.7'],
    ],
  );
  // monthly bars add up to the total return (simple returns on the starting capital)
  assert.equal(r.monthly.reduce((a, m) => a + m.pnl, 0).toFixed(2), '8100.00');
  assert.deepEqual(
    r.recent.map((t) => [t.symbol, t.side, t.entry, t.exit, t.qty, t.pnl, Math.round((t.closedAt - t.openedAt) / 60_000)]),
    [
      ['NVDA', 'long', 198.42, 204.36, 50, 297, 14],
      ['TSLA', 'long', 417.9, 425.18, 20, 145.6, 11],
      ['PLTR', 'long', 24.76, 24.01, 200, -150, 8],
      ['AMD', 'long', 186.73, 190.84, 30, 123.3, 17],
      ['IONQ', 'long', 17.36, 18.12, 300, 228, 9],
    ],
  );
});

test('sample trades are deterministic, cent-exact and well-formed for every strategy and timeframe', () => {
  for (const s of STRATEGIES) {
    for (const tf of TIMEFRAMES) {
      const trades = sampleTrades(s.id, tf.id);
      assert.ok(trades.length > 100, `${s.id}/${tf.id}`);
      for (const t of trades) {
        assert.ok(t.qty > 0 && t.entry > 0 && t.exit > 0 && t.closedAt > t.openedAt, `${s.id}/${tf.id} ${t.id}`);
        assert.equal(Math.round(t.pnl * 100), Math.round((t.exit - t.entry) * t.qty * (t.side === 'short' ? -100 : 100)), `${t.id} pnl`);
        assert.equal(t.day, etDay(t.closedAt));
      }
    }
  }
  assert.equal(sampleTrades('momentum-v2', '5m'), sampleTrades('momentum-v2', '5m'));
});

test('period windows are calendar months ending on the anchor day (New York time)', () => {
  const anchor = SAMPLE.anchor; // 2026-11-30
  const day = (ms) => etDay(ms);
  for (const [p, first] of [
    ['1m', '2026-11-01'],
    ['3m', '2026-09-01'],
    ['6m', '2026-06-01'],
    ['12m', '2025-12-01'],
    ['ytd', '2026-01-01'],
  ]) {
    const { from, to } = periodRange(p, anchor);
    assert.equal(day(from), first, p);
    assert.equal(day(from - 1), day(from - 86_400_000), `${p} starts at midnight`);
    assert.equal(day(to), '2026-11-30');
    assert.equal(day(to + 1), '2026-12-01');
  }
  assert.equal(periodRange('all', anchor).from, -Infinity);
});

test('report math: win rate, R:R, drawdown from the peak, simple return', () => {
  const t = (id, pnl, day) => ({ id, symbol: 'AAA', side: 'long', qty: 1, entry: 10, exit: 10, openedAt: Date.parse(`${day}T14:00:00Z`), closedAt: Date.parse(`${day}T14:10:00Z`), day, hour: 10, pnl, pct: pnl / 10, strategy: 'x' });
  const r = buildReport([t('a', 100, '2026-03-02'), t('b', -200, '2026-03-03'), t('c', 50, '2026-03-04')], { capital: 1000, now: Infinity });
  const s = r.summary;
  assert.equal(s.trades, 3);
  assert.equal(s.winRate.toFixed(2), '66.67');
  assert.equal(s.avgWin, 75);
  assert.equal(s.avgLoss, 200);
  assert.equal(s.rr, 0.375);
  assert.equal(s.netProfit, -50);
  assert.equal(s.totalReturn, -5);
  assert.equal(s.maxDrawdown.toFixed(3), (-(200 / 1100) * 100).toFixed(3)); // 1100 peak → 900
  assert.equal(s.maxDrawdownAbs, 200);
  assert.equal(s.maxLossStreak, 1);
  assert.deepEqual(r.recent.map((x) => x.id), ['c', 'b', 'a']);
});

test('filled orders pair FIFO into round trips (long and short)', () => {
  const at = (m) => Date.parse('2026-12-02T15:00:00Z') + m * 60_000;
  const trades = pairOrders([
    { id: '1', symbol: 'AAA', side: 'buy', qty: 100, price: 10, at: at(0), tag: 'scanner' },
    { id: '2', symbol: 'AAA', side: 'buy', qty: 50, price: 11, at: at(1), tag: 'scanner' },
    { id: '3', symbol: 'AAA', side: 'sell', qty: 120, price: 12, at: at(5) },
    { id: '4', symbol: 'AAA', side: 'sell', qty: 30, price: 10, at: at(9) },
    { id: '5', symbol: 'BBB', side: 'sell', qty: 10, price: 20, at: at(2) },
    { id: '6', symbol: 'BBB', side: 'buy', qty: 10, price: 18, at: at(4) },
  ]);
  const byId = Object.fromEntries(trades.map((t) => [t.id, t]));
  assert.equal(trades.length, 3);
  assert.equal(byId['3'].qty, 120);
  assert.equal(byId['3'].entry, 10.1667);
  assert.equal(byId['3'].pnl, 220);
  assert.equal(byId['3'].strategy, 'scanner');
  assert.equal(byId['4'].entry, 11);
  assert.equal(byId['4'].pnl, -30);
  assert.equal(byId['6'].side, 'short');
  assert.equal(byId['6'].pnl, 20);
  assert.equal(byId['6'].strategy, 'manual');
});

test('service: account reports use the broker fills read-only, capital = equity minus the window P&L', async () => {
  const now = etToMs(2026, 12, 10, 12, 0);
  const at = (d, h, m) => etToMs(2026, 12, d, h, m);
  const calls = [];
  const broker = {
    name: 'alpaca',
    live: false,
    async getFilledOrders(q) {
      calls.push(q);
      return [
        { id: 'o1', symbol: 'AAA', side: 'buy', qty: 10, price: 5, at: at(2, 9, 35), tag: 'scanner' },
        { id: 'o2', symbol: 'AAA', side: 'sell', qty: 10, price: 6, at: at(2, 9, 50), tag: null },
      ];
    },
    async account() {
      return { equity: 100_010 };
    },
    placeEntry() {
      throw new Error('reports must never place orders');
    },
  };
  const svc = new ReportService({ broker, dataDir: tmpDir(), now: () => now, log: () => {} });
  const r = await svc.report({ source: 'account', period: '1m' });
  assert.equal(r.summary.trades, 1);
  assert.equal(r.summary.netProfit, 10);
  assert.equal(r.summary.capital, 100_000);
  assert.equal(r.capitalBasis, 'equity');
  const scannerOnly = await svc.report({ source: 'account', period: '1m', strategy: 'scanner' });
  assert.equal(scannerOnly.summary.trades, 1);
  const manual = await svc.report({ source: 'account', period: '1m', strategy: 'manual' });
  assert.equal(manual.summary.trades, 0);
  assert.equal(calls.length, 1, 'fills are cached between reports');
});

test('service: saved runs persist, sample runs cannot be deleted, inputs are validated', async () => {
  const dir = tmpDir();
  const broker = { name: 'demo', live: false };
  const svc = new ReportService({ broker, dataDir: dir, log: () => {} });
  const run = await svc.runBacktest({ source: 'sample', strategy: 'gap-and-go', tf: '15m', period: '6m', symbol: 'nvda', name: 'اختبار' });
  assert.equal(run.name, 'اختبار');
  assert.equal(run.params.symbol, 'NVDA');
  assert.ok(fs.existsSync(path.join(dir, 'backtests.json')));
  const again = new ReportService({ broker, dataDir: dir, log: () => {} });
  const runs = await again.listRuns();
  assert.ok(runs.some((x) => x.id === run.id));
  assert.ok(runs.some((x) => x.sample));
  assert.throws(() => again.deleteRun(runs.find((x) => x.sample).id), /العيّنة/);
  assert.deepEqual(again.deleteRun(run.id), { ok: true });
  assert.throws(() => again.params({ capital: '5' }), (e) => e.status === 400);
  assert.equal(again.params({ symbol: '<script>' }).symbol, 'ALL');
  const cmp = await again.compare({ source: 'sample', period: '3m', tf: '5m' });
  assert.equal(cmp.rows.length, STRATEGIES.length);
  assert.equal(cmp.rows.find((x) => x.id === 'momentum-v2').summary.netProfit, 8100);
});
