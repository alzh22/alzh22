// Historical backtest engine on fixed 1-minute bar fixtures: hand-checked P&L, costs, no look-ahead, the
// confirmed Sharia/catalyst rules, discovery and the service job. No network: the data source is a fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BACKTEST_STRATEGIES, buildPlan, runHistorical, sizePosition } from '../src/reports/backtest.js';
import { buildReport } from '../src/reports/engine.js';
import { HistData } from '../src/reports/histdata.js';
import { ReportService } from '../src/reports/service.js';
import { DEFAULT_SETTINGS, Store } from '../src/store.js';
import { quality } from '../src/quality.js';
import { etToMs, prevWeekdays, sessionTimes } from '../src/time.js';

const D = '2026-11-10'; // Tuesday
const D2 = '2026-11-11'; // Wednesday (US stocks trade on Veterans Day)
const BL = 'gate7-barlow';
const LV = 'gate7-level';
const ZERO = { spreadPct: 0, slippagePct: 0, commissionPerShare: 0, minCommission: 0, entryMinutes: 5 };

const at = (hhmm, day = D) => {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  return etToMs(y, m, d, h, mi);
};
function minutes(from, to) {
  const out = [];
  let [h, m] = from.split(':').map(Number);
  const [h2, m2] = to.split(':').map(Number);
  while (h < h2 || (h === h2 && m <= m2)) {
    out.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    if (++m === 60) [h, m] = [h + 1, 0];
  }
  return out;
}

/** MOMO, previous close 2.00: a premarket base at 2.32 (high 2.35), a breakout bar at 07:10, then `tail`. */
function momo(day = D, tail = 'win') {
  const b = [];
  const B = (hhmm, o, h, l, c, v) => b.push({ t: at(hhmm, day), o, h, l, c, v });
  const flat = (from, to, o, h, l, c, v) => minutes(from, to).forEach((x) => B(x, o, h, l, c, v));
  flat('07:00', '07:09', 2.3, 2.35, 2.28, 2.32, 120_000);
  if (tail === 'leak') {
    // 07:10 does NOT break out; 07:11 does. A decision at 07:11 that saw the 07:11 bar would be one minute early.
    B('07:10', 2.3, 2.34, 2.27, 2.33, 300_000);
    B('07:11', 2.33, 2.49, 2.25, 2.48, 300_000);
    B('07:12', 2.47, 2.55, 2.46, 2.53, 200_000);
    B('07:13', 2.53, 2.7, 2.52, 2.68, 150_000);
    B('07:14', 2.68, 2.95, 2.66, 2.92, 150_000);
    B('07:15', 2.92, 3.05, 2.85, 2.9, 150_000);
    flat('07:16', '07:40', 2.88, 2.9, 2.86, 2.88, 50_000);
    flat('09:30', '15:59', 2.85, 2.87, 2.84, 2.86, 20_000);
    return b;
  }
  B('07:10', 2.3, 2.49, 2.25, 2.48, 300_000); // closes above the prior premarket high 2.35
  if (tail === 'win') {
    B('07:11', 2.47, 2.55, 2.46, 2.53, 200_000);
    B('07:12', 2.53, 2.7, 2.52, 2.68, 150_000);
    B('07:13', 2.68, 2.95, 2.66, 2.92, 150_000);
    B('07:14', 2.92, 3.05, 2.85, 2.9, 150_000);
    flat('07:15', '07:40', 2.88, 2.9, 2.86, 2.88, 50_000);
    flat('09:30', '15:59', 2.85, 2.87, 2.84, 2.86, 20_000);
  } else if (tail === 'crash') {
    B('07:11', 2.47, 2.48, 2.1, 2.12, 400_000);
    flat('07:12', '07:40', 2.1, 2.12, 2.05, 2.08, 100_000);
    flat('09:30', '15:59', 2.05, 2.07, 2.03, 2.05, 20_000);
  } else if (tail === 'both') {
    B('07:11', 2.47, 2.55, 2.46, 2.53, 200_000);
    B('07:12', 2.53, 3.1, 2.2, 2.4, 200_000); // touches the stop AND trades above the target
    flat('07:13', '07:40', 2.4, 2.42, 2.38, 2.4, 50_000);
    flat('09:30', '15:59', 2.4, 2.42, 2.38, 2.4, 20_000);
  } else if (tail === 'flat') {
    B('07:11', 2.47, 2.55, 2.46, 2.53, 200_000);
    flat('07:12', '07:40', 2.55, 2.6, 2.5, 2.56, 50_000);
    flat('09:30', '15:59', 2.55, 2.58, 2.52, 2.56, 20_000);
  } else if (tail === 'whipsaw') {
    B('07:11', 2.47, 2.55, 2.46, 2.53, 200_000);
    B('07:12', 2.53, 2.54, 2.2, 2.3, 300_000); // both stops hit (bar low 2.25, level 2.33)
    B('07:13', 2.3, 2.62, 2.29, 2.6, 400_000); // closes above the new premarket high 2.55: qualified again
    flat('07:14', '07:40', 2.6, 2.61, 2.59, 2.6, 60_000);
    flat('09:30', '15:59', 2.6, 2.61, 2.59, 2.6, 20_000);
  } else if (tail === 'runaway') {
    flat('07:11', '07:15', 2.52, 2.56, 2.51, 2.55, 100_000); // never trades at or under the 2.50 limit
    flat('07:16', '07:40', 2.55, 2.56, 2.54, 2.55, 50_000);
    flat('09:30', '15:59', 2.55, 2.56, 2.54, 2.55, 20_000);
  }
  return b;
}

/** Daily bar as the discovery stage sees it: regular-session high, all-session volume; close 2.00 = next prev close. */
function daily(bars, day) {
  const { open } = sessionTimes(day);
  return { h: bars.reduce((m, b) => (b.t >= open && b.h > m ? b.h : m), 0), c: 2, v: bars.reduce((a, b) => a + b.v, 0) };
}

function makeIo(days, { quotes = {}, news = {}, types = { MOMO: 'CS', RTHX: 'CS' }, dailyOverride = {} } = {}) {
  const first = Object.keys(days).sort()[0];
  const io = {
    asked: { pmHighs: [], minuteBars: [], quotes: [] },
    async ensureDaily() {},
    dayBars(day) {
      if (!days[day]) return new Map(Object.keys(days[first]).map((s) => [s, { h: 2, c: 2, v: 5e6 }])); // previous session
      return new Map(Object.entries(days[day]).map(([s, bars]) => [s, { ...daily(bars, day), ...dailyOverride[s] }]));
    },
    async splits() {
      return new Map();
    },
    quality: () => quality('ok', { source: 'fixture', feed: 'fixture', reason: '' }),
    async pmHighs(day, syms) {
      io.asked.pmHighs.push(...syms);
      const { open } = sessionTimes(day);
      return new Map(syms.map((s) => [s, (days[day][s] || []).reduce((m, b) => (b.t < open && b.h > m ? b.h : m), 0)]));
    },
    async minuteBars(day, syms) {
      io.asked.minuteBars.push(...syms);
      return new Map(syms.map((s) => [s, days[day][s] || []]));
    },
    types: (syms) => new Map(syms.filter((s) => types[s]).map((s) => [s, { type: types[s], exchange: 'nasdaq' }])),
    // RVOL history: 200,000 shares before 06:01 on each of the 5 prior weekdays
    async hist(sym, day) {
      return prevWeekdays(day, 5).map((d) => ({ date: d, bars: [{ t: at('06:00', d), o: 2, h: 2, l: 2, c: 2, v: 200_000 }] }));
    },
    async news(sym, day) {
      return news[day] || [];
    },
    async quote(sym, T) {
      io.asked.quotes.push(T);
      return quotes[T] || null;
    },
  };
  return io;
}

const QUOTE = { [at('07:11')]: { bid: 2.49, ask: 2.5 } };
const NEWS = { [D]: [at('06:30')] };

async function run(days, { rules = {}, costs = ZERO, capital = 25_000, settings = {}, quotes = QUOTE, news = NEWS, ioOpts = {} } = {}) {
  const io = makeIo(days, { quotes, news, ...ioOpts });
  const list = Object.keys(days).sort();
  const res = await runHistorical({
    io,
    from: list[0],
    to: list.at(-1),
    settings: { ...DEFAULT_SETTINGS, ...settings },
    costs,
    capital,
    rules: { halal: () => 'halal', saved: () => undefined, ...rules },
  });
  return { ...res, io, by: (id) => res.trades.filter((t) => t.strategy === id) };
}

const view = (t) => ({
  symbol: t.symbol,
  qty: t.qty,
  entry: t.entry,
  exit: t.exit,
  pnl: t.pnl,
  exitReason: t.exitReason,
  signalAt: t.signalAt,
  openedAt: t.openedAt,
  closedAt: t.closedAt,
  plan: t.plan,
});

test('backtest: hand-checked trade — entry on the next bar, target exit, P&L (zero costs)', async () => {
  const r = await run({ [D]: { MOMO: momo() } });
  // Signal at 07:11 (the 07:10 bar closed 2.48 > prior premarket high 2.35). Plan: entry = ask 2.50.
  // Bar-low stop: stop 2.25, risk 0.25, target 2.50 + 2 × 0.25 = 3.00; qty = min(⌊50 / 0.25⌋, ⌊2000 / 2.50⌋) = 200.
  // Fill on the 07:11 bar's open 2.47 (ask ≤ limit). Exit: the 07:14 bar trades 3.05 > 3.00 → sold at 3.00.
  // P&L = (3.00 − 2.47) × 200 = 106.00.
  assert.deepEqual(r.by(BL).map(view), [
    {
      symbol: 'MOMO', qty: 200, entry: 2.47, exit: 3, pnl: 106, exitReason: 'target',
      signalAt: at('07:11'), openedAt: at('07:11'), closedAt: at('07:14') + 30_000,
      plan: { entry: 2.5, stop: 2.25, target: 3 },
    },
  ]);
  // Level stop: ⌊2.35 × 0.995⌋ = 2.33, risk 0.17, target 2.84, qty ⌊50 / 0.17⌋ = 294; P&L = (2.84 − 2.47) × 294 = 108.78.
  assert.deepEqual(r.by(LV).map(view), [
    {
      symbol: 'MOMO', qty: 294, entry: 2.47, exit: 2.84, pnl: 108.78, exitReason: 'target',
      signalAt: at('07:11'), openedAt: at('07:11'), closedAt: at('07:13') + 30_000,
      plan: { entry: 2.5, stop: 2.33, target: 2.84 },
    },
  ]);
  const t = r.by(BL)[0];
  assert.equal(t.day, D);
  assert.equal(t.hour, 7);
  assert.equal(t.side, 'long');
  assert.notEqual(t.entry, 2.48, 'never filled at the signal bar close');
});

test('backtest: commission, slippage and spread are charged exactly (hand-checked)', async () => {
  const costs = { spreadPct: 0.4, slippagePct: 0.1, commissionPerShare: 0.005, minCommission: 1, entryMinutes: 5 };
  const r = await run({ [D]: { MOMO: momo() } }, { costs });
  // Ask at the open = 2.47 × (1 + 0.002) = 2.47494; + 0.1% slippage = 2.47741494 (≤ the 2.50 limit).
  // Commission per side = max($1, 200 × $0.005) = $1 → $2. P&L = (3.00 − 2.47741494) × 200 − 2 = 102.517 → 102.52.
  const [b] = r.by(BL);
  assert.equal(b.entry, 2.4774);
  assert.equal(b.exit, 3);
  assert.equal(b.pnl, 102.52);
  assert.deepEqual(b.costs, { commission: 2, spread: 0.99, slippage: 0.49 }); // 200×2.47×0.002, 200×0.00247494
  // Level: 294 shares, commission max($1, $1.47) × 2 = $2.94; (2.84 − 2.47741494) × 294 − 2.94 = 103.66.
  const [l] = r.by(LV);
  assert.equal(l.pnl, 103.66);
  assert.deepEqual(l.costs, { commission: 2.94, spread: 1.45, slippage: 0.73 });
  // The measured spread (when not fixed) comes from the NBBO at the signal: (2.50 − 2.49) / 2.495.
  const m = await run({ [D]: { MOMO: momo() } }, { costs: { ...ZERO, spreadPct: null } });
  assert.equal(m.by(BL)[0].spreadPct.toFixed(4), '0.4008');
});

test('no look-ahead: a decision at minute T never sees the bar that is still forming', async () => {
  const r = await run({ [D]: { MOMO: momo(D, 'leak') } }, { quotes: { [at('07:11')]: { bid: 2.49, ask: 2.5 }, [at('07:12')]: { bid: 2.49, ask: 2.5 } } });
  const [t] = r.by(BL);
  assert.equal(t.signalAt, at('07:12'), 'the breakout bar 07:11 is known only when it closes at 07:12');
  assert.equal(t.openedAt, at('07:12'), 'filled on the next bar (07:12 open), not on the signal bar');
  assert.equal(t.entry, 2.47);
  assert.ok(!r.io.asked.quotes.includes(at('07:11')), 'nothing at 07:11 looked like a setup');
});

test('no look-ahead: changing every bar after the signal changes the outcome, never the decision', async () => {
  const win = await run({ [D]: { MOMO: momo(D, 'win') } });
  const crash = await run({ [D]: { MOMO: momo(D, 'crash') } });
  for (const id of [BL, LV]) {
    const [a] = win.by(id);
    const [b] = crash.by(id);
    assert.deepEqual([b.signalAt, b.plan, b.qty], [a.signalAt, a.plan, a.qty], `${id}: same signal, plan and size`);
    assert.equal(b.exitReason, 'stop');
    assert.equal(b.closedAt, at('07:11') + 30_000, 'stopped inside the fill bar (low 2.10)');
  }
  assert.equal(crash.by(BL)[0].pnl, -44); // (2.25 − 2.47) × 200
  assert.equal(crash.by(LV)[0].pnl, -41.16); // (2.33 − 2.47) × 294
});

test('backtest exits: stop wins a minute that touches both; close-out at 16:00; entries expire', async () => {
  const both = await run({ [D]: { MOMO: momo(D, 'both') } });
  assert.deepEqual(both.by(BL).map((t) => [t.exitReason, t.exit, t.pnl]), [['stop', 2.25, -44]]);
  const flat = await run({ [D]: { MOMO: momo(D, 'flat') } });
  assert.deepEqual(flat.by(BL).map((t) => [t.exitReason, t.exit, t.pnl, t.closedAt]), [['close', 2.56, 18, at('16:00')]]);
  assert.deepEqual(flat.by(LV).map((t) => [t.exitReason, t.pnl]), [['close', 26.46]]); // (2.56 − 2.47) × 294
  const away = await run({ [D]: { MOMO: momo(D, 'runaway') } });
  assert.equal(away.trades.length, 0, 'the limit at 2.50 never traded within 5 minutes');
  assert.equal(away.stats[BL].expired, 1);
});

test('backtest rules: Sharia list only, news before the signal, saved catalyst decisions', async () => {
  const days = { [D]: { MOMO: momo() } };
  const pending = await run(days, { rules: { halal: () => 'pending' } });
  assert.equal(pending.trades.length, 0);
  assert.deepEqual(pending.diag.shariaBlocked, [{ symbol: 'MOMO', days: [D], first: at('07:11') }]);
  const not = await run(days, { rules: { halal: () => 'not' } });
  assert.equal(not.trades.length, 0);
  assert.deepEqual([not.diag.notHalal, not.diag.shariaBlocked], [['MOMO'], []]);
  const late = await run(days, { news: { [D]: [at('07:20')] } });
  assert.equal(late.trades.length, 0, 'news published after the signal does not count');
  const none = await run(days, { news: {} });
  assert.equal(none.trades.length, 0, 'no news, no catalyst');
  const saved = await run(days, { news: {}, rules: { saved: () => ({ status: 'verified', at: at('07:00') }) } });
  assert.equal(saved.by(BL).length, 1, 'a decision saved before the signal is used');
  const after = await run(days, { news: {}, rules: { saved: () => ({ status: 'verified', at: at('08:00') }) } });
  assert.equal(after.trades.length, 0, 'a decision saved after the signal is ignored');
});

test('backtest sizing and buying power use the scanner formula and the capital', async () => {
  assert.equal(sizePosition({ entry: 2.5, stop: 2.25 }, DEFAULT_SETTINGS), 200);
  assert.equal(sizePosition({ entry: 10, stop: 9.5 }, DEFAULT_SETTINGS), 100); // ⌊50/0.5⌋ < ⌊2000/10⌋
  assert.equal(sizePosition({ entry: 50, stop: 49 }, DEFAULT_SETTINGS), 40); // ⌊2000/50⌋ < ⌊50/1⌋
  assert.deepEqual(buildPlan('barLow', { entry: 2.5, lastBar: { l: 2.25 } }, 2), { entry: 2.5, stop: 2.25, target: 3 });
  assert.equal(buildPlan('barLow', { entry: 2.5, lastBar: { l: 2.5 } }, 2), null, 'no stop under the entry → no plan');
  const r = await run({ [D]: { MOMO: momo() } }, { capital: 600 });
  assert.equal(r.by(BL).length, 1, '200 × 2.50 = 500 fits in 600');
  assert.equal(r.by(LV).length, 0, '294 × 2.50 = 735 does not');
  assert.equal(r.stats[LV].buyingPower, 1);
});

test('discovery: premarket-only movers are found, low volume and over-priced symbols are skipped', async () => {
  const pmx = minutes('07:00', '07:20').map((x) => ({ t: at(x), o: 2.05, h: 2.1, l: 2.04, c: 2.08, v: 100_000 }));
  const rthx = minutes('09:30', '09:40').map((x) => ({ t: at(x), o: 2.4, h: 2.45, l: 2.38, c: 2.42, v: 200_000 }));
  const lowv = minutes('07:00', '07:05').map((x) => ({ t: at(x), o: 3, h: 3.5, l: 3, c: 3.4, v: 10_000 }));
  const r = await run(
    { [D]: { MOMO: momo(), PMX: pmx, RTHX: rthx, LOWV: lowv } },
    { ioOpts: { dailyOverride: { MOMO: { h: 2.1 }, PMX: { h: 2.05 } } } },
  );
  // MOMO's regular-session high (2.10) misses +10% but its premarket high (3.05) does: it must still be replayed.
  assert.deepEqual(r.io.asked.pmHighs.sort(), ['MOMO', 'PMX']);
  assert.deepEqual(r.io.asked.minuteBars.sort(), ['MOMO', 'RTHX']);
  assert.equal(r.by(BL).length, 1);
});

test('report math on backtest trades: net P&L, win rate and max drawdown by hand', async () => {
  const r = await run({ [D]: { MOMO: momo(D, 'win') }, [D2]: { MOMO: momo(D2, 'crash') } }, { quotes: { ...QUOTE, [at('07:11', D2)]: { bid: 2.49, ask: 2.5 } }, news: { ...NEWS, [D2]: [at('06:30', D2)] } });
  const trades = r.by(BL);
  assert.deepEqual(trades.map((t) => [t.day, t.pnl]), [[D, 106], [D2, -44]]);
  const rep = buildReport(trades, { capital: 25_000, from: at('00:00'), to: at('23:59', D2), now: Infinity });
  assert.equal(rep.summary.netProfit, 62);
  assert.equal(rep.summary.winRate, 50);
  // Peak 25,106 → 25,062: drawdown 44 / 25,106 = 0.1753%.
  assert.equal(rep.summary.maxDrawdown.toFixed(4), (-(44 / 25_106) * 100).toFixed(4));
  assert.equal(rep.summary.rr.toFixed(3), (106 / 44).toFixed(3));
});

test('service: a backtest job saves a run whose report, compare and delete work; live settings stay unchanged', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backtest-test-'));
  const store = new Store(dir);
  store.setHalal('MOMO', 'halal');
  const before = store.getSettings();
  const days = { [D]: { MOMO: momo(D, 'win') }, [D2]: { MOMO: momo(D2, 'crash') } };
  const io = makeIo(days, { quotes: { ...QUOTE, [at('07:11', D2)]: { bid: 2.49, ask: 2.5 } }, news: { ...NEWS, [D2]: [at('06:30', D2)] } });
  const svc = new ReportService({ broker: { name: 'demo', live: false }, dataDir: dir, store, now: () => at('12:00', '2026-12-01'), log: () => {}, histFactory: () => io });
  assert.ok(svc.meta().sources.includes('backtest'));
  const { job } = await svc.runBacktest({ source: 'backtest', from: D, to: D2, capital: 25_000, costs: ZERO, settings: { minRR: 2, riskPerTrade: 50 } });
  assert.equal(job.status, 'running');
  await svc.jobPromise;
  const done = svc.jobStatus();
  assert.equal(done.status, 'done', done.error || '');
  const run = done.run;
  assert.equal(run.params.source, 'backtest');
  assert.equal(run.summary.trades, 2);
  assert.equal(run.summary.netProfit, 62);
  assert.ok(fs.existsSync(path.join(dir, 'backtests', `${run.id}.json`)));
  const rep = await svc.report({ source: 'backtest', run: run.id, strategy: LV, period: 'all' });
  assert.equal(rep.params.tf, '1m');
  assert.equal(rep.summary.netProfit, 108.78 - 41.16);
  assert.ok(rep.backtest.assumptions.length > 10);
  assert.equal(rep.backtest.quality.status, 'ok');
  const cmp = await svc.compare({ source: 'backtest', run: run.id, period: 'all' });
  assert.deepEqual(cmp.rows.map((x) => x.id), BACKTEST_STRATEGIES.map((s) => s.id));
  assert.deepEqual(store.getSettings(), before, 'per-run settings never touch the live scanner settings');
  await assert.rejects(svc.runBacktest({ source: 'backtest', from: '2026-12-01', to: '2026-12-31' }), /1|يوم|اليوم|تاريخ/);
  svc.deleteRun(run.id);
  assert.ok(!fs.existsSync(path.join(dir, 'backtests', `${run.id}.json`)));
});

test('history: a symbol Alpaca rejects is dropped and the request repeated; the other symbols keep their bars', async () => {
  const asked = [];
  const alpaca = {
    get: async (_base, _path, q) => {
      const syms = q.symbols.split(',');
      asked.push(syms);
      if (syms.includes('G7TZER014')) {
        const e = new Error('Alpaca 400 on /v2/stocks/bars: invalid symbol: G7TZER014');
        e.status = 400;
        throw e;
      }
      return { bars: Object.fromEntries(syms.map((s) => [s, [{ t: '2026-11-10T12:00:00Z', o: 1, h: 2, l: 0.5, c: 1.5, v: 100, vw: 1.2 }]])) };
    },
  };
  const h = new HistData({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'bt-hist-')), alpaca, alpacaGapMs: 0 });
  const out = await h.barsFor(['AAA', 'G7TZER014', 'BBB'], Date.parse('2026-11-10T09:00:00Z'), Date.parse('2026-11-10T21:00:00Z'), '1Min');
  assert.deepEqual([...out.keys()], ['AAA', 'BBB']);
  assert.deepEqual(out.get('AAA'), [[Date.parse('2026-11-10T12:00:00Z'), 1, 2, 0.5, 1.5, 100, 1.2]]);
  assert.deepEqual(asked, [['AAA', 'G7TZER014', 'BBB'], ['AAA', 'BBB']]);
  // Any other error still stops the run.
  const boom = new HistData({ dir: os.tmpdir(), alpaca: { get: async () => Promise.reject(new Error('Alpaca 403 on /v2/stocks/bars: forbidden')) }, alpacaGapMs: 0 });
  await assert.rejects(boom.barsFor(['AAA'], 0, 1, '1Min'), /403/);
});

test('re-entry cap: one filled entry per symbol per day by default; a higher cap re-enters on the next breakout', async () => {
  const quotes = { ...QUOTE, [at('07:14')]: { bid: 2.6, ask: 2.61 } };
  const one = await run({ [D]: { MOMO: momo(D, 'whipsaw') } }, { quotes });
  assert.deepEqual(one.by(BL).map((t) => [t.qty, t.entry, t.exit, t.pnl]), [[200, 2.47, 2.25, -44]]);
  assert.deepEqual(one.by(LV).map((t) => [t.qty, t.entry, t.exit, t.pnl]), [[294, 2.47, 2.33, -41.16]]);
  assert.ok(!one.io.asked.quotes.includes(at('07:14')), 'a symbol at its cap is not even priced again');

  const two = await run({ [D]: { MOMO: momo(D, 'whipsaw') } }, { quotes, costs: { ...ZERO, maxEntries: 2 } });
  // 2nd entry: signal at 07:14 (bars to 07:13), ask 2.61, filled at the 07:14 open 2.60, held to the 16:00 close at 2.60.
  assert.deepEqual(two.by(BL).map((t) => [t.qty, t.entry, t.exit, t.pnl, t.openedAt === at('07:14')]), [
    [200, 2.47, 2.25, -44, false],
    [156, 2.6, 2.6, 0, true], // 50 / (2.61 − 2.29 bar low) = 156
  ]);
  assert.deepEqual(two.by(LV).map((t) => [t.qty, t.entry, t.exit, t.pnl]), [
    [294, 2.47, 2.33, -41.16],
    // floor(50 / (2.61 − 2.53)) is 624, not 625: in floating point 2.61 − 2.53 = 0.08000000000000007. The live
    // scanner's sizePosition computes the very same 624, and the replay must match it.
    [624, 2.6, 2.6, 0],
  ]);
});

test('plans: a sub-penny bar low becomes a stop on the tick below; targets round up to the tick', () => {
  const p = buildPlan('barLow', { entry: 24.57, lastBar: { l: 24.4356 }, priorPmHigh: 24.5 }, 2);
  assert.deepEqual(p, { entry: 24.57, stop: 24.43, target: 24.85 }); // 24.57 + 2 × 0.14 = 24.85
  assert.deepEqual(buildPlan('level', { entry: 24.57, lastBar: { l: 24.4356 }, priorPmHigh: 24.5 }, 2), { entry: 24.57, stop: 24.37, target: 24.97 }); // 24.5 × 0.995 = 24.3775 → 24.37
});
