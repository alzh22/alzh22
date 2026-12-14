// Minimal TWS / IB Gateway socket client (market data only — it never sends orders).
// Message layouts follow IBKR's official TWS API 10.52 client. We negotiate server version
// <= 200 so TWS keeps the classic NUL-separated text protocol (protobuf starts at 201).
import net from 'node:net';
import { EventEmitter } from 'node:events';

export const MIN_CLIENT_VER = 100;
export const MAX_CLIENT_VER = 200;
const MIN_SERVER_VER_SYNT_REALTIME_BARS = 124; // keepUpToDate bars, no version field
const MIN_SERVER_VER_ENCODE_MSG_ASCII7 = 153; // TWS escapes non-ASCII text as \uXXXX
const MIN_SERVER_VER_ADVANCED_ORDER_REJECT = 166;
const MIN_SERVER_VER_ERROR_TIME = 194;
const MIN_SERVER_VER_HISTORICAL_DATA_END = 196;

export const OUT = {
  REQ_MKT_DATA: 1,
  CANCEL_MKT_DATA: 2,
  REQ_HISTORICAL_DATA: 20,
  REQ_SCANNER_SUBSCRIPTION: 22,
  CANCEL_SCANNER_SUBSCRIPTION: 23,
  CANCEL_HISTORICAL_DATA: 25,
  REQ_MARKET_DATA_TYPE: 59,
  START_API: 71,
};

export const IN = {
  TICK_PRICE: 1,
  TICK_SIZE: 2,
  ERR_MSG: 4,
  NEXT_VALID_ID: 9,
  MANAGED_ACCTS: 15,
  HISTORICAL_DATA: 17,
  SCANNER_DATA: 20,
  TICK_GENERIC: 45,
  TICK_STRING: 46,
  CURRENT_TIME: 49,
  MARKET_DATA_TYPE: 58,
  TICK_REQ_PARAMS: 81,
  HISTORICAL_DATA_UPDATE: 90,
  HISTORICAL_DATA_END: 108,
};

export const TICK = {
  BID: 1,
  ASK: 2,
  LAST: 4,
  HIGH: 6,
  LOW: 7,
  VOLUME: 8,
  CLOSE: 9,
  OPEN: 14,
  DELAYED_BID: 66,
  DELAYED_ASK: 67,
  DELAYED_LAST: 68,
  DELAYED_CLOSE: 75,
};

/** 1 real-time, 2 frozen, 3 delayed, 4 delayed-frozen. */
export const MARKET_DATA_TYPE = { 1: 'REALTIME', 2: 'FROZEN', 3: 'DELAYED', 4: 'DELAYED_FROZEN' };

// ---------- encoding ----------
function field(v) {
  if (v === null || v === undefined) v = '';
  if (typeof v === 'boolean') v = v ? 1 : 0;
  const s = String(v);
  if (/[^\x20-\x7e]/.test(s)) throw new Error(`Non-ASCII value not allowed in TWS message: ${s}`);
  return `${s}\0`;
}

function frame(text) {
  const body = Buffer.from(text, 'ascii');
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length);
  return Buffer.concat([head, body]);
}

/** One request: msgId + fields, NUL-terminated, 4-byte length prefix. */
export function encode(msgId, fields) {
  return frame(field(msgId) + fields.map(field).join(''));
}

export function handshake() {
  return Buffer.concat([Buffer.from('API\0', 'ascii'), frame(`v${MIN_CLIENT_VER}..${MAX_CLIENT_VER}`)]);
}

export const startApi = (clientId) => encode(OUT.START_API, [2, clientId, '']);
export const reqMarketDataType = (type) => encode(OUT.REQ_MARKET_DATA_TYPE, [1, type]);

/** Contract fields shared by reqMktData / reqHistoricalData (stocks only). */
function contractFields(c) {
  return [
    c.conId || 0,
    c.symbol || '',
    c.secType || 'STK',
    '', // lastTradeDateOrContractMonth
    '', // strike (unset)
    '', // right
    '', // multiplier
    c.exchange || 'SMART',
    c.primaryExchange || '',
    c.currency || 'USD',
    c.localSymbol || '',
    c.tradingClass || '',
  ];
}

export function reqMktData(reqId, contract, { genericTicks = '', snapshot = false } = {}) {
  // VERSION 11 · contract · deltaNeutral=0 · generic ticks · snapshot · regulatorySnapshot · options
  return encode(OUT.REQ_MKT_DATA, [11, reqId, ...contractFields(contract), 0, genericTicks, snapshot, 0, '']);
}

export const cancelMktData = (reqId) => encode(OUT.CANCEL_MKT_DATA, [2, reqId]);

export function reqHistoricalData(reqId, contract, { endDateTime = '', duration, barSize, whatToShow = 'TRADES', useRTH = 0, formatDate = 2, keepUpToDate = false }) {
  return encode(OUT.REQ_HISTORICAL_DATA, [
    reqId,
    ...contractFields(contract),
    0, // includeExpired
    endDateTime,
    barSize,
    duration,
    useRTH,
    whatToShow,
    formatDate,
    keepUpToDate,
    '', // chartOptions
  ]);
}

export const cancelHistoricalData = (reqId) => encode(OUT.CANCEL_HISTORICAL_DATA, [1, reqId]);

const tagValues = (list = []) => list.map(([k, v]) => `${k}=${v};`).join('');

export function reqScannerSubscription(reqId, s, filterOptions = []) {
  const num = (v) => (v == null ? '' : v);
  const dbl = (v) => (v == null ? '' : Number.isInteger(v) ? v.toFixed(1) : String(v)); // like the official client
  return encode(OUT.REQ_SCANNER_SUBSCRIPTION, [
    reqId,
    num(s.numberOfRows ?? -1),
    s.instrument || 'STK',
    s.locationCode || 'STK.US.MAJOR',
    s.scanCode,
    dbl(s.abovePrice),
    dbl(s.belowPrice),
    num(s.aboveVolume),
    '', // marketCapAbove
    '', // marketCapBelow
    '', // moodyRatingAbove
    '', // moodyRatingBelow
    '', // spRatingAbove
    '', // spRatingBelow
    '', // maturityDateAbove
    '', // maturityDateBelow
    '', // couponRateAbove
    '', // couponRateBelow
    0, // excludeConvertible
    '', // averageOptionVolumeAbove
    '', // scannerSettingPairs
    s.stockTypeFilter || '',
    tagValues(filterOptions),
    '', // scannerSubscriptionOptions
  ]);
}

export const cancelScannerSubscription = (reqId) => encode(OUT.CANCEL_SCANNER_SUBSCRIPTION, [1, reqId]);

// ---------- decoding ----------
/** Split a byte stream into complete frames; returns the unread remainder. */
export function readFrames(buf) {
  const frames = [];
  let off = 0;
  while (buf.length - off >= 4) {
    const size = buf.readUInt32BE(off);
    if (buf.length - off - 4 < size) break;
    frames.push(buf.subarray(off + 4, off + 4 + size));
    off += 4 + size;
  }
  return { frames, rest: buf.subarray(off) };
}

export function splitFields(frameBuf) {
  const parts = frameBuf.toString('utf8').split('\0');
  if (parts.at(-1) === '') parts.pop();
  return parts;
}

class Cursor {
  constructor(fields) {
    this.f = fields;
    this.i = 0;
  }
  str() {
    return this.f[this.i++] ?? '';
  }
  text(ascii7) {
    const s = this.str();
    return ascii7 ? s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))) : s;
  }
  int() {
    const s = this.str();
    if (s === '') return null;
    const n = parseInt(s, 10);
    return Number.isFinite(n) ? n : null;
  }
  num() {
    const s = this.str();
    if (s === '' || s === 'Infinity' || s === '-Infinity') return null;
    const n = Number(s);
    // TWS uses DBL_MAX / huge decimals for "unset"
    return Number.isFinite(n) && Math.abs(n) < 1e30 ? n : null;
  }
}

/** Decode one incoming message (fields[0] = message id). */
export function decodeMessage(fields, sv) {
  const c = new Cursor(fields);
  const id = c.int();
  switch (id) {
    case IN.TICK_PRICE: {
      c.int(); // version
      return { type: 'tickPrice', reqId: c.int(), tickType: c.int(), price: c.num(), size: c.num(), attrMask: c.int() };
    }
    case IN.TICK_SIZE:
      c.int();
      return { type: 'tickSize', reqId: c.int(), tickType: c.int(), size: c.num() };
    case IN.TICK_STRING:
      c.int();
      return { type: 'tickString', reqId: c.int(), tickType: c.int(), value: c.str() };
    case IN.TICK_GENERIC:
      c.int();
      return { type: 'tickGeneric', reqId: c.int(), tickType: c.int(), value: c.num() };
    case IN.ERR_MSG: {
      if (sv < MIN_SERVER_VER_ERROR_TIME) c.int();
      const reqId = c.int();
      const code = c.int();
      const message = c.text(sv >= MIN_SERVER_VER_ENCODE_MSG_ASCII7);
      if (sv >= MIN_SERVER_VER_ADVANCED_ORDER_REJECT) c.str();
      return { type: 'error', reqId, code, message };
    }
    case IN.NEXT_VALID_ID:
      c.int();
      return { type: 'nextValidId', orderId: c.int() };
    case IN.MANAGED_ACCTS:
      c.int();
      return { type: 'managedAccounts', accounts: c.str() };
    case IN.CURRENT_TIME:
      c.int();
      return { type: 'currentTime', time: c.int() };
    case IN.MARKET_DATA_TYPE:
      c.int();
      return { type: 'marketDataType', reqId: c.int(), marketDataType: c.int() };
    case IN.TICK_REQ_PARAMS:
      return { type: 'tickReqParams', reqId: c.int(), minTick: c.num(), bboExchange: c.str(), snapshotPermissions: c.int() };
    case IN.SCANNER_DATA: {
      c.int();
      const reqId = c.int();
      const n = c.int() || 0;
      const items = [];
      for (let k = 0; k < n; k++) {
        items.push({
          rank: c.int(),
          conId: c.int(),
          symbol: c.str(),
          secType: c.str(),
          lastTradeDate: c.str(),
          strike: c.num(),
          right: c.str(),
          exchange: c.str(),
          currency: c.str(),
          localSymbol: c.str(),
          marketName: c.str(),
          tradingClass: c.str(),
          distance: c.str(),
          benchmark: c.str(),
          projection: c.str(),
          legs: c.str(),
        });
      }
      return { type: 'scannerData', reqId, items };
    }
    case IN.HISTORICAL_DATA: {
      if (sv < MIN_SERVER_VER_SYNT_REALTIME_BARS) c.int();
      const reqId = c.int();
      let start = null;
      let end = null;
      if (sv < MIN_SERVER_VER_HISTORICAL_DATA_END) {
        start = c.str();
        end = c.str();
      }
      const n = c.int() || 0;
      const bars = [];
      for (let k = 0; k < n; k++) {
        const date = c.str();
        const o = c.num();
        const h = c.num();
        const l = c.num();
        const cl = c.num();
        const v = c.num();
        const wap = c.num();
        if (sv < MIN_SERVER_VER_SYNT_REALTIME_BARS) c.str(); // hasGaps
        const count = c.int();
        bars.push({ date, o, h, l, c: cl, v, wap, count });
      }
      // Older servers have no separate HISTORICAL_DATA_END message.
      return { type: 'historicalData', reqId, bars, ended: sv < MIN_SERVER_VER_HISTORICAL_DATA_END, start, end };
    }
    case IN.HISTORICAL_DATA_END:
      return { type: 'historicalDataEnd', reqId: c.int(), start: c.str(), end: c.str() };
    case IN.HISTORICAL_DATA_UPDATE: {
      const reqId = c.int();
      const count = c.int();
      const date = c.str();
      const o = c.num();
      const cl = c.num(); // note the order: open, close, high, low
      const h = c.num();
      const l = c.num();
      const wap = c.num();
      const v = c.num();
      return { type: 'historicalDataUpdate', reqId, bar: { date, o, h, l, c: cl, v, wap, count } };
    }
    default:
      return { type: 'other', id };
  }
}

/** Bar time (formatDate=2 gives epoch seconds for intraday bars) → epoch ms. */
export function barTime(date) {
  if (/^\d{9,11}$/.test(date)) return Number(date) * 1000;
  return null;
}

// ---------- connection ----------
export class TwsClient extends EventEmitter {
  constructor({ host = '127.0.0.1', port, clientId, timeoutMs = 6000 }) {
    super();
    Object.assign(this, { host, port, clientId, timeoutMs });
    this.sock = null;
    this.serverVersion = null;
    this.ready = false;
    this.nextReqId = 1000;
  }

  newId() {
    return this.nextReqId++;
  }

  connect() {
    return new Promise((resolve, reject) => {
      let buf = Buffer.alloc(0);
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) {
          this.close();
          reject(err);
        } else resolve(this);
      };
      const timer = setTimeout(
        () => done(new Error(`TWS did not complete the API handshake on ${this.host}:${this.port} — check that the API is enabled in TWS`)),
        this.timeoutMs,
      );
      const sock = net.createConnection({ host: this.host, port: this.port });
      this.sock = sock;
      sock.setNoDelay(true);
      sock.on('connect', () => sock.write(handshake()));
      sock.on('error', (e) => {
        const msg =
          e.code === 'ECONNREFUSED'
            ? `TWS / IB Gateway is not listening on ${this.host}:${this.port} — open TWS, log in, and enable API socket clients`
            : `TWS connection error: ${e.message}`;
        if (!settled) done(new Error(msg));
        else this.emit('disconnected', msg);
      });
      sock.on('close', () => {
        this.ready = false;
        if (!settled) done(new Error('TWS closed the connection during the handshake'));
        this.emit('disconnected', 'TWS connection closed');
      });
      sock.on('data', (chunk) => {
        buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
        const { frames, rest } = readFrames(buf);
        buf = rest;
        for (const fr of frames) {
          const fields = splitFields(fr);
          if (this.serverVersion == null) {
            this.serverVersion = Number(fields[0]);
            if (!(this.serverVersion >= MIN_SERVER_VER_SYNT_REALTIME_BARS)) {
              return done(new Error(`TWS server version ${fields[0]} is too old — update TWS`));
            }
            sock.write(startApi(this.clientId));
            continue;
          }
          const msg = decodeMessage(fields, this.serverVersion);
          if (!this.ready && msg.type === 'error' && msg.code === 326) {
            return done(new Error(`Client ID ${this.clientId} is already in use in TWS — set another IBKR_CLIENT_ID`));
          }
          if (!this.ready && msg.type === 'nextValidId') {
            this.ready = true;
            done();
          }
          this.emit('message', msg);
        }
      });
    });
  }

  send(buf) {
    if (!this.sock || this.sock.destroyed || !this.ready) throw new Error('Not connected to TWS');
    this.sock.write(buf);
  }

  close() {
    this.ready = false;
    if (this.sock && !this.sock.destroyed) this.sock.destroy();
  }
}
