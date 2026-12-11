// Who the product is for (customer segments), growth experiments, the inbox, quarterly objectives.
import { FEATURES, SECTOR_FEATURES, SMB_NAMES, ENT_NAMES, BIGCOS, MEDIA, ROLES } from './data.js';
import { ri, rf, pick, chance, gauss, clamp, shuffle, money, weighted, bar } from './util.js';
import {
  S, say, story, later, energy, xp, rep, morale, addCash, addLeads, addCust, loseCust, recalcMrr, fitChange, qual, brand, fmtCust, unitN,
  effFit, fitF, priceF, rivalPressure, hasExec, dept, runwayWeeks,
} from './core.js';
import { EVENTS, fireEvent } from './events.js';
import { sectorGeneric, sectorLoss } from './sectors.js';

// ───────────────────────── segments ─────────────────────────
// [name, share of market, willingness to pay (× list price), best channel]
export const SEGMENTS = {
  saas: [['Freelancers & solo operators', 0.26, 0.45, 'viral'], ['Creative & marketing agencies', 0.14, 1.0, 'content'], ['E-commerce shops', 0.2, 0.8, 'ads'], ['Local service businesses', 0.24, 0.65, 'sales'], ['Mid-market ops teams', 0.16, 2.4, 'sales']],
  enterprise: [['Regional banks & insurers', 0.2, 1.5, 'sales'], ['Hospital systems', 0.18, 1.2, 'sales'], ['Logistics & freight', 0.22, 0.9, 'sales'], ['Retail chains', 0.22, 0.8, 'content'], ['Government agencies', 0.18, 1.1, 'sales']],
  consumer: [['Students', 0.26, 0.5, 'viral'], ['New parents', 0.16, 1.3, 'content'], ['Fitness obsessives', 0.16, 1.4, 'ads'], ['Gen-Z creators', 0.22, 0.8, 'viral'], ['Busy professionals', 0.2, 1.6, 'ads']],
  marketplace: [['Home services', 0.24, 1.2, 'ads'], ['Freelance creatives', 0.2, 0.9, 'viral'], ['Used & vintage goods', 0.22, 0.6, 'content'], ['Local food producers', 0.14, 0.8, 'sales'], ['B2B wholesale', 0.2, 1.8, 'sales']],
  ai: [['Indie developers', 0.22, 0.6, 'viral'], ['Marketing teams', 0.22, 1.2, 'content'], ['Customer-support orgs', 0.18, 1.8, 'sales'], ['Legal & compliance teams', 0.14, 2.6, 'sales'], ['Students & researchers', 0.24, 0.35, 'viral']],
  fintech: [['Gig workers', 0.24, 0.6, 'viral'], ['Small-business owners', 0.24, 1.2, 'sales'], ['Families sending money abroad', 0.16, 0.8, 'content'], ['Young investors', 0.2, 0.9, 'ads'], ['Startup CFOs', 0.16, 2.2, 'sales']],
  hardware: [['Hobbyists & makers', 0.2, 0.8, 'content'], ['Gadget early adopters', 0.22, 1.2, 'viral'], ['Small factories', 0.16, 2.4, 'sales'], ['Outdoor & fitness people', 0.22, 1.0, 'ads'], ['Schools & labs', 0.2, 1.3, 'sales']],
};
export const CHAN = { content: 'content/SEO', ads: 'paid ads', sales: 'direct sales', viral: 'word of mouth' };
const CHANS = Object.keys(CHAN);

export function initMarket(G) {
  const defs = SEGMENTS[G.co.sector];
  const hero = ri(G, 0, defs.length - 1);
  let second = ri(G, 0, defs.length - 2);
  if (second >= hero) second++;
  // must-haves fit the kind of buyer: big-ticket segments want enterprise plumbing, small ones want self-serve polish
  const pool = [...sectorGeneric(G.co.sector).map((t) => ({ ...t, w: 1 })), ...(SECTOR_FEATURES[G.co.sector] || []).map((t) => ({ ...t, w: 2 }))];
  const SMALL = ['Self-serve checkout', 'Templates gallery', 'Mobile app', 'Onboarding flow', 'Referral program', 'Smart notifications', 'Offline mode', 'Visual redesign'];
  const BIG = ['Integrations', 'API & webhooks', 'Automations', 'Analytics dashboard', 'Reporting exports', 'Team collaboration'];
  const taken = new Set();
  const wantsFor = (wtp) => {
    const res = [];
    for (let k = 0; k < 2; k++) {
      const cands = pool.filter((t) => !taken.has(t.n));
      const ws = cands.map((t) => {
        const ent = t.fx === 'ent';
        if (wtp >= 1.5) return t.w * (ent ? 5 : BIG.includes(t.n) ? 2.5 : SMALL.includes(t.n) ? 0.12 : 1);
        if (wtp < 0.95) return t.w * (ent ? 0.05 : SMALL.includes(t.n) ? 4 : 1);
        return t.w * (ent ? 0.5 : 1);
      });
      let r = rf(G, 0, ws.reduce((a, b) => a + b, 0));
      let ix = 0;
      while (ix < cands.length - 1 && (r -= ws[ix]) > 0) ix++;
      taken.add(cands[ix].n);
      res.push(cands[ix].n);
    }
    return res;
  };
  const prev = G.mk || {};
  G.mk = {
    segs: defs.map(([n, size, wtp, chan], i) => ({
      i: i + 1, n,
      size: Math.round(size * rf(G, 0.75, 1.3) * 100) / 100,
      wtp: Math.round(wtp * rf(G, 0.8, 1.25) * 100) / 100,
      chan: chance(G, 0.25) ? pick(G, CHANS) : chan,
      aff: i === hero ? ri(G, 13, 22) : i === second ? ri(G, 4, 11) : clamp(Math.round(gauss(G, -7, 7)), -20, 5),
      wants: wantsFor(wtp),
      talks: 0, read: null, kw: [false, false], kp: false, kc: false, ks: false, sc: (G.perks || []).includes('scars'),
    })),
    served: [], bonus: -8, wtp: 1, vol: 1, cd: 0,
    exp: prev.exp || { run: [], won: [], cool: {}, menu: [], menuAt: -99 },
  };
}
export const primary = (G) => (G.mk.served.length ? G.mk.segs[G.mk.served[0] - 1] : null);
export const servedSegs = (G) => G.mk.served.map((i) => G.mk.segs[i - 1]);
export const wantPts = (i) => (i < 2 ? 9 : 6);
export function segBonus(G, seg) {
  return seg.aff + seg.wants.reduce((a, w, i) => a + (G.p.shipped.includes(w) ? wantPts(i) : 0), 0);
}
export const targetBonus = (G) => targetVals(G).bonus;
function targetVals(G) {
  const sv = servedSegs(G);
  const list = sv.length ? sv : G.mk.segs;
  const tot = list.reduce((a, s) => a + s.size, 0);
  let b = 0, w = 0, v = 0;
  // pricier segments have fewer, bigger customers
  for (const s of list) (b += (segBonus(G, s) * s.size) / tot), (w += (s.wtp * s.size) / tot), (v += (Math.pow(s.wtp, -0.8) * s.size) / tot);
  if (!sv.length) return { bonus: b - 8, wtp: Math.min(w, 1), vol: 1, reach: 1 };
  return { bonus: b, wtp: w, vol: clamp(v, 0.3, 2), reach: clamp(tot * v * 1.25, 0.05, 1) };
}
export function chanMult(G, c) {
  const sv = servedSegs(G);
  if (!sv.length) return 0.85;
  const tot = sv.reduce((a, s) => a + s.size, 0);
  return sv.reduce((a, s) => a + ((s.chan === c ? 1.4 : 0.75) * s.size) / tot, 0);
}
// Customer mix drifts toward whoever you're targeting.
export function marketWeekly(G) {
  const t = targetVals(G);
  // the mix of customers you HAVE only shifts as new ones arrive: fast for a tiny company, slow for a big one
  const turn = G.b.cust > 0 ? ((G.lastW && G.lastW.newC) || 0) / G.b.cust : 1;
  const k = G.b.cust > 0 ? clamp(0.04 + turn * 1.5, 0.04, 0.22) : 1;
  G.mk.bonus += (t.bonus - G.mk.bonus) * Math.max(k, 0.45); // what you ship reaches every customer at once
  G.mk.wtp += (t.wtp - G.mk.wtp) * k;
  G.mk.vol = (G.mk.vol || 1) + (t.vol - (G.mk.vol || 1)) * k;
  G.mk.reach = t.reach;
}
export function findSeg(G, a) {
  if (a == null) return null;
  const k = String(a).toLowerCase().replace('#', '');
  const n = parseInt(k, 10);
  if (!isNaN(n)) return G.mk.segs[n - 1] || null;
  return G.mk.segs.find((s) => s.n.toLowerCase().includes(k)) || null;
}
export const sePct = (fit) => Math.round(clamp(fit * 0.6, 0, 100));
export const readErr = (seg) => Math.max(seg.sc ? 1 : 2, Math.round(((seg.sc ? 0.55 : 1) * 11) / Math.sqrt(Math.max(1, seg.talks) / 3)));
export function segRead(seg) {
  return seg.read == null ? 'no data' : `${sePct(seg.read)}% ±${Math.round(readErr(seg) * 0.6) || 1}`;
}

export function setTarget(G, arg, add) {
  const mk = G.mk;
  if (arg == null) return segmentsView(G).forEach((l) => say(G, l));
  const a = String(arg).toLowerCase();
  if (a === 'all' || a === 'none' || a === 'everyone' || a === '0') {
    mk.served = [];
    marketWeekly(G);
    return say(G, `🎯 Positioning: everyone. (“A product for everyone is a product for no one” — expect weak pull until you pick a segment.)`);
  }
  const seg = findSeg(G, a);
  if (!seg) return say(G, `No such segment. 'segments' lists them.`);
  if (add === 'drop') {
    if (!mk.served.includes(seg.i)) return say(G, `You aren't targeting ${seg.n}.`);
    if (mk.served.length < 2) return say(G, `${seg.n} is your only segment. 'target <#>' switches to another one.`);
    mk.served = mk.served.filter((i) => i !== seg.i);
    G.b.leads *= 0.9;
    marketWeekly(G);
    return say(G, `🎯 You stop selling to ${seg.n}. Focus is back on ${servedSegs(G).map((x) => x.n).join(' + ')}; your customer mix (fit, price they accept, channels) shifts back over the next ~2 months.`);
  }
  if (mk.served.includes(seg.i) && (add || mk.served[0] === seg.i)) return say(G, `You already serve ${seg.n}.${mk.served.length > 1 ? ` ('target drop ${seg.i}' stops serving them.)` : ''}`);
  if (mk.cd > G.week) return say(G, `You repositioned ${6 - (mk.cd - G.week)}w ago. Give it ${mk.cd - G.week} more week${mk.cd - G.week > 1 ? 's' : ''} before changing course again — the team (and the market) need consistency.`);
  if (add && mk.served.length) {
    if (seg.talks < 3) return say(G, `You've barely spoken to ${seg.n} (${seg.talks} interviews). Talk to at least 3 before expanding into them ('talk ${seg.i}').`);
    mk.served.push(seg.i);
    mk.cd = G.week + 6;
    marketWeekly(G);
    const cur = G.mk.segs[mk.served[0] - 1];
    say(G, `🎯 Expanding into ${seg.n}. Your market just got bigger (${Math.round(servedSegs(G).reduce((a, x) => a + x.size, 0) * 100)}% of the sector's buyers) — but fit, the price customers accept and the channels that work now BLEND across all ${mk.served.length} segments.`);
    say(G, `   ${seg.n} vs ${cur.n}: fit ${segBonus(G, seg) >= segBonus(G, cur) ? 'as good or better' : segBonus(G, cur) - segBonus(G, seg) >= 8 ? (seg.kw.includes(false) || seg.wants.some((w) => !G.p.shipped.includes(w)) ? 'much worse — this will pull PMF down until you ship their must-haves' : 'much worse, even with their must-haves shipped — this will pull PMF down') : 'a little worse'}${seg.kp && cur.kp ? ` · pays ${seg.wtp}× vs ${cur.wtp}× list` : ''}${seg.kc && cur.kc && seg.chan !== cur.chan ? ` · reached via ${CHAN[seg.chan]}, not ${CHAN[cur.chan]}` : ''}. Changed your mind? 'target drop ${seg.i}'.`);
    return;
  }
  const had = mk.served.length > 0;
  mk.served = [seg.i];
  if (had || G.b.cust > 0) {
    mk.cd = G.week + 6;
    G.b.leads *= 0.6;
    G.co.brand *= 0.9;
  }
  marketWeekly(G);
  if (!G.b.cust && seg.read != null) G.p.fitRead = seg.read;
  say(G, `🎯 ${G.co.name} is now for ${seg.n}. Website, pitch and roadmap all point at them.${had || G.b.cust > 0 ? ' (Some old leads no longer fit; your customer mix will shift over the next ~2 months.)' : ''}`);
  if (seg.read != null) say(G, `   What you know: PMF read ${segRead(seg)} · ${seg.kc ? 'reach via ' + CHAN[seg.chan] : 'best channel unknown'} · ${seg.kp ? 'pays ~' + seg.wtp + '× list' : 'willingness to pay unknown'}.`);
}

export function segmentsView(G) {
  const mk = G.mk;
  const out = [];
  const p = primary(G);
  out.push(`WHO IS IT FOR? — ${mk.served.length ? 'serving: ' + servedSegs(G).map((s) => s.n).join(' + ') : 'no target yet (selling to “everyone”, −fit)'}`);
  out.push(`  #  segment                          talks  “very disappointed”  must-haves                               pays      reach via       size`);
  for (const s of mk.segs) {
    const wants = s.wants.map((w, i) => (s.kw[i] ? (G.p.shipped.includes(w) ? '✔ ' : '') + w : '?')).join(', ');
    const mark = mk.served[0] === s.i ? '▶' : mk.served.includes(s.i) ? '+' : ' ';
    out.push(` ${mark}${s.i}  ${s.n.padEnd(32)} ${String(s.talks).padStart(4)}   ${segRead(s).padEnd(19)}  ${wants.padEnd(40)} ${(s.kp ? '~' + s.wtp + '× list' : '?').padEnd(9)} ${(s.kc ? CHAN[s.chan] : '?').padEnd(15)} ${s.ks ? (s.size >= 0.24 ? 'large' : s.size >= 0.17 ? 'medium' : 'niche') + ' ' + Math.round(s.size * 100) + '%' : '?'}`);
  }
  out.push(`  40%+ “very disappointed” = product-market fit. Each segment loves (or shrugs at) your product differently, and has 2 must-have features.`);
  if (G.p.launched && mk.served.length) out.push(`  The reads of segments you serve (▶ +) follow your customers week by week; the others are as old as your last interviews with them. The headline PMF is your whole customer base: it sits above a segment's read when the features you shipped matter to several segments at once.`);
  out.push(`  'talk <#>' interviews a segment · 'target <#>' focuses the company on it · 'target add <#>' expands into another · 'target all' = everyone`);
  if (!p && G.p.interviews >= 6) out.push(`  → You have enough interviews to pick a target. Focus beats breadth.`);
  return out;
}

// Why deals were lost this week — derived from the real model terms. May reveal a must-have.
export function lossReasons(G) {
  const rs = [];
  const pf = priceF(G);
  const p = primary(G);
  if (pf < 0.92) rs.push([1 / pf - 1 + 0.3, '“too expensive for what it does”']);
  if (pf > 1.25) rs.push([0.25, '“suspiciously cheap — is it serious?”']);
  const ff = fitF(G);
  let reveal = null;
  if (ff < 1.1) {
    const cand = p ? p.wants.map((w, i) => ({ w, i })).filter((x) => !G.p.shipped.includes(x.w)) : [];
    if (cand.length && (p.kw[cand[0].i] || chance(G, 0.22))) {
      if (!p.kw[cand[0].i]) (p.kw[cand[0].i] = true), (reveal = cand[0].w);
      rs.push([1.3 - ff, `“we need ${cand[0].w.toLowerCase()}”`]);
    } else rs.push([1.2 - ff, p ? pick(G, ['“nice, but not a priority for us”', '“we\'d use it maybe once a month”']) : '“not sure it\'s built for people like us”']);
  }
  if (G.p.quality < 55) rs.push([(60 - G.p.quality) / 45, pick(G, ['“the trial felt buggy”', '“it looked unfinished”'])]);
  const rp = rivalPressure(G);
  if (rp > G.p.quality) {
    const r = G.rivals.filter((x) => x.alive).sort((a, b) => b.str - a.str)[0];
    if (r) rs.push([(rp - G.p.quality) / 35, `“we went with ${r.name}”`]);
  }
  rs.sort((a, b) => b[0] - a[0]);
  return sectorLoss(G, { list: rs.filter((r) => r[0] > 0.12).slice(0, 2).map((r) => r[1]), reveal });
}

// ───────────────────────── growth experiments ─────────────────────────
const fitP = (G) => clamp((effFit(G) - 30) / 45, 0, 1);
const chanB = (G, c) => (servedSegs(G).some((s) => s.chan === c) ? 0.3 : 0);
const mul = (G, k, f, cap) => (G.m[k] = Math.min(cap, (G.m[k] || 1) * f));
export const EXPERIMENTS = {
  referral: { n: 'Referral program', d: 'give a month, get a month', cost: 1500, wks: 3, p: (G) => 0.15 + fitP(G) * 0.55 + chanB(G, 'viral'), win: (G) => ((G.m.viral = Math.min(S(G).viral * 1.3, G.m.viral + S(G).viral * 0.4)), 'Customers are recruiting customers. Word of mouth is permanently stronger.'), lose: 'Almost nobody refers a product they merely like. (Needs stronger PMF, or a segment that talks to each other.)' },
  onboarding: { n: 'Onboarding teardown', d: 'watch 10 signups struggle, fix everything', cost: 800, wks: 2, p: (G) => 0.4 + G.f.skills.product * 0.035 + (G.p.quality < 60 ? 0.15 : 0), win: (G) => (mul(G, 'conv', 1.1, 1.35), (G.m.churn = Math.max(0.6, G.m.churn * 0.95)), 'Time-to-value dropped from 3 days to 20 minutes. Conversion +10%, churn down.'), lose: 'You fixed twelve papercuts. The real problem is not the onboarding.' },
  annual: { n: 'Annual prepay plans', d: '2 months free for paying yearly', cost: 500, wks: 2, p: (G) => 0.3 + fitP(G) * 0.5, win: (G) => { const c = Math.round(G.b.mrr * 1.6); addCash(G, c); G.m.churn = Math.max(0.6, G.m.churn * 0.93); return `A fifth of customers switch to annual: ${money(c)} cash up front, and they can't churn for a year.`; }, lose: 'Customers who aren\'t sure they\'ll need you in 3 months don\'t prepay for 12.' },
  freemium: { n: 'Free tier', d: 'let people in the door for $0', cost: 2000, wks: 4, when: (G) => S(G).selfServe >= 0.5, p: (G) => 0.3 + chanB(G, 'viral') + chanB(G, 'ads') * 0.5 + fitP(G) * 0.2, win: (G) => (mul(G, 'leads', 1.2, 1.5), (G.m.viral += S(G).viral * 0.15), 'The free tier is a lead machine — 20% more top-of-funnel, and free users talk.'), lose: 'Free users cost support time and never upgrade. You quietly sunset the free tier.' },
  pricing: { n: 'Pricing-page test', d: 'A/B three price points', cost: 600, wks: 2, p: () => 0.65, win: (G) => { const p = primary(G); if (p) p.kp = true; G.b.ref = Math.min(3, G.b.ref * 1.08); return `Clear signal${p ? `: ${p.n} will pay about ${p.wtp}× list price` : ''}. Better packaging lifts perceived value 8%.`; }, lose: 'Traffic was too thin for significance. You learn nothing you can trust.' },
  outbound: { n: 'Cold outbound sequences', d: '5-touch email + call cadence', cost: 1200, wks: 3, p: (G) => 0.2 + chanB(G, 'sales') * 1.2 + G.f.skills.sales * 0.03, win: (G) => (mul(G, 'out', 1.4, 1.8), 'Reply rates of 8%. You have a repeatable outbound playbook: outbound leads +40%.'), lose: 'Open rate 11%, reply rate 0.3%, two angry unsubscribes. This segment does not buy from cold email.' },
  seo: { n: 'SEO content engine', d: '30 articles answering real questions', cost: 2500, wks: 5, p: (G) => 0.25 + chanB(G, 'content') * 1.2, win: (G) => (mul(G, 'content', 1.4, 1.8), brand(G, 40), 'You rank on page one for the terms that matter. Content leads +40%, compounding.'), lose: 'Thirty articles, eleven visitors. Your buyers aren\'t searching for this.' },
  creative: { n: 'Paid creative testing', d: '40 ad variants, kill the losers', cost: 4000, wks: 3, p: (G) => 0.25 + chanB(G, 'ads') * 1.2, win: (G) => (mul(G, 'adEff', 1.3, 1.6), 'One weird ad works: cost per lead drops ~25%. Paid is now a real channel.'), lose: 'Every variant lost money. Paid ads don\'t reach these buyers efficiently.' },
  webinar: { n: 'Webinar series', d: 'teach the problem, demo the product', cost: 1000, wks: 2, p: (G) => 0.45 + G.f.skills.sales * 0.02, win: (G) => (addLeads(G, 26 * S(G).scale), mul(G, 'conv', 1.04, 1.35), '140 registrants, 60 show up, the Q&A runs long. A burst of warm leads.'), lose: 'Nine attendees. Four were competitors.' },
  integration: { n: 'Platform integration', d: 'get listed in a bigger product\'s marketplace', cost: 3000, wks: 4, p: (G) => 0.3 + G.p.quality / 250, win: (G) => (mul(G, 'leads', 1.1, 1.5), (G.flags.partnerUntil = Math.max(G.flags.partnerUntil || 0, G.week + 12)), 'You\'re featured in their marketplace. A steady stream of installs follows.'), lose: 'Approved and buried on page 9 of their directory.' },
  cab: { n: 'Customer advisory board', d: 'your 6 best customers, monthly', cost: 500, wks: 2, when: (G) => G.b.cust >= 8 * S(G).scale, p: () => 0.75, win: (G) => { G.p.insight += 4; G.m.churn = Math.max(0.6, G.m.churn * 0.95); const p = primary(G); if (p) p.kw = [true, true]; return `They tell you exactly what they need next${p ? ' (both must-haves for ' + p.n + ' are now known)' : ''}. They also feel heard: churn down.`; }, lose: 'Scheduling six busy people proved impossible. Two calls happened.' },
  casestudy: { n: 'Case studies + ROI calculator', d: 'proof for skeptical buyers', cost: 1500, wks: 3, when: (G) => G.b.cust >= 5 * S(G).scale, p: (G) => 0.45 + chanB(G, 'sales') * 0.5, win: (G) => (mul(G, 'conv', 1.08, 1.35), 'Prospects forward the case study to their boss. Win rate +8%.'), lose: 'Your happiest customer\'s legal team won\'t approve the quote.' },
  community: { n: 'User community', d: 'a forum/Discord where users help each other', cost: 800, wks: 4, p: (G) => 0.2 + fitP(G) * 0.4 + chanB(G, 'viral'), win: (G) => ((G.m.viral += S(G).viral * 0.25), (G.m.churn = Math.max(0.6, G.m.churn * 0.96)), 'The community has a life of its own. Users answer each other at 2 AM.'), lose: 'A ghost town with three channels and one spammer.' },
  usage: { n: 'Usage-based pricing', d: 'charge for value, not seats', cost: 1500, wks: 3, when: (G) => G.b.cust >= 10 * S(G).scale, p: (G) => 0.35 + fitP(G) * 0.35, win: (G) => ((G.b.ref = Math.min(3, G.b.ref * 1.15)), 'Heavy users happily pay 3× more. Perceived value +15% — room to raise price.'), lose: (G) => (loseCust(G, Math.ceil(G.b.cust * 0.04)), recalcMrr(G), 'Bills became unpredictable and a few customers left over it. You roll it back.') },
  lifecycle: { n: 'Lifecycle emails', d: 'win-back and activation drips', cost: 700, wks: 2, p: () => 0.6, win: (G) => ((G.m.churn = Math.max(0.6, G.m.churn * 0.94)), 'Dormant accounts wake up. Churn down ~6%.'), lose: 'The emails go straight to Promotions.' },
  affiliate: { n: 'Affiliate program', d: '20% rev-share for influencers & consultants', cost: 1000, wks: 3, p: (G) => 0.3 + chanB(G, 'content') * 0.6 + chanB(G, 'viral') * 0.4, win: (G) => (mul(G, 'leads', 1.12, 1.5), (G.m.margin -= 0.02), 'A dozen consultants now sell for you. Leads +12% (at a small margin cost).'), lose: 'Forty sign-ups, zero referred customers.' },
  freetool: { n: 'Free side-tool', d: 'a tiny free calculator/grader that goes viral in your niche', cost: 1200, wks: 3, p: (G) => 0.3 + G.f.skills.tech * 0.035, win: (G) => (brand(G, 70), mul(G, 'content', 1.12, 1.8), `The free tool gets shared in every ${S(G).name} group chat. Brand way up.`), lose: 'It works great. Nobody finds it.' },
  events: { n: 'Conference circuit', d: 'booth, badge scanner, sore feet', cost: 7000, wks: 3, p: (G) => 0.3 + chanB(G, 'sales') * 0.9, win: (G) => (addLeads(G, 45 * S(G).scale), brand(G, 25), mul(G, 'out', 1.1, 1.8), 'The booth is mobbed. A stack of qualified leads and three partnership conversations.'), lose: 'You collected 200 badge scans from people who wanted the free socks.' },
};
const expCost = (G, e) => Math.round((e.cost * [1, 1, 2, 4, 8, 15, 25, 25][G.co.stage]) / 100) * 100;
export const expSlots = (G) => 1 + (dept(G, 'marketing').length >= 2 || hasExec(G, 'cmo') ? 1 : 0) + (G.co.stage >= 4 ? 1 : 0);
function expRefresh(G, force) {
  const x = G.mk.exp;
  // a fresh batch every 8 weeks — or as soon as every idea on this one has been run to its end
  if (!force && G.week - x.menuAt < 8 && !(x.menu && x.menu.length && x.menu.every((m) => m.done))) return;
  const pool = Object.keys(EXPERIMENTS).filter((k) => !x.won.includes(k) && !x.run.some((r) => r.k === k) && (x.cool[k] || 0) <= G.week && (!EXPERIMENTS[k].when || EXPERIMENTS[k].when(G)));
  x.menu = shuffle(G, pool).slice(0, 3).map((k) => ({ k, gut: clamp(EXPERIMENTS[k].p(G) + gauss(G, 0, 0.12), 0, 1) }));
  x.menuAt = G.week;
}
const gutWord = (g) => (g >= 0.62 ? 'promising' : g >= 0.4 ? 'coin flip' : 'long shot');
export function expView(G) {
  if (!G.p.launched) return [`Growth experiments unlock after launch.`];
  expRefresh(G);
  const x = G.mk.exp;
  const out = [`GROWTH EXPERIMENTS — ${x.run.length}/${expSlots(G)} running · playbook: ${x.won.length}/${Object.keys(EXPERIMENTS).length} wins${x.won.length ? ' (' + x.won.map((k) => EXPERIMENTS[k].n).join(', ') + ')' : ''}`];
  for (const r of x.run) out.push(`  ⏳ ${EXPERIMENTS[r.k].n} — results in ${r.at - G.week}w`);
  x.menu.forEach((m, i) => {
    const e = EXPERIMENTS[m.k];
    if (m.used) {
      const r = x.run.find((q) => q.k === m.k);
      return void out.push(`  ${i + 1}) ${e.n.padEnd(30)} ${r ? `(running — results in ${Math.max(1, r.at - G.week)}w)` : m.done === 'won' ? '(won ✓ — in your playbook for good)' : `(failed ✗ — it can be tried again${x.cool[m.k] > G.week ? ` from week ${x.cool[m.k]}` : ''})`}`);
    }
    out.push(`  ${i + 1}) ${e.n.padEnd(30)} ${e.d} · ${money(expCost(G, e))} + 1 focus · ${e.wks}w · your gut: ${gutWord(m.gut)}`);
  });
  if (!x.menu.some((m) => !m.used)) out.push(`  (no untried ideas right now — the next batch arrives in ~${Math.max(1, 8 - (G.week - x.menuAt))}w)`);
  out.push(`  'exp <#>' runs one. Wins are permanent. Odds depend on your segment's channel, PMF and your skills — a loss still teaches you where NOT to spend. New ideas every ~8 weeks.`);
  return out;
}
export function expStart(G, arg) {
  expRefresh(G);
  const x = G.mk.exp;
  const m = x.menu[parseInt(arg, 10) - 1] || x.menu.find((q) => q.k === String(arg).toLowerCase());
  if (!m) return say(G, `Which experiment? 'exp' lists this quarter's ideas.`), false;
  if (m.used) return say(G, x.run.some((q) => q.k === m.k) ? `${EXPERIMENTS[m.k].n} is already under way. ('exp' lists the others.)` : m.done === 'won' ? `${EXPERIMENTS[m.k].n} already worked: it is in your playbook for good. ('exp' lists the others.)` : `${EXPERIMENTS[m.k].n} failed last time; the team needs a new angle before trying it again${x.cool[m.k] > G.week ? ` (week ${x.cool[m.k]})` : ''}. ('exp' lists the others.)`), false;
  if (x.run.length >= expSlots(G)) return say(G, `You're already running ${x.run.length} experiment${x.run.length > 1 ? 's' : ''} (max ${expSlots(G)}; a 2-person marketing team or a CMO adds a slot).`), false;
  const e = EXPERIMENTS[m.k];
  const c = expCost(G, e);
  if (G.co.cash + (G.co.stage === 0 ? G.f.savings : 0) < c) return say(G, `${e.n} costs ${money(c)}. You can't afford it.`), false;
  if (G.co.cash >= c) addCash(G, -c);
  else G.f.savings -= c;
  x.run.push({ k: m.k, at: G.week + e.wks, p: e.p(G) });
  m.used = true; // keep the numbering stable for the rest of the list
  say(G, `🧪 Experiment started: ${e.n} (${e.d}). ${money(c)} committed. Results in ${e.wks} weeks.`);
  return true;
}
// an executive starts an experiment on their own judgement: no focus, the company still pays.
// Their read of each idea is the truth plus noise that shrinks with skill.
export function expAuto(G, skill) {
  if (!G.p.launched) return null;
  expRefresh(G);
  const x = G.mk.exp;
  if (x.run.length >= expSlots(G)) return null;
  const open = x.menu.filter((m) => !m.used);
  if (!open.length) return null;
  const best = open.map((m) => ({ m, r: EXPERIMENTS[m.k].p(G) + gauss(G, 0, clamp(0.3 - skill * 0.025, 0.04, 0.3)) })).sort((q, w) => w.r - q.r)[0];
  const e = EXPERIMENTS[best.m.k];
  const c = expCost(G, e);
  if (best.r < 0.38 || c > G.co.cash * 0.04) return null;
  addCash(G, -c);
  x.run.push({ k: best.m.k, at: G.week + e.wks, p: e.p(G) });
  best.m.used = true;
  return { n: e.n, cost: c, wks: e.wks };
}
export function expWeekly(G) {
  const x = G.mk.exp;
  for (const r of x.run.filter((q) => q.at <= G.week)) {
    const e = EXPERIMENTS[r.k];
    const p = clamp((r.p + e.p(G)) / 2, 0.05, 0.93);
    const won = chance(G, p);
    const mi = (x.menu || []).find((m) => m.k === r.k);
    if (mi) mi.done = won ? 'won' : 'lost';
    if (won) {
      x.won.push(r.k);
      story(G, `🧪 EXPERIMENT WON — ${e.n}: ${e.win(G)}`);
      G.st.expWins = (G.st.expWins || 0) + 1;
      xp(G, 'product', 2);
    } else {
      x.cool[r.k] = G.week + 16;
      story(G, `🧪 Experiment failed — ${e.n}: ${typeof e.lose === 'function' ? e.lose(G) : e.lose}`);
      // a failure still teaches you something about the channel
      const p2 = primary(G);
      if (p2 && !p2.kc && ['outbound', 'seo', 'creative', 'referral', 'events', 'community'].includes(r.k)) (p2.kc = true), story(G, `   (Lesson: ${p2.n} are best reached via ${CHAN[p2.chan]}.)`);
    }
  }
  x.run = x.run.filter((q) => q.at > G.week);
}

// ───────────────────────── inbox: optional, expiring opportunities ─────────────────────────
const scaleN = (G, n) => Math.max(1, Math.round(n * S(G).scale));
export const OPPS = {
  podcast: { w: 3, t: () => `Podcast invite: “Founders Unfiltered” wants you on`, c: { f: 1 }, r: (G) => (brand(G, 22), addLeads(G, 5 * S(G).scale), rep(G, 1), `You ramble for 50 minutes and it's the best marketing you've done. Brand up${G.p.launched ? ', a few inbound leads' : ''}.`) },
  column: { w: 2, t: () => `${MEDIA.letter} offers you a guest column`, c: { f: 1 }, r: (G) => { brand(G, 14); const c = G.inv.filter((i) => !i.warm); if (c.length && chance(G, 0.5)) { const i = pick(G, c); i.warm = true; return `The piece lands. ${i.name} replies to it: “Sharp. Keep me posted.” (warm intro)`; } return `Published. Your mother shares it. Brand up.`; } },
  designpartner: { w: 3, when: (G) => G.week < 60, s: (G) => ({ co: pick(G, G.co.sector === 'enterprise' ? ENT_NAMES : SMB_NAMES), seg: ri(G, 1, 5) }), t: (G, d) => `${d.co} wants to be a design partner (weekly feedback calls)`, c: { f: 1 }, r: (G, d) => { const s = G.mk.segs[d.seg - 1]; G.p.insight += 3; s.talks += 2; const i = s.kw.indexOf(false); if (i >= 0) s.kw[i] = true; if (G.p.launched) addCust(G, scaleN(G, 1)), recalcMrr(G); else G.b.lois++; return `Four calls later you understand ${s.n} far better${i >= 0 ? ` — they need “${s.wants[i]}”` : ''}. ${G.p.launched ? 'They sign up.' : 'They sign an LOI.'}`; } },
  bulk: { w: 3, when: (G) => G.p.launched && G.b.cust >= 3 * S(G).scale, s: (G) => ({ co: pick(G, SMB_NAMES), n: scaleN(G, ri(G, 2, 4)) }), t: (G, d) => `${d.co} will prepay a year for ${d.n} ${unitN(G, d.n)} — at 35% off`, c: {}, r: (G, d) => { const c = Math.round(d.n * G.b.price * 12 * 0.65); addCust(G, d.n); recalcMrr(G); addCash(G, c - d.n * G.b.price); return `Signed. ${money(c)} lands in the bank today.`; } },
  booth: { w: 2, when: (G) => G.p.launched, t: () => `A sponsor dropped out — a conference booth is yours for $4k`, c: { f: 1, $: 4000 }, r: (G) => { const l = 22 * S(G).scale * chanMult(G, 'sales'); addLeads(G, l); brand(G, 12); return `Two days on your feet. +${fmtCust(G, l)} leads${chanMult(G, 'sales') > 1.2 ? ' — these buyers love meeting vendors in person' : chanMult(G, 'sales') < 0.9 ? ' (most weren\'t your buyers)' : ''}.`; } },
  referralcand: { w: 3, s: (G) => ({ role: pick(G, ['eng', 'eng', 'sales', 'marketing', 'design']), from: pick(G, BIGCOS) }), t: (G, d) => `A strong ${ROLES[d.role].name.toLowerCase()} just left ${d.from} and asked about you`, c: {}, r: (G, d) => ({ cand: d.role }) },
  coffee: { w: 3, when: (G) => G.inv.some((i) => !i.warm), s: (G) => ({ id: pick(G, G.inv.filter((i) => !i.warm)).id }), t: (G, d) => `${(G.inv.find((i) => i.id === d.id) || {}).name || 'An investor'} is in town Thursday — coffee?`, c: { f: 1 }, r: (G, d) => { const i = G.inv.find((x) => x.id === d.id); if (i) i.warm = true; xp(G, 'raise', 1); return `Forty minutes, no pitch, just conversation. “Send me the deck when you're raising.” (warm intro)`; } },
  unhappy: { w: 3, when: (G) => G.p.launched && G.rivals.some((r) => r.alive), s: (G) => ({ r: pick(G, G.rivals.filter((r) => r.alive)).name }), t: (G, d) => `An unhappy ${d.r} customer emails: “Can you do what they can't?”`, c: { f: 1 }, r: (G, d) => { G.p.insight += 1; if (chance(G, 0.4 + G.p.quality / 200)) { const n = addCust(G, scaleN(G, ri(G, 1, 2))); recalcMrr(G); return `You get on a call the same day. They switch — and bring ${n > 1 ? 'friends' : 'a story about why'} (+${n}).`; } return `You demo. “Hm. You're missing the same thing.” At least you learned what ${d.r} gets wrong.`; } },
  journalist: { w: 2, t: () => `A ${MEDIA.pub} journalist wants a quote on where the industry is going`, c: { f: 1 }, r: (G) => (chance(G, 0.82) ? (brand(G, 25), rep(G, 2), `You're quoted, accurately, above a rival's founder. Screenshot saved.`) : (brand(G, -8), `You're misquoted into saying something dumb. Three people email you about it.`)) },
  mentor: { w: 2, t: () => `A founder who exited twice offers you an hour`, c: { f: 1 }, r: (G) => { const k = pick(G, ['product', 'sales', 'lead', 'raise']); xp(G, k, 4); energy(G, 6); return `One hour, eleven pages of notes. You feel less alone.`; } },
  gig: { w: 2, when: (G) => G.co.stage <= 1 && G.f.savings < 60000, s: (G) => ({ amt: ri(G, 5, 9) * 1000 }), t: (G, d) => `A former colleague needs a week of consulting: ${money(d.amt)}`, c: { f: 2 }, r: (G, d) => ((G.f.savings += d.amt), energy(G, -6), `Easy money, boring work. ${money(d.amt)} into your personal account.`) },
  feedback: { w: 3, when: (G) => G.p.launched && G.p.backlog.some((f) => f.known < 2), t: () => `A power user sent a 3-page feedback doc`, c: { f: 1 }, r: (G) => { const fs = G.p.backlog.filter((f) => f.known < 2).slice(0, 3); for (const f of fs) (f.known = 2), (f.est = f.need); fitChange(G, 0.4); G.p.insight += 1; return `Gold. Now you know the real demand for: ${fs.map((f) => `“${f.n}” ${'★'.repeat(Math.round(f.need / 2))}${'☆'.repeat(5 - Math.round(f.need / 2))}${f.need < 4 ? ' (skip it)' : f.need >= 7 ? ' (build it)' : ''}`).join(', ')}.`; } },
  award: { w: 2, when: (G) => G.p.launched, t: () => `Applications close Friday for the “${S({ co: { sector: 'saas' } }) ? 'Startups to Watch' : ''}” list`, c: { f: 1 }, r: (G) => (chance(G, 0.3 + G.f.rep / 200 + Math.min(0.3, G.b.mrr / 200000)) ? (brand(G, 45), rep(G, 3), morale(G, 5), `You made the list. The badge goes on the website within the hour.`) : `“The standard of entries was exceptionally high this year.”`) },
  security: { w: 2, when: (G) => G.p.launched && S(G).scale <= 3, s: (G) => ({ co: pick(G, ENT_NAMES) }), t: (G, d) => `${d.co} sent a 212-question security questionnaire`, c: { f: 1 }, r: (G, d) => { const soc = G.p.shipped.some((n) => /SOC 2|SSO|security pack/i.test(n)); if (chance(G, (soc ? 0.6 : 0.35) + G.p.quality / 180)) { const n = scaleN(G, 3); addCust(G, n); recalcMrr(G); G.st.bigLogo = (G.st.bigLogo || 0) + 1; return `You answer all 212. ${d.co} signs a pilot (+${n} ${unitN(G, n)}) — a logo you can put on the homepage.`; } return soc ? `You answer all 212 and attach the SOC 2 report. Procurement goes quiet anyway: “reprioritised for next fiscal year.”` : `You answer all 212. Question 147 (“SOC 2 report?”) sinks you.`; } },
  discount: { w: 2, when: (G) => G.p.launched && G.b.cust >= 4 * S(G).scale, s: (G) => ({ co: pick(G, SMB_NAMES) }), t: (G, d) => `${d.co}: “Match our budget (−30%) or we have to cancel.”`, c: {}, r: () => `You match it. They stay, and promise not to tell anyone. (They will tell everyone.)`, x: (G, d) => (loseCust(G, scaleN(G, 1)), recalcMrr(G), `${d.co} cancelled after you ignored their discount request.`) },
  offsite: { w: 2, when: (G) => G.team.length >= 4, s: (G) => ({ c: G.team.length * 900 }), t: (G, d) => `The team is asking about an offsite (${money(d.c)})`, c: { $: (G, d) => d.c }, r: (G) => (morale(G, 11), `Two days in a rented house. Someone cries (good crying). Morale up.`), x: (G) => (morale(G, -3), `The offsite quietly doesn't happen. People notice.`) },
  grant: { w: 2, when: (G) => G.co.stage <= 2, s: (G) => ({ amt: ri(G, 20, 50) * 1000 }), t: (G, d) => `Innovation grant: up to ${money(d.amt)}, non-dilutive, 15 pages of forms`, c: { f: 1 }, r: (G, d) => (chance(G, 0.4) ? (later(G, 5, 'cash', { amt: d.amt, why: '🏛 Grant approved' }), `Submitted. (Decision in ~5 weeks.)`) : (later(G, 5, 'note', { text: '🏛 The grant committee “regrets to inform you.”' }), `Submitted. (Decision in ~5 weeks.)`)) },
  meetup: { w: 2, t: () => `Keynote slot at a local industry meetup`, c: { f: 1 }, r: (G) => { const l = 6 * S(G).scale; if (G.p.launched) addLeads(G, l); brand(G, 10); xp(G, 'sales', 2); return `Sixty people, decent pizza. ${G.p.launched ? `+${fmtCust(G, l)} leads. ` : ''}You're getting better at telling the story.`; } },
  angelgroup: { w: 2, when: (G) => G.co.stage <= 1 && G.inv.filter((i) => i.type === 'angel' && !i.warm).length >= 2, t: () => `A customer offers to intro you to their angel syndicate`, c: { f: 1 }, r: (G) => { const a = G.inv.filter((i) => i.type === 'angel' && !i.warm).slice(0, 2); a.forEach((i) => (i.warm = true)); return `Dinner with six angels. ${a.map((i) => i.name).join(' and ')} want to hear more. (2 warm intros)`; } },
  reference: { w: 2, when: (G) => G.p.launched && G.b.cust >= 6 * S(G).scale && effFit(G) > 45, t: () => `Your happiest customer offers to take reference calls`, c: { f: 1 }, r: (G) => (mul(G, 'conv', 1.04, 1.35), `You set it up properly. Late-stage deals now close faster (conversion +4%).`) },
  hack: { w: 1, when: (G) => ['ai', 'saas', 'fintech', 'hardware'].includes(G.co.sector), t: () => `A university hackathon wants a $2k sponsor`, c: { $: 2000 }, r: (G) => (brand(G, 12), { cand: 'eng', text: `Your logo is on 300 t-shirts. One of the winners asks if you're hiring.` }) },
};
function oppCost(G, o, d) {
  const c = o.c || {};
  return { f: c.f || 0, $: typeof c.$ === 'function' ? c.$(G, d) : c.$ || 0 };
}
function costStr(c) {
  const p = [];
  if (c.f) p.push(`${c.f} focus`);
  if (c.$) p.push(money(c.$));
  return p.length ? p.join(' + ') : 'free';
}
export function inboxAdd(G, k, d, ttl = 3) {
  G.inbox = G.inbox || [];
  const it = { id: (G.nib = (G.nib || 0) + 1), k, d: d || {}, exp: G.week + ttl };
  G.inbox.push(it);
  return it;
}
export function oppTitle(G, it) {
  const o = OPPS[it.k];
  return o ? o.t(G, it.d) : it.d.title || '?';
}
export function inboxWeekly(G) {
  G.inbox = G.inbox || [];
  for (const it of G.inbox.filter((x) => x.exp <= G.week)) {
    const o = OPPS[it.k];
    if (o && o.x) story(G, `📥 ${o.x(G, it.d)}`);
    else story(G, `📭 Expired unanswered: ${oppTitle(G, it)}.`);
    if (it.k === 'pback') G.outbox.push({ kind: 'mail', to: it.d.from, obj: { kind: 'back_no', why: 'let your offer lapse' } });
  }
  G.inbox = G.inbox.filter((x) => x.exp > G.week);
  if (G.week < 2 || G.inbox.length >= 3 || !chance(G, 0.5)) return;
  const seen = (G.flags.oppSeen = G.flags.oppSeen || {});
  const pool = Object.entries(OPPS).filter(([k, o]) => (seen[k] || 0) <= G.week && !G.inbox.some((x) => x.k === k) && (!o.when || o.when(G)));
  const pickd = weighted(G, pool, ([, o]) => o.w);
  if (!pickd) return;
  const [k, o] = pickd;
  seen[k] = G.week + 22;
  const it = inboxAdd(G, k, o.s ? o.s(G) : {}, 3);
  G.wk.newOpp = it.id;
}
// what saying yes usually buys, so an inbox item is a choice and not a lottery ticket
const OPP_HINT = { podcast: 'brand and a few leads', column: 'brand; maybe a warm investor', designpartner: 'an early customer who tells you what to build', bulk: 'a year of cash up front', booth: 'a burst of leads', referralcand: 'a strong candidate to interview', coffee: 'a warm investor', unhappy: "a rival's customer, if you can deliver", journalist: 'brand (small risk of a misquote)', mentor: 'a skill point or two, and energy', gig: 'cash for a week of your time', feedback: 'demand revealed on roadmap items', award: 'brand, if you make the list', security: 'a shot at a big-company deal', discount: 'keep a customer, at a lower price', offsite: 'team morale', grant: 'non-dilutive cash, maybe', meetup: 'leads, brand, sales practice', angelgroup: 'warm angel investors', reference: 'better odds on open deals', hack: 'brand; maybe a hire' };
export function inboxView(G) {
  const ib = G.inbox || [];
  if (!ib.length) return [`📥 Inbox zero. (Opportunities show up here most weeks — they expire if ignored.)`];
  const out = [`📥 INBOX — optional opportunities ('do <#>' to take one · they expire)`];
  for (const it of ib) out.push(`  [${it.id}] ${oppTitle(G, it)} — ${costStr(it.cost || oppCost(G, OPPS[it.k] || {}, it.d))} · ${it.exp - G.week}w left${OPP_HINT[it.k] ? ` · usually: ${OPP_HINT[it.k]}` : ''}`);
  return out;
}
export function inboxLine(G) {
  const ib = G.inbox || [];
  if (!ib.length) return null;
  return `📥 ${ib.map((it) => `[${it.id}] ${oppTitle(G, it)} (${costStr(it.cost || oppCost(G, OPPS[it.k] || {}, it.d))}, ${it.exp - G.week}w)`).join(' · ')} → 'do <#>'`;
}
// returns { ok, cand?, special? }
export function inboxDo(G, arg) {
  const ib = G.inbox || [];
  const it = ib.find((x) => x.id === parseInt(arg, 10)) || (ib.length === 1 && arg == null ? ib[0] : null);
  if (!it) return say(G, ib.length ? `Which one? ${ib.map((x) => '[' + x.id + ']').join(' ')} ('inbox')` : `Your inbox is empty.`), { ok: false };
  const o = OPPS[it.k];
  if (!o) return { ok: true, special: it }; // host-defined (e.g. partnership requests)
  const c = oppCost(G, o, it.d);
  if (c.f > G.focus.left) return say(G, `That takes ${c.f} focus; you have ${G.focus.left} left this week.`), { ok: false };
  if (c.$ > G.co.cash + (G.co.stage === 0 ? G.f.savings : 0)) return say(G, `That costs ${money(c.$)} you don't have.`), { ok: false };
  G.focus.left -= c.f;
  if (c.f) (G.wk.acted += c.f), energy(G, -4 * c.f);
  if (c.$) G.co.cash >= c.$ ? addCash(G, -c.$) : (G.f.savings -= c.$);
  G.inbox = ib.filter((x) => x !== it);
  const res = o.r(G, it.d);
  G.st.opps = (G.st.opps || 0) + 1;
  if (res && typeof res === 'object') {
    if (res.text) say(G, `📥 ${res.text}`);
    return { ok: true, cand: res.cand };
  }
  say(G, `📥 ${res}`);
  return { ok: true };
}

// ───────────────────────── quarterly objectives ─────────────────────────
const OKR = {
  talks: { l: (o) => `Run ${o.t} customer interviews`, v: (G, o) => G.p.interviews - o.base },
  launch: { l: () => `Launch the product`, v: (G) => (G.p.launched ? 1 : 0) },
  lois: { l: (o) => `Sign ${o.t} letters of intent`, v: (G, o) => G.b.lois + (G.p.launched ? o.t : 0) },
  mrr: { l: (o) => `Reach ${money(o.t)} MRR`, v: (G) => G.b.mrr, rel: true },
  pmf: { l: (o) => `Get a PMF read of ${o.t}%+ “very disappointed”`, v: (G) => (G.p.fitRead == null ? 0 : sePct(G.p.fitRead)), rel: true },
  ship: { l: (o) => `Ship ${o.t} features`, v: (G, o) => G.p.shipped.length - o.base },
  hire: { l: (o) => `Grow the team to ${o.t}`, v: (G) => G.team.length, rel: true },
  raise: { l: () => `Close outside funding`, v: (G, o) => (G.st.raised > o.base ? 1 : 0) },
  runway: { l: (o) => `Finish the quarter with ${o.t}+ months of runway`, v: (G) => { const r = runwayWeeks(G); return r === Infinity ? 99 : r / 4.33; }, end: true },
  exp: { l: (o) => `Win ${o.t} growth experiment${o.t > 1 ? 's' : ''}`, v: (G, o) => (G.st.expWins || 0) - o.base },
  target: { l: () => `Pick a target segment with 8+ interviews behind it`, v: (G) => { const p = primary(G); return p && p.talks >= 8 ? 1 : p ? 0.5 : 0; } },
  quality: { l: (o) => `Raise product quality to ${o.t}`, v: (G) => Math.round(G.p.quality), rel: true },
  deals: { l: (o) => `Close ${o.t} named deal${o.t > 1 ? 's' : ''}`, v: (G, o) => (G.st.deals || 0) - o.base },
};
function okrOptions(G) {
  const o = [];
  const add = (k, t, lp, base) => o.push({ k, t, lp, base: base ?? 0 });
  const round = (x) => (x >= 1e6 ? Math.round(x / 1e5) * 1e5 : x >= 1e4 ? Math.round(x / 1e3) * 1e3 : Math.round(x / 100) * 100);
  if (!G.p.launched) {
    add('talks', 10, 2, G.p.interviews);
    add('launch', 1, 3);
    if (G.b.lois < 3) add('lois', 3, 2);
    if (!primary(G)) add('target', 1, 2);
  } else {
    const m = G.b.mrr;
    // last quarter's pace sets this quarter's bar
    const sn = G.flags.okrSnap;
    const pace = (k, now) => (sn && G.week > sn.w ? ((now - (sn[k] || 0)) / (G.week - sn.w)) * 13 : 0);
    const dealsT = Math.max(2 + (dept(G, 'sales').length >= 2 ? 1 : 0), Math.ceil(pace('deals', G.st.deals || 0) * 1.25));
    // never more than is on the roadmap, and never a number nobody would put on a wall
    const shipT = clamp(Math.ceil(pace('ship', G.p.shipped.length) * 1.2), 2 + (dept(G, 'eng').length >= 3 ? 1 : 0), Math.max(3, Math.min(8, G.p.backlog.length)));
    G.flags.okrSnap = { w: G.week, deals: G.st.deals || 0, ship: G.p.shipped.length };
    add('mrr', round(Math.max(m * [1.6, 1.6, 1.6, 1.45, 1.32, 1.25, 1.2, 1.2][G.co.stage], m + 800 * Math.max(1, S(G).arpa / 150))), 3, m);
    if (!primary(G) || primary(G).talks < 8) add('target', 1, 2);
    else if (G.p.fitRead != null && sePct(G.p.fitRead) < 42) add('pmf', Math.min(45, sePct(G.p.fitRead) + 8), 3, sePct(G.p.fitRead));
    add('ship', shipT, 2, G.p.shipped.length);
    add('deals', dealsT, 3, G.st.deals || 0);
    add('exp', 1 + (G.co.stage >= 2 ? 1 : 0), 2, G.st.expWins || 0);
    if (G.co.cash > 150000 || G.team.length >= 2) add('hire', G.team.length + (G.co.stage >= 3 ? 5 : 2), 2, G.team.length);
    if (G.p.quality < 70) add('quality', Math.min(90, Math.round(G.p.quality + 12)), 2, G.p.quality);
  }
  if (G.co.stage <= 3 && runwayWeeks(G) < 60) add('raise', 1, 3, G.st.raised);
  if (G.st.raised > 0 && runwayWeeks(G) !== Infinity) add('runway', 12, 2);
  return shuffle(G, o).slice(0, 3);
}
export const okrLabel = (o) => OKR[o.k].l(o);
export function okrProgress(G) {
  const o = G.okr;
  if (!o) return 0;
  const d = OKR[o.k];
  const v = d.v(G, o);
  if (d.rel) return clamp((v - o.base) / Math.max(1e-9, o.t - o.base), 0, 1);
  return clamp(v / o.t, 0, 1);
}
export function okrWeekly(G) {
  const o = G.okr;
  if (!o) {
    if (G.week >= 1 && !G.flags.okrAsked) (G.flags.okrAsked = true), fireEvent(G, 'okr');
    else if (G.flags.okrAsked && (G.flags.okrNext || 0) <= G.week && !G.evq.some((q) => q.id === 'okr')) fireEvent(G, 'okr');
    return;
  }
  const d = OKR[o.k];
  const done = okrProgress(G) >= 1;
  if (done && !d.end) {
    G.okrLp = (G.okrLp || 0) + o.lp;
    G.st.okrs = (G.st.okrs || 0) + 1;
    story(G, `🎯 OBJECTIVE HIT — ${okrLabel(o)}. (+${o.lp} LP banked) ${G.team.length ? 'The team rings the gong.' : 'You allow yourself one (1) fist pump.'}`);
    morale(G, 5);
    energy(G, 8);
    if (G.co.stage >= 3) G.board.conf = clamp(G.board.conf + 4, 0, 100);
    G.okr = null;
    // done early: the next planning session comes sooner
    G.flags.okrNext = Math.max(G.week + 2, o.due - 13 + 6);
  } else if (G.week >= o.due) {
    if (done) {
      G.okrLp = (G.okrLp || 0) + o.lp;
      G.st.okrs = (G.st.okrs || 0) + 1;
      story(G, `🎯 OBJECTIVE HIT — ${okrLabel(o)}. (+${o.lp} LP banked)`);
      morale(G, 5);
    } else {
      story(G, `🎯 Objective missed — ${okrLabel(o)} (${Math.round(okrProgress(G) * 100)}%). ${G.co.stage >= 3 ? 'The board notices.' : 'Nobody is keeping score but you.'}`);
      if (G.co.stage >= 3) G.board.conf = clamp(G.board.conf - 3, 0, 100);
      morale(G, -2);
    }
    G.okr = null;
    G.flags.okrNext = G.week;
  }
  if (!G.okr && (G.flags.okrNext || 0) <= G.week && !G.evq.some((q) => q.id === 'okr')) fireEvent(G, 'okr');
}
EVENTS.okr = {
  id: 'okr', w: 0, cd: 1,
  setup: (G) => ({ opts: okrOptions(G), q: Math.floor(G.week / 13) + 1 }),
  title: () => `Quarterly Planning`,
  text: (G, d) => `It's planning time. You can chase everything and hit nothing — or pick ONE objective for the next 13 weeks and organize the company around it.`,
  choices: [0, 1, 2].map((i) => ({
    l: (G, d) => (d.opts[i] ? `${okrLabel(d.opts[i])}  (+${d.opts[i].lp} LP)` : '—'),
    if: (G, d) => !!d.opts[i],
    r: (G, d) => {
      G.okr = { ...d.opts[i], due: G.week + 13 };
      return `Written on the whiteboard in permanent marker: “${okrLabel(G.okr)}.” Due in 13 weeks.`;
    },
  })),
};
export function okrLine(G) {
  const o = G.okr;
  if (!o) return null;
  return `🎯 ${okrLabel(o)} ${bar(okrProgress(G), 6)} ${Math.round(okrProgress(G) * 100)}% · ${Math.max(0, o.due - G.week)}w left`;
}
