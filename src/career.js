// DEFAULT ALIVE — the career. A company is not the game; the founder's life is. Companies are handed
// to a CEO, sold, lost or kept, and the founder goes on in the same world with the same money, skills
// and name. Nothing here ends anything: P.G is the company you run this week (or null), P.side holds
// the ones a CEO runs for you, profile.career is what follows you from one to the next.
import { ri, clamp, money } from './util.js';
import { S, valuation, netBurnW, runwayWeeks, selfFunded, growthMo, dilute, addCash, stageName } from './core.js';
import { ROLES } from './data.js';
import { currentEvent, resolveEvent } from './events.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
export function career(P) {
  P.side = P.side || [];
  const pf = P.profile;
  pf.career = pf.career || { week: 0, wealth: 0, amb: {}, f: null, handed: 0 };
  return pf.career;
}
const liveSide = (P) => (P.side || []).filter((s) => !s.over);
const active = (P) => (P.G && !P.G.over ? P.G : null);
export const allLive = (P) => [active(P), ...liveSide(P)].filter(Boolean);
const stake = (G) => (valuation(G) * G.cap.founder) / 100;

// ───────────────────────── what follows the founder ─────────────────────────
export function stashFounder(P, G) {
  const c = career(P);
  const f = G.f;
  c.f = { skills: { ...f.skills }, xp: { ...(f.xp || {}) }, savings: f.savings, rep: f.rep, energy: f.energy, living: f.living, ccDebt: f.ccDebt || 0 };
}
// a company the founder starts or takes back gets the real person, not the background's defaults
export function carryFounder(P, G, fresh) {
  const c = career(P);
  const o = c.f;
  if (!o) return null;
  const f = G.f;
  if (fresh && G.flags.selfFund) (f.savings -= G.flags.selfFund), (G.flags.selfFund = 0);
  for (const k of Object.keys(o.skills)) f.skills[k] = Math.max(f.skills[k] || 0, o.skills[k]);
  f.xp = { ...o.xp };
  f.rep = Math.max(f.rep || 0, o.rep || 0);
  f.energy = clamp(o.energy == null ? 100 : o.energy, 30, 100);
  f.living = o.living || f.living;
  let sv = Math.max(0, o.savings || 0);
  // a year of rent comes out of your own money before anything else
  const need = f.living * 52;
  let moved = 0;
  if (sv < need && c.wealth > 0) (moved = Math.min(c.wealth, need - sv)), (c.wealth -= moved), (sv += moved);
  f.savings = Math.max(sv, 8000);
  f.ccDebt = o.ccDebt || 0;
  f.salary = 0;
  delete f.ceo;
  return { savings: f.savings, moved };
}
// a company ended: the money is yours, and so is whatever you learned
export function careerOnEnd(P, G) {
  const c = career(P);
  const pay = Math.max(0, (G.over && G.over.payout) || 0);
  c.wealth += pay;
  if (!G.auto) stashFounder(P, G);
  return pay;
}
export function netWorth(P) {
  const c = career(P);
  const a = active(P);
  const savings = a ? a.f.savings : c.f ? c.f.savings : 0;
  const paper = allLive(P).reduce((x, g) => x + stake(g), 0);
  return { cash: c.wealth, savings, paper, total: c.wealth + Math.max(0, savings) + paper };
}

// ───────────────────────── handing a company over ─────────────────────────
export function handoverCheck(G) {
  if (!G || G.over) return `You are not running a company right now.`;
  if (!G.p.launched) return `${G.co.name} has not launched — there is nothing to hand over yet.`;
  if (!G.cof && G.team.length < 3) return `There is nobody to hand ${G.co.name} to. A CEO comes from your cofounder, an executive, or a team of at least three.`;
  if (selfFunded(G) && netBurnW(G) > 0) return `${G.co.name} still lives on your savings. It has to pay its own way first: raise money or reach profit.`;
  if (G.raise) return `You are in the middle of a fundraise. Close it or cancel it ('raise cancel') before you step back.`;
  if (G.evq.length) return `A decision is waiting. Make it first.`;
  return null;
}
export function pickCeo(G) {
  if (G.cof && (G.cof.conviction == null || G.cof.conviction >= 40)) return { name: G.cof.name, skill: G.cof.skill, kind: 'your cofounder' };
  const execs = G.team.filter((e) => ROLES[e.role].exec).sort((a, b) => b.skill - a.skill);
  if (execs[0]) return { name: execs[0].name, skill: execs[0].skill, kind: `your ${ROLES[execs[0].role].name}` };
  const top = G.team.slice().sort((a, b) => b.skill - a.skill)[0];
  return { name: top.name, skill: Math.max(3, top.skill - 1), kind: `promoted from ${ROLES[top.role].name.toLowerCase()}` };
}
export function doHandover(P) {
  const c = career(P);
  const G = P.G;
  const ceo = pickCeo(G);
  stashFounder(P, G);
  const real = G.f;
  const sk = clamp(ceo.skill - 1, 2, 9);
  G.f = { ...clone(real), skills: { tech: sk, product: sk, sales: sk, lead: clamp(ceo.skill, 2, 10), raise: sk }, energy: 85, savings: 0, living: 0, salary: 0, ccDebt: 0, ceo: true };
  dilute(G, 0.02);
  G.cap.emp += 2;
  G.auto = { ceo: ceo.name, skill: ceo.skill, kind: ceo.kind, since: G.week, at: c.week, esc: null, mrr0: G.b.mrr };
  P.side.push(G);
  P.G = null;
  c.handed = (c.handed || 0) + 1;
  return [
    `🏛 You hand ${G.co.name} to ${ceo.name} (${ceo.kind}, skill ${ceo.skill}/10), with a 2% grant to make it theirs too. You stay chairman and keep ${G.cap.founder.toFixed(1)}%.`,
    `   From now on ${ceo.name.split(' ')[0]} runs the weeks: the team keeps building and selling, and routine decisions get made without you. An offer to buy the company still comes to you ('switch' takes the chair back any time; 'fund' puts your own money in).`,
    `   You are free. 'start <sector> <background> <solo|cofounder> <Name>' founds the next one in this same world — same you, same money, same reputation. 'companies' shows everything you own.`,
  ];
}
// the CEO's week: routine cards answered, offers for the whole company kept for the chairman
const ESCALATE = new Set(['acqoffer', 'acqoffer2', 'acquihire', 'acquihire2', 'ipoday']);
export function ceoDecide(G, week) {
  let guard = 0;
  while (G.evq.length && !G.over && guard++ < 8) {
    const e = currentEvent(G);
    if (!e) break;
    if (ESCALATE.has(e.id)) {
      const q = G.evq.shift();
      if (!G.auto.esc) G.auto.esc = { q, title: e.title, at: week };
      continue;
    }
    const n = e.choices.length;
    let pickN = 1;
    if (n > 1 && ri(G, 1, 100) > 55 + G.auto.skill * 4) pickN = ri(G, 1, e.id === 'payroll' ? n - 1 : n);
    resolveEvent(G, pickN);
  }
  if (G.auto.esc && week - G.auto.esc.at >= 5) {
    G.log.push(`w${G.week}: an offer lapsed while it waited for its chairman (${G.auto.esc.title}).`);
    G.auto.esc = null;
    return 'lapsed';
  }
  return null;
}
export function ceoActs(G) {
  const acts = [];
  if (G.dl && G.dl.list && G.dl.list.length) acts.push('work');
  acts.push('sell', 'market');
  if (G.auto.skill >= 7) acts.push(G.dl && G.dl.list && G.dl.list.length > 1 ? 'work' : 'sell');
  return acts;
}
export function sideLine(G, m0) {
  const a = G.auto;
  const g = m0 > 0 ? ((G.b.mrr - m0) / m0) * 100 : 0;
  const rw = runwayWeeks(G);
  const warn = a.esc ? ` · ⚠ NEEDS ITS CHAIRMAN: “${a.esc.title}” → 'switch ${G.co.name.split(' ')[0]}' to decide (it waits ${Math.max(1, 5 - (a.now - a.esc.at))}w)` : rw < 22 ? ` · ⚠ cash for ${Math.max(1, Math.round(rw / 4.33))} mo — 'fund ${G.co.name.split(' ')[0]} <$>' bridges it with your money, or take the chair back` : '';
  return `🏛 ${G.co.name} (CEO ${a.ceo}): MRR ${money(G.b.mrr)} (${g >= 0 ? '+' : '−'}${Math.abs(g).toFixed(1)}% this week) · ${stageName(G)} · your ${G.cap.founder.toFixed(0)}% ≈ ${money(stake(G))}${warn}`;
}
export function switchIn(P, G) {
  const c = career(P);
  P.side = P.side.filter((x) => x !== G);
  const a = G.auto;
  const stub = G.f;
  G.f = { ...stub };
  carryFounder(P, G, false);
  G.auto = null;
  G.exCeo = a.ceo;
  if (a.esc) G.evq.unshift(a.esc.q);
  P.G = G;
  return [`🏛 You take the chair back at ${G.co.name}. ${a.ceo} ran it for ${Math.max(1, c.week - a.at)} weeks: MRR ${money(a.mrr0)} → ${money(G.b.mrr)}. ${a.ceo.split(' ')[0]} stays on the team.`];
}

// ───────────────────────── views ─────────────────────────
export function empireLine(P) {
  const ss = liveSide(P);
  if (!ss.length) return null;
  const need = ss.filter((g) => g.auto.esc);
  return `🏛 Also yours: ${ss.map((g) => `${g.co.name} ${money(g.b.mrr)} MRR${g.auto.esc ? ' ⚠' : ''}`).join(' · ')} → 'companies'${need.length ? ` · ${need[0].co.name} needs its chairman` : ''}`;
}
export function careerView(P) {
  const c = career(P);
  const nw = netWorth(P);
  const out = [];
  const yrs = Math.floor(c.week / 52) + 1;
  out.push(`YOUR CAREER — year ${yrs} · net worth about ${money(nw.total)}  (${money(nw.cash)} of your own money in the bank · ${money(Math.max(0, nw.savings))} savings · ${money(nw.paper)} in company stakes, on paper)`);
  const list = allLive(P);
  if (!list.length) out.push(`  You run nothing and own nothing right now. Every founder has been here.`);
  list.forEach((g, i) => {
    const mine = g === active(P);
    out.push(`  ${mine ? '▶' : ' '} ${i + 1}  ${g.co.name.padEnd(18)} ${S(g).name} · ${stageName(g)} · MRR ${money(g.b.mrr)} (${Math.round(growthMo(g))}%/mo) · ${g.team.length} people · you own ${g.cap.founder.toFixed(1)}% ≈ ${money(stake(g))} · ${mine ? 'you run it' : `CEO ${g.auto.ceo} (skill ${g.auto.skill})${g.auto.esc ? ` · ⚠ needs you: “${g.auto.esc.title}”` : ''}`}`);
  });
  const runs = P.profile.runs || [];
  if (runs.length) out.push(`  Behind you: ${runs.slice(-5).map((r) => `${r.co} (${r.title.toLowerCase()}${r.netWorth > 0 && ['acquired', 'ipo'].includes(r.outcome) ? '' : ''}, week ${r.week})`).join(' · ')}`);
  const a = active(P);
  out.push(`  ${a ? `'handover' gives ${a.co.name} to a CEO and frees you for the next thing` : `'start <sector> <background> <solo|cofounder> <Name>' founds a company · 'new' lists the options`}${liveSide(P).length ? ` · 'switch <#>' takes a chair back` : ''}${c.wealth >= 1000 ? ` · 'fund [#] <$>' puts your own money into a company` : ''} · 'ambitions' is what you are playing for`);
  return out;
}
export function fund(P, args) {
  const c = career(P);
  const list = allLive(P);
  let g = active(P);
  let amtArg = args[0];
  if (args.length >= 2) (g = findCo(P, args[0])), (amtArg = args[1]);
  if (!g) return [list.length ? `Which company? 'fund <#> <amount>' — 'companies' lists them.` : `You have no company to fund.`];
  let amt = parseFloat(String(amtArg || '').replace(/[$,]/g, ''));
  if (/k$/i.test(String(amtArg))) amt *= 1e3;
  if (/m$/i.test(String(amtArg))) amt *= 1e6;
  if (!(amt > 0)) return [`fund [#] <amount> — moves your own money into a company, no dilution. You have ${money(c.wealth)} outside your companies.`];
  if (amt > c.wealth) return [`You have ${money(c.wealth)} of your own outside your companies. (Money arrives there when you sell one.)`];
  c.wealth -= amt;
  addCash(g, amt);
  g.st.selfIn = (g.st.selfIn || 0) + amt;
  return [`💵 You wire ${money(amt)} of your own money into ${g.co.name}. No dilution, no board vote, nobody to blame but you. (${money(c.wealth)} left outside.)`];
}
export function findCo(P, arg) {
  const list = allLive(P);
  const k = String(arg || '').toLowerCase();
  if (!k) return null;
  const n = parseInt(k, 10);
  if (!isNaN(n) && list[n - 1]) return list[n - 1];
  return list.find((g) => g.co.name.toLowerCase().startsWith(k)) || null;
}

// ───────────────────────── ambitions: nothing ends, so you choose what you are playing for ─────────────────────────
const AMB = [
  { k: 'worth', n: 'Net worth', $: 1, tiers: [1e6, 1e7, 1e8, 1e9], lp: [3, 6, 12, 25], v: (P) => netWorth(P).total },
  { k: 'founded', n: 'Companies founded', tiers: [2, 3, 5, 8], lp: [2, 4, 8, 12], v: (P) => (P.profile.runs || []).length + allLive(P).length },
  { k: 'atonce', n: 'Companies alive under you at once', tiers: [2, 3, 4], lp: [5, 8, 12], v: (P) => allLive(P).length },
  { k: 'mrr', n: 'Combined monthly revenue of your companies', $: 1, tiers: [1e5, 1e6, 1e7], lp: [3, 8, 15], v: (P) => allLive(P).reduce((a, g) => a + g.b.mrr, 0) },
  { k: 'jobs', n: 'People you employ', tiers: [25, 100, 500], lp: [2, 5, 10], v: (P) => allLive(P).reduce((a, g) => a + g.team.length, 0) },
  { k: 'handsoff', n: 'Monthly revenue of companies someone else runs for you', $: 1, tiers: [5e4, 5e5, 5e6], lp: [4, 8, 15], v: (P) => liveSide(P).reduce((a, g) => a + g.b.mrr, 0) },
  { k: 'exits', n: 'Companies sold or taken public', tiers: [1, 2, 4], lp: [2, 4, 8], v: (P) => (P.profile.runs || []).filter((r) => ['acquired', 'ipo'].includes(r.outcome)).length },
  { k: 'own', n: 'Revenue built with no outside money', $: 1, tiers: [2e4, 1e5, 5e5], lp: [4, 8, 15], v: (P) => Math.max(0, ...allLive(P).filter((g) => !g.st.raised).map((g) => g.b.mrr)) },
];
const fmt = (a, x) => (a.$ ? money(x) : String(Math.round(x)));
export function checkAmbitions(P) {
  const c = career(P);
  const out = [];
  for (const a of AMB) {
    const v = a.v(P);
    let t = c.amb[a.k] || 0;
    while (t < a.tiers.length && v >= a.tiers[t]) {
      const lp = a.lp[t];
      P.profile.lp += lp;
      P.profile.lpTotal += lp;
      out.push(`🌟 AMBITION REACHED — ${a.n}: ${fmt(a, a.tiers[t])}. (+${lp} LP)${t + 1 < a.tiers.length ? ` Next: ${fmt(a, a.tiers[t + 1])}.` : ' That was the last rung anyone has named.'}`);
      t++;
    }
    c.amb[a.k] = t;
  }
  return out;
}
export function ambitionsView(P) {
  const c = career(P);
  const out = [`AMBITIONS — nothing here ends the game; they are what a career can be about. Each rung pays Legacy Points once.`];
  for (const a of AMB) {
    const v = a.v(P);
    const t = c.amb[a.k] || 0;
    const next = a.tiers[t];
    const bar = next ? '▓'.repeat(clamp(Math.round((v / next) * 8), 0, 8)).padEnd(8, '░') : '▓▓▓▓▓▓▓▓';
    out.push(`  ${a.n.padEnd(52)} ${bar} ${fmt(a, v)}${next ? ` → ${fmt(a, next)} (+${a.lp[t]} LP)` : ' — every rung reached'}${t ? `  ${'★'.repeat(t)}` : ''}`);
  }
  out.push(`  A company you have outgrown does not have to be sold: 'handover' gives it to a CEO and it keeps counting here.`);
  return out;
}
