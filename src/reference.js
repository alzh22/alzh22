// Security type / name / listing exchange for providers whose feed has no reference data
// (Alpaca, IBKR). The ETF check needs the type ('CS' = common stock) and the market filter needs
// the listing exchange. Source: Massive (Polygon) /v3/reference/tickers — part of the FREE plan
// (5 calls/min) — cached forever per symbol in data/state.json. Lookups run in the background so a
// scan is never blocked; until a symbol's type is known its ETF check stays PENDING (never passes).
const BASE = 'https://api.polygon.io';
const EXCHANGES = { XNAS: 'nasdaq', XNYS: 'nyse', XASE: 'amex', ARCX: 'nyse', BATS: 'nasdaq' };
const RETRY_FAILED_MS = 6 * 3600_000;
const THROTTLE_MS = 5 * 60_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ReferenceData {
  constructor({ polygonKey, store, fetchImpl = fetch, spacingMs = 12_500 }) {
    this.key = polygonKey || '';
    this.store = store;
    this.fetch = fetchImpl;
    this.spacingMs = spacingMs;
    this.queue = [];
    this.queued = new Set();
    this.failed = new Map(); // sym -> time of last failure
    this.busy = false;
    this.throttledUntil = 0;
    this.nextAt = 0;
  }

  get enabled() {
    return !!this.key;
  }

  /** Cached details, or null (and a background lookup is queued). */
  lookup(sym) {
    const cached = this.store.getTicker(sym);
    if (cached) return cached;
    this.enqueue(sym);
    return null;
  }

  pending() {
    return this.queue.length;
  }

  enqueue(sym) {
    if (!this.key || this.queued.has(sym)) return;
    const f = this.failed.get(sym);
    if (f && Date.now() - f < RETRY_FAILED_MS) return;
    this.queued.add(sym);
    this.queue.push(sym);
    this.pump();
  }

  async pump() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length) {
        const wait = this.nextAt - Date.now();
        if (wait > 0) await sleep(wait);
        const sym = this.queue.shift();
        let res;
        try {
          res = await this.fetch(`${BASE}/v3/reference/tickers/${encodeURIComponent(sym)}`, {
            headers: { Authorization: `Bearer ${this.key}` },
            signal: AbortSignal.timeout(10_000),
          });
        } catch {
          this.failed.set(sym, Date.now());
          this.queued.delete(sym);
          continue;
        }
        if (res.status === 429) {
          // Free plan: 5 calls/min. Slow down and retry this symbol.
          this.queue.unshift(sym);
          this.throttledUntil = Date.now() + THROTTLE_MS;
          this.nextAt = Date.now() + this.spacingMs;
          continue;
        }
        if (res.ok) {
          const r = (await res.json().catch(() => ({}))).results || {};
          const info = {
            name: r.name || '',
            type: r.type || null,
            exchange: EXCHANGES[r.primary_exchange] || (r.primary_exchange || '').toLowerCase() || null,
          };
          if (info.type) this.store.setTicker(sym, info);
          else this.failed.set(sym, Date.now());
        } else {
          this.failed.set(sym, Date.now()); // 404 (e.g. preferred-share symbols) or plan error
        }
        this.queued.delete(sym);
        this.nextAt = Date.now() < this.throttledUntil ? Date.now() + this.spacingMs : 0;
      }
    } finally {
      this.busy = false;
    }
  }
}

/** News for providers without their own news feed: Alpaca news, else Massive news, else none. */
export function makeNewsSource({ alpacaKey, alpacaSecret, polygonKey, fetchImpl = fetch }) {
  return async (sym) => {
    if (alpacaKey && alpacaSecret) {
      const url = `https://data.alpaca.markets/v1beta1/news?symbols=${encodeURIComponent(sym)}&limit=8&sort=desc`;
      const res = await fetchImpl(url, {
        headers: { 'APCA-API-KEY-ID': alpacaKey, 'APCA-API-SECRET-KEY': alpacaSecret },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const j = await res.json();
        return (j.news || []).map((n) => ({ title: n.headline, publisher: n.source || '', at: n.created_at, url: n.url }));
      }
    }
    if (polygonKey) {
      const url = `${BASE}/v2/reference/news?ticker=${encodeURIComponent(sym)}&limit=8&order=desc&sort=published_utc`;
      const res = await fetchImpl(url, { headers: { Authorization: `Bearer ${polygonKey}` }, signal: AbortSignal.timeout(10_000) });
      if (res.ok) {
        const j = await res.json();
        return (j.results || []).map((n) => ({ title: n.title, publisher: n.publisher?.name || '', at: n.published_utc, url: n.article_url }));
      }
    }
    return [];
  };
}
