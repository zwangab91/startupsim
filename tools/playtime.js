// Session report from the shared world log: node tools/playtime.js [worldDir]
import fs from 'node:fs';
import path from 'node:path';
const ROOT = process.argv[2] || process.env.DA_WORLD || path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'world');
const lines = fs.readFileSync(path.join(ROOT, 'sessions.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const by = {};
for (const l of lines) (by[l.p] = by[l.p] || []).push(l);
const out = [];
for (const [p, ls] of Object.entries(by)) {
  ls.sort((a, b) => a.t - b.t);
  const first = ls[0].t, last = ls[ls.length - 1].t;
  let active = 0, maxGap = 0;
  for (let i = 1; i < ls.length; i++) {
    const g = ls[i].t - ls[i - 1].t;
    maxGap = Math.max(maxGap, g);
    if (g < 5 * 60e3) active += g;
  }
  const loggedOff = ls.some((l) => l.c === '__logoff__');
  let sum = {};
  try { sum = JSON.parse(fs.readFileSync(path.join(ROOT, 'sum', p + '.json'), 'utf8')); } catch {}
  out.push({ player: p, minutes: +((last - first) / 60e3).toFixed(1), activeMin: +(active / 60e3).toFixed(1), commands: ls.length, maxGapSec: Math.round(maxGap / 1e3), loggedOff, runsFinished: sum.runs, week: sum.week, co: sum.co, lp: sum.lpTotal, lastCmdAgoMin: +((Date.now() - last) / 60e3).toFixed(1) });
}
console.table(out);
