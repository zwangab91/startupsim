// DEFAULT ALIVE — the career. A company is not the game; the founder's life is. Companies are handed
// to a CEO, sold, lost or kept, and the founder goes on in the same world with the same money, skills
// and name. Nothing here ends anything: P.G is the company you run this week (or null), P.side holds
// the ones a CEO runs for you, profile.career is what follows you from one to the next.
import { ri, clamp, money } from './util.js';
import { S, valuation, netBurnW, runwayWeeks, selfFunded, growthMo, dilute, addCash, stageName } from './core.js';
import { ROLES, SECTORS, CO_A, CO_B } from './data.js';
import { currentEvent, resolveEvent } from './events.js';
import { paperVal } from './raise.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
export function career(P) {
  P.side = P.side || [];
  const pf = P.profile;
  pf.career = pf.career || { week: 0, wealth: 0, amb: {}, f: null, handed: 0 };
  const c = pf.career;
  if (c.seed == null) c.seed = (String(pf.name || 'founder').split('').reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7) ^ 0x9e3779b9) >>> 0;
  c.angel = c.angel || { deals: [], at: -99, port: [], nid: 1, in: 0, back: 0 };
  return c;
}
// the career has its own dice: it outlives every company, so it cannot borrow one company's
const crand = (c) => ((c.seed = (Math.imul(c.seed, 1664525) + 1013904223) >>> 0), c.seed / 4294967296);
const cri = (c, a, b) => a + Math.floor(crand(c) * (b - a + 1));
const cpick = (c, arr) => arr[Math.floor(crand(c) * arr.length)];
const liveSide = (P) => (P.side || []).filter((s) => !s.over);
const active = (P) => (P.G && !P.G.over ? P.G : null);
export const allLive = (P) => [active(P), ...liveSide(P)].filter(Boolean);
const stake = (G) => (paperVal(G) * G.cap.founder) / 100;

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
  // a new company starts after a break; a chair taken back starts however tired you were
  f.energy = fresh ? Math.max(88, o.energy || 0) : clamp(o.energy == null ? 100 : o.energy, 30, 100);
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
  if (G.st && G.st.divs) (c.divs = (c.divs || 0) + G.st.divs), (G.st.divs = 0);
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
  const angel = c.angel.port.filter((h) => h.alive).reduce((x, h) => x + h.val, 0);
  const held = (c.angel.pend || []).reduce((x, p2) => x + p2.amt, 0);
  return { cash: c.wealth + held, savings, paper, angel, total: c.wealth + held + Math.max(0, savings) + paper + angel };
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
  return `🏛 ${G.co.name} (CEO ${a.ceo}): MRR ${money(G.b.mrr)} (${g >= 0 ? '+' : '−'}${Math.abs(g).toFixed(1)}% this week) · ${stageName(G)} · your ${G.cap.founder.toFixed(0)}% ≈ ${money(stake(G))}${G.crx && G.crx.on ? ` · 🔥 ${G.crx.on.title}` : ''}${warn}`;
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
  if (G.st && G.st.divs) (c.divs = (c.divs || 0) + G.st.divs), (G.st.divs = 0);
  P.G = G;
  return [`🏛 You take the chair back at ${G.co.name}. ${a.ceo} ran it for ${Math.max(1, c.week - a.at)} weeks: MRR ${money(a.mrr0)} → ${money(G.b.mrr)}. ${a.ceo.split(' ')[0]} stays on the team.`];
}

// ───────────────────────── views ─────────────────────────
export function empireLine(P) {
  const ss = liveSide(P);
  const c = career(P);
  // money you made before this company: say so, or a founder with millions outside plays as if broke
  const own = c.wealth >= 50000 ? `your own money outside this company: ${money(c.wealth)} → 'fund <$>' puts it to work here, no dilution` : '';
  if (!ss.length) return own ? `🏛 ${own[0].toUpperCase()}${own.slice(1)}` : null;
  const need = ss.filter((g) => g.auto.esc);
  return `🏛 Also yours: ${ss.map((g) => `${g.co.name} ${money(g.b.mrr)} MRR${g.auto.esc ? ' ⚠' : ''}`).join(' · ')} → 'companies'${need.length ? ` · ${need[0].co.name} needs its chairman` : ''}${own ? ` · ${own}` : ''}`;
}
export function careerView(P) {
  const c = career(P);
  const nw = netWorth(P);
  const out = [];
  const yrs = Math.floor(c.week / 52) + 1;
  out.push(`YOUR CAREER — year ${yrs} · net worth about ${money(nw.total)}  (${money(nw.cash)} of your own money in the bank · ${money(Math.max(0, nw.savings))} savings · ${money(nw.paper)} in company stakes, on paper${nw.angel > 0 ? ` · ${money(nw.angel)} in startups you backed` : ''})`);
  const list = allLive(P);
  if (!list.length) out.push(`  You run nothing and own nothing right now. Every founder has been here.`);
  list.forEach((g, i) => {
    const mine = g === active(P);
    out.push(`  ${mine ? '▶' : ' '} ${i + 1}  ${g.co.name.padEnd(18)} ${S(g).name} · ${stageName(g)} · MRR ${money(g.b.mrr)} (${Math.round(growthMo(g))}%/mo) · ${g.team.length} people · you own ${g.cap.founder.toFixed(1)}% ≈ ${money(stake(g))} · ${mine ? 'you run it' : `CEO ${g.auto.ceo} (skill ${g.auto.skill})${g.auto.esc ? ` · ⚠ needs you: “${g.auto.esc.title}”` : ''}`}`);
  });
  const runs = P.profile.runs || [];
  if (runs.length) out.push(`  Behind you: ${runs.slice(-5).map((r) => `${r.co} (${r.title.toLowerCase()}${r.netWorth > 0 && ['acquired', 'ipo'].includes(r.outcome) ? '' : ''}, week ${r.week})`).join(' · ')}`);
  const live = c.angel.port.filter((h) => h.alive);
  if (c.angel.port.length) out.push(`  Angel book: ${live.length} live bet${live.length === 1 ? '' : 's'}${live.length ? ' (' + live.slice(0, 4).map((h) => `${h.name} ${money(h.val)}`).join(' · ') + (live.length > 4 ? ' …' : '') + ')' : ''} · ${money(c.angel.in)} put in, ${money(c.angel.back)} back so far → 'angel'`);
  const a = active(P);
  out.push(`  ${a ? `'handover' gives ${a.co.name} to a CEO and frees you for the next thing` : `'start <sector> <background> <solo|cofounder> <Name>' founds a company · 'new' lists the options`}${liveSide(P).length ? ` · 'switch <#>' takes a chair back` : ''}${c.wealth >= 1000 ? ` · 'fund [#] <$>' puts your own money into a company` : ''}${c.wealth >= ANGEL_MIN ? ` · 'angel' backs other founders with it` : ''} · 'ambitions' is what you are playing for`);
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

// ───────────────────────── backing other founders ─────────────────────────
// Your own money, other people's companies. Most die, a few return the whole book — and what you
// learned building your own is the only edge you have in telling them apart.
export const ANGEL_MIN = 25000;
const A_STAGE = [
  { n: 'pre-seed', post: [4, 9], room: [100, 400] },
  { n: 'seed', post: [10, 26], room: [250, 1000] },
  { n: 'Series A', post: [40, 95], room: [1000, 4000] },
];
const A_WHO = ['two ex-colleagues from a company you have heard of', 'a solo founder on her third try', 'a professor and his best student', 'three friends who have never had another job', 'an operator who ran this exact function for a decade', 'a founder who sold a small company at 24', 'a team that has shipped together for six years'];
const A_STATE = ['a demo and a waitlist', 'forty paying customers', 'one very large pilot', 'revenue that doubled last quarter', 'a prototype held together with tape', 'a product people complain about when it is down'];
const readWord = (r) => (r >= 0.66 ? 'you would bet on this team' : r >= 0.42 ? 'could go either way' : 'something feels off');
function angelRefresh(P, force) {
  const c = career(P);
  const A = c.angel;
  A.deals = A.deals.filter((d) => d.exp > c.week);
  if (!force && c.week - A.at < 6 && A.deals.length) return;
  if (!force && c.week - A.at < 3) return;
  A.at = c.week;
  // a founder with a name sees more of the market, and reads it better
  const f = c.f || (active(P) && active(P).f) || { rep: 0, skills: {} };
  const rep = (active(P) ? active(P).f.rep : f.rep) || 0;
  const n = 3 + (rep >= 60 ? 1 : 0);
  const secs = Object.values(SECTORS).map((x) => x.name);
  const taken = new Set([...A.deals, ...A.port].map((x) => x.name));
  A.deals = [];
  for (let i = 0; i < n; i++) {
    const st = cpick(c, [0, 0, 1, 1, 1, 2]);
    const S0 = A_STAGE[st];
    let name = cpick(c, CO_A) + cpick(c, CO_B);
    for (let k = 0; k < 8 && taken.has(name); k++) name = cpick(c, CO_A) + cpick(c, CO_B);
    taken.add(name);
    const q = Math.pow(crand(c), 1.35);
    const noise = clamp(0.3 - rep / 500 - (c.angel.port.length >= 5 ? 0.05 : 0), 0.12, 0.3);
    const read = clamp(q + (crand(c) + crand(c) - 1) * noise * 1.6, 0, 1);
    A.deals.push({ id: A.nid++, name, sector: cpick(c, secs), st, post: cri(c, S0.post[0], S0.post[1]) * 1e6, room: cri(c, S0.room[0] / 50, S0.room[1] / 50) * 50000, q, read, who: cpick(c, A_WHO), state: cpick(c, A_STATE), exp: c.week + cri(c, 5, 8) });
  }
}
export function angelView(P, world) {
  const c = career(P);
  angelRefresh(P);
  refreshBacked(P, world);
  const A = c.angel;
  const out = [`ANGEL DEALS — your own money into other founders' companies. Most die; one in ten pays for all the rest. You have ${money(c.wealth)} outside your companies.`];
  if (!A.deals.length) out.push(`  Nobody you know is raising this month. New rounds turn up every few weeks.`);
  for (const d of A.deals) out.push(`  [${d.id}] ${d.name.padEnd(14)} ${d.sector} · ${A_STAGE[d.st].n} at ${money(d.post)} · room for up to ${money(d.room)} · ${d.who}, with ${d.state} · your read: ${readWord(d.read)} · closes in ${Math.max(1, d.exp - c.week)}w`);
  if (A.deals.length) out.push(`  'angel <#> <amount>' writes the cheque (from ${money(ANGEL_MIN)}). Your read gets sharper with your reputation, and it is still only a read.`);
  const others = backable(P, world);
  if (others.length) {
    out.push(`FOUNDERS IN THIS WORLD — real ones. 'back <founder> <amount>' offers them your own money for a piece of their company; they decide.`);
    for (const o of others.slice(0, 6)) out.push(`  ${o.player.padEnd(10)} ${String(o.co).padEnd(16)} ${o.stage} · week ${o.week} · MRR ${money(o.mrr)} · worth about ${money(o.val)}`);
  }
  if ((A.pend || []).length) out.push(`  Waiting for an answer: ${A.pend.map((x) => `${money(x.amt)} offered to ${x.to}`).join(' · ')}`);
  const live = A.port.filter((h) => h.alive);
  if (A.port.length) {
    out.push(`YOUR BOOK — ${money(A.in)} put in · ${money(A.back)} back in cash · ${money(live.reduce((x, h) => x + h.val, 0))} still on paper`);
    for (const h of A.port.slice(-10)) out.push(`  ${h.alive ? '•' : h.out > 0 ? '✔' : '✗'} ${h.name.padEnd(14)} ${h.sector} · ${money(h.cost)}${h.pl ? '' : ` at ${A_STAGE[h.st0].n}`}${h.alive ? (h.pl ? ` → your ${h.pct.toFixed(2)}% ≈ ${money(h.val)}` : ` → now ${A_STAGE[Math.min(h.st, 2)].n}${h.st > 2 ? '+' : ''}, your ${h.pct.toFixed(2)}% ≈ ${money(h.val)}`) : h.out > 0 ? ` → ${h.how}: ${money(h.out)} back (${(h.out / h.cost).toFixed(1)}×)` : ` → ${h.how}`}`);
  }
  return out;
}
export function angelCmd(P, args, world) {
  const c = career(P);
  const A = c.angel;
  angelRefresh(P);
  if (!args.length) return angelView(P, world);
  // 'angel <founder> <amount>' means the same as 'back <founder> <amount>'
  if (isNaN(parseInt(args[0], 10)) && backable(P, world).some((o) => o.player.toLowerCase() === String(args[0]).toLowerCase())) return backCmd(P, args, world);
  const d = A.deals.find((x) => x.id === parseInt(args[0], 10)) || A.deals.find((x) => x.name.toLowerCase().startsWith(String(args[0]).toLowerCase()));
  if (!d) return [`No such round. 'angel' lists who is raising.`];
  let amt = parseFloat(String(args[1] || '').replace(/[$,]/g, ''));
  if (/k$/i.test(String(args[1]))) amt *= 1e3;
  if (/m$/i.test(String(args[1]))) amt *= 1e6;
  if (!(amt > 0)) return [`angel ${d.id} <amount> — ${d.name} is raising at ${money(d.post)}; there is room for up to ${money(d.room)}, and ${money(100000)} would buy you ${((100000 / d.post) * 100).toFixed(2)}%.`];
  if (amt < ANGEL_MIN) return [`Nobody opens a round for less than ${money(ANGEL_MIN)}.`];
  if (amt > c.wealth) return [`You have ${money(c.wealth)} of your own outside your companies.${active(P) ? ` (Your savings and ${active(P).co.name}'s cash are not angel money.)` : ''}`];
  amt = Math.min(amt, d.room);
  c.wealth -= amt;
  A.in += amt;
  const pct = (amt / d.post) * 100;
  A.port.push({ id: d.id, name: d.name, sector: d.sector, st0: d.st, st: d.st, pct, cost: amt, val: amt, q: d.q, at: c.week, alive: true, out: 0, how: '' });
  A.deals = A.deals.filter((x) => x !== d);
  return [`🪙 You wire ${money(amt)} to ${d.name} for ${pct.toFixed(2)}% (${A_STAGE[d.st].n}, ${money(d.post)} post). The founders send a photo of the team holding the term sheet. Now you wait: years, usually. (${money(c.wealth)} left outside.)`];
}
// one week in the life of every company you backed
export function angelWeekly(P) {
  const c = career(P);
  const A = c.angel;
  const out = [];
  for (const h of A.port) {
    if (!h.alive || h.pl) continue;
    if (crand(c) > 1 / 12) continue;
    const r = crand(c);
    // every round survived makes the next death less likely; nobody stays private for ever
    const late = Math.max(0, h.st - 1);
    const die = Math.max(0.04, (0.62 - 0.52 * h.q) * Math.pow(0.65, late));
    const exit = h.st >= 4 ? 1 : h.st >= 1 ? 0.06 + 0.08 * h.q + 0.1 * late : 0;
    const up = h.st >= 4 ? 0 : 0.16 + 0.42 * h.q;
    if (r < die) {
      h.alive = false;
      h.val = 0;
      h.how = cpick(c, ['ran out of money', 'the founders split up', 'shut down quietly', 'sold for parts; investors got nothing']);
      out.push(`🪦 ${h.name}, which you backed with ${money(h.cost)}: ${h.how}. The founder calls you personally. It is a short call.`);
    } else if (r < die + exit) {
      const pay = Math.round(h.val * (0.6 + crand(c) * 1.0));
      h.alive = false;
      h.out = pay;
      h.val = 0;
      h.how = h.st >= 3 && crand(c) < 0.4 ? 'went public' : 'was acquired';
      c.wealth += pay;
      A.back += pay;
      out.push(`💰 ${h.name} ${h.how}. Your ${money(h.cost)} comes back as ${money(pay)} (${(pay / h.cost).toFixed(1)}×), in cash, in your own account.`);
    } else if (r < die + exit + up) {
      h.st++;
      const step = 1.25 + 1.45 * h.q + crand(c) * 0.7;
      h.pct *= 0.8;
      h.val = h.val * step * 0.8;
      out.push(`🪙 ${h.name} raised its next round${h.st <= 2 ? ` (${A_STAGE[h.st].n})` : ''} at ${step.toFixed(1)}× the last price. Your ${money(h.cost)} is worth about ${money(h.val)} on paper.`);
    } else if (crand(c) < 0.3) {
      h.val *= 0.7;
      out.push(`🪙 ${h.name} took a bridge round on bad terms. Your stake is marked down to ${money(h.val)}.`);
    }
  }
  return out;
}
// ───────────────────────── backing another founder in this world ─────────────────────────
// The other founders here are real. Your own money can go into their companies: they say yes or no,
// you own a piece of what they build, and you are paid when they sell.
const parseAmt = (x) => {
  let v = parseFloat(String(x || '').replace(/[$,]/g, ''));
  if (/k$/i.test(String(x))) v *= 1e3;
  if (/m$/i.test(String(x))) v *= 1e6;
  return v;
};
export function backable(P, world) {
  return world && world.others ? world.others().filter((o) => o.co && !o.over) : [];
}
export function backCmd(P, args, world) {
  const c = career(P);
  const A = c.angel;
  A.pend = A.pend || [];
  const list = backable(P, world);
  const who = String(args[0] || '').toLowerCase();
  if (who === 'cancel') {
    const pd = A.pend.find((x) => !args[1] || x.to === String(args[1]).toLowerCase());
    if (!pd) return [`You have no offer waiting for an answer.`];
    if (world && world.send) world.send(pd.to, { kind: 'back_cancel' });
    return [`You withdraw your offer to ${pd.to}. The ${money(pd.amt)} is back in your account as soon as they confirm it was not already taken.`];
  }
  const o = list.find((x) => x.player.toLowerCase() === who);
  if (!o) return [list.length ? `back <founder> <amount> — put your own money into another founder's company in this world. They decide; you own a piece of it and are paid when they sell. Right now: ${list.slice(0, 6).map((x) => `${x.player} (${x.co}, ~${money(x.val)})`).join(' · ')}.` : `There is no other founder with a live company in this world right now.`];
  const amt = parseAmt(args[1]);
  const val = Math.max(250000, o.val || 0);
  if (!(amt > 0)) return [`back ${o.player} <amount> — ${o.co} is worth about ${money(val)} today, so ${money(100000)} would be about ${((100000 / (val + 100000)) * 100).toFixed(1)}% of it. You have ${money(c.wealth)} outside your companies.`];
  if (amt < ANGEL_MIN) return [`An offer below ${money(ANGEL_MIN)} is not worth a founder's afternoon.`];
  if (amt > c.wealth) return [`You have ${money(c.wealth)} of your own outside your companies.`];
  if (amt > val * 0.34) return [`${money(amt)} would buy more than a quarter of ${o.co}. No founder sells that much to one angel: ${money(Math.floor((val * 0.33) / 1000) * 1000)} at most.`];
  if (A.pend.some((x) => x.to === o.player.toLowerCase())) return [`${o.player} has not answered your last offer yet. ('back cancel ${o.player}' withdraws it.)`];
  const err = world && world.send ? world.send(o.player, { kind: 'back_req', amt, co: o.co }) : ['(offline)'];
  if (err && err.length) return err;
  c.wealth -= amt;
  A.pend.push({ to: o.player.toLowerCase(), co: o.co, amt, at: c.week });
  return [`🪙 Offer sent to ${o.player}: ${money(amt)} of your own money for about ${((amt / (val + amt)) * 100).toFixed(1)}% of ${o.co}, at whatever it is worth the day they say yes. The money is set aside; it comes back if they decline or let it lapse.`];
}
// mail that is about the founder, not about one company
export function careerMail(P, it) {
  const c = career(P);
  const A = c.angel;
  A.pend = A.pend || [];
  const from = String(it.from || '').toLowerCase();
  if (it.kind === 'back_ok') {
    const i = A.pend.findIndex((x) => x.to === from);
    if (i < 0) return [];
    const pd = A.pend.splice(i, 1)[0];
    A.in += pd.amt;
    A.port.push({ id: A.nid++, name: it.co, sector: `founder: ${it.from}`, st0: 0, st: 0, pct: it.pct, cost: pd.amt, val: pd.amt, q: 0.5, at: c.week, alive: true, out: 0, how: '', pl: from });
    return [`🪙 ${it.from} took your money: you own ${it.pct.toFixed(2)}% of ${it.co}. You are on their cap table now — 'angel' shows what it is worth as they grow.`];
  }
  if (it.kind === 'back_no') {
    const i = A.pend.findIndex((x) => x.to === from);
    if (i < 0) return [];
    const pd = A.pend.splice(i, 1)[0];
    c.wealth += pd.amt;
    return [`🪙 ${it.from} ${it.why || 'passed on your offer'}. The ${money(pd.amt)} is back in your account.`];
  }
  if (it.kind === 'back_exit') {
    const h = A.port.find((x) => x.alive && x.pl === from && x.name === it.co);
    if (!h) return [];
    h.alive = false;
    h.val = 0;
    h.out = Math.max(0, Math.round(it.pay || 0));
    h.how = it.how || 'ended';
    if (h.out > 0) (c.wealth += h.out), (A.back += h.out);
    return [h.out > 0 ? `💰 ${it.co} (${it.from}) ${h.how}. Your ${money(h.cost)} comes back as ${money(h.out)} (${(h.out / h.cost).toFixed(1)}×), in cash, in your own account.` : `🪦 ${it.co} (${it.from}) ${h.how}. The ${money(h.cost)} you put in is gone.`];
  }
  return null;
}
// what the stakes in other founders' companies are worth today
export function refreshBacked(P, world) {
  const c = career(P);
  const list = backable(P, world);
  for (const h of c.angel.port) {
    if (!h.alive || !h.pl) continue;
    const o = list.find((x) => x.player.toLowerCase() === h.pl && x.co === h.name);
    if (o && o.val > 0) h.val = (o.val * h.pct) / 100;
  }
}
// a company just ended: what a founder with a free calendar can actually do next
export function whatNow(P, G, pay) {
  const c = career(P);
  const out = checkAmbitions(P);
  const sides = liveSide(P).filter((x) => x !== G);
  out.push(`━━ WHAT NOW ━━  ${G.co.name} is over. You are not: same world, same you${pay > 0 ? `, and ${money(pay)} just landed in your own account` : ''}.`);
  out.push(`  • Found again ('new' lists the options): you pick a THESIS that rewrites the rules, the MVP takes 25% less work, and you race ${G.co.name}'s numbers week by week.${c.wealth >= 1e6 ? ` This time you can pay for it yourself — 'fund <$>' once it exists: no investors, no board, a team from week one.` : ''}`);
  if (c.wealth >= ANGEL_MIN) out.push(`  • Back other founders: 'angel' shows who is raising this month. Most die; the one that does not pays for the rest.`);
  if (sides.length) out.push(`  • ${sides.map((x) => x.co.name).join(' and ')} still run${sides.length === 1 ? 's' : ''} under ${sides.length === 1 ? 'its CEO' : 'their CEOs'}: 'end' lives a week as chairman, 'switch <name>' takes a chair back.`);
  const near = AMB.map((a) => ({ a, v: a.v(P), t: c.amb[a.k] || 0 })).filter((x) => x.t < x.a.tiers.length).map((x) => ({ ...x, r: x.v / x.a.tiers[x.t] })).sort((x, y) => y.r - x.r).slice(0, 3);
  if (near.length) out.push(`  • What a career can be about ('ambitions'): ${near.map((x) => `${x.a.n.toLowerCase()} ${fmt(x.a, x.v)} of ${fmt(x.a, x.a.tiers[x.t])}`).join(' · ')}.`);
  return out;
}

// ───────────────────────── ambitions: nothing ends, so you choose what you are playing for ─────────────────────────
const AMB = [
  { k: 'worth', n: 'Net worth', $: 1, tiers: [1e6, 1e7, 1e8, 1e9], lp: [3, 6, 12, 25], v: (P) => netWorth(P).total },
  { k: 'founded', n: 'Companies founded', tiers: [2, 3, 5, 8], lp: [2, 4, 8, 12], v: (P) => (P.profile.runs || []).length + allLive(P).length },
  { k: 'atonce', n: 'Companies alive under you at once', tiers: [2, 3, 4], lp: [5, 8, 12], v: (P) => allLive(P).length },
  { k: 'mrr', n: 'Combined monthly revenue of your companies', $: 1, tiers: [1e5, 1e6, 1e7], lp: [3, 8, 15], v: (P) => allLive(P).reduce((a, g) => a + g.b.mrr, 0) },
  { k: 'jobs', n: 'People you employ', tiers: [25, 100, 500], lp: [2, 5, 10], v: (P) => allLive(P).reduce((a, g) => a + g.team.length, 0) },
  { k: 'divs', n: 'Dividends paid to you by companies you no longer run', $: 1, tiers: [1e5, 1e6, 1e7], lp: [3, 6, 12], v: (P) => (P.side || []).reduce((a, g) => a + ((g.st && g.st.divs) || 0), 0) + (career(P).divs || 0) },
  { k: 'handsoff', n: 'Monthly revenue of companies someone else runs for you', $: 1, tiers: [5e4, 5e5, 5e6], lp: [4, 8, 15], v: (P) => liveSide(P).reduce((a, g) => a + g.b.mrr, 0) },
  { k: 'exits', n: 'Companies sold or taken public', tiers: [1, 2, 4], lp: [2, 4, 8], v: (P) => (P.profile.runs || []).filter((r) => ['acquired', 'ipo'].includes(r.outcome)).length },
  { k: 'angel', n: 'Cash returned by startups you backed', $: 1, tiers: [1e6, 1e7, 1e8], lp: [4, 8, 15], v: (P) => career(P).angel.back },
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
