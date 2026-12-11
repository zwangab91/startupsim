// DEFAULT ALIVE — open questions. Past the first year nobody brings the founder the real problems: they
// show up as a number that quietly gets worse. A case is one such problem: a hidden cause, four plausible
// explanations, exactly one true. You spend focus on three kinds of source — ask a person (often right,
// sometimes not, and people have reasons), read the records (never wrong, but they only rule things out),
// go and see for yourself (usually right, and it costs something else) — then commit to a fix with a real
// price. Right: the drag is gone and something lasting is gained. Wrong: the price is paid and the drag
// grows. Left alone, it breaks into the open with a concrete loss.
// State lives in G.cs; the weekly multipliers reach the engine through G.cz (read by mod() in core.js).
import { ROLES, ENT_NAMES, SMB_NAMES } from './data.js';
import { ri, pick, chance, clamp, money } from './util.js';
import { S, say, story, news, agendaAdd, agendaDrop, energy, xp, rep, brand, morale, avgMorale, addCash, dilute, loseCust, recalcMrr, costs, fmtCust, unitN } from './core.js';
import { removeEmployee, marketSalary } from './team.js';

// ───────────────────────── helpers ─────────────────────────
const first = (n) => String(n).split(' ')[0];
const r500 = (x) => Math.max(500, Math.round(x / 500) * 500);
// a named deal's buyer without the segment or location tag
const bare = (n) => String(n).split(' (')[0].split(' — ')[0];
const emp = (G, id) => G.team.find((e) => e.id === id) || null;
const isExec = (e) => !!ROLES[e.role].exec;
const dep = (e) => ROLES[e.role].dept;
const DEPT = { eng: 'engineering', sales: 'sales', marketing: 'marketing', support: 'customer success', ops: 'operations' };
const liveRival = (G) => G.rivals.filter((r) => r.alive).sort((a, b) => b.str - a.str)[0] || null;
const engs = (G) => G.team.filter((e) => e.role === 'eng').length;
const senior = (G, f = () => true) => G.team.filter(f).slice().sort((a, b) => a.joined - b.joined || b.skill - a.skill);
const best = (G, f = () => true) => G.team.filter(f).slice().sort((a, b) => b.skill - a.skill || a.joined - b.joined)[0] || null;
const cashFix = (G, c, lo = 4000, hi = 300000) => r500(clamp(G.b.mrr * c, lo, hi));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const ACC = { ask: 0.62, exec: 0.7, low: 0.45, see: 0.78 };
const LIFE = 8; // weeks from the symptom showing to the problem breaking into the open
const DATA_USES = 2;
const SEE_USES = 3;
// what a drag key means to the player
const KN = { build: 'engineering output', dealP: 'named-deal win rate', sell: 'sales conversion', out: 'output per person', cost: 'spending', leads: 'new leads', self: 'self-serve sign-ups', conv: 'conversion', wom: 'referrals' };

// ───────────────────────── the cases ─────────────────────────
// Each type: q (the question), ok(G) prerequisite, mk(G) names and suspects' people, drag(G) weekly multipliers,
// open(G,on) the opening line, pool(G,on) who can be asked, src {data, see, seeCost}, S[4] suspects, gain, brk(G,on).
// A suspect: n (label; {p} is its person), who (person key in mk), you (it is the founder), ask/see/data quotes,
// fix {l, kind, ...}. Quote placeholders: {p} the suspect's person, {rv} top rival, {co} you, {cust} a customer,
// {rep} your best rep, {cof} your cofounder, {m} a motive.
export const CASES = {};

CASES.slow = {
  q: 'Why does engineering ship less?',
  short: 'why engineering ships less',
  ok: (G) => engs(G) >= 4,
  mk: (G) => {
    const lead = senior(G, (e) => e.role === 'eng' && G.week - e.joined >= 6)[0] || senior(G, (e) => e.role === 'eng')[0];
    return { people: { lead: lead.id } };
  },
  drag: (G) => ({ build: 1 - ri(G, 15, 21) / 100 }),
  open: (G, on) => `Sprint after sprint, less ships: engineering output is down ${pc(on.cz.build)} since week ${on.since} and nobody has said why.`,
  pool: (G) => pref(G, (e) => dep(e) === 'eng'),
  src: { data: 'the commit and review logs', see: 'sit in on a week of stand-ups', seeCost: 'focus' },
  S: [
    {
      n: '{p} reviews every change', who: 'lead',
      ask: ['“Everything waits for {p}. I had a two-line fix sit for four days.”', '“Nobody merges without {p} signing off. That was fine at five engineers.”', '“Count the open pull requests with {p} as the only reviewer. I got to eleven.”'],
      see: ['Day three of stand-ups: five of seven updates end with “waiting on {p}”.', '{p} spends every stand-up promising reviews by lunch. Lunch comes twice.', 'You watch a finished feature sit in review from Monday to Thursday. The only name on it is {p}’s.'],
      data: ['The review logs: {p} approved about a fifth of last quarter’s merges, most within a day. Not the bottleneck.', 'Median time from “ready” to “merged” is under a day, and {p} is on fewer than a third of them. Reviews are not it.', 'The logs show five different people approving changes, {p} among them. Nobody is holding the gate.'],
      fix: { l: 'take {p} off review duty and give them a project of their own', kind: 'move', m: 15 },
    },
    {
      n: 'The two squads wait on each other',
      ask: ['“We finish our half and then wait a sprint for the other squad’s API.”', '“Half my tickets say ‘blocked by platform’. Platform’s tickets say ‘blocked by us’.”', '“Two teams, one codebase, and nobody knows who owns the seams.”'],
      see: ['Day two: both squads demo work that cannot ship until the other one finishes.', 'A planning meeting ends with “we’ll sync next week”. Nobody writes down who.', 'The same ticket bounces between two squad boards three times in one week.'],
      data: ['The ticket history: almost nothing is ever blocked on the other team. The squads ship on their own.', 'Cross-team dependencies last quarter: four, all closed within days. Not this.', 'The deploy log shows each squad shipping on its own schedule, no waiting. Ruled out.'],
      fix: { l: 'redraw the code ownership so each squad can ship alone', kind: 'slow', k: 0.7, w: 3 },
    },
    {
      n: 'On-call is eating the seniors',
      ask: ['“The seniors are on call every other week. The day after a page they are asleep or angry.”', '“Three pages a night last week. Guess who answers them: the people who know the system.”', '“Our best people fix production all day and build nothing.”'],
      see: ['Day four: the two most senior engineers miss stand-up. Both were up at 3am.', 'You count the updates: “was on call”, “was on call”, “incident follow-up”.', 'The best engineer in the room says “no progress, pager” and nobody even looks up.'],
      data: ['The pager history: eleven alerts in a month, spread over the whole team. On-call is not eating anybody.', 'The incident log is quiet: two pages last month, both at lunchtime. Ruled out.', 'On-call is shared by the whole team and pages have halved since spring. Not the cause.'],
      fix: { l: 'pay a contractor rotation to take first-line on-call', kind: 'cash', c: 0.12 },
    },
    {
      n: 'The roadmap changes every week: that is you', you: true,
      ask: ['“Honestly? Every Monday the priorities are different. We start things and never finish them.”', '“I’ve had four top priorities this month. All from you.”', '“We stop mid-sprint whenever a big customer calls you. That is every sprint.”'],
      see: ['You sit in on stand-up and hear your own name: “paused for the thing from Monday’s email”.', 'The sprint board has more cards under “parked” than under “done”. Every parked card was your idea.', 'An engineer shows you a half-built feature from three weeks ago: “you said to stop and do the other thing”.'],
      data: ['The planning docs: sprint goals held every week for two months. The roadmap is not moving under them.', 'Mid-sprint changes: one in the last ten sprints. You can rule yourself out, this once.', 'The ticket history shows almost nothing pulled mid-sprint. It is not roadmap churn.'],
      fix: { l: 'plan once a sprint and stop changing the roadmap mid-week', kind: 'focus', w: 4 },
    },
  ],
  gain: { cz: { build: 1.05 }, text: 'engineering output +5% for good' },
  brk: (G, on) => {
    const e = best(G, (x) => dep(x) === 'eng' && !isExec(x));
    if (e) removeEmployee(G, e);
    return `${e ? `${e.name} resigns. ` : ''}The exit interview says what nobody said to you: ${truthLine(G, on)}.${e ? ' The best engineer you had is gone.' : ''}`;
  },
};

CASES.lose = {
  q: 'Why do you keep losing to the same rival?',
  short: () => 'why you keep losing deals',
  ok: (G) => !!liveRival(G) && !!G.dl && G.dl.lost >= 3,
  mk: (G) => {
    const r = best(G, (e) => e.role === 'sales');
    return { people: {}, rep: r ? first(r.name) : 'your best rep', lost: G.dl.lost };
  },
  drag: (G) => ({ dealP: 1 - ri(G, 20, 27) / 100, sell: 0.9 }),
  open: (G, on) => `You keep losing to ${on.rv}: ${on.lost} named deals lost so far, your win rate on named deals is down ${pc(on.cz.dealP)} since week ${on.since}, and the loss notes just say “went with ${on.rv}”.`,
  pool: (G) => pref(G, (e) => ['sales', 'marketing', 'support'].includes(dep(e))),
  src: { data: 'the CRM notes and call recordings', see: 'mystery-shop {rv}: a friend poses as a buyer', seeCost: 'cash', seeC: 0.02 },
  S: [
    {
      n: 'Their packaging and price',
      ask: ['“Every buyer has {rv}’s price sheet open on the call. Ours starts higher and makes them do maths.”', '“We lose in procurement, not in the demo. {rv} has a plan that fits under the sign-off limit.”', '“They love us until they see the quote.”'],
      see: ['{rv}’s rep sends your shopper a one-page price with a plan under most sign-off limits.', 'Your shopper gets {rv}’s quote within the hour: a third under yours, no seat minimum.', '{rv} opens with “no per-seat pricing”. Your shopper writes: “that line alone would have won it”.'],
      data: ['The CRM: in the lost deals price came up once in eleven calls. Buyers did not leave over money.', 'Lost-deal notes: several of the last losses were at a higher price than ours. Price is not it.', 'Discount requests in lost deals: almost none. Ruled out.'],
      fix: { l: 'launch a cheaper entry plan', kind: 'policy', p: 'price', x: 0.95, txt: 'about 5% off what every customer pays' },
    },
    {
      n: 'A missing integration',
      ask: ['“Every security questionnaire asks if it connects to what they already run. We say ‘on the roadmap’.”', '“{rv} plugs straight into their stack. We ask them to export spreadsheets.”', '“The IT person kills it, every time: ‘does it talk to our system?’”'],
      see: ['Your shopper asks {rv} about integrations. They demo one live in the first ten minutes.', '{rv}’s deck has one slide yours does not: a wall of logos it connects to.', 'The shopper’s notes: “they asked what we run today, then showed it working with it”.'],
      data: ['The call recordings: integrations came up twice in twenty lost calls, both times as a nice-to-have.', 'Security questionnaires in lost deals: all passed. Ruled out.', 'The CRM loss reasons never mention an integration. Not this.'],
      fix: { l: 'build the integration they keep asking about', kind: 'slow', k: 0.65, w: 3 },
    },
    {
      n: 'Their reference customers',
      ask: ['“Buyers ask who else like them uses us. We give two names; {rv} gives twenty.”', '“They call {rv}’s customers and hear ‘we love it’. They call ours and get voicemail.”', '“It comes down to ‘who in our industry uses you?’ We lose on that question.”'],
      see: ['Within a day {rv} puts your shopper on the phone with three customers in the same industry. All three rave.', '{rv}’s rep: “talk to anyone on this list”. The list is long and specific.', 'The shopper notices {rv} hardly sells at all. Their customers do it for them.'],
      data: ['Reference requests in lost deals: one. Nobody was asking.', 'The CRM: lost buyers never asked to speak to a customer. References are not it.', 'Win rate is the same with and without a reference call. Ruled out.'],
      fix: { l: 'a paid reference programme: case studies, a customer council, travel', kind: 'cash', c: 0.1 },
    },
    {
      n: 'Your own pitch', you: true,
      ask: ['“When you take the first call, the buyer hears forty minutes of vision. They wanted to talk about their problem.”', '“Can I be honest? Our pitch is about us. {rv}’s pitch is about them.”', '“The deals I run without you go better. I did not want to say it.”'],
      see: ['The shopper’s notes on {rv}: “they asked me twelve questions before showing anything”. You never ask any.', 'You play back your own last first call. You talked for thirty-one of forty minutes.', '{rv}’s rep spends the call on the buyer’s problem; yours spend it on your roadmap, the way you taught them.'],
      data: ['The recordings: lost calls and won calls sound the same. Not the pitch.', 'Deals you ran yourself win slightly more often than the rest. Ruled out.', 'Talk-time on lost calls is normal and buyers got their questions answered. Your pitch is fine.'],
      fix: { l: 'stop taking first calls; coach {rep} to run them instead', kind: 'focus', w: 4 },
    },
  ],
  gain: { cz: { dealP: 1.06 }, text: 'named-deal win rate +6% for good' },
  brk: (G, on) => {
    const big = G.dl && G.dl.big && G.dl.big.length ? bare(G.dl.big[0].n) : pick(G, ENT_NAMES);
    const m0 = G.b.mrr;
    const n = loseCust(G, Math.min(G.b.cust * 0.4, Math.max(1, Math.ceil(G.b.cust * 0.035))));
    recalcMrr(G);
    const r = G.rivals.find((x) => x.name === on.rv);
    if (r) r.str = clamp(r.str + 4, 5, 97);
    return `${big} moves to ${on.rv} (−${fmtCust(G, n)} ${unitN(G, n)}, −${money(m0 - G.b.mrr)} MRR). Their new head of operations tells your rep why, word for word: ${truthLine(G, on)}. ${on.rv} puts the logo on its homepage.`;
  },
};

CASES.quit = {
  q: 'Why are good people getting ready to leave?',
  short: 'why good people want to leave',
  ok: (G) => G.team.length >= 10,
  mk: (G) => {
    const ex = G.team.filter((e) => isExec(e) && e.role !== 'cfo');
    const mgr = ex.length ? pick(G, ex) : senior(G, (e) => e.skill >= 5)[0] || senior(G)[0];
    const ix = senior(G).indexOf(mgr);
    return { people: { mgr: mgr.id }, m0: avgMorale(G) || 70, motive: [ix === 0 && G.cof ? ', your cofounder {cof}’s first hire' : ix >= 0 && ix < 3 ? ', one of your first three hires' : '', '', '', ''] };
  },
  drag: () => ({ out: 0.92 }),
  open: (G, on) => `Good people are getting restless: morale is down ${Math.max(1, Math.round(on.m0 - (avgMorale(G) || on.m0)))} points since week ${on.since}, two of your best asked a friend for references, and nobody will tell you why.`,
  pool: (G) => pref(G, (e) => !isExec(e)),
  src: { data: 'the exit interviews and the HR file', see: 'hold skip-level lunches with three teams', seeCost: 'morale' },
  S: [
    {
      n: '{p} as a lead{m}', who: 'mgr',
      ask: ['“People don’t leave the company. They leave {p}.”', '“{p} takes the credit in the room and hands out the blame in private.”', '“I asked to move teams twice. Both times {p} heard about it first.”'],
      see: ['At the skip-level lunch nobody says a word until you mention {p}. Then everybody does.', 'Three people from {p}’s team ask, separately, whether they could report to someone else.', 'The table goes quiet when {p} walks past the window.'],
      data: ['The HR file: departures are spread evenly across teams, and {p}’s team is the most stable. Ruled out.', 'Exit interviews mention {p} once in a year, kindly. Not this.', 'Transfer requests out of {p}’s team: none. Not {p}.'],
      fix: { l: 'let {p} go', kind: 'fire' },
    },
    {
      n: 'Pay is under market',
      ask: ['“A recruiter offered me 30% more for the same job. I said no. This time.”', '“Nobody has had a real raise since the last round.”', '“Everybody knows what the new hires make. It is more than us.”'],
      see: ['At lunch the talk is all about a friend who doubled her salary by leaving.', 'Two people ask when the next pay review is. You do not have a date.', 'Someone has a salary-comparison site open on the table and does not close it.'],
      data: ['Payroll against the market: everyone is within 5% of the going rate. Pay is not it.', 'Exit interviews: nobody who left mentioned money. Ruled out.', 'Last year’s raises were above market. Not this.'],
      fix: { l: 'bring everyone up to the market rate', kind: 'pay' },
    },
    {
      n: 'There is no path up',
      ask: ['“Same title for two years. What would I even be promoted to?”', '“There is no next step here unless someone above me leaves.”', '“The good people want to lead something. There is nothing to lead.”'],
      see: ['You ask the table what their next role here is. Silence, then a laugh.', 'A senior engineer asks how one becomes a “staff” anything here. You make something up.', 'Two of the best people say they are “ready for more”. Nobody has told them what more is.'],
      data: ['Promotions last year were regular and fairly spread. Ruled out.', 'Everyone who left took a sideways move elsewhere. It is not about growth.', 'There is a career ladder in the HR file and people are climbing it. Not this.'],
      fix: { l: 'write a real career ladder yourself', kind: 'focus', w: 4 },
    },
    {
      n: 'A recruiter has your org chart',
      ask: ['“Four of us got the same recruiter message in the same week. She knew our team names.”', '“Someone is feeding a recruiter our org chart. She knew who reports to whom.”', '“I get two messages a week now. They know what we are working on.”'],
      see: ['At lunch three people compare the same recruiter’s messages. Same template, same week.', 'Someone shows you a recruiter’s note that quotes your internal team names.', 'The recruiter has written to everybody at this lunch table. Everybody.'],
      data: ['The recruiter mail people forward you: ordinary volume, nothing targeted. Ruled out.', 'The people who left went to a dozen companies through a dozen channels. Not one recruiter.', 'Nobody who left was approached by the same agency. Not this.'],
      fix: { l: 'refresh retention grants for the senior half of the team', kind: 'equity', pct: 0.6 },
    },
  ],
  gain: { cz: { out: 1.03 }, morale: 6, text: 'output +3% for good, team morale +6' },
  tick: (G) => morale(G, -0.8),
  cost: () => 'team morale −1 a week',
  brk: (G, on) => {
    const gone = [];
    for (let i = 0; i < 2; i++) {
      const e = best(G, (x) => !isExec(x) && (!on.people.mgr || x.id !== on.people.mgr));
      if (e) (removeEmployee(G, e), gone.push(e.name));
    }
    morale(G, -4);
    return `${gone.length ? `${gone.join(' and ')} resign in the same week.` : 'Two resignations land in the same week.'} One of them says it out loud at the leaving drinks: ${truthLine(G, on)}. (team morale −4)`;
  },
};

CASES.cash = {
  q: 'Where is the money going?',
  short: 'where the money is going',
  ok: (G) => G.b.mrr >= 60000 && G.team.length >= 5,
  mk: (G) => {
    const big = G.dl && G.dl.big && G.dl.big.length ? bare(G.dl.big[0].n) : pick(G, S(G).arpa >= 1000 ? ENT_NAMES : SMB_NAMES);
    const x = senior(G, (e) => !isExec(e) && ['sales', 'ops', 'marketing'].includes(dep(e)))[0] || senior(G, (e) => !isExec(e))[0];
    return { people: { exp: x.id }, cust: big };
  },
  drag: (G) => ({ cost: 1 + ri(G, 5, 8) / 100 }),
  open: (G, on) => `The money is going somewhere: spending is up about ${money(leakMo(G, on))}/mo since week ${on.since} and nobody can say on what.`,
  pool: (G) => pref(G, (e) => ['ops', 'sales', 'support'].includes(dep(e)) || e.role === 'cfo' || e.role === 'coo'),
  src: { data: 'the invoices and card statements', see: 'walk the books line by line with an outside accountant', seeCost: 'cash', seeC: 0.04 },
  S: [
    {
      n: '{cust}’s usage on the cloud bill',
      ask: ['“The infrastructure bill jumped the month {cust} started their big import.”', '“One customer runs reports every five minutes. Guess which one.”', '“Our biggest account uses ten times what they pay for. Nobody wanted to bring it up.”'],
      see: ['The accountant sorts the cloud bill by customer. {cust} is a third of it.', 'Line by line: compute spend tracks one account’s usage almost exactly. {cust}.', 'The accountant circles one tag on the cloud invoice: {cust}’s workspace.'],
      data: ['The cloud bill by customer: {cust} is in line with everyone else. Ruled out.', 'Infrastructure spend per customer is flat. Not the cloud.', 'The cloud invoices: no account above 4% of usage. Not this.'],
      fix: { l: 'move {cust} to usage-based pricing', kind: 'policy', p: 'churn', x: 0.015, txt: 'they may walk: about 1.5% of MRR at risk' },
    },
    {
      n: 'Discount creep in sales',
      ask: ['“Every deal closes at 30% off now. The reps just assume it.”', '“End of quarter, everyone discounts. Then the next quarter starts at that price.”', '“I have never seen a deal at list price. Not one.”'],
      see: ['The average signed price is 22% under list and falling every month.', 'The accountant finds eleven contracts with discounts nobody signed off.', 'Half of last month’s deals carry a “special terms” addendum.'],
      data: ['Signed contracts: average discount 6%, steady all year. Ruled out.', 'Every discount over 10% has your signature on it. Not this.', 'Price per account is flat. Discounts are not it.'],
      fix: { l: 'every discount over 10% needs your signature', kind: 'policy', p: 'cz', cz: { dealP: 0.97 }, txt: 'about 3% fewer named deals close, for good' },
    },
    {
      n: 'A vendor billing twice',
      ask: ['“Didn’t we cancel that analytics tool? It is still on the card.”', '“Two invoices from the same vendor, different entities. I flagged it once.”', '“Someone bought the same software twice in two departments.”'],
      see: ['The accountant finds the same vendor paid twice a month under two names.', 'Three tools you cancelled are still being billed.', 'One supplier invoices monthly and quarterly for the same service.'],
      data: ['Vendor payments: one invoice per vendor per period, all matched. Ruled out.', 'Every subscription on the card has an owner and is in use. Not this.', 'Accounts payable is clean. Not a vendor.'],
      fix: { l: 'a forensic audit of every vendor', kind: 'cash', c: 0.08 },
    },
    {
      n: '{p}’s expenses', who: 'exp',
      ask: ['“{p} flies business to every customer meeting. Every one.”', '“Have you looked at {p}’s card lately? I wouldn’t.”', '“{p} expenses dinners with prospects I have never heard of.”'],
      see: ['The accountant pulls {p}’s card: three client dinners on the same night in two cities.', 'One person’s travel is a fifth of all travel: {p}.', '{p}’s receipts do not match {p}’s calendar.'],
      data: ['Expense reports: {p}’s spending is ordinary and every receipt matches a meeting. Ruled out.', 'The card statements: nobody, {p} included, spends out of line. Not this.', 'Travel and expenses are flat year on year. Not expenses.'],
      fix: { l: 'let {p} go', kind: 'fire' },
    },
  ],
  gain: { cz: { cost: 0.98 }, text: 'every cost line −2% for good' },
  cost: (G, on) => `≈ ${money(leakMo(G, on))}/mo`,
  brk: (G, on) => {
    const hit = r500(leakMo(G, on) * 2.5);
    addCash(G, -hit);
    if (G.board) G.board.conf = clamp(G.board.conf - 3, 0, 100);
    return `The year-end audit finds it before you do: ${truthLine(G, on)}. A ${money(hit)} write-down, and a board meeting spent on why the CEO did not know.`;
  },
};

CASES.stall = {
  q: 'Why did sign-ups flatten?',
  short: 'why sign-ups flattened',
  ok: (G) => G.b.cust >= 50 && !!liveRival(G),
  mk: () => ({ people: {} }),
  drag: (G) => ({ leads: 1 - ri(G, 15, 21) / 100, self: 0.92 }),
  open: (G, on) => `Sign-ups have flattened for no visible reason: new leads are down ${pc(on.cz.leads)} since week ${on.since}. Nothing changed, everybody says.`,
  pool: (G) => pref(G, (e) => ['marketing', 'support'].includes(dep(e)) || e.role === 'design' || e.role === 'cmo'),
  src: { data: 'the funnel analytics and the change log', see: 'sign up yourself, as a stranger, on five devices', seeCost: 'focus' },
  S: [
    {
      n: 'A broken step in sign-up',
      ask: ['“Support gets a ticket a day: ‘I never got the confirmation email’.”', '“On a phone the sign-up button sits under the cookie banner.”', '“People tell me they tried to sign up and gave up. I assumed they were exaggerating.”'],
      see: ['You sign up on your phone. The verification email takes eleven minutes.', 'On the third device the form silently drops your password. Twice.', 'You get stuck on step two, exactly where the analytics would never show it.'],
      data: ['The funnel: completion on every step of sign-up is where it was last quarter. Ruled out.', 'The error logs for the sign-up flow are clean. Not a broken step.', 'Conversion by device is flat. Not sign-up.'],
      fix: { l: 'rebuild the sign-up flow and test it on every device', kind: 'slow', k: 0.7, w: 2 },
    },
    {
      n: 'Your best channel is saturated',
      ask: ['“Our best channel has been tapped out for a while. Same budget, half the clicks.”', '“Every lead from that channel has heard of us already, and said no.”', '“We pay more for every visitor than we did in spring.”'],
      see: ['Searching as a stranger, you see your own ads everywhere — and so has everyone you know.', 'The channel’s price per visitor has doubled since spring and you only notice when you pay it yourself.', 'Every sign-up form you fill as a stranger asks “how did you hear about us?” and the answer is always the same tired channel.'],
      data: ['Channel by channel: cost per lead is flat and volume steady. Ruled out.', 'The best channel still converts the way it always did. Not saturation.', 'The share of new visitors is unchanged. Not this.'],
      fix: { l: 'move a third of the budget into a new channel and ride its learning curve', kind: 'policy', p: 'temp', cz: { leads: 0.94 }, w: 6, txt: 'about 6% fewer leads for 6 weeks' },
    },
    {
      n: '{rv} outranks you in search',
      ask: ['“Search for what we do. {rv} is first; we are on page two.”', '“Customers tell sales they found {rv} first and us by accident.”', '“{rv} published fifty comparison pages last quarter. Some of them are about us.”'],
      see: ['You search like a stranger would. {rv} has the first three results and a page called “{rv} vs {co}”.', 'Search for your own name: {rv}’s ad sits above you.', 'Every how-to search you try ends on {rv}’s blog.'],
      data: ['Search traffic: rankings unchanged, organic visits up. Ruled out.', 'Brand searches and organic sign-ups are steady. Search is not it.', 'Same search positions as last quarter. Not this.'],
      fix: { l: 'an agency and a content sprint to take the rankings back', kind: 'cash', c: 0.1 },
    },
    {
      n: 'The pricing page you rewrote', you: true,
      ask: ['“Since the pricing page changed, people land on it and leave. Who changed it, by the way?”', '“Visitors ask support what ‘contact us for pricing’ means. It used to have numbers.”', '“The new pricing page has four plans and no answer.”'],
      see: ['You open the pricing page as a stranger: four plans, no prices, a “book a demo” button. You close the tab yourself.', 'On a phone the free trial sits below six screens of feature grid.', 'You cannot tell which plan is for you. You wrote this page.'],
      data: ['The page history: the pricing page has not changed in months. Ruled out.', 'Exit rate on the pricing page is flat. Not this.', 'Visits to pricing convert as before. Not the page.'],
      fix: { l: 'take the pricing page back: you rewrite it and test it yourself', kind: 'focus', w: 3 },
    },
  ],
  gain: { cz: { leads: 1.05 }, text: 'new leads +5% for good' },
  brk: (G, on) => {
    const m0 = G.b.mrr;
    const n = loseCust(G, Math.min(G.b.cust * 0.04, Math.max(1, (G.lastW && G.lastW.newC) || 1)));
    recalcMrr(G);
    return `A week of sign-ups never activates (−${fmtCust(G, n)} ${unitN(G, n)}, −${money(m0 - G.b.mrr)} MRR). A customer posts the thread that finally explains it: ${truthLine(G, on)}.`;
  },
};

// what each of the four has going for a motive: facts where the company has them, rumour where it does not
const RUMOURS = ['was passed over for the lead role in spring', 'worked with {rv}’s founder at their last job', 'joined from {rv} last year', 'complained about the last reorg in the all-hands chat', 'turned down a counter-offer from {rv} in the spring', 'asked twice about vesting acceleration'];
CASES.mole = {
  q: 'Who is talking to {rv}?',
  short: 'who is talking to {rv}',
  ok: (G) => G.team.length >= 12 && !!liveRival(G),
  mk: (G) => {
    const pool = G.team.filter((e) => !isExec(e) && G.week - e.joined >= 4);
    const four = [];
    while (four.length < 4 && pool.length) four.push(pool.splice(ri(G, 0, pool.length - 1), 1)[0]);
    const order = senior(G);
    const leastEq = four.slice().sort((x, y) => (x.equity || 0) - (y.equity || 0))[0];
    const used = [];
    const motive = four.map((e) => {
      const ix = order.indexOf(e);
      let m = null;
      if (ix === 0 && G.cof) m = 'is your cofounder {cof}’s first hire';
      else if (ix >= 0 && ix < 5) m = 'was one of your first five hires';
      else if (e.morale < 50) m = `has been unhappy for months (morale ${Math.round(e.morale)})`;
      else if (e === leastEq && !used.includes('eq')) (m = 'owns the least equity of the four'), used.push('eq');
      if (m && used.includes(m)) m = null;
      if (!m) {
        const left = RUMOURS.filter((x) => !used.includes(x));
        m = left.length ? pick(G, left) : pick(G, RUMOURS);
      }
      used.push(m);
      return m;
    });
    return { people: { a: four[0].id, b: four[1].id, c: four[2].id, d: four[3].id }, motive };
  },
  ok2: (G) => G.team.filter((e) => !isExec(e) && G.week - e.joined >= 4).length >= 5,
  drag: () => ({ dealP: 0.88, conv: 0.95 }),
  open: (G, on) => `Someone is talking: ${on.rv} answered your roadmap two days after it was shown inside the company, the third time since week ${on.since}. Your win rate against them is down ${pc(on.cz.dealP)}. Four people had the documents, and each had a reason.`,
  pool: (G, on) => [...on.sus.map((s) => emp(G, s.who)).filter(Boolean), ...pref(G, (e) => isExec(e))],
  src: { data: 'the access logs', see: 'plant four slightly different versions of the next roadmap', seeCost: 'team', ask: 'talk to people, the four included' },
  S: ['a', 'b', 'c', 'd'].map((k) => ({
    n: '{p}, who {m}', who: k,
    ask: ['“I saw {p} on a call in the car park. Twice, camera off.”', '“{p} asked me for the pricing deck. {p} does not work on pricing.”', '“Ask {p} where they had lunch last Thursday. I saw who with.”'],
    see: ['The roadmap {rv} quotes back two weeks later is {p}’s copy: the one with the wrong launch date.', 'The figure you planted in {p}’s version turns up in {rv}’s sales deck.', 'A reporter emails asking about a feature name that only existed in {p}’s copy.'],
    data: ['Access logs: {p} never opened the documents that leaked. Cleared.', 'Badge and login records put {p} on holiday the week of the leak. Not {p}.', '{p}’s account touched none of the files {rv} quoted. Ruled out.'],
    fix: { l: 'let {p} go, with a lawyer in the room', kind: 'fire', legal: 0.03 },
  })),
  gain: { cz: { dealP: 1.04 }, morale: 4, text: 'named-deal win rate +4% for good, team morale +4' },
  brk: (G, on) => {
    rep(G, -5);
    brand(G, -Math.min(40, G.co.brand * 0.15));
    const r = G.rivals.find((x) => x.name === on.rv);
    if (r) r.str = clamp(r.str + 4, 5, 97);
    news(G, `Leaked deck shows ${G.co.name}'s next year`);
    return `📰 The story runs: your internal roadmap, pricing and board deck, quoted at length, “according to a person familiar with the company”. ${on.rv} has had it for months. Afterwards it is obvious: ${truthLine(G, on)}. (reputation −5, brand down)`;
  },
};

// ───────────────────────── state ─────────────────────────
function init(G) {
  if (!G.cs) G.cs = { on: null, cool: 0, seen: [], last: null, past: [], solved: 0, broke: 0, fx: [], perm: {}, fade: null, tax: 0 };
  return G.cs;
}
const pc = (x) => `${Math.round(Math.abs(1 - x) * 100)}%`;
function fill(G, on, s, i) {
  const su = i != null ? on.sus[i] : null;
  return String(s)
    .replace(/\{p\}/g, su && su.pn ? first(su.pn) : 'they')
    .replace(/\{m\}/g, su && su.m ? su.m : '')
    .replace(/\{rv\}/g, on.rv || 'the rival')
    .replace(/\{co\}/g, G.co.name)
    .replace(/\{cust\}/g, on.cust || 'your biggest customer')
    .replace(/\{rep\}/g, on.rep || 'your best rep')
    .replace(/\{cof\}/g, G.cof ? first(G.cof.name) : 'your cofounder');
}
const T = (on) => CASES[on.k];
const label = (G, on, i) => fill(G, on, T(on).S[i].n, i).replace(/\{m\}/g, '');
const question = (G, on) => fill(G, on, T(on).q);
const short = (G, on) => fill(G, on, typeof T(on).short === 'function' ? T(on).short(G, on) : T(on).short);
// a label mid-sentence: lower-case unless it starts with a name
function lower(G, on, i) {
  const s = label(G, on, i);
  return T(on).S[i].n.startsWith('{') ? s : s.charAt(0).toLowerCase() + s.slice(1);
}
const truthLine = (G, on) => lower(G, on, on.truth);
// people to ask, most relevant first: the type's own pool, topped up from everyone
function pref(G, f) {
  const a = G.team.filter(f).sort((x, y) => (isExec(y) ? 1 : 0) - (isExec(x) ? 1 : 0) || x.joined - y.joined);
  const rest = G.team.filter((e) => !a.includes(e)).sort((x, y) => x.joined - y.joined);
  return [...a, ...rest];
}
function witnesses(G, on) {
  const seen = new Set();
  return T(on).pool(G, on).filter((e) => e && !on.asked.includes(e.id) && !seen.has(e.id) && seen.add(e.id)).slice(0, 5);
}
// how far a person's word goes, and what the founder can know about why
function reliability(G, on, e) {
  const stake = on.sus.findIndex((s) => s.who === e.id);
  if (stake >= 0) return { p: ACC.ask, stake, note: `has a stake: named in #${stake + 1}` };
  if (e.morale < 45) return { p: ACC.low, stake: -1, note: `morale ${Math.round(e.morale)}: less reliable` };
  if (isExec(e)) return { p: ACC.exec, stake: -1, note: 'executive: sees more than most' };
  return { p: ACC.ask, stake: -1, note: '' };
}
const open_ = (on) => on.sus.map((s, i) => i).filter((i) => !on.out[i]);
function otherThan(G, on, ...not) {
  const live = open_(on).filter((i) => !not.includes(i));
  const any = [0, 1, 2, 3].filter((i) => !not.includes(i));
  return pick(G, live.length ? live : any);
}
function leakMo(G, on) {
  const k = on.cz.cost || 1;
  return Math.max(500, Math.round(((costs(G).total * (1 - 1 / k)) * 4.33) / 100) * 100);
}
function costLine(G, on) {
  const parts = Object.entries(on.cz).map(([k, v]) => `${KN[k] || k} ${v > 1 ? '+' : '−'}${pc(v)}`);
  if (T(on).cost) parts.push(T(on).cost(G, on));
  return parts.join(' · ');
}

// ───────────────────────── the director ─────────────────────────
const active = (G) => G.p.launched && !G.auto && (G.week >= 36 || G.team.length >= 8);
const crisisFresh = (G) => !!(G.crx && G.crx.on && G.week - G.crx.on.t0 < 2);
function eligible(G) {
  return Object.keys(CASES).filter((k) => CASES[k].ok(G) && (!CASES[k].ok2 || CASES[k].ok2(G)));
}
function director(G) {
  const cs = G.cs;
  // the drag may start a little before the cool-down ends: the symptom only shows once it has
  if (cs.on || !active(G) || G.week < cs.cool - 2 || crisisFresh(G)) return;
  if (!chance(G, 0.6)) return;
  const el = eligible(G);
  if (!el.length) return;
  let ks = el.filter((k) => !cs.seen.includes(k));
  if (!ks.length) {
    cs.seen = [];
    ks = el.filter((k) => k !== cs.last);
    if (!ks.length) ks = el;
  }
  begin(G, pick(G, ks));
}
// the drag starts quietly; the symptom is noticed a week or two later
function begin(G, k, now) {
  const cs = init(G);
  const C = CASES[k];
  const d = C.mk(G);
  const r = liveRival(G);
  const sus = C.S.map((s, i) => {
    const who = s.who ? d.people[s.who] : null;
    const e = who != null ? emp(G, who) : null;
    return { who: e ? e.id : null, pn: e ? e.name : null, m: d.motive && d.motive[i] ? fillMotive(G, d.motive[i], r) : null };
  });
  const on = {
    k, since: G.week, t0: null, dl: null, truth: ri(G, 0, 3), cz: C.drag(G), sus, out: [null, null, null, null], pts: [0, 0, 0, 0], by: [[], [], [], []],
    asked: [], data: DATA_USES, see: 0, log: [], wrong: 0, pend: null, warned: false, dropped: false,
    rv: r ? r.name : null, cust: d.cust || null, rep: d.rep || null, lost: d.lost || 0, m0: d.m0 || null, people: d.people,
  };
  cs.on = on;
  if (now) reveal(G, on);
  else on.at = Math.max(cs.cool, G.week + ri(G, 1, 2));
  if (!cs.seen.includes(k)) cs.seen.push(k);
  cs.last = k;
  compute(G);
  return on;
}
function fillMotive(G, m, r) {
  return m.replace(/\{rv\}/g, r ? r.name : 'the rival').replace(/\{cof\}/g, G.cof ? first(G.cof.name) : 'your cofounder');
}
function reveal(G, on) {
  on.t0 = G.week;
  on.dl = G.week + LIFE;
  delete on.at;
  agendaAdd(G, on.dl, `the open question (${short(G, on)}) breaks into the open`, 'case');
  const o = T(on).open(G, on);
  story(G, `🔎 ${o} ${/Four people/.test(o) ? 'One of them is talking' : 'There are four explanations going round and one of them is true'}; finding out which will take your focus. ('case')`);
}
const shown = (on) => !!(on && on.t0 != null);

// ───────────────────────── multipliers ─────────────────────────
function compute(G) {
  const cs = G.cs;
  if (!cs) return;
  const cz = {};
  const put = (o, f = 1) => {
    for (const [k, v] of Object.entries(o || {})) cz[k] = (cz[k] ?? 1) * (1 + (v - 1) * f);
  };
  if (cs.on) put(cs.on.cz);
  if (cs.fade) put(cs.fade.cz, clamp((cs.fade.until - G.week) / cs.fade.w, 0, 1));
  cs.fx = cs.fx.filter((x) => x.until > G.week);
  for (const x of cs.fx) put(x.cz);
  put(cs.perm);
  for (const k of Object.keys(cz)) if (Math.abs(cz[k] - 1) < 0.001) delete cz[k];
  G.cz = Object.keys(cz).length ? cz : null;
}
function addPerm(G, o) {
  const p = init(G).perm;
  for (const [k, v] of Object.entries(o)) p[k] = clamp((p[k] ?? 1) * v, 0.85, 1.15);
}

// ───────────────────────── weekly ─────────────────────────
export function casesWeekly(G) {
  if (!G.p.launched || (!G.cs && !active(G))) return;
  const cs = init(G);
  if (cs.tax > 0) (G.flags.focusPenalty = (G.flags.focusPenalty || 0) + 1), cs.tax--;
  if (cs.fade && G.week >= cs.fade.until) cs.fade = null;
  const on = cs.on;
  if (on) {
    if (T(on).tick) T(on).tick(G, on);
    if (!shown(on)) {
      if (G.week >= on.at && !crisisFresh(G)) reveal(G, on);
    } else if (on.pend != null) settle(G, on);
    else if (G.auto) ceo(G, on);
    if (cs.on === on && shown(on)) {
      people(G, on);
      if (cs.on === on && on.pend == null && G.week >= on.dl) breakOpen(G, on);
      else if (cs.on === on && on.pend == null && on.dl - G.week === 2 && !on.warned) {
        on.warned = true;
        story(G, `🔎 ⚠ Two weeks before the question of ${short(G, on)} breaks into the open, and it is still costing ${costLine(G, on)}. ${bestLead(G, on)} ('case')`);
      }
    }
  }
  director(G);
  compute(G);
}
// suspects and witnesses who leave mid-case: a departure is evidence too
function people(G, on) {
  on.sus.forEach((s, i) => {
    if (s.who == null || on.out[i] || emp(G, s.who)) return;
    if (G.cs.on !== on) return;
    if (i === on.truth) {
      close(G, on, 'left', false, 0, `🔎 ${s.pn} has left ${G.co.name}, and within two weeks the problem goes with them: ${costLine(G, on)} back to normal. The question of ${short(G, on)} answered itself (#${i + 1}: ${label(G, on, i)}). Nobody learned anything from it.`);
    } else {
      on.out[i] = 'gone';
      on.log.push(`W${G.week} ${s.pn} left the company; the drag did not leave with them → #${i + 1} cleared`);
      story(G, `🔎 ${s.pn} has left, and the drag is still there: whatever is behind ${short(G, on)}, it was not #${i + 1}. ('case')`);
    }
  });
}
function bestLead(G, on) {
  const ix = rank(on);
  const top = ix[0];
  return top != null && on.pts[top] > 0 ? `Strongest lead: #${top + 1} ${label(G, on, top)} (${on.pts[top] === 1 ? '1 source points' : `${on.pts[top]} sources point`} there).` : 'Nobody has looked into it yet.';
}
function rank(on) {
  return open_(on).sort((a, b) => on.pts[b] - on.pts[a] || a - b);
}
function ceo(G, on) {
  if (!chance(G, 0.15 + G.auto.skill * 0.03)) return;
  close(G, on, 'ceo', true, 0, `🔎 ${G.auto.ceo} gets to the bottom of ${short(G, on)}: ${truthLine(G, on)}. Fixed without a meeting.`);
}

function breakOpen(G, on) {
  const text = T(on).brk(G, on);
  if (G.board) G.board.conf = clamp(G.board.conf - 2, 0, 100);
  close(G, on, 'broke', false, 0, `🔎 IT BREAKS INTO THE OPEN — ${text} The drag fades over the next four weeks now that everyone can see it.`);
}
function close(G, on, how, good, lp, text) {
  const cs = G.cs;
  cs.past.push({ k: on.k, n: question(G, on), t0: on.t0 != null ? on.t0 : on.since, t1: G.week, how, good: !!good, lp: lp || 0, ans: label(G, on, on.truth), wrong: on.wrong });
  if (cs.past.length > 12) cs.past.shift();
  if (how === 'solved') cs.solved++;
  if (how === 'broke') (cs.broke++, (cs.fade = { cz: on.cz, until: G.week + 4, w: 4 }));
  cs.on = null;
  cs.cool = G.week + 7;
  agendaDrop(G, 'case');
  if (lp) G.okrLp = (G.okrLp || 0) + lp;
  story(G, text + (lp ? ` (+${lp} LP)` : ''));
  compute(G);
}

// a committed fix shows in the numbers within the week
function settle(G, on) {
  const i = on.pend;
  on.pend = null;
  if (i === on.truth) {
    const g = T(on).gain;
    addPerm(G, g.cz);
    if (g.morale) morale(G, g.morale);
    if (G.board) G.board.conf = clamp(G.board.conf + 2, 0, 100);
    const lp = on.wrong ? 1 : 2;
    const was = costLine(G, on);
    close(G, on, 'solved', true, lp, `🔎 SOLVED — ${question(G, on)} ${label(G, on, i)}: that was it. Within the week the numbers move: ${was} is gone, and you keep ${g.text}.${on.wrong ? ` It took ${plural(on.wrong + 1, 'call')}.` : ' First call.'}`);
    return;
  }
  for (const k of Object.keys(on.cz)) on.cz[k] = on.cz[k] < 1 ? Math.max(0.3, 1 - (1 - on.cz[k]) * 1.25) : 1 + (on.cz[k] - 1) * 1.25;
  on.wrong++;
  on.out[i] = 'wrong';
  on.log.push(`W${G.week} you fixed #${i + 1}; nothing changed → cleared, and the drag grew`);
  story(G, `🔎 You fixed #${i + 1} (${label(G, on, i)}) — and nothing moves. The price is paid, the real cause had another week, and the drag has grown a quarter: ${costLine(G, on)}. #${i + 1} is cleared; ${on.dl - G.week > 0 ? `${on.dl - G.week} week${on.dl - G.week === 1 ? '' : 's'} before it breaks` : 'it breaks any day'}. ('case')`);
}

// ───────────────────────── sources ─────────────────────────
function spendFocus(G, what) {
  if (G.focus.left < 1) {
    say(G, G.focus.max === 0 ? `(no focus this week — you're out)` : `(out of focus this week — '${what}' NOT done. 'end' starts the next one.)`);
    return false;
  }
  G.focus.left--;
  G.wk.acted++;
  energy(G, -5);
  xp(G, 'lead', 1);
  return true;
}
function point(on, j, src) {
  on.pts[j]++;
  on.by[j].push(src);
}
function ask(G, on, key) {
  const ws = witnesses(G, on);
  if (!ws.length) return say(G, `There is nobody left to ask about this — everyone who would know has had their say. ('case data', 'case see')`);
  let e = null;
  if (key != null && key !== '') {
    const n = parseInt(String(key).replace('#', ''), 10);
    const all = G.team;
    e = !isNaN(n) ? all.find((x) => x.id === n) || (n >= 1 && n <= ws.length && String(n) === String(key).replace('#', '') ? ws[n - 1] : null) : all.find((x) => x.name.toLowerCase().startsWith(String(key).toLowerCase())) || all.find((x) => x.name.toLowerCase().includes(String(key).toLowerCase()));
    if (e && on.asked.includes(e.id)) return say(G, `You already asked ${e.name}. People only tell you the same thing twice. ('case' for who is left)`);
  }
  if (!e) return say(G, `Ask whom? ${ws.map((w) => `${first(w.name)} #${w.id}`).join(' · ')}  — e.g. 'case ask ${first(ws[0].name).toLowerCase()}'.`);
  if (!spendFocus(G, 'case ask')) return;
  on.asked.push(e.id);
  const r = reliability(G, on, e);
  let j;
  if (r.stake === on.truth) j = otherThan(G, on, on.truth);
  else if (chance(G, r.p)) j = on.truth;
  else j = otherThan(G, on, on.truth, ...(r.stake >= 0 ? [r.stake] : []));
  point(on, j, 'ask');
  const q = fill(G, on, pick(G, T(on).S[j].ask), j);
  on.log.push(`W${G.week} ${e.name}: ${q} → #${j + 1}`);
  say(G, `🔎 You find ${first(e.name)} (${ROLES[e.role].name}) somewhere quiet and ask, plainly.${r.stake >= 0 ? ` ${first(e.name)} knows they are one of the names going round.` : ''}`);
  say(G, `   ${q}`);
  say(G, `   → points at #${j + 1}: ${label(G, on, j)}${r.note ? ` (${r.note})` : ''}. ${nextHint(G, on)}`);
}
function data(G, on) {
  if (on.data <= 0) return say(G, `You have been through ${fill(G, on, T(on).src.data)} twice; there is nothing new in them. ('case ask', 'case see')`);
  if (!spendFocus(G, 'case data')) return;
  on.data--;
  const inn = open_(on).filter((i) => i !== on.truth);
  if (!inn.length) {
    on.log.push(`W${G.week} records: everything else ruled out → only #${on.truth + 1} left`);
    say(G, `🔎 You go through ${fill(G, on, T(on).src.data)} once more. Everything else is ruled out; only #${on.truth + 1} is left standing. ${nextHint(G, on)}`);
    return;
  }
  const j = pick(G, inn);
  on.out[j] = 'data';
  const q = fill(G, on, pick(G, T(on).S[j].data), j);
  on.log.push(`W${G.week} records: ${q} → #${j + 1} ruled out`);
  say(G, `🔎 A day with ${fill(G, on, T(on).src.data)}. ${q}`);
  say(G, `   → ruled out: #${j + 1}, ${lower(G, on, j)}. Records never lie, but they only tell you what it is not. ${on.data ? `(${on.data} more look in them)` : '(nothing more in them)'} ${nextHint(G, on)}`);
}
function seeCost(G, on) {
  const s = T(on).src;
  if (s.seeCost === 'focus') return { t: '1 focus next week too' };
  if (s.seeCost === 'cash') return { t: `${money(cashFix(G, s.seeC, 2500, 40000))}`, cash: cashFix(G, s.seeC, 2500, 40000) };
  if (s.seeCost === 'team') return { t: 'team morale −2: people notice the odd versions' };
  const m = emp(G, on.people.mgr) || senior(G)[0];
  return { t: m ? `${first(m.name)}’s morale −10: they notice you went around them` : 'a little goodwill', who: m ? m.id : null };
}
function see(G, on) {
  if (on.see >= SEE_USES) return say(G, `You have gone to look ${SEE_USES} times; any more and people start performing for you. ('case ask', 'case data')`);
  const c = seeCost(G, on);
  if (c.cash && G.co.cash < c.cash) return say(G, `That costs ${money(c.cash)}; the company has ${money(G.co.cash)}.`);
  if (!spendFocus(G, 'case see')) return;
  on.see++;
  if (c.cash) addCash(G, -c.cash);
  else if (T(on).src.seeCost === 'focus') G.flags.focusPenalty = (G.flags.focusPenalty || 0) + 1;
  else if (T(on).src.seeCost === 'team') morale(G, -2);
  else if (c.who != null) {
    const m = emp(G, c.who);
    if (m) m.morale = clamp(m.morale - 10, 0, 100);
  }
  const j = chance(G, ACC.see) ? on.truth : otherThan(G, on, on.truth);
  point(on, j, 'see');
  const q = fill(G, on, pick(G, T(on).S[j].see), j);
  on.log.push(`W${G.week} you went to see: ${q} → #${j + 1}`);
  say(G, `🔎 You ${fill(G, on, T(on).src.see)}. Cost: ${c.t}.`);
  say(G, `   ${q}`);
  say(G, `   → it looks like #${j + 1}: ${label(G, on, j)}. What you see yourself is right about 4 times in 5. ${nextHint(G, on)}`);
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function nextHint(G, on) {
  const ix = rank(on);
  const top = ix[0];
  const n = on.pts[top] || 0;
  const second = ix[1] != null ? on.pts[ix[1]] : 0;
  if (ix.length === 1) return `Only #${top + 1} is left: 'case call ${top + 1}'.`;
  if (n >= 2 && n - second >= 2) return `#${top + 1} has ${n} sources behind it: 'case call ${top + 1}' commits to the fix (${fixText(G, on, top)}).`;
  return `'case' shows the board.`;
}

// ───────────────────────── fixes ─────────────────────────
function fixPrice(G, on, i) {
  const f = T(on).S[i].fix;
  const s = on.sus[i];
  const e = s.who != null ? emp(G, s.who) : null;
  switch (f.kind) {
    case 'cash': return { t: money(cashFix(G, f.c)), cash: cashFix(G, f.c) };
    case 'slow': return { t: `the roadmap at ${Math.round(f.k * 100)}% for ${f.w} weeks` };
    case 'focus': return { t: `1 focus now and 1 a week for the next ${f.w - 1} weeks` };
    case 'move': return { t: e ? `${first(e.name)}’s morale −${f.m}, ${DEPT[dep(e)]} morale −4` : 'nobody to move' };
    case 'fire': {
      if (!e) return { t: 'nobody to let go' };
      const sev = Math.round(((e.salary / 52) * 8) / 100) * 100;
      const legal = f.legal ? cashFix(G, f.legal, 5000, 60000) : 0;
      return { t: `${money(sev + legal)} in severance${legal ? ' and lawyers' : ''}, ${DEPT[dep(e)]} morale −6, everyone else −2${senior(G).slice(0, 5).includes(e) ? ' (one of your first five hires)' : ''}`, cash: sev + legal };
    }
    case 'pay': {
      const add = Math.max(G.team.length * 1000, G.team.reduce((a, x) => a + Math.max(0, marketSalary(G, x.role, x.skill) - x.salary), 0));
      return { t: `payroll +${money(add)} a year, for good`, add };
    }
    case 'equity': return { t: `${f.pct}% of the company in new grants (from the pool, then everyone is diluted)` };
    case 'policy': return { t: f.p === 'churn' ? `${f.txt} (≈ ${money(G.b.mrr * f.x)})` : f.txt };
    default: return { t: '' };
  }
}
const fixText = (G, on, i) => fixPrice(G, on, i).t;
function pay(G, on, i) {
  const f = T(on).S[i].fix;
  const pr = fixPrice(G, on, i);
  const s = on.sus[i];
  const e = s.who != null ? emp(G, s.who) : null;
  if ((f.kind === 'move' || f.kind === 'fire') && !e) return `${s.pn || 'They'} is no longer here.`;
  if (pr.cash && f.kind !== 'fire' && G.co.cash < pr.cash) return `That costs ${money(pr.cash)}; the company has ${money(G.co.cash)}.`;
  if (f.kind === 'focus' && G.focus.left < 1) return `(out of focus this week — the first of those hours is now. 'end' starts the next week.)`;
  switch (f.kind) {
    case 'cash': addCash(G, -pr.cash); break;
    case 'slow': G.cs.fx.push({ until: G.week + f.w, cz: { build: f.k }, why: 'the fix' }); break;
    case 'focus': G.focus.left--; G.wk.acted++; energy(G, -4); G.cs.tax += f.w - 1; break;
    case 'move': e.morale = clamp(e.morale - f.m, 0, 100); morale(G, -4, (x) => dep(x) === dep(e) && x !== e); break;
    case 'fire': {
      addCash(G, -pr.cash);
      const d = dep(e);
      removeEmployee(G, e);
      G.st.fired = (G.st.fired || 0) + 1;
      morale(G, -4, (x) => dep(x) === d);
      morale(G, -2);
      break;
    }
    case 'pay': for (const x of G.team) x.salary = Math.max(x.salary + 1000, marketSalary(G, x.role, x.skill)); morale(G, 2); break;
    case 'equity': {
      const ppl = senior(G).slice(0, Math.max(1, Math.ceil(G.team.length / 2)));
      if (G.cap.pool >= f.pct) G.cap.pool -= f.pct;
      else {
        const need = f.pct - G.cap.pool;
        G.cap.pool = 0;
        dilute(G, need / 100);
      }
      G.cap.emp += f.pct;
      for (const x of ppl) x.equity = (x.equity || 0) + f.pct / ppl.length;
      break;
    }
    case 'policy':
      if (f.p === 'price') (G.b.price = Math.max(0.01, Math.round(G.b.price * f.x * 100) / 100)), recalcMrr(G);
      else if (f.p === 'churn') loseCust(G, Math.max(1, Math.round(G.b.cust * f.x))), recalcMrr(G);
      else if (f.p === 'cz') addPerm(G, f.cz);
      else if (f.p === 'temp') G.cs.fx.push({ until: G.week + f.w, cz: f.cz, why: 'the fix' });
      break;
  }
  return null;
}
function call(G, on, arg) {
  const i = parseInt(String(arg || '').replace('#', ''), 10) - 1;
  if (!(i >= 0 && i < 4)) return say(G, `Call which one? 'case call <1-4>' commits to the fix for that explanation. ('case' shows the board)`);
  if (on.out[i]) return say(G, `#${i + 1} is already cleared (${on.out[i] === 'data' ? 'the records ruled it out' : on.out[i] === 'gone' ? 'they left and the drag stayed' : 'you fixed it and nothing changed'}). Pick another.`);
  const pr = fixPrice(G, on, i);
  const err = pay(G, on, i);
  if (err) return say(G, err);
  on.pend = i;
  on.dropped = false;
  say(G, `🔎 You commit: ${fill(G, on, T(on).S[i].fix.l, i)} (${pr.t || 'done'}). ${on.pts[i] ? `${plural(on.pts[i], 'source')} pointed here.` : 'Nothing pointed here; it is a hunch.'} By the end of the week the numbers will say whether it was #${i + 1}.`);
  compute(G);
}

// ───────────────────────── views & commands ─────────────────────────
export function casesView(G) {
  const cs = init(G);
  const on = cs.on;
  const out = [];
  const tally = `solved ${cs.solved} · broke into the open ${cs.broke}`;
  if (!shown(on)) {
    out.push(`🔎 OPEN QUESTIONS — nothing open right now (${tally}).`);
    out.push(active(G) ? `  Every company has problems nobody brings to the CEO. When one starts showing in the numbers it lands here, with a line in your week.` : `  Once the company is launched and either a year old or eight people strong, the problems nobody brings to you start showing up here.`);
    if (cs.fade && cs.fade.until > G.week) out.push(`  Still fading after the last one broke: ${Object.entries(cs.fade.cz).map(([k, v]) => `${KN[k] || k} ${v > 1 ? '+' : '−'}${pc(1 + (v - 1) * clamp((cs.fade.until - G.week) / cs.fade.w, 0, 1))}`).join(' · ')} (gone in ${plural(cs.fade.until - G.week, 'week')})`);
  } else {
    out.push(`🔎 OPEN QUESTION — ${question(G, on)}   week ${G.week - on.t0 + 1} of ${LIFE} · since week ${on.since}`);
    out.push(`  Costing you every week: ${costLine(G, on)}.${on.wrong ? ` (grown by a quarter ${on.wrong === 1 ? 'once' : on.wrong + ' times'} after a wrong call)` : ''}`);
    out.push(on.pend != null ? `  You committed to the fix for #${on.pend + 1}; the numbers say by the end of the week.` : `  ${on.dl - G.week <= 2 ? '⚠ ' : ''}Breaks into the open in ${plural(Math.max(0, on.dl - G.week), 'week')} (week ${on.dl}) unless you find it first.${on.dropped ? ' You have stopped looking.' : ''}`);
    out.push(`  THE EXPLANATIONS (one is true)`);
    on.sus.forEach((s, i) => {
      const ev = on.out[i] === 'data' ? '✗ ruled out by the records' : on.out[i] === 'wrong' ? '✗ fixed it, nothing changed' : on.out[i] === 'gone' ? '✗ left; the drag stayed' : on.pts[i] ? `${'●'.repeat(on.pts[i])} ${evidence(on, i)}` : '—';
      out.push(`   ${i + 1}  ${label(G, on, i).padEnd(46)} ${ev}`);
    });
    if (on.pend == null) {
      const ws = witnesses(G, on);
      out.push(`  SOURCES (1 focus each)`);
      out.push(`   case ask <name>  ${T(on).src.ask ? `${T(on).src.ask}: ` : 'ask someone: '}right about 2 times in 3; once per person; low morale or a stake makes it worse`);
      out.push(ws.length ? `                    ${ws.map((w) => { const r = reliability(G, on, w); return `${first(w.name)} #${w.id}${r.note ? ` (${r.note})` : ''}`; }).join(' · ')}` : `                    nobody left to ask`);
      out.push(`   case data        ${fill(G, on, T(on).src.data)}: never wrong, but only rule one explanation out (${on.data} of ${DATA_USES} left)`);
      out.push(`   case see         ${fill(G, on, T(on).src.see)}: right about 4 times in 5; costs ${seeCost(G, on).t}${on.see ? ` (${SEE_USES - on.see} more)` : ''}`);
    }
    if (on.log.length) {
      out.push(`  WHAT YOU HAVE SO FAR`);
      for (const l of on.log.slice(-7)) out.push(`   · ${l}`);
    }
    if (on.pend == null) {
      out.push(`  THE FIXES — 'case call <#>' pays the price now. Right: the drag is gone and you keep a gain. Wrong: paid anyway, the drag grows a quarter, and you keep looking.`);
      on.sus.forEach((s, i) => {
        if (!on.out[i]) out.push(`   ${i + 1}  ${cap(fill(G, on, T(on).S[i].fix.l, i))} — ${fixText(G, on, i)}`);
      });
      out.push(`  'case drop' stops looking (it still breaks in week ${on.dl}) · ${tally}`);
    }
  }
  if (cs.past.length) {
    out.push(`  Past questions:`);
    for (const p of cs.past.slice(-6)) out.push(`    W${p.t0}–${p.t1}  ${p.good ? '✓' : '✗'} ${p.n} ${p.ans}${p.how === 'solved' ? (p.wrong ? ` (after ${plural(p.wrong, 'wrong call')})` : '') : p.how === 'broke' ? ' (broke into the open)' : p.how === 'left' ? ' (left with them)' : ' (the CEO found it)'}${p.lp ? ` +${p.lp} LP` : ''}`);
  }
  const lasting = Object.entries(cs.perm).filter(([, v]) => Math.abs(v - 1) >= 0.005).map(([k, v]) => `${KN[k] || k} ${v > 1 ? '+' : '−'}${pc(v)}`);
  if (lasting.length) out.push(`  Lasting changes from what you found and fixed: ${lasting.join(' · ')}`);
  if (!shown(on)) out.push(`  Nothing to look into this week: 'status' for the company, 'end' to run the week.`);
  return out;
}
function evidence(on, i) {
  const a = on.by[i].filter((x) => x === 'ask').length;
  const s = on.by[i].filter((x) => x === 'see').length;
  return [a ? (a === 1 ? '1 person' : `${a} people`) : '', s ? (s === 1 ? 'what you saw' : `${s} visits`) : ''].filter(Boolean).join(', ');
}

export function casesCmd(G, cmd, args) {
  if (cmd !== 'case' && cmd !== 'cases') return false;
  const cs = init(G);
  const a = (args[0] || '').toLowerCase();
  const on = cs.on;
  if (!a || !shown(on)) {
    if (a && !shown(on)) say(G, `There is no open question right now.`);
    casesView(G).forEach((l) => say(G, l));
    return true;
  }
  if (G.evq.length) return say(G, `Answer the decision in front of you first ('choose <n>').`), true;
  if (on.pend != null && a !== 'drop') return say(G, `You have committed to the fix for #${on.pend + 1}. The numbers will say by the end of the week ('end').`), true;
  if (a === 'ask' || a === 'talk' || a === 'interview') return (on.dropped = false), ask(G, on, args.slice(1).join(' ')), true;
  if (a === 'data' || a === 'records' || a === 'logs' || a === 'books') return (on.dropped = false), data(G, on), true;
  if (a === 'see' || a === 'look' || a === 'visit' || a === 'go') return (on.dropped = false), see(G, on), true;
  if (a === 'call' || a === 'fix' || a === 'commit') return call(G, on, args[1]), true;
  if (a === 'drop' || a === 'stop') {
    if (on.dropped) return say(G, `You already stopped looking. It breaks in week ${on.dl}.`), true;
    on.dropped = true;
    agendaAdd(G, on.dl, `the open question (${short(G, on)}) breaks into the open`, 'case');
    return say(G, `You stop looking into ${short(G, on)}. It keeps costing ${costLine(G, on)} and breaks into the open in week ${on.dl}. ('case ask|data|see' picks it back up)`), true;
  }
  say(G, `No '${a}' for an open question. 'case ask <name>', 'case data', 'case see', 'case call <#>', 'case drop'.`);
  return true;
}

// one status line while a question is open
export function casesLine(G) {
  const on = G.cs && G.cs.on;
  if (!shown(on) || on.dropped) return on && on.dropped ? `🔎 Open question (not looking): ${short(G, on)} · ${costLine(G, on)} · breaks week ${on.dl} ('case')` : null;
  if (on.pend != null) return `🔎 Open question: ${short(G, on)} · fix for #${on.pend + 1} committed — the numbers say this week`;
  const left = on.dl - G.week;
  const ix = rank(on);
  const top = ix[0];
  return `🔎 Open question: ${short(G, on)} · ${costLine(G, on)} · ${left <= 2 ? '⚠ ' : ''}breaks in ${plural(Math.max(0, left), 'week')} · ${top != null && on.pts[top] ? `lead: #${top + 1} (${on.pts[top]})` : 'no leads yet'} ('case')`;
}

// a compact model for the bot and the browser
export function casesModel(G) {
  const on = G.cs && G.cs.on;
  if (!shown(on)) return null;
  return {
    q: question(G, on), pend: on.pend, dl: on.dl, week: G.week, dataLeft: on.data, seeLeft: SEE_USES - on.see, seeCost: seeCost(G, on),
    sus: on.sus.map((s, i) => ({ n: label(G, on, i), pts: on.pts[i], out: on.out[i], fix: cap(fill(G, on, T(on).S[i].fix.l, i)), price: fixText(G, on, i) })),
    who: witnesses(G, on).map((w) => ({ id: w.id, name: w.name, note: reliability(G, on, w).note })),
    evidence: on.pts.reduce((a, b) => a + b, 0) + on.out.filter((x) => x === 'data').length,
  };
}

// fabricated state for the deck check and the fuzzer: open a question the company qualifies for, now
export function casesFake(G) {
  init(G);
  if (!G.p.launched || G.cs.on) return;
  const el = eligible(G);
  if (el.length) begin(G, el[G.week % el.length], true);
}
