// Market data from Alpaca (data.alpaca.markets), independent of the broker that executes orders.
// Feeds:  sip          all US exchanges, real-time, NBBO quotes     (paid plan: Algo Trader Plus)
//         iex          real-time but the IEX exchange only           (free plan: ~2% of volume, no
//                      trades before 08:00 ET, IEX's own quote instead of the NBBO)
//         delayed_sip  all US exchanges, 15 minutes late             (free plan — view only)
// 'auto' uses sip when the plan allows it, otherwise iex. The data-quality report below tells the
// rest of the app which of these it is, and only real-time SIP unlocks buying.
import { etDateStr, prevWeekdays, sessionTimes, sessionOf } from '../time.js';
import { cumulativeVolume } from '../metrics.js';
import { quality } from '../quality.js';

const DATA = 'https://data.alpaca.markets';
const EXCHANGES = { NASDAQ: 'nasdaq', NYSE: 'nyse', AMEX: 'amex', ARCA: 'nyse', BATS: 'nasdaq' };
const FEEDS = new Set(['auto', 'sip', 'iex', 'delayed_sip']);
const FEED_NAME = { sip: 'SIP', iex: 'IEX', delayed_sip: 'SIP 15-min delayed' };
const MIN = 60_000;
const SNAPSHOT_CHUNK = 3000;
const BAR_CHUNK = 100;
const MAX_VOLUME_LOOKUPS = 120; // movers whose premarket volume is summed from today's 1-min bars
const STALE_MS = 10 * MIN;
const DELAY_MS = 16 * MIN; // the free plan serves SIP bars only when older than 15 minutes
const RATE_PER_MIN = 180; // free plan allows 200 calls/min

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const toMs = (iso) => Date.parse(iso);

export class AlpacaDataProvider {
  constructor({ key, secret, feed = 'auto', live = false, store, reference, fetchImpl = fetch }) {
    if (!key || !secret) throw new Error('ALPACA_KEY_ID and ALPACA_SECRET_KEY are required for DATA_PROVIDER=alpaca');
    this.headers = { 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret };
    this.tradingBase = live ? 'https://api.alpaca.markets' : 'https://paper-api.alpaca.markets';
    this.feedSetting = FEEDS.has(feed) ? feed : 'auto';
    this.store = store;
    this.reference = reference;
    this.fetch = fetchImpl;
    this.name = 'alpaca';
    this.isDemo = false;
    this.feed = null; // resolved feed: sip | iex | delayed_sip
    this.feedCheckedAt = 0;
    this.assets = null;
    this.assetsAt = 0;
    this.barCache = new Map(); // sym -> { date, feed, bars, refreshedAt }
    this.histCache = new Map();
    this.newestTradeAt = null;
    this.lastError = null;
    this.calls = [];
  }

  now() {
    return Date.now();
  }

  async throttle() {
    for (;;) {
      const now = Date.now();
      while (this.calls.length && now - this.calls[0] > MIN) this.calls.shift();
      if (this.calls.length < RATE_PER_MIN) break;
      await sleep(MIN - (now - this.calls[0]) + 25);
    }
    this.calls.push(Date.now());
  }

  async get(base, pathname, params = {}) {
    const url = new URL(base + pathname);
    for (const [k, v] of Object.entries(params)) if (v != null && v !== '') url.searchParams.set(k, String(v));
    for (let attempt = 0; ; attempt++) {
      await this.throttle();
      const res = await this.fetch(url, { headers: this.headers, signal: AbortSignal.timeout(20_000) });
      if (res.status === 429 && attempt < 2) {
        await sleep((Number(res.headers?.get?.('retry-after')) || 3) * 1000);
        continue;
      }
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        let msg = body;
        try {
          msg = JSON.parse(body).message || body;
        } catch {
          /* plain text */
        }
        throw Object.assign(new Error(`Alpaca ${res.status} on ${pathname}: ${String(msg).trim().slice(0, 160)}`), { status: res.status });
      }
      return res.json();
    }
  }

  /** Which feed the plan allows ('auto' → sip if entitled, else iex). Re-checked every 10 min. */
  async resolveFeed() {
    if (this.feedSetting !== 'auto') return (this.feed = this.feedSetting);
    if (this.feed && Date.now() - this.feedCheckedAt < 10 * MIN) return this.feed;
    try {
      await this.get(DATA, '/v2/stocks/quotes/latest', { symbols: 'SPY', feed: 'sip' });
      this.feed = 'sip';
    } catch (e) {
      if (e.status !== 403) throw e;
      this.feed = 'iex';
    }
    this.feedCheckedAt = Date.now();
    return this.feed;
  }

  barFeed() {
    return this.feed === 'iex' ? 'iex' : 'sip';
  }

  /** Tradable US-listed stocks/ETFs (refreshed twice a day). */
  async universe() {
    if (this.assets && Date.now() - this.assetsAt < 12 * 3600_000) return this.assets;
    const list = await this.get(this.tradingBase, '/v2/assets', { status: 'active', asset_class: 'us_equity' });
    const m = new Map();
    for (const a of list) if (a.tradable && EXCHANGES[a.exchange]) m.set(a.symbol, { name: a.name || '', exchange: EXCHANGES[a.exchange] });
    this.assets = m;
    this.assetsAt = Date.now();
    return m;
  }

  async snapshots(symbols, feed) {
    const chunks = [];
    for (let i = 0; i < symbols.length; i += SNAPSHOT_CHUNK) chunks.push(symbols.slice(i, i + SNAPSHOT_CHUNK));
    const parts = await Promise.all(chunks.map((c) => this.get(DATA, '/v2/stocks/snapshots', { symbols: c.join(','), feed })));
    return Object.assign({}, ...parts);
  }

  /** Snapshot → candidate. Like Polygon's snapshot, a symbol has no price until it trades today. */
  candidate(sym, s, today) {
    const t = s?.latestTrade;
    const q = s?.latestQuote;
    const dailyIsToday = !!s?.dailyBar && etDateStr(toMs(s.dailyBar.t)) === today;
    const prevClose = (dailyIsToday ? s.prevDailyBar?.c : s?.dailyBar?.c) || null;
    const price = t && etDateStr(toMs(t.t)) === today ? t.p : null;
    const quoteToday = !!q && etDateStr(toMs(q.t)) === today;
    return {
      symbol: sym,
      price,
      prevClose,
      changePct: price && prevClose ? (price / prevClose - 1) * 100 : null,
      dayVol: null,
      bid: quoteToday && q.bp > 0 ? q.bp : null,
      ask: quoteToday && q.ap > 0 ? q.ap : null,
    };
  }

  async getCandidates(now, settings = {}) {
    try {
      const feed = await this.resolveFeed();
      const today = etDateStr(now);
      const uni = await this.universe();
      const snaps = await this.snapshots([...uni.keys()], feed);
      let newest = 0;
      const out = [];
      for (const [sym, s] of Object.entries(snaps)) {
        const tt = s?.latestTrade?.t ? toMs(s.latestTrade.t) : 0;
        if (tt > newest) newest = tt;
        out.push(this.candidate(sym, s, today)); // price stays null until the symbol trades today
      }
      this.newestTradeAt = newest || null;

      // Alpaca's daily bar covers today only after the open, so premarket volume is the sum of
      // today's 1-minute bars — computed for the movers that already pass the price/change filters.
      const movers = out
        .filter(
          (c) =>
            c.changePct != null &&
            c.price >= (settings.minPrice ?? 0) &&
            c.price <= (settings.maxPrice ?? Infinity) &&
            c.changePct >= (settings.minChangePct ?? -Infinity),
        )
        .sort((a, b) => b.changePct - a.changePct)
        .slice(0, MAX_VOLUME_LOOKUPS);
      if (movers.length) {
        await this.refreshBars(movers.map((c) => c.symbol), now);
        const { pmStart } = sessionTimes(today);
        for (const c of movers) {
          const bars = this.barCache.get(c.symbol)?.bars || [];
          c.dayVol = bars.reduce((a, b) => (b.t >= pmStart && b.t <= now ? a + b.v : a), 0);
        }
      }
      this.lastError = null;
      return out;
    } catch (e) {
      this.lastError = e.message;
      throw e;
    }
  }

  async fetchBars(symbols, start, end, feed) {
    const out = new Map();
    let pageToken;
    do {
      const j = await this.get(DATA, '/v2/stocks/bars', {
        symbols: symbols.join(','),
        timeframe: '1Min',
        start,
        end,
        feed,
        limit: 10000,
        adjustment: 'split',
        page_token: pageToken,
      });
      for (const [sym, bars] of Object.entries(j.bars || {})) {
        const arr = out.get(sym) || [];
        for (const b of bars) arr.push({ t: toMs(b.t), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, vw: b.vw });
        out.set(sym, arr);
      }
      pageToken = j.next_page_token;
    } while (pageToken);
    return out;
  }

  /** Incrementally refresh today's 1-min bars (only bars from the last cached one are refetched). */
  async refreshBars(symbols, now, maxAgeMs = 2000) {
    const today = etDateStr(now);
    const { pmStart } = sessionTimes(today);
    const feed = this.barFeed();
    const end = this.feed === 'delayed_sip' ? new Date(now - DELAY_MS).toISOString() : undefined;
    const todo = [];
    for (const sym of symbols) {
      let e = this.barCache.get(sym);
      if (!e || e.date !== today || e.feed !== feed) {
        e = { date: today, feed, bars: [], refreshedAt: 0 };
        this.barCache.set(sym, e);
      }
      if (Date.now() - e.refreshedAt < maxAgeMs) continue;
      todo.push({ sym, e, start: e.bars.length ? e.bars.at(-1).t : pmStart });
    }
    todo.sort((a, b) => a.start - b.start);
    for (let i = 0; i < todo.length; i += BAR_CHUNK) {
      const chunk = todo.slice(i, i + BAR_CHUNK);
      const start = chunk[0].start;
      const bySym = await this.fetchBars(chunk.map((x) => x.sym), new Date(start).toISOString(), end, feed);
      for (const { sym, e } of chunk) {
        e.bars = e.bars.filter((b) => b.t < start).concat(bySym.get(sym) || []);
        e.refreshedAt = Date.now();
      }
    }
    if (this.barCache.size > 3000) {
      for (const [sym, e] of this.barCache) if (e.date !== today) this.barCache.delete(sym);
    }
  }

  async getMinuteBars(sym, from, to) {
    await this.resolveFeed();
    await this.refreshBars([sym], to);
    return (this.barCache.get(sym)?.bars || []).filter((b) => b.t >= from && b.t <= to);
  }

  /** Cumulative premarket volume of the prior `days` sessions, up to the same clock time as `now`. */
  async getHistPmVolumes(sym, now, days = 5) {
    await this.resolveFeed();
    const today = etDateStr(now);
    const feed = this.barFeed(); // same feed as today's bars, so RVOL compares like with like
    const key = `${sym}|${today}|${feed}`;
    let byDate = this.histCache.get(key);
    if (!byDate) {
      const dates = prevWeekdays(today, days);
      const first = sessionTimes(dates.at(-1)).pmStart;
      const last = sessionTimes(dates[0]).open;
      const bars = (await this.fetchBars([sym], new Date(first).toISOString(), new Date(last).toISOString(), feed)).get(sym) || [];
      byDate = new Map(dates.map((d) => [d, []]));
      for (const b of bars) byDate.get(etDateStr(b.t))?.push(b);
      if (this.histCache.size > 500) this.histCache.clear();
      this.histCache.set(key, byDate);
    }
    const elapsed = Math.min(now, sessionTimes(today).open) - sessionTimes(today).pmStart;
    return [...byDate.entries()]
      .filter(([, bars]) => bars.length)
      .map(([d, bars]) => cumulativeVolume(bars, sessionTimes(d).pmStart, elapsed));
  }

  async getQuote(sym) {
    const feed = await this.resolveFeed();
    const j = await this.get(DATA, '/v2/stocks/snapshots', { symbols: sym, feed });
    const c = this.candidate(sym, j[sym], etDateStr(Date.now()));
    return { price: c.price, bid: c.bid, ask: c.ask, realtime: feed !== 'delayed_sip' };
  }

  async getDetails(sym) {
    const ref = this.reference?.lookup(sym);
    if (ref) return ref;
    const a = this.assets?.get(sym);
    return { name: a?.name || '', type: null, exchange: a?.exchange || null };
  }

  async getNews(sym) {
    const j = await this.get(DATA, '/v1beta1/news', { symbols: sym, limit: 8, sort: 'desc' });
    return (j.news || []).map((n) => ({ title: n.headline, publisher: n.source || '', at: n.created_at, url: n.url }));
  }

  dataQuality() {
    const info = (reason) => ({ source: 'alpaca', feed: FEED_NAME[this.feed] || 'feed not checked yet', reason });
    if (this.lastError) return quality('unavailable', info(this.lastError));
    if (!this.feed) return quality('verifying', info('Checking which Alpaca data feed your plan allows…'));
    if (this.feed === 'delayed_sip') {
      return quality('delayed', info('All US exchanges but 15 minutes late (free Alpaca data) — for viewing only.'));
    }
    if (this.feed === 'iex') {
      return quality(
        'partial',
        info(
          'Free Alpaca plan = IEX exchange only: about 2% of US volume, no trades before 08:00 ET and IEX quotes instead of the NBBO, so premarket gainers, volume, RVOL and spread are incomplete. Real-time SIP needs Alpaca Algo Trader Plus.',
        ),
      );
    }
    const now = Date.now();
    if (sessionOf(now) !== 'closed' && this.newestTradeAt && now - this.newestTradeAt > STALE_MS) {
      return quality('delayed', info(`Newest trade is ${Math.round((now - this.newestTradeAt) / MIN)} min old — the feed is not live.`));
    }
    return quality('ok', info('All US exchanges, real-time (SIP) with NBBO quotes.'));
  }

  close() {}
}
