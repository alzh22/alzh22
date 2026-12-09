import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import * as tws from '../src/ibkr/tws.js';
import { quality, lockOnData, qualityOf } from '../src/quality.js';
import { evaluate } from '../src/scanner.js';
import { evaluateGate } from '../src/gate.js';
import { ExitManager } from '../src/exits.js';
import { AlpacaDataProvider } from '../src/providers/alpaca.js';
import { IbkrProvider } from '../src/providers/ibkr.js';
import { DEFAULT_SETTINGS } from '../src/store.js';
import { cleanSetup } from '../src/setup.js';
import { etDateStr, sessionTimes } from '../src/time.js';

// ---------- TWS protocol: byte-exact against IBKR's official client (TWS API 10.52, server v200) ----------
const AAPL = { conId: 265598, symbol: 'AAPL', secType: 'STK', exchange: 'SMART', primaryExchange: 'NASDAQ', currency: 'USD' };
const OFFICIAL = [
  ['handshake', tws.handshake(), 'QVBJAAAAAAl2MTAwLi4yMDA='],
  ['startApi', tws.startApi(37), 'AAAACTcxADIAMzcAAA=='],
  ['reqMarketDataType', tws.reqMarketDataType(1), 'AAAABzU5ADEAMQA='],
  ['reqMktData', tws.reqMktData(1001, AAPL), 'AAAAOTEAMTEAMTAwMQAyNjU1OTgAQUFQTABTVEsAAAAAAFNNQVJUAE5BU0RBUQBVU0QAAAAwAAAwADAAAA=='],
  ['cancelMktData', tws.cancelMktData(1001), 'AAAACTIAMgAxMDAxAA=='],
  [
    'reqHistoricalData keepUpToDate',
    tws.reqHistoricalData(1002, AAPL, { duration: '1 D', barSize: '1 min', keepUpToDate: true }),
    'AAAASjIwADEwMDIAMjY1NTk4AEFBUEwAU1RLAAAAAABTTUFSVABOQVNEQVEAVVNEAAAAMAAAMSBtaW4AMSBEADAAVFJBREVTADIAMQAA',
  ],
  [
    'reqHistoricalData history',
    tws.reqHistoricalData(1003, AAPL, { endDateTime: '20261209 04:00:00 US/Eastern', duration: '7 D', barSize: '1 min' }),
    'AAAAZjIwADEwMDMAMjY1NTk4AEFBUEwAU1RLAAAAAABTTUFSVABOQVNEQVEAVVNEAAAAMAAyMDI2MTIwOSAwNDowMDowMCBVUy9FYXN0ZXJuADEgbWluADcgRAAwAFRSQURFUwAyADAAAA==',
  ],
  ['cancelHistoricalData', tws.cancelHistoricalData(1002), 'AAAACjI1ADEAMTAwMgA='],
  [
    'reqScannerSubscription',
    tws.reqScannerSubscription(1004, { numberOfRows: 50, scanCode: 'TOP_PERC_GAIN', abovePrice: 1, belowPrice: 100 }),
    'AAAARjIyADEwMDQANTAAU1RLAFNUSy5VUy5NQUpPUgBUT1BfUEVSQ19HQUlOADEuMAAxMDAuMAAAAAAAAAAAAAAAADAAAAAAAAA=',
  ],
  ['cancelScannerSubscription', tws.cancelScannerSubscription(1004), 'AAAACjIzADEAMTAwNAA='],
];

test('TWS requests are byte-identical to the official IBKR client', () => {
  for (const [name, ours, official] of OFFICIAL) assert.equal(ours.toString('base64'), official, name);
});

test('TWS decoding: ticks, errors (unicode), scanner rows, bars and live bar updates', () => {
  const dec = (fields) => tws.decodeMessage(tws.splitFields(Buffer.from(`${fields.join('\0')}\0`)), 200);
  assert.deepEqual(dec(['1', '6', '1001', '4', '187.26', '5', '0']), { type: 'tickPrice', reqId: 1001, tickType: 4, price: 187.26, size: 5, attrMask: 0 });
  assert.equal(dec(['2', '6', '1001', '8', '1234567']).size, 1234567);
  assert.equal(dec(['58', '1', '1001', '3']).marketDataType, 3);
  const e = dec(['4', '1002', '162', 'caf\\u00e9', '', '1765281600000']);
  assert.deepEqual([e.reqId, e.code, e.message], [1002, 162, 'café']);
  const s = dec(['20', '3', '1004', '1', '0', '265598', 'AAPL', 'STK', '', '0', '', 'SMART', 'USD', 'AAPL', 'NMS', 'NMS', '', '', '', '']);
  assert.deepEqual([s.items[0].symbol, s.items[0].conId, s.items[0].marketName], ['AAPL', 265598, 'NMS']);
  const h = dec(['17', '1002', '1', '1765278000', '10.5', '10.9', '10.4', '10.8', '120300', '10.66', '412']);
  assert.deepEqual(h.bars[0], { date: '1765278000', o: 10.5, h: 10.9, l: 10.4, c: 10.8, v: 120300, wap: 10.66, count: 412 });
  assert.equal(h.ended, false); // server v200 sends a separate HISTORICAL_DATA_END
  const u = dec(['90', '1002', '-1', '1765278060', '10.8', '11.15', '11.2', '10.7', '10.97', '99000']);
  assert.deepEqual([u.bar.o, u.bar.c, u.bar.h, u.bar.l, u.bar.v], [10.8, 11.15, 11.2, 10.7, 99000]); // open, close, high, low order
  assert.equal(tws.barTime('1765278000'), 1765278000000);
});

// ---------- data-quality lock (entry gate checks unchanged) ----------
const MIN = 60_000;
const S = { ...DEFAULT_SETTINGS };
const goodRow = {
  symbol: 'GOOD', type: 'CS', exchange: 'nasdaq', price: 10, changePct: 20, pmVol: 2e6, rvol: 3,
  spreadPct: 0.2, breakout: true, priorPmHigh: 9.9, lastBar: { c: 10 }, distVwapPct: 2, pmVwap: 9.8, volAccel: 2,
};
const fakeStore = {
  symbolDay: () => ({ catalyst: { status: 'verified' }, plan: { entry: 10, stop: 9.5, target: 11.5 } }),
  getHalal: () => 'halal',
};

test('quality: only real-time consolidated (or simulated demo) data is decision-grade', () => {
  assert.equal(quality('ok', { source: 'x' }).decisionGrade, true);
  assert.equal(quality('simulated', { source: 'demo' }).decisionGrade, true);
  for (const st of ['partial', 'delayed', 'verifying', 'unavailable']) assert.equal(quality(st, { source: 'x' }).decisionGrade, false, st);
  assert.equal(qualityOf({ name: 'legacy' }).decisionGrade, true); // test doubles without dataQuality()
});

test('evaluate: same row qualifies on real-time data, is locked on partial or delayed data', () => {
  const base = { now: 0, date: '2026-12-09', session: 'premarket', rows: [goodRow], scanned: 1, warnings: [] };
  const ok = evaluate({ ...base, quality: quality('ok', { source: 'alpaca' }) }, { store: fakeStore, settings: S });
  assert.equal(ok.qualified.length, 1, ok.watchlist[0]?.gate.statusText);
  for (const st of ['partial', 'delayed']) {
    const q = quality(st, { source: 'alpaca', feed: 'IEX', reason: 'test' });
    const r = evaluate({ ...base, quality: q }, { store: fakeStore, settings: S });
    assert.equal(r.qualified.length, 0);
    const g = r.watchlist[0].gate;
    assert.equal(g.qualified, false);
    assert.equal(g.action, 'WAIT');
    assert.equal(g.cleared, g.total); // all 7 checks still pass — only the data lock blocks
    assert.match(g.statusText, /DATA LOCK/);
    assert.match(r.warnings[0], new RegExp(`DATA ${q.label}`));
  }
  // excluded rows keep their EXCLUDE action under the lock
  const etf = lockOnData(evaluateGate({ ...goodRow, type: 'ETF' }, { settings: S, halal: 'halal', catalyst: { status: 'verified' } }), quality('partial', { source: 'x' }));
  assert.equal(etf.action, 'EXCLUDE');
});

test('auto exits pause on non-decision-grade data and resume on real-time data', async () => {
  const store = { state: {}, save() {}, getSettings: () => ({ autoExits: true }) };
  const closed = [];
  const broker = { getPosition: async (s) => ({ symbol: s, qty: 100 }), closePosition: async (s, limit) => closed.push({ s, limit }) };
  let q = quality('delayed', { source: 'polygon', reason: '15 min late' });
  const provider = { getQuote: async () => ({ price: 9, bid: 8.99 }), now: () => 0, dataQuality: () => q };
  const m = new ExitManager({ store, provider, broker, sessionOf: () => 'premarket', log: () => {} });
  m.track({ symbol: 'AAA', stop: 9.5, target: 11 });
  assert.deepEqual(await m.tick(), []);
  assert.match(m.list()[0].paused, /DELAYED/);
  q = quality('ok', { source: 'alpaca' });
  const acts = await m.tick();
  assert.equal(acts[0].reason, 'stop');
  assert.equal(m.list()[0].paused, undefined);
});

test('setup keeps the saved data source and broker; explicit choice wins; inputs validated', () => {
  const saved = { DATA_PROVIDER: 'polygon', POLYGON_API_KEY: 'p'.repeat(32), ALPACA_KEY_ID: 'K'.repeat(26), ALPACA_SECRET_KEY: 'S'.repeat(43) };
  assert.deepEqual([cleanSetup({}, saved).DATA_PROVIDER, cleanSetup({}, saved).BROKER], ['polygon', 'alpaca']);
  assert.equal(cleanSetup({ dataProvider: 'ibkr', ibkrPort: '7497' }, saved).IBKR_PORT, '7497');
  assert.equal(cleanSetup({ dataProvider: 'ibkr' }, saved).BROKER, 'alpaca'); // execution stays at Alpaca
  assert.throws(() => cleanSetup({ dataProvider: 'alpaca' }, {}), /Alpaca/);
  assert.throws(() => cleanSetup({ ibkrHost: 'x\ny' }, saved));
  assert.throws(() => cleanSetup({ ibkrPort: '70000' }, saved));
  assert.equal('ALPACA_LIVE' in cleanSetup({ ALPACA_LIVE: 'true' }, saved), false);
});

// ---------- Alpaca data provider (mocked HTTP) ----------
function mockAlpaca({ sip = false } = {}) {
  const now = Date.now();
  const today = etDateStr(now);
  const { pmStart } = sessionTimes(today);
  const iso = (ms) => new Date(ms).toISOString();
  const yesterdayMidnight = iso(Date.parse(`${today}T05:00:00Z`) - 86400000);
  const calls = [];
  const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => null } });
  const fetchImpl = async (url) => {
    const u = new URL(url);
    calls.push(`${u.pathname}?feed=${u.searchParams.get('feed') || ''}`);
    if (u.pathname === '/v2/stocks/quotes/latest') return sip ? json({ quotes: {} }) : json({ message: 'subscription does not permit querying recent SIP data' }, 403);
    if (u.pathname === '/v2/assets') return json([{ symbol: 'GAP', exchange: 'NASDAQ', tradable: true, name: 'Gap Up Inc' }, { symbol: 'FLAT', exchange: 'NYSE', tradable: true, name: 'Flat Co' }]);
    if (u.pathname === '/v2/stocks/snapshots') {
      return json({
        GAP: { latestTrade: { t: iso(now - 5000), p: 12 }, latestQuote: { t: iso(now - 2000), bp: 11.98, ap: 12.02 }, dailyBar: { t: yesterdayMidnight, c: 10, v: 5e6 }, prevDailyBar: { t: yesterdayMidnight, c: 9 } },
        FLAT: { latestTrade: { t: iso(now - 86400000), p: 50 }, dailyBar: { t: yesterdayMidnight, c: 50 } },
      });
    }
    if (u.pathname === '/v2/stocks/bars') {
      return json({ bars: { GAP: [0, 1, 2].map((i) => ({ t: iso(pmStart + i * MIN), o: 11, h: 12, l: 11, c: 12, v: 400000, vw: 11.5 })) }, next_page_token: null });
    }
    return json({ message: 'not found' }, 404);
  };
  return { fetchImpl, calls };
}

test('Alpaca data: free plan → IEX (partial, locked); prevClose from the last daily bar; premarket volume from bars', async () => {
  const { fetchImpl, calls } = mockAlpaca({ sip: false });
  const p = new AlpacaDataProvider({ key: 'k'.repeat(20), secret: 's'.repeat(40), store: {}, fetchImpl });
  const cands = await p.getCandidates(Date.now(), S);
  const gap = cands.find((c) => c.symbol === 'GAP');
  assert.equal(gap.prevClose, 10); // daily bar is yesterday's → it is the previous close
  assert.equal(Math.round(gap.changePct), 20);
  assert.equal(gap.dayVol, 1_200_000);
  assert.deepEqual([gap.bid, gap.ask], [11.98, 12.02]);
  assert.equal(cands.find((c) => c.symbol === 'FLAT').price, null); // no trade today → no move
  assert.ok(calls.includes('/v2/stocks/snapshots?feed=iex'));
  const q = p.dataQuality();
  assert.deepEqual([q.status, q.feed, q.decisionGrade], ['partial', 'IEX', false]);
});

test('Alpaca data: SIP plan → decision-grade; delayed SIP → view only', async () => {
  const a = mockAlpaca({ sip: true });
  const p = new AlpacaDataProvider({ key: 'k'.repeat(20), secret: 's'.repeat(40), store: {}, fetchImpl: a.fetchImpl });
  await p.getCandidates(Date.now(), S);
  assert.equal(p.dataQuality().decisionGrade, true);
  assert.ok(a.calls.includes('/v2/stocks/snapshots?feed=sip'));
  const d = mockAlpaca({ sip: false });
  const p2 = new AlpacaDataProvider({ key: 'k'.repeat(20), secret: 's'.repeat(40), feed: 'delayed_sip', store: {}, fetchImpl: d.fetchImpl });
  await p2.getCandidates(Date.now(), S);
  assert.ok(d.calls.includes('/v2/stocks/snapshots?feed=delayed_sip'));
  assert.deepEqual([p2.dataQuality().status, p2.dataQuality().decisionGrade], ['delayed', false]);
});

// ---------- IBKR provider against a fake TWS (socket protocol, server v200) ----------
function fakeTws({ mdType = 1, volumeRatio = 1, overnightBars = 0 } = {}) {
  const today = etDateStr(Date.now());
  const { pmStart } = sessionTimes(today);
  const BAR_VOL = 30_000;
  const BARS = 3;
  const histReqs = []; // { end, barSize, duration } of every historical-data request
  const seen = { mktData: 0, scanner: 0 };
  const socks = new Set();
  const frame = (...f) => {
    const body = Buffer.from(`${f.join('\0')}\0`);
    const h = Buffer.alloc(4);
    h.writeUInt32BE(body.length);
    return Buffer.concat([h, body]);
  };
  const server = net.createServer((sock) => {
    socks.add(sock);
    let buf = Buffer.alloc(0);
    let shook = false;
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (!shook) {
        if (buf.length < 4 || buf.subarray(0, 4).toString() !== 'API\0') return;
        buf = buf.subarray(4);
      }
      const { frames, rest } = tws.readFrames(buf);
      buf = rest;
      for (const fr of frames) {
        if (!shook) {
          shook = true;
          sock.write(frame('200', '20261209 06:00:00 EST'));
          continue;
        }
        const f = tws.splitFields(fr);
        const id = Number(f[0]);
        if (id === 71) sock.write(Buffer.concat([frame('15', '1', 'DU0000001'), frame('9', '1', '1')]));
        if (id === 22) {
          seen.scanner++;
          const reqId = f[1];
          sock.write(frame('20', '3', reqId, '1', '0', '4321', 'GAP', 'STK', '', '0', '', 'SMART', 'USD', 'GAP', 'NMS', 'NMS', '', '', '', ''));
        }
        if (id === 1) {
          seen.mktData++;
          const reqId = f[2];
          const vol = String(BAR_VOL * (BARS + overnightBars) * volumeRatio);
          const out = [frame('58', '1', reqId, String(mdType))];
          // TWS 10.x without a subscription: warning 2186, then delayed ticks
          if (mdType !== 1) out.push(frame('4', reqId, '2186', 'Warning: Requested real-time market data requires additional subscription for API. You elected to receive delayed market data instead.', ''));
          if (mdType === 1) out.push(frame('1', '6', reqId, '1', '11.99', '100', '0'), frame('1', '6', reqId, '2', '12.01', '100', '0'), frame('1', '6', reqId, '4', '12', '100', '0'), frame('1', '6', reqId, '9', '10', '0', '0'));
          else out.push(frame('1', '6', reqId, '68', '12', '100', '0'), frame('1', '6', reqId, '75', '10', '0', '0'));
          out.push(frame('2', '6', reqId, '8', vol));
          sock.write(Buffer.concat(out));
        }
        if (id === 20) {
          const reqId = f[1];
          histReqs.push({ end: f[15], barSize: f[16], duration: f[17] });
          const bars = [];
          const overnightStart = pmStart - 6 * 60 * MIN; // 22:00 ET the evening before (IBKR overnight session)
          for (let i = 0; i < overnightBars; i++) bars.push(String((overnightStart + i * MIN) / 1000), '11', '12', '11', '12', String(BAR_VOL), '11.5', '10');
          for (let i = 0; i < BARS; i++) bars.push(String((pmStart + i * MIN) / 1000), '11', '12', '11', '12', String(BAR_VOL), '11.5', '10');
          sock.write(Buffer.concat([frame('17', reqId, String(BARS + overnightBars), ...bars), frame('108', reqId, 'start', 'end')]));
        }
      }
    });
    sock.on('error', () => {});
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, pmStart, histReqs, seen, push: (...f) => socks.forEach((x) => x.write(frame(...f))) })));
}

async function ibkrRun(opts) {
  const { server, port, pmStart } = await fakeTws(opts);
  const p = new IbkrProvider({ host: '127.0.0.1', port, clientId: 5, store: {}, reference: null });
  try {
    const cands = await p.getCandidates(Date.now(), S);
    if (opts.mdType === 1) await p.getMinuteBars('GAP', pmStart, pmStart + 10 * MIN);
    return { cands, q: p.dataQuality() };
  } finally {
    p.close();
    server.close();
  }
}

test('IBKR: real-time consolidated data → candidates + verified decision-grade quality', async () => {
  const { cands, q } = await ibkrRun({ mdType: 1, volumeRatio: 1 });
  assert.deepEqual(
    [cands[0].symbol, cands[0].price, cands[0].prevClose, Math.round(cands[0].changePct), cands[0].bid, cands[0].ask],
    ['GAP', 12, 10, 20, 11.99, 12.01],
  );
  assert.equal(q.status, 'ok', q.reason);
  assert.equal(q.decisionGrade, true);
});

test('IBKR: consolidated feed as measured on a live TWS (streaming 1.6× history, overnight session) → verified', async () => {
  const { q } = await ibkrRun({ mdType: 1, volumeRatio: 1.6, overnightBars: 2 });
  assert.equal(q.status, 'ok', q.reason);
});

test('IBKR: non-consolidated (free Cboe One/IEX) feed → partial, locked', async () => {
  const { q } = await ibkrRun({ mdType: 1, volumeRatio: 0.2, overnightBars: 2 });
  assert.equal(q.status, 'partial', q.reason);
  assert.equal(q.decisionGrade, false);
});

test('IBKR: delayed data → delayed, locked', async () => {
  const { q } = await ibkrRun({ mdType: 3 });
  assert.equal(q.status, 'delayed', q.reason);
  assert.equal(q.decisionGrade, false);
});

test('IBKR: RVOL history asks for one extra day (IBKR counts today\'s overnight session as a day)', async () => {
  const { server, port, histReqs } = await fakeTws({ mdType: 1 });
  const p = new IbkrProvider({ host: '127.0.0.1', port, clientId: 5, store: {}, reference: null });
  try {
    await p.getHistPmVolumes('GAP', Date.now(), 5);
    const r = histReqs.find((x) => x.end.endsWith('04:00:00 US/Eastern'));
    assert.deepEqual([r?.duration, r?.barSize], ['6 D', '1 min']);
  } finally {
    p.close();
    server.close();
  }
});

const until = async (fn, ms = 2000) => {
  for (const end = Date.now() + ms; !fn() && Date.now() < end; ) await new Promise((r) => setTimeout(r, 10));
};

test('IBKR: TWS drops and restores the server link with "data lost" (1101) → no frozen prices, everything re-requested', async () => {
  const { server, port, pmStart, seen, push } = await fakeTws({ mdType: 1 });
  const p = new IbkrProvider({ host: '127.0.0.1', port, clientId: 5, store: {}, reference: null });
  const q = () => p.dataQuality().status;
  try {
    await p.getCandidates(Date.now(), S);
    await p.getMinuteBars('GAP', pmStart, pmStart + 10 * MIN);
    assert.equal(q(), 'ok');
    push('4', '-1', '2110', 'Connectivity between Trader Workstation and server is broken. It will be restored automatically.', '');
    await until(() => q() === 'unavailable');
    assert.match(p.dataQuality().reason, /Existing session detected/);
    push('4', '-1', '1101', 'Connectivity between IB and Trader Workstation has been restored - data lost.', '');
    await until(() => q() !== 'unavailable');
    assert.equal(q(), 'verifying'); // the old (frozen) quotes are gone, nothing is trusted yet
    await p.getCandidates(Date.now(), S);
    await p.getMinuteBars('GAP', pmStart, pmStart + 10 * MIN);
    assert.deepEqual([seen.scanner, seen.mktData, q()], [2, 2, 'ok']); // scanner + quote re-requested, re-verified
  } finally {
    p.close();
    server.close();
  }
});

test('IBKR: a broken US stock data farm locks the data until TWS reports it back', async () => {
  const { server, port, pmStart, push } = await fakeTws({ mdType: 1 });
  const p = new IbkrProvider({ host: '127.0.0.1', port, clientId: 5, store: {}, reference: null });
  const q = () => p.dataQuality();
  try {
    await p.getCandidates(Date.now(), S);
    await p.getMinuteBars('GAP', pmStart, pmStart + 10 * MIN);
    push('4', '-1', '2103', 'Market data farm connection is broken:cashfarm', ''); // FX farm: irrelevant
    push('4', '-1', '2103', 'Market data farm connection is broken:usfarm.nj', '');
    await until(() => q().status === 'unavailable');
    assert.match(q().reason, /usfarm\.nj/);
    assert.doesNotMatch(q().reason, /cashfarm/);
    push('4', '-1', '2108', 'Market data farm connection is inactive but should be available upon demand.usfarm.nj', '');
    await until(() => q().status === 'ok');
    assert.equal(q().status, 'ok');
    push('4', '-1', '2105', 'HMDS data farm connection is broken:ushmds', '');
    await until(() => q().status === 'unavailable');
    push('4', '-1', '1102', 'Connectivity between IB and Trader Workstation has been restored - data maintained. All data farms are connected: usfarm; ushmds.', '');
    await until(() => q().status === 'ok');
    assert.equal(q().status, 'ok');
  } finally {
    p.close();
    server.close();
  }
});

test('IBKR: TWS not running → unavailable with a clear message', async () => {
  const srv = net.createServer();
  const port = await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
  srv.close(); // nothing listens there now
  const p = new IbkrProvider({ host: '127.0.0.1', port, clientId: 5, store: {} });
  await assert.rejects(p.getCandidates(Date.now(), S), /not listening/);
  assert.equal(p.dataQuality().status, 'unavailable');
});
