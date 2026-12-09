import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  /* no .env file — use process env / defaults */
}

const env = process.env;

export const config = {
  port: Number(env.PORT || 3000),
  host: env.HOST || '127.0.0.1',
  password: env.APP_PASSWORD || '',
  dataProvider: (env.DATA_PROVIDER || 'demo').toLowerCase(),
  polygonKey: env.POLYGON_API_KEY || '',
  broker: (env.BROKER || 'demo').toLowerCase(),
  alpacaKey: env.ALPACA_KEY_ID || '',
  alpacaSecret: env.ALPACA_SECRET_KEY || '',
  alpacaLive: env.ALPACA_LIVE === 'true',
  // Data source is independent of the broker. Alpaca data feed: auto | sip | iex | delayed_sip
  alpacaDataFeed: (env.ALPACA_DATA_FEED || 'auto').toLowerCase(),
  // IBKR market data through TWS / IB Gateway. Port 0 = try 7497, 7496, 4002, 4001.
  ibkrHost: env.IBKR_HOST || '127.0.0.1',
  ibkrPort: Number(env.IBKR_PORT || 0),
  ibkrClientId: Number(env.IBKR_CLIENT_ID || 23),
  ibkrScanCode: env.IBKR_SCAN_CODE || 'TOP_PERC_GAIN',
  dataDir: path.resolve(ROOT, env.DATA_DIR || 'data'),
  publicDir: path.join(ROOT, 'public'),
};
