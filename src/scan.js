// PERAN: orkestrator satu kali scan.
// Urutan: kumpulkan -> pair terbaik -> filter dasar -> konteks pasar -> cek keamanan
// shortlist -> skor -> verdict -> sinyal baru -> simpan -> rekap.

import { CHAIN_KEYS, RULES, WEIGHTS, API } from './config.js';
import { collectUniverse, fetchPairs, normalizePair, pickBestPairs } from './collect.js';
import { applyMarketContext, passesBaseFilter } from './filter.js';
import { checkSecurity, SECURITY_FAILED_FLAG } from './security.js';
import { capUnverifiedScore, totalScore } from './score.js';
import { verdictOf } from './verdict.js';
import { createSignal, priceMapFromPairs, updateSignals } from './monitor.js';
import { buildRecap, buildRecapMarkdown } from './recap.js';
import { loadSignals, paths, saveState } from './store.js';
import { mapLimit, requestJson } from './lib/http.js';
import { formatDateTime } from './lib/utils.js';

export function publicCandidate(candidate) {
  return {
    chain: candidate.chain,
    addr: candidate.addr,
    sym: candidate.sym,
    nm: candidate.nm,
    url: candidate.url,
    px: candidate.px,
    liq: candidate.liq,
    v24: candidate.v24,
    mc: candidate.mc,
    age: candidate.age,
    ch1: candidate.ch1,
    F: candidate.F,
    flags: candidate.flags,
    hard: candidate.hard,
    verified: candidate.verified,
    score: Math.round(candidate.score * 10) / 10,
    verdict: candidate.verdict || verdictOf(candidate),
  };
}

export async function runScan({
  now = Date.now(),
  getJson = (url) => requestJson(url),
  dataDir,
  log = () => {},
  shortlistSize = RULES.shortlistSize,
  securityConcurrency = 3,
} = {}) {
  const started = Date.now();
  const errors = [];
  let signals = loadSignals(dataDir);

  log('mengumpulkan token dari DexScreener…');
  const { map, boostSet } = await collectUniverse({
    getJson,
    signalAddresses: signals.filter((signal) => signal.open),
    errors,
  });

  const rawPairs = await fetchPairs(map, { getJson, errors });
  const bestPairs = pickBestPairs(rawPairs);

  const candidates = bestPairs.map((pair) =>
    normalizePair(pair, {
      boost: boostSet.has(`${pair.chainId}:${pair.baseToken.address}`),
      now,
    }),
  );
  const passing = candidates.filter(passesBaseFilter);

  applyMarketContext(passing);
  for (const candidate of passing) candidate.score = totalScore(candidate);

  // Pantau sinyal berjalan dengan harga terbaru.
  const closed = updateSignals(signals, priceMapFromPairs(bestPairs), { now });
  for (const entry of closed) {
    log(`sinyal ${entry.signal.sym} ditutup: ${entry.kind.toUpperCase()}`);
  }

  passing.sort((a, b) => b.score - a.score);
  const shortlist = passing.slice(0, shortlistSize);

  let securityFailures = 0;
  await mapLimit(shortlist, securityConcurrency, async (candidate) => {
    try {
      const result = await checkSecurity(candidate, { getJson });
      candidate.F.sec = result.sec;
      candidate.F.hold = result.hold;
      candidate.F.dev = result.dev;
      candidate.hard = result.hard;
      candidate.flags = result.flags;
      candidate.verified = true;
    } catch (err) {
      securityFailures += 1;
      candidate.verified = false;
      candidate.flags = [SECURITY_FAILED_FLAG];
      errors.push({
        api: `security:${candidate.chain}`,
        message: err.message,
        token: `${candidate.sym} (${candidate.addr})`,
      });
    }
  });

  for (const candidate of shortlist) {
    candidate.score = totalScore(candidate);
    if (!candidate.verified) candidate.score = capUnverifiedScore(candidate.score);
    candidate.verdict = verdictOf(candidate);
  }
  shortlist.sort((a, b) => b.score - a.score);

  const created = [];
  for (const candidate of shortlist) {
    if (candidate.verdict.code !== 'SINYAL') continue;
    const exists = signals.some((s) => s.chain === candidate.chain && s.addr === candidate.addr);
    if (exists) continue;
    const signal = createSignal(candidate, now);
    signals.push(signal);
    created.push(signal);
    log(`sinyal baru: ${signal.sym} @ ${signal.entry}`);
  }

  const recapText = buildRecap(signals, now);
  const recapMarkdown = buildRecapMarkdown(signals, now);

  const latest = {
    generatedAt: now,
    finishedAt: Date.now(),
    durationMs: Date.now() - started,
    rules: {
      sl: RULES.sl,
      tp1: RULES.tp1,
      tp2: RULES.tp2,
      minAgeHours: RULES.minAgeHours,
      minLiquidityUsd: RULES.minLiquidityUsd,
      minVolume24hUsd: RULES.minVolume24hUsd,
      signalScore: RULES.signalScore,
      unverifiedScoreCap: RULES.unverifiedScoreCap,
      weights: WEIGHTS,
    },
    sources: {
      dexscreener: API.dexscreener,
      goplus: API.goplus,
      rugcheck: API.rugcheck,
    },
    chains: CHAIN_KEYS,
    stats: {
      discovered: Object.values(map).reduce((sum, perChain) => sum + Object.keys(perChain).length, 0),
      pairs: bestPairs.length,
      passedFilter: passing.length,
      checked: shortlist.length,
      securityFailures,
      newSignals: created.length,
      sourceErrors: errors.length,
    },
    errors,
    candidates: shortlist.map(publicCandidate),
    signals,
    recap: recapText,
  };

  signals = saveState(signals, latest, recapMarkdown, dataDir);

  log(`scan selesai ${formatDateTime(now)} · ${passing.length} lolos filter · ${created.length} sinyal baru`);
  if (errors.length) log(`${errors.length} error API (scan tetap lanjut)`);

  return {
    latest: { ...latest, signals },
    created,
    recap: recapText,
    recapMarkdown,
    errors,
    dataDir: dataDir || paths().dir,
  };
}
