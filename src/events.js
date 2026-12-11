// The dilemma deck. Each event: when(G) gate, weight, cooldown, text, choices.
// Choice handlers mutate G and return the outcome text.
import { ROLES, BIGCOS, SMB_NAMES, ENT_NAMES, MEDIA } from './data.js';
import { rnd, ri, rf, pick, chance, clamp, money, weighted } from './util.js';
import {
  S, say, story, news, later, queueEvent, energy, xp, rep, morale, avgMorale, addCash, addLeads, addCust, losePct, loseCust, recalcMrr,
  fitChange, qual, debt, brand, valuation, runwayWeeks, growthMo, costs, netBurnW, waterfall, dilute, effFit, dept, hasExec, climLabel, tam, defaultAlive, acqPrice,
} from './core.js';
import { removeEmployee, marketSalary, personName, genCand, addEmployee } from './team.js';
import { endRun } from './endgame.js';

export const EVENTS = {};
const ev = (id, def) => (EVENTS[id] = { id, w: 1, cd: 40, ...def });

const emp = (G, id) => G.team.find((e) => e.id === id);
const first = (n) => n.split(' ')[0];
const bestEng = (G) => G.team.filter((e) => e.role === 'eng').sort((a, b) => b.skill - a.skill)[0];
const custName = (G) => pick(G, G.co.sector === 'enterprise' || (G.mk && G.mk.wtp > 1.6) ? ENT_NAMES : SMB_NAMES);
const bigco = (G) => pick(G, BIGCOS);
const liveRival = (G) => G.rivals.filter((r) => r.alive).sort((a, b) => b.str - a.str)[0];
const focusPenalty = (G, n) => (G.flags.focusPenalty = (G.flags.focusPenalty || 0) + n);

// ───────────────────────── setup ─────────────────────────
ev('split', {
  w: 0,
  title: 'The Split',
  text: (G) => `${G.cof.name} slides a napkin across the table. “Before we write a line of code — how are we splitting this?”\nYou had the idea. ${first(G.cof.name)} is ${G.cof.role === 'tech' ? 'going to build most of it' : 'going to sell it'}. Whatever you decide tonight, you will live with for a decade.`,
  choices: [
    { l: '50/50. Equal partners, no resentment.', r: (G) => { G.cap.founder = 50; G.cap.cof = 50; G.cof.equity = 50; G.cof.conviction = 85; G.flags.split5050 = true; return `You shake on it. ${first(G.cof.name)} grins. (Equal partners are the most committed — and the most likely to deadlock.)`; } },
    { l: '60/40. You had the idea and you are CEO.', r: (G) => { G.cap.founder = 60; G.cap.cof = 40; G.cof.equity = 40; G.cof.conviction = 74; return `A pause. Then a nod. “Fair. You did drag me into this.”`; } },
    { l: '75/25. This is your company.', r: (G) => { G.cap.founder = 75; G.cap.cof = 25; G.cof.equity = 25; G.cof.conviction = 55; G.cof.skill = Math.max(3, G.cof.skill - 1); return `${first(G.cof.name)} signs, jaw tight. “Fine.” You have more equity — and a cofounder who will remember this.`; } },
  ],
});

// ───────────────────────── early days ─────────────────────────
ev('joboffer', {
  w: 2, once: true,
  when: (G) => G.week >= 6 && G.week < 60 && G.co.stage <= 1,
  setup: (G) => ({ co: bigco(G), comp: ri(G, 34, 52) * 10000 }),
  title: 'The Safe Path',
  text: (G, d) => `A recruiter from ${d.co} has been persistent. Today the offer lands: ${money(d.comp)} a year, staff level, great team.\nYour savings: ${money(G.f.savings)}. Your MRR: ${money(G.b.mrr)}. Your mother has already heard about it somehow.`,
  choices: [
    { l: 'Decline. Burn the boats.', r: (G) => { energy(G, 8); return `You write “thank you, but no” and hit send before you can think. Terrifying. Clarifying. (+energy)`; } },
    { l: 'Ask for a 3-month consulting contract instead.', r: (G, d) => { G.f.savings += 30000; G.flags.sideGig = G.week + 12; return `${d.co} agrees to a part-time contract: +$30k to your savings — but you lose 1 focus/week for 12 weeks.`; } },
    { l: 'Take the job. Shut it down.', r: (G, d) => { endRun(G, 'quit', { text: `You took the ${d.co} job. The stock vests nicely. Some nights you still open the old repo.` }); return 'You sign the offer.'; } },
  ],
});
ev('friendjoin', {
  w: 2, once: true,
  when: (G) => G.week >= 3 && G.co.stage === 0 && G.team.length === 0,
  setup: (G) => ({ name: personName(G), skill: ri(G, 4, 7) }),
  title: 'An Old Friend',
  text: (G, d) => `${d.name}, your old teammate, calls. “I'm bored out of my mind at work. I'd join you — no salary for now, just equity. Say 4%?”\nYou remember them as ${d.skill >= 6 ? 'genuinely sharp' : 'decent, a bit unreliable'}.`,
  choices: [
    { l: 'Welcome aboard — 4% equity, no salary.', r: (G, d) => { const c = genCand(G, 'eng'); c.name = d.name; c.skill = d.skill; c.traits = chance(G, 0.35) ? ['flight'] : ['missionary']; c.seen = []; addEmployee(G, c, 0, 4); return `${d.name} starts Monday, working nights and weekends at first. An engineer for free — until they need rent money.`; } },
    { l: 'Offer 2% and see.', r: (G, d) => { if (chance(G, 0.5)) { const c = genCand(G, 'eng'); c.name = d.name; c.skill = d.skill; c.traits = ['missionary']; c.seen = []; addEmployee(G, c, 0, 2); return `“...okay. I believe in this.” ${d.name} joins for 2%.`; } return `“I love you, but no.” ${d.name} stays at the day job.`; } },
    { l: 'Friends and business don\'t mix.', r: () => `You keep the friendship. Probably wise.` },
  ],
});
ev('consulting', {
  w: 2, cd: 60,
  when: (G) => !G.p.launched && G.week >= 4 && G.p.interviews >= 2,
  setup: (G) => ({ c: custName(G), amt: ri(G, 15, 35) * 1000 }),
  title: 'Easy Money',
  text: (G, d) => `${d.c} loved your pitch — sort of. “Your product isn't what we need, but you clearly know your stuff. We'd pay ${money(d.amt)} for you to build us a custom tool. Three weeks of work.”`,
  choices: [
    { l: 'Take it. Cash is oxygen.', r: (G, d) => { addCash(G, d.amt); G.flags.distracted = G.week + 3; return `+${money(d.amt)}. For three weeks, half your building goes to their project instead of yours.`; } },
    { l: 'Counter: be our first design partner instead.', r: (G, d) => { if (chance(G, 0.3 + G.f.skills.sales * 0.07)) { G.b.lois += 2; fitChange(G, 2); xp(G, 'sales', 2); return `They bite. A signed letter of intent and a standing weekly feedback call. (+2 LOIs, sharper product direction)`; } return `“We really just need the tool.” They hire an agency.`; } },
    { l: 'Decline. Consulting is how startups die slowly.', r: (G) => { energy(G, 3); return `Focus preserved.`; } },
  ],
});
ev('clone', {
  w: 2, cd: 50,
  when: (G) => G.week >= 5 && G.rivals.some((r) => r.alive),
  setup: (G) => ({ r: (liveRival(G) || { name: 'a well-funded newcomer' }).name }),
  title: 'They Shipped It First',
  text: (G, d) => `Your phone buzzes at breakfast: three friends sent the same link. ${d.r} just announced ${G.p.launched ? 'a feature set that looks exactly like your roadmap' : 'a product that looks exactly like yours'}. ${MEDIA.pub} is calling them “the future of the category.”`,
  choices: [
    { l: 'Ignore the noise. Call five customers.', r: (G) => { G.p.insight += 2; fitChange(G, 1.5); focusPenalty(G, 1); return `Customers barely noticed the announcement. You learn two things they got wrong. The calls eat a day you had other plans for. (+insight, −1 focus next week)`; } },
    { l: 'Crunch. Ship faster than them.', r: (G) => { G.p.built += 18; debt(G, 8); energy(G, -14); return `A brutal week of 16-hour days. Big progress, sloppy code, and your eye is twitching.`; } },
    { l: 'Study them obsessively.', r: (G) => { energy(G, -6); G.flags.knowRival = true; return `You lose two days to their docs and pricing page. You know exactly where they're strong now. You also feel sick.`; } },
  ],
});
ev('family', {
  w: 2, cd: 45,
  when: (G) => G.week >= 8 && G.co.stage <= 1 && G.f.savings < 60000,
  title: 'Sunday Dinner',
  text: (G) => `“So,” says your ${pick(G, ['mother', 'father', 'partner\'s father', 'aunt'])}, passing the potatoes, “how long are you going to do this... computer thing? ${pick(G, ['Your cousin just made director.', 'There\'s no shame in a real job.', 'We just worry.'])}”`,
  choices: [
    { l: 'Explain the vision, patiently, again.', r: (G) => { energy(G, -3); return `They nod. They do not understand. They love you anyway.`; } },
    { l: 'Take the whole weekend off with them.', r: (G) => { energy(G, 14); focusPenalty(G, 1); return `Board games, long walks, no laptop. You come back lighter. (+energy, −1 focus next week)`; } },
    { l: '“I don\'t have time for this.”', r: (G) => { energy(G, -8); return `The drive home is very quiet.`; } },
  ],
});
ev('advisor', {
  w: 2, once: true,
  when: (G) => G.week >= 6 && G.co.stage <= 2,
  setup: (G) => ({ name: personName(G), co: bigco(G) }),
  title: 'The Advisor',
  text: (G, d) => `${d.name}, former VP at ${d.co}, has taken a shine to you. “I'd be happy to advise — say, half a percent, vesting over two years? I can open some doors.”`,
  choices: [
    { l: 'Deal. 0.5% for an experienced operator.', r: (G, d) => { dilute(G, 0.005); G.cap.emp += 0.5; G.flags.advisor = d.name; rep(G, 4); for (const i of G.inv.filter((x) => !x.warm).slice(0, 3)) i.warm = true; return `${d.name} joins as an advisor. Three investor intros land in your inbox by Friday, and you have someone to call at 11pm.`; } },
    { l: 'Counter at 0.25%.', r: (G, d) => { if (chance(G, 0.55)) { dilute(G, 0.0025); G.cap.emp += 0.25; G.flags.advisor = d.name; rep(G, 3); for (const i of G.inv.filter((x) => !x.warm).slice(0, 2)) i.warm = true; return `“Ha. You'll do fine.” ${d.name} takes 0.25%.`; } return `“I don't negotiate on advice.” They wish you luck.`; } },
    { l: 'Politely decline. Equity is precious.', r: () => `You keep your cap table clean.` },
  ],
});

// ───────────────────────── product & customers ─────────────────────────
ev('outage', {
  w: 3, cd: 18,
  // the one-card version belongs to the first months; later the storyteller runs outages as a crisis (src/crisis.js)
  when: (G) => G.week < 30 && G.p.launched && G.b.cust > 5 && chance(G, G.p.debt / 90),
  title: 'Production Is Down',
  text: (G) => `3:12 AM. Your phone is a strobe light. The database fell over and every ${S(G).unit === 'users' ? 'user' : 'customer'} is staring at an error page. ${G.team.some((e) => e.role === 'eng') ? first(bestEng(G).name) + ' is already online: “It\'s the thing we said we\'d fix later.”' : 'You are the entire on-call rotation.'}\nTech debt: ${Math.round(G.p.debt)}%.`,
  choices: [
    { l: 'All hands. Fix it properly, however long it takes.', r: (G) => { G.flags.buildPenalty = 0.3; debt(G, -8); losePct(G, 0.02); energy(G, -10); return `Eleven hours later it's fixed at the root. You lost a few customers and most of this week's roadmap — but that class of bug is gone. (debt −8)`; } },
    { l: 'Duct tape it and go back to bed.', r: (G) => { if (chance(G, 0.5)) { losePct(G, 0.015); return `It holds. Probably. You make a ticket titled “fix properly” and never look at it again.`; } losePct(G, 0.07); debt(G, 5); brand(G, -15); qual(G, -4); return `It goes down again at 9 AM — peak usage. Twitter notices. That one cost you. (−7% customers)`; } },
    { l: 'Fix it, then publish an honest postmortem.', r: (G) => { losePct(G, 0.02); brand(G, 12); debt(G, -4); energy(G, -8); rep(G, 1); return `The postmortem hits the front page of ${MEDIA.forum}. “Refreshingly honest.” Some customers leave; more respect you.`; } },
  ],
});
ev('whale', {
  w: 3, cd: 30,
  when: (G) => G.p.launched && G.b.cust >= 8 && G.co.sector !== 'consumer',
  setup: (G) => ({ c: pick(G, ENT_NAMES), mult: ri(G, 12, 30) }),
  title: 'The Whale',
  text: (G, d) => `${d.c} wants to roll you out company-wide — a contract worth ${money(G.b.price * d.mult)}/month, ${Math.round((G.b.price * d.mult) / Math.max(G.b.mrr, 1) * 100)}% of your current MRR. The catch, from their VP: “We need it to work with our internal systems. Custom fields, custom workflow, our own instance. Legal will send a 40-page questionnaire.”`,
  choices: [
    { l: 'Yes. Whatever it takes.', r: (G, d) => { addCust(G, d.mult); recalcMrr(G); G.flags.buildPenalty = 0.5; G.flags.buildPenaltyWeeks = 4; debt(G, 10); fitChange(G, -2); G.flags.whale = d.c; G.st.whale = true; return `Signed! +${money(G.b.price * d.mult)} MRR. Your roadmap now belongs to ${d.c} for a month, and the codebase grows a tumor shaped like their org chart.`; } },
    { l: (G, d) => `Yes, if they pay for the custom work: a ${money(G.b.price * d.mult * 3)} implementation fee up front (about ${Math.round(clamp(0.2 + G.f.skills.sales * 0.045, 0.2, 0.65) * 100)}% they accept; otherwise they sign with someone cheaper).`, r: (G, d) => { if (chance(G, clamp(0.2 + G.f.skills.sales * 0.045, 0.2, 0.65))) { addCust(G, d.mult); addCash(G, G.b.price * d.mult * 3); recalcMrr(G); G.flags.buildPenalty = 0.5; G.flags.buildPenaltyWeeks = 4; debt(G, 10); fitChange(G, -2); xp(G, 'sales', 3); G.flags.whale = d.c; G.st.whale = true; return `They don't even blink. Signed, with a ${money(G.b.price * d.mult * 3)} implementation fee up front. The fee pays for the month your roadmap now belongs to ${d.c}; it does not give the month back.`; } return `Procurement goes quiet. Three weeks later they sign with someone cheaper.`; } },
    { l: 'No. We build one product for everyone.', r: (G) => { fitChange(G, 1); energy(G, 2); return `It hurts to walk away from that much money. Your roadmap stays yours.`; } },
  ],
});
ev('viral', {
  w: 2, cd: 35,
  when: (G) => G.p.launched && effFit(G) > 40,
  setup: (G) => ({ k: ri(G, 4, 12) }),
  title: 'Going Viral',
  text: (G) => `A ${pick(G, ['customer\'s thread about you', 'screen recording of your product', 'meme about your onboarding', 'blog post you wrote in 20 minutes'])} is blowing up. 800k views and climbing. Your signup graph looks like a wall. So does your server load.`,
  choices: [
    { l: 'Ride it. Reply to everyone, ship fixes live.', r: (G, d) => { addLeads(G, d.k * 14 * S(G).scale); brand(G, 40); energy(G, -10); focusPenalty(G, 1); return `Two days of pure adrenaline. Massive wave of signups incoming. (−1 focus next week)`; } },
    { l: 'Keep servers up, stay heads down.', r: (G, d) => { addLeads(G, d.k * 7 * S(G).scale); brand(G, 20); return `You resist the dopamine. A solid wave of new signups anyway.`; } },
    { l: 'Use the moment: email every investor you know.', r: (G, d) => { addLeads(G, d.k * 5 * S(G).scale); brand(G, 15); for (const i of G.inv.filter((x) => !x.warm).slice(0, 4)) i.warm = true; rep(G, 3); return `“You may have seen us on your timeline...” Four investors reply within the hour. (4 warm intros)`; } },
  ],
});
ev('badreview', {
  w: 2, cd: 30,
  when: (G) => G.p.launched && G.b.cust > 10 && G.p.quality < 65,
  setup: (G) => ({ c: custName(G) }),
  title: 'One Star',
  text: (G, d) => `The owner of ${d.c} has written 1,400 words about how your product ${pick(G, ['lost their data', 'double-charged them', 'wasted a month of their life', 'is “held together with tape”'])}. It's the top result when you search your company name.`,
  choices: [
    { l: 'Call them personally. Fix it. Follow up publicly.', r: (G) => { energy(G, -6); brand(G, 10); qual(G, 2); G.p.insight += 1; return `An hour on the phone. They update the post: “The founder called me. Bug fixed same day. Rare.” Better than any ad.`; } },
    { l: 'Refund them and move on.', r: (G) => { addCash(G, -G.b.price * 3); brand(G, -4); return `Refund sent. The post stays up.`; } },
    { l: 'Ignore it. Haters gonna hate.', r: (G) => { brand(G, -18); G.b.leads *= 0.7; return `It gets screenshotted. A lot. Leads dip.`; } },
  ],
});
ev('pricewar', {
  w: 2, cd: 40,
  when: (G) => G.week < 30 && G.p.launched && G.b.cust > 15 && G.rivals.some((r) => r.alive && r.str > 35),
  setup: (G) => ({ r: (liveRival(G) || { name: 'a well-funded newcomer' }).name }),
  title: 'Price War',
  text: (G, d) => `${d.r} just cut prices 40% and bought billboards that say “Why pay more?” with an arrow pointing, effectively, at you. Two customers have already forwarded you the ad.`,
  choices: [
    { l: 'Match them.', r: (G) => { G.b.price = Math.round(G.b.price * 0.7 * 100) / 100; recalcMrr(G); return `Price down 30% to ${money(G.b.price)}. MRR takes the hit immediately. Customers stay.`; } },
    { l: 'Hold the line. Compete on product.', r: (G) => { const f = effFit(G); if (f > 60) { brand(G, 8); return `Your customers shrug at the billboard. Great products aren't that price-sensitive.`; } losePct(G, 0.08); return `Your product isn't differentiated enough yet. 8% of customers switch.`; } },
    { l: 'Go upmarket: raise prices 20%.', r: (G) => { G.b.price = Math.round(G.b.price * 1.2 * 100) / 100; losePct(G, 0.06); recalcMrr(G); return `Bold. You lose the bargain hunters and keep the serious ones. Price now ${money(G.b.price)}.`; } },
  ],
});
ev('annual', {
  w: 2, cd: 25,
  when: (G) => G.p.launched && G.b.mrr > 2000 && G.co.sector !== 'consumer',
  setup: (G) => ({ c: custName(G), n: Math.max(ri(G, 3, 8), Math.round(G.b.cust * rf(G, 0.04, 0.1))) }),
  title: 'Cash Up Front',
  text: (G, d) => `${d.c} and a few similar customers want to prepay for a year — if you knock 25% off. That's ${money(G.b.price * d.n * 9)} in the bank this week.`,
  choices: [
    { l: 'Take the cash.', r: (G, d) => { addCash(G, G.b.price * d.n * 9); G.flags.prepaidLoss = (G.flags.prepaidLoss || 0) + G.b.price * d.n * 0.25; return `+${money(G.b.price * d.n * 9)} today. Runway is runway.`; } },
    { l: 'No discounts. The price is the price.', r: () => `They grumble and keep paying monthly.` },
  ],
});
ev('breach', {
  w: 1, cd: 80,
  when: (G) => G.p.launched && G.b.cust > 40 && G.p.debt > 30,
  title: 'The Breach',
  text: (G) => `${G.team.some((e) => e.role === 'eng') ? first(bestEng(G).name) : 'A security researcher'} found it: an API endpoint has been leaking customer emails for six weeks. No evidence anyone noticed. Yet.`,
  choices: [
    { l: 'Disclose to every customer today.', r: (G) => { losePct(G, 0.04); brand(G, -5); rep(G, 2); addCash(G, -8000); debt(G, -3); return `A humiliating email, a few cancellations, an $8k legal bill. And a clean conscience. Nobody can ever hold this over you.`; } },
    { l: 'Patch it quietly. Tell no one.', r: (G) => { debt(G, -2); if (chance(G, 0.35)) later(G, ri(G, 6, 20), 'ev', { id: 'breachLeak' }); return `Patched. You tell yourself it's fine. You check ${MEDIA.forum} a little too often.`; } },
  ],
});
ev('breachLeak', {
  w: 0,
  title: 'It Got Out',
  text: (G) => `“${G.co.name} hid data breach from customers” — the ${MEDIA.pub} headline. A researcher found the old leak and your quiet patch. Customers are furious. So is your team.`,
  choices: [
    { l: 'Own it. Public apology, full report.', r: (G) => { losePct(G, 0.15); brand(G, -40); morale(G, -10); rep(G, -6); addCash(G, -30000); return `Brutal week. −15% customers, legal bills, and a team that looks at you differently.`; } },
    { l: 'Deny you knew.', r: (G) => { losePct(G, 0.12); brand(G, -30); morale(G, -20); rep(G, -12); return `The commit history says otherwise, and someone on your team knows it. Trust is gone.`; } },
  ],
});
ev('platform', {
  w: 2, cd: 50,
  when: (G) => G.p.launched && (G.co.sector === 'ai' || G.co.sector === 'consumer') && G.b.cust > 20,
  setup: (G) => ({ co: bigco(G) }),
  title: 'Platform Risk',
  text: (G, d) => G.co.sector === 'ai' ? `${d.co}, whose model powers your product, just announced new pricing. Your compute bill goes up 60% next month. Also, their keynote demoed a feature suspiciously like your core product.` : `${d.co} changed its app store policy overnight. Your latest update is rejected, and your main acquisition channel now takes a 30% cut.`,
  choices: [
    { l: 'Eat the cost.', r: (G) => { G.m.margin -= 0.08; return `Gross margin drops 8 points. You'll make it up in volume. Right?`; } },
    { l: 'Pass it on to customers.', r: (G) => { G.b.price = Math.round(G.b.price * 1.15 * 100) / 100; losePct(G, 0.07); recalcMrr(G); return `Prices +15%. 7% of customers leave angry reviews on the way out.`; } },
    { l: 'Engineer our way out of the dependency.', r: (G) => { G.flags.buildPenalty = 0.2; G.flags.buildPenaltyWeeks = 3; G.m.margin += 0.03; debt(G, 4); return `Three weeks of roadmap sacrificed to migration. But you'll never be this exposed again. (margin +3 pts)`; } },
  ],
});
ev('press', {
  w: 2, cd: 40,
  when: (G) => G.p.launched && G.co.brand > 25,
  title: 'On The Record',
  text: (G) => `A reporter from ${MEDIA.pub} wants to profile ${G.co.name}. “We're doing a piece on the new wave in ${S(G).name}. Can I talk to you and a few employees?”`,
  choices: [
    { l: 'Full access. We have nothing to hide.', r: (G) => { const m = avgMorale(G); if ((m != null && m < 45) || G.team.some((e) => e.traits.includes('toxic'))) { if (chance(G, 0.5)) { brand(G, -25); morale(G, -6); return `“Inside the chaos at ${G.co.name}.” An unhappy employee talked. The piece is rough.`; } } brand(G, 45); addLeads(G, 30 * S(G).scale); rep(G, 4); return `A glowing profile. Your inbox fills with leads, candidates, and one investor who “has been following you for a while.”`; } },
    { l: 'Founder interview only, tightly scripted.', r: (G) => { brand(G, 18); addLeads(G, 10 * S(G).scale); rep(G, 2); return `A safe, slightly boring piece. Still: press is press.`; } },
    { l: 'Decline. Press is a distraction.', r: () => `You stay heads down. The piece features your competitor instead.` },
  ],
});
ev('conference', {
  w: 2, cd: 30,
  when: (G) => G.week > 10,
  title: 'The Speaking Slot',
  text: (G) => `The organizers of ${pick(G, ['SaaStock West', 'Founder Summit', 'DevWorld', 'the Category Leaders Forum'])} had a cancellation. They want you on stage next week. Travel is on you (~$3k), and it will eat most of your week.`,
  choices: [
    { l: 'Go. Stages make founders.', r: (G) => { addCash(G, -3000); focusPenalty(G, 2); rep(G, 5); brand(G, 22); addLeads(G, 14 * S(G).scale); const c = G.inv.filter((x) => !x.warm); if (c.length) c[0].warm = true; xp(G, 'raise', 2); return `You nail the talk. Business cards, leads, and a VC who waits in line to talk to you. (−2 focus next week)`; } },
    { l: 'Stay home and work.', r: () => `You watch the livestream at 2x while debugging. Your competitor's talk was fine.` },
  ],
});
ev('partnership', {
  w: 2, cd: 60,
  when: (G) => G.p.launched && G.b.mrr > 3000,
  setup: (G) => ({ co: bigco(G) }),
  title: 'The Distribution Deal',
  text: (G, d) => `${d.co}'s partnerships team wants to bundle you into their product. Their reach is enormous. Their terms: exclusivity — you can't integrate with their competitors — and they can terminate with 30 days notice.`,
  choices: [
    { l: 'Sign exclusive. That reach is worth it.', r: (G, d) => { G.flags.partner = d.co; G.flags.partnerUntil = G.week + 40; later(G, ri(G, 18, 36), 'ev', { id: 'partnerPull' }); news(G, `${G.co.name} signs distribution partnership with ${d.co}`); return `Signed. Leads start flowing from ${d.co}'s marketplace immediately. You are now a feature of someone else's platform.`; } },
    { l: 'Counter: non-exclusive pilot.', r: (G, d) => { if (chance(G, 0.5)) { addLeads(G, 40 * S(G).scale); brand(G, 15); return `They agree to a small pilot. A healthy burst of leads, no strings.`; } return `“Exclusive or nothing.” Nothing, then.`; } },
    { l: 'Pass. Own your distribution.', r: () => `You stay independent. Slower, but nobody can turn you off.` },
  ],
});
ev('partnerPull', {
  w: 0,
  title: 'Thirty Days Notice',
  text: (G) => `${G.flags.partner || 'Your partner'} is “realigning strategic priorities.” The partnership ends in 30 days. ${chance(G, 0.5) ? 'They are also launching their own version of your product.' : 'A third of your pipeline came through them.'}`,
  choices: [
    { l: 'Scramble to replace the channel.', r: (G) => { G.flags.partner = null; G.flags.partnerUntil = 0; losePct(G, 0.08); energy(G, -8); return `You lose the customers who only came for the bundle. The rest stay. Lesson learned about building on rented land.`; } },
    { l: 'Threaten legal action.', r: (G) => { G.flags.partner = null; G.flags.partnerUntil = 0; addCash(G, -15000); losePct(G, 0.08); return `Your lawyer reads the contract and sighs. $15k to learn you signed exactly what they wrote.`; } },
  ],
});
ev('churncall', {
  w: 2, cd: 20,
  when: (G) => G.p.launched && G.b.cust > 5,
  setup: (G) => ({ c: custName(G) }),
  title: 'Exit Interview',
  text: (G, d) => `${d.c} cancelled yesterday. On a whim you call them. “Honestly? ${effFit(G) < 45 ? 'We just... stopped opening it. It didn\'t become part of how we work.' : 'It\'s good. We just needed one thing you don\'t do and found a tool that does.'}”`,
  choices: [
    { l: 'Dig in: what exactly would have kept you?', r: (G) => { G.p.insight += 2; const b = G.p.backlog.filter((f) => f.known < 2); if (b.length) { const f = b.sort((a, c) => c.need - a.need)[0]; f.known = 2; f.est = f.need; return `Forty minutes of gold. They keep coming back to one thing: “${f.n}”. You now know exactly how much demand there is for it. (+insight)`; } return `Forty minutes of gold. (+insight)`; } },
    { l: 'Offer three months free to come back.', r: (G) => { if (chance(G, 0.5)) { addCust(G, 1); recalcMrr(G); return `They give you another shot.`; } return `“It's not about the price.”`; } },
    { l: 'Thank them and move on.', r: () => `Churn is a fact of life.` },
  ],
});
ev('pivotSignal', {
  w: 2, cd: 60,
  when: (G) => G.p.launched && G.week - G.p.launchWeek > 10 && G.p.fit > G.p.fitCap - 6 && G.p.fitCap < 68 && growthMo(G) < 6 && effFit(G) < 45,
  title: 'A Strange Pattern',
  text: (G) => `Looking at usage data late at night, you notice it: your three happiest customers all use ${G.co.name} for something you never designed it for. A different problem. Maybe a bigger one.\nMeanwhile your core metrics have been flat for weeks. The honest read: people think what you built is nice. Nobody needs it.`,
  choices: [
    { l: 'Follow the pull. Pivot the company.', r: (G) => { G.flags.pivotBonus = 14; return `You draft the memo. → Run 'pivot' when you're ready to commit. (This insight will make the new direction stronger.)`; } },
    { l: 'Stay the course. We just need more time.', r: (G) => { energy(G, -3); return `Maybe. Or maybe that's what every dead startup said.`; } },
  ],
});

// ───────────────────────── team ─────────────────────────
ev('poach', {
  w: 3, cd: 22,
  when: (G) => G.week < 34 && G.team.some((e) => e.role === 'eng' && e.skill >= 6),
  setup: (G) => ({ id: bestEng(G).id, co: bigco(G) }),
  title: 'The Counter-Offer',
  text: (G, d) => { const e = emp(G, d.id); return e ? `${e.name} asks for a quick chat and closes the door. “${d.co} offered me ${money(e.salary * 1.7 + 60000)}. I don't want to leave, but... I have to think about it.”\nThey're your best engineer. Current pay: ${money(e.salary)} + ${e.equity.toFixed(2)}%.` : 'Your engineer already left.'; },
  choices: [
    { l: 'Match with cash: +30% salary.', r: (G, d) => { const e = emp(G, d.id); if (!e) return 'Gone.'; e.salary = Math.max(Math.round(e.salary * 1.3), 60000); e.morale = clamp(e.morale + 12, 0, 100); return `${first(e.name)} stays, now on ${money(e.salary)} a year. The rest of the team will find out about the raise. They always do.`; } },
    { l: 'Match with equity: +0.5%.', r: (G, d) => { const e = emp(G, d.id); if (!e) return 'Gone.'; if (e.traits.includes('mercenary') && chance(G, 0.7)) { removeEmployee(G, e); morale(G, -5); return `“Equity doesn't pay my mortgage.” ${first(e.name)} takes the ${d.co} offer.`; } dilute(G, 0.005); e.equity += 0.5; G.cap.emp += 0.5; e.morale = clamp(e.morale + 15, 0, 100); return `“...I'd rather own a piece of this.” ${first(e.name)} stays.`; } },
    { l: 'Appeal to the mission.', r: (G, d) => { const e = emp(G, d.id); if (!e) return 'Gone.'; xp(G, 'lead', 2); if (chance(G, 0.2 + G.f.skills.lead * 0.06 + (e.traits.includes('loyal') || e.traits.includes('missionary') ? 0.3 : 0) + (growthMo(G) > 10 ? 0.15 : 0))) { e.morale = clamp(e.morale + 8, 0, 100); return `You talk for two hours about what you're building. ${first(e.name)} turns ${d.co} down. No raise needed.`; } removeEmployee(G, e); morale(G, -7); debt(G, 4); return `${first(e.name)} listens kindly, and takes the offer. Their last day is Friday. The team is shaken.`; } },
    { l: 'Wish them well.', r: (G, d) => { const e = emp(G, d.id); if (!e) return 'Gone.'; removeEmployee(G, e); morale(G, -6); debt(G, 4); return `You shake hands. ${first(e.name)} was load-bearing; you'll feel this for months.`; } },
  ],
});
ev('feud', {
  w: 2, cd: 30,
  when: (G) => G.team.filter((e) => G.week - e.joined >= 6).length >= 3 && G.team.length >= 4,
  setup: (G) => { const old = G.team.filter((e) => G.week - e.joined >= 6); const a = pick(G, old); const b = pick(G, old.filter((e) => e !== a)); return { a: a.id, b: b.id }; },
  title: 'The Feud',
  text: (G, d) => { const a = emp(G, d.a), b = emp(G, d.b); if (!a || !b) return 'The tension has resolved itself.'; return `${a.name} and ${b.name} are no longer speaking. It started over ${pick(G, ['a code review', 'who owns the roadmap', 'credit for a launch', 'a Slack message with a period at the end'])}. Now the whole team is picking sides, and standup is excruciating.`; },
  choices: [
    { l: 'Mediate it yourself. Lock them in a room with you.', r: (G, d) => { focusPenalty(G, 1); xp(G, 'lead', 3); if (chance(G, 0.35 + G.f.skills.lead * 0.07)) { morale(G, 5); return `Three hours, some tears, a breakthrough. They're not friends, but they're colleagues again. (−1 focus next week)`; } morale(G, -4); return `It goes badly. They're polite now, which is somehow worse. (−1 focus next week)`; } },
    { l: 'Back the stronger performer.', r: (G, d) => { const a = emp(G, d.a), b = emp(G, d.b); if (!a || !b) return 'Resolved.'; const loser = a.skill >= b.skill ? b : a; loser.morale = clamp(loser.morale - 30, 0, 100); return `You make the call. ${first(loser.name)} goes very quiet. (Their morale: ${Math.round(loser.morale)})`; } },
    { l: 'They\'re adults. They\'ll work it out.', r: (G) => { morale(G, -8); return `They do not work it out. The team's morale sinks.`; } },
  ],
});
ev('raiseask', {
  w: 3, cd: 14,
  when: (G) => G.team.some((e) => G.week - e.joined > 26 && e.salary < marketSalary(G, e.role, e.skill) * 0.95),
  setup: (G) => { const e = pick(G, G.team.filter((x) => G.week - x.joined > 26 && x.salary < marketSalary(G, x.role, x.skill) * 0.95)); const m = marketSalary(G, e.role, e.skill); return { id: e.id, ask: e.salary < m * 0.6 ? Math.round((e.salary + m) / 2000) * 1000 : m }; },
  title: 'The Raise',
  text: (G, d) => { const e = emp(G, d.id); if (!e) return 'Never mind.'; const m = marketSalary(G, e.role, e.skill); const mo = Math.round((G.week - e.joined) / 4.33); return e.salary < m * 0.6 ? `${e.name} (${ROLES[e.role].name}) asks for ten minutes. “I've worked for ${e.salary ? money(e.salary) : 'equity and nothing else'} for ${mo} months. I believe in this. I also have rent. Market for my role is ${money(m)} — I'm not asking for that. I'm asking for ${money(d.ask)}.”` : `${e.name} (${ROLES[e.role].name}) has done the research. “I'm at ${money(e.salary)}. Market for my role is ${money(m)}. I've been here ${mo} months. I'd like to talk about that.”`; },
  choices: [
    { l: (G, d) => { const e = emp(G, d.id); return e ? `Pay them ${money(d.ask)} (burn +${money((d.ask - e.salary) * 1.2 / 12)}/mo).` : 'Agree.'; }, r: (G, d) => { const e = emp(G, d.id); if (!e) return ''; e.salary = d.ask; e.morale = clamp(e.morale + 14, 0, 100); return `Done. ${first(e.name)} is now at ${money(e.salary)} and visibly relieved.`; } },
    { l: 'Offer more equity instead (+0.25%).', r: (G, d) => { const e = emp(G, d.id); if (!e) return ''; if (e.traits.includes('mercenary')) { e.morale = clamp(e.morale - 15, 0, 100); return `“I can't pay rent with options.” They take it, unhappily.`; } dilute(G, 0.0025); e.equity += 0.25; G.cap.emp += 0.25; e.morale = clamp(e.morale + 8, 0, 100); return `They accept the equity. For now.`; } },
    { l: '“Not right now. After the next round.”', r: (G, d) => { const e = emp(G, d.id); if (!e) return ''; e.morale = clamp(e.morale - 20, 0, 100); return `${first(e.name)} nods slowly. You've heard that nod before. (Morale ${Math.round(e.morale)})`; } },
  ],
});
ev('jerk', {
  w: 3, cd: 25,
  when: (G) => G.team.some((e) => e.traits.includes('toxic') && e.seen.includes('toxic')) && G.team.length >= 3,
  setup: (G) => ({ id: G.team.find((e) => e.traits.includes('toxic') && e.seen.includes('toxic')).id }),
  title: 'The Brilliant Jerk',
  text: (G, d) => { const e = emp(G, d.id); return e ? `Two people have now come to you, separately, about ${e.name}. Belittling comments in code review. Eye-rolling in meetings. One of them was crying.\n${first(e.name)} is also, inconveniently, one of your most productive people (skill ${e.skill}).` : 'Resolved.'; },
  choices: [
    { l: 'Fire them. Today.', r: (G, d) => { const e = emp(G, d.id); if (!e) return ''; addCash(G, -(e.salary / 52) * 4); removeEmployee(G, e); morale(G, 10); rep(G, 1); return `You do it before lunch. Output dips. The office feels ten pounds lighter. Someone leaves a thank-you note on your desk.`; } },
    { l: 'Coach them. Clear expectations, last warning.', r: (G, d) => { const e = emp(G, d.id); if (!e) return ''; xp(G, 'lead', 3); if (chance(G, 0.2 + G.f.skills.lead * 0.05)) { e.traits = e.traits.filter((t) => t !== 'toxic'); e.seen = e.seen.filter((t) => t !== 'toxic'); morale(G, 4); return `Something lands. ${first(e.name)} apologizes to the team — awkwardly, sincerely. People can change. Sometimes.`; } morale(G, -4); return `Two good weeks. Then it starts again. The team notices you gave them another chance.`; } },
    { l: 'Tolerate it. We need the output.', r: (G) => { morale(G, -10); return `Your best people take note of what you're willing to accept.`; } },
  ],
});
ev('harass', {
  w: 1, cd: 100,
  when: (G) => G.team.length >= 8,
  setup: (G) => { const senior = G.team.slice().sort((a, b) => b.skill - a.skill)[0]; return { id: senior.id }; },
  title: 'A Serious Complaint',
  text: (G, d) => { const e = emp(G, d.id); return e ? `A junior employee asks to speak privately, hands shaking. They describe a pattern of inappropriate comments from ${e.name} — one of your most senior people. There are screenshots.` : 'The matter was resolved.'; },
  choices: [
    { l: 'Hire an outside investigator. Do this properly.', r: (G, d) => { const e = emp(G, d.id); addCash(G, -18000); if (e) { removeEmployee(G, e); } morale(G, 6); rep(G, 2); return `The investigation takes two weeks and $18k. The findings are clear. ${e ? first(e.name) + ' is terminated.' : ''} It's the worst month of your year, and the team trusts you more for it.`; } },
    { l: 'Have a quiet word with them.', r: (G) => { morale(G, -5); if (chance(G, 0.45)) later(G, ri(G, 8, 20), 'ev', { id: 'lawsuit' }); return `“It won't happen again.” The junior employee stops making eye contact with you.`; } },
    { l: 'They\'re too important to lose right now.', r: (G) => { morale(G, -14); later(G, ri(G, 5, 14), 'ev', { id: 'lawsuit' }); return `You do nothing. The junior employee resigns within the week. People talk.`; } },
  ],
});
ev('lawsuit', {
  w: 0,
  title: 'Served',
  text: (G) => `A process server finds you at the office. The former employee has filed suit: hostile work environment, and management's failure to act. ${MEDIA.pub} has the complaint.`,
  choices: [
    { l: 'Settle fast and reform.', r: (G) => { const c = 60000 + G.team.length * 2000; addCash(G, -c); brand(G, -20); rep(G, -5); morale(G, -5); return `Settlement and legal fees: ${money(c)}. You institute real HR process. Late, but real.`; } },
    { l: 'Fight it.', r: (G) => { const c = 140000; addCash(G, -c); brand(G, -45); rep(G, -12); morale(G, -15); G.board.conf -= 15; return `Eighteen months of depositions and headlines. ${money(c)} in legal fees. Even your investors wince.`; } },
  ],
});
ev('empburnout', {
  w: 2, cd: 30,
  when: (G) => G.team.some((e) => e.skill >= 6 && G.week - e.joined > 20) && (G.co.crunch || G.p.mode === 'ship'),
  setup: (G) => ({ id: G.team.filter((e) => e.skill >= 6 && G.week - e.joined > 20).sort((a, b) => b.skill - a.skill)[0].id }),
  title: 'Running On Fumes',
  text: (G, d) => { const e = emp(G, d.id); return e ? `${e.name} has been online at 2 AM every night for a month. Today they snapped at an intern, then apologized, then stared at the wall for a while. They're one of your best.` : 'Resolved.'; },
  choices: [
    { l: 'Mandatory two weeks off, fully paid.', r: (G, d) => { const e = emp(G, d.id); if (!e) return ''; e.morale = clamp(e.morale + 25, 0, 100); e.joined = Math.min(e.joined, G.week); G.flags.buildPenalty = 0.8; G.flags.buildPenaltyWeeks = 2; return `${first(e.name)} protests, then sleeps for three days straight. Comes back human.`; } },
    { l: 'Push through — the launch is close.', r: (G, d) => { const e = emp(G, d.id); if (!e) return ''; if (chance(G, 0.5)) { removeEmployee(G, e); morale(G, -8); return `${first(e.name)} resigns by email at 4 AM. “I can't do this anymore.”`; } e.morale = clamp(e.morale - 15, 0, 100); return `They push through. Something behind their eyes has changed.`; } },
  ],
});
ev('bonus', {
  w: 2, cd: 40,
  when: (G) => G.team.length >= 4 && (G.flags.glowUntil || 0) > G.week,
  title: 'Sharing The Win',
  text: (G) => `The team is buzzing after the latest milestone. Over drinks someone says, half-joking, “So... do we get bonuses?” Everyone laughs. Everyone looks at you.`,
  choices: [
    { l: 'Yes. Cash bonuses for everyone.', r: (G) => { const c = G.team.reduce((a, e) => a + e.salary, 0) * 0.04; addCash(G, -c); morale(G, 12); return `${money(c)} in bonuses. The Slack channel is nothing but 🎉 for an hour.`; } },
    { l: 'Equity refresh grants instead.', r: (G) => { dilute(G, 0.01); G.cap.emp += 1; for (const e of G.team) e.equity += 1 / G.team.length; morale(G, 7); return `1% of the company, spread across the team. Owners think like owners.`; } },
    { l: 'Pizza party!', r: (G) => { morale(G, -4); addCash(G, -400); return `The pizza is good. The mood is not.`; } },
  ],
});
ev('cofight', {
  w: 3, cd: 25,
  when: (G) => G.cof && G.week > 10,
  title: 'The Disagreement',
  text: (G) => `It starts as a product discussion and ends with ${first(G.cof.name)} saying “you never listen to me.” The real issue: ${first(G.cof.name)} wants to ${pick(G, ['go after enterprise customers', 'rebuild the core from scratch', G.raise ? 'take the first term sheet and close the round this week' : (G.co.lastRoundWeek || -99) > G.week - 20 ? 'spend the new money twice as fast' : 'raise money now, at any valuation', 'slow down and fix quality', 'double down on one niche'].filter((x) => !(G.co.sector === 'enterprise' && x === 'go after enterprise customers')))}. You think that's wrong.${G.flags.split5050 ? ' And at 50/50, nobody has the final word.' : ''}`,
  choices: [
    { l: 'Hear them out properly. Find the real concern.', r: (G) => { energy(G, -5); xp(G, 'lead', 2); G.cof.conviction = clamp(G.cof.conviction + 10, 0, 100); G.p.insight += 1; return `Two hours of actually listening. The plan you land on is better than either of yours. (cofounder conviction +10)`; } },
    { l: 'Defer to them this time.', r: (G) => { G.cof.conviction = clamp(G.cof.conviction + 14, 0, 100); if (chance(G, 0.5)) { fitChange(G, 2); return `They were right, annoyingly.`; } fitChange(G, -1.5); debt(G, 3); return `It costs you a few weeks. But they needed the win.`; } },
    { l: '“I\'m the CEO. We do it my way.”', r: (G) => { G.cof.conviction = clamp(G.cof.conviction - (G.flags.split5050 ? 22 : 14), 0, 100); return `Silence. “Okay, boss.” (cofounder conviction now ${Math.round(G.cof.conviction)})`; } },
  ],
});
ev('cofout', {
  w: 0, force: true, cd: 30,
  when: (G) => G.cof && G.cof.conviction < 28,
  title: 'We Need To Talk',
  text: (G) => `${G.cof.name} asks you to go for a walk. You know before the first corner. “I've lost it. The belief. I don't think I can do this anymore.”\n${first(G.cof.name)} holds ${G.cap.cof.toFixed(0)}% of the company, ${G.week < 52 ? 'none of it vested yet' : Math.round(Math.min(1, G.week / 208) * 100) + '% of it vested'}.`,
  choices: [
    { l: 'Fight for them. Ask what would change their mind.', r: (G) => { xp(G, 'lead', 3); if (chance(G, 0.25 + G.f.skills.lead * 0.06)) { G.cof.conviction = 55; if (G.co.cash > 80000 && !G.cof.salary) G.cof.salary = 90000; return `A long, honest conversation. They need ${G.cof.salary ? 'a real salary and ' : ''}to feel heard. They'll give it six more months.`; } return cofLeaves(G, 'They hug you. Then they leave anyway.'); } },
    { l: 'Let them go gracefully. Keep vested shares only.', r: (G) => cofLeaves(G, `You part as friends. Mostly.`) },
    { l: 'Buy back as much stock as you can afford.', r: (G) => { const cost = Math.min(G.co.cash * 0.2, 150000); addCash(G, -cost); return cofLeaves(G, `You spend ${money(cost)} to clean up the cap table.`, 0.5); } },
  ],
});
function cofLeaves(G, msg, keepMult = 1) {
  const vested = (G.week < 52 ? 0 : Math.min(1, G.week / 208)) * keepMult;
  const kept = G.cap.cof * vested;
  const back = G.cap.cof - kept;
  G.cap.cof = kept;
  // unvested shares are cancelled: everyone else's ownership grows proportionally
  const scale = 100 / (100 - back);
  G.cap.founder *= scale; G.cap.cof *= scale; G.cap.emp *= scale; G.cap.pool *= scale;
  for (const i of G.cap.inv) i.pct *= scale;
  const name = G.cof.name;
  G.cof = null;
  G.board.f = 1;
  morale(G, -10);
  energy(G, -15);
  G.st.cofLeft = true;
  story(G, `${name} left the company.`);
  return `${msg} ${name} is gone${kept > 0.5 ? ', keeping ' + G.cap.cof.toFixed(1) + '% as dead equity on your cap table' : ''}. You're a solo founder now. You own ${G.cap.founder.toFixed(1)}%.`;
}
ev('remote', {
  w: 2, once: true,
  when: (G) => G.team.length >= 8 && !G.co.office,
  title: 'Where We Work',
  text: (G) => `The team has outgrown coffee shops and video calls. Half of them want a real office. The other half moved to cheaper cities and will quit if you make them commute.`,
  choices: [
    { l: 'Lease an office. Culture needs a room.', r: (G) => { G.co.office = true; morale(G, 3); return `You sign a lease (~$290/week per head). There's a neon sign with the logo. (Team morale +, costs up. 'office off' to undo.)`; } },
    { l: 'Stay remote, fund quarterly offsites.', r: (G) => { addCash(G, -G.team.length * 1500); morale(G, 6); return `First offsite: ${money(G.team.length * 1500)}. Someone cries during the retro, in a good way.`; } },
    { l: 'Keep things as they are.', r: (G) => { morale(G, -3); return `The debate continues in a 140-message Slack thread.`; } },
  ],
});
ev('visa', {
  w: 1, cd: 80,
  when: (G) => G.team.some((e) => e.role === 'eng' && e.skill >= 7),
  setup: (G) => ({ id: bestEng(G).id }),
  title: 'The Visa',
  text: (G, d) => { const e = emp(G, d.id); return e ? `${e.name}'s work visa renewal was denied on a technicality. They have 60 days. They're your best engineer.` : 'Resolved.'; },
  choices: [
    { l: 'Hire the best immigration lawyers ($25k).', r: (G, d) => { const e = emp(G, d.id); addCash(G, -25000); if (!e) return ''; if (chance(G, 0.75)) { e.morale = clamp(e.morale + 20, 0, 100); if (!e.traits.includes('loyal')) e.traits.push('loyal'); return `Approved on appeal. ${first(e.name)} will never forget that you fought for them.`; } removeEmployee(G, e); morale(G, -5); return `Denied again. ${first(e.name)} flies home. You were at the airport.`; } },
    { l: 'Keep them on as a remote contractor abroad.', r: (G, d) => { const e = emp(G, d.id); if (!e) return ''; e.skill = Math.max(1, e.skill - 2); return `Twelve time zones away. It works, sort of. (Effective skill −2)`; } },
    { l: 'There\'s nothing we can do.', r: (G, d) => { const e = emp(G, d.id); if (!e) return ''; removeEmployee(G, e); morale(G, -8); debt(G, 4); return `${first(e.name)} leaves. The team wonders whether you'd fight for them.`; } },
  ],
});

// ───────────────────────── money ─────────────────────────
ev('acquihire', {
  w: 2, cd: 60,
  when: (G) => G.week > 30 && G.co.stage <= 2 && G.team.filter((e) => e.role === 'eng').length + (G.cof ? 1 : 0) >= 2 && G.b.mrr < 40000,
  setup: (G) => ({ co: bigco(G), price: ri(G, 15, 50) * 1e5 }),
  title: 'The Soft Landing',
  text: (G, d) => { const w = waterfall(G, d.price); return `Corp dev at ${d.co} takes you to a very nice lunch. “We love the team. We'd like to bring you all in-house.” The offer: ${money(d.price)} for the company, plus jobs for everyone. It's an acqui-hire: the product gets shut down.\nAfter investor preferences, you'd personally clear ~${money(w.founder)}, plus a $350k/yr job with a 3-year lockup.`; },
  choices: [
    { l: 'Take the deal.', r: (G, d) => { endRun(G, 'acquihire', { price: d.price, buyer: d.co, bonus: 300000, text: `${d.co} sunsets your product in a blog post titled “Our Incredible Journey.” You spend three years in meetings. It's fine. It's fine.` }); return 'You sign.'; } },
    { l: 'Negotiate: this team is worth more.', r: (G, d) => { if (chance(G, 0.3 + G.f.skills.raise * 0.04)) { d.price = Math.round(d.price * 1.4); queueEvent(G, 'acquihire2', d); return `They come back higher...`; } return `“That was our best offer.” They move on to another startup.`; } },
    { l: 'No. We\'re just getting started.', r: (G) => { energy(G, 5); morale(G, 3); return `You pay for your own lunch.`; } },
  ],
});
ev('acquihire2', {
  w: 0,
  title: 'Revised Offer',
  text: (G, d) => `${d.co} returns: ${money(d.price)}, final. You'd clear ~${money(waterfall(G, d.price).founder)}.`,
  choices: [
    { l: 'Take it.', r: (G, d) => { endRun(G, 'acquihire', { price: d.price, buyer: d.co, bonus: 300000, text: `You negotiated well. The product still gets shut down.` }); return 'Signed.'; } },
    { l: 'Walk away.', r: () => `You walk. Their loss. Maybe.` },
  ],
});
// ── selling the company ──
// Investors who hold the board will not vote for a sale that returns them less than twice what they put
// in. That is a number, not a mood: the founder can see it before answering, and can close the gap.
const invIn = (G) => G.cap.inv.reduce((a, i) => a + (i.amount || 0), 0);
const boardHeld = (G) => G.board.i + G.board.ind > G.board.f && G.cap.inv.length > 0;
const vetoGap = (G, price) => (boardHeld(G) ? Math.max(0, Math.round(invIn(G) * 2 - waterfall(G, price).inv)) : 0);
// the lowest price at which the board says yes
function yesPrice(G, price) {
  let lo = price, hi = price * 4;
  if (!vetoGap(G, lo)) return lo;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (vetoGap(G, mid)) lo = mid; else hi = mid; }
  return Math.ceil(hi / 1e5) * 1e5;
}
const negOdds = (G, d) => { const up = clamp(0.25 + G.f.skills.raise * 0.04 + (d.banker ? 0.15 : 0), 0.1, 0.8); const walk = d.banker ? 0.05 : 0.2; return { up, walk: Math.min(walk, 1 - up), hold: Math.max(0, 1 - up - Math.min(walk, 1 - up)) }; };
const pct = (x) => `${Math.round(x * 100)}%`;
const boardLine = (G, d) => { const gap = vetoGap(G, d.price); return gap > 0 ? `\n⚠ Your investors hold the board (${G.board.i + G.board.ind} of ${G.board.i + G.board.ind + G.board.f} seats). They put in ${money(invIn(G))} and will not vote for less than twice that back; at this price they get ${money(waterfall(G, d.price).inv)} — ${money(gap)} short. They say yes at ${money(yesPrice(G, d.price))}, or if someone makes up the difference.` : boardHeld(G) ? `\nYour investors hold the board; at this price they more than double their money and will vote yes.` : ''; };
function sellNow(G, d, text, give = 0) {
  endRun(G, 'acquired', { price: d.price, buyer: d.co, text, give });
}
// the under-bidder from a banker's process is still there if the winner falls through
function underBid(G, d) {
  if (!d.banker || d.second) return '';
  later(G, ri(G, 2, 4), 'banker', { second: true, was: d.co, price: Math.round((d.price * rf(G, 0.82, 0.97)) / 1e5) * 1e5 });
  return ` Your banker is unbothered: “The other bidder never left. Give me a few weeks.”`;
}
ev('acqoffer', {
  w: 2, cd: 45,
  when: (G) => G.p.launched && G.b.mrr > 40000 && G.week > 60,
  setup: (G) => ({ co: bigco(G), price: Math.round(acqPrice(G, rf(G, 0.8, 1.7)) / 1e5) * 1e5 }),
  title: 'The Offer',
  text: (G, d) => { const w = waterfall(G, d.price); return `${d.second ? `🏦 THE OTHER BIDDER. ${d.co} lost your banker's process to ${d.was} — and heard how that ended. ` : d.banker ? `🏦 YOUR BANKER'S PROCESS HAS A WINNER. Forty buyers contacted, six meetings, two bids — and the best one is on the phone now. ` : ''}The CEO of ${d.co} calls you directly. “I'll get to the point. We want to buy ${G.co.name}. ${money(d.price)}, mostly cash.”\nYour stake (${G.cap.founder.toFixed(1)}%), after liquidation preferences: ~${money(w.founder)} to you personally (investors take ${money(w.inv)}; unissued options are cancelled, so the rest is split among the shares that exist).${boardLine(G, d)}`; },
  choices: [
    { l: (G, d) => (vetoGap(G, d.price) > 0 ? 'Take it to the board anyway.' : 'Sell.'), r: (G, d) => { if (vetoGap(G, d.price) > 0) { queueEvent(G, 'boardfight', d); return `You call the vote. It does not take long.`; } sellNow(G, d, `The announcement goes out at 6 AM Pacific. Your team finds out from the press release. You find out what your number feels like.`); return 'You sign the definitive agreement.'; } },
    { l: (G, d) => { const o = negOdds(G, d); return `Negotiate: tell them you have other interest (about ${pct(o.up)} they come up 20–50%, ${pct(o.hold)} they hold this price for a week, ${pct(o.walk)} they walk${d.banker ? ' — a second bidder keeps them honest' : ''}).`; }, r: (G, d) => { xp(G, 'raise', 3); const o = negOdds(G, d); const r = rnd(G); if (r < o.up) { d.price = Math.round((d.price * rf(G, 1.2, 1.5)) / 1e5) * 1e5; d.final = 1; queueEvent(G, 'acqoffer2', d); return `A long pause on the line. “Let me talk to my board.”`; } if (r > 1 - o.walk) return `“We don't do auctions.” ${d.co} walks away, and starts building a competitor.${underBid(G, d)}`; d.final = 1; queueEvent(G, 'acqoffer2', d); return `“The number is the number.” The original offer stands for one more week.`; } },
    { l: 'Not for sale.', r: (G) => { energy(G, 4); morale(G, 2); return `“I appreciate the call.” You hang up and wonder, briefly, if you're insane.`; } },
  ],
});
ev('acqoffer2', {
  w: 0,
  title: 'Final Offer',
  text: (G, d) => `${d.co}'s final offer: ${money(d.price)}. You'd personally clear ~${money(waterfall(G, d.price).founder)}. They need an answer.${boardLine(G, d)}`,
  choices: [
    { l: (G, d) => (vetoGap(G, d.price) > 0 ? 'Take it to the board.' : 'Sell.'), r: (G, d) => { if (vetoGap(G, d.price) > 0) { queueEvent(G, 'boardfight', d); return `You call the vote. It does not take long.`; } sellNow(G, d, `You negotiated like a pro. The wire hits on a Tuesday. It's just a number in an app, and it changes everything.`); return 'Deal.'; } },
    { l: 'Walk away.', r: (G, d) => { morale(G, 3); return `You turn down life-changing money to keep building. The team never knows how close it came.${underBid(G, d)}`; } },
  ],
});
// The board voted no. That is the start of a negotiation with your own investors, not the end of the sale.
ev('boardfight', {
  w: 0,
  title: 'The Board Says No',
  text: (G, d) => { const w = waterfall(G, d.price); const gap = vetoGap(G, d.price); return `The vote is ${G.board.i + G.board.ind} to ${G.board.f}. “We did not invest for ${(w.inv / Math.max(1, invIn(G))).toFixed(1)}×.” At ${money(d.price)} your investors get ${money(w.inv)} on the ${money(invIn(G))} they put in; they want ${money(invIn(G) * 2)}. The gap is ${money(gap)}. ${d.co} will hold the offer while you sort out your own house — not for long.`; },
  choices: [
    { l: (G, d) => { const w = waterfall(G, d.price); const gap = vetoGap(G, d.price); return `Make them whole out of your own share: ${money(gap)} of your ${money(w.founder)} goes to the investors. They vote yes; you clear ${money(w.founder - gap)}.`; }, if: (G, d) => waterfall(G, d.price).founder > vetoGap(G, d.price) * 1.1, r: (G, d) => { const gap = vetoGap(G, d.price); sellNow(G, d, `You bought your own board's vote with ${money(gap)} of your own proceeds. Nobody puts that in the press release.`, gap); return `Your lead investor reads the side letter twice. “Fine.” The vote is unanimous the second time.`; } },
    { l: (G, d) => { const yp = yesPrice(G, d.price); const p = clamp(0.6 - (yp / d.price - 1) * 1.3 + G.f.skills.raise * 0.03 + (d.banker ? 0.1 : 0), 0.06, 0.75); return `Go back to ${d.co}: “My board signs at ${money(yp)}.” (about ${pct(p)} they pay it; otherwise this offer still stands)`; }, if: (G, d) => !d.asked, r: (G, d) => { const yp = yesPrice(G, d.price); const p = clamp(0.6 - (yp / d.price - 1) * 1.3 + G.f.skills.raise * 0.03 + (d.banker ? 0.1 : 0), 0.06, 0.75); d.asked = 1; xp(G, 'raise', 3); if (chance(G, p)) { d.price = yp; sellNow(G, d, `Your own board's no turned into the buyer's yes at a higher price. You will tell this story for years, leaving out how close it was.`); return `Two days of silence. Then: “${money(yp)}. Final. Sign today.” The board signs.`; } queueEvent(G, 'boardfight', d); return `“We are at our number.” ${d.co} does not move — but does not leave either.`; } },
    { l: (G, d) => { const x = Math.round((d.price * (G.cap.founder / 100) * 0.25 * 0.85) / 1e4) * 1e4; return `Sell ${d.co} a quarter of your own shares instead: ${money(x)} to you in cash now, you stay CEO, and a strategic owner sits on your cap table.`; }, if: (G) => G.cap.founder >= 8, r: (G, d) => { const sold = G.cap.founder * 0.25; const x = Math.round((d.price * (G.cap.founder / 100) * 0.25 * 0.85) / 1e4) * 1e4; G.cap.founder -= sold; G.cap.inv.push({ id: 0, name: `${d.co} (bought from you)`, pct: sold, amount: 0, pref: 0, part: false, round: 'Secondary' }); G.f.savings += x; G.flags.strategic = d.co; G.board.conf = clamp(G.board.conf + 4, 0, 100); return `${money(x)} lands in your own account: the first money this company has ever paid you that was not salary. You own ${G.cap.founder.toFixed(1)}% now. ${d.co} gets board papers and, everyone assumes, first call when you do sell. The board got its way and you got paid; the company is still yours to run.`; } },
    { l: 'Let it go. Keep building.', r: (G, d) => { G.board.conf = clamp(G.board.conf + 5, 0, 100); return `You tell ${d.co} no on behalf of people who are not you. The board owes you one and knows it (confidence +5).${underBid(G, d)} If what you wanted was out, there is another door: 'handover' gives the chair to someone else, keeps your shares, and leaves you free to start the next company.`; } },
  ],
});
ev('bridge', {
  w: 0, force: true, cd: 30,
  when: (G) => G.cap.inv.length > 0 && runwayWeeks(G) < 7 && !G.raise && G.co.cash >= 0,
  setup: (G) => { const lead = G.cap.inv.slice().sort((a, b) => b.amount - a.amount)[0]; const amt = Math.round((netBurnW(G) * 22) / 1e4) * 1e4; return { inv: lead.name, amt: Math.max(amt, 50000) }; },
  title: 'The Bridge',
  text: (G, d) => { const good = growthMo(G) > 8; return `You have ${Math.max(0, runwayWeeks(G)).toFixed(0)} weeks of cash. ${d.inv} calls. “We've talked internally. ${good ? 'We believe in what you\'re doing — we\'ll put in' : 'We can do a bridge, but the terms reflect the risk:'} ${money(d.amt)}${good ? ' on a note, friendly terms.' : ' at a steep discount. And we\'ll want to see a plan to cut burn.'}”`; },
  choices: [
    { l: 'Take the bridge.', r: (G, d) => { const good = growthMo(G) > 8; const pctSold = clamp(d.amt / (valuation(G) * (good ? 0.9 : 0.5)), 0.03, 0.3); dilute(G, pctSold); const lead = G.cap.inv.find((i) => i.name === d.inv) || G.cap.inv[0]; G.cap.inv.push({ id: lead.id, name: lead.name, pct: pctSold * 100, amount: d.amt, pref: good ? 1 : 1.5, part: !good, round: 'Bridge' }); addCash(G, d.amt); G.st.raised += d.amt; G.board.conf -= good ? 0 : 8; return `${money(d.amt)} wired. Cost: ${(pctSold * 100).toFixed(1)}% dilution${good ? '' : ' and a 1.5x participating preference'}. You live to fight another quarter.`; } },
    { l: 'Decline. We\'ll cut our way to survival.', r: () => `You hang up and open the payroll spreadsheet. ('layoff', 'salary', 'ads 0' are all on the table.)` },
  ],
});
ev('boardmeeting', {
  w: 0,
  title: 'Board Meeting',
  text: (G) => { const g = growthMo(G); const want = [0, 0, 12, 10, 7, 5, 4, 3][G.co.stage]; G.flags.bmGood = g >= want; const intro = ['Quarterly board meeting. The deck took you two days.', 'Board meeting. You rehearsed the churn slide in the shower.', 'Board day. Someone ordered the good sandwiches, which is either a great sign or a terrible one.', 'Quarterly board meeting. Your lead investor joined from an airport lounge, camera off.', 'Board meeting. The pre-read went out at 1 AM; two of them have clearly read it.', 'Board meeting. The newest director has discovered the word “efficiency.”'][Math.floor(G.week / 13) % 6]; const rv = liveRival(G); const topic = runwayWeeks(G) < 35 ? ' Every question circles back to one slide: runway.' : G.team.length >= 6 && avgMorale(G) < 50 ? ' One director has been reading your employee reviews online.' : rv && rv.str > 60 ? ` They want to talk about ${rv.name}.` : ''; return `${intro}${topic}\nGrowth: ${g.toFixed(0)}%/mo (board expects ≥${want}%). Runway: ${runwayWeeks(G) === Infinity ? 'profitable' : Math.round(runwayWeeks(G) / 4.33) + ' months'}. Board confidence going in: ${Math.round(G.board.conf)}/100.\n${g >= want ? 'The numbers are good. The room is relaxed.' : 'The numbers are soft. Your lead investor has their arms crossed.'}`; },
  choices: [
    { l: 'Radical candor: what\'s working, what\'s broken, the plan.', r: (G) => { const good = G.flags.bmGood; G.board.conf = clamp(G.board.conf + (good ? 9 : -4), 0, 100); xp(G, 'lead', 2); return good ? `They appreciate the honesty and the results. Confidence ${Math.round(G.board.conf)}.` : `Hard questions, but they respect that you named the problems first. Confidence ${Math.round(G.board.conf)}.`; } },
    { l: 'Spin it. Lead with the vanity metrics.', r: (G) => { const good = G.flags.bmGood; if (good || chance(G, 0.45)) { G.board.conf = clamp(G.board.conf + 6, 0, 100); return `They buy it. Confidence ${Math.round(G.board.conf)}.`; } G.board.conf = clamp(G.board.conf - 16, 0, 100); return `Your lead investor flips to the appendix and finds the real cohort data. The temperature drops ten degrees. Confidence ${Math.round(G.board.conf)}.`; } },
    { l: 'Ask the board for help: intros, hires, customers.', r: (G) => { G.board.conf = clamp(G.board.conf + (G.flags.bmGood ? 4 : -2), 0, 100); addLeads(G, 12 * S(G).scale); for (const i of G.inv.filter((x) => !x.warm).slice(0, 2)) i.warm = true; return `You put them to work. A handful of customer intros and two investor connections come through.`; } },
    { l: 'Ask the insiders for a bridge round.', if: (G) => runwayWeeks(G) < 40 && G.board.i > 0, r: (G) => { if (G.board.conf >= 55 || (G.board.conf >= 40 && chance(G, 0.4))) { const amt = Math.round((valuation(G) * 0.06) / 1e4) * 1e4; addCash(G, amt); dilute(G, 0.07); G.board.conf = clamp(G.board.conf - 6, 0, 100); return `A long pause, a side conversation, and then: “We'll do ${money(amt)} on a note. This is the last time.” (−7% dilution; the goodwill is spent.)`; } G.board.conf = clamp(G.board.conf - 8, 0, 100); return `“We'd want to see the plan work first.” Translation: no. And now they know exactly how worried you are. Confidence ${Math.round(G.board.conf)}.`; } },
  ],
});
ev('boardfire', {
  w: 0, force: true, cd: 20,
  when: (G) => G.co.stage >= 3 && G.board.i + G.board.ind > G.board.f && G.board.conf < 18,
  title: 'Executive Session',
  text: (G) => `The board asks you to step out of the room. Twenty minutes later, your lead investor comes to find you. “We think the company needs a different kind of leader for the next phase.” There's a search firm already engaged.`,
  choices: [
    { l: 'Fight: demand 90 days and present a turnaround plan.', r: (G) => { if (chance(G, 0.15 + G.f.skills.lead * 0.04 + G.f.skills.raise * 0.02)) { G.board.conf = 40; return `You give the speech of your life. They give you one quarter. The clock is loud.`; } endRun(G, 'fired', { text: `The vote was 3–${G.board.f}. Your badge stops working on Friday. The press release thanks you for your “vision in the early years.”` }); return 'It was never really a negotiation.'; } },
    { l: 'Negotiate a graceful exit to Executive Chairman.', r: (G) => { endRun(G, 'fired', { text: `You keep a board seat and your vested shares. The new CEO has an MBA and a five-year plan. You have a lot of free time.` }); return 'You sign the transition agreement.'; } },
  ],
});
ev('taxbill', {
  w: 2, cd: 60,
  when: (G) => G.b.mrr > 5000 && !hasExec(G, 'cfo'),
  setup: (G) => ({ amt: Math.round((G.b.mrr * rf(G, 0.6, 1.4)) / 100) * 100 }),
  title: 'A Letter From The State',
  text: (G, d) => `Turns out you owed sales tax in eleven states. Nobody was tracking it. The letter says ${money(d.amt)}, including penalties.`,
  choices: [
    { l: 'Pay it and hire a bookkeeper.', r: (G, d) => { addCash(G, -d.amt * 1.1); return `Paid. Boring problems are still problems.`; } },
    { l: 'Fight the penalties.', r: (G, d) => { if (chance(G, 0.5)) { addCash(G, -d.amt * 0.55); return `Your accountant gets the penalties waived. You pay ${money(d.amt * 0.55)}.`; } addCash(G, -d.amt * 1.35); return `The state is unmoved, and now there are accountant fees too. ${money(d.amt * 1.35)}.`; } },
  ],
});
ev('troll', {
  w: 1, cd: 100,
  when: (G) => G.co.stage >= 2 && G.b.mrr > 20000,
  title: 'The Patent Troll',
  text: (G) => `A firm called “${pick(G, ['Innovatech Holdings LLC', 'Global IP Ventures', 'Texas Data Systems'])}” claims your product infringes their patent on “${pick(G, ['displaying information on a screen', 'a method for user login', 'sending notifications via network'])}.” They'll license it to you for a mere $60k.`,
  choices: [
    { l: 'Pay the toll. Cheaper than fighting.', r: (G) => { addCash(G, -60000); return `$60k to make a parasite go away. You feel dirty.`; } },
    { l: 'Fight them publicly.', r: (G) => { if (chance(G, 0.65)) { addCash(G, -45000); rep(G, 5); brand(G, 25); return `You publish their letter. The internet does the rest. They drop it after $45k of your legal fees — and you're a minor folk hero.`; } addCash(G, -180000); return `They don't back down. $180k in legal fees before it's dismissed.`; } },
    { l: 'Ignore the letter.', r: (G) => { if (chance(G, 0.5)) return `They never follow up. Trolls prefer easy marks.`; later(G, 10, 'cash', { amt: -110000, why: 'Patent suit settlement' }); return `Nothing happens. For now.`; } },
  ],
});
ev('bankrun', {
  w: 1, once: true,
  when: (G) => G.co.cash > 300000 && G.clim.v < 0,
  title: 'Bank Run',
  text: (G) => `Group chats are melting down: the bank where you keep all your money — the one every startup uses — is rumored to be insolvent. Founders are posting screenshots of wire confirmations. Your payroll runs Friday.`,
  choices: [
    { l: 'Wire everything out. Now.', r: (G) => { focusPenalty(G, 1); return `Four hours on hold, but the wire goes through. By evening the bank's site is down. You sleep fine. (−1 focus next week)`; } },
    { l: 'Don\'t panic. Banks don\'t just fail.', r: (G) => { if (chance(G, 0.45)) { G.flags.frozen = G.week + 3; G.flags.frozenAmt = G.co.cash * 0.9; G.co.cash *= 0.1; morale(G, -8); return `They do, actually. 90% of your cash is frozen for three weeks while regulators sort it out. Payroll is Friday.`; } return `The rumors fade by Monday. Your more nervous friends feel silly.`; } },
  ],
});
ev('secondary', {
  w: 2, cd: 50,
  when: (G) => G.co.stage >= 4 && G.cap.founder > 8,
  setup: (G) => ({ amt: Math.round((valuation(G) * (G.cap.founder / 100) * 0.1 * 0.8) / 1e4) * 1e4 }),
  title: 'Taking Chips Off The Table',
  text: (G, d) => `A growth investor offers to buy 10% of your personal shares in a secondary sale: ${money(d.amt)}, to you, in cash. You've been paying yourself ${money(G.f.salary)} for years. Your net worth is entirely on paper.`,
  choices: [
    { l: 'Sell. Life is short.', r: (G, d) => { const sold = G.cap.founder * 0.1; G.cap.founder -= sold; G.cap.inv.push({ id: 0, name: 'Secondary buyer', pct: sold, amount: d.amt, pref: 0, part: false, round: 'Secondary' }); G.f.savings += d.amt; energy(G, 15); G.board.conf -= 3; return `${money(d.amt)} lands in your personal account. You pay off your parents' house. You sleep better than you have in years.`; } },
    { l: 'Hold. I believe in the upside.', r: (G) => { G.board.conf += 3; return `Diamond hands. Your board notes the conviction.`; } },
  ],
});
ev('venturedebt', {
  w: 2, cd: 60,
  when: (G) => G.co.stage >= 3 && !G.co.debtPay && G.b.mrr > 60000,
  setup: (G) => ({ amt: Math.round((G.b.mrr * 6) / 1e5) * 1e5 }),
  title: 'Venture Debt',
  text: (G, d) => `A lender pitches you: ${money(d.amt)} in venture debt. No dilution. You repay ${money(d.amt * 1.2)} in all — ${money((d.amt * 1.2) / 36)} a month for 3 years, starting now. “It's basically free runway.” (It is not free.)`,
  choices: [
    { l: 'Take the debt.', r: (G, d) => { addCash(G, d.amt); G.co.debtPay = (d.amt * 1.2) / 156; G.co.debtUntil = G.week + 156; return `+${money(d.amt)}. Repayment: ${money(G.co.debtPay * 4.33)}/month for 3 years. No dilution — as long as you can pay.`; } },
    { l: 'No thanks.', r: () => `Debt and startups: a classic way to turn a bad quarter into a dead company.` },
  ],
});
ev('deadbeat', {
  w: 2, cd: 50,
  when: (G) => G.b.mrr > 8000 && G.co.sector !== 'consumer',
  setup: (G) => { const n = Math.max(1, Math.round(G.b.cust * rf(G, 0.02, 0.05))); return { c: custName(G), n, amt: Math.round(G.b.price * n * 3) }; },
  title: 'Net-Never',
  text: (G, d) => `${d.c}${d.n > 1 ? ` and ${d.n - 1} other account${d.n > 2 ? 's' : ''} are` : ' is'} 90 days late on ${money(d.amt)} of invoices. Accounts-payable has stopped answering emails.`,
  choices: [
    { l: 'Chase it personally.', r: (G, d) => { focusPenalty(G, 1); if (chance(G, 0.6)) { return `Fourteen calls later, you reach a human. The check arrives. (−1 focus next week)`; } addCash(G, -d.amt); return `They were quietly going bankrupt. The money is gone. (−${money(d.amt)}, −1 focus next week)`; } },
    { l: 'Write it off.', r: (G, d) => { addCash(G, -d.amt); return `−${money(d.amt)}. Lesson: get paid up front.`; } },
  ],
});

// ───────────────────────── founder ─────────────────────────
ev('burnoutwarn', {
  w: 0, force: true, cd: 12,
  when: (G) => G.f.energy < 14 && (G.f.lowWeeks || 0) >= 2,
  title: 'The Wall',
  text: (G) => `You read the same email four times. Your hands are shaking a little — is that new? Your ${pick(G, ['doctor', 'partner', 'cofounder', 'oldest friend'])} looks at you and says: “You need to stop. Not slow down. Stop.”`,
  choices: [
    { l: 'Take two full weeks off. Phone in a drawer.', r: (G) => { G.flags.vacation = 2; G.f.energy = 55; G.f.lowWeeks = 0; return `You hand over the keys and disappear. (You'll have no focus for 2 weeks — the company runs without you.)`; } },
    { l: 'Cut to half-time for a month.', r: (G) => { G.flags.halfTime = G.week + 4; energy(G, 20); G.f.lowWeeks = 0; return `A compromise with your own body. (Max 2 focus/week for 4 weeks.)`; } },
    { l: 'Push through. Sleep is for the funded.', r: (G) => { if (chance(G, 0.4)) { G.flags.vacation = 4; G.f.energy = 30; G.f.health = (G.f.health || 0) + 1; morale(G, -5); if (G.f.health >= 2) { endRun(G, 'burnout', { text: `The second collapse was worse than the first. Your doctor used the phrase “permanent damage.” You step down. The company goes on, or doesn't, without you.` }); return 'Your body makes the decision for you.'; } return `You collapse in the middle of a meeting. The ER doctor is unimpressed with your explanation. Four weeks of forced rest.`; } energy(G, 6); return `Somehow, you're still standing. Somehow.`; } },
  ],
});
ev('relationship', {
  w: 2, cd: 30,
  when: (G) => (G.f.grind || 0) >= 10,
  title: 'The Other Life',
  text: (G) => `“Do you know what day it is?” Your partner is standing in the doorway. You look up from the laptop. It's their birthday. It was their birthday. It's 11:40 PM.`,
  choices: [
    { l: 'Close the laptop. Take the weekend. Really be there.', r: (G) => { energy(G, 16); focusPenalty(G, 1); G.f.grind = 0; return `You remember there's a whole person here who loved you before any of this. (+energy, −1 focus next week)`; } },
    { l: 'Apologize, promise it will change after the launch.', r: (G) => { G.f.grind = 4; G.flags.promises = (G.flags.promises || 0) + 1; if (G.flags.promises >= 3) { energy(G, -25); G.flags.promises = 0; return `“You said that last time. And the time before.” They're staying at their sister's for a while. (−25 energy)`; } return `They've heard it before. They want to believe you.`; } },
    { l: '“This is what it takes.”', r: (G) => { energy(G, -12); G.f.grind = 0; return `They don't slam the door. That's worse.`; } },
  ],
});
ev('imposter', {
  w: 2, cd: 30,
  when: (G) => G.week > 6,
  title: '3 AM',
  text: (G) => `You're awake again. The thought loop: ${pick(G, ['everyone is going to find out you have no idea what you\'re doing', 'the competitor\'s founder went to a better school and has more funding', 'you\'re wasting the best years of your life', G.team.length ? 'your employees trusted you with their careers' : 'everyone you used to work with just got promoted'])}. The ceiling offers no counterargument.`,
  choices: [
    { l: 'Text a founder friend who\'s been there.', r: (G) => { energy(G, 8); G.p.insight += 1; focusPenalty(G, 1); return `They reply in two minutes: “lol same. every week. coffee tomorrow?” Coffee becomes lunch becomes most of the day. It helps more than it should. (+energy, −1 focus next week)`; } },
    { l: 'Write it all down, then sleep.', r: (G) => { energy(G, 5); return `On paper, the fears look smaller. A few are even to-do items.`; } },
    { l: 'Get up and work.', r: (G) => { energy(G, -6); G.p.built += 4; return `You ship a small fix at 4:30 AM. Tomorrow is going to hurt.`; } },
  ],
});
ev('wedding', {
  w: 1, cd: 80,
  when: (G) => G.week > 12,
  title: 'Save The Date',
  text: (G) => `Your best friend's wedding is next weekend, across the country. It's also ${G.raise ? 'the middle of your fundraise' : G.p.launched ? 'a critical week for the product' : 'crunch time on the MVP'}. You're supposed to give a speech.`,
  choices: [
    { l: 'Go. Give the speech. Dance badly.', r: (G) => { energy(G, 20); focusPenalty(G, 2); return `For three days you're just a person. The speech kills. (+energy, −2 focus next week)`; } },
    { l: 'Fly in and out same day.', r: (G) => { energy(G, 4); focusPenalty(G, 1); return `You give the speech with one eye on Slack. They notice. They forgive you. (−1 focus next week)`; } },
    { l: 'Send a gift and an apology.', r: (G) => { energy(G, -8); return `The gift is expensive. The photos, when they come, are hard to look at.`; } },
  ],
});
ev('savingslow', {
  w: 0, force: true, cd: 20,
  when: (G) => G.f.savings < G.f.living * 5 && G.f.salary < G.f.living * 52,
  title: 'Personally Broke',
  text: (G) => `Your personal account: ${money(G.f.savings)}. Rent is due. You've been paying yourself ${G.f.salary ? money(G.f.salary) + '/yr' : 'nothing'} while living costs run ${money(G.f.living * 52)}/yr.`,
  choices: [
    { l: 'Pay yourself a living wage from the company.', if: (G) => G.co.cash > G.f.living * 20, r: (G) => { G.f.salary = Math.ceil((G.f.living * 52) / 5000) * 5000; return `Founder salary set to ${money(G.f.salary)}/yr. Investors expect this, honestly.`; } },
    { l: 'Credit cards. It\'s only money.', r: (G) => { G.f.savings += 25000; G.f.ccDebt = (G.f.ccDebt || 0) + 25000; G.f.living += 120; return `$25k of new credit at 24% APR. Future You will deal with that.`; } },
    { l: 'Move somewhere cheaper. Sell the car.', r: (G) => { G.f.living = Math.round(G.f.living * 0.6); G.f.savings += 8000; energy(G, -8); return `A smaller room, a longer commute, a mattress on the floor. Living costs now ${money(G.f.living)}/week.`; } },
  ],
});
ev('accelresult', {
  w: 0,
  title: `${MEDIA.accel} Interview`,
  text: (G) => `Ten minutes. Four partners. Rapid-fire questions. “Who's using it?” “Why you?” “What do you know that nobody else does?” You walk out with no idea how it went.\n\nThat evening, a call from an unknown number: “We'd like to fund ${G.co.name}. $150k for 7%. The batch starts Monday.”`,
  choices: [
    { l: 'Accept! Join the batch.', r: (G) => { dilute(G, 0.07); G.cap.inv.push({ id: 0, name: MEDIA.accel, pct: 7, amount: 150000, pref: 1, part: false, round: 'Accelerator', safe: true }); addCash(G, 150000); G.st.raised += 150000; if (G.co.stage < 1) G.co.stage = 1; G.co.lastPost = Math.max(G.co.lastPost || 0, 2.14e6); G.co.lastRoundWeek = G.week; G.flags.accel = G.week + 12; later(G, 12, 'ev', { id: 'demoday' }); rep(G, 8); energy(G, 10); news(G, `${G.co.name} accepted into ${MEDIA.accel} accelerator`); return `You're in. 12 weeks of weekly office hours (bonus insight every week), then Demo Day in front of a thousand investors.`; } },
    { l: 'Decline. 7% is too expensive.', r: (G) => { rep(G, 1); return `They're surprised. Nobody says no. You hope you're right.`; } },
  ],
});
ev('demoday', {
  w: 0,
  title: 'Demo Day',
  text: (G) => `Two minutes on stage. A thousand investors in the room, phones out. Your slides: one number, one graph, one sentence.\nYour MRR: ${money(G.b.mrr)}. Growth: ${growthMo(G).toFixed(0)}%/mo.`,
  choices: [
    { l: 'Lead with the growth graph.', r: (G) => demoDay(G, growthMo(G) > 15 ? 1.3 : 0.8) },
    { l: 'Lead with the vision.', r: (G) => demoDay(G, 0.85 + G.f.skills.raise * 0.05) },
    { l: 'Lead with a live demo.', r: (G) => demoDay(G, chance(G, 0.3 + G.p.quality / 150) ? 1.35 : 0.6) },
  ],
});
function demoDay(G, mult) {
  const n = Math.round(clamp((3 + G.f.skills.raise * 0.5) * mult, 1, 10));
  let c = 0;
  for (const i of G.inv) if (!i.warm && c < n && (i.type === 'angel' || i.type === 'seed')) (i.warm = true), c++;
  G.flags.deckPrep = 6;
  G.flags.raiseCooldown = 0;
  brand(G, 20);
  rep(G, 4);
  return mult >= 1 ? `The room actually gasps at the graph. You're mobbed afterward. ${c} investors want meetings — all warm intros now. Strike while it's hot: 'raise seed'.` : `Solid, not spectacular. ${c} investors ask for a follow-up. Warm intros beat cold ones: 'raise seed'.`;
}
ev('ipoday', {
  w: 0,
  title: 'Pricing Night',
  text: (G, d) => `The bankers call at 9 PM. The book is ${d.hot ? 'eight times oversubscribed' : 'covered, barely'}. They propose pricing at a ${money(d.cap)} market cap.\nTomorrow morning you ring the bell.`,
  choices: [
    { l: 'Ring the bell.', r: (G, d) => { endRun(G, 'ipo', { price: d.cap, text: `Confetti. Your parents are on the balcony of the exchange. The ticker scrolls past with your company's name on it. ${G.team.length} people are refreshing their brokerage apps.\nYou built this from nothing in ${(G.week / 52).toFixed(1)} years.` }); return 'DING DING DING.'; } },
    { l: 'Pull the IPO. Stay private.', r: (G) => { G.flags.ipoPrep = null; G.board.conf -= 20; return `The bankers are apoplectic. The board is... concerned. But the company is still yours.`; } },
  ],
});


ev('payroll', {
  w: 0,
  title: 'Payroll Is Friday',
  text: (G) => `The company account is ${money(G.co.cash)}. ${G.team.length ? `Payroll for ${G.team.length} people runs Friday.` : 'The bills are due.'} There is no more runway. This is the conversation every founder dreads having with themselves.`,
  choices: [
    { l: (G) => `Wire in your personal savings (${money(Math.max(0, G.f.savings))}).`, if: (G) => G.f.savings > 2000, r: (G) => { const need = Math.min(G.f.savings, -G.co.cash + netBurnW(G) * 6); G.f.savings -= need; addCash(G, need); return `You move ${money(need)} from your own account. Your ${pick(G, ['partner', 'accountant', 'mother'])} must never know. It buys a few weeks.`; } },
    { l: 'Ask the team to defer salaries for six weeks.', if: (G) => G.team.length > 0 && !G.flags.deferred, r: (G) => { G.flags.deferred = true; const amt = (G.team.reduce((a, e) => a + e.salary, 0) * 1.2 / 52) * 6; addCash(G, amt - Math.min(0, G.co.cash)); morale(G, -22); const leavers = G.team.filter((e) => !e.traits.includes('loyal') && !e.traits.includes('missionary') && chance(G, 0.3)); for (const e of leavers) removeEmployee(G, e); return `You tell them the truth. ${leavers.length ? leavers.length + ' walk out. The rest' : 'Everyone'} agree${leavers.length ? '' : 's'} to defer. You have about six weeks to make it worth their faith.`; } },
    { l: 'Emergency layoffs — cut to the bone.', if: (G) => G.team.length >= 2, r: (G) => { const n = Math.ceil(G.team.length * 0.6); const sorted = G.team.slice().sort((a, b) => a.skill - b.skill).slice(0, n); for (const e of sorted) removeEmployee(G, e); G.st.layoffs = (G.st.layoffs || 0) + 1; G.flags.layoffWeek = G.week; morale(G, -20); if (G.co.cash < 0) G.co.cash = Math.min(0, G.co.cash) + netBurnW(G) * 0 ; G.b.ads = 0; G.co.cash = Math.max(G.co.cash, 1000); return `${n} people gone in one afternoon, no severance — there's nothing to pay it with. Ads off. What's left is a skeleton crew and a pulse.`; } },
    { l: 'It\'s over. Shut it down.', r: (G) => { endRun(G, 'bankrupt', { text: `You call it. The last all-hands is short. Somebody says thank you, and means it.` }); return 'You write the email.'; } },
  ],
});
ev('cofmeet', {
  w: 0,
  setup: (G) => ({ name: personName(G), skill: ri(G, 5, 9), tech: G.f.skills.tech < 5 }),
  title: 'A Potential Cofounder',
  text: (G, d) => `${d.name} is a ${d.tech ? 'staff engineer who has been building side projects in your exact space' : 'former head of sales who knows every buyer in your market'} (skill ${d.skill}). Three hours of conversation feel like twenty minutes. “I've been waiting for an idea like this. I want in — as a cofounder, not an employee.”`,
  choices: [
    { l: 'Bring them on: 30% of the company, vesting over 4 years.', r: (G, d) => { dilute(G, 0.3); G.cap.cof = 30; G.cof = { name: d.name, role: d.tech ? 'tech' : 'biz', skill: d.skill, equity: 30, conviction: 78, salary: G.f.salary }; G.board.f = 2; return `You have a cofounder. The load just got lighter; the cap table just got heavier. You own ${G.cap.founder.toFixed(1)}%.`; } },
    { l: 'Offer 15%.', r: (G, d) => { if (chance(G, 0.45)) { dilute(G, 0.15); G.cap.cof = 15; G.cof = { name: d.name, role: d.tech ? 'tech' : 'biz', skill: d.skill, equity: 15, conviction: 62, salary: G.f.salary }; G.board.f = 2; return `They think about it overnight. “Okay. But I want it noted I'm worth more.” You own ${G.cap.founder.toFixed(1)}%.`; } return `“That's an employee grant, not a cofounder stake.” They pass.`; } },
    { l: 'Stay solo.', r: () => `You go home alone with your 100% conviction.` },
  ],
});

ev('zombie', {
  w: 0, cd: 26,
  title: 'The Update Nobody Wants To Write',
  text: (G) => `It has been ${G.week - (G.flags.flatSince || 0)} weeks since ${G.co.name} hit a new revenue high. Your investor update draft says “steady progress.” ${G.cap.inv.length ? G.cap.inv[0].name : 'Your first investor'} replies to the last one with a single line: “What's the plan?”\nYou took other people's money to find out if this works. Coasting on it isn't an answer.`,
  choices: [
    { l: 'Set a hard deadline: real growth in 20 weeks, or wind down.', r: (G) => { G.flags.flatSince = G.week - 10; morale(G, 4); energy(G, 6); if (G.cof) G.cof.conviction = clamp(G.cof.conviction + 8, 0, 100); return `You send the honest version. Two investors reply within the hour, offering intros. A deadline focuses everyone — including you.`; } },
    { l: 'Tell them the truth: this idea is not working. Explore a pivot.', r: (G) => { G.flags.pivotBonus = (G.flags.pivotBonus || 0) + 5; G.flags.flatSince = G.week - 5; rep(G, 2); return `“Appreciate the candor. Most founders hide for another year.” Your next pivot starts stronger (+5 fit) — 'pivot' when ready.`; } },
    { l: 'Return what is left and shut down gracefully.', r: (G) => { rep(G, 6); endRun(G, 'shutdown', { text: `You wire back what remains — more than most ever return. Three of your investors say the same thing, separately: “Call me first when you start the next one.”` }); return `You do the rare thing.`; } },
    { l: 'Keep sending “steady progress.”', r: (G) => { rep(G, -6); if (G.cof) G.cof.conviction = clamp(G.cof.conviction - 12, 0, 100); morale(G, -6); return `Nobody replies to the next update. Or the one after. Your reputation quietly takes the hit (−6), and the people around you can feel the drift.`; } },
  ],
});

// ───────────────────────── selection ─────────────────────────
export function eligible(G, e) {
  if (e.once && G.cd[e.id] != null) return false;
  if (G.cd[e.id] != null && G.week < G.cd[e.id]) return false;
  try {
    return !e.when || e.when(G);
  } catch (err) {
    return false;
  }
}
export function fireEvent(G, id, d) {
  const e = EVENTS[id];
  if (!e) return;
  const cnt = (G.evn = G.evn || {})[id] || 0;
  G.evn[id] = cnt + 1;
  // narrative events get rarer every time they repeat
  G.cd[id] = G.week + Math.round((e.cd || 40) * (e.force || e.w === 0 ? 1 : 1 + cnt * 1.2));
  const data = d && Object.keys(d).length ? d : e.setup ? e.setup(G) : {};
  queueEvent(G, id, data);
}
export function rollEvents(G) {
  // forced (state-driven) events first
  for (const e of Object.values(EVENTS)) {
    if (e.force && eligible(G, e) && !G.evq.some((q) => q.id === e.id)) {
      fireEvent(G, e.id);
      return;
    }
  }
  if (G.evq.length) return;
  if (G.week < 3) return;
  // any decision on the desk counts — story chains, staff proposals, plans — so a busy company is not buried in cards;
  // once those systems are running (after the first half year) the random deck itself slows down
  const sinceLast = G.week - Math.max(G.flags.lastEvent || 0, G.flags.lastCard || 0);
  const p = G.week > 26 ? (sinceLast >= 5 ? 0.7 : sinceLast >= 3 ? 0.35 : sinceLast >= 2 ? 0.12 : 0.04) : sinceLast >= 4 ? 0.85 : sinceLast >= 2 ? 0.45 : 0.2;
  if (!chance(G, p)) return;
  const at = G.evAt || (G.evAt = {});
  let pool = Object.values(EVENTS).filter((e) => e.w > 0 && eligible(G, e));
  const fresh = pool.filter((e) => G.week - (at[e.id] ?? -999) >= 45); // nothing twice within the same year
  if (fresh.length) pool = fresh;
  const e = weighted(G, pool, (x) => x.w / (1 + ((G.evn || {})[x.id] || 0) * 6));
  if (e) {
    at[e.id] = G.week;
    fireEvent(G, e.id);
    G.flags.lastEvent = G.week;
  }
}
export function currentEvent(G) {
  const q = G.evq[0];
  if (!q) return null;
  const e = EVENTS[q.id];
  if (!e) {
    G.evq.shift();
    return currentEvent(G);
  }
  // render once and cache, so the card reads the same every time it is shown
  if (!q.c) {
    const title = typeof e.title === 'function' ? e.title(G, q.d) : e.title;
    const text = typeof e.text === 'function' ? e.text(G, q.d) : e.text;
    const choices = e.choices.map((c, i) => ({ i, c })).filter(({ c }) => !c.if || c.if(G, q.d));
    q.c = { title, text, choices: choices.map(({ c }) => (typeof c.l === 'function' ? c.l(G, q.d) : c.l)), map: choices.map(({ i }) => i) };
  }
  return { id: q.id, ...q.c };
}
export function resolveEvent(G, n) {
  const cur = currentEvent(G);
  if (!cur) return say(G, 'Nothing to decide right now.'), false;
  if (isNaN(n) || n < 1 || n > cur.choices.length) return say(G, `Choose 1–${cur.choices.length}.`), false;
  const q = G.evq.shift();
  const e = EVENTS[q.id];
  const c = e.choices[cur.map[n - 1]];
  const res = c.r(G, q.d);
  say(G, `▸ ${cur.choices[n - 1]}`);
  if (res) say(G, res);
  G.st.decisions = (G.st.decisions || 0) + 1;
  return true;
}

// ───────────────────────── scale-stage dilemmas ─────────────────────────
ev('megarival', {
  w: 2, cd: 60,
  when: (G) => G.co.stage >= 2 && G.b.mrr > 60000 && G.rivals.some((r) => r.alive),
  setup: (G) => ({ r: (liveRival(G) || { name: 'a well-funded newcomer' }).name, amt: ri(G, 6, 15) * 1e7 }),
  title: 'The War Chest',
  text: (G, d) => `${MEDIA.pub} has the scoop before you finish your coffee: ${d.r} just raised ${money(d.amt)}. Their CEO's quote: “We intend to win this category.” Your best engineer got a recruiter email from them eleven minutes later.`,
  choices: [
    { l: 'Out-ship them. Six weeks of wartime roadmap.', r: (G, d) => { const r = G.rivals.find((x) => x.name === d.r); if (r) { r.str = clamp(r.str + 8, 0, 97); r.funding += d.amt; } fitChange(G, 2); debt(G, 8); morale(G, -5); energy(G, -10); return `The team rallies. You ship more in six weeks than in the last quarter — and the codebase and the people both show it. (${d.r} still got stronger, but so did you.)`; } },
    { l: 'Lock customers in: annual contracts at 10% off.', r: (G, d) => { const r = G.rivals.find((x) => x.name === d.r); if (r) { r.str = clamp(r.str + 12, 0, 97); r.funding += d.amt; } G.b.price = Math.round(G.b.price * 0.94 * 100) / 100; G.m.churn *= 0.88; recalcMrr(G); return `Two thirds of your base signs for a year. Price realization drops ~6%, but their sales team is now calling people who can't switch.`; } },
    { l: 'Ignore it. Money is not a product.', r: (G, d) => { const r = G.rivals.find((x) => x.name === d.r); if (r) { r.str = clamp(r.str + 15, 0, 97); r.funding += d.amt; } if (effFit(G) > 62) { brand(G, 5); return `You tell the team: “They have to spend it somewhere. Usually on billboards.” Customers who love you don't leave for a press release.`; } losePct(G, 0.05); return `They spend it on your customers: free migrations, 50% off for a year. 5% of your base takes the deal.`; } },
  ],
});
ev('reorg', {
  w: 2, cd: 70,
  // past twenty people the scaling wall takes over ('reorg' as a command)
  when: (G) => G.team.length >= 12 && G.team.length < 20,
  title: 'Growing Pains',
  text: (G) => `Three different people asked this week who their manager is. Two teams built the same thing. The all-hands ran 40 minutes over and decided nothing. ${G.team.length} people is not a bigger startup — it is a different company.`,
  choices: [
    { l: 'Reorganize: real teams, real managers, written goals.', r: (G) => { addCash(G, -G.team.length * 1500); G.flags.buildPenalty = 0.7; G.flags.buildPenaltyWeeks = 3; morale(G, -3); later(G, 5, 'note', { text: 'The reorg has settled. People know what they own; decisions that took a week take a day.', morale: 9 }); return `Three weeks of calendar chaos, awkward 1:1s and new titles. Output dips while everyone finds their seat.`; } },
    { l: 'Stay flat. Process is how startups die.', r: (G) => { morale(G, -4); if (chance(G, 0.4) && G.team.length) { const e = G.team.slice().sort((a, b) => b.skill - a.skill)[0]; removeEmployee(G, e); return `You keep the magic — and the confusion. ${e.name}, one of your best, quits: “I spend all day figuring out who decides.”`; } return `The early crew loves it. The newer people keep asking who decides. You do. All of it. Still.`; } },
    { l: 'Bring in an experienced operator.', r: (G) => { if (!hasExec(G, 'coo')) { const c = genCand(G, 'coo'); c.skill = Math.max(c.skill, 7); c.shown = c.skill; c.interviewed = true; G.cands.push(c); return `Your network surfaces ${c.name}, who has scaled a company through exactly this. They're in 'cands' — expensive, and worth a real conversation.`; } morale(G, 4); return `Your COO takes it on: an org chart by Friday, and nobody cries. (+morale)`; } },
  ],
});
ev('hitpiece', {
  w: 1, cd: 90,
  when: (G) => G.b.mrr > 80000 && G.team.length >= 10,
  title: 'The Hit Piece',
  text: (G) => `A reporter from ${MEDIA.pub} emails at 6:40 PM: “We're publishing a story about ${G.co.name} tomorrow. Former employees describe ${avgMorale(G) < 55 ? 'a culture of burnout and broken promises' : 'aggressive sales tactics and a founder who can\'t take no'}. Comment by 9 AM?”`,
  choices: [
    { l: 'Get on the phone. Answer everything honestly.', r: (G) => { brand(G, -4); rep(G, 2); morale(G, 2); return `The piece runs, but with your side in it — and one line about “a founder who picked up the phone.” It stings for a week. The team notices you didn't hide.`; } },
    { l: 'Lawyers. Threaten, deny, delay.', r: (G) => { addCash(G, -40000); if (chance(G, 0.5)) { brand(G, -14); losePct(G, 0.03); morale(G, -5); return `It runs anyway, now with the headline “…and Its Lawyers.” Screenshots of the legal letter get more shares than the story.`; } return `The story quietly loses its place in the queue. $40k well spent, you tell yourself.`; } },
    { l: 'No comment. This too shall pass.', r: (G) => { brand(G, -9); morale(G, -4); return `It runs unanswered. Candidates bring it up in interviews for months.`; } },
  ],
});
ev('renewals', {
  w: 2, cd: 52,
  when: (G) => G.p.launched && G.week - G.p.launchWeek > 50 && G.b.cust > 150 && G.co.sector !== 'consumer',
  setup: (G) => ({ n: Math.round(G.b.cust * rf(G, 0.12, 0.2)) }),
  title: 'Renewal Season',
  text: (G, d) => `${d.n} of your earliest customers come up for renewal this month. Some of them signed when the product was half of what it is now. Some of them haven't logged in since.`,
  choices: [
    { l: 'Founder-led renewal tour. Call the big ones yourself.', r: (G, d) => { focusPenalty(G, 2); const lost = Math.round(d.n * 0.04); loseCust(G, lost); G.b.price = Math.round(G.b.price * 1.02 * 100) / 100; recalcMrr(G); G.p.insight += 3; xp(G, 'sales', 2); return `Forty calls. You lose ${lost}, upsell a dozen, and learn more about your product than in a quarter of dashboards. (−2 focus next week)`; } },
    { l: 'Loyalty discount: renew now, 10% off.', r: (G, d) => { const lost = Math.round(d.n * 0.02); loseCust(G, lost); G.b.price = Math.round(G.b.price * 0.97 * 100) / 100; recalcMrr(G); return `Almost everyone takes it. Renewal rate looks great on the board slide; net revenue retention, less so.`; } },
    { l: 'Let customer success run the playbook.', r: (G, d) => { const cs = dept(G, 'support').length; const p = clamp(0.3 - cs * 0.04 - (effFit(G) - 50) * 0.004, 0.05, 0.4); const lost = Math.round(d.n * p); loseCust(G, lost); recalcMrr(G); return cs >= 3 ? `Your CS team handles it like professionals. ${lost} don't renew; the rest never needed you in the room.` : `Renewal emails go out from a no-reply address. ${lost} customers quietly let it lapse. (A real customer-success team would have caught most of these.)`; } },
  ],
});
ev('execquit', {
  w: 2, cd: 60,
  when: (G) => G.team.some((e) => ROLES[e.role].exec && G.week - e.joined > 20),
  setup: (G) => { const e = pick(G, G.team.filter((x) => ROLES[x.role].exec && G.week - x.joined > 20)); return { id: e.id, co: bigco(G) }; },
  title: 'The Resignation Letter',
  text: (G, d) => { const e = emp(G, d.id); if (!e) return 'The moment has passed.'; return `${e.name}, your ${ROLES[e.role].name}, asks for ten minutes and closes the door. “I've been offered the CEO job at a ${d.co} spin-out. I haven't said yes.” A pause. “I haven't said no.”`; },
  choices: [
    { l: 'Fight for them: equity refresh and a bigger mandate.', r: (G, d) => { const e = emp(G, d.id); if (!e) return 'Nothing to do.'; dilute(G, 0.008); e.morale = clamp(e.morale + 20, 0, 100); if (chance(G, 0.7)) return `${first(e.name)} stays. It cost 0.8% of the company and one honest conversation about what they actually want.`; removeEmployee(G, e); morale(G, -4); return `They take the refresh under advisement — and the CEO job by Friday. Some doors only open once.`; } },
    { l: 'Let them go with grace. Promote from within.', r: (G, d) => { const e = emp(G, d.id); if (!e) return 'Nothing to do.'; const role = e.role, sk = e.skill; removeEmployee(G, e); const c = genCand(G, role); c.skill = clamp(sk - 2, 3, 9); c.shown = c.skill; c.traits = ['loyal']; c.seen = ['loyal']; addEmployee(G, c, Math.round(ROLES[role].salary * 0.75), 0.3); morale(G, 2); return `You throw them a real send-off. ${c.name} steps up — greener, cheaper, and visibly thrilled. The team sees that people grow here.`; } },
    { l: '“Then go.” Loyalty is the job.', r: (G, d) => { const e = emp(G, d.id); if (!e) return 'Nothing to do.'; removeEmployee(G, e); morale(G, -7); rep(G, -1); return `${first(e.name)} is gone by Friday, and takes two people along within the quarter. The story of how you handled it travels.`; } },
  ],
});
ev('austerity', {
  w: 3, cd: 50,
  when: (G) => G.clim.v < -0.35 && G.team.length >= 8 && runwayWeeks(G) < 48 && G.st.raised && !(G.crx && G.crx.on && G.crx.on.k === 'downturn'),
  title: 'The Spreadsheet',
  text: (G) => `The funding market is frozen and your runway is ${Math.round(runwayWeeks(G) / 4.33)} months. Your ${hasExec(G, 'cfo') ? 'CFO' : 'spreadsheet'} shows three scenarios. In two of them, you are writing a very different email in the spring.`,
  choices: [
    { l: 'Cut deep, once: lay off the bottom 20%.', r: (G) => { const n = Math.max(1, Math.round(G.team.length * 0.2)); const out = G.team.slice().sort((a, b) => a.skill * (0.5 + a.morale / 100) - b.skill * (0.5 + b.morale / 100)).slice(0, n); for (const e of out) removeEmployee(G, e); addCash(G, -n * 12000); morale(G, -10); G.board.conf = clamp((G.board.conf || 50) + 6, 0, 100); return `${n} people. You do every conversation yourself. Severance costs ${money(n * 12000)}; the burn drops for good. The office is very quiet.`; } },
    { l: 'Everyone takes a 15% pay cut, you take 50%.', r: (G) => { for (const e of G.team) e.salary = Math.round(e.salary * 0.85); G.f.salary = Math.round(G.f.salary * 0.5); morale(G, -6); const q = G.team.filter((e) => e.traits.includes('mercenary') || e.traits.includes('flight')); for (const e of q.slice(0, 2)) removeEmployee(G, e); return `Nobody is laid off. ${q.length ? Math.min(2, q.length) + ' of your more mercenary people leave anyway. ' : ''}The ones who stay remember that you went first.`; } },
    { l: 'Hold the line. Growth will fix it.', r: (G) => { G.board.conf = clamp((G.board.conf || 50) - 6, 0, 100); morale(G, 2); return `You tell the team the plan is the plan. The board asks you to “keep them closely updated,” which is investor for “we are worried.”`; } },
  ],
});
ev('keynote', {
  w: 2, cd: 70,
  when: (G) => G.p.launched && G.b.mrr > 40000,
  setup: (G) => ({ co: bigco(G) }),
  title: 'The Keynote',
  text: (G, d) => `${d.co}'s annual keynote. Slide 14: a free feature, bundled for all their customers, that does about 60% of what ${G.co.name} does. The demo gets applause. Your phone starts buzzing before the slide changes.`,
  choices: [
    { l: 'Go deeper where they are shallow: double down on your segment.', r: (G) => { fitChange(G, 2.5); losePct(G, 0.03); G.p.insight += 2; return `The casual 3% leave for “free.” The customers who actually need this get a product built only for them. Depth is a moat a bundle can't cross.`; } },
    { l: 'Integrate with them. Become the pro tier of their free one.', r: (G, d) => { addLeads(G, 60 * S(G).scale); G.m.leads *= 1.08; G.flags.platformDep = true; brand(G, 6); return `You ship a ${d.co} integration in three weeks and get listed in their marketplace. A new lead channel — on someone else's land.`; } },
    { l: 'Move upmarket, away from where they play.', r: (G) => { G.b.price = Math.round(G.b.price * 1.15 * 100) / 100; losePct(G, 0.07); recalcMrr(G); return `Price up 15%, small accounts churn, and the roadmap gets a lot more enterprise. Different game now.`; } },
  ],
});
ev('rewrite', {
  w: 2, cd: 80,
  when: (G) => G.p.debt > 42 && dept(G, 'eng').length >= 5,
  title: 'The Rewrite Debate',
  text: (G) => `${hasExec(G, 'cto') ? 'Your CTO' : first(bestEng(G).name)} puts it on the table: “Every feature takes three times longer than it should. We're at ${Math.round(G.p.debt)}% tech debt. I want to stop and rebuild the core.” Half the room nods. The sales side of the room does not.`,
  choices: [
    { l: 'Full rewrite. Ten weeks, feature freeze.', r: (G) => { G.flags.buildPenalty = 0.25; G.flags.buildPenaltyWeeks = 10; G.p.debt = Math.min(G.p.debt, 12); qual(G, 6); morale(G, 5, (e) => ROLES[e.role].dept === 'eng'); morale(G, -4, (e) => ROLES[e.role].dept === 'sales'); return `The roadmap goes dark for a quarter. Engineering is giddy; sales has nothing new to sell. Debt drops to ${Math.round(G.p.debt)}%.`; } },
    { l: 'Incremental: 30% of every sprint goes to cleanup.', r: (G) => { G.flags.buildPenalty = 0.7; G.flags.buildPenaltyWeeks = 8; debt(G, -16); return `Nobody is thrilled, which is how you know it's a compromise. Debt comes down steadily without stopping the line.`; } },
    { l: 'No. Customers don\'t pay for refactors.', r: (G) => { morale(G, -7, (e) => ROLES[e.role].dept === 'eng'); if (chance(G, 0.5)) later(G, ri(G, 3, 9), 'ev', { id: 'outage' }); return `The engineers go quiet in the way that precedes résumé updates. The system holds. For now.`; } },
  ],
});
ev('growthmandate', {
  w: 2, cd: 45,
  when: (G) => G.co.stage >= 3 && G.board.i > 0 && growthMo(G) < 5 && G.b.mrr > 50000,
  title: 'Grow Faster',
  text: (G) => `The board deck's growth slide gets a long silence. Your lead investor finally speaks: “${Math.round(growthMo(G))}% a month doesn't return the fund. What's the plan to get back to triple-triple-double?”`,
  choices: [
    { l: 'Commit: double go-to-market spend this quarter.', r: (G) => { G.b.ads = Math.round(Math.max(G.b.ads * 2, G.b.mrr * 0.06)); for (let k = 0; k < 3; k++) { const c = genCand(G, 'sales'); addEmployee(G, c, c.ask, c.askEq); } G.board.conf = clamp((G.board.conf || 50) + 8, 0, 100); return `Three sales hires start Monday and the ad budget doubles to ${money(G.b.ads)}/wk. The board is pleased. Your burn is not.`; } },
    { l: 'Push back: efficient growth, a path to profit.', r: (G) => { if (defaultAlive(G)) { G.board.conf = clamp((G.board.conf || 50) + 3, 0, 100); return `You walk them through the unit economics. Grudging respect: “Fine. Default alive is a strategy.”`; } G.board.conf = clamp((G.board.conf || 50) - 7, 0, 100); return `“Slow AND burning?” The meeting ends early. That is never good.`; } },
    { l: 'Promise the moon. Figure it out later.', r: (G) => { G.board.conf = clamp((G.board.conf || 50) + 4, 0, 100); later(G, 13, 'note', { text: 'The board remembers last quarter\'s growth promise. The number on the slide is not that number.', conf: growthMo(G) > 9 ? 0 : -14 }); return `You commit to a number you don't believe. Everyone nods. It's in the minutes now.`; } },
  ],
});
ev('intl', {
  w: 2, cd: 999, once: true,
  when: (G) => G.co.stage >= 3 && G.b.mrr > 150000,
  title: 'Going Global',
  text: (G) => `A fifth of your signups now come from outside your home market — with no local pricing, no local support and invoices in the wrong currency. ${hasExec(G, 'vpsales') ? 'Your VP Sales' : 'Your best rep'} wants to open a European office. Your ${hasExec(G, 'cfo') ? 'CFO' : 'bank balance'} has opinions.`,
  choices: [
    { l: 'Open the office: country manager, local team.', r: (G) => { addCash(G, -350000); G.m.tam *= 1.45; G.m.leads *= 1.1; for (let k = 0; k < 2; k++) { const c = genCand(G, 'sales'); addEmployee(G, c, c.ask, c.askEq); } morale(G, 2); return `$350k and four months later there is a ${G.co.name} sign on a door in another time zone. The market just got 45% bigger. So did the org chart.`; } },
    { l: 'Localize the product, sell remotely.', r: (G) => { addCash(G, -60000); G.m.tam *= 1.18; return `Currencies, languages, tax IDs. Unglamorous, cheap, and it works — up to a point. (market +18%)`; } },
    { l: 'Not yet. Win at home first.', r: (G) => { fitChange(G, 1); return `Focus. The international signups keep trickling in, unserved. Someone local will eventually notice that gap.`; } },
  ],
});
