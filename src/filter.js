// PERAN: penyaring dasar.
// Hanya token dengan likuiditas >= $15.000 dan volume 24 jam >= $30.000 yang lanjut.
// Juga menetapkan faktor konteks pasar (median perubahan harga 1 jam).

import { RULES } from './config.js';
import { clamp, median } from './lib/utils.js';

export function passesBaseFilter(candidate) {
  return candidate.liq >= RULES.minLiquidityUsd && candidate.v24 >= RULES.minVolume24hUsd;
}

export function filterCandidates(candidates) {
  return candidates.filter(passesBaseFilter);
}

// Median ch1 dari kandidat yang lolos filter, dipetakan ke 20..90.
export function applyMarketContext(candidates) {
  const m = median(candidates.map((c) => c.ch1));
  for (const candidate of candidates) {
    candidate.F.ctx = clamp(50 + m * 5, 20, 90);
  }
  return candidates;
}
