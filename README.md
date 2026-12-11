# DEFAULT ALIVE

A startup founder simulator. Quit your job, build a product, find product-market fit,
raise money, hire a team, and try to reach an exit before the cash runs out.

The game is a founder's career, not one company. Nothing ends it: a company can be
sold, lost, or handed to a CEO while you found the next one in the same world, with the
same skills, reputation and money. You decide what the career is about.

## Play

Requires Node 18+. No dependencies.

```bash
./play <your-name>                      # dashboard / start menu
./play <your-name> start saas engineer cofounder Loopwise
./play <your-name> talk, code x2, end   # chain commands with commas
./play <your-name> actions              # everything you can do right now
./play <your-name> help                 # the manual
./play <your-name> logoff               # end your session
```

Each turn is one week. You get a few **focus** points per week to spend on actions
(`code`, `talk`, `sell`, `pitch`, `recruit`, `rest`, …), any number of free decisions
(`build`, `price`, `ads`, `offer`, `raise`, `target`, …), then `end` the week. Events interrupt
with decisions that have real consequences.

Your founder name is your account. Everyone playing in the same `world/` directory
shares one economy (a single funding climate), a leaderboard (`rank`), a news feed and
chat (`feed`, `say`), private messages (`dm`), profiles (`look`), co-marketing deals
(`partner`), world-first milestones and a hall of fame (`hall`). Founders selling to the
same segment of the same sector compete for the same deals. Every 12 weeks of the world
clock a **Founder Showcase** ranks launched companies by 8-week MRR growth; the winner
takes $20k, press and legacy points (`rank` shows the live standings).

### In a browser

```bash
node server.js            # http://localhost:5173  (single-player, saves to localStorage)
node tools/build-web.js   # rebuilds dist/default-alive.html, one self-contained file
```

### World clock

A world can run untimed (the default: `end` returns immediately, good for solo play) or
in real time. Put `{ "tick": 20 }` in `world/config.json` (or set `DA_TICK=20` when the
world is first created) and one game week takes 20 real seconds for every founder:
`end` returns when the next Monday arrives, at most 4 weeks per command line. Everything
else stays instant. If a decision interrupts a command line, `choose <n>` answers it and
runs the interrupted commands up to the next `end`; `go` runs whatever is still waiting.

## The career

- `handover` gives a launched company to a CEO (your cofounder, an executive, or your best
  person). It keeps living one week for each of yours; offers to buy it still come to you
  as chairman, and `switch <name>` takes the chair back.
- `start …` founds another company while the first keeps running. A second company gets
  a thesis that rewrites its rules, a faster MVP and the founder you have become.
- Money from a sale is yours: `fund <$>` puts it into a company with no dilution, and
  `angel` backs other founders with it — most of those bets die, a few return the book.
  `back <founder> <$>` offers it to another player's live company: they accept or decline in
  their inbox, you hold a real stake on their cap table, and you are paid when they sell.
- `companies` shows everything you own and run; `ambitions` lists open-ended goals (net
  worth, companies alive at once, revenue someone else runs for you, revenue built with
  no outside money, angel returns …). Each rung pays legacy points once; none is an ending.
- `end` with no company of your own lives a week as chairman or investor.

## What is simulated

- **Crises** (`crisis`): once a company is comfortable, a storyteller sends the world back
  in — a price war, a major outage, a funding winter, a talent raid, a customer too big to
  lose, a shock particular to your sector. Each opens with choices that all cost something,
  shows its weekly price, names what ends it, and leaves a scar or a strength behind.
- **Open questions** (`case`): from about the end of the first year, the problems nobody
  brings to the CEO show up as a number quietly getting worse — engineering ships less,
  deals keep going to the same rival, good people get restless, spending creeps up,
  sign-ups flatten, someone is talking to the rival. Each has four explanations, one true.
  `case ask <name>` asks a person (right about 2 times in 3; less if their morale is low or
  they are one of the names), `case data` reads the records (never wrong, but only rules
  one out), `case see` goes to look (right about 4 times in 5, and costs something else).
  `case call <#>` pays for the fix: right ends the drag and leaves a lasting gain, wrong is
  paid anyway and the drag grows. Ignored, it breaks into the open after about 8 weeks.
- **The war room** (`rival`): from $60k MRR or a Series A, three things a CEO can do about
  the strongest rival besides polishing the product. `rival poach` goes after their best
  engineer (a signing bonus, odds you can read first), `rival switch` runs a six-week
  switching programme that moves their customers over, `rival compare` publishes a
  benchmark that helps only if your product holds up. Rivals also find the last points of
  product strength harder to gain than the first.
- **Delegated deals** (`deals`): salespeople carry named deals themselves and come to you
  for a price, a promise, or a closing meeting with a buyer who wants the founder in the
  room. `deal <#> take` pulls one back to your desk, `deal <#> give` hands it over.
- **The same account, two founders**: in a shared world a buyer sometimes shortlists two
  players' companies at once. Both see the other's name, the first signature wins, and
  your own `work <#>` is an extra push each week on top of your rep's.
- **Scaling walls** at 20, 50 and 120 people: output per head sags until the org has enough
  executives and a `reorg`.
- **Executives** (`execs`, `order <role> <what>`): a VP Sales works the hottest deal or opens
  new ones, a VP Marketing runs experiments or builds brand, a CTO pays down debt, pushes
  pace or holds quality, a COO heads off resignations or squeezes costs, a CFO earns
  interest on idle cash or keeps the books ready for a raise or a sale. They report what
  they did, and sometimes want opposite things.
- Pricing with consequences: a raise can apply to new customers only (the base is
  grandfathered until you `price migrate` it) or to everyone, which costs cancellations
  now and more at renewal; one big jump costs more than the same raise in steps
- Investor plans that start from the pace you are already on, and acquisition diligence
  that prices in whatever you left unresolved

- Five customer segments per sector, each with hidden fit, two must-have features,
  willingness to pay, size and a channel that works — discovered through interviews
- Product-market fit you can only read through customers, and a `why` view that breaks
  conversion, churn, leads and build speed into their factors
- A feature roadmap where demand is uncertain until you ask users
- Funnel, churn, pricing power, CAC/LTV, five sectors with different economics
- Named deals: a handful of big opportunities with a size, a stage, a deadline and one
  thing in the way (a missing feature, price, a security review, a rival bake-off,
  timing, a champion who left) — `work` them, `discount`, `promise` the roadmap (and
  ship within 8 weeks, or they cancel), or `refer` them to another founder
- A weekly bottleneck line naming what holds the company back and the next concrete move
- Customer needs that move on: once a segment has what it first asked for, more
  interviews surface what it wants next
- A company that changes shape as it grows, on a visible unlock ladder (`unlocks`):
  a go-to-market motion (sales-led, product-led or community-led) at $3k MRR, pricing
  plans at $8k, a rival that races you to a feature at $10k, big roadmap bets,
  recruiters and executives from Seed, a board and M&A from Series A
- Four acts, each opening with its own decision: the search for product-market fit;
  the machine (first hires chosen from three candidates, a seed investor's coffee, a
  rival that notices you); other people's money (a twelve-month plan you sell to your
  investors, which prices the next round when you hit it and costs you when you miss);
  and the endgame (a board, M&A, new markets, a sale or an IPO)
- A founder's calendar: everything already scheduled that will ask for a decision shows
  on a `Coming up` line — candidates to meet, an investor's coffee, a rival's move, plan
  check-ins, the industry's big conference week, the year-end review and its resolution
- Multi-week story arcs whose later cards depend on what you chose earlier, and
  proposals from named members of your team
- Sector mechanics that change what you do each week: production runs and inventory in
  hardware, the compute bill and model generations in AI tools, two-sided liquidity and
  the take rate in marketplaces, compliance and a sponsor bank in fintech
- After product-market fit, a second investigation: call the customers who cancelled, separate
  the three real reasons people leave from the excuses, and fix them one at a time
- Growth experiments with permanent wins, an inbox of expiring opportunities,
  quarterly objectives
- The chasm: early adopters in a segment run out (around $50–100k MRR), and growth fades
  until you open a second segment, build brand and quality, or land a big bet
- Second companies that play differently: a thesis that rewrites the rules (bootstrapped,
  blitzscale, contrarian, hot market, open core), a shorter MVP, money from your last
  exit, a week-by-week race against your best earlier company, milestones that pay in
  full only when you beat your own record week, and a second shelf of legacy perks
- Named employees with hidden traits, morale, attrition, management span
- Angels, SAFEs, priced rounds, term sheets, dilution, boards, liquidation preferences
- Rivals, funding climate cycles, acquisition offers, a banker-run sale, acquiring
  rivals, IPO
- Founder energy, burnout, personal savings
- Legacy points (banked as milestones are hit), perks and unlocks that persist across companies

## Layout

- `src/` — the engine (pure, deterministic, no I/O): `engine.js`, `core.js`, `market.js`, `deals.js`, `acts.js`, `arcs.js`, `leak.js`, `career.js`, `crisis.js`, `cases.js`, `exec.js`, `mech.js`, `sectors.js`, `team.js`, `raise.js`, `events.js`, `endgame.js`, `render.js`, `data.js`
- `cli.js`, `play` — terminal client and the file-backed shared world
- `web/`, `src/view.js`, `server.js` — browser client, its view models and a static dev server
- `tools/build-web.js` — bundles the browser client into `dist/default-alive.html`
- `tools/bot.js` — heuristic autoplayer and fuzzer (`node tools/bot.js 100`, `node tools/bot.js fuzz`)
- `tools/pace.js` — pacing report: how many bot runs reach each milestone, and when
- `tools/check.js` — deck check: plays every decision event and choice on fabricated company states
- `tools/playtime.js` — session-length report from the world log
