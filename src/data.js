// Static game data: sectors, backgrounds, features, names, perks, rounds.

export const SECTORS = {
  saas: {
    name: 'B2B SaaS', unit: 'customers',
    blurb: 'Subscriptions for small businesses. Predictable, crowded, a grind you can win.',
    arpa: 150, tam: 250000, churn: 0.035, viral: 0.006, margin: 0.85, mvp: 100, leadCost: 70,
    scale: 1, selfServe: 0.55, cycle: 0, mult: 8, hype: 1.0,
  },
  enterprise: {
    name: 'Enterprise Software', unit: 'accounts',
    blurb: 'Six-figure contracts, nine-month sales cycles, procurement departments. Lumpy but sticky.',
    arpa: 5000, tam: 5000, churn: 0.009, viral: 0.001, margin: 0.8, mvp: 155, leadCost: 2200,
    scale: 0.12, selfServe: 0.04, cycle: 6, mult: 10, hype: 0.9,
  },
  consumer: {
    name: 'Consumer App', unit: 'users',
    blurb: 'Millions of users or nothing. Retention is god, virality is oxygen, revenue comes later.',
    arpa: 1.2, tam: 60000000, churn: 0.12, viral: 0.026, margin: 0.9, mvp: 90, leadCost: 1.6,
    scale: 90, selfServe: 1, cycle: 0, mult: 7, hype: 1.1,
  },
  marketplace: {
    name: 'Marketplace', unit: 'active buyers',
    blurb: 'Chicken, meet egg. Brutal cold start, but network effects are the best moat there is.',
    arpa: 28, tam: 4000000, churn: 0.06, viral: 0.015, margin: 0.6, mvp: 120, leadCost: 14,
    scale: 6, selfServe: 0.85, cycle: 0, mult: 7, hype: 1.0,
  },
  ai: {
    name: 'AI Tools', unit: 'customers',
    blurb: 'The hottest space on earth. Easy money, brutal compute bills, and a platform that can eat you.',
    arpa: 60, tam: 2500000, churn: 0.065, viral: 0.017, margin: 0.5, mvp: 92, leadCost: 22,
    scale: 3, selfServe: 0.8, cycle: 0, mult: 12, hype: 1.5,
  },
  fintech: {
    name: 'Fintech', unit: 'accounts', locked: 'fintech',
    blurb: 'Regulators, bank partners, compliance. Slow to start, hard to kill, very hard to copy.',
    arpa: 85, tam: 5000000, churn: 0.02, viral: 0.011, margin: 0.55, mvp: 175, leadCost: 60,
    scale: 2, selfServe: 0.7, cycle: 1, mult: 9, hype: 1.0, regulated: true,
  },
  hardware: {
    name: 'Hardware / Deep Tech', unit: 'units/mo', locked: 'hardware',
    blurb: 'Atoms, not bits. Long R&D, inventory, supply chains. If it works, nobody can follow you.',
    arpa: 220, tam: 800000, churn: 0.03, viral: 0.011, margin: 0.35, mvp: 280, leadCost: 90,
    scale: 1.2, selfServe: 0.5, cycle: 2, mult: 6, hype: 1.2,
  },
};

export const BACKGROUNDS = {
  engineer: {
    name: 'Ex-BigTech Engineer',
    blurb: 'You can build anything. You have never sold anything.',
    skills: { tech: 7, product: 4, sales: 2, lead: 3, raise: 2 }, savings: 85000, living: 1300, rep: 10,
  },
  hustler: {
    name: 'Sales Hustler',
    blurb: 'You could sell ice in January. You cannot center a div.',
    skills: { tech: 1, product: 4, sales: 7, lead: 4, raise: 4 }, savings: 50000, living: 1100, rep: 8,
  },
  pm: {
    name: 'Product Manager',
    blurb: 'You know what users want before they do. Jack of all trades, master of roadmaps.',
    skills: { tech: 3, product: 7, sales: 4, lead: 4, raise: 3 }, savings: 65000, living: 1200, rep: 8,
  },
  academic: {
    name: 'PhD Researcher',
    blurb: 'World-class technical depth. Ramen budget. Investors love the pedigree.',
    skills: { tech: 8, product: 3, sales: 1, lead: 2, raise: 3 }, savings: 22000, living: 700, rep: 14,
  },
  insider: {
    name: 'Industry Veteran',
    blurb: 'Fifteen years inside the industry you want to disrupt. A mortgage. A rolodex.',
    skills: { tech: 2, product: 5, sales: 6, lead: 6, raise: 4 }, savings: 140000, living: 2300, rep: 16,
    fitBonus: 8, warmLeads: 6,
  },
  dropout: {
    name: 'College Dropout', locked: 'dropout',
    blurb: 'Nothing to lose, endless energy, zero experience. The classic.',
    skills: { tech: 5, product: 4, sales: 3, lead: 1, raise: 2 }, savings: 9000, living: 450, rep: 3,
    stamina: 1.25,
  },
  serial: {
    name: 'Serial Founder', locked: 'serial',
    blurb: 'You have done this before. Investors return your calls. You know where the bodies are buried.',
    skills: { tech: 4, product: 6, sales: 5, lead: 6, raise: 7 }, savings: 250000, living: 2500, rep: 35,
  },
};

// fx: primary side effect beyond product-market fit.
export const FEATURES = [
  { n: 'Onboarding flow', cost: 40, fx: 'churn', base: 6 },
  { n: 'Integrations', cost: 75, fx: 'fit', base: 6 },
  { n: 'Mobile app', cost: 120, fx: 'fit', base: 5 },
  { n: 'Analytics dashboard', cost: 60, fx: 'fit', base: 5 },
  { n: 'Team collaboration', cost: 85, fx: 'viral', base: 5 },
  { n: 'API & webhooks', cost: 70, fx: 'fit', base: 4 },
  { n: 'Referral program', cost: 45, fx: 'viral', base: 4 },
  { n: 'Premium tier', cost: 50, fx: 'arpa', base: 4 },
  { n: 'SSO & audit logs', cost: 90, fx: 'ent', base: 3 },
  { n: 'Performance overhaul', cost: 60, fx: 'quality', base: 4 },
  { n: 'Visual redesign', cost: 70, fx: 'quality', base: 4 },
  { n: 'AI assistant', cost: 110, fx: 'hype', base: 5 },
  { n: 'Admin console', cost: 55, fx: 'ent', base: 4 },
  { n: 'Self-serve checkout', cost: 35, fx: 'conv', base: 5 },
  { n: 'Templates gallery', cost: 45, fx: 'leads', base: 5 },
  { n: 'Smart notifications', cost: 35, fx: 'churn', base: 4 },
  { n: 'Offline mode', cost: 80, fx: 'fit', base: 3 },
  { n: 'Localization', cost: 65, fx: 'tam', base: 3 },
  { n: 'SOC 2 compliance', cost: 100, fx: 'ent', base: 3 },
  { n: 'Usage-based billing', cost: 60, fx: 'arpa', base: 4 },
  { n: 'Automations', cost: 95, fx: 'fit', base: 6 },
  { n: 'Reporting exports', cost: 30, fx: 'fit', base: 4 },
  { n: 'Customer success portal', cost: 55, fx: 'churn', base: 4 },
  { n: 'Public profiles / sharing', cost: 50, fx: 'viral', base: 4 },
  { n: 'Search that works', cost: 45, fx: 'quality', base: 5 },
  { n: 'Bulk import', cost: 30, fx: 'conv', base: 5 },
  { n: 'Plugin marketplace', cost: 130, fx: 'tam', base: 4 },
  { n: 'Dark mode', cost: 20, fx: 'quality', base: 3 },
];
export const SECTOR_FEATURES = {
  saas: [
    { n: 'Workflow builder', cost: 100, fx: 'fit', base: 7 },
    { n: 'Invoicing module', cost: 70, fx: 'arpa', base: 5 },
  ],
  enterprise: [
    { n: 'On-prem deployment', cost: 140, fx: 'ent', base: 5 },
    { n: 'Role-based permissions', cost: 70, fx: 'ent', base: 7 },
    { n: 'Procurement-ready security pack', cost: 80, fx: 'conv', base: 6 },
  ],
  consumer: [
    { n: 'Social feed', cost: 90, fx: 'viral', base: 6 },
    { n: 'Streaks & rewards', cost: 50, fx: 'churn', base: 7 },
    { n: 'Subscriptions paywall', cost: 55, fx: 'arpa', base: 6 },
    { n: 'Creator tools', cost: 100, fx: 'viral', base: 5 },
  ],
  marketplace: [
    { n: 'Trust & reviews', cost: 60, fx: 'conv', base: 7 },
    { n: 'Instant payouts', cost: 80, fx: 'churn', base: 6 },
    { n: 'Supply-side tools', cost: 90, fx: 'fit', base: 7 },
    { n: 'Dynamic pricing', cost: 100, fx: 'arpa', base: 5 },
  ],
  ai: [
    { n: 'Fine-tuned model', cost: 130, fx: 'fit', base: 7 },
    { n: 'Inference cost optimization', cost: 90, fx: 'margin', base: 6 },
    { n: 'Agent mode', cost: 120, fx: 'hype', base: 7 },
    { n: 'Evals & guardrails', cost: 70, fx: 'quality', base: 6 },
  ],
  fintech: [
    { n: 'Fraud engine', cost: 110, fx: 'margin', base: 7 },
    { n: 'Bank-grade KYC', cost: 90, fx: 'conv', base: 6 },
    { n: 'Card program', cost: 130, fx: 'arpa', base: 6 },
  ],
  hardware: [
    { n: 'Design for manufacturing', cost: 150, fx: 'margin', base: 8 },
    { n: 'Companion app', cost: 80, fx: 'churn', base: 6 },
    { n: 'Gen-2 hardware', cost: 220, fx: 'fit', base: 7 },
  ],
};

export const ROLES = {
  eng: { name: 'Engineer', salary: 150000, dept: 'eng' },
  design: { name: 'Designer', salary: 125000, dept: 'eng' },
  sales: { name: 'Sales rep', salary: 110000, dept: 'sales' },
  marketing: { name: 'Marketer', salary: 110000, dept: 'marketing' },
  support: { name: 'Customer success', salary: 80000, dept: 'support' },
  ops: { name: 'Ops / finance', salary: 105000, dept: 'ops' },
  // executives (unlock with stage)
  cto: { name: 'CTO / VP Eng', salary: 260000, dept: 'eng', exec: true },
  vpsales: { name: 'VP Sales', salary: 250000, dept: 'sales', exec: true },
  cmo: { name: 'VP Marketing', salary: 235000, dept: 'marketing', exec: true },
  coo: { name: 'COO', salary: 270000, dept: 'ops', exec: true },
  cfo: { name: 'CFO', salary: 280000, dept: 'ops', exec: true },
};

export const TRAITS = {
  rockstar: { n: 'Rockstar', d: '+50% output', vis: false },
  mentor: { n: 'Mentor', d: 'lifts teammates', vis: false },
  toxic: { n: 'Brilliant jerk', d: 'drags team morale', vis: false },
  loyal: { n: 'Loyal', d: 'rarely quits', vis: false },
  flight: { n: 'Flight risk', d: 'always interviewing', vis: false },
  workhorse: { n: 'Workhorse', d: 'steady, +15% output', vis: false },
  mercenary: { n: 'Mercenary', d: 'cash over equity', vis: true },
  missionary: { n: 'Missionary', d: 'takes equity over cash', vis: true },
  slowstart: { n: 'Slow starter', d: 'long ramp-up', vis: false },
  coaster: { n: 'Coaster', d: 'interviews great, delivers little', vis: false },
};

export const STAGES = ['Idea', 'Pre-seed', 'Seed', 'Series A', 'Series B', 'Series C', 'Series D', 'Public'];

// Round templates. mrrT = traction investors expect (monthly recurring revenue).
export const ROUNDS = {
  angel: { name: 'Angel round', safe: true, min: 25e3, max: 500e3, typ: 200e3, post: 4e6, mrrT: 0, stage: 1, types: ['angel'] },
  preseed: { name: 'Pre-seed', safe: true, min: 200e3, max: 1.5e6, typ: 700e3, post: 7e6, mrrT: 1500, stage: 1, types: ['angel', 'seed'] },
  seed: { name: 'Seed', min: 1e6, max: 5e6, typ: 2.5e6, post: 14e6, mrrT: 8e3, stage: 2, types: ['angel', 'seed', 'vc'] },
  a: { name: 'Series A', min: 6e6, max: 20e6, typ: 12e6, post: 55e6, mrrT: 110e3, stage: 3, types: ['seed', 'vc'] },
  b: { name: 'Series B', min: 20e6, max: 70e6, typ: 35e6, post: 200e6, mrrT: 500e3, stage: 4, types: ['vc', 'growth'] },
  c: { name: 'Series C', min: 50e6, max: 160e6, typ: 90e6, post: 600e6, mrrT: 1.8e6, stage: 5, types: ['vc', 'growth'] },
  d: { name: 'Series D', min: 120e6, max: 450e6, typ: 220e6, post: 1.8e9, mrrT: 4.5e6, stage: 6, types: ['growth'] },
};
export const ROUND_ORDER = ['angel', 'preseed', 'seed', 'a', 'b', 'c', 'd'];

export const INV_QUIRKS = {
  momentum: { n: 'Momentum chaser', d: 'moves when others move' },
  thesis: { n: 'Thesis-driven', d: 'either loves your space or does not' },
  numbers: { n: 'Spreadsheet brain', d: 'only cares about metrics' },
  whisperer: { n: 'Founder whisperer', d: 'bets on people, friendly terms' },
  shark: { n: 'Shark', d: 'fast yes, brutal terms' },
  tourist: { n: 'Tourist', d: 'vanishes when markets turn' },
  slow: { n: 'Slow roller', d: 'endless diligence' },
  brand: { n: 'Tier-1 brand', d: 'hard to land, opens every door' },
};

export const PERKS = {
  nestegg: { n: 'Nest Egg', cost: 8, d: 'Start every run with +$40k personal savings.' },
  rolodex: { n: 'Rolodex', cost: 10, d: 'Start with 3 warm investor intros.' },
  scars: { n: 'Battle Scars', cost: 12, d: 'Your read on product-market fit is twice as accurate.', now: true },
  techchops: { n: 'Technical Chops', cost: 8, d: '+2 tech skill.', now: true },
  closer: { n: 'Closer', cost: 8, d: '+2 sales skill.', now: true },
  taste: { n: 'Product Taste', cost: 8, d: '+2 product skill.', now: true },
  captain: { n: 'Captain', cost: 8, d: '+2 leadership skill.', now: true },
  pitchman: { n: 'Pitch Perfect', cost: 8, d: '+2 fundraising skill.', now: true },
  alumni: { n: 'Alumni Network', cost: 10, d: 'Recruiting surfaces one extra candidate, and they are better.', now: true },
  marathon: { n: 'Marathoner', cost: 10, d: 'Work costs 25% less energy.', now: true },
  known: { n: 'Known Quantity', cost: 14, d: '+15 starting reputation. Investors and candidates take the call.', now: true },
  believer: { n: 'First Believer', cost: 12, d: 'An old boss wires a $100k SAFE in week 1.' },
  headstart: { n: 'Weekend Prototype', cost: 6, d: 'Every company starts with the MVP already half built.' },
  fintech: { n: 'Unlock: Fintech', cost: 10, d: 'New sector. Regulated, slow, defensible.', unlock: true },
  hardware: { n: 'Unlock: Hardware / Deep Tech', cost: 14, d: 'New sector. Atoms are hard.', unlock: true },
  dropout: { n: 'Unlock: College Dropout', cost: 5, d: 'New founder background. Nothing to lose.', unlock: true },
  serial: { n: 'Unlock: Serial Founder', cost: 30, d: 'New founder background. Requires a prior exit.', unlock: true, needsExit: true },
  // second shelf: for founders who have been around once
  playbook: { n: 'The Playbook', cost: 35, d: 'Every company starts already knowing one must-have of each customer segment.', tier: 2 },
  magnet: { n: 'Founder Brand', cost: 45, d: 'People watch what you do next: launch day brings twice the attention, and you start with a following.', tier: 2 },
  terms: { n: 'Clean Terms', cost: 50, d: 'Investors price your rounds 15% higher. A track record is worth money.', tier: 2 },
  warchest: { n: 'War Chest', cost: 60, d: 'Put $500k of your own winnings into each new company on day one. Requires a prior exit.', tier: 2, needsExit: true },
};

// Multi-month product bets, offered from Seed on. Like any feature, demand is unknown until you ask customers.
export const BETS = {
  enterprise: { n: 'Enterprise tier', cost: 260, d: 'SSO, audit logs, procurement-friendly contracts. If customers want it: real pricing power.', w: 'bigger customers now pay real money for it (pricing power +25%)' },
  platform: { n: 'Open API & platform', cost: 320, d: 'Let others build on you. If customers want it: a wider market and stickier accounts.', w: 'partners are building on you (market +40%, churn down)' },
  copilot: { n: 'AI copilot', cost: 300, d: 'The thing every investor asks about. If customers want it: a real jump in product-market fit.', w: 'users call it the reason they stay (PMF up, plenty of buzz)' },
  second: { n: 'Second product line', cost: 420, d: 'A new SKU for the customers you already have. If they want it: more revenue per account.', w: 'existing customers are buying it (revenue per account +20%)' },
  selfserve: { n: 'Self-serve motion', cost: 240, d: 'Sign up, pay and onboard with no human involved. If customers want it: conversion and cheaper growth.', w: 'people now buy without talking to anyone (conversion +15%, more leads)' },
  mobile: { n: 'Mobile-first rebuild', cost: 340, d: 'Rebuilt around the phone. If customers want it: retention and word of mouth.', w: 'usage is daily now (churn down, word of mouth up)' },
};

export const FIRST = ['Maya', 'Priya', 'Diego', 'Kenji', 'Amara', 'Lukas', 'Sofia', 'Tariq', 'Hannah', 'Wei', 'Jamal', 'Ingrid', 'Ravi', 'Chloe', 'Mateo', 'Yuki', 'Nadia', 'Oscar', 'Leila', 'Sam', 'Elena', 'Kofi', 'Mei', 'Jonas', 'Aisha', 'Theo', 'Carmen', 'Dmitri', 'Zoe', 'Arjun', 'Freya', 'Malik', 'Nora', 'Pablo', 'Sana', 'Viktor', 'Imani', 'Felix', 'Rosa', 'Hiro', 'Tessa', 'Omar', 'Greta', 'Luis', 'Anika', 'Ben', 'Dara', 'Emeka', 'Lena', 'Marco'];
export const LAST = ['Okafor', 'Nakamura', 'Lindqvist', 'Rao', 'Castillo', 'Novak', 'Haddad', 'Fischer', 'Tanaka', 'Mensah', 'Petrov', 'Alvarez', 'Chen', 'Dubois', 'Iyer', 'Kowalski', 'Moreau', 'Nguyen', 'Osei', 'Park', 'Quinn', 'Rossi', 'Silva', 'Torres', 'Ueda', 'Vasquez', 'Weber', 'Yilmaz', 'Zhang', 'Abbasi', 'Bergstrom', 'Cohen', 'Das', 'Eze', 'Farouk', 'Goldberg', 'Hoang', 'Ivanova', 'Jensen', 'Kim'];

export const CO_A = ['Loop', 'North', 'Bright', 'Quill', 'Tandem', 'Hatch', 'Lumen', 'Cinder', 'Parcel', 'Orbit', 'Kite', 'Marrow', 'Fathom', 'Thistle', 'Relay', 'Pylon', 'Sable', 'Tidal', 'Ember', 'Glyph', 'Moss', 'Vela', 'Quartz', 'Juniper', 'Arc'];
export const CO_B = ['wise', 'ly', 'stack', 'base', 'labs', 'flow', 'works', 'hq', 'grid', 'mint', 'loop', 'forge', 'path', 'desk', 'box', 'scale', 'pilot', 'sense'];

export const SMB_NAMES = ['Brightside Dental', 'Kettle & Co', 'Northwind Movers', 'Fig Tree Yoga', 'Atlas Roofing', 'Paper Crane Studio', 'Bluebird Bakery', 'Harbor Auto', 'Pine Street Vets', 'Tall Oak Legal', 'Riverbend Realty', 'Copper Pot Catering', 'Summit Physio', 'Juno Creative', 'Ironwood Builders', 'Lantern Books', 'Mesa Accounting', 'Saffron Kitchen', 'Greyhound Couriers', 'Wren & Finch'];
export const ENT_NAMES = ['Meridian Health', 'Halvorsen Freight', 'Castellan Bank', 'Orbis Retail Group', 'Vantage Insurance', 'Pacifica Air', 'Stonebridge Mutual', 'Kestrel Energy', 'Aldermoor Pharma', 'Trident Telecom', 'Summerhill Foods', 'Calloway Motors', 'Northgate Logistics', 'Evercrest Media', 'Harlow & Byrne', 'Unity Mutual', 'Bexley Steel', 'Corvid Aerospace'];
export const BIGCOS = ['Omnicore', 'Vertex Systems', 'Lumina', 'Atlas Cloud', 'Quanta', 'Bluewave', 'Nimbus Inc', 'Helix Group'];

export const VC_A = ['Redwood', 'Halcyon', 'Tidewater', 'Northlight', 'Basecamp', 'Foundry Row', 'Ironbark', 'Greylock Bay', 'Summit Line', 'Kindling', 'Long Arc', 'Open Door', 'Signal Fire', 'Blue Heron', 'Parallax', 'Cornerstone', 'Wavefront', 'First Light', 'Stonepine', 'Compound Hill', 'Lattice', 'Mainsail', 'Outpost', 'Trailhead', 'Zenith'];
export const VC_B = { angel: ['(angel)'], seed: ['Seed', 'Ventures', 'Capital', 'Labs'], vc: ['Ventures', 'Partners', 'Capital'], growth: ['Growth', 'Global', 'Equity Partners'] };
export const ANGEL_BIOS = ['two exits, both “learning experiences”', 'early Omnicore engineer, employee #14', 'dentist who reads a lot of tech blogs', 'ex-partner at a fund now referred to as “the old shop”', 'crypto winnings, mostly intact', 'ran growth at Bluewave', 'founder of a company you have actually heard of', 'family office, very polite, very slow', 'ex-CTO of a payments unicorn', 'sold a company to Omnicore', 'early employee at Lumina', 'runs a 40k-subscriber newsletter', 'retired hedge-fund quant', 'your old manager, now rich', 'operator-angel, 80 checks written', 'podcast host with opinions', 'second-generation real estate money', 'former VP Sales, knows everyone'];

export const MEDIA = { launch: 'LaunchBoard', forum: 'Hacker Digest', pub: 'The Ledger', letter: 'The Burn Rate', accel: 'Catapult' };

// Milestones: ordered goal ladder. v(G) returns current value, t target.
export const MILESTONES = [
  { id: 'interviews5', n: 'Talk to 5 potential customers', lp: 1, kind: 'interviews', t: 5 },
  { id: 'mvp', n: 'Finish the MVP', lp: 2, kind: 'mvp', t: 100 },
  { id: 'launch', n: 'Launch publicly', lp: 2, kind: 'launched', t: 1 },
  { id: 'first', n: 'First paying customer', lp: 2, kind: 'mrr', t: 1 },
  { id: 'mrr1k', n: '$1k MRR', lp: 3, kind: 'mrr', t: 1000 },
  { id: 'mrr3k', n: '$3k MRR', lp: 2, kind: 'mrr', t: 3000 },
  { id: 'mrr10k', n: '$10k MRR', lp: 5, kind: 'mrr', t: 10000 },
  { id: 'mrr25k', n: '$25k MRR', lp: 5, kind: 'mrr', t: 25000 },
  { id: 'mrr50k', n: '$50k MRR', lp: 8, kind: 'mrr', t: 50000 },
  { id: 'arr1m', n: '$1M ARR', lp: 12, kind: 'mrr', t: 83334 },
  { id: 'arr3m', n: '$3M ARR', lp: 14, kind: 'mrr', t: 250000 },
  { id: 'arr10m', n: '$10M ARR', lp: 20, kind: 'mrr', t: 833334 },
  { id: 'arr30m', n: '$30M ARR', lp: 25, kind: 'mrr', t: 2500000 },
  { id: 'arr100m', n: '$100M ARR', lp: 40, kind: 'mrr', t: 8333334 },
];
export const SIDE_MILESTONES = [
  { id: 'pmf', n: 'Product-market fit (40%+ read)', lp: 6, kind: 'pmf', t: 40 },
  { id: 'exp3', n: '3 winning growth experiments', lp: 4, kind: 'exp', t: 3 },
  { id: 'okr4', n: 'Hit 4 quarterly objectives', lp: 5, kind: 'okr', t: 4 },
  { id: 'hire1', n: 'First hire', lp: 2, kind: 'team', t: 1 },
  { id: 'team10', n: '10 employees', lp: 5, kind: 'team', t: 10 },
  { id: 'team50', n: '50 employees', lp: 10, kind: 'team', t: 50 },
  { id: 'team200', n: '200 employees', lp: 15, kind: 'team', t: 200 },
  { id: 'funded', n: 'First outside money', lp: 3, kind: 'raised', t: 1 },
  { id: 'seed', n: 'Close a Seed round', lp: 6, kind: 'stage', t: 2 },
  { id: 'seriesa', n: 'Close a Series A', lp: 12, kind: 'stage', t: 3 },
  { id: 'seriesb', n: 'Close a Series B', lp: 18, kind: 'stage', t: 4 },
  { id: 'seriesc', n: 'Close a Series C', lp: 24, kind: 'stage', t: 5 },
  { id: 'profit', n: 'Profitable month', lp: 10, kind: 'profit', t: 1 },
  { id: 'unicorn', n: 'Unicorn ($1B valuation)', lp: 30, kind: 'val', t: 1e9 },
  { id: 'year1', n: 'Survive one year', lp: 3, kind: 'week', t: 52 },
  { id: 'year3', n: 'Survive three years', lp: 8, kind: 'week', t: 156 },
];

export const ACHIEVEMENTS = {
  ramen: { n: 'Ramen Profitable', d: 'Cover all costs with revenue before raising a priced round.' },
  nearDeath: { n: 'Down But Not Out', d: 'Recover from under 3 weeks of runway.' },
  ghosted: { n: 'Seen ✓✓', d: 'Get passed on by 15 investors in one run.' },
  pivotWin: { n: 'The Pivot', d: 'Reach $10k MRR after pivoting.' },
  bootstrap: { n: 'Bootstrapped', d: 'Reach $1M ARR without any outside money.' },
  noLayoffs: { n: 'Nobody Left Behind', d: 'Reach 50 employees without ever doing a layoff.' },
  speedrun: { n: 'Blitzscaler', d: '$1M ARR within 18 months of founding.' },
  exit: { n: 'Liquidity Event', d: 'Sell your company.' },
  ipo: { n: 'Ring The Bell', d: 'Take a company public.' },
  bigexit: { n: 'Generational Wealth', d: 'Personally clear $100M in a single exit.' },
  fired: { n: 'Pursuing Other Opportunities', d: 'Get fired from your own company.' },
  burnout: { n: 'Flameout', d: 'Burn out completely.' },
  phoenix: { n: 'Phoenix', d: 'Start a new company after a failure.' },
  whale: { n: 'Whale Hunter', d: 'Close a customer worth 20%+ of your revenue.' },
  control: { n: 'Founder Control', d: 'IPO while still owning 25%+ of the company.' },
  tough: { n: 'Wartime CEO', d: 'Survive a funding winter with no layoffs.' },
};
