// Klien HTTP publik: tanpa API key, antre per host, batas waktu, coba ulang.
// Satu API gagal hanya menghasilkan error untuk API itu, bukan menghentikan scan.

import { sleep } from './utils.js';

const USER_AGENT = 'bk-memecoin-screener/1.0 (screening tool, no trading)';

const HOST_POLICY = {
  'api.dexscreener.com': { gapMs: 250, retries: 2 },
  'api.gopluslabs.io': { gapMs: 1200, retries: 1 },
  'api.rugcheck.xyz': { gapMs: 800, retries: 1 },
};

export class HttpError extends Error {
  constructor(message, status, retryAfterMs) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

let fetchImpl = globalThis.fetch;

export function setFetch(fn) {
  fetchImpl = fn;
}

const queues = new Map();

function enqueue(host, gapMs, task) {
  const state = queues.get(host) || { tail: Promise.resolve(), last: 0 };
  queues.set(host, state);
  const run = state.tail.then(async () => {
    const wait = state.last + gapMs - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      return await task();
    } finally {
      state.last = Date.now();
    }
  });
  state.tail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function retryable(err) {
  if (err instanceof HttpError) {
    if (err.status === 429) return true;
    if (err.status >= 500) return true;
    return false;
  }
  return true; // masalah jaringan / timeout / abort
}

export async function requestJson(url, { timeoutMs = 15000, retries, headers = {} } = {}) {
  const host = new URL(url).host;
  const policy = HOST_POLICY[host] || { gapMs: 300, retries: 2 };
  const maxRetries = retries ?? policy.retries;

  return enqueue(host, policy.gapMs, async () => {
    let lastError;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchImpl(url, {
          headers: { accept: 'application/json', 'user-agent': USER_AGENT, ...headers },
          signal: controller.signal,
        });
        const text = await res.text();
        if (res.status === 429 || res.status >= 500) {
          const retryAfter = Number(res.headers.get('retry-after'));
          throw new HttpError(
            `HTTP ${res.status}`,
            res.status,
            Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
          );
        }
        if (!res.ok) throw new HttpError(`HTTP ${res.status}`, res.status);
        if (!text) return null;
        try {
          return JSON.parse(text);
        } catch {
          throw new HttpError('respons bukan JSON', res.status);
        }
      } catch (err) {
        lastError = err;
        const isAbort = err && err.name === 'AbortError';
        const finalError =
          isAbort && !(err instanceof HttpError) ? new HttpError('batas waktu habis') : err;
        lastError = finalError;
        if (attempt >= maxRetries || !retryable(finalError)) throw finalError;
        const backoff = finalError.retryAfterMs ?? 600 * 2 ** attempt;
        await sleep(Math.min(backoff, 8000));
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError;
  });
}

export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      out[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return out;
}
