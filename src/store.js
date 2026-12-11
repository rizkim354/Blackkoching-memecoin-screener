// PENYIMPANAN: file JSON di folder repo, bukan localStorage.
// data/signals.json  -> semua sinyal + status pantau
// data/latest.json   -> snapshot scan terakhir (kandidat + skor per faktor)
// data/recap.md      -> rekap harian mudah dibaca
// data/history/      -> arsip snapshot scan

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES } from './config.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = path.join(ROOT, 'data');

const HISTORY_LIMIT = 100;

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file, value) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
}

export function paths(dataDir = DATA_DIR) {
  return {
    dir: dataDir,
    signals: path.join(dataDir, 'signals.json'),
    latest: path.join(dataDir, 'latest.json'),
    recap: path.join(dataDir, 'recap.md'),
    history: path.join(dataDir, 'history'),
  };
}

export function loadSignals(dataDir = DATA_DIR) {
  const data = readJson(paths(dataDir).signals, []);
  return Array.isArray(data) ? data : [];
}

// Batasi riwayat, tetapi sinyal yang masih terbuka selalu disimpan.
export function pruneSignals(signals, limit = RULES.signalHistoryLimit) {
  if (signals.length <= limit) return signals;
  const open = signals.filter((signal) => signal.open);
  const closed = signals.filter((signal) => !signal.open);
  const keepClosed = Math.max(0, limit - open.length);
  return [...closed.slice(-keepClosed), ...open].sort((a, b) => a.t - b.t);
}

export function saveSignals(signals, dataDir = DATA_DIR) {
  const kept = pruneSignals(signals);
  writeJson(paths(dataDir).signals, kept);
  return kept;
}

export function saveLatest(latest, dataDir = DATA_DIR) {
  const p = paths(dataDir);
  writeJson(p.latest, latest);
  ensureDir(p.history);
  const stamp = new Date(latest.generatedAt).toISOString().replace(/[:.]/g, '-');
  writeJson(path.join(p.history, `scan-${stamp}.json`), latest);
  pruneHistory(p.history);
}

function pruneHistory(dir) {
  try {
    const files = fs
      .readdirSync(dir)
      .filter((name) => name.startsWith('scan-') && name.endsWith('.json'))
      .sort();
    for (const name of files.slice(0, Math.max(0, files.length - HISTORY_LIMIT))) {
      fs.unlinkSync(path.join(dir, name));
    }
  } catch {
    // arsip opsional; jangan gagalkan scan
  }
}

export function saveRecap(markdown, dataDir = DATA_DIR) {
  const p = paths(dataDir);
  ensureDir(p.dir);
  fs.writeFileSync(p.recap, markdown, 'utf8');
}

export function saveState(signals, latest, recapMarkdown, dataDir = DATA_DIR) {
  const kept = saveSignals(signals, dataDir);
  saveLatest(latest, dataDir);
  saveRecap(recapMarkdown, dataDir);
  return kept;
}
