// Deterministic RNG + small helpers. All randomness flows through G.rng so a
// saved game replays identically and the engine stays a pure function of state.

export function rnd(G) {
  let t = (G.rng = (G.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const ri = (G, a, b) => a + Math.floor(rnd(G) * (b - a + 1));
export const rf = (G, a, b) => a + rnd(G) * (b - a);
export const pick = (G, arr) => arr[Math.floor(rnd(G) * arr.length)];
export const chance = (G, p) => rnd(G) < p;
// approx normal(m, s)
export const gauss = (G, m = 0, s = 1) => {
  let u = 0;
  for (let i = 0; i < 6; i++) u += rnd(G);
  return m + (u - 3) * s * 1.414;
};
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const sigmoid = (x) => 1 / (1 + Math.exp(-x));
export function shuffle(G, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd(G) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export function weighted(G, items, wf) {
  let tot = 0;
  const ws = items.map((it) => {
    const w = Math.max(0, wf(it));
    tot += w;
    return w;
  });
  if (tot <= 0) return null;
  let r = rnd(G) * tot;
  for (let i = 0; i < items.length; i++) {
    r -= ws[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

export function money(n) {
  const neg = n < 0;
  n = Math.abs(n);
  let s;
  if (n >= 1e9) s = (n / 1e9).toFixed(n >= 1e10 ? 1 : 2) + 'B';
  else if (n >= 1e6) s = (n / 1e6).toFixed(n >= 1e7 ? 1 : 2) + 'M';
  else if (n >= 1e4) s = Math.round(n / 1e3) + 'k';
  else if (n >= 1e3) s = (n / 1e3).toFixed(1) + 'k';
  else if (n > 0 && n < 10 && Math.abs(n - Math.round(n)) > 0.004) s = n.toFixed(2); // consumer prices live in cents
  else s = String(Math.round(n));
  return (neg ? '-$' : '$') + s;
}
export function num(n) {
  n = Math.round(n);
  if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (Math.abs(n) >= 1e4) return (n / 1e3).toFixed(1) + 'k';
  return String(n);
}
export const pct = (x, d = 1) => (x >= 0 ? '+' : '') + x.toFixed(d) + '%';
export function bar(frac, width = 10) {
  const f = clamp(frac, 0, 1);
  const n = Math.round(f * width);
  return '▓'.repeat(n) + '░'.repeat(width - n);
}
export function spark(vals) {
  if (!vals.length) return '';
  const chars = '▁▂▃▄▅▆▇█';
  const mx = Math.max(...vals),
    mn = Math.min(...vals);
  return vals.map((v) => chars[mx === mn ? 0 : Math.round(((v - mn) / (mx - mn)) * 7)]).join('');
}
// parse "250k", "1.5m", "$2,000", "12%" -> number
export function parseNum(s) {
  if (s == null) return NaN;
  s = String(s).toLowerCase().replace(/[$,%_]/g, '');
  let mult = 1;
  if (s.endsWith('k')) (mult = 1e3), (s = s.slice(0, -1));
  else if (s.endsWith('m')) (mult = 1e6), (s = s.slice(0, -1));
  else if (s.endsWith('b')) (mult = 1e9), (s = s.slice(0, -1));
  const v = parseFloat(s);
  return isNaN(v) ? NaN : v * mult;
}
export const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
