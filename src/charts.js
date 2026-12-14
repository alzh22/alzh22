// Intraday chart data for the Momentum Nova «تحليل الرسوم» section — read-only (never places or changes an order).
// The 1-minute bars come from the active data source through the same provider.getMinuteBars() the scanner uses,
// so the chart shows exactly the tape the entry gate sees. The running premarket VWAP uses the gate's formula
// (metrics.vwap: the bar's own VWAP when the source sends one, else (high + low + close) / 3, volume-weighted).
import { etDateStr, sessionOf, sessionTimes } from './time.js';
import { qualityOf } from './quality.js';

const MIN = 60_000;
const barPx = (b) => (b.vw > 0 ? b.vw : (b.h + b.l + b.c) / 3);

/**
 * Running VWAP of the premarket bars (04:00–09:30 ET), one value per bar. After 09:30 it stays at the final
 * premarket VWAP, which is the level the gate's «Price above PM VWAP» check keeps using.
 */
export function pmVwapSeries(bars, open) {
  let pv = 0;
  let vol = 0;
  return bars.map((b) => {
    if (b.t < open && b.v > 0) {
      pv += barPx(b) * b.v;
      vol += b.v;
    }
    return vol > 0 ? pv / vol : null;
  });
}

/** Today's 1-minute bars of one symbol (from 04:00 ET up to the data source's clock) plus the PM VWAP series. */
export async function intradayBars(provider, symbol) {
  const now = await provider.now();
  const date = etDateStr(now);
  const t = sessionTimes(date);
  const raw = await provider.getMinuteBars(symbol, t.pmStart, now);
  const sorted = (raw || []).filter((b) => b.t >= t.pmStart && b.t <= now && b.c > 0).sort((a, b) => a.t - b.t);
  const vwap = pmVwapSeries(sorted, t.open).map((v) => (v == null ? null : +v.toFixed(6)));
  const bars = sorted.map(({ t: bt, o, h, l, c, v }) => ({ t: bt, o, h, l, c, v: v || 0, forming: bt + MIN > now || undefined }));
  return {
    symbol,
    date,
    now,
    session: sessionOf(now),
    pmStart: t.pmStart,
    open: t.open,
    close: t.close,
    ahEnd: t.ahEnd,
    bars,
    vwap,
    source: provider.name,
    demo: !!provider.isDemo,
    quality: qualityOf(provider),
  };
}
