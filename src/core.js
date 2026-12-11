// Shared state helpers and the economic model. No I/O.
import { SECTORS, STAGES, ROLES } from './data.js';
import { clamp, money, rnd, ri, pick, chance } from './util.js';

export const S = (G) => SECTORS[G.co.sector];
export const say = (G, line = '') => G.out.push(line);
export const story = (G, line) => G.wk.story.push(line);
export const news = (G, text, kind = 'news') => G.outbox.push({ kind, text, week: G.week });
export const stageName = (G) => STAGES[G.co.stage];

export function later(G, weeks, k, d = {}) {
  G.pend.push({ at: G.week + weeks, k, d });
}
export function queueEvent(G, id, d = {}) {
  G.evq.push({ id, d });
  if (G.flags) G.flags.lastCard = G.week;
}

// Dated things the founder is waiting on. Shown as “coming up”, so there is always a next thing in sight.
export function agendaAdd(G, at, text, key = null) {
  G.agenda = (G.agenda || []).filter((a) => !key || a.key !== key);
  G.agenda.push({ at, text, key });
}
export function agendaDrop(G, key) {
  G.agenda = (G.agenda || []).filter((a) => a.key !== key);
}

// ---- founder -------------------------------------------------------------
export function energy(G, d) {
  const f = G.f;
  // an ops hire takes payroll, legal and scheduling off the founder's plate
  if (d < 0) d *= (f.costMult || 1) * (1 - Math.min(0.3, 0.15 * (G.team || []).filter((e) => e.role === 'ops' || e.role === 'coo').length));
  f.energy = clamp(f.energy + d, 0, 100);
}
export function eff(G) {
  // action effectiveness from energy
  const e = G.f.energy;
  return e >= 50 ? 1 : e >= 25 ? 0.8 : 0.55;
}
export function xp(G, skill, amt = 1) {
  const f = G.f;
  f.xp[skill] = (f.xp[skill] || 0) + amt;
  const need = 5 + f.skills[skill] * 3;
  if (f.xp[skill] >= need && f.skills[skill] < 10) {
    f.xp[skill] -= need;
    f.skills[skill]++;
    const label = { tech: 'Engineering', product: 'Product', sales: 'Sales', lead: 'Leadership', raise: 'Fundraising' }[skill];
    say(G, `  ★ SKILL UP — ${label} is now ${f.skills[skill]}/10`);
  }
}
export function rep(G, d) {
  G.f.rep = clamp(G.f.rep + d, 0, 100);
}

// ---- team ----------------------------------------------------------------
export const dept = (G, d) => G.team.filter((e) => ROLES[e.role].dept === d);
export const byRole = (G, r) => G.team.filter((e) => e.role === r);
export const headcount = (G) => G.team.length;
export function morale(G, d, pred) {
  for (const e of G.team) if (!pred || pred(e)) e.morale = clamp(e.morale + d, 0, 100);
  if (G.cof && !pred) G.cof.conviction = clamp(G.cof.conviction + d * 0.5, 0, 100);
}
export function avgMorale(G) {
  if (!G.team.length) return null;
  return G.team.reduce((a, e) => a + e.morale, 0) / G.team.length;
}
export function hasExec(G, role) {
  return G.team.some((e) => e.role === role);
}
export function empOutput(G, e) {
  let o = e.skill * (0.5 + e.morale / 100) * 2.2;
  const tenure = G.week - e.joined;
  const rampW = e.traits.includes('slowstart') ? 10 : 4;
  if (tenure < rampW) o *= 0.4 + (0.6 * tenure) / rampW;
  if (e.traits.includes('rockstar')) o *= 1.5;
  if (e.traits.includes('workhorse')) o *= 1.15;
  if (e.traits.includes('coaster')) o *= 0.45;
  if (G.co.crunch) o *= 1.25;
  return o;
}
// Department output with management-span penalty.
// Go-to-market motion (chosen at $3k MRR): what it multiplies.
export const MOTION = {
  sales: { sell: 1.3, self: 0.8, dealP: 1.5, dealSize: 1.3, market: 1, wom: 0.9, brandKeep: 0.975 },
  product: { sell: 0.85, self: 1.4, dealP: 0.6, dealSize: 1, market: 1, wom: 1.3, brandKeep: 0.975 },
  community: { sell: 0.95, self: 1.1, dealP: 1, dealSize: 1, market: 1.45, wom: 1, brandKeep: 0.986 },
};
// What the team optimises for (chosen once) and the one big push of the year (chosen at each offsite).
export const CULTURE = {
  perf: { out: 1.12, moraleW: -0.35 },
  people: { out: 0.97, moraleW: 0.45 },
  customer: { churn: 0.9, build: 0.93 },
};
export const STRAT = {
  upmarket: { dealP: 1.3, dealSize: 1.4, self: 0.8 },
  landgrab: { market: 1.3, wom: 1.15, cost: 1.08 },
  lean: { cost: 0.86, market: 0.9, out: 0.97 },
  craft: { build: 0.85, churn: 0.93, qualW: 0.7, debtW: -1.5 },
};
export const stratNow = (G) => (G.strat && G.strat.until > G.week ? G.strat.k : null);
// G.xm: what the executive team's standing orders change (src/exec.js); G.cx: the running crisis's weekly
// multipliers (src/crisis.js); G.cz: an open question's drag and what fixing past ones left (src/cases.js); G.wm: a
// benchmark against a rival (src/war.js). All are neutral when there is nothing to say.
export const mod = (G, k) => ((G.culture && CULTURE[G.culture][k]) || 1) * ((stratNow(G) && STRAT[G.strat.k][k]) || 1) * ((G.xm && G.xm[k]) || 1) * ((G.cx && G.cx[k]) || 1) * ((G.cz && G.cz[k]) || 1) * ((G.wm && G.wm[k]) || 1);
export const gtm = (G, k) => (k === 'brandKeep' ? (G.gtm && MOTION[G.gtm] ? MOTION[G.gtm][k] : 0.975) : (G.gtm && MOTION[G.gtm] ? MOTION[G.gtm][k] : 1) * mod(G, k));
export function deptOutput(G, d, role) {
  const members = dept(G, d).filter((e) => !ROLES[e.role].exec && (!role || e.role === role));
  const all = dept(G, d).filter((e) => !ROLES[e.role].exec);
  const exec = dept(G, d).find((e) => ROLES[e.role].exec);
  let cap = 6 + (G.cof ? 2 : 0) + Math.floor(G.f.skills.lead / 3);
  let mult = 1;
  if (exec) {
    cap = 12 + exec.skill * 9;
    mult = 0.9 + exec.skill * 0.035;
  }
  const span = all.length > cap ? Math.sqrt(cap / all.length) : 1;
  let sum = 0;
  for (const e of members) sum += empOutput(G, e);
  // mentors lift the department
  const mentors = all.filter((e) => e.traits.includes('mentor')).length;
  return sum * span * mult * (1 + Math.min(mentors, 3) * 0.06) * mod(G, 'out');
}
export function spanIssue(G) {
  for (const d of ['eng', 'sales', 'marketing', 'support', 'ops']) {
    const all = dept(G, d).filter((e) => !ROLES[e.role].exec);
    const exec = dept(G, d).find((e) => ROLES[e.role].exec);
    const cap = exec ? 12 + exec.skill * 9 : 6 + (G.cof ? 2 : 0) + Math.floor(G.f.skills.lead / 3);
    if (all.length > cap) return d;
  }
  return null;
}

// ---- product / market ----------------------------------------------------
export function rivalPressure(G) {
  let top = 0;
  for (const r of G.rivals) if (r.alive) top = Math.max(top, r.str);
  return top;
}
export function effFit(G) {
  const gap = Math.max(0, rivalPressure(G) - G.p.quality);
  return clamp(G.p.fit + (G.mk ? G.mk.bonus : 0) - gap * 0.2, 0, 100);
}
export const fitF = (G) => clamp(Math.pow(effFit(G) / 62, 1.6), 0.03, 1.6);
export const qualF = (G) => 0.7 + G.p.quality / 220;
export const refPrice = (G) => S(G).arpa * G.b.ref * (G.mk ? G.mk.wtp : 1);
export function priceF(G) {
  // cheap helps a little; pricing above perceived value hurts a lot
  const r = refPrice(G) / Math.max(G.b.price, 0.01);
  const e = r >= 1 ? 0.5 : effFit(G) > 60 ? 1.25 : 1.6;
  return clamp(Math.pow(r, e), 0.08, 1.5);
}
export const margin = (G) => (G.mx && G.mx.margin != null ? clamp(G.mx.margin + G.m.margin, -0.5, 0.95) : clamp(S(G).margin + G.m.margin, 0.1, 0.95));
// sector mechanics (src/mech.js) override a few formulas through G.mx; every other sector reads the neutral 1
export const mxk = (G, k) => (G.mx && G.mx[k] != null ? G.mx[k] : 1);
export const tam = (G) => S(G).tam * G.m.tam * (G.mk && G.mk.reach ? G.mk.reach : 1);
// Early adopters are a thin slice of any segment. Past them the mainstream wants references, polish and a name
// it has heard of — or you go and find the early adopters of the next segment.
export function earlyPool(G) {
  const widen = Math.log10(1 + G.co.brand / 300) + Math.max(0, (G.p.quality - 60) / 50) + 0.5 * (G.flags.betWins || 0);
  const s = S(G);
  return (((s.arpa >= 1000 ? 90e3 : 36e3) * (1 + (G.flags.expansions || 0) * 0.5)) / s.arpa) * ((G.mk && G.mk.served.length ? G.mk.reach || 0.2 : 0.2) / 0.2) * G.m.tam * (1 + widen);
}
export const adoptX = (G) => G.b.cust / earlyPool(G);
export function adoptF(G) {
  const x = adoptX(G);
  return x < 0.6 ? 1 : 1 / (1 + Math.pow((x - 0.6) / 0.5, 2));
}
export function climF(G) {
  return 1 + clamp(G.clim.v + ((G.cx && G.cx.clim) || 0), -1, 1) * 0.35;
} // 0.65 .. 1.35 (a downturn in your market drags it down)
export function climLabel(G) {
  // a downturn in your own market shows on the same dial investors read
  const v = clamp(G.clim.v + ((G.cx && G.cx.clim) || 0), -1, 1);
  return v > 0.5 ? 'BOOM' : v > 0.15 ? 'warm' : v > -0.2 ? 'normal' : v > -0.55 ? 'chilly' : 'WINTER';
}

// ---- money ---------------------------------------------------------------
export function costs(G) {
  const payroll = (G.team.reduce((a, e) => a + e.salary, 0) * 1.2) / 52;
  const founderPay = (G.f.salary + (G.cof ? G.cof.salary || 0 : 0)) / 52;
  const heads = G.team.length + 1 + (G.cof ? 1 : 0);
  const tools = heads * (G.co.office ? 400 : 110);
  const admin = [40, 200, 700, 2500, 8000, 20000, 45000, 90000][G.co.stage];
  const cogs = ((G.b.mrr * 12) / 52) * (1 - margin(G)) + ((G.mx && G.mx.cost) || 0) + ((G.cx && G.cx.bill) || 0);
  const ads = G.b.ads;
  const contract = G.flags.contractWeeks > 0 ? 6000 : 0;
  const debt = G.co.debtPay || 0;
  const k = mod(G, 'cost');
  const total = (payroll + founderPay + tools + admin + cogs + ads + contract) * k + debt;
  return { payroll: payroll * k, founderPay: founderPay * k, tools: tools * k, admin: admin * k, cogs: cogs * k, ads: ads * k, contract: contract * k, debt, total };
}
export const revenueW = (G) => (G.b.mrr * 12) / 52;
export const netBurnW = (G) => costs(G).total - revenueW(G);
export const selfFunded = (G) => G.co.stage === 0 && !G.st.raised;
export function personalBurnW(G) {
  return G.f.living + (G.f.ccDebt ? (G.f.ccDebt * 0.24) / 52 : 0) - G.f.salary / 52;
}
export function runwayWeeks(G) {
  let nb = netBurnW(G);
  if (selfFunded(G)) {
    // bootstrapping: your savings pay for both the company and your rent
    nb += Math.max(0, personalBurnW(G));
    if (nb <= 0) return Infinity;
    return (G.co.cash + Math.max(0, G.f.savings)) / nb;
  }
  if (nb <= 0) return Infinity;
  return G.co.cash / nb;
}
export function growthMo(G) {
  // monthly MRR growth %, from 4 weeks ago
  const h = G.h.mrr;
  const now = G.b.mrr;
  if (h.length < 4) return 0;
  const then = h[h.length - 4];
  if (then < 200) return now > 400 ? 60 : 0;
  return clamp((now / then - 1) * 100, -90, 200);
}
export function growthQ(G) {
  const h = G.h.mrr;
  const now = G.b.mrr;
  if (h.length < 13) return growthMo(G);
  const then = h[h.length - 13];
  if (then < 200) return now > 400 ? 60 : 0;
  return clamp((Math.pow(now / then, 1 / 3) - 1) * 100, -90, 200);
}
export function defaultAlive(G) {
  // PG's test: at current growth & costs, do we reach profitability before cash runs out?
  const nb = netBurnW(G);
  if (nb <= 0) return true;
  if (runwayWeeks(G) >= 156) return true;
  if (G.b.mrr < 2000) return false;
  const g = clamp(Math.min(growthQ(G), growthMo(G), 25) / 100 / 4.33, -0.05, 0.06);
  if (g <= 0) return false;
  let cash = G.co.cash,
    rev = revenueW(G);
  const c = costs(G);
  const fixed = c.total - c.cogs;
  const m = margin(G);
  for (let w = 0; w < 156; w++) {
    cash += rev * m - fixed;
    if (cash < 0) return false;
    if (rev * m >= fixed) return true;
    rev *= 1 + g * Math.pow(0.99, w);
  }
  return false;
}
export function valuation(G) {
  const s = S(G);
  const arr = G.b.mrr * 12;
  const g = growthQ(G) * 0.6 + growthMo(G) * 0.4;
  const hype = s.hype + G.m.hype;
  const mult = s.mult * clamp(0.5 + g / 8, 0.35, 3.6) * climF(G) * (0.7 + 0.3 * hype);
  let base = arr * mult;
  if (G.co.sector === 'consumer') base = Math.max(base, G.b.cust * 14 * clamp(0.5 + g / 10, 0.3, 3) * climF(G));
  const engs = G.team.filter((e) => e.role === 'eng').length + (G.cof ? 1 : 0);
  const built = clamp(G.p.built / G.p.need, 0, 1);
  let premium = (0.8e6 + G.f.rep * 35e3 + engs * 250e3 + built * 0.8e6 + (G.p.launched ? 0.6e6 : 0) + G.b.lois * 60e3) * climF(G) * hype;
  premium = Math.min(premium, 9e6);
  const floor = G.co.lastPost ? G.co.lastPost * clamp(0.9 - (G.week - (G.co.lastRoundWeek || 0)) * 0.004, 0.35, 0.9) : 0;
  return Math.max(base + premium * clamp(1 - arr / 3e6, 0, 1), floor * (g < -5 ? 0.6 : 1), 250e3);
}
// What a strategic buyer will actually write a cheque for: the paper valuation, capped at a multiple of revenue
// that an acquirer's board can defend (the richest multiples go to companies still growing fast).
export function acqPrice(G, k = 1) {
  const arr = G.b.mrr * 12;
  const v = valuation(G) * k;
  if (arr < 250e3) return v;
  const g = growthQ(G) * 0.6 + growthMo(G) * 0.4;
  // strategic buyers pay for growth, but not forty times revenue for a company two years old
  const cap = arr * clamp(6 + g * 0.55, 5, 17) * climF(G) + 2e6;
  return Math.min(v, Math.max(cap, (G.co.lastPost || 0) * 0.8));
}
export function ownership(G) {
  const c = G.cap;
  const inv = c.inv.reduce((a, i) => a + i.pct, 0);
  return { founder: c.founder, cof: c.cof, emp: c.emp, pool: c.pool, inv };
}
export function dilute(G, frac) {
  const c = G.cap;
  const k = 1 - frac;
  c.founder *= k;
  c.cof *= k;
  c.emp *= k;
  c.pool *= k;
  for (const i of c.inv) i.pct *= k;
  for (const e of G.team) e.equity *= k;
  if (G.cof) G.cof.equity = c.cof;
}
// Liquidation waterfall (simplified): each investor takes max(pref, as-converted);
// participating preferred takes pref AND its share.
export function waterfall(G, price) {
  const c = G.cap;
  let invPay = 0;
  const rows = [];
  for (const i of c.inv) {
    const conv = (i.pct / 100) * price;
    const pref = i.amount * (i.pref || 1);
    const pay = i.part ? pref + conv * 0.8 : Math.max(pref, conv);
    rows.push({ name: i.name, pay });
    invPay += pay;
  }
  let scale = 1;
  if (invPay > price) scale = price / invPay;
  invPay *= scale;
  const rest = Math.max(0, price - invPay);
  const common = c.founder + c.cof + c.emp;
  const founder = common > 0 ? (rest * c.founder) / common : 0;
  const cof = common > 0 ? (rest * c.cof) / common : 0;
  const emp = common > 0 ? (rest * c.emp) / common : 0;
  return { founder, cof, emp, inv: invPay, rows };
}
export function addCash(G, d) {
  G.co.cash += d;
}

// ---- customers -----------------------------------------------------------
export function addCust(G, n) {
  n = Math.round(n);
  if (n <= 0) return 0;
  const room = Math.max(0, tam(G) * 0.6 - G.b.cust);
  n = Math.min(n, Math.round(room));
  if (G.mx && G.mx.cap != null) ((G.mx.miss = (G.mx.miss || 0) + n - Math.min(n, Math.max(0, Math.floor(G.mx.cap)))), (n = Math.min(n, Math.max(0, Math.floor(G.mx.cap)))), (G.mx.cap -= n));
  // customers still on an old price are a shrinking share of a growing base
  if (G.b.gf) G.b.gf.f *= G.b.cust / (G.b.cust + n);
  G.b.cust += n;
  G.wk.newC += n;
  return n;
}
export function loseCust(G, n) {
  n = Math.min(Math.round(n), G.b.cust);
  if (n <= 0) return 0;
  G.b.cust -= n;
  G.wk.lostC += n;
  return n;
}
export function losePct(G, pct) {
  return loseCust(G, Math.ceil(G.b.cust * pct));
}
export function addLeads(G, n) {
  G.b.leads += Math.max(0, n) * G.m.leads * (G.mk && G.mk.vol ? G.mk.vol : 1);
}
// what a customer pays on average: the list price, except for those still grandfathered on an older, lower one
export function avgPrice(G) {
  const gf = G.b.gf;
  if (gf && (gf.f <= 0.02 || gf.price >= G.b.price)) delete G.b.gf;
  return G.b.gf ? G.b.price * (1 - G.b.gf.f) + G.b.gf.price * G.b.gf.f : G.b.price;
}
export const recalcMrr = (G) => (G.b.mrr = G.b.cust * avgPrice(G));

export function fitChange(G, d) {
  G.p.fit = clamp(G.p.fit + d, 0, G.p.fitCap);
}
export function qual(G, d) {
  if (d > 0) d *= clamp(1.3 - G.p.quality / 75, 0.12, 1); // the last 20% takes 80% of the effort
  G.p.quality = clamp(G.p.quality + d, 1, 100);
}
export function debt(G, d) {
  G.p.debt = clamp(G.p.debt + d, 0, 100);
}
export function brand(G, d) {
  G.co.brand = Math.max(0, G.co.brand + d);
}

export function personName(G) {
  // imported lazily by callers through data; kept here for convenience
  return null;
}
export function custWord(G, n) {
  const u = S(G).unit;
  return u;
}
const SING = { customers: 'customer', accounts: 'account', users: 'user', 'active buyers': 'active buyer', 'units/mo': 'unit/mo' };
export function unitN(G, n) {
  const u = S(G).unit;
  return Math.round(n) === 1 ? SING[u] || u : u;
}
export function fmtCust(G, n) {
  n = Math.round(n);
  return n >= 10000 ? (n / 1000).toFixed(1) + 'k' : String(n);
}
export { money, clamp, rnd, ri, pick, chance };
