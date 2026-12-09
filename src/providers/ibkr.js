// Market data from Interactive Brokers through TWS or IB Gateway (socket API). MARKET DATA ONLY —
// this app never sends orders to IBKR (set the TWS API to "Read-Only" for extra safety).
// Needs TWS / IB Gateway running and logged in, with
//   Edit → Global Configuration → API → Settings → "Enable ActiveX and Socket Clients".
// Real-time consolidated US stock data needs the Level-1 subscriptions NYSE (Network A/CTA),
// NYSE American/Arca (Network B) and NASDAQ (Network C/UTP). Without them IBKR sends delayed or
// non-consolidated data — the quality report below detects that and the app keeps buying locked.
import { etDateStr, prevWeekdays, sessionTimes } from '../time.js';
import { cumulativeVolume } from '../metrics.js';
import { quality } from '../quality.js';
import * as tws from '../ibkr/tws.js';

const PORTS = [7497, 7496, 4002, 4001]; // TWS paper, TWS live, IB Gateway paper, IB Gateway live
const SCAN_ROWS = 50; // IBKR's maximum rows per scanner subscription
const MAX_LINES = 70; // streaming quotes kept open (IBKR allows 100 market data lines by default)
const IDLE_MS = 5 * 60_000; // unused subscriptions are cancelled after this
const HIST_GAP_MS = 400; // spacing between historical-data requests (IBKR pacing)
const QUOTE_WAIT_MS = 2000;
const BARS_WAIT_MS = 10_000;
const HIST_WAIT_MS = 30_000;
const RETRY_FAILED_MS = 60_000;
const MIN_VERIFY_VOLUME = 20_000; // shares traded today before the consolidation check is trusted

// Informational TWS messages (market data farm OK, etc.)
const INFO_CODES = new Set([2100, 2104, 2106, 2107, 2108, 2119, 2150, 2158, 2168, 2169, 2174, 2176]);
// "Not subscribed" / "displaying delayed data" family. 2186 is what TWS 10.x sends when real-time
// data needs a subscription: "…You elected to receive delayed market data instead."
const NOT_SUBSCRIBED = new Set([354, 2186, 10089, 10090, 10167, 10168, 10186, 10197]);
const DELAYED_INSTEAD = new Set([2186, 10167]);
const DELAYED_TICKS = new Set([tws.TICK.DELAYED_BID, tws.TICK.DELAYED_ASK, tws.TICK.DELAYED_LAST, tws.TICK.DELAYED_CLOSE]);
// Data-farm status: TWS reports every farm on connect and on each change, e.g. "Market data farm connection is
// broken:usfarm.nj" (seen live during a session drop) or "...inactive but should be available upon demand.usfarm".
// Only the farms carrying US stock quotes (usfarm*) and bars (ushmds*) matter; while one is broken its data is frozen.
const FARM_BROKEN = new Set([2103, 2105]);
const FARM_OK = new Set([2104, 2106, 2107, 2108]);
const US_STOCK_FARM = /\b(?:usfarm|ushmds)(?:\.\w+)?(?=\s*$)/;
const US_STOCK_FARM_NAME = /^(?:usfarm|ushmds)(?:\.\w+)?$/;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const appSymbol = (ib) => ib.trim().replace(/ +/g, '.'); // "BRK B" → "BRK.B"
const ibSymbol = (sym) => sym.replace(/\./g, ' ');

function toBar(x) {
  return { t: tws.barTime(x.date), o: x.o, h: x.h, l: x.l, c: x.c, v: x.v > 0 ? x.v : 0, vw: x.wap > 0 ? x.wap : null };
}

export class IbkrProvider {
  constructor({ host = '127.0.0.1', port = 0, clientId = 23, store, reference, news, scanCode = 'TOP_PERC_GAIN', clientFactory }) {
    this.host = host;
    this.ports = port ? [port] : PORTS;
    this.clientId = clientId;
    this.store = store;
    this.reference = reference;
    this.newsSource = news;
    this.scanCode = scanCode;
    this.clientFactory = clientFactory || ((opts) => new tws.TwsClient(opts));
    this.name = 'ibkr';
    this.isDemo = false;
    this.client = null;
    this.port = null;
    this.connecting = null;
    this.lastConnectError = null;
    this.retryAt = 0;
    this.byReq = new Map(); // reqId -> subscription record
    this.quotes = new Map(); // sym -> streaming quote record
    this.bars = new Map(); // sym -> today's 1-min bars (keepUpToDate)
    this.hist = new Map(); // `${sym}|${date}` -> Map(day -> bars)
    this.contracts = new Map(); // sym -> { conId, ib }
    this.scan = null;
    this.histQueue = Promise.resolve();
    this.lastHistAt = 0;
    this.delayedSeen = false;
    this.notSubscribed = null;
    this.connectivityLost = false;
    this.downFarms = new Set(); // US stock data farms TWS currently reports as broken
    this.lastScanError = null;
  }

  now() {
    return Date.now();
  }

  // ---------- connection ----------
  async ensureConnected() {
    if (this.client?.ready) return this.client;
    if (this.connecting) return this.connecting;
    if (Date.now() < this.retryAt) throw new Error(this.lastConnectError || 'Not connected to TWS / IB Gateway');
    this.connecting = this.connectAny().finally(() => (this.connecting = null));
    return this.connecting;
  }

  async connectAny() {
    let lastErr = null;
    for (const port of this.ports) {
      const c = this.clientFactory({ host: this.host, port, clientId: this.clientId });
      c.on('message', (m) => this.onMessage(m));
      c.on('disconnected', (why) => this.onDisconnect(c, why));
      try {
        await c.connect();
      } catch (e) {
        lastErr = e;
        continue;
      }
      this.client = c;
      this.port = port;
      this.lastConnectError = null;
      this.connectivityLost = false;
      this.downFarms.clear();
      this.delayedSeen = false;
      this.notSubscribed = null;
      c.send(tws.reqMarketDataType(1)); // real-time only — never ask TWS for delayed data
      return c;
    }
    const notRunning = this.ports.length > 1 && /not listening/.test(lastErr?.message || '');
    this.lastConnectError = notRunning
      ? `TWS / IB Gateway is not running on ${this.host} (tried ports ${this.ports.join(', ')}) — open TWS, log in, and enable API socket clients`
      : lastErr?.message || 'Could not connect to TWS';
    this.retryAt = Date.now() + 10_000;
    throw new Error(this.lastConnectError);
  }

  onDisconnect(c, why) {
    if (c !== this.client) return;
    this.client = null;
    this.lastConnectError = why || 'TWS connection closed';
    this.retryAt = Date.now() + 5000;
    for (const rec of this.byReq.values()) if (rec.waiters) this.finish(rec, new Error('TWS disconnected'));
    this.byReq.clear();
    this.quotes.clear();
    this.bars.clear();
    this.scan = null;
  }

  /** TWS dropped every market-data subscription (1101). Cancel what we hold (harmless if already gone) and forget it,
   *  so the next scan subscribes afresh; the feed is re-verified ("verifying" until new real-time quotes arrive). */
  resetSubscriptions() {
    const send = (msg) => {
      try {
        this.client?.send(msg);
      } catch {
        /* disconnected meanwhile */
      }
    };
    for (const q of this.quotes.values()) send(tws.cancelMktData(q.reqId));
    for (const b of this.bars.values()) if (!b.error) send(tws.cancelHistoricalData(b.reqId));
    if (this.scan && !this.scan.error) send(tws.cancelScannerSubscription(this.scan.reqId));
    for (const rec of this.byReq.values()) if (rec.waiters) this.finish(rec, new Error('TWS dropped market data (1101) — re-requesting'));
    this.byReq.clear();
    this.quotes.clear();
    this.bars.clear();
    this.scan = null;
    this.delayedSeen = false;
    this.notSubscribed = null;
    send(tws.reqMarketDataType(1));
  }

  close() {
    const c = this.client;
    this.client = null;
    c?.close();
  }

  // ---------- incoming messages ----------
  onMessage(m) {
    const rec = m.reqId != null ? this.byReq.get(m.reqId) : null;
    switch (m.type) {
      case 'tickPrice': {
        if (rec?.kind !== 'quote') return;
        const p = m.price > 0 ? m.price : null;
        if (m.tickType === tws.TICK.BID) rec.bid = p;
        else if (m.tickType === tws.TICK.ASK) rec.ask = p;
        else if (m.tickType === tws.TICK.LAST) rec.last = p;
        else if (m.tickType === tws.TICK.CLOSE) rec.close = p;
        else if (DELAYED_TICKS.has(m.tickType)) {
          rec.delayed = true;
          this.delayedSeen = true;
        }
        rec.at = Date.now();
        return;
      }
      case 'tickSize':
        if (rec?.kind === 'quote' && m.tickType === tws.TICK.VOLUME) rec.volume = m.size;
        return;
      case 'marketDataType':
        if (rec?.kind === 'quote') rec.mdType = m.marketDataType;
        if (m.marketDataType !== 1) this.delayedSeen = true;
        return;
      case 'scannerData':
        if (rec?.kind === 'scan') {
          rec.items = m.items.filter((i) => i.secType === 'STK' && (i.currency || 'USD') === 'USD' && i.symbol);
          rec.at = Date.now();
          this.lastScanError = null;
        }
        return;
      case 'historicalData':
        if (rec?.kind === 'bars' || rec?.kind === 'hist') {
          for (const x of m.bars) {
            const b = toBar(x);
            if (b.t != null) rec.bars.push(b);
          }
          if (m.ended) this.finish(rec);
        }
        return;
      case 'historicalDataEnd':
        if (rec?.kind === 'bars' || rec?.kind === 'hist') this.finish(rec);
        return;
      case 'historicalDataUpdate': {
        if (rec?.kind !== 'bars') return;
        const b = toBar(m.bar);
        if (b.t == null) return;
        const last = rec.bars.at(-1);
        if (last && last.t === b.t) rec.bars[rec.bars.length - 1] = b;
        else if (!last || b.t > last.t) rec.bars.push(b);
        return;
      }
      case 'error':
        return this.onError(m, rec);
      default:
    }
  }

  onError(m, rec) {
    const code = m.code;
    if (FARM_BROKEN.has(code) || FARM_OK.has(code)) {
      const farm = US_STOCK_FARM.exec(m.message || '')?.[0];
      if (farm && FARM_BROKEN.has(code)) this.downFarms.add(farm);
      else if (farm) this.downFarms.delete(farm);
      return;
    }
    if (INFO_CODES.has(code) || code === 366) return;
    if (code === 1100 || code === 2110) {
      this.connectivityLost = true;
      return;
    }
    if (code === 1101 || code === 1102) {
      // Back on the IBKR servers. Keep only the US stock farms the message still lists as "not connected".
      this.connectivityLost = false;
      const notConnected = /not connected:\s*(.*)$/i.exec(m.message || '')?.[1] || '';
      this.downFarms = new Set(notConnected.split(/[\s,;]+/).filter((f) => US_STOCK_FARM_NAME.test(f)));
      // 1101 = "restored — data lost": TWS dropped every market-data subscription. Without re-requesting
      // them the app would keep showing the last prices as if they were live.
      if (code === 1101) this.resetSubscriptions();
      return;
    }
    if (NOT_SUBSCRIBED.has(code)) {
      this.notSubscribed = `${code} ${m.message}`;
      if (DELAYED_INSTEAD.has(code)) this.delayedSeen = true;
    }
    if (!rec) return;
    rec.error = `IBKR ${code}: ${m.message}`;
    if (rec.kind === 'scan') {
      this.lastScanError = rec.error;
      rec.failedAt = Date.now();
    }
    if (rec.kind === 'bars' || rec.kind === 'hist') this.finish(rec, new Error(rec.error));
  }

  // ---------- requests ----------
  contractFor(sym) {
    const k = this.contracts.get(sym);
    return { conId: k?.conId || 0, symbol: k?.ib || ibSymbol(sym), exchange: 'SMART', currency: 'USD' };
  }

  queueHist(send) {
    this.histQueue = this.histQueue.then(async () => {
      const wait = this.lastHistAt + HIST_GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastHistAt = Date.now();
      try {
        send();
      } catch {
        /* disconnected meanwhile */
      }
    });
    return this.histQueue;
  }

  finish(rec, err) {
    if (err) {
      rec.error = err.message;
      rec.failedAt = Date.now();
    } else rec.ready = true;
    const waiters = rec.waiters || [];
    rec.waiters = [];
    for (const w of waiters) w(err);
  }

  wait(rec, ms, what) {
    if (rec.ready) return Promise.resolve();
    if (rec.error) return Promise.reject(new Error(rec.error));
    return new Promise((resolve, reject) => {
      const done = (err) => {
        clearTimeout(timer);
        rec.waiters = (rec.waiters || []).filter((w) => w !== done);
        if (err) reject(err);
        else resolve();
      };
      const timer = setTimeout(() => done(new Error(`IBKR did not answer the ${what} request in time`)), ms);
      rec.waiters = [...(rec.waiters || []), done];
    });
  }

  async waitFor(cond, ms) {
    const end = Date.now() + ms;
    while (!cond() && Date.now() < end) await sleep(50);
  }

  subscribeQuote(sym) {
    let q = this.quotes.get(sym);
    if (q) {
      q.usedAt = Date.now();
      return q;
    }
    if (this.quotes.size >= MAX_LINES) this.dropIdle(true);
    const reqId = this.client.newId();
    q = { kind: 'quote', reqId, symbol: sym, bid: null, ask: null, last: null, close: null, volume: null, mdType: null, delayed: false, at: 0, usedAt: Date.now(), error: null };
    this.quotes.set(sym, q);
    this.byReq.set(reqId, q);
    this.client.send(tws.reqMktData(reqId, this.contractFor(sym)));
    return q;
  }

  subscribeBars(sym) {
    let b = this.bars.get(sym);
    if (b && b.error && Date.now() - b.failedAt > RETRY_FAILED_MS) {
      this.byReq.delete(b.reqId);
      this.bars.delete(sym);
      b = null;
    }
    if (b) {
      b.usedAt = Date.now();
      return b;
    }
    const reqId = this.client.newId();
    b = { kind: 'bars', reqId, symbol: sym, bars: [], ready: false, error: null, waiters: [], usedAt: Date.now() };
    this.bars.set(sym, b);
    this.byReq.set(reqId, b);
    const contract = this.contractFor(sym);
    this.queueHist(() =>
      this.client.send(
        tws.reqHistoricalData(reqId, contract, { duration: '1 D', barSize: '1 min', whatToShow: 'TRADES', useRTH: 0, formatDate: 2, keepUpToDate: true }),
      ),
    );
    return b;
  }

  /** Cancel quotes / bar subscriptions nobody used recently (or the oldest quote when full). */
  dropIdle(force = false) {
    const now = Date.now();
    const quotes = [...this.quotes.values()].sort((a, b) => a.usedAt - b.usedAt);
    for (const q of quotes) {
      if (!(force && q === quotes[0]) && now - q.usedAt < IDLE_MS) continue;
      try {
        this.client?.send(tws.cancelMktData(q.reqId));
      } catch {
        /* ignore */
      }
      this.quotes.delete(q.symbol);
      this.byReq.delete(q.reqId);
    }
    for (const b of [...this.bars.values()]) {
      if (now - b.usedAt < IDLE_MS) continue;
      try {
        if (!b.error) this.client?.send(tws.cancelHistoricalData(b.reqId));
      } catch {
        /* ignore */
      }
      this.bars.delete(b.symbol);
      this.byReq.delete(b.reqId);
    }
  }

  ensureScanner(s) {
    const params = { numberOfRows: SCAN_ROWS, scanCode: this.scanCode, abovePrice: s.minPrice ?? null, belowPrice: s.maxPrice ?? null };
    const key = JSON.stringify(params);
    // Same request still active (or failed less than 30 s ago — don't hammer TWS with retries).
    if (this.scan && this.scan.key === key && (!this.scan.error || Date.now() - this.scan.failedAt < 30_000)) return;
    if (this.scan) {
      try {
        if (!this.scan.error) this.client.send(tws.cancelScannerSubscription(this.scan.reqId));
      } catch {
        /* ignore */
      }
      this.byReq.delete(this.scan.reqId);
    }
    const reqId = this.client.newId();
    this.scan = { kind: 'scan', reqId, key, items: [], at: 0, error: null };
    this.byReq.set(reqId, this.scan);
    this.client.send(tws.reqScannerSubscription(reqId, params));
  }

  // ---------- provider interface ----------
  async getCandidates(now, settings = {}) {
    await this.ensureConnected();
    this.ensureScanner(settings);
    const scan = this.scan;
    if (!scan.at) await this.waitFor(() => scan.at || scan.error, 8000);
    if (!scan.at) throw new Error(scan.error ? `IBKR scanner: ${scan.error}` : 'IBKR scanner sent no results yet');
    const fresh = [];
    const syms = [];
    for (const it of scan.items) {
      const sym = appSymbol(it.symbol);
      this.contracts.set(sym, { conId: it.conId, ib: it.symbol });
      const known = this.quotes.has(sym);
      const q = this.subscribeQuote(sym);
      if (!known) fresh.push(q);
      syms.push(sym);
    }
    if (fresh.length) await this.waitFor(() => fresh.every((q) => q.at || q.error), QUOTE_WAIT_MS);
    this.dropIdle(false);
    return syms.map((sym) => {
      const q = this.quotes.get(sym);
      const price = q?.last ?? null;
      const prevClose = q?.close ?? null;
      return {
        symbol: sym,
        price,
        prevClose,
        changePct: price && prevClose ? (price / prevClose - 1) * 100 : null,
        dayVol: q?.volume ?? null,
        bid: q?.bid ?? null,
        ask: q?.ask ?? null,
      };
    });
  }

  async getMinuteBars(sym, from, to) {
    await this.ensureConnected();
    const b = this.subscribeBars(sym);
    if (!b.ready) await this.wait(b, BARS_WAIT_MS, `${sym} 1-minute bars`);
    return b.bars.filter((x) => x.t >= from && x.t <= to);
  }

  /** Cumulative premarket volume of the prior `days` sessions, up to the same clock time as `now`. */
  async getHistPmVolumes(sym, now, days = 5) {
    await this.ensureConnected();
    const today = etDateStr(now);
    const key = `${sym}|${today}`;
    let byDate = this.hist.get(key);
    if (!byDate) {
      const dates = prevWeekdays(today, days);
      const reqId = this.client.newId();
      const rec = { kind: 'hist', reqId, bars: [], ready: false, error: null, waiters: [] };
      this.byReq.set(reqId, rec);
      const end = `${today.replaceAll('-', '')} 04:00:00 US/Eastern`; // up to today's premarket start
      const contract = this.contractFor(sym);
      // +1 day: for stocks with overnight trading IBKR counts today's 20:00–04:00 overnight session as
      // one of the "N D" days (seen live: "5 D" returned only 4 prior premarkets). Extra days are ignored below.
      await this.queueHist(() =>
        this.client.send(tws.reqHistoricalData(reqId, contract, { endDateTime: end, duration: `${days + 1} D`, barSize: '1 min', useRTH: 0, formatDate: 2 })),
      );
      try {
        await this.wait(rec, HIST_WAIT_MS, `${sym} history`);
      } finally {
        this.byReq.delete(reqId);
      }
      byDate = new Map(dates.map((d) => [d, []]));
      for (const b of rec.bars) byDate.get(etDateStr(b.t))?.push(b);
      if (this.hist.size > 500) this.hist.clear();
      this.hist.set(key, byDate);
    }
    const elapsed = Math.min(now, sessionTimes(today).open) - sessionTimes(today).pmStart;
    return [...byDate.entries()]
      .filter(([, bars]) => bars.length)
      .map(([d, bars]) => cumulativeVolume(bars, sessionTimes(d).pmStart, elapsed));
  }

  async getQuote(sym) {
    await this.ensureConnected();
    const q = this.subscribeQuote(sym);
    if (!q.at) await this.waitFor(() => q.at || q.error, QUOTE_WAIT_MS);
    return { price: q.last, bid: q.bid, ask: q.ask, realtime: q.mdType === 1 && !q.delayed };
  }

  async getDetails(sym) {
    return this.reference?.lookup(sym) || { name: '', type: null, exchange: null };
  }

  async getNews(sym) {
    return this.newsSource ? this.newsSource(sym) : [];
  }

  /**
   * IBKR marks both its paid consolidated feed and the free Cboe One/IEX feed as "real-time", so
   * consolidation is verified by comparing the streaming day volume (tick 8 — only the exchanges you
   * receive) with IBKR's historical 1-min volume (consolidated) for the same trading day, on the most
   * active subscribed symbols.
   * Calibrated against a live TWS on 2026-12-09: IBKR's trading day (and its streaming volume) starts
   * with the 20:00 ET overnight session, and its historical bars leave out some trades (odd lots etc.,
   * 70–95% of SIP volume), so on a consolidated feed streaming ÷ historical measured 1.17–1.64.
   * The free non-consolidated feed carries only the Cboe exchanges + IEX (roughly 10–25% of volume).
   */
  consolidation() {
    const dayStart = sessionTimes(etDateStr(Date.now())).pmStart - 8 * 3_600_000; // 20:00 ET the evening before
    const samples = [];
    for (const [sym, b] of this.bars) {
      const q = this.quotes.get(sym);
      if (!b.ready || !(q?.volume > 0) || q.mdType !== 1) continue;
      const histVol = b.bars.reduce((a, x) => (x.t >= dayStart ? a + x.v : a), 0);
      if (histVol < MIN_VERIFY_VOLUME) continue;
      const r = q.volume / histVol;
      const ratio = Math.abs(r * 100 - 1) < Math.abs(r - 1) ? r * 100 : r; // tolerate volume in round lots
      samples.push({ symbol: sym, ratio, histVol });
    }
    if (!samples.length) return { status: 'unknown' };
    const top = samples.sort((a, b) => b.histVol - a.histVol).slice(0, 5).sort((a, b) => a.ratio - b.ratio);
    const mid = top[Math.floor(top.length / 2)];
    if (mid.ratio >= 0.75 && mid.ratio <= 3) return { status: 'yes', ...mid };
    if (mid.ratio < 0.5) return { status: 'no', ...mid };
    return { status: 'unknown', ...mid };
  }

  dataQuality() {
    const info = (reason) => ({ source: 'ibkr', feed: this.port ? `TWS port ${this.port}` : 'TWS / IB Gateway', reason });
    if (!this.client?.ready) return quality('unavailable', info(this.lastConnectError || 'Not connected to TWS / IB Gateway yet.'));
    if (this.connectivityLost) {
      return quality(
        'unavailable',
        info('TWS lost its connection to the IBKR servers — prices are frozen. If TWS shows "Existing session detected", another login with the same username (IBKR website or mobile app) took the session: click "Reconnect This Session" in TWS, or log in again.'),
      );
    }
    if (this.downFarms.size) {
      return quality('unavailable', info(`IBKR data farm disconnected (${[...this.downFarms].join(', ')}) — prices/bars are frozen until TWS reconnects it.`));
    }
    if (this.delayedSeen) {
      return quality(
        'delayed',
        info('IBKR is sending DELAYED data — no real-time US stock subscription. Subscribe to NYSE (Network A/CTA), NYSE American/Arca (Network B) and NASDAQ (Network C/UTP) Level 1.'),
      );
    }
    if (this.notSubscribed) return quality('unavailable', info(`IBKR market data is not subscribed (${this.notSubscribed}).`));
    if (![...this.quotes.values()].some((q) => q.mdType === 1)) {
      return quality('verifying', info('Connected — waiting for the first real-time IBKR quotes…'));
    }
    const c = this.consolidation();
    if (c.status === 'no') {
      return quality(
        'partial',
        info(`IBKR real-time data is NOT consolidated: streaming volume is only ${Math.round(c.ratio * 100)}% of IBKR's consolidated volume on ${c.symbol} (free Cboe One/IEX feed). Subscribe to Network A/B/C Level 1 for full volume and NBBO spread.`),
      );
    }
    if (c.status !== 'yes') {
      return quality('verifying', info(`Real-time IBKR quotes received — verifying they are consolidated (needs a scanned symbol with ≥${MIN_VERIFY_VOLUME / 1000}K shares today).`));
    }
    return quality('ok', info(`Real-time consolidated IBKR data (verified on ${c.symbol}).`));
  }
}
