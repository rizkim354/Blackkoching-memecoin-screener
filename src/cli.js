#!/usr/bin/env node
// PERAN: titik masuk program.
// Perintah: scan (sekali), loop (berulang), serve (halaman web), recap (cetak rekap).

import { RULES, SCAN_INTERVAL_MS, PORT } from './config.js';
import { runScan } from './scan.js';
import { buildRecap, buildRecapMarkdown } from './recap.js';
import { loadSignals, paths, saveRecap } from './store.js';
import { formatClock, formatDateTime, fmtUsd, px } from './lib/utils.js';
import { chainLabel } from './config.js';
import { startServer } from './server.js';

const COMMANDS = new Set(['scan', 'loop', 'serve', 'recap', 'help']);
const command = process.argv[2] || 'help';
const args = process.argv.slice(3);

function flag(name, fallback) {
  const prefix = `--${name}=`;
  const hit = args.find((arg) => arg.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

function printSummary(result) {
  const { latest, created, errors } = result;
  const stats = latest.stats;
  console.log('');
  console.log(`SCAN ${formatDateTime(latest.generatedAt)} · ${(latest.durationMs / 1000).toFixed(1)}s`);
  console.log(
    `ditemukan ${stats.discovered} token · ${stats.pairs} pair · lolos filter ${stats.passedFilter} · dicek ${stats.checked} · sinyal baru ${stats.newSignals}`,
  );

  if (latest.candidates.length) {
    console.log('');
    console.log('KANDIDAT');
    for (const c of latest.candidates) {
      console.log(
        `  ${String(c.sym).padEnd(10)} ${chainLabel(c.chain).padEnd(4)} skor ${String(Math.round(c.score)).padStart(3)}  ${c.verdict.label.padEnd(12)} liq $${fmtUsd(c.liq)} vol $${fmtUsd(c.v24)}  $${px(c.px)}`,
      );
      if (c.flags.length) console.log(`             ${c.flags.join(' · ')}`);
    }
  }

  if (created.length) {
    console.log('');
    console.log('SINYAL BARU');
    for (const s of created) {
      console.log(
        `  ${s.sym} (${chainLabel(s.chain)}) entry ${px(s.entry)} · SL ${px(s.entry * RULES.sl)} · TP1 ${px(s.entry * RULES.tp1)} · TP2 ${px(s.entry * RULES.tp2)}`,
      );
    }
  }

  if (errors.length) {
    console.log('');
    console.log('ERROR API (tidak menghentikan scan)');
    for (const err of errors.slice(0, 10)) {
      console.log(`  ${err.api}${err.token ? ` · ${err.token}` : ''}: ${err.message}`);
    }
  }

  console.log('');
  console.log(latest.recap);
  console.log('');
  console.log(`data: ${result.dataDir}/latest.json · ${result.dataDir}/signals.json · ${result.dataDir}/recap.md`);
}

async function scanOnce() {
  const result = await runScan({ log: (msg) => console.log(`[scan] ${msg}`) });
  printSummary(result);
  return result;
}

async function loop() {
  const intervalMs = Number(flag('interval', SCAN_INTERVAL_MS));
  console.log(`mode berulang · interval ${intervalMs / 1000}s · Ctrl+C untuk berhenti`);
  let stopping = false;
  const stop = () => {
    stopping = true;
    console.log('\nberhenti…');
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  while (!stopping) {
    try {
      await scanOnce();
    } catch (err) {
      console.error(`[scan] gagal: ${err.message} — lanjut di putaran berikutnya`);
    }
    if (stopping) break;
    console.log(`\n[loop] putaran berikutnya ${formatClock(Date.now() + intervalMs)}`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

function showRecap() {
  const signals = loadSignals();
  console.log(buildRecap(signals));
  saveRecap(buildRecapMarkdown(signals));
  console.log(`\nrekap ditulis ke ${paths().recap}`);
}

function showHelp() {
  console.log(`BK Memecoin Screener — alat screening, bukan saran finansial. Tidak ada eksekusi order.

Pemakaian:
  npm run scan                 satu kali scan, simpan data ke data/
  npm run loop                 scan berulang (default 5 menit)
  node src/cli.js loop --interval=600000
  npm run serve                halaman web di http://localhost:${PORT}
  npm run recap                cetak rekap harian
  npm test                     jalankan tes aturan

Aturan: SL ${RULES.sl * 100}% · TP1 +${(RULES.tp1 - 1) * 100}% · TP2 +${(RULES.tp2 - 1) * 100}% · token < ${RULES.minAgeHours} jam tidak otomatis jadi sinyal · sinyal hanya jika keamanan terverifikasi.`);
}

try {
  if (command === 'scan') await scanOnce();
  else if (command === 'loop') await loop();
  else if (command === 'serve') startServer({ port: Number(flag('port', PORT)) });
  else if (command === 'recap') showRecap();
  else if (COMMANDS.has(command)) showHelp();
  else {
    console.error(`perintah tidak dikenal: ${command}`);
    showHelp();
    process.exitCode = 1;
  }
} catch (err) {
  console.error(`gagal: ${err.message}`);
  process.exitCode = 1;
}

export { printSummary };
