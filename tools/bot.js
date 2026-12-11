// Heuristic autoplayer for balance testing, plus a random fuzzer for crash-hunting.
//   node tools/bot.js [runs=40] [sector|mix] [bg|mix]      balance report
//   node tools/bot.js fuzz [runs=30]                       random commands
import { exec, newProfile } from '../src/engine.js';
import { SECTORS, BACKGROUNDS, ROUNDS } from '../src/data.js';
import { runwayWeeks, growthMo, valuation, costs, refPrice, adoptF, netBurnW } from '../src/core.js';
import { primary } from '../src/market.js';
import { ownerOf } from '../src/deals.js';
import { availableRounds, traction } from '../src/raise.js';
import { currentEvent } from '../src/events.js';
import { money } from '../src/util.js';
import { unitCost } from '../src/mech.js';
import { casesModel } from '../src/cases.js';

let seedC = 12345;
export const mkWorld = () => ({ seed: () => (seedC = (seedC * 1103515245 + 12345) & 0x7fffffff), rank: () => [], feed: () => [], say: () => [], hall: () => [] });
const R = (n) => Math.floor(Math.random() * n);

export function botWeek(P, world, log) {
  const G = P.G;
  const run = (c) => {
    const o = exec(P, c, world);
    if (log) console.log(`> ${c}\n${o}\n`);
    return o;
  };
  let guard = 0;
  while (P.G && !P.G.over && currentEvent(P.G) && guard++ < 10) {
    const e = currentEvent(P.G);
    // prefer the first option, sometimes others; never the last on fatal events
    let n = Math.random() < 0.7 ? 1 : 1 + R(e.choices.length);
    if (['joboffer', 'acquihire', 'acquihire2', 'payroll'].includes(e.id) && n === e.choices.length) n = 1;
    if (e.id === 'acqoffer' || e.id === 'acqoffer2') n = Math.random() < 0.25 ? 1 : e.choices.length;
    if (e.id === 'joboffer') n = 1;
    if (e.id === 'acquihire' || e.id === 'acquihire2') n = runwayWeeks(P.G) < 10 ? 1 : e.choices.length;
    if (e.id === 'boardfire' || e.id === 'okr' || e.id === 'zombie') n = 1;
    // crises: a sensible answer for the state, not always the best one
    if (e.id.startsWith('cx_')) n = 1 + (Math.random() < 0.5 ? 0 : R(Math.max(1, e.choices.length - 1)));
    run('choose ' + n);
  }
  if (G.over) return;
  // after product-market fit: find out why customers leave, and fix what keeps coming up
  if (G.p.launched && (G.act || 1) >= 2 && G.lk && G.lk.fixed.length < 3 && !G.lk.prog && G.week % 2 === 0) {
    const lk = G.lk;
    const ks = Object.keys(lk.clues).filter((id) => lk.clues[id] > 0);
    const best = ks.filter((id) => lk.clues[id] >= 3 && !lk.fixed.includes(id) && !lk.tried.includes(id)).sort((a, b) => lk.clues[b] - lk.clues[a])[0];
    const i = best ? ks.indexOf(best) : -1;
    run(i >= 0 ? 'plug ' + (i + 1) : 'leavers');
  }
  // crises: do what ends them, some of the time
  const cx = G.crx && G.crx.on;
  if (cx && Math.random() < 0.7) {
    if ((cx.k === 'pricewar' || cx.k === 'whale' || (cx.k === 'sector' && cx.stance === 'build')) && cx.fid != null && G.p.cur !== cx.fid && G.p.backlog.some((x) => x.id === cx.fid) && cx.stance !== 'matched') run('build ' + cx.fid);
    if (cx.k === 'outage' && !cx.fixed && cx.stance !== 'freeze' && G.p.cur !== 'refactor') run('build refactor');
    if (cx.k === 'downturn' && !cx.checked && runwayWeeks(G) < 70 && netBurnW(G) > 0 && G.b.ads > 0) run('ads ' + Math.round(G.b.ads / 2));
    if (cx.k === 'sector' && cx.v === 'fintech') run('comply');
    if (cx.k === 'raid' && G.focus.left > 2) run('1on1 ' + cx.t[0]);
  }
  // open questions, crudely: one source a week when focus is spare — records first, then a look, then a person — and after
  // three pieces of evidence call the best-supported explanation
  for (let k = 0, cm = casesModel(G); k < 1 && cm && cm.pend == null && G.focus.left > 2 && Math.random() < 0.8; k++, cm = casesModel(G)) {
    const live = cm.sus.map((s, i) => ({ ...s, i })).filter((s) => !s.out);
    if (live.length === 1 || cm.evidence >= 3) run('case call ' + (live.sort((a, b) => b.pts - a.pts || a.i - b.i)[0].i + 1));
    else if (cm.dataLeft > 0) run('case data');
    else if (cm.seeLeft > 0 && !(cm.seeCost.cash > G.co.cash * 0.05)) run('case see');
    else if (cm.who.length) run('case ask ' + cm.who[0].id);
    else run('case call ' + (live.sort((a, b) => b.pts - a.pts || a.i - b.i)[0].i + 1));
  }
  const wall = G.crx && G.crx.wall;
  if (wall && !wall.done && Math.random() < 0.3) run('reorg');
  const f = G.f;
  const acts = [];
  let focus = G.focus.left;
  const use = (a) => {
    if (focus > 0) {
      acts.push(a);
      focus--;
    }
  };
  const rw = runwayWeeks(G);
  if (!G.p.launched && G.p.built >= G.p.need) use('launch');
  if (f.energy < 30) use('rest');
  if (f.energy < 18) use('rest');
  const hasEng = G.team.some((e) => e.role === 'eng') || (G.cof && G.cof.role === 'tech');
  // who is it for?
  const mk = G.mk;
  const known = mk.segs.filter((x) => x.talks >= 3 && x.read != null).sort((a, b) => b.read - a.read);
  if (!(mk.cd > G.week)) {
    const cur = primary(G);
    if (!cur && known.length >= 4) run('target ' + known[0].i);
    else if (cur && known[0] && known[0] !== cur && known[0].talks >= 6 && known[0].read > (cur.read ?? 0) + 9) run('target ' + known[0].i);
  }
  // crossing the chasm: learn the next segment, build what it needs, then expand into it
  const nxt = G.p.launched && adoptF(G) < 0.9 ? mk.segs.filter((x) => !mk.served.includes(x.i)).sort((a, b) => (b.read ?? 30) - (a.read ?? 30))[0] : null;
  if (nxt && !process.env.NOCHASM) {
    const need = nxt.wants.filter((w, i) => nxt.kw[i] && !G.p.shipped.includes(w));
    if (nxt.talks >= 3 && !nxt.kw.includes(false) && !need.length && !(mk.cd > G.week)) run('target add ' + nxt.i);
    else if (need.length) {
      const ids = need.map((w) => G.p.backlog.find((f) => f.n === w)).filter(Boolean).map((f) => f.id);
      if (ids.length && !ids.includes(G.p.cur)) run('build ' + ids.join(' '));
    }
  }
  const talkCmd = () => {
    const cur = primary(G);
    if (!cur) return 'talk';
    if (nxt && !process.env.NOCHASM && (nxt.talks < 3 || nxt.kw.includes(false)) && nxt.talks < 14) return 'talk ' + nxt.i;
    const other = mk.segs.filter((x) => x !== cur).sort((a, b) => a.talks - b.talks)[0];
    return cur.talks >= 10 && other.talks < 6 && Math.random() < 0.4 ? 'talk ' + other.i : 'talk';
  };
  // inbox + experiments
  for (const it of (G.inbox || []).slice(0, 1)) if (Math.random() < 0.7) run('do ' + it.id), (focus = G.focus.left);
  if (G.p.launched && G.mk.exp.run.length === 0 && G.week % 2 === 0 && focus > 0 && rw > 12) {
    const o = run('exp');
    const m = G.mk.exp.menu;
    if (m.length) {
      const best = m.map((x, i) => ({ i, g: x.used ? -1 : x.gut })).sort((a, b) => b.g - a.g)[0];
      if (best.g > 0.35) run('exp ' + (best.i + 1)), (focus = G.focus.left);
    }
  }
  // free decisions
  if (!G.p.launched && f.skills.tech < 4 && !hasEng && !G.flags.contractWeeks) run('contract on');
  if (G.flags.contractWeeks && (hasEng && G.team.filter((e) => e.role === 'eng').length >= 1)) run('contract off');
  if (G.co.cash > 60000 && f.salary < f.living * 52) run('salary ' + Math.ceil((f.living * 52) / 1000) * 1000);
  // sector systems: keep stock ahead of demand, compute cheap, both sides liquid, compliance ahead of risk
  const cash = Math.max(0, G.co.cash) + (G.co.stage === 0 && !G.st.raised ? Math.max(0, f.savings) : 0);
  if (G.hw) {
    const h = G.hw;
    const stock = G.mx.cap;
    const onOrd = h.orders.reduce((a, o) => a + o.n, 0);
    const owed = h.orders.reduce((a, o) => a + (o.due || 0), 0); // balances due when runs land
    const free = Math.max(0, cash - owed);
    const burn = Math.max(0, netBurnW(G));
    const left = (spend) => (burn > 0 ? (free - spend) / burn : Infinity); // runway after paying for the run
    const built = G.p.built / G.p.need;
    // the biggest run under the budget that still leaves enough runway; 0 if even the minimum does not fit
    const order = (n, share, minWeeks, rush) => {
      n = Math.max(50, Math.ceil(n));
      const cost = (k) => unitCost(G, k) * k * (rush ? 1.3 : 1);
      while (n > 50 && (cost(n) > free * share || left(cost(n)) < minWeeks)) n = Math.floor(n * 0.8);
      if (cost(n) <= free * share && left(cost(n)) >= minWeeks) return run(`produce ${n}${rush ? ' rush' : ''}`), n;
      return 0;
    };
    if (!G.p.launched) {
      if (built >= 0.25 && h.pre.reduce((a, p) => a + p.n, 0) < 25 && focus > 1) use('preorder');
      if (built >= 0.45 && stock + onOrd < 50) order(60 + G.b.lois * 2, 0.5, 14, false);
    } else {
      const dem = Math.max(h.dem, 0.8);
      const back = h.back.reduce((a, b) => a + b.n, 0);
      if (stock + onOrd < dem * 10 + back) {
        const rush = stock < dem * 2 && (back > 0 || !onOrd) && free > 150000 && rw > 20;
        // waiting orders are revenue already won: cover them even when cash is tight
        if (!order(dem * (rw > 20 ? 14 : 10) + back - stock - onOrd, 0.5, 14, rush) && back > 0 && !onOrd) order(50, 0.8, 5, false);
      }
    }
  }
  if (G.ai && G.p.launched && G.b.cust > 20) {
    const a = G.ai;
    const use$ = G.b.cust * a.cpc;
    const want = Math.round((use$ * 0.6 * 0.75) / 100) * 100;
    if (rw > 20 && (want > a.res * 1.25 + 200 || (want < a.res * 0.6 && !a.resTo))) run('compute reserve ' + want);
    const gm = 1 - 0.06 - (a.res + Math.max(0, use$ - a.res / 0.6)) / Math.max(1, G.b.mrr);
    if (gm < 0.5 && G.week % 3 === 0) use('compute optimize');
  }
  if (G.mp) {
    const m = G.mp;
    const r = (m.sup * 8) / Math.max(G.b.cust, 20);
    const liq = r / (r + 0.5);
    if (!G.p.launched) {
      if (G.p.built / G.p.need >= 0.3 && m.sup < 8) use('supply');
    } else if (liq < 0.66) {
      if (cash > 120000) run('supply ' + Math.round(Math.min(cash * 0.03, Math.max(3000, G.b.mrr * 0.25))));
      else use('supply');
    }
  }
  if (G.ft && G.p.launched) {
    const t = G.ft;
    const gap = t.risk - t.comp;
    if (gap > -6) {
      const cpp = 1500 * Math.sqrt(1 + G.b.cust / 2000);
      const amt = Math.round(cpp * (gap + 12));
      if (cash > amt * 8 && cash > 150000) run('comply ' + amt);
      else use('comply');
    }
  }
  // candidates
  for (const c of G.cands.slice()) {
    if (rw > 26 || (G.co.stage === 0 && c.role === 'eng' && !hasEng)) {
      if (c.interviewed || focus === 0) {
        if (!c.seen.includes('toxic') && !c.seen.includes('coaster') && c.shown >= 5) run(`offer ${c.id}`);
      } else use(`interview ${c.id}`);
    }
  }
  // fundraising
  if (G.raise) {
    const r = G.raise;
    const sheets = r.list.filter((e) => e.status === 'sheet');
    if (sheets.length && !r.closing) run(`accept ${sheets[0].id}`);
    const open = r.list.filter((e) => e.status === 'open' && !(e.retryAt > G.week));
    for (const e of open) use(`pitch ${e.id}`);
    if (ROUNDS[r.type].safe && r.got > 0 && !open.length && !r.list.some((e) => e.status === 'waiting')) run('raise close');
    if (G.week - r.started > 24 && !r.closing && !sheets.length) run('raise cancel');
  } else if (!(G.flags.raiseCooldown > G.week)) {
    const av = availableRounds(G);
    let best = null;
    for (const k of av) if (traction(G, k) >= 50) best = k;
    if (!best && rw < 30 && av.length && traction(G, av[0]) > 42) best = av[0];
    if (best && (rw < 60 || G.co.stage === 0)) run(`raise ${best}`);
  }
  if (!G.p.launched) {
    if (G.p.built < G.p.need) {
      if (G.p.interviews < 16) use(talkCmd());
      if (G.p.interviews < 8) use(talkCmd());
      if (G.co.stage <= 1 && !G.flags.accel && !G.flags.accelDone && !(G.flags.applied > G.week) && !(G.flags.accelRetry > G.week) && G.week > 3) use('apply');
      while (focus > 0) use(f.skills.tech >= 4 ? 'code' : G.p.interviews < 20 ? talkCmd() : 'sell');
    }
  } else {
    // roadmap
    if (G.p.cur == null && G.p.backlog.length) {
      const cur = primary(G);
      const val = (x) => ((x.known ? x.est : 4.5) + (cur && cur.wants.includes(x.n) && cur.kw[cur.wants.indexOf(x.n)] ? 14 : 0)) / x.cost;
      const b = G.p.backlog.slice().sort((a, c) => val(c) - val(a));
      if (G.p.debt > 45) run('build refactor');
      else run('build ' + b.slice(0, 2).map((x) => x.id).join(' '));
    }
    if (G.p.cur === 'refactor' && G.p.debt < 15) run('build ' + (G.p.backlog[0] ? G.p.backlog[0].id : 'polish'));
    if (G.p.backlog.some((x) => x.known < 2) || G.week % 4 === 0 || (primary(G) && primary(G).kw.includes(false)) || (nxt && (nxt.talks < 3 || nxt.kw.includes(false)))) use(talkCmd());
    // raise in steps of at most 20% for everyone; a bigger gap goes to new customers only and the base is moved up later
    if (primary(G) && primary(G).kp && Math.abs(G.b.price / refPrice(G) - 0.95) > 0.2 && G.week % 6 === 0) {
      const want = Math.max(1, Math.round(refPrice(G) * 0.95));
      if (want < G.b.price) run('price ' + want + ' confirm');
      else if (want > G.b.price * 1.45) run('price ' + want + ' new');
      else run('price ' + Math.round(Math.min(want, G.b.price * 1.2)) + ' all');
    }
    if (G.b.gf && G.week - (G.b.gf.at || 0) >= 26 && G.week % 6 === 3) run('price migrate confirm');
    if (G.week > 230 && G.b.mrr >= 15000 && !G.flags.banker && Math.random() < 0.03) run('banker confirm');
    // hiring plan
    const heads = G.team.length;
    const payroll = costs(G).total;
    if (rw > 40 && G.cands.length === 0 && heads < 6 && G.co.cash > 150000) {
      const engs = G.team.filter((e) => e.role === 'eng').length;
      const want = engs < 2 ? 'eng' : !G.team.some((e) => e.role === 'marketing') ? 'marketing' : !G.team.some((e) => e.role === 'support') && G.b.mrr > 8000 ? 'support' : G.co.sector === 'enterprise' ? 'sales' : 'eng';
      use('recruit ' + want);
    }
    if (rw > 50 && (G.co.stage >= 2 || heads >= 6) && G.pend.filter((p) => p.k === 'hire').length === 0 && G.co.cash > 400000) {
      const budget = G.co.cash / 40 - payroll; // weekly headroom
      const n = Math.floor(budget / 3200);
      if (n >= 1) {
        const k = Math.min(n, 2 + G.co.stage * 4);
        const mix = G.co.sector === 'enterprise' ? ['sales', 'eng', 'sales', 'support', 'marketing'] : ['eng', 'marketing', 'eng', 'support', 'marketing', 'sales'];
        for (let i = 0; i < k; i++) run(`hire 1 ${mix[(heads + i) % mix.length]}`);
      }
    }
    for (const [d, ex] of [['eng', 'cto'], ['sales', 'vpsales'], ['marketing', 'cmo'], ['support', 'coo']]) {
      const n = G.team.filter((e) => ({ eng: ['eng', 'design'], sales: ['sales'], marketing: ['marketing'], support: ['support', 'ops'] })[d].includes(e.role)).length;
      if (n >= 7 && !G.team.some((e) => e.role === ex) && !G.cands.some((c) => c.role === ex) && G.co.stage >= 2) use('recruit ' + ex);
    }
    if (G.co.stage >= 5 && !G.team.some((e) => e.role === 'cfo') && !G.cands.some((c) => c.role === 'cfo')) use('recruit cfo');
    if (G.co.stage >= 5 && G.b.mrr * 12 >= 80e6 && G.team.some((e) => e.role === 'cfo') && !G.flags.ipoPrep) run('ipo');
    // ads
    const fr = G.p.fitRead || 0;
    const wantAds = fr > 52 && rw > 30 ? Math.round(Math.max(0, G.co.cash) / 90 / 100) * 100 : 0;
    if (Math.abs(wantAds - G.b.ads) > Math.max(200, G.b.ads * 0.3)) run('ads ' + wantAds);
    if (rw < 12 && G.b.ads > 0) run('ads 0');
    if (rw < 8 && G.team.length > 3 && !G.raise) run('layoff ' + Math.ceil(G.team.length / 3));
    if (fr < 38 && G.week - G.p.launchWeek > 30 && !(G.flags.pivotCd > G.week) && G.p.fit >= G.p.fitCap - 5) run('pivot confirm');
    if (G.flags.canRelaunch) use('launch');
    if (f.skills.tech >= 5 && !hasEng && G.p.cur != null) use('code'), use('code');
    // named deals: unblock what can be unblocked, then work the closest ones
    if (G.dl && !process.env.NODEALS) {
      let worked = 0;
      for (const d of G.dl.list.slice().sort((a, b) => b.stage - a.stage || a.due - b.due)) {
        const b = d.blk;
        const blocked = b.t && !b.ok && b.known;
        if (blocked && b.t === 'feat' && d.stage === 2 && !d.prom) {
          run(`deal ${d.id} promise`);
          const ft = G.p.backlog.find((x) => x.n === b.f);
          if (ft) run(`build ${ft.id}${typeof G.p.cur === 'number' && G.p.cur !== ft.id ? ' ' + G.p.cur : ''}`);
        } else if (blocked && ['price', 'rival', 'timing'].includes(b.t) && !d.disc && (d.due - G.week <= 2 || b.t === 'timing')) run(`deal ${d.id} discount`);
        if (worked < 2 && (!ownerOf(G, d) || d.ask >= G.week)) use(`work ${d.id}`), worked++;
      }
    }
    while (focus > 0) use(G.co.sector === 'enterprise' || f.skills.sales >= 5 ? (focus % 2 ? 'sell' : 'market') : focus % 2 ? 'market' : G.team.filter((e) => e.role === 'eng').length < 3 && f.skills.tech >= 5 ? 'code' : 'sell');
  }
  run(acts.join(', ') + (acts.length ? ', ' : '') + 'end');
}

function playRun(sector, bg, cof, log, maxWeeks = 520) {
  const P = { profile: newProfile('bot'), G: null };
  const world = mkWorld();
  exec(P, `start ${sector} ${bg} ${cof ? 'cofounder' : 'solo'} BotCo`, world);
  let guard = 0;
  while (P.G && !P.G.over && P.G.week < maxWeeks && guard++ < maxWeeks * 3) botWeek(P, world, log);
  return P;
}

const args = process.argv.slice(2);
const isMain = import.meta.url === 'file://' + process.argv[1];
if (!isMain) {
  // imported as a library
} else if (args[0] === 'fuzz') {
  const N = parseInt(args[1] || '30', 10);
  const CMDS = ['code', 'talk', 'sell', 'market', 'support', 'network', 'rest', 'launch', 'apply', 'recruit eng', 'recruit sales', 'recruit marketing', 'recruit cto', 'recruit cfo', 'interview 1', 'interview 3', 'offer 1', 'offer 2', 'offer 3 100 1', 'offer 5', '1on1 1', '1on1 4', 'allhands', 'pitch 1', 'pitch 3', 'pitch 13', 'pitch 22', 'pitch 25', 'deck', 'build 1', 'build 2 3', 'build refactor', 'build polish', 'mode ship', 'mode craft', 'price 99', 'price 300', 'price 40 confirm', 'price 500 confirm', 'price 400 new', 'price 350 all', 'price 900 new', 'price migrate', 'price migrate confirm', 'price 120 all', 'ads 2000', 'ads 0', 'salary 90', 'fire 1', 'layoff 2', 'hire 3 eng', 'hire 2 sales', 'raise', 'raise angel', 'raise preseed', 'raise seed', 'raise a', 'raise b 30m', 'raise c', 'raise d', 'raise cancel', 'accept', 'accept 13', 'negotiate 13 valuation', 'contract on', 'contract off', 'crunch on', 'office on', 'pivot confirm', 'expand', 'ipo', 'status', 'team', 'cands', 'roadmap', 'finance', 'cap', 'rivals', 'goals', 'log', 'actions', 'legacy', 'choose 1', 'choose 2', 'choose 3', 'end', 'end', 'end', 'end', 'end', 'end', 'help', 'rank', 'feed', 'say hi', 'buy nestegg', 'code x3', 'xyzzy', 'segments', 'target 1', 'target 3', 'target add 2', 'target add 4', 'target all', 'talk 2', 'talk 5', 'talk 9', 'exp', 'exp 1', 'exp 2', 'exp 3', 'inbox', 'do 1', 'do 2', 'do 3', 'do', 'do 5', 'skip 1', 'why', 'why', 'banker', 'banker confirm', 'acquire', 'acquire 1 confirm', 'partner bob', 'dm bob hi', 'look bob', 'say hi, there', 'buy headstart', 'motion sales', 'motion product', 'motion community', 'motion', 'unlocks', 'target drop 2', 'target drop 1', 'target drop', 'deals', 'deals', 'work 1', 'work 2', 'work 3', 'work 9', 'work', 'deal 1 discount', 'deal 2 promise', 'deal 1 promise', 'deal 3 drop', 'deal 2 refer bob', 'deal 1 refer', 'deal 1', 'deal', 'discount 2', 'promise 3', 'drop 4', 'refer 1 bob', 'demo 1', 'pipeline', 'again', 'produce', 'produce 50', 'produce 500', 'produce 2000 rush', 'produce 10', 'produce abc', 'stock', 'preorder', 'compute', 'compute reserve 2000', 'compute reserve 0', 'compute reserve', 'compute optimize', 'compute bogus', 'supply', 'supply 5000', 'supply -3', 'take 20%', 'take rate 8', 'take 1', 'take', 'take 45', 'comply', 'comply 20000', 'comply x', 'risk', 'help sector', 'leavers', 'leavers', 'leaks', 'plug 1', 'plug 2', 'plug 9', 'plug x', 'fix 1', 'retention', 'handover', 'handover confirm', 'companies', 'career', 'switch 1', 'switch 2', 'switch fuzz', 'switch', 'fund 10000', 'fund 2 5k', 'fund', 'fund x y', 'ambitions', 'networth', 'angel', 'angel 1 50000', 'angel 2 1m', 'angel x', 'angel 3', 'crisis', 'crisis', 'crisis annual', 'crisis ship', 'crisis match', 'crisis buy', 'crisis concede', 'crisis hold', 'crisis own', 'crisis freeze', 'crisis quiet', 'crisis cut', 'crisis offense', 'crisis bridge', 'crisis ride', 'crisis counter', 'crisis top', 'crisis mission', 'crisis let', 'crisis build', 'crisis discount', 'crisis fly', 'crisis firm', 'crisis settle', 'crisis self', 'crisis pass', 'crisis switch', 'crisis eat', 'crisis spot', 'crisis redesign', 'crisis take', 'crisis protect', 'crisis crack', 'crisis adapt', 'crisis buyads', 'crisis wait', 'crisis bogus', 'reorg', 'reorg', 'execs', 'order cto speed', 'order cto craft', 'order vpsales hunt', 'order cmo brand', 'order coo costs', 'order cfo books', 'rival', 'rival poach', 'rival poach confirm', 'rival switch', 'rival switch confirm', 'rival compare', 'rival compare confirm', 'rival bogus', 'case', 'cases', 'case ask 1', 'case ask 4', 'case ask 7', 'case ask bob', 'case ask', 'case data', 'case data', 'case see', 'case see', 'case call 1', 'case call 2', 'case call 3', 'case call 4', 'case call 9', 'case call', 'case drop', 'case bogus'];
  let crashes = 0, steps = 0;
  for (let i = 0; i < N; i++) {
    const P = { profile: newProfile('fuzz'), G: null };
    P.profile.perks.push('fintech', 'hardware'); // the unlockable sectors run their own systems
    const world = mkWorld();
    const secs = Object.keys(SECTORS);
    const bgs = Object.keys(BACKGROUNDS).filter((k) => !BACKGROUNDS[k].locked);
    exec(P, `start ${secs[R(secs.length)]} ${bgs[R(bgs.length)]} ${R(2) ? 'solo' : 'cofounder'} Fuzz Co`, world);
    for (let s = 0; s < 1500; s++) {
      let c = CMDS[R(CMDS.length)];
      if ((P.G && P.G.over) || (!P.G && Math.random() < 0.3)) {
        exec(P, `start ${secs[R(secs.length)]} ${bgs[R(bgs.length)]} solo Fuzz ${s}`, world);
        continue;
      }
      // bias: resolve events, use real ids
      if (P.G && P.G.evq.length && Math.random() < 0.8) c = 'choose ' + (1 + R(4));
      if (P.G && P.G.cands.length && Math.random() < 0.15) c = (R(2) ? 'offer ' : 'interview ') + P.G.cands[R(P.G.cands.length)].id;
      if (P.G && P.G.raise && Math.random() < 0.25) c = 'pitch ' + P.G.raise.list[R(P.G.raise.list.length)].id;
      if (P.G && P.G.dl && P.G.dl.list.length && Math.random() < 0.12) c = ['work ', 'work ', 'work ', 'deal promise ', 'discount ', 'drop '][R(6)].replace('deal promise ', 'promise ') + P.G.dl.list[R(P.G.dl.list.length)].id;
      if (P.G && P.G.raise && Math.random() < 0.1) c = 'accept ' + P.G.raise.list[R(P.G.raise.list.length)].id;
      try {
        const o = exec(P, c, world);
        steps++;
        if (/undefined|NaN|\[object/.test(o)) {
          console.log(`BAD OUTPUT run ${i} step ${s} cmd '${c}':\n${o.split('\n').filter((l) => /undefined|NaN|\[object/.test(l)).slice(0, 3).join('\n')}`);
          crashes++;
          if (crashes > 12) process.exit(1);
        }
        const G = P.G;
        if (G && (isNaN(G.co.cash) || isNaN(G.b.mrr) || isNaN(G.cap.founder) || isNaN(G.f.energy) || isNaN(G.p.fit))) {
          console.log(`NaN STATE run ${i} step ${s} cmd '${c}'`, { cash: G.co.cash, mrr: G.b.mrr, f: G.cap.founder, e: G.f.energy, fit: G.p.fit });
          process.exit(1);
        }
      } catch (err) {
        crashes++;
        console.log(`CRASH run ${i} step ${s} cmd '${c}': ${err.stack.split('\n').slice(0, 4).join('\n')}`);
        if (crashes > 12) process.exit(1);
      }
    }
  }
  console.log(`fuzz done: ${steps} steps, ${crashes} problems`);
} else if (args[0] === 'career') {
  // the bot builds real companies; in between, random career moves (handover, switch, fund, found again, chairman weeks)
  const N = parseInt(args[1] || '6', 10);
  const CC = ['handover confirm', 'handover', 'companies', 'switch 1', 'switch 2', 'switch 3', 'fund 50000', 'fund 2 1m', 'ambitions', 'end', 'end', 'status', 'raise cancel', 'choose 1', 'choose 2', 'angel', 'angel 1 100k', 'angel 2 250000', 'angel 3 2m', 'angel 4 50k'];
  let problems = 0, steps = 0, handed = 0, founded = 0, maxSide = 0;
  const quiet = console.log;
  for (let i = 0; i < N; i++) {
    const P = { profile: newProfile('career'), G: null };
    P.profile.perks.push('fintech', 'hardware');
    const world = mkWorld();
    const secs = Object.keys(SECTORS);
    const bgs = Object.keys(BACKGROUNDS).filter((k) => !BACKGROUNDS[k].locked);
    const found = () => (founded++, exec(P, `start ${secs[R(secs.length)]} ${bgs[R(bgs.length)]} ${R(2) ? 'solo' : 'cofounder'} Co${founded}`, world));
    found();
    for (let s = 0; s < 420; s++) {
      try {
        let o = '';
        const live = P.G && !P.G.over;
        if (!live && Math.random() < 0.25) o = found();
        else if (live && Math.random() < 0.78) { console.log = () => {}; botWeek(P, world, false); console.log = quiet; }
        else o = exec(P, CC[R(CC.length)], world);
        steps++;
        if (/undefined|NaN|\[object/.test(o)) { problems++; console.log(`BAD OUTPUT run ${i} step ${s}:\n${o.split('\n').filter((l) => /undefined|NaN|\[object/.test(l)).slice(0, 3).join('\n')}`); }
        for (const g of [P.G, ...(P.side || [])].filter(Boolean)) if (isNaN(g.co.cash) || isNaN(g.b.mrr) || isNaN(g.cap.founder) || isNaN(g.f.energy) || isNaN(g.f.savings)) { problems++; console.log(`NaN STATE run ${i} step ${s} ${g.co.name}`); }
        if (isNaN(P.profile.career.wealth) || P.profile.career.wealth < 0) { problems++; console.log(`BAD WEALTH run ${i} step ${s}: ${P.profile.career.wealth}`); }
        maxSide = Math.max(maxSide, (P.side || []).filter((x) => !x.over).length);
        if (problems > 12) process.exit(1);
      } catch (err) {
        console.log = quiet;
        problems++;
        console.log(`CRASH run ${i} step ${s}: ${err.stack.split('\n').slice(0, 5).join('\n')}`);
        if (problems > 12) process.exit(1);
      }
    }
    handed += P.profile.career.handed || 0;
    console.log(`  career ${i}: year ${Math.floor(P.profile.career.week / 52) + 1}, founded ${(P.profile.runs || []).length + [P.G, ...(P.side || [])].filter((g) => g && !g.over).length}, handed over ${P.profile.career.handed || 0}, alive ${[P.G, ...(P.side || [])].filter((g) => g && !g.over).map((g) => `${g.co.name} $${Math.round(g.b.mrr / 1000)}k${g.auto ? ' (CEO)' : ''}`).join(', ') || 'none'}, own money $${Math.round(P.profile.career.wealth / 1000)}k, ambitions ${Object.values(P.profile.career.amb).reduce((a, b) => a + b, 0)}`);
  }
  console.log(`career fuzz done: ${steps} steps, ${handed} handovers, up to ${maxSide} CEO-run at once, ${problems} problems`);
} else if (args[0] === 'watch') {
  const P = playRun(args[1] || 'saas', args[2] || 'engineer', true, true, parseInt(args[3] || '60', 10));
} else {
  const N = parseInt(args[0] || '40', 10);
  const secs = args[1] && args[1] !== 'mix' ? [args[1]] : Object.keys(SECTORS).filter((k) => !SECTORS[k].locked);
  const bgs = args[2] && args[2] !== 'mix' ? [args[2]] : Object.keys(BACKGROUNDS).filter((k) => !BACKGROUNDS[k].locked);
  const res = [];
  for (let i = 0; i < N; i++) {
    const sector = secs[i % secs.length], bg = bgs[R(bgs.length)], cof = Math.random() < 0.6;
    const P = playRun(sector, bg, cof, false);
    const G = P.G;
    res.push({ sector, bg, cof, week: G.week, outcome: G.over ? G.over.outcome : 'alive', stage: G.co.stage, peakMrr: G.st.peakMrr, peakVal: G.st.peakVal, net: G.over ? G.over.netWorth : 0, lp: G.over ? G.over.lp : 0, fit: G.p.fit, cap: G.p.fitCap, launchWeek: G.p.launchWeek, own: G.cap.founder, team: G.st.peakTeam });
  }
  const by = (k) => res.reduce((a, r) => ((a[r[k]] = (a[r[k]] || 0) + 1), a), {});
  const med = (xs) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  console.log('outcomes', by('outcome'));
  console.log('stage reached', by('stage'));
  console.log('median weeks', med(res.map((r) => r.week)), 'median peak MRR', money(med(res.map((r) => r.peakMrr))), 'median LP', med(res.map((r) => r.lp)), 'median launch wk', med(res.map((r) => r.launchWeek || 999)));
  for (const s of secs) {
    const rs = res.filter((r) => r.sector === s);
    console.log(s.padEnd(12), 'n', rs.length, 'medWk', med(rs.map((r) => r.week)), 'medPeakMRR', money(med(rs.map((r) => r.peakMrr))), 'maxPeakMRR', money(Math.max(...rs.map((r) => r.peakMrr))), 'stages', JSON.stringify(rs.reduce((a, r) => ((a[r.stage] = (a[r.stage] || 0) + 1), a), {})), 'out', JSON.stringify(rs.reduce((a, r) => ((a[r.outcome] = (a[r.outcome] || 0) + 1), a), {})));
  }
  const top = res.slice().sort((a, b) => b.peakMrr - a.peakMrr).slice(0, 5);
  for (const r of top) console.log('top', r.sector, r.bg, 'wk', r.week, r.outcome, 'stage', r.stage, 'peakMRR', money(r.peakMrr), 'peakVal', money(r.peakVal), 'net', money(r.net), 'own', r.own.toFixed(1), 'team', r.team, 'fit', r.fit.toFixed(0) + '/' + r.cap);
}
