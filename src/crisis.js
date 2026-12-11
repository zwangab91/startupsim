// DEFAULT ALIVE — the storyteller. Once a company has found its feet, comfort is the danger: a director
// watches how long things have been easy and sends the world back in — a price war, an outage, a funding
// winter, a talent raid, a customer who is too big, a sector shock. Each is a situation, not a pop-up: an
// opening card where every answer has a price, a weekly cost you can see ('crisis'), something you have to
// do to end it before a deadline, and an aftermath that remembers how you handled it. Growing past 20, 50
// and 120 people hits a separate, slower wall: output per head sags until the org gets structure.
// All effects reach the engine through one plain multiplier object, G.cx (read by mod() in core.js).
import { EVENTS, fireEvent } from './events.js';
import { ri, rf, pick, chance, clamp, money } from './util.js';
import {
  S, say, story, news, agendaAdd, agendaDrop, addCash, addCust, loseCust, recalcMrr, fitChange, qual, debt, brand, morale, avgMorale, rep, energy, dilute,
  runwayWeeks, netBurnW, growthMo, fmtCust, valuation,
} from './core.js';
import { genCand, addEmployee, removeEmployee, marketSalary } from './team.js';
import { primary } from './market.js';
import { ROLES, ENT_NAMES, BIGCOS, CO_A, CO_B } from './data.js';

// ───────────────────────── helpers ─────────────────────────
const first = (n) => String(n).split(' ')[0];
const unit = (G) => S(G).unit;
const r100 = (x) => Math.round(x / 100) * 100;
const r500 = (x) => Math.max(500, Math.round(x / 500) * 500);
const r1k = (x) => Math.max(1000, Math.round(x / 1000) * 1000);
const pc = (x) => `${Math.round(x * 100)}%`;
const wk = (G, on) => G.week - on.t0 + 1;
// how big the company is: 0 at $20k MRR, 1 at $200k, 2 at $2M, 3 at $20M — the bigger you are, the bigger the target
const size = (G) => clamp(Math.log10(Math.max(1, G.b.mrr) / 20000), 0, 3);
const mag = (G) => 1 + size(G) * 0.22;
const burnMo = (G) => netBurnW(G) * 4.33;
const liveRival = (G) => G.rivals.filter((r) => r.alive).sort((a, b) => b.str - a.str)[0] || null;
const execs = (G) => G.team.filter((e) => ROLES[e.role].exec).length;
const emp = (G, id) => G.team.find((e) => e.id === id);
const scar = (G, k) => (G.crx && G.crx.scars.includes(k) ? 1 : 0);
const lastBuild = (G) => Math.max(1, (G.lastW && G.lastW.build && G.lastW.build.total) || 1);
function feat(G, id) {
  return G.p.backlog.find((x) => x.id === id) || null;
}
// the feature a crisis asks you to build: the most wanted thing on the roadmap that is not already under way
function pickFeat(G) {
  const fs = G.p.backlog.filter((x) => !x.bet && x.id !== G.p.cur && x.cost > 0).sort((a, b) => (b.need || 0) - (a.need || 0) || a.cost - b.cost);
  return fs[0] || null;
}
function featWeeks(G, f) {
  return Math.max(1, Math.ceil((f.cost - f.done) / lastBuild(G)));
}
function featStr(G, f) {
  return `“${f.n}” (#${f.id}, ${Math.round((f.done / f.cost) * 100)}% built, ~${featWeeks(G, f)}w at your current pace)`;
}
// the version that answers the crisis is bigger than the roadmap card: at least `w` weeks at today's pace
function grow(G, f, w) {
  if (f && !f.cx) (f.cx = 1), (f.cost = Math.round(Math.max(f.cost, f.done + lastBuild(G) * w)));
}
function toTop(G, f) {
  if (G.p.cur === f.id) return;
  G.p.queue = [G.p.cur, ...G.p.queue].filter((x) => x != null && x !== f.id).slice(0, 7);
  G.p.cur = f.id;
}
function setPrice(G, k) {
  G.b.price = Math.max(0.01, Math.round(G.b.price * k * 100) / 100);
  recalcMrr(G);
}
function loseN(G, n) {
  const lost = loseCust(G, Math.min(G.b.cust * 0.6, n));
  recalcMrr(G);
  return lost;
}
const loseShare = (G, p) => loseN(G, Math.ceil(G.b.cust * p));
const loseMrr = (G, dollars) => loseN(G, G.b.price > 0 ? Math.max(0, dollars) / G.b.price : 0);
function rivalName(G) {
  let n;
  let g = 0;
  do n = pick(G, CO_A) + pick(G, CO_B);
  while (g++ < 20 && G.rivals.some((r) => r.name === n));
  return n;
}
// equity for retention: from the pool first, then everyone is diluted
function grant(G, e, pct) {
  if (G.cap.pool >= pct) G.cap.pool -= pct;
  else {
    const need = pct - G.cap.pool;
    G.cap.pool = 0;
    dilute(G, need / 100);
  }
  G.cap.emp += pct;
  e.equity = (e.equity || 0) + pct;
}

// a layoff without the console chatter of the 'layoff' command: the weakest go first, 4 weeks' severance
function cutPeople(G, n) {
  const cut = G.team.slice().sort((a, b) => a.skill * (a.traits.includes('coaster') ? 0.5 : 1) - b.skill * (b.traits.includes('coaster') ? 0.5 : 1)).slice(0, n);
  let sev = 0;
  for (const e of cut) (sev += (e.salary / 52) * 4), removeEmployee(G, e);
  addCash(G, -sev);
  G.st.fired += cut.length;
  G.st.layoffs = (G.st.layoffs || 0) + 1;
  G.flags.layoffWeek = G.week;
  morale(G, -18);
  energy(G, -15);
  rep(G, -2);
  if (cut.length >= 5) news(G, `${G.co.name} lays off ${cut.length} employees`);
  return { n: cut.length, sev, names: cut.map((e) => first(e.name)) };
}
const cutSaves = (G, n) => G.team.slice().sort((a, b) => a.skill - b.skill).slice(0, n).reduce((a, e) => a + e.salary, 0) * 1.2 / 12;

// the weekly multipliers as the player reads them: “win rate −42% · referrals −60%”
function eff(G, names) {
  const cx = G.cx || {};
  return Object.entries(names).filter(([k]) => cx[k] != null && Math.abs(cx[k] - 1) >= 0.01).map(([k, n]) => `${n} ${cx[k] > 1 ? '+' : '−'}${Math.round(Math.abs(cx[k] - 1) * 100)}%`).join(' · ');
}

// ───────────────────────── state ─────────────────────────
function init(G) {
  if (!G.crx) G.crx = { on: null, pre: null, comfy: 0, cool: 0, past: [], last: {}, scars: [], fx: [], aft: [], wall: null, walls: [], n: 0 };
  return G.crx;
}
const live = (G, k) => !!(G.crx && G.crx.on && (!k || G.crx.on.k === k));
const cur = (G) => (G.crx ? G.crx.on : null);
function later(G, weeks, k, d = {}) {
  init(G).fx.push({ at: G.week + weeks, k, d });
}
// a lingering effect after a crisis is over: multipliers that last a few more weeks
function after(G, weeks, cx, why) {
  init(G).aft.push({ until: G.week + weeks, cx, why });
}

// ───────────────────────── the crises ─────────────────────────
// Each: n (title), ok(G) eligible, w(G) weight, hint(G,d) foreshadowing or null, mk(G) initial data,
// text(G,on) opening card, moves[] (card options and 'crisis <key>' commands), tick(G,on) weekly,
// fx(G,on) weekly multipliers, line(G,on) status, goal(G,on) what ends it.
export const CR = {};

// 1 ── price war ──────────────────────────────────────────────
const pwShare = (G) => (G.mk && G.mk.served.length ? 1 / G.mk.served.length : 1);
function pwRate(G, on) {
  const k = { annual: 0.35, matched: 0, ship: 0.85 }[on.stance] ?? 1;
  return on.rate * (1 + 0.08 * (wk(G, on) - 1)) * k;
}
CR.pricewar = {
  n: 'Price War',
  ok: (G) => !!primary(G) && G.b.cust >= 30 && G.rivals.some((r) => r.alive),
  w: (G) => 3 + (G.mk && G.mk.served.length === 1 ? 1 : 0),
  mk: (G) => {
    const r = liveRival(G);
    const raised = r1k(Math.max(5e6, G.b.mrr * 12 * rf(G, 1.4, 2.8)) / 1000) * 1000;
    const share = pwShare(G);
    const f = pickFeat(G);
    return {
      rv: r.name, raised, seg: primary(G).n, share, cut: ri(G, 30, 45), dl: G.week + 12,
      rate: 0.03 * share * mag(G) * (scar(G, 'pricewar') ? 0.6 : 1),
      fid: f ? (grow(G, f, 8), f.id) : null, fn: f ? f.n : null, stance: null, lost: 0, buy: r1k(Math.max(2e6, raised * 0.7 + G.b.mrr * 12 * 0.6)),
    };
  },
  hint: (G, d) => `📰 ${d.rv} closes a ${money(d.raised)} round. Their job board lists eleven sales roles, all “focused on ${d.seg}”. Something is coming for your best customers.`,
  text: (G, on) => `${on.rv} took their ${money(on.raised)} and went straight at ${on.seg}: ${on.cut}% under your price, free migration, a sales rep on every one of your accounts. ${on.share < 1 ? `${on.seg} are about ${pc(on.share)} of your business; the rest are not their target.` : `${on.seg} are your whole business.`} Their money lasts about 12 weeks at this pace. Until you answer, you lose about ${fmtCust(G, Math.max(1, G.b.cust * on.rate))} ${unit(G)} a week there, rising, lose most bake-offs, and the referrals that used to come to you go to them.`,
  moves: [
    { k: 'annual', l: (G, on) => `Lock in annual contracts: ${Math.round(15 * on.share)}% off for ${on.seg} (−${money(G.b.mrr * 0.15 * on.share)} MRR now, for good; cuts the bleed by about two thirds until their money runs out).`, if: (G, on) => !on.stance, r: (G, on) => { setPrice(G, 1 - 0.15 * on.share); on.stance = 'annual'; return `Your account managers spend a week on the phone. Most of ${on.seg} sign for a year at the lower price. ${on.rv} is now calling people who cannot switch — but they are still winning the new deals.`; } },
    { k: 'ship', l: (G, on) => `Out-ship them: ${featStr(G, feat(G, on.fid))} goes to the top of the roadmap. The bleed slows only a little until it ships.`, if: (G, on) => on.fid != null && !!feat(G, on.fid) && on.stance !== 'ship' && on.stance !== 'matched', r: (G, on) => { toTop(G, feat(G, on.fid)); on.stance = 'ship'; return `Engineering drops everything for “${on.fn}”. The war ends the week it ships — if it ships before their money runs out in week ${on.dl}.`; } },
    { k: 'match', l: (G, on) => `Match them halfway: price −${Math.round(on.cut * 0.5)}% for everyone (−${money(G.b.mrr * on.cut * 0.005)} MRR now; a price that goes down rarely comes back up).`, if: (G, on) => on.stance !== 'matched', r: (G, on) => { setPrice(G, 1 - on.cut * 0.005); G.b.ref *= 1 - on.cut * 0.004 * on.share; on.stance = 'matched'; on.dl = Math.min(on.dl, G.week + 2); return `New price live by lunch. ${on.rv}'s pitch is now “almost the same price”, which is not a pitch. The bleeding stops; the revenue you gave away does not come back.`; } },
    { k: 'buy', l: (G, on) => `Buy ${on.rv}: ${money(on.buy)} in cash (you have ${money(G.co.cash)}).`, if: (G, on) => G.co.cash >= on.buy * 1.15 && G.rivals.some((r) => r.name === on.rv && r.alive), r: (G, on) => { addCash(G, -on.buy); const r = G.rivals.find((x) => x.name === on.rv); if (r) (r.alive = false), (r.owned = G.co.name); const n = addCust(G, G.b.cust * 0.05); recalcMrr(G); return end(G, 'bought', true, `🔥 You buy ${on.rv} for ${money(on.buy)}. Their investors take the exit; their customers (+${fmtCust(G, n)} ${unit(G)}) are yours. The war is over because the other army is now on your payroll.`, 2, 'pricewar'); } },
    { k: 'concede', l: (G, on) => `Concede the price shoppers in ${on.seg}: let about ${fmtCust(G, Math.ceil(G.b.cust * on.share * 0.16))} ${unit(G)} go now and stop fighting (they keep winning the cheap deals for 16 weeks).`, r: (G, on) => { const n = loseShare(G, on.share * 0.16); on.lost += n; const r = G.rivals.find((x) => x.name === on.rv); if (r) r.str = clamp(r.str + 6, 5, 97); after(G, 16, { conv: 1 - 0.2 * on.share }, `${on.rv} owning the low end of ${on.seg}`); return end(G, 'conceded', false, `🔥 You stop fighting for the bottom of ${on.seg}. ${fmtCust(G, n)} ${unit(G)} leave for ${on.rv}, who now owns that end of the market. The ones who stayed were never shopping on price; the next price shoppers go straight to ${on.rv} (win rate −${Math.round(20 * on.share)}% for 16 weeks).`, 0); } },
    { k: 'hold', l: (G, on) => `Hold your price and wait them out (about −${fmtCust(G, Math.max(1, G.b.cust * on.rate))} ${unit(G)} a week now, rising, until week ${on.dl}).`, if: (G, on) => !on.stance, r: (G, on) => { on.stance = 'hold'; return `You tell the team the product is worth what it costs. ${on.rv} tells your customers otherwise, every day, for the next ${on.dl - G.week} weeks.`; } },
  ],
  fx: (G, on) => (on.stance === 'matched' ? {} : { conv: 1 - (on.stance === 'annual' ? 0.35 : 0.6) * on.share, wom: 1 - (on.stance === 'annual' ? 0.55 : 0.8) * on.share, dealP: 1 - (on.stance === 'annual' ? 0.3 : 0.5) * on.share }),
  tick: (G, on) => {
    if (on.fid != null && G.p.shipped.includes(on.fn)) {
      const r = G.rivals.find((x) => x.name === on.rv);
      if (r) r.str = clamp(r.str - 12, 5, 97);
      G.m.conv = Math.min(1.5, G.m.conv * 1.04);
      return end(G, 'out-shipped', true, `🔥 “${on.fn}” ships and the bake-offs flip. ${on.rv}'s discount buys them nothing against a product that does more. Their sales team goes quiet. (−${fmtCust(G, on.lost)} ${unit(G)} during the war; win rate +4% for good)`, 2, 'pricewar');
    }
    if (on.stance !== 'matched') {
      const n = loseN(G, G.b.cust * pwRate(G, on));
      on.lost += n;
      if (n > 0 && wk(G, on) % 3 === 1) story(G, `🔥 ${on.rv} took ${fmtCust(G, n)} more ${unit(G)} from ${on.seg} this week.`);
    }
    if (G.week >= on.dl) {
      if (on.stance === 'matched') return end(G, 'matched', false, `🔥 The price war is over. ${on.rv} cannot undercut you any further without losing money on every sale. You kept your customers and gave up the margin — and buyers now expect the lower price.`, 0);
      const r = G.rivals.find((x) => x.name === on.rv);
      if (r) r.str = clamp(r.str + (on.stance === 'hold' ? 4 : 0), 5, 97);
      const good = on.lost < G.b.cust * 0.05;
      G.b.ref *= 1 - 0.1 * on.share;
      if (!good) after(G, 10, { conv: 1 - 0.25 * on.share, wom: 1 - 0.3 * on.share }, `${on.rv}'s new customers telling their friends`);
      return end(G, on.stance === 'annual' ? 'locked in' : 'waited out', good, `🔥 ${on.rv}'s money runs out of road. The discounts end. You lost ${fmtCust(G, on.lost)} ${unit(G)} to them${on.stance === 'annual' ? ', and the annual contracts keep the rest for a year' : ''}. Buyers in ${on.seg} now expect about ${Math.round(10 * on.share)}% less (what customers think it is worth fell).`, good ? 1 : 0, good ? 'pricewar' : null);
    }
  },
  line: (G, on) => on.stance === 'matched' ? `price matched — the war ends in week ${on.dl}` : `−${fmtCust(G, Math.max(1, G.b.cust * pwRate(G, on)))} ${unit(G)}/week among ${on.seg} · ${eff(G, { conv: 'win rate', wom: 'referrals', dealP: 'new deals' })}`,
  goal: (G, on) => on.stance === 'matched' ? `ends week ${on.dl}` : `${on.fid != null && feat(G, on.fid) ? `ends when “${on.fn}” ships (#${on.fid}, ${Math.round((feat(G, on.fid).done / feat(G, on.fid).cost) * 100)}%)` : 'ends'} or when their money runs out in week ${on.dl}`,
};

// 2 ── outage ─────────────────────────────────────────────────
CR.outage = {
  n: 'Major Outage',
  ok: (G) => G.b.cust >= 40,
  w: (G) => 1 + G.p.debt / 25,
  mk: (G) => {
    const sev = clamp((0.35 + G.p.debt / 55) * (1 + size(G) * 0.2) * (scar(G, 'outage') ? 0.6 : 1), 0.3, 2.2);
    return {
      sev, hrs: Math.round(2 + sev * 7), credits: r500(G.b.mrr * 0.06 * sev), spike: 0.1 * sev, d0: Math.round(G.p.debt), target: Math.max(4, Math.round(G.p.debt * 0.55) - 3),
      dl: G.week + 10, cause: pick(G, ['a migration that locked the main table', 'a certificate nobody renewed', 'a queue that silently filled the disk', 'a retry storm from one big customer', 'a cache that served one customer another customer’s data']),
      stance: null, plan: [], lost: 0, freeze: 0, fixed: false,
    };
  },
  hint: (G) => (G.p.debt >= 25 ? `🛠 On-call got paged three nights running for the same database alarm. Each time it cleared by itself. (tech debt ${Math.round(G.p.debt)}% — 'build refactor')` : null),
  text: (G, on) => `At 02:14 ${G.co.name} went down: ${on.cause}. ${on.hrs} hours before it was back. ${fmtCust(G, G.b.cust)} ${unit(G)} were affected and three of them have your cell number. SLA credits owed: ${money(on.credits)}. Engineering has been awake for thirty hours and nobody yet knows why it happened. Tech debt is ${Math.round(G.p.debt)}%; until the root cause is fixed, it can happen again.`,
  moves: [
    { k: 'own', l: (G, on) => `Own it: a public post-mortem, double credits for everyone (${money(on.credits * 2)}), and you call the twenty biggest accounts yourself (energy −10). About ${pc(on.spike * 0.35)} of ${unit(G)} still leave.`, if: (G, on) => !on.stance, r: (G, on) => { addCash(G, -on.credits * 2); energy(G, -10); rep(G, 1); on.stance = 'own'; on.plan = [on.spike * 0.15, on.spike * 0.12, on.spike * 0.08]; return `You write the post-mortem yourself: what broke, why, and what you are changing. Customers forward it to each other. Some leave anyway — but they leave politely.`; } },
    { k: 'freeze', l: (G, on) => `Freeze the roadmap: every engineer on reliability for 4 weeks (4 weeks of features), SLA credits (${money(on.credits)}). About ${pc(on.spike * 0.5)} of ${unit(G)} leave; the root cause is gone when it ends.`, if: (G, on) => !on.stance, r: (G, on) => { addCash(G, -on.credits); on.stance = 'freeze'; on.freeze = G.week + 4; on.plan = [on.spike * 0.22, on.spike * 0.16, on.spike * 0.12]; agendaAdd(G, on.freeze, 'the reliability freeze ends', 'crisisfz'); return `The roadmap goes dark for a month. Product grumbles; the pager goes quiet.`; } },
    { k: 'quiet', l: (G, on) => `Keep it quiet: credits only for those who ask (${money(on.credits * 0.5)}) and a vague status note. About ${pc(on.spike * 0.7)} of ${unit(G)} leave — and it may come out later.`, if: (G, on) => !on.stance, r: (G, on) => { addCash(G, -on.credits * 0.5); on.stance = 'quiet'; on.plan = [on.spike * 0.3, on.spike * 0.24, on.spike * 0.16]; if (chance(G, 0.55)) later(G, ri(G, 8, 16), 'leak', { spike: on.spike }); return `“Some users experienced degraded performance.” Most customers never read status pages. The ones who lost a day of work did.`; } },
  ],
  fx: (G, on) => ({ build: on.freeze > G.week ? 0.15 : wk(G, on) <= 2 && G.p.debt > on.target ? 0.45 : 1, churn: on.fixed ? 1 : 1.4, wom: on.fixed ? 1 : 0.4, dealP: on.fixed ? 1 : 0.6 }),
  tick: (G, on) => {
    if (on.plan.length) {
      const n = loseShare(G, on.plan.shift());
      on.lost += n;
      if (n > 0) story(G, `🔥 ${fmtCust(G, n)} ${unit(G)} cancel after the outage${on.stance === 'quiet' ? ', most without saying why' : ''}.`);
    }
    if (on.stance === 'freeze' && on.freeze && G.week >= on.freeze && !on.fixed) {
      debt(G, -25);
      agendaDrop(G, 'crisisfz');
      on.fixed = true;
    }
    if (!on.fixed && on.stance && G.p.debt <= on.target) on.fixed = true;
    if (on.fixed && !on.plan.length) {
      const good = on.stance !== 'quiet';
      if (good) G.m.churn = Math.max(0.5, G.m.churn * 0.97);
      return end(G, 'fixed', good, `🔥 Root cause fixed: ${on.cause} cannot take the product down again. ${on.lost ? `${fmtCust(G, on.lost)} ${unit(G)} left over it. ` : ''}${good ? 'Customers notice the quiet: churn −3% for good.' : 'Nobody outside the team ever knew how close it came.'}`, good ? 2 : 1, good ? 'outage' : null);
    }
    if (G.week >= on.dl && !on.fixed) {
      const n = loseShare(G, on.spike * 0.7);
      on.lost += n;
      addCash(G, -on.credits * 1.5);
      rep(G, -2);
      after(G, 10, { wom: 0.6, dealP: 0.7 }, 'prospects asking about the outages');
      return end(G, 'recurred', false, `🔥 IT HAPPENED AGAIN. Same root cause, worse timing: ${on.hrs + 4} hours down on a Monday. ${money(on.credits * 1.5)} in credits, ${fmtCust(G, n)} more ${unit(G)} gone, and the post-mortem now has to explain why the first one changed nothing. (−${fmtCust(G, on.lost)} ${unit(G)} in all; referrals −40% and new deals −30% for 10 weeks)`, 0);
    }
  },
  line: (G, on) => `${on.freeze > G.week ? `reliability freeze until week ${on.freeze}` : wk(G, on) <= 2 ? 'firefighting' : `−${fmtCust(G, on.lost)} ${unit(G)} so far`} · ${eff(G, { build: 'engineering', wom: 'referrals', dealP: 'new deals', churn: 'churn' })}${on.fixed ? '' : ' while it can happen again'}`,
  goal: (G, on) => (on.stance === 'freeze' ? `the root cause is fixed when the freeze ends (week ${on.freeze})` : G.p.debt <= on.target ? `root cause fixed (tech debt ${Math.round(G.p.debt)}% ≤ ${on.target}%): it closes ${on.stance ? (on.plan.length ? `once the last cancellations are in, ${on.plan.length} more week${on.plan.length === 1 ? '' : 's'}` : 'this week') : 'as soon as you answer the card'}` : `ends when the root cause is fixed: tech debt ≤ ${on.target}% (now ${Math.round(G.p.debt)}%, 'build refactor') · or it comes back in week ${on.dl}`),
};

// 3 ── downturn ───────────────────────────────────────────────
// the worst of it is the first six weeks; after that budgets thaw a little every week
const dtFade = (G, on) => (wk(G, on) <= 6 ? 1 : clamp(1 - ((wk(G, on) - 6) / Math.max(1, on.dur - 6)) * 0.7, 0.3, 1));
const dtDepth = (G, on) => on.depth * (on.ok ? 0.75 : 1) * dtFade(G, on);
const dtBleed = (G, on) => 0.02 * dtDepth(G, on) * mag(G);
const dtTarget = (G, on) => Math.round(on.burn0 * 0.7);
const dtOk = (G, on) => netBurnW(G) <= 0 || runwayWeeks(G) >= 78 || burnMo(G) <= dtTarget(G, on);
CR.downturn = {
  n: 'Downturn',
  ok: (G) => G.week >= 40 && G.b.mrr >= 30000,
  w: () => 2,
  mk: (G) => ({
    dur: ri(G, 10, 15), check: G.week + 6, depth: scar(G, 'downturn') ? 0.6 : 1, burn0: Math.max(0, burnMo(G)), rw0: runwayWeeks(G), strong: netBurnW(G) <= 0 || runwayWeeks(G) >= 80,
    why: pick(G, ['Rates go up again and CFOs everywhere freeze discretionary spend', 'A bank fails over a weekend; every finance team cancels whatever it can', 'Two years of over-hiring end in a week of layoffs across your customers', 'Public software stocks fall 40%; boards tell every company to cut tools']),
    stance: null, ok: false, checked: false, lost0: 0, hires: 0,
  }),
  hint: (G) => `📉 Two of your customers froze budgets this month “until the picture is clearer”. A partner fund cancels its offsite. Something is shifting.`,
  text: (G, on) => `${on.why}. For the next ${on.dur} weeks or so, the worst of it in the first six: fewer leads, slower and smaller deals, small ${unit(G)} cancelling to save money, buyers who will pay about 8% less, and investors who stop returning calls (valuations −20%). ${on.strong ? `You have ${runwayWeeks(G) === Infinity ? 'a profitable business' : `${Math.round(runwayWeeks(G))} weeks of runway`} — while everyone else cuts, good people and cheap companies come up for sale.` : `You burn ${money(Math.max(0, burnMo(G)))}/mo with ${Math.round(runwayWeeks(G))} weeks of runway. The board wants burn under ${money(dtTarget(G, on))}/mo or 18 months of runway by week ${on.check}.`}`,
  moves: [
    { k: 'cut', l: (G) => `Cut burn now: lay off ${Math.max(1, Math.round(G.team.length * 0.15))} people (−${money(cutSaves(G, Math.max(1, Math.round(G.team.length * 0.15))))}/mo, 4 weeks' severance) and stop all ads. Morale −18, and the team will remember.`, if: (G, on) => G.team.length >= 4 && !on.stance, r: (G, on) => { const x = cutPeople(G, Math.max(1, Math.round(G.team.length * 0.15))); G.b.ads = 0; on.stance = 'cut'; later(G, ri(G, 18, 28), 'grudge', {}); return `You let ${x.n} people go${x.n <= 5 ? ` (${x.names.join(', ')})` : ''} and switch the ads off. ${money(x.sev)} in severance. It is the worst day you have had as a founder; the spreadsheet looks better by evening. (morale −18)`; } },
    { k: 'freeze', l: (G) => (G.b.ads > 0 ? `Freeze hiring and halve ads (−${money(G.b.ads * 0.5 * 4.33)}/mo, about half your paid leads gone; open candidates and pending hires dropped).` : `Freeze hiring (ads are already off, so burn barely moves; open candidates and pending hires dropped).`), if: (G, on) => !on.stance, r: (G, on) => { G.b.ads = Math.round(G.b.ads * 0.5); G.cands = []; G.pend = G.pend.filter((p) => p.k !== 'hire'); on.stance = 'freeze'; return `No new desks, no new campaigns. Nobody loses their job; nobody gets a new teammate either.`; } },
    { k: 'offense', l: (G) => `Go on offense: hire ${Math.max(2, Math.min(8, Math.round(G.team.length * 0.15)))} senior people others just laid off, at 70% of their usual salary (≈${money(Math.max(2, Math.min(8, Math.round(G.team.length * 0.15))) * 140000 * 0.7)}/yr).`, if: (G, on) => on.strong && !on.stance, r: (G, on) => { const n = Math.max(2, Math.min(8, Math.round(G.team.length * 0.15))); const roles = ['eng', 'sales', 'eng', 'marketing', 'eng', 'support', 'sales', 'eng']; const names = []; for (let i = 0; i < n; i++) { const c = genCand(G, roles[i % roles.length], 1.5); const e = addEmployee(G, c, Math.round(marketSalary(G, c.role, c.skill) * 0.7), 0.05); names.push(first(e.name)); } on.stance = 'offense'; on.hires = n; brand(G, 10); return `${names.join(', ')} — people who would not have taken your call a year ago — start next week, for less than they used to make.`; } },
    { k: 'bridge', l: (G) => `Take a bridge from your investors: ${money(r1k(Math.max(500000, burnMo(G) * 6)))} for ${((r1k(Math.max(500000, burnMo(G) * 6)) / (valuation(G) * 0.6)) * 100).toFixed(1)}% (a down round in all but name).`, if: (G, on) => G.cap.inv.length > 0 && !on.stance && burnMo(G) > 0, r: (G, on) => { const amt = r1k(Math.max(500000, burnMo(G) * 6)); const p = (amt / (valuation(G) * 0.6)) * 100; dilute(G, p / 100); G.cap.inv.push({ id: 0, name: 'Bridge (existing investors)', pct: p, amount: amt, pref: 1.5, part: false, round: 'Bridge' }); addCash(G, amt); G.st.raised += amt; G.board.conf = clamp(G.board.conf - 6, 0, 100); on.stance = 'bridge'; return `Your investors wire ${money(amt)} with a 1.5× preference and a long lecture about burn. You give up ${p.toFixed(1)}%.`; } },
    { k: 'ride', l: (G) => `Ride it out on reserves (burn stays ${money(Math.max(0, burnMo(G)))}/mo${netBurnW(G) > 0 ? ` — about ${Math.round(runwayWeeks(G) / 4.33)} months of cash` : ''}).`, if: (G, on) => !on.stance, r: (G, on) => { on.stance = 'ride'; return on.strong ? `You keep spending. Nobody else is.` : `You decide the plan is the plan. The board asks for a call in ${on.check - G.week} weeks.`; } },
  ],
  fx: (G, on) => { const d = dtDepth(G, on); return { leads: 1 - 0.55 * d, conv: 1 - 0.35 * d, churn: 1 + 1.5 * d, wom: 1 - 0.7 * d, dealP: 1 - 0.5 * d, dealSize: 1 - 0.35 * d, clim: -0.6 * d }; },
  tick: (G, on) => {
    if (!on.anch) (on.anch = 0.92), (G.b.ref *= on.anch);
    if (wk(G, on) <= 6) {
      const n = loseN(G, G.b.cust * dtBleed(G, on));
      on.lost = (on.lost || 0) + n;
      if (n > 0 && wk(G, on) % 4 === 1) story(G, `🔥 ${fmtCust(G, n)} ${unit(G)} cancel this week to save money. “Nothing personal — everything non-essential goes.”`);
    }
    if (!on.checked && G.week >= on.check) {
      on.checked = true;
      if (dtOk(G, on) || on.stance === 'offense') {
        on.ok = true;
        story(G, `🔥 Week ${wk(G, on)} of the downturn: ${netBurnW(G) <= 0 ? 'you are profitable' : `burn is ${money(burnMo(G))}/mo with ${Math.round(runwayWeeks(G))} weeks of runway`}. The board stops asking. You have battened down — the rest of it will hurt less.`);
      } else if (runwayWeeks(G) < 52) {
        const n = Math.max(1, Math.round(G.team.length * 0.22));
        if (G.team.length >= 3) {
          cutPeople(G, n);
          morale(G, -6);
        }
        G.b.ads = 0;
        G.board.conf = clamp(G.board.conf - 12, 0, 100);
        on.forced = true;
        later(G, ri(G, 16, 26), 'grudge', {});
        story(G, `🔥 The board does it for you. Burn was still ${money(burnMo(G))}/mo at week ${wk(G, on)} of the downturn, so they call a special meeting: ${G.team.length >= 3 ? `${n} people out` : 'every cost cut'}, ads off, effective today. You present it to the team as your decision. They know it isn't.`);
      } else story(G, `🔥 Week ${wk(G, on)} of the downturn: you did not cut, and with ${Math.round(runwayWeeks(G))} weeks of runway you did not have to. Yet.`);
    }
    if (wk(G, on) > on.dur) {
      G.b.ref /= on.anch || 1;
      const good = (on.ok || on.stance === 'offense') && !on.forced;
      if (on.stance === 'offense') G.m.leads = Math.min(3, G.m.leads * 1.05);
      return end(G, 'over', good, `🔥 The downturn lifts. Budgets reopen, investors take meetings again.${on.stance === 'offense' ? ` The ${on.hires} people you hired when nobody else would are now the core of the team (lead flow +5% for good).` : on.forced ? ' The board remembers who had to make the cuts.' : good ? ' You come out leaner than you went in, and it shows in the margins.' : ''}`, good ? 3 : 0, good ? 'downturn' : null);
    }
  },
  line: (G, on) => `${wk(G, on) <= 6 ? `−${fmtCust(G, Math.max(1, G.b.cust * dtBleed(G, on)))} ${unit(G)}/week cancelling to save money · ` : ''}${eff(G, { leads: 'leads', conv: 'conversion', wom: 'referrals', dealP: 'new deals', dealSize: 'deal size', churn: 'churn' })} · valuations down`,
  goal: (G, on) => (on.checked ? `lifts around week ${on.t0 + on.dur}` : dtOk(G, on) || on.strong ? `${netBurnW(G) <= 0 ? 'profitable' : `${Math.round(runwayWeeks(G))} weeks of runway`}: the board is not asking you to cut · the worst is the first six weeks · lifts around week ${on.t0 + on.dur}` : `cut burn under ${money(dtTarget(G, on))}/mo (now ${money(Math.max(0, burnMo(G)))}), reach 18 months of runway or profit by week ${on.check} — or the board cuts for you · lifts around week ${on.t0 + on.dur}`),
};

// 4 ── talent raid ────────────────────────────────────────────
function raidOdds(G, on, e) {
  const m = e.morale;
  return clamp(0.12 + (m - 50) / 90 + Math.min(e.equity || 0, 2.5) * 0.1 + (on.cnt.includes(e.id) ? 0.45 : 0) + (scar(G, 'raid') ? 0.15 : 0) + (e.traits.includes('loyal') ? 0.25 : 0) - (e.traits.includes('mercenary') ? 0.2 : 0), 0.04, 0.95);
}
CR.raid = {
  n: 'Talent Raid',
  ok: (G) => G.team.length >= 6,
  w: (G) => 1 + G.team.length / 25,
  mk: (G) => {
    const r = liveRival(G);
    const k = clamp(Math.round(G.team.length * 0.12) + 1, 2, 5);
    const t = G.team.slice().sort((a, b) => b.skill - a.skill).slice(0, k);
    return { who: r && chance(G, 0.6) ? r.name : pick(G, BIGCOS), t: t.map((e) => e.id), names: t.map((e) => e.name), dl: G.week + 3, cnt: [], stance: null, lost: [] };
  },
  hint: (G, d) => `👀 ${first(d.names[0])} has been taking long lunches. A recruiter from ${d.who} liked three of your people's posts this week.`,
  text: (G, on) => {
    const ts = on.t.map((id) => emp(G, id)).filter(Boolean);
    return `${on.who} is hiring away your best: ${ts.map((e) => `${e.name} (${ROLES[e.role].name}, skill ${e.skill}, morale ${Math.round(e.morale)}, owns ${(e.equity || 0).toFixed(2)}%)`).join('; ')}. Offers are 40% over what you pay. They decide by week ${on.dl}; if they go, their customers and relationships go with them. People who are happy and own a real piece of the company are harder to buy; you can still talk to each of them ('1on1 <#>' raises their morale) before then.`;
  },
  moves: [
    { k: 'counter', l: (G, on) => { const ts = on.t.map((id) => emp(G, id)).filter(Boolean); return `Counter-offer all ${ts.length}: ${money(ts.reduce((a, e) => a + e.salary * 0.5, 0))} in retention bonuses, +10% salary, and ${(0.3 * ts.length).toFixed(1)}% of the company in new equity.`; }, if: (G, on) => !on.stance, r: (G, on) => { const ts = on.t.map((id) => emp(G, id)).filter(Boolean); addCash(G, -ts.reduce((a, e) => a + e.salary * 0.5, 0)); for (const e of ts) { e.salary = Math.round(e.salary * 1.1); grant(G, e, 0.3); on.cnt.push(e.id); } on.stance = 'counter'; later(G, ri(G, 20, 30), 'envy', {}); return `You put real money on the table for every one of them. Most people would stay for that. Everyone else in the building will eventually hear what it took.`; } },
    { k: 'top', l: (G, on) => { const ts = on.t.map((id) => emp(G, id)).filter(Boolean).slice(0, 2); return `Counter only for ${ts.map((e) => first(e.name)).join(' and ')}: ${money(ts.reduce((a, e) => a + e.salary * 0.5, 0))} in bonuses, +10% salary and ${(0.3 * ts.length).toFixed(1)}% equity. The others decide on their own.`; }, if: (G, on) => !on.stance && on.t.length > 2, r: (G, on) => { const ts = on.t.map((id) => emp(G, id)).filter(Boolean).slice(0, 2); addCash(G, -ts.reduce((a, e) => a + e.salary * 0.5, 0)); for (const e of ts) { e.salary = Math.round(e.salary * 1.1); grant(G, e, 0.3); on.cnt.push(e.id); } on.stance = 'top'; return `You pick who matters most and pay for them. The others notice whom you picked.`; } },
    { k: 'mission', l: (G, on) => `Make the case yourself, no money: an evening with each of them (energy −12, their morale +10). Whether they stay depends on morale and how much they own.`, if: (G, on) => !on.stance, r: (G, on) => { energy(G, -12); for (const id of on.t) { const e = emp(G, id); if (e) (e.morale = clamp(e.morale + 10, 0, 100)), (e.lastTalk = G.week); } on.stance = 'mission'; return `You talk about where the company is going and what their part in it is. Some of them were waiting to hear exactly that. Some were waiting to hear a number.`; } },
    { k: 'let', l: (G, on) => `Let them go and backfill: they leave this week; about ${fmtCust(G, Math.ceil(G.b.cust * Math.min(0.12, 0.025 * on.t.length)))} ${unit(G)} follow them; for about 12 weeks output −25%, new deals and referrals down while new people ramp; they may start something of their own.`, if: (G, on) => !on.stance, r: (G, on) => { on.stance = 'let'; on.dl = G.week; return `You wish them well and open the roles the same afternoon.`; } },
  ],
  fx: () => ({ out: 0.8 }),
  tick: (G, on) => {
    // while they are deciding, nothing else moves them: the raid is the decision
    for (const id of on.t) { const e = emp(G, id); if (e) e.keep = Math.max(e.keep || 0, on.dl + 1); }
    if (G.week < on.dl) return;
    const stay = [];
    const gone = [];
    for (const id of on.t) {
      const e = emp(G, id);
      if (!e) continue;
      if (on.stance !== 'let' && chance(G, raidOdds(G, on, e))) stay.push(e), (e.keep = G.week + 16);
      else gone.push(e);
    }
    for (const e of gone) removeEmployee(G, e);
    let took = 0;
    if (gone.length) {
      morale(G, -4);
      // senior people do not leave alone: their relationships, and some of their customers, go with them
      took = loseShare(G, Math.min(0.12, 0.025 * gone.length));
      after(G, 12, { out: 0.75, dealP: 1 - Math.min(0.4, 0.1 * gone.length), wom: 1 - Math.min(0.3, 0.07 * gone.length) }, 'the gap the raid left');
      if (gone.some((e) => ROLES[e.role].dept === 'eng')) debt(G, 3);
    }
    let rv = '';
    if (gone.length >= 2 && chance(G, 0.45)) {
      const name = rivalName(G);
      G.rivals.push({ name, founder: gone[0].name, str: ri(G, 26, 40) + G.co.stage * 2, funding: ri(G, 20, 60) * 1e5, alive: true, note: `founded by your former ${ROLES[gone[0].role].name.toLowerCase()}` });
      rv = ` Six weeks later ${first(gone[0].name)} and ${first(gone[1].name)} announce ${name} — in your market. (new rival)`;
    }
    const good = gone.length === 0;
    if (good) morale(G, 4);
    return end(G, gone.length ? `${gone.length} left` : 'kept everyone', good, `🔥 The raid is over. ${stay.length ? `${stay.map((e) => first(e.name)).join(', ')} stay${stay.length === 1 ? 's' : ''}.` : ''}${gone.length ? ` ${gone.map((e) => `${e.name} (${ROLES[e.role].name})`).join(', ')} ${gone.length === 1 ? 'goes' : 'go'} to ${on.who}. ${took ? ` ${fmtCust(G, took)} ${unit(G)} follow them.` : ''} For about 12 weeks: output −25% while the gaps are filled, new deals −${Math.min(40, 10 * gone.length)}%, referrals −${Math.min(30, 7 * gone.length)}%.` : ' Nobody leaves. The team notices that nobody left.'}${rv}`, good ? 2 : 0, good ? 'raid' : null);
  },
  line: (G, on) => `${on.t.filter((id) => emp(G, id)).length} of your best weighing offers from ${on.who} · ${eff(G, { out: 'output' })} while they do`,
  goal: (G, on) => `they decide in week ${on.dl} — '1on1 <#>' with each raises the odds (${on.t.map((id) => emp(G, id)).filter(Boolean).map((e) => `${first(e.name)} #${e.id} ${pc(raidOdds(G, on, e))}`).join(', ')})`,
};

// 5 ── the customer who is too big ────────────────────────────
CR.whale = {
  n: 'Biggest Customer',
  ok: (G) => G.b.cust >= 15 && ['saas', 'enterprise', 'ai', 'fintech', 'hardware'].includes(G.co.sector),
  w: (G) => (G.co.sector === 'enterprise' ? 3 : 1.5),
  mk: (G) => {
    const share = clamp(0.36 - Math.log10(G.b.cust) * 0.06, 0.1, 0.3) * (scar(G, 'whale') ? 0.6 : 1) * (G.team.some((e) => e.role === 'vpsales') ? 0.85 : 1);
    const f = pickFeat(G);
    // the customer too big to lose is one you signed yourself, grown since; a name from nowhere only if you never closed a named deal
    const big = G.dl && G.dl.big && G.dl.big.length ? G.dl.big[0] : null;
    return { who: big ? big.n.split(' (')[0] : pick(G, ENT_NAMES), signed: big ? big.w : null, share, amt: r100(G.b.mrr * share), fid: f ? (grow(G, f, 4), f.id) : null, fn: f ? f.n : null, dl: G.week + ri(G, 6, 9), stance: null, tried: false };
  },
  hint: (G, d) => `📞 ${d.who}'s new VP of procurement wants a call “about the renewal”. They are ${money(d.amt)} a month — ${pc(d.share)} of your revenue.`,
  text: (G, on) => `${on.who}${on.signed != null ? `, the deal you closed in week ${on.signed}, has kept adding seats ever since. They now pay` : ' pays'} you ${money(on.amt)} a month — ${pc(on.share)} of your MRR. Their renewal is in week ${on.dl}, and their new CFO wants one of two things: 30% off, or ${on.fn ? `“${on.fn}” built for them` : 'a custom build'} with an engineer of yours on their calls. Otherwise they move to ${liveRival(G) ? liveRival(G).name : 'a competitor'}. You built the company on customers like them; you cannot build it on one.`,
  moves: [
    { k: 'build', l: (G, on) => `Build it for them before renewal: ${featStr(G, feat(G, on.fid))} goes to the top, and their requests jump the queue for 3 months (build speed −15%).`, if: (G, on) => on.fid != null && !!feat(G, on.fid) && !on.stance, r: (G, on) => { toTop(G, feat(G, on.fid)); on.stance = 'build'; return `You tell ${on.who} yes. Their product manager joins your sprint planning. ${on.dl - G.week} weeks to deliver.`; } },
    { k: 'discount', l: (G, on) => `Give them 30% off (−${money(on.amt * 0.3)} MRR, for good — and other big customers compare notes).`, if: (G, on) => !on.stance, r: (G, on) => { const lost = loseMrr(G, on.amt * 0.3); if (chance(G, 0.5)) later(G, ri(G, 10, 20), 'copy', { who: on.who }); return end(G, 'discounted', false, `🔥 ${on.who} renews at 30% off. ${money(lost)} of MRR gone for good, and a precedent set.`, 0); } },
    { k: 'fly', l: (G, on) => `Fly out and negotiate yourself (2 focus this week): ${pc(clamp(0.3 + G.f.skills.sales * 0.05 + (G.team.some((e) => e.role === 'vpsales') ? 0.1 : 0), 0, 0.85))} odds they settle for 10% off.`, if: (G, on) => !on.tried && G.focus.left >= 1 && !on.stance, r: (G, on) => { G.focus.left = Math.max(0, G.focus.left - 2); energy(G, -8); on.tried = true; const p = clamp(0.3 + G.f.skills.sales * 0.05 + (G.team.some((e) => e.role === 'vpsales') ? 0.1 : 0), 0, 0.85); if (chance(G, p)) { const lost = loseMrr(G, on.amt * 0.1); return end(G, 'negotiated', true, `🔥 Two days in their offices and a dinner with the CFO. ${on.who} renews at 10% off (−${money(lost)} MRR) and signs for two years.`, 1, 'whale'); } return `The CFO listens politely and repeats the terms. 30% off or the build, by week ${on.dl}. ('crisis' for what is left)`; } },
    { k: 'let', l: (G, on) => `Let them go at renewal (−${money(on.amt)} MRR in week ${on.dl}) and put the effort into everyone else (output +6% for 12 weeks).`, if: (G, on) => !on.stance, r: (G, on) => { on.stance = 'let'; return `You tell ${on.who} you cannot do either. They thank you for the honesty and start the migration.`; } },
  ],
  fx: (G, on) => (on.stance === 'build' ? { build: 0.85 } : {}),
  tick: (G, on) => {
    const shipped = on.fn && G.p.shipped.includes(on.fn);
    if (on.stance === 'build' && shipped) {
      const n = addCust(G, (on.amt * 0.1) / Math.max(0.01, G.b.price));
      recalcMrr(G);
      after(G, 10, { build: 0.85 }, `${on.who}'s requests still jump the queue`);
      return end(G, 'built it', true, `🔥 “${on.fn}” ships and ${on.who} renews for two years — and expands (+${money(n * G.b.price)} MRR). Their requests keep jumping your queue for a while yet.`, 1, 'whale');
    }
    if (G.week >= on.dl) {
      const lost = loseMrr(G, on.amt);
      if (on.stance === 'let') after(G, 12, { out: 1.06 }, 'the team freed from one customer');
      else rep(G, -1);
      after(G, 8, { dealP: 0.75 }, `prospects who called ${on.who} for a reference`);
      return end(G, 'lost them', false, `🔥 ${on.who} does not renew. −${money(lost)} MRR in one week.${on.stance === 'build' ? ` “${on.fn}” was not ready in time.` : ''} Prospects who call them for a reference hear why (new deals −25% for 8 weeks).`, 0);
    }
  },
  line: (G, on) => `${on.who} (${money(on.amt)}/mo, ${pc(on.share)} of MRR) up for renewal in week ${on.dl}${on.stance === 'build' ? ' · build speed −15%' : ''}`,
  goal: (G, on) => (on.stance === 'build' && feat(G, on.fid) ? `ends when “${on.fn}” ships (#${on.fid}, ${Math.round((feat(G, on.fid).done / feat(G, on.fid).cost) * 100)}%) before week ${on.dl}` : on.stance === 'let' ? `they leave in week ${on.dl}` : `decide before week ${on.dl}: 'crisis build', 'crisis discount', 'crisis fly' or 'crisis let'`),
};

// 6 ── sector shocks ──────────────────────────────────────────
const SECT = {
  fintech: { n: 'Regulator', ok: (G) => !!G.ft },
  ai: { n: 'Model-Cost Shock', ok: (G) => !!G.ai },
  hardware: { n: 'Supply Shock', ok: (G) => !!G.hw },
  marketplace: { n: 'Disintermediation', ok: (G) => !!G.mp },
  consumer: { n: 'Platform Change', ok: () => true },
};
const wRev = (G) => (G.b.mrr * 12) / 52;
CR.sector = {
  n: 'Sector Shock',
  title: (G, on) => SECT[on.v].n,
  ok: (G) => !!SECT[G.co.sector] && SECT[G.co.sector].ok(G),
  w: () => 2,
  mk: (G) => {
    const v = G.co.sector;
    const f = pickFeat(G);
    const d = { v, stance: null, fid: f ? f.id : null, fn: f ? f.n : null, until: 0 };
    if (v === 'fintech') Object.assign(d, { dl: G.week + 8, need: Math.round(G.ft.risk + 10), fine: r1k(G.b.mrr * 12 * 0.05), firm: r1k(Math.max(60000, G.b.mrr * 0.6)) });
    if (v === 'ai') Object.assign(d, { dl: G.week + 16, bill: r100(wRev(G) * 0.18) });
    if (v === 'hardware') Object.assign(d, { dl: G.week + 14, bill: r100(wRev(G) * 0.12), spot: r1k(wRev(G) * 0.12 * 9) });
    if (v === 'marketplace') Object.assign(d, { dl: G.week + 12 });
    if (v === 'consumer') Object.assign(d, { dl: G.week + 10, store: pick(G, ['The biggest app store', 'The main app store', 'The platform most of your users come through']), ads: r1k(Math.max(20000, G.b.mrr * 0.5)) });
    return d;
  },
  hint: (G, d) => ({
    fintech: () => `🏛 A regulator publishes a “dear CEO” letter to companies like yours. Your sponsor bank forwards it with one line: “Please read.”`,
    ai: () => `🧠 Your model provider's pricing page says “updated”. Their sales rep wants to “walk you through some changes”.`,
    hardware: () => `🏭 Your contract manufacturer warns that lead times on one controller chip are “moving”.`,
    marketplace: () => `⚖ Support flags a pattern: sellers putting phone numbers in their profile photos.`,
    consumer: () => `📱 ${d.store} announces a developer event. Rumour says it is about subscriptions and tracking.`,
  })[d.v](),
  text: (G, on) => ({
    fintech: () => `The regulator opens a formal inquiry into your onboarding. Until compliance is clearly ahead of risk (${on.need}; you are at ${Math.round(G.ft.comp)}), your sponsor bank slows every new account: conversion −45%, referrals −40%. If it is not fixed by week ${on.dl}, expect a fine of about ${money(on.fine)} and a monitor.`,
    ai: () => `Your model provider raises prices overnight. Serving your ${fmtCust(G, G.b.cust)} ${unit(G)} now costs about ${money(on.bill * 4.33)} more a month — roughly 18 points of margin — until you do something or their price comes down (~week ${on.dl}).`,
    hardware: () => `A controller chip in every unit goes on allocation. Spot prices triple: about ${money(on.bill * 4.33)} more a month in cost of goods, and lead times slip so fewer deals close (conversion −15%, referrals −25%) — until the shortage ends (~week ${on.dl}) or you design around it.`,
    marketplace: () => `Your best sellers are taking repeat buyers off-platform — “message me directly, I'll do 10% off”. Buyer churn is up 60% and word of mouth is down 40%. It gets worse every week you do nothing (until ~week ${on.dl}).`,
    consumer: () => `${on.store} changes its rules: new tracking prompts and a cut of every subscription. Your install funnel halves overnight — leads −45%, word of mouth −40% — until you adapt (~week ${on.dl} at the latest).`,
  })[on.v](),
  moves: [
    // fintech
    { k: 'firm', l: (G, on) => `Hire an outside compliance firm: ${money(on.firm)}, compliance +20 within 3 weeks.`, if: (G, on) => on.v === 'fintech' && !on.stance, r: (G, on) => { addCash(G, -on.firm); G.ft.comp = clamp(G.ft.comp + 20, 0, 100); on.stance = 'firm'; return `Former examiners walk your process with you. Expensive, fast, and they know what the inquiry will ask.`; } },
    { k: 'settle', l: (G, on) => `Settle now: a ${money(on.fine * 0.7)} fine and a monitor (conversion −10% for 6 months).`, if: (G, on) => on.v === 'fintech', r: (G, on) => { addCash(G, -on.fine * 0.7); after(G, 26, { conv: 0.9 }, 'the regulator’s monitor'); rep(G, -2); return end(G, 'settled', false, `🔥 You sign the consent order. ${money(on.fine * 0.7)} and a monitor in the office for six months. The inquiry closes; the press release stays online.`, 0); } },
    { k: 'self', l: (G, on) => `Fix it yourselves: 'comply' until compliance reaches ${on.need} by week ${on.dl} (onboarding stays slow until then).`, if: (G, on) => on.v === 'fintech' && !on.stance, r: (G, on) => { on.stance = 'self'; return `You put your own ops people on it. Cheaper, slower, and you have to get it right.`; } },
    // ai
    { k: 'pass', l: (G) => `Pass it on: prices +12% (about ${fmtCust(G, Math.ceil(G.b.cust * 0.1))} ${unit(G)} leave rather than pay it).`, if: (G, on) => ['ai', 'hardware'].includes(on.v) && !on.stance, r: (G, on) => { setPrice(G, 1.12); const n = loseShare(G, 0.1); return end(G, 'passed on', false, `🔥 New prices go out with a polite email. ${fmtCust(G, n)} ${unit(G)} cancel. The rest pay, and your margin is back.`, 0); } },
    { k: 'switch', l: () => `Switch to an open model you host: 5 weeks of engineering at half speed and a dip in quality, then the extra cost is gone for good.`, if: (G, on) => on.v === 'ai' && !on.stance, r: (G, on) => { on.stance = 'switch'; on.until = G.week + 5; agendaAdd(G, on.until, 'the model switch is done', 'crisisfz'); return `Your engineers start benchmarking open models at midnight. In five weeks you will own your costs.`; } },
    { k: 'eat', l: (G, on) => `Eat it: margins drop until their price comes down (~${money(on.bill * 4.33)}/mo until week ${on.dl}).`, if: (G, on) => ['ai', 'hardware'].includes(on.v) && !on.stance, r: (G, on) => { on.stance = 'eat'; return `You absorb it. Customers notice nothing. Your CFO notices everything.`; } },
    // hardware
    { k: 'spot', l: (G, on) => `Buy chips on the spot market: ${money(on.spot)} now covers the next 9 weeks; lead times recover.`, if: (G, on) => on.v === 'hardware' && !on.stance && G.co.cash > on.spot * 1.5, r: (G, on) => { addCash(G, -on.spot); return end(G, 'bought through', true, `🔥 A broker in Shenzhen finds the chips at three times list. ${money(on.spot)} later your line is running and your competitors' are not.`, 1); } },
    { k: 'redesign', l: () => `Redesign the board around the part: 6 weeks of engineering at 40%, then a cheaper bill of materials for good (margin +2 pts).`, if: (G, on) => on.v === 'hardware' && !on.stance, r: (G, on) => { on.stance = 'switch'; on.until = G.week + 6; agendaAdd(G, on.until, 'the board redesign is done', 'crisisfz'); return `Your hardware team pulls out the schematics. Six weeks.`; } },
    // marketplace
    { k: 'take', l: (G) => `Cut your take rate by 3 points (${G.mp ? G.mp.take : 15}% → ${G.mp ? Math.max(5, G.mp.take - 3) : 12}%: less revenue per sale, for good; sellers stop bothering to leave).`, if: (G, on) => on.v === 'marketplace' && !!G.mp, r: (G, on) => { G.mp.take = Math.max(5, G.mp.take - 3); return end(G, 'cut the take', false, `🔥 Take rate down to ${G.mp.take}%. Going around you now saves a seller almost nothing. The phone numbers disappear from the photos.`, 0); } },
    { k: 'protect', l: (G, on) => `Give buyers a reason to stay: build ${featStr(G, feat(G, on.fid))}; churn stays high until it ships.`, if: (G, on) => ['marketplace', 'consumer'].includes(on.v) && on.fid != null && !!feat(G, on.fid) && !on.stance, r: (G, on) => { toTop(G, feat(G, on.fid)); on.stance = 'build'; return `Engineering starts on “${on.fn}”. Until it ships, you watch the numbers.`; } },
    { k: 'crack', l: (G) => `Crack down: ban the worst offenders (about ${fmtCust(G, Math.ceil(G.b.cust * 0.08))} buyers and their sellers gone now).`, if: (G, on) => on.v === 'marketplace', r: (G, on) => { const n = loseShare(G, 0.08); if (G.mp) G.mp.sup *= 0.95; brand(G, -5); return end(G, 'cracked down', false, `🔥 Forty sellers banned in an afternoon. ${fmtCust(G, n)} buyers leave with them. The rest of the forum gets the message.`, 0); } },
    // consumer
    { k: 'adapt', l: () => `Rebuild onboarding for the new rules: 4 weeks of engineering at half speed, then the funnel recovers.`, if: (G, on) => on.v === 'consumer' && !on.stance, r: (G, on) => { on.stance = 'switch'; on.until = G.week + 4; agendaAdd(G, on.until, 'the new onboarding ships', 'crisisfz'); return `Design and engineering lock themselves in a room with the new guidelines.`; } },
    { k: 'buyads', l: (G, on) => `Buy your way back: ${money(on.ads)} in paid acquisition over the next weeks (recovers about half the lost leads until it passes).`, if: (G, on) => on.v === 'consumer' && !on.stance && G.co.cash > on.ads * 2, r: (G, on) => { addCash(G, -on.ads); on.stance = 'ads'; return `You outbid everyone else who was hit. It works, at a price.`; } },
    { k: 'wait', l: (G, on) => `Wait it out (until about week ${on.dl}).`, if: (G, on) => !on.stance && on.v !== 'fintech', r: (G, on) => { on.stance = 'wait'; return `You decide this one passes. It might.`; } },
  ],
  fx: (G, on) => {
    const sw = on.until > G.week;
    if (on.v === 'fintech') return { conv: 0.55, wom: 0.6, dealP: 0.6 };
    if (on.v === 'ai') return sw ? { bill: on.bill, build: 0.5 } : { bill: on.bill };
    if (on.v === 'hardware') return sw ? { bill: on.bill, conv: 0.85, wom: 0.75, dealP: 0.75, build: 0.4 } : { bill: on.bill, conv: 0.85, wom: 0.75, dealP: 0.75 };
    if (on.v === 'marketplace') return { churn: 1.6 + 0.05 * wk(G, on), wom: 0.6 };
    return { leads: on.stance === 'ads' ? 0.78 : 0.55, wom: on.stance === 'ads' ? 0.75 : 0.6, ...(sw ? { build: 0.5 } : {}) };
  },
  tick: (G, on) => {
    if (on.v === 'fintech' && G.ft.comp >= on.need) return end(G, 'cleared', true, `🔥 The inquiry closes with no findings: compliance ${Math.round(G.ft.comp)} against a risk of ${Math.round(G.ft.risk)}. Your sponsor bank sends a note that sounds almost warm. Onboarding is back to normal.`, 2, 'sector');
    if (on.stance === 'switch' && G.week >= on.until) {
      agendaDrop(G, 'crisisfz');
      if (on.v === 'ai') qual(G, -3);
      if (on.v === 'hardware') G.m.margin = Math.min(0.25, G.m.margin + 0.02);
      return end(G, 'adapted', true, `🔥 ${on.v === 'ai' ? 'The switch is done: your own model, your own costs (quality −3 while it is tuned).' : on.v === 'hardware' ? 'The new board is in production — it no longer needs the scarce chip, and costs less (margin +2 pts for good).' : 'The new onboarding is live and the funnel is back.'}`, 2, 'sector');
    }
    if (on.stance === 'build' && on.fn && G.p.shipped.includes(on.fn)) return end(G, 'built', true, `🔥 “${on.fn}” ships. Staying on ${G.co.name} is now worth more than the discount for leaving it.`, 2, 'sector');
    if (G.week >= on.dl) {
      if (on.v === 'fintech') {
        addCash(G, -on.fine);
        after(G, 26, { conv: 0.9 }, 'the regulator’s monitor');
        rep(G, -3);
        return end(G, 'fined', false, `🔥 The inquiry ends with a ${money(on.fine)} fine and a monitor for six months (conversion −10%). It is in the paper.`, 0);
      }
      return end(G, 'passed', false, `🔥 The ${SECT[on.v].n.toLowerCase()} passes. It cost what it cost.`, 0);
    }
  },
  line: (G, on) => `${on.v === 'fintech' ? `compliance ${Math.round(G.ft ? G.ft.comp : 0)}/${on.need} · ` : ''}${on.bill ? `+${money(on.bill * 4.33)}/mo in ${on.v === 'ai' ? 'model costs' : 'parts'} · ` : ''}${eff(G, { leads: 'leads', conv: 'new accounts', wom: 'referrals', dealP: 'new deals', churn: 'churn', build: 'engineering' }) || 'margins squeezed'}`,
  goal: (G, on) => on.v === 'fintech' ? `ends when compliance reaches ${on.need} ('comply') · fine in week ${on.dl} if not` : on.stance === 'switch' ? `ends in week ${on.until}` : on.stance === 'build' && feat(G, on.fid) ? `ends when “${on.fn}” ships (#${on.fid}) or in week ${on.dl}` : `passes in week ${on.dl}${on.stance ? '' : " — 'crisis' for ways to end it sooner"}`,
};

// ───────────────────────── cards ─────────────────────────
// One opening card per crisis, fired only by the director (w: 0). Its options are the crisis's moves.
for (const k of Object.keys(CR)) {
  const C = CR[k];
  EVENTS['cx_' + k] = {
    id: 'cx_' + k, w: 0, cd: 0,
    when: (G) => G.p.launched && C.ok(G),
    setup: (G) => { if (!live(G, k)) begin(G, k); return { k }; },
    title: (G) => `🔥 ${title(G, cur(G) && cur(G).k === k ? cur(G) : null, k)}`,
    text: (G) => (live(G, k) ? C.text(G, cur(G)) : 'It passed before you had to decide.'),
    choices: C.moves.map((m) => ({
      if: (G) => live(G, k) && (!m.if || m.if(G, cur(G))),
      l: (G) => m.l(G, cur(G)),
      r: (G) => move(G, m),
    })).concat([{ if: (G) => !live(G, k), l: 'Carry on.', r: () => '' }]),
  };
}
function title(G, on, k) {
  const C = CR[(on && on.k) || k];
  return on && C.title ? C.title(G, on) : C.n;
}
let inMove = false;
function move(G, m) {
  const on = cur(G);
  if (!on) return '';
  inMove = true;
  let res;
  try {
    res = m.r(G, on);
  } finally {
    inMove = false;
  }
  compute(G);
  return res;
}

// ───────────────────────── lifecycle ─────────────────────────
function begin(G, k, pre) {
  const c = init(G);
  const on = { k, t0: G.week, ...(pre || CR[k].mk(G)) };
  // deadlines were set when the crisis was first foreshadowed: they start counting now
  const shift = on.mkAt != null ? G.week - on.mkAt : 0;
  if (shift > 0) for (const q of ['dl', 'check']) if (typeof on[q] === 'number') on[q] += shift;
  delete on.mkAt;
  on.title = title(G, on);
  c.on = on;
  c.n++;
  c.comfy = 0;
  agendaDrop(G, 'crisis');
  compute(G);
  return on;
}
function open(G, k, pre) {
  begin(G, k, pre);
  fireEvent(G, 'cx_' + k, { k });
}
function end(G, how, good, text, lp, scarK) {
  const c = init(G);
  const on = c.on;
  if (!on) return;
  c.past.push({ k: on.k, n: title(G, on), t0: on.t0, t1: G.week, how, good: !!good, lp: lp || 0 });
  if (c.past.length > 12) c.past.shift();
  c.last[on.k] = G.week;
  c.lastK = on.k;
  c.on = null;
  c.cool = G.week + 2;
  c.comfy = 0;
  agendaDrop(G, 'crisisfz');
  if (lp) G.okrLp = (G.okrLp || 0) + lp;
  if (G.board) G.board.conf = clamp(G.board.conf + (good ? 4 : -2), 0, 100);
  if (scarK && !c.scars.includes(scarK)) c.scars.push(scarK);
  const full = `${text}${lp ? ` (+${lp} LP)` : ''}${scarK && good ? ` · lasting strength: ${SCARS[scarK]}` : ''}`;
  compute(G);
  if (inMove) return full;
  story(G, full);
  return '';
}
export const SCARS = {
  pricewar: 'battle-tested — the next price war bleeds 40% less',
  outage: 'reliability culture — churn −3%, the next outage hits 40% softer',
  downturn: 'built for winter — the next downturn bites 40% less',
  raid: 'a loyal core — poachers find your people harder to move',
  whale: 'diversified — no single customer can hold you hostage again so easily',
  sector: 'seen it before — the next sector shock is no surprise',
};

// delayed consequences
const FX = {
  leak(G, d) {
    const n = loseShare(G, d.spike * 0.4);
    rep(G, -4);
    story(G, `📰 A former customer posts the full timeline of the outage you called “degraded performance”. It does numbers. ${fmtCust(G, n)} more ${unit(G)} leave and prospects start asking about it on calls (reputation −4).`);
  },
  grudge(G) {
    if (!G.team.length) return;
    morale(G, -6);
    const e = G.team.slice().sort((a, b) => b.skill - a.skill)[0];
    if (e && e.morale < 70 && G.week - e.joined > 20) {
      removeEmployee(G, e);
      story(G, `🚪 ${e.name} resigns. In the exit interview: “After the layoffs I stopped assuming I was safe. I just took the first good offer.” (team morale −6)`);
    } else story(G, `🗣 At the all-hands someone asks if there will be more layoffs. You say no. Nobody quite believes you. (team morale −6)`);
  },
  envy(G) {
    morale(G, -4);
    story(G, `🗣 The retention bonuses from the raid are common knowledge now. Two people ask what they have to do to get one — threaten to leave? (team morale −4)`);
  },
  copy(G, d) {
    const lost = loseMrr(G, G.b.mrr * 0.03);
    story(G, `📞 Two of your largest accounts ask for “the same deal ${d.who} got”. You give it to them: −${money(lost)} MRR.`);
  },
};

// ───────────────────────── the director ─────────────────────────
const active = (G) => G.p.launched && G.week >= 30 && G.b.mrr >= 20000;
function comfortable(G) {
  const st = G.streak ? G.streak.n : 0;
  const m = avgMorale(G);
  return (st >= 2 || growthMo(G) >= 2) && (runwayWeeks(G) >= 30 || netBurnW(G) <= 0) && (m == null || m >= 50);
}
function trouble(G) {
  const m = avgMorale(G);
  return (runwayWeeks(G) < 22 && netBurnW(G) > 0) || (m != null && m < 40) || G.co.cash < 0;
}
function director(G) {
  const c = G.crx;
  if (c.on) return;
  if (c.pre) {
    if (c.pre.at > G.week) return;
    const p = c.pre;
    c.pre = null;
    agendaDrop(G, 'crisis');
    if (CR[p.k].ok(G) && !trouble(G)) open(G, p.k, p.d);
    return;
  }
  c.comfy = comfortable(G) ? c.comfy + 1 : Math.max(0, c.comfy - 2);
  if (trouble(G) || G.week < c.cool) return;
  const h = c.comfy < 1 ? 0 : 0.15 * c.comfy * (1 + 0.3 * size(G));
  if (!h || !chance(G, Math.min(0.45, h))) return;
  const ks = Object.keys(CR).filter((k) => k !== c.lastK && G.week - (c.last[k] ?? -999) >= 26 && CR[k].ok(G));
  if (!ks.length) return;
  let tot = 0;
  for (const k of ks) tot += CR[k].w(G);
  let x = rf(G, 0, tot);
  let k = ks[ks.length - 1];
  for (const q of ks) if ((x -= CR[q].w(G)) <= 0) (k = q), (x = Infinity);
  const d = { ...CR[k].mk(G), mkAt: G.week };
  const hint = CR[k].hint ? CR[k].hint(G, d) : null;
  if (hint) {
    const at = G.week + ri(G, 1, 3);
    c.pre = { k, at, d };
    story(G, hint);
    agendaAdd(G, at, `⚠ trouble brewing (${CR[k].n.toLowerCase()})`, 'crisis');
  } else open(G, k, d);
}

// ───────────────────────── scaling wall (org debt) ─────────────────────────
const WALLS = [20, 50, 120];
const wallNeed = (t) => ({ 20: 2, 50: 3, 120: 5 })[t];
const wallPen = (G, w) => Math.min(0.35, 0.035 * (G.week - w.t0 + 1));
function wallWeekly(G) {
  const c = G.crx;
  const n = G.team.length;
  if (c.wall) {
    const w = c.wall;
    if (n < w.at * 0.8) {
      c.wall = null;
      return;
    }
    if (w.done && G.week >= w.done) {
      c.walls.push(w.at);
      c.wall = null;
      G.okrLp = (G.okrLp || 0) + 1;
      morale(G, 6);
      return story(G, `🧱 The reorg has settled. ${n} people know who they work for and what they own; decisions that took a week take a day. Output per head is back. (+1 LP)`);
    }
    if (G.auto && !w.done && chance(G, 0.03 + G.auto.skill * 0.012)) {
      w.done = G.week + 3;
      addCash(G, -n * 1500);
      return story(G, `🧱 ${G.auto.ceo} reorganizes ${G.co.name} into real teams with real managers.`);
    }
    if (!w.done && (G.week - w.t0) % 6 === 5) story(G, `🧱 ORG DEBT: ${n} people, ${execs(G)} executive${execs(G) === 1 ? '' : 's'}, and decisions still route through you. Output per head is down ${Math.round(wallPen(G, w) * 100)}%, deals stall in handoffs, customers wait on answers — and it is still sliding. (${execs(G) < wallNeed(w.at) ? `hire ${wallNeed(w.at) - execs(G)} more executive${wallNeed(w.at) - execs(G) === 1 ? '' : 's'} ('recruit cto|vpsales|cmo|coo'), then 'reorg'` : "'reorg'"})`);
    return;
  }
  const t = WALLS.find((x) => n >= x && !c.walls.includes(x));
  if (t && G.week >= 30) {
    c.wall = { at: t, t0: G.week, done: 0 };
    story(G, `🧱 You are ${n} people now. Nobody is sure who decides what; two teams built the same thing last month; every question still ends up in your inbox. Output per head, deal flow and customer care will keep sliding until the company gets structure: ${wallNeed(t)} executive${wallNeed(t) === 1 ? '' : 's'} (you have ${execs(G)}) and a real 'reorg'.`);
  }
}
function reorg(G) {
  const c = init(G);
  const w = c.wall;
  if (!w) return say(G, G.team.length >= 15 ? `The org is holding up for now. The next wall comes at ${WALLS.find((x) => !c.walls.includes(x)) || 'some size'} people.` : `${G.team.length} people do not need an org chart yet.`);
  if (w.done) return say(G, `The reorg is under way — it settles in week ${w.done}.`);
  const need = wallNeed(w.at);
  if (execs(G) < need) return say(G, `A reorg with nobody to run the new teams is just new titles. You need ${need} executive${need === 1 ? '' : 's'} first (you have ${execs(G)}: 'recruit cto|vpsales|cmo|coo').`);
  const cost = G.team.length * 1500;
  addCash(G, -cost);
  morale(G, -3);
  w.done = G.week + 3;
  after(G, 3, { out: 0.8, build: 0.8 }, 'the reorg settling');
  agendaAdd(G, w.done, 'the reorg settles', 'crisiswall');
  compute(G);
  say(G, `🧱 Reorg: real teams, real managers, written goals. ${money(cost)} in offsites and consultants, three weeks of calendar chaos (output −20% while it settles), then the wall is behind you.`);
}

// ───────────────────────── multipliers ─────────────────────────
const ADD = new Set(['clim', 'bill']);
function compute(G) {
  const c = G.crx;
  if (!c) return;
  const cx = {};
  const put = (o) => {
    for (const [k, v] of Object.entries(o || {})) {
      if (ADD.has(k)) cx[k] = (cx[k] || 0) + v;
      else cx[k] = (cx[k] ?? 1) * v;
    }
  };
  if (c.on) {
    // the bigger the company, the harder the same crisis lands
    const k = clamp(0.7 + 0.3 * size(G), 0.7, 1.6);
    const o = { ...CR[c.on.k].fx(G, c.on) };
    for (const q of Object.keys(o)) if (!ADD.has(q) && q !== 'build') o[q] = o[q] < 1 ? Math.max(0.1, 1 - (1 - o[q]) * k) : 1 + (o[q] - 1) * k;
    put(o);
  }
  c.aft = c.aft.filter((a) => a.until > G.week);
  for (const a of c.aft) put(a.cx);
  if (c.wall && !c.wall.done) {
    const p = wallPen(G, c.wall);
    put({ out: 1 - p, build: 1 - p * 0.6, dealP: 1 - p * 0.8, churn: 1 + p * 1.2, wom: 1 - p * 0.6 });
  }
  G.cx = Object.keys(cx).length ? cx : null;
}

// ───────────────────────── weekly ─────────────────────────
// A rival that is bought or dies cannot keep fighting: a price war or a raid it was running ends with it.
export function crisisRivalGone(G, name) {
  const c = G.crx;
  const on = c && c.on;
  if (!on || (on.rv !== name && on.who !== name)) return '';
  const was = inMove;
  inMove = true;
  const text = end(G, 'the rival is gone', true, on.k === 'pricewar' ? `🔥 The price war ends the only way that is final: ${name} is yours now, and its price list with it.` : `🔥 ${name} stops calling your people. It has other things to think about.`, 1);
  inMove = was;
  return text || '';
}
export function crisisWeekly(G) {
  if (!G.p.launched || (!G.crx && !active(G))) return;
  const c = init(G);
  const due = c.fx.filter((x) => x.at <= G.week);
  c.fx = c.fx.filter((x) => x.at > G.week);
  for (const x of due) if (FX[x.k] && !G.over) FX[x.k](G, x.d);
  if (c.on) {
    const on = c.on;
    if (G.auto) ceo(G, on);
    // the board grades how you handle it, not the dip itself
    if (on.stance && G.board) G.board.conf = clamp(G.board.conf + 0.4, 0, 100);
    if (c.on) CR[on.k].tick(G, on);
    // safety net: nothing runs forever
    if (c.on && G.week - c.on.t0 > 40) end(G, 'faded', false, `🔥 The ${title(G, c.on).toLowerCase()} fades out of the news and out of your week.`, 0);
  }
  wallWeekly(G);
  if (active(G)) director(G);
  compute(G);
}
// a company run by a CEO cannot type commands: the CEO does what the crisis needs, as well as their skill allows
function ceo(G, on) {
  const s = G.auto.skill;
  if (!chance(G, 0.12 + s * 0.03)) return;
  if (on.k === 'outage' && !on.fixed && G.p.cur !== 'refactor') {
    G.p.queue = [G.p.cur, ...G.p.queue].filter((x) => x != null).slice(0, 7);
    G.p.cur = 'refactor';
  } else if (on.k === 'downturn' && !on.stance && !on.checked && netBurnW(G) > 0) {
    G.b.ads = Math.round(G.b.ads * 0.5);
    if (G.team.length >= 8 && runwayWeeks(G) < 60) story(G, `🔥 ${G.auto.ceo} cuts ${cutPeople(G, Math.max(1, Math.round(G.team.length * 0.1))).n} jobs and half the ad budget to get through the downturn.`);
    on.stance = 'cut';
  } else if (on.k === 'raid') {
    for (const id of on.t) {
      const e = emp(G, id);
      if (e) (e.morale = clamp(e.morale + 8, 0, 100)), (e.lastTalk = G.week);
    }
  } else if (on.k === 'sector' && on.v === 'fintech') G.ft.comp = clamp(G.ft.comp + 6, 0, 100);
  else if ((on.k === 'pricewar' || on.k === 'whale') && on.fid != null && feat(G, on.fid) && G.p.cur !== on.fid && on.stance !== 'matched') toTop(G, feat(G, on.fid));
}

// ───────────────────────── commands & views ─────────────────────────
export function crisisView(G) {
  const c = init(G);
  const out = [];
  const on = c.on;
  if (on) {
    const C = CR[on.k];
    out.push(`🔥 ${title(G, on).toUpperCase()} — week ${wk(G, on)} (since week ${on.t0})`);
    out.push(`  Each week: ${C.line(G, on)}`);
    out.push(`  To end it: ${C.goal(G, on)}`);
    const ms = C.moves.filter((m) => !m.if || m.if(G, on));
    if (ms.length) {
      out.push(`  Moves:`);
      for (const m of ms) out.push(`    'crisis ${m.k}'  ${m.l(G, on)}`);
    }
  } else if (c.pre) out.push(`Nothing on fire. Something is brewing (${CR[c.pre.k].n.toLowerCase()}, ~week ${c.pre.at}).`);
  else out.push(`Nothing on fire right now.${active(G) ? ` The longer things stay easy, the sooner something tests you (${c.comfy} comfortable week${c.comfy === 1 ? '' : 's'} in a row).` : ''}`);
  if (c.wall) out.push(wallText(G, c.wall));
  const aft = c.aft.filter((a) => a.until > G.week);
  if (aft.length) out.push(`  Still felt: ${aft.map((a) => `${a.why} (${Object.entries(a.cx).map(([k, v]) => `${k} ${v >= 1 ? '+' : '−'}${Math.round(Math.abs(v - 1) * 100)}%`).join(', ')}, ${a.until - G.week}w)`).join(' · ')}`);
  if (c.past.length) {
    out.push(`  Past crises:`);
    for (const p of c.past.slice(-8)) out.push(`    W${p.t0}–${p.t1}  ${p.n.padEnd(20)} ${p.good ? '✓' : '✗'} ${p.how}${p.lp ? ` (+${p.lp} LP)` : ''}`);
  }
  if (c.scars.length) out.push(`  Lasting strengths: ${c.scars.map((s) => SCARS[s]).join(' · ')}`);
  return out;
}
function wallText(G, w) {
  const need = wallNeed(w.at);
  return w.done ? `🧱 ORG DEBT at ${G.team.length} people: the reorg settles in week ${w.done}.` : `🧱 ORG DEBT at ${G.team.length} people: output per head −${Math.round(wallPen(G, w) * 100)}%, new deals −${Math.round(wallPen(G, w) * 80)}%, churn +${Math.round(wallPen(G, w) * 120)}% and sliding · ends with ${need} executive${need === 1 ? '' : 's'} (${execs(G)}/${need}) + 'reorg'`;
}
export function crisisCmd(G, cmd, args) {
  if (cmd === 'reorg' || cmd === 'reorganize') return reorg(G), true;
  if (cmd !== 'crisis' && cmd !== 'crises' && cmd !== 'situation') return false;
  const c = init(G);
  const a = (args[0] || '').toLowerCase();
  if (a && c.on) {
    const m = CR[c.on.k].moves.find((x) => x.k === a);
    // 'crisis' is an info command, so it gets past an open decision; a move only does when that decision is this crisis
    if (m && G.evq.length && !G.evq[0].id.startsWith('cx_')) return say(G, `Answer the decision in front of you first ('choose <n>').`), true;
    if (m && (!m.if || m.if(G, c.on))) {
      G.evq = G.evq.filter((q) => !q.id.startsWith('cx_'));
      const res = move(G, m);
      if (res) say(G, res);
      return true;
    }
    say(G, m ? `That is no longer an option.` : `No move '${a}' for this crisis.`);
  }
  crisisView(G).forEach((l) => say(G, l));
  return true;
}
// one status line while a crisis (or the org wall) is live
export function crisisLine(G) {
  const c = G.crx;
  if (!c) return null;
  if (c.on) {
    const C = CR[c.on.k];
    return `🔥 ${title(G, c.on).toUpperCase()}, week ${wk(G, c.on)}: ${C.line(G, c.on)} · ${C.goal(G, c.on)} ('crisis')`;
  }
  if (c.wall) return wallText(G, c.wall);
  return null;
}
// short marker for a CEO-run company's line
export const crisisTag = (G) => (G.crx && G.crx.on ? ` · 🔥 ${G.crx.on.title}` : '');
// fabricated state for the deck check and the fuzzer
export function crisisFake(G) {
  const c = init(G);
  c.comfy = 6;
}
