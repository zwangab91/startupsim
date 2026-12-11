// Text rendering: dashboard, views, help.
import { SECTORS, BACKGROUNDS, STAGES, MILESTONES, SIDE_MILESTONES, PERKS, ROLES, ACHIEVEMENTS, MEDIA, BETS } from './data.js';
import { money, num, pct, bar, spark, clamp } from './util.js';
import { paperVal } from './raise.js';
import { dealsLine } from './deals.js';
import { unlockLine, ladderView, motionLine, THESES, cultureLine, stratLine, actName, planLine, resLine } from './acts.js';
import { S, costs, revenueW, netBurnW, personalBurnW, runwayWeeks, growthMo, defaultAlive, valuation, avgMorale, climLabel, effFit, margin, rivalPressure, stageName, fmtCust, spanIssue, fitF, qualF, priceF, refPrice, deptOutput, dept, adoptF, adoptX, earlyPool } from './core.js';
import { currentEvent } from './events.js';
import { mLP } from './endgame.js';
import { mechLine, mechHelp, mechManual } from './mech.js';
import { leakLine, leakOpen } from './leak.js';
import { crisisLine } from './crisis.js';
import { casesLine } from './cases.js';
import { primary, servedSegs, segRead, sePct, chanMult, okrLine, inboxLine, segBonus, wantPts, CHAN, EXPERIMENTS, expSlots } from './market.js';

export function milestoneProgress(G, m) {
  let v = 0;
  switch (m.kind) {
    case 'interviews': v = G.p.interviews; break;
    case 'mvp': v = Math.min(100, (G.p.built / G.p.need) * 100); break;
    case 'launched': v = G.p.launched ? 1 : 0; break;
    case 'mrr': v = G.b.mrr; break;
    case 'team': v = G.team.length; break;
    case 'raised': v = G.st.raised > 0 ? 1 : 0; break;
    case 'stage': v = G.co.stage; break;
    case 'profit': v = G.st.profitWeeks >= 4 ? 1 : 0; break;
    case 'val': v = G.st.peakVal || 0; break;
    case 'week': v = G.week; break;
    case 'pmf': v = G.p.fitRead == null || !G.p.launched ? 0 : sePct(G.p.fitRead); break;
    case 'exp': v = G.st.expWins || 0; break;
    case 'okr': v = G.st.okrs || 0; break;
  }
  return v;
}
// the weekly verdict is cached, but money that arrived mid-week (a round, a sale) settles it at once
const aliveNow = (G) => netBurnW(G) <= 0 || runwayWeeks(G) >= 156 || (G.flags.da == null ? defaultAlive(G) : G.flags.da);
// How much PMF (in displayed %) a feature is expected to add, as far as the founder can tell.
export function pmfGain(G, f) {
  if (!f.known) return null;
  if (f.bet) return f.est >= 6 ? 3.5 : f.est >= 4 ? 1.5 : 0;
  const ins = 1 + Math.min(G.p.insight, 25) * 0.02;
  const room = clamp((G.p.fitCap - G.p.fit) / 35, 0.12, 1);
  let g = (Math.max(0, f.est - 2) * 0.5 * ins + (f.fx === 'fit' ? 1 : 0)) * (f.est > 2 ? room : 1);
  const sv = servedSegs(G);
  const tot = sv.reduce((a, x) => a + x.size, 0) || 1;
  for (const x of sv) if (x.wants.includes(f.n) && x.kw[x.wants.indexOf(f.n)]) g += (wantPts(x.wants.indexOf(f.n)) * x.size) / tot;
  return g * 0.6;
}
// One line: what is holding the company back right now, and the most concrete next move.
export function bottleneck(G) {
  if (!G.p.launched) return null;
  const late = G.co.stage > 2;
  const p = primary(G);
  const W = G.lastW || {};
  const sv = servedSegs(G);
  const pmf = G.p.fitRead == null ? null : sePct(G.p.fitRead);
  const speed = Math.max(W.build ? W.build.total : 0, 0.01);
  const wks = (f) => { const w = Math.ceil((f.cost - f.done) / speed); return w > 30 ? 'months at this build speed' : `~${w}w at this build speed`; };
  if (priceF(G) < 0.8 && (priceF(G) < 0.55 || growthMo(G) < 6)) return `🧭 Bottleneck: PRICE — you charge ${money(G.b.price)} but customers now value it at about ${money(refPrice(G))}${(G.flags.priceWarUntil || 0) > G.week ? ' (a rival is undercutting you)' : ''}: that is costing you conversions and raising churn. Next: 'price ${Math.max(1, Math.round(refPrice(G)))}', or ship what your target values so they'll pay more ('why' shows the multipliers).`;
  if (G.p.cur == null && G.p.backlog.length && (G.team.some((e) => e.role === 'eng') || (G.cof && G.cof.role === 'tech'))) return `🧭 Bottleneck: ENGINEERING IS IDLE — your builders have nothing assigned. Next: 'roadmap', then 'build <#> <#> …' (queue several; highest ≈ PMF gain per cost first).`;
  if (!p) return `🧭 Bottleneck: FOCUS — you're selling to everyone, which fits no one. Next: 'segments', then 'target <#>' the one with the best read.`;
  const building = W.build && W.build.total >= 1;
  const feats = G.p.backlog.filter((f) => f.known).map((f) => ({ f, g: pmfGain(G, f) })).sort((a, b) => b.g / b.f.cost - a.g / a.f.cost);
  const best = feats[0] && feats[0].g >= 0.8 ? feats[0] : null;
  if (pmf != null && pmf < 40) {
    if (sv.length > 1) {
      const lo = sv.slice().sort((a, b) => segBonus(G, a) - segBonus(G, b))[0];
      const hi = sv.slice().sort((a, b) => segBonus(G, b) - segBonus(G, a))[0];
      const miss = lo.wants.filter((w) => !G.p.shipped.includes(w));
      if (segBonus(G, hi) - segBonus(G, lo) >= 8 && (lo.kw.includes(false) || miss.length)) return `🧭 Bottleneck: PRODUCT — PMF ${pmf}% (40% is the bar). ${lo.n} fit you much worse than ${hi.n} and drag the blend down. Next: ${lo.kw.includes(false) ? `'talk ${lo.i}' to learn what ${lo.n} must have` : `ship what ${lo.n} must have (${miss.map((w) => '“' + w + '”').join(', ')})`}, or stop serving them with 'target drop ${lo.i}'.`;
      if (segBonus(G, hi) - segBonus(G, lo) >= 14) return `🧭 Bottleneck: PRODUCT — PMF ${pmf}% (40% is the bar). ${lo.n} have everything they asked for and still want this far less than ${hi.n} do: they drag the blend down. Next: 'target drop ${lo.i}' (smaller market, better fit) — or keep them for the reach and accept the lower PMF.`;
    }
    if (!building && (best || G.p.backlog.length)) return `🧭 Bottleneck: PRODUCT — PMF ${pmf}% (40% is the bar) and nobody built anything last week. Features are what move PMF. Next: ${best ? `'build ${best.f.id}' and 'code' on “${best.f.n}” (≈ +${best.g.toFixed(1)}% PMF)` : "'code'"}${G.team.some((e) => e.role === 'eng') ? '' : " — or 'recruit eng' so it gets built without you"}.`;
    if (p.kw.includes(false)) return `🧭 Bottleneck: PRODUCT — PMF ${pmf}% (40% is the bar). You don't yet know both must-haves of ${p.n}. Next: 'talk ${p.i}' until they tell you.`;
    // somebody else already wants this more than the people you are building for
    const better = G.mk.segs.filter((x) => !G.mk.served.includes(x.i) && x.talks >= 5 && x.read != null && p.read != null && sePct(x.read) >= sePct(p.read) + 6).sort((a, b) => b.read - a.read)[0];
    if (better && p.talks >= 4 && !(best && best.g >= 3)) return `🧭 Bottleneck: THE CUSTOMER — in your interviews ${better.n} read ${segRead(better)} “very disappointed”; your target, ${p.n}, reads ${segRead(p)}. Next: 'target ${better.i}' to build for them instead (PMF follows your customers as the mix shifts), or 'target add ${better.i}' to serve both.`;
    // everything they asked for is shipped and it still isn't love: maybe it's the wrong customer
    const fresh = G.mk.segs.filter((x) => !G.mk.served.includes(x.i) && x.talks < 3);
    if (fresh.length && p.talks >= 4 && p.aff < 4 && p.wants.slice(0, 2).every((w) => G.p.shipped.includes(w)) && !(best && best.g >= 2)) return `🧭 Bottleneck: THE CUSTOMER — ${p.n} have what they asked for and PMF is still ${pmf}% (40% is the bar): they like it, they don't need it. You have barely talked to ${fresh.length} other kind${fresh.length > 1 ? 's' : ''} of customer. Next: ${fresh.slice(0, 3).map((x) => `'talk ${x.i}'`).join(', ')} — the same product can be a must-have for a different crowd ('segments' compares them).`;
    if (G.p.debt >= 45 && building) return `🧭 Bottleneck: TECH DEBT — at ${Math.round(G.p.debt)}% debt the team ships ${Math.round((G.p.debt / 160) * 100)}% slower and quality slips every week. Next: 'build refactor' (it goes to the front of the plan; ~${Math.max(1, Math.ceil((G.p.debt * 4.5) / Math.max(speed, 1)))}w at this build speed).`;
    const deep = sv.find((x) => !x.kw.includes(false) && x.wants.length < 5 && x.wants.every((w) => G.p.shipped.includes(w)));
    if (deep && !(best && best.g >= 2)) return `🧭 Bottleneck: PRODUCT — PMF ${pmf}% (40% is the bar). ${deep.n} have everything they first asked for, and it isn't enough yet. Their needs have moved on — next: 'talk ${deep.i}' a few times until they tell you what they want now.`;
    if (G.p.fit >= G.p.fitCap - 3 && !(best && best.g >= 2)) return `🧭 Bottleneck: THE IDEA — PMF ${pmf}% and the core product is near its ceiling for these customers. Next: raise the ceiling — sequels (“… v2”) and 🎲 big bets deepen the product, and every dozen customer interviews ('talk') lifts it a little — or find a segment that wants it more ('segments'), or 'pivot'.`;
    if (best) return `🧭 Bottleneck: PRODUCT — PMF ${pmf}% (40% is the bar). Next: ship “${best.f.n}” (≈ +${best.g.toFixed(1)}% PMF, ${wks(best.f)})${G.p.cur === best.f.id ? ' — in progress' : ` → 'build ${best.f.id}'`}. Low-demand features add nothing.`;
    return `🧭 Bottleneck: PRODUCT — PMF ${pmf}% (40% is the bar) and you don't know what to build. Next: 'talk' / 'support' to learn which features customers actually want.`;
  }
  const hands = G.team.length + (G.cof ? 1 : 0);
  const rw = runwayWeeks(G);
  const topR = G.rivals.filter((r) => r.alive).sort((a, b) => b.str - a.str)[0];
  if (topR && topR.str - G.p.quality >= 8 && pmf != null && pmf >= 40) return `🧭 Bottleneck: COMPETITION — ${topR.name} now has the better product (their strength ${Math.round(topR.str)} vs your quality ${Math.round(G.p.quality)}): you win ${Math.round(clamp((topR.str - G.p.quality) / 130, 0, 0.35) * 100)}% fewer deals and it gets worse every week they out-ship you. Next: raise quality ('build polish', 'build refactor', a designer, the year of quality)${G.co.stage >= 3 ? `, or buy them ('acquire')` : ''} — or out-run them into a segment they don't serve.`;
  if (adoptF(G) < 0.85) {
    const nx = G.mk.segs.filter((x) => !G.mk.served.includes(x.i)).sort((a, b) => (b.read ?? -1) - (a.read ?? -1))[0];
    const ready = nx && nx.talks >= 3 && !nx.kw.includes(false) && nx.wants.every((w) => G.p.shipped.includes(w));
    return `🧭 Bottleneck: MARKET — you've reached ${Math.min(100, Math.round(adoptX(G) * 100))}% of the early adopters among ${sv.map((x) => x.n).join(' + ')}; new-lead flow is ×${adoptF(G).toFixed(2)} and falling. Next: ${nx ? (ready ? `'target add ${nx.i}' — ${nx.n} have their must-haves and are ready for you` : nx.talks < 3 || nx.kw.includes(false) ? `open a second segment — 'talk ${nx.i}' to learn what ${nx.n} must have, build it, then 'target add ${nx.i}'` : `build ${nx.n}' must-haves (${nx.wants.filter((w) => !G.p.shipped.includes(w)).map((w) => '“' + w + '”').join(', ')}), then 'target add ${nx.i}'`) : 'widen the market you have'}; or widen this one: brand (marketers), quality 80+ (now ${Math.round(G.p.quality)}), a 🎲 big bet.`;
  }
  if (late) return null;
  if ((W.leadsIn || 0) + (W.oneoff || 0) < Math.max(3, G.b.cust * 0.04) * S(G).scale) return `🧭 Bottleneck: DEMAND — the product works (PMF ${pmf}%) but few people hear about it. Next: ${p.kc ? { content: "'market' (they find products through content/SEO)", ads: `'ads <$/wk>' (they respond to paid ads)${rw < 26 ? ' once you can afford it' : ''}`, sales: "'sell' and 'recruit sales' (they buy through direct sales)", viral: "ship sharing/virality features and run a referral experiment (they spread it by word of mouth)" }[p.chan] : "'market'"}, plus a growth experiment ('exp').`;
  if (hands <= 1 && rw > 30) return `🧭 Bottleneck: HANDS — demand and product are fine; you are the limit. Next: 'recruit sales' / 'recruit eng'${G.st.raised ? '' : ", or 'raise' to afford a team"}.`;
  if (!G.raise && G.co.stage < 2 && G.b.mrr >= 8000) return `🧭 Bottleneck: CAPITAL — this works; money would make it work faster. Next: 'raise' (see what investors would say now).`;
  return null;
}
export function nextMilestone(G) {
  return MILESTONES.find((m) => G.miles[m.id] == null) || null;
}

function runwayStr(G) {
  const rw = runwayWeeks(G);
  if (rw === Infinity) return 'PROFITABLE ∞';
  const mo = rw / 4.33;
  const s = mo >= 60 ? '5+ years' : mo >= 3 ? mo.toFixed(0) + ' mo' : Math.max(0, rw).toFixed(0) + ' WEEKS';
  return s + (rw < 8 ? ' 🔥' : rw < 16 ? ' ⚠' : '');
}

export function fitLabel(G) {
  const r = G.p.fitRead;
  if (r == null) return 'unknown — talk to users';
  const se = Math.round(clamp(r * 0.6, 0, 100));
  const word = r >= 80 ? 'STRONG PMF' : r >= 67 ? 'PMF ✓' : r >= 52 ? 'real pull' : r >= 38 ? 'lukewarm' : r >= 22 ? 'weak' : 'nobody cares';
  const p = primary(G);
  return `${word} (${se}% “very disappointed” · ${p ? 'target: ' + servedSegs(G).map((x) => x.n).join(' + ') : "no target segment — 'segments'"})`;
}

export function status(G, world) {
  const out = [];
  const s = S(G);
  const f = G.f;
  const c = costs(G);
  const rw = runwayWeeks(G);
  const yr = Math.floor(G.week / 52) + 1;
  out.push(`═══ ${G.co.name} · ${s.name} · ${stageName(G)} · Week ${G.week} (Y${yr}) · market: ${climLabel(G)} ═══`);
  const selfFund = G.co.stage === 0 && !G.st.raised;
  const cashStr = selfFund ? (G.co.cash < 1000 ? `Savings ${money(f.savings)} (self-funded)` : `Cash ${money(G.co.cash)} + savings ${money(f.savings)} (self-funded)`) : `Cash ${money(G.co.cash)}`;
  const nb = (netBurnW(G) + (selfFund ? Math.max(0, personalBurnW(G)) : 0)) * 4.33;
  const alive = G.b.mrr > 500 || G.co.cash > 0 ? (aliveNow(G) ? ' · DEFAULT ALIVE ✓' : ' · default dead ✗') : '';
  out.push(`💰 ${cashStr} · ${nb > 0 ? 'net burn ' + money(nb) + '/mo' : 'profit ' + money(-nb) + '/mo'} · runway ${runwayStr(G)}${alive}`);
  if (G.p.launched) {
    const g = growthMo(G);
    const h = G.h.mrr.slice(-12);
    out.push(`📈 MRR ${money(G.b.mrr)} (${pct(g, 0)}/mo) ${spark(h)} · ${fmtCust(G, G.b.cust)} ${s.unit} (+${fmtCust(G, G.lastW.newC)}/−${fmtCust(G, G.lastW.lostC)}) · leads ${fmtCust(G, G.b.leads)} · price ${money(G.b.price)}`);
  } else {
    out.push(`📈 Pre-launch · MVP ${bar(G.p.built / G.p.need)} ${Math.min(100, Math.round((G.p.built / G.p.need) * 100))}% · ${G.p.interviews} customer interviews · ${G.b.lois} LOIs · waitlist ${fmtCust(G, G.b.leads)}`);
  }
  let build;
  if (!G.p.launched) build = G.p.built >= G.p.need ? "MVP READY — 'launch' it!" : 'building MVP';
  else if (G.p.cur === 'refactor') build = 'refactoring (paying down debt)';
  else if (G.p.cur === 'polish') build = 'polishing (raising quality)';
  else {
    const cf = G.p.backlog.find((x) => x.id === G.p.cur);
    build = cf ? `building “${cf.n}” ${bar(cf.done / cf.cost, 6)} ${Math.round((cf.done / cf.cost) * 100)}%` : "IDLE — pick with 'build <#>' (see 'roadmap')";
  }
  out.push(`🛠  Product: quality ${Math.round(G.p.quality)} · tech debt ${Math.round(G.p.debt)}% · PMF: ${fitLabel(G)} · ${build}`);
  if (mechLine(G)) out.push(mechLine(G));
  if (leakLine(G)) out.push(leakLine(G));
  if (crisisLine(G)) out.push(crisisLine(G));
  if (casesLine(G)) out.push(casesLine(G));
  if (G.empire) out.push(G.empire);
  const m = avgMorale(G);
  const teamStr = G.team.length ? `${G.team.length} staff (morale ${Math.round(m)}${m < 45 ? ' ⚠' : ''})` : 'no employees';
  const cof = G.cof ? ` + cofounder ${G.cof.name.split(' ')[0]}${G.cof.conviction < 40 ? ' ⚠' : ''}` : ' · solo founder';
  out.push(`👥 ${teamStr}${cof} · you own ${G.cap.founder.toFixed(1)}% · valuation ~${money(paperVal(G))}`);
  const en = Math.round(f.energy);
  out.push(`⚡ Energy ${bar(en / 100, 8)} ${en}${en < 25 ? ' ⚠ EXHAUSTED' : ''} · Focus ${'●'.repeat(G.focus.left)}${'○'.repeat(Math.max(0, G.focus.max - G.focus.left))} (${G.focus.left} left this week) · personal savings ${money(f.savings)}`);
  const nm = nextMilestone(G);
  if (nm) {
    const v = milestoneProgress(G, nm);
    out.push(`🎯 Next: ${nm.n} ${bar(v / nm.t)} ${Math.min(99, Math.floor((v / nm.t) * 100))}%  (+${nm.lp} LP)`);
  }
  const ok = okrLine(G);
  if (ok) out.push(ok);
  const pend = pendingList(G);
  if (pend.length) out.push(`⏳ ${pend.join(' · ')}`);
  const dls = dealsLine(G);
  if (dls) out.push(dls);
  const ib = inboxLine(G);
  if (ib) out.push(ib);
  const bn = bottleneck(G);
  if (bn) out.push(bn);
  if (world && world.line) out.push(world.line);
  return out;
}

// Compact weekly dashboard (printed after every 'end').
export function dash(G, world, profile) {
  const out = [];
  const s = S(G);
  const f = G.f;
  const selfFund = G.co.stage === 0 && !G.st.raised;
  const nb = (netBurnW(G) + (selfFund ? Math.max(0, personalBurnW(G)) : 0)) * 4.33;
  const cashStr = selfFund ? (G.co.cash < 1000 ? `savings ${money(f.savings)}` : `cash ${money(G.co.cash)} + savings ${money(f.savings)}`) : `cash ${money(G.co.cash)}`;
  const alive = G.p.launched && G.b.mrr > 500 && runwayWeeks(G) !== Infinity ? (aliveNow(G) ? ' · default alive ✓' : ' · default dead ✗') : '';
  out.push(`═ ${G.co.name} · ${actName(G).split(' · ')[0].replace('ACT', 'Act')} · ${stageName(G)} · W${G.week} · market ${climLabel(G)} ═ ${cashStr} · ${nb > 0 ? 'net burn ' + money(nb) : 'profit ' + money(-nb)}/mo · runway ${runwayStr(G)}${alive}`);
  let build;
  if (!G.p.launched) build = G.p.built >= G.p.need ? "MVP READY → 'launch'" : null;
  else if (G.p.cur === 'refactor') build = `refactoring (debt ${Math.round(G.p.debt)}%)`;
  else if (G.p.cur === 'polish') build = `polishing (quality ${Math.round(G.p.quality)})`;
  else {
    const cf = G.p.backlog.find((x) => x.id === G.p.cur);
    build = cf ? `“${cf.n}” ${Math.round((cf.done / cf.cost) * 100)}%${G.p.queue.length ? ' +' + G.p.queue.length + ' queued' : ''}` : "IDLE → 'build <#>'";
  }
  const p = primary(G);
  const pmf = G.p.fitRead == null ? 'PMF ?' : `PMF ${sePct(G.p.fitRead)}%${p ? ' (' + p.n.split(' ')[0] + (G.mk.served.length > 1 ? '+' + (G.mk.served.length - 1) : '') + ')' : ' (no target)'}`;
  if (G.p.launched) out.push(`📈 MRR ${money(G.b.mrr)} (${pct(growthMo(G), 0)}/mo) ${spark(G.h.mrr.slice(-10))} · ${fmtCust(G, G.b.cust)} ${s.unit} · ${fmtCust(G, G.b.leads)} leads · ${pmf} · 🛠 ${build}${G.p.debt > 35 ? ' · debt ' + Math.round(G.p.debt) + '%⚠' : ''}`);
  else out.push(`📈 MVP ${bar(G.p.built / G.p.need, 8)} ${Math.min(100, Math.round((G.p.built / G.p.need) * 100))}%${build ? ' ' + build : ''} · ${pmf} · ${G.p.interviews} interviews · ${G.b.lois} LOIs · waitlist ${fmtCust(G, G.b.leads)}`);
  if (mechLine(G)) out.push(mechLine(G));
  if (leakLine(G)) out.push(leakLine(G));
  if (crisisLine(G)) out.push(crisisLine(G));
  if (casesLine(G)) out.push(casesLine(G));
  if (G.empire) out.push(G.empire);
  const m = avgMorale(G);
  const en = Math.round(f.energy);
  out.push(`⚡ energy ${en}${en < 25 ? '⚠' : ''} · focus ${'●'.repeat(G.focus.left)}${'○'.repeat(Math.max(0, 4 - G.focus.left))} · ${G.team.length ? `team ${G.team.length} (morale ${Math.round(m)}${m < 45 ? '⚠' : ''})` : 'no staff'}${G.cof ? ' + ' + G.cof.name.split(' ')[0] + (G.cof.conviction < 40 ? '⚠' : '') : ''} · you own ${G.cap.founder.toFixed(1)}% of ~${money(paperVal(G))}`);
  if (!selfFund && personalBurnW(G) > 0) {
    const mo = f.savings / (personalBurnW(G) * 4.33);
    if (mo < 18) out.push(`🏠 your own savings: ${money(f.savings)} — ${mo < 1 ? 'under a month' : Math.round(mo) + ' mo'} of rent at your current salary (${money(f.salary)}/yr). 'salary <$/yr>' pays you from the company.`);
  }
  const goals = [];
  const ok = okrLine(G);
  if (ok) goals.push(ok);
  const nm = nextMilestone(G);
  if (nm) {
    const v = milestoneProgress(G, nm);
    const pb = (G.pb || {})[nm.id];
    goals.push(`🏆 next: ${nm.n} ${Math.min(99, Math.floor((v / nm.t) * 100))}% (+${mLP(G, nm)} LP${pb != null ? (G.week < pb ? ` · ⚡ your record: week ${pb}` : ` · record w${pb} gone`) : ''})`);
  }
  const ul = unlockLine(G);
  if (ul) goals.push(ul);
  if (profile && G.week % 4 === 0) {
    const can = Object.entries(PERKS).filter(([k, p]) => !profile.perks.includes(k) && p.cost <= profile.lp && !p.needsExit).sort((a, b) => (b[1].now ? 100 : 0) + b[1].cost - (a[1].now ? 100 : 0) - a[1].cost)[0];
    if (can) goals.push(`✦ ${profile.lp} LP banked — enough for “${can[1].n}”${can[1].now ? ' (helps this company right now)' : ''} → 'legacy'`);
  }
  if (goals.length) out.push(goals.join(' · '));
  const pl = planLine(G);
  if (pl) out.push(pl);
  const rl = resLine(G);
  if (rl && G.week % 2 === 0) out.push(rl);
  const ag = agendaLine(G);
  if (ag) out.push(ag);
  if (G.ghost && G.week >= 1 && G.week <= G.ghost.mrr.length) {
    const gm = G.ghost.mrr[G.week - 1] || 0;
    if (gm > 0 || G.b.mrr > 0) out.push(`👻 ${G.ghost.co} at week ${G.week}: ${money(gm)} MRR — ${G.b.mrr >= gm ? `you're ahead by ${money(G.b.mrr - gm)}` : `you're behind by ${money(gm - G.b.mrr)}`}${G.thesis ? ` · thesis: ${THESES[G.thesis].n}` : ''}`);
  }
  const pend = pendingList(G);
  if (pend.length) out.push(`⏳ ${pend.join(' · ')}`);
  const dls = dealsLine(G);
  if (dls) out.push(dls);
  const ib = inboxLine(G);
  if (ib) out.push(ib);
  const bn = bottleneck(G);
  if (bn) out.push(bn);
  if (world && world.line) out.push(world.line);
  return out;
}

// The model, made legible: what multiplies what.
export function whyView(G) {
  const out = [];
  const s = S(G);
  const p = primary(G);
  const x = (v) => '×' + v.toFixed(2);
  out.push(`WHY — what is driving ${G.co.name}'s numbers (${p ? 'target: ' + servedSegs(G).map((q) => q.n).join(' + ') : 'no target segment'})`);
  const rp = rivalPressure(G);
  const gap = Math.max(0, rp - G.p.quality);
  const wantsDone = p ? p.wants.filter((w) => G.p.shipped.includes(w)).length : 0;
  const segWord = !p ? 'unfocused positioning (−)' : p.talks < 4 ? 'segment fit: too few interviews to tell' : `segment fit: ${p.aff >= 14 ? 'excellent' : p.aff >= 4 ? 'good' : p.aff >= -6 ? 'mediocre' : 'poor'}`;
  out.push(` PMF      ${G.p.fitRead == null ? 'unread' : sePct(G.p.fitRead) + '% “very disappointed”'} (40% = PMF) ← core product ${bar(G.p.fit / 80, 6)}${G.p.fit >= G.p.fitCap - 3 ? ' (near this idea\'s ceiling)' : ''} · ${segWord}${p ? ` · must-haves shipped ${wantsDone}/2` : ''}${gap > 0 ? ` · a rival's product is stronger (−${Math.round(gap * 0.2)})` : ''}`);
  if (!G.p.launched) {
    out.push(` Pre-launch: PMF is a guess until real users pay. Interviews sharpen the read per segment; LOIs and a waitlist turn into day-one customers.`);
    return out;
  }
  const conv = clamp(0.02 * fitF(G) * qualF(G) * priceF(G) * G.m.conv * (1 - clamp((rp - G.p.quality) / 130, 0, 0.35)), 0.002, 0.09);
  out.push(` CONVERT  ${(conv * 100).toFixed(1)}% of leads/wk = base 2.0% · PMF ${x(fitF(G))} · quality ${x(qualF(G))} (q${Math.round(G.p.quality)}) · price ${x(priceF(G))} (you ${money(G.b.price)} vs ~${money(refPrice(G))} perceived) · playbook ${x(G.m.conv)}${gap > 0 ? ' · rivals ' + x(1 - clamp(gap / 130, 0, 0.35)) : ''}`);
  const W = G.lastW || {};
  const churnMo = W.churnRate != null ? W.churnRate * 4.33 * 100 : s.churn * 100;
  out.push(` CHURN    ${churnMo.toFixed(1)}%/mo = sector ${(s.churn * 100).toFixed(1)}% · PMF ${x(clamp(1.9 - fitF(G) * 0.75, 0.3, 2.4))} · price ${x(clamp(Math.pow(priceF(G), -0.6), 0.85, 2.4))} · retention work ${x(G.m.churn)}`);
  out.push(` LEADS    last week ${fmtCust(G, W.leadsIn || 0)} = content ${fmtCust(G, W.content || 0)} (brand ${Math.round(G.co.brand)}, channel ${x(chanMult(G, 'content'))}) · ads ${fmtCust(G, W.adLeads || 0)} (${money(G.b.ads)}/wk, channel ${x(chanMult(G, 'ads'))}) · outbound ${fmtCust(G, W.outbound || 0)} (channel ${x(chanMult(G, 'sales'))}) · word of mouth ${fmtCust(G, W.wom || 0)} (channel ${x(chanMult(G, 'viral'))})`);
  out.push(` MARKET   early adopters among ${servedSegs(G).length ? servedSegs(G).map((s2) => s2.n).join(' + ') : 'everyone'}: ~${fmtCust(G, earlyPool(G))} of them, you have ${fmtCust(G, G.b.cust)} (${Math.round(adoptX(G) * 100)}%) → new-lead flow ${x(adoptF(G))}${adoptF(G) < 1 ? ` — widen it: a second segment ('target add <#>'), brand (${Math.round(G.co.brand)}), quality 80+ (${Math.round(G.p.quality)}), big bets` : ' (plenty of room; it tightens past 60%)'}`);
  if (p) out.push(`          ${p.kc ? `${p.n} are best reached via ${CHAN[p.chan]}.` : `You don't know yet how ${p.n} discover products — interviews and experiments reveal it.`}`);
  if (motionLine(G)) out.push(` MOTION   ${motionLine(G)} ('motion <sales|product|community>' to change)`);
  if (cultureLine(G)) out.push(` CULTURE  ${cultureLine(G)}`);
  if (stratLine(G)) out.push(` STRATEGY ${stratLine(G)}`);
  if (W.build) out.push(` BUILD    ${Math.round(W.build.total)} pts last week = you ${Math.round(W.build.you)} + team ${Math.round(W.build.team)}, ${x(W.build.mult)} (mode ${G.p.mode}, tech debt ${Math.round(G.p.debt)}%)`);
  const lv = [];
  if (!p) lv.push("pick a segment ('segments', 'target <#>')");
  else if (wantsDone < 2) lv.push(p.kw.includes(false) ? `find ${p.n}' must-haves ('talk ${p.i}', 'support')` : `build their must-haves ('roadmap')`);
  if (priceF(G) < 0.85) lv.push(`you're priced above perceived value — lower price or find a segment that pays more`);
  if (priceF(G) > 1.2) lv.push(`room to raise price: customers value it at ~${money(refPrice(G))} ('price ${Math.round(Math.min(refPrice(G) * 0.95, G.b.price * 1.2))}' shows what a step costs: for new customers only, or for everyone)`);
  if (G.p.quality < 55) lv.push("quality is hurting conversion ('build polish', designers)");
  if (gap > 8) lv.push('a rival out-classes you (quality)');
  if (G.mk.exp.run.length < expSlots(G)) lv.push("run a growth experiment ('exp')");
  if (lv.length) out.push(` LEVERS   ${lv.join(' · ')}`);
  const bn = bottleneck(G);
  if (bn) out.push(' ' + bn);
  return out;
}

// the founder's calendar: everything already scheduled that will ask for a decision or pay off
export function agendaLine(G) {
  const items = (G.agenda || []).filter((a) => a.at > G.week).map((a) => ({ at: a.at, text: a.text }));
  if (G.okr && G.okr.due > G.week && G.okr.due - G.week <= 3) items.push({ at: G.okr.due, text: 'objectives come due' });
  if (G.co.stage >= 3 && G.flags.nextBoard > G.week && G.flags.nextBoard - G.week <= 4) items.push({ at: G.flags.nextBoard, text: 'board meeting' });
  if (!items.length) return null;
  items.sort((a, b) => a.at - b.at);
  const w = (n) => (n <= 1 ? 'next week' : `in ${n}w`);
  return `📅 Coming up: ${items.slice(0, 4).map((a) => `${a.text} (${w(a.at - G.week)})`).join(' · ')}${items.length > 4 ? ` · +${items.length - 4} more` : ''}`;
}

export function pendingList(G) {
  const p = [];
  if (G.raise) {
    const r = G.raise;
    const wait = r.list.filter((e) => e.status === 'waiting').length;
    const sheets = r.list.filter((e) => e.status === 'sheet').length;
    if (r.closing) p.push(`round closes in ${r.closing.at - G.week}w`);
    else if (sheets) p.push(`${sheets} TERM SHEET${sheets > 1 ? 'S' : ''} in hand ('raise')`);
    if (wait) p.push(`${wait} investor repl${wait > 1 ? 'ies' : 'y'} pending`);
    if (!r.closing && !sheets && !wait) p.push(`raising — 'pitch <#>' investors ('raise close' ends the round)`);
  }
  const hires = G.pend.filter((x) => x.k === 'hire').length;
  if (hires) p.push(`${hires} hires starting soon`);
  if (G.cands.length) p.push(`${G.cands.length} candidate${G.cands.length > 1 ? 's' : ''} waiting ('cands')`);
  if (G.flags.accel > G.week) p.push(`Demo Day in ${G.flags.accel - G.week}w`);
  if (G.flags.applied && G.flags.applied > G.week) p.push(`${MEDIA.accel} decision in ${G.flags.applied - G.week}w`);
  if (G.flags.ipoPrep) p.push(`IPO in ${G.flags.ipoPrep - G.week}w`);
  if (G.b.pipe.reduce((a, x) => a + x.n, 0) >= 0.5) p.push(`${fmtCust(G, G.b.pipe.reduce((a, x) => a + x.n, 0))} deals in pipeline`);
  if (G.flags.frozen > G.week) p.push(`${money(G.flags.frozenAmt)} frozen at bank (${G.flags.frozen - G.week}w)`);
  if (G.co.stage >= 3 && G.flags.nextBoard) p.push(`board meeting in ${Math.max(0, G.flags.nextBoard - G.week)}w`);
  return p;
}

export function eventBlock(G) {
  const e = currentEvent(G);
  if (!e) return [];
  const out = [];
  out.push('');
  out.push(`┏━━ ✉ DECISION: ${e.title} ━━`);
  for (const line of e.text.split('\n')) out.push('┃ ' + line);
  e.choices.forEach((c, i) => out.push(`┃   ${i + 1}) ${c}`));
  out.push(`┗━━ 'choose <1-${e.choices.length}>'${G.evq.length > 1 ? ` (${G.evq.length - 1} more waiting)` : ''}`);
  return out;
}

export function tip(G) {
  if (!G.tips) return null;
  const f = G.focus.left;
  if (G.evq.length) return null;
  if (G.week === 0 && G.p.interviews === 0) return `Tip: every week you get focus points. Spend them, then 'end' the week. Chain with commas: 'talk, code, code, end'. Start by talking to customers — it shows who wants this and what to build. ('actions' lists everything)`;
  if (!primary(G) && G.p.interviews >= 10) return `Tip: you're selling to “everyone”, which means no one. 'segments' shows who reacted best — 'target <#>' commits (you can change later).`;
  if (G.p.launched && primary(G) && G.p.fitRead != null && sePct(G.p.fitRead) < 22 && primary(G).talks >= 8 && G.week - G.p.launchWeek > 6) return `Tip: ${primary(G).n} aren't feeling it (PMF ${sePct(G.p.fitRead)}%). Interview other segments ('talk <#>') — the same product can be a must-have for a different crowd. 'why' shows what's holding you back.`;
  if (G.p.launched && G.week - G.p.launchWeek >= 3 && !G.mk.exp.won.length && !G.mk.exp.run.length && G.week % 4 === 0) return `Tip: growth experiments ('exp') are how you find a repeatable channel. One at a time, wins are permanent.`;
  if (!G.p.launched && G.p.built >= G.p.need) return `Tip: the MVP is done. 'launch' it — real users are the only truth.`;
  if (!G.p.launched && G.f.skills.tech <= 3 && !G.cof && !G.team.some((e) => e.role === 'eng') && !G.flags.contractWeeks && G.week >= 2) return `Tip: you're not technical. Find an engineer ('recruit eng'), a cofounder ('network'), or pay a dev shop ('contract on').`;
  if (G.p.launched && G.p.cur == null && G.p.backlog.length) return `Tip: nobody is building anything. 'roadmap' to see feature ideas, 'build <#>' to pick one. Talk to users first to learn which ones matter.`;
  const rw = runwayWeeks(G);
  if (!G.flags.handTip && G.p.launched && (G.act || 1) >= 3 && (G.cof || G.team.length >= 3) && G.co.stage >= 1 && !G.raise) return (G.flags.handTip = 1), `Tip: ${G.co.name} is big enough to run without you. 'handover' gives it to a CEO — it keeps growing, you keep your shares — and frees you to found the next company in this same world. Nothing has to end for something new to start ('companies', 'ambitions').`;
  if ((G.sameW || 0) >= 1 && !(G.flags.runTip >= 2) && G.p.launched) return `Tip: same moves as last week? 'run' plays that week again up to 4 times in a row (or 'run 2'), and stops the moment a decision needs you. 'again' redoes it once.`;
  if (rw < 10 && !G.raise && G.co.stage > 0) return `Tip: ${Math.round(rw)} weeks of runway. Raise ('raise'), cut ('layoff', 'ads 0'), or grow revenue. Fundraising takes 6–12 weeks.`;
  if (G.co.stage === 0 && G.f.savings < 20000 && !G.raise && G.week > 8) return `Tip: your savings are draining. An angel round ('raise angel') or the accelerator ('apply') buys time.`;
  if (G.f.energy < 30) return `Tip: you're running on empty — exhausted founders work at half effectiveness. 'rest' (or leave focus unspent).`;
  if (G.p.launched && G.p.fitRead != null && G.p.fitRead < 40 && G.week - G.p.launchWeek > 8 && G.week % 3 === 0) return `Tip: PMF looks weak. 'why' breaks down what's holding it back; must-have features and the right segment move it most.`;
  if (G.p.launched && G.b.mrr >= 15000 && !G.flags.bankerTip) return (G.flags.bankerTip = 1), `Tip: you're big enough to be bought. 'banker' explores a sale whenever you want an exit; at Series A+ you can also 'acquire' rivals.`;
  if (G.p.launched && G.p.fitRead != null && G.p.fitRead > 62 && G.b.ads === 0 && G.co.cash > 100000) return `Tip: you have real pull. Time to pour fuel: 'ads <weekly $>', 'recruit marketing', 'recruit sales'.`;
  if (G.p.debt > 55) return `Tip: tech debt is ${Math.round(G.p.debt)}%. Outages are coming. 'build refactor' pays it down.`;
  if (spanIssue(G)) return `Tip: a team is too big for you to manage directly. Hire an exec ('recruit cto|vpsales|cmo|coo').`;
  if (G.week === 1) return `Tip: 'status' anytime. 'help' for the full manual. Unspent focus restores energy.`;
  if (G.week === 3 && !G.raise && G.co.stage === 0) return `Tip: 'network' meets investors, candidates and customers. 'raise' shows funding options.`;
  return null;
}

export function actionsList(G) {
  const out = [];
  const L = (cmd, d) => out.push(`  ${cmd.padEnd(26)} ${d}`);
  out.push(`FOCUS ACTIONS (1 focus each · ${G.focus.left} left · 'x2' repeats, e.g. 'code x2'):`);
  L('code', `build the product yourself (tech ${G.f.skills.tech})`);
  L('talk [segment#]', `customer interviews: PMF read per segment, must-haves, demand (product ${G.f.skills.product})`);
  if (G.p.launched) {
    L('sell', `work leads / cold outreach yourself — also surfaces named deals (sales ${G.f.skills.sales})`);
    L('work <#>', `move a named deal on YOUR desk forward: demo → proposal → close. Salespeople carry their own deals and only ask you into the big closing meetings ('deals' shows who has what)`);
    L('market', 'content, launches, community → brand & leads');
    L('support', 'handle tickets yourself: cuts churn, surfaces insight');
    if (G.crx && (G.crx.on || G.crx.wall)) L('crisis [move]', `🔥 what is on fire, what it costs each week, what ends it ('reorg' once the org has the executives)`);
    if (G.cs && G.cs.on && G.cs.on.t0 != null) L('case ask|data|see', `🔎 look into the open question: ask a person, read the records, or go and see; 'case call <#>' commits to a fix ('case' shows the board)`);
    if (leakOpen(G)) L('leavers', `call three customers who cancelled: find the real reasons people leave ('leaks' shows the pattern, 'plug <#>' fixes one)`);
  } else {
    L('sell', 'pre-sell: letters of intent & waitlist (investors love LOIs)');
    if (G.p.built >= G.p.need) L('launch', '🚀 ship it to the world');
  }
  if (G.p.launched && G.flags.canRelaunch) L('launch', '🚀 big-bang relaunch of the new version');
  L('network', 'meet investors, candidates, customers, maybe a cofounder');
  L('recruit <role>', `find candidates: eng design sales marketing support ops${G.co.stage >= 2 ? ' · execs: cto vpsales cmo coo cfo' : ''}`);
  if (G.cands.length) L('interview <#>', 'reveal a candidate\'s real skill and traits');
  if (G.team.length) L('1on1 <#>', 'boost one person\'s morale, learn what\'s really going on');
  if (G.team.length >= 3) L('allhands', 'rally the whole team');
  if (G.raise) {
    L('pitch <#>', 'advance an investor one step');
    L('deck', 'improve pitch quality for this round');
  } else L('deck', 'prep your pitch before raising');
  if (G.co.stage <= 1 && !G.flags.accelDone) L('apply', `apply to the ${MEDIA.accel} accelerator ($150k for 7%)`);
  if (G.p.launched) L('exp <#>', "start a growth experiment ('exp' lists ideas)");
  if ((G.inbox || []).length) L('do <#>', "take an inbox opportunity ('inbox')");
  for (const [c, d] of mechHelp(G)) L(c, d);
  L('rest', 'recover energy (unspent focus also rests you a little)');
  out.push(`FREE DECISIONS (no focus):`);
  L('segments / target <#>', 'who is it for? pick (or expand) your target customer segment');
  if (G.p.launched) L('deal <#> discount|promise|drop|take|give|refer <founder>', 'terms on a named deal: cut the price, promise a feature, walk away, take it from a rep or give it to one, or hand it to another player');
  if (G.p.launched) {
    L('roadmap / build <#>', "choose what engineering builds · 'build refactor' · 'build polish'");
    L('price <$> [new|all]', `monthly price (now ${money(G.b.price)}); a raise can be for new customers only or for everyone${G.b.gf ? ` · 'price migrate' moves the ${Math.round(G.b.gf.f * 100)}% still on ${money(G.b.gf.price)}` : ''}`);
    L('ads <$/week>', `paid acquisition budget (now ${money(G.b.ads)}/wk)`);
  }
  L('mode ship|balanced|craft', `engineering style (now ${G.p.mode}): speed vs. debt vs. quality`);
  if (G.cands.length) L('offer <#> [salary] [eq%]', 'make an offer (blank = their ask)');
  if (G.team.length) L('fire <#> / layoff <n> [dept]', 'let people go');
  if (G.co.stage >= 2 || G.team.length >= 6) L('hire <n> <role>', 'bulk-hire through recruiters (15% fee, average talent)');
  L('raise [round] [amt] [post]', 'fundraising: see options / open a round');
  if (G.raise) L('accept <#> / negotiate <#> <term>', 'term sheets · raise cancel');
  L('salary <$/yr>', `your own pay (now ${money(G.f.salary)})`);
  if (!G.team.some((e) => e.role === 'eng') || G.flags.contractWeeks) L('contract on|off', 'dev shop builds for you: $6k/wk, sloppy code');
  if (G.team.length >= 3) L('crunch on|off', `mandatory overtime: +25% output, morale bleeds (now ${G.co.crunch ? 'ON' : 'off'})`);
  if (G.team.some((e) => ROLES[e.role].exec)) L('execs / order <role> <what>', 'your executives: what each one runs for you, and the standing order you can change');
  if (G.team.length >= 5) L('office on|off', `lease an office: morale+, cost+ (now ${G.co.office ? 'on' : 'off'})`);
  if (G.p.launched || G.week > 8) L('pivot', 'change direction: re-roll product-market fit, lose most customers');
  if (G.p.launched) L('partner <founder>', "propose co-marketing with another player's company");
  if (G.b.mrr >= 15000) L('banker', 'explore selling the company (an exit on your terms)');
  if (G.p.launched && (G.b.mrr >= 60000 || G.co.stage >= 3)) L('rival poach|switch|compare', "go after your strongest rival: take their best engineer, run a switching programme, or publish a benchmark ('rival' shows prices and odds)");
  if (G.co.stage >= 3) L('acquire <rival>', 'buy a competitor: customers + engineers, integration pain');
  if (G.co.stage >= 5) L('ipo', 'start the IPO process (needs $80M ARR + a CFO)');
  if (G.p.launched && (G.cof || G.team.length >= 3)) L('handover', 'give the company to a CEO: it keeps running, you keep your shares, and you are free to found another');
  L('shutdown', 'wind the company down gracefully');
  out.push(`CAREER (you outlive any one company): companies · ambitions · angel (back other founders with your own money) · back <founder> <$> (the same, into another player's company) · fund <$> (your own money into this company) · switch <name>`);
  out.push(`INFO: status · why (what drives your numbers) · segments · roadmap · exp · inbox · team · cands · finance · cap · raise · rivals · goals · log · help`);
  out.push(`WORLD: rank · feed · say <message> · dm <founder> <msg> · look <founder> · hall · legacy`);
  out.push(`THEN: 'end' to finish the week.`);
  return out;
}

export function roadmapView(G) {
  const out = [];
  const stars = (f) => (f.known === 0 ? 'demand ?????' : 'demand ' + '★'.repeat(Math.round(clamp(f.est, 0, 10) / 2)) + '☆'.repeat(5 - Math.round(clamp(f.est, 0, 10) / 2)) + (f.known === 1 ? ' (rough guess)' : ' (confirmed)'));
  const FX = { churn: 'retention', bet: '🎲 BIG BET', fit: 'core value', viral: 'virality', arpa: 'pricing power', ent: 'sales-ready', quality: 'quality', hype: 'hype', conv: 'conversion', leads: 'top-of-funnel', tam: 'bigger market', margin: 'gross margin' };
  if (!G.p.launched) out.push(`MVP: ${Math.round(G.p.built)}/${G.p.need} build points. Feature ideas below are for after launch.`);
  out.push(`Engineering mode: ${G.p.mode} · tech debt ${Math.round(G.p.debt)}% · quality ${Math.round(G.p.quality)} · shipped: ${G.p.shipped.length ? G.p.shipped.slice(-6).join(', ') : 'nothing yet'}`);
  for (const f of G.p.backlog) {
    const cur = G.p.cur === f.id ? '→' : ' ';
    const q = G.p.queue.includes(f.id) ? ` [queued #${G.p.queue.indexOf(f.id) + 1}]` : '';
    const fans = G.mk.segs.filter((x) => x.wants.includes(f.n) && x.kw[x.wants.indexOf(f.n)]);
    const tag = fans.length ? `  🎯 must-have for ${fans.map((x) => x.n + (G.mk.served.includes(x.i) ? ' ◀ your target' : '')).join(' & ')}` : '';
    out.push(` ${cur} ${String(f.id).padStart(2)}  ${f.n.padEnd(30)} ${f.done > 0 ? bar(f.done / f.cost, 6) + ' ' + Math.round(f.done) + '/' + f.cost : 'cost ' + String(f.cost).padEnd(4)}  ${stars(f)}  [${FX[f.fx]}]${f.known ? (pmfGain(G, f) >= 0.4 ? ` ≈ +${pmfGain(G, f).toFixed(1)}% PMF` : ' ≈ no PMF gain') : ''}${q}${tag}`);
    if (f.bet) out.push(`       🎲 ${BETS[f.bet].d} A flop costs the same as a hit.`);
  }
  out.push(`  'build <#>' sets current work ('build <#> <#> ...' queues several) · 'build refactor' / 'build polish' · 'talk' reveals demand; 'talk <segment#>' reveals that segment's must-haves`);
  out.push(`  PMF moves when you ship what customers demand: must-haves of your target first, then the highest-demand features. Low-demand ones are wasted weeks.`);
  return out;
}

export function financeView(G) {
  const c = costs(G);
  const out = [];
  const m = 4.33;
  out.push(`Monthly P&L (run-rate):`);
  out.push(`  Revenue        ${money(revenueW(G) * m).padStart(9)}   (MRR ${money(G.b.mrr)}, ARR ${money(G.b.mrr * 12)}, gross margin ${Math.round(margin(G) * 100)}%)`);
  const unpaid = G.team.filter((e) => !e.salary).length;
  out.push(`  Payroll        ${money(-c.payroll * m).padStart(9)}   (${G.team.length} staff${unpaid ? `, ${unpaid} working for equity only — that won't last forever` : ''})`);
  if (c.founderPay) out.push(`  Founder pay    ${money(-c.founderPay * m).padStart(9)}`);
  out.push(`  COGS / infra   ${money(-c.cogs * m).padStart(9)}`);
  if (c.ads) out.push(`  Ads            ${money(-c.ads * m).padStart(9)}`);
  out.push(`  Tools/office   ${money(-c.tools * m).padStart(9)}`);
  out.push(`  Legal/admin    ${money(-c.admin * m).padStart(9)}`);
  if (c.contract) out.push(`  Dev shop       ${money(-c.contract * m).padStart(9)}`);
  if (c.debt) out.push(`  Debt service   ${money(-c.debt * m).padStart(9)}   (until week ${G.co.debtUntil})`);
  const nb = netBurnW(G) * m;
  out.push(`  ─────────────────────────`);
  out.push(`  Net            ${money(-nb).padStart(9)}/mo   · cash ${money(G.co.cash)} · runway ${runwayStr(G)} · ${aliveNow(G) ? 'DEFAULT ALIVE' : 'default dead'}`);
  if (G.co.stage === 0 && !G.st.raised && personalBurnW(G) > 0) out.push(`  + your living   ${money(-personalBurnW(G) * m).padStart(8)}/mo   → ${money((nb + personalBurnW(G) * m))}/mo leaves your savings in total: that is the “burn” on the status line while you are self-funded.`);
  out.push(`Personal: savings ${money(G.f.savings)} · living costs ${money(G.f.living * 52)}/yr · your salary ${money(G.f.salary)}/yr${G.f.ccDebt ? ' · credit card debt ' + money(G.f.ccDebt) : ''}`);
  if (G.p.launched) {
    const s = S(G);
    const churnMo = G.lastW.churnRate != null ? G.lastW.churnRate * 4.33 * 100 : s.churn * 100;
    const ltv = churnMo > 0 ? (G.b.price * margin(G)) / (churnMo / 100) : 0;
    out.push(`Unit economics: price ${money(G.b.price)}/mo · churn ${churnMo.toFixed(1)}%/mo · LTV ~${money(ltv)}${G.lastW.cac ? ' · blended CAC ~' + money(G.lastW.cac) + ' → LTV/CAC ' + (ltv / G.lastW.cac > 20 ? '20x+ (you are barely spending to acquire customers)' : (ltv / G.lastW.cac).toFixed(1) + 'x') : ''}`);
    out.push(`Funnel last week: ${fmtCust(G, G.lastW.leadsIn || 0)} new leads (word-of-mouth ${fmtCust(G, G.lastW.wom || 0)}, content ${fmtCust(G, G.lastW.content || 0)}, ads ${fmtCust(G, G.lastW.adLeads || 0)}, outbound ${fmtCust(G, G.lastW.outbound || 0)}) → ${fmtCust(G, G.lastW.newC)} won · conversion ${(100 * (G.lastW.conv || 0)).toFixed(1)}%`);
    const ref = refPrice(G);
    if (G.b.gf && G.b.cust > 0) out.push(`Old pricing: ${Math.round(G.b.gf.f * 100)}% of your ${S(G).unit} still pay ${money(G.b.gf.price)} instead of ${money(G.b.price)} — about ${money(G.b.cust * G.b.gf.f * (G.b.price - G.b.gf.price))} a month you are not billing. 'price migrate' shows what moving them up would cost.`);
    out.push(`Pricing read: your current customers value this at ~${money(ref)}/mo. ${G.b.price > ref * 1.15 ? 'You are priced ABOVE perceived value (hurts conversion & churn).' : G.b.price < ref * 0.85 ? `You are priced BELOW perceived value. New customers would pay more without blinking; existing ones signed at ${money(G.b.price)} — 'price ${Math.round(Math.min(ref * 0.95, G.b.price * 1.2))}' shows both ways to raise it (new customers only, or everyone) and what each costs before anything changes.` : 'Price is about right.'}`);
  }
  out.push(`History: MRR ${spark(G.h.mrr.slice(-26))}  cash ${spark(G.h.cash.slice(-26))}`);
  return out;
}

export function rivalsView(G) {
  const out = [];
  out.push(`Market: ${S(G).name} · your product quality ${Math.round(G.p.quality)} · funding climate ${climLabel(G)}`);
  for (const r of G.rivals) {
    if (!r.alive) out.push(`  ✝ ${r.name} — dead (${r.fate})`);
    else out.push(`  ${r.name} (founder: ${r.founder}) — product strength ${Math.round(r.str)}${r.str > G.p.quality ? ' ▲ ahead of you' : ''} · raised ${money(r.funding)} · ${r.note || 'quiet lately'}`);
  }
  const top = rivalPressure(G);
  if (top > G.p.quality) out.push(`  ⚠ A rival's product is stronger than yours — it drags your conversion and retention. Raise quality ('build polish', designers, craft mode)${G.p.launched && (G.b.mrr >= 60000 || G.co.stage >= 3) ? ', or go after them directly (below)' : ''}.`);
  return out;
}

export function goalsView(G) {
  const out = ['Milestones:'];
  for (const m of MILESTONES) {
    const done = G.miles[m.id] != null;
    const v = milestoneProgress(G, m);
    out.push(`  ${done ? '✔' : '·'} ${m.n.padEnd(34)} ${done ? 'week ' + G.miles[m.id] : bar(v / m.t, 8) + ' ' + Math.floor(clamp(v / m.t, 0, 1) * 100) + '%'}  (+${m.lp} LP)`);
  }
  out.push(...ladderView(G));
  out.push('Side quests:');
  for (const m of SIDE_MILESTONES) {
    const done = G.miles[m.id] != null;
    out.push(`  ${done ? '✔' : '·'} ${m.n.padEnd(34)} ${done ? 'week ' + G.miles[m.id] : ''}  (+${m.lp} LP)`);
  }
  return out;
}

export function helpText(topic) {
  const T = {
    main: [
      'DEFAULT ALIVE — build a startup from nothing. Reach an exit, or run out of money trying.',
      '',
      'THE LOOP: each week you have a few FOCUS points. Spend them on actions, make free decisions, then `end` the week.',
      '  Chain commands with commas:  talk, code x2, end      (`say` and `dm` take the rest of the line, commas included)',
      'THE GOAL is yours to set. The usual road: find who needs it (segments) → product-market fit → revenue → funding → scale → then sell it, take it public, or hand it to a CEO and keep it. A company can end; you do not.',
      '  Repeat yourself less:  `again` redoes last week\'s focus actions · `run` plays that same week up to 4 times in a row (`run 2` for two) and stops when a decision needs you.',
      'If a decision pops up mid-chain, the rest of the line is paused — `choose <n>` answers it and picks the line back up; `go` runs anything still waiting.',
      'THE CAREER: no company is the end of the game. Sell one, lose one, or `handover` one to a CEO and it keeps running while you found the next — same world, same you, same money. `companies` shows everything you own; `fund <$>` puts your own money into a company and `angel` backs other founders with it; `ambitions` is what you are playing for.',
      'TROUBLE: once a company is comfortable, the world comes back for it — a price war, an outage, a funding winter, a raid on your best people, a customer too big to lose. A crisis shows what it costs each week and what ends it (`crisis`); every answer has a price. Past 20, 50 and 120 people the org itself becomes the problem until it has executives and a `reorg`.',
      'OPEN QUESTIONS: later on, the problems nobody brings to you show up as a number quietly getting worse — engineering ships less, deals go to the same rival, spending creeps up. `case` shows the question, what it costs each week and four explanations, one of them true. `case ask <name>` (a person: right about 2 times in 3, less with low morale or a stake), `case data` (the records: never wrong, only rule one out) and `case see` (go yourself: right about 4 times in 5, costs something else) each take 1 focus. `case call <#>` pays for the fix: right ends the drag and leaves a lasting gain; wrong is paid anyway and the drag grows. Left alone, it breaks into the open in about 8 weeks.',
      'RIVALS: `rivals` shows the field. From $60k MRR or a Series A, `rival` opens the war room: `rival poach` (hire their best engineer), `rival switch` (a six-week switching programme), `rival compare` (a public benchmark: only if your product holds up). In a shared world a buyer sometimes shortlists you and another player at once: first signature wins, and `work <#>` adds your own push to your rep\'s.',
      'EXECUTIVES run things so you do not have to: `execs` shows what each one did, `order <role> <what>` changes what they do.',
      'THE STORY: a company grows through four ACTS, each opening with its own decision and new things to do. The `📅 Coming up` line in `status` is your calendar: everything already scheduled that will need you.',
      '',
      'Topics: help product · help growth · help team · help money · help founder · help world · help sector',
      "`actions` lists every command available right now. `status` shows the dashboard.",
    ],
    product: [
      'PRODUCT: Build the MVP (`code`, engineers, or `contract on`), then `launch`.',
      'Product-market fit (PMF) is hidden and differs by customer SEGMENT. `segments` lists five kinds of customers; `talk <#>` interviews one:',
      '  you learn their PMF read (the more interviews, the tighter the ±), their 2 MUST-HAVE features, what they will pay, and how to reach them.',
      '`target <#>` points the company at a segment (`target add <#>` expands later). The right segment + its must-haves = PMF. `why` shows what is holding you back.',
      'After launch pick features with `build <#>`. Must-haves and high-demand features raise PMF; low-demand ones waste time and add tech debt.',
      'Tech debt slows building and causes outages: `build refactor`. Quality affects conversion, churn, and how you compare to rivals: `build polish`.',
      '`mode ship` = fast and messy · `mode craft` = slow and clean. If PMF has hit a ceiling, `pivot`.',
    ],
    growth: [
      'GROWTH: leads come from word of mouth (needs PMF), brand/content (`market`, marketers), paid `ads`, and outbound (`sell`, sales reps).',
      'Leads convert based on PMF, quality, price, and competition. Customers churn monthly; low PMF = leaky bucket.',
      'Each segment has one channel that works best (content, ads, direct sales, or word of mouth) — the others underperform.',
      '`exp` runs growth experiments (referrals, SEO, outbound, pricing tests...): wins are permanent multipliers, losses teach you the channel.',
      '`why` breaks conversion, churn and leads into their factors. `finance` shows CAC and LTV. Ads before PMF = renting customers.',
      'Price against what your segment thinks it is worth: above that, conversion and churn get much worse.',
      'DEALS: beyond the anonymous funnel, a few big opportunities show up by name (`deals`). Each has a size, a deadline and usually one thing in the way:',
      '  a missing feature (build it, or `deal <#> promise` and ship within 8 weeks), price (`deal <#> discount`, or hold the line), a security review, a rival bake-off, timing.',
      '  `work <#>` (1 focus) moves one forward; three good conversations close it. Sales reps each work one deal a week for you. Not your segment? `deal <#> refer <founder>`.',
      'Sales reps pay off when contracts are big (enterprise). Self-serve and marketing fit cheaper products.',
      'THE COMPANY CHANGES SHAPE as it grows — `unlocks` shows the ladder: a go-to-market motion ($3k MRR), pricing plans ($8k), a rival race ($10k), culture (6 staff), big bets and executives (Seed), an annual strategy ($40k), a board and M&A (Series A).',
      'THE CHASM: early adopters in a segment run out (`why` → MARKET). Past ~60% of them leads dry up until you open a second segment (`talk <#>`, build its must-haves, `target add <#>`), build brand and quality, or land a big bet.',
      'Rivals get stronger the more revenue you prove is there. If their strength passes your quality you lose deals: polish, refactor, hire design, or (from Series A) `acquire` them.',
    ],
    team: [
      'TEAM: `recruit <role>` → `interview <#>` (reveals real skill & hidden traits) → `offer <#> [salary] [equity%]`.',
      'Early hires trade salary for equity; later ones want cash. Watch for brilliant jerks and coasters.',
      'Morale drives output and attrition: pay fairly, do `1on1`s, win. Low runway and layoffs crush it.',
      'A good hire out-produces several of your own focus actions — as the team grows, your job shifts from doing to directing (and your actions amplify the team).',
      'Past ~6–8 people per function you need an exec (`recruit cto|vpsales|cmo|coo|cfo`). `hire <n> <role>` bulk-hires later on.',
    ],
    money: [
      'MONEY: you start on personal savings. `raise` shows rounds; opening one gives you an investor list to `pitch`.',
      'Each investor needs several meetings. Traction, momentum (other investors moving), warm intros and your ask all matter.',
      'SAFE rounds (angel/pre-seed) wire money as each investor commits. Priced rounds (seed+) need a lead TERM SHEET: `accept`, or `negotiate` if you have leverage.',
      'Every round dilutes you; board seats and liquidation preferences decide who controls the company and who gets paid at exit.',
      'Runway = cash ÷ net burn. "Default alive" means you reach profitability on current trajectory before the money runs out.',
      'EXITS: acquirers may call; `banker` runs a sale process whenever you choose (from $15k MRR); `ipo` at Series C+ with $80M ARR. At Series A+ you can `acquire` rivals.',
      'Each quarter you pick one OBJECTIVE; hitting it banks Legacy Points. The `inbox` brings optional, expiring opportunities (`do <#>`).',
    ],
    founder: [
      'YOU: actions cost energy. Below 25 energy you work at half effectiveness; hit zero for long and you burn out.',
      '`rest`, or leave focus unspent. Your skills (tech/product/sales/leadership/fundraising) improve with use.',
      'Your personal savings pay your rent until the company can pay you (`salary`).',
    ],
    sector: mechManual(),
    world: [
      'WORLD: other founders are playing right now, in the same economy (one funding climate for everyone).',
      'FOUNDER SHOWCASE: every 12 weeks of the world clock, the launched company with the fastest 8-week MRR growth wins $20k, press and +3 LP (runner-up +1 LP). `rank` shows the live standings.',
      'Named deals can be handed to another founder with `deal <#> refer <founder>` when they are not your segment — it earns you reputation and them a warm lead.',
      '`rank` = live leaderboard · `feed` = news + founder chat · `say <msg>` posts publicly · `dm <founder> <msg>` is private · `look <founder>` shows their company.',
      '`partner <founder>` proposes co-marketing (both get leads). Founders in the same sector and segment compete for the same deals. World-first milestones earn bonus LP.',
      '`hall` = hall of fame. `legacy` = spend Legacy Points (banked the moment you hit milestones) on permanent perks and unlocks for your next company.',
    ],
  };
  return T[topic] || T.main;
}

export function legacyView(profile) {
  const out = [];
  out.push(`LEGACY — ${profile.name} · ${profile.lp} LP to spend (${profile.lpTotal} earned lifetime) · ${profile.runs.length} compan${profile.runs.length === 1 ? 'y' : 'ies'} founded`);
  let shelf2 = false;
  for (const [k, p] of Object.entries(PERKS)) {
    if (p.tier === 2 && !shelf2) (shelf2 = true), out.push(`  — second shelf: for founders who have been around once —`);
    const owned = profile.perks.includes(k);
    const locked = p.needsExit && !profile.runs.some((r) => ['acquired', 'ipo', 'acquihire'].includes(r.outcome));
    out.push(`  ${owned ? '✔' : ' '} ${k.padEnd(10)} ${String(p.cost).padStart(2)} LP  ${p.n} — ${p.d}${p.now ? ' ⚡' : ''}${locked ? ' [requires an exit]' : ''}`);
  }
  out.push(`  'buy <perk>' to purchase. Perks last forever. ⚡ = also takes effect immediately in your current company; the rest apply from your next one.`);
  const ach = Object.keys(profile.ach || {});
  out.push(`Achievements ${ach.length}/${Object.keys(ACHIEVEMENTS).length}: ${ach.map((a) => ACHIEVEMENTS[a].n).join(', ') || 'none yet'}`);
  if (profile.runs.length) {
    out.push('Past companies:');
    for (const r of profile.runs.slice(-6)) out.push(`  ${r.co} (${SECTORS[r.sector].name}) — ${r.title}, week ${r.week} · peak MRR ${money(r.peakMrr)} · net worth ${money(r.netWorth)} · +${r.lp} LP`);
  }
  return out;
}

export function newGameMenu(profile) {
  const out = [];
  out.push('START A COMPANY:  start <sector> <background> <solo|cofounder> <Company Name>');
  out.push('Sectors:');
  for (const [k, s] of Object.entries(SECTORS)) {
    const locked = s.locked && !profile.perks.includes(s.locked);
    out.push(`  ${k.padEnd(12)} ${locked ? '🔒 ' : ''}${s.name} — ${s.blurb}${locked ? ` (unlock in 'legacy')` : ''}`);
  }
  out.push('Backgrounds:');
  for (const [k, b] of Object.entries(BACKGROUNDS)) {
    const locked = b.locked && !profile.perks.includes(b.locked);
    const sk = b.skills;
    out.push(`  ${k.padEnd(12)} ${locked ? '🔒 ' : ''}${b.name} — ${b.blurb} [tech ${sk.tech} product ${sk.product} sales ${sk.sales} lead ${sk.lead} raise ${sk.raise} · savings ${money(b.savings)}]`);
  }
  out.push('Cofounder: a partner who covers your weak side and shares the load — for a big slice of equity. Solo: all yours, all on you.');
  out.push(`Example:  start saas engineer cofounder Loopwise`);
  if (profile.lp > 0) out.push(`You have ${profile.lp} Legacy Points — 'legacy' to spend them first.`);
  return out;
}
