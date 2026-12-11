// DEFAULT ALIVE — why customers leave. Once the product works, the question changes from "who needs
// this?" to "why do the ones who signed up go quiet?". Every company has three real reasons, hidden
// among plausible ones. 'leavers' calls the customers who cancelled (a focus action, noisy like the
// interviews), 'leaks' shows what you have heard, 'plug <#>' pays to fix one — a real one cuts churn
// for good, a wrong guess costs the same and changes nothing.
import { ri, rnd, pick, chance, clamp, money } from './util.js';
import { S, say, story, agendaAdd, agendaDrop, energy, xp, rep, addCash, debt, qual, fitChange, recalcMrr, eff } from './core.js';

const r500 = (x) => Math.max(500, Math.round(x / 500) * 500);
// fix: kind 'eng' slows the roadmap, 'cash' costs money up front, 'you' takes a focus point a week, 'deal' trades something away
export const CAUSES = {
  onboard: { n: 'Setup takes too long', q: ['“We never really got it set up.”', '“It was still half-configured when the trial ended.”', '“I kept meaning to finish the import.”'], fix: 'a guided first-run setup', kind: 'eng', w: 3 },
  single: { n: 'Only one person ever used it', q: ['“When Dana left, nobody else knew how it worked.”', '“It was really just me in there.”', '“The rest of the team never logged in.”'], fix: 'team invites and shared workspaces', kind: 'eng', w: 3 },
  silent: { n: 'Nobody talks to them after the sale', q: ['“I didn\'t hear from you once after we signed.”', '“I had a question in month two. I never asked it.”', '“We just sort of drifted.”'], fix: 'a check-in call at day 7, 30 and 60', kind: 'you', w: 3 },
  bugs: { n: 'The same few bugs', q: ['“It broke twice in front of a client.”', '“The export thing. You know the one.”', '“I reported it in March.”'], fix: 'a two-week bug bash', kind: 'eng', w: 2 },
  wrong: { n: 'Sold to people it was never for', q: ['“Honestly, we were never the right customer.”', '“Your salesperson was great. The product just isn\'t for a team like ours.”', '“We bought it for a problem we don\'t really have.”'], fix: 'a stricter qualification call before every sale', kind: 'deal', w: 1 },
  bill: { n: 'The bill surprises them', q: ['“The invoice was twice what I expected.”', '“Finance saw the renewal and asked who approved it.”', '“Nobody told me the price went up with usage.”'], fix: 'usage alerts and a renewal notice', kind: 'cash', w: 1 },
  value: { n: 'They cannot prove it is working', q: ['“My boss asked what we get for this. I had no answer.”', '“I think it helped? I couldn\'t show it.”', '“At budget time it was the easiest line to cut.”'], fix: 'a monthly results report every customer receives', kind: 'eng', w: 3 },
  switch: { n: 'A rival moves them for free', q: ['“Their team migrated all our data over a weekend.”', '“They matched your price and did the move for us.”', '“It took less effort to leave than to renew.”'], fix: 'annual plans with a discount', kind: 'deal', w: 1 },
};
const NOISE = ['“Budget cuts. Nothing personal.”', '“We got acquired; they use something else.”', '“The project it was for got cancelled.”', '“I changed jobs. Ask my replacement.”', '“We went out of business, actually.”', '“No reason, really. Just tidying up subscriptions.”'];
const SHARES = [0.42, 0.3, 0.2];

function init(G) {
  if (G.lk) return G.lk;
  const ids = Object.keys(CAUSES);
  const real = [];
  while (real.length < 3) {
    const id = ids[ri(G, 0, ids.length - 1)];
    if (!real.includes(id)) real.push(id);
  }
  G.lk = { real, clues: {}, fixed: [], tried: [], calls: 0, prog: null, lastLost: -99, lp: 0 };
  return G.lk;
}
const open = (G) => G.p.launched && (G.act || 1) >= 2;
const share = (lk, id) => (lk.real.includes(id) ? SHARES[lk.real.indexOf(id)] : 0);
const churnMo = (G) => (G.lastW && G.lastW.churnRate != null ? G.lastW.churnRate * 4.33 * 100 : S(G).churn * 100);
function costOf(G, id) {
  const c = CAUSES[id];
  if (c.kind === 'cash') return { text: `${money(r500(clamp(G.b.mrr * 0.25, 2000, 60000)))}`, cash: r500(clamp(G.b.mrr * 0.25, 2000, 60000)) };
  if (c.kind === 'eng') return { text: `the roadmap at 60% for ${c.w} weeks`, slow: c.w };
  if (c.kind === 'you') return { text: `1 focus now and one fewer for ${c.w} weeks`, you: c.w };
  return { text: id === 'wrong' ? 'about 8% fewer sales from now on' : 'about 4% of MRR in discounts', deal: 1 };
}
// what the founder sees: causes heard about at least once, in the order they were first heard —
// the number next to a reason never changes, so 'plug 3' means the same thing next week
function known(G) {
  const lk = init(G);
  return Object.keys(lk.clues).filter((id) => lk.clues[id] > 0);
}
const most = (G, ids) => ids.slice().sort((a, b) => init(G).clues[b] - init(G).clues[a])[0];

export function leakWeekly(G) {
  if (!G.p.launched) return;
  const lk = init(G);
  if (G.wk && G.wk.lostC > 0) lk.lastLost = G.week;
  const p = lk.prog;
  if (p && p.at <= G.week) {
    lk.prog = null;
    agendaDrop(G, 'leak');
    const c = CAUSES[p.id];
    lk.tried.push(p.id);
    if (lk.real.includes(p.id)) {
      const before = churnMo(G);
      const cut = share(lk, p.id) * 0.4;
      G.m.churn = Math.max(0.4, G.m.churn * (1 - cut));
      lk.fixed.push(p.id);
      const lp = lk.fixed.length === 1 ? 2 : lk.fixed.length === 3 ? 5 : 1;
      G.okrLp = (G.okrLp || 0) + lp;
      fitChange(G, 1);
      story(G, `🩹 LEAK PLUGGED — “${c.n}”: with ${c.fix} in place, the cancellations that used to cite it stop. Churn falls about ${Math.round(cut * 100)}% (from roughly ${before.toFixed(1)}%/mo to ${(before * (1 - cut)).toFixed(1)}%/mo), for good. (+${lp} LP)${lk.fixed.length === 3 ? ' That was the last of the three real reasons: customers now leave for reasons you cannot fix, which is the best kind.' : ` ${3 - lk.fixed.length} real reason${3 - lk.fixed.length > 1 ? 's' : ''} still out there ('leavers').`}`);
      if (lk.fixed.length === 3) (rep(G, 3), (G.m.conv *= 1.05));
    } else {
      story(G, `🩹 “${c.n}”: ${c.fix} went in — and nothing changes. The same number of customers cancel, for the same reasons as before. It was something a few of them said, not the reason they left. ('leavers' for more calls before the next fix.)`);
    }
  }
}

function leavers(G) {
  const lk = init(G);
  if (!G.p.launched) return say(G, `Nobody can leave a product that isn't live.`);
  if (G.week - lk.lastLost > 8) return say(G, `Nobody has cancelled in the last two months — there is no one to call. (Not a bad problem.)`);
  if (G.focus.left < 1) return say(G, G.focus.max === 0 ? `(no focus this week — you're out)` : `(out of focus this week — 'leavers' NOT done. 'end' starts the next one.)`);
  G.focus.left--;
  G.wk.acted++;
  energy(G, -5);
  xp(G, 'product', 1);
  lk.calls++;
  const live = lk.real.filter((id) => !lk.fixed.includes(id));
  const decoys = Object.keys(CAUSES).filter((id) => !lk.real.includes(id));
  const tot = live.reduce((a, id) => a + share(lk, id), 0);
  const heard = [];
  const n = 3;
  for (let i = 0; i < n; i++) {
    const r = rnd(G);
    let id = null;
    if (live.length && r < 0.62) {
      let x = rnd(G) * tot;
      for (const k of live) {
        x -= share(lk, k);
        if (x <= 0) { id = k; break; }
      }
      id = id || live[0];
    } else if (r < 0.8) id = pick(G, decoys);
    if (id) {
      lk.clues[id] = (lk.clues[id] || 0) + 1;
      heard.push(`   · ${pick(G, CAUSES[id].q)}  → sounds like: ${CAUSES[id].n.toLowerCase()} (heard ${lk.clues[id]}× now)`);
    } else heard.push(`   · ${pick(G, NOISE)}  → nothing you could have done`);
  }
  say(G, `📞 You call ${n} customers who cancelled. Two don't pick up the first time; all three talk in the end.`);
  for (const h of heard) say(G, h);
  const top = most(G, known(G).filter((id) => !lk.fixed.includes(id) && !lk.tried.includes(id)));
  if (top) say(G, `   'leaks' shows the pattern so far${lk.clues[top] >= 3 ? ` — “${CAUSES[top].n}” has come up ${lk.clues[top]} times: 'plug ${known(G).indexOf(top) + 1}' fixes it (${costOf(G, top).text})` : `; one mention is an anecdote, three is a reason`}.`);
}

export function leaksView(G) {
  const lk = init(G);
  const out = [];
  const ks = known(G);
  out.push(`WHY THEY LEAVE — churn ${churnMo(G).toFixed(1)}%/mo · ${lk.calls * 3} exit calls made · ${lk.fixed.length} of 3 real reasons fixed`);
  if (!ks.length) out.push(`  Nothing yet. 'leavers' (1 focus) calls three customers who cancelled. Every company has three real reasons people leave, hidden among things a few of them merely say.`);
  ks.forEach((id, i) => {
    const c = CAUSES[id];
    const n = lk.clues[id];
    const st = lk.fixed.includes(id) ? '✓ fixed — churn fell' : lk.tried.includes(id) ? '✗ fixed, changed nothing (not a real reason)' : lk.prog && lk.prog.id === id ? `… fix lands in ${Math.max(1, lk.prog.at - G.week)}w` : n >= 3 ? 'a pattern' : n === 2 ? 'maybe' : 'one mention';
    out.push(`  ${i + 1}  ${c.n.padEnd(36)} heard ${String(n).padStart(2)}×  ${st}${lk.fixed.includes(id) || lk.tried.includes(id) || (lk.prog && lk.prog.id === id) ? '' : ` · fix: ${c.fix} (${costOf(G, id).text})`}`);
  });
  if (ks.length) out.push(`  'plug <#>' fixes one (one at a time). A real reason cuts churn for good — the biggest by about 17%, the smallest about 8%. A wrong guess costs the same and changes nothing, so the more often you have heard it, the safer the bet.`);
  return out;
}

function plug(G, arg) {
  const lk = init(G);
  const ks = known(G);
  const id = ks[parseInt(arg, 10) - 1];
  if (!id) return leaksView(G).forEach((l) => say(G, l));
  const c = CAUSES[id];
  if (lk.fixed.includes(id) || lk.tried.includes(id)) return say(G, `“${c.n}” has already been dealt with.`);
  if (lk.prog) return say(G, `The team is still rolling out ${CAUSES[lk.prog.id].fix} (${Math.max(1, lk.prog.at - G.week)}w to go). One fix at a time.`);
  const k = costOf(G, id);
  let w = c.w;
  if (k.cash) {
    if (G.co.cash < k.cash) return say(G, `That costs ${money(k.cash)}; the company has ${money(G.co.cash)}.`);
    addCash(G, -k.cash);
  } else if (k.slow) {
    G.flags.buildPenalty = Math.min(G.flags.buildPenalty == null ? 1 : G.flags.buildPenalty, 0.6);
    G.flags.buildPenaltyWeeks = Math.max(G.flags.buildPenaltyWeeks || 0, k.slow);
    if (id === 'bugs') (debt(G, -8), qual(G, 2));
  } else if (k.you) {
    if (G.focus.left < 1) return say(G, `(out of focus this week — the first check-in calls are yours to make. 'end' starts the next week.)`);
    G.focus.left--;
    G.wk.acted++;
    energy(G, -4);
    G.flags.focusPenalty = Math.max(G.flags.focusPenalty || 0, 1);
    if (G.team.some((e) => e.role === 'support')) w = 2;
  } else if (id === 'wrong') G.m.conv *= 0.92;
  else {
    G.b.price = Math.max(1, Math.round(G.b.price * 0.96));
    recalcMrr(G);
  }
  lk.prog = { id, at: G.week + w };
  agendaAdd(G, lk.prog.at, `the fix for “${c.n.toLowerCase()}” shows in the numbers`, 'leak');
  say(G, `🩹 You commit to ${c.fix} (${k.text}). In ${w} week${w > 1 ? 's' : ''} the cancellations will say whether “${c.n.toLowerCase()}” was a real reason — you have heard it ${lk.clues[id]}×.`);
}

export function leakCmd(G, cmd, args) {
  if (cmd === 'leavers' || cmd === 'churned' || cmd === 'exitcalls' || cmd === 'exits') return leavers(G), true;
  if (cmd === 'leaks' || cmd === 'retention' || cmd === 'leak') return leaksView(G).forEach((l) => say(G, l)), true;
  if (cmd === 'plug' || cmd === 'fix') return plug(G, args[0]), true;
  return false;
}
// one status line from Act II on, until the three real reasons are fixed
export function leakLine(G) {
  if (!open(G)) return null;
  const lk = init(G);
  if (lk.fixed.length >= 3) return null;
  const ks = known(G).filter((id) => !lk.fixed.includes(id) && !lk.tried.includes(id));
  const top = most(G, ks);
  const p = lk.prog;
  return `🩹 Why they leave: churn ${churnMo(G).toFixed(1)}%/mo · ${lk.fixed.length}/3 real reasons fixed · ${p ? `fixing “${CAUSES[p.id].n.toLowerCase()}” (${Math.max(1, p.at - G.week)}w)` : top && lk.clues[top] >= 3 ? `“${CAUSES[top].n.toLowerCase()}” heard ${lk.clues[top]}× → 'plug ${known(G).indexOf(top) + 1}'` : `'leavers' calls three who cancelled`}${ks.length ? ` · 'leaks'` : ''}`;
}
export const leakOpen = open;
// fabricated state for the deck check and the fuzzer
export function leakFake(G) {
  const lk = init(G);
  lk.lastLost = G.week;
  for (const id of lk.real.slice(0, 2)) lk.clues[id] = 3;
}
