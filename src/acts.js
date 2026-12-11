// The middle of the game: systems that unlock as the company grows, so the months
// between launch and scale keep changing what a week looks like.
import { EVENTS } from './events.js';
import { pick, chance, clamp, money, bar } from './util.js';
import { S, say, story, news, addCash, addCust, losePct, recalcMrr, fitChange, brand, morale, fmtCust, MOTION, CULTURE, STRAT, stratNow } from './core.js';
import { primary } from './market.js';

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

// weekly follow-through for the systems above; ensureIdea comes from the engine
export function actsWeekly(G, ensureIdea) {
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
