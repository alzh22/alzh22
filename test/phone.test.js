import test from 'node:test';
import assert from 'node:assert/strict';
import { isAuthorized, sessionToken, sessionCookie, readCookie, isPublicPath, isPageRequest, LoginThrottle, SESSION_COOKIE } from '../src/auth.js';
import { cleanSetup } from '../src/setup.js';

const PW = 'phone-pass-42';
const basic = (user, pass) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;

test('without APP_PASSWORD nothing asks for a login', () => {
  assert.equal(isAuthorized({}, ''), true);
});

test('a session cookie or Basic auth opens the app; anything else does not', () => {
  assert.equal(isAuthorized({}, PW), false);
  assert.equal(isAuthorized({ cookie: `theme=dark; ${SESSION_COOKIE}=${sessionToken(PW)}; x=1` }, PW), true);
  assert.equal(isAuthorized({ cookie: `${SESSION_COOKIE}=${sessionToken('other-pass-1')}` }, PW), false);
  assert.equal(isAuthorized({ cookie: `${SESSION_COOKIE}=` }, PW), false);
  assert.equal(isAuthorized({ authorization: basic('any', PW) }, PW), true);
  assert.equal(isAuthorized({ authorization: basic('any', 'wrong-pass-1') }, PW), false);
  assert.equal(isAuthorized({ authorization: 'Bearer abc' }, PW), false);
  assert.notEqual(sessionToken(PW), sessionToken(`${PW}x`), 'changing the password signs every device out');
});

test('the session cookie is HttpOnly, same-site and lasts 30 days', () => {
  const c = sessionCookie(PW);
  assert.match(c, /HttpOnly/);
  assert.match(c, /SameSite=Strict/);
  assert.match(c, /Max-Age=2592000/);
  assert.equal(readCookie(c.split(';')[0], SESSION_COOKIE), sessionToken(PW));
  assert.equal(readCookie('a=1; b=2', 'c'), '');
});

test('only the login page, the manifest and the icons are reachable without logging in', () => {
  for (const p of ['/login', '/api/login', '/manifest.json', '/icons/icon-192.png', '/icons/apple-touch-icon.png']) {
    assert.equal(isPublicPath(p), true, p);
  }
  for (const p of ['/', '/reports', '/reports.html', '/login.html', '/api/status', '/api/scan', '/api/setup', '/api/broker',
    '/icons/', '/icons/a/b.png', '/icons/..%2freports.html', '/icons/x.png/../../api', '/manifest.json/x']) {
    assert.equal(isPublicPath(p), false, p);
  }
  assert.equal(isPageRequest('GET', '/reports'), true);
  assert.equal(isPageRequest('GET', '/setup.html'), true);
  assert.equal(isPageRequest('GET', '/api/status'), false);
  assert.equal(isPageRequest('POST', '/'), false);
});

test('five wrong passwords lock one address for five minutes', () => {
  let t = 0;
  const th = new LoginThrottle({ now: () => t });
  for (let i = 0; i < 4; i++) th.fail('1.2.3.4');
  assert.equal(th.locked('1.2.3.4'), 0);
  th.fail('1.2.3.4');
  assert.equal(th.locked('1.2.3.4'), 300_000);
  assert.equal(th.locked('5.6.7.8'), 0, 'other devices are not affected');
  t += 300_001;
  assert.equal(th.locked('1.2.3.4'), 0);
  th.fail('1.2.3.4');
  th.ok('1.2.3.4');
  assert.equal(th.locked('1.2.3.4'), 0, 'a correct password clears the count');
  t = 1_000_000;
  for (let i = 0; i < 4; i++) th.fail('9.9.9.9');
  t += 600_001;
  th.fail('9.9.9.9');
  assert.equal(th.locked('9.9.9.9'), 0, 'failures spread over more than 10 minutes start a new count');
});

test('phone access is never saved without a password', () => {
  const rejects = (body, saved = {}) => assert.throws(() => cleanSetup(body, saved), (e) => e.status === 400);
  rejects({ phoneAccess: true });
  rejects({ phoneAccess: true, appPassword: 'short' });
  rejects({ phoneAccess: true, appPassword: 'has space 123' });

  const on = cleanSetup({ phoneAccess: true, appPassword: PW }, {});
  assert.equal(on.HOST, '0.0.0.0');
  assert.equal(on.APP_PASSWORD, PW);
  const kept = cleanSetup({ phoneAccess: true, appPassword: '' }, { HOST: '0.0.0.0', APP_PASSWORD: 'saved-pass-9' });
  assert.equal(kept.APP_PASSWORD, 'saved-pass-9', 'an empty field keeps the saved password');
  const off = cleanSetup({ phoneAccess: false }, { HOST: '0.0.0.0', APP_PASSWORD: 'saved-pass-9' });
  assert.equal(off.HOST, '127.0.0.1');
  assert.equal(off.APP_PASSWORD, '', 'turning phone access off also clears the password');
  const localPw = cleanSetup({ phoneAccess: false }, { HOST: '127.0.0.1', APP_PASSWORD: 'local-pass-77' });
  assert.equal('HOST' in localPw || 'APP_PASSWORD' in localPw, false, 'a password set for this computer only is left alone');
  const untouched = cleanSetup({}, { HOST: '0.0.0.0', APP_PASSWORD: 'saved-pass-9' });
  assert.equal('HOST' in untouched || 'APP_PASSWORD' in untouched, false, 'a save without the phone fields leaves them as they were');
});
