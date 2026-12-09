// Data-source registry. The data source is chosen independently of the broker that executes orders
// (BROKER=alpaca|demo): any source can feed the scanner while Alpaca Paper executes.
import { DemoProvider } from './demo.js';
import { PolygonProvider } from './polygon.js';
import { AlpacaDataProvider } from './alpaca.js';
import { IbkrProvider } from './ibkr.js';
import { ReferenceData, makeNewsSource } from '../reference.js';

export const DATA_SOURCES = [
  { id: 'alpaca', label: 'Alpaca' },
  { id: 'polygon', label: 'Massive (Polygon)' },
  { id: 'ibkr', label: 'Interactive Brokers (TWS / IB Gateway)' },
  { id: 'demo', label: 'Demo (simulated)' },
];
export const SOURCE_IDS = new Set(DATA_SOURCES.map((s) => s.id));
export const ALPACA_FEEDS = new Set(['auto', 'sip', 'iex', 'delayed_sip']);

/** What a source needs before it can be selected (keys are checked, never returned). */
export function sourceAvailability(id, cfg) {
  if (id === 'alpaca') return cfg.alpacaKey && cfg.alpacaSecret ? null : 'Add your Alpaca API keys first (🔑)';
  if (id === 'polygon') return cfg.polygonKey ? null : 'Add a Massive (Polygon) API key first (🔑)';
  return null;
}

export function createProvider(id, { config: cfg, store }) {
  const reference = new ReferenceData({ polygonKey: cfg.polygonKey, store });
  switch (id) {
    case 'polygon':
      return new PolygonProvider({ apiKey: cfg.polygonKey, store });
    case 'alpaca':
      return new AlpacaDataProvider({
        key: cfg.alpacaKey,
        secret: cfg.alpacaSecret,
        feed: cfg.alpacaDataFeed,
        live: cfg.alpacaLive,
        store,
        reference,
      });
    case 'ibkr':
      return new IbkrProvider({
        host: cfg.ibkrHost,
        port: cfg.ibkrPort,
        clientId: cfg.ibkrClientId,
        scanCode: cfg.ibkrScanCode,
        store,
        reference,
        news: makeNewsSource({ alpacaKey: cfg.alpacaKey, alpacaSecret: cfg.alpacaSecret, polygonKey: cfg.polygonKey }),
      });
    case 'demo':
      return new DemoProvider();
    default:
      throw new Error(`Unknown DATA_PROVIDER "${id}" — use alpaca, polygon, ibkr or demo`);
  }
}
