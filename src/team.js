// Hiring, firing, morale, attrition.
import { ROLES, TRAITS, FIRST, LAST } from './data.js';
import { rnd, ri, pick, chance, gauss, clamp, sigmoid, money } from './util.js';
import { say, story, news, energy, xp, morale, valuation, runwayWeeks, growthMo, dept, spanIssue, effFit, addCash, dilute, debt, later, rep, costs, deptOutput, netBurnW, selfFunded, personalBurnW, empOutput } from './core.js';

export function personName(G) {
  // two Gretas in a company of twelve is one too many: first names stay unique for as long as the list allows
  // …and nobody shares a first name with the founder, the player, a rival's founder, or someone who already left
  const gone = G.gone || (G.gone = []);
  const firsts = new Set([...G.team, ...G.cands, ...(G.cof ? [G.cof] : [])].map((e) => e.name.split(' ')[0]));
  for (const n of [G.f && G.f.name, G.player, ...gone, ...(G.rivals || []).map((r) => r.founder)]) if (n) firsts.add(String(n).split(' ')[0].replace(/^./, (c) => c.toUpperCase()));
  for (let i = 0; i < 40; i++) {
    const f = pick(G, FIRST);
    if (i < 32 && firsts.has(f)) continue;
    const n = f + ' ' + pick(G, LAST);
    if (!G.team.some((e) => e.name === n) && !G.cands.some((c) => c.name === n) && (!G.cof || G.cof.name !== n) && !gone.includes(n)) return n;
  }
  return pick(G, FIRST) + ' ' + pick(G, LAST);
}
export function marketSalary(G, role, skill) {
  return Math.round((ROLES[role].salary * (0.55 + skill * 0.09) * (1 + G.clim.v * 0.08)) / 1000) * 1000;
}
const UPSIDE = [5, 4, 2.2, 1.4, 1.0, 0.8, 0.7, 0.6];
function eqWorth(G, eqPct) {
  return ((eqPct / 100) * valuation(G) * UPSIDE[G.co.stage]) / 4; // perceived $/yr
}
function attract(G, c, salary, eq) {
  const mkt = marketSalary(G, c.role, c.skill);
  let wS = 1,
    wE = 1;
  if (c.traits.includes('mercenary')) wE = 0.35;
  if (c.traits.includes('missionary')) (wE = 1.8), (wS = 0.9);
  let a = (wS * salary) / mkt + (wE * eqWorth(G, eq)) / mkt;
  a += G.f.rep / 250 + G.co.stage * 0.04;
  if (G.p.launched && effFit(G) > 55) a += 0.07;
  if (G.co.brand > 150) a += 0.04;
  if (runwayWeeks(G) < 14) a -= 0.15;
  if (ROLES[c.role].exec && G.co.stage < 3) a -= 0.1;
  return a;
}
function defaultAsk(G, c) {
  const mkt = marketSalary(G, c.role, c.skill);
  const early = G.co.stage < 2;
  let salary = Math.round((mkt * (early ? 0.8 : 0.97)) / 1000) * 1000;
  if (c.traits.includes('mercenary')) salary = Math.round((mkt * 1.08) / 1000) * 1000;
  // find equity that brings attractiveness to ~1.13
  let eq = 0;
  for (let i = 0; i < 60; i++) {
    if (attract(G, c, salary, eq) >= 1.13) break;
    eq += eq < 0.2 ? 0.02 : eq < 1 ? 0.1 : 0.25;
  }
  const maxEq = ROLES[c.role].exec ? 6 : 4;
  if (eq > maxEq) {
    eq = maxEq;
    salary = Math.round((mkt * 1.05) / 1000) * 1000;
  }
  return { salary, eq: Math.round(eq * 100) / 100 };
}

export function genCand(G, role, bonus = 0) {
  const R = ROLES[role];
  let skill = clamp(Math.round(gauss(G, 5.1 + bonus + (R.exec ? 1 : 0), 1.7)), 1, 10);
  const traits = [];
  const roll = (p, t) => {
    if (chance(G, p) && traits.length < 2) traits.push(t);
  };
  if (skill >= 7) roll(0.22, 'rockstar');
  roll(0.09, 'toxic');
  if (!traits.includes('rockstar') && !traits.includes('toxic')) roll(0.08, 'coaster');
  roll(0.12, 'mentor');
  roll(0.14, 'loyal');
  roll(0.12, 'flight');
  roll(0.14, 'workhorse');
  roll(0.1, 'slowstart');
  if (chance(G, 0.18)) traits.push(chance(G, 0.5) ? 'mercenary' : 'missionary');
  const shown = traits.includes('coaster') ? clamp(skill + 2, 1, 10) : skill;
  const off = ri(G, -1, 1);
  const c = {
    id: G.nid++, name: personName(G), role, skill, shown,
    lo: clamp(shown - 2 + off, 1, 10), hi: clamp(shown + 2 + off, 1, 10),
    traits, seen: traits.filter((t) => TRAITS[t].vis), interviewed: false,
    expires: G.week + 6,
  };
  const ask = defaultAsk(G, c);
  c.ask = ask.salary;
  c.askEq = ask.eq;
  return c;
}

export function findPerson(list, key) {
  if (key == null) return null;
  key = String(key).toLowerCase().replace('#', '');
  const idn = parseInt(key, 10);
  if (!isNaN(idn)) return list.find((x) => x.id === idn) || null;
  return list.find((x) => x.name.toLowerCase().startsWith(key)) || list.find((x) => x.name.toLowerCase().includes(key)) || null;
}

export function candLine(G, c) {
  const sk = c.interviewed ? `skill ${c.shown}/10` : `skill ${c.lo}–${c.hi}?`;
  const tr = c.seen.length ? ' · ' + c.seen.map((t) => TRAITS[t].n).join(', ') : '';
  const left = c.expires - G.week;
  return `  #${c.id} ${c.name} — ${ROLES[c.role].name}, ${sk}${tr} · asks ${money(c.ask)} + ${c.askEq}% · ${c.interviewed ? 'interviewed' : 'not interviewed'} · ${left}w left`;
}

export function recruit(G, role, quiet) {
  const bonus = (G.perks.includes('alumni') ? 0.7 : 0) + G.f.skills.lead * 0.06 + G.f.rep / 120 + G.co.stage * 0.12 + Math.min(G.co.brand / 600, 0.5);
  let n = 2 + (G.perks.includes('alumni') ? 1 : 0) + (chance(G, 0.35) ? 1 : 0);
  if (ROLES[role].exec) n = Math.max(1, n - 1);
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = genCand(G, role, bonus);
    G.cands.push(c);
    out.push(c);
  }
  if (!quiet) {
    say(G, `You work your network and job boards for ${/^[AEIOU]/.test(ROLES[role].name) ? 'an' : 'a'} ${ROLES[role].name}. ${n} candidates surface:`);
    for (const c of out) say(G, candLine(G, c));
    say(G, `  → 'interview <#>' to learn more (1 focus), 'offer <#> [salary] [equity%]' to hire.`);
  }
  return out;
}

export function interview(G, c) {
  c.interviewed = true;
  const pReveal = 0.45 + G.f.skills.lead * 0.05;
  for (const t of c.traits) {
    if (c.seen.includes(t)) continue;
    const sneaky = t === 'toxic' || t === 'coaster' || t === 'flight';
    if (!sneaky || chance(G, pReveal)) c.seen.push(t);
  }
  if (c.traits.includes('coaster') && c.seen.includes('coaster')) c.shown = c.skill;
  c.lo = c.hi = c.shown;
  say(G, `You spend an afternoon with ${c.name}.`);
  say(G, candLine(G, c));
  const vibe = [];
  if (c.seen.includes('rockstar')) vibe.push('Whiteboards circles around you. Genuinely exceptional.');
  if (c.seen.includes('toxic')) vibe.push('Brilliant — but trashed every former colleague by name. Red flag.');
  if (c.seen.includes('coaster')) vibe.push('Polished answers, but the references were oddly lukewarm.');
  if (c.seen.includes('flight')) vibe.push('Mentions three other offers. Twice.');
  if (c.seen.includes('mentor')) vibe.push('Lights up talking about people they have coached.');
  if (c.seen.includes('loyal')) vibe.push('Eight years at one company. Sticks around.');
  if (!vibe.length) vibe.push(c.shown >= 7 ? 'Strong. No obvious red flags.' : c.shown >= 5 ? 'Solid, unspectacular.' : 'Honestly? Underwhelming.');
  for (const v of vibe) say(G, '  “' + v + '”');
  xp(G, 'lead', 1);
}

export function addEmployee(G, c, salary, eq) {
  const e = {
    id: c.id, name: c.name, role: c.role, skill: c.skill, salary, equity: eq, morale: 78,
    traits: c.traits, seen: c.seen.slice(), joined: G.week, lastTalk: G.week,
  };
  // equity comes out of the pool first, then dilutes everyone
  if (eq > 0) {
    if (G.cap.pool >= eq) {
      G.cap.pool -= eq;
      G.cap.emp += eq;
    } else {
      const need = eq - G.cap.pool;
      G.cap.emp += G.cap.pool;
      G.cap.pool = 0;
      dilute(G, need / 100);
      G.cap.emp += need;
    }
  }
  G.team.push(e);
  G.st.hires++;
  return e;
}

export function offer(G, c, salary, eq) {
  // one chair per executive role
  if (ROLES[c.role].exec && G.team.some((e) => e.role === c.role)) {
    const cur = G.team.find((e) => e.role === c.role);
    say(G, `You already have a ${ROLES[c.role].name} (${cur.name}). Two people cannot hold one chair — 'fire ${cur.id}' first if ${c.name} is the one you want.`);
    return false;
  }
  const mkt = marketSalary(G, c.role, c.skill);
  if (salary == null || isNaN(salary)) salary = c.ask;
  if (eq == null || isNaN(eq)) eq = c.askEq;
  if (salary > 0 && salary < 1000) salary *= 1000; // "120" means 120k
  eq = clamp(eq, 0, 25);
  // nobody takes an executive chair for salary alone
  if (ROLES[c.role].exec) {
    const ask0 = c.askEq0 == null ? c.askEq : c.askEq0;
    const need = Math.min(ask0, Math.max(0.4, Math.round(ask0 * 5) / 10));
    if (eq < need) {
      say(G, `${c.name}: “A ${ROLES[c.role].name} with no ownership is a contractor with a title. I am not leaving my job for that.” (Wants at least ${need}% — 'offer ${c.id} ${Math.round(salary / 1000)}k ${need}'.)`);
      return false;
    }
  }
  const floor = mkt * (c.traits.includes('missionary') ? 0.2 : 0.4);
  if (salary < floor) {
    say(G, `${c.name} laughs, not unkindly. “I have rent.” (Needs at least ~${money(floor)} salary.)`);
    return false;
  }
  // a hire the bank account cannot carry: say so once, with the cheaper shape most founders use
  {
    const rw0 = runwayWeeks(G);
    const nb = netBurnW(G) + (selfFunded(G) ? Math.max(0, personalBurnW(G)) : 0) + (salary * 1.2) / 52;
    const funds = G.co.cash + (selfFunded(G) ? Math.max(0, G.f.savings) : 0);
    const rw1 = nb > 0 ? funds / nb : Infinity;
    if (rw1 < 30 && rw1 < rw0 * 0.75 && G.flags.hireWarn !== c.id + ':' + salary) {
      G.flags.hireWarn = c.id + ':' + salary;
      const lean = Math.max(Math.ceil((floor * 1.05) / 1000) * 1000, Math.round((mkt * 0.45) / 1000) * 1000);
      const leanEq = Math.round(Math.max(c.askEq * 3, 1.5) * 10) / 10;
      say(G, `⚠ ${c.name} at ${money(salary)}/yr takes your runway from ${rw0 === Infinity ? 'unlimited' : Math.round(rw0 / 4.33) + ' months'} to about ${Math.max(1, Math.round(rw1 / 4.33))} months. NOT hired yet.`);
      say(G, `   Founders this early usually pay in ownership instead of cash — try 'offer ${c.id} ${Math.round(lean / 1000)}k ${leanEq}' (${money(lean)} + ${leanEq}%), raise money first ('raise'), or repeat the same offer to go ahead anyway.`);
      return false;
    }
  }
  if (c.ask0 == null) (c.ask0 = c.ask), (c.askEq0 = c.askEq); // what they first asked for always closes
  const a = attract(G, c, salary, eq);
  const p = sigmoid((a - 1.06) * 11);
  const r = rnd(G);
  if (r < p || (salary >= c.ask && eq >= c.askEq) || (salary >= c.ask0 && eq >= c.askEq0)) {
    const out0 = deptOutput(G, 'eng') + deptOutput(G, 'sales') + deptOutput(G, 'marketing') + deptOutput(G, 'support');
    const burn0 = netBurnW(G) * 4.33;
    const e = addEmployee(G, c, salary, eq);
    G.cands = G.cands.filter((x) => x !== c);
    say(G, `✅ ${c.name} signs! ${ROLES[c.role].name} · ${money(salary)}/yr + ${eq}% equity. Starts this week.`);
    const dOut = deptOutput(G, 'eng') + deptOutput(G, 'sales') + deptOutput(G, 'marketing') + deptOutput(G, 'support') - out0;
    const full = empOutput(G, { ...e, joined: G.week - 30 });
    const what = { eng: `about +${Math.round(full)} build points every week without you touching the keyboard once they know the codebase (about ${e.traits.includes('slowstart') ? 10 : 4} weeks; +${Math.round(dOut)} this week)`, design: `higher product quality week after week, and a little build speed`, sales: `leads worked and closed every week, plus one named deal a week moved forward on their own`, marketing: `a steady stream of leads and a brand that builds every week`, support: `lower churn, and customer requests feeding the roadmap`, ops: `admin off your plate — everything you do costs 15% less energy` }[c.role];
    const nb = netBurnW(G) * 4.33;
    say(G, `   What you get: ${what || 'leadership for that team (their whole department works better)'}. What it costs: ${burn0 > 0 ? 'burn ' + money(burn0) : 'profit ' + money(-burn0)}/mo → ${nb > 0 ? 'burn ' + money(nb) : 'profit ' + money(-nb)}/mo, runway ${runwayWeeks(G) === Infinity ? 'unlimited' : Math.round(runwayWeeks(G) / 4.33) + ' months'}.`);
    morale(G, 2);
    if (G.team.length === 1) story(G, `First hire: ${c.name}. It's not just you anymore.`);
    return e;
  }
  if (r < p + 0.38 && !c.countered) {
    c.countered = true;
    const ask = defaultAsk(G, c);
    c.ask = Math.max(ask.salary, salary);
    c.askEq = Math.max(ask.eq, eq);
    if (c.ask === salary && c.askEq === eq) c.askEq = Math.round((eq + 0.1) * 100) / 100;
    say(G, `↩ ${c.name} counters: “I'm in at ${money(c.ask)} + ${c.askEq}%.” ('offer ${c.id}' to accept the counter)`);
    return false;
  }
  G.cands = G.cands.filter((x) => x !== c);
  say(G, `❌ ${c.name} declines. “I'm going with another offer. Good luck though!”`);
  return false;
}

export function removeEmployee(G, e, vestReturn = true) {
  G.team = G.team.filter((x) => x !== e);
  (G.gone = G.gone || []).push(e.name);
  if (G.gone.length > 24) G.gone.shift();
  if (vestReturn && e.equity > 0) {
    const tenure = G.week - e.joined;
    const vested = tenure < 52 ? 0 : Math.min(1, tenure / 208);
    const back = e.equity * (1 - vested);
    G.cap.emp -= back;
    G.cap.pool += back;
  }
}

export function fire(G, e) {
  const sev = (e.salary / 52) * 4;
  addCash(G, -sev);
  const wasToxic = e.traits.includes('toxic');
  const d = ROLES[e.role].dept;
  removeEmployee(G, e);
  G.st.fired++;
  energy(G, -6);
  say(G, `You let ${e.name} go. Severance: ${money(sev)}. It is never easy.`);
  if (wasToxic) {
    morale(G, 9, (x) => ROLES[x.role].dept === d);
    say(G, `  The ${d} team visibly relaxes. Someone brings donuts.`);
  } else if (e.skill >= 7) {
    morale(G, -9);
    say(G, `  People liked ${e.name.split(' ')[0]}. The team is rattled.`);
  } else {
    morale(G, -3);
  }
}

export function layoff(G, n, d) {
  let pool = G.team.filter((e) => !d || ROLES[e.role].dept === d || e.role === d);
  pool = pool.slice().sort((a, b) => a.skill * (a.traits.includes('coaster') ? 0.5 : 1) - b.skill * (b.traits.includes('coaster') ? 0.5 : 1));
  const cut = pool.slice(0, n);
  if (!cut.length) {
    say(G, 'Nobody matches that.');
    return;
  }
  let sev = 0;
  for (const e of cut) {
    sev += (e.salary / 52) * 4;
    removeEmployee(G, e);
  }
  addCash(G, -sev);
  G.st.fired += cut.length;
  G.st.layoffs = (G.st.layoffs || 0) + 1;
  G.flags.layoffWeek = G.week;
  morale(G, -18);
  energy(G, -15);
  rep(G, -2);
  say(G, `You lay off ${cut.length} ${cut.length === 1 ? 'person' : 'people'}${cut.length <= 5 ? ' (' + cut.map((e) => e.name).join(', ') + ')' : ''}. Severance: ${money(sev)}.`);
  say(G, `  The all-hands is silent. Survivors update their LinkedIn. Morale craters.`);
  if (cut.length >= 5) news(G, `${G.co.name} lays off ${cut.length} employees`);
}

export function oneOnOne(G, e) {
  const gain = 10 + G.f.skills.lead * 1.5;
  e.morale = clamp(e.morale + gain, 0, 100);
  e.lastTalk = G.week;
  say(G, `1:1 with ${e.name}. Morale ${Math.round(e.morale)} (+${Math.round(gain)}).`);
  // reveal something
  const hidden = e.traits.filter((t) => !e.seen.includes(t));
  if (hidden.length && chance(G, 0.6)) {
    const t = hidden[0];
    e.seen.push(t);
    say(G, `  You notice: ${e.name.split(' ')[0]} is a ${TRAITS[t].n.toLowerCase()} (${TRAITS[t].d}).`);
  } else if (e.morale < 50) say(G, `  “Honestly? I've been thinking about whether this is going anywhere.”`);
  else say(G, `  “Thanks for making time. Most founders don't.”`);
  xp(G, 'lead', 2);
}

export function allHands(G) {
  const gain = 3 + G.f.skills.lead * 0.9;
  morale(G, gain);
  for (const e of G.team) e.lastTalk = Math.max(e.lastTalk, G.week - 4);
  say(G, `All-hands. You lay out where the company is going and take hard questions. Team morale +${Math.round(gain)}.`);
  xp(G, 'lead', 2);
}

export function hireBatch(G, n, role) {
  const cap = 2 + G.co.stage * 6;
  const pending = G.pend.filter((p) => p.k === 'hire').length;
  if (pending + n > cap * 2) {
    say(G, `Recruiting can't absorb that many at once (${pending} already in the pipeline, capacity ${cap * 2}).`);
    return;
  }
  for (let i = 0; i < n; i++) later(G, ri(G, 2, 6), 'hire', { role });
  const fee = ROLES[role].salary * 0.15;
  say(G, `Recruiters briefed: ${n} × ${ROLES[role].name}. They'll start over the next 2–6 weeks. Agency fee ~${money(fee)} each, due on start.`);
}
export function arriveHire(G, role) {
  const bonus = Math.min(G.co.brand / 500, 0.6) + G.co.stage * 0.1 + (G.team.some((e) => ROLES[e.role].exec && ROLES[e.role].dept === ROLES[role].dept) ? 0.4 : 0);
  const c = genCand(G, role, bonus - 0.2);
  const mkt = marketSalary(G, role, c.skill);
  const eq = [1, 0.5, 0.2, 0.06, 0.025, 0.012, 0.008, 0.005][G.co.stage];
  const e = addEmployee(G, c, mkt, eq);
  addCash(G, -ROLES[role].salary * 0.15);
  return e;
}

// weekly morale drift, trait discovery, attrition
export function teamWeekly(G) {
  const rw = runwayWeeks(G);
  const g = growthMo(G);
  const toxicDepts = new Set(G.team.filter((e) => e.traits.includes('toxic')).map((e) => ROLES[e.role].dept));
  const spanD = spanIssue(G);
  const quits = [];
  for (const e of G.team) {
    let target = 62;
    const fair = e.salary / marketSalary(G, e.role, e.skill);
    if (fair < 0.8 && !e.traits.includes('missionary')) target -= 9;
    if (fair > 1.1) target += 4;
    if (rw < 6) target -= 22;
    else if (rw < 12) target -= 10;
    if (G.p.launched) target += g > 15 ? 9 : g > 5 ? 4 : g < -3 ? -9 : 0;
    const d = ROLES[e.role].dept;
    if (toxicDepts.has(d) && !e.traits.includes('toxic')) target -= 10;
    if (spanD === d) target -= 7;
    target += (G.f.skills.lead - 4) * 1.3;
    if (G.flags.layoffWeek != null && G.week - G.flags.layoffWeek < 12) target -= 12;
    if (G.co.crunch) target -= 10;
    if (G.co.office) target += 4;
    if (G.week - e.lastTalk < 8) target += 5;
    if ((G.flags.glowUntil || 0) > G.week) target += 10;
    e.morale = clamp(e.morale + (target - e.morale) * 0.14 + (rnd(G) - 0.5) * 4, 0, 100);

    const tenure = G.week - e.joined;
    if (tenure === 7) {
      for (const t of ['toxic', 'coaster', 'rockstar']) {
        if (e.traits.includes(t) && !e.seen.includes(t)) {
          e.seen.push(t);
          story(G, t === 'rockstar' ? `${e.name} is quietly doing the work of two people. A rockstar.` : t === 'toxic' ? `Pattern emerging: people avoid meetings with ${e.name}. Brilliant jerk.` : `${e.name}'s output doesn't match the ${e.interviewed ? 'interview' : 'résumé'}. A coaster.`);
        }
      }
    }
    let p = 0.0012 + Math.max(0, 42 - e.morale) * 0.004;
    if (e.traits.includes('flight')) p *= 2.5;
    if (e.traits.includes('loyal')) p *= 0.25;
    if (tenure < 8) p *= 0.4;
    if (G.clim.v > 0.4) p *= 1.3; // hot market, more poaching
    // someone who just weighed an outside offer and stayed is not leaving for a while; someone deciding is decided by the raid
    if ((e.keep || 0) > G.week) p = 0;
    if (chance(G, p)) quits.push(e);
  }
  for (const e of quits.slice(0, Math.max(1, Math.ceil(G.team.length * 0.08)))) {
    removeEmployee(G, e);
    const why = e.morale < 40 ? pick(G, ['“I just don\'t believe anymore.”', '“I\'m burned out.”', '“I got an offer I can\'t refuse.”']) : pick(G, ['Poached by a bigger company.', 'Leaving to start their own thing.', 'Moving cities for family.']);
    story(G, `👋 ${e.name} (${ROLES[e.role].name}) resigned. ${why}`);
    morale(G, -3, (x) => ROLES[x.role].dept === ROLES[e.role].dept);
    if (e.role === 'eng') debt(G, 2);
    G.st.quits = (G.st.quits || 0) + 1;
  }
  // candidates expire
  const before = G.cands.length;
  G.cands = G.cands.filter((c) => c.expires > G.week);
  if (before > G.cands.length && G.cands.length === 0 && before <= 3) story(G, 'Your open candidates took other jobs.');
  // cofounder conviction
  if (G.cof) {
    let t = 65;
    if (rw < 8) t -= 15;
    if (G.p.launched) t += g > 10 ? 10 : g < 0 ? -10 : 0;
    if (G.cap.cof < 25) t -= 8;
    if (G.week > 40 && !G.st.raised && (G.cof.salary || 0) === 0) t -= 12;
    G.cof.conviction = clamp(G.cof.conviction + (t - G.cof.conviction) * 0.08, 0, 100);
  }
}

export function teamView(G) {
  const out = [];
  if (G.cof) out.push(`  Cofounder: ${G.cof.name} (${G.cof.role === 'tech' ? 'CTO' : 'COO/biz'}, skill ${G.cof.skill}) · ${G.cap.cof.toFixed(1)}% · conviction ${Math.round(G.cof.conviction)}${G.cof.salary ? ' · ' + money(G.cof.salary) : ' · no salary'}`);
  if (!G.team.length) {
    out.push('  No employees yet. `recruit eng` (or design/sales/marketing/support/ops) to find candidates.');
    return out;
  }
  if (G.team.length <= 14) {
    for (const e of G.team) {
      const tr = e.seen.length ? ' · ' + e.seen.map((t) => TRAITS[t].n).join(', ') : '';
      out.push(`  #${e.id} ${e.name} — ${ROLES[e.role].name}, skill ${e.traits.includes('coaster') && !e.seen.includes('coaster') ? Math.min(10, e.skill + 2) : e.skill} · morale ${Math.round(e.morale)}${e.morale < 40 ? ' ⚠' : ''} · ${money(e.salary)} + ${e.equity.toFixed(2)}%${tr}`);
    }
  } else {
    for (const d of ['eng', 'sales', 'marketing', 'support', 'ops']) {
      const m = dept(G, d);
      if (!m.length) continue;
      const ex = m.find((e) => ROLES[e.role].exec);
      const avgS = m.reduce((a, e) => a + e.skill, 0) / m.length;
      const avgM = m.reduce((a, e) => a + e.morale, 0) / m.length;
      out.push(`  ${d.toUpperCase().padEnd(9)} ${String(m.length).padStart(3)} people · avg skill ${avgS.toFixed(1)} · morale ${Math.round(avgM)}${ex ? ' · led by ' + ex.name + ' (#' + ex.id + ', skill ' + ex.skill + ')' : ' · NO EXEC'}`);
    }
    const low = G.team.filter((e) => e.morale < 38).slice(0, 5);
    if (low.length) out.push('  Unhappy: ' + low.map((e) => `#${e.id} ${e.name} (${Math.round(e.morale)})`).join(', '));
    const stars = G.team.filter((e) => e.seen.includes('rockstar')).slice(0, 5);
    if (stars.length) out.push('  Rockstars: ' + stars.map((e) => `#${e.id} ${e.name}`).join(', '));
    const tox = G.team.filter((e) => e.seen.includes('toxic')).slice(0, 5);
    if (tox.length) out.push('  Brilliant jerks: ' + tox.map((e) => `#${e.id} ${e.name}`).join(', '));
  }
  const sp = spanIssue(G);
  if (sp) out.push(`  ⚠ ${sp} team is too big to manage without an exec — output and morale are suffering. ('recruit ${{ eng: 'cto', sales: 'vpsales', marketing: 'cmo', support: 'coo', ops: 'coo' }[sp]}')`);
  const c = costs(G);
  out.push(`  Payroll: ${money(c.payroll * 4.33)}/mo (incl. taxes & benefits)`);
  return out;
}
