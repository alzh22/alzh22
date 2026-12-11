// Deterministic SAMPLE trades for the Results & Reports page (labelled «عيّنة عرض» in the UI).
// Illustration data only: not market data and not a backtest of the scanner.
//
// Momentum v2 · 5 min · Sep–Nov 2026 is shaped to reproduce the design mock-up: 482 trades (284 won, 198 lost),
// +$8,100 on $25,000 (+32.4%), 58.9% win rate, 8.6% max drawdown, R:R 1 : 1.67, 14.3% volatility, the September
// (+6.8%) and October (+11.9%) bars and the five most recent trades. Everything else is a seeded random walk.
import { etToMs } from '../time.js';
import { tradingDays } from './calendar.js';

export const SAMPLE = {
  start: '2025-12-01',
  end: '2026-11-30',
  anchor: etToMs(2026, 11, 30, 12, 0),
  capital: 25_000,
};

export const STRATEGIES = [
  { id: 'momentum-v2', name: 'Momentum v2', winRate: 0.54, avgWin: 42, avgLoss: 31, perDay: 6.5 },
  { id: 'momentum-v1', name: 'Momentum v1', winRate: 0.52, avgWin: 41, avgLoss: 34, perDay: 6.8 },
  { id: 'gap-and-go', name: 'Gap & Go', winRate: 0.47, avgWin: 66, avgLoss: 38, perDay: 3.8 },
  { id: 'vwap-reclaim', name: 'VWAP Reclaim', winRate: 0.6, avgWin: 30, avgLoss: 28, perDay: 5.2 },
  { id: 'bull-flag', name: 'Bull Flag', winRate: 0.44, avgWin: 61, avgLoss: 35, perDay: 3.4 },
];

export const TIMEFRAMES = [
  { id: '1m', label: '1 دقيقة', n: 1.45, size: 0.72, dur: [2, 14] },
  { id: '5m', label: '5 دقائق', n: 1, size: 1, dur: [5, 28] },
  { id: '15m', label: '15 دقيقة', n: 0.55, size: 1.55, dur: [15, 95] },
];

// [symbol, reference price on 2026-11-30, pick weight]
const UNIVERSE = [
  ['NVDA', 198.4, 10], ['TSLA', 418, 9], ['PLTR', 24.8, 8], ['AMD', 187, 8], ['IONQ', 17.6, 7],
  ['SMCI', 41.2, 5], ['MARA', 18.4, 5], ['RIOT', 12.3, 4], ['SOFI', 22.6, 5], ['HOOD', 96.5, 5],
  ['COIN', 288, 4], ['MSTR', 338, 3], ['RKLB', 47.3, 5], ['ASTS', 54.6, 4], ['QBTS', 21.4, 5],
  ['RGTI', 17.8, 5], ['SOUN', 12.9, 4], ['BBAI', 6.4, 3], ['ACHR', 10.8, 3], ['JOBY', 13.6, 3],
  ['HIMS', 47.5, 3], ['UPST', 61.2, 3], ['AFRM', 74.1, 3], ['APP', 478, 2], ['ARM', 151, 3],
  ['MU', 124.5, 3], ['OKLO', 69.3, 4], ['NNE', 37.4, 3], ['SMR', 31.8, 3], ['CRWV', 108, 3],
  ['NBIS', 84.2, 3], ['IREN', 34.6, 3], ['CIFR', 11.9, 3], ['APLD', 21.7, 3], ['LUNR', 13.8, 3],
];

// ---- The mock-up window: Momentum v2 · 5 min · 2026-09-01 … 2026-11-30 (63 trading days) ----
// Day-end cumulative return in % of the $25,000 capital (1% = $250). Peak 5.5% on Sep 9 → trough −3.573% on Sep 16
// is the 8.6% max drawdown; Sep ends at +6.8%, Oct at +18.7% (+11.9%), Nov at +32.4%.
const FALL_PATH = [
  // Sep 1 … Sep 30
  0.6, 1.44, 2.78, 3.2, 4.48, 5.5, 3.42, 1.5, -0.32, -2.04, -3.573, -1.653, -0.133, 1.067, 2.467, 2.267, 3.867, 4.667,
  5.667, 6.187, 6.8,
  // Oct 1 … Oct 30
  7.74, 9.06, 8.82, 9.86, 10.6, 11, 10.72, 12, 12.96, 13.96, 13.76, 13.44, 14.36, 15.4, 16.6, 16.36, 17.24, 17.64, 18.44,
  18.24, 18.84, 18.7,
  // Nov 2 … Nov 30
  20.02, 21.38, 21.66, 22.86, 22.58, 23.5, 25.1, 24.74, 25.94, 27.46, 28.78, 29.7, 30.86, 31.66, 32.38, 31.74, 30.86, 30.3,
  29.8, 32.4,
];
const FALL = {
  strategy: 'momentum-v2',
  tf: '5m',
  from: '2026-09-01',
  to: '2026-11-30',
  // month: [trades, winners]
  months: { '2026-09': [160, 92], '2026-10': [168, 100], '2026-11': [154, 92] },
  grossLoss: 5805, // → average loss $29.32, average win $48.96, R:R 1.67
  net: 8100,
};
// The mock-up's five most recent trades, oldest first (the page lists them newest first: #1 NVDA).
const PINNED = [
  { symbol: 'IONQ', qty: 300, entry: 17.36, exit: 18.12, open: 9 * 60 + 40, min: 9 },
  { symbol: 'AMD', qty: 30, entry: 186.73, exit: 190.84, open: 9 * 60 + 55, min: 17 },
  { symbol: 'PLTR', qty: 200, entry: 24.76, exit: 24.01, open: 10 * 60 + 16, min: 8 },
  { symbol: 'TSLA', qty: 20, entry: 417.9, exit: 425.18, open: 10 * 60 + 30, min: 11 },
  { symbol: 'NVDA', qty: 50, entry: 198.42, exit: 204.36, open: 10 * 60 + 44, min: 14 },
];

// ---------- seeded randomness ----------
function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
const rngFor = (key) => mulberry32(hash(key));
function gauss(rng) {
  let u = 0;
  while (!u) u = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}
const logn = (rng, sd) => Math.exp(gauss(rng) * sd - (sd * sd) / 2); // mean 1
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const toC = (v) => Math.round(v * 100);

// ---------- prices ----------
let priceCache = null;
function prices() {
  if (priceCache) return priceCache;
  const days = tradingDays(SAMPLE.start, SAMPLE.end);
  const rng = rngFor('prices');
  priceCache = new Map();
  for (const [sym, ref] of UNIVERSE) {
    const byDay = new Map();
    let lv = 0;
    for (let i = days.length - 1; i >= 0; i--) {
      byDay.set(days[i], ref * Math.exp(lv));
      lv -= gauss(rng) * 0.026;
    }
    priceCache.set(sym, byDay);
  }
  return priceCache;
}
const TOTAL_WEIGHT = UNIVERSE.reduce((a, u) => a + u[2], 0);
function pickSymbol(rng) {
  let x = rng() * TOTAL_WEIGHT;
  for (const [sym, , w] of UNIVERSE) if ((x -= w) < 0) return sym;
  return UNIVERSE[0][0];
}

// ---------- one trade ----------
/** Round prices to cents and size the position so qty × (exit − entry) lands on the target P&L (cents). */
function materialize(rng, { day, targetC, symbol }) {
  const sym = symbol || pickSymbol(rng);
  const ref = prices().get(sym).get(day);
  const entryC = Math.max(100, toC(ref * (1 + 0.012 * gauss(rng))));
  const win = targetC > 0;
  // A typical position is ~$5.5k; the move follows from the P&L, kept between 0.05% and 8%.
  const pnl = Math.abs(targetC) / 100;
  const value = clamp(5_500 * logn(rng, 0.45), Math.max(1_500, pnl / 0.08), Math.max(1_500, Math.min(14_000, pnl / 0.0005)));
  const qty = clamp(Math.round(value / (entryC / 100)), 1, 400); // ≤ 400 keeps cent rounding under $2 a trade
  let moveC = Math.round(targetC / qty);
  if (moveC === 0) moveC = win ? 1 : -1;
  if (entryC + moveC < 1) moveC = 1 - entryC;
  return { symbol: sym, qty, entryC, exitC: entryC + moveC, pnlC: moveC * qty };
}

/** Close times (minutes after ET midnight), strictly increasing, mostly 07:00–11:50 with a 09:30–10:45 bulge. */
function closeMinutes(rng, k, lo = 7 * 60, hi = 11 * 60 + 50) {
  const out = [];
  for (let i = 0; i < k; i++) {
    const r = rng();
    const m = hi < 645 ? lo + rng() * (hi - lo) : r < 0.33 ? lo + rng() * (570 - lo) : r < 0.85 ? 570 + rng() * 75 : 645 + rng() * (hi - 645);
    out.push(Math.round(clamp(m, lo, hi)));
  }
  out.sort((a, b) => a - b);
  for (let i = 1; i < k; i++) if (out[i] <= out[i - 1]) out[i] = out[i - 1] + 1;
  return out;
}

function dayStartMs(day) {
  const [y, m, d] = day.split('-').map(Number);
  return etToMs(y, m, d, 0, 0);
}

function finish(list, strategy, tf) {
  return list.map((t, i) => ({
    id: `${strategy}:${tf}:${i + 1}`,
    symbol: t.symbol,
    side: 'long',
    qty: t.qty,
    entry: t.entryC / 100,
    exit: t.exitC / 100,
    openedAt: t.openedAt,
    closedAt: t.closedAt,
    day: t.day,
    hour: Math.floor(t.openMin / 60),
    pnl: t.pnlC / 100,
    pct: ((t.exitC - t.entryC) / t.entryC) * 100,
    strategy,
  }));
}

/** Lay out one day's P&L amounts (in trade order) as trades, with diffusion of the cent rounding. */
function layDay(rng, day, amountsC, tfo, state, { until = 11 * 60 + 50 } = {}) {
  const t0 = dayStartMs(day);
  const mins = closeMinutes(rng, amountsC.length, 7 * 60, until);
  amountsC.forEach((amt, i) => {
    let target = amt + state.carry;
    if (Math.sign(target) !== Math.sign(amt)) target = amt;
    const t = materialize(rng, { day, targetC: target });
    state.carry = target - t.pnlC;
    const dur = Math.round(tfo.dur[0] + (tfo.dur[1] - tfo.dur[0]) * rng() ** 1.6);
    const closeMin = mins[i];
    const openMin = Math.max(4 * 60, closeMin - dur);
    state.out.push({ ...t, day, openMin, openedAt: t0 + openMin * 60_000, closedAt: t0 + closeMin * 60_000 });
  });
}

// ---------- generic (seeded random walk) ----------
function genericDays(strategy, tfo, days, state) {
  const s = STRATEGIES.find((x) => x.id === strategy);
  const rng = rngFor(`generic:${strategy}:${tfo.id}`);
  let month = '';
  let monthMood = 0;
  for (const day of days) {
    if (day.slice(0, 7) !== month) {
      month = day.slice(0, 7);
      monthMood = gauss(rng) * 0.06;
    }
    const mood = monthMood + gauss(rng) * 0.09;
    const n = Math.max(1, Math.round(s.perDay * tfo.n * logn(rng, 0.35)));
    const amounts = [];
    for (let i = 0; i < n; i++) {
      const win = rng() < clamp(s.winRate + mood, 0.15, 0.85);
      const v = win ? s.avgWin * tfo.size * logn(rng, 0.6) : -s.avgLoss * tfo.size * logn(rng, 0.5);
      amounts.push(toC(v) || (win ? 1 : -1));
    }
    layDay(rng, day, amounts, tfo, state);
  }
}

// ---------- the mock-up window ----------
/**
 * Trades per day and the average win / loss of each day.
 * Down days carry one or two small wins and the losses that make the day; up days carry the rest of each month's
 * winners plus small losses whose size is scaled so all losses add up to the planned gross loss.
 */
function planFall(rng, days, D, pinnedByMonth, grossLossC) {
  const plan = days.map((day, i) => ({ day, D: D[i], n: 0, w: 0, A: 0, L: 0 }));
  const months = new Map();
  for (const p of plan) {
    const m = p.day.slice(0, 7);
    if (!months.has(m)) months.set(m, []);
    months.get(m).push(p);
  }
  for (const [m, list] of months) {
    const [n0, w0] = FALL.months[m];
    const [pn, pw] = pinnedByMonth[m] || [0, 0];
    const down = list.filter((p) => p.D < 0);
    const up = list.filter((p) => p.D >= 0);
    for (const p of down) {
      p.n = clamp(Math.round(3.5 + -p.D / 9_500 + gauss(rng) * 0.6), 3, 11);
      p.w = p.n >= 8 ? 2 : 1;
    }
    const N = n0 - pn - down.reduce((a, p) => a + p.n, 0);
    const W = w0 - pw - down.reduce((a, p) => a + p.w, 0);
    const meanUp = up.reduce((a, p) => a + p.D, 0) / up.length;
    const wt = up.map((p) => Math.max(0.4, 1 + (0.5 * (p.D - meanUp)) / meanUp + 0.15 * gauss(rng)));
    const sw = wt.reduce((a, b) => a + b, 0);
    up.forEach((p, i) => (p.n = Math.max(3, Math.round((N * wt[i]) / sw))));
    fixSum(up, 'n', N, (p, dir) => dir > 0 || p.n > 3);
    up.forEach((p) => (p.w = clamp(Math.round((p.n * W) / N), 1, p.n - 1)));
    fixSum(up, 'w', W, (p, dir) => (dir > 0 ? p.w < p.n - 1 : p.w > 1));
  }

  // sizes: down days first (their losses are fixed by the day's P&L), then scale the up days' losses
  let glDown = 0;
  let baseUp = 0;
  for (const p of plan) {
    const l = p.n - p.w;
    if (p.D < 0) {
      p.A = 2_200 * (0.8 + 0.4 * rng());
      p.L = (-p.D + p.w * p.A) / l;
      glDown += p.L * l;
    } else {
      p.base = 0.75 + 0.5 * rng();
      baseUp += p.base * l;
    }
  }
  const scale = (grossLossC - glDown) / baseUp;
  if (!(scale > 300)) throw new Error('sample: planned gross loss is too small for the down days');
  for (const p of plan) {
    if (p.D >= 0) {
      const l = p.n - p.w;
      p.L = scale * p.base;
      p.A = (p.D + l * p.L) / p.w;
    }
  }
  return plan;
}

/** Nudge one field of a list until it sums to `target`, spreading the change round-robin. */
function fixSum(list, key, target, allowed) {
  let diff = target - list.reduce((a, p) => a + p[key], 0);
  for (let guard = 0; diff !== 0; guard++) {
    if (guard > 10_000) throw new Error(`sample: cannot balance ${key}`);
    const dir = Math.sign(diff);
    const order = [...list].sort((a, b) => (dir > 0 ? b.D - a.D : a.D - b.D));
    const p = order.find((x) => allowed(x, dir));
    if (!p) throw new Error(`sample: cannot balance ${key}`);
    p[key] += dir;
    diff -= dir;
  }
}

/** Order a day's amounts so the running P&L stays inside [lo, hi] (keeps the planned peak/trough exact). */
function orderDay(rng, wins, losses, lo, hi) {
  const ok = (seq) => {
    let s = 0;
    for (const x of seq) {
      s += x;
      if (s > hi + 0.5 || s < lo - 0.5) return false;
    }
    return true;
  };
  const all = [...wins, ...losses];
  for (let k = 0; k < 200; k++) {
    for (let i = all.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [all[i], all[j]] = [all[j], all[i]];
    }
    if (ok(all)) return all;
  }
  const lossesFirst = [...losses, ...wins];
  if (ok(lossesFirst)) return lossesFirst;
  const winsFirst = [...wins, ...losses];
  if (ok(winsFirst)) return winsFirst;
  return lossesFirst;
}

function fallDays(state) {
  const rng = rngFor('fall-2026');
  const tfo = TIMEFRAMES.find((t) => t.id === FALL.tf);
  const days = tradingDays(FALL.from, FALL.to);
  if (days.length !== FALL_PATH.length) throw new Error('sample: path length does not match trading days');
  const unit = (SAMPLE.capital / 100) * 100; // cents per 1% of capital
  const cumC = FALL_PATH.map((p) => Math.round(p * unit));
  const D = cumC.map((c, i) => c - (i ? cumC[i - 1] : 0));
  const pinned = PINNED.map((p) => ({ ...p, pnlC: (toC(p.exit) - toC(p.entry)) * p.qty }));
  const pinnedC = pinned.reduce((a, p) => a + p.pnlC, 0);
  const lastDay = days[days.length - 1];
  D[D.length - 1] -= pinnedC;
  const pinnedWins = pinned.filter((p) => p.pnlC > 0).length;
  const glTarget = FALL.grossLoss * 100 + pinned.filter((p) => p.pnlC < 0).reduce((a, p) => a + p.pnlC, 0);
  const plan = planFall(rng, days, D, { [lastDay.slice(0, 7)]: [pinned.length, pinnedWins] }, glTarget);
  const first = state.out.length; // trades before the window belong to the generic months

  // drawdown event of the planned path: keep its peak and trough exact intraday
  let peakI = -1;
  let best = { dd: 0, p: -1, t: -1 };
  let peakE = SAMPLE.capital * 100;
  cumC.forEach((c, i) => {
    const e = SAMPLE.capital * 100 + c;
    if (e > peakE) {
      peakE = e;
      peakI = i;
    }
    const dd = (peakE - e) / peakE;
    if (dd > best.dd) best = { dd, p: peakI, t: i };
  });
  const capC = SAMPLE.capital * 100;
  const peakEq = capC + cumC[best.p];
  const troughEq = capC + cumC[best.t];

  plan.forEach((p, i) => {
    const l = p.n - p.w;
    const split = (k, mean, sd) => {
      const ws = Array.from({ length: k }, () => logn(rng, sd));
      const s = ws.reduce((a, b) => a + b, 0);
      return ws.map((x) => Math.max(1, Math.round((x / s) * k * mean)));
    };
    const wins = split(p.w, p.A, 0.55);
    const losses = split(l, p.L, 0.45).map((x) => -x);
    // put the rounding remainder on the day's largest amount of the day's own sign, so the day sums exactly to D
    const rem = p.D - (wins.reduce((a, b) => a + b, 0) + losses.reduce((a, b) => a + b, 0));
    if (p.D >= 0) wins[wins.indexOf(Math.max(...wins))] += rem;
    else losses[losses.indexOf(Math.min(...losses))] += rem;
    const startEq = capC + (i ? cumC[i - 1] : 0);
    const loB = i > best.p ? troughEq - startEq : -Infinity;
    const hiB = i <= best.t ? peakEq - startEq : Infinity;
    const seq = orderDay(rng, wins, losses, loB, hiB);
    const isLast = p.day === lastDay;
    layDay(rng, p.day, seq, tfo, state, isLast ? { until: 9 * 60 + 30 } : {});
  });

  // exact total: settle the leftover cents on the last generated trade of the window
  const want = FALL.net * 100 - pinnedC;
  const got = () => state.out.slice(first).reduce((a, t) => a + t.pnlC, 0);
  settle(rngFor('fall-settle'), state.out, want - got());

  // the mock-up's last five trades
  const t0 = dayStartMs(lastDay);
  for (const p of pinned) {
    const closeMin = p.open + p.min;
    state.out.push({
      symbol: p.symbol,
      qty: p.qty,
      entryC: toC(p.entry),
      exitC: toC(p.exit),
      pnlC: p.pnlC,
      day: lastDay,
      openMin: p.open,
      openedAt: t0 + p.open * 60_000,
      closedAt: t0 + closeMin * 60_000,
    });
  }
}

/** Re-price the last trade so the window's P&L is exact to the cent (qty × move must equal its new target). */
function settle(rng, out, deltaC) {
  if (deltaC === 0) return;
  const last = out[out.length - 1];
  const prev = out[out.length - 2];
  for (let tries = 0; tries < 400; tries++) {
    const target = last.pnlC + deltaC;
    const fit = fitExact(target, last.pnlC > 0);
    if (fit) {
      Object.assign(last, fit);
      return;
    }
    // nudge the previous trade by one cent per share and try again
    const step = prev.pnlC > 0 ? 1 : -1;
    prev.exitC += step;
    prev.pnlC += step * prev.qty;
    deltaC -= step * prev.qty;
  }
  throw new Error('sample: could not settle the exact total');

  function fitExact(targetC, wantWin) {
    if (targetC === 0 || targetC > 0 !== wantWin) return null;
    const abs = Math.abs(targetC);
    let best = null;
    for (let qty = 5; qty <= 2500; qty++) {
      if (abs % qty) continue;
      const moveC = abs / qty;
      const entry = moveC / (wantWin ? 0.022 : 0.014); // cents: a 2.2% win / 1.4% loss move
      if (entry < 200 || entry > 50_000) continue;
      const sym = closestSymbol(entry / 100);
      const ref = prices().get(sym.symbol).get(last.day) * 100;
      const pct = moveC / ref;
      const value = (qty * ref) / 100;
      if (pct > 0.08 || value < 700 || value > 16_000) continue;
      const score = Math.abs(Math.log(pct / (wantWin ? 0.022 : 0.014)));
      if (!best || score < best.score) best = { score, qty, moveC, sym: sym.symbol, entryC: Math.round(ref) };
    }
    if (!best) return null;
    const sign = wantWin ? 1 : -1;
    return {
      symbol: best.sym,
      qty: best.qty,
      entryC: best.entryC,
      exitC: best.entryC + sign * best.moveC,
      pnlC: sign * best.moveC * best.qty,
    };
  }
}

function closestSymbol(price) {
  let best = null;
  for (const [symbol, ref] of UNIVERSE) {
    const d = Math.abs(Math.log(ref / price));
    if (!best || d < best.d) best = { symbol, d };
  }
  return best;
}

// ---------- public ----------
const cache = new Map();

/** All sample trades for a strategy and timeframe (Dec 2025 – Nov 2026), oldest first. */
export function sampleTrades(strategy = 'momentum-v2', tf = '5m') {
  const key = `${strategy}:${tf}`;
  if (cache.has(key)) return cache.get(key);
  if (!STRATEGIES.some((s) => s.id === strategy)) throw new Error(`Unknown strategy ${strategy}`);
  const tfo = TIMEFRAMES.find((t) => t.id === tf);
  if (!tfo) throw new Error(`Unknown timeframe ${tf}`);
  const state = { out: [], carry: 0 };
  const days = tradingDays(SAMPLE.start, SAMPLE.end);
  if (strategy === FALL.strategy && tf === FALL.tf) {
    genericDays(strategy, tfo, days.filter((d) => d < FALL.from), state);
    state.carry = 0;
    fallDays(state);
  } else {
    genericDays(strategy, tfo, days, state);
  }
  const trades = finish(state.out, strategy, tf);
  cache.set(key, trades);
  return trades;
}
