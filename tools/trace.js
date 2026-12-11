// Compact trajectory trace of one bot run: node tools/trace.js <sector> <bg> [weeks] [every]
import { exec, newProfile } from '../src/engine.js';
import { runwayWeeks, growthMo, valuation, effFit } from '../src/core.js';
import { money } from '../src/util.js';
import { botWeek, mkWorld } from './bot.js';
const [sector = 'saas', bg = 'engineer', weeks = '200', every = '8'] = process.argv.slice(2);
const P = { profile: newProfile('bot'), G: null };
const world = mkWorld();
exec(P, `start ${sector} ${bg} cofounder TraceCo`, world);
while (P.G && !P.G.over && P.G.week < +weeks) {
  botWeek(P, world, false);
  const G = P.G;
  if (G.week % +every === 0 || G.over) {
    const W = G.lastW;
    console.log(`w${String(G.week).padStart(3)} st${G.co.stage} mrr ${money(G.b.mrr).padStart(7)} g ${growthMo(G).toFixed(0).padStart(4)}% cust ${String(Math.round(G.b.cust)).padStart(7)} +${Math.round(W.newC||0)}/-${Math.round(W.lostC||0)} wom ${(W.wom||0).toFixed(1)} leads ${Math.round(G.b.leads)} conv ${((W.conv||0)*100).toFixed(1)}% cash ${money(G.co.cash).padStart(7)} sav ${money(G.f.savings)} rw ${runwayWeeks(G)===Infinity?'inf':runwayWeeks(G).toFixed(0)} fit ${G.p.fit.toFixed(0)}/${G.p.fitCap} read ${(G.p.fitRead||0).toFixed(0)} q ${G.p.quality.toFixed(0)} debt ${G.p.debt.toFixed(0)} team ${G.team.length} ads ${money(G.b.ads)} brand ${G.co.brand.toFixed(0)} val ${money(valuation(G))} own ${G.cap.founder.toFixed(0)}% en ${G.f.energy.toFixed(0)} ${G.raise?'RAISING '+G.raise.type:''}`);
  }
}
if (P.G.over) console.log(P.G.over.outcome, P.G.over.text.slice(0,80), 'net', money(P.G.over.netWorth), 'lp', P.G.over.lp);
