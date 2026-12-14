// Historical market data for the backtest, cached on disk under data/backtest-cache/ (gzip JSON).
// Sources — the user's own keys and free plans, read-only (nothing here can place an order):
//  - Alpaca market data: SIP 1-minute / 30-minute / daily bars (raw, not split-adjusted), NBBO quotes and news.
//    The free plan serves SIP history older than 15 minutes; if a plan refuses SIP, IEX is used and the run is
//    marked PARTIAL (no setup can qualify on it, as in the scanner).
//  - Massive (Polygon) reference data (free): security types (CS = common stock) and stock splits, used to
//    correct the previous close on split days. Without a Massive key, types come from the scanner's cache only.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { quality } from '../quality.js';
import { etDateStr, etToMs, prevWeekdays, sessionTimes } from '../time.js';
import { monthsBetween } from './calendar.js';
import { prevTradingDay } from './backtest.js';

const DATA = 'https://data.alpaca.markets';
const MIN = 60_000;
const DAY_MS = 86_400_000;
const CHUNK = 800; // symbols per bars request (URL length)
// Exchange-listed US tickers: letters, with an optional class suffix (BRK.B). Alpaca's inactive list also holds
// placeholder ids such as G7TZER014 that its bars endpoint rejects.
const SYMBOL_RE = /^[A-Z]{1,5}(\.[A-Z]{1,3})?$/;
const A_EX = { NASDAQ: 'nasdaq', NYSE: 'nyse', AMEX: 'amex', ARCA: 'nyse', BATS: 'nasdaq' };
const P_EX = { XNAS: 'nasdaq', XNYS: 'nyse', XASE: 'amex', ARCX: 'nyse', BATS: 'nasdaq' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (ms) => new Date(ms).toISOString();
const toBar = ([t, o, h, l, c, v, vw]) => ({ t, o, h, l, c, v, vw });
const dayStart = (d) => {
  const [y, m, dd] = d.split('-').map(Number);
  return etToMs(y, m, dd, 0, 0);
};
const cursorOf = (nextUrl) => (nextUrl ? new URL(nextUrl).searchParams.get('cursor') : null);

export class HistData {
  /**
   * @param {object} o
   * @param {string} o.dir cache folder
   * @param {object} o.alpaca AlpacaDataProvider (its get() is throttled and retries 429s)
   * @param {object} [o.polygon] PolygonProvider, or null
   * @param {object} [o.store] the scanner's store (cached ticker types are reused)
   */
  constructor({ dir, alpaca, polygon = null, store = null, alpacaGapMs = 400, polygonGapMs = 13_000, log = () => {} }) {
    Object.assign(this, { dir, alpaca, polygon, store, alpacaGapMs, polygonGapMs, log });
    this.feed = 'sip';
    this.calls = { alpaca: 0, polygon: 0 };
    this.nextA = 0;
    this.nextP = 0;
    this.files = new Map();
    this.order = [];
    this.notes = new Set();
  }

  // ---------- disk cache
  file(rel, init) {
    let f = this.files.get(rel);
    if (!f) {
      let data = null;
      try {
        data = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(this.dir, rel))).toString());
      } catch {
        /* not cached yet */
      }
      f = { data: data ?? init(), dirty: false };
      this.files.set(rel, f);
      this.order.push(rel);
      while (this.order.length > 40) {
        const old = this.order.shift();
        const g = this.files.get(old);
        if (g?.dirty) this.write(old, g);
        this.files.delete(old);
      }
    }
    return f;
  }

  write(rel, f) {
    const p = path.join(this.dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(`${p}.tmp`, zlib.gzipSync(JSON.stringify(f.data)));
    fs.renameSync(`${p}.tmp`, p);
    f.dirty = false;
  }

  flush() {
    for (const [rel, f] of this.files) if (f.dirty) this.write(rel, f);
  }

  // ---------- requests (paced so a running scanner keeps most of the shared rate limit)
  async aget(base, pathname, params) {
    const wait = this.nextA - Date.now();
    if (wait > 0) await sleep(wait);
    this.nextA = Date.now() + this.alpacaGapMs;
    this.calls.alpaca++;
    return this.alpaca.get(base, pathname, params);
  }

  async pget(pathname, params) {
    for (let attempt = 0; ; attempt++) {
      const wait = this.nextP - Date.now();
      if (wait > 0) await sleep(wait);
      this.nextP = Date.now() + this.polygonGapMs;
      this.calls.polygon++;
      try {
        return await this.polygon.get(pathname, params);
      } catch (e) {
        if (/Polygon 429/.test(e.message) && attempt < 4) {
          this.nextP = Date.now() + 30_000;
          continue;
        }
        throw e;
      }
    }
  }

  async barsFor(symbols, start, end, timeframe) {
    const out = new Map();
    for (let i = 0; i < symbols.length; i += CHUNK) {
      let chunk = symbols.slice(i, i + CHUNK);
      // One symbol Alpaca rejects fails the whole request: drop it and ask again (it fails before any page is read).
      for (let tries = 0; ; tries++) {
        try {
          for (const [s, arr] of await this.barsChunk(chunk, start, end, timeframe)) out.set(s, arr);
          break;
        } catch (e) {
          const bad = /invalid symbol: ([A-Z0-9.\-/]+)/i.exec(e.message)?.[1];
          if (!bad || !chunk.includes(bad) || tries >= 25) throw e;
          chunk = chunk.filter((s) => s !== bad);
          if (!chunk.length) break;
        }
      }
    }
    return out;
  }

  async barsChunk(chunk, start, end, timeframe) {
    const out = new Map();
    let page_token;
    do {
      const j = await this.aget(DATA, '/v2/stocks/bars', {
        symbols: chunk.join(','),
        timeframe,
        start: iso(start),
        end: iso(end),
        limit: 10_000,
        adjustment: 'raw',
        feed: this.feed,
        page_token,
      });
      for (const [sym, list] of Object.entries(j.bars || {})) {
        const arr = out.get(sym) || [];
        for (const b of list) arr.push([Date.parse(b.t), b.o, b.h, b.l, b.c, b.v, b.vw ?? 0]);
        out.set(sym, arr);
      }
      page_token = j.next_page_token || undefined;
    } while (page_token);
    return out;
  }

  // ---------- setup
  /** Which feed the plan allows for history (SIP on the free plan; else IEX = partial), then reference types. */
  async prepare(lastDay) {
    fs.mkdirSync(this.dir, { recursive: true });
    try {
      await this.aget(DATA, '/v2/stocks/bars', { symbols: 'SPY', timeframe: '1Day', start: lastDay, end: lastDay, feed: 'sip' });
    } catch (e) {
      if (e.status !== 403 && !/subscription/i.test(e.message)) throw e;
      this.feed = 'iex';
      this.log('[BACKTEST] the data plan refuses SIP history — using IEX (partial)');
    }
    await this.prepareTypes();
  }

  quality() {
    return this.feed === 'sip'
      ? quality('ok', { source: 'alpaca', feed: 'SIP history', reason: 'All US exchanges (consolidated): 1-minute bars and NBBO quotes.' })
      : quality('partial', {
          source: 'alpaca',
          feed: 'IEX history',
          reason: 'IEX exchange only (about 2% of volume): volume, RVOL and spread are incomplete, so no setup can qualify.',
        });
  }

  /** Every listed US stock/ETF, active or delisted since (so past gappers are not lost). Refreshed weekly. */
  async assets() {
    const f = this.file('assets.json.gz', () => null);
    if (f.data && Date.now() - f.data.at < 7 * DAY_MS) return f.data.list.filter(([s]) => SYMBOL_RE.test(s));
    const list = [];
    for (const status of ['active', 'inactive']) {
      const arr = await this.aget(this.alpaca.tradingBase, '/v2/assets', { status, asset_class: 'us_equity' });
      for (const a of arr || []) if (A_EX[a.exchange] && SYMBOL_RE.test(a.symbol)) list.push([a.symbol, A_EX[a.exchange]]);
    }
    f.data = { at: Date.now(), list };
    this.write('assets.json.gz', f);
    return list;
  }

  // ---------- daily bars (whole market, cached per day)
  async ensureDaily(days) {
    const missing = days.filter((d) => !this.file(`d1-${this.feed}/${d}.json.gz`, () => null).data);
    if (!missing.length) return;
    const syms = (await this.assets()).map(([s]) => s);
    // contiguous runs of the requested days → one range request each
    const runs = [];
    for (const d of missing) {
      const last = runs.at(-1);
      if (last && days.indexOf(d) === days.indexOf(last.at(-1)) + 1) last.push(d);
      else runs.push([d]);
    }
    for (const run of runs) {
      const got = await this.barsFor(syms, dayStart(run[0]), dayStart(run.at(-1)) + DAY_MS - 1, '1Day');
      const byDay = new Map(run.map((d) => [d, {}]));
      for (const [sym, list] of got) for (const [t, , h, , c, v] of list) {
        const s = byDay.get(etDateStr(t));
        if (s) s[sym] = [h, c, v];
      }
      for (const [d, s] of byDay) {
        const rel = `d1-${this.feed}/${d}.json.gz`;
        const f = this.file(rel, () => null);
        f.data = { s };
        this.write(rel, f);
      }
    }
  }

  dayBars(day) {
    const f = this.file(`d1-${this.feed}/${day}.json.gz`, () => null);
    if (!f.data) return null;
    return new Map(Object.entries(f.data.s).map(([k, [h, c, v]]) => [k, { h, c, v }]));
  }

  // ---------- intraday bars
  /** Premarket high (04:00–09:30) from 30-minute bars; 0 = no premarket trade. */
  async pmHighs(day, syms) {
    const rel = `pm30-${this.feed}/${day}.json.gz`;
    const f = this.file(rel, () => ({ s: {} }));
    const miss = syms.filter((s) => !(s in f.data.s));
    if (miss.length) {
      const { pmStart, open } = sessionTimes(day);
      const got = await this.barsFor(miss, pmStart, open - 1, '30Min');
      for (const s of miss) f.data.s[s] = (got.get(s) || []).reduce((m, b) => (b[0] < open && b[2] > m ? b[2] : m), 0);
      f.dirty = true;
    }
    return new Map(syms.map((s) => [s, f.data.s[s]]));
  }

  /** 1-minute bars 04:00–16:00 (or the premarket only, for RVOL history). */
  async minuteBars(day, syms, pmOnly = false) {
    const rel = `m1-${this.feed}/${day}.json.gz`;
    const f = this.file(rel, () => ({ s: {} }));
    const miss = syms.filter((s) => {
      const e = f.data.s[s];
      return !e || (e.pm && !pmOnly);
    });
    if (miss.length) {
      const { pmStart, open, close } = sessionTimes(day);
      const got = await this.barsFor(miss, pmStart, (pmOnly ? open : close) - 1, '1Min');
      for (const s of miss) f.data.s[s] = { pm: pmOnly ? 1 : 0, b: got.get(s) || [] };
      f.dirty = true;
    }
    return new Map(syms.map((s) => [s, (f.data.s[s]?.b || []).map(toBar)]));
  }

  async prefetchHist(day, syms) {
    for (const d of prevWeekdays(day, 5)) await this.minuteBars(d, syms, true);
  }

  /** Premarket bars of the 5 prior weekdays (as the live providers use for RVOL). */
  async hist(sym, day) {
    const out = [];
    for (const d of prevWeekdays(day, 5)) {
      const bars = (await this.minuteBars(d, [sym], true)).get(sym) || [];
      const { open } = sessionTimes(d);
      out.push({ date: d, bars: bars.filter((b) => b.t < open) });
    }
    return out;
  }

  // ---------- quotes and news (only for minutes where everything else already passes)
  /** Last NBBO strictly before T (within 5 minutes), or null. */
  async quote(sym, T) {
    const rel = `q-${this.feed}/${etDateStr(T)}.json.gz`;
    const f = this.file(rel, () => ({ s: {} }));
    const key = `${sym}|${T}`;
    if (!(key in f.data.s)) {
      const j = await this.aget(DATA, '/v2/stocks/quotes', {
        symbols: sym,
        start: iso(T - 5 * MIN),
        end: iso(T - 1),
        limit: 1,
        sort: 'desc',
        feed: this.feed,
      });
      const q = j.quotes?.[sym]?.[0];
      f.data.s[key] = q && q.bp > 0 && q.ap > 0 ? [q.bp, q.ap, Date.parse(q.t)] : 0;
      f.dirty = true;
    }
    const v = f.data.s[key];
    return v ? { bid: v[0], ask: v[1], t: v[2] } : null;
  }

  /** Publication times of news from the previous session's close to this session's close. */
  async news(sym, day) {
    const rel = `news/${day}.json.gz`;
    const f = this.file(rel, () => ({ s: {} }));
    if (!(sym in f.data.s)) {
      const start = sessionTimes(prevTradingDay(day)).close;
      const end = sessionTimes(day).close;
      const list = [];
      let page_token;
      do {
        const j = await this.aget(DATA, '/v1beta1/news', { symbols: sym, start: iso(start), end: iso(end), limit: 50, sort: 'asc', page_token });
        for (const n of j.news || []) list.push(Date.parse(n.created_at));
        page_token = j.next_page_token || undefined;
      } while (page_token && list.length < 200);
      f.data.s[sym] = list;
      f.dirty = true;
    }
    return f.data.s[sym];
  }

  // ---------- reference data (Massive / Polygon, free plan)
  async prepareTypes() {
    if (!this.polygon) {
      this.notes.add('types');
      return;
    }
    const f = this.file('types.json.gz', () => null);
    if (f.data?.map && Date.now() - f.data.at < 7 * DAY_MS) return;
    const map = {};
    let cursor = null;
    do {
      const j = await this.pget('/v3/reference/tickers', cursor ? { cursor } : { market: 'stocks', active: true, limit: 1000 });
      for (const r of j.results || []) map[r.ticker] = [r.type || null, P_EX[r.primary_exchange] || null];
      cursor = cursorOf(j.next_url);
    } while (cursor);
    f.data = { at: Date.now(), map, extra: f.data?.extra || {} };
    this.write('types.json.gz', f);
  }

  types(syms) {
    const f = this.file('types.json.gz', () => ({ map: {}, extra: {} }));
    const out = new Map();
    for (const s of syms) {
      const c = this.store?.getTicker?.(s);
      const t = c?.type ? [c.type, c.exchange ?? null] : f.data.map?.[s] || f.data.extra?.[s];
      if (t) out.set(s, { type: t[0], exchange: t[1] });
    }
    return out;
  }

  /** Point-in-time type of a symbol missing from the active list (e.g. delisted since). */
  async type(sym, day) {
    if (!this.polygon) return null;
    const f = this.file('types.json.gz', () => ({ map: {}, extra: {} }));
    f.data.extra ||= {};
    if (!(sym in f.data.extra)) {
      let t = null;
      try {
        const r = (await this.pget(`/v3/reference/tickers/${encodeURIComponent(sym)}`, { date: day })).results || {};
        t = r.type ? [r.type, P_EX[r.primary_exchange] || null] : null;
      } catch {
        t = null;
      }
      f.data.extra[sym] = t;
      f.dirty = true;
    }
    const t = f.data.extra[sym];
    return t ? { type: t[0], exchange: t[1] } : null;
  }

  /** Split factors for the previous close: Map(day → Map(sym → split_from / split_to)). */
  async splits(from, to) {
    const out = new Map();
    if (!this.polygon) {
      this.notes.add('splits');
      return out;
    }
    for (const month of monthsBetween(from.slice(0, 7), to.slice(0, 7))) {
      const [y, m] = month.split('-').map(Number);
      const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      const rel = `splits/${month}.json.gz`;
      const f = this.file(rel, () => null);
      const settled = f.data && f.data.at > Date.parse(end) + 2 * DAY_MS;
      if (!f.data || (!settled && Date.now() - f.data.at > 12 * 3600_000)) {
        const items = [];
        let cursor = null;
        do {
          const j = await this.pget('/v3/reference/splits', cursor ? { cursor } : { 'execution_date.gte': `${month}-01`, 'execution_date.lte': end, limit: 1000 });
          for (const r of j.results || []) if (r.split_from > 0 && r.split_to > 0) items.push([r.execution_date, r.ticker, r.split_from, r.split_to]);
          cursor = cursorOf(j.next_url);
        } while (cursor);
        f.data = { at: Date.now(), items };
        this.write(rel, f);
      }
      for (const [d, sym, a, b] of f.data.items) {
        if (!out.has(d)) out.set(d, new Map());
        out.get(d).set(sym, a / b);
      }
    }
    return out;
  }
}
