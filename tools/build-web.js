#!/usr/bin/env node
// Bundles the browser client into ONE self-contained HTML file. Zero dependencies.
//   node tools/build-web.js [out.html] [--no-verify]     default: dist/default-alive.html
//
// The result has the stylesheet inlined in <style> and every ES module reachable
// from web/app.js wrapped into a single classic inline <script>, so it runs from
// file://, from any static host, and makes no network requests.
//
// How it works
//   1. Starting at web/app.js, follow relative imports to collect the module graph.
//   2. Rewrite each module into a function. A small lexer (strings, templates,
//      comments and regex literals are skipped) finds the top-level import/export
//      statements; nothing else in the source is touched, and line numbers are kept.
//        import { a, b as c } from './x.js'  →  let a, c;  __link('src/x.js', [n => a = n.a, n => c = n.b])
//        export function f / export const k  →  the declaration, plus a getter on the module namespace
//      Namespaces are objects of getters and imports are re-bound when a module
//      finishes evaluating, so hoisted functions and import cycles behave as in ESM.
//   3. A ~30-line registry evaluates modules on first import, in import order.
//   4. Verify (unless --no-verify): the bundle must parse; every engine module's
//      namespace must have exactly the exports the real ES module has; and a
//      scripted game played through the bundled engine must produce byte-identical
//      text and state to the same game played through the real one.
//      A bundle that fails verification is not written.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = 'web/app.js';
const HTML = 'web/index.html';

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));
const outFile = path.resolve(ROOT, argv.find((a) => !a.startsWith('--')) || 'dist/default-alive.html');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const fail = (msg) => {
  console.error(`build-web: ${msg}`);
  process.exit(1);
};

// ───────────────────────── lexer ─────────────────────────
// Just enough JavaScript to know where code is (as opposed to strings, template
// literals, comments and regex literals) and how deeply nested each token sits.
const ID_START = /[\p{ID_Start}$_]/u;
const ID_PART = /[\p{ID_Continue}$‌‍]/u;
const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);

function lex(src, file) {
  const tokens = [];
  const where = (i) => `${file}:${src.slice(0, i).split('\n').length}`;
  let depth = 0;

  // Scans code from i. In nested mode (inside a template's ${ }) it returns the
  // index just past the matching '}' and records no tokens.
  function scan(i, nested) {
    let prev = null; // previous significant token in this scan
    let braces = 0;
    const push = (type, start, end, value) => {
      prev = { type, value, start, end, depth, nl: false };
      if (!nested) tokens.push(prev);
    };
    let sawNewline = true;
    while (i < src.length) {
      const c = src[i];
      if (c === '\n') {
        sawNewline = true;
        i++;
        continue;
      }
      if (c === ' ' || c === '\t' || c === '\r' || c === ' ' || c === '﻿') {
        i++;
        continue;
      }
      const d = src[i + 1];
      if (c === '/' && d === '/') {
        const e = src.indexOf('\n', i);
        i = e < 0 ? src.length : e;
        continue;
      }
      if (c === '/' && d === '*') {
        const e = src.indexOf('*/', i + 2);
        if (e < 0) throw new Error(`${where(i)}: unterminated comment`);
        if (src.slice(i, e).includes('\n')) sawNewline = true;
        i = e + 2;
        continue;
      }
      const start = i;
      const nl = sawNewline;
      sawNewline = false;
      if (c === '"' || c === "'") {
        i++;
        while (i < src.length && src[i] !== c) {
          if (src[i] === '\\') i++;
          else if (src[i] === '\n') throw new Error(`${where(start)}: unterminated string`);
          i++;
        }
        if (i >= src.length) throw new Error(`${where(start)}: unterminated string`);
        i++;
        push('string', start, i, src.slice(start + 1, i - 1));
      } else if (c === '`') {
        i++;
        for (;;) {
          if (i >= src.length) throw new Error(`${where(start)}: unterminated template literal`);
          if (src[i] === '\\') i += 2;
          else if (src[i] === '`') {
            i++;
            break;
          } else if (src[i] === '$' && src[i + 1] === '{') i = scan(i + 2, true);
          else i++;
        }
        push('template', start, i);
      } else if (c === '/') {
        // division or regex literal? decided by what came before
        let isRegex;
        if (!prev) isRegex = true;
        else if (prev.type === 'word') isRegex = REGEX_AFTER_WORD.has(prev.value);
        else if (prev.type === 'punct') isRegex = !(prev.value === ')' || prev.value === ']' || ((prev.value === '+' || prev.value === '-') && src[prev.start - 1] === prev.value && prev.end === start));
        else isRegex = false;
        if (isRegex) {
          i++;
          let inClass = false;
          for (;;) {
            const r = src[i];
            if (r === undefined || r === '\n') throw new Error(`${where(start)}: unterminated regular expression (the bundler's lexer may have misread a '/')`);
            if (r === '\\') i++;
            else if (r === '[') inClass = true;
            else if (r === ']') inClass = false;
            else if (r === '/' && !inClass) break;
            i++;
          }
          i++;
          while (i < src.length && /[a-z]/i.test(src[i])) i++;
          push('regex', start, i);
        } else {
          i++;
          push('punct', start, i, '/');
        }
      } else if (ID_START.test(c)) {
        i++;
        while (i < src.length && ID_PART.test(src[i])) i++;
        push('word', start, i, src.slice(start, i));
      } else if (c >= '0' && c <= '9') {
        i++;
        while (i < src.length && /[\w.]/.test(src[i])) i++;
        push('num', start, i);
      } else {
        i++;
        if (c === '{' || c === '(' || c === '[') {
          push('punct', start, i, c);
          depth++;
          if (c === '{') braces++;
        } else if (c === '}' || c === ')' || c === ']') {
          if (c === '}' && nested && braces === 0) return i;
          depth--;
          if (c === '}') braces--;
          push('punct', start, i, c);
        } else push('punct', start, i, c);
      }
      prev.nl = nl;
    }
    if (nested) throw new Error(`${file}: unterminated \${ } in a template literal`);
    return i;
  }
  scan(0, false);
  if (depth !== 0) throw new Error(`${file}: unbalanced brackets (the bundler's lexer lost track)`);
  return tokens;
}

// ───────────────────────── module transform ─────────────────────────
function resolve(fromId, spec) {
  if (!spec.startsWith('./') && !spec.startsWith('../')) throw new Error(`${fromId}: cannot bundle '${spec}' (only relative imports; this project has no dependencies)`);
  const id = path.posix.normalize(path.posix.join(path.posix.dirname(fromId), spec));
  if (id.startsWith('..')) throw new Error(`${fromId}: '${spec}' points outside the project`);
  if (!fs.existsSync(path.join(ROOT, id))) throw new Error(`${fromId}: '${spec}' not found`);
  return id;
}

// Returns { code, deps, exports }. `code` is the body of the module function.
function transform(id, src) {
  const tokens = lex(src, id);
  const edits = []; // [start, end, replacement]
  const links = []; // { dep, setters[] } in source order
  const lets = []; // local names bound by imports
  const getters = []; // [exportedName, expression]
  const stars = [];
  const deps = [];
  const mutable = []; // tokens naming `export let` / `export var` bindings
  let tmp = 0;
  const line = (t) => src.slice(0, t.start).split('\n').length;
  const bad = (t, what) => new Error(`${id}:${line(t)}: ${what}`);
  const link = (spec, setters) => {
    const dep = resolve(id, spec);
    if (!deps.includes(dep)) deps.push(dep);
    links.push({ dep, setters });
    return dep;
  };
  // parses `a, b as c, default as d` between braces → [[name, alias]]
  const specifiers = (from, to) => {
    const out = [];
    let i = from;
    while (i < to) {
      const a = tokens[i];
      if (a.type === 'punct' && a.value === ',') {
        i++;
        continue;
      }
      if (a.type !== 'word' && a.type !== 'string') throw bad(a, 'unsupported import/export specifier');
      if (a.type === 'string') throw bad(a, 'string-named imports/exports are not supported');
      if (tokens[i + 1] && tokens[i + 1].type === 'word' && tokens[i + 1].value === 'as' && i + 2 < to) {
        if (tokens[i + 2].type !== 'word') throw bad(a, 'string-named imports/exports are not supported');
        out.push([a.value, tokens[i + 2].value]);
        i += 3;
      } else {
        out.push([a.value, a.value]);
        i++;
      }
    }
    return out;
  };
  const closing = (i) => {
    // index of the token that closes the bracket opened at tokens[i]
    const d = tokens[i].depth;
    for (let j = i + 1; j < tokens.length; j++) if (tokens[j].depth === d && tokens[j].type === 'punct' && '})]'.includes(tokens[j].value)) return j;
    throw bad(tokens[i], 'unclosed bracket');
  };
  const semi = (i) => (tokens[i] && tokens[i].type === 'punct' && tokens[i].value === ';' ? i + 1 : i);
  const is = (t, type, value) => !!t && t.type === type && (value === undefined || t.value === value);

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.depth !== 0 || t.type !== 'word') continue;
    const before = tokens[i - 1];
    if (before && is(before, 'punct', '.')) continue; // obj.import / obj.export
    const next = tokens[i + 1];

    if (t.value === 'import') {
      if (is(next, 'punct', '(')) throw bad(t, 'dynamic import() cannot be bundled into a single classic script');
      if (is(next, 'punct', '.')) throw bad(t, 'import.meta is not available in the single-file build');
      let j = i + 1;
      const setters = [];
      if (!is(next, 'string')) {
        if (is(tokens[j], 'word') && tokens[j].value !== 'from') {
          // default import
          lets.push(tokens[j].value);
          setters.push(`(n) => (${tokens[j].value} = n.default)`);
          j++;
          if (is(tokens[j], 'punct', ',')) j++;
        }
        if (is(tokens[j], 'punct', '*')) {
          if (!is(tokens[j + 1], 'word', 'as') || !is(tokens[j + 2], 'word')) throw bad(t, 'malformed namespace import');
          lets.push(tokens[j + 2].value);
          setters.push(`(n) => (${tokens[j + 2].value} = n)`);
          j += 3;
        } else if (is(tokens[j], 'punct', '{')) {
          const end = closing(j);
          for (const [name, local] of specifiers(j + 1, end)) {
            lets.push(local);
            setters.push(`(n) => (${local} = n.${name})`);
          }
          j = end + 1;
        }
        if (!is(tokens[j], 'word', 'from')) throw bad(t, 'malformed import');
        j++;
      }
      if (!is(tokens[j], 'string')) throw bad(t, 'malformed import');
      link(tokens[j].value, setters);
      j++;
      if (is(tokens[j], 'word', 'with') || is(tokens[j], 'word', 'assert')) throw bad(t, 'import attributes are not supported');
      j = semi(j);
      edits.push([t.start, tokens[j - 1].end, '']);
      i = j - 1;
      continue;
    }

    if (t.value !== 'export') continue;
    if (!next) throw bad(t, 'malformed export');
    if (is(next, 'punct', '{')) {
      const end = closing(i + 1);
      const specs = specifiers(i + 2, end);
      let j = end + 1;
      if (is(tokens[j], 'word', 'from')) {
        if (!is(tokens[j + 1], 'string')) throw bad(t, 'malformed re-export');
        const ns = `__re${tmp++}`;
        lets.push(ns);
        link(tokens[j + 1].value, [`(n) => (${ns} = n)`]);
        for (const [name, alias] of specs) getters.push([alias, `${ns}.${name}`]);
        j += 2;
      } else for (const [name, alias] of specs) getters.push([alias, name]);
      j = semi(j);
      edits.push([t.start, tokens[j - 1].end, '']);
      i = j - 1;
    } else if (is(next, 'punct', '*')) {
      let j = i + 2;
      let as = null;
      if (is(tokens[j], 'word', 'as')) {
        as = tokens[j + 1].value;
        j += 2;
      }
      if (!is(tokens[j], 'word', 'from') || !is(tokens[j + 1], 'string')) throw bad(t, 'malformed export *');
      const ns = `__re${tmp++}`;
      lets.push(ns);
      link(tokens[j + 1].value, [`(n) => (${ns} = n)`]);
      if (as) getters.push([as, ns]);
      else stars.push(ns);
      j = semi(j + 2);
      edits.push([t.start, tokens[j - 1].end, '']);
      i = j - 1;
    } else if (is(next, 'word', 'default')) {
      let j = i + 2;
      if (is(tokens[j], 'word', 'async')) j++;
      const decl = is(tokens[j], 'word', 'function') || is(tokens[j], 'word', 'class');
      let k = j + 1;
      if (decl && is(tokens[k], 'punct', '*')) k++;
      if (decl && is(tokens[k], 'word') && tokens[k].value !== 'extends') {
        getters.push(['default', tokens[k].value]);
        edits.push([t.start, tokens[i + 2].start, '']);
      } else {
        getters.push(['default', '__default']);
        edits.push([t.start, tokens[i + 2].start, 'const __default = ']);
      }
    } else if (is(next, 'word', 'const') || is(next, 'word', 'let') || is(next, 'word', 'var')) {
      // names of the declarators: the first word, then any word after a top-level comma
      let j = i + 2;
      let expectName = true;
      for (; j < tokens.length; j++) {
        const u = tokens[j];
        if (u.depth === 0 && is(u, 'punct', ';')) break;
        if (u.depth === 0 && u.nl && u.type === 'word' && ['export', 'import', 'function', 'class', 'const', 'let', 'var', 'async'].includes(u.value)) break; // no semicolon
        if (expectName) {
          if (u.type !== 'word') throw bad(u, 'destructuring in an exported declaration is not supported');
          getters.push([u.value, u.value]);
          if (next.value !== 'const') mutable.push(u);
          expectName = false;
        } else if (u.depth === 0 && is(u, 'punct', ',')) expectName = true;
      }
      edits.push([t.start, next.start, '']);
    } else if (is(next, 'word', 'function') || is(next, 'word', 'class') || is(next, 'word', 'async')) {
      let j = i + 2;
      if (is(next, 'word', 'async')) j++;
      if (is(tokens[j], 'punct', '*')) j++;
      if (!is(tokens[j], 'word')) throw bad(t, 'exported declaration has no name');
      getters.push([tokens[j].value, tokens[j].value]);
      edits.push([t.start, next.start, '']);
    } else throw bad(t, `unsupported export form near '${src.slice(t.start, t.start + 40).split('\n')[0]}'`);
  }

  // Importers receive a binding's value when the exporting module has finished
  // evaluating. An `export let` that a function reassigns later would need a true
  // live binding, which this bundler does not emulate: refuse rather than ship a
  // build that behaves differently from the ES modules.
  for (const m of mutable) {
    for (let i = 0; i < tokens.length; i++) {
      const u = tokens[i];
      if (u.depth === 0 || u.type !== 'word' || u.value !== m.value || is(tokens[i - 1], 'punct', '.')) continue;
      const a = tokens[i + 1], b = tokens[i + 2], z = tokens[i - 1], y = tokens[i - 2];
      const adjacent = (p, q) => !!p && !!q && p.type === 'punct' && q.type === 'punct' && p.end === q.start;
      const op = a && a.type === 'punct' ? a.value : '';
      const assign = (op === '=' && !(b && b.type === 'punct' && (b.value === '=' || b.value === '>') && a.end === b.start)) || ('+-*/%&|^'.includes(op) && op !== '' && adjacent(a, b) && b.value === '=') || ((op === '+' || op === '-') && adjacent(a, b) && b.value === op);
      const prefix = adjacent(y, z) && (z.value === '+' || z.value === '-') && y.value === z.value && z.end === u.start;
      if (assign || prefix) throw bad(u, `'${m.value}' is exported with let/var and reassigned inside a function. The single-file build cannot keep importers in sync with it; export a function that returns it instead (or rename the local variable if this is a different '${m.value}').`);
    }
  }

  // apply edits back to front; removed text keeps its newlines so line numbers survive
  let body = src;
  for (const [s, e, rep] of edits.sort((a, b) => b[0] - a[0])) body = body.slice(0, s) + rep + src.slice(s, e).replace(/[^\n]/g, '') + body.slice(e);

  const seen = new Set();
  for (const [name] of getters) {
    if (seen.has(name)) throw new Error(`${id}: '${name}' is exported twice`);
    seen.add(name);
  }
  // one line, so the module's own line numbers are unchanged
  let pre = `__exports(__m, {${getters.map(([n, expr]) => `${JSON.stringify(n)}: () => ${expr}`).join(', ')}});`;
  if (lets.length) pre += ` let ${lets.join(', ')};`;
  for (const l of links) pre += ` __link(${JSON.stringify(l.dep)}, __m, [${l.setters.join(', ')}]);`;
  for (const ns of stars) pre += ` __star(__m, ${ns});`;
  return { code: pre + ' ' + body, deps, exports: getters.map((g) => g[0]), hasStar: stars.length > 0 };
}

// ───────────────────────── bundle ─────────────────────────
const RUNTIME = `
const __defs = Object.create(null), __mods = Object.create(null);
function __def(id, fn) { __defs[id] = fn; }
function __exports(m, getters) { for (const k in getters) Object.defineProperty(m.ns, k, { enumerable: true, get: getters[k] }); }
function __star(m, from) { for (const k of Object.keys(from)) if (k !== 'default' && !(k in m.ns)) Object.defineProperty(m.ns, k, { enumerable: true, get: () => from[k] }); }
// Evaluate a module the first time it is imported.
function __load(id) {
  let m = __mods[id];
  if (m) return m;
  if (!__defs[id]) throw new Error('bundle: unknown module ' + id);
  m = __mods[id] = { ns: Object.create(null), ready: false, late: [] };
  __defs[id](m);
  m.ready = true;
  for (const f of m.late.splice(0)) f();
  return m;
}
// Bind one module's imports. If the dependency is still evaluating (an import
// cycle), bind what exists now and again once it has finished, like live bindings.
function __link(id, importer, setters) {
  const m = __load(id);
  for (const set of setters) {
    if (m.ready) set(m.ns);
    else {
      try { set(m.ns); } catch (e) { if (!(e instanceof ReferenceError)) throw e; }
      m.late.push(() => set(m.ns));
    }
  }
}
`;

function buildScript() {
  const mods = new Map();
  const order = [];
  const visit = (id) => {
    if (mods.has(id)) return;
    const src = read(id);
    const m = transform(id, src);
    m.src = src;
    mods.set(id, m);
    for (const d of m.deps) visit(d);
    order.push(id); // dependencies first (cosmetic: evaluation order is decided at run time)
  };
  visit(ENTRY);
  let core = `'use strict';${RUNTIME}`;
  for (const id of order) core += `\n// ── ${id} ──\n__def(${JSON.stringify(id)}, function (__m) { ${mods.get(id).code}\n});\n`;
  return { mods, order, core };
}

// Text that would end or confuse an inline <script> is escaped. '\\x3C' means '<'
// in string, template and regex literals alike, which is the only place it can occur.
const inlineSafe = (js) => js.replace(/<(?=\/script|!--|script)/gi, '\\x3C');

function buildHtml(script, css, hash, count) {
  let html = read(HTML);
  const once = (re, what) => {
    const n = (html.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')) || []).length;
    if (n !== 1) fail(`${HTML}: expected exactly one ${what}, found ${n}`);
  };
  const LINK = /<link\s[^>]*rel=["']stylesheet["'][^>]*>/i;
  const SCRIPT = /<script\s[^>]*type=["']module["'][^>]*><\/script>\s*/i;
  once(LINK, 'stylesheet <link>');
  once(SCRIPT, '<script type="module">');
  if (/<\/style/i.test(css)) fail('style.css contains "</style"');
  if (/@import|url\(\s*["']?(?!data:|#)/i.test(css)) fail('style.css references an external file (@import or url()); inline it as a data: URI');
  html = html.replace(LINK, () => `<style>\n${css.trim()}\n</style>`);
  html = html.replace(SCRIPT, '');
  const tag = `<script>\n/* Default Alive, single-file build ${hash}: ${count} modules bundled by tools/build-web.js. Generated, do not edit. */\n(() => {\n${inlineSafe(script)}\n__load(${JSON.stringify(ENTRY)});\n})();\n</script>\n`;
  if (!/<\/body>/i.test(html)) fail(`${HTML}: no </body>`);
  html = html.replace(/<\/body>/i, () => `${tag}</body>`); // at the end of <body>: the DOM exists when it runs
  html = html.replace(/<!doctype html>\s*/i, (m) => `${m}<!-- Default Alive: one self-contained file (build ${hash}). Source: web/ and src/; rebuild with "node tools/build-web.js". -->\n`);
  // nothing may point outside the file
  const ext = html.replace(/<script>[\s\S]*<\/script>/, '').match(/\b(?:src|href)\s*=\s*["'](?!data:|#)[^"']*["']/gi);
  if (ext) fail(`the page still references external files: ${ext.join(', ')}`);
  if ((html.match(/<\/script>/gi) || []).length !== 1) fail('the bundled script would be cut short by a "</script>" inside it');
  return html;
}

// ───────────────────────── verification ─────────────────────────
// The same short game, played through any implementation of the engine.
function playthrough(engine, seed) {
  const { exec, newProfile } = engine;
  const world = { seed: () => seed, rank: () => ['(rank)'], feed: () => ['(feed)'], say: (m) => ['(say) ' + m], hall: () => ['(hall)'], line: null };
  const P = { profile: newProfile('verify'), G: null, meta: {} };
  const out = [];
  const run = (cmd) => out.push('> ' + cmd, exec(P, cmd, world));
  const views = ['status', 'roadmap', 'team', 'finance', 'raise', 'goals', 'cap', 'rivals', 'actions', 'segments', 'why', 'exp', 'inbox', 'legacy', 'help'];
  try {
    run('start saas engineer cofounder Verify Co');
    for (let w = 0; w < 45 && P.G && !P.G.over; w++) {
      for (let k = 0; k < 8 && P.G.evq.length && !P.G.over; k++) run('choose 1');
      if (P.G.over) break;
      run(['talk, code x2, sell', 'code x3, recruit eng', 'launch, market, support, talk 2', 'build 1 2, sell x2, deck, offer 1'][w % 4]);
      run(views[w % views.length]);
      if (w === 6) run('raise angel');
      if (w > 6) run(`pitch ${(w % 5) + 1}`);
      run('end');
    }
  } catch (err) {
    out.push('! threw: ' + (err && err.message));
  }
  return { text: out.join('\n'), state: JSON.stringify(P), weeks: P.G ? P.G.week : 0 };
}

async function verify(built) {
  const { mods, order, core } = built;
  const notes = [];
  // 1. the shipped script must parse as a classic script
  try {
    new vm.Script(`(() => {\n${inlineSafe(core)}\n})`, { filename: 'bundle.js' });
  } catch (err) {
    throw new Error(`the bundle does not parse: ${err.message}`);
  }
  // 2. load the engine half of the bundle in a bare realm (no DOM, no Node APIs)
  const pure = order.filter((id) => {
    const reach = new Set();
    const walk = (x) => !reach.has(x) && (reach.add(x), mods.get(x).deps.forEach(walk));
    walk(id);
    return ![...reach].some((x) => x.startsWith('web/'));
  });
  const context = vm.createContext({ console });
  const load = vm.runInContext(`(() => {\n${core}\nreturn (id) => __load(id).ns;\n})()`, context, { filename: 'bundle.js' });
  const real = async (id) => {
    try {
      return await import(pathToFileURL(path.join(ROOT, id)).href);
    } catch (err) {
      throw new Error(`${id} does not import as an ES module in Node: ${err.message}`);
    }
  };
  const bundled = (id) => {
    try {
      return load(id);
    } catch (err) {
      throw new Error(`bundled ${id} failed to evaluate: ${err.message}`);
    }
  };
  // Enter both module graphs the way the page does (through the browser-side
  // modules' imports, in order): with import cycles, the entry point decides
  // which module evaluates first.
  for (const id of order) if (!pure.includes(id)) for (const dep of mods.get(id).deps) if (pure.includes(dep)) await real(dep), bundled(dep);
  let names = 0;
  for (const id of pure) {
    const want = Object.keys(await real(id)).sort();
    const got = Object.keys(bundled(id)).sort();
    const missing = want.filter((k) => !got.includes(k));
    const extra = got.filter((k) => !want.includes(k));
    if (missing.length || extra.length) throw new Error(`${id}: bundled exports differ from the real module${missing.length ? ` (missing: ${missing.join(', ')})` : ''}${extra.length ? ` (extra: ${extra.join(', ')})` : ''}`);
    for (const k of got) bundled(id)[k]; // every getter resolves
    names += got.length;
  }
  notes.push(`${pure.length} engine modules, ${names} exports match the ES modules`);
  // 3. same game, both engines, identical output
  const ENGINE = 'src/engine.js';
  if (pure.includes(ENGINE)) {
    const src = await real(ENGINE);
    for (const seed of [4242, 99]) {
      const a = playthrough(src, seed);
      const b = playthrough(load(ENGINE), seed);
      if (a.text !== b.text) {
        const la = a.text.split('\n'), lb = b.text.split('\n');
        const i = la.findIndex((l, k) => l !== lb[k]);
        throw new Error(`bundled engine diverges from src/ (seed ${seed}, output line ${i + 1}):\n  src:    ${la[i]}\n  bundle: ${lb[i]}`);
      }
      if (a.state !== b.state) throw new Error(`bundled engine ends in a different state than src/ (seed ${seed})`);
      notes.push(`seed ${seed}: ${a.weeks} weeks, ${a.text.split('\n').length} lines of output identical`);
    }
  }
  return notes;
}

// ───────────────────────── main ─────────────────────────
let built;
try {
  built = buildScript();
} catch (err) {
  fail(err.message);
}
const css = read('web/style.css');
const hash = crypto.createHash('sha256').update(built.core).update(css).update(read(HTML)).digest('hex').slice(0, 10);
const html = buildHtml(built.core, css, hash, built.order.length);

if (!flags.has('--no-verify')) {
  try {
    for (const n of await verify(built)) console.log(`  verified: ${n}`);
  } catch (err) {
    fail(`verification failed, nothing written.\n  ${err.message}`);
  }
}
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html);
const kb = (n) => (n / 1024).toFixed(0) + ' kB';
console.log(`${path.relative(ROOT, outFile)}  ${kb(Buffer.byteLength(html))}  (${built.order.length} modules: ${built.order.join(', ')}; css ${kb(Buffer.byteLength(css))}; build ${hash})`);
