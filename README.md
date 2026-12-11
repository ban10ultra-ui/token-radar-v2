# Fervent Signal — Token Launch Radar

![token-radar-01](https://make.fun/badge/token-radar-01.svg)
![rank](https://make.fun/badge/token-radar-01/ban10ultra-ui/token-radar-v2/rank.svg)
![reward](https://make.fun/badge/token-radar-01/ban10ultra-ui/token-radar-v2/reward.svg)

A token launch radar for make.fun's `token-radar-01` bounty. It reads the
sealed DefiLlama snapshot, ranks every pre-token protocol in it by an implied
token value, and gives each one a concrete seven-step farm plan with costs
and times.

## The model

One function scores every row — no protocol name is special-cased:

```
implied = TVL × category multiple × growth × momentum × maturity × chain
```

- **Category multiple** — the median market-cap-to-TVL ratio of live-token
  protocols in the same category, measured from the snapshot itself (the
  all-category median when a category has fewer than three live peers). The
  market pricing comparable tokens, not a hand-kept table.
- **Growth** — the protocol's own 7-day TVL change, clamped to [-50%, +150%]
  at weight 0.55.
- **Momentum** — the category's median 7-day change at weight 0.2: a protocol
  growing into a growing category is priced for both.
- **Maturity** — 0.55 + 0.45 × min(tokenless days, 1460) / 1460. Four
  tokenless years earns full pent-up launch weight.
- **Chain reach** — 1 + 0.025 per extra chain (max 6).

Each row also carries a launch-readiness grade (A–D) counted from five
observable signals, and ties break by TVL then slug with $1 nudges so every
implied value is distinct.

The board carries every rankable pre-token protocol in the snapshot: all 40
watchlist slugs at or above the $50M floor, plus every rankable protocol
below it. Wrapped, staked, bridged and exchange products of traded tokens
are excluded, and live-token protocols are shown apart — the market has
already priced them.

## Run

Node 22.18+, standard library only, no install:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Writes `out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/`
and `out/dossier.json`. Open `out/dashboard/index.html` in a browser: the
board is searchable, filterable by category and chain, sortable on every
column, and every row opens a detail view with its factor breakdown, signals,
risks and farm plan. The page recomputes every implied value from the rows'
own snapshot figures and reports the match in its methodology section.

## Layout

- `main.ts` — entrypoint: snapshot in, board + dashboard + dossier out
- `lib/model.ts` — the scoring model, farm plans and board construction
- `dashboard/` — `index.html`, `app.css`, `app.js` (no network, no framework)
- `screenshots/` — board, detail, filtered and methodology views
- `vendor/makefun-board.ts` — the kit's dossier library, unmodified

Implied values are this entry's own estimates, not prices and not promises
that any protocol will issue a token.
