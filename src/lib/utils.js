// Fungsi kecil bersama: angka, format, waktu.

export function num(x) {
  const n = parseFloat(x);
  return Number.isFinite(n) ? n : 0;
}

export function clamp(x, a, b) {
  return Math.max(a, Math.min(b, x));
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

export function median(values) {
  const list = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!list.length) return 0;
  return list[Math.floor(list.length / 2)];
}

export function fmtUsd(n) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toFixed(0);
}

export function px(p) {
  if (!Number.isFinite(p)) return '-';
  return p >= 1 ? p.toFixed(3) : p.toPrecision(3);
}

export function pct(n, digits = 1) {
  if (!Number.isFinite(n)) return '-';
  return `${n >= 0 ? '+' : ''}${n.toFixed(digits)}%`;
}

function pad(n) {
  return String(n).padStart(2, '0');
}

export function formatDate(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatClock(ms) {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatDateTime(ms) {
  return `${formatDate(ms)} ${formatClock(ms).slice(0, 5)}`;
}

export function sameLocalDay(a, b) {
  return formatDate(a) === formatDate(b);
}

export function ageLabel(hours) {
  if (hours < 48) return `${hours.toFixed(0)} jam`;
  return `${(hours / 24).toFixed(0)} hari`;
}
