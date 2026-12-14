// Historical backtest («اختبار تاريخي») for the Results & Reports page — a SIMULATION on real 1-minute bars.
// It replays the scanner's own entry logic minute by minute — computeMetrics → passesUniverse → the top
// `maxSymbols` gainers → evaluateGate (the same 7 checks, unchanged) → rankCompare — and simulates fills and exits.
// It never places, changes or cancels an order.
//
// No look-ahead: at minute T only bars that closed by T are used (bar start + 60 s ≤ T). An order sent at T can
// fill only on bars that start at or after T — never at the signal bar's close. News counts only when published
// before T, and the quote is the last NBBO before T.
//
// Checks that market data cannot replay (rules confirmed by the user):
//  - Sharia: the saved list only — 'halal' passes; unreviewed stays PENDING (never trades) and is listed for review.
//  - Catalyst: at least one news item between the previous session's close (16:00 ET) and the signal; a decision
//    saved for that day is used instead when it was made before the signal.
//  - Reward/risk: the plan is built automatically — entry = NBBO ask at the signal, stop by strategy (breakout-bar
//    low, or the broken prior premarket high − 0.5%), target = entry + minRR × risk rounded up to the tick.
//
// Output trades have the report engine's shape ({id, symbol, side, qty, entry, exit, openedAt, closedAt, day, hour,
// pnl, pct, strategy}) plus extras the engine ignores (exitReason, signalAt, plan, spreadPct, costs).
import { computeMetrics, cumulativeVolume } from '../metrics.js';
import { DROP_TYPES, evaluateGate, passesUniverse, rankCompare, rewardRisk } from '../gate.js';
import { lockOnData } from '../quality.js';
import { etDateStr, etParts, etToMs, sessionTimes } from '../time.js';
import { addDays, isTradingDay, tradingDays } from './calendar.js';

const MIN = 60_000;
export const LEVEL_BUFFER = 0.005; // the "level" stop sits 0.5% under the broken prior premarket high
export const MAX_DAYS = 130; // about six months of sessions per run
export const FIRST_DAY = '2025-01-02'; // the trading calendar (holidays) covers 2025 onwards
export const BACKTEST_STRATEGIES = [
  { id: 'gate7-barlow', name: 'بوابة الدخول · وقف تحت شمعة الاختراق', stop: 'barLow' },
  { id: 'gate7-level', name: 'بوابة الدخول · وقف تحت مستوى الاختراق', stop: 'level' },
];
export const DEFAULT_COSTS = Object.freeze({
  commissionPerShare: 0, // $ per share per side (Alpaca: commission-free stock trades)
  minCommission: 0, // $ minimum per order
  slippagePct: 0.1, // % on market-type fills: entry at the open, stop and close-out exits
  spreadPct: null, // null = the real NBBO spread measured at the signal; a number = fixed spread % for costs
  entryMinutes: 5, // the limit entry works this many minutes, then is cancelled
  // Filled entries per symbol per day for each strategy. The live scanner keeps a symbol qualified for as long as it
  // holds above its breakout, so without a cap the replay would buy it again the minute after every exit — a person
  // confirming each order takes the first breakout.
  maxEntries: 1,
});
const COST_LIMITS = { commissionPerShare: [0, 1], minCommission: [0, 100], slippagePct: [0, 5], spreadPct: [0, 10], entryMinutes: [1, 60], maxEntries: [1, 50] };
// NYSE early closes (13:00 ET); the trading calendar lists full-day closures only.
const EARLY_CLOSE = new Set(['2025-07-03', '2025-11-28', '2025-12-24', '2026-11-27', '2026-12-24', '2027-11-26']);

export function normCosts(c = {}) {
  const out = { ...DEFAULT_COSTS };
  for (const [k, [lo, hi]] of Object.entries(COST_LIMITS)) {
    const v = c?.[k];
    if (v === '' || v == null) continue;
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error(`Invalid ${k}`);
    out[k] = Math.min(hi, Math.max(lo, n));
  }
  out.entryMinutes = Math.round(out.entryMinutes);
  out.maxEntries = Math.round(out.maxEntries);
  return out;
}

const tickOf = (p) => (p >= 1 ? 0.01 : 0.0001);
const onTick = (p, f) => {
  const t = tickOf(p);
  return Number((f(p / t) * t).toFixed(t === 0.01 ? 2 : 4));
};
export const ceilTick = (p) => onTick(p, (x) => Math.ceil(x - 1e-7));
export const floorTick = (p) => onTick(p, (x) => Math.floor(x + 1e-7));
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const c2 = (v) => Math.round(v * 100) / 100;

/** Same formula as sizePosition() in server.js (the live buy ticket). */
export function sizePosition(plan, s) {
  const risk = plan.entry - plan.stop;
  const byRisk = Math.floor(s.riskPerTrade / risk);
  const byValue = Math.floor(s.maxPositionValue / plan.entry);
  return Math.max(0, Math.min(byRisk, byValue));
}

/** Automatic plan for check 7. Returns null when no valid stop exists (the R/R check then stays unmet). */
export function buildPlan(stopRule, { entry, lastBar, priorPmHigh }, minRR) {
  if (!(entry > 0)) return null;
  // Stops sit on a valid price tick: a 1-minute low can be a sub-penny print (24.4356 → 24.43).
  const stop = stopRule === 'level' ? (priorPmHigh > 0 ? floorTick(priorPmHigh * (1 - LEVEL_BUFFER)) : null) : lastBar?.l > 0 ? floorTick(lastBar.l) : null;
  if (!(stop > 0 && stop < entry)) return null;
  let target = ceilTick(entry + minRR * (entry - stop));
  if (rewardRisk({ entry, stop, target }) < minRR) target = ceilTick(target + tickOf(target)); // float safety
  return { entry, stop, target };
}

const commissionFor = (qty, c) => (c.commissionPerShare > 0 || c.minCommission > 0 ? Math.max(c.minCommission, qty * c.commissionPerShare) : 0);

export function prevTradingDay(day) {
  let d = addDays(day, -1);
  while (!isTradingDay(d)) d = addDays(d, -1);
  return d;
}

/** Last complete session before today's ET date (the free data plan has no SIP for the last 15 minutes). */
export function lastCompleteDay(now = Date.now()) {
  return prevTradingDay(etDateStr(now));
}

export function sessionClose(day) {
  const [y, m, d] = day.split('-').map(Number);
  return EARLY_CLOSE.has(day) ? etToMs(y, m, d, 13, 0) : sessionTimes(day).close;
}

function newBook(capital) {
  return { equity: capital, trades: [], orders: new Map(), positions: new Map(), entries: new Map(), stats: { signals: 0, orders: 0, filled: 0, expired: 0, sizeZero: 0, buyingPower: 0 } };
}

/** RVOL inputs exactly as the providers build them: cumulative premarket volume of prior sessions to the same clock time. */
function histVolumes(hist, T, pmStart, open) {
  const elapsed = Math.min(T, open) - pmStart;
  return hist.filter((h) => h.bars?.length).map((h) => cumulativeVolume(h.bars, sessionTimes(h.date).pmStart, elapsed));
}

function record(book, strategy, p, ex, c, date) {
  const slip = c.slippagePct / 100;
  const commission = commissionFor(p.qty, c) * 2;
  const spread = p.cost.spread + (ex.taker ? p.qty * ex.ref * p.h : 0);
  const slippage = p.cost.slippage + (ex.taker ? p.qty * ex.ref * (1 - p.h) * slip : 0);
  const pnl = c2((ex.price - p.entry) * p.qty - commission);
  book.equity = c2(book.equity + pnl);
  book.trades.push({
    id: `${strategy.id}:${p.symbol}:${p.openedAt}`,
    symbol: p.symbol,
    side: 'long',
    qty: p.qty,
    entry: r4(p.entry),
    exit: r4(ex.price),
    openedAt: p.openedAt,
    closedAt: ex.at,
    day: date,
    hour: etParts(p.openedAt).h,
    pnl,
    pct: (pnl / (p.entry * p.qty)) * 100,
    strategy: strategy.id,
    exitReason: ex.reason,
    signalAt: p.placedAt,
    plan: { entry: p.limit, stop: p.stop, target: p.target },
    spreadPct: p.spreadPct,
    costs: { commission: c2(commission), spread: c2(spread), slippage: c2(slippage) },
  });
}

/** Fills and exits on the bar that just closed ([T − 60 s, T)), then the close-out at the session end. */
function settle(book, strategy, T, close, bySym, c, date) {
  const slip = c.slippagePct / 100;
  const justClosed = (x) => {
    const b = x.bars[x.i - 1];
    return b && b.t === T - MIN ? b : null;
  };
  for (const [sym, o] of book.orders) {
    const b = justClosed(bySym.get(sym));
    let fill = null;
    if (b && b.t >= o.placedAt) {
      const askOpen = b.o * (1 + o.h); // the ask at a trade price p is about p × (1 + half spread)
      if (askOpen <= o.limit) fill = { price: Math.min(o.limit, askOpen * (1 + slip)), at: b.t, ref: b.o, taker: true };
      else if (b.l < o.limit) fill = { price: o.limit, at: b.t + MIN / 2, ref: o.limit, taker: false }; // resting bid traded through
    }
    if (fill) {
      book.orders.delete(sym);
      book.stats.filled++;
      book.entries.set(sym, (book.entries.get(sym) || 0) + 1);
      book.positions.set(sym, {
        ...o,
        entry: fill.price,
        openedAt: fill.at,
        fillBar: b.t,
        cost: {
          spread: fill.taker ? o.qty * fill.ref * o.h : 0,
          slippage: fill.taker ? o.qty * (fill.price - fill.ref * (1 + o.h)) : 0,
        },
      });
    } else if (T >= o.expiresAt || T >= close) {
      book.orders.delete(sym);
      book.stats.expired++;
    }
  }
  for (const [sym, p] of book.positions) {
    const x = bySym.get(sym);
    const b = justClosed(x);
    let ex = null;
    if (b && b.t >= p.fillBar) {
      if (b.l <= p.stop) {
        // Stop first when both are touched in one minute (conservative). Sell at the bid, plus slippage.
        const ref = Math.min(b.o, p.stop);
        ex = { reason: 'stop', ref, price: ref * (1 - p.h) * (1 - slip), at: b.o <= p.stop ? b.t : b.t + MIN / 2, taker: true };
      } else if (b.t > p.fillBar && b.h > p.target) {
        // Resting limit sell: needs a trade above the target (a touch is not enough); fills at the target.
        ex = { reason: 'target', ref: p.target, price: p.target, at: b.o > p.target ? b.t : b.t + MIN / 2, taker: false };
      }
    }
    if (!ex && T >= close) {
      const last = x.bars[x.i - 1];
      ex = { reason: 'close', ref: last.c, price: last.c * (1 - p.h) * (1 - slip), at: close, taker: true };
    }
    if (ex) {
      book.positions.delete(sym);
      record(book, strategy, p, ex, c, date);
    }
  }
}

function noteSharia(diag, symbol, date, T) {
  const e = diag.sharia.get(symbol) || { symbol, days: [], first: T };
  if (!e.days.includes(date)) e.days.push(date);
  diag.sharia.set(symbol, e);
}

/** Decisions at minute T: only bars closed by T. Orders placed here can fill from the bar that starts at T. */
async function signalsAt(T, ctx) {
  const { syms, s, c, books, io, rules, quality, diag, date, pmStart, open } = ctx;
  // The scanner's candidate list: price/change/day-volume filters, then the top `maxSymbols` by change.
  const cands = [];
  for (const x of syms) {
    if (!x.i) continue;
    const price = x.bars[x.i - 1].c;
    const changePct = (price / x.prevClose - 1) * 100;
    if (price >= s.minPrice && price <= s.maxPrice && changePct >= s.minChangePct && x.dayVol >= s.minPmVol) cands.push({ x, price, changePct });
  }
  if (!cands.length) return;
  cands.sort((a, b) => b.changePct - a.changePct || a.x.symbol.localeCompare(b.x.symbol));
  const found = new Map(BACKTEST_STRATEGIES.map((st) => [st.id, []]));
  for (const { x, price } of cands.slice(0, s.maxSymbols)) {
    if (x.done) continue;
    const free = BACKTEST_STRATEGIES.filter((st) => {
      const b = books[st.id];
      return !b.positions.has(x.symbol) && !b.orders.has(x.symbol) && (b.entries.get(x.symbol) || 0) < c.maxEntries;
    });
    if (!free.length) continue;
    // Universe rules already known without more data (same rules as passesUniverse).
    if (x.pmVol < s.minPmVol || (x.type && DROP_TYPES.has(x.type)) || (s.market !== 'all' && x.exchange !== s.market)) continue;
    const halal = rules.halal(x.symbol);
    if (halal === 'not') {
      x.done = true; // the gate excludes it: it can never trade
      diag.notHalal.add(x.symbol);
      continue;
    }
    if (x.hist === undefined) x.hist = (await io.hist(x.symbol, date)) || [];
    const base = {
      bars: x.bars.slice(0, x.i),
      now: T,
      pmStart,
      open,
      lastPrice: price,
      prevClose: x.prevClose,
      histPmVols: histVolumes(x.hist, T, pmStart, open),
    };
    let row = { symbol: x.symbol, type: x.type ?? null, exchange: x.exchange ?? null, ...computeMetrics(base) };
    if (!passesUniverse(row, s)) continue;
    // Provisional gate; the inputs fetched lazily below (quote → spread, news → catalyst, type → ETF check,
    // ask → R/R plan) may still turn these checks green.
    const saved = rules.saved(date, x.symbol);
    const savedCat = saved?.status && saved.status !== 'pending' && (saved.at ?? Infinity) <= T ? saved : null;
    const lazy = new Set(['spread', 'rr']);
    if (!savedCat) lazy.add('catalyst');
    if (!x.type) lazy.add('etf');
    const pre = evaluateGate(row, { settings: s, halal, catalyst: savedCat || { status: 'pending' }, plan: null });
    if (!pre.checks.every((k) => k.status === 'pass' || lazy.has(k.id) || (k.id === 'sharia' && k.status === 'pending'))) continue;
    if ((halal !== 'halal' || !quality.decisionGrade) && ++x.tries > 3) {
      x.done = true; // it cannot trade: a few looks are enough for the review list
      continue;
    }
    if (!x.type && io.type) {
      const info = await io.type(x.symbol, date);
      if (info?.type) {
        x.type = info.type;
        x.exchange ??= info.exchange ?? null;
      }
    }
    if (!savedCat && x.news === undefined) x.news = (await io.news(x.symbol, date)) || [];
    const q = await io.quote(x.symbol, T);
    diag.quotes++;
    const news = savedCat ? [] : x.news.filter((t) => t < T);
    const catalyst = savedCat
      ? { status: savedCat.status, note: savedCat.note || '' }
      : news.length
        ? { status: 'verified', note: `${news.length} news item(s) before the signal` }
        : { status: 'pending', note: 'No news since the previous close' };
    row = { symbol: x.symbol, type: x.type ?? null, exchange: x.exchange ?? null, ...computeMetrics({ ...base, bid: q?.bid, ask: q?.ask }) };
    if (!passesUniverse(row, s)) continue;
    let onlySharia = false;
    for (const st of free) {
      const plan = buildPlan(st.stop, { entry: row.ask, lastBar: row.lastBar, priorPmHigh: row.priorPmHigh }, s.minRR);
      const raw = evaluateGate(row, { settings: s, halal, catalyst, plan });
      const gate = lockOnData(raw, quality);
      if (gate.qualified) found.get(st.id).push({ row, plan, x });
      else if (halal !== 'halal' && raw.checks.every((k) => k.status === 'pass' || k.id === 'sharia')) onlySharia = true;
    }
    if (onlySharia) {
      noteSharia(diag, x.symbol, date, T);
      x.done = true;
    }
  }
  // Same ranking as the scanner (1-min volume acceleration, then tighter spread); size and buying power per order.
  for (const st of BACKTEST_STRATEGIES) {
    const book = books[st.id];
    for (const { row, plan, x } of found.get(st.id).sort((a, b) => rankCompare(a.row, b.row))) {
      book.stats.signals++;
      const qty = sizePosition(plan, s);
      if (qty < 1) {
        book.stats.sizeZero++;
        continue;
      }
      let exposure = 0;
      for (const p of book.positions.values()) exposure += p.entry * p.qty;
      for (const o of book.orders.values()) exposure += o.limit * o.qty;
      if (exposure + plan.entry * qty > book.equity) {
        book.stats.buyingPower++;
        continue;
      }
      const spreadPct = c.spreadPct != null ? c.spreadPct : row.spreadPct;
      book.orders.set(x.symbol, {
        symbol: x.symbol,
        qty,
        limit: plan.entry,
        stop: plan.stop,
        target: plan.target,
        placedAt: T,
        expiresAt: T + c.entryMinutes * MIN,
        h: spreadPct / 200,
        spreadPct: row.spreadPct,
      });
      book.stats.orders++;
    }
  }
}

/**
 * Replay one trading day for every strategy.
 * symbols: [{ symbol, prevClose, type, exchange, bars }] with 1-minute bars { t, o, h, l, c, v, vw }.
 * io: { hist(sym, date), news(sym, date), quote(sym, T), type?(sym, date) } — lazily fetched inputs.
 * rules: { halal(sym) → 'halal'|'not'|'pending', saved(date, sym) → saved catalyst decision or undefined }.
 */
export async function simulateDay({ date, symbols, settings: s, costs: c, books, io, rules, quality, diag }) {
  const { pmStart, open } = sessionTimes(date);
  const close = sessionClose(date);
  const syms = symbols.map((x) => ({
    ...x,
    bars: x.bars.filter((b) => b.t >= pmStart && b.t < close).sort((a, b) => a.t - b.t),
    i: 0,
    dayVol: 0,
    pmVol: 0,
    done: false,
    hist: undefined,
    news: undefined,
    tries: 0,
  }));
  const bySym = new Map(syms.map((x) => [x.symbol, x]));
  for (const st of BACKTEST_STRATEGIES) {
    books[st.id].orders.clear();
    books[st.id].positions.clear();
    books[st.id].entries.clear();
  }
  const ctx = { syms, s, c, books, io, rules, quality, diag, date, pmStart, open };
  let step = 0;
  for (let T = pmStart + MIN; T <= close; T += MIN) {
    for (const x of syms) {
      while (x.i < x.bars.length && x.bars[x.i].t + MIN <= T) {
        const b = x.bars[x.i++];
        x.dayVol += b.v;
        if (b.t < open) x.pmVol += b.v;
      }
    }
    for (const st of BACKTEST_STRATEGIES) settle(books[st.id], st, T, close, bySym, c, date);
    if (T >= close) break;
    await signalsAt(T, ctx);
    if (++step % 60 === 0) await new Promise((r) => setImmediate(r)); // keep the server responsive
  }
}

/**
 * Market-wide candidates for a day without dropping any symbol the scanner could have listed:
 * the day's volume (all sessions) must reach the minimum, and the day's high — regular session from the daily bar,
 * premarket from 30-minute bars — must reach the change threshold. Used for data loading only, never for decisions.
 */
async function discover(day, dD, dP, split, s, io) {
  const { open } = sessionTimes(day);
  const need = (pc) => Math.max(pc * (1 + s.minChangePct / 100), s.minPrice) * 0.99;
  const st1 = [];
  for (const [symbol, d] of dD) {
    const p = dP.get(symbol);
    if (!(p?.c > 0) || !(d.v >= s.minPmVol)) continue;
    const prevClose = p.c * (split?.get(symbol) ?? 1);
    if (prevClose * (1 + s.minChangePct / 100) > s.maxPrice * 1.01) continue;
    st1.push({ symbol, prevClose, h: d.h || 0 });
  }
  const unsure = st1.filter((x) => x.h < need(x.prevClose)).map((x) => x.symbol);
  const pmHigh = unsure.length ? await io.pmHighs(day, unsure) : new Map();
  const st3 = st1.filter((x) => Math.max(x.h, pmHigh.get(x.symbol) || 0) >= need(x.prevClose));
  if (!st3.length) return [];
  const bars = await io.minuteBars(day, st3.map((x) => x.symbol));
  const types = io.types ? io.types(st3.map((x) => x.symbol)) : new Map();
  const out = [];
  for (const x of st3) {
    const b = bars.get(x.symbol);
    if (!b?.length) continue;
    const t = types.get(x.symbol);
    out.push({ symbol: x.symbol, prevClose: x.prevClose, type: t?.type ?? null, exchange: t?.exchange ?? null, bars: b });
  }
  // RVOL history is needed only where the premarket volume can reach the minimum.
  const heavy = out.filter((x) => x.bars.reduce((a, b) => (b.t < open ? a + b.v : a), 0) >= s.minPmVol).map((x) => x.symbol);
  if (heavy.length && io.prefetchHist) await io.prefetchHist(day, heavy);
  return out;
}

/**
 * Run a backtest over [from, to] (ET dates). io supplies the data (see HistData); rules the Sharia list and saved
 * catalyst decisions. Positions never stay overnight; equity carries from day to day per strategy.
 */
export async function runHistorical({ io, rules, from, to, settings: s, costs, capital, onProgress = () => {}, isCancelled = () => false }) {
  const c = normCosts(costs);
  const days = tradingDays(from, to);
  if (!days.length) throw new Error('No trading days in this range');
  if (days.length > MAX_DAYS) throw new Error(`At most ${MAX_DAYS} trading days per run`);
  const prev = prevTradingDay(from);
  const books = Object.fromEntries(BACKTEST_STRATEGIES.map((st) => [st.id, newBook(capital)]));
  const diag = { days: days.length, missingDays: [], candidates: 0, quotes: 0, notHalal: new Set(), sharia: new Map() };
  onProgress({ stage: 'daily', day: null, done: 0, total: days.length });
  await io.ensureDaily([prev, ...days]);
  const splits = (await io.splits?.(from, to)) || new Map();
  const quality = io.quality();
  for (let k = 0; k < days.length; k++) {
    if (isCancelled()) throw Object.assign(new Error('Cancelled'), { cancelled: true });
    const day = days[k];
    onProgress({ stage: 'day', day, done: k, total: days.length });
    const dD = io.dayBars(day);
    const dP = io.dayBars(k ? days[k - 1] : prev);
    if (!dD?.size || !dP?.size) {
      diag.missingDays.push(day);
      continue;
    }
    const symbols = await discover(day, dD, dP, splits.get(day), s, io);
    diag.candidates += symbols.length;
    if (symbols.length) await simulateDay({ date: day, symbols, settings: s, costs: c, books, io, rules, quality, diag });
    await io.flush?.();
  }
  onProgress({ stage: 'done', day: null, done: days.length, total: days.length });
  return {
    trades: BACKTEST_STRATEGIES.flatMap((st) => books[st.id].trades),
    quality,
    costs: c,
    stats: Object.fromEntries(BACKTEST_STRATEGIES.map((st) => [st.id, { ...books[st.id].stats, endEquity: books[st.id].equity }])),
    diag: {
      days: diag.days,
      missingDays: diag.missingDays,
      candidates: diag.candidates,
      quotes: diag.quotes,
      notHalal: [...diag.notHalal].sort(),
      shariaBlocked: [...diag.sharia.values()].sort((a, b) => a.symbol.localeCompare(b.symbol)),
    },
  };
}

/** The assumptions shown with every backtest result (Arabic, for the page). */
export function describeRun({ settings: s, costs: c, quality: q, notes = [] }) {
  const n = (v) => Number(v).toLocaleString('en-US');
  const list = [
    ['نوع النتيجة', 'محاكاة تاريخية على أسعار حقيقية — ليست صفقات منفّذة، ولا تُرسل أي أوامر.'],
    [
      'البيانات',
      q?.status === 'ok'
        ? 'Alpaca SIP التاريخية: كل البورصات الأمريكية، شموع دقيقة واحدة بأسعار غير معدّلة، وأفضل عرض وطلب (NBBO) لحظة الإشارة، وأخبار Alpaca.'
        : 'Alpaca IEX فقط (بيانات جزئية): الحجم والسبريد ناقصان، لذلك لا يتأهّل أي إعداد — نفس قفل البيانات في الماسح.',
    ],
    ['اختيار الأسهم', `كل السوق: كل سهم بلغ ارتفاعه ${n(s.minChangePct)}% وحجم يومه ${n(s.minPmVol)} سهم يُعاد تشغيله دقيقة بدقيقة، ثم أول ${n(s.maxSymbols)} حسب نسبة الارتفاع كما في الماسح.`],
    ['منع النظر للمستقبل', 'القرار في كل دقيقة يُبنى فقط على الشموع المكتملة قبلها، والتنفيذ يبدأ من الشمعة التالية — لا تنفيذ عند إغلاق شمعة الإشارة.'],
    ['الفحوص السبعة', 'نفس بوابة الماسح دون تعديل. الشريعة: قائمتك المحفوظة فقط. المحفّز: خبر واحد على الأقل منذ إغلاق الجلسة السابقة وقبل الإشارة، وقرارك المحفوظ لذلك اليوم مقدَّم. العائد/المخاطرة: خطة آلية.'],
    ['الدخول', `أمر محدد بسعر الطلب (Ask) لحظة الإشارة، يعمل ${n(c.entryMinutes)} دقائق ثم يُلغى. يُنفَّذ عند افتتاح الشمعة التالية إذا كان الطلب ≤ الحد (مع الانزلاق وضمن الحد)، أو عند الحد إذا تداول السعر دونه.`],
    ['تكرار الدخول', c.maxEntries === 1 ? 'دخول واحد على الأكثر لكل سهم في اليوم لكل استراتيجية — أول اختراق فقط، كما يفعل متداول يؤكّد كل أمر بنفسه. قابل للتعديل.' : `حتى ${n(c.maxEntries)} دخولات منفّذة لكل سهم في اليوم لكل استراتيجية.`],
    ['الوقف والهدف', `الوقف حسب الاستراتيجية (أدنى شمعة الاختراق، أو مستوى الاختراق − 0.5%)، والهدف = الدخول + ${n(s.minRR)}× المخاطرة. إذا لُمس الوقف والهدف في الدقيقة نفسها يُحتسب الوقف، ولا يُنفَّذ الهدف إلا بتداولٍ أعلى منه.`],
    ['نهاية اليوم', 'أي مركز مفتوح يُغلق عند 16:00 (13:00 في أيام الإغلاق المبكر) بسعر العرض. الوقف والهدف يعملان في كل الجلسات، كأن «الخروج الآلي» مفعّل.'],
    ['السبريد', c.spreadPct == null ? 'نصف السبريد الحقيقي المُقاس من NBBO لحظة الإشارة يُدفع عند الدخول وعند الخروج.' : `سبريد ثابت ${n(c.spreadPct)}%: نصفه عند الدخول ونصفه عند الخروج.`],
    ['الانزلاق', `${n(c.slippagePct)}% على التنفيذات السوقية (الدخول عند الافتتاح، الوقف، إغلاق نهاية اليوم). أمر الهدف المحدد بلا انزلاق.`],
    ['أسعار الصفقات', 'سعرا الدخول والخروج في جدول الصفقات هما السعر الفعلي بعد نصف السبريد والانزلاق؛ والعمولة تُخصم من الربح.'],
    ['العمولة', c.commissionPerShare || c.minCommission ? `$${n(c.commissionPerShare)} للسهم (حد أدنى $${n(c.minCommission)} للأمر) في كل اتجاه.` : 'صفر (Alpaca لا تأخذ عمولة على الأسهم) — قابلة للتعديل.'],
    ['حجم المركز', `نفس معادلة الماسح: الأقل من ($${n(s.riskPerTrade)} ÷ (الدخول − الوقف)) و($${n(s.maxPositionValue)} ÷ الدخول).`],
    ['القوة الشرائية', 'مجموع المراكز والأوامر المفتوحة لا يتجاوز رأس المال + الربح المحقق (بلا هامش). لا مراكز تبيت لليوم التالي.'],
    ['ما لا يُحاكى', 'تأخّر قرارك البشري، وإيقاف التداول المؤقت، وترتيب الدور في الأوامر المحددة، والرسوم التنظيمية الصغيرة على البيع.'],
  ];
  if (notes.includes('splits')) list.push(['تقسيم الأسهم', 'لم يُصحَّح إغلاق الأمس في أيام التقسيم (يحتاج مفتاح Massive المجاني).']);
  if (notes.includes('types')) list.push(['نوع السهم', 'نوع السهم من ذاكرة الماسح فقط؛ الأسهم مجهولة النوع تبقى «قيد التحقق» ولا تُتداول (يحتاج مفتاح Massive).']);
  return list.map(([k, v]) => ({ k, v }));
}
