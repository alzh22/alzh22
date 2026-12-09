// Real market data from Polygon.io (massive.com). Real-time premarket data and NBBO quotes
// require a plan with real-time stocks + quotes; on delayed plans the app will be ~15 min late.
import { etDateStr, prevWeekdays, sessionTimes, sessionOf } from '../time.js';
import { cumulativeVolume } from '../metrics.js';
import { quality } from '../quality.js';

const BASE = 'https://api.polygon.io';
const EXCHANGES = { XNAS: 'nasdaq', XNYS: 'nyse', XASE: 'amex', ARCX: 'nyse', BATS: 'nasdaq' };

export class PolygonProvider {
  constructor({ apiKey, store }) {
    if (!apiKey) throw new Error('POLYGON_API_KEY is required for DATA_PROVIDER=polygon');
    this.apiKey = apiKey;
    this.store = store;
    this.name = 'polygon';
    this.isDemo = false;
    this.histCache = new Map(); // `${sym}|${date}` -> Map(date -> bars)
    this.lastError = null; // data-quality tracking (does not change any scan output)
    this.newestAt = null;
    this.hasQuotes = null;
  }

  now() {
    return Date.now();
  }

  async get(pathname, params = {}) {
    const url = new URL(BASE + pathname);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${this.apiKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Polygon ${res.status} on ${pathname}: ${body.slice(0, 160)}`);
    }
    return res.json();
  }

  /** Whole-market snapshot → candidate list. */
  async getCandidates() {
    let j;
    try {
      j = await this.get('/v2/snapshot/locale/us/markets/stocks/tickers', { include_otc: false });
    } catch (e) {
      this.lastError = /Polygon 403/.test(e.message)
        ? 'Your Massive plan does not include real-time snapshots (403). Real-time stocks + quotes need the Advanced plan.'
        : e.message;
      throw e;
    }
    this.lastError = null;
    const tickers = j.tickers || [];
    this.newestAt = tickers.reduce((m, t) => Math.max(m, (t.updated || t.lastTrade?.t || 0) / 1e6), 0) || null;
    this.hasQuotes = tickers.some((t) => t.lastQuote?.p > 0);
    return tickers.map((t) => {
      const price = t.lastTrade?.p || t.min?.c || t.day?.c || null;
      const prevClose = t.prevDay?.c || null;
      return {
        symbol: t.ticker,
        price,
        prevClose,
        changePct: price && prevClose ? (price / prevClose - 1) * 100 : (t.todaysChangePerc ?? null),
        dayVol: Math.max(t.day?.v || 0, t.min?.av || 0),
        bid: t.lastQuote?.p || null,
        ask: t.lastQuote?.P || null,
      };
    });
  }

  async getQuote(sym) {
    const j = await this.get(`/v2/snapshot/locale/us/markets/stocks/tickers/${encodeURIComponent(sym)}`);
    const t = j.ticker || {};
    return { price: t.lastTrade?.p || t.min?.c || null, bid: t.lastQuote?.p || null, ask: t.lastQuote?.P || null };
  }

  async getDetails(sym) {
    const cached = this.store.getTicker(sym);
    if (cached) return cached;
    const j = await this.get(`/v3/reference/tickers/${encodeURIComponent(sym)}`);
    const r = j.results || {};
    const info = {
      name: r.name || '',
      type: r.type || null,
      exchange: EXCHANGES[r.primary_exchange] || (r.primary_exchange || '').toLowerCase() || null,
    };
    if (info.type) this.store.setTicker(sym, info);
    return info;
  }

  async aggs(sym, from, to) {
    const j = await this.get(`/v2/aggs/ticker/${encodeURIComponent(sym)}/range/1/minute/${from}/${to}`, {
      adjusted: true,
      sort: 'asc',
      limit: 50000,
    });
    return (j.results || []).map((b) => ({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, vw: b.vw }));
  }

  getMinuteBars(sym, from, to) {
    return this.aggs(sym, from, to);
  }

  /** Cumulative premarket volume of the prior `days` sessions, up to the same clock time as `now`. */
  async getHistPmVolumes(sym, now, days = 5) {
    const today = etDateStr(now);
    const key = `${sym}|${today}`;
    let byDate = this.histCache.get(key);
    if (!byDate) {
      const dates = prevWeekdays(today, days);
      const first = sessionTimes(dates.at(-1)).pmStart;
      const last = sessionTimes(dates[0]).open;
      const bars = await this.aggs(sym, first, last);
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

  /** Real-time + quotes plans are decision-grade; delayed (15-min) or quote-less plans are not. */
  dataQuality() {
    const info = (reason) => ({ source: 'polygon', feed: 'Massive snapshot', reason });
    if (this.lastError) return quality('unavailable', info(this.lastError));
    if (this.newestAt == null) return quality('verifying', info('Waiting for the first Massive snapshot…'));
    const lag = Date.now() - this.newestAt;
    if (sessionOf(Date.now()) !== 'closed' && lag > 5 * 60_000) {
      return quality('delayed', info(`Newest Massive data is ${Math.round(lag / 60_000)} min old — your plan is delayed (Starter/Developer). Real-time needs the Advanced plan.`));
    }
    if (this.hasQuotes === false) return quality('partial', info('Your Massive plan has no bid/ask quotes, so the spread cannot be measured.'));
    return quality('ok', info('Real-time Massive snapshot with NBBO quotes.'));
  }

  async getNews(sym) {
    const j = await this.get('/v2/reference/news', { ticker: sym, limit: 8, order: 'desc', sort: 'published_utc' });
    return (j.results || []).map((n) => ({
      title: n.title,
      publisher: n.publisher?.name || '',
      at: n.published_utc,
      url: n.article_url,
    }));
  }
}
