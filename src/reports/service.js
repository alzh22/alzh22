// Results & Reports service: picks the trades (sample or the broker account), applies the page's filters and
// keeps the saved test runs ("الاختبارات التاريخية") in data/backtests.json.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HttpError, Store } from '../store.js';
import { etToMs } from '../time.js';
import { AlpacaDataProvider } from '../providers/alpaca.js';
import { PolygonProvider } from '../providers/polygon.js';
import { BACKTEST_STRATEGIES, DEFAULT_COSTS, FIRST_DAY, MAX_DAYS, describeRun, lastCompleteDay, normCosts, runHistorical } from './backtest.js';
import { HistData } from './histdata.js';
import { tradingDays } from './calendar.js';
import { buildReport, periodRange, pairOrders, thin, PERIODS } from './engine.js';
import { sampleTrades, SAMPLE, STRATEGIES, TIMEFRAMES } from './sample.js';

export const SOURCES = ['sample', 'account', 'backtest'];
export const ACCOUNT_STRATEGIES = [
  { id: 'all', name: 'كل الصفقات' },
  { id: 'scanner', name: 'أوامر الماسح' },
  { id: 'manual', name: 'صفقات يدوية' },
];
const SYMBOL_RE = /^[A-Z][A-Z0-9.]{0,9}$/;
const ACCOUNT_TTL = 60_000;
const ACCOUNT_LOOKBACK = 400 * 86_400_000;
const RUN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Strategy and risk settings a backtest run may override (validated like the settings dialog, never saved).
const RUN_SETTINGS = ['market', 'minPmVol', 'minRvol', 'minChangePct', 'minPrice', 'maxPrice', 'maxSpreadPct', 'minRR', 'maxSymbols', 'riskPerTrade', 'maxPositionValue'];
const strategyList = (source) => (source === 'sample' ? STRATEGIES : source === 'backtest' ? BACKTEST_STRATEGIES : ACCOUNT_STRATEGIES);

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
  constructor({ broker, dataDir, now = () => Date.now(), log = console.log, store = null, config = null, getProvider = null, histFactory = null }) {
    this.broker = broker;
    this.now = now;
    this.log = log;
    Object.assign(this, { store, config, getProvider, histFactory, dataDir });
    this.detailDir = path.join(dataDir, 'backtests');
    this.details = new Map();
    this.job = null;
    this.jobPromise = null;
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
      backtestStrategies: BACKTEST_STRATEGIES.map(({ id, name }) => ({ id, name })),
      backtest: this.backtestMeta(),
      timeframes: TIMEFRAMES.map(({ id, label }) => ({ id, label })),
      sample: { from: SAMPLE.start, to: SAMPLE.end, capital: SAMPLE.capital },
      broker: { name: this.broker.name, live: !!this.broker.live, canReadFills: typeof this.broker.getFilledOrders === 'function' },
    };
  }

  /** Validate and normalize the page's filters. */
  params(q = {}) {
    const source = SOURCES.includes(q.source) ? q.source : 'sample';
    const period = PERIODS.includes(q.period) ? q.period : '3m';
    const tf = source === 'backtest' ? '1m' : TIMEFRAMES.some((t) => t.id === q.tf) ? q.tf : '5m';
    const list = strategyList(source);
    const strategy = list.some((s) => s.id === q.strategy) ? q.strategy : list[0].id;
    const sym = String(q.symbol || 'ALL').trim().toUpperCase();
    const symbol = sym === 'ALL' || !SYMBOL_RE.test(sym) ? 'ALL' : sym;
    let capital = null;
    if (q.capital != null && q.capital !== '') {
      capital = Number(q.capital);
      if (!Number.isFinite(capital) || capital < 100 || capital > 1e9) throw new HttpError(400, 'رأس المال يجب أن يكون بين 100 و1,000,000,000 دولار');
    }
    const out = { source, period, tf, strategy, symbol, capital };
    if (source === 'backtest') out.run = RUN_RE.test(String(q.run || '')) ? q.run : null;
    return out;
  }

  async trades(p) {
    if (p.source === 'sample') return sampleTrades(p.strategy, p.tf);
    if (p.source === 'backtest') return (this.runDetail(p.run)?.trades || []).filter((t) => t.strategy === p.strategy);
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
    const d = p.source === 'backtest' ? this.runDetail(p.run) : null;
    if (d) {
      const r = periodRange(p.period, d.range.toMs);
      return { from: Math.max(r.from, d.range.fromMs), to: Math.min(r.to, d.range.toMs) };
    }
    return periodRange(p.period, p.source === 'sample' ? SAMPLE.anchor : this.now());
  }

  async report(q) {
    const p = this.params(q);
    if (p.source === 'backtest' && !p.run) p.run = this.latestBacktestId();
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
      } else if (p.source === 'backtest') {
        capital = this.runDetail(p.run)?.capital ?? SAMPLE.capital;
        capitalBasis = 'run';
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
      backtest: p.source === 'backtest' ? this.backtestInfo(p.run, subset) : undefined,
      ...r,
      series: thin(r.series, 900),
    };
  }

  /** Every strategy over the same window, symbol and capital. */
  async compare(q) {
    const p = this.params(q);
    const list = strategyList(p.source);
    if (p.source === 'backtest' && !p.run) p.run = this.latestBacktestId();
    let capital = p.capital;
    if (capital == null && p.source === 'account') capital = (await this.report({ ...p, strategy: 'all' })).summary.capital;
    if (capital == null && p.source === 'backtest') capital = this.runDetail(p.run)?.capital ?? null;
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
    const s = [...STRATEGIES, ...ACCOUNT_STRATEGIES, ...BACKTEST_STRATEGIES].find((x) => x.id === p.strategy)?.name || p.strategy;
    const tf = TIMEFRAMES.find((t) => t.id === p.tf)?.label;
    if (p.source === 'backtest') return `${s} · اختبار تاريخي`;
    return p.source === 'sample' ? `${s} · ${tf}` : `${s} · حساب ${this.broker.name}`;
  }

  async runBacktest(body = {}) {
    if (body.source === 'backtest') return this.startBacktest(body);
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
    if (RUN_RE.test(id)) {
      fs.rmSync(path.join(this.detailDir, `${id}.json`), { force: true });
      this.details.delete(id);
    }
    return { ok: true };
  }

  // ---------- historical backtest: a simulation on real market data (read-only — never places an order)
  backtestMeta() {
    const cfg = this.config || {};
    const keys = !!(cfg.alpacaKey && cfg.alpacaSecret);
    const s = this.store?.getSettings();
    return {
      available: keys || !!this.histFactory,
      reason: keys || this.histFactory ? '' : 'أضف مفاتيح Alpaca (الخطة المجانية تكفي) من صفحة الإعداد — البيانات التاريخية تأتي منها.',
      massive: !!cfg.polygonKey,
      firstDay: FIRST_DAY,
      lastDay: lastCompleteDay(this.now()),
      maxDays: MAX_DAYS,
      costs: DEFAULT_COSTS,
      settings: s ? Object.fromEntries(RUN_SETTINGS.map((k) => [k, s[k]])) : null,
      job: this.jobStatus(),
    };
  }

  /** The live settings plus this run's overrides, validated exactly like the settings dialog — never saved. */
  runSettings(over = {}) {
    const tmp = Object.create(Store.prototype);
    tmp.state = { settings: { ...(this.store?.state?.settings || {}) } };
    tmp.save = () => {};
    const patch = {};
    for (const k of RUN_SETTINGS) if (over?.[k] != null && over[k] !== '') patch[k] = over[k];
    const s = tmp.updateSettings(patch);
    if (s.minPrice > s.maxPrice) throw new HttpError(400, 'أدنى سعر أكبر من أعلى سعر');
    return s;
  }

  backtestRange(body) {
    const last = lastCompleteDay(this.now());
    const to = DATE_RE.test(body.to || '') ? (body.to > last ? last : body.to) : last;
    const from = DATE_RE.test(body.from || '') ? body.from : new Date(Date.parse(to) - 30 * 86_400_000).toISOString().slice(0, 10);
    if (from < FIRST_DAY) throw new HttpError(400, `أقدم تاريخ متاح للاختبار ${FIRST_DAY}`);
    if (from > to) throw new HttpError(400, `تاريخ البداية بعد النهاية — آخر يوم تداول مكتمل هو ${last}`);
    const days = tradingDays(from, to).length;
    if (!days) throw new HttpError(400, 'لا توجد أيام تداول في هذه الفترة');
    if (days > MAX_DAYS) throw new HttpError(400, `الفترة طويلة: الحد ${MAX_DAYS} يوم تداول (نحو 6 أشهر) في الاختبار الواحد`);
    return { from, to, days };
  }

  async startBacktest(body = {}) {
    if (this.job?.status === 'running') throw new HttpError(409, 'يوجد اختبار تاريخي قيد التشغيل — انتظر انتهاءه أو أوقفه');
    const m = this.backtestMeta();
    if (!m.available) throw new HttpError(409, m.reason);
    const { from, to, days } = this.backtestRange(body);
    const settings = this.runSettings(body.settings);
    let costs;
    try {
      costs = normCosts(body.costs);
    } catch (e) {
      throw new HttpError(400, `قيمة تكلفة غير صالحة (${e.message})`);
    }
    const capital = body.capital == null || body.capital === '' ? SAMPLE.capital : Number(body.capital);
    if (!Number.isFinite(capital) || capital < 100 || capital > 1e9) throw new HttpError(400, 'رأس المال يجب أن يكون بين 100 و1,000,000,000 دولار');
    const strategy = BACKTEST_STRATEGIES.some((s) => s.id === body.strategy) ? body.strategy : BACKTEST_STRATEGIES[0].id;
    const name = String(body.name || '').trim().slice(0, 60) || `اختبار تاريخي ${from} → ${to}`;
    const job = { id: crypto.randomUUID(), status: 'running', stage: 'start', day: null, done: 0, total: days, calls: 0, startedAt: this.now(), name, from, to, error: null, run: null, cancel: false };
    this.job = job;
    this.jobPromise = this.executeBacktest(job, { from, to, settings, costs, capital, strategy, name });
    return { job: this.jobStatus() };
  }

  async executeBacktest(job, a) {
    let io = null;
    const count = () => (io?.calls ? io.calls.alpaca + io.calls.polygon : 0);
    try {
      io = this.histFactory ? this.histFactory() : this.makeHist();
      job.counter = count;
      if (io.prepare) {
        job.stage = 'prepare';
        await io.prepare(a.to);
      }
      const res = await runHistorical({
        io,
        from: a.from,
        to: a.to,
        settings: a.settings,
        costs: a.costs,
        capital: a.capital,
        rules: { halal: (s) => this.store?.getHalal(s) ?? 'pending', saved: (d, s) => this.store?.symbolDay(d, s)?.catalyst },
        onProgress: (p) => Object.assign(job, p, { calls: count() }),
        isCancelled: () => job.cancel,
      });
      const [fy, fm, fd] = a.from.split('-').map(Number);
      const [ty, tm, td] = a.to.split('-').map(Number);
      this.writeDetail({
        id: job.id,
        range: { from: a.from, to: a.to, fromMs: etToMs(fy, fm, fd, 0, 0), toMs: etToMs(ty, tm, td, 23, 59) + 59_999 },
        capital: a.capital,
        settings: a.settings,
        costs: res.costs,
        quality: res.quality,
        stats: res.stats,
        diag: res.diag,
        assumptions: describeRun({ settings: a.settings, costs: res.costs, quality: res.quality, notes: [...(io.notes || [])] }),
        calls: io.calls || null,
        trades: res.trades,
      });
      const params = { source: 'backtest', period: 'all', tf: '1m', strategy: a.strategy, symbol: 'ALL', capital: null, run: job.id };
      const r = await this.report(params);
      const run = {
        id: job.id,
        name: a.name,
        createdAt: this.now(),
        params: { ...params, capital: r.summary.capital },
        summary: pick(r.summary, SUMMARY_KEYS),
        backtest: { from: a.from, to: a.to, trades: res.trades.length, shariaBlocked: res.diag.shariaBlocked.length, quality: res.quality.status },
      };
      this.runs.unshift(run);
      this.runs = this.runs.slice(0, 200);
      this.save();
      Object.assign(job, { status: 'done', stage: 'done', calls: count(), run });
    } catch (e) {
      Object.assign(job, e.cancelled ? { status: 'cancelled' } : { status: 'error', error: e.message });
      if (!e.cancelled) this.log(`[BACKTEST] ${e.stack || e.message}`);
    } finally {
      Object.assign(job, { calls: count(), counter: null, endedAt: this.now() });
      try {
        io?.flush?.();
      } catch (e) {
        this.log(`[BACKTEST] cache: ${e.message}`);
      }
    }
  }

  jobStatus() {
    const j = this.job;
    if (!j) return null;
    const { cancel, counter, endedAt, ...rest } = j;
    return { ...rest, calls: counter ? counter() : rest.calls, cancelling: !!cancel && j.status === 'running', elapsedMs: (endedAt || this.now()) - j.startedAt };
  }

  cancelJob() {
    if (this.job?.status === 'running') this.job.cancel = true;
    return this.jobStatus();
  }

  latestBacktestId() {
    return this.runs.find((r) => r.params?.source === 'backtest')?.id || null;
  }

  runDetail(id) {
    if (!id || !RUN_RE.test(id)) return null;
    if (!this.details.has(id)) {
      let d = null;
      try {
        d = JSON.parse(fs.readFileSync(path.join(this.detailDir, `${id}.json`), 'utf8'));
      } catch {
        d = null;
      }
      if (this.details.size >= 4) this.details.clear();
      this.details.set(id, d);
    }
    return this.details.get(id);
  }

  writeDetail(d) {
    fs.mkdirSync(this.detailDir, { recursive: true });
    const file = path.join(this.detailDir, `${d.id}.json`);
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(d));
    fs.renameSync(`${file}.tmp`, file);
    this.details.set(d.id, d);
  }

  /** Shown with every backtest result: assumptions, data quality, diagnostics and the costs paid. */
  backtestInfo(id, subset) {
    const d = this.runDetail(id);
    if (!d) return { id: null };
    const costTotals = { commission: 0, spread: 0, slippage: 0 };
    for (const t of subset) for (const k of Object.keys(costTotals)) costTotals[k] += t.costs?.[k] || 0;
    for (const k of Object.keys(costTotals)) costTotals[k] = Math.round(costTotals[k] * 100) / 100;
    const { trades, calls, ...rest } = d;
    return { ...rest, name: this.runs.find((r) => r.id === id)?.name || '', costTotals };
  }

  /** Historical data through the user's Alpaca keys (sharing the live provider's rate limit when it is Alpaca). */
  makeHist() {
    const cfg = this.config;
    const live = this.getProvider?.();
    const shared = live?.name === 'alpaca' && typeof live.get === 'function';
    const alpaca = shared ? live : (this.alpacaHist ||= new AlpacaDataProvider({ key: cfg.alpacaKey, secret: cfg.alpacaSecret, feed: 'sip', live: false, store: this.store }));
    const polygon = cfg.polygonKey ? new PolygonProvider({ apiKey: cfg.polygonKey, store: this.store }) : null;
    return new HistData({ dir: path.join(this.dataDir, 'backtest-cache'), alpaca, polygon, store: this.store, alpacaGapMs: shared ? 500 : 350, log: this.log });
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ runs: this.runs }, null, 2));
    fs.renameSync(tmp, this.file);
  }
}
