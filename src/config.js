// Aturan tetap. Nilai di sini berasal dari prototipe bk-memecoin-screener.html.
// Jangan ubah tanpa sadar: tes di test/rules.test.js bergantung pada angka ini.

export const CHAINS = {
  solana: { key: 'solana', label: 'SOL', goPlusChainId: null },
  bsc: { key: 'bsc', label: 'BNB', goPlusChainId: '56' },
  ethereum: { key: 'ethereum', label: 'ETH', goPlusChainId: '1' },
};

export const CHAIN_KEYS = Object.keys(CHAINS);

export const RULES = {
  minLiquidityUsd: 15000,
  minVolume24hUsd: 30000,
  minAgeHours: 6,
  sl: 0.75, // exit di entry x 0.75
  tp1: 2, // entry x 2
  tp2: 3, // entry x 3, tutup posisi
  signalScore: 70,
  unverifiedScoreCap: 69,
  shortlistSize: 12, // jumlah kandidat yang dicek keamanannya per scan
  signalHistoryLimit: 300,
};

export const WEIGHTS = {
  sec: 20,
  liq: 15,
  act: 15,
  hold: 10,
  age: 10,
  dev: 10,
  nar: 10,
  ctx: 10,
};

export const FACTOR_LABELS = {
  sec: 'keamanan',
  liq: 'likuiditas',
  act: 'aktivitas',
  hold: 'holder',
  age: 'umur',
  dev: 'developer',
  nar: 'narasi',
  ctx: 'pasar',
};

export const API = {
  dexscreener: 'https://api.dexscreener.com',
  goplus: 'https://api.gopluslabs.io',
  rugcheck: 'https://api.rugcheck.xyz',
};

export const SCAN_INTERVAL_MS = Number(process.env.SCAN_INTERVAL_MS || 5 * 60 * 1000);
export const PORT = Number(process.env.PORT || 3000);

export function chainLabel(chain) {
  return CHAINS[chain] ? CHAINS[chain].label : String(chain || '?');
}
