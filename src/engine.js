// DEFAULT ALIVE — core engine: state, commands, weekly simulation.
// Pure: exec(P, input, world) mutates P = { profile, G } and returns text.
import { SECTORS, BACKGROUNDS, FEATURES, SECTOR_FEATURES, ROLES, STAGES, MILESTONES, SIDE_MILESTONES, PERKS, ACHIEVEMENTS, FIRST, LAST, CO_A, CO_B, SMB_NAMES, ENT_NAMES, BIGCOS, MEDIA, ROUNDS, BETS } from './data.js';
import { rnd, ri, rf, pick, chance, gauss, clamp, money, parseNum, shuffle, pct } from './util.js';
import {
  S, say, story, news, later, energy, eff, xp, rep, morale, avgMorale, dept, deptOutput, hasExec, effFit, fitF, qualF, priceF, margin, tam, climF, climLabel,
  costs, revenueW, netBurnW, waterfall, runwayWeeks, growthMo, valuation, refPrice, addCash, addCust, unitN, loseCust, losePct, addLeads, recalcMrr, fitChange, qual, debt, brand, rivalPressure, fmtCust, stageName, dilute, defaultAlive, gtm, acqPrice, adoptF, earlyPool, mod, mxk,
} from './core.js';
import { recruit, interview, offer, fire, layoff, oneOnOne, allHands, hireBatch, arriveHire, teamWeekly, teamView, candLine, findPerson, personName } from './team.js';
import { genInvestors, openRound, showRaise, pitch, deck, accept, negotiate, cancelRaise, raiseWeekly, capView, paperVal, paperTick } from './raise.js';
import { EVENTS, rollEvents, fireEvent, currentEvent, resolveEvent } from './events.js';
import { sectorGeneric, sectorCatalog, featureByName, sectorQuote, launchCopy, sectorWord } from './sectors.js';
import { endRun, obituary } from './endgame.js';
import { initDeals, newDeal, dealsView, findDeal, workDeal, dealCmd, receiveDeal, dealsWeekly, dealMax, myDeals, ownerOf, contestOpen, receiveBid, bidOver } from './deals.js';
import { execWeekly, execCmd, execLine } from './exec.js';
import { status, dash, eventBlock, tip, actionsList, roadmapView, financeView, rivalsView, goalsView, helpText, legacyView, newGameMenu, milestoneProgress, whyView } from './render.js';
import { initMarket, primary, servedSegs, segBonus, wantPts, targetBonus, chanMult, marketWeekly, findSeg, sePct, segRead, setTarget, segmentsView, lossReasons, expView, expStart, expWeekly, inboxAdd, inboxWeekly, inboxView, inboxDo, okrWeekly, CHAN } from './market.js';
import { milestoneLP, mLP } from './endgame.js';
import { actsWeekly, setMotion, ladderView } from './acts.js';
import { arcsWeekly } from './arcs.js';
import { mechInit, mechWeekly, mechCmd, mechIntro } from './mech.js';
import { leakWeekly, leakCmd } from './leak.js';
import { crisisRivalGone, crisisWeekly, crisisCmd } from './crisis.js';
import { warCmd, warView, warWeekly } from './war.js';
import { casesWeekly, casesCmd } from './cases.js';
import { pickCeo as pickCeoSafe, career, carryFounder, careerOnEnd, angelCmd, angelWeekly, whatNow, backCmd, careerMail, refreshBacked, handoverCheck, doHandover, ceoDecide, ceoActs, sideLine, switchIn, empireLine, careerView, fund, findCo, checkAmbitions, ambitionsView, allLive, netWorth } from './career.js';

export const VERSION = 2;

export function newProfile(name) {
  return { name, lp: 0, lpTotal: 0, perks: [], ach: {}, runs: [], best: 0 };
}

function mkFeature(G, t) {
  const cx = 1 + Math.min(G.p.shipped.length, 40) * 0.06;
  return { id: G.p.fid++, n: t.n, cost: Math.round((t.cost * cx * 0.75) / 5) * 5, fx: t.fx, need: clamp(Math.round(gauss(G, t.base, 2.2)), 0, 10), known: 0, est: 0, done: 0 };
}
function featurePool(G) {
  const have = new Set([...G.p.backlog.map((f) => f.n), ...G.p.shipped]);
  return sectorCatalog(G.co.sector).filter((t) => !have.has(t.n));
}
function addIdea(G) {
  let pool = featurePool(G);
  if (!pool.length) {
    // late game: sequels
    const base = pick(G, sectorGeneric(G.co.sector));
    const vers = (G.p.vers = G.p.vers || {});
    let gen = (vers[base.n] || 1) + 1;
    while (G.p.backlog.some((x) => x.n === `${base.n} v${gen}`) || G.p.shipped.includes(`${base.n} v${gen}`)) gen++;
    vers[base.n] = gen;
    const f = mkFeature(G, { n: `${base.n} v${gen}`, cost: Math.round(base.cost * 1.5), fx: base.fx, base: base.base - 0.5 });
    G.p.backlog.push(f);
    return f;
  }
  const sect = pool.filter((t) => (SECTOR_FEATURES[G.co.sector] || []).includes(t));
  const t = sect.length && chance(G, 0.45) ? pick(G, sect) : pick(G, pool);
  const f = mkFeature(G, t);
  G.p.backlog.push(f);
  return f;
}

export function newRun(profile, o) {
  const s = SECTORS[o.sector];
  const b = BACKGROUNDS[o.bg];
  const G = {
    v: VERSION, rng: (o.seed | 0) || 1, id: o.seed, player: profile.name,
    week: 0, over: null, hard: !!o.hard,
    perks: profile.perks.slice(),
    f: {
      name: profile.name, bg: o.bg, skills: { ...b.skills }, xp: {}, energy: 100, savings: b.savings, living: b.living, salary: 0,
      rep: b.rep + Math.min(15, profile.runs.length * 3), stamina: b.stamina || 1, costMult: 1, lowWeeks: 0, grind: 0,
    },
    co: { name: o.name, sector: o.sector, cash: 0, stage: 0, brand: 0, lastPost: 0, office: false, crunch: false },
    cof: null,
    p: { need: s.mvp, built: 0, launched: false, launchWeek: null, quality: 30, debt: 0, fit: 0, fitCap: 0, insight: 0, interviews: 0, fitRead: null, reads: 0, mode: 'balanced', backlog: [], queue: [], cur: null, shipped: [], fid: 1 },
    b: { cust: 0, mrr: 0, price: s.arpa, ref: 1, leads: 0, ads: 0, lois: 0, pipe: [] },
    m: { margin: 0, tam: 1, viral: 0, churn: 1, conv: 1, leads: 1, hype: 0, out: 1, content: 1, adEff: 1 },
    team: [], cands: [], nid: 1,
    cap: { founder: 100, cof: 0, emp: 0, pool: 0, inv: [] },
    board: { f: 1, i: 0, ind: 0, conf: 70 },
    inv: [], raise: null, rivals: [],
    clim: { v: 0 },
    pend: [], evq: [], cd: {}, flags: {},
    focus: { max: 4, left: 4 },
    h: { mrr: [], cash: [], cust: [], val: [] },
    miles: {}, ach: {},
    st: { raised: 0, hires: 0, fired: 0, pivots: 0, passes: 0, peakVal: 0, peakMrr: 0, peakTeam: 0, profitWeeks: 0 },
    wk: null, lastW: { newC: 0, lostC: 0 },
    out: [], outbox: [], log: [], tips: true,
    inbox: [], nib: 0, okr: null, okrLp: 0, lpPaid: 0, mail: [],
  };
  resetWeek(G);
  const f = G.f;
  // perks
  if (G.perks.includes('nestegg')) f.savings += 40000;
  if (G.perks.includes('techchops')) f.skills.tech = Math.min(10, f.skills.tech + 2);
  if (G.perks.includes('closer')) f.skills.sales = Math.min(10, f.skills.sales + 2);
  if (G.perks.includes('taste')) f.skills.product = Math.min(10, f.skills.product + 2);
  if (G.perks.includes('captain')) f.skills.lead = Math.min(10, f.skills.lead + 2);
  if (G.perks.includes('pitchman')) f.skills.raise = Math.min(10, f.skills.raise + 2);
  if (G.perks.includes('marathon')) f.costMult = 0.75;
  if (G.perks.includes('known')) f.rep += 15;
  // the idea
  const adj = { consumer: -8, marketplace: -5, ai: -3, enterprise: 3 }[o.sector] || 0;
  G.p.fitCap = clamp(Math.round(gauss(G, 54, 8)) + Math.round(adj / 2), 38, 72);
  G.p.fit = clamp(ri(G, 12, 26) + (b.fitBonus || 0) + f.skills.product + adj, 5, G.p.fitCap - 8);
  initMarket(G);
  if (G.perks.includes('playbook')) for (const sg of G.mk.segs) (sg.kw[0] = true), ensureIdea(G, sg.wants[0], sg);
  initDeals(G);
  if (G.perks.includes('headstart')) G.p.built = Math.round(G.p.need * 0.5);
  for (let i = 0; i < 5; i++) addIdea(G);
  G.clim.v = clamp(gauss(G, 0.05, 0.3), -0.6, 0.7);
  if (G.hard) G.clim.v = -0.7;
  // world
  G.inv = genInvestors(G);
  const warm = (n, types) => {
    let c = 0;
    for (const i of G.inv) if (!i.warm && types.includes(i.type) && c < n) (i.warm = true), c++;
  };
  if (G.perks.includes('rolodex')) warm(3, ['angel', 'seed']);
  if (G.perks.includes('magnet')) G.co.brand += 25;
  if (G.perks.includes('warchest') && profile.runs.some((r) => ['acquired', 'ipo', 'acquihire'].includes(r.outcome))) G.co.cash += 500000;
  if (o.bg === 'insider') warm(2, ['angel']);
  if (o.bg === 'serial') warm(4, ['angel', 'seed', 'vc']);
  if (b.warmLeads) G.b.leads = b.warmLeads * s.scale;
  for (let i = 0; i < 3; i++) G.rivals.push(mkRival(G));
  if (o.cof) {
    const tech = f.skills.tech < 5;
    G.cof = { name: personName(G), role: tech ? 'tech' : 'biz', skill: ri(G, 5, 8), equity: 50, conviction: 80, salary: 0 };
    G.cap.founder = 50;
    G.cap.cof = 50;
    G.board.f = 2;
    fireEvent(G, 'split');
  }
  if (G.perks.includes('believer')) later(G, 1, 'believer', {});
  // a founder's next company starts differently
  // (a company handed to a CEO counts: you have done this before, and it is still out there)
  const handed = (o.side || []).filter((x) => !x.over);
  const prior = profile.runs.length + handed.length;
  if (prior) {
    G.nth = prior + 1;
    const lr = profile.runs[profile.runs.length - 1];
    const lh = handed[handed.length - 1];
    G.prev = lh ? { co: lh.co.name, outcome: 'handed', peakMrr: lh.b.mrr } : { co: lr.co, outcome: lr.outcome, peakMrr: lr.peakMrr || 0 };
    G.p.need = Math.round((s.mvp * 0.75) / 5) * 5; // you know which corners matter
    if (G.perks.includes('headstart')) G.p.built = Math.round(G.p.need * 0.5);
    const bank = Math.max(0, ...profile.runs.map((r) => r.netWorth || 0));
    if (bank >= 1e6) {
      G.flags.selfFund = Math.min(400000, Math.round((bank * 0.05) / 1e4) * 1e4);
      f.savings += G.flags.selfFund;
    }
    if (profile.ghost && profile.ghost.mrr && profile.ghost.mrr.length > 8) G.ghost = profile.ghost;
    else if (lh && lh.h && lh.h.mrr && lh.h.mrr.length > 8) G.ghost = { co: lh.co.name, peak: Math.max(...lh.h.mrr), mrr: lh.h.mrr.slice(0, 320).map((x) => Math.round(x)) };
    fireEvent(G, 'thesis');
    // the second time, people and money come to you: former colleagues, and a cheque from someone who made money on the last one
    const proven = (lh && (lh.team.length >= 3 || lh.b.mrr >= 10000)) || (lr && (['acquired', 'ipo', 'acquihire'].includes(lr.outcome) || (lr.peakMrr || 0) >= 10000));
    if (proven) fireEvent(G, 'alumni'), fireEvent(G, 'firstcheck');
  }
  mechInit(G);
  return G;
}
function mkRival(G) {
  let name;
  do name = pick(G, CO_A) + pick(G, CO_B);
  while (G.rivals.some((r) => r.name === name) || name.toLowerCase() === G.co.name.toLowerCase());
  return { name, founder: pick(G, FIRST) + ' ' + pick(G, LAST), str: ri(G, 14, 42), funding: ri(G, 0, 30) * 1e5, alive: true, note: '' };
}
function resetWeek(G) {
  G.wk = { story: [], codePts: 0, newC: 0, lostC: 0, acted: 0, rested: 0, support: false, lead0: G.b ? G.b.leads : 0 };
}

// ───────────────────────── focus actions ─────────────────────────
const ECOST = { work: 6, code: 6, talk: 5, sell: 7, market: 5, support: 4, recruit: 4, interview: 3, '1on1': 3, allhands: 4, network: 5, pitch: 7, deck: 4, launch: 6, apply: 5 };

const QUOTES = {
  low: ['“It\'s... fine? I forgot I signed up.”', '“Cool demo. Not sure when I\'d use it.”', '“My nephew could build this in a weekend.”', '“We tried it for a week and went back to spreadsheets.”'],
  mid: ['“I like it. I\'d be a little annoyed if it disappeared.”', '“It saves me maybe an hour a week.”', '“Pretty good. Missing a couple of things we need.”', '“We use it. Not everyone on the team does.”'],
  high: ['“If you shut this down I will personally riot.”', '“I\'ve told six people about it this month.”', '“Take my money. Seriously, can I pay annually?”', '“This is the first thing I open every morning.”'],
};
const quoteFor = (G, fit) => sectorQuote(G, fit) || pick(G, QUOTES[fit >= 70 ? 'high' : fit >= 45 ? 'mid' : 'low']);
const quote = (G) => quoteFor(G, effFit(G));
const lever = (G, d, k) => 1 + Math.min(2, deptOutput(G, d) / k);

function doCode(G) {
  const crit = chance(G, 0.08);
  const lev = lever(G, 'eng', 70);
  const solo = dept(G, 'eng').length === 0 ? 1.25 : 1; // no handoffs, no meetings
  const pts = (3 + G.f.skills.tech * 0.85) * eff(G) * (crit ? 2 : 1) * lev * solo;
  G.wk.codePts += pts;
  xp(G, 'tech', 1);
  say(G, `⌨  ${lev > 1.3 ? 'You unblock the team\'s hardest problem' : 'You put your head down and code'}. +${pts.toFixed(0)} build pts${crit ? ' — flow state, double output!' : ''}`);
}
function readFit(G, sd0) {
  const sd = sd0 || (G.perks.includes('scars') ? 4 : 7);
  const truth = G.p.fit + G.mk.bonus;
  const r = clamp(truth + gauss(G, 0, sd), 0, 100);
  const a = Math.max(0.3, 1 / (G.p.reads + 1));
  // what really changed since the last read shows up at once; only the measurement error is averaged out
  if (G.p.fitRead != null && G.p.readAt != null) G.p.fitRead = clamp(G.p.fitRead + (truth - G.p.readAt), 0, 100);
  G.p.fitRead = G.p.fitRead == null ? r : G.p.fitRead * (1 - a) + r * a;
  G.p.readAt = truth;
  G.p.reads++;
}
function ensureIdea(G, name, seg) {
  if (G.p.shipped.includes(name)) return null;
  let f = G.p.backlog.find((x) => x.n === name);
  if (!f) {
    const t = featureByName(G.co.sector, name);
    if (!t) return null;
    f = mkFeature(G, t);
    G.p.backlog.push(f);
  }
  f.need = Math.max(f.need, 6);
  f.known = 2;
  f.est = f.need;
  if (seg) f.seg = seg.i;
  return f;
}
function dealIdeas(G) {
  for (const d of G.dl.list) if (d.blk.t === 'feat' && d.blk.known && !d.blk.ok) ensureIdea(G, d.blk.f, null);
  for (const p of G.dl.prom) ensureIdea(G, p.f, null);
  for (const d of G.dl.list) if (d.prom) ensureIdea(G, d.prom, null);
}
function doTalk(G, seg) {
  const mk = G.mk;
  if (!seg) seg = primary(G) || mk.segs.slice().sort((x, y) => x.talks - y.talks || x.i - y.i)[0];
  const n = ri(G, 2, 4);
  G.p.interviews += n;
  seg.talks += n;
  G.p.insight += 1 + G.f.skills.product * 0.15;
  fitChange(G, ((0.12 + G.f.skills.product * 0.03) * eff(G)) / (1 + G.p.interviews / 60));
  const truth = clamp(G.p.fit + segBonus(G, seg), 0, 100);
  const sd = (G.perks.includes('scars') ? 5 : 9) / Math.sqrt(1 + seg.talks / 10);
  const r = clamp(truth + gauss(G, 0, sd), 0, 100);
  const was = seg.read;
  const wgt = was == null ? 1 : Math.max(0.3, n / seg.talks);
  seg.read = was == null ? r : was * (1 - wgt) + r * wgt;
  seg.readAt = truth;
  readFit(G);
  xp(G, 'product', 1);
  say(G, `🗣  ${n} interviews with ${seg.n}. ${quoteFor(G, truth)} → PMF read ${segRead(seg)} “very disappointed”${was != null ? ` (was ${sePct(was)}%)` : ''}`);
  if (G.p.launched && (G.p.capIv || 0) < 6) {
    G.p.ivCap = (G.p.ivCap || 0) + n;
    if (G.p.ivCap >= 12) {
      G.p.ivCap -= 12;
      G.p.capIv = (G.p.capIv || 0) + 1;
      G.p.fitCap += 1;
      say(G, `   · You now understand these customers better than they understand themselves — the ceiling on how good this product can get for them just rose.`);
    }
  }
  const learned = [];
  const pr = 0.36 + G.f.skills.product * 0.025;
  const wi = seg.kw.indexOf(false);
  // the third conversation without an answer always gets one
  if (wi >= 0 && (chance(G, pr + (wi === 0 ? 0.14 : -0.04)) || (seg.dry || 0) >= 2)) {
    seg.kw[wi] = true;
    seg.dry = 0;
    const f = ensureIdea(G, seg.wants[wi], seg);
    learned.push(`MUST-HAVE for them: “${seg.wants[wi]}”${f ? ` (roadmap #${f.id})` : ' ✔ shipped'}`);
  } else if (wi >= 0) {
    seg.dry = (seg.dry || 0) + 1;
    learned.push(`they circle around a ${wi === 0 ? '' : 'second '}thing they can't quite name yet — ${seg.dry >= 2 ? 'the next conversation will get it out of them' : 'another conversation or two will'}`);
  }
  // needs move on: once a served segment has everything it first asked for, more listening surfaces what it wants next
  if (G.p.launched && wi < 0 && G.mk.served.includes(seg.i) && seg.wants.length < 5 && seg.wants.every((w) => G.p.shipped.includes(w)) && seg.talks - (seg.deepAt || 0) >= 5 && chance(G, pr + 0.2)) {
    const last = seg.wants[seg.wants.length - 1];
    const takenW = new Set(G.mk.segs.flatMap((x) => x.wants));
    const pool = featurePool(G).filter((t) => !takenW.has(t.n) && t.fx !== 'ent');
    const inBack = G.p.backlog.filter((f) => !f.bet && !takenW.has(f.n) && f.need >= 4);
    let f = null;
    if (inBack.length && chance(G, 0.5)) f = pick(G, inBack);
    else if (pool.length) (f = mkFeature(G, pick(G, pool))), G.p.backlog.push(f);
    else {
      const base = [...FEATURES, ...(SECTOR_FEATURES[G.co.sector] || [])].find((t) => t.n === seg.wants[0]) || pick(G, FEATURES);
      let gen = 2;
      while (G.p.backlog.some((x) => x.n === `${base.n} v${gen}`) || G.p.shipped.includes(`${base.n} v${gen}`)) gen++;
      f = mkFeature(G, { n: `${base.n} v${gen}`, cost: Math.round(base.cost * 1.5), fx: base.fx, base: base.base });
      G.p.backlog.push(f);
    }
    f.need = Math.max(f.need, 7);
    f.known = 2;
    f.est = f.need;
    f.seg = seg.i;
    seg.wants.push(f.n);
    seg.kw.push(true);
    seg.deepAt = seg.talks;
    learned.push(`their needs have moved on — now that they have “${last}”, the thing they keep circling back to is “${f.n}”: a new MUST-HAVE (roadmap #${f.id})`);
  }
  if (!seg.kp && chance(G, pr)) (seg.kp = true), learned.push(`they'd pay ~${seg.wtp}× list price`);
  if (!seg.kc && chance(G, pr)) (seg.kc = true), learned.push(`they find tools via ${CHAN[seg.chan]}`);
  if (!seg.ks && chance(G, pr)) (seg.ks = true), learned.push(`${seg.size >= 0.24 ? 'large' : seg.size >= 0.17 ? 'medium' : 'niche'} segment (${Math.round(seg.size * 100)}% of the market)`);
  if (learned.length) say(G, `   · learned: ${learned.join(' · ')}`);
  const unknown = shuffle(G, G.p.backlog.filter((f) => f.known < 2)).slice(0, 1);
  for (const f of unknown) {
    f.known++;
    f.est = f.known === 2 ? f.need : clamp(f.need + ri(G, -2, 2), 0, 10);
    const st = '★'.repeat(Math.round(f.est / 2)) + '☆'.repeat(5 - Math.round(f.est / 2));
    say(G, `   · on “${f.n}” (#${f.id}): ${f.est >= 7 ? 'eyes light up' : f.est >= 4 ? 'polite interest' : 'shrugs'} — general demand ${st}${f.known === 1 ? ' (rough)' : ' (confirmed)'}`);
  }
  if (chance(G, 0.3) || G.p.backlog.length < 3) {
    const f = addIdea(G);
    say(G, `   · new idea: “${f.n}” added to the roadmap (#${f.id}).`);
  }
  if (!G.p.launched && chance(G, 0.4)) {
    addLeads(G, ri(G, 1, 2) * S(G).scale);
    say(G, `   · one of them wants to know the moment it launches. (waitlist +)`);
  }
  if (!primary(G) && G.p.interviews >= 8 && !G.flags.tgtHint) {
    G.flags.tgtHint = true;
    say(G, `   💡 Different kinds of customers react very differently. 'segments' shows what you've learned; 'talk <#>' digs into one; 'target <#>' commits to it.`);
  }
  if (G.p.fit >= G.p.fitCap - 4 && G.p.interviews >= 12 && primary(G) && segBonus(G, primary(G)) < 8) say(G, `   · A nagging pattern: this crowd LIKES it, nobody NEEDS it. Try another segment — or a 'pivot'.`);
}
function doSell(G) {
  const s = S(G);
  const sk = G.f.skills.sales;
  xp(G, 'sales', 1);
  if (!G.p.launched) {
    const p = 0.18 + sk * 0.05 + G.p.fit / 300;
    if (chance(G, p * eff(G))) {
      G.b.lois++;
      addLeads(G, 1 * s.scale);
      say(G, `🤝 You pitch a mockup to ${pick(G, G.co.sector === 'enterprise' ? ENT_NAMES : SMB_NAMES)}. They sign a letter of intent! (${G.b.lois} LOIs — proof for investors, and likely first customers.)`);
    } else say(G, `🤝 You pitch a mockup. “Interesting — ping us when it's real.” (waitlist +)`), addLeads(G, 0.6 * s.scale);
    return;
  }
  const conv = baseConv(G);
  // the founder's own calls matter less once a sales team works the same list, and the best leads go first
  const reps = G.team.filter((e) => e.role === 'sales' || e.role === 'vpsales').length;
  const again = G.wk.sells || 0;
  G.wk.sells = again + 1;
  const crowd = (1 / (1 + reps * 0.4)) * Math.pow(0.65, again);
  const tries = (4 + sk) * s.scale * eff(G) * lever(G, 'sales', 45) * (G.mk.vol || 1) * (0.25 + 0.75 * adoptF(G)) * crowd;
  const used = Math.min(G.b.leads, tries);
  // early customers buy from the founder, not the product
  const founderLed = 1 + 0.6 * clamp(1 - G.b.cust / (150 * s.scale), 0, 1);
  const rate = clamp((conv * 4 * Math.sqrt(chanMult(G, 'sales')) + sk * 0.022) * founderLed * gtm(G, 'sell') * ((G.flags.handSell || 0) > G.week ? 2 : 1), 0.03, 0.8);
  let won = used * rate;
  let msg = '';
  if (used < tries) {
    const cold = (tries - used) * 0.5;
    won += cold * rate * 0.5;
    addLeads(G, cold * 0.5);
    msg = " (pipeline is thin — mostly cold calls; 'market' or experiments fill it)";
  }
  G.b.leads -= used;
  const n = prob(G, won);
  if (n > 0) {
    if (s.cycle > 1) {
      G.b.pipe.push({ n, at: G.week + Math.max(1, Math.round(s.cycle / 2)) });
      say(G, `📞 You work the phones. ${n} deal${n > 1 ? 's' : ''} verbally committed — contracts in ~${Math.max(1, Math.round(s.cycle / 2))}w.${msg}`);
    } else {
      addCust(G, n);
      recalcMrr(G);
      say(G, `📞 You sell. Closed ${fmtCust(G, n)} new ${unitN(G, n)} (+${money(n * G.b.price)} MRR).${msg}${reps >= 2 && !G.flags.sellTold ? ((G.flags.sellTold = 1), ` (With ${reps} people in sales working the same list, your own calls add less than they used to — and a second day of calls in the same week less again.)`) : ''}`);
    }
  } else say(G, `📞 You sell all day. Nothing closed — ${lossReasons(G).list[0] || '“maybe next quarter”'}.${msg}`);
  // prospecting sometimes surfaces a bigger, named opportunity
  if (G.dl.list.length < dealMax(G) && chance(G, 0.22 + sk * 0.025)) {
    const d = newDeal(G, 'outbound');
    say(G, `   …and a bigger fish bites: ${d.n} wants a proper demo (${fmtCust(G, d.size)} ${unitN(G, d.size)} if it lands) → ${ownerOf(G, d) ? `${ownerOf(G, d).name.split(' ')[0]} takes it from here ('deals')` : `'work ${d.id}'`}`);
    G.dl.seen = true;
  }
}
// the same audience hears you a second and third time in one week: each further push lands softer
const mktFatigue = (G) => 1 / (1 + 0.45 * (G.wk.mkt || 0));
function doMarket(G) {
  const s = S(G);
  const crit = chance(G, 0.1);
  brand(G, (6 + G.f.skills.product * 0.8 + G.f.skills.sales * 0.4) * (crit ? 3 : 1));
  const l = (3 + G.f.skills.product * 0.5 + Math.sqrt(G.co.brand) * 0.25) * s.scale * Math.pow(fitF(G), 0.3) * eff(G) * (crit ? 4 : 1) * Math.sqrt(chanMult(G, 'content')) * lever(G, 'marketing', 45) * gtm(G, 'market') * (0.25 + 0.75 * adoptF(G)) * mktFatigue(G);
  G.wk.mkt = (G.wk.mkt || 0) + 1;
  addLeads(G, l);
  say(G, crit ? `📣 Your post hits the front page of ${MEDIA.forum}! +${fmtCust(G, l)} leads, brand way up.` : `📣 You write, post, and work the community. +${fmtCust(G, l)} leads.`);
  xp(G, 'product', 0.5);
  xp(G, 'sales', 0.5);
}
function doSupport(G) {
  G.wk.support = true;
  G.p.insight += 1;
  qual(G, 1);
  fitChange(G, 0.3);
  readFit(G);
  let f = G.p.backlog.filter((x) => x.known < 2)[0];
  const pseg = primary(G);
  if (pseg && pseg.kw.includes(false) && chance(G, 0.5)) {
    const wi = pseg.kw.indexOf(false);
    pseg.kw[wi] = true;
    f = ensureIdea(G, pseg.wants[wi], pseg) || f;
  }
  if (f) {
    f.known = 2;
    f.est = f.need;
  }
  say(G, `🎧 You answer every ticket yourself. Churn will be lower this week.${f ? ` Repeated theme: “${f.n}” — demand ${'★'.repeat(Math.round(f.need / 2)) || 'none'} (confirmed).` : ''} ${quote(G)}`);
}
function doNetwork(G) {
  rep(G, 0.5);
  xp(G, 'raise', 1);
  const r = rnd(G);
  const cold = G.inv.filter((i) => !i.warm && (G.co.stage <= 1 ? ['angel', 'seed'].includes(i.type) : G.co.stage <= 3 ? ['seed', 'vc'].includes(i.type) : ['vc', 'growth'].includes(i.type)));
  if (r < 0.32 && cold.length) {
    const i = pick(G, cold);
    i.warm = true;
    say(G, `🍸 At a founder dinner you hit it off with ${i.name}${i.bio ? ' (' + i.bio + ')' : ''}. “Send me your deck when you raise.” (warm intro)`);
  } else if (r < 0.52) {
    const need = !G.team.some((e) => e.role === 'eng') && G.f.skills.tech < 5 ? 'eng' : pick(G, ['eng', 'eng', 'sales', 'marketing', 'design']);
    const [c] = recruit(G, need, true).slice(0, 1);
    G.cands = G.cands.filter((x) => x === c || x.id < c.id);
    c.skill = Math.min(10, c.skill + 1);
    c.shown = Math.min(10, c.shown + 1);
    c.lo = Math.min(10, c.lo + 1);
    c.hi = Math.min(10, c.hi + 1);
    say(G, `🍸 A friend-of-a-friend is looking for their next thing:`);
    say(G, candLine(G, c));
  } else if (r < 0.7) {
    const l = ri(G, 2, 5) * S(G).scale;
    addLeads(G, l);
    if (!G.p.launched && chance(G, 0.4)) G.b.lois++;
    say(G, `🍸 Coffee with an industry contact turns into ${fmtCust(G, l)} customer intros${!G.p.launched ? ' for the waitlist' : ''}.`);
  } else if (r < 0.8 && !G.cof && G.week < 80 && !G.flags.cofMet) {
    G.flags.cofMet = true;
    fireEvent(G, 'cofmeet');
    say(G, `🍸 You meet someone remarkable tonight...`);
  } else if (r < 0.9) {
    G.p.insight += 2;
    energy(G, 4);
    say(G, `🍸 A founder two years ahead of you spends an hour telling you everything they got wrong. Priceless. (+insight)`);
  } else say(G, `🍸 Warm beer, name tags, a panel on “synergy.” Nothing useful tonight.`);
}
function doLaunch(G) {
  const s = S(G);
  const re = G.p.launched;
  let luck = clamp(gauss(G, 1, 0.45), 0.35, 2.6);
  // a relaunch by a company people already know never lands on page two
  if (re) luck = Math.max(luck, 0.85 + Math.min(0.9, G.co.brand / 900) + (G.p.quality - 60) / 120);
  const size = (22 + G.p.quality * 0.6 + Math.sqrt(G.co.brand) * 3 + G.b.lois * 4) * s.scale * luck * Math.pow(fitF(G), 0.5);
  if (!re) {
    G.p.launched = true;
    G.p.launchWeek = G.week;
    const loiC = prob(G, G.b.lois * 0.6 * Math.min(1, s.scale * 2 + 0.2));
    if (loiC > 0) addCust(G, loiC);
    const wl = prob(G, G.b.leads * 0.3);
    addCust(G, wl);
    G.b.leads *= 0.5;
    recalcMrr(G);
    G.b.lois = 0;
  } else {
    G.flags.canRelaunch = false;
    G.flags.shipSince = 0;
  }
  G.flags.lastLaunch = G.week;
  addLeads(G, size * (G.perks.includes('magnet') ? 2 : 1));
  brand(G, 20 * luck);
  const lc = launchCopy(G, luck, re) || {};
  const rank = lc.rank || (luck > 1.7 ? '#1 Product of the Day' : luck > 1.2 ? '#3 Product of the Day' : luck > 0.8 ? 'a respectable #9' : 'page two. Crickets');
  say(G, lc.line || `🚀 ${re ? 'RELAUNCH' : 'LAUNCH DAY'}. You post ${G.co.name} on ${MEDIA.launch} and refresh the page 400 times. Result: ${rank}.`);
  say(G, `   +${fmtCust(G, size)} leads flooding in${!re && G.b.cust ? `, and ${fmtCust(G, G.b.cust)} ${s.unit} from your waitlist & LOIs signed up on day one (MRR ${money(G.b.mrr)})` : ''}.`);
  if (!re) {
    say(G, `   The product is live. New actions unlocked: sell, market, support, price, ads, roadmap/build.`);
    news(G, lc.news || `🚀 ${G.co.name} launches (${s.name}) — ${rank} on ${MEDIA.launch}`, 'launch');
  }
  energy(G, 8);
  morale(G, 6);
}
function doApply(G) {
  G.flags.applied = G.week + 2;
  later(G, 2, 'accel', {});
  say(G, `📝 You fill out the ${MEDIA.accel} application. “Describe what your company does in 50 characters.” Decision in 2 weeks.`);
}

function prob(G, x) {
  // probabilistic rounding
  const f = Math.floor(x);
  return f + (chance(G, x - f) ? 1 : 0);
}
function baseConv(G) {
  const compF = 1 - clamp((rivalPressure(G) - G.p.quality) / 130, 0, 0.35);
  return clamp(0.02 * fitF(G) * qualF(G) * priceF(G) * G.m.conv * compF * mxk(G, 'conv') * mod(G, 'conv'), 0.002, 0.09);
}

// ───────────────────────── build ─────────────────────────
function shipBet(G, f) {
  const b = BETS[f.bet];
  const m = G.m;
  G.p.backlog = G.p.backlog.filter((x) => x !== f);
  G.p.shipped.push(f.n);
  debt(G, Math.min(14, f.cost / 16) * { ship: 1.6, balanced: 1, craft: 0.4 }[G.p.mode]);
  const k = f.need >= 6 ? 1 : f.need >= 4 ? 0.5 : 0;
  if (!k) {
    morale(G, -6);
    return story(G, `🎲 BIG BET FLOPPED — “${f.n}” shipped and customers shrug. Months of engineering for a feature page nobody opens.${G.team.length ? ' The team is deflated.' : ''} (Demand was knowable: 'talk' before you build.)`);
  }
  G.p.fitCap += 5 * k;
  fitChange(G, 4 * k);
  G.flags.betWins = (G.flags.betWins || 0) + k;
  ({
    enterprise: () => ((G.b.ref = Math.min(3.5, G.b.ref * (1 + 0.25 * k))), (m.conv = Math.min(1.5, m.conv * (1 + 0.05 * k)))),
    platform: () => ((m.tam = Math.min(3, m.tam * (1 + 0.4 * k))), (m.churn = Math.max(0.55, m.churn * (1 - 0.1 * k)))),
    copilot: () => (fitChange(G, 5 * k), (m.hype = Math.min(0.45, m.hype + 0.1 * k))),
    second: () => (G.b.ref = Math.min(3.5, G.b.ref * (1 + 0.2 * k))),
    selfserve: () => ((m.conv = Math.min(1.5, m.conv * (1 + 0.15 * k))), (m.leads = Math.min(1.8, m.leads * (1 + 0.1 * k)))),
    mobile: () => ((m.churn = Math.max(0.55, m.churn * (1 - 0.15 * k))), (m.viral = Math.min(S(G).viral, m.viral + S(G).viral * 0.3 * k))),
  })[f.bet]();
  recalcMrr(G);
  brand(G, 18 * k);
  morale(G, 6 * k);
  if (k === 1) news(G, `🎲 ${G.co.name} ships “${f.n}” — and it lands`);
  story(G, k === 1 ? `🎲 BIG BET PAID OFF — “${f.n}”: ${b.w}. The ceiling on this product just moved.` : `🎲 “${f.n}” shipped to a lukewarm reception: some customers use it, most don't. Half the upside, all of the cost.`);
}
function betWeekly(G) {
  if (!G.p.launched || ((G.act || 1) < 2 && G.co.stage < 2 && G.b.mrr < 15000) || (G.flags.betAt || 0) > G.week) return;
  if (G.p.backlog.filter((f) => f.bet).length >= 2) return;
  const have = new Set([...G.p.backlog.map((f) => f.n), ...G.p.shipped]);
  let keys = Object.keys(BETS).filter((k) => !have.has(BETS[k].n));
  let gen = '';
  if (!keys.length && G.co.stage >= 3) (gen = ' II'), (keys = Object.keys(BETS).filter((k) => !have.has(BETS[k].n + gen)));
  if (!keys.length) return;
  const k = pick(G, keys);
  // a bet is always months of the whole team's work, however big the team has become
  const cap = G.lastW && G.lastW.build ? G.lastW.build.total : 0;
  const f = mkFeature(G, { n: BETS[k].n + gen, cost: BETS[k].cost, fx: 'bet', base: gen ? 5.2 : 5.6 });
  f.cost = Math.max(f.cost, Math.round((cap * (gen ? 9 : 7)) / 10) * 10);
  f.bet = k;
  G.p.backlog.push(f);
  G.flags.betAt = G.week + 10;
  story(G, `🎲 A bigger idea is on the table: “${f.n}” (roadmap #${f.id}) — a multi-month bet. ${BETS[k].d} Nobody knows yet whether customers want it: 'talk' to find out before you commit the team.`);
}
function shipFeature(G, f) {
  if (f.bet) return shipBet(G, f);
  G.p.backlog = G.p.backlog.filter((x) => x !== f);
  G.p.shipped.push(f.n);
  const ins = 1 + Math.min(G.p.insight, 25) * 0.02;
  const room = clamp((G.p.fitCap - G.p.fit) / 35, 0.12, 1);
  const gain = ((f.need - 2) * 0.5 * ins + (f.fx === 'fit' ? 1 : 0)) * (f.need > 2 ? room : 1);
  const before = G.p.fit;
  fitChange(G, gain);
  const m = G.m;
  switch (f.fx) {
    case 'churn': m.churn = Math.max(0.6, m.churn * 0.94); break;
    case 'viral': m.viral = Math.min(S(G).viral * 0.9, m.viral + S(G).viral * 0.18); break;
    case 'arpa': G.b.ref = Math.min(3, G.b.ref * 1.12); break;
    case 'ent': m.conv = Math.min(1.4, m.conv * 1.05); break;
    case 'quality': qual(G, 8); break;
    case 'hype': m.hype = Math.min(0.4, m.hype + 0.07); break;
    case 'conv': m.conv = Math.min(1.4, m.conv * 1.06); break;
    case 'leads': m.leads = Math.min(1.6, m.leads * 1.08); break;
    case 'tam': m.tam = Math.min(2.5, m.tam * 1.2); break;
    case 'margin': m.margin = Math.min(0.25, m.margin + 0.05); break;
  }
  debt(G, Math.min(12, f.cost / 15) * { ship: 1.6, balanced: 1, craft: 0.4 }[G.p.mode]);
  qual(G, { ship: -1.5, balanced: 0.5, craft: 2.5 }[G.p.mode]);
  G.flags.shipSince = (G.flags.shipSince || 0) + 1;
  if (G.p.launched && G.flags.shipSince >= 4 && G.week - (G.flags.lastLaunch || 0) >= 26 && !G.flags.canRelaunch) {
    G.flags.canRelaunch = true;
    story(G, `🔓 You've shipped enough since launch to RELAUNCH: 'launch' again (1 focus) for a second wave of attention and leads.`);
  }
  let react = f.need >= 7 ? 'Users are thrilled — this is what they wanted.' : f.need >= 4 ? 'A solid, appreciated improvement.' : 'Crickets. Nobody asked for this.';
  const fans = G.mk.segs.filter((x) => x.wants.includes(f.n));
  for (const x of fans) x.kw[x.wants.indexOf(f.n)] = true;
  const sv = fans.filter((x) => G.mk.served.includes(x.i));
  if (/ v\d+$/.test(f.n) && f.need >= 5 && (G.p.capUp || 0) < 12) {
    G.p.capUp = (G.p.capUp || 0) + 1.5;
    G.p.fitCap += 1.5;
    react += ' Depth like this raises the ceiling on what the product can be.';
  }
  if (sv.length) {
    // the jump lands the week it ships, weighted by how much of your customer base wanted it
    const i0 = G.p.shipped.lastIndexOf(f.n);
    const t1 = targetBonus(G);
    if (i0 >= 0) G.p.shipped.splice(i0, 1);
    const t0 = targetBonus(G);
    if (i0 >= 0) G.p.shipped.splice(i0, 0, f.n);
    const jump = Math.max(0, t1 - t0);
    G.mk.bonus += jump;
    react = `🎯 A must-have for ${sv.map((x) => x.n).join(' & ')} — PMF +${Math.max(1, Math.round(jump * 0.6))} points${G.mk.served.length > sv.length ? ` (it matters to ${sv.length} of your ${G.mk.served.length} target segments)` : ''}.`;
  }
  else if (fans.length) react += ` (${fans.map((x) => x.n).join(' & ')} would love this — you're not targeting them.)`;
  G.wk.fitGain = (G.wk.fitGain || 0) + gain;
  const capped = before + gain > G.p.fitCap + 0.5 ? ' (PMF is near this idea\'s ceiling.)' : '';
  story(G, `🚢 Shipped “${f.n}”. ${react}${f.fx === 'arpa' ? ' Customers now see more value — room to raise price.' : ''}${capped}`);
}
// Nothing queued: the builders pick up the most-asked-for thing they know of (never a big bet — that's the founder's call).
function autoPick(G) {
  const c = G.p.backlog.filter((f) => !f.bet);
  if (!c.length) return null;
  const f = c.slice().sort((x, y) => (y.known ? y.est : 3.5) - (x.known ? x.est : 3.5) || x.cost - y.cost)[0];
  // nothing customers are known to want: the team tidies up instead of building a feature nobody asked for
  if (f.known && f.est < 5) {
    if ((G.flags.idleSaid || 0) + 6 <= G.week) (G.flags.idleSaid = G.week), story(G, `🛠  Nothing is queued, and nothing on the roadmap is known to be wanted (the best, “${f.n}”, rates ${f.est}/10), so engineering is fixing bugs and paying down debt instead. 'talk' or 'support' surfaces what customers want next; 'build <#>' overrides.`);
    return null;
  }
  story(G, `🛠  Nothing was queued, so engineering picked up “${f.n}” next${f.known ? ` (customers rate it ${f.est}/10)` : ` (nobody has asked customers about it yet)`}. Your call: 'build <#> <#> …' sets the order.`);
  return f.id;
}
function applyBuild(G, pts) {
  const p = G.p;
  if (p.built < p.need) {
    p.built = Math.min(p.need, p.built + pts);
    if (p.built >= p.need) {
      debt(G, { ship: 22, balanced: 12, craft: 5 }[p.mode]);
      p.quality = { ship: 31, balanced: 42, craft: 54 }[p.mode] + Math.min(8, dept(G, 'eng').filter((e) => e.role === 'design').length * 4);
      story(G, `🎉 The MVP works end to end. It's ugly and it's yours. → 'launch' when ready.`);
    }
    return;
  }
  if (p.cur === 'refactor') {
    // a bigger team has a bigger codebase to clean: the weekly pay-down grows with the square root of the effort, not with headcount
    debt(G, -Math.min(pts / 4.5, 3 + 0.5 * Math.sqrt(pts)));
    if (p.debt <= 1) {
      story(G, 'The codebase is clean. Refactor complete.');
      p.cur = p.queue.shift() ?? null;
    }
    return;
  }
  if (p.cur === 'polish') {
    qual(G, Math.min(pts / 7, 2 + 0.35 * Math.sqrt(pts)));
    if (p.quality >= 96) {
      story(G, 'The product is polished to a mirror shine.');
      p.cur = p.queue.shift() ?? null;
    }
    return;
  }
  let f = p.backlog.find((x) => x.id === p.cur);
  if (!f && pts > 0 && p.launched) {
    p.cur = autoPick(G);
    f = p.backlog.find((x) => x.id === p.cur);
  }
  if (!f) {
    p.cur = null;
    if (pts > 0) {
      qual(G, pts / 30);
      debt(G, -pts / 22);
      G.wk.idle = true;
    }
    return;
  }
  f.done += pts;
  let guard = 0;
  while (f && f.done >= f.cost && guard++ < 5) {
    const left = f.done - f.cost;
    shipFeature(G, f);
    let next = p.queue.shift();
    while (next != null && typeof next === 'number' && !p.backlog.find((x) => x.id === next)) next = p.queue.shift();
    p.cur = next ?? autoPick(G);
    f = typeof p.cur === 'number' ? p.backlog.find((x) => x.id === p.cur) : null;
    if (f) f.done += left;
  }
}

// ───────────────────────── world tick ─────────────────────────
function worldTick(G, world) {
  const before = climLabel(G);
  const shared = world && typeof world.clim === 'number' && !G.hard;
  if (shared) G.clim.v = clamp(world.clim, -1, 1);
  else G.clim.v = clamp(G.clim.v + gauss(G, 0, 0.045) - G.clim.v * 0.012, -1, 1);
  if (!shared && chance(G, 0.012)) {
    if (chance(G, 0.55)) {
      G.clim.v = clamp(G.clim.v - rf(G, 0.4, 0.7), -1, 1);
      story(G, `📉 MARKETS: ${pick(G, ['Rate hikes spook investors.', 'A famous unicorn implodes; VCs freeze.', 'Tech stocks shed 30% in a month.', 'LPs pull back. Funds stop deploying.'])} Funding climate → ${climLabel(G)}.`);
    } else {
      G.clim.v = clamp(G.clim.v + rf(G, 0.3, 0.6), -1, 1);
      story(G, `📈 MARKETS: ${pick(G, ['A blockbuster IPO reopens the window.', 'Mega-funds announce record raises.', 'FOMO is back. Term sheets in 48 hours.'])} Funding climate → ${climLabel(G)}.`);
    }
  } else if (before !== climLabel(G)) story(G, `${shared && Math.abs(G.clim.v) > 0.5 ? '📰 MARKETS: ' : ''}Funding climate shifts: ${before} → ${climLabel(G)}.`);
  if (G.clim.v < -0.55) G.flags.sawWinter = true;
  for (const r of G.rivals) {
    if (!r.alive) continue;
    // success attracts competition: the more revenue you prove is there, the harder the best-funded rivals come for it
    const heat = G.b.mrr > 20000 ? clamp(Math.log10(G.b.mrr / 20000) * 0.75, 0, 1.4) * (r.str >= rivalPressure(G) - 12 ? 1 : 0.4) : 0;
    const up = rf(G, -0.1, 0.55) + Math.min(r.funding / 5e7, 0.5) + heat;
    // the last points are the hard ones: above 78 a rival's gains shrink, and they slip back a little every week nobody is watching
    r.str = clamp(r.str + (up > 0 && r.str > 78 ? up * clamp(1 - (r.str - 78) / 16, 0.12, 1) : up) - (r.str > 88 ? 0.12 : 0), 5, 97);
    if (r.str - G.p.quality >= 8 && (G.flags.outshipAt || -99) < G.week - 20 && G.p.launched && G.b.mrr > 20000) {
      G.flags.outshipAt = G.week;
      story(G, `⚔ ${r.name} has caught up — and passed you. Their product (strength ${Math.round(r.str)}) now beats yours on quality (${Math.round(G.p.quality)}): prospects notice in every bake-off, and your win rate is sliding. ('rivals', 'build polish'${G.b.mrr >= 60000 || G.co.stage >= 3 ? `, 'rival' for what else you can do about it` : ''}${G.co.stage >= 3 ? `, 'acquire'` : ''})`);
    }
    if (r.owned) {
      if (chance(G, 0.012)) story(G, `📰 ${r.owned} ${pick(G, [`bundles ${r.name} into its suite for free. Procurement teams love free.`, `puts ${r.name} on every one of its sales reps' price lists.`, `reorganizes; half of ${r.name}'s founding team quietly leaves.`])}`), (r.str = clamp(r.str + ri(G, -5, 6), 5, 97));
    } else if (chance(G, 0.014 * climF(G))) {
      const amt = Math.round((r.funding * rf(G, 1.5, 4) + rf(G, 1e6, 6e6)) / 1e5) * 1e5;
      r.funding += amt;
      r.str = clamp(r.str + 6, 5, 95);
      r.note = `raised ${money(amt)} in week ${G.week}`;
      story(G, `📰 Rival ${r.name} raises ${money(amt)}. ${pick(G, ['Their founder posts a thread about “humility.”', 'They are hiring aggressively.', 'Your investors forward you the article. “Thoughts?”'])}`);
    } else if (chance(G, 0.004 + (r.str < 25 ? 0.006 : 0))) {
      r.alive = false;
      r.fate = `ran out of money, week ${G.week}`;
      story(G, `📰 Rival ${r.name} is shutting down. Their customers are suddenly shopping around.`);
      if (G.p.launched) addLeads(G, 25 * S(G).scale);
    } else if (chance(G, 0.003) && r.str > 40) {
      const b = pick(G, BIGCOS);
      r.str = clamp(r.str + 14, 5, 95);
      r.funding += 5e7;
      r.note = `acquired by ${b}`;
      r.owned = b;
      story(G, `📰 ${b} acquires rival ${r.name}. They now have infinite money and a slower roadmap.`);
    }
  }
  if (G.rivals.filter((r) => r.alive).length < 2 && chance(G, 0.05)) {
    const r = mkRival(G);
    r.str = ri(G, 20, 40) + G.co.stage * 4;
    G.rivals.push(r);
    story(G, `📰 New competitor: ${r.name} launches in your space, founded by ${r.founder}.`);
  }
  if (G.rivals.length > 7) G.rivals = G.rivals.filter((r) => r.alive).concat(G.rivals.filter((r) => !r.alive).slice(-2));
}

function processPending(G) {
  const due = G.pend.filter((p) => p.at <= G.week);
  G.pend = G.pend.filter((p) => p.at > G.week);
  let hires = 0;
  for (const p of due) {
    switch (p.k) {
      case 'ev':
        fireEvent(G, p.d.id, p.d.data);
        break;
      case 'hire':
        arriveHire(G, p.d.role);
        hires++;
        break;
      case 'cash':
        addCash(G, p.d.amt);
        story(G, `${p.d.why}: ${money(p.d.amt)}.`);
        break;
      case 'note':
        story(G, p.d.text);
        if (p.d.morale) morale(G, p.d.morale);
        if (p.d.conf) G.board.conf = clamp(G.board.conf + p.d.conf, 0, 100);
        break;
      case 'banker': {
        G.flags.banker = 0;
        const hot = growthMo(G) > 8 ? 1.25 : 1;
        if (p.d && p.d.second) {
          // the bidder who lost the process, a little lower than the winner was
          const other = pick(G, BIGCOS.filter((c) => c !== p.d.was));
          fireEvent(G, 'acqoffer', { co: other, was: p.d.was, price: p.d.price, banker: true, second: true });
          break;
        }
        fireEvent(G, 'acqoffer', { co: pick(G, BIGCOS), price: Math.round(acqPrice(G, rf(G, 0.9, 1.5) * hot) / 1e5) * 1e5, banker: true });
        break;
      }
      case 'acqchurn': {
        const lost = loseCust(G, Math.min(G.b.cust * 0.2, p.d.n));
        recalcMrr(G);
        if (lost > 0) story(G, `💼 The ${p.d.name} migration is done. ${fmtCust(G, lost)} of their ${S(G).unit} didn't make the move: “we liked the old product.”`);
        break;
      }
      case 'believer': {
        const pctSold = (100000 / 4e6) * 100;
        dilute(G, pctSold / 100);
        G.cap.inv.push({ id: 0, name: 'Your old boss', pct: pctSold, amount: 100000, pref: 1, part: false, round: 'Angel', safe: true });
        addCash(G, 100000);
        G.st.raised += 100000;
        G.co.stage = Math.max(G.co.stage, 1);
        G.co.lastPost = 4e6;
        G.co.lastRoundWeek = G.week;
        story(G, `💸 Your old boss wires $100k on a SAFE. “I always knew you'd do something like this.”`);
        break;
      }
      case 'accel': {
        G.flags.applied = 0;
        const built = clamp(G.p.built / G.p.need, 0, 1);
        const p2 = 0.12 + built * 0.2 + (G.cof ? 0.1 : 0) + G.f.rep / 120 + Math.min(G.b.lois, 4) * 0.04 + Math.min(G.p.interviews, 12) * 0.012 + (G.b.mrr > 500 ? 0.15 : 0);
        if (chance(G, p2)) fireEvent(G, 'accelresult');
        else {
          G.flags.accelRetry = G.week + 20;
          story(G, `📨 ${MEDIA.accel}: “We received many strong applications... unfortunately...” Rejected. (You can re-apply in 20 weeks with more progress.)`);
        }
        break;
      }
      case 'expand':
        G.m.tam *= 1.8;
        G.m.leads *= 1.2;
        story(G, `🌍 Expansion live: your addressable market just got 80% bigger.`);
        news(G, `${G.co.name} expands into new markets`);
        break;
      case 'ipo': {
        const arr = G.b.mrr * 12;
        const g = growthMo(G);
        const cap = Math.round((arr * S(G).mult * clamp(0.6 + g / 6, 0.5, 2.2) * climF(G) * 1.1) / 1e6) * 1e6;
        fireEvent(G, 'ipoday', { cap: Math.max(cap, valuation(G) * 0.8), hot: G.clim.v > 0.1 });
        break;
      }
    }
  }
  if (hires) story(G, `👋 ${hires} new hire${hires > 1 ? 's' : ''} started this week. Headcount: ${G.team.length}.`);
  if (G.flags.frozen && G.flags.frozen <= G.week) {
    addCash(G, G.flags.frozenAmt);
    story(G, `🏦 Regulators release your frozen deposits: ${money(G.flags.frozenAmt)} is back.`);
    G.flags.frozen = 0;
    G.flags.frozenAmt = 0;
  }
}

function checkMilestones(G) {
  for (const m of [...MILESTONES, ...SIDE_MILESTONES]) {
    if (G.miles[m.id] != null) continue;
    if (milestoneProgress(G, m) >= m.t) {
      G.miles[m.id] = G.week;
      const pb = (G.pb || {})[m.id];
      story(G, `🏆 MILESTONE: ${m.n}!  (+${mLP(G, m)} LP banked${pb == null ? '' : G.week < pb ? ` — ⚡ PERSONAL BEST: week ${G.week}, ${pb - G.week} week${pb - G.week === 1 ? '' : 's'} faster than your record` : ` — your record is week ${pb}; beating it pays in full`})`);
      energy(G, 5);
      morale(G, 4);
      if (m.lp >= 5) {
        G.flags.glowUntil = G.week + 5;
        news(G, `🏆 ${G.co.name} hits milestone: ${m.n}`, 'milestone');
      }
    }
  }
  const A = (id) => {
    if (!G.ach[id]) {
      G.ach[id] = G.week;
      story(G, `🏅 ACHIEVEMENT: ${ACHIEVEMENTS[id].n} — ${ACHIEVEMENTS[id].d}`);
    }
  };
  if (G.st.profitWeeks >= 4 && G.co.stage < 2 && G.b.mrr > 3000) A('ramen');
  if (G.flags.nearDeath && runwayWeeks(G) > 20) A('nearDeath');
  if (G.st.passes >= 15) A('ghosted');
  if (G.st.pivots > 0 && G.b.mrr >= 10000) A('pivotWin');
  if (G.b.mrr >= 83334 && G.st.raised === 0) A('bootstrap');
  if (G.team.length >= 50 && !G.st.layoffs) A('noLayoffs');
  if (G.b.mrr >= 83334 && G.week <= 78) A('speedrun');
  if (G.st.whale) A('whale');
  if (G.flags.sawWinter && G.clim.v > -0.2 && !G.st.layoffs && G.team.length >= 5) A('tough');
  if (runwayWeeks(G) < 3 && G.week > 4) G.flags.nearDeath = true;
}

// ───────────────────────── the week ─────────────────────────
function endWeek(G, world) {
  const s = S(G);
  const sc = s.scale;
  const W = G.wk;
  const unused = G.focus.left;

  // product
  let pts = W.codePts;
  const engOut = deptOutput(G, 'eng', 'eng');
  const desOut = deptOutput(G, 'eng', 'design');
  pts += engOut + desOut * 0.3;
  if (G.cof && G.cof.role === 'tech') pts += G.cof.skill * 3.4 * (0.6 + G.cof.conviction / 250);
  if (G.flags.contractWeeks > 0) {
    pts += 16;
    debt(G, 1.2);
  }
  let mult = { ship: 1.3, balanced: 1, craft: 0.72 }[G.p.mode] * (1 - G.p.debt / 160);
  if (G.flags.buildPenalty != null) {
    mult *= G.flags.buildPenalty;
    if (G.flags.buildPenaltyWeeks > 1) G.flags.buildPenaltyWeeks--;
    else (G.flags.buildPenalty = null), (G.flags.buildPenaltyWeeks = 0);
  }
  if ((G.flags.distracted || 0) > G.week) mult *= 0.5;
  mult *= mod(G, 'build');
  W.build = { you: W.codePts, team: pts - W.codePts, mult, total: pts * mult };
  applyBuild(G, pts * mult);
  { const ne = G.team.filter((e) => e.role === 'eng').length; if (ne >= 3 && G.p.debt > 0) debt(G, -Math.min(1.6, ne * 0.12)); }
  qual(G, desOut * 0.04 - G.p.debt / 220 + (G.p.mode === 'craft' ? 0.15 : 0));
  if (G.p.launched) {
    G.flags.noBuild = W.build.total < 1 ? (G.flags.noBuild || 0) + 1 : 0;
    if (G.flags.noBuild >= 6) {
      qual(G, -0.6);
      fitChange(G, -0.15);
      if (G.flags.noBuild === 6 || G.flags.noBuild % 8 === 0) story(G, `🕸 Nobody has shipped anything in ${G.flags.noBuild} weeks. Bugs pile up, rivals keep shipping, and customers notice — quality and PMF are slipping. ('code', 'recruit eng' or 'contract on')`);
    }
  }
  marketWeekly(G);
  // real customers are a weekly survey: the more of them, the sharper the PMF read
  if (G.p.launched && G.b.cust >= 1) readFit(G, clamp(12 / Math.sqrt(G.b.cust / 4), 1.5, 9));
  // the segments you serve are in your customer base: what changes for them shows in their read without a new round of interviews
  if (G.p.launched && G.b.cust >= 1)
    for (const sg of servedSegs(G))
      if (sg.read != null && sg.readAt != null) {
        const t = clamp(G.p.fit + segBonus(G, sg), 0, 100);
        sg.read = clamp(sg.read + (t - sg.readAt), 0, 100);
        sg.readAt = t;
      }
  if (G.p.launched) fitChange(G, -0.06 - G.rivals.filter((r) => r.alive).length * 0.015);
  if ((G.flags.accel || 0) > G.week) {
    G.p.insight += 0.5;
    fitChange(G, 0.35);
  }

  // growth
  if (G.p.launched) {
    const ff = fitF(G), qf = qualF(G), pf = priceF(G);
    const ad = adoptF(G);
    const sat = clamp(1 - Math.pow(G.b.cust / (tam(G) * 0.5), 0.6), 0.03, 1) * ad; // early adopters run out long before the market does
    W.adopt = ad;
    if (!G.flags.chasmWarn && !G.flags.chasm && G.b.cust / earlyPool(G) >= 0.42) {
      G.flags.chasmWarn = G.week;
      const sv = servedSegs(G);
      story(G, `🧗 Heads-up: you've already reached about ${Math.min(100, Math.round((G.b.cust / earlyPool(G)) * 100))}% of the early adopters among ${sv.length ? sv.map((x) => x.n).join(' + ') : 'your market'}. Past ~60% new leads start to dry up. The founders who cross that gap start learning their SECOND segment before they need it ('segments', 'talk <#>').`);
    }
    if (ad < 0.97 && !G.flags.chasm) {
      G.flags.chasm = G.week;
      const sv = servedSegs(G);
      story(G, `🧗 THE CHASM — you have sold to most of the early adopters among ${sv.length ? sv.map((x) => x.n).join(' + ') : 'your market'} (you have ${fmtCust(G, G.b.cust)} ${S(G).unit}; there were only ever about ${fmtCust(G, earlyPool(G))} people like that). They bought on a demo and a promise; the mainstream won't. New-lead flow now fades as you run out of them. Ways across: open a SECOND SEGMENT (learn its must-haves with 'talk <#>', build them, then 'target add <#>'), or widen this one — brand (marketers, 'market'), quality 80+, a 🎲 big bet that lands. 'why' tracks it.`);
    }
    if (ad >= 0.97 && G.flags.chasm && G.flags.chasmLow && !G.flags.chasmWon) {
      G.flags.chasmWon = G.week;
      story(G, `🧗 You are across the chasm: there is room to grow again. It will come back at the next order of magnitude — it always does.`);
    }
    if (ad < 0.6) G.flags.chasmLow = true;
    const h2h = world && world.others && primary(G) ? world.others().filter((o) => o.sector === G.co.sector && o.seg === primary(G).n && o.mrr > 0) : [];
    if (h2h.length && (G.flags.h2hSaid || 0) <= G.week) {
      G.flags.h2hSaid = G.week + 12;
      story(G, `⚔ ${h2h.map((o) => `${o.co} (${o.player})`).join(' and ')} ${h2h.length > 1 ? 'are' : 'is'} also selling to ${primary(G).n}. Deals are getting competitive.`);
    }
    const conv = baseConv(G) * Math.max(0.8, 1 - 0.07 * h2h.length);
    const wom = G.b.cust * (s.viral + G.m.viral) * Math.pow(ff, 1.5) * qf * sat * chanMult(G, 'viral') * gtm(G, 'wom');
    const mkOut = deptOutput(G, 'marketing');
    G.co.brand *= gtm(G, 'brandKeep');
    brand(G, mkOut * 0.6);
    const content = (Math.pow(G.co.brand, 0.85) * 0.07 * sc * Math.pow(ff, 0.4) * chanMult(G, 'content') * (G.m.content || 1) + mkOut * 0.2 * sc) * sat;
    const satScale = (2500 + G.co.brand * 6) * (1 + G.co.stage * 0.6) * Math.sqrt(G.m.tam) * (G.mk.vol || 1);
    const adLeads = G.b.ads > 0 ? (G.b.ads / ((s.leadCost * (1 + G.b.ads / satScale) * (1 + Math.max(0, G.clim.v) * 0.2)) / (1 + mkOut * 0.008))) * sat * chanMult(G, 'ads') * (G.m.adEff || 1) : 0;
    const salesOut = deptOutput(G, 'sales') + (G.cof && G.cof.role === 'biz' ? G.cof.skill * 3.2 * (0.6 + G.cof.conviction / 250) : 0);
    const outbound = salesOut * 0.45 * sc * sat * chanMult(G, 'sales') * (G.m.out || 1);
    const partner = (G.flags.partnerUntil || 0) > G.week ? (6 + (G.flags.partnerAud || 8) + (G.b.cust * 0.012) / sc) * sc : 0;
    W.oneoff = Math.max(0, G.b.leads - (G.wk.lead0 == null ? G.b.leads : G.wk.lead0));
    addLeads(G, (content + adLeads + outbound + partner) * mod(G, 'leads'));
    const pool = G.b.leads;
    const cap = salesOut * 1.2 * sc;
    const worked = Math.min(pool, cap);
    const self = pool - worked;
    let won = worked * clamp(conv * 1.9 * gtm(G, 'sell'), 0, 0.7) + self * conv * s.selfServe * gtm(G, 'self');
    G.b.leads = Math.max(0, (pool - won) * 0.3);
    let direct = won + wom;
    if (s.cycle > 0) {
      const delayed = won * 0.8;
      direct -= delayed;
      if (delayed > 0.01) G.b.pipe.push({ n: delayed, at: G.week + s.cycle + ri(G, -1, 2) });
    }
    // pipeline arrivals
    const arr = G.b.pipe.filter((x) => x.at <= G.week);
    G.b.pipe = G.b.pipe.filter((x) => x.at > G.week);
    for (const a of arr) {
      const r = rnd(G);
      if (r < 0.18) {
        G.b.pipe.push({ n: a.n, at: G.week + ri(G, 2, 4) });
        if (a.n >= 0.8 && s.cycle > 1) story(G, `⏸ A deal slipped: “Legal needs a few more weeks.”`);
      } else if (r < 0.28) {
        if (a.n >= 0.8 && s.cycle > 1) story(G, `✖ Lost a deal at the finish line — ${pick(G, ['budget freeze', 'champion left the company', 'went with the incumbent'])}.`);
      } else direct += a.n;
    }
    const newC = prob(G, direct);
    const got = addCust(G, newC);
    if (got > 0 && sc < 0.5) story(G, `✍ Signed ${got > 1 ? got + ' new accounts' : pick(G, ENT_NAMES)}! (+${money(got * G.b.price)} MRR)`);
    // churn
    const supOut = deptOutput(G, 'support');
    const supCap = 8000 + supOut * 7000 + (W.support ? 15000 : 0);
    const load = G.b.mrr / supCap;
    const supF = load > 1 ? 1 + Math.min(0.6, (load - 1) * 0.12) : load < 0.7 ? 0.92 : 1;
    if (load > 1.5 && !G.flags.supWarn) {
      G.flags.supWarn = G.week;
      story(G, `🎧 Support is drowning — tickets go unanswered and churn is rising. ('recruit support')`);
    }
    const churnW = (s.churn / 4.33) * clamp(1.9 - ff * 0.75, 0.3, 2.4) * G.m.churn * supF * clamp(Math.pow(pf, -0.6), 0.85, 2.4) * (W.support ? 0.7 : 1) * mod(G, 'churn') * mxk(G, 'churn');
    const lost = loseCust(G, prob(G, G.b.cust * churnW));
    if (lost > 0 && sc < 0.5) story(G, `💔 ${lost > 1 ? lost + ' accounts' : 'An account'} churned.`);
    // a price raise on existing customers keeps costing until their renewals have come up
    const ps = G.flags.priceShock;
    if (ps) {
      if (G.week > ps.until) {
        delete G.flags.priceShock;
        story(G, `💲 The renewals since your price increase are through: the customers who were going to leave over it have left${ps.lost ? ` (${fmtCust(G, ps.lost)} in all)` : ''}.`);
      } else ps.lost = (ps.lost || 0) + loseCust(G, prob(G, G.b.cust * (ps.share || 1) * ps.k));
    }
    recalcMrr(G);
    W.churnRate = churnW;
    W.conv = conv;
    W.wom = wom;
    W.content = content;
    W.adLeads = adLeads;
    W.outbound = outbound;
    W.leadsIn = content + adLeads + outbound + partner;
    W.partner = partner;
    W.worked = pool;
    W.tm = { won: worked * clamp(conv * 1.9, 0, 0.7), out: outbound, mk: mkOut * 0.2 * sc * sat, sup: supOut };
    // standing still is falling behind
    if (G.week - (G.flags.flatSince ?? G.week) >= 12 && (G.flags.rivalShipAt || 0) <= G.week) {
      const rv = G.rivals.filter((r) => r.alive).sort((a, b) => b.str - a.str)[0];
      if (rv) {
        G.flags.rivalShipAt = G.week + 14;
        fitChange(G, -2.5);
        story(G, `📉 ${rv.name} just shipped something your customers had been asking you for. Revenue has been flat for ${G.week - G.flags.flatSince} weeks — standing still is falling behind (PMF slips).`);
      }
    }
    const lr = lossReasons(G);
    W.loss = lr.list;
    if (lr.reveal && primary(G)) {
      ensureIdea(G, lr.reveal, primary(G));
      story(G, `💡 ${sectorWord(G, 'lostNotes', 'Lost-deal notes')} keep saying it: ${primary(G).n} need “${lr.reveal}”. (It's on the roadmap now.)`);
    }
    // stagnation tracking
    if (G.b.mrr > (G.flags.flatPeak || 0) * 1.1) (G.flags.flatPeak = G.b.mrr), (G.flags.flatSince = G.week);
    const spend = G.b.ads + ((dept(G, 'marketing').reduce((a, e) => a + e.salary, 0) + dept(G, 'sales').reduce((a, e) => a + e.salary, 0)) * 1.2) / 52;
    W.cac = spend > 0 && W.newC > 0 ? spend / Math.max(W.newC - wom, 1) : 0;
  } else if (G.cof && G.cof.role === 'biz' && chance(G, 0.25)) {
    G.b.lois++;
    story(G, `${G.cof.name.split(' ')[0]} landed a letter of intent. (${G.b.lois} LOIs)`);
  }

  mechWeekly(G);
  // money
  const c = costs(G);
  const rev = revenueW(G);
  addCash(G, rev - c.total);
  if (rev >= c.total && G.b.mrr > 0) G.st.profitWeeks++;
  else G.st.profitWeeks = 0;
  if (G.flags.contractWeeks > 0) G.flags.contractWeeks--;
  if (G.co.debtPay && G.week >= G.co.debtUntil) (G.co.debtPay = 0), story(G, 'Venture debt fully repaid.');
  const f = G.f;
  f.savings += f.salary / 52 - f.living - (f.ccDebt ? (f.ccDebt * 0.24) / 52 : 0);
  if (G.co.cash < 0 && f.savings > 0 && G.co.stage === 0 && !G.st.raised) {
    const t = Math.min(-G.co.cash, f.savings);
    f.savings -= t;
    G.co.cash += t;
  }

  const daRaw = defaultAlive(G);
  // bad news does not wait: the badge drops to "default dead" the week the numbers say so, and needs three good weeks to come back
  if (G.flags.da == null || daRaw === G.flags.da || !daRaw) (G.flags.da = daRaw), (G.flags.daN = 0);
  else if ((G.flags.daN = (G.flags.daN || 0) + 1) >= 3) (G.flags.da = daRaw), (G.flags.daN = 0);
  teamWeekly(G);
  G.st.peakTeam = Math.max(G.st.peakTeam, G.team.length);
  raiseWeekly(G);
  worldTick(G, world);

  // board
  if (G.co.stage >= 3) {
    const want = [0, 0, 12, 10, 7, 5, 4, 3][G.co.stage];
    const g = growthMo(G);
    G.board.conf = clamp(G.board.conf + (g >= want ? 0.35 : g >= want / 2 ? -0.25 : -0.6) + (runwayWeeks(G) < 26 ? -0.5 : runwayWeeks(G) === Infinity ? 0.25 : 0), 0, 100);
    if (!G.flags.nextBoard) G.flags.nextBoard = G.week + 13;
  }

  // advance
  G.week++;
  G.h.mrr.push(G.b.mrr);
  G.h.cash.push(G.co.cash);
  G.h.cust.push(G.b.cust);
  const val = paperTick(G);
  G.h.val.push(val);
  for (const k of ['mrr', 'cash', 'cust', 'val']) if (G.h[k].length > 80) G.h[k].shift();
  G.st.peakVal = Math.max(G.st.peakVal, val);
  G.st.peakMrr = Math.max(G.st.peakMrr, G.b.mrr);

  processPending(G);
  if (!G.over) {
    dealsWeekly(G, W);
    contestOpen(G, world);
    dealIdeas(G);
    betWeekly(G);
    actsWeekly(G, ensureIdea);
    arcsWeekly(G);
    leakWeekly(G);
    crisisWeekly(G);
    warWeekly(G);
    casesWeekly(G);
    if (G.p.launched && G.p.backlog.filter((x) => !x.bet).length < 6 && chance(G, clamp(0.1 + dept(G, 'support').length * 0.04 + dept(G, 'sales').length * 0.02 + (W.support ? 0.3 : 0) + (G.cof ? 0.04 : 0), 0, 0.5))) {
      const f = addIdea(G);
      f.known = 1;
      f.est = clamp(f.need + ri(G, -2, 2), 0, 10);
      story(G, `💡 ${pick(G, ['Three customers asked for the same thing this week:', 'Support keeps hearing it:', 'It came up on every sales call:', 'A churned customer wrote back to say what was missing:'])} “${f.n}” — on the roadmap as #${f.id} (demand ${'★'.repeat(Math.round(f.est / 2))}${'☆'.repeat(5 - Math.round(f.est / 2))}, rough).`);
    }
    expWeekly(G);
    execWeekly(G);
    inboxWeekly(G);
    okrWeekly(G);
    if (G.st.raised > 0 && G.p.launched && G.co.stage <= 2 && G.week - (G.flags.flatSince ?? G.week) >= 30 && (G.flags.zombieAt || 0) <= G.week) {
      G.flags.zombieAt = G.week + 26;
      fireEvent(G, 'zombie');
    }
  }
  if (G.co.stage >= 3 && G.flags.nextBoard && G.flags.nextBoard <= G.week && !G.over) {
    G.flags.nextBoard = G.week + 13;
    fireEvent(G, 'boardmeeting');
  }
  checkMilestones(G);

  // founder
  energy(G, 0);
  f.energy = clamp(f.energy + 12 * f.stamina + unused * 6, 0, 100);
  f.lowWeeks = f.energy < 20 ? f.lowWeeks + 1 : 0;
  f.grind = W.rested || unused > 0 ? Math.max(0, f.grind - 2) : f.grind + 1;
  if (f.energy <= 0) f.lowWeeks += 1;

  // insolvency
  if (G.co.cash < 0 && !G.over) {
    if (G.flags.crisisWeek != null && G.week - G.flags.crisisWeek <= 30 && G.week > G.flags.crisisWeek) {
      endRun(G, 'bankrupt', { text: `The account hits zero on a Thursday. You tell the team in person. Someone asks if they can keep their laptop.\n${G.b.mrr > 0 ? `You had ${fmtCust(G, G.b.cust)} ${S(G).unit} who believed in it.` : 'It never found its market.'} Most startups end this way. You know things now that can't be taught.` });
    } else {
      G.flags.crisisWeek = G.week;
      fireEvent(G, 'payroll');
    }
  }
  if (!G.over) rollEvents(G);

  // new week focus
  let max = f.energy >= 60 ? 4 : f.energy >= 30 ? 3 : f.energy >= 12 ? 2 : 1;
  if ((G.flags.sideGig || 0) > G.week) max -= 1;
  if ((G.flags.halfTime || 0) > G.week) max = Math.min(max, 2);
  if (G.flags.focusPenalty) {
    max -= G.flags.focusPenalty;
    G.flags.focusPenalty = 0;
  }
  if (G.flags.vacation > 0) {
    max = 0;
    G.flags.vacation--;
    f.energy = clamp(f.energy + 18, 0, 100);
  }
  max = Math.max(0, max);
  G.focus = { max, left: max };

  // report
  const lines = W.story.slice();
  G.log.push(...lines.map((l) => `w${G.week - 1}: ${l}`));
  if (G.log.length > 60) G.log = G.log.slice(-60);
  G.sameW = W.acts && W.acts.length && G.lastW && G.lastW.acts && G.lastW.acts.join(',') === W.acts.join(',') ? (G.sameW || 0) + 1 : 0;
  if (G.sameW >= 1 && G.p.launched) G.flags.runTip = (G.flags.runTip || 0) + 1;
  G.lastW = W;
  resetWeek(G);
  // deals, pending items and events above can still move the numbers after the weekly snapshot: the history is what the founder was shown
  if (G.h.mrr.length) (G.h.mrr[G.h.mrr.length - 1] = G.b.mrr), (G.h.cust[G.h.cust.length - 1] = G.b.cust), (G.h.cash[G.h.cash.length - 1] = G.co.cash);
  G.st.peakMrr = Math.max(G.st.peakMrr, G.b.mrr);
  const prevM = G.h.mrr.length >= 2 ? G.h.mrr[G.h.mrr.length - 2] : 0;
  const dM = G.b.mrr - prevM;
  let head;
  if (G.p.launched) head = `+${fmtCust(G, W.newC)} −${fmtCust(G, W.lostC)} ${s.unit} · MRR ${money(G.b.mrr)} (${dM >= 0 ? '+' : '−'}${money(Math.abs(dM))})`;
  else head = `MVP ${Math.min(100, Math.round((G.p.built / G.p.need) * 100))}%${W.build && W.build.total > 0 ? ` (+${Math.round(W.build.total)} pts)` : ''}`;
  // the number founders actually watch: how many weeks in a row revenue went up
  let streakMsg = null;
  if (G.p.launched && prevM > 0) {
    const st = (G.streak = G.streak || { n: 0, best: 0, paid: 0 });
    if (dM > prevM * 0.001) {
      st.n++;
      st.best = Math.max(st.best, st.n);
      if (st.n >= 3) head += ` · 🔥 ${st.n} weeks of growth in a row`;
      const tier = [10, 20, 30, 52].indexOf(st.n);
      if (tier >= 0 && st.paid <= tier) {
        st.paid = tier + 1;
        const lp = [1, 1, 2, 3][tier];
        G.okrLp = (G.okrLp || 0) + lp;
        rep(G, 1);
        streakMsg = `🔥 ${st.n} straight weeks of growth — the kind of chart investors screenshot. (+${lp} LP, reputation up)`;
      }
    } else {
      if (st.n >= 5) streakMsg = `The growth streak ends at ${st.n} weeks${st.n >= st.best && st.n >= 8 ? ' — your longest yet' : ''}. A flat week is a week; two is a trend.`;
      st.n = 0;
    }
  }
  say(G, `━━ Week ${G.week - 1} ━━ ${head}`);
  if (streakMsg) say(G, ' • ' + streakMsg);
  for (const l of lines.slice(0, 10)) say(G, ' • ' + l);
  if (lines.length > 10) say(G, ` • …and ${lines.length - 10} more ('log')`);
  if (G.p.launched && W.leadsIn != null) {
    const src = [['content', W.content], ['ads', W.adLeads], ['outbound', W.outbound], ['word-of-mouth', W.wom], ['partners', W.partner], ['your pushes & events', W.oneoff]].filter((x) => x[1] >= 0.5).sort((x, y) => y[1] - x[1]).map((x) => `${x[0]} ${fmtCust(G, x[1])}`);
    say(G, ` funnel: ${src.length ? src.join(' · ') : 'no inbound leads'} → ${fmtCust(G, Math.max(0, W.newC - (W.dealC || 0)))} won${W.dealC ? ` (+${fmtCust(G, W.dealC)} more from named deals)` : ''}${W.loss && W.loss.length ? ' · lost deals say: ' + W.loss.join(', ') : ''}`);
  }
  if ((G.team.length || G.cof) && W.build) {
    const t = W.tm || {};
    const bits = [W.build.team >= 1 ? `built ${Math.round(W.build.team * W.build.mult)} pts` : '', t.won >= 0.3 ? `closed ~${fmtCust(G, Math.max(1, t.won))} from the pipeline` : '', t.out >= 0.5 ? `+${fmtCust(G, t.out)} outbound leads` : '', t.mk >= 0.5 ? `+${fmtCust(G, t.mk)} marketing leads` : '', t.sup >= 1 ? 'kept support afloat' : ''].filter(Boolean);
    say(G, ` team: ${bits.length ? bits.join(' · ') : 'nothing measurable this week'}  (${G.team.length + (G.cof ? 1 : 0) === 1 ? '1 person' : G.team.length + (G.cof ? 1 : 0) + ' people'} besides you)`);
  }
  if (G.p.launched && W.build && W.build.total > 0.5 && W.build.mult < 0.8) say(G, ` build: ${Math.round(W.build.you + W.build.team)} pts × ${W.build.mult.toFixed(2)} (tech debt ${Math.round(G.p.debt)}%${G.p.mode !== 'balanced' ? ', ' + G.p.mode + ' mode' : ''}) = ${Math.round(W.build.total)}`);
  if (G.lastW.idle && G.p.launched) say(G, ` • Engineering has nothing assigned — cleanup only. ('build <#>')`);
  else if (G.p.launched && G.p.cur && W.build && W.build.total < 0.5) say(G, ` build: stalled — nobody wrote code this week ('code', 'recruit eng', or 'contract on')`);
  if (G.p.launched && G.b.cust > 0 && chance(G, 0.18) && !G.over) {
    let q = quote(G);
    const seen = G.flags.quotes || (G.flags.quotes = []);
    for (let k = 0; k < 6 && seen.includes(q); k++) q = quote(G);
    if (!seen.includes(q)) {
      seen.push(q);
      if (seen.length > 8) seen.shift();
      say(G, ` 💬 Customer email: ${q}`);
    }
  }
  if (max === 0 && !G.over) say(G, ` 🏖  You're away this week. The company runs without you. ('end' to continue)`);
}

// ───────────────────────── command dispatch ─────────────────────────
const ALIASES = { s: 'status', st: 'status', a: 'actions', e: 'end', next: 'end', n: 'end', c: 'choose', ch: 'choose', fin: 'finance', money: 'finance', t: 'team', r: 'roadmap', product: 'roadmap', backlog: 'roadmap', candidates: 'cands', investors: 'raise', market: 'market', rivals: 'rivals', competitors: 'rivals', goals: 'goals', milestones: 'goals', '1:1': '1on1', oneonone: '1on1', '?': 'help', h: 'help', sleep: 'rest', vacation: 'rest', interviews: 'talk', dev: 'code', sales: 'sell', mkt: 'market', lb: 'rank', leaderboard: 'rank', chat: 'say', achievements: 'legacy', captable: 'cap', seg: 'segments', segs: 'segments', segment: 'segments', who: 'segments', experiment: 'exp', experiments: 'exp', growth: 'exp', opp: 'inbox', opps: 'inbox', mail: 'inbox', funnel: 'why', diagnose: 'why', explain: 'why', sellco: 'banker', mna: 'acquire', message: 'dm', whisper: 'dm', profile: 'look', dashboard: 'status', pipeline: 'deals', accounts: 'deals', demo: 'work', discount: 'deal', promise: 'deal', drop: 'deal', refer: 'deal' };
const INFO = new Set(['unlocks', 'status', 'actions', 'team', 'cands', 'roadmap', 'finance', 'cap', 'rivals', 'goals', 'log', 'help', 'tips', 'rank', 'feed', 'say', 'hall', 'legacy', 'raise?', 'segments', 'inbox', 'why', 'look', 'dm', 'deals', 'leaks', 'compute', 'risk', 'stock', 'execs', 'exec', 'executives', 'crisis', 'case', 'cases']);

function needFocus(G, n = 1, what = '') {
  if (G.focus.left < n) {
    say(G, G.focus.max === 0 ? `(no focus this week — you're out)` : `(out of focus this week — ${what ? `'${what}' NOT done` : 'skipped'}. You get ${G.focus.max} a week at this energy; 'end' starts the next one.)`);
    return false;
  }
  return true;
}
function spend(G, act) {
  G.focus.left--;
  G.wk.acted++;
  energy(G, -ECOST[act]);
}

const REPEATABLE = /^(code|dev|talk|interviews|sell|sales|market|mkt|support|network|work|demo)\b/i;
function runCmd(P, line, world) {
  const G = P.G;
  const f0 = G ? G.focus.left : 0;
  const w0 = G ? G.week : 0;
  const r = runCmd0(P, line, world);
  if (G && P.G === G && !G.over && G.week === w0 && G.focus.left < f0 && REPEATABLE.test(line.trim())) (G.wk.acts || (G.wk.acts = [])).push(line.trim());
  return r;
}
function runCmd0(P, line, world) {
  const G = P.G;
  let [cmd, ...args] = line.trim().split(/\s+/);
  cmd = cmd.toLowerCase();
  const rawCmd = cmd;
  cmd = ALIASES[cmd] || cmd;
  // repeat suffix: "code x3"
  let reps = 1;
  const last = args[args.length - 1];
  if (last && /^x\d+$/i.test(last)) {
    reps = clamp(parseInt(last.slice(1), 10), 1, 6);
    args.pop();
  }

  // world / profile commands available anytime
  if (cmd === 'rank' || cmd === 'feed' || cmd === 'hall') {
    const fn = world && world[cmd];
    for (const l of fn ? fn() : ['(offline — no shared world)']) say(G, l);
    return;
  }
  if (cmd === 'say') {
    const msg = args.join(' ').slice(0, 400);
    if (!msg) return say(G, `Usage: say <message> — posts to the founder chat everyone sees in 'feed'.`);
    for (const l of world && world.say ? world.say(msg) : ['(offline)']) say(G, l);
    return;
  }
  if (cmd === 'dm') {
    const to = (args[0] || '').toLowerCase();
    const msg = args.slice(1).join(' ').slice(0, 300);
    if (!to || !msg) return say(G, `Usage: dm <founder> <message> — a private note only they see.`);
    for (const l of world && world.send ? world.send(to, { kind: 'dm', text: msg }) || [`✉ Sent to ${to}.`] : ['(offline)']) say(G, l);
    return;
  }
  if (cmd === 'look') {
    for (const l of world && world.look ? world.look((args[0] || '').toLowerCase()) : ['(offline)']) say(G, l);
    return;
  }
  if (cmd === 'legacy') return legacyView(P.profile).forEach((l) => say(G, l));
  if (cmd === 'help') return helpText(args[0]).forEach((l) => say(G, l));

  if (G.over) {
    say(G, `${G.co.name} is over (${G.over.title}). 'new' to start your next company · 'legacy' to spend LP · 'hall' for the hall of fame.`);
    return 'stop';
  }

  if (cmd === 'choose' || /^[1-9]$/.test(cmd)) {
    const n = cmd === 'choose' ? parseInt(args[0], 10) : parseInt(cmd, 10);
    if (resolveEvent(G, n)) {
      const more = eventBlock(G);
      more.forEach((l) => say(G, l));
    }
    return G.evq.length ? 'stop' : undefined;
  }

  const blocked = G.evq.length > 0 && !INFO.has(cmd) && !(cmd === 'raise' && !args.length) && !(cmd === 'rival' && !args.length);
  if (blocked) {
    say(G, `A decision is waiting — deal with it first:`);
    eventBlock(G).forEach((l) => say(G, l));
    return 'blocked';
  }

  switch (cmd) {
    case 'again':
    case 'same':
    case 'repeat': {
      const acts = (G.lastW && G.lastW.acts) || [];
      if (!acts.length) return say(G, `Nothing to repeat — 'again' redoes last week's focus actions (code, sell, market, talk, work …).`);
      say(G, `↻ Same as last week: ${acts.join(', ')}`);
      for (const a of acts) {
        if (G.focus.left <= 0) {
          say(G, `(out of focus — the rest of last week's routine is left undone)`);
          break;
        }
        if (runCmd(P, a, world) === 'stop') return 'stop';
      }
      return;
    }
    case 'status':
      status(G, world).forEach((l) => say(G, l));
      eventBlock(G).forEach((l) => say(G, l));
      return;
    case 'actions':
      return actionsList(G).forEach((l) => say(G, l));
    case 'segments':
      return segmentsView(G).forEach((l) => say(G, l));
    case 'deals':
      return dealsView(G).forEach((l) => say(G, l));
    case 'work': {
      if (!G.p.launched) return say(G, `Nothing to sell yet — deals show up after launch.`);
      // no number: the deal closest to closing, then the one closest to its deadline
      const named = findDeal(G, args[0]);
      // no number: a closing meeting you were asked into, then the deal on your own desk closest to closing
      const mine = myDeals(G);
      const d = named || mine.slice().sort((a, b) => (b.ask >= G.week ? 1 : 0) - (a.ask >= G.week ? 1 : 0) || b.stage - a.stage || a.due - b.due)[0];
      if (!d) return say(G, G.dl.list.length ? `Nothing on your own desk: the sales team carries all ${G.dl.list.length} open deal${G.dl.list.length === 1 ? '' : 's'} and comes to you when a buyer needs the founder. ('deals')` : `No open deals right now. 'sell' and inbound interest bring them in.`);
      const own = ownerOf(G, d);
      const asked = own && d.ask >= G.week;
      if (own && !asked && d.vs && d.fw === G.week) return say(G, `You already put your own hours into ${d.n} this week. ${own.name.split(' ')[0]} has the rest.`);
      if (own && !asked && !d.vs) {
        const fn = own.name.split(' ')[0];
        return say(G, `[${d.id}] ${d.n} is ${fn}'s deal. ${fn} works it every week and comes to you for a price, a promise, or a closing meeting with a big buyer. ('deal ${d.id} take' puts it back on your desk — ${fn} will read that as a verdict: morale −8.)`);
      }
      if (!needFocus(G, 1, cmd)) return;
      if (!named && args[0] != null) say(G, `(deal ${args[0]} is closed or gone — working the most urgent one instead: [${d.id}] ${d.n})`);
      else if (!named && mine.length > 1) say(G, `(most urgent deal: [${d.id}] ${d.n})`);
      spend(G, 'work');
      if (d.vs) d.fw = G.week;
      workDeal(G, d, null, eff(G), asked ? { decide: true, with: `you and ${own.name.split(' ')[0]}` } : {}).forEach((l) => say(G, (l.startsWith('✍') ? '' : '🤝 ') + l));
      return dealIdeas(G);
    }
    case 'deal': {
      // forms: deal <#> <verb> [arg]  ·  discount <#>  ·  promise <#>  ·  drop <#>  ·  refer <#> <founder>
      let verb = rawCmd === 'deal' ? (args[1] || '').toLowerCase() : rawCmd;
      const d = findDeal(G, args[0]);
      if (!d) return say(G, `No such deal. 'deals' lists the open ones.`);
      const arg = rawCmd === 'deal' ? args[2] : args[1];
      dealCmd(G, d, verb, arg, world);
      return dealIdeas(G);
    }
    case 'motion':
      return setMotion(G, (args[0] || '').toLowerCase().replace(/-?led$/, ''), false);
    case 'unlocks':
      return ladderView(G).forEach((l) => say(G, l));
    case 'target': {
      const a0 = (args[0] || '').toLowerCase();
      if (a0 === 'drop' || a0 === 'remove') return setTarget(G, args[1] ?? '', 'drop');
      const add = a0 === 'add';
      return setTarget(G, add ? args[1] : args[0], add);
    }
    case 'why':
      return whyView(G).forEach((l) => say(G, l));
    case 'inbox':
      return inboxView(G).forEach((l) => say(G, l));
    case 'do':
    case 'take': {
      if (rawCmd === 'take' && mechCmd(G, 'take', args)) return;
      const r = inboxDo(G, args[0]);
      if (r.cand) {
        const [c] = recruit(G, r.cand, true).slice(0, 1);
        if (c) {
          c.skill = clamp(c.skill + 1, 7, 10);
          c.lo = clamp(c.lo + 1, 6, 10);
          c.hi = clamp(c.hi + 1, 8, 10);
          say(G, `📥 They're interested — now a candidate:`);
          say(G, candLine(G, c));
        }
      }
      if (r.special) {
        const it = r.special;
        G.inbox = G.inbox.filter((x) => x !== it);
        if (it.k === 'pback') {
          const amt = it.d.amt;
          const pct = (amt / (valuation(G) + amt)) * 100;
          dilute(G, pct / 100);
          G.cap.inv.push({ id: -1, name: `${it.d.from} (a founder)`, pct, amount: amt, pref: 1, part: false, round: 'Angel', safe: false, player: it.d.from });
          addCash(G, amt);
          G.st.raised += amt;
          if (G.co.stage < 1) G.co.stage = 1;
          if (world && world.send) world.send(it.d.from, { kind: 'back_ok', co: G.co.name, pct, amt });
          say(G, `🪙 ${money(amt)} from ${it.d.from} is in the bank, for ${pct.toFixed(2)}% of ${G.co.name}. No board seat, no terms — one founder betting on another. They are paid when you sell.`);
          news(G, `🪙 ${it.d.from} backs ${G.co.name} with ${money(amt)} of their own money`);
        }
        if (it.k === 'ppartner') {
          G.flags.partnerUntil = G.week + 10;
          G.flags.partnerAud = it.d.aud || 8;
          G.inbox = G.inbox.filter((x) => x.k !== 'ppartner');
          const aud = clamp(4 + Math.sqrt(G.b.cust / S(G).scale) * 1.2, 4, 40);
          if (world && world.send) world.send(it.d.from, { kind: 'partner_ok', co: G.co.name, aud });
          say(G, `🤝 Partnership with ${it.d.co} is live: co-marketing for 10 weeks. Their audience will see you (and yours, them).`);
          news(G, `🤝 ${G.co.name} and ${it.d.co} announce a partnership`);
        }
      }
      return;
    }
    case 'skip': {
      const it = (G.inbox || []).find((x) => x.id === parseInt(args[0], 10));
      if (!it) return say(G, `Skip which inbox item?`);
      if (it.k === 'pback' && world && world.send) world.send(it.d.from, { kind: 'back_no' });
      G.inbox = G.inbox.filter((x) => x !== it);
      return say(G, `Archived.`);
    }
    case 'partner': {
      const to = (args[0] || '').toLowerCase();
      if (!to) return say(G, `partner <founder> — propose a co-marketing partnership with another player's company. If they accept ('do <#>' in their inbox) you both get 10 weeks of extra leads; bigger partners send more.`);
      if (!G.p.launched) return say(G, `Launch first — nobody partners with a slide deck.`);
      if ((G.flags.partnerUntil || 0) > G.week) return say(G, `You're already in a partnership (${G.flags.partnerUntil - G.week}w left).`);
      // they already asked you: saying 'partner' back is a yes, not a second proposal
      const theirs = (G.inbox || []).find((x) => x.k === 'ppartner' && x.d && String(x.d.from).toLowerCase() === to);
      if (theirs) return runCmd0(P, `do ${theirs.id}`, world);
      if ((G.flags.partnerAsk || 0) > G.week) return say(G, `You proposed a partnership recently. Give it a few weeks.`);
      const aud = clamp(4 + Math.sqrt(G.b.cust / S(G).scale) * 1.2, 4, 40);
      if (world && world.others) {
        const o = world.others().find((x) => x.player === to);
        if (o && !o.launched) return say(G, `${o.co} hasn't launched yet — there's nothing to co-market. Try again once they're live.`);
      }
      const res = world && world.send ? world.send(to, { kind: 'partner_req', co: G.co.name, aud }) : ['(offline)'];
      if (res && res.length) return res.forEach((l) => say(G, l));
      G.flags.partnerAsk = G.week + 4;
      return say(G, `🤝 Partnership proposal sent to ${to}. If they accept, you both get partner leads for 10 weeks.`);
    }
    case 'exp': {
      if (!args.length) return expView(G).forEach((l) => say(G, l));
      if (!G.p.launched) return say(G, `Growth experiments unlock after launch.`);
      if (!needFocus(G, 1, cmd)) return;
      if (expStart(G, args[0])) spend(G, 'deck');
      return;
    }
    case 'banker': {
      if (G.flags.banker) return say(G, `Your banker is running a sale process: offers expected in ~${Math.max(1, G.flags.banker - G.week)}w.`);
      if (!G.p.launched || G.b.mrr < 15000) return say(G, `No banker will take the mandate yet (you need $15k+ MRR). Acquirers show up when there's something to buy.`);
      const fee = Math.max(20000, Math.round((valuation(G) * 0.004) / 1000) * 1000);
      if ((args[0] || '').toLowerCase() !== 'confirm') return say(G, `EXPLORE A SALE: a banker shops ${G.co.name} to strategic buyers. Retainer ${money(fee)} now; a real offer arrives in 5–9 weeks. Buyers today would pay ${acqPrice(G, 1.5) > acqPrice(G, 0.9) * 1.03 ? `roughly ${money(acqPrice(G, 0.9))}–${money(acqPrice(G, 1.5))}` : `about ${money(acqPrice(G, 1.2))}`} (strong growth and a warm market raise the bid).${(() => { const held = G.board.i + G.board.ind > G.board.f && G.cap.inv.length > 0; if (!held) return ' You control the board: the decision will be yours alone.'; const need = G.cap.inv.reduce((a, i) => a + (i.amount || 0), 0) * 2; const at = waterfall(G, acqPrice(G, 1.2)).inv; return ` Your investors hold the board and want twice their ${money(need / 2)} back before they vote yes; at a typical bid they would get ${money(at)}${at >= need ? ' — enough' : ` — ${money(need - at)} short, a gap you could close from your own share, by pushing the buyer up, or by selling the buyer part of your own stake instead`}.`; })()} You can still say no. → 'banker confirm'`);
      if (G.co.cash < fee) return say(G, `The retainer is ${money(fee)}. You have ${money(G.co.cash)}.`);
      addCash(G, -fee);
      const n = ri(G, 5, 9);
      G.flags.banker = G.week + n;
      later(G, n, 'banker', {});
      return say(G, `🏦 You hire a banker. They build a list of 40 buyers and a deck that makes you sound inevitable. Offers in ~${n} weeks. (Try to have a great quarter.)`);
    }
    case 'acquire': {
      const alive = G.rivals.filter((r) => r.alive);
      if (G.co.stage < 3) return say(G, `M&A opens up at Series A. (You need a balance sheet to buy companies.)`);
      const r = alive.find((x) => x.name.toLowerCase().startsWith((args[0] || '~').toLowerCase())) || alive[parseInt(args[0], 10) - 1];
      // you pay for the revenue you are buying, not just for the logo
      const price = (x) => Math.round((Math.max(2e6, x.funding * 0.5 + x.str * 120e3, G.b.mrr * 12 * 0.2 * (4 + x.str / 12)) * climF(G)) / 1e5) * 1e5;
      if (!r) return say(G, `acquire <rival> — buy a competitor for their customers and team. Targets: ${alive.map((x, i) => `${i + 1}) ${x.name} ~${money(price(x))}`).join(' · ') || 'none alive'}`);
      const pr = price(r);
      if ((args[1] || '').toLowerCase() !== 'confirm') return say(G, `Acquire ${r.name} for ~${money(pr)}? You'd absorb their customers (+12–24%, a good part of whom won't survive the migration) and some of their engineers; integration halves build speed for a month, hurts morale and adds tech debt. Investors don't count bought revenue as growth. → 'acquire ${r.name} confirm'`);
      if (G.co.cash < pr) return say(G, `${r.name} wants ${money(pr)}. You have ${money(G.co.cash)}.`);
      addCash(G, -pr);
      r.alive = false;
      r.fate = `acquired by ${G.co.name}, week ${G.week}`;
      const m0 = G.b.mrr;
      const got = addCust(G, Math.max(20 * S(G).scale, G.b.cust * rf(G, 0.12, 0.24)));
      recalcMrr(G);
      // bought revenue is not growth: investors look through it
      if (m0 > 0) G.h.mrr = G.h.mrr.map((x) => x * (G.b.mrr / m0));
      G.flags.flatPeak = (G.flags.flatPeak || 0) * (m0 > 0 ? G.b.mrr / m0 : 1);
      later(G, 6, 'acqchurn', { n: got * rf(G, 0.2, 0.4), name: r.name });
      debt(G, 14);
      morale(G, -7);
      G.flags.distracted = G.week + 4;
      qual(G, 2);
      for (let i = 0; i < 3; i++) later(G, 2, 'hire', { role: 'eng' });
      G.st.acq = (G.st.acq || 0) + 1;
      news(G, `💼 ${G.co.name} acquires rival ${r.name} for ${money(pr)}`);
      { const cx = crisisRivalGone(G, r.name); if (cx) say(G, cx); }
      return say(G, `💼 DEAL. ${G.co.name} acquires ${r.name} for ${money(pr)}. +${fmtCust(G, got)} ${S(G).unit}, three of their engineers join in two weeks, and two codebases now need to become one.`);
    }
    case 'team':
      say(G, `TEAM — ${G.team.length} employees`);
      teamView(G).forEach((l) => say(G, l));
      if (execLine(G)) say(G, execLine(G));
      return;
    case 'execs':
    case 'exec':
    case 'executives':
    case 'order':
      return void execCmd(G, cmd, args);
    case 'cands':
      if (!G.cands.length) return say(G, `No open candidates. 'recruit <role>' to find some.`);
      say(G, 'CANDIDATES:');
      return G.cands.forEach((c) => say(G, candLine(G, c)));
    case 'roadmap':
      return roadmapView(G).forEach((l) => say(G, l));
    case 'finance':
      return financeView(G).forEach((l) => say(G, l));
    case 'cap':
      say(G, 'CAP TABLE:');
      return capView(G).forEach((l) => say(G, l));
    case 'rivals':
    case 'rival':
      if (cmd === 'rival' && args.length && warCmd(G, args)) return;
      rivalsView(G).forEach((l) => say(G, l));
      return warView(G).forEach((l) => say(G, l));
    case 'goals':
      return goalsView(G).forEach((l) => say(G, l));
    case 'log':
      return (G.log.length ? G.log.slice(-18) : ['Nothing has happened yet.']).forEach((l) => say(G, l));
    case 'tips':
      G.tips = args[0] !== 'off';
      return say(G, `Tips ${G.tips ? 'on' : 'off'}.`);

    // ── focus actions
    case 'code':
    case 'talk':
    case 'sell':
    case 'market':
    case 'support':
    case 'network':
    case 'rest': {
      if ((cmd === 'market' || cmd === 'support') && !G.p.launched) return say(G, `You need a launched product first.`);
      if (cmd === 'code' && !G.p.launched && G.p.built >= G.p.need) return say(G, `The MVP is finished — more code before real users see it is hiding. 'launch' it (1 focus), or spend the week on 'talk' and 'sell'.`);
      let seg = null;
      if (cmd === 'talk' && args[0]) {
        seg = findSeg(G, args.join(' '));
        if (!seg) return say(G, `No segment '${args.join(' ')}'. 'segments' lists them (1–${G.mk.segs.length}).`);
      }
      for (let i = 0; i < reps; i++) {
        if (!needFocus(G, 1, cmd)) return;
        if (cmd === 'rest') {
          G.focus.left--;
          G.wk.rested++;
          const gain = 20 * G.f.stamina;
          G.f.energy = clamp(G.f.energy + gain, 0, 100);
          say(G, `😴 You ${pick(G, ['sleep in and go for a long run', 'take a real day off', 'turn the phone off and cook dinner', 'see friends you have been ignoring'])}. Energy ${Math.round(G.f.energy)} (+${Math.round(gain)}).`);
          continue;
        }
        spend(G, cmd);
        ({ code: doCode, talk: doTalk, sell: doSell, market: doMarket, support: doSupport, network: doNetwork })[cmd](G, seg);
        if (G.evq.length) break;
      }
      return;
    }
    case 'launch':
      if (G.p.launched && !G.flags.canRelaunch) return say(G, `Already launched. (A relaunch unlocks after shipping 4+ features, 6 months apart.)`);
      if (G.p.built < G.p.need) return say(G, `The MVP isn't done (${Math.round((G.p.built / G.p.need) * 100)}%). Keep building.`);
      if (!needFocus(G, 1, cmd)) return;
      spend(G, 'launch');
      return doLaunch(G);
    case 'apply':
      if (G.thesis === 'boot') return say(G, `Accelerators take equity. Bootstrapped means bootstrapped.`);
      if (G.co.stage > 1) return say(G, `You're past the accelerator stage.`);
      if (G.flags.accelDone || G.flags.accel) return say(G, `You already went through ${MEDIA.accel}.`);
      if (G.flags.applied > G.week) return say(G, `Application pending.`);
      if ((G.flags.accelRetry || 0) > G.week) return say(G, `${MEDIA.accel} applications reopen for you in ${G.flags.accelRetry - G.week}w.`);
      if (!needFocus(G, 1, cmd)) return;
      spend(G, 'apply');
      return doApply(G);
    case 'recruit': {
      const role = (args[0] || '').toLowerCase();
      const map = { engineer: 'eng', dev: 'eng', designer: 'design', marketer: 'marketing', cs: 'support', success: 'support', finance: 'ops', vpe: 'cto', vps: 'vpsales', vpm: 'cmo' };
      const r = map[role] || role;
      if (!ROLES[r]) return say(G, `Recruit which role? eng (builds) · design (quality) · sales (works leads and named deals) · marketing (leads, brand) · support (churn) · ops (takes admin off your plate: everything you do costs 15% less energy)${G.co.stage >= 2 ? ' · cto · vpsales · cmo · coo · cfo' : ''}`);
      if (ROLES[r].exec && G.co.stage < 2 && G.team.length < 8) return say(G, `No serious exec will join before you've raised a Seed. Build the team first.`);
      if (ROLES[r].exec && hasExec(G, r)) return say(G, `You already have a ${ROLES[r].name}.`);
      if (!needFocus(G, 1, cmd)) return;
      spend(G, 'recruit');
      xp(G, 'lead', 1);
      return void recruit(G, r);
    }
    case 'interview': {
      const c = findPerson(G.cands, args[0]);
      if (!c) return say(G, `Interview whom? ('cands' lists candidates)`);
      if (c.interviewed) return say(G, `You already interviewed ${c.name}.`);
      if (!needFocus(G, 1, cmd)) return;
      spend(G, 'interview');
      return interview(G, c);
    }
    case '1on1': {
      const e = findPerson(G.team, args[0]);
      if (!e) return say(G, `1:1 with whom? ('team' lists people)`);
      if (!needFocus(G, 1, cmd)) return;
      spend(G, '1on1');
      return oneOnOne(G, e);
    }
    case 'allhands':
      if (G.team.length < 2) return say(G, `An all-hands of one is just talking to yourself.`);
      if (!needFocus(G, 1, cmd)) return;
      spend(G, 'allhands');
      return allHands(G);
    case 'pitch': {
      if (!G.raise) return say(G, `You're not raising. 'raise' shows your options.`);
      if (!needFocus(G, 1, cmd)) return;
      const before = G.focus.left;
      spend(G, 'pitch');
      if (!pitch(G, args[0])) {
        // refund
        G.focus.left = before;
        G.wk.acted--;
        energy(G, ECOST.pitch * (G.f.costMult || 1));
        return;
      }
      return;
    }
    case 'deck':
      if (!needFocus(G, 1, cmd)) return;
      spend(G, 'deck');
      return deck(G);

    // ── free decisions
    case 'build': {
      if (G.p.built < G.p.need) return say(G, `Finish the MVP first — everything goes into that automatically. ('roadmap' shows ideas for later.)`);
      if (!args.length) return roadmapView(G).forEach((l) => say(G, l));
      const picks = [];
      const only = (args[0] || '').toLowerCase() === 'only';
      for (const a of only ? args.slice(1) : args) {
        const k = a.toLowerCase().replace('#', '');
        if (k === 'refactor' || k === 'polish') picks.push(k);
        else {
          const f = G.p.backlog.find((x) => x.id === parseInt(k, 10)) || G.p.backlog.find((x) => x.n.toLowerCase().includes(k));
          if (!f) say(G, `(no feature '${a}' on the roadmap — skipped)`);
          else if (!picks.includes(f.id)) picks.push(f.id);
        }
      }
      if (!picks.length) return roadmapView(G).forEach((l) => say(G, l));
      // what you name goes first; whatever was already planned follows it ('build only …' replaces the plan)
      const rest = only ? [] : [G.p.cur, ...G.p.queue].filter((x) => x != null && !picks.includes(x) && (typeof x !== 'number' || G.p.backlog.some((f) => f.id === x)));
      const plan = [...picks, ...rest].slice(0, 8);
      G.p.cur = plan[0];
      G.p.queue = plan.slice(1);
      const nm = (x) => (typeof x === 'number' ? '“' + G.p.backlog.find((f) => f.id === x).n + '”' : x);
      return say(G, `🛠  Engineering is now on ${nm(plan[0])}${plan.length > 1 ? ', then ' + plan.slice(1).map(nm).join(', ') : ''}.${rest.length ? ` ('build only <#> …' clears the rest of the plan.)` : ''}`);
    }
    case 'mode': {
      const m = (args[0] || '').toLowerCase();
      if (!['ship', 'balanced', 'craft'].includes(m)) return say(G, `mode ship (fast, messy) | balanced | craft (slow, clean). Currently: ${G.p.mode}`);
      G.p.mode = m;
      return say(G, `Engineering mode: ${m}. ${m === 'ship' ? '“Move fast.” +30% speed, tech debt piles up.' : m === 'craft' ? '“Do it right.” −28% speed, higher quality, little debt.' : 'A sane middle.'}`);
    }
    case 'price': {
      if (!G.p.launched) return say(G, `Nothing to price yet.`);
      const gf0 = G.b.gf;
      // 'price migrate': move the customers still on the old price up to the list price
      const mig = /^(migrate|move)$/i.test(args[0] || '');
      if (mig && !gf0) return say(G, `Nobody is on an old price: every customer pays ${money(G.b.price)}.`);
      const v = mig ? G.b.price : parseNum(args[0]);
      if (isNaN(v) || v <= 0) return say(G, `price <monthly $> — currently ${money(G.b.price)}${gf0 ? ` for new customers; ${Math.round(gf0.f * 100)}% of the base still pays the old ${money(gf0.price)} ('price migrate' moves them up)` : ''}. Your current customers value it at roughly ${money(refPrice(G))} (depends on who you target). A raise can be for new customers only ('price <$> new': nobody cancels, the base keeps its old price) or for everyone ('price <$> all': the bill goes up for all of them, and some leave now and more at renewal). A price above what it is worth to them slows sales and raises churn.`);
      const old = mig ? gf0.price : G.b.price;
      const ref = refPrice(G);
      const mode = mig ? ((args[1] || '').toLowerCase() === 'confirm' ? 'all' : 'ask') : (args[1] || '').toLowerCase();
      const again = (G.flags.priceUpAt || -99) > G.week - 26;
      const up = v / old - 1;
      const share = mig ? gf0.f : 1; // who gets the new bill
      // below what customers think it is worth, an increase costs few of them; at and above it, many — and one big jump costs more than the same raise in steps
      const lossP = v > old * 1.03 ? clamp((up * (0.09 + 0.21 * clamp((v / ref - 0.9) / 0.25, 0, 1)) * (1 + Math.max(0, up - 0.2) * 2.2) * (again ? 1.8 : 1) * (v > ref ? 2.5 * Math.pow(v / ref, 2) : 1)) / clamp(fitF(G), 0.5, 1.5), 0, 0.8) : 0;
      // the ones who stay grumble until their renewal comes up
      const later = v > old * 1.1 ? clamp(up * 0.3 * (again ? 1.5 : 1) * (v > ref ? 1.8 : 1), 0, 0.35) : 0;
      if (v > old * 1.03 && G.b.cust > 0) {
        const hit = G.b.cust * share;
        const exp = Math.round(hit * lossP);
        const exp2 = Math.round((hit - exp) * later);
        const mrrAll = (G.b.cust - exp - exp2) * v;
        if (mig && mode === 'ask') {
          say(G, `💲 Not changed yet. ${fmtCust(G, Math.round(hit))} of your ${fmtCust(G, G.b.cust)} ${S(G).unit} still pay ${money(old)}; new ones pay ${money(v)}. Moving them up: about ${fmtCust(G, Math.max(exp ? 1 : 0, exp))} cancel at once${exp2 ? ` and about ${fmtCust(G, exp2)} more leave over the next quarter as renewals come up` : ''}${v > ref ? ` (they value it at about ${money(ref)}, so ${money(v)} is more than it is worth to them)` : ''}. MRR ends up near ${money((G.b.cust - exp - exp2) * v)} (now ${money(G.b.mrr)}).`);
          return say(G, `   'price migrate confirm' goes ahead. Leaving them where they are costs nothing but the ${money(hit * (v - old))} a month you are not billing.`);
        }
        if (!['all', 'new', 'confirm'].includes(mode)) {
          say(G, `💲 Not changed yet — ${money(old)} → ${money(v)} is a ${Math.round(up * 100)}% raise, and there are two ways to do it:`);
          say(G, `   'price ${Math.round(v)} new'  New customers pay ${money(v)}; your ${fmtCust(G, G.b.cust)} existing ${S(G).unit} keep ${money(old)}. Nobody cancels, MRR does not move today, and it rises as the base turns over. ('price migrate' moves the old ones up later.)`);
          say(G, `   'price ${Math.round(v)} all'  Everyone gets the new bill. About ${fmtCust(G, Math.max(exp ? 1 : 0, exp))} cancel at once${exp2 ? ` and about ${fmtCust(G, exp2)} more leave over the next quarter as renewals come up` : ''}${v > ref ? ` (they value it at about ${money(ref)}, so ${money(v)} is more than it is worth to them)` : ''}${again ? ' — it is your second raise in six months, and they will say so in public' : ''}. MRR ends up near ${money(mrrAll)} (now ${money(G.b.mrr)}).`);
          return say(G, `   They value it at ~${money(ref)}. ${up > 0.22 ? 'One big jump costs more than the same raise in two steps half a year apart.' : ''}`);
        }
        if (mode === 'new') {
          // one grandfathered group: a second raise folds the earlier one into a blended old price
          const f = gf0 ? gf0.f : 0;
          G.b.gf = { f: 1, price: f > 0 ? gf0.price * f + old * (1 - f) : old, at: G.week };
          G.b.price = v;
          recalcMrr(G);
          say(G, `💲 New customers now pay ${money(v)}; everyone already signed keeps ${money(G.b.gf.price)}. Nobody cancels. MRR ${money(G.b.mrr)} today, rising as new customers arrive.`);
          return say(G, `   ${v > ref * 1.15 ? `${money(v)} is above what customers think it is worth (~${money(ref)}): expect slower sales.` : `'price migrate' moves the old customers up when you are ready to pay for it.`}`);
        }
        const lost = Math.min(G.b.cust, Math.round(hit * lossP));
        if (lost > 0) loseCust(G, lost);
        G.flags.priceUpAt = G.week;
        if (later > 0) G.flags.priceShock = { until: G.week + 12, k: 1 - Math.pow(1 - later, 1 / 12), share: G.b.cust > 0 ? Math.max(0, hit - lost) / G.b.cust : 1, lost: 0 };
        delete G.b.gf; // everyone is on the list price now
        G.b.price = v;
        recalcMrr(G);
        say(G, `💲 ${mig ? `The old-price customers move from ${money(old)} to ${money(v)}` : `Price ${money(old)} → ${money(v)} for everyone`}. ${lost ? fmtCust(G, lost) + ' ' + S(G).unit + ' cancel over the increase' + (again ? ' — the second one in six months, and they say so publicly.' : '.') : 'Nobody blinks.'}${later > 0 ? ` The rest have the new bill in their inbox; expect more to go as renewals come up over the next quarter.` : ''}`);
        if (again) brand(G, -6);
        return say(G, `   MRR now ${money(G.b.mrr)}. ${v > ref * 1.15 ? `This is above what your customers think it's worth (~${money(ref)}) — expect much slower sales and higher churn.` : ''}`);
      }
      // a cut (or a first price): shown before it happens when it costs real money today
      if (G.b.cust > 0 && mode !== 'confirm' && mode !== 'all') {
        const drop = v < old ? 1 - v / old : 0;
        if (drop >= 0.12) {
          say(G, `💲 Not changed yet. Cutting from ${money(old)} to ${money(v)} takes MRR from ${money(G.b.mrr)} to about ${money(G.b.cust * v)} today — every customer pays less at once — in exchange for easier sales from here.`);
          return say(G, `   'price ${Math.round(v)} confirm' goes ahead. They currently value it at ~${money(ref)}.`);
        }
      }
      say(G, `💲 Price ${money(old)} → ${money(v)}.`);
      G.b.price = v;
      recalcMrr(G);
      return say(G, `   MRR now ${money(G.b.mrr)}. ${v > ref * 1.15 ? `This is above what your customers think it's worth (~${money(ref)}) — expect much slower sales and higher churn.` : v < ref * 0.7 ? `You're leaving money on the table (they value it ~${money(ref)}), but it will sell easily.` : ''}`);
    }
    case 'ads': {
      if (!G.p.launched) return say(G, `Launch first.`);
      const v = parseNum(args[0]);
      if (isNaN(v) || v < 0) return say(G, `ads <weekly $> — currently ${money(G.b.ads)}/week.`);
      G.b.ads = v;
      return say(G, `📺 Ad budget: ${money(v)}/week. ${v > 0 && G.p.fitRead != null && G.p.fitRead < 45 ? '(Careful: paid growth before PMF is a bonfire.)' : ''}`);
    }
    case 'salary': {
      const v = parseNum(args[0]);
      if (isNaN(v) || v < 0) return say(G, `salary <$/yr> — you currently pay yourself ${money(G.f.salary)}. Living costs: ${money(G.f.living * 52)}/yr.`);
      G.f.salary = v > 0 && v < 1000 ? v * 1000 : v;
      if (G.cof) G.cof.salary = G.f.salary;
      if (G.f.salary > 180000 && G.co.stage < 4) G.board.conf -= 5;
      return say(G, `Founder salary: ${money(G.f.salary)}/yr${G.cof ? ` — ${G.cof.name.split(' ')[0]} takes the same, so this costs the company ${money(G.f.salary * 2)}/yr in total` : ''}. Runway is now ${runwayWeeks(G) === Infinity ? 'unlimited (profitable)' : Math.round(runwayWeeks(G)) + ' weeks'}.${G.f.salary > 180000 && G.co.stage < 4 ? ' Your investors raise an eyebrow.' : ''}`);
    }
    case 'offer': {
      const c = findPerson(G.cands, args[0]);
      if (!c) return say(G, `Offer to whom? ('cands')`);
      return void offer(G, c, args[1] != null ? parseNum(args[1]) : null, args[2] != null ? parseNum(args[2]) : null);
    }
    case 'fire': {
      const e = findPerson(G.team, args[0]);
      if (!e) return say(G, `Fire whom? ('team')`);
      return fire(G, e);
    }
    case 'layoff': {
      const n = parseInt(args[0], 10);
      if (isNaN(n) || n < 1) return say(G, `layoff <n> [dept] — cuts the n weakest performers${args[1] ? '' : ' company-wide'}.`);
      return layoff(G, n, args[1]);
    }
    case 'hire': {
      if (G.co.stage < 2 && G.team.length < 6 && G.co.cash < 1e6) return say(G, `Bulk hiring through recruiters opens up after a Seed round (or 6+ staff, or $1M in the bank). Use 'recruit <role>' for now.`);
      const n = parseInt(args[0], 10);
      const r = (args[1] || '').toLowerCase();
      if (isNaN(n) || n < 1 || !ROLES[r] || ROLES[r].exec) return say(G, `hire <n> <eng|design|sales|marketing|support|ops>`);
      return hireBatch(G, n, r);
    }
    case 'raise': {
      if (G.thesis === 'boot') return say(G, `Bootstrapped means bootstrapped: no investors in ${G.co.name}. (Your thesis for this company — every milestone pays double LP for it.)`);
      const a0 = (args[0] || '').toLowerCase();
      if (!a0) return showRaise(G);
      if (a0 === 'cancel' || a0 === 'close' || a0 === 'stop') return G.raise ? cancelRaise(G) : say(G, 'No round in progress.');
      const key = { 'pre-seed': 'preseed', seriesa: 'a', seriesb: 'b', seriesc: 'c', seriesd: 'd', angels: 'angel' }[a0] || a0;
      return openRoundCmd(G, key, parseNum(args[1]), parseNum(args[2]));
    }
    case 'accept':
      return accept(G, args[0]);
    case 'negotiate':
      return negotiate(G, args[0], args[1]);
    case 'contract': {
      const on = (args[0] || '').toLowerCase() === 'on';
      G.flags.contractWeeks = on ? 999 : 0;
      return say(G, on ? `You hire a dev shop: $6k/week (~$26k/month) for steady, sloppy progress. Runway at that burn: ${runwayWeeks(G) === Infinity ? 'fine' : Math.round(runwayWeeks(G)) + ' weeks'}. 'contract off' stops it — don't forget it's running.` : `Dev shop contract ended.`);
    }
    case 'crunch': {
      G.co.crunch = (args[0] || '').toLowerCase() === 'on';
      return say(G, G.co.crunch ? `Crunch mode ON. Nights and weekends. +25% output; morale will bleed every week.` : `Crunch mode off. People go home for dinner.`);
    }
    case 'office': {
      G.co.office = (args[0] || '').toLowerCase() === 'on';
      return say(G, G.co.office ? `You lease an office. (+morale, ~$290/week per head)` : `Fully remote. Lease terminated.`);
    }
    case 'pivot': {
      if (!G.p.launched && G.week < 8) return say(G, `You haven't even tested this idea yet. Talk to customers first.`);
      if ((G.flags.pivotCd || 0) > G.week) return say(G, `You pivoted ${20 - (G.flags.pivotCd - G.week)} weeks ago. The team needs ${G.flags.pivotCd - G.week} more weeks before another one.`);
      if ((args[0] || '').toLowerCase() !== 'confirm') {
        return say(G, `PIVOT: new problem, same team. You get a NEW idea — usually a better one, because your ${Math.round(G.p.insight)} insight carries over (higher starting fit and ceiling) — with fresh segments to explore. Cost: the roadmap is wiped, ~60% of customers leave, morale dips. (Cheaper first: try a different segment with 'target'.) → 'pivot confirm'`);
      }
      return doPivot(G);
    }
    case 'expand': {
      if (G.co.stage < 3) return say(G, `Expansion needs Series A scale.`);
      if ((G.flags.expansions || 0) >= 3) return say(G, `You're already everywhere.`);
      if (G.flags.expDisc && G.agenda && !G.agenda.some((a) => a.key === 'expdisc')) G.flags.expDisc = null;
      const cost = Math.max(750000, G.b.mrr * 4) * (G.flags.expDisc || 1);
      if (G.co.cash < cost) return say(G, `Expansion costs ${money(cost)}. You have ${money(G.co.cash)}.`);
      if ((args[0] || '').toLowerCase() !== 'confirm') return say(G, `OPEN A NEW MARKET: ${money(cost)} up front (you have ${money(G.co.cash)}), live in ~16 weeks. Your addressable market grows 80% and lead flow 20% — a way across the chasm when the early adopters run out. ${3 - (G.flags.expansions || 0)} of 3 expansions left. → 'expand confirm'`);
      addCash(G, -cost);
      if (G.flags.expDisc) (G.flags.expDisc = null), (G.agenda = (G.agenda || []).filter((a) => a.key !== 'expdisc'));
      G.flags.expansions = (G.flags.expansions || 0) + 1;
      later(G, 16, 'expand', {});
      return say(G, `🌍 You commit ${money(cost)} to opening a new market. Live in ~16 weeks.`);
    }
    case 'ipo': {
      if (G.flags.ipoPrep) return say(G, `IPO already in motion: ${G.flags.ipoPrep - G.week}w to pricing.`);
      const arr = G.b.mrr * 12;
      if (G.co.stage < 5 || arr < 80e6 || !hasExec(G, 'cfo')) return say(G, `Not IPO-ready. Need: Series C+ (${stageName(G)}), $80M ARR (${money(arr)}), and a CFO (${hasExec(G, 'cfo') ? 'yes' : 'no'}).`);
      addCash(G, -4e6);
      G.flags.ipoPrep = G.week + 20;
      later(G, 20, 'ipo', {});
      news(G, `${G.co.name} files confidentially for IPO`);
      return say(G, `🏛  You hire bankers and file the S-1. $4M in fees. Pricing in 20 weeks. Don't miss a quarter.`);
    }
    case 'shutdown': {
      if ((args[0] || '').toLowerCase() !== 'confirm') return say(G, `Wind down ${G.co.name}? Remaining cash goes back to investors. Type 'shutdown confirm'.`);
      endRun(G, 'shutdown', { text: `You wind the company down properly: severance paid, customers migrated, investors made as whole as possible. It's the most adult thing you've ever done. People will work with you again.` });
      return;
    }
    case 'end':
      endWeek(G, world);
      if (!G.over) {
        dash(G, world, P.profile).forEach((l) => say(G, l));
        eventBlock(G).forEach((l) => say(G, l));
        const t = tip(G);
        if (t) say(G, t);
      }
      return G.evq.length ? 'stop' : undefined;
    default:
      if (leakCmd(G, cmd, args)) return;
      if (crisisCmd(G, cmd, args)) return;
      if (casesCmd(G, cmd, args)) return;
      if (mechCmd(G, cmd, args)) return;
      say(G, `Unknown command '${cmd}'. Try 'actions' or 'help'.`);
      return 'stop';
  }
}
function openRoundCmd(G, key, amt, post) {
  if (!ROUNDS[key]) return say(G, `Unknown round '${key}'. 'raise' lists what's available.`);
  openRound(G, key, amt, post);
  if (G.raise && G.flags.deckPrep) {
    G.raise.deck = Math.min(9, G.flags.deckPrep);
    G.flags.deckPrep = 0;
  }
}
function doPivot(G) {
  const p = G.p;
  const adj = { consumer: -8, marketplace: -5, ai: -3, enterprise: 3 }[G.co.sector] || 0;
  p.fitCap = clamp(Math.round(gauss(G, 62, 8)) + Math.round(adj / 2) + (G.flags.pivotBonus ? 5 : 0), 48, 82);
  p.fit = clamp(ri(G, 20, 32) + Math.min(p.insight, 25) * 0.6 + (G.flags.pivotBonus || 0) + adj, 12, p.fitCap - 5);
  G.flags.pivotBonus = 0;
  p.insight *= 0.5;
  p.fitRead = null;
  p.reads = 0;
  p.backlog = [];
  p.queue = [];
  p.cur = null;
  p.shipped = [];
  initMarket(G);
  initDeals(G);
  for (let i = 0; i < 5; i++) addIdea(G);
  debt(G, 10);
  const lost = G.p.launched ? losePct(G, 0.6) : 0;
  G.b.leads *= 0.3;
  G.co.brand *= 0.7;
  recalcMrr(G);
  morale(G, -8);
  if (G.cof) G.cof.conviction = clamp(G.cof.conviction - 6, 0, 100);
  G.st.pivots++;
  G.flags.pivotCd = G.week + 20;
  G.m = { ...G.m, churn: 1, conv: 1, viral: 0 };
  say(G, `🔄 PIVOT. You stand in front of ${G.team.length ? 'the team' : 'the mirror'} and say it out loud: “What we built isn't working. Here's what we're doing instead.”`);
  say(G, `   ${lost ? fmtCust(G, lost) + ' ' + S(G).unit + ' leave. ' : ''}New roadmap, new market, same codebase (messier). Talk to users to find out if this one is real.`);
  news(G, `${G.co.name} pivots`);
}

function finalize(P) {
  const G = P.G;
  const o = G.over;
  if (!o || o.recorded) return [];
  o.recorded = true;
  const pr = P.profile;
  const dlp = Math.max(0, o.lp - (G.lpPaid || 0));
  pr.lp += dlp;
  pr.lpTotal += dlp;
  G.lpPaid = o.lp;
  pr.best = Math.max(pr.best || 0, o.netWorth);
  if (G.h.mrr.length > 8 && (!pr.ghost || o.peakMrr >= (pr.ghost.peak || 0))) pr.ghost = { co: G.co.name, peak: o.peakMrr, mrr: G.h.mrr.slice(0, 320).map((x) => Math.round(x)) };
  pr.runs.push({ co: G.co.name, sector: G.co.sector, outcome: o.outcome, title: o.title, week: o.week, peakMrr: o.peakMrr, peakVal: o.peakVal, netWorth: o.netWorth, lp: o.lp });
  if (o.outcome === 'acquired' || o.outcome === 'acquihire') G.ach.exit = G.week;
  if (o.outcome === 'ipo') (G.ach.ipo = G.week), (G.ach.exit = G.week);
  if (o.outcome === 'ipo' && G.cap.founder >= 25) G.ach.control = G.week;
  if (o.payout >= 1e8) G.ach.bigexit = G.week;
  if (o.outcome === 'fired') G.ach.fired = G.week;
  if (o.outcome === 'burnout') G.ach.burnout = G.week;
  if (pr.runs.length >= 2 && ['bankrupt', 'fired', 'burnout', 'quit', 'shutdown'].includes(pr.runs[pr.runs.length - 2].outcome)) G.ach.phoenix = G.week;
  const newAch = [];
  for (const k of Object.keys(G.ach)) if (!pr.ach[k]) (pr.ach[k] = true), newAch.push(k);
  G.outbox.push({ kind: 'hall', entry: { player: pr.name, co: G.co.name, sector: G.co.sector, outcome: o.outcome, title: o.title, week: o.week, netWorth: o.netWorth, peakVal: o.peakVal, peakMrr: o.peakMrr } });
  const out = obituary(G);
  for (const iv of G.cap.inv || []) {
    if (!iv.player) continue;
    const sold = ['acquired', 'ipo'].includes(o.outcome);
    G.outbox.push({ kind: 'mail', to: iv.player, obj: { kind: 'back_exit', co: G.co.name, pay: sold ? Math.round(((o.price || 0) * iv.pct) / 100) : 0, how: o.outcome === 'acquired' ? 'was acquired' : o.outcome === 'ipo' ? 'went public' : o.outcome === 'acquihire' ? 'was sold for its team; investors got nothing' : 'is over' } });
  }
  for (const it of G.inbox || []) if (it.k === 'pback') G.outbox.push({ kind: 'mail', to: it.d.from, obj: { kind: 'back_no', why: 'closed the company before answering' } });
  const pay = careerOnEnd(P, G);
  if (newAch.length) out.push(`  🏅 Achievements unlocked: ${newAch.map((a) => ACHIEVEMENTS[a].n).join(', ')}`);
  out.push(`  You now have ${pr.lp} LP. Lifetime: ${pr.runs.length} compan${pr.runs.length === 1 ? 'y' : 'ies'}, best net worth ${money(pr.best)}.`);
  const afford = Object.entries(PERKS).filter(([k, p]) => !pr.perks.includes(k) && p.cost <= pr.lp);
  if (afford.length) out.push(`  You can afford: ${afford.slice(0, 5).map(([k, p]) => `${p.n} (${p.cost})`).join(' · ')} → 'legacy'`);
  out.push('');
  out.push(...whatNow(P, G, pay));
  return out;
}

// Split a command line on commas/semicolons — except that chat text (say/dm) runs to the end of the line.
export function splitInput(input) {
  const raw = String(input || '');
  const m = /(^|[,;\n])\s*(say|chat|dm|message|whisper)\s/i.exec(raw);
  const head = m ? raw.slice(0, m.index) : raw;
  const cmds = [];
  for (const c of head.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)) {
    // 'run [n]': the same week again, n times (stops at the first decision like any other line)
    const r = /^(run|coast|autopilot)(?:\s+x?(\d+))?$/i.exec(c);
    if (r) for (let i = 0; i < clamp(+(r[2] || 4), 1, 4); i++) cmds.push('again', 'end');
    else cmds.push(c);
  }
  if (m) {
    // a message runs to the end of the line — unless what follows a comma is plainly a command ('end', 'code x2', 'work 12')
    const parts = raw.slice(m.index).replace(/^[,;\n\s]+/, '').split(/[,;\n]+/);
    let k = 1;
    while (k < parts.length && !CMDLIKE.test(parts[k].trim())) k++;
    cmds.push(parts.slice(0, k).join(',').replace(/\s+/g, ' ').trim());
    if (k < parts.length) cmds.push(...splitInput(parts.slice(k).join(',')));
  }
  return cmds;
}
const CMDLIKE = /^(end|e|next|n|status|s|st|code|talk|sell|market|support|rest|network|work|pitch|build|interview|offer|go|again|run|choose|c|ch|deals|team|actions|1on1|leavers|leaks|plug|do|exp|launch|raise|deck|accept|inbox|roadmap|finance|why|rank|feed)(\s+[x#]?\d+)*$/i;
function bankLP(P) {
  const G = P.G;
  if (!G) return;
  const banked = milestoneLP(G);
  P.profile.milesLive = Object.keys(G.miles);
  P.profile.pbLive = { ...G.miles };
  const d = banked - (G.lpPaid || 0);
  if (d > 0) {
    P.profile.lp += d;
    P.profile.lpTotal += d;
    G.lpPaid = banked;
  }
}
// Messages from other players (delivered by the host).
export function deliver(P, items) {
  const out = [];
  const G = P.G && !P.G.over ? P.G : null;
  for (const it of items || []) {
    const cm = it.kind && it.kind.startsWith('back_') && it.kind !== 'back_req' && it.kind !== 'back_cancel' ? careerMail(P, it) : null;
    if (cm) out.push(...cm);
    else if (it.kind === 'dm') out.push(`✉ ${it.from}: ${it.text}`);
    else if (it.kind === 'back_req' && !G) P.out = [...(P.out || []), { kind: 'mail', to: it.from, obj: { kind: 'back_no', why: 'has no company to put it in right now' } }];
    else if (!G) continue;
    else if (it.kind === 'back_req') {
      const pct = (it.amt / (valuation(G) + it.amt)) * 100;
      const x = inboxAdd(G, 'pback', { from: it.from, amt: it.amt, title: `🪙 ${it.from} offers ${money(it.amt)} of their own money for about ${pct.toFixed(1)}% of ${G.co.name} — no board seat, no terms` }, 8);
      out.push(`📥 ${it.from}, another founder in this world, offers to put ${money(it.amt)} of their own money into ${G.co.name} for about ${pct.toFixed(1)}% → 'do ${x.id}' takes it, 'skip ${x.id}' declines.`);
    } else if (it.kind === 'back_cancel') {
      const item = (G.inbox || []).find((x) => x.k === 'pback' && x.d && x.d.from === it.from);
      if (item) {
        G.inbox = G.inbox.filter((x) => x !== item);
        G.outbox.push({ kind: 'mail', to: it.from, obj: { kind: 'back_no', why: 'had not answered when you withdrew' } });
        out.push(`📭 ${it.from} withdrew the offer to invest.`);
      }
    }
    else if (it.kind === 'partner_req') {
      if ((G.flags.partnerUntil || 0) > G.week || !G.p.launched || (G.inbox || []).some((x) => x.k === 'ppartner' && x.d && x.d.from === it.from)) continue;
      const x = inboxAdd(G, 'ppartner', { from: it.from, co: it.co, aud: it.aud, title: `🤝 ${it.co} (${it.from}) proposes a co-marketing partnership — 10 weeks of shared leads` }, 8);
      out.push(`📥 ${it.co} (${it.from}) proposes a partnership → 'do ${x.id}' to accept.`);
    } else if (it.kind === 'deal_ref') {
      const l = receiveDeal(G, it);
      if (l) out.push(l);
    } else if (it.kind === 'bid') {
      // already decided before you ever heard of it: nothing to show
      if ((items || []).some((x) => x !== it && x.from === it.from && x.acct === it.acct && (x.kind === 'bid_won' || x.kind === 'bid_out'))) continue;
      const l = receiveBid(G, it);
      if (l) out.push(l);
      else G.outbox.push({ kind: 'mail', to: it.from, obj: { kind: 'bid_no', acct: it.acct, co: G.co.name } });
    } else if (it.kind === 'bid_won' || it.kind === 'bid_out' || it.kind === 'bid_no') {
      const l = bidOver(G, it);
      if (l) out.push(l);
    } else if (it.kind === 'showcase') {
      const prize = it.place === 1 ? 20000 : 0;
      if (prize) addCash(G, prize);
      brand(G, it.place === 1 ? 25 : it.place === 2 ? 12 : 4);
      if (it.place <= 2 && G.p.launched) addLeads(G, (it.place === 1 ? 14 : 6) * S(G).scale);
      const lp = it.place === 1 ? 3 : it.place === 2 ? 1 : 0;
      P.profile.lp += lp;
      P.profile.lpTotal += lp;
      out.push(`🎤 FOUNDER SHOWCASE #${it.round}: ${G.co.name} placed ${['1st', '2nd', '3rd'][it.place - 1] || it.place + 'th'} of ${it.of} (${it.growth >= 0 ? '+' : ''}${it.growth}% in 8 weeks).${it.place === 1 ? ` You win ${money(prize)}, a wave of press and inbound leads (+3 LP).` : it.place === 2 ? ' Runner-up: some press, some leads (+1 LP).' : ' A little exposure. The winner grew faster.'} Next showcase in ${it.every} weeks.`);
    } else if (it.kind === 'eco') {
      P.profile.lp += it.lp;
      P.profile.lpTotal += it.lp;
      brand(G, 20);
      if (G.p.launched) addLeads(G, 8 * S(G).scale);
      out.push(`🌍 THE SCENE passes ${money(it.total)} in combined MRR across ${it.n} companies. A journalist writes “the ${S(G).name} moment”; your name is in paragraph ${ri(G, 2, 9)}. +${it.lp} LP, brand up${G.p.launched ? ', inbound leads' : ''}. (A rising tide — help the others and it rises faster.)`);
    } else if (it.kind === 'partner_ok') {
      // they said yes to your proposal: their own, crossed-in-the-mail proposal to you is now moot
      G.inbox = (G.inbox || []).filter((x) => x.k !== 'ppartner');
      G.flags.partnerUntil = G.week + 10;
      G.flags.partnerAud = it.aud || 8;
      out.push(`🤝 ${it.co} (${it.from}) ACCEPTED your partnership. Co-marketing is live for 10 weeks.`);
    }
  }
  return out;
}

// every company a CEO runs for the founder lives one week whenever the founder does
function sideWeeks(P, world) {
  const c = career(P);
  c.week++;
  const lines = [];
  const mine = P.G;
  for (const g of (P.side || []).slice()) {
    if (g.over) continue;
    P.G = g;
    g.out = [];
    g.auto.now = c.week;
    const m0 = g.b.mrr;
    ceoDecide(g, c.week);
    for (const a of ceoActs(g)) if (g.focus.left > 0 && !g.evq.length && !g.over) runCmd0(P, a, world);
    if (!g.over) endWeek(g, world);
    if (!g.over && ceoDecide(g, c.week) === 'lapsed') lines.push(`🏛 ${g.co.name}: an offer lapsed while it waited for its chairman.`);
    bankLP(P);
    g.out = [];
    // what a company you do not run has to tell the world travels with you, not with it
    P.out = [...(P.out || []), ...(g.outbox || []).filter((x) => x.kind === 'hall' || x.kind === 'mail')];
    g.outbox = [];
    if (g.over && !g.over.recorded) {
      const fin = finalize(P);
      P.out = [...(P.out || []), ...(g.outbox || []).filter((x) => x.kind === 'hall' || x.kind === 'mail')];
      g.outbox = [];
      lines.push(`🏛 ${g.co.name}, under CEO ${g.auto.ceo}: ${g.over.title}${g.over.payout > 0 ? ` — ${money(g.over.payout)} to you` : ''}.`, ...fin.slice(0, 6));
      P.side = P.side.filter((x) => x !== g);
      continue;
    }
    lines.push(sideLine(g, m0));
    // a profitable company you no longer run pays its owners every quarter
    if (g.week % 13 === 0 && netBurnW(g) < 0 && g.co.cash > costs(g).total * 26) {
      const pool = Math.min(-netBurnW(g) * 13 * 0.4, g.co.cash * 0.15);
      const mine2 = Math.round((pool * g.cap.founder) / 100);
      if (mine2 >= 1000) {
        addCash(g, -pool);
        c.wealth += mine2;
        g.st.divs = (g.st.divs || 0) + mine2;
        lines.push(`💵 ${g.co.name} pays its shareholders a quarterly dividend: ${money(mine2)} to you, in your own account (${money(c.wealth)} outside your companies now — 'fund' and 'angel' spend it).`);
      }
    }
  }
  P.G = mine;
  lines.push(...angelWeekly(P));
  refreshBacked(P, world);
  lines.push(...checkAmbitions(P));
  return lines;
}
function careerCmd(P, cmd, args, world) {
  const G = P.G && !P.G.over ? P.G : null;
  if (cmd === 'ambitions' || cmd === 'ambition') return [...checkAmbitions(P), ...ambitionsView(P)];
  if (cmd === 'fund') return fund(P, args);
  if (cmd === 'angel' || cmd === 'invest') return angelCmd(P, args, world);
  if (cmd === 'back') return backCmd(P, args, world);
  if (cmd === 'handover') {
    const why = handoverCheck(G);
    if (why) return [why];
    if ((args[0] || '').toLowerCase() !== 'confirm') {
      const nb = netBurnW(G) * 4.33;
      return [
        `HAND ${G.co.name.toUpperCase()} TO A CEO — it keeps running without you: the team builds and sells, the CEO makes the weekly calls, and you stay chairman with your shares. You are then free to found another company in this same world, and can take the chair back whenever you like.`,
        `   Who: ${(() => { const c = pickCeoSafe(G); return `${c.name} (${c.kind}, skill ${c.skill}/10)`; })()} · cost: a 2% equity grant · ${nb > 0 ? `the company burns ${money(nb)}/mo with ${runwayWeeks(G) === Infinity ? 'plenty of' : Math.round(runwayWeeks(G) / 4.33) + ' months of'} runway — a CEO does not fundraise for you` : `the company is profitable (${money(-nb)}/mo)`}.`,
        `   What you keep: ${G.cap.founder.toFixed(1)}% of ${G.co.name} less the grant (about ${money((paperVal(G) * (G.cap.founder - 2 * G.cap.founder / 100)) / 100)} on paper), the chairman's say on any sale, its weekly line on your screen, and dividends once it is profitable.`,
        `   What the next company starts with: your skills and your name (reputation ${Math.round(G.f.rep)}), ${money(Math.max(0, G.f.savings) + (career(P).wealth || 0))} of your own money, people from ${G.co.name} who will follow you for half pay, a first cheque from an investor who knows you, 25% less work to an MVP, and a thesis that changes that company's rules. ${(() => { const locked = Object.values(SECTORS).filter((x) => x.locked && !P.profile.perks.includes(x.locked)).map((x) => x.name); return locked.length ? `Any open sector works; ${locked.join(' and ')} unlock in 'legacy' (you hold ${P.profile.lp} LP).` : `Every sector is open to you.`; })()}`,
        `   → 'handover confirm'`,
      ];
    }
    return doHandover(P);
  }
  if (cmd === 'switch') {
    const t = findCo(P, args[0]);
    if (!t) return [`Which company? 'switch <#>' or 'switch <name>'.`, ...careerView(P)];
    if (t === G) return [`You already run ${t.co.name}.`];
    const out = [];
    let focus = null;
    if (G) {
      const why = handoverCheck(G);
      if (why) return [`You can only sit in one chair. ${why}`];
      focus = { ...G.focus };
      out.push(...doHandover(P).slice(0, 1));
    }
    out.push(...switchIn(P, t));
    if (focus) P.G.focus = focus;
    P.G.out = [];
    out.push(...status(P.G, null), ...eventBlock(P.G));
    return out;
  }
  refreshBacked(P, world);
  return [...checkAmbitions(P), ...careerView(P)];
}
export function exec(P, input, world) {
  const out = [];
  P.halt = false;
  P.blocked = false;
  let cmds = splitInput(input);
  if (!cmds.length) cmds.push('status');
  // 'go' runs whatever a decision interrupted last time (the real-time host expands it itself)
  const isGo = (c) => /^(go|resume|continue)$/i.test(c);
  if (cmds.some(isGo)) {
    const pend = P.pend || [];
    cmds = cmds.flatMap((c) => (isGo(c) ? (pend.length ? pend : ['status']) : [c]));
    P.pend = null;
  } else if (cmds.length > 1 || !/^(choose|c|ch)\b/i.test(cmds[0])) P.pend = null;
  for (let ci = 0; ci < cmds.length; ci++) {
    const line = cmds[ci];
    let [cmd, ...args] = line.split(/\s+/);
    cmd = cmd.toLowerCase();
    const G = P.G;
    career(P);
    // the career: commands that are about the founder, not about one company
    if (['companies', 'career', 'empire', 'portfolio', 'switch', 'handover', 'fund', 'ambitions', 'ambition', 'networth', 'angel', 'invest', 'back'].includes(cmd)) {
      out.push(...careerCmd(P, cmd, args, world));
      continue;
    }
    if ((!G || G.over) && ((P.side || []).some((x) => !x.over) || career(P).angel.port.some((h) => h.alive))) {
      if (/^(end|e|next|n)$/.test(cmd)) {
        out.push((P.side || []).some((x) => !x.over) ? `━━ A week as chairman ━━` : `━━ A week between companies ━━`, ...sideWeeks(P, world), ...careerView(P));
        continue;
      }
      if (/^(status|s|st|dashboard)$/.test(cmd)) {
        out.push(...careerView(P));
        continue;
      }
    }
    // meta commands (no active run needed)
    if (cmd === 'new' || (!G && !['start', 'legacy', 'buy', 'help', 'hall', 'rank', 'feed', 'say'].includes(cmd))) {
      if (G && !G.over && args[0] !== 'confirm' && cmd === 'new') {
        out.push(`You have a live company (${G.co.name}). 'shutdown confirm' first if you really want to walk away.`);
        break;
      }
      if (!G && cmd !== 'new') out.push(`Welcome, ${P.profile.name}. You have no company yet.`);
      out.push(...newGameMenu(P.profile));
      break;
    }
    if (cmd === 'start') {
      if (G && !G.over) {
        out.push(`You already run ${G.co.name}. To found another, give this one to a CEO first: 'handover' (it keeps running, and you keep your shares).`);
        break;
      }
      const [sec, bg, mode, ...nm] = args;
      const s = SECTORS[(sec || '').toLowerCase()];
      const b = BACKGROUNDS[(bg || '').toLowerCase()];
      if (!s || !b || !['solo', 'cofounder'].includes((mode || '').toLowerCase())) {
        out.push(`Usage: start <sector> <background> <solo|cofounder> <Company Name>`);
        out.push(...newGameMenu(P.profile));
        break;
      }
      if (s.locked && !P.profile.perks.includes(s.locked)) {
        out.push(`${s.name} is locked. Unlock it in 'legacy'.`);
        break;
      }
      if (b.locked && !P.profile.perks.includes(b.locked)) {
        out.push(`${b.name} is locked. Unlock it in 'legacy'.`);
        break;
      }
      const name = nm.join(' ').slice(0, 24) || 'Untitled Startup';
      if (world && world.nameTaken && world.nameTaken(name)) {
        out.push(`There's already a company called “${name}” in this world. Pick another name.`);
        break;
      }
      const seed = (world && world.seed ? world.seed() : Math.floor(Math.random() * 2 ** 31)) | 0;
      const pf = P.profile;
      pf.milesSeen = [...new Set([...(pf.milesSeen || []), ...(pf.milesLive || [])])];
      pf.milesLive = [];
      pf.pb = pf.pb || {};
      for (const [k, w] of Object.entries(pf.pbLive || {})) pf.pb[k] = pf.pb[k] == null ? w : Math.min(pf.pb[k], w);
      pf.pbLive = {};
      P.G = newRun(P.profile, { sector: sec.toLowerCase(), bg: bg.toLowerCase(), cof: mode.toLowerCase() === 'cofounder', name, seed, side: P.side || [] });
      P.G.seenMiles = pf.milesSeen.slice();
      P.G.pb = { ...pf.pb };
      const G2 = P.G;
      const carried = carryFounder(P, G2, true);
      out.push(`╔══════════════════════════════════════════════════════════╗`);
      out.push(`  DAY ONE — ${name}`);
      out.push(`╚══════════════════════════════════════════════════════════╝`);
      if (G2.nth) {
        out.push(`No job to quit this time. On Monday it's you, a laptop, ${money(G2.f.savings)} in savings${G2.cof ? ', and ' + G2.cof.name + ' — your cofounder' : ''}.`);
        out.push(`What's different in company #${G2.nth}:`);
        out.push(`  · You've built an MVP before — this one needs 25% less work.`);
        if (G2.flags.selfFund) out.push(`  · You put ${money(G2.flags.selfFund)} of your own money from the last one into this.`);
        out.push(`  · Investors and candidates know your name (reputation ${Math.round(G2.f.rep)}).`);
        if (G2.ghost) out.push(`  · 👻 You are racing ${G2.ghost.co}: it had ${money(G2.ghost.mrr[25] || 0)} MRR at week 26 and ${money(G2.ghost.mrr[51] || G2.ghost.mrr[G2.ghost.mrr.length - 1] || 0)} at week ${G2.ghost.mrr.length > 51 ? 52 : G2.ghost.mrr.length}. Beat it.`);
        out.push(`  · And you get to pick a thesis that changes the rules (below).`);
        if (G2.evq.some((e) => e.id === 'alumni')) out.push(`  · You are not starting alone: people who worked for you want in, and an old investor will write the first cheque without a deck (the next two decisions).`);
        if (carried) out.push(`  · This is the same world and the same you: your skills came with you${career(P).wealth >= 1000 ? `, and ${money(career(P).wealth)} of your own money sits outside the company ('fund <$>' puts it in, no dilution)` : ''}.`);
        if ((P.side || []).some((x) => !x.over)) out.push(`  · ${P.side.filter((x) => !x.over).map((x) => x.co.name).join(' and ')} keep${P.side.filter((x) => !x.over).length === 1 ? 's' : ''} running under ${P.side.filter((x) => !x.over).length === 1 ? 'its CEO' : 'their CEOs'} while you build this ('companies').`);
      } else out.push(`You quit your job on a Friday. On Monday it's you, a laptop, ${money(G2.f.savings)} in savings${G2.cof ? ', and ' + G2.cof.name + ' — your cofounder' : ''}.`);
      out.push(`The idea: ${/^[aeiou]/i.test(s.name) ? 'an' : 'a'} ${/^(AI|B2B)\b/.test(s.name) ? s.name : s.name.toLowerCase()} startup. You think it's brilliant. The market has not been consulted.`);
      out.push(`Three rivals are already out there: ${G2.rivals.map((r) => r.name).join(', ')}.`);
      out.push(...mechIntro(G2));
      out.push('');
      G2.out = [];
      out.push(...status(G2, world));
      out.push(...eventBlock(G2));
      const t = tip(G2);
      if (t) out.push(t);
      G2.outbox.push({ kind: 'news', text: `🌱 ${P.profile.name} founds ${name} (${s.name})`, week: 0 });
      continue;
    }
    if (cmd === 'buy') {
      const k = (args[0] || '').toLowerCase();
      const p = PERKS[k];
      const pr = P.profile;
      if (!p) out.push(`No such perk. 'legacy' lists them.`);
      else if (pr.perks.includes(k)) out.push(`You already have ${p.n}.`);
      else if (p.needsExit && !pr.runs.some((r) => ['acquired', 'ipo', 'acquihire'].includes(r.outcome))) out.push(`${p.n} requires a prior exit.`);
      else if (pr.lp < p.cost) out.push(`${p.n} costs ${p.cost} LP. You have ${pr.lp}.`);
      else {
        pr.lp -= p.cost;
        pr.perks.push(k);
        let when = G && !G.over ? ' Applies from your next company.' : '';
        if (G && !G.over && p.now) {
          const sk = { techchops: 'tech', closer: 'sales', taste: 'product', captain: 'lead', pitchman: 'raise' }[k];
          if (sk) G.f.skills[sk] = Math.min(10, G.f.skills[sk] + 2);
          if (k === 'marathon') G.f.costMult = 0.75;
          if (k === 'known') G.f.rep += 15;
          if (k === 'scars') for (const sg of G.mk.segs) sg.sc = true;
          if (!G.perks.includes(k)) G.perks.push(k);
          when = ' In effect right now, and in every future company.';
        }
        out.push(`✦ Unlocked: ${p.n} — ${p.d} (${pr.lp} LP left)${when}`);
      }
      continue;
    }
    if (!G) {
      // legacy/help/world without a run
      const fake = { out: [], over: { title: '' }, co: { name: '' } };
      if (cmd === 'legacy') out.push(...legacyView(P.profile));
      else if (cmd === 'help') out.push(...helpText(args[0]));
      else if (world && world[cmd]) out.push(...(cmd === 'say' ? world.say(args.join(' ')) : world[cmd]()));
      continue;
    }
    G.out = [];
    if (!G.dl) initDeals(G);
    G.empire = empireLine(P);
    const wk0 = G.week;
    const r = runCmd(P, line, world);
    out.push(...G.out);
    G.out = [];
    bankLP(P);
    if (G.week > wk0 || (G.over && !G.over.recorded && /^(end|e|next|n)$/.test(cmd))) out.push(...sideWeeks(P, world));
    if (G.over && !G.over.recorded) {
      out.push(...finalize(P));
      break;
    }
    if (r === 'stop' || r === 'blocked') {
      P.halt = true;
      P.blocked = r === 'blocked'; // the command itself did not run: it stays on the list
      const rest = cmds.slice(ci + (P.blocked ? 0 : 1));
      if (rest.length && (ci < cmds.length - 1 || P.blocked)) {
        if (G.evq.length) P.pend = rest;
        if (ci < cmds.length - 1) out.push(G.evq.length ? `(⏸ paused before: ${rest.join(', ')} — a decision came up. 'choose <n>', then 'go' runs the rest: e.g. 'choose 1, go')` : `(not run: ${rest.join(', ')} — fix the command above)`);
      }
      break;
    }
  }
  return out.join('\n');
}

// summary for leaderboards
export function summary(P) {
  // the company you run, or the biggest one a CEO runs for you
  const G = P.G && !P.G.over ? P.G : (P.side || []).filter((x) => !x.over).sort((a, b) => b.b.mrr - a.b.mrr)[0] || P.G;
  // the founder outlives the company: what they are worth today and how much they have going at once
  const side = (P.side || []).filter((x) => !x.over);
  const car = { nw: Math.round(netWorth(P).total), cos: side.length + (P.G && !P.G.over ? 1 : 0), ceo: side.length, bets: career(P).angel.port.filter((h) => h.alive).length };
  if (!G) return { player: P.profile.name, co: null, lpTotal: P.profile.lpTotal, runs: P.profile.runs.length, best: P.profile.best || 0, ...car };
  return {
    ...car,
    player: P.profile.name, co: G.co.name, sector: G.co.sector, stage: STAGES[G.co.stage], week: G.week, mrr: G.b.mrr, val: G.over ? 0 : paperVal(G),
    cash: G.co.cash, team: G.team.length, over: G.over ? G.over.title : null, lpTotal: P.profile.lpTotal, runs: P.profile.runs.length, best: P.profile.best || 0,
    mrr8: G.h.mrr.length > 8 ? G.h.mrr[G.h.mrr.length - 9] : 0, t: Date.now(),
    quality: G.p.quality, own: G.cap.founder, seg: G.mk && primary(G) ? primary(G).n : null, cust: G.b.cust, launched: G.p.launched, lp: P.profile.lp,
  };
}
