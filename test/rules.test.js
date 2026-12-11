// Tes aturan inti dengan data mock. Tidak memanggil API asli.
// Perintah: npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runScan } from '../src/scan.js';
import { parseGoPlus, parseRugCheck, SECURITY_FAILED_FLAG } from '../src/security.js';
import { passesBaseFilter, applyMarketContext } from '../src/filter.js';
import { capUnverifiedScore, totalScore } from '../src/score.js';
import { verdictOf } from '../src/verdict.js';
import { createSignal, updateSignals, signalStatus } from '../src/monitor.js';
import { buildRecap } from '../src/recap.js';
import { normalizePair, pickBestPairs } from '../src/collect.js';
import { loadSignals } from '../src/store.js';

const NOW = Date.UTC(2026, 11, 11, 10, 0, 0);
const HOUR = 36e5;

function pair({ chain = 'bsc', addr, sym, price = 1, createdAt = NOW - 200 * HOUR }) {
  return {
    chainId: chain,
    url: `https://dexscreener.com/${chain}/${addr}`,
    baseToken: { address: addr, symbol: sym, name: `${sym} token` },
    priceUsd: String(price),
    priceChange: { h1: 5 },
    liquidity: { usd: 60000 },
    volume: { h24: 50000 },
    marketCap: 500000,
    pairCreatedAt: createdAt,
    txns: { h1: { buys: 60, sells: 40 }, h24: { buys: 400, sells: 300 } },
    info: {
      socials: [{ type: 'twitter', url: 'https://x.com/x' }, { type: 'telegram', url: 'https://t.me/x' }],
      websites: [{ url: 'https://example.com' }],
    },
  };
}

const PAIRS = {
  bsc: [
    pair({ addr: '0xAAA', sym: 'SAFE' }),
    pair({ addr: '0xBBB', sym: 'TRAP' }),
  ],
  solana: [pair({ chain: 'solana', addr: 'SoLYoung111', sym: 'YOUNG', createdAt: NOW - 2 * HOUR })],
  ethereum: [pair({ chain: 'ethereum', addr: '0xDDD', sym: 'NOCHECK' })],
};

const CLEAN_GOPLUS = {
  is_honeypot: '0',
  is_open_source: '1',
  hidden_owner: '0',
  can_take_back_ownership: '0',
  sell_tax: '0',
  buy_tax: '0',
  is_mintable: '0',
  is_proxy: '0',
  holders: [
    { percent: '0.30', is_contract: '0', tag: '' },
    { percent: '0.05', is_contract: '0', tag: '' },
  ],
  creator_percent: '0',
};

const HONEYPOT_GOPLUS = { ...CLEAN_GOPLUS, is_honeypot: '1', sell_tax: '0.5' };

async function mockGetJson(url) {
  if (url.includes('/token-profiles/latest/v1')) {
    return [
      { chainId: 'bsc', tokenAddress: '0xAAA' },
      { chainId: 'bsc', tokenAddress: '0xBBB' },
      { chainId: 'solana', tokenAddress: 'SoLYoung111' },
      { chainId: 'ethereum', tokenAddress: '0xDDD' },
    ];
  }
  if (url.includes('/token-boosts/latest/v1') || url.includes('/token-boosts/top/v1')) return [];

  if (url.includes('/tokens/v1/')) {
    const chain = url.split('/tokens/v1/')[1].split('/')[0];
    return PAIRS[chain] || [];
  }

  if (url.includes('api.gopluslabs.io')) {
    if (/ddD/i.test(url)) throw new Error('HTTP 429');
    if (/0xBBB/i.test(url)) return { result: { '0xbbb': HONEYPOT_GOPLUS } };
    return { result: { '0xaaa': CLEAN_GOPLUS } };
  }

  if (url.includes('api.rugcheck.xyz')) {
    return { score_normalised: 20, risks: [] };
  }

  throw new Error(`URL mock tidak dikenal: ${url}`);
}

test('honeypot -> hard reject TOLAK', async () => {
  const parsed = parseGoPlus('0xBBB', { result: { '0xbbb': HONEYPOT_GOPLUS } });
  assert.equal(parsed.hard, true);
  assert.ok(parsed.flags.includes('honeypot'));
  assert.equal(verdictOf({ hard: true, age: 200, verified: true, score: 95 }).code, 'TOLAK');
});

test('kontrak tertutup, owner tersembunyi, pajak >10% -> hard reject', () => {
  const closed = parseGoPlus('0x1', {
    result: { '0x1': { ...CLEAN_GOPLUS, is_open_source: '0' } },
  });
  assert.equal(closed.hard, true);
  assert.ok(closed.flags.includes('kontrak tertutup'));

  const hidden = parseGoPlus('0x2', {
    result: { '0x2': { ...CLEAN_GOPLUS, hidden_owner: '1' } },
  });
  assert.equal(hidden.hard, true);
  assert.ok(hidden.flags.includes('owner tersembunyi'));

  const taxed = parseGoPlus('0x3', {
    result: { '0x3': { ...CLEAN_GOPLUS, buy_tax: '0.11' } },
  });
  assert.equal(taxed.hard, true);
  assert.ok(taxed.flags.includes('pajak >10%'));
});

test('penalti keamanan: bisa mint, proxy, top holder, dev pegang besar', () => {
  const parsed = parseGoPlus('0x4', {
    result: {
      '0x4': {
        ...CLEAN_GOPLUS,
        is_mintable: '1',
        is_proxy: '1',
        creator_percent: '0.1',
        holders: [{ percent: '0.8', is_contract: '0', tag: '' }],
      },
    },
  });
  assert.equal(parsed.hard, false);
  assert.equal(parsed.sec, 55); // 100 - 30 - 15
  assert.equal(parsed.hold, 10); // (80 - 20) * 1.5 = 90 -> 100-90
  assert.equal(parsed.dev, 60); // 100 - 40
  assert.ok(parsed.flags.some((f) => f.startsWith('dev pegang')));
});

test('token baru < 6 jam -> TERLALU BARU walau skor tinggi', () => {
  assert.equal(verdictOf({ hard: false, age: 5.9, verified: true, score: 99 }).code, 'TERLALU BARU');
});

test('keamanan gagal -> bukan SINYAL, skor dimaksimalkan 69', () => {
  const capped = capUnverifiedScore(95);
  assert.equal(capped, 69);
  const v = verdictOf({ hard: false, age: 100, verified: false, score: capped });
  assert.notEqual(v.code, 'SINYAL');
  assert.match(v.code, /keamanan belum terverifikasi/);
});

test('skor >= 70 + aman -> SINYAL, skor < 70 -> PANTAU', () => {
  assert.equal(verdictOf({ hard: false, age: 100, verified: true, score: 70 }).code, 'SINYAL');
  assert.equal(verdictOf({ hard: false, age: 100, verified: true, score: 69.9 }).code, 'PANTAU');
});

test('filter dasar: likuiditas >= 15k dan volume 24 jam >= 30k', () => {
  assert.equal(passesBaseFilter({ liq: 14999, v24: 50000 }), false);
  assert.equal(passesBaseFilter({ liq: 15000, v24: 29999 }), false);
  assert.equal(passesBaseFilter({ liq: 15000, v24: 30000 }), true);
});

test('pair terbaik per token = likuiditas terbesar', () => {
  const low = pair({ addr: '0xLOW', sym: 'LOW' });
  low.liquidity.usd = 20000;
  const high = pair({ addr: '0xLOW', sym: 'LOW' });
  high.liquidity.usd = 90000;
  const best = pickBestPairs([low, high]);
  assert.equal(best.length, 1);
  assert.equal(best[0].liquidity.usd, 90000);
});

test('faktor prototipe: likuiditas, umur, narasi, konteks pasar', () => {
  const c = normalizePair(pair({ addr: '0xF', sym: 'F' }), { now: NOW, boost: true });
  assert.ok(Math.abs(c.F.liq - 45.8) < 0.5);
  assert.equal(c.F.age, 100);
  assert.equal(c.F.nar, 100);
  applyMarketContext([c, { ...c, ch1: 5, F: { ...c.F } }]);
  assert.equal(c.F.ctx, 75);

  const young = normalizePair(pair({ addr: '0xY', sym: 'Y', createdAt: NOW - HOUR }), { now: NOW });
  assert.equal(young.F.age, 0);
});

test('TP1, TP2, SL: logika dan status benar', () => {
  const base = { chain: 'bsc', addr: '0xA', sym: 'A', entry: 1, last: 1, url: '', score: 80 };
  const s = { ...base, open: true, tp1: false, tp2: false, sl: false };

  updateSignals([s], new Map([['bsc:0xA', 1.5]]));
  assert.equal(signalStatus(s).kind, 'open');

  updateSignals([s], new Map([['bsc:0xA', 2]]));
  assert.equal(s.tp1, true);
  assert.equal(s.open, true);
  assert.equal(signalStatus(s).kind, 'tp1');

  updateSignals([s], new Map([['bsc:0xA', 3]]));
  assert.equal(s.tp2, true);
  assert.equal(s.open, false);
  assert.equal(signalStatus(s).kind, 'tp2');

  const sl = { ...base, open: true, tp1: false, tp2: false, sl: false };
  updateSignals([sl], new Map([['bsc:0xA', 0.76]]));
  assert.equal(sl.sl, false);
  updateSignals([sl], new Map([['bsc:0xA', 0.75]]));
  assert.equal(sl.sl, true);
  assert.equal(sl.open, false);
  assert.equal(signalStatus(sl).kind, 'sl');
});

test('rekap harian: total, TP, SL, berjalan, satu baris per sinyal', () => {
  const mk = (sym, extra) => ({
    ...createSignal({ chain: 'bsc', addr: sym, sym, px: 1, url: '', score: 80 }, NOW - HOUR),
    ...extra,
  });
  const signals = [
    mk('WIN', { tp1: true, last: 2.1 }),
    mk('LOSE', { sl: true, open: false }),
    mk('RUN', { last: 1.2 }),
    mk('OLD', { t: NOW - 3 * 24 * HOUR }),
  ];
  const text = buildRecap(signals, NOW);
  assert.match(text, /Total: 3 · TP: 1 · SL: 1 · berjalan: 1/);
  assert.match(text, /- WIN \(BNB\) entry 1\.000 -> TP1 \+100% \(jalan\)/);
  assert.match(text, /- LOSE \(BNB\) entry 1\.000 -> SL -25%/);
  assert.equal(text.split('\n').filter((l) => l.startsWith('- ')).length, 3);
});

test('alur scan penuh dengan mock: SINYAL, TOLAK, TERLALU BARU, keamanan gagal', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-screener-'));
  const result = await runScan({ now: NOW, getJson: mockGetJson, dataDir: dir });

  const bySym = Object.fromEntries(result.latest.candidates.map((c) => [c.sym, c]));
  assert.equal(result.latest.candidates.length, 4);

  assert.equal(bySym.SAFE.verdict.code, 'SINYAL');
  assert.ok(bySym.SAFE.score >= 70);
  assert.equal(bySym.SAFE.verified, true);

  assert.equal(bySym.TRAP.verdict.code, 'TOLAK');
  assert.ok(bySym.TRAP.flags.includes('honeypot'));

  assert.equal(bySym.YOUNG.verdict.code, 'TERLALU BARU');

  assert.equal(bySym.NOCHECK.verdict.code, 'PANTAU (keamanan belum terverifikasi)');
  assert.equal(bySym.NOCHECK.verified, false);
  assert.ok(bySym.NOCHECK.score <= 69);
  assert.deepEqual(bySym.NOCHECK.flags, [SECURITY_FAILED_FLAG]);

  // Hanya token aman yang menjadi sinyal.
  const signals = loadSignals(dir);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].sym, 'SAFE');
  assert.equal(signals[0].entry, 1);

  assert.ok(fs.existsSync(path.join(dir, 'latest.json')));
  assert.ok(fs.existsSync(path.join(dir, 'signals.json')));
  const recap = fs.readFileSync(path.join(dir, 'recap.md'), 'utf8');
  assert.match(recap, /SAFE \(BNB\) entry 1\.000 -> berjalan/);
  assert.match(recap, /bukan saran finansial/);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('scan kedua memantau sinyal yang sama tanpa duplikat', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-screener-'));
  await runScan({ now: NOW, getJson: mockGetJson, dataDir: dir });

  const pump = async (url) => {
    if (url.includes('/tokens/v1/')) {
      const chain = url.split('/tokens/v1/')[1].split('/')[0];
      return (PAIRS[chain] || []).map((p) => ({
        ...p,
        priceUsd: p.baseToken.symbol === 'SAFE' ? '2.5' : p.priceUsd,
      }));
    }
    return mockGetJson(url);
  };

  const second = await runScan({ now: NOW + HOUR, getJson: pump, dataDir: dir });
  const signals = loadSignals(dir);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].tp1, true);
  assert.equal(signals[0].last, 2.5);
  assert.equal(second.latest.signals[0].tp1, true);
  assert.match(fs.readFileSync(path.join(dir, 'recap.md'), 'utf8'), /TP1 \+100% \(jalan\)/);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('RugCheck danger -> hard reject, warn -> penalti', () => {
  const danger = parseRugCheck({ score_normalised: 10, risks: [{ name: 'Freeze Authority still enabled', level: 'danger' }] });
  assert.equal(danger.hard, true);
  assert.equal(danger.sec, 90);

  const warn = parseRugCheck({ score_normalised: 30, risks: [{ name: 'Low holder count', level: 'warn' }] });
  assert.equal(warn.hard, false);
  assert.equal(warn.hold, 75);
  assert.equal(warn.dev, 100);
  assert.throws(() => parseRugCheck(null));
});

test('skor total memakai bobot 20/15/15/10/10/10/10/10 dan faktor null = 50', () => {
  const all = { F: { sec: 100, liq: 100, act: 100, hold: 100, age: 100, dev: 100, nar: 100, ctx: 100 } };
  assert.equal(totalScore(all), 100);
  const unknown = { F: { sec: null, liq: null, act: null, hold: null, age: null, dev: null, nar: null, ctx: null } };
  assert.equal(totalScore(unknown), 50);
  const securityOnly = { F: { sec: 100, liq: 0, act: 0, hold: 0, age: 0, dev: 0, nar: 0, ctx: 0 } };
  assert.equal(totalScore(securityOnly), 20);
});
