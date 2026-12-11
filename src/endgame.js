// Run endings and scoring.
import { MILESTONES, SIDE_MILESTONES } from './data.js';
import { money, clamp } from './util.js';
import { say, news, valuation, waterfall, S } from './core.js';

const TITLES = {
  ipo: 'RING THE BELL',
  acquired: 'ACQUIRED',
  acquihire: 'ACQUI-HIRED',
  bankrupt: 'OUT OF MONEY',
  fired: 'REMOVED BY THE BOARD',
  burnout: 'BURNED OUT',
  quit: 'WALKED AWAY',
  shutdown: 'WOUND DOWN',
};

// A milestone you already reached with an earlier company is worth a third: no farming the easy ones.
// a milestone you have hit before pays half — or in full when this company gets there faster than your record
export const mLP = (G, m) => {
  const seen = (G.seenMiles || []).includes(m.id);
  const pb = (G.pb || {})[m.id];
  const at = G.miles[m.id] != null ? G.miles[m.id] : G.week;
  const fast = pb != null && at < pb;
  return (seen && !fast ? Math.max(1, Math.ceil(m.lp / 2)) : m.lp) * (G.thesis === 'boot' ? 2 : 1);
};
export function milestoneLP(G) {
  let lp = 0;
  for (const m of [...MILESTONES, ...SIDE_MILESTONES]) if (G.miles[m.id] != null) lp += mLP(G, m);
  return lp + (G.okrLp || 0);
}

export function endRun(G, outcome, info = {}) {
  if (G.over) return;
  let payout = 0;
  let text = info.text || '';
  let price = info.price || 0;
  // a buyer reads everything before the wire goes out: whatever you left open is priced in
  if (outcome === 'acquired' && price > 0) {
    const cuts = [];
    if (G.arc && G.arc.id === 'numbers') cuts.push([clamp((((G.arc.data && G.arc.data.gap) || 10) + 3) * 0.012, 0.08, 0.22), `their accountants found the revenue question you had not finished answering`]);
    if (G.p.debt >= 70) cuts.push([0.05, `their engineers read the code and priced in a rewrite`]);
    if (G.flags.priceShock) cuts.push([0.04, `a quarter of renewals is still digesting your price increase`]);
    if (cuts.length) {
      // a CFO who kept the books ready to be read leaves a buyer less to find
      const ready = G.xo && G.xo.orders && G.xo.orders.cfo === 'books' && G.team.some((e) => e.role === 'cfo');
      const cut = Math.min(0.3, cuts.reduce((a, c) => a + c[0], 0)) * (ready ? 0.5 : 1);
      const was = price;
      price = Math.round(price * (1 - cut));
      text = `${text ? text + ' ' : ''}Diligence took ${Math.round(cut * 100)}% off the headline: ${cuts.map((c) => c[1]).join(', and ')}. ${money(was)} became ${money(price)}.`;
    }
  }
  if (outcome === 'acquired' || outcome === 'acquihire' || outcome === 'ipo') {
    const w = waterfall(G, price);
    payout = outcome === 'ipo' ? ((price * G.cap.founder) / 100) * 0.8 : w.founder;
    if (info.bonus) payout += info.bonus;
    // part of the founder's proceeds promised to investors to win their vote
    if (info.give) payout = Math.max(0, payout - info.give);
  } else if (outcome === 'fired') {
    // you keep vested stock in a company you no longer run
    const vested = clamp(G.week / 208, 0.25, 1);
    payout = waterfall(G, valuation(G) * 0.35).founder * vested;
  }
  let lp = milestoneLP(G);
  const big = Math.max(payout, 1e5);
  if (outcome === 'ipo') lp += 40 + Math.round(8 * Math.log10(Math.max(big, 1e7) / 1e7));
  else if (outcome === 'acquired' || outcome === 'acquihire') lp += 4 + Math.round(7 * Math.log10(big / 1e5));
  else if (outcome === 'bankrupt') lp += 1 + Math.floor(G.week / 26);
  else if (outcome === 'fired') lp += 5;
  else if (outcome === 'shutdown') lp += 3;
  else lp += 1;
  if (G.hard) lp = Math.round(lp * 1.5);
  const netWorth = Math.round(payout + Math.max(G.f.savings, -1e5));
  G.over = {
    outcome, title: TITLES[outcome] || outcome.toUpperCase(), text, price, payout: Math.round(payout), netWorth, lp,
    week: G.week, peakVal: G.st.peakVal || 0, peakMrr: G.st.peakMrr || 0, recorded: false,
  };
  G.evq = [];
  if (outcome === 'ipo') news(G, `🔔 ${G.co.name} IPOs at ${money(price)}! Founder ${G.f.name} is worth ${money(payout)} on paper.`, 'exit');
  else if (outcome === 'acquired') news(G, `🤝 ${G.co.name} acquired for ${money(price)}${info.buyer ? ' by ' + info.buyer : ''}. Founder ${G.f.name} takes home ${money(payout)}.`, 'exit');
  else if (outcome === 'acquihire') news(G, `${G.co.name} acqui-hired${info.buyer ? ' by ' + info.buyer : ''}.`, 'exit');
  else if (outcome === 'bankrupt') news(G, `💀 ${G.co.name} shuts down after ${G.week} weeks. Peak MRR ${money(G.st.peakMrr || 0)}.`, 'death');
  else if (outcome === 'fired') news(G, `${G.co.name}'s board replaces founder-CEO ${G.f.name}.`, 'death');
  else news(G, `${G.co.name} winds down after ${G.week} weeks.`, 'death');
}

export function obituary(G) {
  const o = G.over;
  const out = [];
  const yrs = (o.week / 52).toFixed(1);
  out.push('');
  out.push('════════════════════════════════════════════════════════════');
  out.push(`   ${o.title} — ${G.co.name}, week ${o.week} (${yrs} years)`);
  out.push(`   one chapter of your career closes; the career does not`);
  out.push('════════════════════════════════════════════════════════════');
  if (o.text) out.push(o.text);
  out.push('');
  out.push(`  Peak MRR ${money(o.peakMrr)} · peak valuation ${money(o.peakVal)} · raised ${money(G.st.raised)} · team peaked at ${G.st.peakTeam || 0}`);
  if (o.price) out.push(`  Exit price ${money(o.price)} → your take-home after preferences: ${money(o.payout)} (you owned ${G.cap.founder.toFixed(1)}%)`);
  else if (o.payout) out.push(`  Your vested stake is worth maybe ${money(o.payout)}. On paper.`);
  out.push(`  Founder net worth: ${money(o.netWorth)}`);
  const ms = [...MILESTONES, ...SIDE_MILESTONES].filter((m) => G.miles[m.id] != null);
  out.push(`  Milestones hit: ${ms.length}/${MILESTONES.length + SIDE_MILESTONES.length}${ms.length ? ' — ' + ms.slice(-4).map((m) => m.n).join(', ') : ''}`);
  out.push('');
  out.push(`  ✦ LEGACY EARNED WITH THIS COMPANY: ${o.lp} LP ✦ (${Math.max(0, o.lp - (G.lpPaid || 0))} new at the end; milestones were banked as you hit them)`);
  return out;
}

export { TITLES };
