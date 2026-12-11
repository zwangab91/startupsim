// DEFAULT ALIVE — the executive team. A VP is not a salary line. Each one runs something every week so
// the founder does not have to, follows a standing order ('order <role> <what>'), tells you what they
// did, and now and then fights another executive over something only the CEO can settle. A weak
// executive does the same job badly, which is its own kind of information.
import { ROLES, SMB_NAMES, ENT_NAMES } from './data.js';
import { clamp, chance, pick, money } from './util.js';
import { say, story, dept, addCash, brand, debt, qual, netBurnW, morale, rep, addCust, recalcMrr, fmtCust } from './core.js';
import { workDeal, newDeal, dealMax } from './deals.js';
import { expAuto } from './market.js';
import { genCand, removeEmployee } from './team.js';
import { EVENTS } from './events.js';

const EXECS = ['vpsales', 'cmo', 'cto', 'coo', 'cfo'];
const ALIAS = { sales: 'vpsales', vps: 'vpsales', marketing: 'cmo', vpm: 'cmo', eng: 'cto', engineering: 'cto', vpe: 'cto', ops: 'coo', finance: 'cfo', money: 'cfo' };
// the first order of each role is what a new executive does unless told otherwise
export const ORDERS = {
  vpsales: {
    close: 'works the hottest open deal personally, every week',
    hunt: 'opens doors: brings in new named deals and leaves the closing to you and the reps',
  },
  cmo: {
    test: 'runs growth experiments whenever a slot and a promising idea are free (no focus from you; the company still pays)',
    brand: 'builds the brand every week and runs no experiments',
  },
  cto: {
    steady: 'keeps a slice of engineering on cleanup: tech debt above 40% gets paid down while the roadmap moves',
    speed: 'everything on the roadmap: more gets built, and the debt grows with it',
    craft: 'polish over pace: quality climbs every week, a little less gets built',
  },
  coo: {
    people: 'sits down every week with whoever is closest to quitting',
    costs: 'squeezes vendors, tools and contracts: every cost line comes down a little; nobody is watching morale',
  },
  cfo: {
    treasury: 'puts idle cash to work: about 4% a year on everything beyond six months of spending',
    books: 'keeps the company ready to be looked at: investors trust the numbers, and a buyer finds less to haggle over',
  },
};
const first = (n) => String(n).split(' ')[0];
const title = (e) => ROLES[e.role].name;
const X = (G) => G.xo || (G.xo = { orders: {}, did: {}, said: 0 });
const execOf = (G, role) => G.team.find((e) => e.role === role) || null;
export const execOrder = (G, role) => (execOf(G, role) ? X(G).orders[role] || Object.keys(ORDERS[role])[0] : null);
// how well they do the job: skill, mood, and whether they are a passenger
const eff = (e) => clamp(0.28 + e.skill * 0.07, 0.3, 0.95) * (e.morale < 30 ? 0.5 : 1) * (e.traits.includes('coaster') ? 0.45 : 1);
const did = (G, role, k, n = 1) => {
  const d = (X(G).did[role] = X(G).did[role] || {});
  d[k] = (d[k] || 0) + n;
};

// what the executives change in the weekly formulas, through mod() in core.js
function modifiers(G) {
  const m = {};
  const cto = execOf(G, 'cto');
  const coo = execOf(G, 'coo');
  if (cto) {
    const o = execOrder(G, 'cto');
    if (o === 'speed') m.build = 1 + 0.012 * cto.skill * eff(cto);
    if (o === 'craft') m.build = 0.95;
  }
  if (coo && execOrder(G, 'coo') === 'costs') m.cost = 1 - 0.004 * coo.skill * eff(coo);
  return m;
}

export function execWeekly(G) {
  const x = X(G);
  const here = EXECS.map((r) => execOf(G, r)).filter(Boolean);
  if (!here.length) return void (G.xm = null);
  const lines = [];
  const tell = (pri, text) => lines.push({ pri, text: `👔 ${text}` });
  for (const e of here) {
    const o = execOrder(G, e.role);
    const k = eff(e);
    const nm = `${first(e.name)} (${title(e)})`;
    x.did[e.role] = x.did[e.role] || {};
    x.did[e.role].weeks = (x.did[e.role].weeks || 0) + 1;
    if (e.role === 'vpsales' && G.p.launched && G.dl) {
      if (o === 'close') {
        const d = G.dl.list.filter((q) => q.touched !== G.week).sort((a, b) => b.heat - a.heat)[0];
        if (d) {
          const before = G.b.mrr;
          const out = workDeal(G, d, { name: e.name, skill: e.skill * 1.15 * (k / 0.95) });
          did(G, 'vpsales', 'worked');
          const won = out.find((l) => /^✍/.test(l));
          if (won) did(G, 'vpsales', 'closed'), did(G, 'vpsales', 'mrr', Math.max(0, G.b.mrr - before)), tell(3, won);
          else if (out[0]) tell(1, out[0]);
        }
      } else if (G.dl.list.length < dealMax(G) + 2 && chance(G, 0.3 * k)) {
        const d = newDeal(G, 'exec', { heat: 6 });
        did(G, 'vpsales', 'opened');
        tell(2, `${nm} opened a door: ${d.n} are talking to you now (deal #${d.id}, 'deals').`);
      }
    }
    if (e.role === 'cmo' && G.p.launched) {
      if (o === 'test') {
        const r = expAuto(G, e.skill * (k / 0.95));
        if (r) did(G, 'cmo', 'tests'), tell(2, `${nm} started an experiment on their own call: ${r.n} (${money(r.cost)}, results in ${r.wks}w).`);
      } else {
        brand(G, 0.5 + e.skill * 0.35 * k);
        did(G, 'cmo', 'brandWeeks');
        if (x.did.cmo.brandWeeks % 6 === 1) tell(0, `${nm} keeps the name in front of people: brand ${Math.round(G.co.brand)}.`);
      }
    }
    if (e.role === 'cto') {
      if (o === 'steady' && G.p.debt > 40) {
        const d0 = G.p.debt;
        debt(G, -(0.25 + e.skill * 0.06) * k);
        did(G, 'cto', 'paid', d0 - G.p.debt);
        if (Math.floor(d0 / 5) !== Math.floor(G.p.debt / 5)) tell(1, `${nm} kept cleanup going alongside the roadmap: tech debt is down to ${Math.round(G.p.debt)}%.`);
      } else if (o === 'speed') {
        debt(G, 0.35);
        did(G, 'cto', 'fast');
        if (x.did.cto.fast % 8 === 1) tell(0, `${nm} has everyone on the roadmap. It ships faster; nobody is cleaning up (tech debt ${Math.round(G.p.debt)}%).`);
      } else if (o === 'craft') {
        const q0 = G.p.quality;
        qual(G, (0.12 + e.skill * 0.035) * k);
        did(G, 'cto', 'polish', G.p.quality - q0);
        if (Math.floor(q0 / 4) !== Math.floor(G.p.quality / 4)) tell(1, `${nm} holds the bar: product quality ${Math.round(G.p.quality)}.`);
      }
    }
    if (e.role === 'coo' && o === 'people') {
      const low = G.team.filter((p) => p !== e && p.morale < 55).sort((a, b) => a.morale - b.morale)[0];
      if (low) {
        const m0 = low.morale;
        low.morale = clamp(low.morale + (5 + e.skill * 0.9) * k, 0, 100);
        did(G, 'coo', 'talks');
        if (m0 < 30) did(G, 'coo', 'saved'), tell(2, `${nm} sat down with ${first(low.name)}, who was a bad week away from quitting (morale ${Math.round(m0)} → ${Math.round(low.morale)}).`);
        else if (x.did.coo.talks % 5 === 1) tell(0, `${nm} is doing the rounds: this week ${first(low.name)}, who needed it.`);
      }
    }
    if (e.role === 'cfo' && o === 'treasury') {
      const idle = G.co.cash - Math.max(0, netBurnW(G)) * 26;
      if (idle > 50000) {
        const got = Math.round(((idle * 0.04) / 52) * (k / 0.95));
        addCash(G, got);
        did(G, 'cfo', 'interest', got);
        if (G.week % 13 === 0) tell(1, `${nm} had the idle cash in treasuries all quarter: ${money(x.did.cfo.interest)} of interest so far.`);
      }
    }
    // a brilliant jerk with a department under them costs you people
    if (e.traits.includes('toxic') && chance(G, 0.05)) {
      const under = dept(G, ROLES[e.role].dept).filter((p) => p !== e && !ROLES[p.role].exec);
      if (under.length) {
        morale(G, -5, (p) => under.includes(p));
        tell(2, `Two people in ${ROLES[e.role].dept === 'eng' ? 'engineering' : ROLES[e.role].dept} asked about transferring out from under ${first(e.name)}. Nobody says why out loud. ('1on1 ${e.id}', or 'fire ${e.id}')`);
      }
    }
  }
  G.xm = modifiers(G);
  // at most two voices a week, the ones with news first
  lines.sort((a, b) => b.pri - a.pri);
  for (const l of lines.slice(0, 2)) story(G, l.text);
}

function summary(G, e) {
  const d = X(G).did[e.role] || {};
  switch (e.role) {
    case 'vpsales':
      return [d.worked ? `${d.worked} deal conversation${d.worked === 1 ? '' : 's'}` : '', d.closed ? `${d.closed} closed (${money(d.mrr || 0)} MRR)` : '', d.opened ? `${d.opened} new deal${d.opened === 1 ? '' : 's'} opened` : ''];
    case 'cmo':
      return [d.tests ? `${d.tests} experiment${d.tests === 1 ? '' : 's'} started` : '', d.brandWeeks ? `${d.brandWeeks} weeks of brand work` : ''];
    case 'cto':
      return [d.paid ? `${Math.round(d.paid)} points of tech debt paid down` : '', d.polish ? `+${Math.round(d.polish)} quality` : '', d.fast ? `${d.fast} weeks flat out` : ''];
    case 'coo':
      return [d.talks ? `${d.talks} hard conversations` : '', d.saved ? `${d.saved} resignation${d.saved === 1 ? '' : 's'} headed off` : ''];
    case 'cfo':
      return [d.interest ? `${money(d.interest)} of interest earned` : ''];
  }
  return [];
}

export function execView(G) {
  const here = EXECS.map((r) => execOf(G, r)).filter(Boolean);
  const out = [`THE EXECUTIVE TEAM — each runs a department so you do not have to. 'order <role> <what>' changes a standing order (free, takes effect this week).`];
  if (!here.length) out.push(`  You have no executives. Past a dozen people in a department, nobody is steering it. ('recruit cto|vpsales|cmo|coo|cfo')`);
  for (const e of here) {
    const o = execOrder(G, e.role);
    const done = summary(G, e).filter(Boolean);
    const flag = e.traits.includes('toxic') && e.seen.includes('toxic') ? ' · a brilliant jerk' : e.traits.includes('coaster') && e.seen.includes('coaster') ? ' · coasting' : '';
    out.push(`  ${e.role.padEnd(8)} ${e.name} — ${title(e)}, skill ${e.skill}, morale ${Math.round(e.morale)}${flag}`);
    out.push(`           order: ${o.toUpperCase()} — ${ORDERS[e.role][o]}`);
    if (done.length) out.push(`           so far: ${done.join(' · ')}`);
    for (const [k, t] of Object.entries(ORDERS[e.role])) if (k !== o) out.push(`           or 'order ${e.role} ${k}': ${t}`);
  }
  const miss = EXECS.filter((r) => !execOf(G, r));
  if (here.length && miss.length) out.push(`  Empty chairs: ${miss.map((r) => `${ROLES[r].name} ('recruit ${r}')`).join(' · ')}`);
  return out;
}

export function execCmd(G, cmd, args) {
  if (cmd === 'execs' || cmd === 'exec' || cmd === 'executives') return execView(G).forEach((l) => say(G, l)), true;
  if (cmd !== 'order') return false;
  const role = ALIAS[String(args[0] || '').toLowerCase()] || String(args[0] || '').toLowerCase();
  const what = String(args[1] || '').toLowerCase();
  if (!ORDERS[role]) return say(G, `Order whom? ${EXECS.join(' · ')} — 'execs' shows who you have and what they are doing.`), true;
  const e = execOf(G, role);
  if (!e) return say(G, `You have no ${ROLES[role].name}. ('recruit ${role}')`), true;
  if (!ORDERS[role][what]) return say(G, `${first(e.name)} can be told: ${Object.entries(ORDERS[role]).map(([k, t]) => `'${k}' (${t})`).join(' · ')}`), true;
  X(G).orders[role] = what;
  G.xm = modifiers(G);
  say(G, `👔 ${first(e.name)} (${title(e)}): ${what.toUpperCase()} — ${ORDERS[role][what]}.`);
  return true;
}

// one line for the team screen
export function execLine(G) {
  const here = EXECS.map((r) => execOf(G, r)).filter(Boolean);
  if (!here.length) return null;
  return `  Executives: ${here.map((e) => `${first(e.name)} (${e.role}: ${execOrder(G, e.role)})`).join(' · ')} → 'execs'`;
}

// ───────────────────────── when two of them want opposite things ─────────────────────────
const focusPenalty = (G, n) => (G.flags.focusPenalty = (G.flags.focusPenalty || 0) + n);
const custName = (G) => pick(G, G.co.sector === 'enterprise' ? ENT_NAMES : SMB_NAMES);
const ev = (id, def) => (EVENTS[id] = { id, w: 1, cd: 40, ...def });

ev('xo_promise', {
  w: 2, cd: 45,
  when: (G) => G.p.launched && !!execOf(G, 'vpsales') && !!execOf(G, 'cto') && G.b.cust > 50,
  setup: (G) => {
    const f = G.p.backlog.filter((b) => !b.bet && b.id !== G.p.cur)[0];
    return { c: custName(G), f: f ? f.n : 'a custom integration', n: Math.max(3, Math.round(G.b.cust * 0.02)), s: execOf(G, 'vpsales').id, t: execOf(G, 'cto').id };
  },
  title: 'Sales Promised It',
  text: (G, d) => {
    const s = G.team.find((e) => e.id === d.s);
    const t = G.team.find((e) => e.id === d.t);
    return `${s ? first(s.name) : 'Your VP Sales'} told ${d.c} that “${d.f}” ships next month. ${t ? first(t.name) : 'Your CTO'} heard about it from the customer. It is not on the roadmap. Both of them are in your office, not looking at each other. The contract is worth ${fmtCust(G, d.n)} (${money(d.n * G.b.price)} MRR).`;
  },
  choices: [
    {
      l: 'A promise is a promise. Engineering builds it.',
      r: (G, d) => {
        addCust(G, d.n);
        recalcMrr(G);
        debt(G, 7);
        const t = G.team.find((e) => e.id === d.t);
        if (t) t.morale = clamp(t.morale - 16, 0, 100);
        morale(G, -3, (e) => ROLES[e.role].dept === 'eng');
        return `${d.c} signs. Engineering drops what it was doing and ships something held together with tape (+${money(d.n * G.b.price)} MRR, tech debt up). ${t ? first(t.name) : 'Your CTO'} says “understood” in a way that means the opposite.`;
      },
    },
    {
      l: 'Engineering owns the roadmap. Walk it back.',
      r: (G, d) => {
        const s = G.team.find((e) => e.id === d.s);
        if (s) s.morale = clamp(s.morale - 16, 0, 100);
        morale(G, -3, (e) => ROLES[e.role].dept === 'sales');
        rep(G, -1);
        return `${s ? first(s.name) : 'Your VP Sales'} makes the call. ${d.c} goes quiet, then goes elsewhere. The roadmap is intact, and your sales team has learned what your word is worth when they give it for you.`;
      },
    },
    {
      l: 'Call the customer yourself. Reset the date honestly.',
      r: (G, d) => {
        focusPenalty(G, 1);
        if (chance(G, 0.55)) {
          const n = Math.round(d.n * 0.6);
          addCust(G, n);
          recalcMrr(G);
          return `An awkward hour on the phone. They respect being told the truth and sign for a smaller start (+${money(n * G.b.price)} MRR), with the feature dated for when it will be real. (−1 focus next week)`;
        }
        return `An awkward hour on the phone. They thank you for the honesty and sign with someone who promised more. Both of your executives saw you take the hit yourself. (−1 focus next week)`;
      },
    },
  ],
});

ev('xo_budget', {
  w: 2, cd: 45,
  when: (G) => G.p.launched && !!execOf(G, 'cmo') && !!execOf(G, 'cfo') && G.b.ads > 2000,
  setup: (G) => ({ m: execOf(G, 'cmo').id, f: execOf(G, 'cfo').id, up: Math.round((G.b.ads * 0.4) / 100) * 100 }),
  title: 'The Budget Meeting',
  text: (G, d) => {
    const m = G.team.find((e) => e.id === d.m);
    const f = G.team.find((e) => e.id === d.f);
    return `${m ? first(m.name) : 'Your VP Marketing'} wants ${money(d.up)} a week more for ads: “the channel is working, and it will not be this cheap in a year.” ${f ? first(f.name) : 'Your CFO'} has a slide showing each new customer costs more than the last. They have stopped arguing with each other and started arguing at you.`;
  },
  choices: [
    {
      l: 'Fund it. Growth is the job.',
      r: (G, d) => {
        G.b.ads += d.up;
        const f = G.team.find((e) => e.id === d.f);
        if (f) f.morale = clamp(f.morale - 12, 0, 100);
        return `Ads go to ${money(G.b.ads)} a week. ${f ? first(f.name) : 'Your CFO'} updates the forecast without comment and sends it to the board a day early. ('ads <$>' changes it back)`;
      },
    },
    {
      l: 'Hold the budget. Prove the payback first.',
      r: (G, d) => {
        const m = G.team.find((e) => e.id === d.m);
        if (m) m.morale = clamp(m.morale - 12, 0, 100);
        return `The budget stays where it is. ${m ? first(m.name) : 'Your VP Marketing'} nods and spends the afternoon on the phone with the door closed.`;
      },
    },
    {
      l: 'A quarter of the ask, for six weeks, with a number attached.',
      r: (G, d) => {
        G.b.ads += Math.round((d.up * 0.25) / 100) * 100;
        morale(G, -4, (e) => e.id === d.m || e.id === d.f);
        focusPenalty(G, 1);
        return `Nobody is happy and everybody can live with it. You spend a morning writing down what “working” means so the next argument is about a number. Ads: ${money(G.b.ads)} a week. (−1 focus next week)`;
      },
    },
  ],
});

ev('xo_outgrown', {
  w: 2, cd: 60,
  when: (G) => G.team.length >= 30 && G.team.some((e) => ROLES[e.role].exec && e.skill <= 5 && G.week - e.joined > 20),
  setup: (G) => ({ e: G.team.filter((e) => ROLES[e.role].exec && e.skill <= 5 && G.week - e.joined > 20).sort((a, b) => a.skill - b.skill)[0].id }),
  title: 'Outgrown',
  text: (G, d) => {
    const e = G.team.find((x) => x.id === d.e);
    if (!e) return `A board member wanted to talk about your executive team. The person in question has already left.`;
    return `A board member says it quietly, after the meeting: ${first(e.name)} was a great first ${title(e)}. The company is several times the size it was. The ${ROLES[e.role].dept === 'eng' ? 'engineering' : ROLES[e.role].dept} team is run the way a team of five is run, and it is not five people any more.`;
  },
  choices: [
    {
      l: 'Hire someone senior over them.',
      r: (G, d) => {
        const e = G.team.find((x) => x.id === d.e);
        if (!e) return `There is nothing left to decide.`;
        const role = e.role;
        const pay = Math.round(e.salary / 4);
        addCash(G, -pay);
        morale(G, -6, (p) => ROLES[p.role].dept === ROLES[role].dept);
        removeEmployee(G, e);
        const c = genCand(G, role, 2);
        c.skill = Math.max(c.skill, 8);
        c.shown = c.skill;
        c.interviewed = true;
        G.cands.push(c);
        return `${first(e.name)} takes it with more grace than you would have, and a quarter's pay (${money(pay)}). The search firm sends ${c.name}, who has done this at ten times your size and is waiting on an offer. ('cands')`;
      },
    },
    {
      l: 'Coach them into the job. An hour a week, for a quarter.',
      r: (G, d) => {
        const e = G.team.find((x) => x.id === d.e);
        if (!e) return `There is nothing left to decide.`;
        focusPenalty(G, 1);
        if (chance(G, 0.3 + G.f.skills.lead * 0.04)) {
          e.skill = Math.min(10, e.skill + 2);
          e.morale = clamp(e.morale + 10, 0, 100);
          return `It takes a quarter of Thursdays. Somewhere in the second month ${first(e.name)} stops asking you what to do and starts telling you what they did. (skill ${e.skill}, −1 focus next week)`;
        }
        e.morale = clamp(e.morale - 8, 0, 100);
        return `You give it a quarter of Thursdays. ${first(e.name)} tries hard, and it is still the same person in a job that moved. You both know it now. (−1 focus next week)`;
      },
    },
    {
      l: 'They stay. Loyalty goes both ways.',
      r: (G, d) => {
        const e = G.team.find((x) => x.id === d.e);
        if (!e) return `There is nothing left to decide.`;
        e.morale = clamp(e.morale + 8, 0, 100);
        return `You tell the board member you heard them. ${first(e.name)} never knows the conversation happened, and the department keeps running the way it runs.`;
      },
    },
  ],
});
