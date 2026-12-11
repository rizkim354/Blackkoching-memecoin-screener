// PERAN: penilai skor.
// Skor berbobot 0-100. Faktor yang belum diketahui dihitung 50 (netral), sama seperti prototipe.

import { RULES, WEIGHTS } from './config.js';

export function factorScore(candidate, key) {
  const value = candidate.F[key];
  return value == null ? 50 : value;
}

export function totalScore(candidate) {
  let score = 0;
  for (const key of Object.keys(WEIGHTS)) {
    score += factorScore(candidate, key) * (WEIGHTS[key] / 100);
  }
  return score;
}

// Keamanan gagal dicek -> skor tidak boleh mencapai ambang sinyal.
export function capUnverifiedScore(score) {
  return Math.min(score, RULES.unverifiedScoreCap);
}
