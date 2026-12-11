// DEFAULT ALIVE — core engine: state, commands, weekly simulation.
// Pure: exec(P, input, world) mutates P = { profile, G } and returns text.
import { SECTORS, BACKGROUNDS, FEATURES, SECTOR_FEATURES, ROLES, STAGES, MILESTONES, SIDE_MILESTONES, PERKS, ACHIEVEMENTS, FIRST, LAST, CO_A, CO_B, SMB_NAMES, ENT_NAMES, BIGCOS, MEDIA, ROUNDS } from './data.js';
import { rnd, ri, rf, pick, chance, gauss, clamp, money, parseNum, shuffle, pct } from './util.js';
import {
  S, say, story, news, later, energy, eff, xp, rep, morale, avgMorale, dept, deptOutput, hasExec, effFit, fitF, qualF, priceF, margin, tam, climF, climLabel,
  costs, revenueW, netBurnW, runwayWeeks, growthMo, valuation, addCash, addCust, unitN, loseCust, losePct, addLeads, recalcMrr, fitChange, qual, debt, brand, rivalPressure, fmtCust, stageName, dilute, defaultAlive,
} from './core.js';
import { recruit, interview, offer, fire, layoff, oneOnOne, allHands, hireBatch, arriveHire, teamWeekly, teamView, candLine, findPerson, personName } from './team.js';
import { genInvestors, openRound, showRaise, pitch, deck, accept, negotiate, cancelRaise, raiseWeekly, capView } from './raise.js';
import { EVENTS, rollEvents, fireEvent, currentEvent, resolveEvent } from './events.js';
import { endRun, obituary } from './endgame.js';
import { status, eventBlock, tip, actionsList, roadmapView, financeView, rivalsView, goalsView, helpText, legacyView, newGameMenu, milestoneProgress } from './render.js';

export const VERSION = 1;

export function newProfile(name) {
  return { name, lp: 0, lpTotal: 0, perks: [], ach: {}, runs: [], best: 0 };
}

function mkFeature(G, t) {
  const cx = 1 + Math.min(G.p.shipped.length, 30) * 0.035;
  return { id: G.p.fid++, n: t.n, cost: Math.round((t.cost * cx) / 5) * 5, fx: t.fx, need: clamp(Math.round(gauss(G, t.base, 2.2)), 0, 10), known: 0, est: 0, done: 0 };
}
function featurePool(G) {
  const have = new Set([...G.p.backlog.map((f) => f.n), ...G.p.shipped]);
  return [...FEATURES, ...(SECTOR_FEATURES[G.co.sector] || [])].filter((t) => !have.has(t.n));
}
function addIdea(G) {
  let pool = featurePool(G);
  if (!pool.length) {
    // late game: sequels
    const base = pick(G, FEATURES);
    const gen = (G.p.gen = (G.p.gen || 1) + 1);
    const f = mkFeature(G, { n: `${base.n} ${gen}.0`, cost: Math.round(base.cost * 1.5), fx: base.fx, base: base.base - 0.5 });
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
    m: { margin: 0, tam: 1, viral: 0, churn: 1, conv: 1, leads: 1, hype: 0 },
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
  G.p.fitCap = clamp(Math.round(gauss(G, 68, 14)) + Math.round(adj / 2), 40, 97);
  G.p.fit = clamp(ri(G, 10, 30) + (b.fitBonus || 0) + f.skills.product + adj, 5, G.p.fitCap - 8);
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
  return G;
}
function mkRival(G) {
  let name;
  do name = pick(G, CO_A) + pick(G, CO_B);
  while (G.rivals.some((r) => r.name === name) || name.toLowerCase() === G.co.name.toLowerCase());
  return { name, founder: pick(G, FIRST) + ' ' + pick(G, LAST), str: ri(G, 14, 42), funding: ri(G, 0, 30) * 1e5, alive: true, note: '' };
}
function resetWeek(G) {
  G.wk = { story: [], codePts: 0, newC: 0, lostC: 0, acted: 0, rested: 0, support: false };
}

// ───────────────────────── focus actions ─────────────────────────
const ECOST = { code: 6, talk: 5, sell: 7, market: 5, support: 4, recruit: 4, interview: 3, '1on1': 3, allhands: 4, network: 5, pitch: 7, deck: 4, launch: 6, apply: 5 };

const QUOTES = {
  low: ['“It\'s... fine? I forgot I signed up.”', '“Cool demo. Not sure when I\'d use it.”', '“My nephew could build this in a weekend.”', '“We tried it for a week and went back to spreadsheets.”'],
  mid: ['“I like it. I\'d be a little annoyed if it disappeared.”', '“It saves me maybe an hour a week.”', '“Pretty good. Missing a couple of things we need.”', '“We use it. Not everyone on the team does.”'],
  high: ['“If you shut this down I will personally riot.”', '“I\'ve told six people about it this month.”', '“Take my money. Seriously, can I pay annually?”', '“This is the first thing I open every morning.”'],
};
const quote = (G) => pick(G, QUOTES[effFit(G) >= 62 ? 'high' : effFit(G) >= 40 ? 'mid' : 'low']);

function doCode(G) {
  const crit = chance(G, 0.08);
  const pts = (3 + G.f.skills.tech * 0.85) * eff(G) * (crit ? 2 : 1);
  G.wk.codePts += pts;
  xp(G, 'tech', 1);
  say(G, `⌨  You put your head down and code. +${pts.toFixed(0)} build points${crit ? ' — deep flow state, double output!' : ''}.`);
}
function readFit(G) {
  const sd = G.perks.includes('scars') ? 4.5 : 9;
  const r = clamp(G.p.fit + gauss(G, 0, sd), 0, 100);
  G.p.fitRead = G.p.fitRead == null ? r : G.p.fitRead * 0.55 + r * 0.45;
  G.p.reads++;
}
function doTalk(G) {
  const n = ri(G, 2, 4);
  G.p.interviews += n;
  G.p.insight += 1 + G.f.skills.product * 0.15;
  fitChange(G, ((0.12 + G.f.skills.product * 0.03) * eff(G)) / (1 + G.p.interviews / 60));
  readFit(G);
  xp(G, 'product', 1);
  say(G, `🗣  You talk to ${n} ${G.p.launched ? 'users' : 'potential customers'}. ${quote(G)}`);
  // reveal demand
  const unknown = shuffle(G, G.p.backlog.filter((f) => f.known < 2)).slice(0, 2);
  for (const f of unknown) {
    f.known++;
    f.est = f.known === 2 ? f.need : clamp(f.need + ri(G, -2, 2), 0, 10);
    const st = '★'.repeat(Math.round(f.est / 2)) + '☆'.repeat(5 - Math.round(f.est / 2));
    say(G, `   · On “${f.n}”: ${f.est >= 7 ? 'eyes light up' : f.est >= 4 ? 'polite interest' : 'shrugs'} — demand ${st}${f.known === 1 ? ' (rough)' : ' (confirmed)'}`);
  }
  if (chance(G, 0.35) || G.p.backlog.length < 3) {
    const f = addIdea(G);
    say(G, `   · New idea from the conversations: “${f.n}” added to the roadmap.`);
  }
  if (!G.p.launched && chance(G, 0.4)) {
    addLeads(G, ri(G, 1, 2) * S(G).scale);
    say(G, `   · One of them asks to be told the moment it launches. (waitlist +)`);
  }
  if (G.p.fit >= G.p.fitCap - 4 && G.p.interviews >= 8 && G.p.fitCap < 70) say(G, `   · A nagging pattern: people LIKE it, nobody NEEDS it. This idea may have a ceiling. (A 'pivot' re-rolls the market.)`);
  say(G, `   PMF read: ${G.p.fitRead >= 72 ? 'strong pull' : G.p.fitRead >= 58 ? 'real interest' : G.p.fitRead >= 42 ? 'lukewarm' : 'weak'} · ${Math.round(clamp(G.p.fitRead * 0.6, 0, 100))}% would be “very disappointed” without it (40%+ = product-market fit).`);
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
  const tries = (2 + sk * 0.6) * s.scale * eff(G);
  const used = Math.min(G.b.leads, tries);
  const rate = clamp(conv * 2.2 + sk * 0.02, 0.02, 0.8);
  let won = used * rate;
  let msg = '';
  if (used < tries) {
    const cold = (tries - used) * 0.5;
    won += cold * rate * 0.5;
    addLeads(G, cold * 0.5);
    msg = ' (pipeline was thin — you spent time cold-calling)';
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
      say(G, `📞 You sell. Closed ${fmtCust(G, n)} new ${unitN(G, n)} (+${money(n * G.b.price)} MRR).${msg}`);
    }
  } else say(G, `📞 You sell all day. Lots of “maybe next quarter.” Nothing closed.${msg}`);
}
function doMarket(G) {
  const s = S(G);
  const crit = chance(G, 0.1);
  brand(G, (6 + G.f.skills.product * 0.8 + G.f.skills.sales * 0.4) * (crit ? 3 : 1));
  const l = (3 + G.f.skills.product * 0.5 + Math.sqrt(G.co.brand) * 0.25) * s.scale * Math.pow(fitF(G), 0.3) * eff(G) * (crit ? 4 : 1);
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
  const f = G.p.backlog.filter((x) => x.known < 2)[0];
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
  const luck = clamp(gauss(G, 1, 0.45), 0.35, 2.6);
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
  addLeads(G, size);
  brand(G, 20 * luck);
  const rank = luck > 1.7 ? '#1 Product of the Day' : luck > 1.2 ? '#3 Product of the Day' : luck > 0.8 ? 'a respectable #9' : 'page two. Crickets';
  say(G, `🚀 ${re ? 'RELAUNCH' : 'LAUNCH DAY'}. You post ${G.co.name} on ${MEDIA.launch} and refresh the page 400 times. Result: ${rank}.`);
  say(G, `   +${fmtCust(G, size)} leads flooding in${!re && G.b.cust ? `, and ${fmtCust(G, G.b.cust)} ${s.unit} from your waitlist & LOIs signed up on day one (MRR ${money(G.b.mrr)})` : ''}.`);
  if (!re) {
    say(G, `   The product is live. New actions unlocked: sell, market, support, price, ads, roadmap/build.`);
    news(G, `🚀 ${G.co.name} launches (${s.name}) — ${rank} on ${MEDIA.launch}`, 'launch');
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
  const compF = 1 - clamp((rivalPressure(G) - G.p.quality) / 250, 0, 0.3);
  return clamp(0.03 * fitF(G) * qualF(G) * priceF(G) * G.m.conv * compF, 0.002, 0.16);
}

// ───────────────────────── build ─────────────────────────
function shipFeature(G, f) {
  G.p.backlog = G.p.backlog.filter((x) => x !== f);
  G.p.shipped.push(f.n);
  const ins = 1 + Math.min(G.p.insight, 25) * 0.02;
  const room = clamp((G.p.fitCap - G.p.fit) / 35, 0.12, 1);
  const gain = ((f.need - 2) * 0.7 * ins + (f.fx === 'fit' ? 1 : 0)) * (f.need > 2 ? room : 1);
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
  debt(G, (f.cost / 11) * { ship: 1.6, balanced: 1, craft: 0.4 }[G.p.mode]);
  qual(G, { ship: -1.5, balanced: 0.5, craft: 2.5 }[G.p.mode]);
  G.flags.shipSince = (G.flags.shipSince || 0) + 1;
  if (G.p.launched && G.flags.shipSince >= 4 && G.week - (G.flags.lastLaunch || 0) >= 26) G.flags.canRelaunch = true;
  const react = f.need >= 7 ? 'Users are thrilled — this is what they wanted.' : f.need >= 4 ? 'A solid, appreciated improvement.' : 'Crickets. Nobody asked for this.';
  const capped = before + gain > G.p.fitCap + 0.5 ? ' (PMF is near this idea\'s ceiling.)' : '';
  story(G, `🚢 Shipped “${f.n}”. ${react}${f.fx === 'arpa' ? ' Customers now see more value — room to raise price.' : ''}${capped}`);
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
    debt(G, -pts / 4.5);
    if (p.debt <= 1) {
      story(G, 'The codebase is clean. Refactor complete.');
      p.cur = p.queue.shift() ?? null;
    }
    return;
  }
  if (p.cur === 'polish') {
    qual(G, pts / 9);
    if (p.quality >= 96) {
      story(G, 'The product is polished to a mirror shine.');
      p.cur = p.queue.shift() ?? null;
    }
    return;
  }
  let f = p.backlog.find((x) => x.id === p.cur);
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
    p.cur = next ?? null;
    f = typeof p.cur === 'number' ? p.backlog.find((x) => x.id === p.cur) : null;
    if (f) f.done += left;
  }
}

// ───────────────────────── world tick ─────────────────────────
function worldTick(G) {
  const before = climLabel(G);
  G.clim.v = clamp(G.clim.v + gauss(G, 0, 0.045) - G.clim.v * 0.012, -1, 1);
  if (chance(G, 0.012)) {
    if (chance(G, 0.55)) {
      G.clim.v = clamp(G.clim.v - rf(G, 0.4, 0.7), -1, 1);
      story(G, `📉 MARKETS: ${pick(G, ['Rate hikes spook investors.', 'A famous unicorn implodes; VCs freeze.', 'Tech stocks shed 30% in a month.', 'LPs pull back. Funds stop deploying.'])} Funding climate → ${climLabel(G)}.`);
    } else {
      G.clim.v = clamp(G.clim.v + rf(G, 0.3, 0.6), -1, 1);
      story(G, `📈 MARKETS: ${pick(G, ['A blockbuster IPO reopens the window.', 'Mega-funds announce record raises.', 'FOMO is back. Term sheets in 48 hours.'])} Funding climate → ${climLabel(G)}.`);
    }
  } else if (before !== climLabel(G)) story(G, `Funding climate shifts: ${before} → ${climLabel(G)}.`);
  if (G.clim.v < -0.55) G.flags.sawWinter = true;
  for (const r of G.rivals) {
    if (!r.alive) continue;
    r.str = clamp(r.str + rf(G, -0.1, 0.55) + Math.min(r.funding / 5e7, 0.5), 5, 95);
    if (chance(G, 0.014 * climF(G))) {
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
      story(G, `🏆 MILESTONE: ${m.n}!  (+${m.lp} LP banked)`);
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
function endWeek(G) {
  const s = S(G);
  const sc = s.scale;
  const W = G.wk;
  const unused = G.focus.left;

  // product
  let pts = W.codePts;
  const engOut = deptOutput(G, 'eng', 'eng');
  const desOut = deptOutput(G, 'eng', 'design');
  pts += engOut + desOut * 0.3;
  if (G.cof && G.cof.role === 'tech') pts += G.cof.skill * 1.3 * (0.6 + G.cof.conviction / 250);
  if (G.flags.contractWeeks > 0) {
    pts += 13;
    debt(G, 1.2);
  }
  let mult = { ship: 1.3, balanced: 1, craft: 0.72 }[G.p.mode] * (1 - G.p.debt / 160);
  if (G.flags.buildPenalty != null) {
    mult *= G.flags.buildPenalty;
    if (G.flags.buildPenaltyWeeks > 1) G.flags.buildPenaltyWeeks--;
    else (G.flags.buildPenalty = null), (G.flags.buildPenaltyWeeks = 0);
  }
  if ((G.flags.distracted || 0) > G.week) mult *= 0.5;
  applyBuild(G, pts * mult);
  qual(G, desOut * 0.1 - G.p.debt / 220 + (G.p.mode === 'craft' ? 0.15 : 0));
  if (G.p.launched) fitChange(G, -0.06 - G.rivals.filter((r) => r.alive).length * 0.015);
  if ((G.flags.accel || 0) > G.week) {
    G.p.insight += 0.5;
    fitChange(G, 0.35);
  }

  // growth
  if (G.p.launched) {
    const ff = fitF(G), qf = qualF(G), pf = priceF(G);
    const sat = clamp(1 - G.b.cust / (tam(G) * 0.5), 0.03, 1);
    const conv = baseConv(G);
    const wom = G.b.cust * (s.viral + G.m.viral) * ff * qf * sat;
    const mkOut = deptOutput(G, 'marketing');
    G.co.brand *= 0.985;
    brand(G, mkOut * 1.1);
    const content = Math.pow(G.co.brand, 0.85) * 0.07 * sc * Math.pow(ff, 0.4) * sat;
    const satScale = (2500 + G.co.brand * 6) * (1 + G.co.stage * 0.6) * Math.sqrt(G.m.tam);
    const adLeads = G.b.ads > 0 ? (G.b.ads / ((s.leadCost * (1 + G.b.ads / satScale) * (1 + Math.max(0, G.clim.v) * 0.2)) / (1 + mkOut * 0.02))) * sat : 0;
    const salesOut = deptOutput(G, 'sales') + (G.cof && G.cof.role === 'biz' ? G.cof.skill * 1.2 * (0.6 + G.cof.conviction / 250) : 0);
    const outbound = salesOut * 0.35 * sc * sat;
    const partner = (G.flags.partnerUntil || 0) > G.week ? (8 + G.b.cust * 0.012 / sc) * sc : 0;
    addLeads(G, content + adLeads + outbound + partner);
    const pool = G.b.leads;
    const cap = salesOut * 1.2 * sc;
    const worked = Math.min(pool, cap);
    const self = pool - worked;
    let won = worked * clamp(conv * 1.9, 0, 0.7) + self * conv * s.selfServe;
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
    const supCap = 8000 + supOut * 18000 + (W.support ? 15000 : 0);
    const load = G.b.mrr / supCap;
    const supF = load > 1 ? 1 + Math.min(0.6, (load - 1) * 0.12) : load < 0.7 ? 0.92 : 1;
    if (load > 1.5 && !G.flags.supWarn) {
      G.flags.supWarn = G.week;
      story(G, `🎧 Support is drowning — tickets go unanswered and churn is rising. ('recruit support')`);
    }
    const churnW = (s.churn / 4.33) * clamp(1.9 - ff * 0.75, 0.3, 2.4) * G.m.churn * supF * Math.pow(pf, -0.5) * (W.support ? 0.7 : 1);
    const lost = loseCust(G, prob(G, G.b.cust * churnW));
    if (lost > 0 && sc < 0.5) story(G, `💔 ${lost > 1 ? lost + ' accounts' : 'An account'} churned.`);
    recalcMrr(G);
    W.churnRate = churnW;
    W.conv = conv;
    W.wom = wom;
    W.content = content;
    W.adLeads = adLeads;
    W.outbound = outbound;
    W.leadsIn = content + adLeads + outbound + partner;
    const spend = G.b.ads + ((dept(G, 'marketing').reduce((a, e) => a + e.salary, 0) + dept(G, 'sales').reduce((a, e) => a + e.salary, 0)) * 1.2) / 52;
    W.cac = spend > 0 && W.newC > 0 ? spend / Math.max(W.newC - wom, 1) : 0;
  } else if (G.cof && G.cof.role === 'biz' && chance(G, 0.25)) {
    G.b.lois++;
    story(G, `${G.cof.name.split(' ')[0]} landed a letter of intent. (${G.b.lois} LOIs)`);
  }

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

  teamWeekly(G);
  G.st.peakTeam = Math.max(G.st.peakTeam, G.team.length);
  raiseWeekly(G);
  worldTick(G);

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
  const val = valuation(G);
  G.h.val.push(val);
  for (const k of ['mrr', 'cash', 'cust', 'val']) if (G.h[k].length > 80) G.h[k].shift();
  G.st.peakVal = Math.max(G.st.peakVal, val);
  G.st.peakMrr = Math.max(G.st.peakMrr, G.b.mrr);

  processPending(G);
  if (G.co.stage >= 3 && G.flags.nextBoard && G.flags.nextBoard <= G.week && !G.over) {
    G.flags.nextBoard = G.week + 13;
    fireEvent(G, 'boardmeeting');
  }
  checkMilestones(G);

  // founder
  energy(G, 0);
  f.energy = clamp(f.energy + 11 * f.stamina + unused * 6, 0, 100);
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
  let max = f.energy >= 70 ? 4 : f.energy >= 35 ? 3 : f.energy >= 15 ? 2 : 1;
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
  G.lastW = W;
  resetWeek(G);
  say(G, `━━━ Week ${G.week - 1} is over ━━━`);
  for (const l of lines.slice(0, 12)) say(G, ' • ' + l);
  if (lines.length > 12) say(G, ` • …and ${lines.length - 12} more ('log')`);
  if (G.lastW.idle && G.p.launched) say(G, ` • Engineers had nothing assigned and puttered on cleanup. ('build <#>')`);
  if (G.p.launched && chance(G, 0.3) && !G.over) say(G, ` 💬 Customer email: ${quote(G)}`);
  if (max === 0 && !G.over) say(G, ` 🏖  You're away this week. The company runs without you. ('end' to continue)`);
}

// ───────────────────────── command dispatch ─────────────────────────
const ALIASES = { s: 'status', st: 'status', a: 'actions', e: 'end', next: 'end', n: 'end', c: 'choose', ch: 'choose', fin: 'finance', money: 'finance', t: 'team', r: 'roadmap', product: 'roadmap', backlog: 'roadmap', candidates: 'cands', investors: 'raise', market: 'market', rivals: 'rivals', competitors: 'rivals', goals: 'goals', milestones: 'goals', '1:1': '1on1', oneonone: '1on1', '?': 'help', h: 'help', sleep: 'rest', vacation: 'rest', interviews: 'talk', dev: 'code', sales: 'sell', mkt: 'market', lb: 'rank', leaderboard: 'rank', chat: 'say', achievements: 'legacy', captable: 'cap' };
const INFO = new Set(['status', 'actions', 'team', 'cands', 'roadmap', 'finance', 'cap', 'rivals', 'goals', 'log', 'help', 'tips', 'rank', 'feed', 'say', 'hall', 'legacy', 'raise?']);

function needFocus(G, n = 1) {
  if (G.focus.left < n) {
    say(G, G.focus.max === 0 ? `You're out this week — no focus. 'end' to continue.` : `No focus left this week (${G.focus.max} max). 'end' the week, or make free decisions ('actions').`);
    return false;
  }
  return true;
}
function spend(G, act) {
  G.focus.left--;
  G.wk.acted++;
  energy(G, -ECOST[act]);
}

function runCmd(P, line, world) {
  const G = P.G;
  let [cmd, ...args] = line.trim().split(/\s+/);
  cmd = cmd.toLowerCase();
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
    const msg = args.join(' ').slice(0, 240);
    if (!msg) return say(G, `Usage: say <message> — posts to the founder chat everyone sees in 'feed'.`);
    for (const l of world && world.say ? world.say(msg) : ['(offline)']) say(G, l);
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

  const blocked = G.evq.length > 0 && !INFO.has(cmd) && !(cmd === 'raise' && !args.length);
  if (blocked) {
    say(G, `A decision is waiting — deal with it first:`);
    eventBlock(G).forEach((l) => say(G, l));
    return 'stop';
  }

  switch (cmd) {
    case 'status':
      status(G, world).forEach((l) => say(G, l));
      eventBlock(G).forEach((l) => say(G, l));
      return;
    case 'actions':
      return actionsList(G).forEach((l) => say(G, l));
    case 'team':
      say(G, `TEAM — ${G.team.length} employees`);
      return teamView(G).forEach((l) => say(G, l));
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
      return rivalsView(G).forEach((l) => say(G, l));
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
      for (let i = 0; i < reps; i++) {
        if (!needFocus(G)) return 'stop';
        if (cmd === 'rest') {
          G.focus.left--;
          G.wk.rested++;
          const gain = 20 * G.f.stamina;
          G.f.energy = clamp(G.f.energy + gain, 0, 100);
          say(G, `😴 You ${pick(G, ['sleep in and go for a long run', 'take a real day off', 'turn the phone off and cook dinner', 'see friends you have been ignoring'])}. Energy ${Math.round(G.f.energy)} (+${Math.round(gain)}).`);
          continue;
        }
        spend(G, cmd);
        ({ code: doCode, talk: doTalk, sell: doSell, market: doMarket, support: doSupport, network: doNetwork })[cmd](G);
        if (G.evq.length) break;
      }
      return;
    }
    case 'launch':
      if (G.p.launched && !G.flags.canRelaunch) return say(G, `Already launched. (A relaunch unlocks after shipping 4+ features, 6 months apart.)`);
      if (G.p.built < G.p.need) return say(G, `The MVP isn't done (${Math.round((G.p.built / G.p.need) * 100)}%). Keep building.`);
      if (!needFocus(G)) return 'stop';
      spend(G, 'launch');
      return doLaunch(G);
    case 'apply':
      if (G.co.stage > 1) return say(G, `You're past the accelerator stage.`);
      if (G.flags.accelDone || G.flags.accel) return say(G, `You already went through ${MEDIA.accel}.`);
      if (G.flags.applied > G.week) return say(G, `Application pending.`);
      if ((G.flags.accelRetry || 0) > G.week) return say(G, `${MEDIA.accel} applications reopen for you in ${G.flags.accelRetry - G.week}w.`);
      if (!needFocus(G)) return 'stop';
      spend(G, 'apply');
      return doApply(G);
    case 'recruit': {
      const role = (args[0] || '').toLowerCase();
      const map = { engineer: 'eng', dev: 'eng', designer: 'design', marketer: 'marketing', cs: 'support', success: 'support', finance: 'ops', vpe: 'cto', vps: 'vpsales', vpm: 'cmo' };
      const r = map[role] || role;
      if (!ROLES[r]) return say(G, `Recruit which role? eng · design · sales · marketing · support · ops${G.co.stage >= 2 ? ' · cto · vpsales · cmo · coo · cfo' : ''}`);
      if (ROLES[r].exec && G.co.stage < 2 && G.team.length < 8) return say(G, `No serious exec will join before you've raised a Seed. Build the team first.`);
      if (ROLES[r].exec && hasExec(G, r)) return say(G, `You already have a ${ROLES[r].name}.`);
      if (!needFocus(G)) return 'stop';
      spend(G, 'recruit');
      xp(G, 'lead', 1);
      return void recruit(G, r);
    }
    case 'interview': {
      const c = findPerson(G.cands, args[0]);
      if (!c) return say(G, `Interview whom? ('cands' lists candidates)`);
      if (c.interviewed) return say(G, `You already interviewed ${c.name}.`);
      if (!needFocus(G)) return 'stop';
      spend(G, 'interview');
      return interview(G, c);
    }
    case '1on1': {
      const e = findPerson(G.team, args[0]);
      if (!e) return say(G, `1:1 with whom? ('team' lists people)`);
      if (!needFocus(G)) return 'stop';
      spend(G, '1on1');
      return oneOnOne(G, e);
    }
    case 'allhands':
      if (G.team.length < 2) return say(G, `An all-hands of one is just talking to yourself.`);
      if (!needFocus(G)) return 'stop';
      spend(G, 'allhands');
      return allHands(G);
    case 'pitch': {
      if (!G.raise) return say(G, `You're not raising. 'raise' shows your options.`);
      if (!needFocus(G)) return 'stop';
      const before = G.focus.left;
      spend(G, 'pitch');
      if (!pitch(G, args[0])) {
        // refund
        G.focus.left = before;
        G.wk.acted--;
        energy(G, ECOST.pitch / (G.f.costMult || 1) * (G.f.costMult || 1));
        return 'stop';
      }
      return;
    }
    case 'deck':
      if (!needFocus(G)) return 'stop';
      spend(G, 'deck');
      return deck(G);

    // ── free decisions
    case 'build': {
      if (G.p.built < G.p.need) return say(G, `Finish the MVP first — everything goes into that automatically. ('roadmap' shows ideas for later.)`);
      if (!args.length) return roadmapView(G).forEach((l) => say(G, l));
      const picks = [];
      for (const a of args) {
        const k = a.toLowerCase().replace('#', '');
        if (k === 'refactor' || k === 'polish') picks.push(k);
        else {
          const f = G.p.backlog.find((x) => x.id === parseInt(k, 10)) || G.p.backlog.find((x) => x.n.toLowerCase().includes(k));
          if (!f) return say(G, `No feature '${a}' on the roadmap. ('roadmap')`);
          picks.push(f.id);
        }
      }
      G.p.cur = picks[0];
      G.p.queue = picks.slice(1);
      const nm = (x) => (typeof x === 'number' ? '“' + G.p.backlog.find((f) => f.id === x).n + '”' : x);
      return say(G, `🛠  Engineering is now on ${nm(picks[0])}${picks.length > 1 ? ', then ' + picks.slice(1).map(nm).join(', ') : ''}.`);
    }
    case 'mode': {
      const m = (args[0] || '').toLowerCase();
      if (!['ship', 'balanced', 'craft'].includes(m)) return say(G, `mode ship (fast, messy) | balanced | craft (slow, clean). Currently: ${G.p.mode}`);
      G.p.mode = m;
      return say(G, `Engineering mode: ${m}. ${m === 'ship' ? '“Move fast.” +30% speed, tech debt piles up.' : m === 'craft' ? '“Do it right.” −28% speed, higher quality, little debt.' : 'A sane middle.'}`);
    }
    case 'price': {
      if (!G.p.launched) return say(G, `Nothing to price yet.`);
      const v = parseNum(args[0]);
      if (isNaN(v) || v <= 0) return say(G, `price <monthly $> — currently ${money(G.b.price)}. Customers value it at roughly ${money(S(G).arpa * G.b.ref)}.`);
      const old = G.b.price;
      const ref = S(G).arpa * G.b.ref;
      if (v > old * 1.03 && G.b.cust > 0) {
        const lossP = clamp(((v / old - 1) * 0.35 * Math.max(1, v / ref)) / fitF(G), 0, 0.7);
        const lost = losePct(G, lossP);
        say(G, `💲 Price ${money(old)} → ${money(v)}. ${lost ? fmtCust(G, lost) + ' ' + S(G).unit + ' cancel over the increase.' : 'Nobody blinks.'}`);
      } else say(G, `💲 Price ${money(old)} → ${money(v)}.`);
      G.b.price = v;
      recalcMrr(G);
      return say(G, `   MRR now ${money(G.b.mrr)}. ${v > ref * 1.3 ? 'This is well above what customers think it\'s worth — expect slower sales and more churn.' : v < ref * 0.7 ? 'You\'re leaving money on the table, but it will sell easily.' : ''}`);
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
      return say(G, `Founder salary: ${money(G.f.salary)}/yr${G.cof ? ' (cofounder matched)' : ''}.${G.f.salary > 180000 && G.co.stage < 4 ? ' Your investors raise an eyebrow.' : ''}`);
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
      if (G.co.stage < 2 && G.team.length < 6) return say(G, `Bulk hiring through recruiters opens up after a Seed round (or 6+ staff). Use 'recruit <role>' for now.`);
      const n = parseInt(args[0], 10);
      const r = (args[1] || '').toLowerCase();
      if (isNaN(n) || n < 1 || !ROLES[r] || ROLES[r].exec) return say(G, `hire <n> <eng|design|sales|marketing|support|ops>`);
      return hireBatch(G, n, r);
    }
    case 'raise': {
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
      return say(G, on ? `You hire a dev shop: $6k/week for steady (sloppy) progress. 'contract off' to stop.` : `Dev shop contract ended.`);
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
        return say(G, `PIVOT: new problem, same team. Re-rolls product-market fit (your ${Math.round(G.p.insight)} insight carries over as a bonus), wipes the feature roadmap, and you'll lose ~60% of customers. Type 'pivot confirm'.`);
      }
      return doPivot(G);
    }
    case 'expand': {
      if (G.co.stage < 3) return say(G, `Expansion needs Series A scale.`);
      if ((G.flags.expansions || 0) >= 3) return say(G, `You're already everywhere.`);
      const cost = Math.max(750000, G.b.mrr * 4);
      if (G.co.cash < cost) return say(G, `Expansion costs ${money(cost)}. You have ${money(G.co.cash)}.`);
      addCash(G, -cost);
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
      endWeek(G);
      if (!G.over) {
        say(G, '');
        status(G, world).forEach((l) => say(G, l));
        eventBlock(G).forEach((l) => say(G, l));
        const t = tip(G);
        if (t) say(G, t);
      }
      return G.evq.length ? 'stop' : undefined;
    default:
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
  p.fitCap = clamp(Math.round(gauss(G, 74, 12)) + Math.round(adj / 2) + (G.flags.pivotBonus ? 6 : 0), 50, 97);
  p.fit = clamp(ri(G, 16, 34) + Math.min(p.insight, 25) * 0.6 + (G.flags.pivotBonus || 0) + adj, 8, p.fitCap - 5);
  G.flags.pivotBonus = 0;
  p.insight *= 0.5;
  p.fitRead = null;
  p.reads = 0;
  p.backlog = [];
  p.queue = [];
  p.cur = null;
  p.shipped = [];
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
  pr.lp += o.lp;
  pr.lpTotal += o.lp;
  pr.best = Math.max(pr.best || 0, o.netWorth);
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
  if (newAch.length) out.push(`  🏅 Achievements unlocked: ${newAch.map((a) => ACHIEVEMENTS[a].n).join(', ')}`);
  out.push(`  You now have ${pr.lp} LP. Lifetime: ${pr.runs.length} compan${pr.runs.length === 1 ? 'y' : 'ies'}, best net worth ${money(pr.best)}.`);
  const afford = Object.entries(PERKS).filter(([k, p]) => !pr.perks.includes(k) && p.cost <= pr.lp);
  if (afford.length) out.push(`  You can afford: ${afford.slice(0, 5).map(([k, p]) => `${p.n} (${p.cost})`).join(' · ')} → 'legacy'`);
  out.push('');
  out.push(`  Every founder you admire has a graveyard behind them. → 'new' to start the next one${pr.runs.length ? ' (investors remember you: +rep)' : ''}.`);
  return out;
}

export function exec(P, input, world) {
  const out = [];
  const cmds = String(input || '').split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
  if (!cmds.length) cmds.push('status');
  for (let ci = 0; ci < cmds.length; ci++) {
    const line = cmds[ci];
    let [cmd, ...args] = line.split(/\s+/);
    cmd = cmd.toLowerCase();
    const G = P.G;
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
        out.push(`You already run ${G.co.name}.`);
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
      const seed = (world && world.seed ? world.seed() : Math.floor(Math.random() * 2 ** 31)) | 0;
      P.G = newRun(P.profile, { sector: sec.toLowerCase(), bg: bg.toLowerCase(), cof: mode.toLowerCase() === 'cofounder', name, seed });
      const G2 = P.G;
      out.push(`╔══════════════════════════════════════════════════════════╗`);
      out.push(`  DAY ONE — ${name}`);
      out.push(`╚══════════════════════════════════════════════════════════╝`);
      out.push(`You quit your job on a Friday. On Monday it's you, a laptop, ${money(G2.f.savings)} in savings${G2.cof ? ', and ' + G2.cof.name + ' — your cofounder' : ''}.`);
      out.push(`The idea: a ${s.name.toLowerCase()} startup. You think it's brilliant. The market has not been consulted.`);
      out.push(`Three rivals are already out there: ${G2.rivals.map((r) => r.name).join(', ')}.`);
      if (P.profile.runs.length) out.push(`This is company #${P.profile.runs.length + 1}. You're not the same founder you were.`);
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
        out.push(`✦ Unlocked: ${p.n} — ${p.d} (${pr.lp} LP left)${G && !G.over ? ' Applies from your next company.' : ''}`);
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
    const r = runCmd(P, line, world);
    out.push(...G.out);
    G.out = [];
    if (G.over && !G.over.recorded) {
      out.push(...finalize(P));
      break;
    }
    if (r === 'stop') {
      if (ci < cmds.length - 1) out.push(`(skipped: ${cmds.slice(ci + 1).join(', ')})`);
      break;
    }
  }
  return out.join('\n');
}

// summary for leaderboards
export function summary(P) {
  const G = P.G;
  if (!G) return { player: P.profile.name, co: null, lpTotal: P.profile.lpTotal, runs: P.profile.runs.length, best: P.profile.best || 0 };
  return {
    player: P.profile.name, co: G.co.name, sector: G.co.sector, stage: STAGES[G.co.stage], week: G.week, mrr: G.b.mrr, val: G.over ? 0 : valuation(G),
    cash: G.co.cash, team: G.team.length, over: G.over ? G.over.title : null, lpTotal: P.profile.lpTotal, runs: P.profile.runs.length, best: P.profile.best || 0,
    quality: G.p.quality, own: G.cap.founder,
  };
}
