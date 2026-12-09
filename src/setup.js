// First-run setup: test API keys and save them to .env without editing files by hand.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';

export const ENV_FILE = path.join(ROOT, '.env');
const ALLOWED = ['DATA_PROVIDER', 'POLYGON_API_KEY', 'BROKER', 'ALPACA_KEY_ID', 'ALPACA_SECRET_KEY'];
const KEY_RE = /^[A-Za-z0-9_\-./+=]{8,200}$/;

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
    broker: e.BROKER || 'demo',
    polygonKey: mask(e.POLYGON_API_KEY),
    alpacaKey: mask(e.ALPACA_KEY_ID),
    alpacaSecret: mask(e.ALPACA_SECRET_KEY),
    live: e.ALPACA_LIVE === 'true',
  };
}

/** Validate input. Empty values mean "keep the saved one". Never touches ALPACA_LIVE. */
export function cleanSetup(body) {
  const saved = readEnv();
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
  out.DATA_PROVIDER = out.POLYGON_API_KEY ? 'polygon' : 'demo';
  out.BROKER = out.ALPACA_KEY_ID && out.ALPACA_SECRET_KEY ? 'alpaca' : 'demo';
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
