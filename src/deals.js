// Named deals: the handful of big opportunities a founder actually loses sleep over.
// Each has a size, a stage, a deadline and usually one concrete thing standing in the way.
import { FIRST, FEATURES, SECTOR_FEATURES } from './data.js';
import { ri, rf, pick, chance, clamp, money, weighted } from './util.js';
import { S, say, story, xp, rep, brand, addCust, loseCust, recalcMrr, fmtCust, rivalPressure, dept, hasExec, refPrice, gtm, adoptF } from './core.js';
import { primary, servedSegs, segBonus } from './market.js';
import { sectorCatalog } from './sectors.js';

const STAGE = ['new lead', 'demo done', 'proposal out'];
const unit = (G, n) => `${fmtCust(G, n)} ${n === 1 ? S(G).unit.replace(/s$/, '').replace(/s\/mo$/, '/mo') : S(G).unit}`;
const D = (G) => G.dl || (G.dl = { list: [], nid: 1, won: 0, lost: 0, prom: [], refs: 0 });
export const initDeals = (G) => (G.dl = { list: [], nid: 1, won: 0, lost: 0, prom: [], refs: 0 });
export const dealMax = (G) => 3 + (G.gtm === 'sales' ? 1 : 0) + Math.min(4, Math.floor(dept(G, 'sales').length / 2)) + (G.cof && G.cof.role === 'biz' ? 1 : 0);
const segFit = (G, seg) => clamp(G.p.fit + segBonus(G, seg) - Math.max(0, rivalPressure(G) - G.p.quality) * 0.2, 0, 100);
const secOk = (G) => G.p.shipped.some((n) => /SSO|SOC 2|security pack/i.test(n));
const dealMrr = (G, d) => Math.max(1, Math.round(d.size * (1 - (d.disc || 0)))) * G.b.price;

// ───────── who carries a deal ─────────
// Founder-led selling ends when there is someone to hand it to. A rep carries two named deals (three under
// a VP of Sales), the VP two, a business cofounder two. Whatever nobody can carry stays on the founder's desk.
const first = (n) => String(n).split(' ')[0];
export function carriers(G) {
  const vp = G.team.some((e) => e.role === 'vpsales');
  const xs = G.team.filter((e) => (e.role === 'sales' || e.role === 'vpsales') && e.morale > 25).map((e) => ({ id: e.id, name: e.name, skill: e.skill, cap: e.role === 'vpsales' ? 2 : vp ? 3 : 2, e }));
  if (G.cof && G.cof.role === 'biz') xs.push({ id: 'cof', name: G.cof.name, skill: G.cof.skill * (0.6 + (G.cof.conviction == null ? 60 : G.cof.conviction) / 250), cap: 2 });
  return xs;
}
export const ownerOf = (G, d) => (d.own == null ? null : carriers(G).find((c) => c.id === d.own) || null);
const asking = (G, d) => !!d.ask && d.ask >= G.week && !!ownerOf(G, d);
// hand unowned deals to whoever has room; a deal whose owner left lands back on the founder
function assign(G) {
  const dl = D(G);
  const cs = carriers(G);
  const back = [];
  for (const d of dl.list) if (d.own != null && !cs.some((c) => c.id === d.own)) (d.own = null), (d.ask = 0), back.push(d);
  const load = (c) => dl.list.filter((d) => d.own === c.id).length;
  for (const d of dl.list) {
    if (d.own != null || d.mine) continue;
    const c = cs.filter((x) => load(x) < x.cap).sort((a, b) => load(a) - load(b) || b.skill - a.skill)[0];
    if (!c) break;
    d.own = c.id;
  }
  return back.filter((d) => d.own == null);
}
export const myDeals = (G) => D(G).list.filter((d) => !ownerOf(G, d) || asking(G, d));

// Deal names say who the buyer is without contradicting the segment they belong to, and never repeat within a company.
const DN_A = ['Northwind', 'Halcyon', 'Bluepeak', 'Ironbridge', 'Larkspur', 'Stonegate', 'Wexford', 'Calloway', 'Oakline', 'Redfern', 'Solstice', 'Kingsley', 'Marlowe', 'Thistle', 'Juniper', 'Cobalt', 'Driftwood', 'Foxglove', 'Hollis', 'Jasper', 'Keystone', 'Lumen', 'Monarch', 'Paragon', 'Riverstone', 'Tamarack', 'Vantage', 'Yarrow', 'Zephyr', 'Ashgrove', 'Brindle', 'Corbel', 'Dovetail', 'Everhart', 'Fenwick', 'Glasswing'];
const DN_B = ['Group', '& Co', 'Partners', 'Works', 'Collective', 'Associates', 'Holdings', 'Union'];
function dealName(G, seg) {
  const sec = G.co.sector;
  const dl = D(G);
  const used = dl.used || (dl.used = []);
  const taken = new Set([...dl.list.map((d) => d.n), ...used]);
  const team = /teams?$/i.test(seg.n) ? seg.n.replace(/ teams?$/i, '') : null;
  for (let k = 0; k < 30; k++) {
    let n;
    if (sec === 'consumer') n = chance(G, 0.6) ? `@${pick(G, FIRST).toLowerCase()}${pick(G, ['fit', 'codes', 'eats', 'daily', 'plays', 'makes', 'reads', 'runs'])}` : `the “${pick(G, ['Morning', 'Sunday', 'Weekly', 'Tiny'])} ${pick(G, ['Scroll', 'Habit', 'Brew', 'Loop'])}” newsletter`;
    else if (sec === 'marketplace') n = `${pick(G, DN_A)} ${pick(G, DN_B)} (${ri(G, 4, 60)} locations)`;
    else if (team) n = `${pick(G, DN_A)} ${pick(G, DN_B)} — ${team.toLowerCase()}`;
    else n = `${pick(G, DN_A)} ${pick(G, DN_B)}`;
    if (!taken.has(n)) {
      used.push(n);
      if (used.length > 120) used.shift();
      return n;
    }
  }
  return `${pick(G, DN_A)} ${pick(G, DN_B)} #${dl.nid}`;
}

function blockerFor(G, seg) {
  const missing = seg.wants.filter((w) => !G.p.shipped.includes(w));
  if (missing.length && chance(G, 0.55)) return { t: 'feat', f: pick(G, missing) };
  const rp = rivalPressure(G);
  const r = G.rivals.filter((x) => x.alive).sort((a, b) => b.str - a.str)[0];
  const opts = [['none', 2.6], ['price', G.b.price > refPrice(G) * 0.9 ? 2.6 : 1], ['timing', 1], ['champ', 0.6]];
  if (!secOk(G) && (seg.wtp >= 1.3 || G.co.sector === 'enterprise')) opts.push(['sec', 2]);
  if (r) opts.push(['rival', rp > G.p.quality ? 2.2 : 0.8]);
  if (chance(G, 0.22)) {
    // wants something off the general roadmap
    const pool = sectorCatalog(G.co.sector).map((t) => t.n).filter((n) => !G.p.shipped.includes(n));
    if (pool.length) return { t: 'feat', f: pick(G, pool) };
  }
  const t = weighted(G, opts, (o) => o[1])[0];
  if (t === 'none') return { t: null };
  if (t === 'rival') return { t, r: r.name };
  if (t === 'timing') return { t, at: G.week + ri(G, 3, 6) };
  if (t === 'price') return { t, pct: pick(G, [20, 25, 30]) };
  return { t };
}

export function newDeal(G, src, o = {}) {
  const dl = D(G);
  const sv = servedSegs(G);
  const seg = o.seg || (sv.length && chance(G, 0.7) ? pick(G, sv) : pick(G, G.mk.segs));
  const s = S(G);
  const size = Math.max(1, Math.round((o.sizeF || rf(G, 0.8, 1.3)) * gtm(G, 'dealSize') * (ri(G, 2, 6) * s.scale + G.b.cust * rf(G, 0.004, 0.011))));
  const d = {
    id: dl.nid++, n: o.n || dealName(G, seg), seg: seg.i, size, stage: 0,
    heat: clamp(Math.round(42 + (segFit(G, seg) - 45) * 0.5 + ri(G, -8, 10) + (o.heat || 0)), 15, 90),
    blk: blockerFor(G, seg), due: G.week + ri(G, 5, 9), src, disc: 0, touched: 0, from: o.from || null,
  };
  d.blk.known = d.blk.t === 'feat' ? chance(G, 0.5) : false;
  // with a sales team, some buyers are big enough that they will want to meet the founder before they sign
  if (carriers(G).length && !o.plain && chance(G, 0.3)) (d.star = 1), (d.size = Math.max(d.size + 1, Math.round(d.size * 1.7)));
  dl.list.push(d);
  assign(G);
  return d;
}

function blkText(G, d, long) {
  const b = d.blk;
  if (!b.t || b.ok) return '';
  if (!b.known) return long ? 'something is holding them back — work the deal to find out' : '?';
  switch (b.t) {
    case 'feat': return long ? `needs “${b.f}” (not built) → build it, or 'deal ${d.id} promise' (their version is ~30% more work; ship within 8 weeks of signing or they walk)` : `needs ${b.f}`;
    case 'price': return long ? `wants ${b.pct}% off → hold the line and keep working it, or 'deal ${d.id} discount'` : `wants ${b.pct}% off`;
    case 'sec': return long ? `stuck in security review → ship SSO / SOC 2, or grind through it (work the deal)` : 'security review';
    case 'rival': return long ? `also evaluating ${b.r} → win the bake-off (work the deal), or 'deal ${d.id} discount'` : `vs ${b.r}`;
    case 'timing': return long ? `no budget until week ${b.at} → keep it warm, or 'deal ${d.id} discount' to pull it forward` : `budget in ${Math.max(0, b.at - G.week)}w`;
    case 'champ': return long ? `your champion just left the company → re-sell it to the new person (work the deal)` : 'champion left';
  }
  return '';
}
const blocking = (G, d) => {
  const b = d.blk;
  if (!b.t || b.ok) return false;
  if (b.t === 'feat' && G.p.shipped.includes(b.f)) return (b.ok = true), false;
  if (b.t === 'sec' && secOk(G)) return (b.ok = true), false;
  if (b.t === 'timing' && G.week >= b.at) return (b.ok = true), false;
  return true;
};
const temp = (h) => (h >= 70 ? 'hot' : h >= 45 ? 'warm' : h >= 25 ? 'cooling' : 'cold');

export function dealsView(G) {
  const dl = D(G);
  const out = [];
  out.push(`🤝 DEALS — the big ones, by name · ${dl.list.length}/${dealMax(G)} open · won ${dl.won} · lost ${dl.lost}`);
  if (!G.p.launched) return out.concat(`  Nothing to sell yet. Deals show up after launch.`);
  if (!dl.list.length) out.push(`  No open deals. They arrive through 'sell', inbound interest and referrals — more with sales reps and brand.`);
  assign(G);
  const cs = carriers(G);
  const row = (d) => {
    const seg = G.mk.segs[d.seg - 1];
    const mine = G.mk.served.includes(d.seg);
    const blk = blocking(G, d);
    const o = ownerOf(G, d);
    out.push(` [${d.id}] ${d.star ? '⭐ ' : ''}${d.n} — ${seg.n}${mine ? '' : ' (not your target)'} · ${unit(G, d.size)} ≈ ${money(dealMrr(G, d))}/mo${d.disc ? ' (discounted)' : ''} · ${'▓'.repeat(d.stage + 1)}${'░'.repeat(2 - d.stage)} ${STAGE[d.stage]} · ${temp(d.heat)} · decides in ${Math.max(0, d.due - G.week)}w${d.from ? ` · intro from ${d.from}` : ''}${o ? ` · ${first(o.name)} has it` : ''}`);
    if (d.vs) out.push(`      ⚔ bake-off against ${d.vs.co} (${d.vs.p}): first signature wins${o ? ` · your own 'work ${d.id}' is an extra push each week on top of ${first(o.name)}'s` : ''}`);
    if (o && asking(G, d)) out.push(`      📣 ${first(o.name)} wants you in the room for their decision: 'work ${d.id}' this week → ~${Math.round(winOdds(G, d, true) * 100)}% yes with you there, ~${Math.round(winOdds(G, d, false) * 100)}% if ${first(o.name)} closes alone next week`);
    else if (o) out.push(`      ${first(o.name)} moves it ~${Math.round(odds(G, d, repSkill(G, o)) * 100)}% a week · their final answer, if asked today: ~${Math.round(winOdds(G, d, false) * 100)}% yes${d.star && d.stage < 2 ? ` · a buyer this size will want to meet you before signing` : ''}`);
    else out.push(`      a session moves it ('work ${d.id}'): ~${dealOdds(G, d)}%${oddsWhy(G, d)} · their final answer, if asked today: ~${Math.round(winOdds(G, d, true) * 100)}% yes with you in the room${cs.length ? '' : `, ~${Math.round(winOdds(G, d, false) * 100)}% for a rep`}`);
    if (blk && o && d.blk.known && (d.blk.t === 'feat' || d.blk.t === 'price')) out.push(`      📣 your call: ${blkText(G, d, true)}`);
    else if (blk) out.push(`      in the way: ${blkText(G, d, true)}`);
    else if (d.stage === 2 && !o) out.push(`      nothing in the way — the next good conversation gets you their decision ('work ${d.id}')`);
    if (d.prom) out.push(`      you promised them “${d.prom}”`);
  };
  const yours = dl.list.filter((d) => !ownerOf(G, d));
  const theirs = dl.list.filter((d) => ownerOf(G, d));
  if (cs.length && dl.list.length) out.push(yours.length ? `  ON YOUR DESK (${yours.length}) — nobody else has room for these:` : `  ON YOUR DESK: nothing. The team carries every open deal.`);
  yours.forEach(row);
  if (theirs.length) out.push(`  THE TEAM'S (${theirs.length}) — worked every week without you; they come to you for a price, a promise, or a big closing meeting:`);
  theirs.forEach(row);
  for (const p of dl.prom) out.push(`  ⏳ promise outstanding: “${p.f}” for ${p.n} by week ${p.by} (${Math.max(0, p.by - G.week)}w left) — or they cancel`);
  out.push(`  A deal moves new → demo → proposal → their answer, and the answer can be no: fit, warmth, references, a product better than the rival's and a discount all raise the yes.`);
  if (cs.length) {
    out.push(`  Who carries what: ${cs.map((c) => `${first(c.name)} ${dl.list.filter((d) => d.own === c.id).length}/${c.cap}`).join(' · ')}. More reps carry more; a VP of Sales lets each rep carry three.`);
    out.push(`  'work <#>' (1 focus) on a deal of yours, or one you were asked into · 'deal <#> discount' · 'deal <#> promise' · 'deal <#> drop' · 'deal <#> take' pulls one back to your desk · 'deal <#> give' hands it over · 'deal <#> refer <founder>'`);
  } else out.push(`  'work <#>' (1 focus) moves a deal forward · 'deal <#> discount' · 'deal <#> promise' · 'deal <#> drop' · 'deal <#> refer <founder>' hands it to another player · a sales rep ('recruit sales') carries two deals for you`);
  return out;
}
export function dealsLine(G) {
  const dl = D(G);
  if (!G.p.launched || !dl.list.length) return null;
  const short = (d) => {
    const b = blocking(G, d) ? blkText(G, d, false) : d.stage === 2 ? 'ready to close' : '';
    return `[${d.id}] ${d.n.split(' (')[0]} ×${fmtCust(G, d.size)} ${STAGE[d.stage].split(' ')[0]}${b ? ' · ' + b : ''}${d.vs ? ` · ⚔ vs ${d.vs.co}` : ''} (${Math.max(0, d.due - G.week)}w)`;
  };
  const cs = carriers(G);
  if (!cs.length) {
    const xs = dl.list.slice().sort((a, b) => a.due - b.due).slice(0, 3).map(short);
    return `🤝 ${xs.join(' · ')}${dl.list.length > 3 ? ` · +${dl.list.length - 3} more` : ''} → 'deals'`;
  }
  const bits = [];
  for (const d of dl.list.filter((x) => x.vs && ownerOf(G, x))) bits.push(`⚔ bake-off vs ${d.vs.co} (${d.vs.p}): [${d.id}] ${d.n.split(' (')[0]}${d.fw === G.week ? '' : ` ('work ${d.id}' adds your push)`}`);
  for (const d of dl.list.filter((x) => asking(G, x))) bits.push(`📣 ${first(ownerOf(G, d).name)} wants you in the room: [${d.id}] ${d.n.split(' (')[0]} ×${fmtCust(G, d.size)} ('work ${d.id}')`);
  for (const d of dl.list.filter((x) => ownerOf(G, x) && blocking(G, x) && x.blk.known && (x.blk.t === 'feat' || x.blk.t === 'price')).slice(0, 2)) bits.push(`📣 your call on [${d.id}] ${d.n.split(' (')[0]}: ${blkText(G, d, false)}`);
  const yours = dl.list.filter((d) => !ownerOf(G, d)).sort((a, b) => a.due - b.due);
  if (yours.length) bits.push(`on your desk: ${yours.slice(0, 2).map(short).join(' · ')}${yours.length > 2 ? ` +${yours.length - 2}` : ''}`);
  const team = dl.list.length - yours.length;
  if (team) bits.push(`the team carries ${team}`);
  return `🤝 ${bits.join(' · ')} → 'deals'`;
}
export const findDeal = (G, a) => D(G).list.find((d) => String(d.id) === String(a || '').replace('#', '')) || null;

// A bake-off against another player's company: tell them how it ended.
function vsTell(G, d, kind) {
  if (!d.vs) return;
  (G.outbox = G.outbox || []).push({ kind: 'mail', to: d.vs.p, obj: { kind, acct: d.n, co: G.co.name } });
  if (kind === 'bid_won') G.outbox.push({ kind: 'news', text: `⚔ ${G.co.name} beat ${d.vs.co} to ${d.n}`, week: G.week });
}
function closeWon(G, d, who) {
  const dl = D(G);
  vsTell(G, d, 'bid_won');
  const units = Math.max(1, Math.round(d.size * (1 - (d.disc || 0))));
  const got = addCust(G, units);
  if (G.wk) G.wk.dealC = (G.wk.dealC || 0) + got;
  recalcMrr(G);
  dl.won++;
  dl.refs = Math.min(5, dl.refs + 1);
  G.st.deals = (G.st.deals || 0) + 1;
  brand(G, 2 + Math.min(8, d.size / Math.max(1, S(G).scale * 2)));
  dl.list = dl.list.filter((x) => x !== d);
  dl.big = [...(dl.big || []), { n: d.n, units: got, w: G.week }].sort((x, y) => y.units - x.units).slice(0, 8);
  if (d.prom) dl.prom.push({ n: d.n, f: d.prom, by: G.week + 8, units: got });
  const line = `✍ WON ${d.n}: +${unit(G, got)} (+${money(got * G.b.price)} MRR)${who ? ' — closed by ' + who : ''}${d.prom ? ` · you owe them “${d.prom}” by week ${G.week + 8}` : ''}`;
  return line;
}
function closeLost(G, d, why) {
  const dl = D(G);
  vsTell(G, d, 'bid_out');
  dl.lost++;
  dl.list = dl.list.filter((x) => x !== d);
  return `✗ Lost ${d.n} (${unit(G, d.size)}): ${why}`;
}
const lostWhy = (G, d) => {
  const b = d.blk;
  if (blocking(G, d)) {
    if (b.t === 'feat') return `“we needed ${b.f.toLowerCase()} and couldn't wait.”`;
    if (b.t === 'price') return `“it didn't fit the budget.”`;
    if (b.t === 'sec') return `“security never signed off.”`;
    if (b.t === 'rival') return `they signed with ${b.r}.`;
    if (b.t === 'timing') return `“let's revisit next year.” (They won't.)`;
    if (b.t === 'champ') return `nobody there remembers why they wanted it.`;
  }
  return d.stage === 0 ? `nobody followed up and it went cold.` : `the conversation stalled and they moved on.`;
};

// How many features the company has promised and not yet shipped, and how many it can credibly owe at once.
export const owed = (G) => D(G).prom.length + D(G).list.filter((d) => d.prom).length;
export const owedMax = (G) => 1 + Math.floor((dept(G, 'eng').length + (G.cof && G.cof.role === 'tech' ? 1 : 0)) / 3);
// When the buyer finally decides, they can still say no. A session moves the deal to the decision; this is
// the chance the decision is yes: fit, how warm they are, references, the rival in the room, and how big
// a company you have become (bigger buyers, more signatures). The very first deal is bought on the founder.
export function winOdds(G, d, founder) {
  const seg = G.mk.segs[d.seg - 1];
  const fit = segFit(G, seg);
  const dl = D(G);
  if (!dl.won && !dl.lost) return 0.9;
  let p = 0.3 + (fit - 50) / 150 + (d.heat - 55) / 300 + Math.min(5, dl.refs) * 0.02;
  p -= clamp((rivalPressure(G) - G.p.quality) / 150, -0.05, 0.2);
  p -= clamp(Math.log10(Math.max(1, G.b.mrr) / 20000), 0, 2) * 0.06;
  if (d.disc) p += 0.1;
  // a starred account is one whose buyer wants to look the founder in the eye: it matters who is in the room
  if (founder) p += d.star ? 0.14 : 0.07;
  else p += (hasExec(G, 'vpsales') ? 0.04 : 0) - (d.star ? 0.1 : 0);
  p -= Math.max(0, owed(G) - (d.prom ? 1 : 0)) * 0.03;
  return clamp(p, 0.12, 0.85);
}
const noWhy = (G, d) => {
  const rv = G.rivals.filter((r) => r.alive).sort((a, b) => b.str - a.str)[0];
  const xs = [`the budget went to another project. No decision is also a decision.`, `their CFO asked what happens if they do nothing, and nobody had an answer.`, `“we love it, the timing is wrong.”`];
  if (rv) xs.push(`they signed with ${rv.name}.`, `${rv.name} came in under you on the last day.`);
  return pick(G, xs);
};

// Chance that one working session moves a deal (the founder's own skill unless sk is given).
function odds(G, d, sk, effMult = 1) {
  const seg = G.mk.segs[d.seg - 1];
  const fit = segFit(G, seg);
  const blk = blocking(G, d);
  const hard = blk && (d.blk.t === 'feat' || d.blk.t === 'timing');
  let p = (0.3 + (sk == null ? G.f.skills.sales : sk) * 0.05 + (fit - 45) / 110 + (d.heat - 50) / 300 + Math.min(5, D(G).refs) * 0.02) * effMult;
  if (blk && !hard) p -= d.blk.t === 'rival' ? clamp((rivalPressure(G) - G.p.quality) / 120, -0.05, 0.25) + 0.08 : 0.12;
  // bigger companies sell to bigger buyers: more signatures, more rivals in the room
  p -= Math.max(0, G.co.stage - 1) * 0.035 + clamp((rivalPressure(G) - G.p.quality) / 160, 0, 0.15);
  return clamp(p, 0.07, 0.86);
}
const oddsWhy = (G, d) => {
  const fit = segFit(G, G.mk.segs[d.seg - 1]);
  const bits = [fit >= 55 ? 'strong fit for them' : fit < 40 ? 'weak fit for this segment' : '', d.heat >= 70 ? 'hot' : d.heat < 30 ? 'gone cold' : '', G.f.skills.sales >= 7 ? 'you sell well' : G.f.skills.sales <= 3 ? 'your selling is green' : '', blocking(G, d) && !['feat', 'timing'].includes(d.blk.t) && d.blk.known ? 'an objection to get past' : ''].filter(Boolean);
  return bits.length ? ' — ' + bits.join(', ') : '';
};
export const dealOdds = (G, d) => Math.round(odds(G, d) * 100);

// One working session on a deal. who = null (the founder) or an employee/cofounder object.
const repSkill = (G, who) => who.skill * 0.75 + (hasExec(G, 'vpsales') ? 1 : 0);
export function workDeal(G, d, who, effMult = 1, o = {}) {
  const seg = G.mk.segs[d.seg - 1];
  const fit = segFit(G, seg);
  const sk = who ? repSkill(G, who) : G.f.skills.sales;
  const name = who ? who.name.split(' ')[0] : null;
  const lines = [];
  d.touched = G.week;
  if (d.blk.t && !d.blk.known) {
    d.blk.known = true;
    if (blocking(G, d)) lines.push(`${name || 'You'} learned what's in the way at ${d.n}: ${blkText(G, d, true)}`);
  }
  const blk = blocking(G, d);
  const hard = blk && (d.blk.t === 'feat' || d.blk.t === 'timing');
  const p = odds(G, d, sk, effMult);
  if (!who) xp(G, 'sales', 1);
  // a closing meeting the buyer asked for happens: the only question is their answer
  if (o.decide && d.stage === 2 && !blk) {
    d.ask = 0;
    lines.push(chance(G, winOdds(G, d, !who)) ? closeWon(G, d, o.with || name) : closeLost(G, d, noWhy(G, d)));
    return lines;
  }
  if (chance(G, p)) {
    d.heat = clamp(d.heat + 12, 0, 100);
    d.due = Math.min(d.due + 1, G.week + 10);
    if (blk && !hard) {
      d.blk.ok = true;
      const how = { price: `held the line on price — they found the budget`, sec: `got through the security review, all 212 questions`, rival: `won the bake-off against ${d.blk.r}`, champ: `won over the new decision-maker` }[d.blk.t];
      lines.push(`${name || 'You'} ${how}. ${d.n} is back on track.`);
    } else if (d.stage < 2) {
      d.stage++;
      lines.push(`${name || 'You'} moved ${d.n} forward: ${STAGE[d.stage]}.${d.stage === 2 && !blk ? ' The next good conversation gets their answer.' : ''}`);
    } else if (hard) {
      lines.push(`${d.n} would sign today — but ${blkText(G, d, false)}. (${d.blk.t === 'feat' ? `build it or 'deal ${d.id} promise'` : `wait, or 'deal ${d.id} discount'`})`);
    } else if (chance(G, winOdds(G, d, !who))) lines.push(closeWon(G, d, name));
    else lines.push(closeLost(G, d, noWhy(G, d)));
  } else {
    d.heat = clamp(d.heat + 3, 0, 100);
    const miss = blk && !hard ? { price: `They keep coming back to price.`, sec: `Security sent 40 follow-up questions.`, rival: `${d.blk.r} is still in the room.`, champ: `The new person isn't convinced yet.` }[d.blk.t] : fit < 40 ? `They like you. They're not sure they need it.` : pick(G, [`Rescheduled twice.`, `Good meeting, no decision.`, `“Send me something I can forward.”`]);
    if (!who) lines.push(`${d.n}: no movement this time. ${miss} (~${dealOdds(G, d)}% a session${oddsWhy(G, d)}; they've warmed a little.)`);
  }
  return lines;
}

// Free decisions on a deal.
export function dealCmd(G, d, verb, arg, world) {
  const dl = D(G);
  const blk = blocking(G, d);
  switch (verb) {
    case 'discount': {
      if (d.disc) return say(G, `${d.n} already has a discount on the table.`);
      d.disc = 0.25;
      d.heat = clamp(d.heat + 10, 0, 100);
      if (blk && ['price', 'rival', 'timing'].includes(d.blk.t)) d.blk.ok = true;
      return say(G, `💸 You offer ${d.n} 25% off for the first year. ${blk && d.blk.ok ? 'That removes their objection.' : 'They perk up.'} (The deal is now worth ${money(dealMrr(G, d))}/mo — and word about discounts travels.)`);
    }
    case 'promise': {
      if (!blk || d.blk.t !== 'feat') return say(G, `${d.n} isn't waiting on a feature.`);
      if (owed(G) >= owedMax(G)) return say(G, `Engineering already owes ${owed(G)} promised feature${owed(G) === 1 ? '' : 's'}, and buyers ask around. Another date from you would not be believed — ship what you owe first, or grow the engineering team (one promise per three engineers, plus one).`);
      {
        // their version of the feature is bigger than the card on your roadmap
        const f = G.p.backlog.find((x) => x.n === d.blk.f);
        if (f && !f.owed) (f.owed = 1), (f.cost = Math.round(f.cost * 1.3));
      }
      d.prom = d.blk.f;
      d.blk.ok = true;
      d.heat = clamp(d.heat + 8, 0, 100);
      return say(G, `🤞 You promise ${d.n} that “${d.prom}” ships within 8 weeks of signing. It takes the objection away — and it is their version of the feature now: about 30% more work than the card on your roadmap. They cancel loudly if it is late. (${owed(G)}/${owedMax(G)} promises your engineering team can credibly carry.)`);
    }
    case 'take': {
      const o = ownerOf(G, d);
      if (!o) return say(G, `${d.n} is already on your desk.`);
      d.own = null;
      d.mine = 1;
      d.ask = 0;
      if (o.e) o.e.morale = clamp(o.e.morale - 8, 0, 100);
      return say(G, `You take ${d.n} back from ${first(o.name)}. “Sure. Your call.” ${first(o.name)} reads it the way anyone would (morale −8). It is yours to work now ('work ${d.id}').`);
    }
    case 'give': {
      if (ownerOf(G, d)) return say(G, `${first(ownerOf(G, d).name)} already has ${d.n}.`);
      d.mine = 0;
      assign(G);
      const o = ownerOf(G, d);
      return say(G, o ? `${first(o.name)} takes ${d.n} from here. You will hear about it when it needs you.` : `Nobody on the sales team has room for ${d.n} (see who carries what in 'deals'). It stays with you.`);
    }
    case 'drop':
    case 'pass':
      vsTell(G, d, 'bid_out');
      dl.list = dl.list.filter((x) => x !== d);
      return say(G, `You let ${d.n} go. Not every deal deserves your week.`);
    case 'refer': {
      const to = (arg || '').toLowerCase();
      if (!to) return say(G, `deal ${d.id} refer <founder> — hand this deal to another player (good when it's not your segment).`);
      const seg = G.mk.segs[d.seg - 1];
      const res = world && world.send ? world.send(to, { kind: 'deal_ref', n: d.n, seg: seg.n, co: G.co.name }) : ['(offline)'];
      if (res && res.length) return res.forEach((l) => say(G, l));
      dl.list = dl.list.filter((x) => x !== d);
      rep(G, 1);
      brand(G, 2);
      return say(G, `🤝 You introduce ${d.n} to ${to}: “they're a better fit for you than for us.” (+reputation — founders remember who sends them deals.)`);
    }
  }
  return say(G, `deal <#> discount | promise | drop | take | give | refer <founder>   ('deals' lists them)`);
}

// A deal handed over by another founder.
export function receiveDeal(G, it) {
  if (!G.p.launched) return null;
  const seg = G.mk.segs.find((s) => s.n === it.seg) || primary(G) || G.mk.segs[0];
  const d = newDeal(G, 'referral', { seg, n: D(G).list.some((x) => x.n === it.n) ? null : it.n, heat: 18, from: it.from });
  return `🤝 ${it.co} (${it.from}) sent you a deal: ${d.n} — ${unit(G, d.size)}, warm intro. ('deals')`;
}

// ── the same account, two founders ────────────────────────────────────────
// In a shared world a buyer sometimes talks to two players' companies at once. First signature wins.
export const vsDeal = (G) => D(G).list.find((d) => d.vs) || null;
export function contestOpen(G, world) {
  if (!G.p.launched || !world || !world.others || vsDeal(G) || (G.flags.vsAt || -99) > G.week - 9 || G.week < 14) return;
  const d = D(G).list.filter((x) => !x.vs && x.stage <= 1 && x.src !== 'referral' && x.due - G.week >= 4).sort((a, b) => (b.star || 0) - (a.star || 0) || b.size - a.size)[0];
  if (!d || !chance(G, 0.18)) return;
  const os = world.others().filter((o) => o.mrr > 0 && o.week >= 12);
  if (!os.length) return;
  const o = pick(G, os);
  G.flags.vsAt = G.week;
  d.vs = { p: o.player, co: o.co, t: G.week };
  d.due = Math.max(d.due, G.week + 6);
  (G.outbox = G.outbox || []).push({ kind: 'mail', to: o.player, obj: { kind: 'bid', acct: d.n, co: G.co.name } });
  const own = ownerOf(G, d);
  story(G, `⚔ ${d.n} ${own ? `tell ${first(own.name)}` : 'tell you'} they are also talking to ${o.co} — ${o.player}'s company, another founder in this world. First signature wins the account. ${own ? `${first(own.name)} keeps working it; your own 'work ${d.id}' is an extra push each week.` : `'work ${d.id}' moves it.`} ('look ${o.player}' shows what you are up against)`);
}
export function receiveBid(G, it) {
  if (!G.p.launched || vsDeal(G) || (G.flags.vsAt || -99) > G.week - 4) return null;
  const d = newDeal(G, 'inbound', { n: D(G).list.some((x) => x.n === it.acct) ? null : it.acct, heat: 6, plain: true });
  d.vs = { p: it.from, co: it.co, t: G.week };
  d.due = Math.max(d.due, G.week + 6);
  G.flags.vsAt = G.week;
  const own = ownerOf(G, d);
  return `⚔ ${d.n} are choosing a vendor and you are on their shortlist — with ${it.co}, ${it.from}'s company. First signature wins the account (${unit(G, d.size)}). ${own ? `${first(own.name)} has it; your own 'work ${d.id}' is an extra push each week.` : `'work ${d.id}' moves it.`} ('deals', 'look ${it.from}')`;
}
export function bidOver(G, it) {
  const d = D(G).list.find((x) => x.vs && x.vs.p === it.from);
  if (!d) return null;
  const co = d.vs.co;
  d.vs = null;
  if (it.kind === 'bid_no') return null; // they never got as far as a first meeting: an ordinary deal again
  if (it.kind === 'bid_won') return closeLost(G, d, `they signed with ${co} (${it.from}). First signature wins, and it was theirs.`);
  d.heat = clamp(d.heat + 15, 0, 100);
  return `⚔ ${co} (${it.from}) is out of the running at ${d.n}. The account is yours to lose (they have warmed to you). ('deals')`;
}

export function dealsWeekly(G, W) {
  if (!G.p.launched) return;
  const dl = D(G);
  const s = S(G);
  // the sales team works what it carries, every week; the founder hears about wins, losses and what needs them
  for (const d of assign(G)) story(G, `🤝 ${d.n} is back on your desk: the person who carried it is gone. ('deals')`);
  const cs = carriers(G);
  for (const c of cs) {
    for (const d of dl.list.filter((x) => x.own === c.id)) {
      if ((d.touched === G.week && !d.vs) || !dl.list.includes(d)) continue;
      // a big buyer ready to decide wants the founder there: ask once, wait a week
      if (d.star && d.stage === 2 && !blocking(G, d) && !d.asked) {
        d.asked = G.week;
        d.ask = G.week + 1;
        d.due = Math.max(d.due, G.week + 3);
        story(G, `📣 ${first(c.name)}: “${d.n} are ready to decide (${unit(G, d.size)}, ${money(dealMrr(G, d))}/mo). They asked if the founder would join.” → 'work ${d.id}' this week: ~${Math.round(winOdds(G, d, true) * 100)}% yes with you there · ~${Math.round(winOdds(G, d, false) * 100)}% if ${first(c.name)} closes alone next week.`);
        continue;
      }
      const kn = d.blk.known;
      const ls = workDeal(G, d, c, 1, { decide: d.star && d.asked && d.stage === 2 && !blocking(G, d) });
      for (const l of ls) if (/^[✍✗]/.test(l)) story(G, l);
      if (dl.list.includes(d) && !kn && d.blk.known && blocking(G, d) && (d.blk.t === 'feat' || d.blk.t === 'price')) story(G, `📣 ${first(c.name)} needs your call on ${d.n}: ${blkText(G, d, true)}`);
    }
  }
  // cooling, deadlines
  for (const d of dl.list.slice()) {
    if (d.touched !== G.week) d.heat = clamp(d.heat - 5, 0, 100);
    if (d.blk.t === 'rival' && blocking(G, d) && d.heat < 45 && chance(G, 0.15)) story(G, closeLost(G, d, `they signed with ${d.blk.r}.`));
    else if (G.week >= d.due || d.heat <= 4) story(G, closeLost(G, d, lostWhy(G, d)));
    else if (d.due - G.week === 1 && d.stage === 2 && !blocking(G, d) && !ownerOf(G, d)) story(G, `⏰ ${d.n} decides next week and nothing is in the way — one conversation gets their answer ('work ${d.id}', ~${Math.round(winOdds(G, d, true) * 100)}% yes if you are in the room).`);
  }
  // promises come due
  for (const p of dl.prom.slice()) {
    if (G.p.shipped.includes(p.f)) {
      dl.prom = dl.prom.filter((x) => x !== p);
      rep(G, 1);
      brand(G, 2);
      story(G, `✅ Promise kept: “${p.f}” shipped for ${p.n}. They tell two friends.`);
    } else if (G.week > p.by) {
      dl.prom = dl.prom.filter((x) => x !== p);
      const lost = Math.min(G.b.cust, p.units);
      loseCust(G, lost);
      recalcMrr(G);
      rep(G, -2);
      brand(G, -4);
      story(G, `💔 ${p.n} cancels (−${unit(G, lost)}): “You promised ${p.f.toLowerCase()} eight weeks ago.” They are not quiet about it.`);
    }
  }
  // new opportunities
  if (dl.list.length < dealMax(G)) {
    const first = !dl.seen && G.week - G.p.launchWeek >= 1;
    const p = clamp((0.2 + Math.min(0.3, (W.outbound || 0) / (45 * s.scale)) + Math.min(0.25, G.co.brand / 700) + dl.refs * 0.02) * gtm(G, 'dealP') * (0.3 + 0.7 * adoptF(G)), 0.06, 0.85);
    if (first || chance(G, p)) {
      const d = newDeal(G, 'inbound');
      story(G, first ? `📨 A bigger fish: ${d.n} asks for a demo — ${unit(G, d.size)} if it lands. Big deals have names, deadlines and something in the way. ('deals', then 'work ${d.id}')` : `📨 New deal: ${d.n} (${unit(G, d.size)}) wants to talk. ('deals')`);
      dl.seen = true;
    }
  }
}
