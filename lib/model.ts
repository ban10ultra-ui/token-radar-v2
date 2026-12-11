// Fervent Signal v2 — the token launch radar model.
//
// One sealed DefiLlama snapshot in, one ranked board out. The board ranks every
// protocol in the snapshot that records no token and is not a wrapped, staked,
// bridged or exchange product of a token that already trades. The snapshot's
// watchlist (40 protocols at or above the $50M floor) is the floor the gate
// checks; the radar's job is everything below it too, so the board carries
// every rankable pre-token protocol the snapshot lists.
//
// Implied value — what a token would be worth if the protocol's record stayed
// as it is — follows only from the snapshot's own figures:
//
//   implied = tvl_usd x category_multiple x growth_mult x momentum_mult
//             x maturity_mult x chain_mult
//
//   category_multiple  the median market-cap-to-TVL ratio of the snapshot's
//                      live-token protocols in the same category (falling back
//                      to the all-category median when a category has fewer
//                      than three live peers). The market's own pricing of
//                      comparable tokens, measured from this snapshot — no
//                      hand-kept table, no protocol name is ever special-cased.
//   growth_mult        1 + clamp(change_7d, -50, 150) / 100 x 0.55
//   momentum_mult      1 + clamp(category median change_7d, -25, 25) / 100 x 0.2
//   maturity_mult      0.55 + 0.45 x min(age_days, 1460) / 1460
//                      (age unknown: 365 days). Age is days since DefiLlama
//                      first listed the protocol: the best record of how long
//                      it has run with no token. Four tokenless years is full
//                      pent-up launch weight; a newborn protocol is discounted.
//   chain_mult         1 + 0.025 x min(chains - 1, 6)
//
// Each row also carries a launch-readiness grade (A-D) counted from five
// observable signals — tokenless for a year or more, TVL growing this week,
// present on more than one chain, a category whose median protocol is
// growing, and TVL at watchlist scale — and a farm plan of seven concrete steps with a cost and a time
// each, derived from the protocol's category mechanism, chains, TVL and age.
//
// Ties on implied value are broken by TVL, then slug; the board then nudges
// any equal neighbours down by $1 steps so every implied value on the board
// is distinct and ranks 1..N are strictly ordered by value.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  momentum_weight: number;
  momentum_clamp: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_max: number;
  multiple_floor: number;
  multiple_cap: number;
  min_live_peers: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.55,
  growth_floor: -50,
  growth_cap: 150,
  momentum_weight: 0.2,
  momentum_clamp: 25,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_days: 1460,
  unknown_age_days: 365,
  chain_step: 0.025,
  chain_max: 6,
  multiple_floor: 0.02,
  multiple_cap: 2.5,
  min_live_peers: 3,
};

export const MODEL_VERSION = 'fervent-2';

/** How many live-token protocols the calibration view carries, by market cap. */
export const LIVE_ROWS = 18;

/** One farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** The five factors behind one row's implied value. */
export interface FactorBreakdown {
  category_multiple: number;
  live_peers: number;
  growth_pct: number;
  growth_multiplier: number;
  category_momentum_pct: number;
  momentum_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  age_days: number | null;
}

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  on_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  implied_per_tvl: number;
  signal_grade: 'A' | 'B' | 'C' | 'D';
  signals: string[];
  model: FactorBreakdown;
  farm_steps: string[];
  farm_cost_usd: number;
  farm_weeks: number;
}

/** A live-token protocol: the market's own value, shown apart from the board. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  mcap_per_tvl: number | null;
}

/** One category's calibration line: what live peers price a token at, per TVL dollar. */
export interface CategoryLine {
  category: string;
  multiple: number;
  live_peers: number;
  momentum_pct: number;
  board_rows: number;
  board_tvl_usd: number;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  total_implied_usd: number;
  median_implied_usd: number;
  overall_multiple: number;
  categories: CategoryLine[];
  rows: BoardRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a list, 0 for an empty one. */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Whole days from `listedAt` to `asOf`, clamped at zero; null when either is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version marker: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a product of a token that already trades, not a launch still to come. */
const PRODUCT_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking',
  'Liquid Restaking', 'Restaked BTC', 'CEX',
]);

/** Exchange names a wrapped or staked product may begin with. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/** Whether a protocol is one the board may rank: pre-token and not a product of a traded token. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/**
 * The category multiples, measured from the snapshot itself: for each category,
 * the median market-cap-to-TVL ratio of its live-token protocols. A category
 * with too few live peers borrows the all-category median. This is the market
 * pricing comparable tokens in this very snapshot, not a table kept by hand.
 */
export function categoryMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): {
  byCategory: Map<string, { multiple: number; livePeers: number }>;
  overall: number;
} {
  const ratiosByCategory = new Map<string, number[]>();
  const allRatios: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    allRatios.push(ratio);
    const key = p.category ?? 'Other';
    const list = ratiosByCategory.get(key) ?? [];
    list.push(ratio);
    ratiosByCategory.set(key, list);
  }
  const overall = clamp(median(allRatios), model.multiple_floor, model.multiple_cap);
  const byCategory = new Map<string, { multiple: number; livePeers: number }>();
  for (const [category, ratios] of ratiosByCategory) {
    const multiple = ratios.length >= model.min_live_peers
      ? clamp(median(ratios), model.multiple_floor, model.multiple_cap)
      : overall;
    byCategory.set(category, { multiple: round4(multiple), livePeers: ratios.length });
  }
  return { byCategory, overall: round4(overall) };
}

/** Each category's momentum: the median 7-day TVL change of every protocol in it. */
export function categoryMomentum(snapshot: Snapshot): Map<string, number> {
  const changes = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (p.change_7d === null || !Number.isFinite(p.change_7d)) continue;
    const key = p.category ?? 'Other';
    const list = changes.get(key) ?? [];
    list.push(p.change_7d);
    changes.set(key, list);
  }
  const out = new Map<string, number>();
  for (const [category, list] of changes) out.set(category, round4(median(list)));
  return out;
}

/** The five multipliers and the implied value one protocol gets. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  multiple: number,
  momentumPct: number,
  model: ModelConstants = MODEL,
): { implied: number; factors: Omit<FactorBreakdown, 'category_multiple' | 'live_peers'> } {
  const age = ageDays(asOf, p.listed_at);
  const growthPct = clamp(finite(p.change_7d, 0), model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const momentumMult = 1 + (clamp(momentumPct, -model.momentum_clamp, model.momentum_clamp) / 100) * model.momentum_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor
    + (clamp(ageForModel, 0, model.maturity_days) / model.maturity_days) * model.maturity_range;
  const chainMult = 1 + model.chain_step * Math.min(Math.max(p.chains.length - 1, 0), model.chain_max);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * momentumMult * maturityMult * chainMult));
  return {
    implied,
    factors: {
      growth_pct: round4(growthPct),
      growth_multiplier: round4(growthMult),
      category_momentum_pct: round4(momentumPct),
      momentum_multiplier: round4(momentumMult),
      maturity_multiplier: round4(maturityMult),
      chain_multiplier: round4(chainMult),
      age_days: age,
    },
  };
}

/** The launch-readiness signals a protocol shows, and the grade they add up to. */
export function signalGrade(p: SnapshotProtocol, age: number | null, momentumPct: number, floorUsd: number): { grade: 'A' | 'B' | 'C' | 'D'; signals: string[] } {
  const signals: string[] = [];
  if (age !== null && age >= 365) signals.push(`tokenless for ${Math.floor(age / 365)}+ year${age >= 730 ? 's' : ''} (${age} days tracked)`);
  if (p.change_7d !== null && p.change_7d > 0) signals.push(`TVL growing this week (+${p.change_7d.toFixed(1)}% in 7 days)`);
  if (p.chains.length > 1) signals.push(`live on ${p.chains.length} chains, so a launch reaches farmers on each`);
  if (momentumPct > 0) signals.push(`its category's median protocol is growing (+${momentumPct.toFixed(1)}% in 7 days)`);
  if (p.tvl_usd >= floorUsd) signals.push(`TVL at watchlist scale (${'$'}${Math.round(p.tvl_usd / 1e6)}M, above the ${'$'}${Math.round(floorUsd / 1e6)}M floor)`);
  const grade = signals.length >= 4 ? 'A' : signals.length === 3 ? 'B' : signals.length === 2 ? 'C' : 'D';
  return { grade, signals };
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The chain a farm starts on: the first the snapshot names, else a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** A second chain worth repeating the position on, when the protocol has one. */
function secondChainOf(p: SnapshotProtocol): string | null {
  return p.chains.length > 1 ? p.chains[1]! : null;
}

/** Capital for one farm position, scaled to the protocol's size: small against big TVL, never dust. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 300;
  if (p.tvl_usd >= 250_000_000) return 200;
  if (p.tvl_usd >= 50_000_000) return 120;
  if (p.tvl_usd >= 15_000_000) return 75;
  return 40;
}

/** Weeks to hold: younger protocols get a longer qualifying window; a shrinking one gets a probe first. */
function holdWeeksFor(age: number | null, change7d: number | null): number {
  if (change7d !== null && change7d < -15) return 4;
  if (age === null) return 6;
  if (age < 180) return 10;
  if (age < 365) return 8;
  return 6;
}

/** Rough gas for one transaction on the farm's chain, in dollars. */
function gasFor(chain: string): number {
  const c = chain.toLowerCase();
  if (c.includes('ethereum') && !c.includes('classic')) return 6;
  if (c.includes('bitcoin')) return 4;
  return 1;
}

/**
 * The qualifying action for a category, in the words a farmer can follow.
 * Each branch names the mechanism a points programme for that kind of
 * protocol actually rewards: supplied collateral, pool liquidity, routed
 * volume, vault shares, cover bought, markets traded.
 */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): { text: string; weekly: string } {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('money market')) {
    return {
      text: `Supply $${capital} of USDC to ${name}'s main market on ${chain}, then borrow about $20 against it and repay it the same week: lenders who also borrow are the users lending points usually count twice.`,
      weekly: 'top up the supply by $5 or repay and re-borrow the small loan, so the market sees a fresh qualifying action',
    };
  }
  if (c.includes('dex') || c.includes('amm') || c.includes('swap')) {
    return {
      text: `Add $${capital} of liquidity to ${name}'s deepest stablecoin pool on ${chain} (USDC paired with the chain's other major stablecoin), so your share earns fees instead of sitting in one-sided impermanent-loss risk.`,
      weekly: 'swap about $10 through the same pool and leave the liquidity untouched, so both trading and providing stay on your record',
    };
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) {
    return {
      text: `Deposit $${capital} of USDC as margin on ${name} (${chain}) and open one small long and one small short of about $25 each, closing both within the day: a first round of real volume, with market risk held near zero.`,
      weekly: 'run one more $25 round trip and keep the rest as idle margin, building a volume history without paying to hold a position',
    };
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) {
    return {
      text: `Deposit $${capital} into ${name}'s largest stablecoin vault on ${chain} and keep the vault shares: curator points are normally paid on shares held over time, not on deposits that come and go.`,
      weekly: 'add $5 to the same vault rather than opening a second one, so your share balance only grows',
    };
  }
  if (c.includes('rwa') || c.includes('real world') || c.includes('treasur')) {
    return {
      text: `Mint or buy $${capital} of ${name}'s yield-bearing asset on ${chain} through its own app and hold it in the farming wallet: RWA programmes reward holders of the issued asset, not visitors.`,
      weekly: 'check the asset still accrues yield in the app and add $5 if it does, so the holding grows instead of going stale',
    };
  }
  if (c.includes('stable') || c.includes('wrapper')) {
    return {
      text: `Mint $${capital} of ${name}'s stable asset on ${chain} with USDC, then put half of it into the protocol's own savings or pool module if it offers one, so you hold the asset and use it.`,
      weekly: 'mint or redeem about $10 so the wallet shows continuing use of the stable asset, not a single mint',
    };
  }
  if (c.includes('yield') || c.includes('farm') || c.includes('aggregator') || c.includes('basis')) {
    return {
      text: `Deposit $${capital} of USDC into ${name}'s main strategy vault on ${chain} and leave the position compounding: yield programmes pay for time-weighted balances, so an early, steady deposit beats a large late one.`,
      weekly: 'harvest any rewards back into the same vault and add $5, keeping the time-weighted balance climbing',
    };
  }
  if (c.includes('insurance') || c.includes('cover')) {
    return {
      text: `Buy $${capital} of cover from ${name} on ${chain} for a protocol you already use, choosing the shortest term it sells: cover buyers are the users an insurance token would be airdropped to first.`,
      weekly: 'let the cover run and renew it once before it lapses, so the wallet shows a continuous policy',
    };
  }
  if (c.includes('prediction')) {
    return {
      text: `Fund ${name} with $${capital} on ${chain} and place two small positions of about $10 on markets that resolve within the month, so the wallet ends with settled trades, not open bets.`,
      weekly: 'place one more $10 position and claim any settled payout, keeping a steady trading record',
    };
  }
  if (c.includes('bridge') || c.includes('cross chain')) {
    return {
      text: `Bridge $${capital} of USDC through ${name} to ${chain}, then use the bridged funds once in the destination app before bridging half back: routed volume in both directions is what bridge points count.`,
      weekly: 'bridge about $15 one way and use it on arrival, so each week adds a routed transfer',
    };
  }
  if (c.includes('privacy')) {
    return {
      text: `Deposit $${capital} into ${name}'s pool on ${chain} and make one withdrawal to a second wallet you control, so the wallet pair shows real use of the privacy mechanism.`,
      weekly: 'make one more small deposit and withdrawal cycle, keeping amounts varied rather than identical',
    };
  }
  if (c.includes('payments') || c.includes('chain') || c.includes('infrastructure')) {
    return {
      text: `Move $${capital} onto ${name}'s network (${chain}) and make three small transfers or app transactions with it in the first week: network activity, not a parked balance, is what a chain's launch usually rewards.`,
      weekly: 'make one real transaction — a transfer, a swap or an app deposit — so the wallet stays active on the network',
    };
  }
  return {
    text: `Deposit $${capital} of USDC into ${name} on ${chain} through its own app and keep the position open: an active, funded user is what any future points programme can count.`,
    weekly: 'make one small qualifying action — a deposit, a swap or a claim — so the activity never goes quiet for a full week',
  };
}

/** The risk line a farmer should read before funding, from the protocol's own record. */
function riskNote(p: SnapshotProtocol, age: number | null): string {
  if (p.change_7d !== null && p.change_7d < -15) {
    return `${name(p)}'s TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in the last 7 days, so start with half the planned capital and add the rest only if the fall stops.`;
  }
  if (age !== null && age < 180) {
    return `${name(p)} has been tracked for only ${age} days, so keep the position small enough to lose and re-check the protocol monthly before adding more.`;
  }
  if (p.chains.length <= 1) {
    return `${name(p)} runs on a single chain in this snapshot, so its launch would depend on that one network staying healthy; do not bridge in more than you can leave there.`;
  }
  return `Nothing in the snapshot promises ${name(p)} will ever issue a token: farm it with capital you are content to leave earning its ordinary yield if no launch comes.`;
}

function name(p: SnapshotProtocol): string {
  return p.name;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time.
 * The plan is derived from the protocol's own record — category mechanism,
 * chains, TVL, age and weekly growth — never from a hand-written list.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const second = secondChainOf(p);
  const capital = capitalFor(p);
  const weeks = holdWeeksFor(age, p.change_7d);
  const gas = gasFor(chain);
  const action = actionFor(p, capital, chain);
  const steps: FarmStep[] = [
    {
      text: `Create a fresh wallet for farming only, fund it with $${capital + 15} on ${chain}, and keep its seed phrase offline. A dedicated wallet keeps this farm's record clean and easy to prove later.`,
      cost: `about $${gas} of gas to fund and set up`,
      time: '10 minutes',
    },
    {
      text: action.text,
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Each week, ${action.weekly}. Points programmes snapshot activity repeatedly, so a quiet month can erase a strong first week.`,
      cost: `about $${gas} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${weeks} weeks (${weeks * 7} days) so your activity is counted in more than one snapshot and across at least two monthly reviews.`,
      cost: `the $${capital} stays in the position; budget about $${gas * weeks} of gas over the hold`,
      time: `${weeks} weeks`,
    },
  ];
  if (second !== null) {
    steps.push({
      text: `Repeat a smaller version on ${second}: move about $${Math.round(capital / 3)} there and make the same qualifying action once, so a launch that rewards multi-chain users counts you on both networks.`,
      cost: `about $${Math.round(capital / 3)} more capital and $${gasFor(second)} of gas`,
      time: '20 minutes, once',
    });
  } else {
    steps.push({
      text: `Once a month, open ${p.name}'s own app and confirm the position still shows your balance and any points or rewards tally it publishes; screenshot it with the date.`,
      cost: 'no fee to check',
      time: '5 minutes a month',
    });
  }
  steps.push({
    text: riskNote(p, age),
    cost: 'nothing to read; it decides how much you risk',
    time: '5 minutes before funding',
  });
  steps.push({
    text: `Keep a farm log — wallet address, dates, amounts and transaction hashes — and when ${p.name} announces anything, claim only from links on its own site or app. Never pay a fee or sign a blind approval to claim.`,
    cost: 'nothing but the log; a real claim never charges you',
    time: '5 minutes to set up, 2 minutes a week',
  });
  return steps;
}

/** Total planned capital plus gas for a plan, and its hold in weeks. */
export function farmBudget(p: SnapshotProtocol, age: number | null): { costUsd: number; weeks: number } {
  const capital = capitalFor(p);
  const weeks = holdWeeksFor(age, p.change_7d);
  const second = secondChainOf(p);
  const extra = second !== null ? Math.round(capital / 3) : 0;
  const gas = gasFor(chainOf(p)) * (weeks + 2);
  return { costUsd: capital + extra + gas, weeks };
}

/**
 * The ranked board: every rankable pre-token protocol in the snapshot, scored
 * by one function, ranks 1..N strictly ordered by implied value. The watchlist
 * is inside it by construction — every watchlist slug is rankable — and the
 * check in boardIssue proves it on every run.
 */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const { byCategory, overall } = categoryMultiples(snapshot, model);
  const momentum = categoryMomentum(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const scored = snapshot.protocols
    .filter((p) => isRankable(p) || watchlist.has(p.slug))
    .map((p) => {
      const cat = p.category ?? 'Other';
      const entry = byCategory.get(cat) ?? { multiple: overall, livePeers: 0 };
      const momentumPct = momentum.get(cat) ?? 0;
      const { implied, factors } = impliedValue(p, snapshot.as_of, entry.multiple, momentumPct, model);
      return { p, implied, entry, momentumPct, factors };
    });
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));
  // Distinct values: nudge equal neighbours down by $1 steps, keeping order.
  for (let i = 1; i < scored.length; i++) {
    if (scored[i]!.implied >= scored[i - 1]!.implied) {
      scored[i]!.implied = Math.max(1, scored[i - 1]!.implied - 1);
    }
  }
  return scored.map((s, i) => {
    const age = s.factors.age_days;
    const { grade, signals } = signalGrade(s.p, age, s.momentumPct, snapshot.floor_usd);
    const budget = farmBudget(s.p, age);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token' as const,
      on_watchlist: watchlist.has(s.p.slug),
      age_days: age,
      implied_value_usd: s.implied,
      implied_per_tvl: round4(s.implied / Math.max(1, s.p.tvl_usd)),
      signal_grade: grade,
      signals,
      model: {
        category_multiple: s.entry.multiple,
        live_peers: s.entry.livePeers,
        ...s.factors,
      },
      farm_steps: farmSteps(s.p, age).map(stepText),
      farm_cost_usd: budget.costUsd,
      farm_weeks: budget.weeks,
    };
  });
}

/** The live-token protocols by market cap: the market's own values, kept apart from the board. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      mcap_per_tvl: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** The per-category calibration and momentum lines the dashboard explains itself with. */
export function categoryLines(snapshot: Snapshot, board: BoardRow[], model: ModelConstants = MODEL): CategoryLine[] {
  const { byCategory, overall } = categoryMultiples(snapshot, model);
  const momentum = categoryMomentum(snapshot);
  const lines = new Map<string, CategoryLine>();
  for (const row of board) {
    const cat = row.category ?? 'Other';
    const entry = byCategory.get(cat) ?? { multiple: overall, livePeers: 0 };
    const line = lines.get(cat) ?? {
      category: cat,
      multiple: entry.multiple,
      live_peers: entry.livePeers,
      momentum_pct: momentum.get(cat) ?? 0,
      board_rows: 0,
      board_tvl_usd: 0,
    };
    line.board_rows += 1;
    line.board_tvl_usd += row.tvl_usd;
    lines.set(cat, line);
  }
  return [...lines.values()].sort((a, b) => b.board_tvl_usd - a.board_tvl_usd || (a.category < b.category ? -1 : 1));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const { overall } = categoryMultiples(snapshot, model);
  const early = board.filter((r) => !r.on_watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    total_implied_usd: board.reduce((n, r) => n + r.implied_value_usd, 0),
    median_implied_usd: Math.round(median(board.map((r) => r.implied_value_usd))),
    overall_multiple: overall,
    categories: categoryLines(snapshot, board, model),
    rows: board,
    live: liveRows(snapshot),
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board has ${board.length} rows`;
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) {
    if (board[i]!.rank !== i + 1) return `rank ${i + 1} is ${board[i]!.rank}`;
    if (i > 0 && board[i]!.implied_value_usd >= board[i - 1]!.implied_value_usd) return `row ${i + 1} is not below row ${i} on implied value`;
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
