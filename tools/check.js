// Deck check: fire every decision event, take every choice, on several fabricated company
// states, and fail on exceptions or broken text.   node tools/check.js
import { exec, newProfile } from '../src/engine.js';
import { EVENTS, fireEvent, currentEvent } from '../src/events.js';
import { genCand, addEmployee } from '../src/team.js';
import { mechFake } from '../src/mech.js';
import { leakFake } from '../src/leak.js';
import { crisisFake } from '../src/crisis.js';
import { casesFake } from '../src/cases.js';

const SECTORS = ['saas', 'enterprise', 'consumer', 'marketplace', 'ai', 'fintech', 'hardware'];
const STATES = {
  idea: () => {},
  launched: (G) => {
    Object.assign(G.p, { launched: true, launchWeek: 8, built: G.p.need });
    G.week = 30;
    G.b.cust = 40;
    G.b.mrr = 40 * G.b.price;
    G.mk.served = [1];
  },
  seed: (G) => {
    STATES.launched(G);
    G.week = 70;
    G.b.cust = 400;
    G.b.mrr = 400 * G.b.price;
    G.co.stage = 2;
    G.co.cash = 1.5e6;
    G.st.raised = true;
    G.board.i = 1;
    staff(G, ['eng', 'eng', 'eng', 'sales', 'marketing', 'support']);
    // an angel and a seed fund on the cap table, so investor-driven cards have someone to name
    for (const inv of [G.inv.find((i) => i.type === 'angel'), G.inv.find((i) => i.type === 'seed')]) G.cap.inv.push({ id: inv.id, name: inv.name, pct: 4, amount: 50000, pref: 1, part: false, round: 'Seed' });
    G.co.lastPost = 8e6;
  },
  scale: (G) => {
    STATES.seed(G);
    G.week = 150;
    G.b.cust = 6000;
    G.b.mrr = 6000 * G.b.price;
    G.co.stage = 4;
    G.co.cash = 2e7;
    G.p.debt = 50;
    G.clim.v = -0.6;
    G.board.i = 2;
    staff(G, ['eng', 'eng', 'eng', 'eng', 'design', 'sales', 'sales', 'sales', 'marketing', 'support', 'support', 'ops', 'cto', 'vpsales', 'cfo']);
    for (const e of G.team) e.joined = 20;
  },
  // a second company: the founder has history (cards that only exist from company #2 on)
  second: (G) => {
    STATES.seed(G);
    G.nth = 2;
    G.prev = { co: 'Oldco', outcome: 'acquired', peakMrr: 90000 };
    for (const e of G.team) e.joined = 5;
  },
  broke: (G) => {
    STATES.seed(G);
    G.co.cash = 30000;
    G.f.savings = 2000;
    G.f.energy = 12;
    for (const e of G.team) e.morale = 25;
    if (G.cof) G.cof.conviction = 20;
  },
};
function staff(G, roles) {
  for (const r of roles) {
    const c = genCand(G, r);
    addEmployee(G, c, c.ask, c.askEq);
  }
}

let runs = 0;
const fired = new Set();
const problems = [];
const bad = (what, ctx, detail) => problems.push(`${what} [${ctx}] ${String(detail).slice(0, 200)}`);

for (const [sname, setup] of Object.entries(STATES)) {
  for (const sector of SECTORS) {
    for (const mode of ['solo', 'cofounder']) {
      for (const id of Object.keys(EVENTS)) {
        const n = EVENTS[id].choices ? EVENTS[id].choices.length : 0;
        for (let ch = 1; ch <= Math.max(1, n); ch++) {
          const ctx = `${id}#${ch} ${sname}/${sector}/${mode}`;
          const seed = (runs * 2654435761) % 2147483647;
          const P = { profile: newProfile('check'), G: null, meta: {} };
          P.profile.perks.push('fintech', 'hardware'); // the unlockable sectors have their own events too
          const world = { seed: () => seed };
          try {
            exec(P, `start ${sector} pm ${mode} Checkco`, world);
            const G = P.G;
            G.evq = [];
            setup(G);
            mechFake(G); // sector systems (stock, sellers, compliance) consistent with the fabricated numbers
            leakFake(G);
            crisisFake(G);
            casesFake(G);
            if (id === 'split' && !G.cof) continue;
            const e = EVENTS[id];
            // respect each event's own gate; chained follow-ups (no gate, no setup) need a parent's data
            if (e.when && !e.when(G)) continue;
            if (!e.when && !e.setup && e.w === 0 && !['split', 'boardmeeting', 'okr'].includes(id)) continue;
            fireEvent(G, id);
            if (!G.evq.length) continue; // event declined to fire in this state
            const card = currentEvent(G);
            if (!card) continue;
            const text = [card.title, card.text, ...card.choices].join('\n');
            if (/undefined|NaN|\[object/.test(text)) bad('card text', ctx, text);
            if (ch > card.choices.length) continue;
            const out = exec(P, `choose ${ch}`, world);
            runs++;
            fired.add(id);
            if (/undefined|NaN|\[object/.test(out)) bad('outcome text', ctx, out);
            if (!P.G) continue;
            // the company must survive a few more weeks without crashing
            for (let w = 0; w < 3 && P.G && !P.G.over; w++) {
              const o2 = exec(P, P.G.evq.length ? 'choose 1' : 'end', world);
              if (/undefined|NaN|\[object/.test(o2)) bad('follow-up text', ctx, o2.match(/.{0,60}(undefined|NaN|\[object).{0,60}/)[0]);
            }
            const G2 = P.G;
            if (G2 && !G2.over) for (const [k, v] of Object.entries({ cash: G2.co.cash, mrr: G2.b.mrr, cust: G2.b.cust, fit: G2.p.fit, own: G2.cap.founder })) if (!Number.isFinite(v)) bad('non-finite ' + k, ctx, v);
          } catch (e) {
            bad('exception', ctx, e.stack.split('\n').slice(0, 3).join(' | '));
          }
        }
      }
    }
  }
}
console.log(`deck check: ${Object.keys(EVENTS).length} events, ${runs} choices played, ${problems.length} problems`);
const never = Object.keys(EVENTS).filter((id) => !fired.has(id));
if (never.length) console.log(`not reachable from the fabricated states (chained or rare): ${never.join(', ')}`);
for (const p of [...new Set(problems)].slice(0, 40)) console.log(' - ' + p);
process.exit(problems.length ? 1 : 0);
