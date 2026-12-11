// PERAN: pemberi verdict.
// Urutan penting: hard reject dulu, lalu umur, lalu verifikasi keamanan, lalu skor.

import { RULES } from './config.js';

export const VERDICT = {
  REJECT: { code: 'TOLAK', label: 'TOLAK', tone: 'r' },
  TOO_NEW: { code: 'TERLALU BARU', label: 'TERLALU BARU', tone: 'y' },
  UNVERIFIED: {
    code: 'PANTAU (keamanan belum terverifikasi)',
    label: 'PANTAU (keamanan belum terverifikasi)',
    tone: 'y',
  },
  SIGNAL: { code: 'SINYAL', label: 'SINYAL', tone: 'g' },
  WATCH: { code: 'PANTAU', label: 'PANTAU', tone: 'mu' },
};

export function verdictOf(candidate) {
  if (candidate.hard) return { ...VERDICT.REJECT };
  if (candidate.age < RULES.minAgeHours) return { ...VERDICT.TOO_NEW };
  if (!candidate.verified) return { ...VERDICT.UNVERIFIED };
  if (candidate.score >= RULES.signalScore) return { ...VERDICT.SIGNAL };
  return { ...VERDICT.WATCH };
}
