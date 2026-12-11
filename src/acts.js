// The middle of the game: systems that unlock as the company grows, so the months
// between launch and scale keep changing what a week looks like.
import { EVENTS, fireEvent } from './events.js';
import { pick, chance, clamp, money, bar, ri } from './util.js';
import { S, say, story, news, later, agendaAdd, agendaDrop, dilute, addCash, addCust, losePct, recalcMrr, fitChange, qual, brand, morale, rep, xp, energy, growthMo, netBurnW, personalBurnW, runwayWeeks, fmtCust, MOTION, CULTURE, STRAT, stratNow } from './core.js';
import { primary, sePct } from './market.js';
import { genCand, addEmployee, marketSalary } from './team.js';
import { ROLES, TRAITS, SMB_NAMES, ENT_NAMES, FIRST, LAST } from './data.js';

const MOTION_TEXT = {
  sales: 'SALES-LED — people sell it. Your selling and your reps close 30% more, named deals come 50% more often and 30% bigger; self-serve signups −20%, word of mouth −10%.',
  product: 'PRODUCT-LED — the product sells itself. Self-serve signups +40%, word of mouth +30%; your own selling −15%, named deals come 40% less often.',
  community: 'COMMUNITY-LED — content and audience. Marketing brings 45% more leads and your brand stops fading as fast; self-serve +10%; your own selling −5%.',
};
export const motionName = (G) => (G.gtm ? { sales: 'sales-led', product: 'product-led', community: 'community-led' }[G.gtm] : null);
export const motionLine = (G) => (G.gtm ? MOTION_TEXT[G.gtm] : null);
export function setMotion(G, k, first) {
  if (!MOTION[k]) return say(G, `motion sales | product | community — currently ${motionName(G) || 'none (unlocks at $3k MRR)'}.`);
  if (G.gtm === k) return say(G, `You're already ${motionName(G)}.`);
  if (!first) {
    if (!G.gtm) return say(G, `A go-to-market motion is a decision for a company with some revenue. It comes up at $3k MRR.`);
    if ((G.flags.motionCd || 0) > G.week) return say(G, `You changed motion ${26 - (G.flags.motionCd - G.week)} weeks ago. Another turn now would break the team — wait ${G.flags.motionCd - G.week}w.`);
    G.b.leads *= 0.5;
    morale(G, -6);
    G.flags.distracted = G.week + 4;
  }
  G.gtm = k;
  G.flags.motionCd = G.week + 26;
  say(G, `🧭 ${G.co.name} is now ${MOTION_TEXT[k]}${first ? '' : ' The switch costs you: half the pipeline no longer fits, the team grumbles, and building runs at half speed for a month.'}`);
}

// A founder's second company is never the same game: they choose what to do differently.
export const THESES = {
  boot: {
    n: 'Bootstrapped',
    l: 'Bootstrapped — no investors, ever. Customers fund it: they pay 15% more, and every milestone is worth double LP.',
    r: (G) => ((G.b.ref *= 1.15), `No pitch decks this time. If it grows, it grows on revenue — and all of it stays yours.`),
  },
  blitz: {
    n: 'Blitzscale',
    l: 'Blitzscale — your old backers wire $600k today for 12%. The whole market hears about it: every rival arms up.',
    r: (G) => {
      G.cap.founder *= 0.88;
      if (G.cap.cof) G.cap.cof *= 0.88;
      G.cap.inv.push({ id: 0, name: 'Your old backers', pct: 12, amount: 600000, pref: 1, part: false, round: 'Angel', safe: true });
      addCash(G, 600000);
      G.st.raised += 600000;
      G.co.stage = Math.max(G.co.stage, 1);
      G.co.lastPost = 5e6;
      G.co.lastRoundWeek = G.week;
      for (const r of G.rivals) r.str = Math.min(95, r.str + 12);
      return `💸 $600k lands before you have a logo. Hire now, find the market fast — the money came with a clock, and your rivals read the same announcement.`;
    },
  },
  contrarian: {
    n: 'Contrarian',
    l: 'Contrarian — a market nobody believes in: half the size and almost no rivals, but the customers who exist need it badly (PMF ceiling +10).',
    r: (G) => {
      G.m.tam *= 0.5;
      G.rivals = G.rivals.slice(0, 1);
      for (const r of G.rivals) r.str = Math.max(8, r.str - 10);
      G.p.fitCap += 10;
      G.p.fit += 5;
      return `Investors will call it “a feature, not a company”. The few customers who have this problem will call you weekly.`;
    },
  },
  hot: {
    n: 'Hot market',
    l: 'Hot market — the space everyone is piling into: twice the market, 30% more leads… and stronger, better-funded rivals from day one.',
    r: (G) => {
      G.m.tam *= 2;
      G.m.leads *= 1.3;
      for (const r of G.rivals) (r.str = Math.min(95, r.str + 14)), (r.funding += 3e6);
      return `Every week brings a new competitor's launch post. The pie is enormous. So is the queue for it.`;
    },
  },
  open: {
    n: 'Open core',
    l: 'Open core — give the core away: community-led from day one, brand and word of mouth compound early; customers pay 20% less.',
    r: (G) => {
      G.gtm = 'community';
      G.flags.motionCd = 26;
      G.co.brand += 60;
      G.m.viral += S(G).viral * 0.6;
      G.b.ref *= 0.8;
      return `The repo goes public on day one. Stars are not revenue — but they are distribution, and you'll need less of everything else.`;
    },
  },
};
EVENTS.thesis = {
  id: 'thesis', w: 0, cd: 999,
  when: () => false,
  setup: (G) => { const ks = Object.keys(THESES); const opts = []; while (opts.length < 3) { const k = pick(G, ks); if (!opts.includes(k)) opts.push(k); } return { opts }; },
  title: 'What Will You Do Differently?',
  text: (G) => `Company #${G.nth || 2}. You already know how the first year goes — so change the game. Pick a thesis for ${G.co.name}; it rewrites the rules for this company only.`,
  choices: [0, 1, 2].map((i) => ({ l: (G, d) => THESES[d.opts[i]].l, r: (G, d) => { const k = d.opts[i]; G.thesis = k; return THESES[k].r(G); } })).concat([{ l: 'No thesis. Same rules, better founder.', r: () => `Fine. Experience is its own unfair advantage.` }]),
};

const first = (n) => String(n).split(' ')[0];
// A founder's second company does not start alone in a rented room. People who worked for you before
// want in, and someone who made money on you last time will write the first cheque without a deck.
EVENTS.alumni = {
  id: 'alumni', w: 0, cd: 999,
  when: () => false,
  setup: (G) => {
    const mk = (role) => { const c = genCand(G, role, 1.2); c.skill = clamp(c.skill, 5, 8); return c; };
    const a = mk('eng');
    const b = mk(G.f.skills.sales >= 6 ? 'eng' : 'sales');
    return { a, b, from: (G.prev && G.prev.co) || 'your last company' };
  },
  title: 'Who Comes With You',
  text: (G, d) => `Word gets out in a day. Two people from ${d.from} message you before lunch. ${d.a.name} (${ROLES[d.a.role].name.toLowerCase()}, skill ${d.a.skill}/10): “I'd rather be employee one for you than employee ninety for anyone else.” ${d.b.name} (${ROLES[d.b.role].name.toLowerCase()}, skill ${d.b.skill}/10): “Half pay is fine. I've seen how this goes when you do it.”\nFounding-team terms: half their market salary and 2.5% each, vesting. A team from week one means an MVP in weeks, not months — and a payroll before there is a product.`,
  choices: [
    { l: (G, d) => `Both. ${first(d.a.name)} and ${first(d.b.name)} start Monday (${money(Math.round((marketSalary(G, d.a.role, d.a.skill) + marketSalary(G, d.b.role, d.b.skill)) * 0.5 / 12))}/mo together, 5% of the company).`, r: (G, d) => { for (const c of [d.a, d.b]) { const e = addEmployee(G, c, Math.round((marketSalary(G, c.role, c.skill) * 0.5) / 1000) * 1000, 2.5); e.morale = 90; e.joined = G.week - 6; } G.flags.alumni = 2; return `Three laptops on a borrowed table. They already know how you think, which meetings you skip, and what you mean by “done”. Nobody needs onboarding (both fully productive from day one).`; } },
    { l: (G, d) => `Just ${first(d.a.name)} for now (${money(Math.round((marketSalary(G, d.a.role, d.a.skill) * 0.5) / 12))}/mo, 2.5%).`, r: (G, d) => { const e = addEmployee(G, d.a, Math.round((marketSalary(G, d.a.role, d.a.skill) * 0.5) / 1000) * 1000, 2.5); e.morale = 90; e.joined = G.week - 6; G.flags.alumni = 1; return `${first(d.a.name)} starts Monday. ${first(d.b.name)} says the offer stands if you change your mind — it will not stand forever.`; } },
    { l: 'Not yet. Find out what this company is first.', r: () => `“Call me when you know what it is.” They mean it. You start the way you did the first time: alone with the problem.` },
  ],
};
EVENTS.firstcheck = {
  id: 'firstcheck', w: 0, cd: 999,
  when: () => false,
  setup: (G) => { const good = G.prev && (['acquired', 'ipo'].includes(G.prev.outcome) || (G.prev.peakMrr || 0) >= 100000); const amt = good ? 1000000 : 500000; return { who: `${pick(G, FIRST)} ${pick(G, LAST)}`, amt, cap: good ? 12e6 : 8e6, from: (G.prev && G.prev.co) || 'your last company' }; },
  title: 'The First Cheque',
  text: (G, d) => `${d.who} was on the cap table of ${d.from}. The call takes four minutes. “I don't need a deck. I don't need to know what it does yet. ${money(d.amt)} on a SAFE at a ${money(d.cap)} cap, wired this week. First-time founders pitch for six months to get this; you get it because of the last one.”\nIt is ${((d.amt / d.cap) * 100).toFixed(1)}% of a company that does not exist yet.`,
  choices: [
    { l: (G, d) => `Take it: ${money(d.amt)} in the bank on day one.`, r: (G, d) => { const p = (d.amt / d.cap) * 100; dilute(G, p / 100); G.cap.inv.push({ id: 0, name: d.who, pct: p, amount: d.amt, pref: 1, part: false, round: 'Pre-seed', safe: true }); addCash(G, d.amt); G.st.raised += d.amt; G.co.stage = Math.max(G.co.stage, 1); G.co.lastPost = d.cap; G.co.lastRoundWeek = G.week; return `The wire lands before you have a logo. ${first(d.who)}: “Same deal as last time. Send me the bad news first.” (No board seat; ${p.toFixed(1)}% sold.)`; } },
    { l: (G, d) => `Half: ${money(d.amt / 2)} now, on the same terms. Keep the rest of the company for a round with a product in it.`, r: (G, d) => { const amt = d.amt / 2; const p = (amt / d.cap) * 100; dilute(G, p / 100); G.cap.inv.push({ id: 0, name: d.who, pct: p, amount: amt, pref: 1, part: false, round: 'Pre-seed', safe: true }); addCash(G, amt); G.st.raised += amt; G.co.stage = Math.max(G.co.stage, 1); G.co.lastPost = d.cap; G.co.lastRoundWeek = G.week; return `“Disciplined. I like it less than you think.” ${money(amt)} arrives. (${p.toFixed(1)}% sold.)`; } },
    { l: 'No outside money yet. This one starts on your own terms.', r: (G, d) => `“Then call me first when you change your mind.” ${first(d.who)} hangs up friendly. ('fund <$>' puts your own money in whenever you want: no dilution, no board.)` },
  ],
};

const CULTURE_TEXT = {
  perf: 'HIGH BAR — everyone ships 12% more; the pace wears on people (morale drifts down every week).',
  people: 'PEOPLE FIRST — morale recovers on its own every week and people stay; output is 3% lower.',
  customer: 'CUSTOMER-OBSESSED — churn is 10% lower; building is 7% slower because every feature gets tested with users first.',
};
const STRAT_TEXT = {
  upmarket: 'MOVE UPMARKET — named deals come 30% more often and 40% bigger; self-serve signups −20%.',
  landgrab: 'LAND GRAB — marketing brings 30% more leads, word of mouth +15%; costs +8%.',
  lean: 'DEFAULT ALIVE — costs −14%; marketing −10%, the team ships 3% less.',
  craft: 'THE YEAR OF QUALITY — quality climbs and tech debt falls every week, churn −7%; new features ship 15% slower.',
};
export const cultureLine = (G) => (G.culture ? CULTURE_TEXT[G.culture] : null);
export const stratLine = (G) => (stratNow(G) ? `${STRAT_TEXT[G.strat.k]} (${G.strat.until - G.week}w left)` : null);
EVENTS.culture = {
  id: 'culture', w: 0, force: true, once: true, cd: 999,
  when: (G) => !G.culture && G.team.length >= 6,
  title: 'Who Are We?',
  text: (G) => `${G.team.length} people now, and for the first time someone was hired by a person who isn't you. Two of them had an argument this week about whether it's OK to ship on a Friday. Nobody knew the answer, because you never wrote one down. What does ${G.co.name} optimise for? (This is permanent — culture is what you do, not what you say.)`,
  choices: [
    { l: 'A high bar: output +12%, but the pace wears people down (morale drifts lower).', r: (G) => ((G.culture = 'perf'), `“We are a pro sports team, not a family.” Some people sit up straighter. Some update their LinkedIn.`) },
    { l: 'People first: morale heals by itself and people stay; output −3%.', r: (G) => ((G.culture = 'people'), `No heroics, real weekends, honest 1:1s. It's slower, and nobody is looking at the door.`) },
    { l: 'Customer-obsessed: churn −10%; building 7% slower (everything gets tested with users).', r: (G) => ((G.culture = 'customer'), `Every engineer does a support shift. Every roadmap item has a customer's name on it.`) },
  ],
};
EVENTS.strategy = {
  id: 'strategy', w: 0, force: true, cd: 20,
  when: (G) => G.p.launched && G.b.mrr >= 40000 && !stratNow(G),
  title: 'The Offsite',
  text: (G) => `${G.strat ? `Last year's push — ${STRAT_TEXT[G.strat.k].split(' — ')[0].toLowerCase()} — has run its course. ` : ''}A rented room, a whiteboard, too many sticky notes. ${money(G.b.mrr)} MRR means you can finally do one thing properly instead of five things badly. Pick ${G.co.name}'s big push for the next 26 weeks:`,
  choices: [
    { l: 'Move upmarket: named deals +30% and 40% bigger; self-serve −20%.', k: 'upmarket' },
    { l: 'Land grab: marketing leads +30%, word of mouth +15%; costs +8%.', k: 'landgrab' },
    { l: 'Default alive: costs −14%; marketing −10%, output −3%.', k: 'lean' },
    { l: 'The year of quality: quality up and debt down weekly, churn −7%; features 15% slower.', k: 'craft' },
  ].map((c) => ({ l: c.l, r: (G) => ((G.strat = { k: c.k, until: G.week + 26 }), `It goes on the wall: ${STRAT_TEXT[c.k].split(' — ')[0]}. For 26 weeks, everything else is a distraction.`) })),
};

EVENTS.motion = {
  id: 'motion', w: 0, force: true, once: true, cd: 999,
  when: (G) => G.p.launched && !G.gtm && G.b.mrr >= 3000,
  title: 'How Do We Sell This?',
  text: (G) => `${money(G.b.mrr)} MRR — and every customer so far arrived a different way: a cold email, a forum post, a friend of a friend. That stops scaling about now. Pick ONE go-to-market motion and build the company around it. ('motion <name>' changes it later, at the cost of a painful month.)`,
  choices: [
    { l: 'Sales-led: you and your reps close +30%, named deals +50% and bigger. Self-serve −20%.', r: (G) => (setMotion(G, 'sales', true), `Quota, pipeline reviews, a CRM nobody updates. You are a sales company now.`) },
    { l: 'Product-led: self-serve +40%, word of mouth +30%. Your selling −15%, far fewer big deals.', r: (G) => (setMotion(G, 'product', true), `Signup, aha-moment, upgrade prompt. The product is the salesperson now.`) },
    { l: 'Community-led: marketing +45% leads, brand compounds. Your selling −5%.', r: (G) => (setMotion(G, 'community', true), `A newsletter, a forum, a point of view. People will know your name before they know your price.`) },
  ],
};

EVENTS.plans = {
  id: 'plans', w: 0, force: true, once: true, cd: 999,
  when: (G) => G.p.launched && !G.flags.plans && G.b.mrr >= 8000,
  title: 'The Pricing Page',
  text: (G) => `Your biggest customers keep asking for an annual contract, your smallest keep asking for a cheaper plan, and your pricing page is still one number you made up in week ${G.p.launchWeek || 12}. Time to decide how ${G.co.name} charges.`,
  choices: [
    { l: 'Annual contracts, two months free: cash up front and stickier customers — at a discount.', r: (G) => { G.flags.plans = 'annual'; const c = Math.round(G.b.mrr * 2); addCash(G, c); G.m.churn = Math.max(0.55, G.m.churn * 0.86); G.b.ref *= 0.95; recalcMrr(G); return `A third of your customers prepay for the year: ${money(c)} lands in the bank this week, and people who paid for twelve months don't cancel in month three (churn −14%). The discount shaves what an account is worth (−5%).`; } },
    { l: 'Good / better / best tiers: more revenue per account, a more confusing page.', r: (G) => { G.flags.plans = 'tiers'; G.b.ref = Math.min(3.5, G.b.ref * 1.14); G.m.conv *= 0.95; G.flags.focusPenalty = 1; recalcMrr(G); return `Three columns, one highlighted “most popular”. The serious customers pick the big one (value per account +14%); a few visitors stare at the comparison table and leave (conversion −5%). Rebuilding billing eats part of your next week.`; } },
    { l: 'One price, month to month. Simple sells.', r: (G) => { G.flags.plans = 'simple'; G.m.conv = Math.min(1.5, G.m.conv * 1.05); G.m.churn *= 1.03; return `No tiers, no contracts, cancel any time. It converts (conversion +5%) — and “cancel any time” is a promise customers take you up on (churn +3%).`; } },
  ],
};

EVENTS.showdown = {
  id: 'showdown', w: 0, force: true, once: true, cd: 999,
  when: (G) => G.p.launched && G.b.mrr >= 10000 && G.week >= 28 && !G.flags.race && G.rivals.some((r) => r.alive),
  setup: (G) => {
    const r = G.rivals.filter((x) => x.alive).sort((a, b) => b.str - a.str)[0];
    const seg = primary(G);
    const cand = G.p.backlog.filter((f) => !f.bet).sort((a, b) => b.need - a.need)[0];
    return { r: r.name, f: cand ? cand.n : null, seg: seg ? seg.n : 'your customers' };
  },
  title: (G, d) => `${d.r} Comes For You`,
  text: (G, d) => `${d.r} just announced ${d.f ? `“${d.f}”` : 'a rebuilt product'} — aimed squarely at ${d.seg}. Their CEO posts a comparison chart with your logo in the “legacy” column. Three of your customers forward it to you with a single “?”.`,
  choices: [
    { l: (G, d) => (d.f ? `Race them: ship our own “${d.f}” within 6 weeks.` : 'Race them: ship something big within 6 weeks.'), if: (G, d) => !!d.f, r: (G, d) => { G.flags.race = { f: d.f, by: G.week + 6, r: d.r }; return `You clear the roadmap. “${d.f}” by week ${G.week + 6}, or ${d.r} owns the story. ('build' it now — the clock is running.)`; } },
    { l: 'Buy the fight: credits and discounts for anyone they approach.', r: (G, d) => { const c = Math.round(G.b.mrr * 1.5); addCash(G, -c); const rv = G.rivals.find((x) => x.name === d.r); if (rv) rv.str = Math.max(5, rv.str - 3); const n = addCust(G, G.b.cust * 0.04); recalcMrr(G); return `It costs ${money(c)} in credits. Nobody leaves, and ${fmtCust(G, n)} of their prospects take your offer instead. Expensive, effective, not repeatable.`; } },
    { l: 'Ignore the noise. Spend the week with customers instead.', r: (G, d) => { G.p.insight += 3; fitChange(G, 1); if (chance(G, 0.5)) return `By Friday nobody remembers their launch. Your customers, it turns out, don't read comparison charts. (You learned a few things from the calls, too.)`; const lost = losePct(G, 0.05); recalcMrr(G); return `The calls are useful. The launch is not noise, though: ${fmtCust(G, lost)} ${S(G).unit} switch to ${d.r} over the month.`; } },
  ],
};

// ───────────────────────── acts: every payoff opens the next chapter ─────────────────────────
export const ACTS = { 1: 'ACT I · THE SEARCH', 2: 'ACT II · THE MACHINE', 3: 'ACT III · THE CLIMB', 4: 'ACT IV · THE ENDGAME' };
export const actName = (G) => ACTS[G.act || 1];
const topRival = (G) => G.rivals.filter((r) => r.alive).sort((a, b) => b.str - a.str)[0] || null;
const aCust = (G) => pick(G, G.co.sector === 'enterprise' || (G.mk && G.mk.wtp > 1.6) ? ENT_NAMES : SMB_NAMES);
const selfFunded = (G) => G.co.stage === 0 && !G.st.raised;
// same number the status line shows: while self-funded, the founder's own rent is part of the burn
const burnMo = (G) => (netBurnW(G) + (selfFunded(G) ? Math.max(0, personalBurnW(G)) : 0)) * 4.33;
const fundsNow = (G) => G.co.cash + (selfFunded(G) ? Math.max(0, G.f.savings) : 0);
const monthsWith = (G, extraMo) => { const b = burnMo(G) + extraMo; return b <= 0 ? Infinity : fundsNow(G) / b; };
const moStr = (m) => (m === Infinity ? 'unlimited' : m < 1 ? 'under a month' : Math.round(m) + ' months');
const burnStr = (x) => (x > 0 ? 'burn ' + money(x) : 'profit ' + money(-x)) + '/mo';
// schedule a card and put it on the founder's calendar
function soon(G, weeks, id, text) {
  later(G, weeks, 'ev', { id });
  agendaAdd(G, G.week + weeks, text, 'ev:' + id);
}
function hireRole(G) {
  const has = (r) => G.team.some((e) => e.role === r);
  if (!has('eng') && G.f.skills.tech < 6 && !(G.cof && G.cof.role === 'tech')) return 'eng';
  if (G.gtm === 'sales' && !has('sales')) return 'sales';
  if (!has('eng')) return 'eng';
  if (!has('marketing') && G.gtm !== 'sales') return 'marketing';
  if (!has('sales')) return 'sales';
  if (!has('support')) return 'support';
  return pick(G, ['eng', 'eng', 'sales', 'marketing', 'design']);
}
const candRead = (G, c) => {
  const t = c.traits;
  if (t.includes('rockstar')) return 'the references use words like “best I ever worked with”';
  if (t.includes('toxic')) return 'brilliant in the room; two references paused before answering';
  if (t.includes('coaster')) return 'polished answers; the references were oddly lukewarm';
  if (t.includes('mentor')) return 'former teammates still ask them for advice';
  if (t.includes('flight')) return 'four jobs in five years, a good reason for each';
  if (t.includes('workhorse')) return 'not flashy; everything they touched shipped';
  if (t.includes('missionary')) return 'has used the product since launch week and has opinions';
  if (t.includes('mercenary')) return 'asked about the bonus plan before the product';
  return pick(G, ['solid, no surprises', 'came prepared, asked good questions', 'quiet, careful, hard to read']);
};
EVENTS.hire3 = {
  id: 'hire3', w: 0, cd: 12,
  setup: (G) => {
    const role = hireRole(G);
    const mk = (bonus) => { const c = genCand(G, role, bonus); c.interviewed = true; c.shown = c.skill; return c; };
    const c = [mk(2.6), mk(0.6), mk(-1)].sort((a, b) => b.ask - a.ask);
    // a company that cannot pay market rate hires on belief: a fraction of the salary, several times the equity
    const lean = monthsWith(G, (c[1].ask * 1.2) / 12) < 9;
    if (lean) for (const x of c) (x.ask = Math.round((x.ask * 0.35) / 1000) * 1000), (x.askEq = Math.round((x.askEq * 4 + 0.6) * 100) / 100);
    return { role, c, first: !G.team.length, lean };
  },
  title: (G, d) => (d.first ? 'The First Hire' : 'Three Résumés'),
  text: (G, d) => `${d.first ? `You are the bottleneck for everything, and you know it.` : `The team keeps saying it in different words: we need help.`} Your network sent three people for the ${ROLES[d.role].name.toLowerCase()} seat. You've done the calls and the references. ${d.lean ? `You can't pay market rate on ${moStr(monthsWith(G, 0))} of runway, and said so; all three would join for mostly equity to get in early.` : `Today: ${burnStr(burnMo(G))}, runway ${moStr(monthsWith(G, 0))}.`}\n` + d.c.map((c, i) => `  ${c.name} — skill ${c.skill}/10: ${candRead(G, c)}.`).join('\n'),
  choices: [0, 1, 2].map((i) => ({
    l: (G, d) => (d.c && d.c[i] ? `Hire ${d.c[i].name}: ${money(d.c[i].ask)}/yr + ${d.c[i].askEq}% (runway → ${moStr(monthsWith(G, (d.c[i].ask * 1.2) / 12))}).` : '—'),
    if: (G, d) => !!(d.c && d.c[i]),
    r: (G, d) => {
      const c = d.c[i];
      const b0 = burnMo(G);
      addEmployee(G, c, c.ask, c.askEq);
      morale(G, 2);
      if (G.team.length === 1) story(G, `First hire: ${c.name}. It's not just you anymore.`);
      return `${c.name} signs and starts Monday. ${burnStr(b0)} → ${burnStr(burnMo(G))}, runway ${moStr(monthsWith(G, 0))}. ('team' shows who you have; '1on1 <name>' keeps them.)`;
    },
  })).concat([{ l: 'None of them. Keep the burn where it is.', r: (G) => { G.flags.hireLater = G.week + 10; return `You thank all three. The work stays on your desk. ('recruit <role>' whenever you change your mind.)`; } }]),
};
EVENTS.coffee = {
  id: 'coffee', w: 0, cd: 30,
  setup: (G) => {
    const type = G.co.stage >= 2 ? 'vc' : 'seed';
    const inv = (G.inv || []).find((i) => i.type === type && !i.warm) || (G.inv || []).find((i) => i.type === type);
    return { inv: inv ? inv.id : null, fund: inv ? inv.name : 'Northlight Seed', who: pick(G, FIRST) + ' ' + pick(G, LAST) };
  },
  title: 'The Coffee',
  text: (G, d) => `${d.who}, a partner at ${d.fund}, picks the café and the table by the window. Twenty minutes of small talk, then: “If I could only look at one thing about ${G.co.name}, what should it be?”`,
  choices: [
    { l: 'The growth curve.', k: 'g' },
    { l: 'The customers. Call any three of them.', k: 'c' },
    { l: 'The market. How big this gets.', k: 'm' },
  ].map((o) => ({
    l: o.l,
    r: (G, d) => {
      xp(G, 'raise', 1);
      const g = growthMo(G);
      const pmf = G.p.fitRead == null ? 0 : sePct(G.p.fitRead);
      const ok = o.k === 'g' ? g >= 12 : o.k === 'c' ? pmf >= 40 : chance(G, 0.3 + G.f.skills.raise * 0.07);
      const inv = (G.inv || []).find((i) => i.id === d.inv);
      if (ok) {
        if (inv) (inv.warm = true), (inv.likes = true);
        rep(G, 2);
        return `${o.k === 'g' ? `You turn the laptop around: ${Math.round(g)}% a month. ${d.who} stops stirring.` : o.k === 'c' ? `You hand over three phone numbers. ${d.who} calls two of them from the car — ${pmf}% of your customers would be very disappointed to lose you, and it shows.` : `You draw the market on a napkin. It's a good napkin.`} “Send me the deck the day you open a round.” (${d.fund} is now a warm lead — 'raise' shows which rounds are open to you.)`;
      }
      return `${o.k === 'g' ? `You show the curve: ${Math.round(g)}% a month. “Hm. Come back when that's a hockey stick.”` : o.k === 'c' ? `“Customers always say nice things.” Your ${pmf}% PMF read isn't a number that ends meetings early.` : `“Everyone's market is ten billion dollars.” ${d.who} has heard bigger, from people further along.`} A polite “keep me posted”. (You know what they want to see next time.)`;
    },
  })),
};
EVENTS.noticed = {
  id: 'noticed', w: 0, cd: 60,
  setup: (G) => { const r = topRival(G); const seg = primary(G); return { r: r ? r.name : 'A new competitor', f: r ? r.founder : 'their founder', seg: seg ? seg.n : 'your customers' }; },
  title: (G, d) => `${d.r} Noticed`,
  text: (G, d) => `${d.r}'s homepage changed overnight: “The #1 choice for ${d.seg}.” ${d.f} has started replying to your customers' posts. Yesterday a prospect asked, politely, how you compare.`,
  choices: [
    { l: 'Call your ten best customers this week. Personally.', r: (G) => { G.flags.focusPenalty = (G.flags.focusPenalty || 0) + 2; G.m.churn = Math.max(0.55, G.m.churn * 0.9); fitChange(G, 1); G.p.insight += 2; return `Ten calls, nine of them good. Nobody is leaving, and you learn what ${G.co.name} is really used for (churn −10%, PMF +1). It costs you half of next week (−2 focus).`; } },
    { l: 'Answer with product: a four-week quality sprint.', r: (G) => { morale(G, -4); G.flags.qsprint = G.week + 4; agendaAdd(G, G.week + 4, 'the quality sprint lands', 'qsprint'); return `Bug bash, polish, the onboarding everyone apologises for. The team groans (morale −4). Results in four weeks.`; } },
    { l: 'Go on offense: a switch offer for THEIR customers.', r: (G, d) => { const c = Math.max(1500, Math.round(G.b.mrr * 0.4)); addCash(G, -c); const n = addCust(G, Math.max(1, G.b.cust * 0.05)); recalcMrr(G); const rv = G.rivals.find((x) => x.name === d.r); if (rv) rv.str = Math.max(5, rv.str - 3); if (chance(G, 0.35)) { soon(G, 3, 'pricewar', `${d.r} answers your switch offer`); return `Free migration, three months off: ${money(c)}. ${fmtCust(G, n)} of their ${S(G).unit} come over. ${d.f} is not the type to let that stand.`; } return `Free migration, three months off: ${money(c)}. ${fmtCust(G, n)} of their ${S(G).unit} come over, and ${d.r} goes quiet for now.`; } },
  ],
};
EVENTS.act2 = {
  id: 'act2', w: 0, cd: 999,
  setup: (G) => ({ c: aCust(G), r: (topRival(G) || {}).name || null }),
  title: () => 'ACT II — It Works',
  text: (G, d) => `It happened quietly. ${d.c} renewed without being asked. A stranger signed up, paid, and sent a thank-you note. ${G.p.fitRead != null && sePct(G.p.fitRead) >= 40 ? `${sePct(G.p.fitRead)}% of your customers say they'd be very disappointed to lose ${G.co.name}.` : `Revenue has passed ${money(G.b.mrr)} a month and keeps coming.`}\nThe search is over. You have a product people need and a company that is still ${G.team.length ? G.team.length + 1 + (G.cof ? 1 : 0) + ' people' : G.cof ? 'two people' : 'one person'}. From here the job changes: stop doing everything yourself, start building the machine that does it — people, money, and a moat${d.r ? ` before ${d.r} builds one` : ''}. (Big 🎲 roadmap bets are now open to you.)\nAnd a new question replaces “who needs this?”: why do some of the ones who signed up leave? 'leavers' calls three customers who cancelled; every company has three real reasons hidden among the excuses, and each one you fix cuts churn for good ('leaks').\nThree things want you this week. You can only start with one. The other two will find you anyway.`,
  choices: [
    { l: 'People: meet the three candidates your network sent.', r: (G) => { fireEvent(G, 'hire3'); soon(G, 3, 'coffee', 'coffee with a seed investor'); soon(G, 5, 'noticed', 'a rival makes a move'); return `You clear Thursday for interviews. The investor's coffee moves to week ${G.week + 3}.`; } },
    { l: 'Money: take the coffee with the seed investor who keeps emailing.', r: (G) => { fireEvent(G, 'coffee'); soon(G, 2, 'hire3', 'three candidates to meet'); soon(G, 4, 'noticed', 'a rival makes a move'); return `You say yes to the coffee. The candidates agree to wait two weeks.`; } },
    { l: 'Customers: make sure the ones you have never leave.', r: (G) => { G.m.churn = Math.max(0.55, G.m.churn * 0.9); fitChange(G, 1.5); G.p.insight += 3; brand(G, 6); soon(G, 2, 'hire3', 'three candidates to meet'); soon(G, 4, 'coffee', 'coffee with a seed investor'); soon(G, 6, 'noticed', 'a rival makes a move'); return `A week of calls, fixes and handwritten notes. Churn −10%, PMF +1.5, and two customers offer to be references. The candidates and the investor both get “two weeks, I promise.”`; } },
  ],
};
// ───────────────────────── the year: a review, a resolution, the industry's big week ─────────────────────────
const RES = {
  grow: { n: 'triple revenue', lp: 8, ok: (G, r) => G.b.mrr >= r.t, prog: (G, r) => `${money(G.b.mrr)} of ${money(r.t)} MRR` },
  profit: { n: 'end the year profitable', lp: 6, ok: (G) => netBurnW(G) <= 0, prog: (G) => (netBurnW(G) <= 0 ? 'profitable right now ✓' : `burning ${money(netBurnW(G) * 4.33)}/mo`) },
  product: { n: 'the best product in the market', lp: 6, ok: (G) => G.p.quality >= 80 && sePct(G.p.fitRead || 0) >= 50, prog: (G) => `quality ${Math.round(G.p.quality)}/80 · PMF ${sePct(G.p.fitRead || 0)}%/50%` },
  life: { n: 'get your life back', lp: 5, ok: (G, r) => !r.fail, prog: (G, r) => (r.fail ? `broken in week ${r.fail} (energy fell under 25)` : 'energy never under 25 so far ✓') },
};
export function resLine(G) {
  const r = G.res;
  if (!r) return null;
  return `🗓 This year's resolution: ${RES[r.k].n} — ${RES[r.k].prog(G, r)} · due w${r.by} (+${RES[r.k].lp} LP)`;
}
// What is still open on the founder's desk: a review or a new act is a chapter heading, not a last page.
function looseEnds(G) {
  const xs = [];
  const q = G.cs && G.cs.on;
  if (q && q.t0 != null && !q.dropped) xs.push(`a question nobody has answered and that breaks open in week ${q.dl} ('case')`);
  if (G.crx && G.crx.on) xs.push(`${String(G.crx.on.title || 'a crisis').replace(/^🔥 /, '')} still running ('crisis')`);
  const vs = G.dl && G.dl.list.find((d) => d.vs);
  if (vs) xs.push(`${vs.n} still choosing between you and ${vs.vs.co} ('deals')`);
  const rv = topRival(G);
  if (rv && G.p.launched && rv.str > G.p.quality + 4) xs.push(`${rv.name} ${Math.round(rv.str - G.p.quality)} points ahead of you on product ('rival')`);
  const owed = G.dl && G.dl.prom ? G.dl.prom.length : 0;
  if (owed) xs.push(`${owed} feature${owed === 1 ? '' : 's'} promised to customers and not shipped ('deals')`);
  if (G.plan && G.plan.by > G.week && xs.length < 3) xs.push(`the plan you sold investors: ${money(G.plan.t)} MRR by week ${G.plan.by} (${Math.round((G.b.mrr / G.plan.t) * 100)}% there)`);
  if (!xs.length) return '';
  return `\nNot finished, and waiting for you on Monday: ${xs.slice(0, 3).join('; ')}.`;
}
EVENTS.yearend = {
  id: 'yearend', w: 0, cd: 40,
  setup: (G) => {
    const h = G.h.mrr;
    const then = h.length > 52 ? h[h.length - 53] : 0;
    return { yr: Math.max(1, Math.round(G.week / 52)), then, now: G.b.mrr, cust: G.b.cust, team: G.team.length, gx: planMult(Math.round(growthMo(G)), 3) };
  },
  title: (G, d) => `Year ${d.yr} in Review`,
  text: (G, d) => {
    const x = d.then > 200 ? d.now / d.then : 0;
    const verdict = !G.p.launched ? `A year in, and nothing has shipped. That is the whole review.` : x >= 5 ? `Almost nobody has a year like that.` : x >= 2.5 ? `A year most founders would trade for.` : x >= 1.3 ? `Forward, not fast.` : d.then > 200 ? `Flat. The kind of year that decides whether there is another one.` : `From nothing to something. Most never get that far.`;
    return `Fifty-two weeks. You close the laptop and do the maths nobody else will: MRR ${money(d.then)} → ${money(d.now)}${x ? ` (×${x.toFixed(1)})` : ''}, ${fmtCust(G, d.cust)} ${S(G).unit}, ${d.team ? 'a team of ' + d.team : 'still no team'}, and you own ${G.cap.founder.toFixed(0)}% of it. ${verdict}${looseEnds(G)}\nWhat is next year about? Pick one thing; you will be held to it at the next review.`;
  },
  choices: [
    { l: (G, d) => `Growth: ${TIMES[d.gx || 3] || (d.gx || 3) + ' times'} it — ${money(Math.max(d.now, 1000) * (d.gx || 3))} MRR by week ${G.week + 52}${(d.gx || 3) > 3 ? ` (at your current pace, “triple” would be coasting)` : ''}. (+8 LP)`, r: (G, d) => { G.res = { k: 'grow', t: Math.max(d.now, 1000) * (d.gx || 3), by: G.week + 52 }; G.m.leads = Math.min(1.8, G.m.leads * 1.05); return `It goes on the wall, in numbers too big to ignore. The team takes the hint (leads +5%).`; } },
    { l: () => `Discipline: be profitable at the next review. (+6 LP)`, r: (G) => { G.res = { k: 'profit', by: G.week + 52 }; morale(G, 2); return `Default alive, on purpose. You cancel three subscriptions before lunch.`; } },
    { l: () => `Craft: quality 80+ and a 50%+ PMF read by the next review. (+6 LP)`, r: (G) => { G.res = { k: 'product', by: G.week + 52 }; qual(G, 3); return `You open the product as a stranger would and write down everything that makes you wince. It is a long list (quality +3).`; } },
    { l: () => `You: never let your energy fall under 25, all year. (+5 LP)`, r: (G) => { G.res = { k: 'life', by: G.week + 52 }; G.f.energy = Math.min(100, G.f.energy + 20); return `You book a holiday and put it in the shared calendar where everyone can see it (energy +20).`; } },
  ],
};
const CONF = { saas: 'SaaS Summit', enterprise: 'CIO Forum', consumer: 'AppWorld', marketplace: 'Marketplace Days', ai: 'Model Week', fintech: 'Money Forward', hardware: 'Maker Expo' };
EVENTS.conf = {
  id: 'conf', w: 0, cd: 30,
  setup: (G) => ({ n: CONF[G.co.sector] || 'the Summit', cost: Math.round(Math.max(3000, G.b.mrr * 0.5) / 500) * 500, r: (topRival(G) || {}).name || null }),
  title: (G, d) => `${d.n} — the industry's big week`,
  text: (G, d) => `Everyone who buys, builds or funds what you do is in one conference centre for three days.${d.r ? ` ${d.r} has the booth by the entrance.` : ''} You can afford to do one thing properly.`,
  choices: [
    { l: (G, d) => `Take a booth (${money(d.cost)}): demos from nine to six.`, r: (G, d) => { addCash(G, -d.cost); const n = Math.max(6, Math.round(G.b.cust * 0.12 + 8 * S(G).scale)); G.b.leads += n; brand(G, 8); return `Three days on your feet, one voice lost. ${fmtCust(G, n)} leads scanned, and half of them remember you (brand +8).`; } },
    { l: () => `Give a talk: the honest story, numbers included.`, r: (G, d) => { G.flags.focusPenalty = (G.flags.focusPenalty || 0) + 1; xp(G, 'lead', 2); if (chance(G, 0.45 + G.f.skills.lead * 0.04)) { brand(G, 18); rep(G, 4); for (const i of (G.inv || []).filter((x) => !x.warm).slice(0, 2)) i.warm = true; return `The room is full and nobody checks a phone. Two investors and a journalist wait by the stage afterwards (brand +18, reputation +4, two investors now warm; −1 focus next week).`; } brand(G, 5); return `Slot after lunch, half a room, a clicker that dies. The people who stayed liked it (brand +5; −1 focus next week).`; } },
    { l: () => `Work the hallway: six coffees with the six people who matter.`, r: (G) => { const big = G.b.mrr > 20000; if (chance(G, 0.6)) { G.m.conv = Math.min(1.5, G.m.conv * 1.04); G.p.insight += 3; return `${big ? 'A buyer' : 'A founder two years ahead of you'} tells you exactly how they evaluate products like yours. You rewrite the pitch on the flight home (conversion +4%).`; } energy(G, -6); return `Six coffees, five pleasant, none useful. You are very awake (energy −6).`; } },
    { l: () => `Skip it. Ship instead.`, r: (G, d) => { const rv = topRival(G); if (rv) rv.str = Math.min(100, rv.str + 2); G.wk.codePts += 12; return `While the industry drinks warm wine, you close eleven tickets.${rv ? ` ${rv.name} gets the write-up you might have had.` : ''}`; } },
  ],
};
function yearFlow(G) {
  const r = G.res;
  if (r && r.k === 'life' && !r.fail && G.f.energy < 25) r.fail = G.week;
  // the review is on the calendar six weeks out, the conference five
  if (G.week % 52 === 46) agendaAdd(G, G.week + 6, `year ${Math.round((G.week + 6) / 52)} ends — review and resolutions`, 'year');
  if (G.week % 52 === 0 && G.week > 0) {
    if (r) {
      const R = RES[r.k];
      if (R.ok(G, r)) (G.okrLp = (G.okrLp || 0) + R.lp), story(G, `🗓 RESOLUTION KEPT — “${R.n}”. You said it a year ago and it is true today. (+${R.lp} LP banked)`);
      else story(G, `🗓 Resolution missed — “${R.n}” (${R.prog(G, r)}). Nobody else remembers you made it. You do.`);
      G.res = null;
    }
    fireEvent(G, 'yearend');
  }
  if (G.p.launched && G.week % 52 === 25) agendaAdd(G, G.week + 5, `${CONF[G.co.sector] || 'the Summit'}, the industry's big week`, 'conf');
  if (G.p.launched && G.week % 52 === 30) fireEvent(G, 'conf');
}

// the lifeline: a stalled company gets one honest lunch
EVENTS.stuck = {
  id: 'stuck', w: 0, cd: 999,
  setup: (G) => {
    const segs = G.mk.segs.slice().sort((a, b) => b.aff - a.aff);
    return { who: pick(G, FIRST) + ' ' + pick(G, LAST), best: segs[0].i, cur: (primary(G) || {}).i || 0 };
  },
  title: 'The Honest Lunch',
  text: (G, d) => `${d.who} ran product at your last job and has seen forty startups die. They pay for lunch, read your dashboard upside down, and put the phone back on the table. “${money(G.b.mrr)} a month and flat. That's not a growth problem. You haven't found the thing yet. Want my opinion, or do you want to be told it's fine?”`,
  choices: [
    { l: '“Who actually loves this?” — go through every customer together.', r: (G, d) => {
      const seg = G.mk.segs[d.best - 1];
      seg.talks += 4; seg.read = seg.read == null ? G.p.fit + seg.aff : (seg.read + G.p.fit + seg.aff) / 2; seg.sc = true;
      const w = seg.wants.findIndex((x, i) => !seg.kw[i]);
      if (w >= 0) seg.kw[w] = true;
      for (const n of seg.wants) { const f = G.p.backlog.find((x) => x.n === n); if (f) (f.known = 2), (f.est = f.need), (f.seg = seg.i); }
      G.p.insight += 4;
      return d.best === d.cur
        ? `Three hours with the customer list. The ones who'd miss you are all ${seg.n} — you were right about who, and now you know what they're still waiting for: ${seg.wants.filter((n) => !G.p.shipped.includes(n)).map((n) => `“${n}”`).join(' and ') || 'nothing more — it is a reach problem now'}. ('roadmap' has them marked.)`
        : `Three hours with the customer list, and a pattern: the handful who would really miss you are all ${seg.n} — not who you've been building for. (segment #${seg.i}: now well understood, must-haves marked on the roadmap. 'target ${seg.i}' commits to them.)`;
    } },
    { l: '“Go get twenty customers by hand.” — no code for a month.', r: (G) => {
      G.flags.handSell = G.week + 4; G.m.conv = Math.min(1.4, G.m.conv * 1.08);
      const n = addCust(G, Math.max(3, Math.min(20, G.b.cust * 0.25 + 3))); recalcMrr(G); xp(G, 'sales', 4);
      agendaAdd(G, G.week + 4, 'the month of selling by hand ends', 'handsell');
      return `You stop hiding in the roadmap. Cold emails, a meetup, two favours called in: ${fmtCust(G, n)} new ${S(G).unit} this week alone, and every 'sell' lands twice as well for the next 4 weeks. You also finally hear, live, why people say no (sales skill up, conversion +8%).`;
    } },
    { l: '“Fix what’s broken before you add anything.”', r: (G) => {
      qual(G, 10); G.p.debt = clamp(G.p.debt - 10, 0, 100); G.m.churn = Math.max(0.55, G.m.churn * 0.85); morale(G, 3);
      return `You cancel the roadmap for two weeks and fix the forty things customers keep politely mentioning. Quality +10, churn −15%. The people who stay now have a reason to tell someone.`;
    } },
  ],
};
EVENTS.act4 = {
  id: 'act4', w: 0, cd: 999,
  setup: (G) => { if (!G.flags.doorTold) (G.flags.doorTold = 1), later(G, 3, 'note', { text: `☕ ${G.cap.inv.length ? 'Your first investor' : 'An older founder'}, over coffee: “Some people are CEOs. Some are founders. The second kind hand the keys to someone they trust about now, keep their shares, and start again with everything they learned — people, money and a name they did not have the first time. I am not telling you to. I am telling you it is a door.” ('handover' shows what that would look like; nothing changes until you confirm.)` }); return { r: (topRival(G) || {}).name || null, n: G.team.length }; },
  title: () => 'ACT IV — Bigger Than You',
  text: (G, d) => `${G.co.stage >= 3 ? 'The Series A closes and' : `${money(G.b.mrr)} a month:`} the company stops fitting in your head. ${d.n} people, a board that meets every quarter, customers you have never spoken to. ${G.co.stage >= 3 ? `New on the table: buying rivals ('acquire'), new markets ('expand'), a banker-run sale ('banker') and, far off, the bell ('ipo').` : `A Series A would put buying rivals ('acquire') and new markets ('expand') on the table; a banker-run sale ('banker') already is.`}\n${G.cap.inv.length ? 'Your lead investor' : 'Your oldest friend'} asks the only question that matters now: “What kind of CEO does this company need for the next two years?”${looseEnds(G)}`,
  choices: [
    { l: (G, d) => `Wartime: ${d.r ? `take ${d.r}'s customers before they take yours` : 'take the category before anyone else does'}.`, r: (G, d) => { const rv = topRival(G); if (rv) rv.str = Math.max(5, rv.str - 8); brand(G, 20); morale(G, -3); G.m.conv = Math.min(1.5, G.m.conv * 1.05); return `Comparison pages, a switching team, a bounty on their logo. ${rv ? `${rv.name} loses a step (strength −8)` : 'The market notices'}; the team runs hot (conversion +5%, brand +20, morale −3).`; } },
    { l: () => `Builder: hire people better than you and get out of their way.`, r: (G) => { G.f.skills.lead = Math.min(10, G.f.skills.lead + 2); G.board.conf = clamp(G.board.conf + 8, 0, 100); morale(G, 5); return `You write down everything only you can do, and start giving it away (leadership +2: you can manage more people before things fray; board confidence +8, morale +5). 'recruit cto | vpsales | cmo | coo' finds the executives.`; } },
    { l: () => `Explorer: the next market, before this one runs out.`, if: (G) => G.co.stage >= 3, r: (G) => { G.flags.expDisc = 0.5; agendaAdd(G, G.week + 26, 'the half-price expansion offer lapses', 'expdisc'); return `A partner in the new market offers to share the launch cost if you move within six months: your first 'expand' is half price until week ${G.week + 26}.`; } },
  ],
};
EVENTS.update1 = {
  id: 'update1', w: 0, cd: 999,
  setup: (G) => { const lead = (G.cap.inv || []).slice().sort((a, b) => b.amount - a.amount)[0]; return { who: lead ? lead.name : 'your lead investor', g: Math.round(growthMo(G)) }; },
  title: 'The First Investor Update',
  text: (G, d) => `${d.who} expects a monthly email now. This month: growth of ${d.g}% (the plan needs ${G.plan ? Math.round((Math.pow(G.plan.t / Math.max(1, G.plan.base), 1 / 12) - 1) * 100) : 12}%), ${G.cands.length ? 'a hire you have not made' : 'one hire you are not sure about'}, and a churned customer you liked. How you write the first one is how they will read all the others.`,
  choices: [
    { l: 'The real numbers, the misses first, and one specific ask.', r: (G) => { G.flags.updates = 'honest'; G.board.conf = clamp(G.board.conf + 4, 0, 100); const c = (G.inv || []).filter((i) => !i.warm); if (c.length) c[0].warm = true; return `It takes two hours and reads like a confession. Three investors reply within the day; one makes the intro you asked for (board confidence +4, one more investor warm). If you ever miss the plan, it will not be a surprise to them — a missed plan costs you half as much.`; } },
    { l: 'Highlights. Wins up top, the rest in a footnote.', r: (G) => { G.flags.updates = 'spin'; rep(G, 2); G.m.hype = Math.min(0.45, G.m.hype + 0.03); return `“Crushing it!” replies one. It gets forwarded to people you have never met (reputation +2, a little buzz). The footnote goes unread — so if you miss the plan, it lands half again as hard.`; } },
    { l: 'Skip it this month. Building matters more.', r: (G) => { G.flags.updates = 'none'; G.wk.codePts += 10; G.board.conf = clamp(G.board.conf - 3, 0, 100); return `You ship instead of writing. ${G.cap.inv.length ? 'Nobody chases you, which is not the same as nobody noticing' : 'Nobody notices'} (a little work done; board confidence −3).`; } },
  ],
};
const PLAN = { 3: { lp: 4, conf: 10, x: 1.06, miss: 8, lo: 0.92 }, 5: { lp: 8, conf: 15, x: 1.14, miss: 14, lo: 0.86 }, 10: { lp: 15, conf: 25, x: 1.28, miss: 22, lo: 0.78 } };
// the number an investor will believe starts from the pace you are already on: nobody accepts a plan that assumes you slow to a crawl
const PLAN_PACE = { 3: [0.5, 3, 8], 5: [0.72, 5, 16], 10: [0.95, 10, 40] };
function planMult(g, k) {
  const [share, lo, hi] = PLAN_PACE[k];
  return clamp(Math.round(Math.pow(1 + (clamp(g, 0, 45) / 100) * share, 12)), lo, hi);
}
const TIMES = { 2: 'double', 3: 'triple', 4: 'quadruple' };
EVENTS.act3 = {
  id: 'act3', w: 0, cd: 40,
  setup: (G) => { const lead = (G.cap.inv || []).slice().sort((a, b) => b.amount - a.amount)[0]; const g = Math.round(growthMo(G)); return { who: lead ? lead.name : 'your lead investor', m: Math.max(G.b.mrr, 3000), again: !!G.flags.plans12, hot: !!G.flags.planHot, g, x: { 3: planMult(g, 3), 5: planMult(g, 5), 10: planMult(g, 10) } }; },
  title: (G, d) => (d.again ? 'The Next Twelve Months' : G.co.stage >= 2 ? `ACT III — Other People's Money` : 'ACT III — The Climb'),
  text: (G, d) => `${d.again ? `${G.cap.inv.length ? 'The board wants' : 'The team wants'} next year's number.` : G.co.stage >= 2 ? `The wire from ${d.who} clears on a Tuesday. On Wednesday their partner calls: “Congratulations. Now — what do I tell my partnership the next twelve months look like?”` : `${money(G.b.mrr)} a month, and you got here mostly on customers' money. The all-hands goes quiet when someone asks the obvious question: “So what does next year look like?”`}\nYou are at ${money(G.b.mrr)} MRR${d.g > 0 ? `, growing about ${d.g}% a month` : ''}. ${d.hot ? 'You beat the last plan with quarters to spare, so nobody in the room will accept the careful number again. ' : d.g >= 20 ? 'At that pace nobody in the room will believe a number that assumes you slow to a crawl: the lowest plan they will hear is half your current pace, held for a year. ' : ''}Whatever you say goes onto a slide you will see again in exactly one year. ${G.cap.inv.length ? 'Investors price the next round off the plan you sell — and they remember the one you miss.' : 'The people who work here will plan their lives around it — and the next investor you meet will ask whether you hit it.'}`,
  choices: [3, 5, 10].map((k) => ({
    l: (G, d) => { const x = (d.x && d.x[k]) || k; return `${k === 3 ? `“We ${TIMES[x] || `grow ${x} times`}.”` : k === 5 ? `“${x} times.”` : `“${x} times. Go big.”`} ${money(d.m * x)} MRR by week ${G.week + 52} (${Math.round((Math.pow(x, 1 / 12) - 1) * 100)}% a month).`; },
    if: (G, d) => (k !== 3 || !d.hot) && (k === 3 || !d.x || d.x[k] > d.x[k === 5 ? 3 : 5]),
    r: (G, d) => {
      const x = (d.x && d.x[k]) || k;
      G.flags.planHot = 0;
      G.plan = { k, x, t: d.m * x, base: G.b.mrr, at: G.week, by: G.week + 52 };
      G.flags.plans12 = (G.flags.plans12 || 0) + 1;
      agendaAdd(G, G.plan.by, 'the plan you sold comes due', 'plan');
      agendaAdd(G, G.week + 13, 'plan check-in, quarter 1 of 4', 'plancheck');
      // the money is in the bank: the next threads start at once
      if (!d.again) {
        soon(G, 5, 'update1', 'your first investor update is due');
        if (G.team.length < 12 && !G.pend.some((x) => x.k === 'ev' && x.d && x.d.id === 'hire3')) soon(G, 2, 'hire3', 'three candidates to meet');
      }
      if (!G.arc && G.arcNext != null) G.arcNext = Math.min(G.arcNext, G.week + 2);
      if (k === 5) rep(G, 2);
      if (k === 10) (rep(G, 4), brand(G, 15));
      const need = (Math.pow(x, 1 / 12) - 1) * 100;
      return `“${k === 3 ? 'Sensible' : k === 5 ? 'Ambitious. Good' : 'That is a fund-returning number'}.” It's on the slide: ${money(G.plan.t)} MRR by week ${G.plan.by} — about ${Math.round(need)}% a month, every month. Hit it and the next round prices ${Math.round((PLAN[k].x - 1) * 100)}% higher; miss it badly and it prices ${Math.round((1 - PLAN[k].lo) * 100)}% lower. ('status' tracks it.)`;
    },
  })),
};
export function planLine(G) {
  const p = G.plan;
  if (!p) return null;
  const left = Math.max(1, p.by - G.week);
  const need = G.b.mrr > 0 && G.b.mrr < p.t ? (Math.pow(p.t / G.b.mrr, 4.33 / left) - 1) * 100 : 0;
  return `📌 Plan sold to investors: ${money(p.t)} MRR by w${p.by} — you're at ${Math.min(999, Math.round((G.b.mrr / p.t) * 100))}%${G.b.mrr >= p.t ? ' ✓ ahead of plan' : ` · needs ${need > 200 ? '200+' : Math.round(need)}%/mo from here (you: ${Math.round(growthMo(G))}%/mo)`}`;
}
function actsFlow(G) {
  const act = G.act || 1;
  if (!G.p.launched) return;
  const pmf = G.p.fitRead == null ? 0 : sePct(G.p.fitRead);
  if (act < 2 && ((pmf >= 40 && G.b.mrr >= 1500) || G.b.mrr >= 6000 || G.co.stage >= 2)) {
    G.act = 2;
    fireEvent(G, 'act2');
  } else if (act < 3 && (G.co.stage >= 2 || G.b.mrr >= 50000)) {
    G.act = 3;
    fireEvent(G, 'act3');
  } else if (act < 4 && (G.co.stage >= 3 || G.b.mrr >= 400000)) {
    G.act = 4;
    fireEvent(G, 'act4');
  }
  // stalled before product-market fit: one honest lunch, once
  if (act < 2 && !(G.evn || {}).stuck && G.week - G.p.launchWeek >= 9 && G.week >= 16 && G.h.mrr.length > 7 && G.b.mrr <= (G.h.mrr[G.h.mrr.length - 7] || 0) * 1.12 && pmf < 38 && !G.evq.length) fireEvent(G, 'stuck');
  // first hire: money in the bank and nobody to spend it on
  if (!G.team.length && !(G.evn || {}).hire3 && G.co.cash >= 90000 && runwayWeeks(G) > 40 && !G.evq.some((q) => q.id === 'act2')) fireEvent(G, 'hire3');
  // later: the team asks for help when the company can afford it
  else if (G.team.length >= 1 && G.team.length < 14 && (G.evn || {}).hire3 && (G.cd.hire3 || 0) <= G.week && (G.flags.hireLater || 0) <= G.week && !G.cands.length && runwayWeeks(G) > 60 && !G.pend.some((x) => x.k === 'hire' || (x.k === 'ev' && x.d && x.d.id === 'hire3')) && chance(G, 0.3)) fireEvent(G, 'hire3');
  if (G.flags.qsprint && G.flags.qsprint <= G.week) {
    G.flags.qsprint = null;
    qual(G, 9);
    G.p.debt = clamp(G.p.debt - 6, 0, 100);
    story(G, `✨ The quality sprint lands: the product is visibly better (quality ${Math.round(G.p.quality)}), and the bug backlog is the shortest it has ever been.`);
  }
  const p = G.plan;
  if (p) {
    const w = G.week - p.at;
    const early = G.week < p.by && w > 0 && w % 13 === 0 && G.b.mrr >= p.t;
    if (G.week >= p.by || early) {
      const r = G.b.mrr / p.t;
      const K = PLAN[p.k];
      if (early) {
        G.okrLp = (G.okrLp || 0) + K.lp;
        G.board.conf = clamp(G.board.conf + K.conf, 0, 100);
        G.flags.planBoost = { x: K.x, until: G.week + 30 };
        for (const i of G.inv || []) if (i.type === 'vc' || i.type === 'growth') i.warm = true;
        rep(G, 2);
        story(G, `📌 THE PLAN, BEATEN EARLY — you promised ${money(p.t)} MRR by week ${p.by}; it is week ${G.week} and you are at ${money(G.b.mrr)}. ${G.cap.inv.length ? 'Your lead investor forwards the update to the whole partnership with one line: “told you.”' : 'The team prints the slide and tapes it to the wall.'} The next round prices ${Math.round((K.x - 1) * 100)}% higher for 30 weeks (+${K.lp} LP) — and a plan you beat in ${w / 13 === 1 ? 'one quarter' : w / 13 + ' quarters'} was not a plan. They want a new number.`);
        G.flags.planHot = 1;
        news(G, `${G.co.name} beats its ${p.x || p.k}× plan ${Math.round((p.by - G.week) / 4.33)} months early`);
      } else if (r >= 1) {
        G.okrLp = (G.okrLp || 0) + K.lp;
        G.board.conf = clamp(G.board.conf + K.conf, 0, 100);
        G.flags.planBoost = { x: K.x, until: G.week + 30 };
        for (const i of G.inv || []) if (i.type === 'vc' || i.type === 'growth') i.warm = true;
        rep(G, 3);
        story(G, `📌 THE PLAN — you said ${money(p.t)} MRR by week ${p.by}, and you are at ${money(G.b.mrr)}. The slide goes up at the partner meeting with a green tick. Every investor you know is suddenly warm, the next round prices ${Math.round((K.x - 1) * 100)}% higher for the next 30 weeks, and the board trusts your numbers. (+${K.lp} LP)`);
        news(G, `${G.co.name} hits its ${p.x || p.k}× year`);
      } else if (r >= 0.7) {
        G.board.conf = clamp(G.board.conf - 3, 0, 100);
        story(G, `📌 THE PLAN — you said ${money(p.t)} MRR; you landed at ${money(G.b.mrr)} (${Math.round(r * 100)}%). Close enough that nobody is angry, far enough that everybody noticed.`);
      } else {
        const tone = G.flags.updates === 'honest' ? 0.5 : G.flags.updates === 'spin' ? 1.5 : 1;
        G.board.conf = clamp(G.board.conf - K.miss * tone, 0, 100);
        G.flags.planBoost = { x: 1 - (1 - K.lo) * tone, until: G.week + 30 };
        if (tone !== 1) story(G, tone < 1 ? `📬 Your investors saw this coming in every monthly update. Nobody is surprised, and two of them offer help instead of questions (the damage is halved).` : `📬 Your updates said everything was on track until the month it wasn't. That is what they remember (the damage is worse).`);
        morale(G, -4);
        rep(G, -2);
        story(G, `📌 THE PLAN — you said ${money(p.t)} MRR; you are at ${money(G.b.mrr)} (${Math.round(r * 100)}%). The slide goes up at the partner meeting. Nobody says anything, which is worse. The next round prices ${Math.round((1 - K.lo) * 100)}% lower for 30 weeks, and the board's confidence drops.`);
      }
      G.plan = null;
      agendaDrop(G, 'plan');
      agendaDrop(G, 'plancheck');
      if (!G.over) soon(G, 2, 'act3', early ? 'the new plan is due' : `next year's plan is due`);
    } else if (w > 0 && w % 13 === 0) {
      if (w < 39) agendaAdd(G, G.week + 13, `plan check-in, quarter ${w / 13 + 1} of 4`, 'plancheck');
      const exp = p.base * Math.pow(p.t / Math.max(1, p.base), w / 52);
      story(G, `📌 Plan check-in, quarter ${w / 13} of 4: ${money(G.b.mrr)} MRR against a path of ${money(exp)} — ${G.b.mrr >= exp ? 'ahead. The board update writes itself.' : G.b.mrr >= exp * 0.8 ? 'a little behind. Explainable, once.' : 'well behind. Your investors have started asking “what changed?”'}`);
      if (G.b.mrr < exp * 0.8 && G.co.stage >= 3) G.board.conf = clamp(G.board.conf - 3, 0, 100);
    }
  }
}

// weekly follow-through for the systems above; ensureIdea comes from the engine
export function actsWeekly(G, ensureIdea) {
  actsFlow(G);
  yearFlow(G);
  if (G.agenda && G.agenda.length) G.agenda = G.agenda.filter((a) => a.at > G.week);
  if (G.culture && CULTURE[G.culture].moraleW) for (const e of G.team) e.morale = clamp(e.morale + CULTURE[G.culture].moraleW, 0, e.morale > 92 ? e.morale : 92);
  if (stratNow(G) === 'craft') (G.p.quality = clamp(G.p.quality + STRAT.craft.qualW, 0, 100)), (G.p.debt = clamp(G.p.debt + STRAT.craft.debtW, 0, 100));
  if (G.strat && G.strat.until === G.week) story(G, `📅 The year's big push is over. Time to decide what comes next.`);
  const race = G.flags.race;
  if (race) {
    if (!race.set) {
      race.set = true;
      const f = ensureIdea(G, race.f, null);
      if (f) race.id = f.id;
    }
    const rv = G.rivals.find((x) => x.name === race.r);
    if (G.p.shipped.includes(race.f)) {
      const n = addCust(G, Math.max(1, G.b.cust * 0.06));
      recalcMrr(G);
      fitChange(G, 2);
      brand(G, 12);
      if (rv) rv.str = Math.max(5, rv.str - 8);
      news(G, `${G.co.name} out-ships ${race.r}`);
      story(G, `🏁 You shipped “${race.f}” before the dust settled. ${race.r}'s comparison chart quietly disappears, and ${fmtCust(G, n)} of their prospects sign with you instead.`);
      G.flags.race = null;
    } else if (G.week > race.by) {
      const lost = losePct(G, 0.07);
      recalcMrr(G);
      if (rv) rv.str = Math.min(100, rv.str + 6);
      story(G, `🏁 Week ${race.by} came and went without “${race.f}”. ${race.r} owns the story now: ${fmtCust(G, lost)} ${S(G).unit} switched, and their sales team quotes your missed date.`);
      G.flags.race = null;
    } else if (race.by - G.week === 2) story(G, `⏱ Two weeks left to ship “${race.f}” before ${race.r} runs away with it${race.id ? ` (roadmap #${race.id})` : ''}.`);
  }
}

// The unlock ladder: what opens up next, and how close it is.
const LADDER = [
  { n: `Named deals, growth experiments, pricing, the inbox`, req: 'launch the product', done: (G) => G.p.launched, prog: (G) => G.p.built / G.p.need },
  { n: `Go-to-market motion — choose how the company sells`, req: '$3k MRR', done: (G) => !!G.gtm, prog: (G) => G.b.mrr / 3000 },
  { n: `Pricing plans — annual contracts or tiers`, req: '$8k MRR', done: (G) => !!G.flags.plans, prog: (G) => G.b.mrr / 8000 },
  { n: `A rival picks a fight for your customers`, req: '$10k MRR', done: (G) => (G.evn || {}).showdown > 0, prog: (G) => G.b.mrr / 10000 },
  { n: `Recruiters, executives and 🎲 big roadmap bets`, req: 'a Seed round (investors want ~$10k+ MRR and growth)', done: (G) => G.co.stage >= 2, prog: (G) => G.b.mrr / 10000 },
  { n: `Company culture — what the team optimises for`, req: 'a team of 6', done: (G) => !!G.culture, prog: (G) => G.team.length / 6 },
  { n: `The annual offsite — one big strategic push at a time`, req: '$40k MRR', done: (G) => !!G.strat, prog: (G) => G.b.mrr / 40000 },
  { n: `A board, new markets, buying rivals, a banker-run sale`, req: 'a Series A (~$80k+ MRR)', done: (G) => G.co.stage >= 3, prog: (G) => G.b.mrr / 80000 },
  { n: `Going public`, req: 'Series C, $80M ARR and a CFO', done: (G) => !!G.flags.ipoPrep, prog: (G) => (G.b.mrr * 12) / 80e6 },
];
export function unlockLine(G) {
  const i = LADDER.findIndex((x) => !x.done(G));
  if (i < 0) return null;
  const x = LADDER[i];
  return `🔓 unlocks at ${x.req.split(' (')[0].replace('launch the product', 'launch')}: ${x.n.split(' — ')[0].toLowerCase().replace('🎲 ', '')} (${Math.min(99, Math.floor(clamp(x.prog(G), 0, 1) * 100))}%)`;
}
export function ladderView(G) {
  const out = [`Unlocks — ${LADDER.filter((x) => x.done(G)).length}/${LADDER.length} open:`];
  let shown = false;
  for (const x of LADDER) {
    const d = x.done(G);
    out.push(`  ${d ? '✔' : '🔒'} ${x.n.padEnd(58)} ${d ? '' : `needs ${x.req}${!shown ? '  ' + bar(clamp(x.prog(G), 0, 1), 8) : ''}`}`);
    if (!d) shown = true;
  }
  return out;
}
