// Results & Reports service: picks the trades (sample or the broker account), applies the page's filters and
// keeps the saved test runs ("الاختبارات التاريخية") in data/backtests.json.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HttpError } from '../store.js';
import { buildReport, periodRange, pairOrders, thin, PERIODS } from './engine.js';
import { sampleTrades, SAMPLE, STRATEGIES, TIMEFRAMES } from './sample.js';

export const SOURCES = ['sample', 'account'];
export const ACCOUNT_STRATEGIES = [
  { id: 'all', name: 'كل الصفقات' },
  { id: 'scanner', name: 'أوامر الماسح' },
  { id: 'manual', name: 'صفقات يدوية' },
];
const SYMBOL_RE = /^[A-Z][A-Z0-9.]{0,9}$/;
const ACCOUNT_TTL = 60_000;
const ACCOUNT_LOOKBACK = 400 * 86_400_000;

// Built-in sample runs shown in the backtests tab (computed from the sample, never saved).
const SAMPLE_RUNS = [
  { strategy: 'momentum-v2', tf: '5m', period: '3m', at: '2026-11-30T22:10:00Z' },
  { strategy: 'momentum-v2', tf: '1m', period: '3m', at: '2026-11-30T21:35:00Z' },
  { strategy: 'momentum-v1', tf: '5m', period: '3m', at: '2026-11-27T20:05:00Z' },
  { strategy: 'gap-and-go', tf: '5m', period: '6m', at: '2026-11-24T23:20:00Z' },
  { strategy: 'vwap-reclaim', tf: '15m', period: '3m', at: '2026-11-20T19:45:00Z' },
  { strategy: 'bull-flag', tf: '5m', period: '12m', at: '2026-11-13T22:30:00Z' },
];

const SUMMARY_KEYS = ['trades', 'wins', 'losses', 'winRate', 'netProfit', 'totalReturn', 'maxDrawdown', 'sharpe', 'rr', 'profitFactor', 'capital'];
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));

export class ReportService {
  constructor({ broker, dataDir, now = () => Date.now(), log = console.log }) {
    this.broker = broker;
    this.now = now;
    this.log = log;
    this.file = path.join(dataDir, 'backtests.json');
    this.account = null;
    this.accountPending = null;
    this.sampleRuns = null;
    try {
      this.runs = JSON.parse(fs.readFileSync(this.file, 'utf8')).runs || [];
    } catch {
      this.runs = [];
    }
  }

  meta() {
    return {
      sources: SOURCES,
      periods: PERIODS,
      strategies: STRATEGIES.map(({ id, name }) => ({ id, name })),
      accountStrategies: ACCOUNT_STRATEGIES,
      timeframes: TIMEFRAMES.map(({ id, label }) => ({ id, label })),
      sample: { from: SAMPLE.start, to: SAMPLE.end, capital: SAMPLE.capital },
      broker: { name: this.broker.name, live: !!this.broker.live, canReadFills: typeof this.broker.getFilledOrders === 'function' },
    };
  }

  /** Validate and normalize the page's filters. */
  params(q = {}) {
    const source = SOURCES.includes(q.source) ? q.source : 'sample';
    const period = PERIODS.includes(q.period) ? q.period : '3m';
    const tf = TIMEFRAMES.some((t) => t.id === q.tf) ? q.tf : '5m';
    const list = source === 'sample' ? STRATEGIES : ACCOUNT_STRATEGIES;
    const strategy = list.some((s) => s.id === q.strategy) ? q.strategy : list[0].id;
    const sym = String(q.symbol || 'ALL').trim().toUpperCase();
    const symbol = sym === 'ALL' || !SYMBOL_RE.test(sym) ? 'ALL' : sym;
    let capital = null;
    if (q.capital != null && q.capital !== '') {
      capital = Number(q.capital);
      if (!Number.isFinite(capital) || capital < 100 || capital > 1e9) throw new HttpError(400, 'رأس المال يجب أن يكون بين 100 و1,000,000,000 دولار');
    }
    return { source, period, tf, strategy, symbol, capital };
  }

  async trades(p) {
    if (p.source === 'sample') return sampleTrades(p.strategy, p.tf);
    const all = await this.accountTrades();
    return p.strategy === 'all' ? all : all.filter((t) => t.strategy === p.strategy);
  }

  /** Closed round trips from the broker's filled orders (cached for a minute). */
  async accountTrades() {
    if (this.account && this.now() - this.account.at < ACCOUNT_TTL) return this.account.trades;
    if (typeof this.broker.getFilledOrders !== 'function') return [];
    this.accountPending ||= this.broker
      .getFilledOrders({ after: this.now() - ACCOUNT_LOOKBACK })
      .then((orders) => {
        const trades = pairOrders(orders);
        this.account = { at: this.now(), trades };
        return trades;
      })
      .catch((e) => {
        throw new HttpError(502, `تعذّر جلب صفقات الحساب من ${this.broker.name}: ${e.message}`);
      })
      .finally(() => {
        this.accountPending = null;
      });
    return this.accountPending;
  }

  /** Starting capital for account reports: equity now minus the window's realized P&L. */
  async accountCapital(windowNet) {
    try {
      const a = await this.broker.account();
      if (a?.equity > 0) return { capital: Math.round((a.equity - windowNet) * 100) / 100, basis: 'equity' };
    } catch (e) {
      this.log(`[REPORTS] account equity unavailable: ${e.message}`);
    }
    return { capital: SAMPLE.capital, basis: 'default' };
  }

  window(p) {
    return periodRange(p.period, p.source === 'sample' ? SAMPLE.anchor : this.now());
  }

  async report(q) {
    const p = this.params(q);
    const all = await this.trades(p);
    const { from, to } = this.window(p);
    const inWindow = all.filter((t) => t.closedAt >= from && t.closedAt <= to);
    const counts = new Map();
    for (const t of inWindow) counts.set(t.symbol, (counts.get(t.symbol) || 0) + 1);
    const symbols = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([s]) => s);
    const subset = p.symbol === 'ALL' ? inWindow : inWindow.filter((t) => t.symbol === p.symbol);
    let capital = p.capital;
    let capitalBasis = 'input';
    if (capital == null) {
      if (p.source === 'sample') {
        capital = SAMPLE.capital;
        capitalBasis = 'sample';
      } else {
        const net = subset.reduce((a, t) => a + t.pnl, 0);
        ({ capital, basis: capitalBasis } = await this.accountCapital(net));
      }
    }
    const r = buildReport(subset, { capital, from, to, now: this.now() });
    return {
      params: p,
      capitalBasis,
      range: { from: Number.isFinite(from) ? from : null, to },
      symbols,
      broker: { name: this.broker.name, live: !!this.broker.live },
      ...r,
      series: thin(r.series, 900),
    };
  }

  /** Every strategy over the same window, symbol and capital. */
  async compare(q) {
    const p = this.params(q);
    const list = p.source === 'sample' ? STRATEGIES : ACCOUNT_STRATEGIES;
    let capital = p.capital;
    if (capital == null && p.source === 'account') capital = (await this.report({ ...p, strategy: 'all' })).summary.capital;
    const rows = [];
    for (const s of list) {
      const r = await this.report({ ...p, strategy: s.id, capital: capital ?? undefined });
      rows.push({ id: s.id, name: s.name, summary: r.summary, series: thin(r.series, 300) });
    }
    return { params: { ...p, capital }, rows };
  }

  // ---------- saved runs ----------
  async listRuns() {
    if (!this.sampleRuns) {
      this.sampleRuns = [];
      for (const s of SAMPLE_RUNS) {
        const params = this.params({ source: 'sample', ...s });
        const r = await this.report(params);
        this.sampleRuns.push({
          id: `sample:${s.strategy}:${s.tf}:${s.period}`,
          sample: true,
          name: this.autoName(params),
          createdAt: Date.parse(s.at),
          params,
          summary: pick(r.summary, SUMMARY_KEYS),
        });
      }
    }
    return [...this.runs, ...this.sampleRuns].sort((a, b) => b.createdAt - a.createdAt);
  }

  autoName(p) {
    const s = [...STRATEGIES, ...ACCOUNT_STRATEGIES].find((x) => x.id === p.strategy)?.name || p.strategy;
    const tf = TIMEFRAMES.find((t) => t.id === p.tf)?.label;
    return p.source === 'sample' ? `${s} · ${tf}` : `${s} · حساب ${this.broker.name}`;
  }

  async runBacktest(body = {}) {
    const p = this.params(body);
    const r = await this.report(p);
    const name = String(body.name || '').trim().slice(0, 60) || this.autoName(p);
    const run = {
      id: crypto.randomUUID(),
      name,
      createdAt: this.now(),
      params: { ...p, capital: r.summary.capital },
      summary: pick(r.summary, SUMMARY_KEYS),
    };
    this.runs.unshift(run);
    this.runs = this.runs.slice(0, 200);
    this.save();
    return run;
  }

  deleteRun(id) {
    if (id.startsWith('sample:')) throw new HttpError(400, 'لا يمكن حذف اختبارات العيّنة');
    const before = this.runs.length;
    this.runs = this.runs.filter((r) => r.id !== id);
    if (this.runs.length === before) throw new HttpError(404, 'الاختبار غير موجود');
    this.save();
    return { ok: true };
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ runs: this.runs }, null, 2));
    fs.renameSync(tmp, this.file);
  }
}
