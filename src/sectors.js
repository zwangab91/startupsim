// DEFAULT ALIVE — what makes each sector its own business: what it builds, how its customers
// talk, how it launches, and the decisions only that kind of company has to make.
// Everything here is looked up by G.co.sector; a sector without an entry keeps the generic text.
import { EVENTS } from './events.js';
import { FEATURES, SECTOR_FEATURES, MEDIA, BIGCOS, ENT_NAMES } from './data.js';
import { ri, rf, pick, chance, clamp, money } from './util.js';
import { S, later, energy, rep, morale, addCash, addLeads, losePct, loseCust, recalcMrr, fitChange, qual, debt, brand, fmtCust } from './core.js';

// ───────────────────────── features ─────────────────────────
// The shared feature list reads like a SaaS roadmap. Each other sector builds the same
// list under its own names: identical cost, demand and side effect, so balance is untouched.
// Saved games keep working because features are stored by name and old names still resolve.
const RENAME = {
  enterprise: {
    'Onboarding flow': 'Admin training & certification',
    Integrations: 'Legacy system connectors',
    'Mobile app': 'Field & mobile access',
    'Analytics dashboard': 'Executive dashboards',
    'Team collaboration': 'Guest access for partners',
    'Referral program': 'Customer reference program',
    'Premium tier': 'Uptime SLA & priority support',
    'Visual redesign': 'Accessibility overhaul',
    'AI assistant': 'AI document summaries',
    'Self-serve checkout': 'Sandbox for pilots',
    'Templates gallery': 'Industry solution templates',
    'Smart notifications': 'Renewal health alerts',
    'Offline mode': 'Multi-site rollout tools',
    'Usage-based billing': 'Seat & license management',
    Automations: 'Approval workflows',
    'Reporting exports': 'Compliance report exports',
    'Public profiles / sharing': 'Cross-department sharing',
    'Bulk import': 'Data migration toolkit',
    'Plugin marketplace': 'Integrator marketplace',
  },
  consumer: {
    Integrations: 'Calendar & contacts sync',
    'Mobile app': 'Tablet & web versions',
    'Analytics dashboard': 'Stats & year in review',
    'Team collaboration': 'Group challenges',
    'API & webhooks': 'Home-screen widgets',
    'SSO & audit logs': 'Family & group plans',
    'AI assistant': 'AI companion',
    'Admin console': 'Parental controls',
    'Self-serve checkout': 'One-tap sign-up',
    'Templates gallery': 'App-store page makeover',
    'SOC 2 compliance': 'Privacy & security pack',
    'Usage-based billing': 'In-app purchases',
    Automations: 'Personalized feed',
    'Reporting exports': 'Import from other apps',
    'Customer success portal': 'In-app help & chat',
    'Bulk import': 'Free trial week',
    'Plugin marketplace': 'Smartwatch & TV apps',
  },
  marketplace: {
    'Onboarding flow': 'Seller onboarding',
    Integrations: 'Storefront & inventory sync',
    'Analytics dashboard': 'Seller analytics',
    'Team collaboration': 'Bring-your-own-customer tools',
    'API & webhooks': 'In-app messaging',
    'Premium tier': 'Promoted listings',
    'SSO & audit logs': 'Payments security pack',
    'AI assistant': 'AI-written listings',
    'Admin console': 'Verified business accounts',
    'Self-serve checkout': 'Guest checkout',
    'Templates gallery': 'Category landing pages',
    'Smart notifications': 'Saved searches & alerts',
    'Offline mode': 'Order tracking',
    'SOC 2 compliance': 'Invoices & net terms',
    'Usage-based billing': 'Buyer protection plan',
    Automations: 'Smart matching',
    'Reporting exports': 'Bulk listing tools',
    'Customer success portal': 'Dispute resolution center',
    'Public profiles / sharing': 'Seller storefront pages',
    'Search that works': 'Search & filters that work',
    'Bulk import': 'One-click reorder',
    'Plugin marketplace': 'Multi-category catalog',
  },
  ai: {
    Integrations: 'Bring-your-own-data search',
    'Mobile app': 'Image & audio input',
    'Analytics dashboard': 'Usage & cost dashboard',
    'Team collaboration': 'Shared team workspaces',
    'API & webhooks': 'API & SDKs',
    'Performance overhaul': 'Faster responses',
    'AI assistant': 'Voice mode',
    'Self-serve checkout': 'Free playground',
    'Templates gallery': 'Prompt gallery',
    'Smart notifications': 'Saved chats & projects',
    'Offline mode': 'Long-term memory',
    Localization: 'Multilingual models',
    Automations: 'Tool & function calling',
    'Reporting exports': 'Batch jobs',
    'Customer success portal': 'Feedback & correction loop',
    'Public profiles / sharing': 'Shareable outputs',
    'Search that works': 'Cited sources',
  },
  fintech: {
    'Onboarding flow': 'Guided account setup',
    Integrations: 'Accounting sync',
    'Analytics dashboard': 'Spending insights',
    'Team collaboration': 'Pay-anyone links',
    'Performance overhaul': 'Same-day settlement',
    'Visual redesign': 'Clearer statements & receipts',
    'AI assistant': 'AI money coach',
    'Admin console': 'Spend controls & approvals',
    'Self-serve checkout': 'Instant account opening',
    'Templates gallery': 'Public fee calculator',
    'Smart notifications': 'Balance & fraud alerts',
    'Offline mode': 'Multi-currency accounts',
    Localization: 'Multi-state licensing',
    'Usage-based billing': 'Interest on balances',
    Automations: 'Bill pay & scheduled payments',
    'Reporting exports': 'Tax-ready exports',
    'Customer success portal': 'Dispute & support center',
    'Public profiles / sharing': 'Split-the-bill requests',
    'Search that works': 'Searchable transaction history',
    'Bulk import': 'Bank account linking',
    'Plugin marketplace': 'Embedded finance for partners',
  },
  hardware: {
    'Onboarding flow': 'Unboxing & setup guide',
    Integrations: 'Accessory mounts & add-ons',
    'Mobile app': 'Longer battery life',
    'Analytics dashboard': 'Over-the-air updates',
    'Team collaboration': 'Community builds gallery',
    'API & webhooks': 'Open SDK & data export',
    'Premium tier': 'Extended warranty plan',
    'SSO & audit logs': 'Device security pack',
    'Performance overhaul': 'Factory test rig',
    'Visual redesign': 'Industrial design refresh',
    'AI assistant': 'On-device AI features',
    'Admin console': 'Fleet management console',
    'Self-serve checkout': 'Risk-free home trial',
    'Templates gallery': 'Demo units for reviewers',
    'Smart notifications': 'Repair & spare-parts program',
    'Offline mode': 'Rugged waterproof casing',
    Localization: 'Safety certifications',
    'SOC 2 compliance': 'Bulk orders for business',
    'Usage-based billing': 'Consumables subscription',
    Automations: 'Sensor & accuracy upgrade',
    'Reporting exports': 'Quick-charge dock',
    'Customer success portal': 'Self-service support center',
    'Public profiles / sharing': 'Owner community forum',
    'Search that works': 'Quieter, cooler running',
    'Bulk import': 'Retail-ready packaging',
    'Plugin marketplace': 'Pro & mini models',
    'Dark mode': 'New colorways',
  },
};
const genericCache = {};
// Per-sector names for the shared feature templates (exported for lookups and tools).
export const SECTOR_FEATURE_NAMES = RENAME;
// The shared feature templates as this sector names them (same order and numbers as FEATURES).
export function sectorGeneric(sector) {
  const map = RENAME[sector];
  if (!map) return FEATURES;
  return genericCache[sector] || (genericCache[sector] = FEATURES.map((t) => (map[t.n] ? { ...t, n: map[t.n] } : t)));
}
// Everything a company in this sector can put on its roadmap.
export const sectorCatalog = (sector) => [...sectorGeneric(sector), ...(SECTOR_FEATURES[sector] || [])];
// Resolve a feature by name; names from older saves (the shared list) still resolve.
export const featureByName = (sector, name) => sectorCatalog(sector).find((t) => t.n === name) || FEATURES.find((t) => t.n === name) || null;

// ───────────────────────── customer voice ─────────────────────────
const VOICE = {
  saas: {
    quotes: {
      cold: ['“We tried it for a week and went back to spreadsheets.”', '“I forgot I had a login until your reminder email.”', '“Another tool for the team to ignore.”'],
      lukewarm: ['“It\'s fine. I open it when someone reminds me.”', '“Half the team uses it. The other half pretends to.”', '“It does one thing we need and nine we don\'t.”'],
      warm: ['“It saves me maybe an hour a week.”', '“I\'d be a little annoyed if it disappeared.”', '“Pretty good. Missing a couple of things we need.”'],
      love: ['“If you shut this down I will personally riot.”', '“Take my money. Seriously, can I pay annually?”', '“I\'ve told six people about it this month.”', '“It\'s the first tab I open every morning.”'],
    },
  },
  enterprise: {
    quotes: {
      cold: ['“We sat through the demo. Nobody could say which budget it comes out of.”', '“Interesting. Send it to procurement.” (Procurement never replies.)', '“Our IT team says it duplicates something we already license.”', '“The pilot ended and nobody asked to extend it.”'],
      lukewarm: ['“It\'s on the list for evaluation. It\'s a long list.”', '“One team is trying it. Nobody has asked them how it\'s going.”', '“We\'d need legal, IT and finance to agree. They rarely do.”'],
      warm: ['“Two departments use it. The other nine have never heard of it.”', '“It works. Renewal will be a conversation.”', '“Useful, but we still export everything into the old system on Fridays.”', '“The pilot team likes it. Rolling it out further is another matter.”'],
      love: ['“If procurement tries to cut this, I\'ll go to the CEO.”', '“We put it in next year\'s budget before you asked.”', '“I\'ve already told my counterpart at two other companies.”', '“It replaced three systems. Please never go out of business.”'],
    },
    loss: {
      price: '“it doesn\'t fit this year\'s budget line”',
      cheap: '“at that price, procurement doubts you\'ll be around in a year”',
      need: (w) => `“it's a no until you have ${w}”`,
      meh0: '“it didn\'t make this year\'s priority list”',
      meh1: '“maybe one department would use it”',
      who: '“we\'re not sure it\'s built for an organization our size”',
      bug0: '“the pilot kept falling over”',
      bug1: '“IT said it isn\'t production-ready”',
      rival: (n) => `“the committee chose ${n}”`,
    },
    words: { lostNotes: 'Lost-bid debriefs', lostSay: 'lost bids say' },
  },
  consumer: {
    quotes: {
      cold: ['“I downloaded it, opened it once, forgot it existed.”', '“Used it for a week, then went back to my notes app.”', '“It\'s cute. I deleted it to make room for photos.”', '“My friend made me install it. I haven\'t opened it since.”'],
      lukewarm: ['“It\'s fine. I open it when I get a notification.”', '“I use it on the bus sometimes.”', '“I keep meaning to get into it.”'],
      warm: ['“I open it a few times a week. I\'d miss it a little.”', '“It\'s on my second home screen.”', '“I like it, but I wouldn\'t pay for it.”', '“Pretty good. A couple of my friends use it too.”'],
      love: ['“If you shut this down I will personally riot.”', '“I\'ve made six friends download it this month.”', '“It\'s the first app I open in the morning.”', '“I paid for the year. I never pay for apps.”'],
    },
    loss: {
      price: '“I\'m not paying that for an app”',
      cheap: '“it\'s so cheap I assumed it was a scam”',
      need: (w) => `“I'd come back if it had ${w}”`,
      meh0: '“cute, but I forgot it was on my phone”',
      meh1: '“I opened it twice and that was it”',
      who: '“I don\'t think it\'s made for people like me”',
      bug0: '“it kept crashing on my phone”',
      bug1: '“it felt half-finished”',
      rival: (n) => `“my friends are all on ${n}”`,
    },
    words: { lostNotes: 'People who deleted the app', lostSay: 'people who bounced say' },
  },
  marketplace: {
    quotes: {
      cold: ['“I searched twice, found nothing, and went back to asking around.”', '“I listed three things. Not one message.”', '“Looked empty. I didn\'t want to be the first.”', '“The one seller I found never wrote back.”'],
      lukewarm: ['“I check it now and then. Usually nothing new.”', '“Got one order. Still waiting on a second.”', '“It\'s okay when someone is actually selling what I need.”'],
      warm: ['“I found what I needed. It took some scrolling.”', '“I get an order most weeks. It\'s not my main channel.”', '“It\'s fine. I still check two other sites first.”', '“Decent. More choice and I\'d use it for everything.”'],
      love: ['“I check here first now. Everything else is a backup.”', '“Half my income comes through you.”', '“I told every seller I know to list here.”', '“Three orders before lunch. Don\'t change a thing.”'],
    },
    loss: {
      price: '“the fees eat the whole margin”',
      cheap: '“fees that low — what\'s the catch?”',
      need: (w) => `“I'd use it if you had ${w}”`,
      meh0: '“not enough going on here yet to bother”',
      meh1: '“I\'d maybe check it once a month”',
      who: '“not sure this is for someone like me”',
      bug0: '“checkout broke halfway through”',
      bug1: '“half the listings looked dead”',
      rival: (n) => `“everyone I deal with is already on ${n}”`,
    },
    words: { lostNotes: 'Sellers and buyers who left', lostSay: 'people who left say' },
  },
  ai: {
    quotes: {
      cold: ['“Impressive demo. Then it made something up and I stopped trusting it.”', '“Fun for an afternoon. I haven\'t opened it since.”', '“I can get the same thing by pasting into a chatbot.”', '“It was wrong, confidently, in front of my boss.”'],
      lukewarm: ['“I use it for the boring emails. Nothing important.”', '“It\'s right about two times out of three.”', '“Handy, but I end up rewriting most of it.”'],
      warm: ['“It gets me a decent first draft. I still check everything.”', '“Saves me an hour a week when it behaves.”', '“Good on the easy cases. I don\'t give it the hard ones.”', '“We use it. We also keep a list of things it gets wrong.”'],
      love: ['“It does in a minute what used to take my afternoon.”', '“I stopped double-checking it a month ago.”', '“If you turn this off, my team needs two more people.”', '“I\'ve shown it to everyone. They think I\'m exaggerating until they try it.”'],
    },
    loss: {
      price: '“the usage bill would be bigger than the time it saves”',
      cheap: '“that cheap, we assume it\'s a thin wrapper”',
      meh0: '“impressive demo, no real use for it here”',
      meh1: '“we\'d try it now and then”',
      bug0: '“it hallucinated in the demo”',
      bug1: '“the answers weren\'t reliable enough”',
      rival: (n) => `“we standardized on ${n}”`,
    },
  },
  fintech: {
    quotes: {
      cold: ['“I signed up, then got nervous and never moved any money in.”', '“I opened the account. My real bank still gets everything.”', '“It asked for my ID three times, so I gave up.”', '“Looks nice. I don\'t know who\'s holding my money.”'],
      lukewarm: ['“I keep fifty dollars in it, just to see.”', '“I use the card for coffee. Rent still goes from my real bank.”', '“It works. I just don\'t trust it with anything big yet.”'],
      warm: ['“I use it for a couple of bills. My main account is elsewhere.”', '“The transfers are quick. I keep a small balance in it.”', '“It\'s good. I\'m not ready to move everything over.”', '“Saves me some fees. Support took two days to answer.”'],
      love: ['“I moved my paycheck over. That\'s the whole review.”', '“I closed my old account last week.”', '“It caught a fraudulent charge before I did.”', '“I\'ve sent the sign-up link to everyone who owes me money.”'],
    },
    loss: {
      price: '“the fees add up too fast”',
      cheap: '“fees that low make me nervous about where my money sits”',
      need: (w) => `“we can't switch without ${w}”`,
      meh0: '“moving our money isn\'t worth the hassle right now”',
      meh1: '“I\'d only use it for the odd transfer”',
      who: '“not sure it\'s built for people like us”',
      bug0: '“a transfer hung for two days”',
      bug1: '“it didn\'t feel like somewhere to keep money”',
      rival: (n) => `“we opened an account with ${n}”`,
    },
    words: { lostNotes: 'People who never moved their money', lostSay: 'people who didn\'t switch say' },
  },
  hardware: {
    quotes: {
      cold: ['“It\'s still in the box, honestly.”', '“Neat gadget. It lives in a drawer now.”', '“I used it twice. Charging it is one more chore.”', '“It looks great on the shelf.”'],
      lukewarm: ['“I use it when I remember to charge it.”', '“It\'s nice. I\'m not sure it was worth the money.”', '“It works. The old way wasn\'t that much slower.”'],
      warm: ['“I use it most weeks. I\'d replace it if it broke — probably.”', '“Solid. The battery could last longer.”', '“It does the job. Setup took a whole evening.”', '“I like it. I wouldn\'t call it essential.”'],
      love: ['“I already ordered a second one.”', '“People stop me to ask what it is.”', '“It hasn\'t left my bag since it arrived.”', '“When mine broke I paid for overnight shipping on the replacement.”'],
    },
    loss: {
      price: '“too much for what\'s in the box”',
      cheap: '“at that price I assume it breaks in a month”',
      need: (w) => `“call me when it has ${w}”`,
      meh0: '“neat gadget, but I don\'t need another one”',
      meh1: '“it would end up in a drawer”',
      who: '“I\'m not sure who this is built for”',
      bug0: '“the review unit felt flimsy”',
      bug1: '“it looked like a prototype”',
      rival: (n) => `“we ordered from ${n}”`,
    },
    words: { lostNotes: 'People who cancelled their orders', lostSay: 'people who passed say' },
  },
};
const voice = (G) => VOICE[G.co.sector] || {};
// What customers say in interviews and emails, by mood: { cold, lukewarm, warm, love }.
export const SECTOR_QUOTES = Object.fromEntries(Object.entries(VOICE).map(([k, v]) => [k, v.quotes]));
const moodOf = (fit) => (fit >= 70 ? 'love' : fit >= 45 ? 'warm' : fit >= 25 ? 'lukewarm' : 'cold');
// One quote for a customer at this fit (0-100), or null for a sector without its own pool.
export function sectorQuote(G, fit) {
  const q = SECTOR_QUOTES[G.co.sector];
  return q ? pick(G, q[moodOf(fit)]) : null;
}
// A sector's word for something the generic text names in B2B terms.
export const sectorWord = (G, key, fallback) => (voice(G).words || {})[key] || fallback;

// Why people did not buy, in this sector's words. Takes and returns lossReasons()'s result.
const LOSS_KEYS = [
  [/^“too expensive/, 'price'],
  [/^“suspiciously cheap/, 'cheap'],
  [/^“we need (.+)”$/, 'need'],
  [/^“nice, but not a priority/, 'meh0'],
  [/^“we'd use it maybe once/, 'meh1'],
  [/^“not sure it's built/, 'who'],
  [/^“the trial felt buggy/, 'bug0'],
  [/^“it looked unfinished/, 'bug1'],
  [/^“we went with (.+)”$/, 'rival'],
];
export function sectorLoss(G, out) {
  const v = voice(G).loss;
  if (!v || !out || !out.list) return out;
  out.list = out.list.map((s) => {
    for (const [re, k] of LOSS_KEYS) {
      const m = re.exec(s);
      if (m && v[k]) return typeof v[k] === 'function' ? v[k](m[1]) : v[k];
    }
    return s;
  });
  return out;
}

// ───────────────────────── launch day ─────────────────────────
// ranks: best to worst, matching the engine's four luck tiers.
const LAUNCH = {
  enterprise: {
    go: (n) => `You announce general availability of ${n} from a rented booth at the industry's biggest trade show, your first design partner beside you on stage.`,
    again: (n) => `You unveil the new ${n} at the industry's biggest trade show, a customer beside you on stage.`,
    ranks: ['standing room only, and three CIOs asking for pricing', 'a full room and a stack of business cards', 'a decent crowd between sessions', 'an empty booth beside the coffee line'],
    news: (n, s, r) => `🚀 ${n} goes GA (${s}) — ${r} at the trade show`,
  },
  consumer: {
    go: (n) => `${n} goes live on the app stores and you refresh the charts 400 times.`,
    again: (n) => `The new ${n} hits the app stores and you refresh the charts 400 times.`,
    ranks: ['#1 in its category by dinner', 'top 10 in its category', 'a respectable #48', '#212. Crickets'],
    news: (n, s, r) => `🚀 ${n} hits the app stores (${s}) — ${r}`,
  },
  marketplace: {
    go: (n) => `${n} opens for business. Every seller you signed up by hand is live, and you watch the order feed like a heart monitor.`,
    again: (n) => `${n} reopens with everything you've shipped since, and you watch the order feed like a heart monitor.`,
    ranks: ['sellers sold out by lunch', 'orders all afternoon', 'a steady trickle of first orders', 'eleven visitors and one order, from your mother'],
    news: (n, s, r) => `🚀 ${n} opens its doors (${s}) — ${r}`,
  },
  ai: {
    go: (n) => `You post the ${n} demo on ${MEDIA.launch} and ${MEDIA.forum}, and refresh both 400 times.`,
    again: (n) => `You post the new ${n} demo on ${MEDIA.launch} and ${MEDIA.forum}, and refresh both 400 times.`,
    ranks: ['#1 on both, and the demo clip is everywhere', 'front page all day', 'a respectable #9', 'page two, and one comment: “so it\'s a wrapper?”'],
    news: (n, s, r) => `🚀 ${n} launches (${s}) — ${r}`,
  },
  fintech: {
    go: (n) => `Compliance signs off at 4:55 PM and ${n} starts taking real money. You watch the first deposits land.`,
    again: (n) => `${n} relaunches with a new look and the same license. You watch the deposits land.`,
    ranks: ['the waitlist cleared in a day', 'deposits ticking in all evening', 'a careful first few accounts', 'three accounts, two of them yours'],
    news: (n, s, r) => `🚀 ${n} opens accounts (${s}) — ${r}`,
  },
  hardware: {
    go: (n) => `The ${n} pre-order campaign goes live with a video you shot in the workshop, and you refresh the counter 400 times.`,
    again: (n) => `Pre-orders open for the new ${n}, and you refresh the counter 400 times.`,
    ranks: ['funded in four hours', 'fully funded on day one', '60% of goal on day one', 'stalls at 30% of goal. Crickets'],
    news: (n, s, r) => `🚀 ${n} opens pre-orders (${s}) — ${r}`,
  },
};
// Launch-day copy for this sector: { rank, line, news }, or null to keep the generic launch.
export function launchCopy(G, luck, re) {
  const L = LAUNCH[G.co.sector];
  if (!L) return null;
  const rank = L.ranks[luck > 1.7 ? 0 : luck > 1.2 ? 1 : luck > 0.8 ? 2 : 3];
  return { rank, line: `🚀 ${re ? 'RELAUNCH' : 'LAUNCH DAY'}. ${(re ? L.again : L.go)(G.co.name)} Result: ${rank}.`, news: L.news(G.co.name, S(G).name, rank) };
}

// ───────────────────────── early events, reworded ─────────────────────────
// A few shared early events assume a software company. Same decision, sector wording.
function reword(id, from, to) {
  const e = EVENTS[id];
  if (!e || typeof e.text !== 'function') return;
  const text = e.text;
  e.text = (G, d) => {
    const t = text(G, d);
    const w = to[G.co.sector];
    return w ? t.replace(from, w) : t;
  };
}
reword('split', 'Before we write a line of code', {
  enterprise: 'Before we book a single meeting',
  consumer: 'Before we design a single screen',
  marketplace: 'Before we sign up a single seller',
  ai: 'Before we train a single model',
  fintech: 'Before we file a single form',
  hardware: 'Before we order a single part',
});
reword('family', 'computer thing', { consumer: 'app thing', marketplace: 'website thing', fintech: 'money app thing', hardware: 'gadget thing', ai: 'robot thing' });
reword('consulting', 'build us a custom tool', {
  consumer: 'build us an app for our store',
  marketplace: 'set up our online ordering',
  fintech: 'untangle our payments setup',
  hardware: 'design us a one-off device',
  ai: 'build us a custom model',
});

// ───────────────────────── sector decisions ─────────────────────────
const reg = (id, def) => (EVENTS[id] = { id, w: 2, cd: 45, ...def });
const is = (G, k) => G.co.sector === k;
const first = (n) => n.split(' ')[0];
const round500 = (x) => Math.round(x / 500) * 500;
// what the company can spend: its cash, plus your savings while you are still self-funded
const funds = (G) => Math.max(0, G.co.cash) + (G.co.stage === 0 && !G.st.raised ? Math.max(0, G.f.savings) : 0);
const bill = (G, share, lo, hi) => round500(clamp(funds(G) * share, lo, hi));
const marginAdj = (G, d) => (G.m.margin = clamp(G.m.margin + d, -0.6, 0.5));
const focusHit = (G, n) => (G.flags.focusPenalty = (G.flags.focusPenalty || 0) + n);
function slow(G, mult, weeks) {
  G.flags.buildPenalty = Math.min(G.flags.buildPenalty == null ? 1 : G.flags.buildPenalty, mult);
  G.flags.buildPenaltyWeeks = Math.max(G.flags.buildPenaltyWeeks || 0, weeks);
}
const distract = (G, weeks) => (G.flags.distracted = Math.max(G.flags.distracted || 0, G.week + weeks));
const topRival = (G) => G.rivals.filter((r) => r.alive).sort((a, b) => b.str - a.str)[0];
function rivalUp(G, n) {
  const r = topRival(G);
  if (r) r.str = clamp(r.str + n, 5, 97);
  return r;
}
const rivalName = (G, fallback) => (topRival(G) ? topRival(G).name : fallback);
const scaled = (G, n) => n * S(G).scale;
const insight = (G, n) => (G.p.insight += n);
// lose work already done on the product (before launch), or slow the roadmap (after)
function rework(G, share, weeks) {
  if (G.p.launched) return slow(G, 0.4, weeks), `The roadmap crawls for ${weeks} weeks`;
  G.p.built = Math.max(0, G.p.built - G.p.need * share);
  return `About ${Math.round(share * 100)}% of the build goes in the bin`;
}
const shrinkLeads = (G, f) => (G.b.leads *= f);
const setPrice = (G, f) => ((G.b.price = Math.round(G.b.price * f * 100) / 100), recalcMrr(G));
const who = (G, role, solo) => (G.team.some((e) => e.role === role) ? `Your ${{ eng: 'engineers', ops: 'ops lead', marketing: 'marketing lead', support: 'support team', sales: 'sales team' }[role]}` : solo);
const hasSec = (G) => G.p.shipped.some((n) => /SSO|SOC 2|security pack/i.test(n));

// ── hardware ──
reg('hwRun', {
  w: 3, cd: 400, once: true,
  when: (G) => is(G, 'hardware') && !G.p.launched,
  setup: (G) => ({ co: pick(G, ['Shenwa Precision', 'Baltic Assembly Works', 'Tri-County Manufacturing', 'Kestrel Electronics']), big: bill(G, 0.12, 4000, 250000), small: bill(G, 0.04, 1500, 80000) }),
  title: 'The First Production Run',
  text: (G, d) => `${d.co}, the contract manufacturer, finally answers your email. Your prototype ${G.p.built < G.p.need * 0.5 ? 'is still held together with tape' : 'survives a drop test now'}, and their line has a gap next month. “Minimum order is minimum order,” says the account manager. “The bigger the run, the less each unit costs you.” ${G.cof ? `${first(G.cof.name)} points out that the two of you could also keep building them by hand.` : 'You could also keep building them by hand, at your kitchen table.'}`,
  choices: [
    { l: (G, d) => `Commit to the big run (${money(d.big)} up front). Cheap units, no second chances.`, r: (G, d) => { addCash(G, -d.big); marginAdj(G, 0.04); qual(G, -3); debt(G, 6); return `The tooling is cut. Every unit will cost you less (margin +4 pts) — and every flaw you find from now on is in all of them (quality −3).`; } },
    { l: (G, d) => `Pay for a small pilot run (${money(d.small)}). Pricey per unit, but you learn.`, r: (G, d) => { addCash(G, -d.small); marginAdj(G, -0.03); qual(G, 4); insight(G, 2); return `Two hundred units, each one expensive (margin −3 pts). You find nine problems you would never have found on a bench (quality +4).`; } },
    { l: 'Hand-build the first units yourself. Free, slow, and all yours.', r: (G) => { energy(G, -12); distract(G, 3); focusHit(G, 1); fitChange(G, 1); return `Three weeks of solder burns. You now know every screw in the product, and the build barely moved (half speed for 3 weeks, −1 focus next week).`; } },
  ],
});
reg('hwRecall', {
  cd: 60,
  when: (G) => is(G, 'hardware') && G.p.launched && G.b.cust >= 15,
  setup: (G) => ({ n: Math.max(3, Math.round(G.b.cust * rf(G, 0.08, 0.15))), cost: round500(clamp(G.b.mrr * rf(G, 0.9, 1.3), 3000, 5e6)), fault: pick(G, ['with a swollen battery', 'that overheats on the charger', 'whose hinge snapped clean off']) }),
  title: 'The Batch',
  text: (G, d) => `Support tickets, then a video: a ${G.co.name} unit ${d.fault}. ${who(G, 'eng', 'You')} traced it to one production batch — about ${fmtCust(G, d.n)} units already in customers' hands. ${G.b.cust > 500 ? `${MEDIA.pub} has emailed for comment.` : 'So far only the owner forums have noticed.'}`,
  choices: [
    { l: (G, d) => `Recall the whole batch (${money(d.cost)}). Replace every unit and say so publicly.`, r: (G, d) => { addCash(G, -d.cost); brand(G, 12); rep(G, 2); G.m.churn *= 0.97; return `Prepaid boxes go out to every affected owner. It costs ${money(d.cost)} and it is the most-shared thing you have ever posted. Owners remember (churn −3%).`; } },
    { l: (G, d) => `Replace units only for customers who complain (${money(d.cost * 0.25)}).`, r: (G, d) => { addCash(G, -Math.round(d.cost * 0.25)); const lost = losePct(G, 0.03); if (chance(G, 0.4)) { brand(G, -18); const more = losePct(G, 0.05); recalcMrr(G); return `Cheap, until a customer posts your “case-by-case” email next to a photo of the fault. ${fmtCust(G, lost + more)} ${S(G).unit} gone and a week of ugly headlines.`; } recalcMrr(G); return `Quiet and cheap. ${fmtCust(G, lost)} ${S(G).unit} left before you got to them; the rest never knew.`; } },
    { l: (G) => (G.p.shipped.includes('Over-the-air updates') ? 'Push a firmware fix over the air. No returns.' : 'Ship a firmware workaround and a how-to video. No returns.'), r: (G) => { const ota = G.p.shipped.includes('Over-the-air updates'); qual(G, ota ? -2 : -5); debt(G, 5); if (chance(G, ota ? 0.25 : 0.5)) { const lost = losePct(G, 0.07); brand(G, -22); recalcMrr(G); return `The patch hides the symptom. Then a second video appears. ${fmtCust(G, lost)} ${S(G).unit} cancel and “just update it” becomes a meme about you.`; } return `${ota ? 'The update lands overnight on every unit' : 'Most owners follow the video'}. The hardware flaw is still in there, papered over in software (quality down, tech debt +5).`; } },
  ],
});
reg('hwParts', {
  cd: 55,
  when: (G) => is(G, 'hardware'),
  setup: (G) => ({ pre: !G.p.launched, part: pick(G, ['display driver', 'battery cell', 'radio module', 'motor controller']), cost: bill(G, 0.06, 2000, 120000) }),
  title: (G, d) => (d.pre ? 'The Missing Part' : 'The Tariff'),
  text: (G, d) => (d.pre
    ? `The ${d.part} your whole design is built around just went to a 30-week lead time: a car maker bought the year's supply. ${G.cof ? `${first(G.cof.name)} has the distributor on hold.` : 'You have the distributor on hold.'} Nothing ships without it.`
    : `A new import tariff lands on the ${d.part} inside every unit you ship. Your cost per unit jumps overnight${G.board.i ? ', and the board wants a plan by Friday' : ', and the margin was thin already'}.`),
  choices: [
    { if: (G, d) => d.pre, l: 'Redesign around a part you can actually buy.', r: (G) => { const t = rework(G, 0.1, 3); debt(G, 3); return `${t}, and the new board layout is a compromise (tech debt +3). But you can build it.`; } },
    { if: (G, d) => d.pre, l: (G, d) => `Buy from a broker at four times the price (${money(d.cost)}).`, r: (G, d) => { addCash(G, -d.cost); marginAdj(G, -0.02); return `A pallet arrives from a warehouse you choose not to ask about. You're building again — at a worse cost per unit (margin −2 pts).`; } },
    { if: (G, d) => d.pre, l: 'Wait for the supply to come back.', r: (G) => { distract(G, 4); insight(G, 2); return `A month of half-speed work while you wait. You spend it with customers instead of a soldering iron, which is not nothing.`; } },
    { if: (G, d) => !d.pre, l: 'Eat the tariff. Keep the price.', r: (G) => { marginAdj(G, -0.045); return `Customers never notice. Your accountant does (margin −4.5 pts).`; } },
    { if: (G, d) => !d.pre, l: 'Raise the price 10% and explain why.', r: (G) => { const lost = losePct(G, 0.05); setPrice(G, 1.1); return `An honest email, a higher price (${money(G.b.price)}). ${fmtCust(G, lost)} ${S(G).unit} cancel; the rest pay.`; } },
    { if: (G, d) => !d.pre, l: 'Move the build to a second supplier outside the tariff.', r: (G) => { slow(G, 0.4, 3); debt(G, 4); marginAdj(G, 0.01); return `Three weeks of ${G.team.length ? 'the team' : 'you'} requalifying a new factory instead of building product (roadmap at 40% for 3 weeks). The unit cost ends up slightly better than before.`; } },
  ],
});

// ── consumer ──
reg('csCreator', {
  cd: 60,
  when: (G) => is(G, 'consumer'),
  setup: (G) => ({ h: pick(G, ['@dailyjules', '@nokoeats', '@itsbrenn', '@tashbuilds']), fol: pick(G, ['310k', '1.2M', '640k', '2.4M']) }),
  title: 'The Creator',
  text: (G, d) => `${d.h} (${d.fol} followers) has been your loudest fan ${G.p.launched ? 'since launch' : 'since the waitlist opened'}: half your ${G.p.launched ? 'sign-ups' : 'waitlist'} trace back to their videos. This morning an old clip of theirs resurfaced, and it is ugly. ${G.co.name} is tagged in every reply.`,
  choices: [
    { l: 'Cut ties publicly, today.', r: (G, d) => { brand(G, 6); if (G.p.launched && G.b.cust > 0) { const lost = losePct(G, 0.04); recalcMrr(G); return `A short statement. The press calls it decisive; ${d.h}'s fans call it betrayal and ${fmtCust(G, lost)} of them leave.`; } shrinkLeads(G, 0.6); return `A short statement. The press calls it decisive; ${d.h}'s fans empty out of your waitlist (−40%).`; } },
    { l: 'Say nothing and wait for the cycle to pass.', r: (G) => { if (chance(G, 0.5)) { brand(G, -15); const lost = losePct(G, 0.03); recalcMrr(G); return `It does not pass. “Why is ${G.co.name} silent?” trends for two days${lost ? ` and ${fmtCust(G, lost)} ${S(G).unit} leave` : ''}.`; } brand(G, -4); return `By Thursday the internet is angry about something else. A few screenshots of your silence linger.`; } },
    { l: 'Stand by them. They stood by you.', r: (G, d) => { addLeads(G, scaled(G, ri(G, 6, 12))); brand(G, -12); rep(G, -2); morale(G, -4); return `${d.h} posts a tearful thank-you and their fans pour in. Everyone else takes note of whose side you picked${G.team.length ? ', including two people on your team' : ''}.`; } },
  ],
});
reg('csFeatured', {
  cd: 70,
  when: (G) => is(G, 'consumer') && G.p.launched,
  title: 'App of the Day',
  text: (G) => `An email from the app store's editorial team: they want to feature ${G.co.name} as App of the Day in two weeks. The strings: adopt their new sign-in and payments system by then, which takes a bigger cut of every subscription, and ${G.team.length >= 3 ? 'your team drops' : 'you drop'} everything else to make the date.`,
  choices: [
    { l: 'Take it. Drop the roadmap and make the date.', r: (G) => { addLeads(G, scaled(G, 50)); brand(G, 25); slow(G, 0.5, 2); marginAdj(G, -0.04); debt(G, 4); return `Your icon sits at the top of the store for a day. Sign-ups pour in. The store's cut is permanent (margin −4 pts) and the roadmap lost two weeks to a rushed integration.`; } },
    { l: 'Ask for the feature without the payments switch.', r: (G) => { focusHit(G, 1); if (chance(G, 0.35 + G.f.rep / 300)) { addLeads(G, scaled(G, 18)); brand(G, 10); return `A week of careful emails. They give you a smaller slot: “New apps we love.” No strings, a third of the traffic.`; } const r = rivalUp(G, 5); return `A week of careful emails, then silence. ${r ? r.name : 'A competitor'} is App of the Day instead.`; } },
    { l: 'Pass. You don\'t build on someone else\'s schedule.', r: (G) => { const r = rivalUp(G, 6); return `You keep your roadmap and your margin. ${r ? r.name : 'Someone else'} takes the slot, and their download chart shows it.`; } },
  ],
});
reg('csSpike', {
  cd: 70,
  when: (G) => is(G, 'consumer') && G.p.launched && G.b.cust >= 200,
  setup: (G) => ({ who: pick(G, ['A late-night host', 'A singer with 40 million followers', 'The biggest podcast in the country']), cost: bill(G, 0.06, 2000, 400000) }),
  title: 'The Spike',
  text: (G, d) => `${d.who} mentioned ${G.co.name}, unprompted. Sign-ups are arriving thirty times faster than normal and the app now takes forty seconds to open. ${who(G, 'eng', 'You')} are awake and typing.`,
  choices: [
    { l: (G, d) => `Buy every server you can find (${money(d.cost)}) and ride it.`, r: (G, d) => { addCash(G, -d.cost); addLeads(G, scaled(G, 60)); brand(G, 25); debt(G, 5); return `The bill is absurd and the app stays up. This is the week people will say they “found you early” (tech debt +5 from everything you taped together).`; } },
    { l: 'Waitlist new sign-ups; keep it fast for the people already in.', r: (G) => { addLeads(G, scaled(G, 20)); brand(G, 8); const lost = losePct(G, 0.02); recalcMrr(G); return `A waitlist page goes up in an hour. Most of the wave bounces off it; some stay curious. ${fmtCust(G, lost)} existing ${S(G).unit} gave up during the slow hour.`; } },
    { l: 'Let it burn. Fix the foundations properly this week.', r: (G) => { const lost = losePct(G, 0.05); qual(G, -3); debt(G, -6); energy(G, -10); brand(G, -5); recalcMrr(G); return `The app is down for most of the wave. ${fmtCust(G, lost)} ${S(G).unit} leave and the reviews are brutal. What you rebuild will hold next time (tech debt −6).`; } },
  ],
});

// ── marketplace ──
reg('mpSupply', {
  w: 3, cd: 60,
  when: (G) => is(G, 'marketplace'),
  setup: (G) => ({ cost: bill(G, 0.08, 3000, 300000) }),
  title: 'The Empty Shelf',
  text: (G) => `${G.p.launched ? 'Buyers keep searching and finding nothing' : 'Your test buyers searched, found three listings, and left'}. Sellers won't list until there are buyers; buyers won't come until there is something to buy. ${G.cof ? `${first(G.cof.name)} has` : 'You have'} three ideas, none of them pretty.`,
  choices: [
    { l: (G, d) => `Guarantee your first sellers a minimum income (${money(d.cost)}).`, r: (G, d) => { addCash(G, -d.cost); fitChange(G, 1.5); marginAdj(G, -0.02); return `Sellers show up for a guaranteed check. The shelf looks full. Some of them will expect that check forever (margin −2 pts).`; } },
    { l: 'Be the supply yourself: fulfil the first orders by hand.', r: (G) => { energy(G, -12); focusHit(G, 1); insight(G, 3); fitChange(G, 1); return `You spend the week doing the job your sellers would do. It does not scale and you learn more than in a month of interviews (−1 focus next week).`; } },
    { l: 'Shrink to one category in one neighborhood.', r: (G) => { G.m.tam *= 0.88; fitChange(G, 2); if (G.p.launched && G.b.cust > 0) { const lost = losePct(G, 0.04); recalcMrr(G); return `A small pond you can actually fill. ${fmtCust(G, lost)} ${S(G).unit} outside it drift away, and the market you can reach is 12% smaller.`; } shrinkLeads(G, 0.7); return `A small pond you can actually fill. Everyone outside it comes off the waitlist, and the market you can reach is 12% smaller.`; } },
  ],
});
reg('mpLeak', {
  cd: 60,
  when: (G) => is(G, 'marketplace') && G.p.launched && G.b.cust >= 30,
  setup: (G) => ({ pct: ri(G, 10, 22) }),
  title: 'Off the Books',
  text: (G, d) => `Your best sellers are handing buyers a card: “Next time, call me direct and skip the fee.” ${who(G, 'ops', 'Your own spreadsheet')} estimates ${d.pct}% of repeat orders now happen where you can't see them.`,
  choices: [
    { l: 'Crack down: ban sellers caught taking orders off-platform.', r: (G) => { G.m.churn *= 0.94; brand(G, -8); const lost = losePct(G, 0.03); recalcMrr(G); return `Three bans, loudly. The leakage slows (churn −6%). ${fmtCust(G, lost)} ${S(G).unit} leave in protest and the seller forums have a new villain.`; } },
    { l: 'Cut your fee by a tenth so leaving isn\'t worth it.', r: (G) => { G.m.churn *= 0.92; setPrice(G, 0.9); return `Less reason to sneak around (churn −8%). Every order you still see now pays you 10% less.`; } },
    { l: 'Earn the fee: insurance, invoicing and guaranteed payment on every order.', r: (G) => { slow(G, 0.5, 3); debt(G, 4); G.m.churn *= 0.93; fitChange(G, 1); return `Three weeks of the roadmap go into things nobody will ever screenshot. Sellers who tried going direct come back the first time a buyer doesn't pay.`; } },
  ],
});
reg('mpCity', {
  cd: 80,
  when: (G) => is(G, 'marketplace') && G.p.launched && G.b.cust >= 60,
  setup: (G) => ({ city: pick(G, ['Austin', 'Denver', 'Leeds', 'Rotterdam', 'Tampa']), cost: bill(G, 0.2, 8000, 1500000), small: bill(G, 0.03, 1500, 150000) }),
  title: 'The Second City',
  text: (G, d) => `${rivalName(G, 'A copycat')} just opened in ${d.city}. Your home market is ${G.p.fit >= 55 ? 'finally working' : 'still patchy'}; in ${d.city} you would be starting from an empty shelf again${G.board.i ? ', and your investors keep asking about “the map”' : ''}.`,
  choices: [
    { l: (G, d) => `Launch ${d.city} properly (${money(d.cost)}): a local team and seller subsidies.`, r: (G, d) => { addCash(G, -d.cost); G.m.tam *= 1.25; addLeads(G, scaled(G, 25)); fitChange(G, -1.5); return `Billboards, a launch party, a second city on the map (market +25%). Your attention is now split in two, and both cities can feel it.`; } },
    { l: (G, d) => `Send one ambassador with a small budget (${money(d.small)}).`, r: (G, d) => { addCash(G, -d.small); if (chance(G, 0.45)) { G.m.tam *= 1.1; addLeads(G, scaled(G, 8)); return `Your ambassador turns out to know every seller in ${d.city}. A beachhead, cheaply (market +10%).`; } brand(G, -6); return `One person, one city, no density. ${d.city}'s first users find an empty shelf and tell their friends.`; } },
    { l: 'Stay home until this city is undeniable.', r: (G, d) => { fitChange(G, 1.5); G.m.churn *= 0.97; const r = rivalUp(G, 7); return `You go deeper where you already are, and it shows. ${r ? r.name : 'The copycat'} has ${d.city} to themselves.`; } },
  ],
});

// ── fintech ──
reg('ftBank', {
  w: 3, cd: 70,
  when: (G) => is(G, 'fintech'),
  setup: (G) => ({ bank: pick(G, ['First Prairie Bank', 'Cobalt Trust', 'Lakeshore Community Bank']), fee: bill(G, 0.07, 3000, 400000) }),
  title: 'The Sponsor Bank',
  text: (G, d) => `${d.bank}, the bank whose license you operate under, sends a two-line email: they are “exiting the fintech partnership business” in 60 days. ${G.p.launched ? `Every one of your ${fmtCust(G, G.b.cust)} ${S(G).unit} sits on their ledger.` : 'Without a bank behind you, you cannot open a single account.'}`,
  choices: [
    { l: 'Court a big national bank. Slow, strict, and nobody ever pulls it.', r: (G) => { if (G.p.launched) slow(G, 0.4, 4); else distract(G, 4); marginAdj(G, -0.03); rep(G, 1); return `Four weeks of diligence calls and a compliance checklist longer than your codebase. Their terms are worse (margin −3 pts). They will still be here in ten years.`; } },
    { l: (G, d) => `Plug into a banking-as-a-service middleman (${money(d.fee)} setup).`, r: (G, d) => { addCash(G, -d.fee); marginAdj(G, -0.05); return `Live in a week. The middleman takes a slice of every transaction, forever (margin −5 pts).`; } },
    { l: 'Sign with another small bank that says yes this week.', r: (G) => { rep(G, -1); if (chance(G, 0.4)) later(G, ri(G, 12, 20), 'ev', { id: 'ftBank' }); return `Signed in four days. Their compliance department is one person named Gary. Investors who know the space raise an eyebrow.`; } },
  ],
});
reg('ftRegulator', {
  cd: 70,
  when: (G) => is(G, 'fintech') && G.p.launched,
  setup: (G) => ({ topic: pick(G, ['discloses its fees', 'handles frozen accounts', 'verifies customer identities']), cost: bill(G, 0.06, 4000, 500000) }),
  title: 'The Letter',
  text: (G, d) => `A letter on state letterhead: an “informal inquiry” into how ${G.co.name} ${d.topic}. Thirty days to respond. ${G.team.length > 8 ? `${who(G, 'ops', 'Your most senior hire')} has gone pale.` : 'You read it four times.'}`,
  choices: [
    { l: (G, d) => `Hire specialist counsel to run the response (${money(d.cost)}).`, r: (G, d) => { addCash(G, -d.cost); rep(G, 2); G.m.conv *= 1.03; return `Ninety pages, tabbed. The inquiry closes with a polite letter. Your disclosures are now better than most banks' (conversion +3%).`; } },
    { l: 'Write the response yourself, nights and weekends.', r: (G, d) => { focusHit(G, 2); energy(G, -12); if (chance(G, 0.35)) later(G, ri(G, 6, 10), 'cash', { amt: -Math.round(d.cost * 1.5), why: 'The regulator found your response incomplete — a fine' }); return `You learn more banking law than you ever wanted (−2 focus next week). You send it and wait to hear back.`; } },
    { l: 'Pause new sign-ups until the inquiry closes.', r: (G) => { shrinkLeads(G, 0.6); brand(G, -5); const lost = losePct(G, 0.02); recalcMrr(G); rep(G, 1); return `The regulator appreciates the gesture. Your waitlist does not (−40% leads), and ${fmtCust(G, lost)} nervous ${S(G).unit} move their money out.`; } },
  ],
});
reg('ftFraud', {
  cd: 60,
  when: (G) => is(G, 'fintech') && G.p.launched && G.b.cust >= 20,
  setup: (G) => ({ n: ri(G, 30, 90), loss: round500(clamp(G.b.mrr * rf(G, 0.5, 1.1), 2000, 2e6) * (G.p.shipped.includes('Fraud engine') ? 0.4 : 1)) }),
  title: 'The Ring',
  text: (G, d) => `Monday, 6 AM: ${d.n} accounts opened over the weekend from the same four devices, then drained through instant transfers. ${money(d.loss)} is gone${G.p.shipped.includes('Fraud engine') ? ' (your fraud engine stopped the rest)' : ''}, and under your bank agreement the loss is yours. The hole they used is still open.`,
  choices: [
    { l: 'Freeze new sign-ups for a week and review every account by hand.', r: (G, d) => { addCash(G, -d.loss); shrinkLeads(G, 0.5); focusHit(G, 1); return `You eat the ${money(d.loss)} and close the door. A week of ${G.team.length ? 'everyone' : 'you'} reading account records; half your pipeline goes cold while you do.`; } },
    { l: 'Tighten identity checks for everyone, permanently.', r: (G, d) => { addCash(G, -d.loss); G.m.conv *= 0.94; marginAdj(G, 0.01); return `You eat the ${money(d.loss)}. Every new customer now photographs their ID twice (conversion −6%). Fraud losses drop for good.`; } },
    { l: 'Absorb it as a cost of growth. Change nothing.', r: (G, d) => { addCash(G, -d.loss); marginAdj(G, -0.03); if (chance(G, 0.4)) later(G, ri(G, 4, 8), 'cash', { amt: -Math.round(d.loss * 0.8), why: 'A second fraud ring found the same gap' }); return `You eat the ${money(d.loss)} and keep sign-up frictionless. Fraud is now a line in your cost model (margin −3 pts), and the ring knows the door is open.`; } },
  ],
});

// ── ai ──
reg('aiPrices', {
  w: 3, cd: 70,
  when: (G) => is(G, 'ai'),
  setup: (G) => ({ prov: pick(G, ['Northwind Labs', 'Cortex Cloud', 'Lumen Compute']) }),
  title: 'The Price Sheet',
  text: (G, d) => `${d.prov}, whose model sits under everything ${G.co.name} does, emails a new price sheet. The model you use is “deprecated” in 30 days; its replacement costs three times as much. ${G.p.launched ? 'At today\'s usage, that erases most of your margin.' : 'Your whole cost model assumed the old price.'}`,
  choices: [
    { l: 'Move to open-weights models you host yourself.', r: (G) => { const t = rework(G, 0.1, 3); qual(G, -3); marginAdj(G, 0.03); return `${t} while you swap out the engine. The answers get a little worse (quality −3). Nobody can reprice you again (margin +3 pts).`; } },
    { l: 'Pay it. The quality is why customers are here.', r: (G) => { marginAdj(G, -0.07); return `Nothing changes for customers. Seven points of margin now belong to ${G.p.launched ? 'your provider' : 'a company that just showed you how it treats partners'}.`; } },
    { l: 'Switch to their smaller, cheaper model and hope nobody notices.', r: (G) => { fitChange(G, -1.5); marginAdj(G, -0.02); if (G.p.launched && G.b.cust > 0) { const lost = losePct(G, 0.03); recalcMrr(G); return `Some people notice. ${fmtCust(G, lost)} ${S(G).unit} leave, citing “it got dumber”. It still costs more than before (margin −2 pts).`; } qual(G, -2); return `The demo gets noticeably dumber, and it still costs more than before (margin −2 pts).`; } },
  ],
});
reg('aiBench', {
  cd: 60,
  when: (G) => is(G, 'ai'),
  setup: (G) => ({ big: pick(G, BIGCOS), task: pick(G, ['contract review', 'code repair', 'medical coding', 'spreadsheet reasoning']) }),
  title: 'The Leaderboard',
  text: (G, d) => `On one public benchmark — one — ${G.co.name} just edged out ${d.big}. ${who(G, 'marketing', G.cof ? first(G.cof.name) : 'The founder in you')} drafted the headline: “${G.co.name} beats ${d.big} at ${d.task}.” It is true on that benchmark. It is not true in general${G.p.launched ? ', and your customers would find out' : ', and you have no customers yet to prove it either way'}.`,
  choices: [
    { l: 'Post the headline.', r: (G, d) => { brand(G, 30); addLeads(G, scaled(G, 15)); G.m.hype += 0.05; if (chance(G, 0.45)) { brand(G, -55); rep(G, -5); return `Two glorious days. Then a researcher at ${d.big} reruns it on a fresh test set and posts the chart. The correction travels further than the claim did.`; } return `It travels. Investors forward it to each other. Nobody reruns the numbers — this time.`; } },
    { l: 'Post the full results, including where you lose.', r: (G, d) => { brand(G, 6); rep(G, 2); const r = rivalUp(G, 5); return `Researchers respect it. Almost nobody else reads it. ${r ? r.name : d.big} posts a shinier chart the same week.`; } },
    { l: 'Skip the benchmark war; test on customers\' real work instead.', r: (G) => { focusHit(G, 1); insight(G, 3); fitChange(G, 1); return `A week building an eval set out of real ${G.p.launched ? 'customer tasks' : 'interview notes'} (−1 focus next week). No headline. You now know exactly where the product fails.`; } },
  ],
});
reg('aiGpu', {
  cd: 60,
  when: (G) => is(G, 'ai') && G.p.launched && G.b.cust >= 30,
  setup: (G) => ({ cost: round500(clamp(G.b.mrr * 2.5, 5000, Math.max(5000, funds(G) * 0.35))) }),
  title: 'The Capacity Call',
  text: (G, d) => `Response times doubled this week: you are out of GPU quota, and so is everyone else. Your cloud rep can find you reserved capacity — if you commit for twelve months, paid up front (${money(d.cost)}). ${G.b.cust > 1000 ? 'Your biggest customers have started sending latency graphs.' : 'Customers have started asking if something is broken.'}`,
  choices: [
    { l: (G, d) => `Sign the twelve-month commitment (${money(d.cost)}).`, r: (G, d) => { addCash(G, -d.cost); qual(G, 5); marginAdj(G, 0.03); return `The money leaves today; the speed comes back tonight. Reserved capacity is cheaper per request (margin +3 pts) — as long as you grow into it.`; } },
    { l: 'Rate-limit your heaviest users until capacity frees up.', r: (G) => { const lost = losePct(G, 0.04); brand(G, -6); marginAdj(G, 0.02); recalcMrr(G); return `Your heaviest users were your most expensive ones (margin +2 pts). They were also your loudest: ${fmtCust(G, lost)} ${S(G).unit} leave, and say why in public.`; } },
    { l: 'Close sign-ups and run a waitlist.', r: (G) => { shrinkLeads(G, 0.4); brand(G, 6); return `Existing customers get their speed back. The waitlist makes you look in demand; most of the people on it will have found something else by the time you let them in (−60% leads).`; } },
  ],
});

// ── saas ──
reg('ssApi', {
  w: 3, cd: 70,
  when: (G) => is(G, 'saas'),
  setup: (G) => ({ big: pick(G, BIGCOS), cost: bill(G, 0.05, 2500, 300000) }),
  title: 'The Sunset Email',
  text: (G, d) => `${d.big} is retiring the API that ${G.co.name} ${G.p.launched ? 'has integrated with since day one' : 'was designed around'}. The replacement is for “certified partners” only: a fee, a revenue share and a review. ${G.p.launched ? 'A third of your customers use that integration every day.' : `Half your pitch is “works with ${d.big}”.`}`,
  choices: [
    { l: (G, d) => `Become a certified partner (${money(d.cost)} plus a cut of revenue).`, r: (G, d) => { addCash(G, -d.cost); marginAdj(G, -0.03); addLeads(G, scaled(G, 8)); brand(G, 5); return `A badge, a listing in their directory, a few leads from it. And a landlord (margin −3 pts).`; } },
    { l: 'Drop the integration and make the product stand on its own.', r: (G, d) => { debt(G, -4); if (G.p.launched && G.b.cust > 0) { const lost = losePct(G, rf(G, 0.06, 0.11)); recalcMrr(G); return `${fmtCust(G, lost)} ${S(G).unit} who lived inside ${d.big} leave with it. What remains owes nothing to anyone, and the codebase is simpler for it.`; } fitChange(G, -2); return `You delete the integration and half a pitch deck. The product is simpler and, for now, a little less wanted.`; } },
    { l: (G) => `Rebuild on ${rivalName(G, 'a smaller platform')}'s platform instead.`, r: (G) => { const t = rework(G, 0.12, 3); addLeads(G, scaled(G, 5)); if (G.p.launched && G.b.cust > 0) { losePct(G, 0.03); recalcMrr(G); } return `${t} while you rebuild. The new platform is delighted to have you and says so to its users. A few customers don't make the move.`; } },
  ],
});
reg('ssFork', {
  cd: 70,
  when: (G) => is(G, 'saas') && G.p.launched && G.b.cust >= 12,
  setup: (G) => ({ co: pick(G, ENT_NAMES), amt: Math.round(clamp(G.b.mrr * 3, 8000, 600000) / 1000) * 1000 }),
  title: 'The Fork',
  text: (G, d) => `${d.co}, your biggest account, wants its own version of ${G.co.name}: their workflow, their fields, their logo on the login page. They will pay ${money(d.amt)} for it. “Otherwise we'll have to look at building in-house.” ${G.team.some((e) => e.role === 'eng') ? 'Your engineers have already seen the email and are not smiling.' : 'You would be the one maintaining it.'}`,
  choices: [
    { l: (G, d) => `Take the ${money(d.amt)} and maintain a version just for them.`, r: (G, d) => { addCash(G, d.amt); slow(G, 0.6, 6); debt(G, 10); fitChange(G, -1); return `${money(d.amt)} lands. You now run two products, one of which has a single customer (roadmap at 60% for 6 weeks, tech debt +10).`; } },
    { l: 'Build the parts every customer could use. No fork, no fee.', r: (G, d) => { slow(G, 0.5, 3); debt(G, 5); if (chance(G, 0.55)) { brand(G, 5); fitChange(G, 1); return `Three weeks later ${d.co} gets most of what it asked for, and so does everyone else. They renew, grudgingly impressed.`; } const lost = loseCust(G, Math.max(1, Math.round(G.b.cust * 0.04))); recalcMrr(G); return `Three weeks later it is not what they asked for. ${d.co} leaves${lost > 1 ? `, and takes ${fmtCust(G, lost - 1)} sister accounts along` : ''}.`; } },
    { l: 'Refuse. You sell one product.', r: (G, d) => { const lost = loseCust(G, Math.max(1, Math.round(G.b.cust * 0.05))); brand(G, -3); fitChange(G, 1); recalcMrr(G); return `${d.co} does look at building in-house, and leaves${lost > 1 ? ` with ${fmtCust(G, lost - 1)} related accounts` : ''}. The roadmap stays yours.`; } },
  ],
});
reg('ssClone', {
  cd: 60,
  when: (G) => is(G, 'saas') && G.p.launched,
  setup: (G) => ({ tool: pick(G, ['a spreadsheet template', 'a no-code kit', 'a browser extension']), cost: bill(G, 0.03, 2000, 150000) }),
  title: 'The $49 Template',
  text: (G, d) => `A solo developer is selling ${d.tool} that copies ${G.co.name}'s core workflow for a one-time $49. It is worse in every way that matters, and it is on the front page of ${MEDIA.forum}. ${G.b.cust > 100 ? 'Three customers forwarded it with “thoughts?”' : 'Two prospects asked why they should pay monthly.'}`,
  choices: [
    { l: (G, d) => `Send lawyers (${money(d.cost)}).`, r: (G, d) => { addCash(G, -d.cost); focusHit(G, 1); if (chance(G, 0.55)) { brand(G, -4); return `It comes down within the week. The thread about a funded startup bullying a solo developer stays up.`; } brand(G, -8); const lost = losePct(G, 0.03); recalcMrr(G); return `The developer posts your letter. It becomes the best marketing the template ever had; ${fmtCust(G, lost)} ${S(G).unit} switch out of sympathy.`; } },
    { l: 'Launch a free tier that makes the clone pointless.', r: (G) => { G.m.leads *= 1.06; marginAdj(G, -0.02); const lost = losePct(G, 0.02); recalcMrr(G); return `Nobody pays $49 for what you now give away (leads +6%). ${fmtCust(G, lost)} paying ${S(G).unit} downgrade to free, and free users still cost money to serve (margin −2 pts).`; } },
    { l: 'Ignore it and move upmarket, away from anyone who\'d buy a $49 template.', r: (G) => { const lost = losePct(G, 0.05); fitChange(G, 1.5); recalcMrr(G); return `You let the bargain hunters go: ${fmtCust(G, lost)} ${S(G).unit} leave for the template. The customers who stay are the ones it could never serve.`; } },
  ],
});

// ── enterprise ──
reg('enRfp', {
  w: 3, cd: 80,
  when: (G) => is(G, 'enterprise'),
  setup: (G) => ({ co: pick(G, ENT_NAMES), pages: ri(G, 140, 260), amt: ri(G, 8, 20) * 10000 * (1 + G.co.stage) }),
  title: 'The RFP',
  text: (G, d) => `${d.co} publishes a ${d.pages}-page request for proposals that could have been written about ${G.co.name}. ${G.p.launched ? '' : 'You have no finished product yet, but the decision is nine months out. '}Worth ${money(d.amt)} a year. Requirements: three reference customers, a 400-row compliance matrix and an in-person “orals” day. The incumbent vendor helped write it.`,
  choices: [
    { l: 'Bid. Fill in every row.', r: (G, d) => { focusHit(G, 2); energy(G, -10); distract(G, 2); const p = clamp(0.15 + G.f.skills.sales * 0.03 + (G.p.launched ? 0.1 : 0) + G.p.quality / 400, 0.1, 0.6); if (chance(G, p)) later(G, ri(G, 30, 40), 'cash', { amt: Math.round(d.amt * 0.5), why: `${d.co} awards you the RFP — first payment` }); else later(G, ri(G, 30, 40), 'note', { text: `${d.co} awarded its RFP to the incumbent. “It was very close,” they tell everyone who bid.`, morale: -3 }); return `Two weeks vanish into a compliance matrix (−2 focus next week, half-speed build for 2 weeks). The bid is in. You will hear in about nine months.`; } },
    { l: 'Go in as a subcontractor under a big integrator.', r: (G, d) => { focusHit(G, 1); brand(G, -3); const p = clamp(0.35 + G.f.skills.sales * 0.03 + G.p.quality / 400, 0.2, 0.75); if (chance(G, p)) later(G, ri(G, 30, 40), 'cash', { amt: Math.round(d.amt * 0.2), why: `The integrator wins the ${d.co} RFP — your share` }); else later(G, ri(G, 30, 40), 'note', { text: `The integrator you bid under lost the ${d.co} RFP. They do not return your calls.`, morale: -2 }); return `The integrator writes the bid and puts your logo on slide 41. Better odds, a fraction of the money, and ${d.co} will think of you as their vendor's vendor.`; } },
    { l: 'No-bid. Sell to people who can decide this quarter.', r: (G, d) => { brand(G, -5); rep(G, -1); return `You send a polite decline. ${d.co}'s procurement office notes it, and so do the analysts who track who shows up.`; } },
  ],
});
reg('enAudit', {
  cd: 60,
  when: (G) => is(G, 'enterprise') && G.p.launched && G.b.cust >= 2,
  setup: (G) => ({ co: pick(G, ENT_NAMES), cost: bill(G, 0.07, 5000, 400000) }),
  title: 'The Audit',
  text: (G, d) => `${d.co}'s security team wants an independent penetration test and audit report before they renew. ${hasSec(G) ? 'You have the certifications; they want the audit anyway.' : 'You have no certifications to wave at them.'} “Company policy since the breach,” says your champion, apologetically.`,
  choices: [
    { l: (G, d) => `Hire a top-tier firm (${money(d.cost)}).`, r: (G, d) => { addCash(G, -d.cost); debt(G, -6); qual(G, 3); G.m.conv *= 1.04; slow(G, 0.7, 2); return `They find eleven issues; ${G.team.length ? 'the team fixes' : 'you fix'} all of them (roadmap at 70% for 2 weeks). The report closes this renewal and opens the next three deals (conversion +4%).`; } },
    { l: 'Run the audit in-house and write the report yourselves.', r: (G, d) => { slow(G, 0.4, 3); if (chance(G, hasSec(G) ? 0.2 : 0.4)) { loseCust(G, 1); brand(G, -6); recalcMrr(G); return `Three weeks of work (roadmap at 40%). ${d.co}'s security team reads the first page, sees who wrote it, and declines to renew.`; } return `Three weeks of work (roadmap at 40%). ${d.co} accepts it, with a raised eyebrow and a note in your file.`; } },
    { l: 'Push back: what you already have should be enough.', r: (G, d) => { brand(G, -3); if (hasSec(G) && chance(G, 0.7)) { rep(G, 1); return `Your champion escalates. The CISO grumbles and signs the exception. You have spent a favor you will want back later.`; } loseCust(G, 1); recalcMrr(G); return `“Policy is policy.” ${d.co} does not renew. Your champion stops answering messages.`; } },
  ],
});
reg('enReseller', {
  cd: 80,
  when: (G) => is(G, 'enterprise'),
  setup: (G) => ({ si: pick(G, ['Hargrove Consulting', 'Meridian Systems Group', 'Castellan Partners']) }),
  title: 'The Exclusive',
  text: (G, d) => `${d.si}, the integrator every ${G.p.launched ? 'one of your prospects' : 'large buyer in your market'} already pays, offers to resell ${G.co.name} — exclusively. They bring the meetings; they take 30% and own the relationship. ${G.p.launched ? '' : 'For a company without a product yet, it is a flattering call.'}`,
  choices: [
    { l: 'Sign the exclusive.', r: (G, d) => { G.m.leads *= 1.12; marginAdj(G, -0.06); addLeads(G, scaled(G, 6)); return `Your logo appears in ${d.si}'s decks. Meetings you could never have booked start appearing (leads +12%). Every one of them costs you 30% and a customer you never get to talk to (margin −6 pts).`; } },
    { l: 'Counter: non-exclusive, 20%.', r: (G, d) => { focusHit(G, 1); if (chance(G, 0.35 + G.f.rep / 250)) { G.m.leads *= 1.06; marginAdj(G, -0.03); return `A week of redlines. They take it: half the meetings, half the tax (leads +6%, margin −3 pts).`; } const r = rivalUp(G, 7); return `A week of redlines, then: “We've decided to go another way.” ${r ? `The other way is ${r.name}.` : 'They do not say which.'}`; } },
    { l: 'Decline. You will own your customers.', r: (G, d) => { energy(G, -4); const r = rivalUp(G, 6); return `Every deal stays yours to win by hand. ${d.si} signs ${r ? r.name : 'someone else'} the following month.`; } },
  ],
});
