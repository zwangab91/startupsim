#!/usr/bin/env node
// DEFAULT ALIVE — terminal client + shared multiplayer world (file-backed).
// Usage: ./play <founder-name> <commands...>     e.g.  ./play ada talk, code x2, end
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec, newProfile, summary } from './src/engine.js';
import { money } from './src/util.js';

const ROOT = process.env.DA_WORLD || path.join(path.dirname(fileURLToPath(import.meta.url)), 'world');
const dirs = ['players', 'sum'];
for (const d of dirs) fs.mkdirSync(path.join(ROOT, d), { recursive: true });
const F = {
  player: (n) => path.join(ROOT, 'players', n + '.json'),
  sum: (n) => path.join(ROOT, 'sum', n + '.json'),
  feed: path.join(ROOT, 'feed.jsonl'),
  hall: path.join(ROOT, 'hall.jsonl'),
  sessions: path.join(ROOT, 'sessions.jsonl'),
};
const readLines = (f) => {
  try {
    return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};
const append = (f, obj) => fs.appendFileSync(f, JSON.stringify(obj) + '\n');

const argv = process.argv.slice(2);
if (argv.length < 1 || argv[0] === '--help' || argv[0] === '-h') {
  console.log(`DEFAULT ALIVE — a startup founder simulator.

  ./play <your-name>                 show your dashboard (or start menu)
  ./play <your-name> <commands>      e.g.  ./play ada talk, code x2, end
  ./play <your-name> help            the manual
  ./play <your-name> logoff          end your session

Your name is your account: progress, legacy points and unlocks persist under it.
Other founders share this world — see 'rank' and 'feed', talk with 'say <msg>'.`);
  process.exit(0);
}
const name = argv[0].toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16);
if (!name) {
  console.error('Pick a founder name (letters/digits).');
  process.exit(1);
}
const input = argv.slice(1).join(' ').trim();

let P;
try {
  P = JSON.parse(fs.readFileSync(F.player(name), 'utf8'));
} catch {
  P = { profile: newProfile(name), G: null, meta: { feedSeen: 0, sessions: 0, firstSeen: Date.now() } };
}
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
    try {
      out.push(JSON.parse(fs.readFileSync(path.join(ROOT, 'sum', f), 'utf8')));
    } catch {}
  }
  return out;
}
const SECT = { saas: 'B2B SaaS', enterprise: 'Enterprise', consumer: 'Consumer', marketplace: 'Marketplace', ai: 'AI Tools', fintech: 'Fintech', hardware: 'Hardware' };
const world = {
  seed: () => (Math.floor(Math.random() * 2 ** 31) ^ now) | 0,
  rank() {
    const sums = allSums();
    const live = sums.filter((s) => s.co && !s.over).sort((a, b) => b.val - a.val);
    const out = ['LEADERBOARD — live companies by valuation'];
    if (!live.length) out.push('  (no live companies)');
    live.forEach((s, i) => out.push(`  ${String(i + 1).padStart(2)}. ${s.co} (${s.player})${s.player === name ? ' ← you' : ''} · ${SECT[s.sector]} · ${s.stage} · wk ${s.week} · MRR ${money(s.mrr)} · team ${s.team} · val ${money(s.val)}`));
    const fd = sums.slice().sort((a, b) => b.lpTotal - a.lpTotal);
    out.push('FOUNDERS — lifetime legacy');
    fd.forEach((s, i) => out.push(`  ${String(i + 1).padStart(2)}. ${s.player}${s.player === name ? ' ← you' : ''} · ${s.lpTotal} LP · ${s.runs} finished compan${s.runs === 1 ? 'y' : 'ies'} · best net worth ${money(s.best || 0)}`));
    return out;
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
    out.push(`  'say <message>' to post to the founder chat.`);
    return out;
  },
  say(msg) {
    if (!msg) return [`Usage: say <message>`];
    append(F.feed, { kind: 'chat', p: name, text: msg.slice(0, 240), t: now });
    return [`💬 Posted to founder chat: “${msg.slice(0, 240)}”`];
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

// one-line world ticker for the dashboard
function ticker() {
  const sums = allSums().filter((s) => s.co && !s.over);
  const all = readLines(F.feed);
  const unread = all.slice(P.meta.feedSeen || 0).filter((x) => x.p !== name && !(x.text || '').includes(`(${name})`));
  let line = '';
  if (sums.length > 1 && P.G && !P.G.over) {
    const sorted = sums.sort((a, b) => b.val - a.val);
    const idx = sorted.findIndex((s) => s.player === name);
    if (idx >= 0) {
      line = `🌐 Rank #${idx + 1} of ${sorted.length} live founders`;
      if (idx > 0) line += ` · next: ${sorted[idx - 1].co} (${money(sorted[idx - 1].val)})`;
      else if (sorted[1]) line += ` · chasing you: ${sorted[1].co} (${money(sorted[1].val)})`;
    }
  }
  if (unread.length) {
    const last = unread[unread.length - 1];
    line += (line ? ' · ' : '🌐 ') + `${unread.length} new in feed: ${last.kind === 'chat' ? '💬 ' + last.p + ': ' + last.text.slice(0, 70) : last.text.slice(0, 90)}`;
  }
  return line || null;
}
world.line = ticker();

let out;
if (/^(logoff|logout|quit|exit|bye)$/i.test(input)) {
  const mins = Math.round((now - P.meta.sessionStart) / 60000);
  P.meta.loggedOff = true;
  append(F.sessions, { p: name, t: now, c: '__logoff__' });
  const G = P.G;
  out = `Session over: ${mins} min, ${P.meta.cmds} commands.`;
  if (G && !G.over) out += `\n${G.co.name} is paused at week ${G.week}. It will be exactly as you left it — runway and all.`;
  out += `\nSee you next time, founder.`;
} else {
  out = exec(P, input, world);
}

// flush outbox to the shared world
if (P.G && P.G.outbox && P.G.outbox.length) {
  for (const it of P.G.outbox) {
    if (it.kind === 'hall') append(F.hall, { ...it.entry, t: now });
    else append(F.feed, { kind: it.kind, p: name, text: `${it.text} (${name})`, t: now });
  }
  P.G.outbox = [];
}
fs.writeFileSync(F.sum(name), JSON.stringify(summary(P)));
const tmp = F.player(name) + '.tmp';
fs.writeFileSync(tmp, JSON.stringify(P));
fs.renameSync(tmp, F.player(name));
console.log(out);
