# DEFAULT ALIVE

A startup founder simulator. Quit your job, build a product, find product-market fit,
raise money, hire a team, and try to reach an exit before the cash runs out.
Every company ends. Your legacy carries into the next one.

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
(`build`, `price`, `ads`, `offer`, `raise`, …), then `end` the week. Events interrupt
with decisions that have real consequences.

Your founder name is your account. Everyone playing in the same `world/` directory
shares a leaderboard (`rank`), a news feed and chat (`feed`, `say`), and a hall of fame (`hall`).

## What is simulated

- Hidden product-market fit you can only read through customer conversations
- A feature roadmap where demand is uncertain until you ask users
- Funnel, churn, pricing power, CAC/LTV, five sectors with different economics
- Named employees with hidden traits, morale, attrition, management span
- Angels, SAFEs, priced rounds, term sheets, dilution, boards, liquidation preferences
- Rivals, funding climate cycles, acquisition offers, IPO
- Founder energy, burnout, personal savings
- Legacy points, perks and unlocks that persist across companies

## Layout

- `src/` — the engine (pure, deterministic, no I/O): `engine.js`, `core.js`, `team.js`, `raise.js`, `events.js`, `render.js`, `data.js`
- `cli.js`, `play` — terminal client and the file-backed shared world
- `tools/bot.js` — heuristic autoplayer and fuzzer (`node tools/bot.js 100`, `node tools/bot.js fuzz`)
- `tools/playtime.js` — session-length report from the world log
