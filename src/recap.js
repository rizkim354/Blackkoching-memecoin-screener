// PERAN: penyusun rekap.
// Satu baris per sinyal hari ini: entry -> status. Juga versi markdown untuk recap.md.

import { chainLabel } from './config.js';
import { formatDate, px, sameLocalDay } from './lib/utils.js';
import { signalStatus } from './monitor.js';

export function buildRecapLines(signals, now = Date.now()) {
  const todays = signals.filter((signal) => sameLocalDay(signal.t, now));
  const tp = todays.filter((signal) => signal.tp1).length;
  const sl = todays.filter((signal) => signal.sl).length;
  const running = todays.filter((signal) => signal.open && !signal.tp1).length;

  const summary = {
    total: todays.length,
    tp,
    sl,
    running,
    date: formatDate(now),
  };

  const lines = todays.map((signal) => {
    const status = signalStatus(signal);
    return `- ${signal.sym} (${chainLabel(signal.chain)}) entry ${px(signal.entry)} -> ${status.label}`;
  });

  return { summary, lines };
}

export function buildRecap(signals, now = Date.now()) {
  const { summary, lines } = buildRecapLines(signals, now);
  const header = [
    `REKAP SINYAL ${summary.date}`,
    `Total: ${summary.total} · TP: ${summary.tp} · SL: ${summary.sl} · berjalan: ${summary.running}`,
  ];
  return [...header, ...lines].join('\n');
}

export function buildRecapMarkdown(signals, now = Date.now()) {
  const { summary, lines } = buildRecapLines(signals, now);
  const out = [
    `# Rekap sinyal ${summary.date}`,
    '',
    `Total: **${summary.total}** · TP: **${summary.tp}** · SL: **${summary.sl}** · berjalan: **${summary.running}**`,
    '',
    ...(lines.length ? lines : ['_Belum ada sinyal hari ini._']),
    '',
    '> Alat bantu screening, bukan saran finansial. Memecoin bisa kehilangan seluruh modal. Tidak ada eksekusi order.',
    '',
  ];
  return out.join('\n');
}
