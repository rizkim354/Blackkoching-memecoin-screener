// PERAN: pemeriksa keamanan kontrak.
// EVM: GoPlus token_security. Solana: RugCheck report/summary.
// Kalau cek gagal/diblokir, hasilnya undefined -> pemanggil menandai token tidak terverifikasi.

import { API, CHAINS } from './config.js';
import { clamp, num } from './lib/utils.js';

export const SECURITY_FAILED_FLAG = 'cek keamanan gagal';

export function goPlusUrl(chain, address) {
  const chainInfo = CHAINS[chain];
  if (!chainInfo || !chainInfo.goPlusChainId) return null;
  return `${API.goplus}/api/v1/token_security/${chainInfo.goPlusChainId}?contract_addresses=${encodeURIComponent(address)}`;
}

export function rugCheckUrl(address) {
  return `${API.rugcheck}/v1/tokens/${encodeURIComponent(address)}/report/summary`;
}

// Terjemahkan respons GoPlus menjadi faktor keamanan.
// Hard reject: honeypot, kontrak tertutup, owner tersembunyi, pajak jual/beli > 10%.
export function parseGoPlus(address, response) {
  const data =
    response && response.result
      ? response.result[String(address).toLowerCase()] || response.result[address]
      : null;
  if (!data) throw new Error('data keamanan kosong');

  const flags = [];
  let hard = false;
  let score = 100;

  if (data.is_honeypot === '1') {
    hard = true;
    flags.push('honeypot');
  }
  if (data.is_open_source === '0') {
    hard = true;
    flags.push('kontrak tertutup');
  }
  if (data.hidden_owner === '1' || data.can_take_back_ownership === '1') {
    hard = true;
    flags.push('owner tersembunyi');
  }
  if (num(data.sell_tax) > 0.1 || num(data.buy_tax) > 0.1) {
    hard = true;
    flags.push('pajak >10%');
  }
  if (data.is_mintable === '1') {
    score -= 30;
    flags.push('bisa mint');
  }
  if (data.is_proxy === '1') {
    score -= 15;
    flags.push('proxy');
  }

  const holders = Array.isArray(data.holders) ? data.holders : [];
  let topPercent = 0;
  for (const holder of holders.slice(0, 10)) {
    if (holder.is_contract !== '1' && holder.tag !== 'burn') {
      topPercent += num(holder.percent);
    }
  }
  const hold = holders.length ? clamp(100 - (topPercent * 100 - 20) * 1.5, 0, 100) : 50;
  const devPercent = num(data.creator_percent);
  const dev = 100 - clamp(devPercent * 100 * 4, 0, 100);
  if (devPercent > 0.05) flags.push(`dev pegang ${(devPercent * 100).toFixed(1)}%`);

  return { sec: clamp(score, 0, 100), hold, dev, hard, flags };
}

// Terjemahkan respons RugCheck. Level danger = hard reject.
export function parseRugCheck(response) {
  if (!response || (!response.risks && response.score_normalised == null)) {
    throw new Error('data keamanan kosong');
  }
  const risks = Array.isArray(response.risks) ? response.risks : [];
  const flags = [];
  let hard = false;
  let hold = 100;
  let dev = 100;

  for (const risk of risks) {
    const name = risk.name || '';
    const level = String(risk.level || '').toLowerCase();
    if (level === 'danger') {
      hard = true;
      flags.push(name);
    } else if (level === 'warn') {
      flags.push(name);
    }
    const penalty = level === 'danger' ? 50 : level === 'warn' ? 25 : 0;
    if (/holder/i.test(name)) hold -= penalty;
    if (/creator|mint|freeze|authority/i.test(name)) dev -= penalty;
  }

  const sec =
    response.score_normalised != null ? 100 - clamp(num(response.score_normalised), 0, 100) : 70;

  return { sec, hold: clamp(hold, 0, 100), dev: clamp(dev, 0, 100), hard, flags };
}

// Cek keamanan satu kandidat. Error dilempar ke pemanggil supaya token tidak menjadi sinyal.
export async function checkSecurity(candidate, { getJson }) {
  if (candidate.chain === 'solana') {
    const raw = await getJson(rugCheckUrl(candidate.addr));
    return parseRugCheck(raw);
  }
  const url = goPlusUrl(candidate.chain, candidate.addr);
  if (!url) throw new Error(`chain ${candidate.chain} tidak didukung GoPlus`);
  const raw = await getJson(url);
  return parseGoPlus(candidate.addr, raw);
}
