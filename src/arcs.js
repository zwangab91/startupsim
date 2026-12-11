// Story arcs and staff proposals: multi-week threads that run through the middle of the game.
// One arc at a time: setup → development → payoff, each card remembering what was chosen before.
// Staff proposals are single cards on their own slower timer, each brought by a named team member.
import { EVENTS, fireEvent } from './events.js';
import { pick, chance, ri, rf, clamp, money, shuffle } from './util.js';
import {
  S, story, news, later, agendaAdd, agendaDrop, addCash, addCust, loseCust, losePct, recalcMrr, fitChange, qual, debt, brand, morale, rep, energy, xp,
  growthMo, avgMorale, effFit, acqPrice, refPrice, fmtCust,
} from './core.js';
import { personName, genCand, addEmployee, removeEmployee, marketSalary } from './team.js';
import { ROLES, SMB_NAMES, ENT_NAMES, BIGCOS, MEDIA, CO_A, CO_B } from './data.js';

// ───────────────────────── helpers ─────────────────────────
const first = (n) => String(n).split(' ')[0];
const emp = (G, id) => G.team.find((e) => e.id === id);
const nm = (G) => personName(G);
const co = (G) => G.co.name;
const unit = (G) => S(G).unit;
const aCust = (G) => pick(G, G.co.sector === 'enterprise' || (G.mk && G.mk.wtp > 1.6) ? ENT_NAMES : SMB_NAMES);
const liveRival = (G) => G.rivals.filter((r) => r.alive).sort((a, b) => b.str - a.str)[0] || null;
const rivalBy = (G, n) => G.rivals.find((r) => r.name === n && r.alive) || null;
const someone = (G) => (G.team.length ? pick(G, G.team).name : G.cof ? G.cof.name : null);
const focusPenalty = (G, n) => (G.flags.focusPenalty = (G.flags.focusPenalty || 0) + n);
const prevCo = (G) => (G.prev && G.prev.co) || (G.ghost && G.ghost.co) || 'your last company';
// money scaled to the company: k months of MRR, with a floor that grows with the stage
const amt = (G, k, floor) => Math.round(Math.max(G.b.mrr * k, floor * (1 + G.co.stage * 0.6)) / 100) * 100;
function spend(G, x) {
  const c = Math.round(Math.min(x, Math.max(300, G.co.cash * 0.3)));
  addCash(G, -c);
  return c;
}
const custFor = (G, dollars) => (G.b.price > 0 ? Math.max(0, dollars) / G.b.price : 0);
function gainMrr(G, dollars) {
  const n = addCust(G, custFor(G, dollars));
  recalcMrr(G);
  return n * G.b.price;
}
function loseMrr(G, dollars) {
  const n = loseCust(G, Math.min(G.b.cust * 0.5, custFor(G, dollars)));
  recalcMrr(G);
  return n * G.b.price;
}
function setPrice(G, k) {
  G.b.price = Math.max(0.01, Math.round(G.b.price * k * 100) / 100);
  recalcMrr(G);
}
function slow(G, m, w) {
  if (G.flags.buildPenalty == null || m < G.flags.buildPenalty) (G.flags.buildPenalty = m), (G.flags.buildPenaltyWeeks = w);
}
function invTypes(G) {
  return G.co.stage >= 3 ? ['vc', 'growth'] : G.co.stage >= 2 ? ['vc', 'seed'] : ['angel', 'seed'];
}
function warmInv(G, n) {
  let c = 0;
  for (const i of G.inv || []) if (c < n && !i.warm && invTypes(G).includes(i.type)) (i.warm = true), c++;
  return c;
}
function coolInv(G, n) {
  let c = 0;
  for (const i of G.inv || []) if (c < n && i.warm) (i.warm = false), (i.friendly = Math.max(0, (i.friendly || 0.5) - 0.2)), c++;
  return c;
}
const leadInv = (G) => G.cap.inv.slice().sort((a, b) => b.amount - a.amount)[0] || null;
const conf = (G, d) => (G.board.conf = clamp(G.board.conf + d, 0, 100));

// Delayed effects (follow-ups, slow drifts). Kept on G as plain data and run each week.
function fx(G, weeks, k, d = {}, agenda = null) {
  const key = 'fx' + (G.arcFxN = (G.arcFxN || 0) + 1);
  (G.arcFx = G.arcFx || []).push({ at: G.week + weeks, k, d, key });
  if (agenda) agendaAdd(G, G.week + weeks, agenda, key);
}
// customers move by `pct` of the base, spread over `weeks`
function drift(G, pct, weeks, why) {
  fx(G, 1, 'drift', { per: pct / weeks, left: weeks, why, moved: 0 });
}
const FX = {
  drift(G, d) {
    const n = d.per > 0 ? addCust(G, G.b.cust * d.per) : -losePct(G, -d.per);
    recalcMrr(G);
    d.moved += n;
    d.left--;
    if (d.left > 0) return 1;
    if (Math.abs(d.moved) >= 1) story(G, `${d.moved > 0 ? '📈' : '📉'} ${d.why}: ${d.moved > 0 ? '+' : '−'}${fmtCust(G, Math.abs(d.moved))} ${unit(G)} over the last weeks, all told.`);
    return 0;
  },
  note(G, d) {
    story(G, d.text);
  },
  rewrite(G, d) {
    const e = emp(G, d.e);
    qual(G, 4);
    debt(G, -6);
    if (e) e.morale = clamp(e.morale + 6, 0, 100);
    story(G, `🔧 ${first(d.name)}'s rewrite is live. Bug reports in that part of the product drop by half (quality +4, tech debt −6${e ? `, ${first(d.name)} morale +6` : ''}).`);
  },
  pricetest(G, d) {
    const fair = G.b.price * d.k <= refPrice(G) * 1.12;
    const e = emp(G, d.e);
    if (fair) {
      setPrice(G, 1 + (d.k - 1) * 0.6);
      if (e) e.morale = clamp(e.morale + 8, 0, 100);
      story(G, `💲 The price test is in: conversion barely moved. ${first(d.name)} rolls the higher price out to everyone (price +${Math.round((d.k - 1) * 60)}%, MRR now ${money(G.b.mrr)}).`);
    } else {
      const n = losePct(G, 0.02);
      recalcMrr(G);
      story(G, `💲 The price test is in: signups fell off a cliff. Back to the old price; ${fmtCust(G, n)} ${unit(G)} who saw the higher one left anyway (−2% ${unit(G)}).`);
    }
  },
  podcast(G, d) {
    brand(G, 14);
    G.m.leads = Math.min(3, G.m.leads * 1.04);
    story(G, `🎙 ${first(d.name)}'s podcast hits episode eight. Two prospects mention it on sales calls this week (brand +14, lead flow +4% from now on).`);
  },
  kb(G, d) {
    G.m.churn = Math.max(0.55, G.m.churn * 0.94);
    const e = emp(G, d.e);
    if (e) e.morale = clamp(e.morale + 5, 0, 100);
    story(G, `📚 The help center is live: 140 articles. Tickets about the basics drop by a third (churn −6% from now on${e ? `, ${first(d.name)} morale +5` : ''}).`);
  },
  fourday(G, d) {
    const keep = (avgMorale(G) || 50) >= 62;
    if (keep) {
      morale(G, 4);
      story(G, `🗓 The four-day-week trial ends. Output dipped less than feared and nobody has quit since it started. You keep it (morale +4; build speed stays −8% while it lasts).`);
      slow(G, 0.92, 26);
    } else {
      morale(G, -3);
      story(G, `🗓 The four-day-week trial ends. Too much slipped, and you call it. People understand; they're still disappointed (morale −3).`);
    }
  },
  interns(G, d) {
    if (!G.team.length) return;
    const c = genCand(G, 'eng');
    c.skill = clamp(ri(G, 5, 7), 1, 10);
    c.traits = ['missionary'];
    c.seen = ['missionary'];
    const sal = Math.round(marketSalary(G, 'eng', c.skill) * 0.75);
    addEmployee(G, c, sal, 0.1);
    story(G, `🎓 The intern summer is over. One of them, ${c.name}, was clearly the best of the three. You make an offer before anyone else can (new engineer, skill ${c.skill}, ${money(sal)}/yr).`);
  },
  quit(G, d) {
    const e = emp(G, d.e);
    if (!e || e.morale >= 55) return;
    removeEmployee(G, e);
    morale(G, -3);
    story(G, `🚪 ${e.name} resigns. ${d.why} (team morale −3)`);
  },
  promo(G, d) {
    const e = emp(G, d.e);
    if (!e) return;
    e.salary = Math.round(e.salary * 1.1);
    e.morale = clamp(e.morale + 6, 0, 100);
    story(G, `💼 As promised, ${first(e.name)}'s raise kicks in (salary +10%, morale +6).`);
  },
};
function runFx(G) {
  if (!G.arcFx || !G.arcFx.length) return;
  const due = G.arcFx.filter((x) => x.at <= G.week);
  G.arcFx = G.arcFx.filter((x) => x.at > G.week);
  for (const x of due) {
    agendaDrop(G, x.key);
    const again = FX[x.k] ? FX[x.k](G, x.d) : 0;
    if (again) G.arcFx.push({ ...x, at: G.week + again });
  }
}

// ───────────────────────── arc plumbing ─────────────────────────
export const ARCS = {};
const card = (id, arc, part, of, def) => {
  EVENTS[id] = {
    id, w: 0, cd: 999, arc,
    when: (G) => ARCS[arc].ok(G),
    setup: (G) => ARCS[arc].mk(G),
    ...def,
    title: (G, d) => `${typeof def.title === 'function' ? def.title(G, d) : def.title} · ${part}/${of}`,
  };
};
// move the thread to its next card and put that card on the calendar
function step(G, d, weeks, next, text) {
  const arc = EVENTS[next].arc;
  if (!G.arc || G.arc.id !== arc) G.arc = { id: arc, step: 1, data: {}, started: G.week };
  G.arc.step++;
  G.arc.data = { ...d };
  G.arc.at = G.week + weeks;
  later(G, weeks, 'ev', { id: next, data: d });
  agendaAdd(G, G.week + weeks, text, 'arc');
}
function finish(G, arc, epi) {
  G.arcsDone = G.arcsDone || [];
  if (!G.arcsDone.includes(arc)) G.arcsDone.push(arc);
  if (!G.arc || G.arc.id === arc) {
    G.arc = null;
    agendaDrop(G, 'arc');
    // later in a company's life the storyteller's crises carry more of the story: threads come further apart
    G.arcNext = G.week + ri(G, 3, 6) + (G.week > 45 ? 5 : 0);
  }
  if (epi) later(G, epi[0], 'note', { text: epi[1] });
}
// a thread whose main character has left the company ends quietly
const gone = (G, d, arc) => (finish(G, arc), `${d.name} has already left ${co(G)}. The thread ends here.`);

// ───────────────────────── 1. The Profile ─────────────────────────
ARCS.profile = {
  ok: (G) => G.b.mrr >= 1500,
  mk: (G) => ({ j: nm(G), pub: pick(G, [MEDIA.pub, MEDIA.letter]), cust: aCust(G), who: someone(G), access: pick(G, ['full', 'some', 'cust']), claim: Math.max(1000, Math.round((G.b.mrr * 1.35) / 100) * 100), honest: chance(G, 0.5), trade: false }),
  first: 'profile1',
};
card('profile1', 'profile', 1, 3, {
  title: 'The Profile',
  text: (G, d) => `${d.j} from ${d.pub} wants to profile ${co(G)}: “the founder, the early days, what it's really like.” A good profile is a year of marketing in one morning. A bad one comes up on every sales call after.`,
  choices: [
    { l: 'Full access: the office, the team, the real numbers.', r: (G, d) => { d.access = 'full'; energy(G, -5); step(G, d, 3, 'profile2', `${d.pub}'s fact-check call`); return `${first(d.j)} spends two days with you${d.who ? ` and sits next to ${first(d.who)} in stand-up` : ''}. (energy −5; the fact-check call comes in about 3 weeks)`; } },
    { l: 'One interview. You pick which numbers to share.', r: (G, d) => { d.access = 'some'; d.claim = Math.max(1000, Math.round((G.b.mrr * 1.35) / 100) * 100); step(G, d, 3, 'profile2', `${d.pub}'s fact-check call`); return `An hour over coffee. You say “about ${money(d.claim)} a month.” The dashboard says ${money(G.b.mrr)}. (the fact-check call comes in about 3 weeks)`; } },
    { l: (G, d) => `Let your customers tell it: put ${d.cust} on the phone.`, r: (G, d) => { d.access = 'cust'; step(G, d, 3, 'profile2', `${d.pub}'s fact-check call`); return `${d.cust} talks to ${first(d.j)} for forty minutes. You are not allowed to listen. (the fact-check call comes in about 3 weeks)`; } },
  ],
});
card('profile2', 'profile', 2, 3, {
  title: 'The Fact-Check',
  text: (G, d) => d.access === 'some'
    ? `${d.pub}'s fact-checker reads your quote back: “${money(d.claim)} a month in revenue.” Two former customers told them it's lower. Your dashboard says ${money(G.b.mrr)} today.`
    : d.access === 'full'
      ? `The fact-checker has one more item. ${d.who ? first(d.who) : 'Someone on the team'} said on the record that last quarter was “brutal, honestly.” They want your response by Friday.`
      : `The fact-checker calls. ${d.cust} loved you, and also mentioned an outage you never told them about. “Is that accurate?”`,
  choices: [
    { l: 'Tell the whole truth, including the bad part.', r: (G, d) => { d.honest = true; rep(G, 2); step(G, d, 3, 'profile3', `${d.pub} publishes the profile`); return `${d.access === 'some' ? `“The real number is ${money(G.b.mrr)}. I rounded up.” A pause. “Thanks for saying so.”` : 'You answer every question, including the ones that sting.'} (reputation +2; publication in about 3 weeks)`; } },
    { l: (G, d) => (d.access === 'some' ? 'Stand by it. Everyone rounds up.' : 'Push back: that is out of context.'), r: (G, d) => { d.honest = false; step(G, d, 3, 'profile3', `${d.pub} publishes the profile`); return `“We'll note that you stand by it.” That sentence will be in the piece. (publication in about 3 weeks)`; } },
    { l: 'Offer an exclusive on your next big news if they go easy.', r: (G, d) => { d.trade = true; d.honest = d.access !== 'some'; step(G, d, 3, 'profile3', `${d.pub} publishes the profile`); return `${first(d.j)} promises nothing and takes the exclusive anyway. Your next announcement now belongs to ${d.pub}. (publication in about 3 weeks)`; } },
  ],
});
function profileTone(G, d) {
  let s = 0;
  if (d.access === 'full') s += (avgMorale(G) ?? 60) >= 55 ? 1 : -1;
  if (d.access === 'cust') s += effFit(G) >= 50 ? 1 : 0;
  if (d.honest) s += 1;
  else s -= d.access === 'some' && G.b.mrr < d.claim * 0.9 ? 2 : 1;
  if (d.trade) s += 1;
  const g = growthMo(G);
  s += g >= 10 ? 1 : g < 0 ? -1 : 0;
  return s >= 2 ? 'glow' : s >= 0 ? 'fair' : 'hit';
}
card('profile3', 'profile', 3, 3, {
  title: 'Publication Day',
  text: (G, d) => {
    const t = profileTone(G, d);
    if (t === 'glow') return `The headline: “How ${co(G)} Got to ${money(G.b.mrr)} a Month Without the Hype.” ${d.pub} runs it at the top of the page. Your inbox is full by lunch.`;
    if (t === 'fair') return `The piece is fair: real numbers, a good photo, one paragraph you would cut. ${first(d.j)} calls ${co(G)} “one to watch.”`;
    return `The headline: “${co(G)} and the Story It Tells.” ${d.access === 'some' ? `Your ${money(d.claim)} quote sits in paragraph two, next to the real number.` : 'Every awkward quote made it in, in order.'} Two customers forward it to you with a single “?”`;
  },
  choices: [
    { l: 'Put money behind it: promote the piece for two weeks.', if: (G, d) => profileTone(G, d) === 'glow', r: (G, d) => { const c = spend(G, amt(G, 0.15, 1500)); brand(G, 20); drift(G, 0.15, 8, `The ${d.pub} profile`); finish(G, 'profile', [6, `📰 Months later, prospects still bring up the ${d.pub} profile on first calls.`]); return `${money(c)} on promotion and it travels. (brand +20, about +15% ${unit(G)} over the next 8 weeks)`; } },
    { l: 'Send it to every candidate and investor you know.', if: (G, d) => profileTone(G, d) === 'glow', r: (G, d) => { rep(G, 4); brand(G, 10); const w = warmInv(G, 2); drift(G, 0.08, 8, `The ${d.pub} profile`); finish(G, 'profile', [6, `📰 Two of your last three hires said the ${d.pub} piece is why they replied.`]); return `It's the easiest outreach you've ever done. (reputation +4, brand +10, ${w} investor${w === 1 ? '' : 's'} now warm, about +8% ${unit(G)} over 8 weeks)`; } },
    { l: 'Share it, thank the journalist, get back to work.', if: (G, d) => profileTone(G, d) === 'fair', r: (G, d) => { brand(G, 8); drift(G, 0.05, 6, `The ${d.pub} profile`); finish(G, 'profile'); return `A fair piece is a good piece. (brand +8, about +5% ${unit(G)} over 6 weeks)`; } },
    { l: (G, d) => `Pitch ${first(d.j)} a follow-up for next year.`, if: (G, d) => profileTone(G, d) === 'fair', r: (G, d) => { rep(G, 2); brand(G, 5); finish(G, 'profile', [8, `📰 ${first(d.j)} emails: “Still planning that follow-up. Keep me posted.” A journalist who returns your calls is worth having.`]); return `${first(d.j)} says yes, a year from now. (reputation +2, brand +5)`; } },
    { l: 'Publish the real numbers yourself, the same day.', if: (G, d) => profileTone(G, d) === 'hit', r: (G, d) => { brand(G, -6); rep(G, 1); morale(G, -2); drift(G, -0.06, 6, 'The hit piece'); finish(G, 'profile', [6, `📰 The hit piece has stopped coming up on sales calls. Your own post with the real numbers still does, in a good way.`]); return `A short post, a screenshot of the dashboard, no adjectives. It helps. (brand −6, reputation +1, morale −2, about −6% ${unit(G)} over 6 weeks)`; } },
    { l: 'Say nothing. It will pass.', if: (G, d) => profileTone(G, d) === 'hit', r: (G, d) => { brand(G, -15); morale(G, -6); drift(G, -0.12, 8, 'The hit piece'); finish(G, 'profile', [8, `📰 A candidate asks about “that article” in an interview. It has not passed.`]); return `Silence reads as agreement. (brand −15, morale −6, about −12% ${unit(G)} over 8 weeks)`; } },
    { l: 'Call your top customers, one by one.', if: (G, d) => profileTone(G, d) === 'hit', r: (G, d) => { focusPenalty(G, 2); energy(G, -8); drift(G, -0.04, 4, 'The hit piece'); finish(G, 'profile'); return `Thirty calls in three days. Most of them hadn't read it; now they've heard it from you first. (−2 focus next week, energy −8, about −4% ${unit(G)} over 4 weeks)`; } },
  ],
});

// ───────────────────────── 2. The Side Project ─────────────────────────
const THINGS = ['a browser extension that cleans up customer data', 'a tiny analytics tool for corner shops', 'a scheduling bot', 'a mobile companion app nobody asked for and everybody likes', 'an open-source library for the hardest part of your product'];
ARCS.sideproj = {
  ok: (G) => G.team.some((e) => ROLES[e.role].dept === 'eng'),
  mk: (G) => {
    const e = G.team.filter((x) => ROLES[x.role].dept === 'eng').sort((a, b) => b.skill - a.skill)[0];
    return { e: e ? e.id : -1, name: e ? e.name : nm(G), thing: pick(G, THINGS), users: ri(G, 200, 900), p1: pick(G, ['allow', 'absorb', 'forbid']), p2: pick(G, ['spin', 'choose', 'fund', 'keep', 'reverse', 'raise', 'hold']), stay: chance(G, 0.5), rv: pick(G, CO_A) + pick(G, CO_B) };
  },
  first: 'side1',
};
card('side1', 'sideproj', 1, 3, {
  title: 'The Side Project',
  text: (G, d) => `${d.name} shows you a demo on their laptop: ${d.thing}, built on weekends. ${d.users} people already use it. “It doesn't compete with us. I just wanted you to hear it from me.”`,
  choices: [
    { l: 'Allow it. Their weekends are theirs.', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); d.p1 = 'allow'; e.morale = clamp(e.morale + 8, 0, 100); step(G, d, 4, 'side2', `${first(d.name)}'s side project, a month on`); return `“Really?” ${first(d.name)} looks relieved. (${first(d.name)} morale +8; you'll see where it goes in about a month)`; } },
    { l: 'Absorb it: two weeks of company time to make it a feature.', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); d.p1 = 'absorb'; slow(G, 0.85, 2); e.morale = clamp(e.morale + 4, 0, 100); step(G, d, 4, 'side2', `${first(d.name)}'s feature ships`); return `It goes on the roadmap with ${first(d.name)}'s name on it. (build speed −15% for 2 weeks, ${first(d.name)} morale +4)`; } },
    { l: 'Forbid it. The contract says it is ours, and we need focus.', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); d.p1 = 'forbid'; e.morale = clamp(e.morale - 15, 0, 100); morale(G, -2, (x) => x !== e); step(G, d, 4, 'side2', `things with ${first(d.name)}`); return `${first(d.name)} closes the laptop and says “understood.” Nobody says anything else. (${first(d.name)} morale −15, team −2)`; } },
  ],
});
card('side2', 'sideproj', 2, 3, {
  title: 'The Side Project, a Month On',
  text: (G, d) => {
    if (!emp(G, d.e)) return `${d.name} is no longer at ${co(G)}.`;
    if (d.p1 === 'allow') return `${d.thing} hit the front page of ${MEDIA.forum}. ${first(d.name)} has investors in their inbox, and their work at ${co(G)} has slowed. They haven't said anything. Neither have you.`;
    if (d.p1 === 'absorb') return `The feature shipped. ${fmtCust(G, Math.max(3, G.b.cust * 0.15))} of your ${unit(G)} tried it in week one. ${first(d.name)} wants to make it a real product line: “Give me a quarter and two people.”`;
    return `${first(d.name)} has stopped talking in stand-ups. A recruiter's message was open on their screen when you walked past.`;
  },
  choices: [
    { l: 'Back it as a spin-out. The company keeps 20%.', if: (G, d) => d.p1 === 'allow', r: (G, d) => { if (!emp(G, d.e)) return gone(G, d, 'sideproj'); d.p2 = 'spin'; step(G, d, 4, 'side3', `the spin-out papers`); return `Lawyers draft it in a week. (${first(d.name)} will leave to run it; you keep 20%)`; } },
    { l: 'Ask them to choose, kindly: us or it.', if: (G, d) => d.p1 === 'allow', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); d.p2 = 'choose'; d.stay = chance(G, clamp(0.3 + e.morale / 200 + (e.traits.includes('loyal') || e.traits.includes('missionary') ? 0.25 : 0) - (e.traits.includes('flight') ? 0.2 : 0), 0.05, 0.9)); step(G, d, 4, 'side3', `${first(d.name)}'s decision`); return `“That's fair. Give me some time.” (an answer in about 4 weeks)`; } },
    { l: 'Fund it: a quarter, two people.', if: (G, d) => d.p1 === 'absorb', r: (G, d) => { if (!emp(G, d.e)) return gone(G, d, 'sideproj'); d.p2 = 'fund'; slow(G, 0.75, 8); step(G, d, 5, 'side3', `the new product line's first numbers`); return `Two engineers' worth of roadmap goes to ${first(d.name)}. (build speed −25% for 8 weeks)`; } },
    { l: 'Keep it a small feature.', if: (G, d) => d.p1 === 'absorb', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); d.p2 = 'keep'; e.morale = clamp(e.morale - 6, 0, 100); step(G, d, 4, 'side3', `a check-in with ${first(d.name)}`); return `“Okay.” It is the flattest “okay” you've heard all year. (${first(d.name)} morale −6)`; } },
    { l: 'Back down: build it on your own time.', if: (G, d) => d.p1 === 'forbid', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); d.p2 = 'reverse'; e.morale = clamp(e.morale + 10, 0, 100); d.stay = chance(G, 0.85); step(G, d, 4, 'side3', `how things are with ${first(d.name)}`); return `You say you got it wrong. It costs you less than you feared. (${first(d.name)} morale +10)`; } },
    { l: 'A raise and a title instead. The project stays dead.', if: (G, d) => d.p1 === 'forbid', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); d.p2 = 'raise'; e.salary = Math.round(e.salary * 1.12); e.morale = clamp(e.morale + 12, 0, 100); d.stay = chance(G, e.traits.includes('flight') ? 0.4 : 0.75); step(G, d, 4, 'side3', `how things are with ${first(d.name)}`); return `Senior title, +12% salary. ${first(d.name)} says thank you and means about half of it. (${first(d.name)} morale +12)`; } },
    { l: 'Hold the line.', if: (G, d) => d.p1 === 'forbid', r: (G, d) => { if (!emp(G, d.e)) return gone(G, d, 'sideproj'); d.p2 = 'hold'; d.stay = chance(G, 0.2); step(G, d, 4, 'side3', `how things are with ${first(d.name)}`); return `You don't bring it up again. Neither does ${first(d.name)}. (things will come to a head in a few weeks)`; } },
  ],
});
const sideK = (d) => (['spin', 'fund', 'keep'].includes(d.p2) ? d.p2 : d.stay ? (d.p2 === 'choose' ? 'stay' : 'back') : d.p2 === 'choose' ? 'gone' : 'rival');
card('side3', 'sideproj', 3, 3, {
  title: 'The Side Project, Decided',
  text: (G, d) => {
    if (!emp(G, d.e)) return `${d.name} is no longer at ${co(G)}.`;
    const k = sideK(d);
    if (k === 'spin') return `${first(d.name)} resigns on good terms to run ${d.thing} full-time. ${co(G)} owns 20% of it. The farewell drinks run late.`;
    if (k === 'stay') return `${first(d.name)} hands ${d.thing} to a friend. “It was fun. This is the real thing.” They come back sharper than before.`;
    if (k === 'gone') return `${first(d.name)} chooses ${d.thing}. Two weeks' notice, a careful handover, a hug at the door.`;
    if (k === 'fund') return `A quarter later, ${d.thing} is a ${co(G)} product line, and it is bringing in a kind of customer you never reached before.`;
    if (k === 'keep') return `The feature stays small and useful. ${first(d.name)} does good work and never brings it up again. You're not sure that's a good sign.`;
    if (k === 'back') return `${first(d.name)} is back: ${d.p2 === 'raise' ? 'new title, new salary, and the old energy.' : `evenings on ${d.thing}, days on ${co(G)}. It works, mostly.`}`;
    return `${first(d.name)} resigns. Six weeks later ${d.thing} relaunches as ${d.rv}, a company aimed straight at your ${unit(G)}.`;
  },
  choices: [
    // spin-out
    { l: 'Take a board observer seat in the spin-out.', if: (G, d) => sideK(d) === 'spin', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); removeEmployee(G, e); morale(G, 2); const v = amt(G, 1.2, 25000); later(G, 30, 'cash', { amt: v, why: `💸 ${d.thing} was bought by a bigger company. Your 20% stake in ${first(d.name)}'s spin-out pays out` }); agendaAdd(G, G.week + 30, `news from ${first(d.name)}'s spin-out`, 'spinout'); finish(G, 'sideproj'); return `You keep a seat in the room and 20% of the upside. (${first(d.name)} leaves; team morale +2 — people see that people grow here; a payout of about ${money(v)} if it works out, in ~30 weeks)`; } },
    { l: 'Wish them luck and stay out of their way.', if: (G, d) => sideK(d) === 'spin', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); removeEmployee(G, e); morale(G, 2); rep(G, 2); const v = amt(G, 0.6, 12000); later(G, 30, 'cash', { amt: v, why: `💸 ${d.thing} was bought by a bigger company. Your 20% stake pays out` }); agendaAdd(G, G.week + 30, `news from ${first(d.name)}'s spin-out`, 'spinout'); finish(G, 'sideproj'); return `Founders talk. The story of how you let ${first(d.name)} go gets around. (reputation +2, team morale +2, a smaller payout of about ${money(v)} in ~30 weeks)`; } },
    // chose you
    { l: 'Tell the team what they gave up.', if: (G, d) => sideK(d) === 'stay', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); morale(G, 4); e.morale = clamp(e.morale + 8, 0, 100); finish(G, 'sideproj'); return `A short speech at the all-hands. ${first(d.name)} turns red. (team morale +4, ${first(d.name)} +8)`; } },
    { l: 'Give them the hardest project on the roadmap.', if: (G, d) => sideK(d) === 'stay', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); e.skill = Math.min(10, e.skill + 1); e.morale = clamp(e.morale + 5, 0, 100); finish(G, 'sideproj'); return `They light up. (${first(d.name)} skill +1, morale +5)`; } },
    // chose the side project
    { l: 'Write them a small check as their first investor.', if: (G, d) => sideK(d) === 'gone', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); removeEmployee(G, e); const c = spend(G, amt(G, 0.3, 3000)); if (chance(G, 0.45)) later(G, 34, 'cash', { amt: c * 4, why: `💸 ${d.thing} sold. Your angel check in ${first(d.name)} returns four times over` }); morale(G, -2); finish(G, 'sideproj'); return `${money(c)}, and a promise to answer the phone. (team morale −2; most angel checks go to zero)`; } },
    { l: 'Let them go cleanly.', if: (G, d) => sideK(d) === 'gone', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); removeEmployee(G, e); morale(G, -3); finish(G, 'sideproj'); return `The desk is empty on Monday. (${first(d.name)} leaves, team morale −3)`; } },
    // funded product line
    { l: (G, d) => `Make ${first(d.name)} its lead, with a title.`, if: (G, d) => sideK(d) === 'fund', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); G.m.tam = Math.min(3, G.m.tam * 1.1); fitChange(G, 1.5); drift(G, 0.12, 10, `The ${d.thing.split(' ').slice(-2).join(' ')} product line`); e.morale = clamp(e.morale + 10, 0, 100); e.salary = Math.round(e.salary * 1.1); finish(G, 'sideproj', [10, `🚀 ${first(d.name)}'s product line has its own customers now. Two of them have never used the rest of ${co(G)}.`]); return `(market +10%, PMF +1.5, about +12% ${unit(G)} over 10 weeks, ${first(d.name)} salary +10%, morale +10)`; } },
    { l: 'Fold it into the main roadmap.', if: (G, d) => sideK(d) === 'fund', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); G.m.tam = Math.min(3, G.m.tam * 1.1); fitChange(G, 2.5); drift(G, 0.1, 10, 'The new product line'); e.morale = clamp(e.morale - 4, 0, 100); finish(G, 'sideproj'); return `One product, one roadmap. (market +10%, PMF +2.5, about +10% ${unit(G)} over 10 weeks, ${first(d.name)} morale −4)`; } },
    // kept small
    { l: (G, d) => `Ask ${first(d.name)} what they want to build next.`, if: (G, d) => sideK(d) === 'keep', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); fitChange(G, 1); e.morale = clamp(e.morale + 6, 0, 100); finish(G, 'sideproj'); return `A long lunch and three ideas, one of them good. (PMF +1, ${first(d.name)} morale +6)`; } },
    { l: 'Leave it. Good work is good work.', if: (G, d) => sideK(d) === 'keep', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); fitChange(G, 1); e.morale = clamp(e.morale - 4, 0, 100); fx(G, 6, 'quit', { e: e.id, why: `“I need to build something of my own again.”` }); finish(G, 'sideproj'); return `(PMF +1, ${first(d.name)} morale −4; if it keeps sliding, they will leave)`; } },
    // came back after a forbid
    { l: 'Mention it at the all-hands.', if: (G, d) => sideK(d) === 'back', r: (G, d) => { if (!emp(G, d.e)) return gone(G, d, 'sideproj'); morale(G, 3); finish(G, 'sideproj'); return `People notice you changed your mind in public. (team morale +3)`; } },
    { l: 'Move on quietly.', if: (G, d) => sideK(d) === 'back', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); e.morale = clamp(e.morale + 3, 0, 100); finish(G, 'sideproj'); return `(${first(d.name)} morale +3)`; } },
    // left to compete
    { l: 'Wish them luck, publicly.', if: (G, d) => sideK(d) === 'rival', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); removeEmployee(G, e); morale(G, -4, (x) => ROLES[x.role].dept === 'eng'); G.rivals.push({ name: d.rv, founder: d.name, str: ri(G, 22, 34), funding: 0, alive: true, note: 'founded by your former engineer' }); rep(G, 2); finish(G, 'sideproj', [8, `🥊 ${d.rv} raised a small seed round. ${first(d.name)}'s launch post thanks you by name. It still stings.`]); return `(new rival: ${d.rv}; engineers' morale −4; reputation +2)`; } },
    { l: 'Have a lawyer remind them about the IP agreement.', if: (G, d) => sideK(d) === 'rival', r: (G, d) => { const e = emp(G, d.e); if (!e) return gone(G, d, 'sideproj'); removeEmployee(G, e); const c = spend(G, amt(G, 0.3, 5000)); morale(G, -6, (x) => ROLES[x.role].dept === 'eng'); G.rivals.push({ name: d.rv, founder: d.name, str: ri(G, 12, 22), funding: 0, alive: true, note: 'founded by your former engineer' }); rep(G, -2); finish(G, 'sideproj'); return `${money(c)} in legal fees. ${d.rv} launches anyway, smaller and angrier. (new rival: ${d.rv}, weaker; engineers' morale −6; reputation −2)`; } },
  ],
});

// ───────────────────────── 3. The Champion ─────────────────────────
ARCS.champion = {
  ok: (G) => G.b.cust >= 4 && !['consumer', 'marketplace'].includes(G.co.sector),
  mk: (G) => {
    const c = aCust(G);
    let dest = aCust(G);
    if (dest === c) dest = pick(G, BIGCOS);
    return { c, dest, who: nm(G), who2: nm(G), share: clamp(1.5 / Math.sqrt(Math.max(4, G.b.cust)), 0.03, 0.25), inv: pick(G, ['deep', 'light', 'none']), fate: pick(G, ['up', 'out']), ask: 'none', win: chance(G, 0.5), keep: chance(G, 0.4) };
  },
  first: 'champ1',
};
const champVal = (G, d) => G.b.mrr * d.share;
card('champ1', 'champion', 1, 3, {
  title: 'The Champion',
  text: (G, d) => `${d.who} bought ${co(G)} for ${d.c} and has defended it in every budget meeting since. ${d.c} is your biggest account, about ${money(champVal(G, d))} a month. Today a text: “Big news soon. Can't say yet. Lunch?”`,
  choices: [
    { l: 'Lunch, and bring the roadmap. Ask what they need.', r: (G, d) => { d.inv = 'deep'; energy(G, -4); focusPenalty(G, 1); step(G, d, 4, 'champ2', `${first(d.who)}'s news at ${d.c}`); return `Two hours, a notebook full of what ${d.c} actually struggles with. (−1 focus next week, energy −4)`; } },
    { l: 'Send flowers and a congratulations card.', r: (G, d) => { d.inv = 'light'; spend(G, 150); step(G, d, 4, 'champ2', `${first(d.who)}'s news at ${d.c}`); return `“Aww. Thank you!” Polite, warm, brief. (the news lands in about 4 weeks)`; } },
    { l: 'Reply “of course, after the quarter.”', r: (G, d) => { d.inv = 'none'; step(G, d, 4, 'champ2', `${first(d.who)}'s news at ${d.c}`); return `A thumbs-up emoji comes back. (you saved a lunch; the news lands in about 4 weeks)`; } },
  ],
});
card('champ2', 'champion', 2, 3, {
  title: 'The News',
  text: (G, d) => d.fate === 'up'
    ? `${d.who} is now VP at ${d.c}, with a budget three times the size. ${d.inv === 'deep' ? `“You were the only vendor who asked what I needed. Let's talk about all of ${d.c}.”` : d.inv === 'light' ? '“Thanks for the flowers! I have 200 vendors to review now.”' : 'Their new chief of staff sends you a meeting invite titled “Vendor consolidation.”'}`
    : `${d.who} is leaving ${d.c} for ${d.dest}. Their replacement, ${d.who2}, “has a tool they already like.” ${d.inv === 'deep' ? `${first(d.who)} offers to brief ${first(d.who2)} on why you matter.` : 'The renewal is in five weeks.'}`,
  choices: [
    { l: 'Propose a company-wide deal: 25% off for three years.', if: (G, d) => d.fate === 'up', r: (G, d) => champAsk(G, d, 'big') },
    { l: 'Ask for a small expansion and a case study.', if: (G, d) => d.fate === 'up', r: (G, d) => champAsk(G, d, 'small') },
    { l: (G, d) => `Win ${first(d.who2)} over: fly in and rebuild the business case.`, if: (G, d) => d.fate === 'out', r: (G, d) => (energy(G, -6), champAsk(G, d, 'rebuild')) },
    { l: (G, d) => `Follow ${first(d.who)} to ${d.dest}.`, if: (G, d) => d.fate === 'out', r: (G, d) => champAsk(G, d, 'follow') },
    { l: 'Nothing special. The product will speak for itself.', r: (G, d) => champAsk(G, d, 'none') },
  ],
});
function champAsk(G, d, ask) {
  d.ask = ask;
  const p = { deep: 0.75, light: 0.45, none: 0.2 }[d.inv] + (effFit(G) >= 55 ? 0.1 : 0);
  const adj = { big: 0, small: 0.15, rebuild: 0.05, follow: 0, none: d.fate === 'up' ? 0 : -0.25 }[ask];
  d.win = chance(G, clamp(p + adj, 0.05, 0.95));
  d.keep = chance(G, 0.4);
  step(G, d, 5, 'champ3', `the ${d.c} renewal`);
  const said = { big: `The proposal goes over on Friday. ${first(d.who)} says “leave it with me.”`, small: `A modest ask, easy to say yes to.`, rebuild: `Two flights and a new deck built around ${first(d.who2)}'s goals. (energy −6)`, follow: `You buy ${first(d.who)} a coffee near the new office. They're interested, and they're new there.`, none: `You let the account run itself.` }[ask];
  return `${said} (the decision lands in about 5 weeks)`;
}
// what happened at the renewal: { good, add (MRR +), lose (MRR −), text }
function champOut(G, d) {
  const v = champVal(G, d);
  const c = d.c;
  if (d.ask === 'follow') {
    const add = d.win ? v * 0.8 : 0;
    const lose = d.keep ? 0 : v;
    return { good: d.win, add, lose, text: `${d.win ? `${d.dest} signs: about ${money(add)} a month, with ${first(d.who)} as your champion again.` : `${d.dest} isn't ready; ${first(d.who)} is still finding the coffee machine.`} ${d.keep ? `${c} renews anyway, at the old size.` : `${c} doesn't renew. ${first(d.who2)} never took your call.`}` };
  }
  if (d.fate === 'up') {
    if (!d.win) return { good: false, add: 0, lose: v * 0.6, text: `${c} consolidates vendors. You keep one team as a pilot: about ${money(v * 0.6)} a month less.` };
    if (d.ask === 'big') return { good: true, add: v * 2, lose: 0, text: `${c} signs company-wide: about ${money(v * 2)} more a month, even at 25% off. Your biggest deal ever.` };
    if (d.ask === 'small') return { good: true, add: v * 0.6, lose: 0, text: `${c} adds two departments (+${money(v * 0.6)} a month) and agrees to a case study.` };
    return { good: true, add: 0, lose: 0, text: `${c} renews at the same size. Nobody called; nobody needed to.` };
  }
  if (!d.win) return { good: false, add: 0, lose: v, text: `${first(d.who2)} moves ${c} to “the tool they like.” You lose about ${money(v)} a month, your biggest account.` };
  return { good: true, add: d.ask === 'rebuild' ? v * 0.3 : 0, lose: 0, text: `${first(d.who2)} renews${d.ask === 'rebuild' ? ` and adds a team (+${money(v * 0.3)} a month)` : ', grudgingly, at the same size'}. ${d.inv === 'deep' ? `${first(d.who)}'s briefing did most of the work.` : ''}` };
}
function champApply(G, d) {
  const o = champOut(G, d);
  const got = o.add ? gainMrr(G, o.add) : 0;
  const lost = o.lose ? loseMrr(G, o.lose) : 0;
  return `${got ? `+${money(got)} MRR` : ''}${got && lost ? ', ' : ''}${lost ? `−${money(lost)} MRR` : ''}${got || lost ? ', ' : ''}`;
}
card('champ3', 'champion', 3, 3, {
  title: 'The Renewal',
  text: (G, d) => champOut(G, d).text,
  choices: [
    { l: (G, d) => `Put ${first(d.ask === 'follow' || d.fate === 'up' ? d.who : d.who2)} on a customer advisory board.`, if: (G, d) => champOut(G, d).good, r: (G, d) => { const x = champApply(G, d); fitChange(G, 1.5); G.p.insight += 3; finish(G, 'champion', [6, `🤝 ${first(d.who)} sends a customer your way, unprompted.`]); return `Quarterly dinners, early access, blunt feedback. (${x}PMF +1.5)`; } },
    { l: 'Ask for a public case study.', if: (G, d) => champOut(G, d).good, r: (G, d) => { const x = champApply(G, d); brand(G, 12); drift(G, 0.05, 6, 'The case study'); finish(G, 'champion'); return `A logo, a quote, a number. Sales puts it in every deck. (${x}brand +12, about +5% ${unit(G)} over 6 weeks)`; } },
    { l: 'Run an honest post-mortem with the team.', if: (G, d) => !champOut(G, d).good, r: (G, d) => { const x = champApply(G, d); G.m.churn = Math.max(0.55, G.m.churn * 0.95); finish(G, 'champion', [6, `🤝 Every big account now has two people who know ${co(G)}, not one. You learned that the expensive way.`]); return `The lesson: never have one friend inside a customer. (${x}churn −5% from now on)`; } },
    { l: 'Call your next ten biggest accounts this week.', if: (G, d) => !champOut(G, d).good, r: (G, d) => { const x = champApply(G, d); focusPenalty(G, 2); G.m.churn = Math.max(0.55, G.m.churn * 0.97); G.p.insight += 2; finish(G, 'champion'); return `Ten calls. Two had champions who'd also just left. (${x}−2 focus next week, churn −3%)`; } },
  ],
});

// ───────────────────────── 4. The Suitor ─────────────────────────
ARCS.suitor = {
  ok: (G) => G.b.mrr >= 6000,
  mk: (G) => ({ co: pick(G, BIGCOS), who: nm(G), build: pick(G, ['deep', 'thin', 'paid']), dep: pick(G, ['all', 'road', 'none']), boost: 1 }),
  first: 'suit1',
};
card('suit1', 'suitor', 1, 3, {
  title: 'The Suitor',
  text: (G, d) => `${d.who}, head of partnerships at ${d.co}, wants ${co(G)} inside their product: an integration, a joint launch, your logo on their partner page. “We'd need it live in six weeks.”`,
  choices: [
    { l: 'Build it properly: two engineers for six weeks.', r: (G, d) => { d.build = 'deep'; slow(G, 0.75, 6); step(G, d, 6, 'suit2', `the ${d.co} integration goes live`); return `(build speed −25% for 6 weeks; it goes live in about 6)`; } },
    { l: 'Ship a thin version in two weeks.', r: (G, d) => { d.build = 'thin'; slow(G, 0.9, 2); debt(G, 5); step(G, d, 5, 'suit2', `the ${d.co} integration goes live`); return `Held together with tape, but live. (build speed −10% for 2 weeks, tech debt +5)`; } },
    { l: 'Only as a paid pilot. Money up front.', r: (G, d) => { d.build = 'paid'; const c = amt(G, 0.5, 5000); addCash(G, c); step(G, d, 5, 'suit2', `the ${d.co} integration goes live`); return `${d.co} pays ${money(c)} up front. ${first(d.who)} is a little cooler on the phone. (cash +${money(c)})`; } },
  ],
});
const suitPct = (d) => ({ deep: 28, thin: 14, paid: 18 })[d.build] || 18;
card('suit2', 'suitor', 2, 3, {
  title: 'The Dependency',
  text: (G, d) => `The integration is live${d.build === 'thin' ? ', a little wobbly' : ''}. ${suitPct(d)}% of your new signups now come through ${d.co}. ${first(d.who)} has two requests: exclusivity in your category, and a look at your roadmap “so we don't overlap.”`,
  choices: [
    { l: 'Sign the exclusivity. They are the channel now.', r: (G, d) => suitDep(G, d, 'all', 1 + suitPct(d) / 200 + 0.08, `Signed. You can't integrate with ${d.co}'s competitors for two years.`) },
    { l: 'Share the roadmap, but no exclusivity.', r: (G, d) => suitDep(G, d, 'road', 1 + suitPct(d) / 200, `You walk ${first(d.who)} through the next two quarters, slide by slide.`) },
    { l: 'Neither. Keep your other channels warm.', r: (G, d) => suitDep(G, d, 'none', 1 + suitPct(d) / 300, `“I understand,” says ${first(d.who)}, in the voice of someone who will remember.`) },
  ],
});
function suitDep(G, d, dep, boost, said) {
  d.dep = dep;
  d.boost = boost;
  G.m.leads = Math.min(3, G.m.leads * boost);
  step(G, d, 5, 'suit3', `${d.co}'s quarterly partner review`);
  return `${said} (lead flow +${Math.round((boost - 1) * 100)}% while the partnership holds; the partner review is in about 5 weeks)`;
}
const suitK = (d) => (d.dep === 'road' ? 'clone' : d.dep === 'all' ? (d.build === 'deep' ? 'offer' : 'squeeze') : 'real');
card('suit3', 'suitor', 3, 3, {
  title: 'What They Wanted',
  text: (G, d) => ({
    clone: `${d.co}'s keynote, slide 9: a built-in feature that looks a lot like your roadmap slide. ${first(d.who)} has stopped returning your calls.`,
    offer: `${d.co} doesn't want a partner any more. ${first(d.who)} calls: “We'd rather own this.” Their corporate development team wants to make an offer for ${co(G)}.`,
    squeeze: `${d.co} changes the partner terms: a 20% revenue share on every customer who came through them, starting next month. You signed exclusivity.`,
    real: `${d.co} renews the partnership, no strings attached. It's not the rocket ship ${first(d.who)} promised, but it's steady.`,
  })[suitK(d)],
  choices: [
    { l: 'Go deeper where their copy is shallow.', if: (G, d) => suitK(d) === 'clone', r: (G, d) => { G.m.leads = Math.max(0.3, G.m.leads / d.boost); fitChange(G, 2); G.p.insight += 2; drift(G, -0.1, 8, `${d.co}'s copy`); finish(G, 'suitor', [8, `🏢 ${d.co}'s built-in version has two stars in their own marketplace. The customers who need the real thing are still yours.`]); return `(the partner channel is gone; PMF +2, about −10% ${unit(G)} over 8 weeks)`; } },
    { l: (G, d) => `Sell to ${d.co}'s competitors instead.`, if: (G, d) => suitK(d) === 'clone', r: (G, d) => { G.m.leads = Math.max(0.3, G.m.leads / d.boost); G.m.tam = Math.min(3, G.m.tam * 1.06); brand(G, 6); drift(G, -0.12, 8, `${d.co}'s copy`); finish(G, 'suitor'); return `Three of their rivals are happy to integrate with the company ${d.co} just copied. (the partner channel is gone; market +6%, brand +6, about −12% ${unit(G)} over 8 weeks)`; } },
    { l: 'Hear the number.', if: (G, d) => suitK(d) === 'offer', r: (G, d) => { finish(G, 'suitor'); fireEvent(G, 'acqoffer', { co: d.co, price: Math.round(acqPrice(G, rf(G, 1.05, 1.45)) / 1e5) * 1e5 }); return `You agree to a call with their CEO. (an acquisition offer is on the table)`; } },
    { l: 'Not for sale. Keep the partnership.', if: (G, d) => suitK(d) === 'offer', r: (G, d) => { drift(G, 0.12, 8, `The ${d.co} partnership`); brand(G, 5); finish(G, 'suitor', [8, `🏢 ${first(d.who)} still sends you leads. Every so often, a note: “offer still stands.”`]); return `${first(d.who)} sighs, then laughs. “Fine. Let's sell more together, then.” (about +12% ${unit(G)} over 8 weeks, brand +5)`; } },
    { l: 'Pay the revenue share.', if: (G, d) => suitK(d) === 'squeeze', r: (G, d) => { const m0 = G.b.mrr; setPrice(G, 0.95); finish(G, 'suitor', [8, `🏢 The ${d.co} revenue share shows up on every invoice. It is the cost of not owning your own channel.`]); return `(price you keep −5% from now on: MRR ${money(m0)} → ${money(G.b.mrr)}; the channel stays open)`; } },
    { l: 'Break the exclusivity and walk.', if: (G, d) => suitK(d) === 'squeeze', r: (G, d) => { G.m.leads = Math.max(0.3, G.m.leads / d.boost); const n = losePct(G, 0.04); recalcMrr(G); finish(G, 'suitor'); return `Their lawyers send one letter and give up. ${fmtCust(G, n)} ${unit(G)} who only knew you through ${d.co} go with the channel. (lead flow back to before, −4% ${unit(G)})`; } },
    { l: 'Co-host a launch event with them.', if: (G, d) => suitK(d) === 'real', r: (G, d) => { const c = spend(G, amt(G, 0.1, 2000)); brand(G, 10); drift(G, d.build === 'deep' ? 0.1 : 0.05, 8, `The ${d.co} partnership`); finish(G, 'suitor'); return `${money(c)} for a stage and a bar. (brand +10, about +${d.build === 'deep' ? 10 : 5}% ${unit(G)} over 8 weeks)`; } },
    { l: 'Ask for a better slot in their marketplace.', if: (G, d) => suitK(d) === 'real', r: (G, d) => { G.m.leads = Math.min(3, G.m.leads * 1.05); drift(G, d.build === 'deep' ? 0.08 : 0.04, 8, `The ${d.co} partnership`); finish(G, 'suitor'); return `Second row instead of fourth page. (lead flow +5% from now on, about +${d.build === 'deep' ? 8 : 4}% ${unit(G)} over 8 weeks)`; } },
  ],
});

// ───────────────────────── 5. The Copycat ─────────────────────────
ARCS.copycat = {
  ok: (G) => G.b.mrr >= 3000 && G.rivals.some((r) => r.alive),
  mk: (G) => {
    const r = pick(G, G.rivals.filter((x) => x.alive)) || { name: 'A rival', founder: 'their founder' };
    return { r: r.name, f: r.founder, how: pick(G, ['ship', 'public', 'legal']), p2: pick(G, ['push', 'price', 'press', 'rest', 'sue', 'talk', 'drop']), out: pick(G, ['weak', 'merge', 'war']), cost: amt(G, 0.6, 20000), shares: ri(G, 2, 40) * 100 };
  },
  first: 'copy1',
};
card('copy1', 'copycat', 1, 3, {
  title: 'The Copycat',
  text: (G, d) => `${d.r} relaunched overnight. Same layout, same onboarding, your pricing page with their logo on it. One image still has “${co(G)}” in its file name. ${first(d.f)} calls it “a fresh take on the category.”`,
  choices: [
    { l: 'Out-ship them: six weeks on what they cannot copy fast.', r: (G, d) => { d.how = 'ship'; morale(G, -3); qual(G, 3); debt(G, 4); step(G, d, 4, 'copy2', `week four of the sprint against ${d.r}`); return `(morale −3, quality +3, tech debt +4)`; } },
    { l: 'Go public: a side-by-side post with the screenshots.', r: (G, d) => { d.how = 'public'; brand(G, 8); step(G, d, 3, 'copy2', `${d.r}'s answer to your post`); return `You post it at 9 AM. By noon it's everywhere. (brand +8)`; } },
    { l: 'Go legal: a lawyer\'s letter about the copied work.', r: (G, d) => { d.how = 'legal'; const c = spend(G, amt(G, 0.1, 3000)); step(G, d, 3, 'copy2', `${d.r}'s lawyers reply`); return `The letter goes out by courier. (${money(c)} in legal fees)`; } },
  ],
});
card('copy2', 'copycat', 2, 3, {
  title: 'The Copycat, Round Two',
  text: (G, d) => d.how === 'ship'
    ? `Four weeks in. ${d.r} copied two of your new features within ten days, badly. Your team is tired; your customers noticed the pace.`
    : d.how === 'public'
      ? `The post was shared ${d.shares} times. ${first(d.f)} answered with a thread calling you “threatened.” A reporter wants a comment.`
      : `${d.r}'s lawyers reply: the design is “generic.” Yours thinks you'd probably win, in about 14 months, for around ${money(d.cost)}.`,
  choices: [
    { l: 'Two more weeks of sprinting.', if: (G, d) => d.how === 'ship', r: (G, d) => copyRoll(G, d, 'push', () => (morale(G, -4), qual(G, 3), '(morale −4, quality +3)')) },
    { l: (G, d) => `Stop sprinting. 20% off for anyone who switches from ${d.r}.`, if: (G, d) => d.how === 'ship', r: (G, d) => copyRoll(G, d, 'price', () => { const n = addCust(G, G.b.cust * 0.03); recalcMrr(G); return `(+${fmtCust(G, n)} ${unit(G)} switch)`; }) },
    { l: 'Keep going: a comparison page and a one-click migration tool.', if: (G, d) => d.how === 'public', r: (G, d) => copyRoll(G, d, 'press', () => (slow(G, 0.85, 2), brand(G, 4), '(build speed −15% for 2 weeks, brand +4)')) },
    { l: 'Let it rest. You made your point.', if: (G, d) => d.how === 'public', r: (G, d) => copyRoll(G, d, 'rest', () => '(no further cost)') },
    { l: (G, d) => `Sue (about ${money(d.cost)}).`, if: (G, d) => d.how === 'legal', r: (G, d) => copyRoll(G, d, 'sue', () => `(${money(spend(G, d.cost))} in legal fees)`) },
    { l: (G, d) => `Ask ${first(d.f)} for a quiet coffee.`, if: (G, d) => d.how === 'legal', r: (G, d) => copyRoll(G, d, 'talk', () => (energy(G, -3), '(energy −3)')) },
    { l: 'Drop it.', if: (G, d) => d.how === 'legal', r: (G, d) => copyRoll(G, d, 'drop', () => '(no further cost)') },
  ],
});
function copyRoll(G, d, p2, fn) {
  d.p2 = p2;
  const rv = rivalBy(G, d.r);
  const s = rv ? rv.str : 30;
  const p = { push: clamp(0.45 + (G.p.quality - s) / 100, 0.15, 0.85), press: clamp(0.4 + G.co.brand / 1000, 0.2, 0.75), sue: 0.55, rest: 0.25, price: 0, drop: 0, talk: 0 }[p2];
  d.out = p2 === 'talk' ? (s < 55 && chance(G, 0.65) ? 'merge' : 'war') : chance(G, p) ? 'weak' : 'war';
  const said = fn();
  step(G, d, 4, 'copy3', `how the fight with ${d.r} ends`);
  return `${said} (the outcome shows in about 4 weeks)`;
}
function hurtRival(G, d, n) {
  const rv = rivalBy(G, d.r);
  if (!rv) return '';
  rv.str = Math.max(5, rv.str - n);
  if (rv.str <= 10) {
    rv.alive = false;
    news(G, `${d.r} shuts down`);
    return `, and ${d.r} shuts down`;
  }
  return `, ${d.r} −${n} strength`;
}
card('copy3', 'copycat', 3, 3, {
  title: (G, d) => (d.out === 'merge' ? 'The Offer Across the Table' : d.out === 'weak' ? `${d.r} Blinks` : 'The Price War'),
  text: (G, d) => {
    if (!rivalBy(G, d.r)) return `${d.r} is already gone. Their customers are looking for a new home, and your product is the one they copied.`;
    if (d.out === 'weak') return `${d.r} is struggling. ${first(d.f)} laid off a third of their team and the comparison page is gone. Their customers are looking around.`;
    if (d.out === 'merge') return `${first(d.f)}, over coffee: “We're both bleeding. Merge? Our customers, your product. I'd want a title and 3%.”`;
    return `${d.r} cuts their price by 30% and calls your customers one by one. ${fmtCust(G, Math.max(1, G.b.cust * 0.08))} of your ${unit(G)} asked for a discount this week.`;
  },
  choices: [
    { l: 'Offer their customers a free migration.', if: (G, d) => d.out === 'weak' || !rivalBy(G, d.r), r: (G, d) => { const c = spend(G, amt(G, 0.2, 3000)); const n = addCust(G, G.b.cust * 0.1); recalcMrr(G); const h = hurtRival(G, d, 15); finish(G, 'copycat', [6, `🥊 A customer who came over from ${d.r}: “We thought it was the same product. It wasn't.”`]); return `${money(c)} on migrations. (+${fmtCust(G, n)} ${unit(G)}${h})`; } },
    { l: 'Hire their two best engineers.', if: (G, d) => d.out === 'weak' && !!rivalBy(G, d.r), r: (G, d) => { const hires = []; for (let i = 0; i < 2; i++) { const c = genCand(G, 'eng', 1.5); hires.push(c.name); addEmployee(G, c, c.ask, c.askEq); } const h = hurtRival(G, d, 12); finish(G, 'copycat'); return `${hires.join(' and ')} start Monday. They know exactly what ${d.r} planned next. (+2 engineers on payroll${h})`; } },
    { l: 'Merge.', if: (G, d) => d.out === 'merge' && !!rivalBy(G, d.r), r: (G, d) => { const rv = rivalBy(G, d.r); rv.alive = false; const n = addCust(G, G.b.cust * 0.12); recalcMrr(G); const c = genCand(G, 'sales'); c.name = d.f; c.skill = 7; c.traits = []; c.seen = []; addEmployee(G, c, Math.round(ROLES.sales.salary * 1.2), 3); morale(G, -3); news(G, `${co(G)} merges with ${d.r}`); finish(G, 'copycat', [8, `🤝 ${first(d.f)} turned out to be a good seller, which explains a lot about how ${d.r} got customers.`]); return `${d.r} folds into ${co(G)}. (+${fmtCust(G, n)} ${unit(G)}, ${first(d.f)} joins with 3%, team morale −3 — two cultures now)`; } },
    { l: 'No. Watch them run out of money.', if: (G, d) => d.out === 'merge' && !!rivalBy(G, d.r), r: (G, d) => { const h = hurtRival(G, d, 6); finish(G, 'copycat'); return `“Then we'll see,” says ${first(d.f)}. (no merger${h})`; } },
    { l: 'Match it: 10% off for everyone.', if: (G, d) => d.out === 'war' && !!rivalBy(G, d.r), r: (G, d) => { const m0 = G.b.mrr; setPrice(G, 0.9); G.m.churn = Math.max(0.55, G.m.churn * 0.92); finish(G, 'copycat', [8, `🥊 The price war with ${d.r} is over. Everyone in the category is poorer for it.`]); return `(MRR ${money(m0)} → ${money(G.b.mrr)}, churn −8% from now on)`; } },
    { l: 'Hold your price and sell the difference.', if: (G, d) => d.out === 'war' && !!rivalBy(G, d.r), r: (G, d) => { const n = losePct(G, 0.06); recalcMrr(G); brand(G, 5); const rv = rivalBy(G, d.r); if (rv) rv.str = Math.min(97, rv.str + 6); finish(G, 'copycat'); return `(−${fmtCust(G, n)} ${unit(G)}, brand +5, ${d.r} +6 strength)`; } },
    { l: 'Raise prices for new customers and move upmarket.', if: (G, d) => d.out === 'war' && !!rivalBy(G, d.r), r: (G, d) => { setPrice(G, 1.08); const n = losePct(G, 0.09); recalcMrr(G); fitChange(G, -1); finish(G, 'copycat'); return `Let them have the bottom of the market. (price +8%, −${fmtCust(G, n)} ${unit(G)}, PMF −1 while you re-aim)`; } },
  ],
});

// ───────────────────────── 6. The Angel's Agenda ─────────────────────────
ARCS.angel = {
  ok: (G) => G.cap.inv.length >= 1,
  mk: (G) => {
    const ci = G.cap.inv.slice().sort((a, b) => a.amount - b.amount)[0] || { name: 'Your first angel', id: -1 };
    const themes = ['an AI company', 'an enterprise company', 'a marketplace', 'a payments company'].filter((t) => !t.includes({ ai: 'AI', enterprise: 'enterprise', marketplace: 'marketplace', fintech: 'payments' }[G.co.sector] || '§'));
    return { inv: ci.name, id: ci.id, big: pick(G, ENT_NAMES), theme: pick(G, themes), s1: pick(G, ['free', 'paid', 'no']), s2: pick(G, ['plan', 'test', 'call']), secret: pick(G, ['their own fund is behind and their partners are asking questions', 'they promised a friend at another company they would push you that way', 'they bet big on that space and need a win in it']) };
  },
  first: 'angel1',
};
const angelMood = (G, d, x) => { const i = (G.inv || []).find((v) => v.id === d.id); if (i) (i.friendly = clamp((i.friendly || 0.5) + x, 0, 1)), (i.warm = x > 0 ? true : i.warm); };
card('angel1', 'angel', 1, 3, {
  title: "The Angel's Agenda",
  text: (G, d) => `${d.inv}, one of your first backers, sends an intro: “${d.big}'s head of operations is perfect for you. One thing: they want a free pilot for a year. I told them you'd say yes.”`,
  choices: [
    { l: 'Take the meeting and the free pilot.', r: (G, d) => { d.s1 = 'free'; brand(G, 6); slow(G, 0.9, 3); angelMood(G, d, 0.1); step(G, d, 4, 'angel2', `${first(d.inv)} wants to talk strategy`); return `${d.big} on your logo wall, for free. (brand +6, build speed −10% for 3 weeks: they need hand-holding)`; } },
    { l: 'Take the meeting. The pilot is paid.', r: (G, d) => { d.s1 = 'paid'; const v = gainMrr(G, Math.max(G.b.price, G.b.mrr * 0.02)); step(G, d, 4, 'angel2', `${first(d.inv)} wants to talk strategy`); return `“Half price, then.” ${d.big} signs a paid pilot. ${first(d.inv)} says nothing about it. (+${money(v)} MRR)`; } },
    { l: 'Decline the intro, politely.', r: (G, d) => { d.s1 = 'no'; angelMood(G, d, -0.15); step(G, d, 4, 'angel2', `${first(d.inv)} wants to talk strategy`); return `“Of course. Your call.” It does not sound like your call. (${first(d.inv)} is cooler toward you)`; } },
  ],
});
card('angel2', 'angel', 2, 3, {
  title: 'The Memo',
  text: (G, d) => `${d.inv} emails a twelve-page memo: “${co(G)} should be ${d.theme}. That's where the money is going.” ${G.cap.inv.length > 1 ? 'Your other investors are copied.' : 'Nobody else is copied. Yet.'}${d.s1 === 'no' ? ' Page one mentions the intro you turned down.' : ''}`,
  choices: [
    { l: 'Reply to all with your plan and the numbers behind it.', r: (G, d) => { d.s2 = 'plan'; xp(G, 'raise', 1); step(G, d, 4, 'angel3', `${first(d.inv)}'s request`); return `Two pages, three charts, no adjectives. (a reply comes in about 4 weeks)`; } },
    { l: 'Run a small test in their direction.', r: (G, d) => { d.s2 = 'test'; slow(G, 0.85, 3); G.p.insight += 2; step(G, d, 4, 'angel3', `${first(d.inv)}'s request`); return `A landing page and ten customer calls about ${d.theme.replace(/^an? /, '')}. You learn something, mostly that you were right. (build speed −15% for 3 weeks, +2 product insight)`; } },
    { l: (G, d) => `Call ${first(d.inv)} privately. Ask what is really going on.`, r: (G, d) => { d.s2 = 'call'; energy(G, -3); step(G, d, 4, 'angel3', `${first(d.inv)}'s request`); return `A long pause, then the truth: ${d.secret}. (energy −3)`; } },
  ],
});
card('angel3', 'angel', 3, 3, {
  title: 'The Seat',
  text: (G, d) => `${d.inv} wants a board seat. “Or at the very least, monthly financials and a veto on new rounds.”${d.s2 === 'call' ? ` You know why: ${d.secret}.` : d.s2 === 'plan' ? ' Your reply-all is still being discussed.' : ''}${d.s1 === 'free' ? ` ${d.big}'s free pilot ends this month.` : ''}`,
  choices: [
    { l: 'Give them the board seat.', r: (G, d) => { G.board.i += 1; const ally = d.s2 !== 'test'; conf(G, ally ? 6 : -6); angelMood(G, d, ally ? 0.2 : -0.05); const x = angelPilot(G, d, ally); finish(G, 'angel', [8, ally ? `🪑 ${first(d.inv)} turns out to be useful in a board room. You did not expect that.` : `🪑 ${first(d.inv)} brings up ${d.theme.replace(/^an? /, '')} at every meeting. Every single one.`]); return `${ally ? `An ally with a vote.` : `A vote that wants a different company.`} (investor board seats +1, board confidence ${ally ? '+6' : '−6'}${x})`; } },
    { l: 'Information rights only: monthly numbers, no vote.', r: (G, d) => { energy(G, -4); angelMood(G, d, 0.05); const x = angelPilot(G, d, d.s2 !== 'test'); finish(G, 'angel'); return `They get a monthly report. You get a monthly chore. (energy −4${x})`; } },
    { l: 'No. Offer to buy back their shares.', r: (G, d) => {
      const ci = G.cap.inv.find((i) => i.id === d.id && i.name === d.inv);
      const price = ci ? Math.round(Math.max(ci.amount * 1.5, (ci.pct / 100) * (G.co.lastPost || 0))) : 0;
      if (ci && price > 0 && G.co.cash * 0.4 >= price) {
        addCash(G, -price);
        G.cap.inv = G.cap.inv.filter((i) => i !== ci);
        G.cap.founder += ci.pct;
        angelMood(G, d, -0.5);
        finish(G, 'angel');
        return `${first(d.inv)} takes ${money(price)} and a handshake. (cash −${money(price)}, your stake +${ci.pct.toFixed(1)}%, one fewer voice)`;
      }
      angelMood(G, d, -0.5);
      rep(G, -2);
      coolInv(G, 1);
      finish(G, 'angel', [6, `🪑 Word gets around the angel circuit that you and ${first(d.inv)} fell out.`]);
      return `You can't afford a fair price, and ${first(d.inv)} knows it. They are not on your side any more. (reputation −2, one warm investor cools)`;
    } },
  ],
});
function angelPilot(G, d, happy) {
  if (d.s1 !== 'free') return '';
  if (happy && chance(G, 0.65)) return `; ${d.big}'s pilot converts: +${money(gainMrr(G, G.b.mrr * 0.06))} MRR`;
  return `; ${d.big}'s free pilot ends without a contract`;
}

// ───────────────────────── 7. The Numbers ─────────────────────────
ARCS.numbers = {
  ok: (G) => G.b.mrr >= 4000 && G.week >= 20,
  mk: (G) => {
    const fin = G.team.find((e) => ['cfo', 'ops', 'coo'].includes(e.role));
    return { who: fin ? fin.name : G.cof ? G.cof.name : nm(G), book: !fin && !G.cof, fe: fin ? fin.id : -1, gap: ri(G, 6, 14), how: pick(G, ['dig', 'acct', 'ship']), fix: pick(G, ['restate', 'quiet', 'chase']), found: chance(G, 0.4) };
  },
  first: 'num1',
};
card('num1', 'numbers', 1, 3, {
  title: 'The Numbers',
  text: (G, d) => `Your dashboard says ${money(G.b.mrr)} a month. The bank says about ${d.gap}% less came in. ${d.who}${d.book ? ', your part-time bookkeeper,' : ''} thinks failed card payments are still counted as revenue, and some annual plans twice. Nobody is sure.`,
  choices: [
    { l: 'Dig in now. Nothing ships until the numbers match.', r: (G, d) => { d.how = 'dig'; focusPenalty(G, 2); slow(G, 0.8, 2); step(G, d, 3, 'num2', 'the reconciliation is done'); return `Spreadsheets on every screen. (−2 focus next week, build speed −20% for 2 weeks)`; } },
    { l: 'Bring in an outside accountant for a week.', r: (G, d) => { d.how = 'acct'; const c = spend(G, amt(G, 0.15, 2500)); step(G, d, 3, 'num2', 'the accountant reports back'); return `(${money(c)})`; } },
    { l: 'Ship first. Finance can sort it out at quarter end.', r: (G, d) => { d.how = 'ship'; step(G, d, 6, 'num2', 'quarter-end close'); return `Nothing changes this week. (quarter-end is in about 6 weeks)`; } },
  ],
});
card('num2', 'numbers', 2, 3, {
  title: 'What It Was',
  text: (G, d) => d.how === 'ship'
    ? `Quarter-end close. ${d.who}: “It's real, and it's ${d.gap + 3}%. And it's in the deck you've been sending investors.”`
    : `It's real. ${d.gap}% of what the dashboard calls revenue is customers whose cards failed months ago, about ${fmtCust(G, (G.b.cust * d.gap) / 100)} ${unit(G)}. True MRR is ${money(G.b.mrr * (1 - d.gap / 100))}.`,
  choices: [
    { l: 'Restate: fix the dashboard and tell your investors this week.', r: (G, d) => numFix(G, d, 'restate') },
    { l: 'Fix it quietly over the next quarter.', r: (G, d) => numFix(G, d, 'quiet') },
    { l: 'Chase every failed card first, then fix the rest.', r: (G, d) => numFix(G, d, 'chase') },
  ],
});
function numFix(G, d, fix) {
  d.fix = fix;
  if (d.how === 'ship') d.gap += 3;
  const g = d.gap / 100;
  let said;
  if (fix === 'restate') {
    const m0 = G.b.mrr;
    losePct(G, g);
    recalcMrr(G);
    rep(G, 2);
    said = `MRR on the dashboard: ${money(m0)} → ${money(G.b.mrr)}. The email to investors takes you four drafts. (reputation +2)`;
  } else if (fix === 'quiet') {
    drift(G, -g, 8, 'Cleaning up the revenue numbers');
    said = `The ghost customers come off the books a few at a time. (about −${d.gap}% ${unit(G)} over 8 weeks)`;
  } else {
    const m0 = G.b.mrr;
    losePct(G, g / 2);
    recalcMrr(G);
    energy(G, -4);
    said = `Half of the failed cards update when asked nicely. The rest come off the books. (MRR ${money(m0)} → ${money(G.b.mrr)}, energy −4)`;
  }
  d.found = fix !== 'restate' && chance(G, clamp((fix === 'quiet' ? 0.35 : 0.15) + (G.raise ? 0.3 : 0) + (G.co.stage >= 2 ? 0.15 : 0), 0, 0.85));
  step(G, d, 5, 'num3', 'investors go through your numbers');
  return said;
}
const numK = (d) => (d.fix === 'restate' ? 'clean' : d.found ? 'found' : 'quiet');
card('num3', 'numbers', 3, 3, {
  title: (G, d) => (numK(d) === 'found' ? 'Found Out' : 'The Diligence'),
  text: (G, d) => {
    const li = leadInv(G);
    const who = li ? li.name : 'An investor you pitched';
    if (numK(d) === 'clean') return `${who} replies to your restatement: “This is why we backed you.” Two other investors forward it to their partners.`;
    if (numK(d) === 'found') return `${who}'s analyst found the gap first, in a spreadsheet you sent in the spring. The call is short. “We need to talk about trust.”`;
    return `Nobody noticed. The numbers are right now, and the quarter looks ${d.gap}% flatter than it should. ${d.who} asks, carefully, whether that's how it will always be done.`;
  },
  choices: [
    { l: 'Make it policy: an outside review of the numbers every quarter.', if: (G, d) => numK(d) === 'clean', r: (G, d) => { const c = spend(G, amt(G, 0.05, 1000)); const w = warmInv(G, 2); conf(G, 8); finish(G, 'numbers', [8, `📊 A new investor mentions your clean numbers before you do. Reputation travels.`]); return `(${money(c)} a quarter, board confidence +8, ${w} investor${w === 1 ? '' : 's'} now warm)`; } },
    { l: 'Write it up publicly: “Our numbers are boring and true.”', if: (G, d) => numK(d) === 'clean', r: (G, d) => { brand(G, 8); rep(G, 3); warmInv(G, 1); finish(G, 'numbers'); return `Founders share it with their finance teams. (brand +8, reputation +3, an investor warms up)`; } },
    { l: 'Own it completely: a written account to every investor.', if: (G, d) => numK(d) === 'found', r: (G, d) => { rep(G, -3); conf(G, -6); coolInv(G, 2); G.flags.planBoost = { x: 0.9, until: G.week + 26 }; finish(G, 'numbers', [10, `📊 It took two quarters, but ${(leadInv(G) || { name: 'your lead investor' }).name} trusts your numbers again.`]); return `It's the hardest email you've written. It helps. (reputation −3, board confidence −6, two investors cool, your next priced round −10% for 26 weeks)`; } },
    { l: 'Blame the billing vendor.', if: (G, d) => numK(d) === 'found', r: (G, d) => { if (chance(G, 0.5)) { rep(G, -9); conf(G, -14); coolInv(G, 4); G.flags.planBoost = { x: 0.8, until: G.week + 30 }; finish(G, 'numbers'); return `The vendor sends logs. The logs show you knew. (reputation −9, board confidence −14, four investors cool, your next priced round −20% for 30 weeks)`; } rep(G, -4); conf(G, -8); coolInv(G, 2); finish(G, 'numbers'); return `It mostly holds. Mostly. (reputation −4, board confidence −8, two investors cool)`; } },
    { l: (G, d) => `Tell ${first(d.who)}: never again. Write down how revenue is counted.`, if: (G, d) => numK(d) === 'quiet', r: (G, d) => { const e = emp(G, d.fe); if (e) e.morale = clamp(e.morale + 6, 0, 100); conf(G, 3); finish(G, 'numbers'); return `A one-page policy. Boring and permanent. (board confidence +3${e ? `, ${first(d.who)} morale +6` : ''})`; } },
    { l: 'Thank them and move on.', if: (G, d) => numK(d) === 'quiet', r: (G, d) => { const e = emp(G, d.fe); if (e) e.morale = clamp(e.morale - 8, 0, 100); finish(G, 'numbers'); return `${first(d.who)} doesn't push it. They remember it. (${e ? `${first(d.who)} morale −8` : 'nothing changes'})`; } },
  ],
});

// ───────────────────────── 8. The Year You Missed ─────────────────────────
ARCS.life = {
  ok: (G) => G.week >= 12,
  mk: (G) => ({ who: pick(G, ['partner', 'parent', 'self']), name: nm(G), c: pick(G, ['present', 'half', 'absent']), r2: pick(G, ['fix', 'hold', 'bury']), clash: G.raise ? 'your investor meetings' : pick(G, ['a customer offsite you promised to attend', 'your investor update', 'the biggest demo of the quarter']) }),
  first: 'life1',
};
const LIFE_L = {
  present: { partner: 'Go to the wedding. All of it, phone off.', parent: 'Fly home for the scan.', self: 'Take it seriously: sleep, exercise, a week off.' },
  half: { partner: 'Go for the ceremony, fly back for the meeting.', parent: 'Call every night. Go if the news is bad.', self: 'Cut the coffee. Keep the hours.' },
  absent: { partner: 'Explain. They will understand after the round.', parent: 'Your sister has it covered.', self: 'After the next milestone.' },
};
const lifeNext = (d) => ({ partner: `a long talk with ${first(d.name)}`, parent: 'your father\'s scan results', self: 'your follow-up appointment' })[d.who];
card('life1', 'life', 1, 3, {
  title: 'The Year You Missed',
  text: (G, d) => ({
    partner: `${d.name}, your partner, says it at breakfast, calmly: “I haven't seen you on a weekend since spring.” Their sister's wedding is in three weeks, the same week as ${d.clash}.`,
    parent: `Your mother calls. Your father is “fine.” An hour later your sister calls: he isn't. A scan next week, results after that.`,
    self: `Your doctor looks at the bloodwork for a long time. “Your blood pressure belongs to someone twenty years older. What does a normal week look like for you?”`,
  })[d.who],
  choices: ['present', 'half', 'absent'].map((c) => ({
    l: (G, d) => LIFE_L[c][d.who],
    r: (G, d) => {
      d.c = c;
      let x;
      if (c === 'present') (focusPenalty(G, 2), d.who === 'self' && energy(G, 15), (x = `−2 focus next week${d.who === 'self' ? ', energy +15' : ''}`));
      else if (c === 'half') (energy(G, -5), (x = 'energy −5'));
      else x = 'no cost this week';
      step(G, d, 5, 'life2', lifeNext(d));
      return `${c === 'present' ? 'The company will have to manage without you for a few days.' : c === 'half' ? 'A compromise. You are good at those.' : 'Work wins this round.'} (${x})`;
    },
  })),
});
const lifeBad = (d) => d.c === 'absent';
card('life2', 'life', 2, 3, {
  title: 'The Year You Missed, Later',
  text: (G, d) => {
    const bad = lifeBad(d);
    if (d.who === 'partner') return bad ? `${first(d.name)} has been staying at their sister's “for a few days.” It's been nine. The wedding photos don't have you in them.` : `${first(d.name)} is laughing again, and you notice you are too. ${co(G)} survived without you.${d.c === 'half' ? ' They did notice the red-eye flight home.' : ''}`;
    if (d.who === 'parent') return bad ? `The scan found something, and not early. Your sister has been doing all of it alone. Her texts have gotten short.` : `The scan found something, caught early. The doctors are calm. Your father is not, but ${d.c === 'present' ? 'having you there' : 'your nightly calls'} helped.`;
    return bad ? `You've had a headache for eleven days. Last Tuesday you forgot an investor call, which you have never done.` : `Two weeks of sleep and the numbers are better. So is your temper in meetings; ${someone(G) ? first(someone(G)) : 'your mother'} said so, carefully.`;
  },
  choices: [
    { l: 'Make room for it, for real: one weekend a month, fully offline.', r: (G, d) => { d.r2 = 'fix'; focusPenalty(G, 1); step(G, d, 6, 'life3', lifeNext(d)); return `It goes in the calendar like a board meeting. (−1 focus next week)`; } },
    { l: 'Hold steady. You are managing.', r: (G, d) => { d.r2 = 'hold'; step(G, d, 6, 'life3', lifeNext(d)); return `You are managing. Probably. (no cost this week)`; } },
    { l: 'Throw yourself into work. It is the one thing going well.', if: (G, d) => lifeBad(d), r: (G, d) => { d.r2 = 'bury'; energy(G, -6); G.p.insight += 2; step(G, d, 6, 'life3', lifeNext(d)); return `Eighty-hour weeks, and the product gets better for it. (energy −6, +2 product insight)`; } },
  ],
});
const lifeScore = (d) => ({ present: 2, half: 1, absent: 0 }[d.c] || 0) + ({ fix: 2, hold: 0, bury: -1 }[d.r2] || 0);
card('life3', 'life', 3, 3, {
  title: 'What It Cost',
  text: (G, d) => {
    const s = lifeScore(d);
    if (s >= 2) return { partner: `A year from the breakfast conversation, ${first(d.name)} says: “You came back.” You both know what they mean.`, parent: `Your father is in remission. He calls on Sundays to ask about ${co(G)}, and you take the call.`, self: `Your blood pressure is normal. You sleep seven hours and make fewer bad decisions after 10 PM, which is to say you make fewer decisions after 10 PM.` }[d.who];
    if (s === 1) return { partner: `Things with ${first(d.name)} are okay. Not great, okay. You're both tired.`, parent: `Your father is stable. You visit twice. It is not enough, and it is something.`, self: `The numbers are borderline. Your doctor says “better” in the tone people use for “not yet.”` }[d.who];
    return { partner: `${first(d.name)} moves out. You find out what the apartment costs on one income.`, parent: `Your father spends three weeks in hospital. You spend them on a plastic chair, laptop open, useless at both.`, self: `You collapse in a stand-up. It's exhaustion. Two weeks off, doctor's orders, no arguments.` }[d.who];
  },
  choices: [
    { l: 'Tell the team, briefly, what has been going on.', r: (G, d) => lifeEnd(G, d, true) },
    { l: 'Keep it private.', r: (G, d) => lifeEnd(G, d, false) },
  ],
});
function lifeEnd(G, d, told) {
  const s = lifeScore(d);
  const f = G.f;
  let x;
  if (s >= 2) {
    f.stamina = Math.min(1.5, (f.stamina || 1) + 0.08);
    energy(G, 10);
    x = 'energy +10, and it recovers 8% faster from now on';
  } else if (s === 1) {
    energy(G, 5);
    x = 'energy +5';
  } else {
    f.stamina = Math.max(0.6, (f.stamina || 1) - 0.1);
    energy(G, -25);
    if (d.who === 'partner') (f.living = Math.round(f.living * 1.25)), (x = 'energy −25, recovers 10% slower from now on, personal costs +25%');
    else if (d.who === 'parent') {
      const c = Math.round(Math.min(Math.max(0, f.savings) * 0.2, 15000));
      f.savings -= c;
      focusPenalty(G, 3);
      x = `energy −25, recovers 10% slower from now on, −3 focus next week, savings −${money(c)}`;
    } else (focusPenalty(G, 4), (x = 'energy −25, recovers 10% slower from now on, −4 focus next week'));
  }
  if (told) morale(G, s >= 1 ? 3 : 5);
  finish(G, 'life', s >= 2 ? [8, { partner: `🏡 A weekend away with ${first(d.name)}. You check your phone once. Progress.`, parent: `🏡 Your father asks for a ${co(G)} T-shirt. He wears it to the hospital check-ups.`, self: `🏡 You ran 5k this morning. Nobody at ${co(G)} knows, and that's fine.` }[d.who]] : null);
  return `${told ? 'The room is quiet, then kind. ' : ''}(${x}${told ? `, team morale +${s >= 1 ? 3 : 5}` : ''})`;
}

// ───────────────────────── 9. The Old Team (second company onward) ─────────────────────────
ARCS.oldteam = {
  // (not while the last company is alive under a CEO: those people still have jobs there)
  ok: (G) => (G.nth || 1) >= 2 && !(G.prev && G.prev.outcome === 'handed'),
  mk: (G) => {
    const r = liveRival(G);
    return { prev: prevCo(G), a: nm(G), b: nm(G), ea: -1, eb: -1, h: pick(G, ['both', 'one', 'none']), p2: pick(G, ['match', 'remind', 'let', 'bless', 'brief']), stay: chance(G, 0.5), succ: nm(G), rv: r ? r.name : null, sold: !!(G.prev && ['acquired', 'acquihire', 'ipo'].includes(G.prev.outcome)) };
  },
  first: 'old1',
};
function hireOld(G, name, role) {
  const c = genCand(G, role, 2);
  c.name = name;
  c.skill = clamp(Math.max(c.skill, 7), 1, 10);
  c.traits = ['loyal'];
  c.seen = ['loyal'];
  addEmployee(G, c, Math.round(marketSalary(G, role, c.skill) * 0.85), 1.5);
  return c.id;
}
card('old1', 'oldteam', 1, 3, {
  title: 'The Old Team',
  text: (G, d) => `${d.a} and ${d.b} ran engineering and sales at ${d.prev}. ${d.sold ? `${d.prev}'s new owners are “streamlining.”` : `Since ${d.prev} ended they've been consulting, and hating it.`} They want in: “Less salary than we're worth. Not less equity.”`,
  choices: [
    { l: 'Hire both. You know exactly what you are getting.', r: (G, d) => { d.h = 'both'; d.ea = hireOld(G, d.a, 'eng'); d.eb = hireOld(G, d.b, 'sales'); step(G, d, 4, 'old2', `${d.prev}'s people make a move`); return `They start Monday and skip the onboarding. (+1 engineer, +1 sales rep, 1.5% equity each)`; } },
    { l: (G, d) => `Hire ${first(d.a)} only.`, r: (G, d) => { d.h = 'one'; d.ea = hireOld(G, d.a, 'eng'); step(G, d, 4, 'old2', `${d.prev}'s people make a move`); return `${first(d.b)} takes it well, on the surface. (+1 engineer, 1.5% equity)`; } },
    { l: 'Neither. New company, new people.', r: (G, d) => { d.h = 'none'; rep(G, 1); step(G, d, 4, 'old2', `news about ${first(d.a)} and ${first(d.b)}`); return `“Fair enough. Call us if you change your mind.” (reputation +1 for not raiding your own past)`; } },
  ],
});
const oldHired = (G, d) => d.h !== 'none' && !!emp(G, d.ea);
card('old2', 'oldteam', 2, 3, {
  title: 'The Poach',
  text: (G, d) => oldHired(G, d)
    ? `${d.succ}, who runs ${d.prev} now, is calling your people. ${first(d.a)} got an offer: 1.5× salary to come back. “I'm telling you because I'm thinking about it.”`
    : `${first(d.a)} and ${first(d.b)} joined ${d.rv && rivalBy(G, d.rv) ? d.rv : 'a competitor'}. They know exactly how you sell, because they helped you invent it.`,
  choices: [
    { l: 'Match it.', if: (G, d) => oldHired(G, d), r: (G, d) => { const e = emp(G, d.ea); d.p2 = 'match'; e.salary = Math.round(e.salary * 1.35); e.morale = clamp(e.morale + 10, 0, 100); d.stay = chance(G, 0.85); step(G, d, 4, 'old3', `whether ${first(d.a)} stays`); return `(${first(d.a)} salary +35%, morale +10)`; } },
    { l: (G, d) => `Remind ${first(d.a)} why they left ${d.prev}.`, if: (G, d) => oldHired(G, d), r: (G, d) => { const e = emp(G, d.ea); d.p2 = 'remind'; d.stay = chance(G, clamp(0.35 + e.morale / 200, 0.2, 0.85)); step(G, d, 4, 'old3', `whether ${first(d.a)} stays`); return `A long walk and some old stories. (no cost; ${first(d.a)} decides in a few weeks)`; } },
    { l: 'Let them go. No hard feelings.', if: (G, d) => oldHired(G, d), r: (G, d) => { d.p2 = 'let'; d.stay = false; step(G, d, 3, 'old3', `${first(d.a)}'s last week`); return `“Thanks for not making it weird.” (${first(d.a)} will leave)`; } },
    { l: 'Call them. Wish them luck, and mean it.', if: (G, d) => !oldHired(G, d), r: (G, d) => { d.p2 = 'bless'; rep(G, 1); step(G, d, 5, 'old3', `${first(d.a)} calls back`); return `(reputation +1)`; } },
    { l: 'Brief your team on the playbook they will use against you.', if: (G, d) => !oldHired(G, d), r: (G, d) => { d.p2 = 'brief'; focusPenalty(G, 1); step(G, d, 5, 'old3', `${d.rv || 'the competitor'} comes for your customers`); return `A whiteboard session titled “how we used to win.” (−1 focus next week)`; } },
  ],
});
const oldK = (G, d) => (d.p2 === 'bless' || d.p2 === 'brief' ? d.p2 : emp(G, d.ea) && d.stay ? 'stay' : 'left');
card('old3', 'oldteam', 3, 3, {
  title: 'The Old Band',
  text: (G, d) => ({
    stay: `${first(d.a)} stays${d.h === 'both' && emp(G, d.eb) ? `, and so does ${first(d.b)}` : ''}. The old band plays well: they finish each other's sentences in planning.`,
    left: `${first(d.a)} goes back to ${d.prev}${d.h === 'both' && emp(G, d.eb) ? `, and ${first(d.b)} follows a week later` : ''}. ${d.succ} sends a thank-you note. It is not meant kindly.`,
    bless: `${first(d.a)} calls back: “Their product is worse than ${co(G)}. Can we talk?”`,
    brief: `${d.rv && rivalBy(G, d.rv) ? d.rv : 'The competitor'} came at your best customers with your own playbook. Because you saw it coming, most of them stayed.`,
  })[oldK(G, d)],
  choices: [
    { l: 'Make them leads of their teams.', if: (G, d) => oldK(G, d) === 'stay', r: (G, d) => { const e = emp(G, d.ea); e.skill = Math.min(10, e.skill + 1); e.morale = clamp(e.morale + 8, 0, 100); morale(G, -3, (x) => x.id !== d.ea && x.id !== d.eb); finish(G, 'oldteam', [8, `🎸 ${first(d.a)} ran this week's planning. It took half as long.`]); return `(${first(d.a)} skill +1, morale +8; everyone else −3: “the old guard” is now a phrase)`; } },
    { l: 'Keep them in the trenches with everyone else.', if: (G, d) => oldK(G, d) === 'stay', r: (G, d) => { const e = emp(G, d.ea); e.skill = Math.min(10, e.skill + 1); morale(G, 3); finish(G, 'oldteam'); return `(${first(d.a)} skill +1, team morale +3)`; } },
    { l: 'Promote from within.', if: (G, d) => oldK(G, d) === 'left', r: (G, d) => { oldLeave(G, d); morale(G, 4); finish(G, 'oldteam'); return `The people who were here first get the seats. (team morale −5, then +4)`; } },
    { l: (G, d) => `Call ${first(d.succ)} and ask for a truce.`, if: (G, d) => oldK(G, d) === 'left', r: (G, d) => { oldLeave(G, d); rep(G, 1); finish(G, 'oldteam', [6, `🤝 ${d.succ} keeps the truce. Nobody else from ${co(G)} gets a call from ${d.prev}.`]); return `A stiff phone call. It holds. (team morale −5, reputation +1)`; } },
    { l: 'Hire them now, on your terms.', if: (G, d) => oldK(G, d) === 'bless', r: (G, d) => { const c = genCand(G, 'eng', 2); c.name = d.a; c.traits = ['loyal']; c.seen = ['loyal']; addEmployee(G, c, marketSalary(G, 'eng', c.skill), 0.5); const rv = d.rv && rivalBy(G, d.rv); if (rv) rv.str = Math.max(5, rv.str - 6); finish(G, 'oldteam'); return `${first(d.a)} joins at market salary and 0.5%. (+1 engineer${rv ? `, ${d.rv} −6 strength` : ''})`; } },
    { l: 'No. That door closed.', if: (G, d) => oldK(G, d) === 'bless', r: (G, d) => { const rv = d.rv && rivalBy(G, d.rv); if (rv) rv.str = Math.min(97, rv.str + 4); finish(G, 'oldteam'); return `(${rv ? `${d.rv} +4 strength` : 'no change'})`; } },
    { l: 'Hit back with a switch offer for their customers.', if: (G, d) => oldK(G, d) === 'brief', r: (G, d) => { const lost = losePct(G, 0.02); const c = spend(G, amt(G, 0.15, 2000)); const n = addCust(G, G.b.cust * 0.04); recalcMrr(G); const rv = d.rv && rivalBy(G, d.rv); if (rv) rv.str = Math.max(5, rv.str + 2); finish(G, 'oldteam'); return `${money(c)} on switch offers. (−${fmtCust(G, lost)} then +${fmtCust(G, n)} ${unit(G)}${rv ? `, ${d.rv} +2 strength` : ''})`; } },
    { l: 'Let it be.', if: (G, d) => oldK(G, d) === 'brief', r: (G, d) => { const lost = losePct(G, 0.02); recalcMrr(G); const rv = d.rv && rivalBy(G, d.rv); if (rv) rv.str = Math.min(97, rv.str + 6); finish(G, 'oldteam'); return `(−${fmtCust(G, lost)} ${unit(G)}${rv ? `, ${d.rv} +6 strength` : ''})`; } },
  ],
});
function oldLeave(G, d) {
  for (const id of [d.ea, d.h === 'both' ? d.eb : -1]) {
    const e = emp(G, id);
    if (e) removeEmployee(G, e);
  }
  morale(G, -5);
}

// ───────────────────────── 10. The Sequel (second company onward) ─────────────────────────
ARCS.sequel = {
  ok: (G) => (G.nth || 1) >= 2 && G.b.mrr >= 1000,
  mk: (G) => ({ prev: prevCo(G), lean: pick(G, ['legend', 'bury', 'honest']), s2: pick(G, ['diff', 'admit', 'dodge']) }),
  first: 'seq1',
};
// what the old company had at this point in its life (or its peak, if that is all we know)
function seqThen(G, d) {
  if (G.ghost && G.ghost.co === d.prev && G.ghost.mrr.length) return { v: G.ghost.mrr[Math.min(G.week, G.ghost.mrr.length) - 1] || 0, peak: false };
  return { v: (G.prev && G.prev.peakMrr) || 0, peak: true };
}
card('seq1', 'sequel', 1, 3, {
  title: 'The Sequel',
  text: (G, d) => `${MEDIA.letter} runs its list of “second-time founders to watch.” You're on it, under the line “the ${d.prev} founder is back.” Three investors you've never met email the same morning.`,
  choices: [
    { l: (G, d) => `Lean in: “We did ${d.prev}. This one is bigger.”`, r: (G, d) => { d.lean = 'legend'; rep(G, 3); brand(G, 10); const w = warmInv(G, 2); step(G, d, 4, 'seq2', `investors compare you with ${d.prev}`); return `(reputation +3, brand +10, ${w} investor${w === 1 ? '' : 's'} warm; the bar is now ${d.prev})`; } },
    { l: 'Bury it: this company stands on its own.', r: (G, d) => { d.lean = 'bury'; morale(G, 2); step(G, d, 4, 'seq2', `investors compare you with ${d.prev}`); return `You turn down two podcasts. The team likes that it's about them. (morale +2)`; } },
    { l: (G) => (G.prev && G.prev.outcome === 'handed' ? 'Tell the true story of what you got wrong building it.' : 'Tell the true story of what went wrong last time.'), r: (G, d) => { d.lean = 'honest'; rep(G, 2); brand(G, 4); step(G, d, 4, 'seq2', `investors compare you with ${d.prev}`); return `A long post with three mistakes in it, all yours. (reputation +2, brand +4)`; } },
  ],
});
card('seq2', 'sequel', 2, 3, {
  title: 'The Comparison',
  text: (G, d) => {
    const t = seqThen(G, d);
    return t.peak
      ? `A partner meeting. “${d.prev} peaked at ${money(t.v)} a month. You're at ${money(G.b.mrr)}. How does this one get further?”`
      : `A partner meeting. “At week ${G.week}, ${d.prev} was doing ${money(t.v)} a month. You're at ${money(G.b.mrr)}. Help me understand.”`;
  },
  choices: [
    { l: 'Show them why this one is different.', r: (G, d) => { d.s2 = 'diff'; xp(G, 'raise', 1); step(G, d, 5, 'seq3', `what the market decides about you`); return `You talk about the customers, not the old company. (a verdict in about 5 weeks)`; } },
    { l: (G, d) => (G.b.mrr >= seqThen(G, d).v ? 'Point at the curve and say nothing.' : 'Admit you are behind, and say why.'), r: (G, d) => { d.s2 = 'admit'; step(G, d, 5, 'seq3', `what the market decides about you`); return `${G.b.mrr >= seqThen(G, d).v ? 'The silence does the work.' : 'They write down “self-aware” in their notes.'} (a verdict in about 5 weeks)`; } },
    { l: 'Change the subject to the market.', r: (G, d) => { d.s2 = 'dodge'; step(G, d, 5, 'seq3', `what the market decides about you`); return `They let you. They notice. (a verdict in about 5 weeks)`; } },
  ],
});
function seqK(G, d) {
  const ahead = G.b.mrr >= seqThen(G, d).v * (seqThen(G, d).peak ? 0.3 : 1) || growthMo(G) >= 12;
  if (d.lean === 'honest') return 'trust';
  if (d.lean === 'bury') return ahead || d.s2 !== 'dodge' ? 'quiet' : 'shadow';
  return ahead && d.s2 !== 'dodge' ? 'hero' : 'shadow';
}
card('seq3', 'sequel', 3, 3, {
  title: 'The Verdict',
  text: (G, d) => ({
    hero: `The press has a story it likes: “The ${d.prev} founder does it again, faster.” Investors start calling you instead of the other way round.`,
    shadow: `${MEDIA.letter}'s follow-up: “The Sequel Nobody Needed?” The chart comparing ${co(G)} with ${d.prev} is not kind.`,
    quiet: `Nobody writes about you, which suits you. The team talks about ${co(G)}, not about ${d.prev}.`,
    trust: `The honest version travels further than a legend would have. Two founders ask you to mentor them; one of their investors asks to meet.`,
  })[seqK(G, d)],
  choices: [
    { l: 'Open investor conversations while it is hot.', if: (G, d) => seqK(G, d) === 'hero', r: (G, d) => { G.m.hype += 0.15; const w = warmInv(G, 4); brand(G, 10); energy(G, -5); finish(G, 'sequel', [10, `🎬 Someone calls you “a serial founder” in print. It's meant as a compliment, and you take it as one.`]); return `(valuations of ${co(G)} +15% hype from now on, ${w} investors warm, brand +10, energy −5)`; } },
    { l: 'Ignore the noise and build.', if: (G, d) => seqK(G, d) === 'hero', r: (G, d) => { G.m.hype += 0.1; fitChange(G, 1); brand(G, 6); finish(G, 'sequel'); return `(hype +10% from now on, PMF +1, brand +6)`; } },
    { l: 'Answer with numbers, in six months.', if: (G, d) => seqK(G, d) === 'shadow', r: (G, d) => { G.m.hype -= 0.1; rep(G, -2); morale(G, 3); finish(G, 'sequel', [26, `🎬 Six months on, ${co(G)} is at ${money(G.b.mrr)} MRR. You don't post the chart. You don't have to.`]); return `You pin the article above your desk. (hype −10% from now on, reputation −2, team morale +3: they're angry on your behalf)`; } },
    { l: 'Hire someone to own press, so it is not you.', if: (G, d) => seqK(G, d) === 'shadow', r: (G, d) => { G.m.hype -= 0.05; const c = spend(G, amt(G, 0.3, 6000)); brand(G, 6); finish(G, 'sequel'); return `A comms agency on retainer: ${money(c)}. They are good at this. (hype −5% from now on, brand +6)`; } },
    { l: 'Keep it that way.', if: (G, d) => seqK(G, d) === 'quiet', r: (G, d) => { morale(G, 5); fitChange(G, 1); finish(G, 'sequel'); return `(team morale +5, PMF +1)`; } },
    { l: 'Take one interview, about the team.', if: (G, d) => seqK(G, d) === 'quiet', r: (G, d) => { morale(G, 3); brand(G, 8); finish(G, 'sequel'); return `(team morale +3, brand +8)`; } },
    { l: 'Say yes to the mentoring.', if: (G, d) => seqK(G, d) === 'trust', r: (G, d) => { rep(G, 4); G.m.hype += 0.05; warmInv(G, 1); energy(G, -4); finish(G, 'sequel', [10, `🎬 One of the founders you mentor sends a customer your way. Then another.`]); return `(reputation +4, hype +5% from now on, an investor warms up, energy −4)`; } },
    { l: 'Thank them and stay focused.', if: (G, d) => seqK(G, d) === 'trust', r: (G, d) => { rep(G, 2); G.m.hype += 0.05; finish(G, 'sequel'); return `(reputation +2, hype +5% from now on)`; } },
  ],
});

// ───────────────────────── staff proposals ─────────────────────────
// Each is brought by a named person in their own area. Saying no always costs that person something.
const PROPS = {
  prop_rewrite: { roles: ['eng', 'cto'], ok: (G) => G.p.debt > 15 },
  prop_pricing: { roles: ['sales', 'vpsales', 'ops', 'cfo', 'marketing'], ok: (G) => G.b.mrr > 1000 },
  prop_podcast: { roles: ['marketing', 'cmo', 'sales'], ok: () => true },
  prop_kb: { roles: ['support', 'ops'], ok: (G) => G.b.cust >= 20 },
  prop_rebrand: { roles: ['design', 'marketing', 'cmo'], ok: () => true },
  prop_hackweek: { roles: ['eng', 'cto', 'design'], ok: (G) => G.team.length >= 3 },
  prop_fourday: { roles: null, ok: (G) => G.team.length >= 4 },
  prop_opensource: { roles: ['eng', 'cto'], ok: () => true },
  prop_interns: { roles: ['eng', 'cto', 'design', 'ops'], ok: (G) => G.team.length >= 3 },
  prop_cab: { roles: ['support', 'sales', 'vpsales'], ok: (G) => G.b.cust >= 10 },
  prop_promo: { roles: null, ok: (G) => G.team.some((e) => G.week - e.joined >= 20 && !ROLES[e.role].exec), who: (G) => G.team.filter((e) => G.week - e.joined >= 20 && !ROLES[e.role].exec) },
  prop_offsite: { roles: ['ops', 'coo', 'support', 'marketing'], any: true, ok: (G) => G.team.length >= 3 },
};
function proposers(G, id) {
  const p = PROPS[id];
  if (p.who) return p.who(G);
  if (!p.roles) return G.team.slice();
  const c = G.team.filter((e) => p.roles.includes(e.role));
  return c.length || !p.any ? c : G.team.slice();
}
const prop = (id, def) => {
  EVENTS[id] = {
    id, w: 0, cd: 999, staff: true,
    when: (G) => G.team.length >= 1 && G.p.launched && PROPS[id].ok(G) && proposers(G, id).length > 0,
    setup: (G) => {
      const e = id === 'prop_promo' ? proposers(G, id).sort((a, b) => a.joined - b.joined)[0] : pick(G, proposers(G, id));
      return e ? { e: e.id, name: e.name, role: e.role, x: def.x ? def.x(G) : null } : { e: -1, name: 'Someone', role: 'eng', x: def.x ? def.x(G) : null };
    },
    title: def.title,
    text: (G, d) => (emp(G, d.e) ? def.text(G, d, emp(G, d.e)) : `${d.name} has left ${co(G)}; the idea left with them.`),
    choices: def.choices.map((c) => ({ l: c.l, r: (G, d) => { const e = emp(G, d.e); if (!e) return `Nothing to decide.`; return c.r(G, d, e); } })),
  };
};
const mood = (e, x) => (e.morale = clamp(e.morale + x, 0, 100));
const no = (G, d, e, x, extra = '') => (mood(e, -x), `${first(d.name)} nods and goes back to their desk.${extra} (${first(d.name)} morale −${x})`);

prop('prop_rewrite', {
  title: 'The Rewrite',
  x: (G) => pick(G, ['billing', 'search', 'sync', 'import', 'permissions']),
  text: (G, d) => `${d.name} wants to rewrite the ${d.x} code. “Three weeks. Half the bugs we ship come from there.” Tech debt is at ${Math.round(G.p.debt)}%.`,
  choices: [
    { l: 'Yes. Three weeks.', r: (G, d, e) => { slow(G, 0.6, 3); mood(e, 8); fx(G, 3, 'rewrite', { e: e.id, name: d.name }, `${first(d.name)}'s ${d.x} rewrite lands`); return `(build speed −40% for 3 weeks, ${first(d.name)} morale +8; results in 3 weeks)`; } },
    { l: 'One week, only the worst parts.', r: (G, d, e) => { slow(G, 0.85, 1); debt(G, -5); mood(e, 2); return `(build speed −15% for 1 week, tech debt −5, ${first(d.name)} morale +2)`; } },
    { l: 'Not now.', r: (G, d, e) => { morale(G, -2, (x) => x !== e && ROLES[x.role].dept === 'eng'); return no(G, d, e, 10, ' The other engineers noticed. (engineers −2)'); } },
  ],
});
prop('prop_pricing', {
  title: 'The Price Test',
  text: (G, d) => `${d.name} wants to show new signups a price 20% higher for four weeks. “Half of them won't notice. The other half weren't going to pay us anyway.” Today: ${money(G.b.price)} per ${S(G).unit.replace(/s$/, '')}.`,
  choices: [
    { l: 'Run it at +20%.', r: (G, d, e) => { mood(e, 6); fx(G, 4, 'pricetest', { k: 1.2, e: e.id, name: d.name }, 'the price test results'); return `(results in 4 weeks; if it holds, the price goes up for everyone)`; } },
    { l: 'Run it, but at +10%.', r: (G, d, e) => { mood(e, 3); fx(G, 4, 'pricetest', { k: 1.1, e: e.id, name: d.name }, 'the price test results'); return `(results in 4 weeks; smaller risk, smaller prize)`; } },
    { l: 'No. Price is not something to play with.', r: (G, d, e) => no(G, d, e, 8) },
  ],
});
prop('prop_podcast', {
  title: 'The Podcast',
  text: (G, d) => `${d.name} wants to start a podcast: interviews with ${co(G)}'s customers. “Two hours a week, mine. I need a microphone, and you as the first guest.”`,
  choices: [
    { l: 'Do it. You will be the first guest.', r: (G, d, e) => { const c = spend(G, 800); energy(G, -3); mood(e, 10); fx(G, 8, 'podcast', { e: e.id, name: d.name }, `${first(d.name)}'s podcast reaches episode eight`); return `${money(c)} for two good microphones. (energy −3, ${first(d.name)} morale +10; it pays off in about 8 weeks, if it pays off)`; } },
    { l: 'Write a customer blog instead. Cheaper.', r: (G, d, e) => { brand(G, 4); mood(e, -2); return `(brand +4, ${first(d.name)} morale −2)`; } },
    { l: 'No. Focus.', r: (G, d, e) => no(G, d, e, 8) },
  ],
});
prop('prop_kb', {
  title: 'The Help Center',
  text: (G, d) => `${d.name} answers the same twenty questions every day. The proposal: two weeks to write a self-serve help center, so ${fmtCust(G, G.b.cust)} ${unit(G)} can help themselves.`,
  choices: [
    { l: 'Yes, two weeks starting now.', r: (G, d, e) => { mood(e, 6); fx(G, 2, 'kb', { e: e.id, name: d.name }, 'the help center goes live'); return `Support response times will suffer for a fortnight. (${first(d.name)} morale +6; live in 2 weeks)`; } },
    { l: 'Yes, but after the busy month.', r: (G, d, e) => { mood(e, 2); fx(G, 6, 'kb', { e: e.id, name: d.name }, 'the help center goes live'); return `(${first(d.name)} morale +2; live in about 6 weeks)`; } },
    { l: 'No. Customers like talking to a person.', r: (G, d, e) => no(G, d, e, 10, ' Tomorrow they answer the same twenty questions.') },
  ],
});
prop('prop_rebrand', {
  title: 'The Rebrand',
  text: (G, d) => `${d.name} has mocked up a new logo, new colours, a new website. “We look like a weekend project. Customers judge.” It's genuinely good. It's also a lot.`,
  choices: [
    { l: (G) => `Ship all of it (about ${money(amt(G, 0.25, 4000))}).`, r: (G, d, e) => { const c = spend(G, amt(G, 0.25, 4000)); mood(e, 10); if (chance(G, 0.7)) { brand(G, 20); G.m.conv = Math.min(1.6, G.m.conv * 1.05); return `${money(c)}. The new site converts better within a week. (brand +20, conversion +5%, ${first(d.name)} morale +10)`; } brand(G, -4); return `${money(c)}. A loud minority hates the new logo, loudly. It'll pass. (brand −4, ${first(d.name)} morale +10)`; } },
    { l: 'Just the website for now.', r: (G, d, e) => { const c = spend(G, amt(G, 0.08, 1500)); G.m.conv = Math.min(1.6, G.m.conv * 1.03); mood(e, 3); return `${money(c)}. (conversion +3%, ${first(d.name)} morale +3)`; } },
    { l: 'No. Nobody buys software for the logo.', r: (G, d, e) => no(G, d, e, 10) },
  ],
});
prop('prop_hackweek', {
  title: 'Hack Week',
  text: (G, d) => `${d.name}: “One week, no roadmap. Everybody builds whatever they think ${co(G)} is missing. Demos on Friday, with pizza.”`,
  choices: [
    { l: 'A full week.', r: (G, d, e) => { slow(G, 0.2, 1); morale(G, 8); let x = ''; if (chance(G, 0.5)) (fitChange(G, 2), (x = `, and one demo is so good it ships next month: PMF +2`)); mood(e, 4); return `Friday's demos run two hours over. (build speed −80% this week, team morale +8${x})`; } },
    { l: 'A hack day instead.', r: (G, d, e) => { slow(G, 0.85, 1); morale(G, 3); return `(build speed −15% this week, team morale +3)`; } },
    { l: 'Not this quarter.', r: (G, d, e) => (morale(G, -2, (x) => x !== e), no(G, d, e, 8, ' (team −2)')) },
  ],
});
prop('prop_fourday', {
  title: 'The Four-Day Week',
  text: (G, d) => `${d.name} brings a note signed by ${Math.max(2, Math.round(G.team.length * 0.7))} of ${G.team.length} people: a four-day week, same pay, as an eight-week trial. “We'll get the same done. Probably.”`,
  choices: [
    { l: 'Run the trial for eight weeks.', r: (G, d, e) => { morale(G, 12); slow(G, 0.88, 8); fx(G, 8, 'fourday', { e: e.id, name: d.name }, 'the four-day-week trial ends'); return `(team morale +12, build speed −12% for 8 weeks; then you decide whether it stays)`; } },
    { l: 'Meeting-free Fridays instead.', r: (G, d, e) => { morale(G, 4); mood(e, -2); return `(team morale +4, ${first(d.name)} morale −2: not what they asked for)`; } },
    { l: 'No.', r: (G, d, e) => { morale(G, -6); return no(G, d, e, 6, ' Everyone who signed read your answer. (team −6)'); } },
  ],
});
prop('prop_opensource', {
  title: 'Open Source It',
  x: (G) => pick(G, ['the sync engine', 'the import tool', 'the UI component library', 'the rules engine']),
  text: (G, d) => `${d.name} wants to open-source ${d.x}. “Developers will find us through it, and we'll get fixes for free.” A competitor could use it too.`,
  choices: [
    { l: 'Open it up, fully.', r: (G, d, e) => { brand(G, 12); G.m.leads = Math.min(3, G.m.leads * 1.04); mood(e, 10); const r = liveRival(G); if (r) r.str = Math.min(97, r.str + 3); return `Two hundred stars by the weekend. (brand +12, lead flow +4% from now on, ${first(d.name)} morale +10${r ? `, ${r.name} +3 strength: they use it too` : ''})`; } },
    { l: 'Open it under a license competitors cannot use.', r: (G, d, e) => { brand(G, 6); mood(e, 4); return `Some developers grumble about the license. Most don't care. (brand +6, ${first(d.name)} morale +4)`; } },
    { l: 'No. That is our advantage.', r: (G, d, e) => no(G, d, e, 8) },
  ],
});
prop('prop_interns', {
  title: 'The Intern Program',
  text: (G, d) => `${d.name} wants to run a summer intern program: three students, ten weeks, real projects. “I'll mentor them. One of them might be great.”`,
  choices: [
    { l: (G) => `Three interns (about ${money(amt(G, 0.15, 6000))} for the summer).`, r: (G, d, e) => { const c = spend(G, amt(G, 0.15, 6000)); slow(G, 0.92, 10); mood(e, 10); fx(G, 10, 'interns', {}, 'the interns finish'); return `${money(c)}. (build speed −8% for 10 weeks while ${first(d.name)} mentors, morale +10; you may find a hire at the end)`; } },
    { l: 'One intern.', r: (G, d, e) => { spend(G, amt(G, 0.05, 2000)); mood(e, 4); if (chance(G, 0.4)) fx(G, 10, 'interns', {}, 'the intern finishes'); return `(${first(d.name)} morale +4; maybe a hire in 10 weeks)`; } },
    { l: 'Not this year.', r: (G, d, e) => no(G, d, e, 6) },
  ],
});
prop('prop_cab', {
  title: 'The Advisory Board',
  text: (G, d) => `${d.name} wants a customer advisory board: eight of your best ${unit(G)}, a dinner every quarter, early access, and permission to be blunt.`,
  choices: [
    { l: 'Yes. You host the first dinner.', r: (G, d, e) => { const c = spend(G, amt(G, 0.05, 1200)); fitChange(G, 1.5); G.p.insight += 3; G.m.churn = Math.max(0.55, G.m.churn * 0.96); energy(G, -3); mood(e, 8); return `${money(c)} for dinner. Three hours of things nobody tells you in a survey. (PMF +1.5, churn −4%, energy −3, ${first(d.name)} morale +8)`; } },
    { l: 'A quarterly survey instead.', r: (G, d, e) => { G.p.insight += 1.5; mood(e, -2); return `(+1.5 product insight, ${first(d.name)} morale −2)`; } },
    { l: 'No. We already know what they want.', r: (G, d, e) => no(G, d, e, 8) },
  ],
});
prop('prop_promo', {
  title: 'The Title',
  text: (G, d, e) => `${d.name} has been here since week ${e.joined}. They ask for a title, “Head of ${ROLES[e.role].dept === 'eng' ? 'Engineering' : { sales: 'Sales', marketing: 'Marketing', support: 'Customer Success', ops: 'Operations' }[ROLES[e.role].dept] || 'Operations'}”, and a 15% raise. “I want it to show.”`,
  choices: [
    { l: 'Yes to both.', r: (G, d, e) => { e.salary = Math.round(e.salary * 1.15); mood(e, 15); if (G.team.length > 4) morale(G, -2, (x) => x !== e); return `(${first(d.name)} salary +15%, morale +15${G.team.length > 4 ? '; a few others wonder about their own titles: −2' : ''})`; } },
    { l: 'The title now, the raise at the next round.', r: (G, d, e) => { mood(e, 6); fx(G, 13, 'promo', { e: e.id }, `${first(d.name)}'s promised raise`); return `(${first(d.name)} morale +6; the raise is on your calendar in 13 weeks)`; } },
    { l: 'Not yet.', r: (G, d, e) => { mood(e, -15); fx(G, 4, 'quit', { e: e.id, why: `“I asked once. I'm not going to ask twice.”` }); return `${first(d.name)} says “okay” and starts taking calls in the stairwell. (${first(d.name)} morale −15; if it doesn't recover, they leave in about a month)`; } },
  ],
});
prop('prop_offsite', {
  title: 'The Offsite',
  text: (G, d) => `${d.name} has planned an offsite: two days, a cabin, all ${G.team.length + 1 + (G.cof ? 1 : 0)} of you, about ${money(offsiteCost(G))}. “We've never all been in one room without a deadline.”`,
  choices: [
    { l: 'Book it.', r: (G, d, e) => { const c = spend(G, offsiteCost(G)); morale(G, 10); energy(G, 8); mood(e, 5); return `${money(c)}. Someone cries during the retro, in a good way. (team morale +10, energy +8)`; } },
    { l: 'A team dinner instead.', r: (G, d, e) => { spend(G, 80 * (G.team.length + 1)); morale(G, 3); return `(team morale +3)`; } },
    { l: 'Not while we are this busy.', r: (G, d, e) => (morale(G, -2, (x) => x !== e), no(G, d, e, 8, ' (team −2)')) },
  ],
});
// two days away costs per head, not per dollar of revenue
function offsiteCost(G) {
  return Math.round((clamp(700 * (1 + G.co.stage * 0.5), 700, 2600) * (G.team.length + 1 + (G.cof ? 1 : 0))) / 100) * 100;
}
export const STAFF_CARDS = Object.keys(PROPS);

// ───────────────────────── weekly ─────────────────────────
const arcCard = (id) => !!(EVENTS[id] && EVENTS[id].arc);
export function arcsWeekly(G) {
  if (G.over) return;
  runFx(G);
  if (!G.p.launched) return;
  G.arcsDone = G.arcsDone || [];
  if (!G.arcOrder) G.arcOrder = shuffle(G, Object.keys(ARCS));
  if (G.arcNext == null) G.arcNext = G.week + ri(G, 3, 6);
  let busy = G.evq.some((q) => arcCard(q.id));
  if (busy) agendaDrop(G, 'arc');
  if (G.arc) {
    // a thread with nothing queued and nothing scheduled has lost its next card: close it
    const live = busy || G.pend.some((p) => p.k === 'ev' && p.d && EVENTS[p.d.id] && EVENTS[p.d.id].arc === G.arc.id);
    if (!live) finish(G, G.arc.id);
  } else if (G.week >= G.arcNext && !(G.crx && G.crx.on)) {
    const id = G.arcOrder.find((k) => ARCS[k] && !G.arcsDone.includes(k) && ARCS[k].ok(G));
    if (id) {
      const d = ARCS[id].mk(G);
      G.arc = { id, step: 1, data: { ...d }, started: G.week };
      fireEvent(G, ARCS[id].first, d);
      busy = true;
    } else G.arcNext = G.week + (G.arcOrder.every((k) => G.arcsDone.includes(k)) ? 9999 : 4);
  }
  staffWeekly(G, busy);
}
function staffWeekly(G, busy) {
  if (G.team.length < 1) return;
  G.propsDone = G.propsDone || [];
  if (G.propNext == null) {
    G.propNext = G.week + ri(G, 6, 9);
    return;
  }
  if (G.week < G.propNext) return;
  if (busy || (G.crx && G.crx.on)) {
    G.propNext = G.week + 1;
    return;
  }
  const pool = STAFF_CARDS.filter((id) => !G.propsDone.includes(id) && EVENTS[id].when(G));
  if (!pool.length) {
    G.propNext = G.week + 6;
    return;
  }
  const id = pick(G, pool);
  G.propsDone.push(id);
  fireEvent(G, id);
  G.propNext = G.week + ri(G, 6, 9) + (G.week > 45 ? 4 : 0);
}
