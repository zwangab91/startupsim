#!/usr/bin/env node
// DEFAULT ALIVE — terminal client + shared multiplayer world (file-backed).
// Usage: ./play <founder-name> <commands...>     e.g.  ./play ada talk, code x2, end
//
// World settings live in <world>/config.json:
//   { "tick": 20 }   real-time world: one game week per 20 seconds (0 = untimed, for solo play)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec, newProfile, summary, splitInput, deliver } from './src/engine.js';
import { MILESTONES, SIDE_MILESTONES } from './src/data.js';
import { money } from './src/util.js';

const ROOT = process.env.DA_WORLD || path.join(path.dirname(fileURLToPath(import.meta.url)), 'world');
for (const d of ['players', 'sum', 'mail']) fs.mkdirSync(path.join(ROOT, d), { recursive: true });
const F = {
  player: (n) => path.join(ROOT, 'players', n + '.json'),
  lock: (n) => path.join(ROOT, 'players', n + '.lock'),
  sum: (n) => path.join(ROOT, 'sum', n + '.json'),
  mail: (n) => path.join(ROOT, 'mail', n + '.jsonl'),
  feed: path.join(ROOT, 'feed.jsonl'),
  hall: path.join(ROOT, 'hall.jsonl'),
  sessions: path.join(ROOT, 'sessions.jsonl'),
  config: path.join(ROOT, 'config.json'),
  clock: path.join(ROOT, 'clock.json'),
  firsts: path.join(ROOT, 'firsts.json'),
  show: path.join(ROOT, 'showcase.json'),
  eco: path.join(ROOT, 'ecosystem.json'),
};
const readJson = (f, d) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return d;
  }
};
const readLines = (f) => {
  try {
    return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};
const append = (f, obj) => fs.appendFileSync(f, JSON.stringify(obj) + '\n');
const writeJson = (f, obj) => {
  const tmp = f + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, f);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

let CFG = readJson(F.config, null);
if (!CFG) {
  CFG = { tick: Math.max(0, Number(process.env.DA_TICK || 0)), created: Date.now() };
  writeJson(F.config, CFG);
}
const TICK = Math.max(0, Number(CFG.tick) || 0) * 1000;
const NOTE = TICK
  ? `⏱  This world runs in real time: one week every ${TICK / 1000} seconds, for everyone. 'end' locks in your week and returns when Monday arrives (at most 4 weeks per command line). Everything else is instant.`
  : null;

const argv = process.argv.slice(2);
if (argv.length < 1 || argv[0] === '--help' || argv[0] === '-h') {
  console.log(`DEFAULT ALIVE — a startup founder simulator.

  ./play <your-name>                 show your dashboard (or start menu)
  ./play <your-name> <commands>      e.g.  ./play ada talk, code x2, end
  ./play <your-name> help            the manual
  ./play <your-name> logoff          end your session

Your name is your account: progress, legacy points and unlocks persist under it.
Other founders share this world — see 'rank' and 'feed', talk with 'say <msg>'.${NOTE ? '\n\n' + NOTE : ''}`);
  process.exit(0);
}
const name = argv[0].toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16);
if (!name) {
  console.error('Pick a founder name (letters/digits).');
  process.exit(1);
}
const input = argv.slice(1).join(' ').trim();

// ── one command line at a time per founder (parallel invocations queue up)
let locked = false;
function lockIsStale() {
  const dir = F.lock(name);
  try {
    const pid = Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8'));
    try {
      process.kill(pid, 0);
      return false;
    } catch (e) {
      return e.code === 'ESRCH';
    }
  } catch {
    try {
      return Date.now() - fs.statSync(dir).mtimeMs > 5000;
    } catch {
      return false;
    }
  }
}
async function lock() {
  const t0 = Date.now();
  for (;;) {
    try {
      fs.mkdirSync(F.lock(name));
      fs.writeFileSync(path.join(F.lock(name), 'pid'), String(process.pid));
      locked = true;
      return;
    } catch {
      if (lockIsStale()) {
        try {
          fs.rmSync(F.lock(name), { recursive: true, force: true });
        } catch {}
        continue;
      }
      if (Date.now() - t0 > 300e3) {
        console.error('Another command for this founder is still running. Try again in a moment.');
        process.exit(1);
      }
      await sleep(150);
    }
  }
}
function unlock() {
  if (!locked) return;
  locked = false;
  try {
    fs.rmSync(F.lock(name), { recursive: true, force: true });
  } catch {}
}
process.on('exit', unlock);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(130));
await lock();

let P = readJson(F.player(name), null);
if (!P) P = { profile: newProfile(name), G: null, meta: { feedSeen: 0, sessions: 0, firstSeen: Date.now() } };
P.meta = P.meta || { feedSeen: 0 };
const now = Date.now();
append(F.sessions, { p: name, t: now, c: input.slice(0, 80) || 'status' });

// session bookkeeping: a gap of 20+ min (or an explicit logoff) starts a new session
if (!P.meta.sessionStart || P.meta.loggedOff || now - (P.meta.lastSeen || 0) > 20 * 60e3) {
  P.meta.sessionStart = now;
  P.meta.sessions = (P.meta.sessions || 0) + 1;
  P.meta.loggedOff = false;
  P.meta.cmds = 0;
}
P.meta.lastSeen = now;
P.meta.cmds = (P.meta.cmds || 0) + 1;

function allSums() {
  const out = [];
  for (const f of fs.readdirSync(path.join(ROOT, 'sum'))) {
    const s = readJson(path.join(ROOT, 'sum', f), null);
    if (s) out.push(s);
  }
  return out;
}
const SECT = { saas: 'B2B SaaS', enterprise: 'Enterprise', consumer: 'Consumer', marketplace: 'Marketplace', ai: 'AI Tools', fintech: 'Fintech', hardware: 'Hardware' };

// ── the shared economy: one funding climate for everyone, advancing with the world clock
function mulberry(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function sharedClimate() {
  if (!TICK) return undefined;
  let c = readJson(F.clock, null);
  if (!c) {
    c = { epoch: Date.now(), seed: (Math.random() * 2 ** 31) | 0, w: 0, v: 0.05 };
    writeJson(F.clock, c);
  }
  const ww = Math.floor((Date.now() - c.epoch) / TICK);
  if (ww > c.w) {
    let v = c.v;
    for (let w = c.w + 1; w <= ww; w++) {
      const r = mulberry(c.seed + w * 7919);
      const g = Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
      v = Math.max(-1, Math.min(1, v + g * 0.06 - v * 0.015));
      if (r() < 0.02 && ww - w < 3) {
        const down = r() < 0.55;
        v = Math.max(-1, Math.min(1, v + (down ? -(0.4 + r() * 0.3) : 0.3 + r() * 0.3)));
        append(F.feed, { kind: 'news', p: '', t: Date.now(), text: down ? '📉 MARKETS: a famous unicorn implodes and VCs freeze. Funding just got harder for everyone.' : '📈 MARKETS: a blockbuster IPO reopens the window. Term sheets are flying again.' });
      }
    }
    c.w = ww;
    c.v = v;
    writeJson(F.clock, c);
  }
  return c.v;
}

// ── Founder Showcase: every 12 world weeks the fastest-growing live company wins cash and press
const SHOW_EVERY = 12;
const showScore = (s) => (s.mrr - (s.mrr8 || 0)) / Math.max(s.mrr8 || 0, 2000);
const showField = () => allSums().filter((s) => s.co && !s.over && s.launched && s.mrr > 0 && Date.now() - (s.t || 0) < Math.max(10 * 60e3, 30 * TICK)).sort((a, b) => showScore(b) - showScore(a));
function worldWeek() {
  const c = TICK ? readJson(F.clock, null) : null;
  return c ? Math.floor((Date.now() - c.epoch) / TICK) : null;
}
function showcase() {
  const ww = worldWeek();
  if (ww == null) return;
  const round = Math.floor(ww / SHOW_EVERY);
  const st = readJson(F.show, { round: 0 });
  if (round <= st.round) return;
  writeJson(F.show, { round, champ: st.champ || null }); // claim the round first so two players can't both judge it
  // last round's winner sits on the jury this time, so the prize moves around
  let field = showField();
  if (field.filter((s) => s.player !== st.champ).length >= 2) field = field.filter((s) => s.player !== st.champ);
  if (field.length < 2) return;
  writeJson(F.show, { round, champ: field[0].player });
  const g = (s) => Math.round(showScore(s) * 100);
  field.forEach((s, i) => append(F.mail(s.player), { from: 'showcase', kind: 'showcase', t: Date.now(), round, place: i + 1, of: field.length, growth: g(s), every: SHOW_EVERY }));
  append(F.feed, { kind: 'news', p: '', t: Date.now(), text: `🎤 FOUNDER SHOWCASE #${round}: ${field.slice(0, 3).map((s, i) => `${i + 1}. ${s.co} (${s.player}) ${g(s) >= 0 ? '+' : ''}${g(s)}%`).join(' · ')} — 8-week MRR growth. Winner takes $20k and the press.` });
}
// The scene: every live company's revenue added up. When it crosses a line, every founder in the world benefits —
// a reason to send each other deals, partnerships and advice.
const ECO = [[25e3, 2], [100e3, 3], [400e3, 4], [1.5e6, 5], [5e6, 6], [20e6, 8]];
const ecoTotal = () => allSums().filter((s) => s.co && !s.over).reduce((a, s) => a + (s.mrr || 0), 0);
function ecosystem() {
  if (!TICK) return;
  const st = readJson(F.eco, { level: 0 });
  const next = ECO[st.level];
  const live = allSums().filter((s) => s.co && !s.over);
  if (!next || live.length < 2 || ecoTotal() < next[0]) return;
  writeJson(F.eco, { level: st.level + 1 }); // claim first
  for (const s of live) append(F.mail(s.player), { from: 'ecosystem', kind: 'eco', t: Date.now(), total: next[0], lp: next[1], n: live.length });
  append(F.feed, { kind: 'news', p: '', t: Date.now(), text: `🌍 THE SCENE passes ${money(next[0])} in combined MRR across ${live.length} companies — press, talent and investors pour in. Every founder gets +${next[1]} LP and a wave of attention.` });
}
function ecoLine() {
  if (!TICK) return null;
  const next = ECO[readJson(F.eco, { level: 0 }).level];
  if (!next) return null;
  return `🌍 The scene: ${money(ecoTotal())} combined MRR of ${money(next[0])} → when you all get there, every founder earns +${next[1]} LP and a wave of press ('partner' and 'deal <#> refer' help each other grow)`;
}
function showcaseLines() {
  const ww = worldWeek();
  if (ww == null) return [];
  const left = SHOW_EVERY - (ww % SHOW_EVERY);
  const champ = readJson(F.show, {}).champ;
  let field = showField();
  const jury = field.filter((s) => s.player !== champ).length >= 2 ? field.find((s) => s.player === champ) : null;
  if (jury) field = field.filter((s) => s !== jury);
  const out = [`FOUNDER SHOWCASE — in ${left} week${left === 1 ? '' : 's'} · fastest 8-week MRR growth wins $20k, press and +3 LP${jury ? ` · ${jury.co} (${jury.player}) won last time and sits on the jury this round` : ''}`];
  field.slice(0, 6).forEach((s, i) => out.push(`  ${String(i + 1).padStart(2)}. ${s.co} (${s.player})${s.player === name ? ' ← you' : ''} · ${showScore(s) >= 0 ? '+' : ''}${Math.round(showScore(s) * 100)}% (MRR ${money(s.mrr8 || 0)} → ${money(s.mrr)})`));
  if (!field.length) out.push('  (no launched companies yet)');
  return out;
}

const world = {
  seed: () => (Math.floor(Math.random() * 2 ** 31) ^ now) | 0,
  clim: sharedClimate(),
  note: NOTE,
  others: () => allSums().filter((s) => s.player !== name && s.co && !s.over),
  nameTaken: (n) => allSums().some((s) => s.player !== name && s.co && !s.over && s.co.toLowerCase() === String(n).toLowerCase()),
  rank() {
    const sums = allSums();
    const live = sums.filter((s) => s.co && !s.over).sort((a, b) => b.val - a.val);
    const out = ['LEADERBOARD — live companies by valuation'];
    if (!live.length) out.push('  (no live companies)');
    live.forEach((s, i) => out.push(`  ${String(i + 1).padStart(2)}. ${s.co} (${s.player})${s.player === name ? ' ← you' : ''} · ${SECT[s.sector]}${s.seg ? ' → ' + s.seg : ''} · ${s.stage} · wk ${s.week} · MRR ${money(s.mrr)} · team ${s.team} · val ${money(s.val)}`));
    const fd = sums.slice().sort((a, b) => (b.nw || 0) - (a.nw || 0) || b.lpTotal - a.lpTotal);
    out.push(...showcaseLines());
    if (ecoLine()) out.push(ecoLine());
    out.push('FOUNDERS — by what the whole career is worth today (companies end; this list does not)');
    fd.forEach((s, i) => {
      const doing = [s.cos ? `${s.cos} compan${s.cos === 1 ? 'y' : 'ies'} alive${s.ceo ? ` (${s.ceo} under a CEO)` : ''}` : 'between companies', s.runs ? `${s.runs} finished` : '', s.bets ? `${s.bets} angel bet${s.bets === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
      out.push(`  ${String(i + 1).padStart(2)}. ${s.player}${s.player === name ? ' ← you' : ''} · net worth ${money(s.nw || 0)} · ${doing} · ${s.lpTotal} LP`);
    });
    out.push(`  'look <founder>' for a profile · 'dm <founder> <msg>' · 'partner <founder>' to propose co-marketing`);
    return out;
  },
  look(who) {
    const s = allSums().find((x) => x.player === who);
    if (!s) return [`No founder named '${who}'. ('rank' lists everyone)`];
    const out = [];
    if (!s.co) out.push(`${s.player} — between companies · ${s.lpTotal} LP lifetime · ${s.runs} finished`);
    else out.push(`${s.co} (${s.player}) — ${SECT[s.sector]}${s.seg ? ', selling to ' + s.seg : ''} · ${s.over ? 'ENDED: ' + s.over : s.stage + ', week ' + s.week} · MRR ${money(s.mrr)} · ${s.team} staff · valuation ${money(s.val)} · founder owns ${Math.round(s.own)}%`);
    const mine = readLines(F.feed).filter((x) => x.p === who).slice(-4);
    for (const it of mine) out.push(`   ${it.kind === 'chat' ? '💬 ' + it.text : it.text}`);
    return out;
  },
  send(to, obj) {
    if (to === name) return [`Talking to yourself is a founder tradition, but no.`];
    if (!fs.existsSync(F.player(to))) return [`No founder named '${to}' in this world. ('rank' lists everyone)`];
    append(F.mail(to), { from: name, t: Date.now(), ...obj });
    return null;
  },
  feed() {
    const all = readLines(F.feed);
    const out = ['FEED — startup news & founder chat (newest last)'];
    const start = Math.max(0, all.length - 18);
    for (let i = start; i < all.length; i++) {
      const it = all[i];
      const isNew = i >= (P.meta.feedSeen || 0) ? '•' : ' ';
      out.push(it.kind === 'chat' ? ` ${isNew} 💬 ${it.p}: ${it.text}` : ` ${isNew} ${it.text}`);
    }
    if (all.length === 0) out.push('  (quiet so far)');
    P.meta.feedSeen = all.length;
    P.meta.tickSeen = all.length;
    out.push(`  'say <message>' posts to the founder chat · 'dm <founder> <msg>' is private`);
    return out;
  },
  say(msg) {
    if (!msg) return [`Usage: say <message>`];
    append(F.feed, { kind: 'chat', p: name, text: msg.slice(0, 400), t: Date.now() });
    return [`💬 Posted to founder chat: “${msg.slice(0, 400)}”`];
  },
  hall() {
    const all = readLines(F.hall).sort((a, b) => b.netWorth - a.netWorth);
    const out = ['HALL OF FAME — every company that ever ended, by founder net worth'];
    if (!all.length) out.push('  (no finished companies yet — be the first)');
    all.slice(0, 15).forEach((h, i) => out.push(`  ${String(i + 1).padStart(2)}. ${h.co} (${h.player}) · ${SECT[h.sector]} · ${h.title} at week ${h.week} · peak MRR ${money(h.peakMrr)} · net worth ${money(h.netWorth)}`));
    return out;
  },
  line: null,
};

// world ticker for the dashboard: rank, new chat (shown once), latest news
function ticker() {
  // everyone else as of their last command; yourself as of this one
  const sums = allSums().map((s) => (s.player === name && P.G ? summary(P) : s)).filter((s) => s.co && !s.over);
  const all = readLines(F.feed);
  const parts = [];
  if (sums.length > 1 && P.G && !P.G.over) {
    const sorted = sums.sort((a, b) => b.val - a.val);
    const idx = sorted.findIndex((s) => s.player === name);
    if (idx >= 0) {
      const prev = P.meta.lastRank;
      let line = `🌐 #${idx + 1} of ${sorted.length} founders${prev && prev !== idx + 1 ? (prev > idx + 1 ? ' ▲' : ' ▼') : ''}`;
      if (idx > 0) line += ` · ahead: ${sorted[idx - 1].co} (${sorted[idx - 1].player}) ${money(sorted[idx - 1].val)}`;
      else if (sorted[1]) line += ` · chasing you: ${sorted[1].co} (${sorted[1].player}) ${money(sorted[1].val)}`;
      P.meta.lastRank = idx + 1;
      parts.push(line);
    }
  }
  const ww = worldWeek();
  if (ww != null && P.G && !P.G.over && P.G.p.launched && SHOW_EVERY - (ww % SHOW_EVERY) <= 4 && sums.length > 1) {
    const field = showField();
    const me = field.findIndex((s) => s.player === name);
    if (me >= 0) parts.push(`🎤 Founder Showcase in ${SHOW_EVERY - (ww % SHOW_EVERY)}w — you're #${me + 1} of ${field.length} on 8-week growth ('rank')`);
  }
  if (P.G && !P.G.over && P.G.week % 5 === 1 && sums.length > 1 && ecoLine()) parts.push(ecoLine());
  // other founders are a growth channel too
  if (P.G && !P.G.over && P.G.p.launched && P.G.week % 6 === 3 && !((P.G.flags.partnerUntil || 0) > P.G.week) && !((P.G.flags.partnerAsk || 0) > P.G.week)) {
    const o = sums.filter((s) => s.player !== name && s.launched).sort((a, b) => (b.cust || 0) - (a.cust || 0))[0];
    if (o) parts.push(`🤝 ${o.co} (${o.player}) has ${Math.round(o.cust || 0).toLocaleString()} ${o.sector === P.G.co.sector ? 'customers in your sector' : 'customers you could reach'} — 'partner ${o.player}' proposes co-marketing: if they accept you BOTH get extra leads for 10 weeks`);
  }
  const from = Math.max(P.meta.tickSeen || 0, all.length - 30);
  const fresh = all.slice(from).filter((x) => x.p !== name);
  const chats = fresh.filter((x) => x.kind === 'chat').slice(-2);
  const newsItems = fresh.filter((x) => x.kind !== 'chat').slice(-1);
  for (const n of newsItems) parts.push(`📰 ${n.text.slice(0, 110)}`);
  for (const c of chats) parts.push(`💬 ${c.p}: ${c.text.slice(0, 200)}`);
  P.meta.tickSeen = all.length;
  return parts.length ? parts.join('\n') : null;
}

function flush() {
  const t = Date.now();
  const items = [...((P.G && P.G.outbox) || []), ...(P.out || [])];
  for (const it of items) {
    if (it.kind === 'hall') append(F.hall, { ...it.entry, t });
    else if (it.kind === 'mail') fs.existsSync(F.player(it.to)) && append(F.mail(it.to), { from: name, t, ...it.obj });
    else append(F.feed, { kind: it.kind, p: name, text: `${it.text} (${name})`, t });
  }
  if (P.G) P.G.outbox = [];
  P.out = [];
}
// first founder in this world to reach a milestone gets bragging rights (+1 LP)
const FIRSTS = ['launch', 'mrr1k', 'pmf', 'mrr10k', 'mrr50k', 'arr1m', 'arr10m', 'arr100m', 'funded', 'seed', 'seriesa', 'seriesb', 'seriesc', 'team10', 'profit', 'unicorn', 'exp3'];
function worldFirsts() {
  const G = P.G;
  if (!G) return [];
  const mine = FIRSTS.filter((k) => G.miles[k] != null);
  if (!mine.length) return [];
  const firsts = readJson(F.firsts, {});
  const out = [];
  let changed = false;
  for (const k of mine) {
    if (firsts[k]) continue;
    const m = [...MILESTONES, ...SIDE_MILESTONES].find((x) => x.id === k);
    firsts[k] = { p: name, co: G.co.name, t: Date.now() };
    changed = true;
    P.profile.lp += 1;
    P.profile.lpTotal += 1;
    out.push(`🏁 WORLD FIRST — no founder in this world reached “${m.n}” before you. (+1 LP)`);
    append(F.feed, { kind: 'news', p: name, t: Date.now(), text: `🏁 WORLD FIRST: ${G.co.name} is first to “${m.n}” (${name})` });
  }
  if (changed) writeJson(F.firsts, firsts);
  return out;
}
function save() {
  delete P.halt;
  delete P.blocked;
  fs.writeFileSync(F.sum(name), JSON.stringify(summary(P)));
  writeJson(F.player(name), P);
}

const out = [];
const emit = (text) => {
  if (text == null || text === '') return;
  if (process.stdout.isTTY) console.log(text);
  else out.push(text);
};

// private messages & proposals from other founders
showcase();
ecosystem();
const mail = readLines(F.mail(name));
if (mail.length > (P.meta.mailSeen || 0)) {
  const lines = deliver(P, mail.slice(P.meta.mailSeen || 0));
  P.meta.mailSeen = mail.length;
  if (lines.length) emit(lines.join('\n'));
}

if (/^(logoff|logout|quit|exit|bye)$/i.test(input)) {
  const mins = Math.round((now - P.meta.sessionStart) / 60000);
  P.meta.loggedOff = true;
  append(F.sessions, { p: name, t: now, c: '__logoff__' });
  const G = P.G;
  let t = `Session over: ${mins} min, ${P.meta.cmds} commands.`;
  if (G && !G.over) t += `\n${G.co.name} is paused at week ${G.week}. It will be exactly as you left it — runway and all.`;
  t += `\nSee you next time, founder.`;
  emit(t);
} else {
  if (P.meta.sessions === 1 && P.meta.cmds === 1 && NOTE) emit(NOTE);
  const isEnd = (c) => /^(end|e|next|n)(\s+x\d+)?$/i.test(c);
  if (!TICK) {
    world.line = ticker();
    emit(exec(P, input, world));
    flush();
  } else {
    // real-time world: run the line command by command, pausing at each week boundary
    const cmds = [];
    const parts = splitInput(input);
    const isGo = (c) => /^(go|resume|continue)$/i.test(c);
    // 'go' runs whatever a decision interrupted last time
    const pend = P.meta.pend || [];
    if (!parts.every((c) => isGo(c) || /^(choose|c|ch)\b/i.test(c) || /^(status|s|st|why|deals|team|finance|roadmap|segments|inbox|rank|feed|help|actions|crisis|execs|case|cases|leaks|companies|career|goals|cap|rivals|cands|log)$/i.test(c))) {
      // a new line of actions replaces whatever was waiting behind a decision: say so, or it vanishes silently
      if (pend.length) emit(`(no longer waiting: ${pend.join(', ')} — this line replaces it)`);
      P.meta.pend = null;
    }
    for (const c0 of parts) {
      for (const c of isGo(c0) ? (pend.length ? pend : ['status']) : [c0]) {
        const m = /^(end|e|next|n)\s+x(\d+)$/i.exec(c);
        if (m) for (let i = 0; i < Math.min(6, +m[2]); i++) cmds.push('end');
        else cmds.push(c);
      }
      if (isGo(c0)) P.meta.pend = null;
    }
    if (!cmds.length) cmds.push('status');
    // a lone 'choose' picks up the rest of the line the decision interrupted
    const autoGo = parts.length === 1 && /^(choose|c|ch)\b/i.test(parts[0]) && pend.length > 0;
    let ends = 0;
    for (let i = 0; i < cmds.length; i++) {
      const c = cmds[i];
      const live = (P.G && !P.G.over) || (P.side || []).some((x) => !x.over) || (((P.profile.career || {}).angel || {}).port || []).some((h) => h.alive);
      if (isEnd(c) && live && !(P.G && !P.G.over && P.G.evq && P.G.evq.length)) {
        if (ends >= 4) {
          emit(`(the world clock allows 4 weeks per command line — not run: ${cmds.slice(i).join(', ')})`);
          break;
        }
        const wait = (P.meta.weekAt || 0) + TICK - Date.now();
        if (wait > 0) {
          if (process.stdout.isTTY) console.log(`⏳ the week plays out… Monday in ${Math.ceil(wait / 1000)}s`);
          save();
          await sleep(wait);
        }
        world.clim = sharedClimate();
        ends++;
        world.line = ticker();
        emit(exec(P, c, world));
        P.meta.weekAt = Date.now();
        P.meta.lastSeen = Date.now();
      } else {
        world.line = /^(status|s|st|dashboard)$/i.test(c) ? ticker() : null;
        emit(exec(P, c, world));
        if (/^(help|h|\?)(\s+world)?$/i.test(c)) emit(NOTE);
      }
      flush();
      const firsts = worldFirsts();
      if (firsts.length) emit(firsts.join('\n'));
      const halted = P.halt;
      const wasBlocked = P.blocked;
      if (autoGo && i === 0 && !halted && P.G && !P.G.over) {
        if (P.G.evq && P.G.evq.length) emit(`(still paused: ${pend.join(', ')} — one more decision first)`);
        else {
          const cut = pend.findIndex((x) => isEnd(x));
          const now = cut < 0 ? pend : pend.slice(0, cut);
          const rest = cut < 0 ? [] : pend.slice(cut);
          cmds.push(...now);
          P.meta.pend = rest.length ? rest : null;
          if (now.length || rest.length) emit(`(▶ ${now.length ? 'picking up where the decision interrupted: ' + now.join(', ') : 'the decision is made'}${rest.length ? ` · still waiting: ${rest.join(', ')} — 'go' runs ${rest.length > 1 ? 'them' : 'it'}` : ''})`);
        }
      }
      save();
      if (halted) {
        const left = cmds.slice(i + (wasBlocked ? 0 : 1));
        if (left.length) {
          const dec = P.G && P.G.evq && P.G.evq.length;
          if (dec) P.meta.pend = left;
          emit(dec ? `(⏸ paused before: ${left.join(', ')} — a decision came up. 'choose <n>' answers it and then runs the rest.)` : `(not run: ${left.join(', ')} — see above)`);
          if (dec) save();
        }
        break;
      }
    }
  }
  const firsts = worldFirsts();
  if (firsts.length) emit(firsts.join('\n'));
}

flush();
save();
unlock();
if (out.length) console.log(out.join('\n'));
