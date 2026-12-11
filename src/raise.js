// Fundraising: investors, pitching, term sheets, closing, cap table.
import { ROUNDS, ROUND_ORDER, INV_QUIRKS, VC_A, VC_B, ANGEL_BIOS, FIRST, LAST, STAGES } from './data.js';
import { rnd, ri, rf, pick, chance, clamp, sigmoid, money, shuffle } from './util.js';
import { say, story, news, S, energy, xp, rep, morale, valuation, growthMo, climF, climLabel, dilute, addCash, later, effFit } from './core.js';

export function genInvestors(G) {
  const out = [];
  const names = shuffle(G, VC_A);
  let ni = 0;
  const bios = shuffle(G, ANGEL_BIOS);
  const mk = (type, n) => {
    for (let i = 0; i < n; i++) {
      const quirk = pick(G, type === 'angel' ? ['whisperer', 'momentum', 'thesis', 'shark', 'tourist', 'numbers'] : Object.keys(INV_QUIRKS));
      let tier = quirk === 'brand' ? 1 : chance(G, 0.3) ? 2 : 3;
      if (type === 'angel') tier = 3;
      const base = { angel: rf(G, 10e3, 80e3), seed: rf(G, 300e3, 2.2e6), vc: rf(G, 5e6, 24e6), growth: rf(G, 35e6, 220e6) }[type];
      const name = type === 'angel' ? pick(G, FIRST) + ' ' + pick(G, LAST) : names[ni++ % names.length] + ' ' + pick(G, VC_B[type]);
      out.push({
        id: out.length + 1, name, type, tier, quirk,
        check: Math.round(base / 5000) * 5000,
        friendly: quirk === 'shark' ? rf(G, 0, 0.25) : quirk === 'whisperer' ? rf(G, 0.7, 1) : rf(G, 0.3, 0.8),
        likes: chance(G, 0.5), warm: false,
        bio: type === 'angel' ? bios[i % bios.length] : null,
      });
    }
  };
  mk('angel', 12);
  mk('seed', 10);
  mk('vc', 11);
  mk('growth', 6);
  return out;
}

export function tractionMrr(G) {
  return G.co.sector === 'consumer' ? Math.max(G.b.mrr, G.b.cust * 0.35) : G.b.mrr;
}
export function traction(G, type) {
  const R = ROUNDS[type];
  const tm = tractionMrr(G);
  const built = clamp(G.p.built / G.p.need, 0, 1);
  if (R.mrrT === 0 || tm < R.mrrT * 0.15) {
    let t = 27 + built * 14 + (G.p.launched ? 8 : 0) + Math.min(G.b.lois, 6) * 2.4 + Math.min(G.p.interviews, 15) * 0.5 + Math.min(tm / 150, 8);
    if (R.mrrT > 0) t -= clamp(8 + Math.log10(R.mrrT / 1500) * 14, 0, 40) * (1 - tm / (R.mrrT * 0.15)) * (type === 'preseed' ? 0.4 : 1);
    // launched a while ago and still tiny / flat: investors notice
    if (G.p.launched && growthMo(G) < 8) t -= clamp((G.week - G.p.launchWeek - 10) * 0.7, 0, 20);
    return t;
  }
  const ratio = (tm + 1) / R.mrrT;
  return 50 + clamp(20 * Math.log2(ratio), -40, 28) + clamp((growthMo(G) - 10) * 1.0, -15, 20);
}

export function fairPost(G, type, amount) {
  const R = ROUNDS[type];
  const s = S(G);
  const hype = s.hype + G.m.hype;
  const built = clamp(G.p.built / G.p.need, 0, 1);
  const tr = R.mrrT ? clamp(Math.pow((tractionMrr(G) + R.mrrT * 0.1) / R.mrrT, 0.45), 0.5, 2.6) : clamp(0.65 + built * 0.3 + G.b.lois * 0.03 + G.f.rep / 100, 0.6, 1.7);
  const norm = R.post * tr * climF(G) * (0.75 + 0.25 * hype) * (G.flags.planBoost && G.flags.planBoost.until > G.week && R.stage >= 3 ? G.flags.planBoost.x : 1) * (G.perks.includes('terms') ? 1.15 : 1);
  const v = Math.sqrt(norm * Math.max(valuation(G) + amount, norm * 0.4));
  return Math.max(v, amount * 2.5);
}

// The number on the dashboard and the leaderboard: what the next round would price the company at, held at
// the last round's price for two months after it closes, and smoothed. A paper valuation moves when
// something reprices the company, not every Monday — and it is the same arithmetic a term sheet uses.
export function markRaw(G) {
  const st = G.co.stage;
  const k = st === 0 ? (G.p.launched ? 'preseed' : 'angel') : ROUND_ORDER.find((x) => ROUNDS[x].stage === st + 1);
  let raw = k ? fairPost(G, k, ROUNDS[k].typ) : valuation(G);
  if (G.co.lastPost && G.co.lastRoundWeek != null) {
    const w = clamp((G.week - G.co.lastRoundWeek - 8) / 26, 0, 1);
    raw = G.co.lastPost * (1 - w) + raw * w;
  }
  return Math.max(250e3, raw);
}
export const paperVal = (G) => (G.co.valS > 0 ? G.co.valS : markRaw(G));
export function paperTick(G) {
  const raw = markRaw(G);
  G.co.valS = G.co.valS > 0 ? G.co.valS + (raw - G.co.valS) * 0.2 : raw;
  return G.co.valS;
}

function fomo(G, me) {
  if (!G.raise) return 0;
  let n = 0;
  for (const e of G.raise.list) {
    if (e === me) continue;
    if (e.status === 'sheet' || e.status === 'committed') n += 1.5;
    else if (e.status !== 'passed' && e.st >= 2) n += 1;
  }
  return Math.min(n, 4);
}

export function invScore(G, inv, e) {
  const r = G.raise;
  const s = S(G);
  const hype = s.hype + G.m.hype;
  const engs = G.team.filter((x) => x.role === 'eng').length;
  const parts = {};
  parts.traction = traction(G, r.type);
  parts.team = (G.cof ? 5 : -4) + Math.min(engs, 4) * 1.5;
  parts.founder = G.f.skills.raise * 2.2 + G.f.rep * 0.18;
  parts.climate = (G.clim.v + ((G.cx && G.cx.clim) || 0)) * 14;
  parts.hype = (hype - 1) * 12;
  parts.deck = r.deck;
  parts.books = G.xo && G.xo.orders && G.xo.orders.cfo === 'books' && G.team.some((e) => e.role === 'cfo') ? 5 : 0;
  parts.pmf = !G.p.launched || G.p.fitRead == null ? 0 : clamp((G.p.fitRead * 0.6 - 26) * 0.55, -12, 12);
  parts.already = r.type === 'angel' || r.type === 'preseed' ? -Math.min(14, (G.st.raised / 100000) * 2.2) * (growthMo(G) < 8 ? 1 : 0.3) : 0;
  let fm = fomo(G, e) * 5;
  if (inv.quirk === 'momentum') fm *= 1.9;
  if (inv.quirk === 'numbers') fm *= 0.3;
  parts.fomo = fm;
  parts.warm = inv.warm ? 8 : 0;
  parts.tier = inv.tier === 1 ? -12 : inv.tier === 2 ? -5 : 0;
  let q = 0;
  if (inv.quirk === 'thesis') q = inv.likes ? 10 : -10;
  if (inv.quirk === 'whisperer') q = G.f.rep * 0.1 + G.f.skills.lead * 0.8;
  if (inv.quirk === 'tourist') q = G.clim.v < 0 ? -15 : 4;
  if (inv.quirk === 'shark') q = 8;
  if (inv.quirk === 'numbers') q = (parts.traction - 50) * 0.4;
  parts.quirk = q;
  const fair = fairPost(G, r.type, r.target);
  parts.ask = clamp(-22 * Math.log2(r.post / fair), -40, 12);
  const age = G.week - r.started;
  parts.stale = age > 14 ? -(age - 14) * 1.5 : 0;
  parts.stalls = -(e.stalls || 0) * 6;
  parts.existing = G.cap.inv.some((i) => i.id === inv.id) ? 10 : 0;
  let score = 0;
  for (const k in parts) score += parts[k];
  return { score, parts };
}

const NEED = { angel: 2, seed: 3, vc: 4, growth: 4 };
function stepsNeeded(G, inv) {
  if (ROUNDS[G.raise.type].safe) return 2;
  return NEED[inv.type];
}
const STEP_NAMES = ['cold', 'intro call done', 'partner meeting done', 'in diligence', 'term sheet'];

export function availableRounds(G) {
  // rounds the company could plausibly attempt now
  const out = [];
  const st = G.co.stage;
  for (const k of ROUND_ORDER) {
    const R = ROUNDS[k];
    if (R.stage < st) continue; // already past it
    if (R.stage === st && !R.safe && k !== 'seed') continue;
    if (R.stage > st + 1 && !(st === 0 && R.stage === 2)) continue;
    if (R.safe && st >= 2) continue;
    if (R.safe && G.flags['did_' + k]) continue;
    if (k === 'angel' && G.flags.did_preseed) continue;
    out.push(k);
  }
  return out;
}

export function openRound(G, type, amount, post) {
  const R = ROUNDS[type];
  if (!R) return say(G, `Unknown round '${type}'. Options: ${availableRounds(G).join(', ')}`);
  if (G.raise) return say(G, `You're already raising your ${ROUNDS[G.raise.type].name}. 'raise' to see it, 'raise cancel' to stop.`);
  if (!availableRounds(G).includes(type)) return say(G, `A ${R.name} doesn't make sense at ${STAGES[G.co.stage]} stage. Options now: ${availableRounds(G).join(', ') || 'none'}`);
  if ((G.flags.raiseCooldown || 0) > G.week) return say(G, `Word travels. After the last process, investors need ${G.flags.raiseCooldown - G.week} more weeks before they'll look again.`);
  if (!amount || isNaN(amount)) amount = R.typ;
  amount = clamp(amount, R.min, R.max);
  const fair = fairPost(G, type, amount);
  if (!post || isNaN(post)) post = Math.round(fair / 1e5) * 1e5;
  post = Math.max(post, amount * 2);
  const pool = G.inv.filter((i) => R.types.includes(i.type));
  // warm first, then random
  const sorted = shuffle(G, pool).sort((a, b) => (b.warm ? 1 : 0) - (a.warm ? 1 : 0));
  const n = Math.min(sorted.length, 9 + (G.f.skills.raise >= 6 ? 2 : 0));
  const list = sorted.slice(0, n).map((i) => ({ id: i.id, st: 0, status: 'open', stalls: 0, note: '' }));
  // existing investors always show up
  for (const ci of G.cap.inv) {
    const inv = G.inv.find((x) => x.id === ci.id);
    if (inv && !list.some((e) => e.id === inv.id) && R.types.includes(inv.type)) list.push({ id: inv.id, st: 1, status: 'open', stalls: 0, note: 'existing investor' });
  }
  // the deck you prepared before opening the round is the deck you walk in with
  G.raise = { type, target: amount, post, list, deck: Math.min(9, G.flags.deckPrep || 0), started: G.week, got: 0 };
  G.flags.deckPrep = 0;
  if (R.safe) G.flags['did_' + type] = true;
  G.st.rounds = (G.st.rounds || 0) + 1;
  say(G, `📣 You're officially raising: ${R.name} — ${money(amount)} at ${money(post)} post-money${R.safe ? ' cap (SAFE, rolling close)' : ' (priced round, needs a lead)'}.`);
  say(G, `   Market read: fair value is around ${money(fair)} post. ${post > fair * 1.25 ? 'Your ask is aggressive.' : post < fair * 0.85 ? 'You are pricing to move.' : 'Reasonable ask.'} Funding climate: ${climLabel(G)}.`);
  showRaise(G);
  say(G, `   'pitch <#>' (1 focus) to work an investor · 'deck' (1 focus) to sharpen the pitch · 'raise cancel' to stop.`);
}

function invLine(G, e) {
  const inv = G.inv.find((x) => x.id === e.id);
  const R = ROUNDS[G.raise.type];
  const need = stepsNeeded(G, inv);
  const dots = '●'.repeat(Math.min(e.st, need)) + '○'.repeat(Math.max(0, need - e.st));
  let st;
  if (e.status === 'passed') st = 'PASSED';
  else if (e.status === 'sheet') st = `TERM SHEET: ${money(e.sheet.amount)} at ${money(e.sheet.post)} post · ${e.sheet.pref}x${e.sheet.part ? ' participating' : ''} pref${e.sheet.board ? ' · board seat' : ''} · ${e.sheet.pool}% pool · expires ${e.sheet.expires - G.week}w`;
  else if (e.status === 'committed') st = R.safe ? `WIRED ${money(e.amount)}` : `COMMITTED ${money(e.amount)} (needs a lead)`;
  else if (e.status === 'waiting') st = `waiting to hear back (${Math.max(1, e.next - G.week)}w)`;
  else st = e.st === 0 ? 'not pitched' : 'ready for next meeting';
  const q = e.st > 0 || inv.warm ? ` · ${INV_QUIRKS[inv.quirk].n}` : '';
  const tier = inv.type === 'angel' ? '' : inv.tier === 1 ? ' ★tier-1' : '';
  const warm = inv.warm ? ' (warm)' : '';
  return `  #${inv.id} ${inv.name}${inv.bio ? ', ' + inv.bio : ''}${tier}${warm} · ${inv.type} · ${dots} ${st}${q}${e.note ? ' — “' + e.note + '”' : ''}`;
}
export function showRaise(G) {
  const r = G.raise;
  if (!r) {
    const av = availableRounds(G);
    say(G, `Not currently raising. ${STAGES[G.co.stage]} stage · funding climate: ${climLabel(G)}.`);
    for (const k of av) {
      const R = ROUNDS[k];
      const fair = fairPost(G, k, R.typ);
      const t = traction(G, k);
      const short = R.mrrT ? tractionMrr(G) / R.mrrT : 1;
      const read = t >= 63 && short >= 0.6 ? 'investors should be receptive' : t >= 52 && short >= 0.25 ? 'possible, expect a grind' : 'too early — expect a lot of passes';
      const why = !R.mrrT ? '' : short < 1 ? ` (they want ~${money(R.mrrT)} MRR; you have ${money(tractionMrr(G))})` : t < 63 ? ` (you clear their ~${money(R.mrrT)} MRR bar, but growth is ${Math.round(growthMo(G))}%/mo — investors buy momentum)` : ` (you clear their ~${money(R.mrrT)} MRR bar)`;
      say(G, `  raise ${k.padEnd(8)} ${R.name}: typically ${money(R.typ)} at ~${money(fair)} post${R.safe ? ' (SAFEs)' : ''} — ${read}${why}`);
    }
    say(G, `  Usage: raise <round> [amount] [post-money]   e.g. 'raise ${av[0] || 'seed'} ${money(ROUNDS[av[0] || 'seed'].typ).slice(1)}'`);
    return;
  }
  const R = ROUNDS[r.type];
  say(G, `── ${R.name}: raising ${money(r.target)} at ${money(r.post)} post${R.safe ? ' cap' : ''} · week ${G.week - r.started + 1} of process · pitch ${'★'.repeat(Math.round(r.deck / 3))}${'☆'.repeat(3 - Math.round(r.deck / 3))} ${r.deck.toFixed(1)}/9 · wired so far ${money(r.got)}`);
  if (r.closing) say(G, `  ⏳ CLOSING with lead in ${r.closing.at - G.week}w — lawyers are papering it.`);
  for (const e of r.list) say(G, invLine(G, e));
}

export function pitch(G, key) {
  const r = G.raise;
  if (!r) return say(G, `You're not raising. Start with 'raise' to see options.`), false;
  const idn = parseInt(String(key).replace('#', ''), 10);
  let e = r.list.find((x) => x.id === idn);
  if (!e && key) {
    const k = String(key).toLowerCase();
    e = r.list.find((x) => G.inv.find((i) => i.id === x.id).name.toLowerCase().includes(k));
  }
  if (!e && idn >= 1 && idn <= r.list.length && String(key).length <= 2) e = r.list.filter((x) => x.status === 'open')[idn - 1] || null; // by position among the ones still open
  if (!e) return say(G, `No such investor in this round — use the number in [brackets] from 'raise'.`), false;
  const inv = G.inv.find((x) => x.id === e.id);
  if (e.status === 'passed') return say(G, `${inv.name} already passed. Move on.`), false;
  if (e.status === 'waiting') return say(G, `You're waiting to hear back from ${inv.name}. Don't be needy.`), false;
  if (e.status === 'sheet' || e.status === 'committed') return say(G, `${inv.name} is already in.`), false;
  if (e.retryAt && e.retryAt > G.week) return say(G, `${inv.name} asked for time. Try again in ${e.retryAt - G.week}w.`), false;
  G.st.pitches = (G.st.pitches || 0) + 1;
  xp(G, 'raise', 1);
  if (e.st === 0) {
    resolvePitch(G, e, inv, true);
  } else {
    let d = e.st >= 2 ? ri(G, 1, 2) : ri(G, 0, 1) + 1;
    if (inv.quirk === 'slow') d += 2;
    if (inv.quirk === 'shark') d = 1;
    e.status = 'waiting';
    e.next = G.week + d;
    say(G, `You ${e.st === 1 ? (inv.type === 'angel' ? 'walk through the whole story over a long coffee with' : 'present to the partnership at') : e.st === 2 ? (inv.type === 'angel' ? 'send your numbers and three customer references to' : 'open the data room for') : 'push for a decision from'} ${inv.name}. They'll get back to you in ~${d}w.`);
  }
  return true;
}

function passReason(G, inv, sc) {
  const p = sc.parts;
  const R = ROUNDS[G.raise.type];
  const worst = Object.entries({ traction: p.traction - 50, ask: p.ask, climate: p.climate, quirk: p.quirk, team: p.team - 2, stale: p.stale }).sort((a, b) => a[1] - b[1])[0][0];
  switch (worst) {
    case 'traction':
      return R.mrrT ? `Too early for us. Come back at ${money(R.mrrT)} MRR.` : G.p.launched ? `We'd want to see real usage first.` : `Come back when there's a product.`;
    case 'ask':
      return `The valuation is too rich for where you are.`;
    case 'climate':
      return `We've slowed our pace given the market.`;
    case 'quirk':
      return inv.quirk === 'thesis' ? `Not a fit for our thesis.` : `It's not you, it's our fund dynamics.`;
    case 'team':
      return G.cof ? `We have concerns about the team's ability to scale.` : `We don't back solo founders.`;
    default:
      return `This deal has been in market a while. What do others know?`;
  }
}

function resolvePitch(G, e, inv, live) {
  const r = G.raise;
  const R = ROUNDS[r.type];
  const sc = invScore(G, inv, e);
  const p = sigmoid((sc.score - 63 - 3 * e.st) / 9);
  const roll = rnd(G);
  const need = stepsNeeded(G, inv);
  const prefix = live ? `Intro call with ${inv.name}: ` : `📨 ${inv.name}: `;
  if (roll < p) {
    e.st++;
    e.status = 'open';
    e.note = '';
    if (e.st >= need) {
      // decision
      const remaining = R.safe ? Math.max(0, Math.min(R.max, r.target * 1.2) - r.got) : r.target;
      let amt = Math.min(inv.check, remaining);
      if (R.safe) {
        if (amt < 10000) {
          e.status = 'passed';
          e.note = 'Round is full';
          return say(G, prefix + `wants in, but your round is full.`);
        }
        e.status = 'committed';
        e.amount = amt;
        r.got += amt;
        const pctSold = (amt / r.post) * 100;
        dilute(G, pctSold / 100);
        G.cap.inv.push({ id: inv.id, name: inv.name, pct: pctSold, amount: amt, pref: 1, part: false, round: R.name, safe: true });
        addCash(G, amt);
        G.st.raised += amt;
        if (G.co.stage < 1) G.co.stage = 1;
        if (!G.co.lastPost || r.post > G.co.lastPost) (G.co.lastPost = r.post), (G.co.lastRoundWeek = G.week);
        inv.warm = true;
        rep(G, 1);
        energy(G, 4);
        say(G, prefix + `“We're in.” 💸 ${money(amt)} SAFE at ${money(r.post)} cap wired. (${pctSold.toFixed(2)}% of the company)${r.got > r.target * 1.001 ? ` The round is now oversubscribed: ${money(r.got)} in against the ${money(r.target)} you set out to raise — you chose to take it.` : ''}`);
        story(G, `${inv.name} invested ${money(amt)}.`);
        if (G.st.raised === amt) news(G, `${G.co.name} lands its first outside check: ${money(amt)} from ${inv.name}`);
        return;
      }
      const canLead = inv.check >= r.target * 0.3 && inv.type !== 'angel';
      if (canLead) {
        const fm = fomo(G, e);
        let post = r.post * clamp(0.8 + (sc.score - 62) / 90 + fm * 0.03 + (inv.friendly - 0.5) * 0.1, 0.62, 1.12);
        let pref = 1,
          part = false;
        if (inv.quirk === 'shark') {
          post *= 0.85;
          pref = chance(G, 0.5) ? 1.5 : 2;
          part = true;
        } else if (G.clim.v < -0.4 && chance(G, 0.4)) {
          part = true;
        }
        post = Math.round(post / 1e5) * 1e5;
        amt = Math.round(Math.min(Math.max(inv.check, r.target * 0.6), r.target) / 1e4) * 1e4;
        e.status = 'sheet';
        e.sheet = {
          amount: amt, post, pref, part,
          board: R.stage >= 3 ? true : inv.tier < 3 || inv.quirk === 'shark',
          pool: [0, 0, 10, 10, 6, 4, 3][R.stage] || 0,
          expires: G.week + 5, tried: [],
        };
        say(G, prefix + `🎉 TERM SHEET! ${money(amt)} at ${money(post)} post · ${pref}x${part ? ' PARTICIPATING' : ''} liquidation pref${e.sheet.board ? ' · board seat' : ''} · ${e.sheet.pool}% option pool. Expires in 5 weeks.`);
        say(G, `   → 'accept ${inv.id}' to sign · 'negotiate ${inv.id} valuation|board|pref|amount' to push back (${pushLine(G, e, inv)}).`);
        story(G, `Term sheet from ${inv.name}.`);
        energy(G, 6);
      } else {
        e.status = 'committed';
        e.amount = Math.round(Math.min(inv.check, r.target * 0.25) / 5000) * 5000;
        say(G, prefix + `“We're in for ${money(e.amount)} — as soon as you have a lead.” (soft-circled)`);
      }
      return;
    }
    const msg = e.st === 1 ? pick(G, ['“Interesting. Send the deck — let\'s get you in front of the team.”', '“I like it. Let\'s keep talking.”', '“Smart approach. Next step is a deeper dive.”']) : e.st === 2 ? '“The partnership liked it. We\'d like to start diligence.”' : '“Diligence is going well. One more conversation.”';
    say(G, prefix + msg + `  [${STEP_NAMES[e.st]}]`);
    return;
  }
  // failure: pass or stall
  if (sc.score < 47 || roll > p + 0.4 || e.stalls >= 2) {
    e.status = 'passed';
    e.note = passReason(G, inv, sc);
    inv.passedWeek = G.week;
    G.st.passes = (G.st.passes || 0) + 1;
    energy(G, -2);
    say(G, prefix + `PASS. “${e.note}”`);
  } else {
    e.stalls++;
    e.status = 'open';
    e.retryAt = G.week + 2;
    e.note = pick(G, ['Keep us posted on progress.', 'Circle back in a few weeks?', 'We need to see one more month of data.', 'Let me socialize it internally.']);
    say(G, prefix + `non-committal. “${e.note}” (try again in 2w)`);
  }
}

export function deck(G) {
  const r = G.raise;
  if (!r) {
    G.flags.deckPrep = Math.min(6, (G.flags.deckPrep || 0) + 2 + G.f.skills.raise * 0.2);
    say(G, `You polish your pitch deck and practice the story. You will open your next round with it (pitch quality ${G.flags.deckPrep.toFixed(1)}/9; before a round you can get it to 6, the rest comes from reworking it against real objections).`);
  } else {
    const gain = Math.max(0.5, (3 + G.f.skills.raise * 0.3) * (1 - r.deck / 9));
    r.deck = Math.min(9, r.deck + gain);
    say(G, `You rework the deck with the objections you've been hearing. Pitch quality ${r.deck.toFixed(1)}/9.`);
  }
  xp(G, 'raise', 1);
}

export function accept(G, key) {
  const r = G.raise;
  if (!r) return say(G, 'No round in progress.');
  if (r.closing) return say(G, 'Already closing.');
  const idn = parseInt(String(key).replace('#', ''), 10);
  const sheets = r.list.filter((x) => x.status === 'sheet');
  const e = isNaN(idn) && sheets.length === 1 ? sheets[0] : r.list.find((x) => x.id === idn);
  if (!e || e.status !== 'sheet') return say(G, sheets.length ? `Which term sheet? ${sheets.map((s) => '#' + s.id).join(', ')}` : 'You have no term sheets to accept yet.');
  const inv = G.inv.find((x) => x.id === e.id);
  r.closing = { at: G.week + 2, lead: e.id };
  say(G, `🖊  You sign ${inv.name}'s term sheet. Lawyers take over — closing in ~2 weeks. Other investors can still pile in until then.`);
}

// what pushing back on a term sheet is likely to do, before you do it
function pushOdds(G, e, inv) {
  const r = G.raise;
  const others = r.list.filter((x) => x !== e && x.status === 'sheet').length;
  const n = e.sheet.tried.length; // pushes already made
  const win = clamp(0.1 + others * 0.2 + G.f.skills.raise * 0.03 + inv.friendly * 0.18 - n * 0.16, 0.05, 0.8);
  const pull = clamp(0.1 + n * 0.1 + (inv.quirk === 'shark' ? 0.2 : 0) - others * 0.04, 0, 1 - win);
  return { win, pull, others };
}
const pushLine = (G, e, inv) => { const o = pushOdds(G, e, inv); return `a push now: ~${Math.round(o.win * 100)}% they give, ~${Math.round((1 - o.win - o.pull) * 100)}% they hold, ~${Math.round(o.pull * 100)}% they pull the sheet${o.others ? '' : ' — a second term sheet is the only real leverage'}${e.sheet.tried.length ? '; every further push is riskier' : ''}`; };
export function negotiate(G, key, term) {
  const r = G.raise;
  if (!r) return say(G, 'No round in progress.');
  const idn = parseInt(String(key).replace('#', ''), 10);
  const sheets = r.list.filter((x) => x.status === 'sheet');
  // 'negotiate valuation' with a single term sheet on the table means that one
  if (isNaN(idn) && sheets.length === 1 && !term) term = key;
  const e = isNaN(idn) && sheets.length === 1 ? sheets[0] : r.list.find((x) => x.id === idn);
  if (!e || e.status !== 'sheet') return say(G, sheets.length ? `Which term sheet? negotiate <#> <valuation|board|pref|amount> — you hold ${sheets.map((x) => '#' + x.id).join(', ')}.` : 'You can only negotiate a term sheet you have in hand.');
  if (r.closing) return say(G, 'Too late — you signed.');
  const inv = G.inv.find((x) => x.id === e.id);
  term = (term || '').toLowerCase();
  if (!['valuation', 'board', 'pref', 'amount'].includes(term)) return say(G, `Negotiate what? valuation | board | pref | amount  (${pushLine(G, e, inv)})`);
  if (e.sheet.tried.includes(term)) return say(G, `You already pushed on ${term}; they will not reopen it. Another term is still open (${pushLine(G, e, inv)}).`);
  if (term === 'board' && !e.sheet.board) return say(G, 'There is no board seat in this term sheet.');
  if (term === 'pref' && e.sheet.pref === 1 && !e.sheet.part) return say(G, 'The preference is already clean (1x non-participating).');
  const o0 = pushOdds(G, e, inv);
  e.sheet.tried.push(term);
  const others = o0.others;
  const p = o0.win;
  const roll = rnd(G);
  xp(G, 'raise', 2);
  if (roll < p) {
    if (term === 'valuation') e.sheet.post = Math.round((e.sheet.post * 1.13) / 1e5) * 1e5;
    if (term === 'board') e.sheet.board = false;
    if (term === 'pref') (e.sheet.pref = 1), (e.sheet.part = false);
    if (term === 'amount') e.sheet.amount = Math.round((e.sheet.amount * 1.25) / 1e4) * 1e4;
    say(G, `🤝 ${inv.name} blinks. ${term === 'valuation' ? 'New valuation: ' + money(e.sheet.post) + ' post.' : term === 'board' ? 'Board seat dropped — observer rights only.' : term === 'pref' ? 'Clean 1x non-participating preferred.' : 'Check size up to ' + money(e.sheet.amount) + '.'}${others ? ' (Competition helps.)' : ''}`);
  } else if (roll > 1 - o0.pull) {
    e.status = 'passed';
    e.note = 'Pulled the term sheet after you pushed.';
    say(G, `💥 ${inv.name} PULLS the term sheet. “We don't think we're aligned.” Ouch.`);
    energy(G, -8);
  } else {
    say(G, `${inv.name} holds firm on ${term}. “This is our best offer.”${others ? '' : ' (You have no competing term sheet — no leverage.)'} The sheet is still on the table (${pushLine(G, e, inv)}).`);
  }
}

export function cancelRaise(G, quiet) {
  if (!G.raise) return;
  const got = G.raise.got;
  const R = ROUNDS[G.raise.type];
  if (!quiet) say(G, `You call off the ${R.name} process.${got ? ' You keep the ' + money(got) + ' already wired.' : ''} Investors will need ~${got ? 4 : 8} weeks before they look again.`);
  G.flags.raiseCooldown = G.week + (got ? 4 : 8);
  G.raise = null;
}

function closeRound(G) {
  const r = G.raise;
  const R = ROUNDS[r.type];
  const le = r.list.find((x) => x.id === r.closing.lead);
  const lead = G.inv.find((x) => x.id === le.id);
  const sh = le.sheet;
  // diligence risk
  let risk = 0.02 + (G.clim.v < -0.4 ? 0.06 : 0);
  if (G.p.debt > 75) risk += 0.05;
  if (chance(G, risk)) {
    le.status = 'passed';
    le.note = 'Deal died in diligence.';
    r.closing = null;
    say(G, `💀 ${lead.name} backs out during closing. “Something came up in diligence.” The term sheet is dead.`);
    story(G, `The ${R.name} fell apart at the finish line.`);
    morale(G, -8);
    energy(G, -12);
    return;
  }
  let total = sh.amount;
  const parts = [{ inv: lead, amount: sh.amount }];
  for (const e of r.list) {
    if (e.status === 'committed' && total < r.target * 1.25) {
      const a = Math.min(e.amount, r.target * 1.25 - total);
      if (a > 0) {
        parts.push({ inv: G.inv.find((x) => x.id === e.id), amount: a });
        total += a;
      }
    }
  }
  // option pool top-up comes out of existing holders (pre-money)
  if (sh.pool > 0 && G.cap.pool < sh.pool) {
    const add = sh.pool - G.cap.pool;
    dilute(G, add / 100);
    G.cap.pool += add;
  }
  const sold = total / sh.post;
  dilute(G, sold);
  for (const p of parts) {
    G.cap.inv.push({ id: p.inv.id, name: p.inv.name, pct: (p.amount / sh.post) * 100, amount: p.amount, pref: p.inv === lead ? sh.pref : 1, part: p.inv === lead ? sh.part : false, round: R.name });
    p.inv.warm = true;
  }
  addCash(G, total);
  G.st.raised += total;
  const stage0 = G.co.stage;
  G.co.stage = Math.max(G.co.stage, R.stage);
  if (G.co.stage > stage0) {
    const un = { 2: `recruiters ('hire <n> <role>' fills seats in bulk), executives ('recruit cto | vpsales | cmo | coo'), 🎲 big bets on the roadmap, a second experiment slot once marketing has 2 people`, 3: `a board that meets every quarter, new markets ('expand'), buying rivals ('acquire'), a banker-run sale ('banker')`, 5: `the public markets — with a CFO and $80M ARR you can 'ipo'` }[G.co.stage];
    if (un) story(G, `🔓 UNLOCKED at ${R.name}: ${un}.`);
  }
  G.co.lastPost = sh.post;
  G.co.valS = sh.post;
  G.co.lastRoundWeek = G.week;
  if (sh.board) G.board.i++;
  if (R.stage >= 4 && G.board.ind < 1) G.board.ind = 1;
  G.board.conf = clamp(G.board.conf + 15, 0, 100);
  rep(G, 4 + R.stage * 2);
  morale(G, 12);
  energy(G, 15);
  G.flags.glowUntil = G.week + 6;
  G.flags.raiseCooldown = G.week + 10;
  G.raise = null;
  say(G, '');
  say(G, `💰💰💰 ${R.name.toUpperCase()} CLOSED — ${money(total)} at ${money(sh.post)} post-money, led by ${lead.name}.`);
  say(G, `   The wire hits. You stare at the bank balance for a full minute. You now own ${G.cap.founder.toFixed(1)}% of ${G.co.name}.`);
  if (sh.board) say(G, `   ${lead.name} joins your board (${G.board.f} founder / ${G.board.i} investor${G.board.ind ? ' / ' + G.board.ind + ' independent' : ''}).`);
  story(G, `Closed the ${R.name}: ${money(total)}.`);
  news(G, `💰 ${G.co.name} raises ${money(total)} ${R.name} at ${money(sh.post)} valuation, led by ${lead.name}`, 'raise');
}

export function raiseWeekly(G) {
  const r = G.raise;
  if (!r) return;
  for (const e of r.list) {
    if (e.status === 'waiting' && e.next <= G.week) {
      const inv = G.inv.find((x) => x.id === e.id);
      resolvePitch(G, e, inv, false);
    }
    if (e.status === 'sheet' && e.sheet.expires <= G.week && !(r.closing && r.closing.lead === e.id)) {
      e.status = 'passed';
      e.note = 'Term sheet expired.';
      say(G, `⌛ ${G.inv.find((x) => x.id === e.id).name}'s term sheet expired.`);
    }
  }
  if (r.closing && r.closing.at <= G.week) closeRound(G);
  if (G.raise) {
    const R = ROUNDS[r.type];
    const live = r.list.filter((e) => e.status !== 'passed').length;
    if (R.safe && r.got >= r.target && !r.hitSaid) {
      say(G, `✅ ${R.name} target hit — ${money(r.got)} raised. You can keep pitching to oversubscribe (up to ${money(R.max)}) or 'raise close' to get back to work.`);
      r.hitSaid = true;
    }
    if (live === 0 && !r.closing) {
      say(G, `Every investor on your list has passed. The ${R.name} process is dead.${r.got ? ' (You keep the ' + money(r.got) + ' wired.)' : ''}`);
      energy(G, -8);
      cancelRaise(G, true);
    }
  }
}

export function capView(G) {
  const c = G.cap;
  const out = [];
  out.push(`  You                ${c.founder.toFixed(2)}%`);
  if (c.cof > 0.001) out.push(`  ${(G.cof ? G.cof.name : 'Ex-cofounder').padEnd(18)} ${c.cof.toFixed(2)}%`);
  if (c.emp > 0.001) out.push(`  Employees          ${c.emp.toFixed(2)}%`);
  if (c.pool > 0.001) out.push(`  Option pool        ${c.pool.toFixed(2)}%`);
  const byName = {};
  for (const i of c.inv) {
    byName[i.name] = byName[i.name] || { pct: 0, amount: 0, terms: new Set() };
    byName[i.name].pct += i.pct;
    byName[i.name].amount += i.amount;
    if (i.part || i.pref > 1) byName[i.name].terms.add(`${i.pref}x${i.part ? ' part.' : ''}`);
  }
  for (const [n, v] of Object.entries(byName).sort((a, b) => b[1].pct - a[1].pct)) out.push(`  ${n.slice(0, 18).padEnd(18)} ${v.pct.toFixed(2)}%  (invested ${money(v.amount)}${v.terms.size ? ', ' + [...v.terms].join('/') + ' pref' : ''})`);
  const val = valuation(G);
  out.push(`  Valuation ~${money(val)} → your stake on paper: ${money((val * c.founder) / 100)}`);
  out.push(`  Board: ${G.board.f} founder / ${G.board.i} investor${G.board.ind ? ' / ' + G.board.ind + ' independent' : ''}${G.board.i + G.board.ind > G.board.f ? ' — investors control the board' : ' — you control the board'}${G.co.stage >= 3 ? ' · confidence ' + Math.round(G.board.conf) : ''}`);
  return out;
}
