// DEFAULT ALIVE — sector signature mechanics. Four sectors run a system of their own on top of the
// shared growth model: hardware ships physical units (inventory, production runs, backorders, defects),
// AI tools pay a compute bill per customer (reserved capacity, optimization, model generations),
// marketplaces need both sides (sellers vs buyers, liquidity, take rate), and fintech lives under a
// sponsor bank (compliance vs risk, findings, onboarding freezes, fraud).
//
// The engine calls five hooks: mechInit (new company), mechWeekly (once a week, after customers are
// won and lost and before cash moves), mechCmd (sector verbs), mechLine (one status line) and
// mechHelp/mechManual (verb lists). Formulas in core.js/engine.js are bent only through G.mx:
//   margin  gross-margin base that replaces the sector constant
//   cost    extra weekly direct cost (inventory carrying, returns, reserved compute)
//   conv    conversion multiplier · churn  churn multiplier
//   cap     how many customers can still be added (units in stock; 0 while onboarding is frozen)
//   miss    customers that could not be added because of cap (the mechanic decides what happens to them)
// Sectors without a mechanic have no G.mx and the engine reads neutral defaults.
import './sectors.js'; // registers the sector cards first: a few of them are wired into the systems below
import { EVENTS, fireEvent } from './events.js';
import { ri, rf, pick, chance, clamp, money, parseNum } from './util.js';
import { S, say, story, agendaAdd, agendaDrop, energy, rep, addCash, addCust, addLeads, loseCust, losePct, recalcMrr, fitChange, qual, brand, fmtCust, growthMo, dept, fitF, eff, margin, costs } from './core.js';

const MECH = { hardware: 1, ai: 1, marketplace: 1, fintech: 1 };
const is = (G, k) => G.co.sector === k && !!G.mx && !!G[{ hardware: 'hw', ai: 'ai', marketplace: 'mp', fintech: 'ft' }[k]];
const pc = (x, d = 0) => (x * 100).toFixed(d) + '%';
const prob = (G, x) => Math.floor(x) + (chance(G, x - Math.floor(x)) ? 1 : 0);
const funds = (G) => Math.max(0, G.co.cash) + (G.co.stage === 0 && !G.st.raised ? Math.max(0, G.f.savings) : 0);
const r500 = (x) => Math.round(x / 500) * 500;
const scaled = (G, n) => n * S(G).scale;
const topRival = (G) => G.rivals.filter((r) => r.alive).sort((a, b) => b.str - a.str)[0];
function rivalUp(G, n) {
  const r = topRival(G);
  if (r) r.str = clamp(r.str + n, 5, 97);
  return r;
}
function slow(G, mult, weeks) {
  G.flags.buildPenalty = Math.min(G.flags.buildPenalty == null ? 1 : G.flags.buildPenalty, mult);
  G.flags.buildPenaltyWeeks = Math.max(G.flags.buildPenaltyWeeks || 0, weeks);
}
const marginAdj = (G, d) => (G.m.margin = clamp(G.m.margin + d, -0.6, 0.5));
// a focus action owned by a mechanic: same rules as the engine's (one focus point, some energy)
function useFocus(G, what, cost) {
  if (G.focus.left < 1) {
    say(G, G.focus.max === 0 ? `(no focus this week — you're out)` : `(out of focus this week — '${what}' NOT done. 'end' starts the next one.)`);
    return false;
  }
  G.focus.left--;
  G.wk.acted++;
  energy(G, -cost);
  return true;
}

// ───────────────────────── lifecycle ─────────────────────────
export function mechInit(G) {
  const k = G.co.sector;
  if (!MECH[k]) return;
  const s = S(G);
  if (k === 'hardware') {
    G.mx = { margin: HW.svc, cap: 0, miss: 0, cost: 0, churn: 1 };
    G.hw = { orders: [], back: [], pre: [], nid: 1, runs: 0, uc: 0, defect: 0.05, s0: 0, dem: 0, ret: 0, retW: 0, cons: null, costK: 1, warnAt: 0 };
    G.hw.uc = unitCost(G, 100);
  } else if (k === 'ai') {
    G.mx = { margin: 1 - AI.other - AI.cpc0, cost: 0, conv: 1, churn: 1 };
    G.ai = { cpc: Math.round(s.arpa * AI.cpc0 * 100) / 100, res: 0, resTo: 0, gen: 1, genAt: ri(G, 18, 26), opt: 0, lag: 0, own: null, pre: 0, preTo: 0, warnAt: 0, idleAt: 0 };
    agendaAdd(G, G.ai.genAt, 'next model generation', 'aigen');
  } else if (k === 'marketplace') {
    G.mx = { margin: MP.margin, conv: 1, churn: 1 };
    G.mp = { sup: 3, take: MP.take, warnAt: 0, inW: 0, outW: 0 };
  } else if (k === 'fintech') {
    G.mx = { margin: FT.margin, conv: 1, cap: null, miss: 0 };
    G.ft = { comp: 25, risk: 8, find: 0, gapW: 0, okW: 0, freeze: false, pause: 0, notice: 0, backup: false, lic: null, licensed: false, warnAt: 0, fraud: 0, turned: 0 };
  }
}
const ready = (G) => (!G.mx && MECH[G.co.sector] ? (mechInit(G), true) : !!G.mx && !!MECH[G.co.sector]);

export function mechWeekly(G) {
  if (!ready(G)) return;
  ({ hardware: hwWeekly, ai: aiWeekly, marketplace: mpWeekly, fintech: ftWeekly })[G.co.sector](G);
  recalcMrr(G);
}

export function mechCmd(G, cmd, args) {
  if (!ready(G)) return false;
  const a0 = (args[0] || '').toLowerCase();
  switch (G.co.sector) {
    case 'hardware':
      if (cmd === 'produce' || cmd === 'production' || cmd === 'stock' || cmd === 'inventory') return hwProduce(G, cmd === 'produce' || cmd === 'production' ? args : []), true;
      if (cmd === 'preorder' || cmd === 'preorders') return hwPreorder(G), true;
      return false;
    case 'ai':
      if (cmd !== 'compute') return false;
      if (a0 === 'reserve') return aiReserve(G, args[1]), true;
      if (a0 === 'optimize' || a0 === 'optimise') return aiOptimize(G), true;
      if (a0) say(G, `Usage: compute · compute reserve <monthly $> · compute optimize`);
      else aiView(G);
      return true;
    case 'marketplace':
      if (cmd === 'supply' || cmd === 'sellers') return mpSupply(G, args), true;
      if (cmd === 'take') return mpTake(G, args);
      return false;
    case 'fintech':
      if (cmd === 'comply' || cmd === 'compliance') return ftComply(G, args), true;
      if (cmd === 'risk') return ftView(G), true;
      return false;
  }
  return false;
}

export function mechLine(G) {
  if (!ready(G)) return null;
  return ({ hardware: hwLine, ai: aiLine, marketplace: mpLine, fintech: ftLine })[G.co.sector](G);
}

// shown once, on day one: what is different about this sector and which verb to try first
export function mechIntro(G) {
  if (!ready(G)) return [];
  const t = {
    hardware: `🏭 HARDWARE IS DIFFERENT: every customer needs a physical unit. 'produce <units>' orders a production run — cash up front, ~7 weeks to arrive, cheaper per unit the bigger the run. 'preorder' sells deposits before launch to pay for it. Launch with an empty warehouse and orders become backorders that cancel.`,
    ai: `🖥 AI TOOLS ARE DIFFERENT: every customer burns compute, so your gross margin is whatever the model bill leaves. 'compute' shows the bill; 'compute reserve <$/mo>' commits to capacity for a discount; 'compute optimize' cuts cost per customer. A new model generation lands every ~5 months, and you will have to choose.`,
    marketplace: `⚖ MARKETPLACES ARE DIFFERENT: you need sellers as well as buyers. Liquidity — how often a buyer finds a seller — drives conversion and churn. 'supply' recruits sellers (start before launch: buyers who find an empty shelf don't come back); 'take <percent>' sets your cut of every sale.`,
    fintech: `🏦 FINTECH IS DIFFERENT: you run on a sponsor bank's license. Every customer you add raises your risk; 'comply' keeps your compliance program ahead of it ('risk' shows both). Fall behind and you get findings, then an onboarding freeze, then the bank gives notice.`,
  }[G.co.sector];
  return t ? [t] : [];
}

export function mechHelp(G) {
  if (!ready(G)) return [];
  const L = [];
  if (G.co.sector === 'hardware') {
    L.push(['produce <units> [rush]', `order a production run (free decision; half up front, ${HW.min}+ units, ~7w)`]);
    L.push(['stock', 'inventory, runs on order, backorders, unit costs (free)']);
    if (!G.p.launched) L.push(['preorder', 'sell preorders: deposits now, a unit owed at launch (1 focus)']);
  } else if (G.co.sector === 'ai') {
    L.push(['compute', 'the compute bill: cost per customer, margin, reserved capacity (free)']);
    L.push(['compute reserve <$/mo>', `commit to capacity for 26 weeks at ${pc(AI.disc)} off — paid whether used or not (free)`]);
    if (G.p.launched) L.push(['compute optimize', 'engineering pass that cuts compute per customer (1 focus; slows the roadmap)']);
  } else if (G.co.sector === 'marketplace') {
    L.push(['supply [$]', 'recruit sellers: 1 focus, or spend cash with a number (free)']);
    L.push(['take <percent>', `set your take rate (now ${G.mp.take}%): more revenue per sale, more leakage and seller churn`]);
  } else if (G.co.sector === 'fintech') {
    L.push(['comply [$]', 'raise compliance: 1 focus, or spend cash on counsel and auditors (free)']);
    L.push(['risk', 'compliance vs risk, fraud, findings, the sponsor bank (free)']);
  }
  return L;
}

export function mechManual() {
  return [
    'SECTOR SYSTEMS — four sectors play differently, not just with different numbers:',
    '  HARDWARE: every new customer takes a unit from stock. `produce <units> [rush]` orders a run (half up front, the rest when it lands; buyers pay a one-month device fee; bigger runs cost less per unit; ~7 weeks, rush ≈ half at +30% and more defects). No stock → backorders, which cancel after 4 weeks and hurt your name. Before launch `preorder` sells deposits. Defects (low quality, rushing, first runs) come back as returns. `stock` shows it all.',
    '  AI TOOLS: each customer costs compute every month, and usage creeps up. `compute` · `compute reserve <$/mo>` (26-week commitment, 40% cheaper, paid even if idle) · `compute optimize` (an engineering pass; each finds less). Every 18–26 weeks a new model generation: adopt (better, pricier), stay (cheaper, rivals pull ahead), or train your own.',
    '  MARKETPLACE: sellers and buyers are tracked separately. Liquidity (a buyer finding a seller) multiplies conversion and churn. `supply` recruits sellers (1 focus, or `supply <$>`); `take <percent>` sets your cut (5–40%): more revenue per sale, but sellers leave and deals leak off-platform as it rises.',
    '  FINTECH: risk rises with customers and growth; compliance decays unless you work it (`comply`, `comply <$>`, ops hires). Behind by 8+ for 4 weeks → a finding; 8 weeks → onboarding freeze (no new accounts); 14 weeks → the sponsor bank gives notice. Fraud losses fall as compliance rises. `risk` shows the ladder.',
  ];
}

// For tools/check.js: give a fabricated company (customers set by hand) a consistent sector state.
export function mechFake(G) {
  if (!ready(G)) return;
  const c = G.b.cust;
  if (G.hw) {
    G.mx.cap = Math.round(c * 0.3) + 120;
    G.hw.s0 = G.mx.cap;
    G.hw.dem = Math.max(1, c * 0.02);
    G.hw.orders.push({ id: G.hw.nid++, n: 300, at: G.week + 5, uc: unitCost(G, 300), defect: 0.05, rush: false });
  }
  if (G.mp) (G.mp.sup = Math.max(3, c / MP.per)), c >= 1000 && setTake(G, 20, false); // big fabricated marketplaces run a higher cut
  if (G.ft) Object.assign(G.ft, { comp: 30, risk: 36, notice: G.p.launched ? G.week + 8 : 0 });
}

// ───────────────────────── HARDWARE: inventory and production runs ─────────────────────────
const HW = { fee: 1, svc: 0.58, dep: 0.5, min: 50, patience: 4, prePatience: 20, deposit: 3, carry: 0.0025, retCost: 0.35 };
const FACTORIES = ['Shenwa Precision', 'Baltic Assembly Works', 'Tri-County Manufacturing', 'Kestrel Electronics'];
const DFM = (G) => G.p.shipped.includes('Design for manufacturing');
export function unitCost(G, n) {
  const h = G.hw || { costK: 1 };
  return Math.round(S(G).arpa * (0.65 + 1.25 * Math.sqrt(100 / (n + 100))) * h.costK * (DFM(G) ? 0.9 : 1));
}
const leadTime = (n, rush) => { const w = 5 + Math.round(Math.log10(Math.max(10, n))); return rush ? Math.ceil(w * 0.55) : w; };
function defectRate(G, rush) {
  return clamp(0.02 + Math.max(0, 70 - G.p.quality) / 700 + (G.hw.runs === 0 ? 0.02 : 0) + (rush ? 0.04 : 0) - (DFM(G) ? 0.015 : 0), 0.01, 0.25);
}
const onOrder = (G) => G.hw.orders.reduce((a, o) => a + o.n, 0);
const backN = (G) => G.hw.back.reduce((a, b) => a + b.n, 0);
const preN = (G) => G.hw.pre.reduce((a, b) => a + b.n, 0);
const nextRun = (G) => G.hw.orders.slice().sort((a, b) => a.at - b.at)[0];
function addOrder(G, n, uc, defect, lead, rush = false, due = 0) {
  const h = G.hw;
  const o = { id: h.nid++, n: Math.round(n), at: G.week + lead, uc, defect, rush, due };
  h.orders.push(o);
  h.runs++;
  h.uc = uc;
  agendaAdd(G, o.at, `${fmtCust(G, o.n)} units land`, 'hw' + o.id);
  return o;
}
function stockIn(G, n, defect) {
  const mx = G.mx;
  const have = Math.max(0, mx.cap);
  G.hw.defect = have + n > 0 ? (have * G.hw.defect + n * defect) / (have + n) : defect;
  mx.cap = have + Math.round(n);
}

function hwProduce(G, args) {
  const h = G.hw;
  const rush = args.some((a) => /^rush$/i.test(a));
  const n = Math.round(parseNum(args.find((a) => !/^rush$/i.test(a))));
  if (!args.length || isNaN(n)) {
    const nr = nextRun(G);
    say(G, `🏭 STOCK ${fmtCust(G, G.mx.cap)} units · on order ${fmtCust(G, onOrder(G))}${nr ? ` (next lands week ${nr.at})` : ''} · backorders ${fmtCust(G, backN(G))}${preN(G) ? ` · preorders owed ${fmtCust(G, preN(G))}` : ''} · selling ~${(h.dem || 0).toFixed(1)} units/wk · defects ${pc(h.defect, 1)} · returns last week ${h.retW}`);
    const q = [100, 500, 2000, 10000, 50000].filter((x) => x >= HW.min && (x <= Math.max(500, h.dem * 60) || x === 100));
    say(G, `   Quotes: ${q.map((x) => `${fmtCust(G, x)} → ${money(unitCost(G, x))}/unit, ${money(unitCost(G, x) * x)}, ${leadTime(x)}w`).join(' · ')} · rush: ~half the wait, +30%, more defects`);
    return say(G, `   'produce <units>' or 'produce <units> rush' · half is paid up front, the rest on arrival · each buyer pays a ${money(G.b.price * HW.fee)} device fee, then the unit earns ~${money(G.b.price * Math.max(0.05, margin(G)))}/mo once a customer has it`);
  }
  if (n < HW.min) return say(G, `The factory's minimum run is ${HW.min} units.`);
  const uc = unitCost(G, n);
  const cost = Math.round(uc * n * (rush ? 1.3 : 1));
  const dep = Math.round(cost * HW.dep);
  if (funds(G) < dep) return say(G, `A run of ${fmtCust(G, n)} units costs ${money(cost)} (${money(uc)}/unit${rush ? ' + rush' : ''}); the factory wants ${money(dep)} up front. You have ${money(funds(G))}. Order fewer, raise, or ${G.p.launched ? 'wait for revenue' : "'preorder' to collect deposits"}.`);
  addCash(G, -dep);
  const lead = leadTime(n, rush);
  const o = addOrder(G, n, uc, defectRate(G, rush), lead, rush, cost - dep);
  say(G, `🏭 ${pick(G, FACTORIES)} confirms ${fmtCust(G, n)} units at ${money(uc)} each (${money(cost)}${rush ? ' with the rush premium' : ''}): ${money(dep)} now, ${money(cost - dep)} when they land in ${lead}w (week ${o.at}). Expected defects ~${pc(o.defect, 0)}.`);
}

function hwPreorder(G) {
  const h = G.hw;
  if (G.p.launched) return say(G, `Preorders are a pre-launch tool. Now that you're live, orders just come in — as long as there are units to ship ('stock').`);
  if (!useFocus(G, 'preorder', 6)) return;
  const sk = G.f.skills.sales;
  const n = Math.max(0, Math.round((2 + sk * 0.5 + Math.min(G.b.lois, 10) * 0.3) * S(G).scale * Math.sqrt(fitF(G)) * eff(G) * rf(G, 0.6, 1.4) + G.b.leads * 0.15));
  if (!n) return say(G, `🧾 You pitch the preorder page all day. Nobody puts money down yet — a better demo (or more of a waitlist) helps.`);
  G.b.leads = Math.max(0, G.b.leads - n * 0.5);
  const dep = Math.round(G.b.price * HW.deposit);
  h.pre.push({ n, at: G.week, dep });
  addCash(G, n * dep);
  say(G, `🧾 Preorder campaign: ${n} people put down ${money(dep)} each (+${money(n * dep)}). They are owed a unit at launch — ${preN(G)} preorders so far. Keep them waiting past ~${HW.prePatience} weeks and they want their money back.`);
}

function hwWeekly(G) {
  const h = G.hw;
  const mx = G.mx;
  const W = G.wk;
  mx.cap = Math.max(0, Math.round(mx.cap));
  // units that left the warehouse this week: the funnel, deals, launch day
  const used = Math.max(0, h.s0 - mx.cap);
  // production runs landing
  for (const o of h.orders.filter((x) => x.at <= G.week)) {
    // the balance is due on arrival; what you can't pay for stays at the factory (keeping ~2 weeks of costs in the bank)
    const can = Math.max(0, funds(G) - Math.max(0, costs(G).total) * 2);
    const n = o.due > can ? Math.floor((o.n * can) / o.due) : o.n;
    const paid = o.due > can ? Math.round((o.due * n) / o.n) : o.due;
    if (n > 0) {
      stockIn(G, n, o.defect);
      if (paid) addCash(G, -paid);
      story(G, `📦 ${fmtCust(G, n)} units arrived from the factory${o.defect >= 0.07 ? ` — QA says ~${pc(o.defect)} fail inspection` : ` (${pc(o.defect, 0)} defects)`}${paid ? `; ${money(paid)} of the balance is paid` : ''}. Stock: ${fmtCust(G, mx.cap)}.`);
      if (o.defect >= 0.07 && !G.evq.some((q) => q.id === 'hwDock')) fireEvent(G, 'hwDock', { n, d: o.defect, uc: o.uc });
    }
    if (n < o.n) {
      o.n -= n, (o.due -= paid), (o.at = G.week + 1), (o.held = (o.held || 0) + 1);
      story(G, `⚠ The factory is holding ${fmtCust(G, o.n)} units until the ${money(o.due)} balance is paid — you can't cover it and keep the lights on. Each week costs a storage fee${o.held >= 6 ? '; they will sell the batch elsewhere soon' : ''}.`);
      o.due += Math.round(o.due * 0.01);
      if (o.held >= 8) story(G, `⚠ The factory sold your held batch of ${fmtCust(G, o.n)} units to someone else. The deposit is gone.`), (o.n = 0), agendaDrop(G, 'hw' + o.id);
    } else agendaDrop(G, 'hw' + o.id);
  }
  h.orders = h.orders.filter((x) => x.at > G.week && x.n > 0);
  // demand that found an empty shelf waits as backorders
  const miss = Math.round(mx.miss || 0);
  mx.miss = 0;
  if (miss > 0 && G.p.launched) h.back.push({ n: miss, since: G.week, dep: 0 });
  // preorders: owed at launch, refunded if the wait gets absurd
  if (G.p.launched && h.pre.length) {
    for (const p of h.pre) h.back.unshift({ n: p.n, since: G.week, dep: p.dep, pre: true });
    h.pre = [];
  } else if (!G.p.launched) {
    const old = h.pre.filter((p) => G.week - p.at >= HW.prePatience);
    for (const p of old) {
      addCash(G, -p.n * p.dep);
      rep(G, -1);
      story(G, `🧾 ${p.n} preorder customers gave up waiting and asked for their deposits back (−${money(p.n * p.dep)}).`);
    }
    h.pre = h.pre.filter((p) => G.week - p.at < HW.prePatience);
  }
  // fill backorders, oldest first
  let filled = 0, paidFee = used;
  for (const b of h.back) {
    const k = Math.min(b.n, Math.floor(mx.cap));
    if (k <= 0) break;
    addCust(G, k);
    b.n -= k;
    filled += k;
    if (!b.pre) paidFee += k;
  }
  if (filled) story(G, `📦 Shipped ${fmtCust(G, filled)} backordered units — those customers finally have theirs.`);
  // and cancel the ones that waited too long
  let cancelled = 0, refund = 0, soon = 0;
  for (const b of h.back) {
    if (b.n <= 0) continue;
    const wait = G.week - b.since;
    if (wait >= HW.patience + (b.pre ? 2 : 0)) (cancelled += b.n), (refund += b.n * b.dep), (b.n = 0);
    else if (wait === HW.patience - 1 + (b.pre ? 2 : 0)) soon += b.n;
  }
  h.back = h.back.filter((b) => b.n > 0);
  if (cancelled) {
    addCash(G, -refund);
    rep(G, -Math.min(3, 0.5 + cancelled / scaled(G, 40)));
    brand(G, -Math.min(25, 2 + cancelled / scaled(G, 6)));
    story(G, `⚠ ${fmtCust(G, cancelled)} backorders CANCELLED after waiting ${HW.patience}+ weeks for a unit${refund ? ` (deposits refunded: ${money(refund)})` : ''}. They tell people why. ('produce <units>' — keep stock ahead of demand)`);
  }
  if (soon) story(G, `⏳ ${fmtCust(G, soon)} backorders cancel next week unless units arrive. ${nextRun(G) ? `Next run lands week ${nextRun(G).at}.` : "Nothing is on order ('produce <units> rush')."}`);
  // every new customer pays a one-off device fee (a month's price) when their unit ships
  if (paidFee > 0) addCash(G, paidFee * G.b.price * HW.fee);
  // returns: defective units come back and need a replacement
  const shipped = used + filled;
  let ret = shipped > 0 ? prob(G, shipped * h.defect) : 0;
  let lostR = 0;
  if (ret > 0) {
    const repl = Math.min(ret, Math.floor(mx.cap));
    mx.cap -= repl;
    lostR = ret - repl;
    if (lostR > 0) loseCust(G, lostR);
    if (ret >= Math.max(3, shipped * 0.08) && chance(G, 0.5)) story(G, `↩ ${ret} units came back defective this week${lostR ? `; with no spares on the shelf, ${lostR} of those customers took a refund instead` : ''}. Defect rate ${pc(h.defect, 1)} ('build polish' raises quality, rushing lowers it).`);
  }
  h.retW = ret;
  h.ret += ret;
  // consignment stock at a retailer sells through, then comes back
  const c = h.cons;
  if (c) {
    const k = Math.min(c.n, prob(G, (c.n0 / 10) * rf(G, 0.5, 1.4)));
    if (k > 0) (mx.cap += k), addCust(G, k), (c.n -= k);
    if (G.week >= c.until || c.n <= 0) {
      const back = Math.floor(c.n * 0.85);
      mx.cap += back;
      story(G, `🏬 ${c.who}'s consignment ends: ${fmtCust(G, c.n0 - c.n)} of ${fmtCust(G, c.n0)} units sold through${c.n ? `, ${fmtCust(G, back)} come back to your warehouse (${c.n - back} too shopworn to ship)` : ''}.`);
      h.cons = null;
    }
  }
  // the warehouse is not free, and neither are returns
  mx.cost = mx.cap * h.uc * HW.carry + ret * h.uc * HW.retCost;
  mx.churn = 1 + h.defect * 2.5;
  // demand, cover, and warnings before it bites
  h.dem = h.dem * 0.7 + (shipped + miss) * 0.3;
  const nr = nextRun(G);
  const cover = h.dem > 0.3 ? mx.cap / h.dem : Infinity;
  const gap = nr ? nr.at - G.week : Infinity;
  if (G.p.launched && h.dem > 0.3 && cover < Math.min(gap, 6) && (h.warnAt || 0) <= G.week) {
    h.warnAt = G.week + 4;
    story(G, `⚠ Stock covers ~${Math.max(0, Math.floor(cover))} week${Math.floor(cover) === 1 ? '' : 's'} of orders and ${nr ? `the next run lands in ${gap}w` : 'nothing is on order'}. Out of stock means backorders, then cancellations. ('produce <units>', runs take ~${leadTime(Math.max(100, h.dem * 10))}w)`);
  }
  if (!G.p.launched && G.p.built >= G.p.need * 0.55 && mx.cap + onOrder(G) < HW.min && (h.warnAt || 0) <= G.week) {
    h.warnAt = G.week + 5;
    story(G, `🏭 The MVP is ${Math.round((G.p.built / G.p.need) * 100)}% built and there is nothing in the warehouse or on order. A first run takes ~7 weeks: launch without units and every sale is a backorder. ('produce <units>', 'preorder' to fund it)`);
  }
  h.s0 = mx.cap;
}

function hwLine(G) {
  const h = G.hw;
  const mx = G.mx;
  const nr = nextRun(G);
  const per = G.b.price * Math.max(0.05, margin(G));
  const cover = h.dem > 0.3 ? mx.cap / h.dem : Infinity;
  const out = G.p.launched && h.dem > 0.3 && cover < (nr ? nr.at - G.week : 99) && cover < 6;
  const parts = [`🏭 stock ${fmtCust(G, mx.cap)}${out ? ` ⚠ ~${Math.floor(cover)}w left` : ''}`];
  parts.push(onOrder(G) ? `on order ${fmtCust(G, onOrder(G))} (lands w${nr.at}${h.orders.length > 1 ? ` +${h.orders.length - 1} run${h.orders.length > 2 ? 's' : ''}` : ''})` : 'nothing on order');
  if (backN(G)) parts.push(`backorders ${fmtCust(G, backN(G))}⚠`);
  if (preN(G)) parts.push(`preorders owed ${fmtCust(G, preN(G))}`);
  parts.push(`unit ${money(h.uc)} · margin ${money(per)}/unit/mo (pays back in ${(h.uc / per).toFixed(1)} mo)`);
  if (h.runs || mx.cap) parts.push(`defects ${pc(h.defect, 0)}${h.defect >= 0.07 ? '⚠' : ''}`);
  if (h.cons) parts.push(`${fmtCust(G, h.cons.n)} on consignment`);
  if (!G.p.launched && !mx.cap && !onOrder(G)) parts.push("'produce <units>' before launch");
  return parts.join(' · ');
}

// The first production run (sectors.js) now actually puts units on order.
function wrapChoice(id, i, after) {
  const e = EVENTS[id];
  if (!e || !e.choices[i] || e.choices[i].wrapped) return;
  const r0 = e.choices[i].r;
  e.choices[i].r = (G, d) => {
    const t = r0(G, d);
    const x = MECH[G.co.sector] && G.mx ? after(G, d) : '';
    return x ? `${t} ${x}` : t;
  };
  e.choices[i].wrapped = true;
}
// what a budget buys at the factory's price for that run size (the card's runs may be under the usual minimum)
const unitsFor = (G, budget, k = 1) => { let n = 100; for (let i = 0; i < 6; i++) n = Math.max(10, Math.floor(budget / (unitCost(G, n) * k))); return n; };
wrapChoice('hwRun', 0, (G, d) => { if (!G.hw) return ''; const n = unitsFor(G, d.big); const o = addOrder(G, n, Math.round(d.big / n), defectRate(G, false) + 0.01, leadTime(n)); return `(${fmtCust(G, n)} units land in week ${o.at}.)`; });
wrapChoice('hwRun', 1, (G, d) => { if (!G.hw) return ''; const n = unitsFor(G, d.small, 1.25); const o = addOrder(G, n, Math.round(d.small / n), Math.max(0.01, defectRate(G, false) - 0.025), Math.max(3, leadTime(n) - 2)); return `(${fmtCust(G, n)} pilot units land in week ${o.at}.)`; });
wrapChoice('hwRun', 2, (G) => { if (!G.hw) return ''; stockIn(G, 15, 0.09); G.hw.s0 = G.mx.cap; return `(15 hand-built units on the shelf.)`; });
// a recall needs replacement units, and they come out of the warehouse
wrapChoice('hwRecall', 0, (G, d) => { if (!G.hw) return ''; const k = Math.min(Math.floor(G.mx.cap), d.n); G.mx.cap -= k; G.hw.s0 = G.mx.cap; return k ? `(${fmtCust(G, k)} replacement units come out of stock.)` : ''; });

const hw = (G) => is(G, 'hardware');
const hwOrder = (G) => G.hw.orders.filter((o) => o.at - G.week >= 2).sort((a, b) => b.n - a.n)[0];
EVENTS.hwDock = {
  id: 'hwDock', w: 0, cd: 20,
  when: (G) => hw(G) && G.mx.cap >= 20,
  setup: (G) => ({ n: G.mx.cap, d: Math.max(0.07, G.hw.defect), uc: G.hw.uc }),
  title: 'The Batch at the Dock',
  text: (G, d) => `The new run is in the warehouse and QA is pulling units off the pallet: about ${pc(d.d)} fail inspection — ${pick(G, ['a connector that works loose', 'a battery that will not hold charge', 'a sensor that drifts after an hour', 'a seal that lets in water'])}. ${fmtCust(G, G.mx.cap)} units are on the shelf. Every bad one that ships comes back as a return, and some of those customers will not wait for a replacement.`,
  choices: [
    { l: (G, d) => `Rework every unit on the shelf before it ships (${money(r500(G.mx.cap * d.uc * 0.12))}, two weeks).`, r: (G, d) => { const n = Math.floor(G.mx.cap); addCash(G, -r500(n * d.uc * 0.12)); G.mx.cap = 0; G.hw.s0 = 0; G.hw.orders.push({ id: G.hw.nid++, n, at: G.week + 2, uc: G.hw.uc, defect: 0.02, rush: false }); agendaAdd(G, G.week + 2, `${fmtCust(G, n)} reworked units back`, 'hw' + (G.hw.nid - 1)); return `Every unit is opened, fixed and re-tested. Nothing ships for two weeks — new orders wait as backorders — and what comes back is close to perfect (defects ~2%).`; } },
    { l: 'Ship them and handle the returns as they come.', r: (G) => { if (chance(G, 0.35)) { brand(G, -10); return `It works out until a reviewer gets a bad one and films it. The returns arrive on schedule; so does the comment section.`; } return `You ship. The returns desk gets busy, and the defect rate in your status line stays where it is.`; } },
    { l: (G) => `Scrap the worst third (${fmtCust(G, Math.floor(G.mx.cap / 3))} units written off).`, r: (G) => { const k = Math.floor(G.mx.cap / 3); G.mx.cap -= k; G.hw.s0 = G.mx.cap; G.hw.defect *= 0.45; return `${fmtCust(G, k)} units go in a skip behind the warehouse — about ${money(k * G.hw.uc)} of inventory. What is left is mostly good (defects ~${pc(G.hw.defect)}).`; } },
  ],
};
EVENTS.hwSlip = {
  id: 'hwSlip', w: 2, cd: 50,
  when: (G) => hw(G) && !!hwOrder(G),
  setup: (G) => { const o = hwOrder(G); return { id: o.id, n: o.n, at: o.at, extra: ri(G, 2, 4), fee: r500(o.n * o.uc * 0.12), co: pick(G, FACTORIES) }; },
  title: 'The Slip',
  text: (G, d) => `${d.co} emails at 2 AM: a line went down and your run of ${fmtCust(G, d.n)} units, due week ${d.at}, slips ${d.extra} weeks. ${G.p.launched ? `You have ${fmtCust(G, G.mx.cap)} on the shelf and sell about ${G.hw.dem.toFixed(1)} a week.` : 'Your launch plan assumed those units.'} They can make the date if you pay for weekend shifts and air freight.`,
  choices: [
    { l: (G, d) => `Accept the slip (lands week ${d.at + d.extra}).`, r: (G, d) => { const o = G.hw.orders.find((x) => x.id === d.id); if (o) (o.at += d.extra), agendaAdd(G, o.at, `${fmtCust(G, o.n)} units land`, 'hw' + o.id); return `You move the date in the plan and warn ${G.p.launched ? 'support about the backorders coming' : 'yourself not to launch early'}.`; } },
    { l: (G, d) => `Pay for overtime and air freight (${money(d.fee)}).`, r: (G, d) => { addCash(G, -d.fee); return `Weekend shifts, a pallet on a passenger flight. The run lands on the original date and the invoice lands a week later.`; } },
    { l: 'Take half on time, unchecked; the rest when it is ready.', r: (G, d) => { const o = G.hw.orders.find((x) => x.id === d.id); if (!o) return 'The order is already gone.'; const half = Math.floor(o.n / 2); const due2 = Math.round(((o.due || 0) * half) / o.n); o.due = (o.due || 0) - due2; o.n -= half; o.at += d.extra + 1; agendaAdd(G, o.at, `${fmtCust(G, o.n)} units land`, 'hw' + o.id); const h2 = { id: G.hw.nid++, n: half, at: d.at, uc: o.uc, defect: o.defect + 0.03, rush: true, due: due2 }; G.hw.orders.push(h2); agendaAdd(G, h2.at, `${fmtCust(G, half)} units land`, 'hw' + h2.id); return `Half the run ships on the original date with a lighter QA pass (more defects in that half); the rest follows a week after the slip.`; } },
  ],
};
EVENTS.hwShort = {
  id: 'hwShort', w: 2, cd: 60,
  when: (G) => hw(G) && !!hwOrder(G),
  setup: (G) => { const o = hwOrder(G); return { id: o.id, n: o.n, part: pick(G, ['power-management chip', 'display panel', 'radio module', 'motor driver']), prem: r500(o.n * o.uc * 0.2) }; },
  title: 'On Allocation',
  text: (G, d) => `The ${d.part} on your board just went “on allocation”: the distributor ships whatever is left to its biggest customers first, and you are not one of them. The factory cannot finish your run of ${fmtCust(G, d.n)} units without it.`,
  choices: [
    { l: (G, d) => `Pay a broker's premium for the parts (${money(d.prem)}).`, r: (G, d) => { addCash(G, -d.prem); return `Reels of chips arrive from a warehouse in a free-trade zone. The run stays on schedule; this batch cost you ${money(d.prem)} more than planned.`; } },
    { l: 'Redesign around a part you can actually buy.', r: (G, d) => { const o = G.hw.orders.find((x) => x.id === d.id); if (o) (o.at += 2), (o.defect += 0.01), agendaAdd(G, o.at, `${fmtCust(G, o.n)} units land`, 'hw' + o.id); G.hw.costK *= 0.96; slow(G, 0.5, 3); return `Three weeks of ${G.team.length ? 'the team' : 'you'} on a board respin instead of the roadmap (half speed). The run lands two weeks late — and the new part is cheaper for every run after it (unit cost −4%).`; } },
    { l: 'Wait for allocation to clear.', r: (G, d) => { const o = G.hw.orders.find((x) => x.id === d.id); const w = ri(G, 4, 6); if (o) (o.at += w), agendaAdd(G, o.at, `${fmtCust(G, o.n)} units land`, 'hw' + o.id); return `It costs nothing but time: the run now lands ${w} weeks later than planned.`; } },
  ],
};
EVENTS.hwConsign = {
  id: 'hwConsign', w: 2, cd: 80,
  when: (G) => hw(G) && G.p.launched && G.b.cust >= 20,
  setup: (G) => ({ who: pick(G, ['Brightline Stores', 'Gadget Garage', 'Northway Electronics', 'Hearth & Home Retail']), n: Math.max(500, Math.round((G.b.cust * 0.12) / 100) * 100) }),
  title: 'The Retailer',
  text: (G, d) => `${d.who} wants ${fmtCust(G, d.n)} units on its shelves for the season — on consignment: you ship now, they pay only as units sell, and whatever doesn't sell comes back in three months, some of it shopworn. You have ${fmtCust(G, G.mx.cap)} in stock${onOrder(G) ? ` and ${fmtCust(G, onOrder(G))} on order` : ''}. Shelf space like this is how hardware companies get big — and how they run out of units for their own customers.`,
  choices: [
    { if: (G, d) => G.mx.cap >= d.n, l: (G, d) => `Ship all ${fmtCust(G, d.n)} units.`, r: (G, d) => { G.mx.cap -= d.n; G.hw.s0 = G.mx.cap; G.hw.cons = { who: d.who, n: d.n, n0: d.n, until: G.week + 12 }; brand(G, 18); addLeads(G, scaled(G, 10)); return `Your box is on an end cap in ${d.who}. Strangers pick it up. Your own warehouse is ${fmtCust(G, d.n)} units lighter.`; } },
    { if: (G) => G.mx.cap >= 100, l: (G) => `Offer what you can spare (${fmtCust(G, Math.floor(G.mx.cap * 0.4))} units).`, r: (G, d) => { const k = Math.floor(G.mx.cap * 0.4); G.mx.cap -= k; G.hw.s0 = G.mx.cap; G.hw.cons = { who: d.who, n: k, n0: k, until: G.week + 12 }; brand(G, 7); return `They take ${fmtCust(G, k)} and give you a bottom shelf in a third of their stores. A start.`; } },
    { l: 'Decline. Your units go to your own customers first.', r: (G, d) => { const r = rivalUp(G, 4); return `You keep every unit for direct customers. ${r ? r.name : 'A competitor'} takes the shelf space at ${d.who}.`; } },
  ],
};

// ───────────────────────── AI TOOLS: the compute bill ─────────────────────────
const AI = { cpc0: 0.36, other: 0.06, disc: 0.4, term: 26 };
const PROVS = ['Northwind Labs', 'Cortex Cloud', 'Lumen Compute', 'Halcyon AI'];
const aiUse = (G) => G.b.cust * G.ai.cpc; // monthly $ at on-demand prices
const aiCap = (G) => G.ai.res / (1 - AI.disc) + (G.ai.preTo > G.week ? G.ai.pre : 0);
const aiBill = (G) => G.ai.res + Math.max(0, aiUse(G) - aiCap(G));
const aiGM = (G) => (G.b.mrr > 0 ? 1 - AI.other - aiBill(G) / G.b.mrr : 1 - AI.other - G.ai.cpc / Math.max(1, G.b.price));
function aiWeekly(G) {
  const a = G.ai;
  const mx = G.mx;
  if (G.p.launched) a.cpc *= 1 + 0.0035 + clamp(G.p.quality - 50, -30, 40) / 25000; // usage creeps up as people rely on it
  if (a.own && a.own.at <= G.week) {
    agendaDrop(G, 'aiown');
    if (chance(G, a.own.p)) {
      a.cpc *= 0.5;
      a.lag = 0;
      qual(G, 3);
      story(G, `🧠 Your own model is ready, and it works: as good as the frontier on your customers' tasks at about half the compute per customer (${money(a.cpc)}/mo). Nobody can reprice this part of you again.`);
    } else story(G, `🧠 The model you trained comes back worse than the one you were renting. The money is spent; you stay on the old generation.`);
    a.own = null;
  }
  if (G.week >= a.genAt && !G.evq.some((q) => q.id === 'aiGen')) {
    fireEvent(G, 'aiGen');
    a.genAt = G.week + ri(G, 18, 26);
    agendaAdd(G, a.genAt, 'next model generation', 'aigen');
  }
  if (a.res > 0 && a.resTo && a.resTo <= G.week) {
    a.resTo = 0;
    story(G, `🖥 Your reserved-compute term is up. It rolls over month to month at ${money(a.res)}/mo; you can now lower it ('compute reserve <$/mo>').`);
  }
  const variable = Math.max(0, aiUse(G) - aiCap(G));
  mx.margin = clamp(G.b.mrr > 0 ? 1 - AI.other - variable / G.b.mrr : 1 - AI.other - a.cpc / Math.max(1, G.b.price), -0.5, 0.94);
  mx.cost = (a.res * 12) / 52;
  mx.conv = Math.pow(0.9, a.lag);
  mx.churn = Math.pow(1.06, a.lag);
  if (G.p.launched && G.b.mrr > 1500) {
    const gm = aiGM(G);
    if (gm < 0.25 && (a.warnAt || 0) <= G.week) {
      a.warnAt = G.week + 6;
      story(G, `${gm < 0 ? '🔥' : '⚠'} Compute now eats ${pc(1 - gm - AI.other)} of revenue: gross margin ${pc(gm)}${gm < 0 ? ' — every new customer loses you money' : ''}. ('compute optimize', 'compute reserve <$/mo>', or raise the price)`);
    }
    const capN = aiCap(G);
    if (capN > 0 && aiUse(G) < capN * 0.6 && (a.idleAt || 0) <= G.week) {
      a.idleAt = G.week + 8;
      story(G, `🖥 You are using ${pc(aiUse(G) / capN)} of the compute you reserved. The rest is paid for and idle.`);
    }
  }
}
function aiLine(G) {
  const a = G.ai;
  const tail = `model ${a.lag ? `${a.lag} generation${a.lag > 1 ? 's' : ''} behind ⚠` : 'current'}${a.own ? ` · own model training (w${a.own.at})` : ''}`;
  if (!G.p.launched) return `🖥 compute ~${money(a.cpc)}/customer/mo on today's model vs your ${money(G.b.price)} price → ~${pc(aiGM(G))} gross margin once customers arrive · ${tail} · next generation ~w${a.genAt}`;
  const gm = aiGM(G);
  const capN = aiCap(G);
  return `🖥 compute ${money(a.cpc)}/customer/mo · bill ${money(aiBill(G))}/mo · gross margin ${pc(gm)}${gm < 0.25 ? ' ⚠' : ''} · reserved ${a.res ? `${money(a.res)}/mo (${pc(Math.min(9.99, aiUse(G) / Math.max(1, capN)))} used${a.resTo ? `, locked to w${a.resTo}` : ''})` : a.preTo > G.week ? `prepaid (${pc(Math.min(9.99, aiUse(G) / Math.max(1, capN)))} used)` : 'none'} · ${tail}`;
}
function aiView(G) {
  const a = G.ai;
  say(G, aiLine(G));
  say(G, `   usage ${money(aiUse(G))}/mo at on-demand prices · reserved capacity covers ${money(aiCap(G))}/mo of it · on-demand overflow ${money(Math.max(0, aiUse(G) - aiCap(G)))}/mo · ${a.opt} optimization pass${a.opt === 1 ? '' : 'es'} on this model (next one saves ~${pc(0.13 * Math.pow(0.8, a.opt) * (0.7 + G.f.skills.tech / 20))})`);
  say(G, `   'compute reserve <$/mo>': 26 weeks, ${pc(AI.disc)} off, paid even if idle · 'compute optimize': 1 focus, slows the roadmap · usage per customer creeps up ~1.5%/month`);
}
function aiReserve(G, arg) {
  const a = G.ai;
  const v = parseNum(arg);
  if (isNaN(v) || v < 0) return say(G, `compute reserve <monthly $> — now ${money(a.res)}/mo. Today's usage is ${money(aiUse(G))}/mo at on-demand prices; ${money(aiUse(G) * (1 - AI.disc))}/mo reserved would cover all of it.`);
  if (!G.p.launched) return say(G, `Nothing to reserve for yet: no customer touches the model until launch.`);
  if (v < a.res && a.resTo > G.week) return say(G, `You committed ${money(a.res)}/mo until week ${a.resTo}. You can raise it now and lower it after that.`);
  a.res = Math.round(v);
  if (v > 0) a.resTo = G.week + AI.term;
  G.mx.cost = (a.res * 12) / 52;
  if (!v) return say(G, `🖥 Reserved compute released. Everything runs on-demand at full price.`);
  say(G, `🖥 Reserved ${money(v)}/mo for ${AI.term} weeks: buys ${money(v / (1 - AI.disc))}/mo of capacity at on-demand prices (today's usage ${money(aiUse(G))}/mo). You pay it whether you use it or not.`);
}
function aiOptimize(G) {
  const a = G.ai;
  if (!G.p.launched) return say(G, `Nothing to optimize until real users hit the model.`);
  if (!useFocus(G, 'compute optimize', 6)) return;
  const cut = 0.13 * Math.pow(0.8, a.opt) * (0.7 + G.f.skills.tech / 20) * eff(G);
  const old = a.cpc;
  a.cpc *= 1 - cut;
  a.opt++;
  const engs = G.team.filter((e) => e.role === 'eng').length + (G.cof && G.cof.role === 'tech' ? 1 : 0);
  if (engs) slow(G, 0.7, 2);
  say(G, `🖥 ${engs ? 'You and the engineers' : 'You'} profile the prompts, cache what repeats and route easy requests to a smaller model: compute per customer ${money(old)} → ${money(a.cpc)} (−${pc(cut)}).${engs ? ' The roadmap runs at 70% for 2 weeks.' : ''} Each pass on the same model finds less.`);
}
EVENTS.aiGen = {
  id: 'aiGen', w: 0, cd: 10,
  when: (G) => is(G, 'ai'),
  setup: (G) => ({ prov: pick(G, PROVS), up: Math.round(rf(G, 1.25, 1.45) * 100) / 100, cost: r500(clamp(Math.max(90000, G.b.mrr * 3), 90000, 3e7)), p: clamp(0.3 + G.f.skills.tech * 0.03 + G.team.filter((e) => e.role === 'eng').length * 0.02, 0.3, 0.75) }),
  title: 'The New Model',
  text: (G, d) => `${d.prov} ships its next-generation model. It is visibly smarter — and every request costs about ${Math.round((d.up - 1) * 100)}% more. ${topRival(G) ? `${topRival(G).name} announced it is moving over before lunch.` : 'Every competitor you track is moving over.'} You are ${G.ai.lag ? `already ${G.ai.lag} generation${G.ai.lag > 1 ? 's' : ''} behind` : 'on the current generation'}; compute runs ${money(G.ai.cpc)} per customer a month against a ${money(G.b.price)} price.`,
  choices: [
    { l: (G, d) => `Adopt it (compute per customer ×${d.up}, ~3 weeks of migration).`, r: (G, d) => { const a = G.ai; a.cpc *= d.up; a.lag = 0; a.opt = 0; a.gen++; qual(G, 6); fitChange(G, 2); slow(G, 0.5, 3); return `Three weeks of prompt rewrites and eval runs (roadmap at half speed). The product is noticeably better (quality up, PMF up). Compute per customer is now ${money(a.cpc)}/mo — and your old optimizations no longer apply.`; } },
    { l: 'Stay on the current model. It just got cheaper.', r: (G) => { const a = G.ai; a.cpc *= 0.85; a.lag++; const r = rivalUp(G, 5 + a.lag * 2); if (a.lag >= 2) fitChange(G, -1.5); return `Your provider cuts the old model's price (compute −15%). ${r ? r.name : 'Your rivals'} ship${r ? 's' : ''} demos you cannot match; you are ${a.lag} generation${a.lag > 1 ? 's' : ''} behind now, and conversion and churn both feel it.`; } },
    { if: (G, d) => funds(G) >= d.cost, l: (G, d) => `Train your own small model on your customers' tasks (${money(d.cost)}, ~11 weeks, a real bet).`, r: (G, d) => { const a = G.ai; addCash(G, -d.cost); a.lag++; a.own = { at: G.week + ri(G, 9, 13), p: d.p }; agendaAdd(G, a.own.at, 'own model results', 'aiown'); return `GPUs rented, a research hire on contract, a dataset built from ${G.p.launched ? 'real usage' : 'your interviews'}. You stay on the old model while it trains. If it works, compute per customer halves.`; } },
  ],
};
EVENTS.aiHeavy = {
  id: 'aiHeavy', w: 2, cd: 60,
  when: (G) => is(G, 'ai') && G.p.launched && G.b.cust >= 20,
  setup: (G) => ({ x: ri(G, 25, 60) }),
  title: 'The Power Users',
  text: (G, d) => `The usage report: your top 2% of ${S(G).unit} run ${d.x}× the median, around the clock — scripts, agents, whole teams on one seat. At ${money(G.b.price)} a month, each of them costs you about ${money(G.ai.cpc * d.x * 0.3)} in compute. They are also the people who post about you.`,
  choices: [
    { l: 'Usage-based pricing above a fair-use line.', r: (G) => { G.ai.cpc *= 0.9; G.b.price = Math.round(G.b.price * 1.04 * 100) / 100; const lost = losePct(G, 0.03); recalcMrr(G); return `Heavy users now pay for what they burn (compute per customer −10%, price +4%). ${fmtCust(G, lost)} of them leave, loudly.`; } },
    { l: 'Hard caps: slow them down after a daily limit.', r: (G) => { G.ai.cpc *= 0.88; const lost = losePct(G, 0.02); brand(G, -5); recalcMrr(G); return `Rate limits ship on Tuesday (compute per customer −12%). ${fmtCust(G, lost)} power users leave and the threads about “${G.co.name} nerfing it” write themselves.`; } },
    { l: 'Leave them alone. They are your marketing.', r: (G) => { G.ai.cpc *= 1.06; brand(G, 10); addLeads(G, scaled(G, 8)); return `You eat the compute (cost per customer +6%). The power users keep posting screenshots; new sign-ups follow them.`; } },
  ],
};

// ───────────────────────── MARKETPLACE: two sides ─────────────────────────
const MP = { per: 8, take: 15, margin: 0.62 };
const mpRatio = (G) => (G.mp.sup * MP.per) / Math.max(G.b.cust, 20);
const mpLiq = (G) => { const r = mpRatio(G); return r / (r + 0.5); };
const mpLeak = (G) => clamp(Math.pow(Math.max(0, G.mp.take - 10) / 30, 2) * 0.6, 0, 0.6);
function mpWeekly(G) {
  const m = G.mp;
  const mx = G.mx;
  if (G.p.launched) {
    const r = mpRatio(G);
    const inflow = (G.b.cust / MP.per) * 0.02 * clamp(1 / Math.max(r, 0.01), 0.3, 2.5) * (1 + Math.min(1, G.co.brand / 500));
    const churn = 0.012 + Math.max(0, m.take - 15) * 0.003 + (r > 2.5 ? 0.02 : 0);
    m.inW = inflow;
    m.outW = m.sup * churn;
    m.sup = Math.max(1, m.sup + inflow - m.sup * churn);
    const liq = mpLiq(G);
    mx.conv = clamp(Math.pow(liq / 0.67, 0.9), 0.35, 1.3);
    mx.churn = clamp(Math.pow(0.67 / liq, 0.8), 0.75, 2.2);
    if (G.b.cust >= 20 && liq < 0.5 && (m.warnAt || 0) <= G.week) {
      m.warnAt = G.week + 5;
      story(G, `${liq < 0.35 ? '🔥' : '⚠'} Liquidity ${pc(liq)}: ${fmtCust(G, G.b.cust)} buyers, ${fmtCust(G, m.sup)} sellers — most searches come back thin, so buyers convert less and leave faster. ('supply' or 'supply <$>' recruits sellers${m.take > 18 ? `; your ${m.take}% take rate is driving them off` : ''})`);
    }
  } else {
    m.sup *= 0.99; // sellers signed before launch drift off if it takes forever
    mx.conv = 1;
    mx.churn = 1;
  }
  mx.margin = MP.margin - mpLeak(G);
}
function mpLine(G) {
  const m = G.mp;
  if (!G.p.launched) {
    const r = (m.sup * MP.per) / Math.max(20, G.b.leads * 0.3 + G.b.lois);
    return `⚖ sellers signed up ${fmtCust(G, m.sup)} · on launch day a buyer would find a match ~${pc(r / (r + 0.5))} of the time${r < 1 ? ' ⚠' : ''} · take rate ${m.take}% · 'supply' recruits sellers`;
  }
  const liq = mpLiq(G);
  return `⚖ sellers ${fmtCust(G, m.sup)} · buyers ${fmtCust(G, G.b.cust)} · liquidity ${pc(liq)}${liq < 0.5 ? ' ⚠' : ''} (conversion ×${G.mx.conv.toFixed(2)}, churn ×${G.mx.churn.toFixed(2)}) · take rate ${m.take}% → ${money(G.b.price)}/buyer/mo${mpLeak(G) >= 0.05 ? `, ~${pc(mpLeak(G))} leaking off-platform` : ''} · sellers +${(m.inW || 0).toFixed(0)}/−${(m.outW || 0).toFixed(0)} a week`;
}
function mpSupply(G, args) {
  const m = G.mp;
  const v = parseNum(args[0]);
  if (args[0] && (isNaN(v) || v <= 0)) return say(G, `supply — recruit sellers yourself (1 focus) · supply <$> — spend cash on seller acquisition (no focus)`);
  const before = m.sup;
  if (args[0]) {
    if (funds(G) < v) return say(G, `You have ${money(funds(G))}.`);
    const cps = 3 * S(G).leadCost * (1 + Math.sqrt(m.sup) / 30);
    const raw = v / cps;
    const n = raw / (1 + raw / (m.sup * 0.5 + 40));
    addCash(G, -v);
    m.sup += n;
    return say(G, `⚖ ${money(v)} on seller acquisition — onboarding bonuses, a field team, listing help: +${fmtCust(G, n)} sellers (${fmtCust(G, before)} → ${fmtCust(G, m.sup)}${G.p.launched ? `, liquidity ${pc(mpLiq(G))}` : ''}).`);
  }
  if (!useFocus(G, 'supply', 6)) return;
  const n = (3 + G.f.skills.sales * 0.6 + G.f.skills.product * 0.2) * (1 + Math.sqrt(m.sup) / 6) * eff(G) * rf(G, 0.7, 1.3);
  m.sup += n;
  say(G, `⚖ You call, visit and onboard sellers one at a time: +${fmtCust(G, n)} (${fmtCust(G, m.sup)} now${G.p.launched ? `; liquidity ${pc(mpLiq(G))}` : ''}).`);
}
function setTake(G, v, shock) {
  const m = G.mp;
  const old = m.take;
  const f = v / old;
  G.b.price = Math.round(G.b.price * f * 100) / 100;
  G.b.ref *= f;
  m.take = v;
  recalcMrr(G);
  let gone = 0;
  if (shock && v > old) (gone = m.sup * (v - old) * 0.015), (m.sup = Math.max(1, m.sup - gone));
  return gone;
}
function mpTake(G, args) {
  const m = G.mp;
  let a = (args[0] || '').toLowerCase();
  if (a === 'rate') a = (args[1] || '').toLowerCase();
  // 'take <#>' also picks up an inbox item: a bare number that matches one goes there
  if (/^\d+$/.test(a) && (G.inbox || []).some((x) => x.id === parseInt(a, 10))) return false;
  const v = parseNum(a);
  if (!a || isNaN(v)) return say(G, `take <percent> — your cut of each sale (now ${m.take}%, 5–40%). Revenue per buyer scales with it; above ~15% sellers start leaving and deals move off-platform. ('do <#>' takes an inbox item)`), true;
  const t = Math.round(clamp(v, 5, 40) * 10) / 10;
  if (t === m.take) return say(G, `Take rate is already ${t}%.`), true;
  const old = m.take;
  const p0 = G.b.price;
  const gone = setTake(G, t, true);
  say(G, `⚖ Take rate ${old}% → ${t}%: revenue per buyer ${money(p0)} → ${money(G.b.price)} (MRR ${money(G.b.mrr)}). ${t > old ? `${fmtCust(G, gone)} sellers quit over it; at ${t}% more will drift away${mpLeak(G) >= 0.05 ? ` and ~${pc(mpLeak(G))} of sales will happen where you can't see them` : ''}.` : 'Sellers notice: fewer of them leave, fewer deals go around you.'}`);
  return true;
}
wrapChoice('mpSupply', 0, (G) => { if (!G.mp) return ''; const n = Math.max(5, G.mp.sup * 0.3); G.mp.sup += n; return `(+${fmtCust(G, n)} sellers.)`; });
wrapChoice('mpLeak', 1, (G) => { if (!G.mp) return ''; G.mp.take = Math.round(G.mp.take * 0.9 * 10) / 10; return `(Take rate now ${G.mp.take}%.)`; });
const mp = (G) => is(G, 'marketplace');
EVENTS.mpPower = {
  id: 'mpPower', w: 2, cd: 70,
  when: (G) => mp(G) && G.p.launched && G.mp.sup >= 10,
  setup: (G) => ({ who: pick(G, ['Harbor Supply Co', 'Juniper & Daughters', 'BrightCart Wholesale', 'The Vintage Loft']), share: ri(G, 8, 18) }),
  title: 'The Power Seller',
  text: (G, d) => `${d.who}, your biggest seller — about ${d.share}% of everything sold on ${G.co.name} — wants terms: half your ${G.mp.take}% take rate on their sales, top placement in search, and a promise you won't recruit their two biggest competitors. “Or we take our customers to ${topRival(G) ? topRival(G).name : 'someone who will'}.”`,
  choices: [
    { l: 'Give them the terms.', r: (G, d) => { marginAdj(G, -(d.share / 100) * 0.3); G.mp.sup *= 0.95; return `They stay and promote you to their customers. Smaller sellers notice they are now on page two (5% of sellers leave), and ${d.share}% of your volume pays you half price (margin −${(d.share * 0.3).toFixed(0)} pts).`; } },
    { l: 'Counter: a volume discount, nothing exclusive.', r: (G, d) => { if (chance(G, 0.5 + G.f.skills.sales * 0.03)) { marginAdj(G, -(d.share / 100) * 0.12); return `A week of calls. They take a tiered discount and drop the exclusivity (margin −${(d.share * 0.12).toFixed(0)} pts).`; } G.mp.sup = Math.max(1, G.mp.sup * (1 - 0.02)); const lost = losePct(G, (d.share / 100) * 0.35); rivalUp(G, 4); recalcMrr(G); return `They walk, and they take their regulars: ${fmtCust(G, lost)} buyers leave with them.`; } },
    { l: 'Refuse. No seller is bigger than the marketplace.', r: (G, d) => { const lost = losePct(G, (d.share / 100) * 0.45); G.mp.sup *= 0.99; brand(G, 4); rivalUp(G, 5); recalcMrr(G); return `${d.who} leaves for ${topRival(G) ? topRival(G).name : 'a rival'} and takes ${fmtCust(G, lost)} buyers along. The rest of your sellers quietly approve.`; } },
  ],
};
EVENTS.mpRevolt = {
  id: 'mpRevolt', w: 3, cd: 50,
  when: (G) => mp(G) && G.p.launched && G.mp.take >= 20,
  title: 'The Fee Revolt',
  text: (G) => `A thread in the seller forum titled “${G.co.name} takes ${G.mp.take}% now” has four hundred replies. Sellers are coordinating a listing strike for next week and trading tips on taking buyers off-platform. ${topRival(G) ? `${topRival(G).name} is in the replies offering 10%.` : ''}`,
  choices: [
    { l: 'Back down to 15%.', r: (G) => { setTake(G, 15, false); brand(G, 3); return `You post the new rate yourself. The strike is called off. Revenue per buyer drops to ${money(G.b.price)}.`; } },
    { l: 'Hold the line.', r: (G) => { G.mp.sup *= 0.9; brand(G, -8); return `The strike happens. A tenth of your sellers never come back, and the thread is now the first search result for your name.`; } },
    { l: 'Introduce tiers: lower fees for sellers who stay on-platform.', r: (G) => { G.flags.focusPenalty = (G.flags.focusPenalty || 0) + 1; G.mp.sup *= 0.97; marginAdj(G, -0.015); return `A week of spreadsheets and seller calls (−1 focus next week). Most sellers grumble and accept; it costs you a little on every sale.`; } },
  ],
};
EVENTS.mpOneSided = {
  id: 'mpOneSided', w: 2, cd: 70,
  when: (G) => mp(G) && G.p.launched && G.b.cust >= 40,
  setup: (G) => ({ cat: pick(G, ['home repairs', 'vintage furniture', 'tutoring', 'event catering', 'bike parts', 'pet sitting']), side: mpRatio(G) < 1.2 ? 'buyers' : 'sellers', cost: r500(clamp(G.b.mrr * 0.4, 2000, 2e6)) }),
  title: 'One-Sided',
  text: (G, d) => (d.side === 'buyers'
    ? `In ${d.cat}, buyers now outnumber sellers ten to one. Searches come back empty, the few sellers left are booked for weeks, and buyers are leaving reviews about it — for the whole marketplace.`
    : `${d.cat[0].toUpperCase() + d.cat.slice(1)} is flooded with sellers and hardly anyone is buying. Listings sit for weeks, prices are collapsing, and sellers are asking what exactly your fee pays for.`),
  choices: [
    { if: (G, d) => d.side === 'buyers', l: (G, d) => `Pay sellers to join ${d.cat} (${money(d.cost)} in guarantees).`, r: (G, d) => { addCash(G, -d.cost); G.mp.sup += Math.max(5, G.mp.sup * 0.12); return `Guaranteed earnings for anyone who lists in ${d.cat}. The shelf fills; the guarantee is the most expensive line in your budget this month.`; } },
    { if: (G, d) => d.side === 'buyers', l: (G, d) => `Close ${d.cat} until there is supply.`, r: (G, d) => { G.m.tam *= 0.95; const lost = losePct(G, 0.02); recalcMrr(G); return `A polite “coming soon” page. ${fmtCust(G, lost)} buyers who came for ${d.cat} leave; the market you can serve is 5% smaller.`; } },
    { if: (G, d) => d.side === 'sellers', l: (G, d) => `Run buyer promotions in ${d.cat} (${money(d.cost)}).`, r: (G, d) => { addCash(G, -d.cost); addLeads(G, scaled(G, 30)); return `Discount codes, a featured slot, an email to every buyer you have. Demand shows up; so do the deal hunters.`; } },
    { if: (G, d) => d.side === 'sellers', l: 'Cap new seller sign-ups there.', r: (G) => { G.mp.sup *= 0.96; return `A waitlist for new sellers. The ones already in stop undercutting each other; a few leave for good.`; } },
    { l: 'Let it sort itself out.', r: (G, d) => { if (d.side === 'buyers') { const lost = losePct(G, 0.03); brand(G, -4); recalcMrr(G); return `It doesn't. ${fmtCust(G, lost)} buyers leave, and “never anyone available” starts showing up in reviews.`; } G.mp.sup *= 0.9; return `It sorts itself out the hard way: a tenth of your sellers give up.`; } },
  ],
};

// ───────────────────────── FINTECH: compliance and the sponsor bank ─────────────────────────
const FT = { margin: 0.66 };
const BANKS = ['First Prairie Bank', 'Cobalt Trust', 'Lakeshore Community Bank', 'Meridian Savings'];
const ftGap = (G) => G.ft.risk - G.ft.comp;
const ftFraud = (G) => (G.p.launched ? 0.12 * (1 - G.ft.comp / 110) * (0.4 + G.ft.risk / 60) : 0);
function ftFind(G, why) {
  const f = G.ft;
  f.find++;
  if (f.find >= 2 && !f.freeze) {
    f.freeze = true;
    story(G, `🧊 ONBOARDING FREEZE — ${why}. Second open finding: the bank stops you opening new accounts until compliance (${Math.round(f.comp)}) is back above risk (${Math.round(f.risk)}). Existing customers are fine. ('comply', 'comply <$>', 'recruit ops')`);
  } else story(G, `📋 FINDING #${f.find} — ${why}. One more open finding and the bank freezes new accounts. ('comply' — compliance ${Math.round(f.comp)} vs risk ${Math.round(f.risk)})`);
}
function ftWeekly(G) {
  const f = G.ft;
  const mx = G.mx;
  const riskT = 8 + 14 * Math.log10(1 + G.b.cust / 30) + clamp(growthMo(G), 0, 60) * 0.2 + (G.p.launched ? 4 : 0) + (f.licensed ? 4 : 0);
  f.risk += (riskT - f.risk) * 0.12;
  const ops = dept(G, 'ops').length;
  f.comp = clamp(f.comp + ops * 0.35 - (0.1 + f.risk * 0.005), 0, 100);
  f.fraud = ftFraud(G);
  mx.margin = FT.margin - f.fraud + (f.licensed ? 0.04 : 0);
  mx.conv = clamp(1 - Math.max(0, f.comp - f.risk - 15) * 0.004, 0.8, 1);
  if (f.lic && f.lic.at <= G.week) {
    f.lic = null;
    f.licensed = true;
    f.notice = 0;
    agendaDrop(G, 'ftlic');
    story(G, `🏛 Licensed. ${G.co.name} now holds its own licenses: no sponsor bank takes a cut (margin +4 pts) or can give you notice. The examiners now answer to no one you can call (risk +4).`);
  }
  const gap = ftGap(G);
  if (G.p.launched) {
    if (gap > 8) {
      f.gapW++;
      f.okW = 0;
      if (f.gapW === 4) ftFind(G, `the sponsor bank's monitoring review found your program can't keep up with your volume`);
      if (f.gapW === 8) ftFind(G, 'the follow-up review found the same gaps still open');
      if (f.gapW === 14 && !f.notice && !f.licensed) fireEvent(G, 'ftNotice');
    } else if (gap <= 0) (f.okW++, (f.gapW = 0));
    if (gap > 3 && (f.warnAt || 0) <= G.week && !f.freeze) {
      f.warnAt = G.week + 4;
      story(G, `⚠ Compliance (${Math.round(f.comp)}) is behind risk (${Math.round(f.risk)}). Behind by 8+ for 4 weeks means a finding from the bank${f.find ? ' — and you already have one open' : ''}. ('comply' · 'comply <$>' · 'recruit ops')`);
    }
    if (f.freeze && gap <= 0) {
      f.freeze = false;
      f.find = Math.min(f.find, 1);
      story(G, `🏦 The bank lifts the onboarding freeze: compliance is back above risk. New accounts open again.`);
    }
    if (f.okW >= 6 && f.find > 0) (f.find--, (f.okW = 0), story(G, `🏦 The bank closes one of your open findings (${f.find} left).`));
    if (f.notice && G.week >= f.notice) {
      agendaDrop(G, 'ftnotice');
      if (gap <= 0) story(G, `🏦 Deadline day: the bank's review finds the program fixed. Notice withdrawn — they stay.`);
      else {
        const lost = losePct(G, f.backup ? 0.08 : 0.35);
        f.pause = G.week + (f.backup ? 3 : 8);
        f.find = 1;
        f.gapW = 0;
        marginAdj(G, -0.02);
        rep(G, -3);
        story(G, `🔥 The sponsor bank terminates the program. ${f.backup ? 'Your backup bank takes over' : 'You scramble a new bank on worse terms'}; ${fmtCust(G, lost)} ${S(G).unit} close their accounts rather than migrate, and onboarding is shut for ${f.backup ? 3 : 8} weeks.`);
      }
      f.notice = 0;
    }
  }
  const shut = f.freeze || f.pause > G.week;
  mx.cap = shut ? 0 : null;
  const miss = Math.round(mx.miss || 0);
  mx.miss = 0;
  f.turned = miss;
  if (miss > 0 && G.week % 3 === 0) story(G, `🧊 ${fmtCust(G, miss)} would-be ${S(G).unit} turned away this week — onboarding is frozen.`);
}
function ftLine(G) {
  const f = G.ft;
  const gap = ftGap(G);
  const bank = f.licensed ? 'own license' : f.notice ? `🔥 bank NOTICE: fix by w${f.notice}` : f.find ? `bank watching (${f.find} finding${f.find > 1 ? 's' : ''})` : 'bank happy';
  return `🏦 compliance ${Math.round(f.comp)} vs risk ${Math.round(f.risk)} ${gap > 0 ? `⚠ behind by ${Math.round(gap)}` : '✓'} · fraud ${G.p.launched ? pc(f.fraud, 1) + ' of revenue' : 'none yet'} · ${bank}${f.freeze || f.pause > G.week ? ' · 🧊 ONBOARDING FROZEN' : ''}${f.lic ? ` · license due w${f.lic.at}` : ''}`;
}
function ftView(G) {
  const f = G.ft;
  say(G, ftLine(G));
  say(G, `   risk rises with accounts (${fmtCust(G, G.b.cust)}) and growth (${Math.round(growthMo(G))}%/mo) · compliance decays ~${(0.1 + f.risk * 0.005).toFixed(2)}/wk; each ops hire adds 0.35/wk · fraud falls as compliance rises · ${G.p.launched ? `behind for ${f.gapW}w` : 'not launched yet'}`);
  say(G, `   ladder: behind by 8+ → 4w a finding · 8w an onboarding freeze · 14w the bank gives notice. 'comply' (1 focus) · 'comply <$>' (~${money(ftCpp(G))} a point now)`);
}
const ftCpp = (G) => 1500 * Math.sqrt(1 + G.b.cust / 2000);
function ftComply(G, args) {
  const f = G.ft;
  const v = parseNum(args[0]);
  const old = f.comp;
  if (args[0] && (isNaN(v) || v <= 0)) return say(G, `comply — work the compliance program yourself (1 focus) · comply <$> — counsel and auditors (no focus)`);
  if (args[0]) {
    if (funds(G) < v) return say(G, `You have ${money(funds(G))}.`);
    addCash(G, -v);
    f.comp = clamp(f.comp + Math.min(40, (v / ftCpp(G)) * (1 - f.comp / 130)), 0, 100);
    return say(G, `🏦 ${money(v)} on outside counsel and an audit firm: compliance ${Math.round(old)} → ${Math.round(f.comp)} (risk ${Math.round(f.risk)}).`);
  }
  if (!useFocus(G, 'comply', 5)) return;
  f.comp = clamp(f.comp + (5 + G.f.skills.lead * 0.4 + G.f.skills.product * 0.1) * (1 - f.comp / 130) * eff(G), 0, 100);
  say(G, `🏦 You rewrite the KYC policy, test the transaction monitoring and close open audit items: compliance ${Math.round(old)} → ${Math.round(f.comp)} (risk ${Math.round(f.risk)}).`);
}
const ft = (G) => is(G, 'fintech');
const fbill = (G, share, lo, hi) => r500(clamp(funds(G) * share, lo, hi));
EVENTS.ftExam = {
  id: 'ftExam', w: 2, cd: 60,
  when: (G) => ft(G) && G.p.launched && !G.ft.licensed,
  setup: (G) => ({ bank: pick(G, BANKS), cost: fbill(G, 0.05, 4000, 600000) }),
  title: 'The Exam',
  text: (G, d) => `${d.bank} schedules its annual exam of your compliance program: three weeks from now, two examiners, every policy and a sample of ${Math.max(40, Math.round(G.b.cust * 0.01))} accounts. Compliance ${Math.round(G.ft.comp)} against risk ${Math.round(G.ft.risk)}: ${ftGap(G) > 0 ? 'they will find things.' : 'you are in decent shape, on paper.'}`,
  choices: [
    { l: (G, d) => `Bring in an audit firm to prepare (${money(d.cost)}).`, r: (G, d) => { addCash(G, -d.cost); G.ft.comp = clamp(G.ft.comp + 9, 0, 100); if (ftGap(G) > 4) { ftFind(G, 'the exam found gaps even the auditors could not paper over'); return `The auditors fix what they can in three weeks (compliance +9). It is not enough.`; } rep(G, 1); return `Binders, tabbed. The exam closes clean (compliance +9) and the bank says so in writing.`; } },
    { l: 'Prepare yourselves, nights and weekends.', r: (G) => { G.flags.focusPenalty = (G.flags.focusPenalty || 0) + 2; G.ft.comp = clamp(G.ft.comp + 4, 0, 100); if (ftGap(G) > 0) { ftFind(G, 'the exam found holes in your monitoring'); return `Three weeks of evenings (−2 focus next week, compliance +4). The examiners still find holes.`; } return `Three weeks of evenings (−2 focus next week, compliance +4). The exam passes with comments.`; } },
    { l: 'Wing it. The program is fine.', r: (G) => { if (ftGap(G) > -5) { ftFind(G, 'the examiners found the program was not what the policy said'); rep(G, -1); return `It was not fine.`; } return `It was fine. The examiners leave a day early.`; } },
  ],
};
EVENTS.ftSar = {
  id: 'ftSar', w: 2, cd: 55,
  when: (G) => ft(G) && G.p.launched && G.b.cust >= 20,
  setup: (G) => ({ n: ri(G, 150, 600), cost: fbill(G, 0.03, 2500, 300000) }),
  title: 'The Alert Queue',
  text: (G, d) => `Transaction monitoring fired ${d.n} alerts this week — structured deposits, a cluster of new accounts sharing a phone number, money moving out minutes after it lands. Each needs a human review, and the real ones need a report filed within 30 days. ${dept(G, 'ops').length ? 'Your ops team is underwater.' : 'There is no one to review them but you.'}`,
  choices: [
    { l: (G, d) => `Hire contract investigators to clear it (${money(d.cost)}).`, r: (G, d) => { addCash(G, -d.cost); G.ft.comp = clamp(G.ft.comp + 3, 0, 100); G.ft.risk = Math.max(0, G.ft.risk - 3); return `Two weeks, every alert worked, eleven reports filed. Compliance +3, risk −3, and a playbook for next time.`; } },
    { l: 'Freeze every flagged account until it is reviewed.', r: (G) => { const lost = losePct(G, 0.02); G.ft.risk = Math.max(0, G.ft.risk - 5); brand(G, -4); recalcMrr(G); return `Safe and blunt: risk −5. ${fmtCust(G, lost)} legitimate customers locked out of their money close their accounts and post about it.`; } },
    { l: 'Auto-close the low-scoring alerts with a rule and move on.', r: (G) => { G.ft.risk += 6; if (chance(G, 0.4)) { ftFind(G, 'the bank sampled your auto-closed alerts'); return `The queue empties overnight (risk +6). The bank's auditors sample the closed alerts a month later.`; } return `The queue empties overnight (risk +6). Nobody looks — this time.`; } },
  ],
};
EVENTS.ftReprice = {
  id: 'ftReprice', w: 2, cd: 80,
  when: (G) => ft(G) && G.p.launched && G.b.cust >= 50 && !G.ft.licensed,
  setup: (G) => ({ bank: pick(G, BANKS) }),
  title: 'New Terms',
  text: (G, d) => `${d.bank}, your sponsor bank, sends new program terms: their share of every transaction goes up, effective next quarter. “Our risk committee has reviewed the program.” ${G.ft.comp >= G.ft.risk + 10 ? 'Your compliance record is the best in their portfolio, and you both know it.' : 'Your compliance record gives them all the leverage.'}`,
  choices: [
    { l: 'Accept the new terms.', r: (G) => { marginAdj(G, -0.03); return `You sign. Three points of margin now belong to the bank.`; } },
    { l: 'Negotiate, with your compliance record on the table.', r: (G) => { if (G.ft.comp >= G.ft.risk + 10 || chance(G, 0.25)) { marginAdj(G, -0.01); return `They meet you most of the way: one point instead of three.`; } marginAdj(G, -0.04); rep(G, -1); return `They hold firm and add a monitoring fee for good measure (margin −4 pts).`; } },
    { l: 'Shop for a new sponsor bank.', r: (G) => { G.ft.pause = G.week + 3; marginAdj(G, -0.015); G.ft.comp = Math.max(0, G.ft.comp - 5); return `A better deal, eventually: margin −1.5 pts instead of −3. Migrating takes three weeks with onboarding paused, and the new bank's rulebook is not the one you were compliant with (compliance −5).`; } },
  ],
};
EVENTS.ftLicense = {
  id: 'ftLicense', w: 2, cd: 999, once: true,
  when: (G) => ft(G) && G.p.launched && G.b.cust >= 300 && !G.ft.licensed && !G.ft.lic,
  setup: (G) => ({ cost: r500(clamp(G.b.mrr * 4, 400000, 2.5e7)) }),
  title: 'Your Own License',
  text: (G, d) => `Your counsel lays out the option every fintech eventually faces: get your own licenses and stop renting a sponsor bank's. About a year, ${money(d.cost)}, and examiners you cannot escalate past. In exchange: no bank taking a cut of every transaction, and nobody who can give you sixty days' notice.`,
  choices: [
    { if: (G, d) => funds(G) >= d.cost, l: (G, d) => `Apply (${money(d.cost)}, ~1 year).`, r: (G, d) => { addCash(G, -d.cost); G.ft.lic = { at: G.week + ri(G, 44, 60) }; agendaAdd(G, G.ft.lic.at, 'license decision', 'ftlic'); G.ft.comp = clamp(G.ft.comp + 5, 0, 100); return `Applications in forty-odd jurisdictions. A compliance officer with a regulator's résumé joins (compliance +5). The decision is a year out.`; } },
    { l: 'Partner with a licensed company instead.', r: (G) => { marginAdj(G, -0.02); G.ft.comp = clamp(G.ft.comp + 8, 0, 100); return `A licensed partner runs the regulated parts for you: their compliance team is now yours (compliance +8), their fee is permanent (margin −2 pts).`; } },
    { l: 'Not yet. Stay with the sponsor bank.', r: () => `You file the memo. The bank's share of every transaction remains the bank's.` },
  ],
};
EVENTS.ftNotice = {
  id: 'ftNotice', w: 0, cd: 20,
  when: (G) => ft(G) && G.p.launched && !G.ft.licensed,
  setup: (G) => ({ bank: pick(G, BANKS), cost: r500(clamp(Math.max(ftCpp(G) * Math.max(5, ftGap(G) + 6), G.b.mrr * 0.5), 15000, 2e7)), backup: r500(clamp(G.b.mrr * 0.6, 10000, 1e7)) }),
  title: 'Notice',
  text: (G, d) => `${d.bank} gives formal notice: your program has had open findings for months. Unless compliance is back above risk by week ${G.week + 8}, they terminate the relationship — and every account you hold moves with them, or nowhere. Compliance ${Math.round(G.ft.comp)}, risk ${Math.round(G.ft.risk)}.`,
  choices: [
    { if: (G, d) => funds(G) >= d.cost, l: (G, d) => `Emergency remediation: a compliance firm moves in (${money(d.cost)}).`, r: (G, d) => { addCash(G, -d.cost); G.ft.notice = G.week + 8; agendaAdd(G, G.ft.notice, 'sponsor bank deadline', 'ftnotice'); G.ft.comp = clamp(Math.max(G.ft.comp, G.ft.risk + 6), 0, 100); return `Twelve consultants and a war room. Compliance is back above risk on paper; keep it there until week ${G.ft.notice}.`; } },
    { if: (G, d) => funds(G) >= d.backup, l: (G, d) => `Line up a backup bank now (${money(d.backup)}, worse terms).`, r: (G, d) => { addCash(G, -d.backup); marginAdj(G, -0.02); G.ft.backup = true; G.ft.notice = G.week + 8; agendaAdd(G, G.ft.notice, 'sponsor bank deadline', 'ftnotice'); return `A second bank signs, at a price (margin −2 pts). If the first one leaves on week ${G.ft.notice}, most accounts move over instead of walking.`; } },
    { l: 'Ask for more time.', r: (G) => { const more = chance(G, 0.35 + G.f.rep / 250) ? 6 : 0; G.ft.notice = G.week + 8 + more; agendaAdd(G, G.ft.notice, 'sponsor bank deadline', 'ftnotice'); return more ? `They give you ${8 + more} weeks instead of 8. Use them: 'comply'.` : `“The deadline stands.” Week ${G.ft.notice}. 'comply' — or start packing.`; } },
  ],
};
