// Login for phone access (Momentum Nova). Only active when APP_PASSWORD is set.
// A signed session cookie works inside an app installed on the phone's home screen, where the
// browser's Basic-auth prompt may never appear. Basic auth is still accepted (e.g. curl -u).
import crypto from 'node:crypto';

export const SESSION_COOKIE = 'mn_session';
export const SESSION_DAYS = 30;

/** Constant-time string comparison. */
export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Derived from the password, so changing the password signs every device out. */
export const sessionToken = (password) =>
  crypto.createHmac('sha256', String(password)).update('momentum-nova-session-v1').digest('hex');

export const sessionCookie = (password) =>
  `${SESSION_COOKIE}=${sessionToken(password)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86_400}`;

export function readCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

export function isAuthorized(headers, password) {
  if (!password) return true;
  const cookie = readCookie(headers.cookie, SESSION_COOKIE);
  if (cookie && safeEqual(cookie, sessionToken(password))) return true;
  const h = String(headers.authorization || '');
  if (!h.startsWith('Basic ')) return false;
  const pass = Buffer.from(h.slice(6), 'base64').toString().split(':').slice(1).join(':');
  return safeEqual(pass, password);
}

/** Reachable without logging in: the login page and what a phone needs to install the app. */
export const isPublicPath = (p) =>
  p === '/login' || p === '/api/login' || p === '/manifest.json' || /^\/icons\/[\w-]+\.png$/.test(p);

/** Page loads are sent to the login page; API calls get a plain 401. */
export const isPageRequest = (method, p) => method === 'GET' && (p === '/' || p === '/reports' || p.endsWith('.html'));

/** 5 wrong passwords from one address within 10 minutes lock that address out for 5 minutes. */
export class LoginThrottle {
  constructor({ max = 5, windowMs = 600_000, lockMs = 300_000, now = () => Date.now() } = {}) {
    Object.assign(this, { max, windowMs, lockMs, now, seen: new Map() });
  }

  /** Milliseconds left on a lock, or 0. */
  locked(ip) {
    const e = this.seen.get(ip);
    if (!e?.until) return 0;
    const left = e.until - this.now();
    if (left > 0) return left;
    this.seen.delete(ip);
    return 0;
  }

  fail(ip) {
    const t = this.now();
    const e = this.seen.get(ip);
    const next = !e || t - e.first > this.windowMs ? { first: t, count: 1, until: 0 } : { ...e, count: e.count + 1 };
    if (next.count >= this.max) next.until = t + this.lockMs;
    this.seen.set(ip, next);
  }

  ok(ip) {
    this.seen.delete(ip);
  }
}
