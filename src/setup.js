// First-run setup: test API keys and save them to .env without editing files by hand.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';
import { TwsClient, reqMarketDataType, reqMktData, cancelMktData } from './ibkr/tws.js';

export const ENV_FILE = path.join(ROOT, '.env');
const ALLOWED = [
  'DATA_PROVIDER',
  'POLYGON_API_KEY',
  'BROKER',
  'ALPACA_KEY_ID',
  'ALPACA_SECRET_KEY',
  'ALPACA_DATA_FEED',
  'IBKR_HOST',
  'IBKR_PORT',
  'IBKR_CLIENT_ID',
  'HOST',
  'APP_PASSWORD',
];
const KEY_RE = /^[A-Za-z0-9_\-./+=]{8,200}$/;
const SOURCES = ['alpaca', 'polygon', 'ibkr', 'demo'];
const FEEDS = ['auto', 'sip', 'iex', 'delayed_sip'];
const HOST_RE = /^[A-Za-z0-9.:-]{1,100}$/;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1'];

export function readEnv(file = ENV_FILE) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

/** Update only the given keys, keeping every other line (and comments) as is. */
export function writeEnv(updates, file = ENV_FILE) {
  const lines = fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').split(/\r?\n/)
    : fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8').split(/\r?\n/);
  const left = { ...updates };
  const next = lines.map((line) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (m && m[1] in left) {
      const v = left[m[1]];
      delete left[m[1]];
      return `${m[1]}=${v}`;
    }
    return line;
  });
  for (const [k, v] of Object.entries(left)) next.push(`${k}=${v}`);
  fs.writeFileSync(file, next.join('\n'), { mode: 0o600 });
}

const mask = (v) => (v ? `••••${v.slice(-4)}` : '');

export function setupStatus() {
  const e = readEnv();
  return {
    envExists: fs.existsSync(ENV_FILE),
    dataProvider: e.DATA_PROVIDER || 'demo',
    alpacaFeed: e.ALPACA_DATA_FEED || 'auto',
    ibkrHost: e.IBKR_HOST || '127.0.0.1',
    ibkrPort: e.IBKR_PORT || '0',
    ibkrClientId: e.IBKR_CLIENT_ID || '23',
    broker: e.BROKER || 'demo',
    polygonKey: mask(e.POLYGON_API_KEY),
    alpacaKey: mask(e.ALPACA_KEY_ID),
    alpacaSecret: mask(e.ALPACA_SECRET_KEY),
    live: e.ALPACA_LIVE === 'true',
    phoneAccess: !!e.HOST && !LOCAL_HOSTS.includes(e.HOST),
    appPasswordSet: !!e.APP_PASSWORD,
  };
}

/** Validate input. Empty values mean "keep the saved one". Never touches ALPACA_LIVE. */
export function cleanSetup(body, saved = readEnv()) {
  const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
  const pick = (field, envName) => {
    const v = String(body[field] ?? '').trim();
    if (!v) return saved[envName] || '';
    if (!KEY_RE.test(v)) throw Object.assign(new Error(`${envName} غير صحيح (بدون مسافات، 8 أحرف على الأقل)`), { status: 400 });
    return v;
  };
  const out = {
    POLYGON_API_KEY: pick('polygonKey', 'POLYGON_API_KEY'),
    ALPACA_KEY_ID: pick('alpacaKey', 'ALPACA_KEY_ID'),
    ALPACA_SECRET_KEY: pick('alpacaSecret', 'ALPACA_SECRET_KEY'),
  };
  const hasAlpaca = !!(out.ALPACA_KEY_ID && out.ALPACA_SECRET_KEY);

  // Market-data source: your explicit choice, else the saved one, else (first run) from the keys.
  const wanted = String(body.dataProvider ?? '').trim().toLowerCase();
  const savedSource = String(saved.DATA_PROVIDER || '').toLowerCase();
  let source = SOURCES.includes(wanted) ? wanted : SOURCES.includes(savedSource) ? savedSource : '';
  if (!source) source = out.POLYGON_API_KEY ? 'polygon' : hasAlpaca ? 'alpaca' : 'demo';
  if (source === 'polygon' && !out.POLYGON_API_KEY) throw bad('مصدر Massive (Polygon) يحتاج مفتاح Polygon');
  if (source === 'alpaca' && !hasAlpaca) throw bad('مصدر بيانات Alpaca يحتاج مفتاحي Alpaca');
  out.DATA_PROVIDER = source;

  // Execution broker: Alpaca (paper) whenever its keys exist — independent of the data source.
  out.BROKER = hasAlpaca ? 'alpaca' : 'demo';

  const feed = String(body.alpacaFeed ?? '').trim().toLowerCase();
  out.ALPACA_DATA_FEED = FEEDS.includes(feed) ? feed : FEEDS.includes(saved.ALPACA_DATA_FEED) ? saved.ALPACA_DATA_FEED : 'auto';

  // IBKR connection (market data only — the app never sends orders to IBKR).
  const host = String(body.ibkrHost ?? '').trim();
  if (host && !HOST_RE.test(host)) throw bad('عنوان TWS غير صحيح');
  out.IBKR_HOST = host || saved.IBKR_HOST || '127.0.0.1';
  const int = (field, envName, max, def) => {
    const v = String(body[field] ?? '').trim();
    if (!v) return saved[envName] || def;
    if (!/^\d{1,10}$/.test(v) || Number(v) > max) throw bad(`${envName} غير صحيح`);
    return String(Number(v));
  };
  out.IBKR_PORT = int('ibkrPort', 'IBKR_PORT', 65535, '0');
  out.IBKR_CLIENT_ID = int('ibkrClientId', 'IBKR_CLIENT_ID', 2147483647, '23');

  // Phone access (same Wi-Fi): the app listens on the network, and only ever behind a password.
  if (typeof body.phoneAccess === 'boolean') {
    if (body.phoneAccess) {
      const pw = String(body.appPassword ?? '').trim();
      if (pw && !KEY_RE.test(pw)) throw bad('كلمة مرور الجوال غير صحيحة (8 أحرف على الأقل، بدون مسافات)');
      out.APP_PASSWORD = pw || saved.APP_PASSWORD || '';
      if (!out.APP_PASSWORD) throw bad('اكتب كلمة مرور للوصول من الجوال (8 أحرف على الأقل)');
      const savedHost = String(saved.HOST || '');
      out.HOST = savedHost && !LOCAL_HOSTS.includes(savedHost) ? savedHost : '0.0.0.0';
    } else if (saved.HOST && !LOCAL_HOSTS.includes(String(saved.HOST))) {
      // Turning phone access off: back to this computer only, without the phone password.
      out.HOST = '127.0.0.1';
      out.APP_PASSWORD = '';
    }
  }

  for (const k of Object.keys(out)) if (!ALLOWED.includes(k)) delete out[k];
  return out;
}

async function tryFetch(url, headers) {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { ok: res.ok, status: res.status, json, text };
  } catch (e) {
    return { ok: false, status: 0, error: e.message };
  }
}

export async function testPolygon(key) {
  if (!key) return { ok: false, message: 'لا يوجد مفتاح Polygon — ستُستخدم البيانات التجريبية' };
  const r = await tryFetch('https://api.polygon.io/v2/snapshot/locale/us/markets/stocks/tickers/AAPL', {
    Authorization: `Bearer ${key}`,
  });
  if (r.ok) {
    const q = r.json?.ticker?.lastQuote;
    return {
      ok: true,
      message: q ? 'متصل ✓ — البيانات اللحظية وأسعار العرض والطلب متاحة' : 'متصل، لكن خطتك لا تشمل أسعار العرض والطلب (Quotes) → السبريد سيبقى N/A ولن يتأهل أي سهم. رقِّ الخطة.',
      quotes: !!q,
    };
  }
  if (r.status === 401) return { ok: false, message: 'المفتاح مرفوض (401) — تأكد أنك نسخته كاملاً' };
  if (r.status === 403) return { ok: false, message: 'خطتك لا تشمل البيانات اللحظية (403) — رقِّ خطة الأسهم' };
  if (!r.status) return { ok: false, message: 'لا يمكن الوصول إلى polygon.io — تحقق من الإنترنت' };
  return { ok: false, message: `Polygon error ${r.status}: ${r.json?.message || r.json?.error || ''}`.trim() };
}

/** Which Alpaca market-data feed these keys may use in real time. */
export async function testAlpacaData(key, secret) {
  if (!key || !secret) return { ok: false, message: 'لا توجد مفاتيح Alpaca' };
  const headers = { 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret };
  const latest = (feed) => tryFetch(`https://data.alpaca.markets/v2/stocks/quotes/latest?symbols=SPY&feed=${feed}`, headers);
  const sip = await latest('sip');
  if (sip.ok) return { ok: true, feed: 'sip', message: 'بيانات SIP لحظية ومجمّعة لكل البورصات ✓ — صالحة للقرارات اللحظية' };
  if (sip.status === 403) {
    const iex = await latest('iex');
    if (iex.ok) {
      return {
        ok: false,
        feed: 'iex',
        message:
          'الخطة المجانية: لحظي من بورصة IEX فقط (≈2% من الحجم، لا صفقات قبل 08:00 ص، بدون NBBO) وSIP متأخرة 15 دقيقة → يعمل الماسح للعرض لكن الشراء يبقى مقفلاً. البيانات اللحظية الكاملة تحتاج Algo Trader Plus.',
      };
    }
  }
  if (sip.status === 401) return { ok: false, message: 'مفاتيح Alpaca مرفوضة' };
  if (!sip.status) return { ok: false, message: 'لا يمكن الوصول إلى data.alpaca.markets — تحقق من الإنترنت' };
  return { ok: false, message: `Alpaca data error ${sip.status}: ${sip.json?.message || ''}`.trim() };
}

const NOT_SUBSCRIBED = new Set([354, 2186, 10089, 10090, 10167, 10168, 10186, 10197]);
const DELAYED_INSTEAD = new Set([2186, 10167]); // TWS: "…You elected to receive delayed market data instead"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Connect to TWS / IB Gateway and check real-time entitlement on one stock per US network. */
export async function testIbkr(host = '127.0.0.1', port = 0, clientId = 24) {
  const ports = port ? [port] : [7497, 7496, 4002, 4001];
  let client = null;
  let used = null;
  const msgs = [];
  for (const p of ports) {
    const c = new TwsClient({ host, port: p, clientId, timeoutMs: 5000 });
    c.on('message', (m) => msgs.push(m));
    try {
      await c.connect();
      client = c;
      used = p;
      break;
    } catch (e) {
      if (/already in use|handshake/.test(e.message)) return { ok: false, message: `TWS على المنفذ ${p}: ${e.message}` };
    }
  }
  if (!client) {
    return { ok: false, message: `TWS / IB Gateway غير مفتوح (جُرّبت المنافذ ${ports.join('، ')}). افتح TWS وسجّل الدخول وفعّل Enable ActiveX and Socket Clients.` };
  }
  // Two symbols per network: TWS sometimes sends nothing at all for a symbol (seen live for AAPL/IBM/SPY
  // on an account without subscriptions), so the clearest answer of the pair is reported.
  let nextId = 9101;
  const probes = [
    { net: 'NASDAQ (Network C)', syms: [['AAPL', 'NASDAQ'], ['MSFT', 'NASDAQ']] },
    { net: 'NYSE (Network A)', syms: [['IBM', 'NYSE'], ['F', 'NYSE']] },
    { net: 'NYSE Arca (Network B)', syms: [['SPY', 'ARCA'], ['IWM', 'ARCA']] },
  ].map((p) => ({ ...p, reqs: p.syms.map(([symbol, primaryExchange]) => ({ id: nextId++, symbol, c: { symbol, exchange: 'SMART', primaryExchange, currency: 'USD' } })) }));
  try {
    client.send(reqMarketDataType(1));
    for (const p of probes) for (const r of p.reqs) client.send(reqMktData(r.id, r.c));
    await sleep(3000);
    for (const p of probes) for (const r of p.reqs) client.send(cancelMktData(r.id));
  } finally {
    setTimeout(() => client.close(), 200);
  }
  const paper = /(^|,)D/.test(msgs.find((m) => m.type === 'managedAccounts')?.accounts || '');
  const verdict = (id) => {
    const err = msgs.find((m) => m.type === 'error' && m.reqId === id && m.code !== 366);
    const type = msgs.find((m) => m.type === 'marketDataType' && m.reqId === id)?.marketDataType;
    const ticks = msgs.some((m) => m.type === 'tickPrice' && m.reqId === id && m.price > 0);
    if ((err && DELAYED_INSTEAD.has(err.code)) || (type && type !== 1)) return { rank: 2, ok: false, text: 'متأخر 15 دقيقة (غير مشترك)' };
    if (err && NOT_SUBSCRIBED.has(err.code)) return { rank: 1, ok: false, text: 'غير مشترك' };
    if (err) return { rank: 1, ok: false, text: `خطأ ${err.code}` };
    if (ticks) return { rank: 3, ok: true, text: 'لحظي' };
    return { rank: 0, ok: false, text: 'لا أسعار' };
  };
  const lines = probes.map((p) => {
    const best = p.reqs.map((r) => ({ ...verdict(r.id), symbol: r.symbol })).sort((a, b) => b.rank - a.rank)[0];
    return { net: p.net, ok: best.ok, text: `${best.text} — ${best.symbol}` };
  });
  const head = `متصل بـ TWS على المنفذ ${used} (إصدار ${client.serverVersion}، ${paper ? 'حساب Paper' : 'حساب حقيقي — يُستخدم للبيانات فقط، بلا أوامر'})`;
  const detail = lines.map((l) => `${l.net}: ${l.text}`).join(' · ');
  const allLive = lines.every((l) => l.ok);
  return {
    ok: allLive,
    message: allLive
      ? `${head} ✓ — ${detail}. سيتحقق التطبيق تلقائياً أن البيانات مجمّعة (وليست Cboe One/IEX المجانية) قبل فتح الشراء.`
      : `${head} — ${detail}. للبيانات اللحظية المجمّعة اشترك في NYSE (Network A) وNYSE American/Arca (Network B) وNASDAQ (Network C) Level 1.`,
  };
}

export async function testAlpaca(key, secret) {
  if (!key || !secret) return { ok: false, message: 'لا توجد مفاتيح Alpaca — سيُستخدم الوسيط المحاكي' };
  const r = await tryFetch('https://paper-api.alpaca.markets/v2/account', {
    'APCA-API-KEY-ID': key,
    'APCA-API-SECRET-KEY': secret,
  });
  if (r.ok) return { ok: true, message: `حساب Paper متصل ✓ — القوة الشرائية $${Number(r.json?.buying_power || 0).toLocaleString('en-US')}` };
  if (r.status === 401 || r.status === 403) {
    return { ok: false, message: 'المفاتيح مرفوضة — تأكد أنها مفاتيح Paper (أنشئها من لوحة Paper Trading)' };
  }
  if (!r.status) return { ok: false, message: 'لا يمكن الوصول إلى alpaca.markets — تحقق من الإنترنت' };
  return { ok: false, message: `Alpaca error ${r.status}: ${r.json?.message || ''}`.trim() };
}
