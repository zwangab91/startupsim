// DEFAULT ALIVE — browser client.
// Drives the pure engine in ../src exactly like cli.js does: one player record
// P = { profile, G, meta }, exec(P, "talk, code x2, end", world) mutates it and
// returns text. This file only renders state and issues commands.
import { exec, newProfile, summary, VERSION } from '../src/engine.js';
import { status, tip } from '../src/render.js';
// read through the namespace: the weekly `dash` view is newer than `status` and may not always exist
import * as render$ from '../src/render.js';
import { currentEvent } from '../src/events.js';
import { SECTORS, CO_A, CO_B, ACHIEVEMENTS } from '../src/data.js';
import { money } from '../src/util.js';
import {
  vitals, focusActions, energyDelta, recruitRoles, teamRows, candRows, teamOptions, roadmapModel, moneyModel, raiseModel,
  goalsModel, rivalsModel, startOptions, perkRows, marketModel, growthModel, inboxModel,
} from '../src/view.js';
// newer view models are read through the namespace so an older src/view.js still loads
import * as view$ from '../src/view.js';
import * as career$ from '../src/career.js';
import { ORDERS, execOrder } from '../src/exec.js';
import { crisisView } from '../src/crisis.js';
import { casesView, casesModel } from '../src/cases.js';

// ───────────────────────── storage ─────────────────────────
const KEY = { save: 'default-alive:v1:save', world: 'default-alive:v1:world', ui: 'default-alive:v1:ui' };
const store = (() => {
  const mem = new Map();
  let ok = true;
  try {
    localStorage.setItem('default-alive:probe', '1');
    localStorage.removeItem('default-alive:probe');
  } catch {
    ok = false;
  }
  return {
    get persistent() {
      return ok;
    },
    get(k) {
      try {
        const raw = ok ? localStorage.getItem(k) : mem.get(k);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },
    set(k, v) {
      const raw = JSON.stringify(v);
      if (ok) {
        try {
          localStorage.setItem(k, raw);
          return true;
        } catch {
          ok = false;
        }
      }
      mem.set(k, raw);
      return false;
    },
    clear() {
      for (const k of Object.values(KEY)) {
        mem.delete(k);
        try {
          localStorage.removeItem(k);
        } catch {}
      }
    },
  };
})();

// ───────────────────────── state ─────────────────────────
const PANELS = [
  ['team', 'Team'],
  ['roadmap', 'Roadmap'],
  ['market', 'Market'],
  ['money', 'Money'],
  ['raise', 'Raise'],
  ['rivals', 'Rivals'],
  ['goals', 'Goals'],
  ['inbox', 'Inbox'],
  ['legacy', 'Legacy'],
  ['world', 'World'],
];
const UI_DEFAULT = { tab: 'play', panel: 'team', log: [], hist: [], obit: '', desk: null, form: {}, railOpen: false };

const validSave = (p) => !!p && typeof p === 'object' && !!p.profile && typeof p.profile.name === 'string' && Array.isArray(p.profile.perks) && Array.isArray(p.profile.runs) && (p.G == null || (typeof p.G === 'object' && !!p.G.co && !!p.G.f));
const freshPlayer = () => ({ profile: newProfile('founder'), G: null, meta: { feedSeen: 0, firstSeen: Date.now() } });

let P = store.get(KEY.save);
if (!validSave(P)) P = freshPlayer();
P.meta = P.meta || { feedSeen: 0 };
let W = store.get(KEY.world) || {};
W.feed = Array.isArray(W.feed) ? W.feed : [];
W.hall = Array.isArray(W.hall) ? W.hall : [];
let ui = { ...UI_DEFAULT, ...(store.get(KEY.ui) || {}) };
if (!PANELS.some(([k]) => k === ui.panel)) ui.panel = 'team';
if (ui.tab !== 'play' && !PANELS.some(([k]) => k === ui.tab)) ui.tab = 'play';
ui.log = Array.isArray(ui.log) ? ui.log : [];
ui.hist = Array.isArray(ui.hist) ? ui.hist : [];
ui.form = ui.form || {};

let lastGood = JSON.stringify(P); // restore point if the engine ever throws mid-command
let decisionMin = false; // decision card tucked away so the company can be reviewed
let decisionKey = '';
let panelResult = null; // last output of a command issued from a panel (shown there on narrow screens)
let deskNote = '';
let sc_isStartError = false;
let keyboardUser = false;
let histPos = -1;
let histDraft = '';

const params = new URLSearchParams(location.search);
const fixedSeed = params.has('seed') ? parseInt(params.get('seed'), 10) | 0 : null;

const live = () => !!P.G && !P.G.over;
const pendingEvent = () => (live() ? currentEvent(P.G) : null);
const screen = () => (live() ? 'game' : P.G && P.G.over && ui.desk !== 'start' ? 'end' : 'start');

function save() {
  store.set(KEY.save, P);
  lastGood = JSON.stringify(P);
  saveUi();
}
function saveUi() {
  store.set(KEY.ui, { ...ui, log: ui.log.slice(-60), hist: ui.hist.slice(-80) });
}

// ───────────────────────── single-player world ─────────────────────────
// The CLI shares a file-backed world between founders. Here the world is this
// browser: a feed of your own news, your chat notes, and a hall of fame of the
// companies you have finished.
const world = {
  seed: () => (fixedSeed != null ? fixedSeed : (Math.floor(Math.random() * 2 ** 31) ^ Date.now()) | 0),
  rank() {
    const s = summary(P);
    const out = ['LEADERBOARD — live companies by valuation'];
    if (s.co && !s.over) out.push(`   1. ${s.co} (${s.player}) ← you · ${SECTORS[s.sector].name} · ${s.stage} · wk ${s.week} · MRR ${money(s.mrr)} · team ${s.team} · val ${money(s.val)}`);
    else out.push('  (no live companies)');
    out.push('FOUNDERS — lifetime legacy');
    out.push(`   1. ${s.player} ← you · ${s.lpTotal} LP · ${s.runs} finished compan${s.runs === 1 ? 'y' : 'ies'} · best net worth ${money(s.best || 0)}`);
    out.push('  (This browser is a single-player world. Your rivals are on the Rivals tab.)');
    return out;
  },
  feed() {
    const all = W.feed;
    const out = ['FEED — startup news & founder notes (newest last)'];
    const start = Math.max(0, all.length - 18);
    for (let i = start; i < all.length; i++) {
      const it = all[i];
      const isNew = i >= (P.meta.feedSeen || 0) ? '•' : ' ';
      out.push(it.kind === 'chat' ? ` ${isNew} 💬 ${it.p}: ${it.text}` : ` ${isNew} ${it.text}`);
    }
    if (!all.length) out.push('  (quiet so far)');
    P.meta.feedSeen = all.length;
    out.push(`  'say <message>' to post a note.`);
    return out;
  },
  say(msg) {
    msg = String(msg || '').trim().slice(0, 400);
    if (!msg) return ['Usage: say <message>'];
    W.feed.push({ kind: 'chat', p: P.profile.name, text: msg, t: Date.now() });
    store.set(KEY.world, W);
    return [`💬 Posted to the feed: “${msg}”`];
  },
  hall() {
    const all = W.hall.slice().sort((a, b) => b.netWorth - a.netWorth);
    const out = ['HALL OF FAME — every company you have finished, by founder net worth'];
    if (!all.length) out.push('  (no finished companies yet)');
    all.slice(0, 15).forEach((x, i) => out.push(`  ${String(i + 1).padStart(2)}. ${x.co} (${x.player}) · ${(SECTORS[x.sector] || {}).name || x.sector} · ${x.title} at week ${x.week} · peak MRR ${money(x.peakMrr)} · net worth ${money(x.netWorth)}`));
    return out;
  },
  // Other founders do not exist in this browser. The engine reaches them through
  // look/send; answering here keeps `look`, `dm` and `partner` honest instead of "(offline)".
  look(who) {
    const s = summary(P);
    if (!who || who === String(s.player).toLowerCase()) return s.co ? [`${s.player} — ${s.co} · ${SECTORS[s.sector] ? SECTORS[s.sector].name : s.sector} · ${s.stage} · week ${s.week} · MRR ${money(s.mrr || 0)} · team ${s.team}${s.over ? ' · ' + s.over : ''}`, '  (That is you. This browser is a single-player world.)'] : [`${s.player} has no company yet.`];
    return [`No founder called “${who}” here. This browser is a single-player world; your competition is on the Rivals tab.`];
  },
  send(to) {
    return [`No founder called “${to}” here. This browser is a single-player world, so there is nobody to message or partner with.`];
  },
  line: null,
};
function flushOutbox() {
  const G = P.G;
  if (!G || !G.outbox || !G.outbox.length) return;
  const t = Date.now();
  for (const it of G.outbox) {
    if (it.kind === 'mail') continue; // no other founders in a single-player world
    if (it.kind === 'hall') W.hall.push({ ...it.entry, t });
    else W.feed.push({ kind: it.kind, p: P.profile.name, text: it.text, week: it.week, t });
  }
  G.outbox = [];
  W.feed = W.feed.slice(-200);
  W.hall = W.hall.slice(-200);
  store.set(KEY.world, W);
}

// ───────────────────────── DOM helpers ─────────────────────────
const $ = (id) => document.getElementById(id);
const $game = $('game'), $rail = $('rail'), $tabs = $('tabs'), $log = $('log'), $dock = $('dock'), $panel = $('panel'), $decision = $('decision'), $desk = $('desk'), $toast = $('toast');

function setAttrs(el, attrs) {
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style') Object.assign(el.style, v);
    else if (k === 'data') Object.assign(el.dataset, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
}
function addKids(el, kids) {
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false || kid === '') continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) setAttrs(el, attrs);
  return addKids(el, kids);
}
function svg(tag, attrs, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, v);
  return addKids(el, kids);
}
const pctStr = (f) => Math.round(Math.max(0, Math.min(1, f)) * 100) + '%';
const signed = (n, d = 0) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(d).replace(/\.0$/, '');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;
const cleanNum = (s) => String(s || '').toLowerCase().replace(/[^0-9.kmb]/g, '');
const cleanName = (s, max) => String(s || '').replace(/[,;\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// A button that issues an engine command. `free` commands stay usable while a
// decision is pending; `confirm` arms the button and needs a second click.
function cmdBtn(label, cmd, o = {}) {
  const off = o.ok === false;
  const nf = o.focus === true ? 1 : o.focus || 0; // focus points this costs
  const costText = nf ? `${nf} focus${o.energy != null ? `, ${signed(o.energy, 1)} energy` : ''}` : '';
  return h(
    'button',
    {
      type: 'button',
      class: 'btn ' + (o.cls || ''),
      data: { cmd, ...(o.confirm ? { confirm: o.confirm } : {}), ...(o.hint ? { hint: o.hint } : {}), ...(o.src ? { src: o.src } : {}) },
      'data-free': o.free ? true : null,
      'aria-disabled': off ? 'true' : null,
      title: off ? o.why || 'Not available right now' : o.title || null,
    },
    h('span', { class: 'btn-l' }, label),
    nf ? h('span', { class: 'cost', title: costText }, Array.from({ length: nf }, () => h('span', { class: 'pip on', 'aria-hidden': 'true' })), o.energy != null ? h('span', { class: 'cost-e' }, signed(o.energy, 1)) : null, h('span', { class: 'sr' }, ` (${costText})`)) : null,
  );
}
function meter(frac, level = 'ok', tick) {
  return h('span', { class: `meter meter-${level}`, 'aria-hidden': 'true' }, h('span', { class: 'meter-fill', style: { width: pctStr(frac) } }), tick != null ? h('span', { class: 'meter-tick', style: { left: pctStr(tick) } }) : null);
}
function badge(level, icon, text) {
  return h('span', { class: `badge badge-${level}` }, h('span', { class: 'badge-i', 'aria-hidden': 'true' }, icon), text);
}
function pips(left, max) {
  const el = h('span', { class: 'pips', role: 'img', 'aria-label': `${left} of ${max} focus left` });
  for (let i = 0; i < Math.max(max, left); i++) el.append(h('span', { class: 'pip' + (i < left ? ' on' : '') }));
  if (!max && !left) el.append(h('span', { class: 'pips-none' }, 'none'));
  return el;
}
// Engine text, line by line, preserving spacing and wrapping with a hanging indent.
function term(text, cls = '') {
  const box = h('div', { class: 'term ' + cls });
  for (const line of String(text).split('\n')) {
    let c = 'ln';
    if (/^━━+ Week \d+/.test(line)) c += ' ln-week';
    else if (/^Tip:/.test(line)) c += ' ln-tip';
    else if (/^[┏┃┗]/.test(line)) c += ' ln-memo';
    else if (/^[╔╚═]{3}/.test(line) || /^═══ /.test(line)) c += ' ln-rule';
    else if (/MILESTONE|ACHIEVEMENT|LEGACY EARNED|OBJECTIVE HIT|EXPERIMENT WON|✍ WON /.test(line)) c += ' ln-win';
    else if (/^\((skipped|not run):/.test(line)) c += ' ln-tip';
    box.append(h('div', { class: c }, line || '\u00a0'));
  }
  return box;
}
function section(title, aside, ...kids) {
  return h('section', { class: 'sec' }, h('header', { class: 'sec-h' }, h('h3', null, title), aside ? h('span', { class: 'sec-aside' }, aside) : null), kids);
}
function toast(msg) {
  $toast.textContent = msg;
  $toast.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => ($toast.hidden = true), 3800);
}

// Line chart of one weekly series (single series: no legend, value on hover).
function sparkline(vals, { label, endWeek, fmt = money, tall = false }) {
  const n = vals.length;
  const wrap = h('div', { class: 'spark' + (tall ? ' spark-tall' : '') });
  if (n < 2) return addKids(wrap, [h('span', { class: 'spark-empty' }, 'History appears after two weeks.')]);
  const mn = Math.min(...vals), mx = Math.max(...vals);
  const span = mx - mn || 1;
  const X = (i) => (i / (n - 1)) * 100;
  const Y = (v) => (mx === mn ? 100 : 100 - ((v - mn) / span) * 100);
  const line = vals.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(2)} ${Y(v).toFixed(2)}`).join(' ');
  const plot = h('div', { class: 'spark-plot' });
  plot.append(
    svg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, svg('path', { class: 'spark-area', d: `${line} L100 100 L0 100 Z` }), svg('path', { class: 'spark-line', d: line, 'vector-effect': 'non-scaling-stroke' })),
  );
  const cross = h('span', { class: 'spark-cross', hidden: true });
  const dot = h('span', { class: 'spark-dot', style: { left: '100%', top: Y(vals[n - 1]) + '%' } });
  plot.append(cross, dot);
  const read = h('span', { class: 'spark-read' }, `${n} wk`);
  const wk = (i) => endWeek - (n - 1 - i);
  wrap.setAttribute('role', 'img');
  wrap.setAttribute('aria-label', `${label}: ${fmt(vals[0])} in week ${wk(0)} to ${fmt(vals[n - 1])} in week ${wk(n - 1)}`);
  const at = (ev) => {
    const r = plot.getBoundingClientRect();
    const i = Math.max(0, Math.min(n - 1, Math.round(((ev.clientX - r.left) / Math.max(1, r.width)) * (n - 1))));
    cross.hidden = false;
    cross.style.left = X(i) + '%';
    dot.style.left = X(i) + '%';
    dot.style.top = Y(vals[i]) + '%';
    read.textContent = `wk ${wk(i)}  ${fmt(vals[i])}`;
  };
  const off = () => {
    cross.hidden = true;
    dot.style.left = '100%';
    dot.style.top = Y(vals[n - 1]) + '%';
    read.textContent = `${n} wk`;
  };
  plot.addEventListener('pointermove', at);
  plot.addEventListener('pointerdown', at);
  plot.addEventListener('pointerleave', off);
  return addKids(wrap, [plot, read]);
}

// ───────────────────────── running commands ─────────────────────────
function stripStatus(text, input) {
  // The dashboard already shows everything in the block the engine appends
  // after `start` (status) and `end` (the compact weekly dash); keep it only
  // when it was asked for.
  if (!live() || !input || /(^|[,;\n])\s*(status|s|st|dashboard)\s*($|[,;\n])/i.test(input)) return text;
  const lines = text.split('\n');
  // The dash mentions an affordable perk when it is printed; legacy points can be
  // banked later in the same command, so compare with and without that note.
  const lpNote = (l) => l.replace(/(?: · )?✦ \d+ LP banked.*$/u, '');
  const same = (a, b) => a === b || lpNote(a) === lpNote(b);
  for (const [fn, profile] of [[render$.dash, P.profile], [render$.dash, undefined], [status, undefined]]) {
    if (typeof fn !== 'function') continue;
    let block;
    try {
      block = fn(P.G, world, profile);
    } catch {
      continue;
    }
    if (!block || !block.length) continue;
    outer: for (let i = lines.length - block.length; i >= 0; i--) {
      for (let j = 0; j < block.length; j++) if (!same(lines[i + j], block[j])) continue outer;
      lines.splice(i, block.length);
      if (i > 0 && lines[i - 1] === '') lines.splice(i - 1, 1);
      return lines.join('\n');
    }
  }
  return text;
}

function run(input, o = {}) {
  input = String(input || '').trim();
  if (!input) return '';
  const wasLive = live();
  const prevG = P.G;
  let text;
  let failed = false;
  try {
    text = exec(P, input, world);
  } catch (err) {
    console.error(err);
    failed = true;
    try {
      P = JSON.parse(lastGood);
    } catch {}
    text = `⚠ The engine hit an error running '${input}' and the command was undone: ${err && err.message ? err.message : err}`;
  }
  flushOutbox();
  const started = !failed && live() && P.G !== prevG;
  if (started) {
    careerOut = '';
    ui.log = [];
    ui.desk = null;
    ui.obit = '';
    ui.tab = 'play';
    $log.replaceChildren();
  }
  const shown = stripStatus(text, input);
  if (wasLive && P.G && P.G.over) {
    ui.obit = text;
    ui.desk = null;
  }
  if (!o.quiet) pushLog({ cmd: input, text: shown, week: P.G ? P.G.week : 0 });
  panelResult = o.src === 'panel' ? { cmd: input, text: shown } : null;
  if (pendingEvent()) decisionMin = false;
  save();
  render();
  return text;
}

function pushLog(entry) {
  ui.log.push(entry);
  if (ui.log.length > 200) ui.log = ui.log.slice(-200);
  $log.append(logEntry(entry));
  while ($log.children.length > 200) $log.firstChild.remove();
  scrollLog();
}
function logEntry(e) {
  const el = h('article', { class: 'entry' + (e.note ? ' entry-note' : '') });
  if (e.cmd) el.append(h('div', { class: 'entry-cmd' }, h('span', { class: 'prompt', 'aria-hidden': 'true' }, '›'), ' ', e.cmd));
  if (e.text) el.append(term(e.text));
  return el;
}
function rebuildLog() {
  $log.replaceChildren(...ui.log.map(logEntry));
  scrollLog();
}
function scrollLog() {
  requestAnimationFrame(() => ($log.scrollTop = $log.scrollHeight));
}

// Guard for anything that changes the game: decisions come first.
function issue(cmd, o = {}) {
  if (!o.free && pendingEvent()) {
    decisionMin = false;
    renderDecision(true);
    return;
  }
  run(cmd, o);
}

// ───────────────────────── render: root ─────────────────────────
function render() {
  const sc = screen();
  const active = document.activeElement;
  const refocus = keyboardUser && active && active.dataset ? (active.dataset.cmd ? `[data-cmd="${cssEsc(active.dataset.cmd)}"]` : active.dataset.tab ? `[data-tab="${cssEsc(active.dataset.tab)}"]` : active.id ? '#' + cssEsc(active.id) : null) : null;
  $game.hidden = sc !== 'game';
  $desk.hidden = sc === 'game';
  document.body.dataset.screen = sc;
  if (sc === 'game') {
    $game.dataset.tab = ui.tab;
    renderRail();
    renderTabs();
    renderDock();
    renderPanel();
    renderDecision(false);
    document.title = `${P.G.co.name} · week ${P.G.week} · Default Alive`;
  } else {
    $decision.hidden = true;
    renderDesk(sc);
    document.title = 'Default Alive';
  }
  if (refocus) {
    const el = document.querySelector(refocus);
    if (el && el !== document.activeElement) el.focus({ preventScroll: true });
  }
}
const cssEsc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'));

function menu() {
  const tipsOn = live() ? P.G.tips !== false : true;
  return h(
    'details',
    { class: 'menu' },
    h('summary', { 'aria-label': 'Game menu', title: 'Game menu' }, h('span', { 'aria-hidden': 'true' }, '≡')),
    h(
      'div',
      { class: 'menu-list' },
      live() ? h('button', { type: 'button', class: 'menu-item', data: { act: 'help' } }, 'How to play') : null,
      live() ? h('button', { type: 'button', class: 'menu-item', data: { act: 'tips' } }, `Turn tips ${tipsOn ? 'off' : 'on'}`) : null,
      h('button', { type: 'button', class: 'menu-item', data: { act: 'export' } }, 'Export save'),
      h('label', { class: 'menu-item menu-file' }, 'Import save', h('input', { type: 'file', accept: 'application/json,.json', class: 'sr', data: { act: 'import' } })),
      h('button', { type: 'button', class: 'menu-item menu-danger', data: { act: 'reset', confirmText: 'Erase everything? Click again' } }, 'Reset everything'),
      h('p', { class: 'menu-note' }, store.persistent ? 'Saved in this browser after every command.' : 'This browser blocks storage, so nothing is saved between visits. Export your save before you leave.'),
    ),
  );
}

// ───────────────────────── render: dashboard rail ─────────────────────────
function renderRail() {
  const G = P.G;
  const v = vitals(G);
  const open = !!ui.railOpen;
  $rail.classList.toggle('open', open);

  const aliveBadge = v.alive == null ? badge('idle', '○', 'pre-revenue') : v.alive ? badge('good', '✓', 'default alive') : badge('bad', '✗', 'default dead');
  const rwText = v.runway.infinite ? 'profitable' : `${v.runway.text} ${v.runway.unit}`;
  const rwFrac = v.runway.infinite ? 1 : v.runway.weeks / 78;
  const rwLevel = v.runway.level;
  const burnText = v.netMo > 0 ? money(v.netMo) + '/mo' : money(-v.netMo) + '/mo';

  const head = h(
    'header',
    { class: 'rail-head' },
    h('span', { class: 'brand' }, 'DEFAULT ALIVE'),
    h('button', { type: 'button', class: 'rail-toggle', data: { act: 'rail' }, 'aria-expanded': open ? 'true' : 'false', 'aria-controls': 'rail-body' }, open ? 'Hide dashboard' : 'Dashboard'),
    menu(),
  );
  const id = h(
    'div',
    { class: 'rail-id' },
    h('h1', { class: 'co-name' }, v.name),
    h('p', { class: 'co-meta' }, h('span', null, v.sector), h('span', null, v.stage + ' stage')),
    h('p', { class: 'co-meta' }, h('span', null, `Week ${v.week}`), h('span', null, `year ${v.year}`), h('span', { title: 'Funding climate' }, `market ${v.climate}`)),
  );
  // compact strip: the vitals that matter every single turn (phone header)
  const compact = h(
    'div',
    { class: 'rail-compact' },
    h('span', { class: `chip chip-${rwLevel}` }, h('span', { class: 'chip-k' }, 'runway'), rwText, rwLevel === 'bad' ? ' ⚠' : ''),
    h('span', { class: 'chip' }, h('span', { class: 'chip-k' }, v.cashLabel.toLowerCase()), money(v.cash)),
    aliveBadge.cloneNode(true),
    v.launched ? h('span', { class: 'chip' }, h('span', { class: 'chip-k' }, 'MRR'), money(v.mrr)) : null,
    h('span', { class: 'chip' }, h('span', { class: 'chip-k' }, 'energy'), String(v.energy), meter(v.energy / 100, v.energy < 25 ? 'bad' : v.energy < 50 ? 'warn' : 'ok')),
    h('span', { class: 'chip' }, h('span', { class: 'chip-k' }, 'focus'), pips(v.focus.left, v.focus.max)),
  );

  const stat = (k, val, extra) => h('div', { class: 'stat' }, h('span', { class: 'stat-k' }, k), h('span', { class: 'stat-v' }, val), extra || null);

  const gRunway = h(
    'div',
    { class: `grp hero hero-${rwLevel}` },
    h('div', { class: 'hero-top' }, h('span', { class: 'stat-k' }, 'Runway'), aliveBadge),
    h('div', { class: 'hero-num' }, h('span', { class: 'hero-n' }, v.runway.text), h('span', { class: 'hero-u' }, v.runway.unit), rwLevel === 'bad' ? h('span', { class: 'hero-flag' }, '⚠ nearly out') : rwLevel === 'warn' ? h('span', { class: 'hero-flag' }, '⚠ getting short') : null),
    meter(rwFrac, rwLevel === 'ok' ? 'ok' : rwLevel),
    h('div', { class: 'pair' }, stat(v.cashLabel, money(v.cash), v.cashNote ? h('span', { class: 'stat-n' }, v.cashNote) : null), stat(v.netMo > 0 ? 'Burn' : 'Profit', burnText)),
  );

  let gRev;
  if (v.launched) {
    gRev = h(
      'div',
      { class: 'grp' },
      h('div', { class: 'stat stat-wide' }, h('span', { class: 'stat-k' }, 'MRR'), h('span', { class: 'stat-v stat-big' }, money(v.mrr)), h('span', { class: 'delta ' + (v.growthMo > 0 ? 'up' : v.growthMo < 0 ? 'down' : '') }, `${v.growthMo > 0 ? '▲' : v.growthMo < 0 ? '▼' : ''} ${signed(v.growthMo)}%/mo`)),
      sparkline(v.mrrHistory.slice(-26), { label: 'MRR', endWeek: v.week }),
      h('div', { class: 'pair' }, stat(v.unit[0].toUpperCase() + v.unit.slice(1), v.customersText, h('span', { class: 'stat-n' }, `+${v.newText} −${v.lostText} last week`)), stat('Leads', v.leadsText, h('span', { class: 'stat-n' }, `price ${money(v.price)}`))),
    );
  } else {
    gRev = h('div', { class: 'grp' }, h('div', { class: 'stat-k' }, 'Pre-launch'), h('div', { class: 'trio' }, stat('Interviews', String(v.interviews)), stat('LOIs', String(v.lois)), stat('Waitlist', v.leadsText)));
  }

  const b = v.build;
  const gProduct = h(
    'div',
    { class: 'grp' },
    h('div', { class: 'stat stat-wide' }, h('span', { class: 'stat-k' }, 'PMF read'), h('span', { class: 'stat-v' }, v.pmf.known ? `${v.pmf.word}, ${v.pmf.pct}%` : 'unknown'), v.pmf.known ? null : h('span', { class: 'stat-n' }, 'talk to users')),
    v.pmf.known ? h('div', { class: 'meter-row', title: `${v.pmf.pct}% would be “very disappointed” without it (${v.pmf.reads} reads). 40% is product-market fit.` }, meter(v.pmf.pct / 100, v.pmf.pct >= 40 ? 'good' : 'ok', 0.4), h('span', { class: 'meter-cap' }, '40% = fit')) : null,
    v.target ? h('div', { class: 'stat stat-wide' }, h('span', { class: 'stat-k' }, 'Built for'), h('span', { class: 'stat-v stat-wrap' }, v.target.length ? v.target.join(' + ') : 'everyone'), v.target.length ? null : h('span', { class: 'stat-n' }, 'no target yet: see Market')) : null,
    h('div', { class: 'pair' }, h('div', { class: 'stat' }, h('span', { class: 'stat-k' }, 'Quality'), h('span', { class: 'stat-v' }, String(v.quality)), meter(v.quality / 100)), h('div', { class: 'stat' }, h('span', { class: 'stat-k' }, 'Tech debt'), h('span', { class: 'stat-v' }, v.debt + '%', v.debt > 55 ? ' ⚠' : ''), meter(v.debt / 100, v.debt > 55 ? 'bad' : v.debt >= 40 ? 'warn' : 'ok'))),
    h(
      'div',
      { class: 'stat stat-wide build build-' + b.kind },
      h('span', { class: 'stat-k' }, b.kind === 'idle' ? 'Engineering' : b.kind === 'feature' ? 'Building' : 'Engineering'),
      h('span', { class: 'stat-v' }, b.kind === 'idle' ? '⚠ nothing assigned' : b.label),
      b.kind !== 'idle' ? h('span', { class: 'stat-n' }, b.kind === 'ready' ? 'launch it' : pctStr(b.frac), b.queued ? `, ${b.queued} queued` : '') : h('span', { class: 'stat-n' }, 'pick on Roadmap'),
    ),
    b.kind !== 'idle' ? meter(b.frac, b.kind === 'ready' ? 'good' : 'ok') : null,
  );

  const others = [
    ['You', v.own.founder, 'you'],
    [v.cofounder ? v.cofounder.first : 'Ex-cofounder', v.own.cof, 'rest'],
    ['Staff', v.own.emp, 'rest'],
    ['Pool', v.own.pool, 'rest'],
    ['Investors', v.own.inv, 'rest'],
  ].filter((p) => p[1] > 0.05);
  const gTeam = h(
    'div',
    { class: 'grp' },
    h('div', { class: 'stat stat-wide' }, h('span', { class: 'stat-k' }, 'Team'), h('span', { class: 'stat-v' }, v.teamSize ? `${v.teamSize} staff` : 'no employees'), h('span', { class: 'stat-n' }, v.cofounder ? `+ cofounder ${v.cofounder.first}${v.cofounder.shaky ? ' ⚠' : ''}` : 'solo founder')),
    v.morale != null ? h('div', { class: 'meter-row' }, h('span', { class: 'meter-cap' }, `morale ${v.morale}${v.moraleLow ? ' ⚠' : ''}`), meter(v.morale / 100, v.morale < 35 ? 'bad' : v.moraleLow ? 'warn' : 'ok')) : null,
    h('div', { class: 'stat stat-wide' }, h('span', { class: 'stat-k' }, 'You own'), h('span', { class: 'stat-v' }, v.own.founder.toFixed(1) + '%'), h('span', { class: 'stat-n' }, `valuation ~${money(v.valuation)}`)),
    h('div', { class: 'seg', role: 'img', 'aria-label': 'Ownership: ' + others.map((p) => `${p[0]} ${p[1].toFixed(1)}%`).join(', ') }, others.map((p) => h('span', { class: 'seg-part seg-' + p[2], style: { flexGrow: String(p[1]) }, title: `${p[0]} ${p[1].toFixed(1)}%` }))),
    others.length > 1 ? h('div', { class: 'seg-key' }, others.map((p) => h('span', null, h('i', { class: 'seg-sw seg-' + p[2], 'aria-hidden': 'true' }), `${p[0]} ${p[1].toFixed(p[1] < 10 ? 1 : 0)}`))) : null,
  );

  const gYou = h(
    'div',
    { class: 'grp' },
    h('div', { class: 'stat stat-wide' }, h('span', { class: 'stat-k' }, 'Energy'), h('span', { class: 'stat-v' }, String(v.energy), v.exhausted ? ' ⚠ exhausted' : ''), h('span', { class: 'stat-n' }, v.exhausted ? 'half effectiveness' : '')),
    meter(v.energy / 100, v.energy < 25 ? 'bad' : v.energy < 50 ? 'warn' : 'ok'),
    h('div', { class: 'stat stat-wide' }, h('span', { class: 'stat-k' }, 'Focus'), h('span', { class: 'stat-v' }, pips(v.focus.left, v.focus.max)), h('span', { class: 'stat-n' }, `${v.focus.left} left this week`)),
    h('div', { class: 'stat stat-wide' }, h('span', { class: 'stat-k' }, 'Your savings'), h('span', { class: 'stat-v' }, money(v.savings)), v.salary ? h('span', { class: 'stat-n' }, `salary ${money(v.salary)}`) : null),
    v.rentMonths != null && v.rentMonths < 18 ? h('div', { class: 'stat-warn' }, badge(v.rentMonths < 4 ? 'bad' : 'warn', '!', v.rentMonths < 1 ? 'under a month of rent left' : `${Math.round(v.rentMonths)} mo of rent left`), h('span', { class: 'stat-n' }, 'set a salary on Money')) : null,
  );

  const pending = [...v.pending];
  if (v.deals) pending.push(`${plural(v.deals, 'named deal')} open: see Market`);
  if (v.inbox) pending.push(`${plural(v.inbox, 'opportunity', 'opportunities')} in your inbox`);
  const gNext = h(
    'div',
    { class: 'grp' },
    v.milestone ? [h('div', { class: 'stat stat-wide' }, h('span', { class: 'stat-k' }, 'Next goal'), h('span', { class: 'stat-v' }, v.milestone.name), h('span', { class: 'stat-n' }, `${v.milestone.pct}%, +${v.milestone.lp} LP`)), meter(v.milestone.frac)] : h('div', { class: 'stat stat-wide' }, h('span', { class: 'stat-k' }, 'Next goal'), h('span', { class: 'stat-v' }, 'every milestone reached')),
    v.objective ? [h('div', { class: 'stat stat-wide' }, h('span', { class: 'stat-k' }, 'Objective'), h('span', { class: 'stat-v stat-wrap' }, v.objective.label), h('span', { class: 'stat-n' }, `${v.objective.pct}%, ${v.objective.weeksLeft}w left, +${v.objective.lp} LP`)), meter(v.objective.frac, v.objective.frac >= 1 ? 'good' : 'ok')] : null,
    pending.length ? h('ul', { class: 'pending', 'aria-label': 'Pending' }, pending.map((p) => h('li', null, p))) : null,
  );

  $rail.replaceChildren(head, id, compact, h('div', { class: 'rail-body', id: 'rail-body' }, gRunway, gRev, gProduct, gTeam, gYou, gNext));
}

// ───────────────────────── render: tabs ─────────────────────────
function tabBadges() {
  const G = P.G;
  const out = {};
  if (G.cands.length) out.team = String(G.cands.length);
  if (G.p.launched && G.p.cur == null && G.p.backlog.length) out.roadmap = '!';
  if (G.raise) {
    const sheets = G.raise.list.filter((e) => e.status === 'sheet').length;
    out.raise = sheets && !G.raise.closing ? '!' : '•';
  }
  if (G.mk && !(G.mk.served || []).length && G.p.interviews >= 8) out.market = '!';
  else if (G.p.launched && G.dl && Array.isArray(G.dl.list) && G.dl.list.length) out.market = String(G.dl.list.length);
  if ((G.inbox || []).length) out.inbox = String(G.inbox.length);
  const unseen = W.feed.length - (P.meta.feedSeen || 0);
  if (unseen > 0) out.world = String(Math.min(unseen, 99));
  return out;
}
function renderTabs() {
  const badges = tabBadges();
  const mk = (key, label) => {
    const on = key === 'play' ? ui.tab === 'play' : ui.panel === key && ui.tab !== 'play';
    const onWide = key !== 'play' && ui.panel === key;
    return h('button', { type: 'button', class: 'tab' + (on ? ' on' : '') + (onWide ? ' on-wide' : '') + (key === 'play' ? ' tab-play' : ''), data: { tab: key }, 'aria-pressed': on || onWide ? 'true' : 'false' }, label, badges[key] ? h('span', { class: 'tab-badge', title: 'needs attention' }, badges[key]) : null);
  };
  $tabs.replaceChildren(mk('play', 'Play'), ...PANELS.map(([k, l]) => mk(k, l)));
}

// ───────────────────────── render: action dock ─────────────────────────
function defaultHint() {
  const G = P.G;
  let t = null;
  // tip() marks one-time tips as shown; peeking for the hint line must not use them up
  const flags = JSON.stringify(G.flags);
  try {
    t = tip(G);
  } catch {}
  try {
    G.flags = JSON.parse(flags);
  } catch {}
  if (t) return t.replace(/^Tip:\s*/, '').replace(/^./, (c) => c.toUpperCase());
  if (pendingEvent()) return 'A decision is waiting. Everything else can wait.';
  if (G.focus.max === 0) return "You're away this week. End the week to continue.";
  if (G.focus.left === 0) return 'Focus spent. Make free decisions in the panels, then end the week.';
  return `Spend ${plural(G.focus.left, 'focus point')} on actions, then end the week. Unspent focus restores energy.`;
}
function renderDock() {
  const G = P.G;
  const acts = focusActions(G);
  const keepText = $dock.querySelector('#cmd') ? $dock.querySelector('#cmd').value : '';
  const hadFocus = document.activeElement && document.activeElement.id === 'cmd';
  const hint = h('p', { class: 'hint', id: 'hint' }, defaultHint());
  const grid = h(
    'div',
    { class: 'acts', role: 'group', 'aria-label': 'Focus actions' },
    acts.map((a) => cmdBtn(a.cmd, a.cmd, { cls: 'act' + (a.cmd === 'launch' ? ' act-launch' : ''), ok: a.ok, why: a.why, focus: true, energy: a.energy, hint: `${a.cmd}: ${a.hint}. 1 focus, ${signed(a.energy, 1)} energy.${a.why ? ' ' + a.why + '.' : ''}`, title: a.hint })),
  );
  const left = G.focus.left;
  const en = Math.round(G.f.energy);
  const end = h(
    'button',
    { type: 'button', class: 'btn end' + (left === 0 ? ' end-ready' : ''), data: { cmd: 'end', hint: 'End the week: the team builds, customers come and go, money moves. Keys: E or Enter.' } },
    h('span', { class: 'end-t' }, 'End week'),
    h('span', { class: 'end-s' }, left > 0 ? `${left} focus unspent` : `on to week ${G.week + 1}`),
    h('kbd', { 'aria-hidden': 'true' }, 'E'),
  );
  const head = h('div', { class: 'dock-head' }, h('span', { class: 'dock-focus' }, 'Focus ', pips(left, G.focus.max), h('span', { class: 'dock-left' }, ` ${left} left`)), h('span', { class: 'dock-key', title: 'Each action costs 1 focus plus the energy shown on its button. Below 25 energy you work at half effectiveness.' }, 'Energy ', h('b', null, String(en)), en < 25 ? ' ⚠' : '', meter(en / 100, en < 25 ? 'bad' : en < 50 ? 'warn' : 'ok')));
  const input = h('input', { id: 'cmd', class: 'cmd', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'send', placeholder: 'type a command: talk, code x2, end', 'aria-label': 'Command line', value: keepText });
  const form = h('form', { class: 'cmdline', id: 'cmdline' }, h('label', { for: 'cmd', class: 'prompt', 'aria-hidden': 'true' }, '›'), input, h('button', { type: 'submit', class: 'btn btn-quiet' }, 'run'));
  $dock.replaceChildren(hint, head, h('div', { class: 'dock-row' }, grid, end), form);
  if (hadFocus) input.focus({ preventScroll: true });
}

// ───────────────────────── render: panels ─────────────────────────
const view = (cmd) => {
  try {
    return exec(P, cmd, world);
  } catch (err) {
    console.error(err);
    return `(could not load '${cmd}': ${err.message})`;
  }
};
const P_BTN = { src: 'panel' };

function renderPanel() {
  const key = ui.panel;
  const prevKey = $panel.dataset.panel;
  const scroll = prevKey === key ? $panel.scrollTop : 0;
  const build = { team: panelTeam, roadmap: panelRoadmap, market: panelMarket, money: panelMoney, raise: panelRaise, rivals: panelRivals, goals: panelGoals, inbox: panelInbox, legacy: panelLegacy, world: panelWorld }[key];
  const title = PANELS.find(([k]) => k === key)[1];
  let body;
  try {
    body = build();
  } catch (err) {
    console.error(err);
    body = [h('p', { class: 'empty' }, `This panel could not be drawn (${err.message}). The command line still works.`)];
  }
  const result = panelResult ? h('div', { class: 'result' }, h('div', { class: 'result-h' }, h('span', null, '› ' + panelResult.cmd), h('button', { type: 'button', class: 'btn btn-quiet', data: { act: 'result-x' }, 'aria-label': 'Dismiss result' }, '×')), term(panelResult.text)) : null;
  $panel.dataset.panel = key;
  $panel.replaceChildren(h('h2', { class: 'panel-t' }, title), result || '', ...[body].flat(Infinity).filter(Boolean));
  $panel.scrollTop = scroll;
}

// Executives: who runs what, and the other standing orders one click away.
function execSec() {
  const G = P.G;
  const here = G.team.filter((e) => ORDERS[e.role]);
  if (!here.length) return null;
  return section(
    'Executives',
    'each runs a department on a standing order',
    h(
      'ul',
      { class: 'rows' },
      here.map((e) => {
        const cur = execOrder(G, e.role);
        return h(
          'li',
          { class: 'row' },
          h('div', { class: 'row-main' }, h('div', { class: 'row-t' }, h('span', { class: 'row-n' }, e.name), h('span', { class: 'tag' }, cur)), h('div', { class: 'row-s' }, ORDERS[e.role][cur])),
          h('div', { class: 'row-act' }, Object.keys(ORDERS[e.role]).filter((k) => k !== cur).map((k) => cmdBtn(k, `order ${e.role} ${k}`, { ...P_BTN, free: true, title: ORDERS[e.role][k] }))),
        );
      }),
    ),
  );
}
// A running crisis (or a scaling wall): what it costs, what ends it, and the moves as buttons.
function crisisSec() {
  const G = P.G;
  if (!G.crx || !(G.crx.on || G.crx.wall || (G.crx.past && G.crx.past.length))) return null;
  const lines = crisisView(G);
  const moves = lines.map((l) => l.match(/^\s*'crisis (\w+)'\s+(.*)$/)).filter(Boolean);
  const text = lines.filter((l) => !/^\s*'crisis \w+'/.test(l) && !/^\s*Moves:\s*$/.test(l)).join('\n');
  const row = moves.map((m) => cmdBtn(m[2].length > 70 ? m[2].slice(0, 68) + '…' : m[2], `crisis ${m[1]}`, { ...P_BTN, title: m[2] }));
  if (G.crx.wall && !G.crx.wall.done) row.push(cmdBtn('Reorganize', 'reorg', { ...P_BTN, title: 'Give the org structure: needs enough executives' }));
  return section(G.crx.on || G.crx.wall ? 'On fire' : 'Past crises', null, term(text, 'term-paper'), row.length ? h('div', { class: 'paper-row' }, row) : null);
}

// An open question: the board as text, the three sources and the four fixes as buttons.
function caseSec() {
  const G = P.G;
  if (!G.cs || !((G.cs.on && G.cs.on.t0 != null) || G.cs.past.length)) return null;
  const m = casesModel(G);
  const text = casesView(G).join('\n');
  const noF = G.focus.left < 1;
  const why = noF ? 'No focus left this week' : '';
  const row = [];
  if (m && m.pend == null) {
    if (m.dataLeft > 0) row.push(cmdBtn('Read the records', 'case data', { ...P_BTN, focus: true, ok: !noF, why, title: 'Never wrong, but only rules one explanation out' }));
    if (m.seeLeft > 0) row.push(cmdBtn('Go and see', 'case see', { ...P_BTN, focus: true, ok: !noF, why, title: `Right about 4 times in 5; costs ${m.seeCost.t}` }));
    for (const w of m.who.slice(0, 4)) row.push(cmdBtn(`Ask ${w.name.split(' ')[0]}`, `case ask ${w.id}`, { ...P_BTN, focus: true, ok: !noF, why, title: w.note || 'Right about 2 times in 3' }));
    m.sus.forEach((s, i) => { if (!s.out) row.push(cmdBtn(`Fix #${i + 1}: ${s.fix.length > 50 ? s.fix.slice(0, 48) + '…' : s.fix}`, `case call ${i + 1}`, { ...P_BTN, title: `${s.n} — ${s.price}`, confirm: `Commit to: ${s.fix} (${s.price})?` })); });
  }
  return section(m ? 'Open question' : 'Past questions', null, term(text, 'term-paper'), row.length ? h('div', { class: 'paper-row' }, row) : null);
}

function panelTeam() {
  const G = P.G;
  const rows = teamRows(G);
  const cands = candRows(G);
  const o = teamOptions(G);
  const c1 = energyDelta(G, '1on1'), ci = energyDelta(G, 'interview'), cr = energyDelta(G, 'recruit');
  const noFocus = G.focus.left < 1;
  const why = noFocus ? 'No focus left this week' : '';
  const out = [];

  const people = [];
  if (o.cofounder) {
    const c = o.cofounder;
    people.push(h('li', { class: 'row' }, h('div', { class: 'row-main' }, h('div', { class: 'row-t' }, c.name, h('span', { class: 'tag' }, 'cofounder')), h('div', { class: 'row-s' }, `${c.title}, skill ${c.skill}`, h('span', null, `${c.pct.toFixed(1)}% equity`), h('span', null, c.salary ? money(c.salary) + '/yr' : 'no salary')), h('div', { class: 'meter-row' }, h('span', { class: 'meter-cap' }, `conviction ${c.conviction}${c.conviction < 40 ? ' ⚠' : ''}`), meter(c.conviction / 100, c.conviction < 40 ? 'bad' : c.conviction < 55 ? 'warn' : 'ok')))));
  }
  const shown = rows.length > 30 ? rows.slice().sort((a, b) => a.morale - b.morale).slice(0, 30) : rows;
  for (const e of shown) {
    people.push(
      h(
        'li',
        { class: 'row' },
        h(
          'div',
          { class: 'row-main' },
          h('div', { class: 'row-t' }, h('span', { class: 'row-n' }, h('span', { class: 'row-id' }, '#' + e.id + ' '), e.name), e.traits.map((t) => h('span', { class: 'tag' }, t))),
          h('div', { class: 'row-s' }, `${e.role}, skill ${e.skill}`, h('span', null, `${money(e.salary)} + ${e.equity.toFixed(2)}%`), h('span', null, `${e.weeks}w in`)),
          h('div', { class: 'meter-row' }, h('span', { class: 'meter-cap' }, `morale ${e.morale}${e.low ? ' ⚠' : ''}`), meter(e.morale / 100, e.morale < 35 ? 'bad' : e.morale < 45 ? 'warn' : 'ok')),
        ),
        h('div', { class: 'row-act' }, cmdBtn('1:1', `1on1 ${e.id}`, { ...P_BTN, focus: true, energy: c1, ok: !noFocus, why, title: 'Boost morale and learn what is really going on' }), cmdBtn('fire', `fire ${e.id}`, { ...P_BTN, cls: 'btn-danger', confirm: `fire ${e.name.split(' ')[0]}?`, title: 'Let them go (4 weeks severance)' })),
      ),
    );
  }
  out.push(execSec());
  out.push(section(`People`, rows.length ? `${plural(rows.length, 'employee')}, payroll ${money(o.payrollMo)}/mo` : 'no employees yet', people.length ? h('ul', { class: 'rows' }, people) : h('p', { class: 'empty' }, 'It is just you. Recruit below, or meet people with network.'), rows.length > 30 ? h('p', { class: 'note' }, `Showing the 30 least happy of ${rows.length}. Reach anyone else from the command line: 1on1 <#>, fire <#>.`) : null));

  if (cands.length) {
    out.push(
      section(
        'Candidates',
        'they take other jobs if you wait',
        h(
          'ul',
          { class: 'rows' },
          cands.map((c) => {
            const sal = h('input', { type: 'text', inputmode: 'decimal', class: 'in in-s', placeholder: money(c.ask).replace('$', ''), 'aria-label': `Salary offer for ${c.name}` });
            const eq = h('input', { type: 'text', inputmode: 'decimal', class: 'in in-xs', placeholder: String(c.askEq), 'aria-label': `Equity percent for ${c.name}` });
            const custom = h(
              'form',
              {
                class: 'inline row-wide',
                onsubmit: (ev) => {
                  ev.preventDefault();
                  const s = cleanNum(sal.value) || String(c.ask);
                  const q = cleanNum(eq.value);
                  issue(`offer ${c.id} ${s}${q ? ' ' + q : ''}`, P_BTN);
                },
              },
              h('span', { class: 'inline-k' }, 'or offer $'),
              sal,
              h('span', { class: 'inline-k' }, '+'),
              eq,
              h('span', { class: 'inline-k' }, '%'),
              h('button', { type: 'submit', class: 'btn btn-quiet' }, 'send'),
            );
            return h(
              'li',
              { class: 'row' },
              h(
                'div',
                { class: 'row-main' },
                h('div', { class: 'row-t' }, h('span', { class: 'row-n' }, h('span', { class: 'row-id' }, '#' + c.id + ' '), c.name), c.traits.map((t) => h('span', { class: 'tag' }, t))),
                h('div', { class: 'row-s' }, `${c.role}, skill ${c.skill}`, h('span', null, `asks ${money(c.ask)} + ${c.askEq}%`), h('span', { class: c.weeksLeft <= 1 ? 'hot' : '' }, `${c.weeksLeft}w left`), h('span', null, c.interviewed ? 'interviewed' : 'not interviewed')),
              ),
              h('div', { class: 'row-act' }, c.interviewed ? null : cmdBtn('interview', `interview ${c.id}`, { ...P_BTN, focus: true, energy: ci, ok: !noFocus, why, title: 'Reveal real skill and hidden traits' }), cmdBtn(c.countered ? 'accept counter' : 'offer their ask', `offer ${c.id}`, { ...P_BTN, cls: 'btn-go', title: `${money(c.ask)} + ${c.askEq}% equity` })),
              custom,
            );
          }),
        ),
      ),
    );
  }

  const roles = recruitRoles(G);
  out.push(section('Recruit', '1 focus per search', h('div', { class: 'btn-row' }, roles.map((r) => cmdBtn(r.exec ? r.name : r.key, `recruit ${r.key}`, { ...P_BTN, focus: true, energy: cr, ok: r.ok && !noFocus, why: r.why || why, title: `Find ${r.name} candidates` }))), roles.some((r) => r.exec) ? null : h('p', { class: 'note' }, 'Executives will talk to you after a Seed round.')));

  const run = [];
  if (o.crunch) run.push(h('div', { class: 'toggle' }, h('span', null, 'Crunch', h('small', null, '+25% output, morale bleeds')), cmdBtn(o.crunch.on ? 'on' : 'off', `crunch ${o.crunch.on ? 'off' : 'on'}`, { ...P_BTN, cls: 'switch' + (o.crunch.on ? ' switch-on' : ''), title: o.crunch.on ? 'Turn crunch off' : 'Turn crunch on' })));
  if (o.office) run.push(h('div', { class: 'toggle' }, h('span', null, 'Office', h('small', null, 'morale up, cost up')), cmdBtn(o.office.on ? 'on' : 'off', `office ${o.office.on ? 'off' : 'on'}`, { ...P_BTN, cls: 'switch' + (o.office.on ? ' switch-on' : ''), title: o.office.on ? 'End the lease' : 'Lease an office' })));
  if (o.bulkHire) {
    const n = h('input', { type: 'number', min: '1', max: '40', value: '2', class: 'in in-xs', 'aria-label': 'How many to hire' });
    const role = h('select', { class: 'in', 'aria-label': 'Role to hire' }, ['eng', 'design', 'sales', 'marketing', 'support', 'ops'].map((r) => h('option', { value: r }, r)));
    run.push(h('form', { class: 'inline', onsubmit: (ev) => (ev.preventDefault(), issue(`hire ${parseInt(n.value, 10) || 1} ${role.value}`, P_BTN)) }, h('span', { class: 'inline-k' }, 'Bulk hire'), n, role, h('button', { type: 'submit', class: 'btn' }, 'brief recruiters'), h('small', { class: 'note' }, '15% agency fee, average talent')));
  }
  if (o.layoff) {
    const n = h('input', { type: 'number', min: '1', max: String(Math.max(1, rows.length)), value: '1', class: 'in in-xs', 'aria-label': 'How many to lay off' });
    const dept = h('select', { class: 'in', 'aria-label': 'Department' }, h('option', { value: '' }, 'weakest, company-wide'), ['eng', 'sales', 'marketing', 'support', 'ops'].map((r) => h('option', { value: r }, r)));
    const go = h('button', { type: 'submit', class: 'btn btn-danger' }, 'lay off');
    let armed = false;
    run.push(
      h(
        'form',
        {
          class: 'inline',
          onsubmit: (ev) => {
            ev.preventDefault();
            if (!armed) {
              armed = true;
              go.textContent = 'really? click again';
              setTimeout(() => ((armed = false), (go.textContent = 'lay off')), 4000);
              return;
            }
            issue(`layoff ${parseInt(n.value, 10) || 1}${dept.value ? ' ' + dept.value : ''}`, P_BTN);
          },
        },
        h('span', { class: 'inline-k' }, 'Layoff'),
        n,
        dept,
        go,
      ),
    );
  }
  if (run.length) out.push(section('Running the team', null, run));
  if (rows.length) out.push(h('details', { class: 'fold' }, h('summary', null, 'Team report'), term(view('team'))));
  return out;
}

function panelRoadmap() {
  const G = P.G;
  const m = roadmapModel(G);
  const out = [];
  const modeHint = { ship: 'Fast and messy: +30% speed, tech debt piles up.', balanced: 'A sane middle.', craft: 'Slow and clean: −28% speed, higher quality, little debt.' };
  out.push(section('Engineering style', null, h('div', { class: 'segctl', role: 'group', 'aria-label': 'Engineering mode' }, ['ship', 'balanced', 'craft'].map((k) => cmdBtn(k, `mode ${k}`, { ...P_BTN, cls: 'segbtn' + (m.mode === k ? ' on' : ''), title: modeHint[k] }))), h('p', { class: 'note' }, modeHint[m.mode], ` Quality ${m.quality}, tech debt ${m.debt}%.`)));

  if (!m.mvp.done) out.push(section('MVP', `${m.mvp.built} of ${m.mvp.need} build points`, meter(m.mvp.frac), h('p', { class: 'note' }, 'All building goes into the MVP until it works. The ideas below are for after launch; talking to customers shows which ones matter.')));
  else if (!m.launched) out.push(section('MVP', 'done', h('p', { class: 'note' }, 'The MVP works. Launch it from the action bar.')));

  if (m.canBuild) {
    const label = (x) => (typeof x === 'number' ? (m.features.find((f) => f.id === x) || {}).name || `#${x}` : x);
    const valid = (x) => x != null && (typeof x !== 'number' || m.features.some((f) => f.id === x));
    const line = [m.cur, ...m.queue].filter(valid);
    out.push(
      section(
        'Now building',
        null,
        m.cur == null ? h('p', { class: 'empty warn' }, '⚠ Nothing is assigned. Engineers are puttering on cleanup.') : h('ol', { class: 'queue' }, line.map((x, i) => h('li', null, h('span', { class: 'queue-n' }, i === 0 ? 'now' : 'then'), label(x), i > 0 ? cmdBtn('remove', `build ${line.filter((y) => y !== x).join(' ')}`, { ...P_BTN, cls: 'btn-quiet', title: 'Take this out of the queue' }) : null))),
        h('div', { class: 'btn-row' }, cmdBtn('build refactor', `build ${['refactor', ...line.filter((x) => x !== 'refactor')].join(' ')}`, { ...P_BTN, title: 'Pay down tech debt' }), cmdBtn('build polish', `build ${['polish', ...line.filter((x) => x !== 'polish')].join(' ')}`, { ...P_BTN, title: 'Raise product quality' })),
      ),
    );
  }

  const line = [m.cur, ...m.queue].filter((x) => x != null);
  const stars = (f) => (f.stars == null ? h('span', { class: 'stars unknown', title: 'Unknown demand: talk to customers' }, '?????') : h('span', { class: 'stars', title: f.known === 1 ? 'Rough guess' : 'Confirmed by customers' }, '★'.repeat(f.stars), h('span', { class: 'stars-off' }, '☆'.repeat(5 - f.stars)), h('small', null, f.known === 1 ? ' rough' : ' confirmed')));
  out.push(
    section(
      'Feature ideas',
      `${m.features.length} on the roadmap`,
      m.features.length
        ? h(
            'ul',
            { class: 'rows' },
            m.features.map((f) =>
              h(
                'li',
                { class: 'row' + (f.current ? ' row-on' : '') },
                h('div', { class: 'row-main' }, h('div', { class: 'row-t' }, h('span', { class: 'row-n' }, h('span', { class: 'row-id' }, '#' + f.id + ' '), f.name), f.current ? h('span', { class: 'tag tag-on' }, 'building') : f.queuePos ? h('span', { class: 'tag' }, `queued ${f.queuePos}`) : null), h('div', { class: 'row-s' }, stars(f), h('span', null, f.done > 0 ? `${f.done}/${f.cost} pts` : `cost ${f.cost}`), h('span', null, f.effect)), f.done > 0 ? meter(f.frac) : null),
                h(
                  'div',
                  { class: 'row-act' },
                  f.current ? null : cmdBtn('build', `build ${[f.id, ...line.filter((x) => x !== f.id)].join(' ')}`, { ...P_BTN, cls: 'btn-go', ok: m.canBuild, why: 'Finish the MVP first', title: 'Start on this now' }),
                  f.current || f.queuePos || !m.canBuild || m.cur == null ? null : cmdBtn('queue', `build ${[...line, f.id].join(' ')}`, { ...P_BTN, title: 'Build after the current work' }),
                ),
              ),
            ),
          )
        : h('p', { class: 'empty' }, 'No ideas yet. Talk to customers to find some.'),
    ),
  );
  if (m.shipped.length) out.push(section('Shipped', String(m.shipped.length), h('p', { class: 'note' }, m.shipped.join(', '))));

  const extra = [];
  if (m.contract) extra.push(h('div', { class: 'toggle' }, h('span', null, 'Dev shop', h('small', null, '$6k a week, steady but sloppy')), cmdBtn(m.contract.on ? 'on' : 'off', `contract ${m.contract.on ? 'off' : 'on'}`, { ...P_BTN, cls: 'switch' + (m.contract.on ? ' switch-on' : ''), title: m.contract.on ? 'End the contract' : 'Hire a dev shop' })));
  if (m.pivot) extra.push(h('div', { class: 'toggle' }, h('span', null, 'Pivot', h('small', null, m.pivot.cooldown ? `the team needs ${m.pivot.cooldown} more weeks` : 'new market, re-rolls fit, loses about 60% of customers')), cmdBtn('pivot', 'pivot confirm', { ...P_BTN, cls: 'btn-danger', confirm: 'pivot the company?', ok: !m.pivot.cooldown && !m.pivot.early, why: m.pivot.early ? 'Test this idea first' : 'Too soon after the last pivot' })));
  if (extra.length) out.push(section('Bigger moves', null, extra));
  return out;
}

function panelMarket() {
  const G = P.G;
  const out = [];
  const mk = marketModel(G);
  const busy = !!pendingEvent();
  const noFocus = G.focus.left < 1;
  const why = noFocus ? 'No focus left this week' : '';
  const ct = energyDelta(G, 'talk');
  if (!mk) return [h('p', { class: 'empty' }, 'This version of the game has no customer segments.')];

  const want = (w) => (w == null ? h('span', { class: 'tag tag-q', title: 'Unknown must-have: keep interviewing them' }, '?') : h('span', { class: 'tag' + (w.shipped ? ' tag-on' : ''), title: w.shipped ? 'Shipped' : w.roadmapId ? `On the roadmap as #${w.roadmapId}` : 'Not on the roadmap yet' }, w.shipped ? '✔ ' : '', w.name, !w.shipped && w.roadmapId ? ` #${w.roadmapId}` : ''));
  out.push(
    section(
      'Who is it for?',
      mk.hasTarget ? plural(mk.served.length, 'segment') + ' targeted' : 'no target yet',
      mk.hasTarget ? null : h('p', { class: 'empty warn' }, '⚠ You are selling to everyone, which drags fit down. Interview the segments, then commit to the one that reacts best.'),
      mk.cooldown ? h('p', { class: 'note' }, `You repositioned recently. The team and the market need ${plural(mk.cooldown, 'more week')} of consistency before the next change.`) : null,
      h(
        'ul',
        { class: 'rows' },
        mk.segments.map((sg) =>
          h(
            'li',
            { class: 'row' + (sg.served ? ' row-on' : '') },
            h(
              'div',
              { class: 'row-main' },
              h('div', { class: 'row-t' }, h('span', { class: 'row-n' }, h('span', { class: 'row-id' }, '#' + sg.i + ' '), sg.name), sg.primary ? h('span', { class: 'tag tag-on' }, 'your target') : sg.served ? h('span', { class: 'tag tag-on' }, 'also serving') : null),
              h('div', { class: 'row-s' }, plural(sg.talks, 'interview'), h('span', null, sg.pays == null ? 'pays ?' : `pays about ${sg.pays}× list`), h('span', null, sg.channel == null ? 'reach via ?' : `reach via ${sg.channel}`), h('span', null, sg.size == null ? 'size ?' : `${sg.size.word}, ${sg.size.pct}% of the market`)),
              sg.read == null ? h('div', { class: 'row-s' }, 'no read yet: talk to them') : h('div', { class: 'meter-row', title: 'Share who would be “very disappointed” without the product. 40% is product-market fit.' }, h('span', { class: 'meter-cap' }, `fit read ${sg.readText}`), meter(sg.read / 100, sg.read >= 40 ? 'good' : 'ok', 0.4)),
              h('div', { class: 'row-s wants' }, h('span', { class: 'wants-k' }, 'must-haves'), sg.wants.map(want)),
            ),
            h(
              'div',
              { class: 'row-act' },
              cmdBtn('talk', `talk ${sg.i}`, { ...P_BTN, focus: true, energy: ct, ok: !noFocus, why, title: 'Interview this segment: tighter fit read, their must-haves, what they pay, how to reach them' }),
              sg.primary ? null : cmdBtn(mk.hasTarget ? 'retarget' : 'target', `target ${sg.i}`, { ...P_BTN, cls: 'btn-go', ok: sg.canTarget, why: sg.targetWhy, confirm: mk.hasTarget ? 'switch target?' : null, title: mk.hasTarget ? 'Point the whole company at this segment instead (some leads and brand are lost)' : 'Point the company at this segment' }),
              mk.hasTarget && !sg.served ? cmdBtn('expand', `target add ${sg.i}`, { ...P_BTN, ok: sg.canAdd, why: sg.addWhy, title: 'Serve this segment as well: bigger market, blended fit' }) : null,
            ),
          ),
        ),
      ),
      h('p', { class: 'note' }, 'Each segment loves or shrugs at the same product differently, and has two must-have features. 40% “very disappointed” is product-market fit.'),
      mk.hasTarget ? h('div', { class: 'btn-row' }, cmdBtn('sell to everyone again', 'target all', { ...P_BTN, cls: 'btn-quiet', confirm: 'drop the target?', ok: !mk.cooldown, why: 'You repositioned recently' })) : null,
    ),
  );

  const dm = typeof view$.dealsModel === 'function' ? view$.dealsModel(G) : null;
  if (dm && dm.launched) {
    out.push(
      section(
        'Named deals',
        `${dm.deals.length} open, ${dm.won} won, ${dm.lost} lost`,
        term(view('deals')),
        dm.deals.length
          ? h(
              'ul',
              { class: 'rows' },
              dm.deals.map((d) =>
                h(
                  'li',
                  { class: 'row' },
                  h(
                    'div',
                    { class: 'row-main' },
                    h('div', { class: 'row-t' }, h('span', { class: 'row-n' }, h('span', { class: 'row-id' }, '#' + d.id + ' '), d.name), d.mine ? null : h('span', { class: 'tag' }, 'not your target'), d.owner ? h('span', { class: 'tag' }, d.asked ? `${d.owner} wants you in the room` : `${d.owner} has it`) : null),
                    h('div', { class: 'row-s' }, d.weeksLeft ? `decides in ${plural(d.weeksLeft, 'week')}` : 'decides this week', d.from ? h('span', null, `intro from ${d.from}`) : null, d.discounted ? h('span', null, '25% off offered') : null, d.promised ? h('span', null, `promised “${d.promised}”`) : null),
                  ),
                  h(
                    'div',
                    { class: 'btn-row row-wide' },
                    d.owner && !d.asked
                      ? cmdBtn('take it back', `deal ${d.id} take`, { ...P_BTN, cls: 'btn-quiet', confirm: `${d.owner} will read it as a verdict (morale −8)`, title: 'Put this deal back on your own desk' })
                      : cmdBtn(d.asked ? 'join the closing meeting' : 'work', `work ${d.id}`, { ...P_BTN, focus: true, energy: dm.energy, ok: !noFocus, why, title: d.asked ? 'The buyer asked to meet the founder before deciding: their answer comes out of this meeting' : 'A working session on this deal: find what is in the way, then demo, proposal, close' }),
                    d.canPromise ? cmdBtn('promise', `deal ${d.id} promise`, { ...P_BTN, title: 'Promise the missing feature within 8 weeks of signing. They cancel if it does not ship.' }) : null,
                    cmdBtn('discount', `deal ${d.id} discount`, { ...P_BTN, ok: !d.discounted, why: 'A discount is already on the table', title: '25% off the first year: answers price, rival and timing objections' }),
                    cmdBtn('drop', `deal ${d.id} drop`, { ...P_BTN, cls: 'btn-quiet', confirm: 'let it go?', title: 'Walk away from this deal' }),
                  ),
                ),
              ),
            )
          : null,
      ),
    );
  }

  const gr = growthModel(G);
  if (gr) {
    if (!gr.launched) out.push(section('Growth experiments', null, h('p', { class: 'empty' }, 'Experiments unlock after launch.')));
    else if (busy) out.push(section('Growth experiments', null, h('p', { class: 'empty' }, 'Decide first; the ideas will be here after.')));
    else {
      const text = view('exp'); // also refreshes this quarter's ideas
      const g2 = growthModel(G);
      out.push(
        section(
          'Growth experiments',
          `${g2.running.length} of ${g2.slots} running, ${g2.won.length} won`,
          term(text),
          g2.menu.length ? h('div', { class: 'btn-row' }, g2.menu.map((m) => cmdBtn(`run ${m.n}: ${m.name}`, `exp ${m.n}`, { ...P_BTN, focus: true, energy: g2.energy, ok: !noFocus && !g2.full, why: g2.full ? 'Every experiment slot is in use' : why, title: `${m.desc}. Results in ${m.weeks} weeks.` }))) : null,
        ),
      );
    }
  }
  out.push(section('What drives your numbers', null, term(view('why'))));
  return out;
}

function panelInbox() {
  const G = P.G;
  const items = inboxModel(G);
  const fresh = (G.lastW && G.lastW.newOpp) || 0;
  if (!items.length) return [section('Opportunities', null, h('p', { class: 'empty' }, 'Inbox zero. Opportunities show up here most weeks, and they expire if you ignore them.'))];
  return [
    section(
      'Opportunities',
      'optional, and they expire',
      h(
        'ul',
        { class: 'rows' },
        items.map((it) =>
          h(
            'li',
            { class: 'row' },
            h(
              'div',
              { class: 'row-main' },
              h('div', { class: 'row-t' }, h('span', { class: 'row-n' }, h('span', { class: 'row-id' }, '#' + it.id + ' '), it.title), it.id === fresh ? h('span', { class: 'tag tag-on' }, 'new') : null),
              h('div', { class: 'row-s' }, it.focus || it.cash ? [it.focus ? plural(it.focus, 'focus', 'focus') : null, it.cash ? money(it.cash) : null].filter(Boolean).join(' + ') : 'free', h('span', { class: it.weeksLeft <= 1 ? 'hot' : '' }, `${it.weeksLeft}w left`)),
            ),
            h('div', { class: 'row-act' }, cmdBtn('take it', `do ${it.id}`, { ...P_BTN, cls: 'btn-go', focus: it.focus, energy: it.focus > 0 ? it.energy : null, ok: it.ok, why: it.why }), cmdBtn('skip', `skip ${it.id}`, { ...P_BTN, cls: 'btn-quiet', title: 'Archive it' })),
          ),
        ),
      ),
    ),
  ];
}

function numForm(label, cmd, cur, note, o = {}) {
  const input = h('input', { type: 'text', inputmode: 'decimal', class: 'in in-s', placeholder: cur, 'aria-label': label });
  return h(
    'form',
    {
      class: 'inline',
      onsubmit: (ev) => {
        ev.preventDefault();
        const v = cleanNum(input.value);
        if (v) issue(`${cmd} ${v}`, P_BTN);
      },
    },
    h('span', { class: 'inline-k' }, label),
    h('span', { class: 'inline-k' }, '$'),
    input,
    h('button', { type: 'submit', class: 'btn' }, 'set'),
    (o.presets || []).map(([l, v]) => cmdBtn(l, `${cmd} ${v}`, { ...P_BTN, cls: 'btn-quiet' })),
    note ? h('small', { class: 'note' }, note) : null,
  );
}
function panelMoney() {
  const G = P.G;
  const m = moneyModel(G);
  const out = [];
  out.push(section('History', `${m.cashHistory.length} weeks`, h('div', { class: 'charts' }, h('figure', null, h('figcaption', null, 'Company cash'), sparkline(m.cashHistory, { label: 'Company cash', endWeek: G.week, tall: true })), h('figure', null, h('figcaption', null, 'MRR'), sparkline(m.mrrHistory, { label: 'MRR', endWeek: G.week, tall: true })))));
  const ctl = [];
  if (m.launched) {
    ctl.push(numForm('Price per month', 'price', money(m.price).replace('$', ''), `your current customers value it at about ${money(m.perceived)}`));
    ctl.push(numForm('Ads per week', 'ads', money(m.ads).replace('$', ''), 'paid growth before fit is a bonfire', { presets: m.ads ? [['stop ads', '0']] : [] }));
  }
  ctl.push(numForm('Your salary per year', 'salary', money(m.salary).replace('$', ''), `your living costs are ${money(m.livingYr)} a year`, { presets: [['cover living costs', String(Math.ceil(m.livingYr / 1000) * 1000)], ...(m.salary ? [['pay nothing', '0']] : [])] }));
  out.push(section('Decisions', 'free, no focus', ctl));
  out.push(section('Finance', 'monthly run-rate', term(view('finance'))));
  const big = [];
  if (m.expand) big.push(h('div', { class: 'toggle' }, h('span', null, 'Expand to a new market', h('small', null, m.expand.left > 0 ? `${money(m.expand.cost)}, live in about 16 weeks` : 'you are already everywhere')), cmdBtn('expand', 'expand', { ...P_BTN, confirm: `spend ${money(m.expand.cost)}?`, ok: m.expand.left > 0 })));
  if (m.ipo) big.push(h('div', { class: 'toggle' }, h('span', null, 'IPO', h('small', null, m.ipo.prepping ? 'already in motion' : 'needs $80M ARR and a CFO, $4M in fees')), cmdBtn('ipo', 'ipo', { ...P_BTN, confirm: 'file the S-1?', ok: !m.ipo.prepping })));
  if (m.banker) {
    big.push(h('div', { class: 'toggle' }, h('span', null, 'Sell the company', h('small', null, m.banker.running ? `your banker expects offers in about ${m.banker.inWeeks}w` : 'a banker shops you to buyers for a retainer; you can still say no to the offer')), m.banker.running ? null : cmdBtn('hire a banker', 'banker confirm', { ...P_BTN, confirm: 'pay the retainer?' })));
    if (!m.banker.running && !pendingEvent()) big.push(term(view('banker'), 'term-note'));
  }
  big.push(h('div', { class: 'toggle' }, h('span', null, 'Shut down', h('small', null, 'wind the company down gracefully and end this run')), cmdBtn('shut down', 'shutdown confirm', { ...P_BTN, cls: 'btn-danger', confirm: `end ${G.co.name} for good?` })));
  out.push(section('Company', null, big));
  return out;
}

function panelRaise() {
  const G = P.G;
  const r = raiseModel(G);
  const out = [];
  const noFocus = G.focus.left < 1;
  const why = noFocus ? 'No focus left this week' : '';
  const cp = energyDelta(G, 'pitch'), cd = energyDelta(G, 'deck');
  if (!r.open) {
    out.push(
      section(
        'Not raising',
        `${r.stage} stage, funding climate ${r.climate}`,
        r.cooldown ? h('p', { class: 'empty warn' }, `⚠ Word travels. Investors need ${r.cooldown} more weeks before they will look again.`) : null,
        r.rounds.length
          ? h(
              'ul',
              { class: 'rows' },
              r.rounds.map((x) => {
                const amt = h('input', { type: 'text', inputmode: 'decimal', class: 'in in-s', placeholder: money(x.typ).replace('$', ''), 'aria-label': `${x.name} amount` });
                const post = h('input', { type: 'text', inputmode: 'decimal', class: 'in in-s', placeholder: money(Math.round(x.fair / 1e5) * 1e5).replace('$', ''), 'aria-label': `${x.name} post-money valuation` });
                return h(
                  'li',
                  { class: 'row' },
                  h(
                    'div',
                    { class: 'row-main' },
                    h('div', { class: 'row-t' }, x.name, x.safe ? h('span', { class: 'tag' }, 'SAFEs') : h('span', { class: 'tag' }, 'priced, needs a lead')),
                    h('div', { class: 'row-s' }, `typically ${money(x.typ)} at about ${money(x.fair)} post`, x.mrrT ? h('span', null, `they want about ${money(x.mrrT)} MRR${x.why ? '; ' + x.why : ''}`) : null),
                    h('div', { class: 'row-s' }, badge(x.tone, x.tone === 'good' ? '✓' : x.tone === 'warn' ? '~' : '✗', x.read)),
                    h(
                      'form',
                      {
                        class: 'inline',
                        onsubmit: (ev) => {
                          ev.preventDefault();
                          const a = cleanNum(amt.value), p = cleanNum(post.value);
                          issue(`raise ${x.key}${a || p ? ' ' + (a || x.typ) : ''}${p ? ' ' + p : ''}`, P_BTN);
                        },
                      },
                      h('span', { class: 'inline-k' }, 'raise $'),
                      amt,
                      h('span', { class: 'inline-k' }, 'at $'),
                      post,
                      h('span', { class: 'inline-k' }, 'post'),
                      h('button', { type: 'submit', class: 'btn btn-go', 'aria-disabled': r.cooldown ? 'true' : null, data: { open: x.key } }, `open ${x.key} round`),
                    ),
                  ),
                );
              }),
            )
          : h('p', { class: 'empty' }, 'No round makes sense at this stage right now.'),
        h('div', { class: 'btn-row' }, cmdBtn('deck', 'deck', { ...P_BTN, focus: true, energy: cd, ok: !noFocus, why, title: 'Prep your pitch before raising' }), h('small', { class: 'note' }, r.deckPrep ? `deck prep ${r.deckPrep.toFixed(0)}/6` : 'Polish the deck before you open a round.')),
      ),
    );
  } else {
    const head = [r.targetHit ? `target reached, ${money(r.post)} post cap` : `raising ${money(r.target)} at ${money(r.post)} post${r.safe ? ' cap' : ''}`, `week ${r.week} of the process`];
    out.push(
      section(
        r.name,
        head.join(', '),
        h('div', { class: 'trio' }, h('div', { class: 'stat' }, h('span', { class: 'stat-k' }, 'Wired so far'), h('span', { class: 'stat-v' }, money(r.got))), h('div', { class: 'stat' }, h('span', { class: 'stat-k' }, 'Deck'), h('span', { class: 'stat-v stars' }, '★'.repeat(r.deckStars), h('span', { class: 'stars-off' }, '☆'.repeat(3 - r.deckStars)))), h('div', { class: 'stat' }, h('span', { class: 'stat-k' }, 'Kind'), h('span', { class: 'stat-v' }, r.safe ? 'SAFE, rolling' : 'priced round'))),
        r.targetHit ? h('p', { class: 'note' }, `Target hit. Keep pitching to oversubscribe (up to ${money(r.max)}), or close the round and get back to work.`) : null,
        r.closing ? h('p', { class: 'empty good' }, `Closing with your lead in ${r.closing.inWeeks}w. Lawyers are papering it; others can still pile in.`) : null,
        h('div', { class: 'btn-row' }, cmdBtn('deck', 'deck', { ...P_BTN, focus: true, energy: cd, ok: !noFocus, why, title: 'Improve pitch quality for this round' }), cmdBtn(r.got ? 'close round' : 'cancel round', 'raise cancel', { ...P_BTN, cls: 'btn-danger', confirm: r.got ? `stop at ${money(r.got)}?` : 'call it off?', title: r.got ? 'Keep what is wired and stop pitching' : 'Stop the process (investors cool off for weeks)' })),
      ),
    );
    const stLabel = (i) => {
      if (i.status === 'passed') return badge('bad', '✗', 'passed');
      if (i.status === 'sheet') return badge('good', '✓', i.sheet.signed ? 'term sheet signed' : 'term sheet');
      if (i.status === 'committed') return badge('good', '✓', r.safe ? `wired ${money(i.amount)}` : `in for ${money(i.amount)} once you have a lead`);
      if (i.status === 'waiting') return badge('idle', '…', `waiting to hear back (${i.waitWeeks}w)`);
      if (i.retryIn) return badge('idle', '…', `asked for time (${i.retryIn}w)`);
      return badge('idle', '○', i.step === 0 ? 'not pitched' : 'ready for the next meeting');
    };
    const order = { sheet: 0, open: 1, waiting: 2, committed: 3, passed: 4 };
    const list = r.investors.slice().sort((a, b) => order[a.status] - order[b.status]);
    out.push(
      section(
        'Investors',
        `${r.investors.filter((i) => i.status !== 'passed').length} still in play`,
        h(
          'ul',
          { class: 'rows' },
          list.map((i) =>
            h(
              'li',
              { class: 'row' + (i.status === 'passed' ? ' row-off' : '') + (i.sheet ? ' row-on' : '') },
              h(
                'div',
                { class: 'row-main' },
                h('div', { class: 'row-t' }, h('span', { class: 'row-n' }, h('span', { class: 'row-id' }, '#' + i.id + ' '), i.name), i.tier1 ? h('span', { class: 'tag tag-on' }, 'tier 1') : null, i.warm ? h('span', { class: 'tag' }, 'warm') : null, i.quirk ? h('span', { class: 'tag' }, i.quirk) : null),
                h('div', { class: 'row-s' }, i.type, i.bio ? h('span', null, i.bio) : null),
                h('div', { class: 'row-s' }, h('span', { class: 'steps', role: 'img', 'aria-label': `${i.step} of ${i.steps} meetings done` }, Array.from({ length: i.steps }, (_, k) => h('span', { class: 'pip' + (k < i.step ? ' on' : '') }))), stLabel(i)),
                i.note ? h('div', { class: 'quote' }, `“${i.note}”`) : null,
                i.sheet
                  ? h(
                      'div',
                      { class: 'sheet' },
                      h('p', null, `${money(i.sheet.amount)} at ${money(i.sheet.post)} post`, h('span', null, `${i.sheet.pref}x${i.sheet.part ? ' participating' : ''} preference`), i.sheet.board ? h('span', null, 'board seat') : null, h('span', null, `${i.sheet.pool}% option pool`), i.sheet.signed ? null : h('span', { class: i.sheet.expiresIn <= 1 ? 'hot' : '' }, `expires in ${i.sheet.expiresIn}w`)),
                      i.sheet.canAccept ? h('div', { class: 'btn-row' }, cmdBtn('accept', `accept ${i.id}`, { ...P_BTN, cls: 'btn-go', confirm: 'sign it?', title: 'Sign the term sheet; closes in about 2 weeks' }), i.sheet.negotiable.map((t) => cmdBtn(`negotiate ${t}`, `negotiate ${i.id} ${t}`, { ...P_BTN, title: 'Push back (risky without a competing term sheet)' }))) : null,
                    )
                  : null,
              ),
              h('div', { class: 'row-act' }, i.canPitch ? cmdBtn('pitch', `pitch ${i.id}`, { ...P_BTN, cls: 'btn-go', focus: true, energy: cp, ok: !noFocus, why, title: 'Advance this investor one step' }) : null),
            ),
          ),
        ),
      ),
    );
  }
  out.push(section('Cap table', null, term(view('cap'))));
  return out;
}

function panelRivals() {
  const m = rivalsModel(P.G);
  return [
    section(
      m.sector,
      `your quality ${m.quality}, funding climate ${m.climate}`,
      m.behind ? h('p', { class: 'empty warn' }, '⚠ A rival’s product is stronger than yours. It drags your conversion and retention. Raise quality: build polish, designers, craft mode.') : null,
      h(
        'ul',
        { class: 'rows' },
        m.rivals.map((r) =>
          h(
            'li',
            { class: 'row' + (r.alive ? '' : ' row-off') },
            h(
              'div',
              { class: 'row-main' },
              h('div', { class: 'row-t' }, r.alive ? '' : '✝ ', r.name, r.ahead ? h('span', { class: 'tag tag-warn' }, '▲ ahead of you') : null),
              r.alive ? [h('div', { class: 'row-s' }, `founder ${r.founder}`, h('span', null, `raised ${money(r.funding)}`), h('span', null, r.note || 'quiet lately')), h('div', { class: 'meter-row' }, h('span', { class: 'meter-cap' }, `product strength ${r.strength}`), meter(r.strength / 100, r.ahead ? 'warn' : 'ok', m.quality / 100))] : h('div', { class: 'row-s' }, `dead: ${r.fate}`),
            ),
            m.canAcquire && r.alive ? h('div', { class: 'row-act' }, cmdBtn('acquire', `acquire ${r.acquireIndex} confirm`, { ...P_BTN, confirm: `buy ${r.name}?`, title: 'Buy them for their customers and engineers; prices are listed below' })) : null,
          ),
        ),
      ),
      h('p', { class: 'note' }, 'The tick on each bar marks your own product quality.'),
      m.canAcquire && !pendingEvent() ? term(view('acquire'), 'term-note') : null,
    ),
    m.war
      ? section(
          'The war room',
          'three ways to go after your strongest rival',
          term(m.war.join('\n'), 'term-note'),
          h(
            'div',
            { class: 'row-act' },
            cmdBtn('poach their engineer', 'rival poach confirm', { ...P_BTN, confirm: 'make the offer?', title: 'A signing bonus if they come; the odds are listed above' }),
            cmdBtn('switching programme', 'rival switch confirm', { ...P_BTN, confirm: 'pay for the migration team?', title: 'Six weeks of customers moving over; the price is listed above' }),
            cmdBtn('publish a benchmark', 'rival compare confirm', { ...P_BTN, confirm: 'publish it?', title: 'Works only if your product holds up; see above' }),
          ),
        )
      : null,
  ];
}

function panelGoals() {
  const m = goalsModel(P.G);
  const list = (rows) =>
    h(
      'ul',
      { class: 'goals' },
      rows.map((g) => h('li', { class: g.done ? 'done' : '' }, h('span', { class: 'goal-m', 'aria-hidden': 'true' }, g.done ? '✔' : '·'), h('span', { class: 'goal-n' }, g.name), h('span', { class: 'goal-p' }, g.done ? `week ${g.week}` : g.side ? '' : pctStr(g.frac)), h('span', { class: 'goal-lp' }, `+${g.lp} LP`), !g.done && !g.side && g.frac > 0 ? meter(g.frac) : null)),
    );
  const v = vitals(P.G);
  const obj = v.objective
    ? section('This quarter’s objective', `${v.objective.weeksLeft}w left, +${v.objective.lp} LP`, h('p', { class: 'obj' }, v.objective.label), h('div', { class: 'meter-row' }, h('span', { class: 'meter-cap' }, `${v.objective.pct}%`), meter(v.objective.frac, v.objective.frac >= 1 ? 'good' : 'ok')))
    : section('This quarter’s objective', null, h('p', { class: 'empty' }, 'None right now. Quarterly planning comes up as a decision; pick one objective and hitting it banks legacy points.'));
  return [crisisSec(), caseSec(), obj, section('Milestones', `${m.banked} LP banked this run`, list(m.main)), section('Side quests', m.okrLp ? `${m.okrLp} LP from ${plural(m.okrs, 'objective')}` : null, list(m.side)), h('p', { class: 'note' }, 'Legacy points are banked the moment you hit a milestone or an objective. Spend them under Legacy; perks apply from your next company.')];
}

function perkShop(src) {
  const pr = P.profile;
  const rows = perkRows(pr);
  return h(
    'ul',
    { class: 'rows perks' },
    rows.map((p) =>
      h(
        'li',
        { class: 'row' + (p.owned ? ' row-on' : '') },
        h('div', { class: 'row-main' }, h('div', { class: 'row-t' }, p.name, p.owned ? h('span', { class: 'tag tag-on' }, 'owned') : null, p.needsExit ? h('span', { class: 'tag' }, 'requires an exit') : null), h('div', { class: 'row-s' }, p.desc)),
        h('div', { class: 'row-act' }, p.owned ? null : cmdBtn(`buy, ${p.cost} LP`, `buy ${p.key}`, { src, free: true, cls: 'btn-go', ok: p.canBuy, why: p.needsExit ? 'Requires a prior exit' : `Costs ${p.cost} LP, you have ${pr.lp}` })),
      ),
    ),
  );
}
function legacyRecord() {
  const pr = P.profile;
  const ach = Object.keys(pr.ach || {}).filter((a) => ACHIEVEMENTS[a]);
  const out = [];
  out.push(section('Achievements', `${ach.length} of ${Object.keys(ACHIEVEMENTS).length}`, ach.length ? h('ul', { class: 'plain' }, ach.map((a) => h('li', null, h('b', null, ACHIEVEMENTS[a].n), ' ', ACHIEVEMENTS[a].d))) : h('p', { class: 'empty' }, 'None yet.')));
  if (pr.runs.length) out.push(section('Past companies', String(pr.runs.length), h('ul', { class: 'plain' }, pr.runs.slice().reverse().map((r) => h('li', null, h('b', null, r.co), ` ${(SECTORS[r.sector] || {}).name || r.sector}. ${r.title}, week ${r.week}. Peak MRR ${money(r.peakMrr)}, net worth ${money(r.netWorth)}, +${r.lp} LP.`)))));
  return out;
}
function panelLegacy() {
  const pr = P.profile;
  return [section('Perks', `${pr.lp} LP to spend, ${pr.lpTotal} earned lifetime`, h('p', { class: 'note' }, 'Perks are permanent. Anything you buy now applies from your next company.'), perkShop('panel')), ...legacyRecord()];
}

function panelWorld() {
  const msg = h('input', { type: 'text', class: 'in in-wide', maxlength: '240', placeholder: 'leave a note in the feed', 'aria-label': 'Message' });
  const form = h(
    'form',
    {
      class: 'inline',
      onsubmit: (ev) => {
        ev.preventDefault();
        const text = msg.value.trim();
        if (!text) return;
        // straight to the adapter: exec() would split the message on commas
        const lines = world.say(text);
        pushLog({ cmd: 'say ' + text, text: lines.join('\n'), week: P.G ? P.G.week : 0 });
        save();
        render();
      },
    },
    msg,
    h('button', { type: 'submit', class: 'btn' }, 'say'),
  );
  const rank = term(world.rank().join('\n'));
  // reading the feed marks it as seen; only count that when the panel is on screen
  const seen = P.meta.feedSeen || 0;
  const feed = term(world.feed().join('\n'));
  if (getComputedStyle($panel).display === 'none') P.meta.feedSeen = seen;
  const hall = term(world.hall().join('\n'));
  return [section('Leaderboard', null, rank), section('Feed', null, feed, form), section('Hall of fame', null, hall)];
}

// ───────────────────────── render: decisions ─────────────────────────
function renderDecision(nudge) {
  const ev = pendingEvent();
  $game.classList.toggle('locked', !!ev);
  if (!ev) {
    $decision.hidden = true;
    $decision.replaceChildren();
    decisionMin = false;
    decisionKey = '';
    return;
  }
  const G = P.G;
  const key = `${ev.id}:${G.week}:${G.evq.length}:${ev.title}`;
  const fresh = key !== decisionKey;
  decisionKey = key;
  const more = G.evq.length - 1;
  $decision.hidden = false;
  $decision.classList.toggle('min', decisionMin);
  if (decisionMin) {
    $decision.replaceChildren(h('div', { class: 'memo-bar' }, h('span', null, 'Decision waiting: ', h('b', null, ev.title)), h('button', { type: 'button', class: 'btn btn-paper', data: { act: 'memo-open' } }, 'decide')));
    return;
  }
  const card = h(
    'div',
    { class: 'memo' + (fresh ? ' memo-in' : '') + (nudge && !fresh ? ' memo-nudge' : ''), role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'memo-t' },
    h('p', { class: 'memo-k' }, `Week ${G.week}`, more > 0 ? h('span', null, `${more} more waiting`) : null),
    h('h2', { class: 'memo-t', id: 'memo-t' }, ev.title),
    h('div', { class: 'memo-x' }, ev.text.split('\n').map((p) => h('p', null, p))),
    h('ol', { class: 'memo-c' }, ev.choices.map((c, i) => h('li', null, h('button', { type: 'button', class: 'choice', data: { cmd: `choose ${i + 1}` }, 'data-free': true }, h('kbd', null, String(i + 1)), h('span', null, c))))),
    h('p', { class: 'memo-f' }, h('span', null, 'Everything else waits until you decide.'), h('button', { type: 'button', class: 'linkish', data: { act: 'memo-min' } }, 'Look over the company first')),
  );
  $decision.replaceChildren(h('div', { class: 'scrim', data: { act: 'memo-min' } }), card);
  if (fresh || nudge) {
    const first = card.querySelector('.choice');
    if (first && keyboardUser) first.focus({ preventScroll: true });
  }
}

// ───────────────────────── render: the desk (start / end) ─────────────────────────
function deskHead() {
  return h('header', { class: 'desk-head' }, h('span', { class: 'brand' }, 'DEFAULT ALIVE'), h('span', { class: 'desk-sub' }, 'a startup founder simulator'), menu());
}
function renderDesk(sc) {
  const pr = P.profile;
  const kids = [deskHead()];
  if (sc === 'end') {
    const o = P.G.over;
    kids.push(
      h(
        'main',
        { class: 'sheet-wrap' },
        h(
          'article',
          { class: 'paper' },
          h('p', { class: 'paper-k' }, `${P.G.co.name}, week ${o.week}`),
          h('h1', { class: 'paper-t' }, endTitle(o)),
          term(ui.obit || `${o.title} — ${P.G.co.name}\n${o.text || ''}`, 'term-paper'),
          h('div', { class: 'paper-row' }, h('div', { class: 'stat' }, h('span', { class: 'stat-k' }, 'Legacy earned'), h('span', { class: 'stat-v' }, `+${o.lp} LP`)), h('div', { class: 'stat' }, h('span', { class: 'stat-k' }, 'Founder net worth'), h('span', { class: 'stat-v' }, money(o.netWorth))), h('div', { class: 'stat' }, h('span', { class: 'stat-k' }, 'To spend'), h('span', { class: 'stat-v' }, `${pr.lp} LP`))),
          h('div', { class: 'paper-cta' }, h('button', { type: 'button', class: 'btn btn-ink', data: { act: 'next' } }, 'Start the next company'), h('span', { class: 'paper-note' }, 'Investors remember you. Spend your legacy points first if you like.')),
        ),
        h('section', { class: 'desk-sec' }, h('h2', null, 'Legacy'), h('p', { class: 'note' }, `${pr.lp} LP to spend. Perks are permanent and apply to every future company.`), deskNote ? h('p', { class: 'empty good' }, deskNote) : null, perkShop('desk'), legacyRecord()),
      ),
    );
  } else {
    kids.push(h('main', { class: 'sheet-wrap' }, startSheet(), pr.lp > 0 || pr.runs.length || pr.perks.length ? h('section', { class: 'desk-sec' }, h('h2', null, 'Legacy'), h('p', { class: 'note' }, `${pr.lp} LP to spend. Perks are permanent and apply to every future company.`), deskNote ? h('p', { class: 'empty good' }, deskNote) : null, perkShop('desk'), legacyRecord()) : null));
  }
  const cs = careerSec();
  if (cs) {
    const main = kids[kids.length - 1];
    if (main && main.children && main.children.length) main.insertBefore(cs, main.children[1] || null);
  }
  const scroll = $desk.scrollTop;
  $desk.replaceChildren(...kids);
  $desk.scrollTop = scroll;
}
// the founder outlives every company: what a CEO runs for you, what you own, and the week you can still live as chairman
let careerOut = '';
function careerSec() {
  const sides = (P.side || []).filter((g) => !g.over);
  const c = P.profile.career;
  if (!sides.length && !(c && (c.wealth >= 1000 || P.profile.runs.length))) return null;
  const btn = (label, cmd, ink) => h('button', { type: 'button', class: 'btn ' + (ink ? 'btn-ink' : 'btn-paperline'), data: { cmd, src: 'career' } }, label);
  let text = careerOut;
  if (!text) {
    try {
      text = career$.careerView(P).join('\n');
    } catch {
      text = '';
    }
  }
  const row = [];
  if (sides.length) row.push(btn('Live a week as chairman', 'end', true));
  sides.forEach((g) => row.push(btn(`Take the chair back at ${g.co.name}`, `switch ${g.co.name.split(' ')[0]}`)));
  row.push(btn('Ambitions', 'ambitions'), btn('Everything you own', 'companies'));
  return h('section', { class: 'desk-sec' }, h('h2', null, 'Your career'), h('p', { class: 'note' }, sides.length ? 'A company ending does not end you. The ones a CEO runs for you keep living while you decide what is next.' : 'A company ending does not end you: the same world, the same you, the same money.'), term(text, 'term-paper'), h('div', { class: 'paper-row' }, row));
}
function endTitle(o) {
  const t = { ipo: 'You rang the bell.', acquired: 'You sold the company.', acquihire: 'They bought the team.', bankrupt: 'The money ran out.', fired: 'The board replaced you.', burnout: 'You burned out.', quit: 'You walked away.', shutdown: 'You wound it down.' };
  return t[o.outcome] || o.title;
}
function suggestName() {
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  return pick(CO_A) + pick(CO_B);
}
function startSheet() {
  const pr = P.profile;
  const opt = startOptions(pr);
  const f = ui.form;
  if (!opt.sectors.some((s) => s.key === f.sector && !s.locked)) f.sector = 'saas';
  if (!opt.backgrounds.some((b) => b.key === f.bg && !b.locked)) f.bg = 'engineer';
  if (f.mode !== 'solo' && f.mode !== 'cofounder') f.mode = 'cofounder';
  if (!f.name) f.name = suggestName();
  if (f.founder == null) f.founder = pr.name === 'founder' ? '' : pr.name;
  const returning = pr.runs.length > 0;

  const lockNote = (x) => (x.locked ? h('span', { class: 'opt-lock' }, x.needsExit ? `Locked. Needs a prior exit and ${x.unlockCost} LP.` : `Locked. Unlock under Legacy for ${x.unlockCost} LP.`) : null);
  const radio = (name, x, body) => h('label', { class: 'opt' + (x.locked ? ' opt-locked' : '') }, h('input', { type: 'radio', name, value: x.key, checked: f[name] === x.key, disabled: x.locked, onchange: () => ((f[name] = x.key), saveUi()) }), h('span', { class: 'opt-body' }, body));

  const sectors = opt.sectors.map((s) =>
    radio('sector', s, [h('span', { class: 'opt-t' }, s.locked ? '🔒 ' : '', s.name), h('span', { class: 'opt-d' }, s.blurb), h('span', { class: 'opt-f' }, `about ${money(s.price)}/mo per ${s.unit.replace(/s$/, '').replace('units/mo', 'unit')}`, h('span', null, `MVP ${s.mvp} pts`), h('span', null, `${(s.churnMo * 100).toFixed(1)}% monthly churn`), s.cycle ? h('span', null, `${s.cycle}-week sales cycle`) : null), lockNote(s)]),
  );
  const SK = [
    ['tech', 'tech'],
    ['product', 'product'],
    ['sales', 'sales'],
    ['lead', 'leadership'],
    ['raise', 'fundraising'],
  ];
  const bgs = opt.backgrounds.map((b) =>
    radio('bg', b, [
      h('span', { class: 'opt-t' }, b.locked ? '🔒 ' : '', b.name),
      h('span', { class: 'opt-d' }, b.blurb),
      h('span', { class: 'skills', role: 'img', 'aria-label': SK.map(([k, l]) => `${l} ${b.skills[k]}`).join(', ') }, SK.map(([k, l]) => h('span', { class: 'skill' }, h('span', { class: 'skill-k' }, l), h('span', { class: 'skill-bar' }, h('span', { style: { width: b.skills[k] * 10 + '%' } })), h('span', { class: 'skill-v' }, String(b.skills[k]))))),
      h('span', { class: 'opt-f' }, `${money(b.savings)} savings`, h('span', null, `${money(b.livingYr)}/yr living costs`)),
      lockNote(b),
    ]),
  );
  const modes = [
    { key: 'cofounder', t: 'With a cofounder', d: 'A partner who covers your weak side and shares the load, for a big slice of equity.' },
    { key: 'solo', t: 'Solo', d: 'All yours, all on you.' },
  ].map((m) => radio('mode', m, [h('span', { class: 'opt-t' }, m.t), h('span', { class: 'opt-d' }, m.d)]));

  const go = h('button', { type: 'submit', class: 'btn btn-ink', id: 'start-go' }, `Quit your job and start ${f.name}`);
  const nameIn = h('input', { type: 'text', id: 'co-name', class: 'in-paper', maxlength: '24', value: f.name, autocomplete: 'off', spellcheck: 'false', required: true, oninput: (ev) => ((f.name = cleanName(ev.target.value, 24)), (go.textContent = `Quit your job and start ${f.name || 'it'}`), saveUi()) });
  const founderIn = h('input', { type: 'text', id: 'founder-name', class: 'in-paper', maxlength: '20', value: f.founder, placeholder: 'founder', autocomplete: 'off', spellcheck: 'false', oninput: (ev) => ((f.founder = cleanName(ev.target.value, 20)), saveUi()) });

  return h(
    'form',
    { class: 'paper', id: 'start-form' },
    h('p', { class: 'paper-k' }, returning ? `Company number ${pr.runs.length + 1}` : 'Day one'),
    h('h1', { class: 'paper-t' }, returning ? 'Start the next one.' : 'Start a company.'),
    h('p', { class: 'paper-lede' }, returning ? 'You are not the same founder you were. Pick a market, and go again.' : 'Quit your job, build a product, find the people who need it, and try to reach an exit before the cash runs out. Each turn is one week. Every company ends, and your legacy carries into the next one.'),
    h('fieldset', { class: 'fs' }, h('legend', null, 'What are you building?'), h('div', { class: 'opts' }, sectors)),
    h('fieldset', { class: 'fs' }, h('legend', null, 'Who were you before this?'), h('div', { class: 'opts' }, bgs)),
    h('fieldset', { class: 'fs' }, h('legend', null, 'Who is with you?'), h('div', { class: 'opts opts-2' }, modes)),
    h('div', { class: 'fs names' }, h('label', { for: 'co-name' }, 'Company name', h('span', { class: 'name-row' }, nameIn, h('button', { type: 'button', class: 'btn btn-paperline', data: { act: 'suggest' } }, 'another name'))), h('label', { for: 'founder-name' }, 'Your name', founderIn)),
    h('div', { class: 'paper-cta' }, go, h('span', { class: 'paper-note', id: 'start-note' }, deskNote && sc_isStartError ? deskNote : 'Your savings are the runway.')),
  );
}
// ───────────────────────── events ─────────────────────────
document.addEventListener('pointerdown', () => (keyboardUser = false), true);
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Tab' || ev.key.startsWith('Arrow')) keyboardUser = true;
}, true);

document.addEventListener('click', (ev) => {
  const t = ev.target.closest('button, [data-act], [data-tab], [data-cmd]');
  // close an open menu when clicking elsewhere
  for (const m of document.querySelectorAll('details.menu[open]')) if (!m.contains(ev.target)) m.open = false;
  if (!t) return;
  if (t.dataset.tab) {
    const k = t.dataset.tab;
    if (k === 'play') ui.tab = 'play';
    else {
      ui.tab = k;
      ui.panel = k;
    }
    panelResult = null;
    saveUi();
    render();
    if (k === 'play') scrollLog();
    return;
  }
  if (t.dataset.cmd) {
    if (t.getAttribute('aria-disabled') === 'true') {
      if (t.title) setHint(t.dataset.hint || t.title);
      return;
    }
    if (t.dataset.confirm && t.dataset.armed !== '1') {
      t.dataset.armed = '1';
      t.dataset.label = t.textContent;
      t.textContent = t.dataset.confirm;
      t.classList.add('armed');
      setTimeout(() => {
        if (t.isConnected && t.dataset.armed === '1') {
          t.dataset.armed = '';
          t.textContent = t.dataset.label;
          t.classList.remove('armed');
        }
      }, 4000);
      return;
    }
    const src = t.dataset.src;
    if (src === 'career') {
      const out = run(t.dataset.cmd, { quiet: true });
      careerOut = live() ? '' : out;
      render();
      return;
    }
    if (src === 'desk') {
      const out = run(t.dataset.cmd, { quiet: true });
      deskNote = out;
      sc_isStartError = false;
      render();
      return;
    }
    issue(t.dataset.cmd, { free: t.hasAttribute('data-free'), src });
    return;
  }
  const act = t.dataset.act;
  if (!act) return;
  if (act === 'rail') {
    ui.railOpen = !ui.railOpen;
    saveUi();
    renderRail();
  } else if (act === 'memo-min') {
    decisionMin = true;
    renderDecision(false);
  } else if (act === 'memo-open') {
    decisionMin = false;
    renderDecision(true);
  } else if (act === 'result-x') {
    panelResult = null;
    renderPanel();
  } else if (act === 'help') {
    closeMenus();
    ui.tab = 'play';
    run('help', { free: true });
  } else if (act === 'tips') {
    closeMenus();
    run(`tips ${P.G.tips !== false ? 'off' : 'on'}`, { free: true });
  } else if (act === 'export') {
    closeMenus();
    exportSave();
  } else if (act === 'reset') {
    if (t.dataset.armed !== '1') {
      t.dataset.armed = '1';
      t.textContent = t.dataset.confirmText;
      setTimeout(() => {
        if (t.isConnected) {
          t.dataset.armed = '';
          t.textContent = 'Reset everything';
        }
      }, 4000);
      return;
    }
    resetAll();
  } else if (act === 'next') {
    ui.desk = 'start';
    ui.form.name = '';
    deskNote = '';
    saveUi();
    render();
    $desk.scrollTop = 0;
  } else if (act === 'suggest') {
    ui.form.name = suggestName();
    const el = $('co-name');
    if (el) {
      el.value = ui.form.name;
      el.dispatchEvent(new Event('input'));
    }
  }
});
const closeMenus = () => document.querySelectorAll('details.menu[open]').forEach((m) => (m.open = false));

document.addEventListener('change', (ev) => {
  if (ev.target.dataset && ev.target.dataset.act === 'import' && ev.target.files && ev.target.files[0]) importSave(ev.target.files[0]);
});

document.addEventListener('submit', (ev) => {
  const form = ev.target;
  if (form.id === 'cmdline') {
    ev.preventDefault();
    const input = $('cmd');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    if (ui.hist[ui.hist.length - 1] !== text) ui.hist.push(text);
    histPos = -1;
    run(text, { free: true });
    const again = $('cmd');
    if (again) again.focus({ preventScroll: true });
  } else if (form.id === 'start-form') {
    ev.preventDefault();
    startCompany();
  }
});

function startCompany() {
  const f = ui.form;
  const name = cleanName(f.name, 24);
  if (!name) return;
  const founder = cleanName(f.founder, 20) || 'founder';
  P.profile.name = founder;
  const out = run(`start ${f.sector} ${f.bg} ${f.mode} ${name}`, { free: true });
  if (!live()) {
    deskNote = out.split('\n')[0];
    sc_isStartError = true;
    render();
    return;
  }
  deskNote = '';
  sc_isStartError = false;
  ui.form.name = '';
  saveUi();
  window.scrollTo(0, 0);
}

// hint line follows hover / keyboard focus
function setHint(text) {
  const el = $('hint');
  if (el) el.textContent = text;
}
for (const type of ['pointerover', 'focusin']) {
  document.addEventListener(type, (ev) => {
    const t = ev.target.closest && ev.target.closest('[data-hint]');
    if (t && $dock.contains(t)) setHint(t.dataset.hint);
  });
}
for (const type of ['pointerout', 'focusout']) {
  document.addEventListener(type, (ev) => {
    const t = ev.target.closest && ev.target.closest('[data-hint]');
    if (t && $dock.contains(t) && live()) setHint(defaultHint());
  });
}

document.addEventListener('keydown', (ev) => {
  if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const t = ev.target;
  const tag = t.tagName;
  const isCmd = t.id === 'cmd';
  const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
  if (ev.key === 'Escape') {
    closeMenus();
    if (inField) t.blur();
    return;
  }
  if (screen() !== 'game') return;
  // command history
  if (isCmd && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
    if (!ui.hist.length) return;
    ev.preventDefault();
    if (histPos === -1) histDraft = t.value;
    if (ev.key === 'ArrowUp') histPos = histPos === -1 ? ui.hist.length - 1 : Math.max(0, histPos - 1);
    else histPos = histPos === -1 ? -1 : histPos + 1 >= ui.hist.length ? -1 : histPos + 1;
    t.value = histPos === -1 ? histDraft : ui.hist[histPos];
    requestAnimationFrame(() => t.setSelectionRange(t.value.length, t.value.length));
    return;
  }
  const emptyCmd = isCmd && t.value === '';
  if (inField && !emptyCmd) return;
  // 1-9 pick a decision option
  if (/^[1-9]$/.test(ev.key)) {
    const e = pendingEvent();
    if (e && !decisionMin && parseInt(ev.key, 10) <= e.choices.length) {
      ev.preventDefault();
      run(`choose ${ev.key}`, { free: true });
    }
    return;
  }
  if (ev.key === '/' && !inField) {
    ev.preventDefault();
    const c = $('cmd');
    if (c) c.focus();
    return;
  }
  const onControl = tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY';
  const endKey = (ev.key === 'Enter' && !onControl) || ((ev.key === 'e' || ev.key === 'E') && !inField);
  if (endKey && !ev.repeat) {
    ev.preventDefault();
    issue('end');
  }
});

// ───────────────────────── save file ─────────────────────────
function exportSave() {
  const data = { format: 'default-alive-save', v: 1, engine: VERSION, exportedAt: new Date().toISOString(), player: P, world: W };
  const text = JSON.stringify(data);
  // a hosted page may not be allowed to download: offer the file, and put the same text on the clipboard
  try {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const co = P.G ? P.G.co.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() : 'no-company';
    const a = h('a', { href: url, download: `default-alive-${co}-week-${P.G ? P.G.week : 0}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch {}
  try {
    navigator.clipboard.writeText(text).then(
      () => toast('Save offered as a file and copied to the clipboard.'),
      () => toast('Save offered as a file. If nothing downloaded, this page is not allowed to: the game is still saved in this browser.'),
    );
  } catch {
    toast('Save offered as a file. If nothing downloaded, this page is not allowed to: the game is still saved in this browser.');
  }
}
function importSave(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result));
      const player = data && data.format === 'default-alive-save' ? data.player : data;
      if (!validSave(player)) throw new Error('not a Default Alive save');
      P = player;
      P.meta = P.meta || { feedSeen: 0 };
      if (data.world && Array.isArray(data.world.feed) && Array.isArray(data.world.hall)) W = data.world;
      store.set(KEY.world, W);
      ui = { ...UI_DEFAULT, log: [], hist: ui.hist, form: {} };
      if (live()) ui.log.push({ note: true, text: `Save imported. ${P.G.co.name}, week ${P.G.week}.` });
      save();
      rebuildLog();
      render();
      toast('Save imported.');
    } catch (err) {
      toast(`That file could not be imported: ${err.message}.`);
    }
  };
  reader.readAsText(file);
}
function resetAll() {
  store.clear();
  P = freshPlayer();
  W = { feed: [], hall: [] };
  ui = { ...UI_DEFAULT, log: [], hist: [], form: {} };
  deskNote = '';
  lastGood = JSON.stringify(P);
  rebuildLog();
  render();
  toast('Everything erased. Fresh start.');
}

// ───────────────────────── boot ─────────────────────────
if (live() && P.G.v !== VERSION) toast('This save comes from a different version of the game. It may behave oddly.');
if (live() && !ui.log.length) ui.log.push({ note: true, text: `${P.G.co.name}, week ${P.G.week}. Picking up where you left off.` });
flushOutbox();
rebuildLog();
render();
if (!store.persistent) toast('This browser blocks storage: progress will not be saved between visits. Use Export save in the menu.');
