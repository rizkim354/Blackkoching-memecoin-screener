// PERAN: pemantau sinyal.
// Menandai TP1 (+100%), TP2 (+200%, posisi ditutup), SL (-25%, posisi ditutup).
// Harga diambil dari pair DexScreener terbaik pada scan berikutnya.

import { RULES } from './config.js';

export const STATUS = {
  TP2: { label: 'TP2 +200%', tone: 'g', kind: 'tp2' },
  SL: { label: 'SL -25%', tone: 'r', kind: 'sl' },
  TP1: { label: 'TP1 +100% (jalan)', tone: 'g', kind: 'tp1' },
  OPEN: { label: 'berjalan', tone: 'b', kind: 'open' },
};

export function signalStatus(signal) {
  if (signal.tp2) return STATUS.TP2;
  if (signal.sl) return STATUS.SL;
  if (signal.tp1) return STATUS.TP1;
  return STATUS.OPEN;
}

export function createSignal(candidate, now = Date.now()) {
  return {
    chain: candidate.chain,
    addr: candidate.addr,
    sym: candidate.sym,
    entry: candidate.px,
    last: candidate.px,
    t: now,
    score: Math.round(candidate.score),
    open: true,
    tp1: false,
    tp2: false,
    sl: false,
    url: candidate.url || '',
  };
}

// Perbarui semua sinyal dari peta harga `${chain}:${address}` -> harga.
// Mengubah sinyal di tempat dan mengembalikan daftar sinyal yang baru ditutup.
export function updateSignals(signals, priceMap, { now = Date.now() } = {}) {
  const closed = [];
  for (const signal of signals) {
    if (!signal.open) continue;
    const price = priceMap instanceof Map ? priceMap.get(`${signal.chain}:${signal.addr}`) : priceMap[`${signal.chain}:${signal.addr}`];
    if (!Number.isFinite(price) || price <= 0) continue;

    signal.last = price;
    if (price >= signal.entry * RULES.tp1) signal.tp1 = true;
    if (price >= signal.entry * RULES.tp2) {
      signal.tp2 = true;
      signal.open = false;
      signal.closedAt = now;
      closed.push({ signal, kind: 'tp2' });
    } else if (price <= signal.entry * RULES.sl) {
      signal.sl = true;
      signal.open = false;
      signal.closedAt = now;
      closed.push({ signal, kind: 'sl' });
    }
  }
  return closed;
}

export function priceMapFromPairs(pairs) {
  const map = new Map();
  for (const pair of pairs) {
    if (!pair || !pair.baseToken) continue;
    map.set(`${pair.chainId}:${pair.baseToken.address}`, Number.parseFloat(pair.priceUsd));
  }
  return map;
}

export function changePercent(signal) {
  if (!signal.entry) return 0;
  return (signal.last / signal.entry - 1) * 100;
}
