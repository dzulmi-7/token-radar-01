// Token radar model. One sealed snapshot in, one ranked board out.
//
// Every number here comes from the snapshot itself. No protocol name is special-cased.
//
// Implied value for a protocol that records no token:
//
//   fdv_multiple  = category multiple (median market-cap / TVL of the snapshot's LIVE tokens
//                   in the same category, shrunk toward the all-live median when the category
//                   holds few live tokens)
//   base          = tvl_usd x fdv_multiple
//   growth        = 1 + clamp(change_7d, -60, 120) / 100 x GROWTH_WEIGHT
//   maturity      = 0.6 + 0.4 x min(age_days, 1095) / 1095   (age unknown: 365 days)
//   implied_usd   = max(1, round(base x growth x maturity))
//
// The multiple is a claim about what a token would be worth relative to the protocol's
// TVL, borrowed from protocols in the same snapshot that already trade. It is the entry's
// assumption, not make.fun's, and the dashboard shows every term.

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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL = {
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  shrink_k: 5,
  multiple_min: 0.02,
  multiple_max: 1.5,
} as const;

export const MODEL_VERSION = 'fdv-comps-1';

/** Farm plan length: rows carry between these many steps. */
const PLAN_STEPS = 6;

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

export function isLive(p: SnapshotProtocol): boolean {
  return !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
}

/** Pre-token protocols the board ranks: the watchlist's own exclusions, applied to every row.
 *  A wrapped, staked, bridged or exchange product of a token that already trades is not a
 *  token still to come, so it never takes a place on the board. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIX = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)(-|$)/i;
const PRODUCT_WORD = /\b(wrapped|staked|staking|bridge|bridged)\b/i;

export function exclusionReason(p: SnapshotProtocol): string | null {
  if (!isPreToken(p)) return 'token trades';
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return `category ${p.category}`;
  if (isVersioned(p)) return 'versioned name';
  if (PRODUCT_WORD.test(p.name)) return 'wrapped, staked or bridged name';
  if (EXCHANGE_PREFIX.test(p.slug) || EXCHANGE_PREFIX.test(p.name)) return 'exchange product';
  return null;
}

export function isRankable(p: SnapshotProtocol): boolean {
  return exclusionReason(p) === null;
}

export function isVersioned(p: SnapshotProtocol): boolean {
  return VERSIONED.test(p.name);
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export interface CategoryMultiple {
  category: string;
  live_n: number;
  raw_median: number | null;
  multiple: number;
  low: number;
  high: number;
}

/** Quartile by linear interpolation; xs must be non-empty. */
function quantile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

/** Multiple per category, from the snapshot's own live tokens. */
export function categoryMultiples(snapshot: Snapshot): { global: number; byCategory: Map<string, CategoryMultiple> } {
  const live = snapshot.protocols.filter(isLive);
  const ratios = live.map((p) => p.mcap_usd! / p.tvl_usd);
  const clamp = (x: number) => Math.min(MODEL.multiple_max, Math.max(MODEL.multiple_min, x));
  const global = clamp(median(ratios));
  const groups = new Map<string, number[]>();
  for (const p of live) {
    const key = p.category ?? 'Uncategorised';
    groups.set(key, [...(groups.get(key) ?? []), p.mcap_usd! / p.tvl_usd]);
  }
  const byCategory = new Map<string, CategoryMultiple>();
  for (const [category, xs] of groups) {
    const n = xs.length;
    const raw = median(xs);
    const shrunk = (n * raw + MODEL.shrink_k * global) / (n + MODEL.shrink_k);
    const low = clamp(quantile(xs, 0.25));
    const high = clamp(quantile(xs, 0.75));
    byCategory.set(category, { category, live_n: n, raw_median: raw, multiple: clamp(shrunk), low: Math.min(low, high), high: Math.max(low, high) });
  }
  return { global, byCategory };
}

export interface Valuation {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  versioned: boolean;
  fdv_multiple: number;
  multiple_source: 'category' | 'global';
  category_live_n: number;
  growth_pct: number;
  growth_mult: number;
  maturity_mult: number;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
}

export function valuate(p: SnapshotProtocol, snapshot: Snapshot, mult: ReturnType<typeof categoryMultiples>): Valuation {
  const category = p.category ?? 'Uncategorised';
  const cm = mult.byCategory.get(category);
  const fdv_multiple = cm ? cm.multiple : mult.global;
  const age = ageDays(snapshot.as_of, p.listed_at);
  const rawGrowth = p.change_7d ?? 0;
  const growth_pct = Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, rawGrowth));
  const growth_mult = 1 + (growth_pct / 100) * MODEL.growth_weight;
  const ageForModel = age ?? MODEL.unknown_age_days;
  const maturity_mult = MODEL.maturity_floor + (Math.min(ageForModel, MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
  const implied = Math.max(1, Math.round(p.tvl_usd * fdv_multiple * growth_mult * maturity_mult));
  // Range: the category's own quartiles in place of the shrunk multiple. Global fallback has no quartiles, so the range is the mid value both ways.
  // The mid multiple is shrunk toward the global one and can sit outside the quartiles, so the range always contains it.
  const lowM = Math.min(fdv_multiple, cm ? cm.low : fdv_multiple);
  const highM = Math.max(fdv_multiple, cm ? cm.high : fdv_multiple);
  const implied_low_usd = Math.max(1, Math.round(p.tvl_usd * lowM * growth_mult * maturity_mult));
  const implied_high_usd = Math.max(implied, Math.round(p.tvl_usd * highM * growth_mult * maturity_mult));
  return {
    slug: p.slug,
    name: p.name,
    category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    age_days: age,
    watchlist: snapshot.watchlist.includes(p.slug),
    versioned: isVersioned(p),
    fdv_multiple,
    multiple_source: cm ? 'category' : 'global',
    category_live_n: cm ? cm.live_n : 0,
    growth_pct,
    growth_mult,
    maturity_mult,
    implied_value_usd: implied,
    implied_low_usd,
    implied_high_usd,
  };
}

const money = (n: number) => {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n)}`;
};

/** Six concrete farm steps, each with what it costs and how long it takes. */
export function farmSteps(v: Valuation): string[] {
  const chains = v.chains.length ? v.chains.slice(0, 3).join(', ') : 'its main chain';
  const cat = v.category.toLowerCase();
  const size = v.tvl_usd >= 1e9 ? '$250 to $1,000' : v.tvl_usd >= 1e8 ? '$100 to $500' : '$50 to $250';
  const steps = [
    `Confirm the record: open ${v.name}'s own site and its DefiLlama page, and look for any token, points programme or waitlist (cost: free; time: about 30 minutes).`,
    `Open a wallet for ${chains} and fund it with ${size} plus about $20 of the native gas token (cost: ${size} of your capital, kept in the wallet until used; time: one afternoon).`,
    `Make your first real ${cat} action on ${v.name}, such as a deposit, swap or position, and save each transaction hash in a sheet (cost: ${size} plus gas, usually under $5 an action; time: 1 to 2 weeks of weekly use).`,
    `Repeat that action weekly at the same size, so the history shows steady use rather than one large burst (cost: the same ${size} plus gas; time: 8 to 12 weeks).`,
    `Join ${v.name}'s community channels and any testnet, campaign or waitlist it runs, and log each task with its date and proof (cost: free; time: about 2 hours a month).`,
    `Review every 30 days: if TVL falls more than 30% or the team goes quiet, stop adding capital and withdraw; if a token is announced, check its listing terms before any claim (cost: about 15 minutes a review).`,
  ];
  return steps.slice(0, PLAN_STEPS);
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  token_status: 'pre-token';
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  watchlist: boolean;
  versioned: boolean;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  model: {
    fdv_multiple: number;
    multiple_source: 'category' | 'global';
    category_live_n: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
  };
  farm_steps: string[];
}

export interface RadarData {
  as_of: string;
  source: string;
  model_version: string;
  model: typeof MODEL;
  global_multiple: number;
  categories: { category: string; live_n: number; raw_median: number | null; multiple: number }[];
  watchlist_size: number;
  excluded: { reason: string; count: number }[];
  rows: BoardRow[];
  live: { slug: string; name: string; category: string; mcap_usd: number; tvl_usd: number; mcap_to_tvl: number; change_7d: number | null }[];
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const mult = categoryMultiples(snapshot);
  const excludedCount = new Map<string, number>();
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    const reason = exclusionReason(p);
    if (reason !== null) excludedCount.set(reason, (excludedCount.get(reason) ?? 0) + 1);
  }
  const valued = snapshot.protocols.filter(isRankable).map((p) => valuate(p, snapshot, mult));
  valued.sort((a, b) => b.implied_value_usd - a.implied_value_usd || a.slug.localeCompare(b.slug));
  const board: BoardRow[] = valued.map((v, i) => ({
    rank: i + 1,
    slug: v.slug,
    name: v.name,
    token_status: 'pre-token',
    category: v.category,
    chains: v.chains,
    tvl_usd: v.tvl_usd,
    change_7d: v.change_7d,
    age_days: v.age_days,
    watchlist: v.watchlist,
    versioned: v.versioned,
    implied_value_usd: v.implied_value_usd,
    implied_low_usd: v.implied_low_usd,
    implied_high_usd: v.implied_high_usd,
    model: {
      fdv_multiple: round4(v.fdv_multiple),
      multiple_source: v.multiple_source,
      category_live_n: v.category_live_n,
      growth_pct: round4(v.growth_pct),
      growth_multiplier: round4(v.growth_mult),
      maturity_multiplier: round4(v.maturity_mult),
    },
    farm_steps: farmSteps(v),
  }));
  const live = snapshot.protocols
    .filter(isLive)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd!)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category ?? 'Uncategorised', mcap_usd: p.mcap_usd!, tvl_usd: p.tvl_usd, mcap_to_tvl: round4(p.mcap_usd! / p.tvl_usd), change_7d: p.change_7d }));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    model_version: MODEL_VERSION,
    model: MODEL,
    global_multiple: round4(mult.global),
    categories: [...mult.byCategory.values()].map((c) => ({ category: c.category, live_n: c.live_n, raw_median: c.raw_median === null ? null : round4(c.raw_median), multiple: round4(c.multiple) })),
    watchlist_size: snapshot.watchlist.length,
    excluded: [...excludedCount].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    rows: board,
    live,
  };
  return { board, radar };
}

export function round4(x: number): number {
  return Math.round(x * 10000) / 10000;
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new SnapshotError(`snapshot is not JSON: ${(e as Error).message}`);
  }
  const s = raw as Snapshot;
  if (!s || typeof s !== 'object' || !Array.isArray(s.protocols) || !Array.isArray(s.watchlist)) throw new SnapshotError('snapshot lacks protocols or watchlist');
  if (typeof s.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s.as_of)) throw new SnapshotError('snapshot as_of is not YYYY-MM-DD');
  for (const p of s.protocols) {
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number') throw new SnapshotError(`bad protocol row: ${JSON.stringify(p).slice(0, 120)}`);
  }
  return s;
}

/** Same checks the scorer's board_file, sorted_by_value and coverage rows make. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows, need 100 to 4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const r of board) {
    if (!slugs.has(r.slug)) return `invented slug ${r.slug}`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug}: farm_steps count`;
    for (const step of r.farm_steps) {
      const n = step.trim().length;
      if (n < 20 || n > 600) return `${r.slug}: farm step length ${n}`;
    }
  }
  for (const w of snapshot.watchlist) if (!seen.has(w)) return `watchlist slug missing: ${w}`;
  for (let i = 0; i < board.length; i++) {
    if (board[i]!.rank !== i + 1) return `rank ${board[i]!.rank} at position ${i + 1}`;
    if (i > 0 && board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `values rise at rank ${i + 1}`;
    const r = board[i]!;
    if (!(r.implied_low_usd <= r.implied_value_usd && r.implied_value_usd <= r.implied_high_usd)) return `${r.slug}: range does not bracket the mid value`;
  }
  if (new Set(board.map((r) => r.implied_value_usd)).size < 2) return 'all implied values equal';
  return null;
}

export { money };
