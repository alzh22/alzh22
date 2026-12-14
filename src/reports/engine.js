// Trade-report engine: turns closed trades into the numbers on the Results & Reports page.
//
// Conventions (the page shows them in the ⓘ tooltip):
//  - Returns are simple, on the starting capital: total return = net P&L ÷ capital and monthly % = month P&L ÷ capital,
//    so the monthly bars add up to the total return.
//  - Max drawdown = largest peak-to-trough fall of the closed-trade equity curve (capital + realized P&L), in % of the peak.
//  - Volatility and Sharpe use daily returns (day P&L ÷ equity at the previous close) over every trading day in the
//    window, annualized with √252. Sharpe uses a 0% risk-free rate.
//  - Win rate = winning trades ÷ all trades. R:R = average win ÷ average loss.
//
// A trade is { id, symbol, side: 'long'|'short', qty, entry, exit, openedAt, closedAt, day, hour, pnl, pct, strategy }
// where day is the ET date of the close (YYYY-MM-DD) and hour the ET hour of the open.
import { etParts, etToMs } from '../time.js';
import { tradingDays, monthsBetween, weekdayOf } from './calendar.js';

export const PERIODS = ['1m', '3m', '6m', '12m', 'ytd', 'all'];
const MONTHS_BACK = { '1m': 1, '3m': 3, '6m': 6, '12m': 12 };

const cents = (v) => Math.round(v * 100);
const fromCents = (c) => c / 100;

export function etDay(ms) {
  const p = etParts(ms);
  return `${p.y}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

/** Calendar-month window ending on the anchor's ET day: '3m' = the anchor's month and the two before it. */
export function periodRange(period, anchorMs) {
  const p = etParts(anchorMs);
  const to = etToMs(p.y, p.mo, p.d, 23, 59) + 59_999;
  if (period === 'all') return { from: -Infinity, to };
  if (period === 'ytd') return { from: etToMs(p.y, 1, 1), to };
  let y = p.y;
  let m = p.mo - ((MONTHS_BACK[period] ?? 3) - 1);
  while (m < 1) {
    m += 12;
    y -= 1;
  }
  return { from: etToMs(y, m, 1), to };
}

function stats(xs) {
  if (xs.length < 2) return null;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1));
  return { mean, sd };
}

function bump(map, key, init) {
  let v = map.get(key);
  if (!v) map.set(key, (v = init()));
  return v;
}

/**
 * @param {Array} all closed trades (any order)
 * @param {{capital?: number, from?: number, to?: number, now?: number}} opts
 */
export function buildReport(all, { capital = 25_000, from = -Infinity, to = Infinity, now = Date.now() } = {}) {
  const trades = all
    .filter((t) => t.closedAt >= from && t.closedAt <= to)
    .sort((a, b) => a.closedAt - b.closedAt || String(a.id).localeCompare(String(b.id)));
  const capC = cents(capital);

  let wins = 0;
  let losses = 0;
  let gpC = 0;
  let glC = 0;
  let cumC = 0;
  let peakC = capC;
  let maxDd = 0;
  let maxDdAbsC = 0;
  let streak = 0;
  let maxWinStreak = 0;
  let maxLossStreak = 0;
  let holdMin = 0;
  const series = { t: [], cum: [], dd: [] };
  const byDay = new Map();
  const bySymbol = new Map();
  const byHour = new Map();
  const byWeekday = new Map();

  for (const t of trades) {
    const pc = cents(t.pnl);
    if (pc > 0) {
      wins++;
      gpC += pc;
      streak = streak > 0 ? streak + 1 : 1;
      maxWinStreak = Math.max(maxWinStreak, streak);
    } else if (pc < 0) {
      losses++;
      glC -= pc;
      streak = streak < 0 ? streak - 1 : -1;
      maxLossStreak = Math.max(maxLossStreak, -streak);
    } else {
      streak = 0;
    }
    cumC += pc;
    const eqC = capC + cumC;
    if (eqC > peakC) peakC = eqC;
    const dd = peakC > 0 ? (peakC - eqC) / peakC : 0;
    if (dd > maxDd) {
      maxDd = dd;
      maxDdAbsC = peakC - eqC;
    }
    series.t.push(t.closedAt);
    series.cum.push(fromCents(cumC));
    series.dd.push(-dd * 100);
    holdMin += (t.closedAt - t.openedAt) / 60_000;

    const day = bump(byDay, t.day, () => ({ day: t.day, pnlC: 0, trades: 0, wins: 0 }));
    const sym = bump(bySymbol, t.symbol, () => ({ symbol: t.symbol, pnlC: 0, trades: 0, wins: 0 }));
    const hr = bump(byHour, t.hour, () => ({ hour: t.hour, pnlC: 0, trades: 0, wins: 0 }));
    const wd = bump(byWeekday, weekdayOf(t.day), () => ({ weekday: weekdayOf(t.day), pnlC: 0, trades: 0, wins: 0 }));
    for (const g of [day, sym, hr, wd]) {
      g.pnlC += pc;
      g.trades++;
      if (pc > 0) g.wins++;
    }
  }

  const n = trades.length;
  const out = (g) => {
    const { pnlC, ...rest } = g;
    return { ...rest, pnl: fromCents(pnlC), winRate: g.trades ? (g.wins / g.trades) * 100 : null };
  };

  // Daily returns over every trading day of the window (days without trades count as 0%).
  const firstDay = Number.isFinite(from) ? etDay(from) : trades[0]?.day;
  const endMs = Math.min(to, now);
  const lastDay = Number.isFinite(endMs) ? etDay(endMs) : trades[n - 1]?.day;
  const dayList = firstDay && lastDay && firstDay <= lastDay ? tradingDays(firstDay, lastDay) : [];
  for (const d of byDay.keys()) if (!dayList.includes(d)) dayList.push(d); // e.g. a fill on a market holiday
  dayList.sort();
  const rets = [];
  let eqC = capC;
  for (const d of dayList) {
    const pc = byDay.get(d)?.pnlC || 0;
    if (eqC > 0) rets.push(pc / eqC);
    eqC += pc;
  }
  const r = stats(rets);
  const volatility = r ? r.sd * Math.sqrt(252) * 100 : null;
  const sharpe = r && r.sd > 0 ? (r.mean / r.sd) * Math.sqrt(252) : null;

  // Monthly: every month of the window, empty months included.
  const months = firstDay && lastDay ? monthsBetween(firstDay.slice(0, 7), lastDay.slice(0, 7)) : [];
  const byMonth = new Map(months.map((m) => [m, { month: m, pnlC: 0, trades: 0, wins: 0 }]));
  for (const d of byDay.values()) {
    const m = bump(byMonth, d.day.slice(0, 7), () => ({ month: d.day.slice(0, 7), pnlC: 0, trades: 0, wins: 0 }));
    m.pnlC += d.pnlC;
    m.trades += d.trades;
    m.wins += d.wins;
  }
  const monthly = [...byMonth.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({ ...out(m), pct: capC > 0 ? (m.pnlC / capC) * 100 : null }));

  const avgWin = wins ? fromCents(gpC) / wins : null;
  const avgLoss = losses ? fromCents(glC) / losses : null;
  const byPnl = [...trades].sort((a, b) => b.pnl - a.pnl);
  const days = [...byDay.values()].map(out).sort((a, b) => b.pnl - a.pnl);

  return {
    summary: {
      capital,
      trades: n,
      wins,
      losses,
      breakeven: n - wins - losses,
      winRate: n ? (wins / n) * 100 : null,
      netProfit: fromCents(cumC),
      totalReturn: capC > 0 ? (cumC / capC) * 100 : null,
      endEquity: fromCents(capC + cumC),
      grossProfit: fromCents(gpC),
      grossLoss: fromCents(glC),
      avgWin,
      avgLoss,
      rr: avgWin != null && avgLoss ? avgWin / avgLoss : null,
      profitFactor: glC ? gpC / glC : null,
      expectancy: n ? fromCents(cumC) / n : null,
      maxDrawdown: -maxDd * 100,
      maxDrawdownAbs: fromCents(maxDdAbsC),
      volatility,
      sharpe,
      avgHoldMin: n ? holdMin / n : null,
      maxWinStreak,
      maxLossStreak,
      tradingDays: dayList.length,
      firstDay: firstDay || null,
      lastDay: n ? lastDay : null,
    },
    series,
    monthly,
    recent: trades.slice(-5).reverse(),
    bestTrades: byPnl.slice(0, 5),
    worstTrades: byPnl.slice(-5).reverse(),
    bestDays: days.slice(0, 5),
    worstDays: days.slice(-5).reverse(),
    bySymbol: [...bySymbol.values()].map(out).sort((a, b) => b.pnl - a.pnl),
    byHour: [...byHour.values()].map(out).sort((a, b) => a.hour - b.hour),
    byWeekday: [...byWeekday.values()].map(out).sort((a, b) => a.weekday - b.weekday),
    histogram: histogram(trades),
    trades,
  };
}

/** Trade returns (%) in 1-point buckets from ≤ -5% to ≥ +6%. */
function histogram(trades) {
  const lo = -5;
  const hi = 6;
  const bins = [];
  for (let b = lo; b < hi; b++) bins.push({ from: b, to: b + 1, wins: 0, losses: 0 });
  for (const t of trades) {
    const i = Math.min(bins.length - 1, Math.max(0, Math.floor(t.pct) - lo));
    if (t.pnl > 0) bins[i].wins++;
    else bins[i].losses++;
  }
  return bins;
}

/** Evenly thinned copy of a series for charts (keeps first and last points; `i` = index into the trades). */
export function thin(series, max = 400) {
  const n = series.t.length;
  const keep = n <= max ? [...Array(n).keys()] : Array.from({ length: max }, (_, k) => Math.round((k * (n - 1)) / (max - 1)));
  const take = (arr) => keep.map((k) => arr[k]);
  return { t: take(series.t), cum: take(series.cum), dd: take(series.dd), i: keep };
}

/**
 * Pair filled orders (FIFO per symbol) into closed round-trip trades.
 * Order: { id, symbol, side: 'buy'|'sell', qty, price, at, tag }. A closing order that matches several open lots
 * becomes one trade at their weighted average entry; the strategy tag comes from the first lot it closes.
 */
export function pairOrders(orders) {
  const open = new Map();
  const trades = [];
  for (const o of [...orders].sort((a, b) => a.at - b.at)) {
    if (!(o.qty > 0) || !(o.price > 0)) continue;
    const lots = bump(open, o.symbol, () => []);
    const closing = o.side === 'sell' ? 'long' : 'short';
    let left = o.qty;
    let qty = 0;
    let cost = 0;
    let openedAt = null;
    let tag = null;
    while (left > 1e-9 && lots.length && lots[0].side === closing) {
      const lot = lots[0];
      const q = Math.min(left, lot.qty);
      qty += q;
      cost += q * lot.price;
      openedAt ??= lot.at;
      tag ??= lot.tag;
      lot.qty -= q;
      left -= q;
      if (lot.qty <= 1e-9) lots.shift();
    }
    if (qty > 0) {
      const entry = cost / qty;
      const dir = closing === 'long' ? 1 : -1;
      trades.push({
        id: o.id,
        symbol: o.symbol,
        side: closing,
        qty: Math.round(qty * 1e6) / 1e6,
        entry: Math.round(entry * 1e4) / 1e4,
        exit: o.price,
        openedAt,
        closedAt: o.at,
        day: etDay(o.at),
        hour: etParts(openedAt).h,
        pnl: fromCents(cents((o.price - entry) * qty * dir)),
        pct: ((o.price - entry) / entry) * 100 * dir,
        strategy: tag || 'manual',
      });
    }
    if (left > 1e-9) lots.push({ side: o.side === 'buy' ? 'long' : 'short', qty: left, price: o.price, at: o.at, tag: o.tag });
  }
  return trades;
}
