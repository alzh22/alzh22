import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { config } from './src/config.js';
import { isAuthorized, isPublicPath, isPageRequest, sessionCookie, safeEqual, LoginThrottle } from './src/auth.js';
import { Store, HttpError, normSymbol } from './src/store.js';
import { collect, evaluate } from './src/scanner.js';
import { DemoProvider } from './src/providers/demo.js';
import { createProvider, DATA_SOURCES, SOURCE_IDS, ALPACA_FEEDS, sourceAvailability } from './src/providers/index.js';
import { qualityOf } from './src/quality.js';
import { DemoBroker } from './src/brokers/demo.js';
import { AlpacaBroker } from './src/brokers/alpaca.js';
import { ExitManager } from './src/exits.js';
import { sessionOf } from './src/time.js';
import { setupStatus, cleanSetup, writeEnv, testPolygon, testAlpaca, testAlpacaData, testIbkr } from './src/setup.js';
import { ReportService } from './src/reports/service.js';
import { intradayBars } from './src/charts.js';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);
if (!LOOPBACK.has(config.host) && !config.password) {
  console.error('Refusing to start: set APP_PASSWORD when HOST is not 127.0.0.1 (this app can place orders).');
  process.exit(1);
}

const store = new Store(config.dataDir);
// Market data source (alpaca | polygon | ibkr | demo) — independent of the broker that executes orders.
let provider;
let providerError = null;
try {
  provider = createProvider(config.dataProvider, { config, store });
} catch (e) {
  providerError = e.message;
  console.error(`Data source "${config.dataProvider}" unavailable (${e.message}) — using DEMO data.`);
  provider = new DemoProvider();
}
const broker =
  config.broker === 'alpaca'
    ? new AlpacaBroker({ key: config.alpacaKey, secret: config.alpacaSecret, live: config.alpacaLive })
    : new DemoBroker();

if (provider.isDemo && broker.live) {
  console.error('Refusing to start: live trading with DEMO market data is not allowed.');
  process.exit(1);
}

const exits = new ExitManager({ store, provider, broker, sessionOf });
exits.start();
// Reports + historical backtests (read-only: a backtest never places, changes or cancels an order).
const reports = new ReportService({ broker, dataDir: config.dataDir, store, config, getProvider: () => provider });

// ---------- scan cache ----------
let raw = null;
let rawAt = 0;
let inflight = null;
let generation = 0; // bumps when the data source changes, so an old in-flight scan is discarded
const MIN_SCAN_GAP = 1500;

async function getRaw(force = false) {
  if (!force && raw && Date.now() - rawAt < MIN_SCAN_GAP) return raw;
  if (!inflight) {
    const gen = generation;
    const p = collect({ provider, settings: store.getSettings() })
      .then((r) => {
        if (gen === generation) {
          raw = r;
          rawAt = Date.now();
        }
        return r;
      })
      .finally(() => {
        if (inflight === p) inflight = null;
      });
    inflight = p;
  }
  return inflight;
}

function evaluated(r) {
  const e = evaluate(r, { store, settings: store.getSettings() });
  const watching = exits.list().some((x) => x.status === 'watching');
  if (watching && e.quality && !e.quality.decisionGrade) {
    e.warnings.unshift('AUTO EXITS PAUSED — data is not real-time/consolidated. Manage open positions in your broker app.');
  }
  return e;
}

/** Switch the market-data source at runtime (keeps the broker, settings and keys). */
function switchDataSource(id, feed) {
  if (!SOURCE_IDS.has(id)) throw new HttpError(400, 'Unknown data source');
  if (feed != null && !ALPACA_FEEDS.has(feed)) throw new HttpError(400, 'Unknown Alpaca feed');
  const missing = sourceAvailability(id, config);
  if (missing) throw new HttpError(409, missing);
  const nextCfg = { ...config, dataProvider: id, alpacaDataFeed: feed ?? config.alpacaDataFeed };
  const next = createProvider(id, { config: nextCfg, store });
  if (next.isDemo && broker.live) throw new HttpError(409, 'Live trading with DEMO market data is not allowed.');
  const old = provider;
  provider = next;
  exits.provider = next;
  providerError = null;
  generation++;
  raw = null;
  inflight = null;
  try {
    old.close?.();
  } catch {
    /* ignore */
  }
  Object.assign(config, { dataProvider: id, alpacaDataFeed: nextCfg.alpacaDataFeed });
  writeEnv({ DATA_PROVIDER: id, ALPACA_DATA_FEED: nextCfg.alpacaDataFeed });
  console.log(`[DATA] source → ${id}${id === 'alpaca' ? ` (feed ${nextCfg.alpacaDataFeed})` : ''}`);
}

function statusPayload() {
  return {
    provider: provider.name,
    demoData: provider.isDemo,
    providerError,
    quality: qualityOf(provider),
    alpacaFeed: config.alpacaDataFeed,
    sources: DATA_SOURCES.map((s) => ({ ...s, unavailable: sourceAvailability(s.id, config) })),
    broker: broker.name,
    live: broker.live,
  };
}

async function findRow(sym, fresh = false) {
  const r = await getRaw(fresh);
  const e = evaluated(r);
  return { row: [...e.qualified, ...e.watchlist].find((x) => x.symbol === sym), scan: e };
}

// ---------- order safety ----------
const lastOrderAt = new Map();

function sizePosition(plan, s) {
  const risk = plan.entry - plan.stop;
  const byRisk = Math.floor(s.riskPerTrade / risk);
  const byValue = Math.floor(s.maxPositionValue / plan.entry);
  return Math.max(0, Math.min(byRisk, byValue));
}

// ---------- routes ----------
const routes = {
  'GET /api/setup': async (req) => {
    localOnly(req);
    return { ...setupStatus(), launcher: !!process.env.SCANNER_LAUNCHER, phone: { live: !LOOPBACK.has(config.host), urls: phoneUrls() } };
  },
  'POST /api/setup/test': async (req, _url, body) => {
    localOnly(req);
    const e = cleanSetup(body);
    const [polygon, alpaca, alpacaData, ibkr] = await Promise.all([
      testPolygon(e.POLYGON_API_KEY),
      testAlpaca(e.ALPACA_KEY_ID, e.ALPACA_SECRET_KEY),
      testAlpacaData(e.ALPACA_KEY_ID, e.ALPACA_SECRET_KEY),
      testIbkr(e.IBKR_HOST, Number(e.IBKR_PORT || 0), Number(e.IBKR_CLIENT_ID || 23) + 1),
    ]);
    return { polygon, alpaca, alpacaData, ibkr };
  },
  'POST /api/setup/save': async (req, _url, body) => {
    localOnly(req);
    writeEnv(cleanSetup(body));
    const restarting = !!process.env.SCANNER_LAUNCHER;
    if (restarting) setTimeout(() => process.exit(75), 300); // launcher restarts the app with the new keys
    return { saved: true, restarting };
  },

  'GET /api/status': async () => statusPayload(),

  'POST /api/datasource': async (_req, _url, body) => {
    switchDataSource(String(body.source || ''), body.feed == null ? null : String(body.feed));
    return statusPayload();
  },

  'GET /api/scan': async (_req, url) => evaluated(await getRaw(url.searchParams.get('force') === '1')),

  'GET /api/settings': async () => store.getSettings(),
  'POST /api/settings': async (_req, _url, body) => {
    const s = store.updateSettings(body);
    raw = null; // filters changed → next scan refetches
    return s;
  },

  'POST /api/catalyst': async (_req, _url, body) => {
    const sym = normSymbol(body.symbol);
    store.setCatalyst((await getRaw()).date, sym, body.status, body.note);
    return evaluated(await getRaw());
  },
  'POST /api/halal': async (_req, _url, body) => {
    store.setHalal(normSymbol(body.symbol), body.status);
    return evaluated(await getRaw());
  },
  'POST /api/plan': async (_req, _url, body) => {
    const sym = normSymbol(body.symbol);
    store.setPlan((await getRaw()).date, sym, body);
    return evaluated(await getRaw());
  },

  'GET /api/news': async (_req, url) => provider.getNews(normSymbol(url.searchParams.get('symbol'))),

  // Read-only 1-minute bars for the «تحليل الرسوم» chart — only for symbols the scanner already fetched.
  'GET /api/bars': async (_req, url) => {
    const sym = normSymbol(url.searchParams.get('symbol'));
    const r = raw || (await getRaw());
    if (!r.rows.some((x) => x.symbol === sym)) throw new HttpError(404, `${sym} is not on the scanner right now`);
    try {
      return await intradayBars(provider, sym);
    } catch (e) {
      throw new HttpError(502, `Bars unavailable from ${provider.name}: ${e.message}`);
    }
  },

  'GET /api/broker': async () => {
    const priceOf = (sym) => {
      const rows = raw?.rows || [];
      return rows.find((r) => r.symbol === sym)?.price ?? null;
    };
    const [positions, orders] = await Promise.all([broker.getPositions(priceOf), broker.getOrders()]);
    const account = await broker.account();
    return { name: broker.name, live: broker.live, account, positions, orders, exits: exits.list(), autoExits: store.getSettings().autoExits };
  },

  'POST /api/order/preview': async (_req, _url, body) => orderTicket(normSymbol(body.symbol)),

  'POST /api/order': async (_req, _url, body) => {
    const sym = normSymbol(body.symbol);
    if (body.confirm !== true) throw new HttpError(400, 'Order must be confirmed');
    const t = await orderTicket(sym, true);
    if (body.qty !== t.qty || body.limit !== t.limit) {
      throw new HttpError(409, 'Ticket changed since preview — review it again');
    }
    const last = lastOrderAt.get(sym) || 0;
    if (Date.now() - last < 15_000) throw new HttpError(429, 'Duplicate guard: wait 15s before another order on this symbol');
    lastOrderAt.set(sym, Date.now());
    const order = await broker.placeEntry({
      symbol: sym,
      qty: t.qty,
      limit: t.limit,
      stop: t.stop,
      target: t.target,
      extended: t.extended,
      ask: t.ask,
      clientId: `ms-${sym}-${crypto.randomUUID().slice(0, 8)}`,
    });
    if (t.extended) exits.track({ symbol: sym, stop: t.stop, target: t.target });
    console.log(`[ORDER] ${broker.name}${broker.live ? ' LIVE' : ''} BUY ${t.qty} ${sym} @ ${t.limit}`);
    return { order, ticket: t };
  },

  'POST /api/close': async (_req, _url, body) => {
    const sym = normSymbol(body.symbol);
    const r = await getRaw(true);
    const row = r.rows.find((x) => x.symbol === sym);
    const extended = r.session !== 'regular';
    if (extended && !(body.limit > 0) && r.quality && !r.quality.decisionGrade) {
      // An extended-hours sell needs a limit price; never derive it from delayed or partial data.
      throw new HttpError(409, `Cannot price an extended-hours sell from ${r.quality.label} data — sell from your broker's app, or switch to a real-time data source.`);
    }
    const limit = body.limit > 0 ? Number(body.limit) : (row?.bid ?? row?.price ?? null);
    return broker.closePosition(sym, limit, extended);
  },

  'POST /api/exit/remove': async (_req, _url, body) => {
    exits.remove(normSymbol(body.symbol));
    return { ok: true };
  },

  'POST /api/cancel': async (_req, _url, body) => broker.cancelOrder(String(body.id || '')),

  // ---------- results & reports (read-only: nothing here places or changes orders) ----------
  'GET /api/reports/meta': async () => reports.meta(),
  'GET /api/reports': async (_req, url) => reports.report(Object.fromEntries(url.searchParams)),
  'GET /api/reports/compare': async (_req, url) => reports.compare(Object.fromEntries(url.searchParams)),
  'GET /api/backtests': async () => reports.listRuns(),
  'POST /api/backtests': async (_req, _url, body) => reports.runBacktest(body),
  'POST /api/backtests/delete': async (_req, _url, body) => reports.deleteRun(String(body.id || '')),
  'GET /api/backtests/job': async () => ({ job: reports.jobStatus() }),
  'POST /api/backtests/job/cancel': async () => ({ job: reports.cancelJob() }),
};

/** Key setup is only allowed from this computer, never over the network. */
function localOnly(req) {
  const ip = req.socket.remoteAddress || '';
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)) throw new HttpError(403, 'صفحة الإعداد تعمل من هذا الجهاز فقط');
}

/** Build the buy ticket. Throws unless every gate check passes on fresh data. */
async function orderTicket(sym, fresh = false) {
  const dq = qualityOf(provider);
  if (!dq.decisionGrade) {
    throw new HttpError(409, `Buying is locked: market data is ${dq.label} (${dq.source}) — ${dq.reason}`);
  }
  const { row, scan } = await findRow(sym, fresh);
  if (!row) throw new HttpError(404, `${sym} is not on the scanner right now`);
  if (!row.gate.qualified) throw new HttpError(409, `Entry gate not cleared: ${row.gate.statusText}`);
  const s = scan.settings;
  const plan = row.plan;
  const qty = sizePosition(plan, s);
  if (qty < 1) throw new HttpError(409, 'Position size is 0 — raise risk per trade or widen max position value');
  const extended = scan.session !== 'regular';
  const round = (v) => (v >= 1 ? Math.round(v * 100) / 100 : Math.round(v * 10000) / 10000);
  return {
    symbol: sym,
    qty,
    limit: round(plan.entry),
    stop: round(plan.stop),
    target: round(plan.target),
    rr: row.gate.rr,
    riskDollars: +(qty * (plan.entry - plan.stop)).toFixed(2),
    value: +(qty * plan.entry).toFixed(2),
    ask: row.ask,
    extended,
    session: scan.session,
    broker: broker.name,
    live: broker.live,
    note: extended
      ? store.getSettings().autoExits
        ? 'Extended hours: a LIMIT DAY entry is sent. Brokers reject brackets now, so this app will WATCH stop/target and send the sell itself — keep this app running.'
        : 'Extended hours: only a LIMIT DAY entry is sent. Stop and target are NOT placed (Auto exits is OFF in ⚙️) — manage them yourself.'
      : 'Regular hours: bracket order (limit entry + take-profit + stop-loss).',
  };
}

// ---------- http plumbing ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };

/** Addresses a phone on the same Wi-Fi can open (used when HOST is not loopback). */
function phoneUrls() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push(`http://${a.address}:${config.port}/reports`);
  }
  return out;
}

const loginThrottle = new LoginThrottle();
/** POST /api/login: checks APP_PASSWORD and sets a session cookie, which also works in an app installed on a phone. */
async function login(req, res) {
  const ip = req.socket.remoteAddress || '';
  if (loginThrottle.locked(ip)) return send(res, 429, { error: 'محاولات خاطئة كثيرة. انتظر بضع دقائق ثم حاول مرة أخرى.' });
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, { error: 'JSON required' });
  let body;
  try {
    body = await readBody(req);
  } catch (e) {
    return send(res, e.status || 400, { error: e.message });
  }
  if (!config.password) return send(res, 200, { ok: true });
  if (!safeEqual(String(body?.password ?? ''), config.password)) {
    loginThrottle.fail(ip);
    return send(res, 401, { error: 'كلمة المرور غير صحيحة' });
  }
  loginThrottle.ok(ip);
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Set-Cookie': sessionCookie(config.password),
  });
  res.end('{"ok":true}');
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 1e5) reject(new HttpError(413, 'Body too large'));
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new HttpError(400, 'Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/api/login') {
    // Reachable before logging in, so it must never take the app down.
    return login(req, res).catch((e) => {
      console.error(e);
      if (res.headersSent) res.destroy();
      else send(res, 500, { error: 'Server error' });
    });
  }
  if (!isPublicPath(url.pathname) && !isAuthorized(req.headers, config.password)) {
    // Pages go to the login form (it also works inside an installed phone app); API calls get a plain 401.
    if (isPageRequest(req.method, url.pathname)) {
      res.writeHead(302, { Location: `/login?next=${encodeURIComponent(url.pathname + url.search)}`, 'Cache-Control': 'no-store' });
      return res.end();
    }
    return send(res, 401, { error: 'Auth required' });
  }
  const handler = routes[`${req.method} ${url.pathname}`];
  if (handler) {
    try {
      // Same-origin guard for state-changing calls.
      if (req.method === 'POST' && !String(req.headers['content-type'] || '').startsWith('application/json')) {
        throw new HttpError(415, 'JSON required');
      }
      const body = req.method === 'POST' ? await readBody(req) : null;
      return send(res, 200, await handler(req, url, body));
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(e);
      return send(res, status, { error: e.message });
    }
  }
  if (req.method !== 'GET') return send(res, 404, { error: 'Not found' });
  if (url.pathname === '/login' && (!config.password || isAuthorized(req.headers, config.password))) {
    res.writeHead(302, { Location: '/reports' });
    return res.end();
  }
  const PAGES = { '/': 'index.html', '/reports': 'reports.html', '/login': 'login.html' };
  const rel = PAGES[url.pathname] || decodeURIComponent(url.pathname).replace(/^\/+/, '');
  const file = path.resolve(config.publicDir, rel);
  if (!file.startsWith(config.publicDir + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, data, MIME[path.extname(file)] || 'application/octet-stream');
  });
});

server.listen(config.port, config.host, () => {
  console.log(`Momentum scanner → http://${config.host}:${config.port}`);
  console.log(`  data: ${provider.name}${provider.isDemo ? ' (SIMULATED)' : ''} | broker: ${broker.name}${broker.live ? ' (LIVE MONEY)' : broker.name === 'alpaca' ? ' (paper)' : ' (simulated)'}`);
  console.log('  data source and execution broker are independent — change the source in ⚙️ Settings');
  if (!LOOPBACK.has(config.host)) for (const u of phoneUrls()) console.log(`  phone (same Wi-Fi, password required): ${u}`);
});
