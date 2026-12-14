import test from 'node:test';
import assert from 'node:assert/strict';
import { pmVwapSeries, intradayBars } from '../src/charts.js';
import { computeMetrics, vwap } from '../src/metrics.js';
import { DemoProvider } from '../src/providers/demo.js';
import { etDateStr, sessionTimes } from '../src/time.js';

test('charts: running PM VWAP ends at the gate PM VWAP and stays there after the open', () => {
  const { pmStart, open } = sessionTimes('2026-12-10');
  const bars = [];
  for (let i = 0; i < 8; i++) {
    const t = open - (6 - i) * 60_000; // 6 premarket bars, then 2 regular-session bars
    const c = 10 + i * 0.1;
    bars.push({ t, o: c - 0.05, h: c + 0.1, l: c - 0.1, c, v: 1000 * (i + 1), ...(i === 2 ? { vw: 10.25 } : {}) });
  }
  bars.unshift({ t: pmStart, o: 9, h: 9, l: 9, c: 9, v: 0 }); // no volume yet → no VWAP
  const s = pmVwapSeries(bars, open);
  assert.equal(s.length, bars.length);
  assert.equal(s[0], null);
  const pm = bars.filter((b) => b.t < open);
  const lastPm = pm.length - 1;
  assert.ok(Math.abs(s[lastPm] - vwap(pm)) < 1e-9, 'same value as the gate PM VWAP');
  assert.equal(s.at(-1), s[lastPm], 'flat after 09:30');
  assert.ok(Math.abs(s[1] - (bars[1].h + bars[1].l + bars[1].c) / 3) < 1e-9, 'first value = first traded bar typical price');
});

test('charts: demo bars follow the provider clock and match the scanner metrics', async () => {
  const p = new DemoProvider();
  const r = await intradayBars(p, 'DMRB');
  assert.equal(r.symbol, 'DMRB');
  assert.equal(r.demo, true);
  assert.equal(r.quality.status, 'simulated');
  assert.equal(r.date, etDateStr(r.now));
  assert.ok(r.bars.length > 10);
  assert.equal(r.vwap.length, r.bars.length);
  for (let i = 1; i < r.bars.length; i++) assert.ok(r.bars[i].t > r.bars[i - 1].t, 'sorted by time');
  assert.ok(r.bars.every((b) => b.t >= r.pmStart && b.t <= r.now));
  const forming = r.bars.filter((b) => b.forming);
  assert.ok(forming.length <= 1 && (!forming.length || forming[0] === r.bars.at(-1)), 'only the last bar can be forming');
  // The chart's PM VWAP is the same number the entry gate shows for this symbol.
  const m = computeMetrics({ bars: await p.getMinuteBars('DMRB', r.pmStart, r.now), now: r.now, pmStart: r.pmStart, open: r.open });
  const lastPm = r.bars.filter((b) => b.t < r.open).length - 1;
  assert.ok(Math.abs(r.vwap[lastPm] - m.pmVwap) < 1e-4);
  assert.deepEqual(await intradayBars(p, 'NOPE').then((x) => x.bars), []);
});
