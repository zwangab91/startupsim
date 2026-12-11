// Structured view models for graphical clients (pure, no DOM, no I/O).
// Everything here is read-only and derived from G through the same helpers the
// text views in render.js use. Nothing in this file changes game rules.
//
// Hidden information stays hidden: employees and candidates expose only what
// teamView/candLine show (seen traits, displayed skill), features expose the
// demand *estimate* (never the true need), investors expose their quirk only
// once the text view would.
import { SECTORS, BACKGROUNDS, ROLES, TRAITS, ROUNDS, INV_QUIRKS, PERKS, MEDIA, MILESTONES, SIDE_MILESTONES } from './data.js';
import { clamp, money } from './util.js';
import {
  S, costs, netBurnW, personalBurnW, selfFunded, runwayWeeks, growthMo, defaultAlive, valuation, avgMorale, climLabel,
  stageName, fmtCust, ownership, hasExec, margin, rivalPressure,
} from './core.js';
import { nextMilestone, milestoneProgress, pendingList, fitLabel, agendaLine } from './render.js';
import { actName, planLine, resLine } from './acts.js';
import { availableRounds, traction, fairPost } from './raise.js';
// Newer engine modules are read through their namespace and every use is
// guarded, so a renamed helper degrades one widget instead of the whole client.
import * as core from './core.js';
import * as mkt from './market.js';
import * as rse from './raise.js';
import { mechLine } from './mech.js';
import { leakLine } from './leak.js';
import { crisisLine } from './crisis.js';
import { warOpen, warView } from './war.js';
import { ownerOf } from './deals.js';
import { casesLine } from './cases.js';

const sePct = (fit) => (mkt.sePct ? mkt.sePct(fit) : Math.round(clamp(fit * 0.6, 0, 100)));

// Energy cost of each focus action. Mirrors the (unexported) ECOST table in
// engine.js; keep the two in sync. Used for display only.
export const ENERGY_COST = { work: 6, code: 6, talk: 5, sell: 7, market: 5, support: 4, recruit: 4, interview: 3, '1on1': 3, allhands: 4, network: 5, pitch: 7, deck: 4, launch: 6, apply: 5 };
export const REST_GAIN = 20;

// Signed energy change for one use of a focus action ('rest' restores).
export function energyDelta(G, act) {
  if (act === 'rest') return REST_GAIN * (G.f.stamina || 1);
  return -(ENERGY_COST[act] || 0) * (G.f.costMult || 1);
}

// ── dashboard ────────────────────────────────────────────────────────────
export function vitals(G) {
  const s = S(G);
  const f = G.f;
  const self = selfFunded(G);
  const rw = runwayWeeks(G);
  // same figures status() prints: monthly net burn incl. your rent while self-funded
  const netMo = (netBurnW(G) + (self ? Math.max(0, personalBurnW(G)) : 0)) * 4.33;
  const showSavings = self && G.co.cash < 1000;
  const mo = rw / 4.33;
  const runway = {
    weeks: rw,
    infinite: rw === Infinity,
    text: rw === Infinity ? '∞' : mo >= 3 ? mo.toFixed(0) : Math.max(0, rw).toFixed(0),
    unit: rw === Infinity ? 'profitable' : mo >= 3 ? 'months' : Math.max(0, rw).toFixed(0) === '1' ? 'week' : 'weeks',
    level: rw === Infinity ? 'good' : rw < 8 ? 'bad' : rw < 16 ? 'warn' : 'ok',
  };
  const aliveKnown = G.b.mrr > 500 || G.co.cash > 0;

  let build;
  if (!G.p.launched) {
    const frac = clamp(G.p.built / G.p.need, 0, 1);
    build = G.p.built >= G.p.need ? { kind: 'ready', label: 'MVP ready to launch', frac: 1 } : { kind: 'mvp', label: 'Building the MVP', frac, detail: `${Math.round(G.p.built)}/${G.p.need}` };
  } else if (G.p.cur === 'refactor') build = { kind: 'refactor', label: 'Refactoring', frac: clamp(1 - G.p.debt / 100, 0, 1), detail: `debt ${Math.round(G.p.debt)}%` };
  else if (G.p.cur === 'polish') build = { kind: 'polish', label: 'Polishing', frac: clamp(G.p.quality / 96, 0, 1), detail: `quality ${Math.round(G.p.quality)}` };
  else {
    const cf = G.p.backlog.find((x) => x.id === G.p.cur);
    build = cf ? { kind: 'feature', label: cf.n, frac: clamp(cf.done / cf.cost, 0, 1), detail: `${Math.round(cf.done)}/${cf.cost}` } : { kind: 'idle', label: 'Nothing assigned', frac: 0 };
  }
  build.queued = G.p.queue.length;

  const r = G.p.fitRead;
  // the adjective is the engine's own (render.fitLabel) so its thresholds cannot drift from the CLI
  const pmf = r == null
    ? { known: false, word: 'unknown', pct: 0, reads: 0 }
    : { known: true, word: String(fitLabel(G)).split(' (')[0], pct: sePct(r), reads: G.p.reads };
  const target = G.mk && mkt.servedSegs ? mkt.servedSegs(G).map((x) => x.n) : null;
  let objective = null;
  if (G.okr && mkt.okrLabel && mkt.okrProgress) {
    const frac = mkt.okrProgress(G);
    objective = { label: mkt.okrLabel(G.okr), frac, pct: Math.round(frac * 100), weeksLeft: Math.max(0, G.okr.due - G.week), lp: G.okr.lp };
  }

  const nm = nextMilestone(G);
  let milestone = null;
  if (nm) {
    const v = milestoneProgress(G, nm);
    milestone = { name: nm.n, lp: nm.lp, frac: clamp(v / nm.t, 0, 1), pct: Math.min(99, Math.floor((v / nm.t) * 100)) };
  }
  const m = avgMorale(G);
  const own = ownership(G);
  return {
    name: G.co.name, sector: s.name, sectorKey: G.co.sector, stage: `${actName(G).split(' · ')[0].replace('ACT', 'Act')} · ${stageName(G)}`, week: G.week, year: Math.floor(G.week / 52) + 1, climate: climLabel(G),
    selfFunded: self,
    cash: showSavings ? f.savings : G.co.cash,
    cashLabel: showSavings ? 'Savings' : 'Cash',
    cashNote: showSavings ? 'self-funded' : '',
    netMo, // > 0 burning, <= 0 profitable
    runway,
    alive: aliveKnown ? defaultAlive(G) : null,
    launched: G.p.launched,
    mrr: G.b.mrr, growthMo: growthMo(G), mrrHistory: G.h.mrr.slice(),
    customers: G.b.cust, customersText: fmtCust(G, G.b.cust), unit: s.unit,
    newC: G.lastW.newC || 0, lostC: G.lastW.lostC || 0, newText: fmtCust(G, G.lastW.newC || 0), lostText: fmtCust(G, G.lastW.lostC || 0),
    leads: G.b.leads, leadsText: fmtCust(G, G.b.leads), price: G.b.price, ads: G.b.ads,
    interviews: G.p.interviews, lois: G.b.lois,
    pmf, target,
    quality: Math.round(G.p.quality), debt: Math.round(G.p.debt), mode: G.p.mode,
    build,
    teamSize: G.team.length, morale: m == null ? null : Math.round(m), moraleLow: m != null && m < 45,
    cofounder: G.cof ? { name: G.cof.name, first: G.cof.name.split(' ')[0], role: G.cof.role, shaky: G.cof.conviction < 40 } : null,
    own: { founder: own.founder, cof: own.cof, emp: own.emp, pool: own.pool, inv: own.inv },
    valuation: rse.paperVal(G),
    energy: Math.round(f.energy), exhausted: f.energy < 25,
    focus: { left: G.focus.left, max: G.focus.max },
    savings: f.savings, salary: f.salary,
    // once funded, your own rent comes out of savings unless you pay yourself (same line the weekly dash prints)
    rentMonths: !self && personalBurnW(G) > 0 ? f.savings / (personalBurnW(G) * 4.33) : null,
    milestone, objective,
    inbox: (G.inbox || []).length,
    mech: mechLine(G), // the sector's own status line (inventory, compute, liquidity, compliance) or null
    deals: G.p.launched && G.dl && Array.isArray(G.dl.list) ? G.dl.list.length : 0,
    // strip the CLI command hints, e.g. "2 candidates waiting ('cands')"
    pending: [...pendingList(G).map((p) => p.replace(/\s*\('[^']*'\)/g, '').replace(/\s+—\s+'[^']*'.*$/, '')), ...[planLine(G), resLine(G), leakLine(G), crisisLine(G), casesLine(G), agendaLine(G)].filter(Boolean).map((l) => l.replace(/^\S+\s/, ''))],
  };
}

// ── focus actions (mirrors the gating in render.actionsList + engine checks) ──
export function focusActions(G) {
  const sk = G.f.skills;
  const out = [];
  const noFocus = G.focus.left < 1;
  const A = (cmd, hint, block) => {
    const why = block || (noFocus ? (G.focus.max === 0 ? "You're away this week" : 'No focus left this week') : '');
    out.push({ cmd, hint, focus: 1, energy: energyDelta(G, cmd), ok: !why, why });
  };
  A('code', `build the product yourself (tech ${sk.tech})`);
  A('talk', `customer interviews: PMF read per segment, must-haves, demand (product ${sk.product})`);
  if (G.p.launched) {
    A('sell', `work leads and cold outreach yourself (sales ${sk.sales})`);
    A('market', 'content, launches, community: brand and leads');
    A('support', 'handle tickets yourself: cuts churn, surfaces insight');
  } else {
    A('sell', 'pre-sell: letters of intent and waitlist (investors love LOIs)');
    if (G.p.built >= G.p.need) A('launch', 'ship it to the world');
  }
  if (G.p.launched && G.flags.canRelaunch) A('launch', 'big-bang relaunch of the new version');
  A('network', 'meet investors, candidates, customers, maybe a cofounder');
  A('deck', G.raise ? 'improve pitch quality for this round' : 'prep your pitch before raising');
  if (G.co.stage <= 1 && !G.flags.accelDone) {
    let block = '';
    if (G.flags.accel) block = `You are already in the ${MEDIA.accel} batch`;
    else if (G.flags.applied > G.week) block = `Application pending (${G.flags.applied - G.week}w)`;
    else if ((G.flags.accelRetry || 0) > G.week) block = `Applications reopen for you in ${G.flags.accelRetry - G.week}w`;
    A('apply', `apply to the ${MEDIA.accel} accelerator ($150k for 7%)`, block);
  }
  if (G.team.length >= 3) A('allhands', 'rally the whole team');
  A('rest', 'recover energy (unspent focus also rests you a little)');
  return out;
}

// Roles you can `recruit` right now.
export function recruitRoles(G) {
  const out = [];
  for (const [k, R] of Object.entries(ROLES)) {
    if (R.exec) {
      // the action list advertises execs from Seed; the engine also lets a team of 8+ try
      if (G.co.stage < 2 && G.team.length < 8) continue;
      out.push({ key: k, name: R.name, exec: true, ok: !hasExec(G, k), why: hasExec(G, k) ? `You already have a ${R.name}` : '' });
    } else out.push({ key: k, name: R.name, exec: false, ok: true, why: '' });
  }
  return out;
}

// ── team ─────────────────────────────────────────────────────────────────
export function teamRows(G) {
  return G.team.map((e) => ({
    id: e.id, name: e.name, role: ROLES[e.role].name, roleKey: e.role, dept: ROLES[e.role].dept, exec: !!ROLES[e.role].exec,
    // an undiscovered coaster still looks as good as the interview did
    skill: e.traits.includes('coaster') && !e.seen.includes('coaster') ? Math.min(10, e.skill + 2) : e.skill,
    morale: Math.round(e.morale), low: e.morale < 40,
    salary: e.salary, equity: e.equity,
    traits: e.seen.map((t) => TRAITS[t].n),
    weeks: G.week - e.joined,
  }));
}
export function candRows(G) {
  return G.cands.map((c) => ({
    id: c.id, name: c.name, role: ROLES[c.role].name, roleKey: c.role,
    skill: c.interviewed ? `${c.shown}/10` : `${c.lo}–${c.hi}?`,
    traits: c.seen.map((t) => TRAITS[t].n),
    ask: c.ask, askEq: c.askEq, interviewed: c.interviewed, countered: !!c.countered,
    weeksLeft: c.expires - G.week,
  }));
}
export function teamOptions(G) {
  return {
    cofounder: G.cof ? { name: G.cof.name, title: G.cof.role === 'tech' ? 'CTO' : 'COO / biz', skill: G.cof.skill, pct: G.cap.cof, conviction: Math.round(G.cof.conviction), salary: G.cof.salary || 0 } : null,
    payrollMo: costs(G).payroll * 4.33,
    allhands: G.team.length >= 3,
    crunch: G.team.length >= 3 ? { on: !!G.co.crunch } : null,
    office: G.team.length >= 5 ? { on: !!G.co.office } : null,
    bulkHire: G.co.stage >= 2 || G.team.length >= 6,
    layoff: G.team.length > 0,
  };
}

// ── product ──────────────────────────────────────────────────────────────
const FX = { churn: 'retention', fit: 'core value', viral: 'virality', arpa: 'pricing power', ent: 'sales-ready', quality: 'quality', hype: 'hype', conv: 'conversion', leads: 'top-of-funnel', tam: 'bigger market', margin: 'gross margin' };
export function roadmapModel(G) {
  const p = G.p;
  const hasEng = G.team.some((e) => e.role === 'eng');
  return {
    mode: p.mode,
    mvp: { built: Math.round(p.built), need: p.need, done: p.built >= p.need, frac: clamp(p.built / p.need, 0, 1) },
    launched: p.launched,
    canBuild: p.built >= p.need, // engine: "Finish the MVP first"
    cur: p.cur, queue: p.queue.slice(),
    quality: Math.round(p.quality), debt: Math.round(p.debt),
    shipped: p.shipped.slice(),
    features: p.backlog.map((f) => ({
      id: f.id, name: f.n, cost: f.cost, done: Math.round(f.done), frac: clamp(f.done / f.cost, 0, 1),
      known: f.known, // 0 unknown · 1 rough guess · 2 confirmed
      stars: f.known === 0 ? null : Math.round(clamp(f.est, 0, 10) / 2),
      effect: FX[f.fx] || f.fx,
      current: p.cur === f.id, queuePos: p.queue.indexOf(f.id) + 1,
    })),
    contract: !hasEng || G.flags.contractWeeks ? { on: G.flags.contractWeeks > 0 } : null,
    pivot: p.launched || G.week > 8 ? { cooldown: Math.max(0, (G.flags.pivotCd || 0) - G.week), early: !p.launched && G.week < 8, insight: Math.round(p.insight) } : null,
  };
}

// ── money ────────────────────────────────────────────────────────────────
export function moneyModel(G) {
  const s = S(G);
  return {
    launched: G.p.launched,
    price: G.b.price, perceived: core.refPrice ? core.refPrice(G) : s.arpa * G.b.ref, ads: G.b.ads,
    salary: G.f.salary, livingYr: G.f.living * 52,
    margin: margin(G),
    cashHistory: G.h.cash.slice(), mrrHistory: G.h.mrr.slice(),
    expand: G.co.stage >= 3 ? { cost: Math.max(750000, G.b.mrr * 4), left: 3 - (G.flags.expansions || 0) } : null,
    ipo: G.co.stage >= 5 ? { prepping: !!G.flags.ipoPrep } : null,
    // selling the company: a banker takes the mandate from $15k MRR
    banker: G.p.launched && G.b.mrr >= 15000 ? { running: !!G.flags.banker, inWeeks: G.flags.banker ? Math.max(1, G.flags.banker - G.week) : 0 } : null,
  };
}

// ── fundraising ──────────────────────────────────────────────────────────
const STEPS = { angel: 2, seed: 3, vc: 4, growth: 4 }; // mirrors NEED in raise.js
export function raiseModel(G) {
  const r = G.raise;
  if (!r) {
    return {
      open: false, stage: stageName(G), climate: climLabel(G),
      cooldown: Math.max(0, (G.flags.raiseCooldown || 0) - G.week),
      deckPrep: G.flags.deckPrep || 0,
      rounds: availableRounds(G).map((k) => {
        const R = ROUNDS[k];
        const t = traction(G, k);
        // same bands and reasons as the `raise` text view (showRaise in raise.js)
        const tm = R.mrrT && rse.tractionMrr ? rse.tractionMrr(G) : null;
        const short = tm == null ? 1 : tm / R.mrrT;
        const tone = t >= 63 && short >= 0.6 ? 'good' : t >= 52 && short >= 0.25 ? 'warn' : 'bad';
        const why = tm == null ? '' : short < 1 ? 'you have ' + money(tm) : t < 63 ? `you clear that bar, but growth is ${Math.round(growthMo(G))}%/mo and investors buy momentum` : 'you clear that bar';
        return { key: k, name: R.name, typ: R.typ, min: R.min, max: R.max, safe: !!R.safe, mrrT: R.mrrT, fair: fairPost(G, k, R.typ), read: tone === 'good' ? 'investors should be receptive' : tone === 'warn' ? 'possible, expect a grind' : 'too early, expect a lot of passes', tone, why };
      }),
    };
  }
  const R = ROUNDS[r.type];
  const closing = r.closing ? { inWeeks: r.closing.at - G.week, lead: r.closing.lead } : null;
  return {
    open: true, key: r.type, name: R.name, safe: !!R.safe,
    // on SAFE rounds the engine bumps target past max once the goal is hit
    target: Math.min(r.target, R.max), targetHit: !!R.safe && r.target > R.max, max: R.max,
    post: r.post, got: r.got, week: G.week - r.started + 1, deck: r.deck, deckStars: Math.round(r.deck / 3),
    closing,
    investors: r.list.map((e) => {
      const inv = G.inv.find((x) => x.id === e.id);
      const need = R.safe ? 2 : STEPS[inv.type];
      const retryIn = e.retryAt && e.retryAt > G.week ? e.retryAt - G.week : 0;
      const row = {
        id: inv.id, name: inv.name, bio: inv.bio || '', type: inv.type, tier1: inv.type !== 'angel' && inv.tier === 1, warm: !!inv.warm,
        step: Math.min(e.st, need), steps: need, status: e.status, note: e.note || '',
        quirk: e.st > 0 || inv.warm ? INV_QUIRKS[inv.quirk].n : '',
        retryIn, waitWeeks: e.status === 'waiting' ? Math.max(1, e.next - G.week) : 0,
        amount: e.amount || 0,
        canPitch: e.status === 'open' && !retryIn,
        sheet: null,
      };
      if (e.status === 'sheet') {
        const sh = e.sheet;
        const terms = ['valuation', 'amount'];
        if (sh.board) terms.push('board');
        if (sh.pref > 1 || sh.part) terms.push('pref');
        row.sheet = {
          amount: sh.amount, post: sh.post, pref: sh.pref, part: !!sh.part, board: !!sh.board, pool: sh.pool, expiresIn: sh.expires - G.week,
          signed: !!closing && closing.lead === e.id,
          canAccept: !closing,
          negotiable: closing ? [] : terms.filter((t) => !sh.tried.includes(t)),
        };
      }
      return row;
    }),
  };
}

// ── market: who it is for, growth experiments, inbox ────────────────────
// Only what interviews have revealed is exposed (the same cells the
// `segments` view prints); a segment's true affinity never leaves the engine.
export function marketModel(G) {
  const mk = G.mk;
  if (!mk || !Array.isArray(mk.segs)) return null;
  const served = mk.served || [];
  const cooldown = Math.max(0, (mk.cd || 0) - G.week);
  const sizeWord = (z) => (z >= 0.24 ? 'large' : z >= 0.17 ? 'medium' : 'niche');
  return {
    hasTarget: served.length > 0, served: served.map((i) => (mk.segs[i - 1] || {}).n), cooldown, interviews: G.p.interviews,
    segments: mk.segs.map((s) => {
      const isPrimary = served[0] === s.i;
      const isServed = served.includes(s.i);
      const addWhy = !served.length ? '' : isServed ? 'You already serve them' : cooldown ? `You repositioned recently: ${cooldown} more week${cooldown > 1 ? 's' : ''}` : s.talks < 3 ? 'Interview them at least 3 times first' : '';
      return {
        i: s.i, name: s.n, talks: s.talks,
        read: s.read == null ? null : sePct(s.read), readText: mkt.segRead ? mkt.segRead(s) : s.read == null ? 'no data' : sePct(s.read) + '%',
        wants: s.wants.map((w, k) => {
          if (!s.kw[k]) return null;
          const f = G.p.backlog.find((x) => x.n === w);
          return { name: w, shipped: G.p.shipped.includes(w), roadmapId: f ? f.id : null };
        }),
        pays: s.kp ? s.wtp : null,
        channel: s.kc ? (mkt.CHAN && mkt.CHAN[s.chan]) || s.chan : null,
        size: s.ks ? { pct: Math.round(s.size * 100), word: sizeWord(s.size) } : null,
        primary: isPrimary, served: isServed,
        canTarget: !isPrimary && !cooldown, targetWhy: isPrimary ? 'Already your target' : cooldown ? `You repositioned recently: ${cooldown} more week${cooldown > 1 ? 's' : ''}` : '',
        canAdd: served.length > 0 && !addWhy, addWhy,
      };
    }),
  };
}
// Growth experiments. `menu` is the list `exp <#>` indexes into; the engine
// refreshes it when the `exp` view is shown, so render that view first.
export function growthModel(G) {
  const x = G.mk && G.mk.exp;
  const E = mkt.EXPERIMENTS;
  if (!x || !E) return null;
  const name = (k) => (E[k] ? E[k].n : k);
  const slots = mkt.expSlots ? mkt.expSlots(G) : 1;
  return {
    launched: G.p.launched, slots, full: x.run.length >= slots,
    running: x.run.map((r) => ({ key: r.k, name: name(r.k), weeksLeft: Math.max(0, r.at - G.week) })),
    won: x.won.map(name), total: Object.keys(E).length,
    menu: x.menu.map((m, i) => ({ n: i + 1, key: m.k, name: name(m.k), desc: E[m.k] ? E[m.k].d : '', weeks: E[m.k] ? E[m.k].wks : 0, used: !!m.used })).filter((m) => !m.used),
    energy: energyDelta(G, 'deck'), // the engine charges an experiment like `deck`
  };
}
// Named deals (`deals`, `work <#>`, `deal <#> discount|promise|drop`). Carries only
// what the `deals` text view prints: what is in a deal's way stays unknown until a
// working session uncovers it, and how warm it is stays in the text view's words.
export function dealsModel(G) {
  const dl = G.dl;
  if (!dl || !Array.isArray(dl.list)) return null; // engine without named deals
  const segs = (G.mk && G.mk.segs) || [];
  const served = (G.mk && G.mk.served) || [];
  return {
    launched: !!G.p.launched,
    won: dl.won || 0, lost: dl.lost || 0,
    energy: energyDelta(G, 'work'),
    deals: dl.list.map((d) => {
      const b = d.blk || {};
      const seg = segs[d.seg - 1];
      return {
        id: d.id, name: d.n, segment: seg ? seg.n : '', mine: served.includes(d.seg),
        // who carries it: null = on the founder's desk; asked = the rep wants the founder at the closing meeting
        owner: ownerOf(G, d) ? ownerOf(G, d).name.split(' ')[0] : null, asked: !!(ownerOf(G, d) && d.ask >= G.week), star: !!d.star,
        stage: d.stage, weeksLeft: Math.max(0, d.due - G.week),
        discounted: !!d.disc, promised: d.prom || null, from: d.from || null,
        // `deal <#> promise` only applies to a known, still-missing feature
        canPromise: !!b.known && !b.ok && b.t === 'feat' && !G.p.shipped.includes(b.f),
      };
    }),
    promises: (dl.prom || []).map((p) => ({ name: p.n, feature: p.f, weeksLeft: Math.max(0, p.by - G.week) })),
  };
}

// Optional, expiring opportunities (`do <#>` / `skip <#>`).
export function inboxModel(G) {
  const O = mkt.OPPS || {};
  const funds = G.co.cash + (G.co.stage === 0 ? G.f.savings : 0);
  return (G.inbox || []).map((it) => {
    const c = (O[it.k] && O[it.k].c) || {};
    const focus = c.f || 0;
    let cash = 0;
    let title = (it.d && it.d.title) || it.k;
    try {
      cash = typeof c.$ === 'function' ? c.$(G, it.d) : c.$ || 0;
      if (mkt.oppTitle) title = mkt.oppTitle(G, it);
    } catch {
      /* a host-defined item the engine cannot describe: keep the fallbacks */
    }
    const why = focus > G.focus.left ? `Takes ${focus} focus; you have ${G.focus.left} left this week` : cash > funds ? 'Costs more than you have' : '';
    return { id: it.id, title, focus, cash, weeksLeft: it.exp - G.week, energy: -4 * focus * (G.f.costMult || 1), ok: !why, why };
  });
}

// ── goals / rivals ───────────────────────────────────────────────────────
export function goalsModel(G) {
  const row = (m, side) => {
    const done = G.miles[m.id] != null;
    const v = milestoneProgress(G, m);
    return { id: m.id, name: m.n, lp: m.lp, done, week: done ? G.miles[m.id] : null, frac: done ? 1 : clamp(v / m.t, 0, 1), side };
  };
  const main = MILESTONES.map((m) => row(m, false));
  const side = SIDE_MILESTONES.map((m) => row(m, true));
  const okrLp = G.okrLp || 0;
  return { main, side, okrLp, okrs: (G.st && G.st.okrs) || 0, banked: [...main, ...side].filter((m) => m.done).reduce((a, m) => a + m.lp, 0) + okrLp };
}
export function rivalsModel(G) {
  const top = rivalPressure(G);
  return {
    sector: S(G).name, quality: Math.round(G.p.quality), climate: climLabel(G),
    behind: top > G.p.quality,
    canAcquire: G.co.stage >= 3, // M&A opens at Series A
    war: warOpen(G) ? warView(G) : null, // the three counter-moves, with today's prices and odds
    rivals: G.rivals.map((r) => ({
      name: r.name, founder: r.founder, alive: r.alive, fate: r.fate || '',
      strength: Math.round(r.str), ahead: r.alive && r.str > G.p.quality, funding: r.funding, note: r.note || '',
      // `acquire <n>` counts living rivals only
      acquireIndex: r.alive ? G.rivals.filter((x) => x.alive).indexOf(r) + 1 : 0,
    })),
  };
}

// ── new game / legacy ────────────────────────────────────────────────────
export function startOptions(profile) {
  const has = (k) => profile.perks.includes(k);
  return {
    sectors: Object.entries(SECTORS).map(([k, s]) => ({
      key: k, name: s.name, blurb: s.blurb, locked: !!(s.locked && !has(s.locked)), unlockCost: s.locked ? PERKS[s.locked].cost : 0,
      price: s.arpa, unit: s.unit, mvp: s.mvp, cycle: s.cycle, churnMo: s.churn, margin: s.margin,
    })),
    backgrounds: Object.entries(BACKGROUNDS).map(([k, b]) => ({
      key: k, name: b.name, blurb: b.blurb, locked: !!(b.locked && !has(b.locked)), unlockCost: b.locked ? PERKS[b.locked].cost : 0,
      needsExit: !!(b.locked && PERKS[b.locked].needsExit),
      skills: { ...b.skills }, savings: b.savings, livingYr: b.living * 52,
    })),
  };
}
export function perkRows(profile) {
  const exited = profile.runs.some((r) => ['acquired', 'ipo', 'acquihire'].includes(r.outcome));
  return Object.entries(PERKS).map(([k, p]) => {
    const owned = profile.perks.includes(k);
    const needsExit = !!p.needsExit && !exited;
    return { key: k, name: p.n, cost: p.cost, desc: p.d, unlock: !!p.unlock, owned, needsExit, canBuy: !owned && !needsExit && profile.lp >= p.cost };
  });
}
