// PERAN: pengumpul data.
// Mengambil daftar token dari DexScreener (profiles + boosts), lalu pair per token,
// dan memilih pair dengan likuiditas terbesar per token. Semua API publik tanpa key.

import { API, CHAINS, RULES } from './config.js';
import { num } from './lib/utils.js';

const SOURCES = [
  { name: 'profiles', url: `${API.dexscreener}/token-profiles/latest/v1`, boost: false },
  { name: 'boostsLatest', url: `${API.dexscreener}/token-boosts/latest/v1`, boost: true },
  { name: 'boostsTop', url: `${API.dexscreener}/token-boosts/top/v1`, boost: true },
];

export function extractUniverse(sourceResults, signalAddresses = []) {
  const map = { solana: {}, bsc: {}, ethereum: {} };
  const boostSet = new Set();

  for (const result of sourceResults) {
    const tokens = Array.isArray(result.data) ? result.data : [];
    for (const token of tokens) {
      if (!token || !map[token.chainId] || !token.tokenAddress) continue;
      map[token.chainId][token.tokenAddress] = true;
      if (result.boost) boostSet.add(`${token.chainId}:${token.tokenAddress}`);
    }
  }

  // Sinyal terbuka harus tetap dipantau walau sudah keluar dari daftar profil/boost.
  for (const signal of signalAddresses) {
    if (map[signal.chain]) map[signal.chain][signal.addr] = true;
  }

  return { map, boostSet };
}

export async function collectUniverse({ getJson, signalAddresses = [], errors = [] }) {
  const results = [];
  for (const source of SOURCES) {
    try {
      const data = await getJson(source.url);
      results.push({ data, boost: source.boost });
    } catch (err) {
      errors.push({ api: `dexscreener:${source.name}`, message: err.message });
      results.push({ data: [], boost: source.boost });
    }
  }
  return extractUniverse(results, signalAddresses);
}

export function chunkAddresses(addresses, size = 30) {
  const chunks = [];
  for (let i = 0; i < addresses.length; i += size) chunks.push(addresses.slice(i, i + size));
  return chunks;
}

export async function fetchPairs(map, { getJson, errors = [] }) {
  const pairs = [];
  const buckets = [];
  for (const chain of Object.keys(map)) {
    for (const chunk of chunkAddresses(Object.keys(map[chain]))) {
      buckets.push({ chain, chunk });
    }
  }

  for (const { chain, chunk } of buckets) {
    const url = `${API.dexscreener}/tokens/v1/${chain}/${chunk.join(',')}`;
    try {
      const data = await getJson(url);
      if (Array.isArray(data)) pairs.push(...data);
    } catch (err) {
      errors.push({ api: `dexscreener:pairs:${chain}`, message: err.message });
    }
  }
  return pairs;
}

// Satu pair per token: likuiditas USD terbesar.
export function pickBestPairs(pairs) {
  const best = new Map();
  for (const pair of Array.isArray(pairs) ? pairs : []) {
    if (!pair || !pair.baseToken || !CHAINS[pair.chainId]) continue;
    const key = `${pair.chainId}:${pair.baseToken.address}`;
    const liquidity = num(pair.liquidity && pair.liquidity.usd);
    const current = best.get(key);
    if (!current || liquidity > current.liquidity) {
      best.set(key, { pair, liquidity });
    }
  }
  return Array.from(best.values(), (entry) => entry.pair);
}

// Normalisasi pair -> kandidat dengan faktor 0-100. Rumus dari prototipe.
export function normalizePair(pair, { boost = false, now = Date.now() } = {}) {
  const liq = num(pair.liquidity && pair.liquidity.usd);
  const v24 = num(pair.volume && pair.volume.h24);
  const tx1 = (pair.txns && pair.txns.h1) || { buys: 0, sells: 0 };
  const buys = num(tx1.buys);
  const sells = num(tx1.sells);
  const age = pair.pairCreatedAt ? (now - pair.pairCreatedAt) / 36e5 : 0;
  const socials = (pair.info && pair.info.socials) || [];
  const hasSocial = (type) => socials.some((s) => s.type === type);
  const hasWebsite = Boolean(pair.info && pair.info.websites && pair.info.websites.length);
  const ratio = buys + sells ? buys / (buys + sells) : 0.5;
  const turnover = liq ? v24 / liq : 0;
  const tx24 = (pair.txns && pair.txns.h24) || { buys: 0, sells: 0 };

  return {
    chain: pair.chainId,
    addr: pair.baseToken.address,
    sym: pair.baseToken.symbol || '?',
    nm: pair.baseToken.name || '',
    url: pair.url || '',
    px: num(pair.priceUsd),
    liq,
    v24,
    mc: num(pair.marketCap || pair.fdv),
    age,
    ch1: num(pair.priceChange && pair.priceChange.h1),
    F: {
      liq: clampFactor(((Math.log10(Math.max(liq, 1)) - 4) / 1.7) * 100, 100),
      act:
        clampFactor(((ratio - 0.4) / 0.3) * 100, 100) * 0.5 +
        clampFactor((turnover / 3) * 100, 100) * 0.5,
      age:
        age < RULES.minAgeHours
          ? 0
          : clampFactor(30 + ((age - RULES.minAgeHours) / 66) * 70, 100),
      nar: Math.max(
        0,
        Math.min(
          100,
          (hasSocial('twitter') ? 35 : 0) +
            (hasWebsite ? 20 : 0) +
            (hasSocial('telegram') ? 15 : 0) +
            (boost ? 10 : 0) +
            (num(tx24.buys) + num(tx24.sells) > 500 ? 20 : 0),
        ),
      ),
      sec: null,
      hold: 50,
      dev: 50,
      ctx: 50,
    },
    flags: [],
    hard: false,
    verified: false,
  };
}

function clampFactor(value, max = 100) {
  return Math.max(0, Math.min(max, value));
}
