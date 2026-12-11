// DEFAULT ALIVE — the war room. A rival with more money gets better every week whether you watch or
// not. Once the company is bigger than its founder there are things a CEO can do about a competitor
// besides polishing the product: take their people, take their customers, or call them out in public.
// Each move has a price, odds you can read first, and a cooldown; 'rival' shows all three.
import { ri, chance, clamp, money } from './util.js';
import { S, say, story, addCash, addCust, recalcMrr, brand, morale, avgMorale, rep, fmtCust, unitN } from './core.js';
import { genCand, addEmployee, marketSalary } from './team.js';

const W = (G) => G.war || (G.war = { cd: {}, run: null, wins: 0 });
const first = (n) => String(n).split(' ')[0];
const r5k = (x) => Math.max(5000, Math.round(x / 5000) * 5000);
export const warTop = (G) => G.rivals.filter((r) => r.alive).sort((a, b) => b.str - a.str)[0] || null;
export const warOpen = (G) => !!G.p.launched && (G.b.mrr >= 60000 || G.co.stage >= 3) && !!warTop(G);
const ready = (G, k) => (W(G).cd[k] || 0) <= G.week;
const wait = (G, k) => Math.max(0, (W(G).cd[k] || 0) - G.week);

const poachBonus = (G) => r5k(clamp(G.b.mrr * 0.6, 100000, 600000));
const poachOdds = (G, r) => clamp(0.4 + G.co.brand / 500 + (avgMorale(G) - 60) / 200 - (r.funding > 5e7 ? 0.1 : 0) + (G.p.quality - r.str) / 200, 0.2, 0.8);
const switchCost = (G) => r5k(clamp(G.b.mrr * 0.35, 20000, 500000));
const switchPerWeek = (G, r) => Math.max(1, Math.round(G.b.cust * 0.011 * clamp(G.p.quality / Math.max(20, r.str), 0.5, 1.4)));
const compareHolds = (G, r) => G.p.quality >= r.str - 4;

export function warView(G) {
  const out = [];
  const r = warTop(G);
  if (!warOpen(G) || !r) return out;
  const w = W(G);
  const gap = Math.round(r.str - G.p.quality);
  out.push(`⚔ THE WAR ROOM — ${r.name} (${first(r.founder)}'s company): product strength ${Math.round(r.str)} against your quality ${Math.round(G.p.quality)}${gap > 0 ? ` — ${gap} ahead of you, and that gap is in every bake-off` : gap < 0 ? ` — you are ${-gap} ahead` : ''}. Three things a CEO can do besides 'build polish':`);
  out.push(`  rival poach    hire their best engineer: ${money(poachBonus(G))} signing bonus, a salary 25% over market — about ${Math.round(poachOdds(G, r) * 100)}% they come (your brand, your team's morale and whose product is better all count). If they do: ${r.name} −7 strength and a senior engineer for you.${ready(G, 'poach') ? '' : ` (again in ${wait(G, 'poach')}w)`}`);
  out.push(`  rival switch   a switching programme: free migration and three months free for anyone leaving ${r.name}. ${money(switchCost(G))} up front; for six weeks about ${fmtCust(G, switchPerWeek(G, r))} ${unitN(G, switchPerWeek(G, r))} a week come over and ${r.name} loses ground every week. One time in four they match the offer and it ends early.${w.run ? ` (running against ${w.run.rv}: ${Math.max(0, w.run.until - G.week)}w left)` : ready(G, 'switch') ? '' : ` (again in ${wait(G, 'switch')}w)`}`);
  out.push(`  rival compare  publish a head-to-head benchmark. ${compareHolds(G, r) ? `Your product would hold up (within 4 points or better): conversion +7% for ten weeks, ${r.name} −3, brand +8.` : `It would NOT hold up today (you are ${gap} behind; it needs to be within 4): their founder would take it apart in public — brand −10, conversion −5% for six weeks.`}${ready(G, 'compare') ? '' : ` (again in ${wait(G, 'compare')}w)`}`);
  out.push(`  Each one shows its price and odds again and waits for 'confirm'; all three aim at your strongest living rival. ${G.co.stage >= 3 ? `Or end it another way: 'acquire' buys a rival outright.` : `From a Series A you can also buy a rival outright ('acquire').`}`);
  return out;
}

export function warCmd(G, args) {
  const r = warTop(G);
  const verb = (args[0] || '').toLowerCase();
  if (!verb) return false; // the caller shows the plain rivals view, then warView
  if (!warOpen(G) || !r) return say(G, `Nothing to do about rivals yet. The war room opens at $60k MRR or a Series A.`), true;
  const go = (args[1] || '').toLowerCase() === 'confirm';
  const w = W(G);
  if (verb === 'poach') {
    if (!ready(G, 'poach')) return say(G, `Their people stopped taking your calls for now. Try again in ${wait(G, 'poach')} weeks.`), true;
    const bonus = poachBonus(G);
    const p = poachOdds(G, r);
    if (!go) return say(G, `POACH: go after ${r.name}'s best engineer. ${money(bonus)} signing bonus (paid only if they come) and a salary 25% over market. About ${Math.round(p * 100)}% they say yes. If they do: ${r.name} loses 7 strength and you gain a senior engineer; your own engineers will hear what the new person makes. → 'rival poach confirm'`), true;
    if (G.co.cash < bonus) return say(G, `You do not have the ${money(bonus)} signing bonus in the bank.`), true;
    if (chance(G, p)) {
      const c = genCand(G, 'eng', 2.5);
      c.skill = clamp(c.skill, 8, 10);
      const e = addEmployee(G, c, Math.round((marketSalary(G, 'eng', c.skill) * 1.25) / 1000) * 1000, 0.4);
      e.morale = 85;
      addCash(G, -bonus);
      r.str = clamp(r.str - 7, 5, 97);
      morale(G, -2, (x) => x.role === 'eng' && x !== e);
      w.cd.poach = G.week + 12;
      w.wins++;
      return say(G, `⚔ ${e.name} resigns from ${r.name} on a Friday and starts with you on Monday (engineer, skill ${e.skill}; ${money(bonus)} bonus). ${first(r.founder)} unfollows you. ${r.name}'s roadmap just lost the person who knew where everything was (strength −7, now ${Math.round(r.str)}). Your own engineers have heard the number (engineering morale −2).`), true;
    }
    r.str = clamp(r.str + 1, 5, 97);
    w.cd.poach = G.week + 6;
    return say(G, `⚔ Three dinners, one very good offer — and ${r.name} matches it with a retention grant for the whole team. Nobody moves; you paid nothing; they are a little tighter than before (strength +1). Their people will not take your calls for six weeks.`), true;
  }
  if (verb === 'switch') {
    if (w.run) return say(G, `The switching programme is already running (${Math.max(0, w.run.until - G.week)} weeks left).`), true;
    if (!ready(G, 'switch')) return say(G, `The last programme is too fresh: the same offer twice reads as desperation. Again in ${wait(G, 'switch')} weeks.`), true;
    const cost = switchCost(G);
    const n = switchPerWeek(G, r);
    if (!go) return say(G, `SWITCH: free migration and three months free for anyone leaving ${r.name}. ${money(cost)} up front for the migration team. For six weeks about ${fmtCust(G, n)} ${unitN(G, n)} a week come over (more when your product is the better one) and ${r.name} loses about a point of strength a week. One time in four they match the offer in week three and it ends there. → 'rival switch confirm'`), true;
    if (G.co.cash < cost) return say(G, `The migration team costs ${money(cost)} up front; you do not have it.`), true;
    addCash(G, -cost);
    w.run = { rv: r.name, until: G.week + 6, n, got: 0, t0: G.week, ends: chance(G, 0.25) ? G.week + 3 : 0 };
    w.cd.switch = G.week + 16;
    return say(G, `⚔ “Leaving ${r.name}? We will move you this weekend, free.” The page goes up, ${money(cost)} goes to a migration team, and your reps finally have something to say to every prospect who answers “we already use ${r.name}”.`), true;
  }
  if (verb === 'compare') {
    if (!ready(G, 'compare')) return say(G, `A second benchmark this soon would only remind people of the first. Again in ${wait(G, 'compare')} weeks.`), true;
    const ok = compareHolds(G, r);
    if (!go) return say(G, `COMPARE: publish a head-to-head benchmark against ${r.name} (their strength ${Math.round(r.str)}, your quality ${Math.round(G.p.quality)}). ${ok ? `It holds up: conversion +7% for ten weeks, ${r.name} −3, brand +8.` : `It does not hold up today — you need to be within 4 points. Published now it backfires: brand −10, conversion −5% for six weeks.`} → 'rival compare confirm'`), true;
    w.cd.compare = G.week + 14;
    if (ok) {
      w.fx = { conv: 1.07, until: G.week + 10 };
      r.str = clamp(r.str - 3, 5, 97);
      brand(G, 8);
      w.wins++;
      return say(G, `⚔ The benchmark is fair, reproducible and brutal. ${first(r.founder)} posts a long thread about methodology; nobody reads past the chart. Prospects bring it to calls (conversion +7% for ten weeks; ${r.name} −3; brand +8).`), true;
    }
    w.fx = { conv: 0.95, until: G.week + 6 };
    brand(G, -10);
    rep(G, -1);
    return say(G, `⚔ ${first(r.founder)} answers within the hour, with your own numbers re-run on current versions. The thread outlives the benchmark. (brand −10, conversion −5% for six weeks. The product has to win before the chart can.)`), true;
  }
  return say(G, `rival poach | rival switch | rival compare   ('rivals' shows the field and what each would do today)`), true;
}

export function warWeekly(G) {
  const w = G.war;
  if (!w) return;
  G.wm = w.fx && w.fx.until > G.week ? { conv: w.fx.conv } : null;
  if (w.fx && w.fx.until <= G.week) w.fx = null;
  const run = w.run;
  if (!run) return;
  const r = G.rivals.find((x) => x.name === run.rv && x.alive);
  if (!r) {
    w.run = null;
    return void story(G, `⚔ The switching programme has nobody left to switch from: ${run.rv} is gone. (+${fmtCust(G, run.got)} ${S(G).unit} in all)`);
  }
  if (run.ends && G.week >= run.ends) {
    w.run = null;
    return void story(G, `⚔ ${r.name} matches your offer: free months for anyone who stays. The switching programme stops paying for itself and you end it (+${fmtCust(G, run.got)} ${S(G).unit} in three weeks).`);
  }
  const n = addCust(G, Math.max(1, Math.round(run.n * (0.7 + 0.6 * (ri(G, 0, 100) / 100)))));
  run.got += n;
  recalcMrr(G);
  r.str = clamp(r.str - 0.9, 5, 97);
  if (G.week >= run.until) {
    w.run = null;
    w.wins++;
    story(G, `⚔ The switching programme closes: ${fmtCust(G, run.got)} ${S(G).unit} moved over from ${r.name} in six weeks, and their sales team spent the whole time on defence (their strength is ${Math.round(r.str)} now).`);
  } else if ((G.week - run.t0) % 2 === 1) story(G, `⚔ Switching programme: +${fmtCust(G, n)} from ${r.name} this week (${fmtCust(G, run.got)} so far, ${run.until - G.week}w left).`);
}
