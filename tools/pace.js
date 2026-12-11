// Pacing report: when do bot-run companies hit revenue milestones?  node tools/pace.js [runs] [sector|mix]
import { exec, newProfile } from '../src/engine.js';
import { SECTORS, BACKGROUNDS } from '../src/data.js';
import { money } from '../src/util.js';
import { botWeek, mkWorld } from './bot.js';
const [runs = '30', sector = 'mix'] = process.argv.slice(2);
const secs = Object.keys(SECTORS).filter((k) => !SECTORS[k].locked);
const bgs = Object.keys(BACKGROUNDS).filter((k) => !BACKGROUNDS[k].locked);
const rows = [];
for (let i = 0; i < +runs; i++) {
  const sec = sector === 'mix' ? secs[i % secs.length] : sector;
  const P = { profile: newProfile('bot'), G: null };
  const world = mkWorld();
  exec(P, `start ${sec} ${bgs[i % bgs.length]} ${i % 3 ? 'cofounder' : 'solo'} Pace${i}`, world);
  let g = 0;
  while (P.G && !P.G.over && P.G.week < 320 && g++ < 1500) botWeek(P, world, false);
  const G = P.G;
  rows.push({ sec, out: G.over ? G.over.outcome : 'alive', wk: G.week, m: G.miles, peak: G.st.peakMrr, stage: G.co.stage, wins: G.st.expWins || 0, okr: G.st.okrs || 0, pmf: G.miles.pmf });
}
const med = (a) => (a.length ? a.sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
const stat = (k) => { const a = rows.map((r) => r.m[k]).filter((x) => x != null); return `${k} ${a.length}/${rows.length} @wk ${med(a)}`; };
console.log(['launch', 'mrr1k', 'pmf', 'mrr10k', 'mrr50k', 'arr1m', 'arr10m', 'arr100m', 'seed', 'seriesa', 'seriesb'].map(stat).join(' | '));
const outs = {}; for (const r of rows) outs[r.out] = (outs[r.out] || 0) + 1;
console.log('outcomes', JSON.stringify(outs), 'median weeks', med(rows.map((r) => r.wk)), 'median peak', money(med(rows.map((r) => r.peak))), 'exp wins', med(rows.map((r) => r.wins)), 'okrs', med(rows.map((r) => r.okr)));
const by = {}; for (const r of rows) (by[r.sec] = by[r.sec] || []).push(r.peak);
console.log(Object.entries(by).map(([k, a]) => `${k} ${money(med(a))}`).join(' · '));
