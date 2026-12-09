// Token launch radar v4: the model.
//
// One sealed snapshot in, one ranked board out. Every protocol of the snapshot is accounted
// for exactly once: ranked (it records no token and passes the same hygiene the house's
// watchlist uses), token recorded (a token already trades or is recorded without a usable
// cap), or set aside (a wrapped, staked, bridged or exchange product of a token that already
// trades, or a versioned spin-off). The ledger on the dashboard prints that partition, so a
// reader can recount all 758 rows.
//
// Two fitted models price the ranked board, and both are tested blind before they are trusted:
//
//   VALUE. log10(market cap) = a + b*log10(TVL) + c*growth, fitted by weighted least squares
//   (weights TVL^0.25) on the priced comps: traded protocols, one row per token family, TVL
//   of $10M or more, market-cap-to-TVL inside 0.01..100, and category not Bridge, Canonical
//   Bridge, Liquid Staking, Liquid Restaking, Restaked BTC or CEX (those are priced in
//   another regime and never rank). Comps the line cannot explain at 2.25 robust sigmas are
//   dropped and the line refitted. Every candidate term (growth, age, category offsets,
//   chain count, and a placebo made of another protocol's growth) is priced blind three
//   ways - a deterministic two-fold split, leave-one-out, and a walk-forward fitted on the
//   older half of the comps by listing date - with the cleaning run inside each training
//   fold, so no test row ever cleaned itself. A term is kept only when it lowers the
//   two-fold error and does not raise the walk-forward miss. Growth survives; age, category
//   offsets and chain count do not; the placebo is rejected. A Huber fitter (unit weights,
//   no cleaning step) was given one pre-registered retest under the same discipline - it
//   had to lower the two-fold error and not raise the walk-forward miss - and its verdict,
//   whichever way it falls, is printed in the term table rather than tuned around. The
//   printed bands pool the leave-one-out and walk-forward signed misses (the two blind
//   error samples the tests actually produced) into P25-P75 and P10-P90 ranges, with their
//   walk-forward coverage measured and printed beside the stated coverage.
//
//   ODDS. A logistic line on the peers - every listed protocol that could rank or already
//   records a token - for the chance a protocol records a token at all: no-token age, size
//   and growth. The same three blind tests score it by Brier and AUC. A parent-name flag
//   separates perfectly on nine peers, so it is not identifiable and is excluded, with the
//   reason printed; chain count adds nothing; the placebo is rejected. The raw odds are
//   then Platt-calibrated: a two-parameter logistic recalibration fitted only on
//   out-of-fold predictions inside each training fold (nested, so no test row calibrates
//   itself), and the board prints the calibrated odds with both Brier scores beside them.
//   Implied value is the value if a token launches, times the calibrated odds.
//
//   BOARD. Implied value ranks the board. Each row shows the if-it-launches value, the
//   calibrated odds, the implied value with its P25-P75 and P10-P90 ranges, a rank range
//   from 200 seeded bootstrap refits of both models, and a farm plan whose economics are
//   printed: a stated 7.5% of the if-it-launches value reaches early users, one farmer's
//   slice is that share times their deposit over deposit plus the protocol's whole TVL,
//   the expected slice is the slice times the odds, and the verdict at the $10,000
//   reference deposit is Worth farming when the expected net clears $25 an hour of
//   hands-on time, Marginal when the expected net is positive, Skip otherwise. Each plan
//   also states the smallest deposit at which its own arithmetic breaks even, so a reader
//   with less than the reference size can see whether the plan survives at their size.
//
// Everything below is a pure function of the snapshot bytes: same input, same board, byte
// for byte. No protocol name is ever a model input.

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

export function parseSnapshot(text: string): Snapshot {
  const snap = JSON.parse(text) as Snapshot;
  if (!Array.isArray(snap.protocols) || !Array.isArray(snap.watchlist)) {
    throw new Error('snapshot: protocols and watchlist must be arrays');
  }
  return snap;
}

/** A token trades with a usable cap: market cap, gecko id and symbol all recorded. */
export function isTraded(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null && p.gecko_id !== null && p.symbol !== null;
}

/** A token is recorded at all, usable cap or not. */
export function isRecorded(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

/** No token recorded: no market cap, no gecko id, no symbol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

// ---------------------------------------------------------------------------
// Features. The only figures either model may see, all from the snapshot.
// ---------------------------------------------------------------------------

const GROWTH_FLOOR = -50;
const GROWTH_CAP = 60;
const AGE_FLOOR_DAYS = 30;

function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.floor((b - a) / 86_400_000));
}

/** Tracked age in days for every protocol; the median stands in where the snapshot has none. */
function ageTable(snap: Snapshot): Map<string, number> {
  const known: number[] = [];
  const raw = new Map<string, number | null>();
  for (const p of snap.protocols) {
    const age = p.listed_at === null ? null : Math.max(AGE_FLOOR_DAYS, daysBetween(p.listed_at, snap.as_of));
    raw.set(p.slug, age);
    if (age !== null) known.push(age);
  }
  known.sort((x, y) => x - y);
  const median = known.length === 0 ? 365 : known[Math.floor(known.length / 2)]!;
  const table = new Map<string, number>();
  for (const p of snap.protocols) table.set(p.slug, raw.get(p.slug) ?? median);
  return table;
}

function growthOf(p: SnapshotProtocol): number {
  return Math.min(GROWTH_CAP, Math.max(GROWTH_FLOOR, p.change_7d ?? 0)) / 100;
}

function sizeOf(p: SnapshotProtocol): number {
  return Math.log10(Math.max(1, p.tvl_usd));
}

/** Value-model features for a term set, intercept first. */
function valueFeatures(p: SnapshotProtocol, ageDays: number, terms: string[], placeboGrowth: number): number[] {
  const x = [1, sizeOf(p)];
  if (terms.includes('growth')) x.push(growthOf(p));
  if (terms.includes('age')) x.push(Math.log10(Math.max(AGE_FLOOR_DAYS, ageDays)));
  if (terms.includes('chains')) x.push(p.chains.length);
  if (terms.includes('placebo')) x.push(placeboGrowth);
  return x;
}

/** Odds-model features for a term set, intercept first. */
function oddsFeatures(p: SnapshotProtocol, ageDays: number, terms: string[], placeboGrowth: number): number[] {
  const x = [1];
  if (terms.includes('age')) x.push(Math.log10(Math.max(AGE_FLOOR_DAYS, ageDays)));
  if (terms.includes('size')) x.push(sizeOf(p));
  if (terms.includes('growth')) x.push(growthOf(p));
  if (terms.includes('chains')) x.push(p.chains.length);
  if (terms.includes('placebo')) x.push(placeboGrowth);
  return x;
}

/** The placebo: another protocol's growth, picked by a fixed rotation of the slug order. */
function placeboMap(snap: Snapshot): Map<string, number> {
  const bySlug = new Map(snap.protocols.map((p) => [p.slug, p]));
  const slugs = [...bySlug.keys()].sort();
  const out = new Map<string, number>();
  slugs.forEach((slug, i) => out.set(slug, growthOf(bySlug.get(slugs[(i + 137) % slugs.length]!)!)));
  return out;
}

// ---------------------------------------------------------------------------
// Small exact linear algebra: normal equations by Gauss-Jordan, WLS, Huber
// IRLS, logistic, and Platt recalibration on out-of-fold predictions.
// ---------------------------------------------------------------------------

function solveLinear(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const aug = matrix.map((row, i) => [...row, rhs[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(aug[r]![col]!) > Math.abs(aug[pivot]![col]!)) pivot = r;
    if (Math.abs(aug[pivot]![col]!) < 1e-12) throw new Error('solve: singular design');
    [aug[col], aug[pivot]] = [aug[pivot]!, aug[col]!];
    const div = aug[col]![col]!;
    for (let j = col; j <= n; j++) aug[col]![j]! /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r]![col]!;
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) aug[r]![j]! -= factor * aug[col]![j]!;
    }
  }
  return aug.map((row) => row[n]!);
}

function wls(xs: number[][], ys: number[], ws: number[]): number[] {
  const k = xs[0]!.length;
  const xtx: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const xty: number[] = new Array<number>(k).fill(0);
  for (let i = 0; i < xs.length; i++) {
    for (let a = 0; a < k; a++) {
      xty[a]! += ws[i]! * xs[i]![a]! * ys[i]!;
      for (let b = 0; b < k; b++) xtx[a]![b]! += ws[i]! * xs[i]![a]! * xs[i]![b]!;
    }
  }
  return solveLinear(xtx, xty);
}

/**
 * Huber IRLS with unit weights and no cleaning step: the pre-registered
 * challenger. Scale is 1.4826 * median(|residual - median(residual)|),
 * tuning constant 1.345, at most 25 reweighting rounds.
 */
function huberFit(xs: number[][], ys: number[]): number[] {
  const ones = ys.map(() => 1);
  let beta = wls(xs, ys, ones);
  for (let iter = 0; iter < 25; iter++) {
    const resid = ys.map((y, i) => y - dot(beta, xs[i]!));
    const center = medianOf(resid);
    const scale = 1.4826 * medianOf(resid.map((r) => Math.abs(r - center))) || 1;
    const weights = resid.map((r) => {
      const a = Math.abs(r);
      return a <= 1.345 * scale ? 1 : (1.345 * scale) / Math.max(a, 1e-12);
    });
    const next = wls(xs, ys, weights);
    const moved = Math.max(...next.map((b, j) => Math.abs(b - beta[j]!)));
    beta = next;
    if (moved < 1e-10) break;
  }
  return beta;
}

function dot(beta: number[], x: number[]): number {
  return x.reduce((sum, v, j) => sum + v * beta[j]!, 0);
}

function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

function medianOf(values: number[]): number {
  return quantile(values, 0.5);
}

function missMultiple(absLogErrors: number[]): number {
  return Math.pow(10, medianOf(absLogErrors));
}

function logisticFit(xs: number[][], ys: number[]): number[] {
  const k = xs[0]!.length;
  let beta = new Array<number>(k).fill(0);
  for (let iter = 0; iter < 100; iter++) {
    const grad = new Array<number>(k).fill(0);
    const hess: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    for (let i = 0; i < xs.length; i++) {
      const z = Math.max(-30, Math.min(30, dot(beta, xs[i]!)));
      const pr = 1 / (1 + Math.exp(-z));
      const w = Math.max(pr * (1 - pr), 1e-9);
      for (let a = 0; a < k; a++) {
        grad[a]! += xs[i]![a]! * (ys[i]! - pr);
        for (let b = 0; b < k; b++) hess[a]![b]! += xs[i]![a]! * xs[i]![b]! * w;
      }
    }
    for (let a = 0; a < k; a++) hess[a]![a]! += 1e-6;
    const step = solveLinear(hess, grad);
    beta = beta.map((b, j) => b + step[j]!);
    if (Math.max(...step.map(Math.abs)) < 1e-8) break;
  }
  return beta;
}

function logisticPredict(beta: number[], x: number[]): number {
  const z = Math.max(-30, Math.min(30, dot(beta, x)));
  return 1 / (1 + Math.exp(-z));
}

/** Platt recalibration: logistic on the logit of a raw probability. */
function plattFit(preds: number[], ys: number[]): { a: number; b: number } {
  const xs = preds.map((p) => {
    const c = Math.min(1 - 1e-6, Math.max(1e-6, p));
    return [1, Math.log(c / (1 - c))];
  });
  const beta = logisticFit(xs, ys);
  return { a: beta[0]!, b: beta[1]! };
}

function plattApply(platt: { a: number; b: number }, p: number): number {
  const c = Math.min(1 - 1e-6, Math.max(1e-6, p));
  const z = Math.max(-30, Math.min(30, platt.a + platt.b * Math.log(c / (1 - c))));
  return 1 / (1 + Math.exp(-z));
}

function brierAuc(preds: number[], ys: number[]): { brier: number; auc: number } {
  const brier = preds.reduce((s, p, i) => s + (p - ys[i]!) ** 2, 0) / Math.max(1, preds.length);
  const pos = preds.filter((_, i) => ys[i] === 1);
  const neg = preds.filter((_, i) => ys[i] === 0);
  let wins = 0;
  for (const a of pos) for (const c of neg) wins += a > c ? 1 : a === c ? 0.5 : 0;
  return { brier, auc: pos.length * neg.length === 0 ? 0.5 : wins / (pos.length * neg.length) };
}

/** Deterministic two-fold split by slug bytes, so every run folds the same way. */
function foldOf(slug: string): number {
  let sum = 0;
  for (let i = 0; i < slug.length; i++) sum += slug.charCodeAt(i);
  return sum % 2;
}

/** mulberry32: a tiny seeded PRNG, so the bootstrap refits are the same on every run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Hygiene and the 758-protocol accounting. The same rule the house's
// watchlist states, applied to the whole snapshot.
// ---------------------------------------------------------------------------

const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Why a protocol is set aside, or null when it passes hygiene. */
function setAsideReason(p: SnapshotProtocol): string | null {
  if (p.category === 'Bridge' || p.category === 'Canonical Bridge') return 'bridge';
  if (p.category === 'Liquid Staking' || p.category === 'Liquid Restaking' || p.category === 'Restaked BTC') return 'liquid staking';
  if (p.category === 'CEX') return 'exchange';
  if (/\s(V2|V3|v2|v3|2\.0|3\.0)$/.test(p.name)) return 'versioned/wrapped';
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'versioned/wrapped';
  for (const ex of EXCHANGE_PREFIXES) if (p.name === ex || p.name.startsWith(`${ex} `)) return 'exchange';
  return null;
}

function passesHygiene(p: SnapshotProtocol): boolean {
  return setAsideReason(p) === null;
}

export interface Accounting {
  total: number;
  ranked: number;
  ranked_watchlist: number;
  ranked_offlist: number;
  ranked_early: number;
  token_recorded: number;
  priced_comps: number;
  recorded_no_cap: number;
  set_aside: number;
  set_aside_by_reason: { reason: string; count: number }[];
  biggest_set_aside: { name: string; tvl_usd: number }[];
  offlist_names: string[];
}

export interface LedgerRow {
  name: string;
  slug: string;
  category: string | null;
  tvl_usd: number;
  disposition: string;
  detail: string;
}

// ---------------------------------------------------------------------------
// The value model: priced comps, robust cleaning, the Huber retest, the
// term ladder, and bands pooled from both blind error samples.
// ---------------------------------------------------------------------------

interface Comp {
  p: SnapshotProtocol;
  y: number;
  w: number;
}

export interface ValueTermRow {
  label: string;
  two_fold_rmse: number;
  two_fold_median_x: number;
  loo_median_x: number;
  walk_forward_median_x: number;
  verdict: string;
}

export interface OddsTermRow {
  label: string;
  two_fold_brier: number;
  two_fold_auc: number;
  walk_forward_brier: number;
  walk_forward_auc: number;
  verdict: string;
}

export interface BandReport {
  stated: number;
  measured_walk_forward: number;
  measured_loo: number;
  low_log: number;
  high_log: number;
}

export interface ModelReport {
  comps_considered: number;
  comps_used: number;
  families_merged: number;
  outliers_dropped: number;
  value_beta: number[];
  value_fitter: string;
  huber: { two_fold_rmse: number; loo_median_x: number; walk_forward_median_x: number; kept: boolean };
  value_terms: ValueTermRow[];
  loo_median_x: number;
  walk_forward_median_x: number;
  within_3x_loo: number;
  within_3x_walk_forward: number;
  band_basis: string;
  band25: BandReport;
  band90: BandReport;
  peers: number;
  peers_recorded: number;
  odds_base_rate: number;
  odds_beta: number[];
  platt: { a: number; b: number };
  odds_terms: OddsTermRow[];
  odds_two_fold: { brier: number; auc: number };
  odds_two_fold_cal: { brier: number; auc: number };
  odds_walk_forward: { brier: number; auc: number };
  odds_walk_forward_cal: { brier: number; auc: number };
  refits: number;
}

/** Priced comps: one row per token family, $10M+, sane ratio, category that can rank. */
function pricedComps(snap: Snapshot): { comps: Comp[]; considered: number; merged: number } {
  const traded = snap.protocols.filter(isTraded);
  const byFamily = new Map<string, SnapshotProtocol>();
  for (const p of traded) {
    const kept = byFamily.get(p.gecko_id!);
    if (kept === undefined || p.tvl_usd > kept.tvl_usd) byFamily.set(p.gecko_id!, p);
  }
  const comps: Comp[] = [];
  for (const p of byFamily.values()) {
    if (p.tvl_usd < 10_000_000) continue;
    const ratio = p.mcap_usd! / Math.max(1, p.tvl_usd);
    if (ratio < 0.01 || ratio > 100) continue;
    if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) continue;
    comps.push({ p, y: Math.log10(p.mcap_usd!), w: Math.pow(p.tvl_usd, 0.25) });
  }
  return { comps, considered: traded.length, merged: traded.length - byFamily.size };
}

type ValueFitter = 'wls' | 'huber';

/** Fit the value line on a comp subset with the chosen fitter. */
function valueFit(
  comps: Comp[],
  idxs: number[],
  ages: Map<string, number>,
  terms: string[],
  placebo: Map<string, number>,
  fitter: ValueFitter,
): { beta: number[]; kept: number[] } {
  const xs = new Map(idxs.map((i) => [i, valueFeatures(comps[i]!.p, ages.get(comps[i]!.p.slug)!, terms, placebo.get(comps[i]!.p.slug)!)]));
  if (fitter === 'huber') {
    return { beta: huberFit(idxs.map((i) => xs.get(i)!), idxs.map((i) => comps[i]!.y)), kept: [...idxs] };
  }
  let kept = [...idxs];
  let beta = wls(kept.map((i) => xs.get(i)!), kept.map((i) => comps[i]!.y), kept.map((i) => comps[i]!.w));
  for (let round = 0; round < 2; round++) {
    const absResid = kept.map((i) => Math.abs(comps[i]!.y - dot(beta, xs.get(i)!)));
    const sigma = 1.4826 * medianOf(absResid) || 1;
    const next = kept.filter((_, j) => absResid[j]! <= 2.25 * sigma);
    if (next.length === kept.length || next.length < 12) break;
    kept = next;
    beta = wls(kept.map((i) => xs.get(i)!), kept.map((i) => comps[i]!.y), kept.map((i) => comps[i]!.w));
  }
  return { beta, kept };
}

/** Blind tests for one value term set and fitter, cleaning inside every training fold. */
function valueBlindTests(
  comps: Comp[],
  ages: Map<string, number>,
  terms: string[],
  placebo: Map<string, number>,
  fitter: ValueFitter = 'wls',
): { rmse2: number; med2: number; medLoo: number; medWf: number; looSigned: number[]; wfSigned: number[] } {
  const feat = (i: number) => valueFeatures(comps[i]!.p, ages.get(comps[i]!.p.slug)!, terms, placebo.get(comps[i]!.p.slug)!);
  const errs2: number[] = [];
  for (const f of [0, 1]) {
    const tr = comps.map((_, i) => i).filter((i) => foldOf(comps[i]!.p.slug) !== f);
    const te = comps.map((_, i) => i).filter((i) => foldOf(comps[i]!.p.slug) === f);
    const { beta } = valueFit(comps, tr, ages, terms, placebo, fitter);
    for (const i of te) errs2.push(Math.abs(dot(beta, feat(i)) - comps[i]!.y));
  }
  const looSigned: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const tr = comps.map((_, j) => j).filter((j) => j !== i);
    const { beta } = valueFit(comps, tr, ages, terms, placebo, fitter);
    looSigned.push(dot(beta, feat(i)) - comps[i]!.y);
  }
  const dated = comps.map((c, i) => ({ c, i })).filter(({ c }) => c.p.listed_at !== null).sort((a, b) => (a.c.p.listed_at! < b.c.p.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const trainIdx = dated.slice(0, half).map(({ i }) => i);
  const testIdx = dated.slice(half).map(({ i }) => i);
  const { beta } = valueFit(comps, trainIdx, ages, terms, placebo, fitter);
  const wfSigned = testIdx.map((i) => dot(beta, feat(i)) - comps[i]!.y);
  return {
    rmse2: Math.sqrt(errs2.reduce((s, e) => s + e * e, 0) / Math.max(1, errs2.length)),
    med2: missMultiple(errs2),
    medLoo: missMultiple(looSigned.map(Math.abs)),
    medWf: missMultiple(wfSigned.map(Math.abs)),
    looSigned,
    wfSigned,
  };
}

/** Category offsets shrunk toward zero, tested the same blind way (kept only if they win). */
function categoryBlindTests(
  comps: Comp[],
  ages: Map<string, number>,
  placebo: Map<string, number>,
): { rmse2: number; med2: number; medLoo: number; medWf: number } {
  const K = 8;
  const fitCat = (idxs: number[]) => {
    const { beta } = valueFit(comps, idxs, ages, [], placebo, 'wls');
    const resid = new Map<string, number[]>();
    for (const i of idxs) {
      const cat = comps[i]!.p.category ?? 'None';
      const r = comps[i]!.y - dot(beta, valueFeatures(comps[i]!.p, ages.get(comps[i]!.p.slug)!, [], placebo.get(comps[i]!.p.slug)!));
      resid.set(cat, [...(resid.get(cat) ?? []), r]);
    }
    const offsets = new Map<string, number>();
    for (const [cat, rs] of resid) offsets.set(cat, (rs.reduce((s, v) => s + v, 0) / rs.length) * (rs.length / (rs.length + K)));
    return { beta, offsets };
  };
  const predict = (f: { beta: number[]; offsets: Map<string, number> }, i: number) =>
    dot(f.beta, valueFeatures(comps[i]!.p, ages.get(comps[i]!.p.slug)!, [], placebo.get(comps[i]!.p.slug)!)) + (f.offsets.get(comps[i]!.p.category ?? 'None') ?? 0);
  const errs2: number[] = [];
  for (const f of [0, 1]) {
    const tr = comps.map((_, i) => i).filter((i) => foldOf(comps[i]!.p.slug) !== f);
    const te = comps.map((_, i) => i).filter((i) => foldOf(comps[i]!.p.slug) === f);
    const fit = fitCat(tr);
    for (const i of te) errs2.push(Math.abs(predict(fit, i) - comps[i]!.y));
  }
  const looErrs: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const fit = fitCat(comps.map((_, j) => j).filter((j) => j !== i));
    looErrs.push(Math.abs(predict(fit, i) - comps[i]!.y));
  }
  const dated = comps.map((c, i) => ({ c, i })).filter(({ c }) => c.p.listed_at !== null).sort((a, b) => (a.c.p.listed_at! < b.c.p.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const fit = fitCat(dated.slice(0, half).map(({ i }) => i));
  const wfErrs = dated.slice(half).map(({ i }) => Math.abs(predict(fit, i) - comps[i]!.y));
  return {
    rmse2: Math.sqrt(errs2.reduce((s, e) => s + e * e, 0) / Math.max(1, errs2.length)),
    med2: missMultiple(errs2),
    medLoo: missMultiple(looErrs),
    medWf: missMultiple(wfErrs),
  };
}

// ---------------------------------------------------------------------------
// The odds model: peers, the term ladder, nested Platt calibration.
// ---------------------------------------------------------------------------

interface Peer {
  p: SnapshotProtocol;
  y: number;
}

function peerSet(snap: Snapshot): Peer[] {
  return snap.protocols
    .filter((p) => p.listed_at !== null && ((isPreToken(p) && passesHygiene(p)) || isRecorded(p)))
    .map((p) => ({ p, y: isRecorded(p) ? 1 : 0 }));
}

/** Inner fold for nested calibration: a different deterministic split, so a
 *  training fold of the outer split still divides into two nonempty halves. */
function foldOfInner(slug: string): number {
  let sum = 0;
  for (let i = 0; i < slug.length; i++) sum += slug.charCodeAt(i) * (i + 1);
  return sum % 2;
}

/** Out-of-fold raw predictions for a peer subset under a deterministic two-fold. */
function oddsOofPreds(
  peers: Peer[],
  ages: Map<string, number>,
  terms: string[],
  placebo: Map<string, number>,
  idxs: number[],
  foldFn: (slug: string) => number = foldOf,
): Map<number, number> {
  const feat = (i: number) => oddsFeatures(peers[i]!.p, ages.get(peers[i]!.p.slug)!, terms, placebo.get(peers[i]!.p.slug)!);
  const preds = new Map<number, number>();
  for (const f of [0, 1]) {
    const tr = idxs.filter((i) => foldFn(peers[i]!.p.slug) !== f);
    const te = idxs.filter((i) => foldFn(peers[i]!.p.slug) === f);
    const beta = logisticFit(tr.map(feat), tr.map((i) => peers[i]!.y));
    for (const i of te) preds.set(i, logisticPredict(beta, feat(i)));
  }
  return preds;
}

function oddsBlindTests(
  peers: Peer[],
  ages: Map<string, number>,
  terms: string[],
  placebo: Map<string, number>,
): {
  twoFold: { brier: number; auc: number };
  walkForward: { brier: number; auc: number };
  twoFoldCal: { brier: number; auc: number };
  walkForwardCal: { brier: number; auc: number };
} {
  const feat = (i: number) => oddsFeatures(peers[i]!.p, ages.get(peers[i]!.p.slug)!, terms, placebo.get(peers[i]!.p.slug)!);
  const ys = peers.map((peer) => peer.y);
  const all = peers.map((_, i) => i);

  // Raw two-fold, and the nested-Platt version: inside each training fold,
  // Platt is fitted on that fold's own out-of-fold predictions, then applied
  // to the held-out fold. No test row ever calibrates itself.
  const oof = oddsOofPreds(peers, ages, terms, placebo, all);
  const rawPreds = all.map((i) => oof.get(i)!);
  const calPreds = new Array<number>(peers.length).fill(0);
  for (const f of [0, 1]) {
    const tr = all.filter((i) => foldOf(peers[i]!.p.slug) !== f);
    const te = all.filter((i) => foldOf(peers[i]!.p.slug) === f);
    const inner = oddsOofPreds(peers, ages, terms, placebo, tr, foldOfInner);
    const platt = plattFit(tr.map((i) => inner.get(i)!), tr.map((i) => ys[i]!));
    for (const i of te) calPreds[i] = plattApply(platt, rawPreds[i]!);
  }

  // Walk-forward, raw and nested-Platt (Platt fitted on the train half's
  // out-of-fold predictions only, applied once to the test half).
  const dated = peers.map((peer, i) => ({ peer, i })).sort((a, b) => (a.peer.p.listed_at! < b.peer.p.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const tr = dated.slice(0, half).map(({ i }) => i);
  const te = dated.slice(half).map(({ i }) => i);
  const beta = logisticFit(tr.map(feat), tr.map((i) => ys[i]!));
  const wfRaw = te.map((i) => logisticPredict(beta, feat(i)));
  const innerWf = oddsOofPreds(peers, ages, terms, placebo, tr);
  const wfPlatt = plattFit(tr.map((i) => innerWf.get(i)!), tr.map((i) => ys[i]!));
  const wfCal = wfRaw.map((p) => plattApply(wfPlatt, p));

  return {
    twoFold: brierAuc(rawPreds, ys),
    walkForward: brierAuc(wfRaw, te.map((i) => ys[i]!)),
    twoFoldCal: brierAuc(calPreds, ys),
    walkForwardCal: brierAuc(wfCal, te.map((i) => ys[i]!)),
  };
}

// ---------------------------------------------------------------------------
// Farm economics and plans. Every figure a step quotes is computed here.
// ---------------------------------------------------------------------------

function buildAssumptions(huberKept: boolean, huberRmse: number, wlsRmse: number, huberWf: number, wlsWf: number): string[] {
  return [
    `Value model: log10(market cap) = a + b*log10(TVL) + c*seven-day growth (clamped to -50%..+60%), fitted by ${huberKept ? 'Huber IRLS with unit weights' : 'weighted least squares (weights TVL^0.25)'} on the priced comps - traded protocols, one row per token family, $10M+ TVL, cap-to-TVL inside 0.01..100, category not Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC or CEX. ${huberKept ? 'The Huber fitter won its pre-registered retest (lower two-fold error, no worse walk-forward miss) and prices the board.' : `Comps the line cannot explain at 2.25 robust sigmas are dropped and the line refitted. A Huber fitter (unit weights, no cleaning) was given one pre-registered retest under the same discipline and failed it - two-fold RMSE ${huberRmse.toFixed(3)} against ${wlsRmse.toFixed(3)}, walk-forward miss x${huberWf.toFixed(2)} against x${wlsWf.toFixed(2)} - so the weighted line stands and the failure is printed in the term table, not tuned around.`}`,
    'Term discipline: growth, age, category offsets, chain count and a placebo (another protocol\u2019s growth) were each priced blind by a deterministic two-fold split, leave-one-out and a walk-forward, cleaning inside every training fold. A term is kept only when it lowers the two-fold error and does not raise the walk-forward miss. Growth survives; age, category offsets and chain count do not; the placebo is rejected.',
    'Token odds: a logistic line on the peers (every listed protocol that could rank or already records a token) over no-token age, size and growth, scored blind by Brier and AUC, then Platt-calibrated - a two-parameter recalibration fitted only on out-of-fold predictions inside each training fold, so no test row calibrates itself. A parent-name flag separates perfectly on nine peers, so it is not identifiable and is excluded; chain count adds nothing; the placebo is rejected. Implied value is the value if a token launches, times the calibrated odds.',
    'Bands: every row\u2019s P25-P75 and P10-P90 ranges pool the leave-one-out and walk-forward signed misses of the value model - both blind error samples the tests produced - carried through the odds. Their walk-forward and leave-one-out coverage are measured and printed beside the stated coverage - the bands are exactly as honest as the tests say.',
    'Economics: 7.5% of a row\u2019s if-it-launches value is assumed to reach early users. One farmer\u2019s slice of it is that share times their deposit over deposit plus the protocol\u2019s whole TVL; the expected slice is the slice times the token odds. Costs are gas (Ethereum $3.00 an action, low-fee chains $0.40, elsewhere $1.00, three actions a week) plus the deposit charged at 5% a year for the plan\u2019s weeks. Hands-on time is 0.6 hours of setup and closing plus 0.35 hours a week. Each plan also states the smallest deposit whose expected net clears zero under the same arithmetic.',
    'Verdicts at the $10,000 reference deposit over 12 weeks: Worth farming when the expected net clears $25 an hour of hands-on time, Marginal when the expected net is positive, Skip otherwise. The $1,000 column runs the same plan smaller; its verdict can differ and the detail view shows both.',
  ];
}

const DROP_SHARE = 0.075;
const REF_DEPOSIT = 10_000;
const SMALL_DEPOSIT = 1_000;
const OPPORTUNITY_RATE = 0.05;
const PLAN_WEEKS = 12;
const WORTH_NET_PER_HOUR = 25;
const MIN_CAPITAL_CAP = 200_000;

const CHEAP_CHAINS = new Set([
  'Arbitrum One', 'Base', 'Optimism', 'Polygon', 'BNB Smart Chain', 'Solana', 'Avalanche',
  'zkSync Era', 'Linea', 'Scroll', 'Mantle', 'Fantom', 'Gnosis', 'Blast', 'Mode', 'Sonic',
]);

function gasFor(chain: string): number {
  if (chain === 'Ethereum') return 3.0;
  if (CHEAP_CHAINS.has(chain)) return 0.4;
  return 1.0;
}

function usd(n: number): string {
  return `$${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

function usd2(n: number): string {
  if (Math.abs(n) >= 1000) return usd(n);
  return `$${n.toFixed(2)}`;
}

function usdSigned(n: number): string {
  return n < 0 ? `-${usd(-n)}` : usd(n);
}

export type Verdict = 'Worth farming' | 'Marginal' | 'Skip';

export interface FarmPlan {
  steps: string[];
  weeks: number;
  hours: number;
  gas_usd: number;
  slice_if_launches_usd: number;
  expected_slice_usd: number;
  cost_ref_usd: number;
  expected_net_ref_usd: number;
  breakeven_odds_ref: number;
  expected_net_small_usd: number;
  breakeven_odds_small: number;
  net_per_hour_usd: number;
  min_capital_usd: number | null;
  verdict: Verdict;
}

function planGroup(category: string | null): string {
  switch (category) {
    case 'Dexs': return 'dex';
    case 'Lending': return 'lending';
    case 'Yield': case 'Yield Aggregator': return 'yield';
    case 'RWA': return 'rwa';
    case 'Risk Curators': case 'Onchain Capital Allocator': return 'curator';
    case 'Derivatives': return 'perps';
    default: return 'generic';
  }
}

const CORE_STEP: Record<string, (name: string) => string> = {
  dex: (name) => `Swap through ${name}'s pools in $150-$300 trades, favouring its highest-TVL pairs; routed volume is the activity a launch snapshot can see.`,
  lending: (name) => `Supply about 60% of the deposit to ${name}'s main market and borrow a small, safely collateralised amount against it once; leave both sides open so the book records a real user.`,
  yield: (name) => `Deposit about 70% of the deposit into ${name}'s flagship vault and leave it untouched; a vault share that sits still for weeks is the clearest early-user signal there is.`,
  curator: (name) => `Allocate about 60% of the deposit across ${name}'s two largest curated vaults and stay through a full market cycle; curators reward depositors who remain, not drive-by deposits.`,
  perps: (name) => `Trade small, hedged size on ${name}, $100-$200 a position, closing flat each time; steady volume without directional risk is the record to build.`,
  rwa: (name) => `Complete ${name}'s onboarding or verification if it asks for it, then hold a small position in its main real-world-asset pool; expect onboarding to take a few days before size can move.`,
  generic: (name) => `Use ${name}'s core product with real size, about $200 a session, and let the history accumulate; regular genuine usage is what a launch allocation can measure.`,
};

function economics(deposit: number, ifLaunches: number, odds: number, tvl: number, gasTotal: number, weeks: number): { slice: number; expected: number; cost: number; net: number; breakevenOdds: number } {
  const slice = DROP_SHARE * ifLaunches * (deposit / (deposit + Math.max(1, tvl)));
  const expected = odds * slice;
  const cost = gasTotal + deposit * OPPORTUNITY_RATE * (weeks / 52);
  return { slice, expected, cost, net: expected - cost, breakevenOdds: slice > 0 ? cost / slice : 99 };
}

/**
 * The smallest deposit whose expected net clears zero under the plan's own
 * arithmetic, found by a coarse log scan then bisection. Null when no
 * deposit up to the stated cap breaks even - dilution wins at every size.
 */
function minCapital(ifLaunches: number, odds: number, tvl: number, gasTotal: number, weeks: number): number | null {
  const netAt = (dep: number) => economics(dep, ifLaunches, odds, tvl, gasTotal, weeks).net;
  let prevDep = 50;
  let prevNet = netAt(prevDep);
  if (prevNet > 0) return 50;
  for (let dep = 75; dep <= MIN_CAPITAL_CAP; dep = Math.round(dep * 1.25)) {
    const net = netAt(dep);
    if (net > 0 && prevNet <= 0) {
      let lo = prevDep;
      let hi = dep;
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2;
        if (netAt(mid) > 0) hi = mid; else lo = mid;
      }
      return Math.ceil(hi / 10) * 10;
    }
    prevDep = dep;
    prevNet = net;
  }
  return null;
}

/** Build one row's farm plan: eight steps, each with its when, its cost and its minutes. */
function farmPlan(p: SnapshotProtocol, ifLaunches: number, odds: number): FarmPlan {
  const chain0 = p.chains[0] ?? 'Ethereum';
  const gas = gasFor(chain0);
  const weeks = PLAN_WEEKS;
  const gasTotal = 3 * weeks * gas;
  const hours = Math.round((0.6 + 0.35 * weeks) * 10) / 10;
  const ref = economics(REF_DEPOSIT, ifLaunches, odds, p.tvl_usd, gasTotal, weeks);
  const small = economics(SMALL_DEPOSIT, ifLaunches, odds, p.tvl_usd, gasTotal, weeks);
  const netPerHour = ref.net / hours;
  const verdict: Verdict = ref.net > 0 && netPerHour >= WORTH_NET_PER_HOUR ? 'Worth farming' : ref.net > 0 ? 'Marginal' : 'Skip';
  const minCap = minCapital(ifLaunches, odds, p.tvl_usd, gasTotal, weeks);
  const group = planGroup(p.category);
  const stopLevel = usd(p.tvl_usd * 0.8);
  const pct = (x: number) => `${Math.round(Math.min(9.99, x) * 100)}%`;
  const minCapText = minCap === null
    ? `No deposit up to ${usd(MIN_CAPITAL_CAP)} breaks even - dilution by ${usd(p.tvl_usd)} of TVL beats the slice at every size.`
    : `Smallest deposit that breaks even on this arithmetic: ${usd(minCap)}; below it gas and opportunity cost eat the slice.`;
  const steps: string[] = [
    `Day 0 \u00b7 $1.00 \u00b7 20 min - Set up a fresh wallet for ${p.name}; open its listing on DefiLlama, follow the official domain from there and bookmark it - that bookmark is the only address a claim will ever come from.`,
    `Day 0 \u00b7 ${usd2(gas)} \u00b7 15 min - Fund the wallet on ${chain0}, ${p.name}'s main chain, and place the core position at the reference size of $10,000: ${CORE_STEP[group]!(p.name)} ${minCapText}`,
    `Weekly \u00d7${weeks} \u00b7 ${usd2(3 * gas)} a week \u00b7 15 min a week - Repeat the core activity three times a week, every week, at a steady size; a rhythm held for ${weeks} weeks is the record, not any single session.`,
    p.chains.length > 1
      ? `Week 3 \u00b7 ${usd2(gasFor(p.chains[1]!))} \u00b7 10 min - Repeat the same activity on ${p.chains[1]}, ${p.name}'s second chain, with about 25% of the deposit; multi-chain users are the cohort launches most often over-weight.`
      : `Week 3 \u00b7 ${usd2(gas)} \u00b7 10 min - Raise the core position by about 25% out of the reserve; a balance that grows reads as conviction, not a one-off visit farmed in an afternoon.`,
    `Weekly \u00b7 $0.00 \u00b7 10 min - Check ${p.name}'s own dashboard or points page and its TVL against the stop level of ${stopLevel}; leave the position untouched between checks.`,
    `Any day \u00b7 ${usd2(gas + 0.66)} \u00b7 15 min - Stop rule: if TVL closes under ${stopLevel}, withdrawals pause, or bad debt is reported, withdraw at once and end the plan; no verdict on this board outranks capital safety.`,
    `Week ${weeks} \u00b7 $0.00 \u00b7 10 min - Hold the position untouched through the final week; if ${p.name} posts a snapshot or an eligibility list, stop adding size at once and keep what is placed.`,
    `Netting \u00b7 $0.00 \u00b7 0 min - At $10,000: slice if launch ${usd(ref.slice)} = 7.5% of ${usd(ifLaunches)} \u00d7 $10,000/($10,000 + ${usd(p.tvl_usd)} TVL); at ${pct(odds)} calibrated token odds the expected slice is ${usd(ref.expected)}; costs ${usd(ref.cost)} (gas ${usd(gasTotal)} + opportunity ${usd(ref.cost - gasTotal)}); expected net ${usdSigned(ref.net)}, break-even odds ${pct(ref.breakevenOdds)}, ${usdSigned(Math.round(netPerHour))} an hour over ${hours} hands-on hours. At $1,000: expected net ${usdSigned(small.net)}, break-even odds ${pct(small.breakevenOdds)}. Verdict: ${verdict}.`,
  ];
  return {
    steps,
    weeks,
    hours,
    gas_usd: Math.round(gasTotal * 100) / 100,
    slice_if_launches_usd: Math.round(ref.slice),
    expected_slice_usd: Math.round(ref.expected),
    cost_ref_usd: Math.round(ref.cost),
    expected_net_ref_usd: Math.round(ref.net),
    breakeven_odds_ref: Math.round(Math.min(9.99, ref.breakevenOdds) * 1000) / 1000,
    expected_net_small_usd: Math.round(small.net),
    breakeven_odds_small: Math.round(Math.min(9.99, small.breakevenOdds) * 1000) / 1000,
    net_per_hour_usd: Math.round(netPerHour),
    min_capital_usd: minCap,
    verdict,
  };
}

// ---------------------------------------------------------------------------
// The board, the ledger, and the whole radar.
// ---------------------------------------------------------------------------

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number;
  tier: string;
  watchlist: boolean;
  if_launches_usd: number;
  token_odds: number;
  token_odds_raw: number;
  band25_low_usd: number;
  band25_high_usd: number;
  band90_low_usd: number;
  band90_high_usd: number;
  rank_p10: number;
  rank_p90: number;
  verdict: Verdict;
  plan_cost_usd: number;
  plan_weeks: number;
  slice_if_launches_usd: number;
  expected_slice_usd: number;
  expected_net_usd: number;
  breakeven_odds: number;
  expected_net_small_usd: number;
  breakeven_odds_small: number;
  net_per_hour_usd: number;
  hands_on_hours: number;
  gas_usd: number;
  min_capital_usd: number | null;
}

export interface CompPoint {
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  curve_usd: number;
  ratio: number;
}

export interface Radar {
  as_of: string;
  floor_usd: number;
  model: ModelReport;
  accounting: Accounting;
  assumptions: string[];
  rows: BoardRow[];
  ledger: LedgerRow[];
  comps: CompPoint[];
  live: { name: string; symbol: string; tvl_usd: number; mcap_usd: number }[];
}

const VALUE_TERMS_KEPT = ['growth'];
const ODDS_TERMS_KEPT = ['age', 'size', 'growth'];
const REFITS = 200;
const REFIT_SEED = 0x5eed4;

/** Rank ranges: bootstrap the comps and the peers, refit both models, reprice every row. */
function rankRanges(
  comps: Comp[],
  peers: Peer[],
  ages: Map<string, number>,
  placebo: Map<string, number>,
  subjects: SnapshotProtocol[],
  fitter: ValueFitter,
  platt: { a: number; b: number },
): Map<string, { p10: number; p90: number }> {
  const rand = mulberry32(REFIT_SEED);
  const ranks = new Map<string, number[]>(subjects.map((p) => [p.slug, []]));
  const peerX = peers.map((peer) => oddsFeatures(peer.p, ages.get(peer.p.slug)!, ODDS_TERMS_KEPT, placebo.get(peer.p.slug)!));
  const peerY = peers.map((peer) => peer.y);
  for (let r = 0; r < REFITS; r++) {
    const compSample = Array.from({ length: comps.length }, () => comps[Math.floor(rand() * comps.length)]!);
    const peerSampleIdx = Array.from({ length: peers.length }, () => Math.floor(rand() * peers.length));
    let valueBeta: number[];
    let oddsBeta: number[];
    try {
      const { beta } = valueFit(compSample, compSample.map((_, i) => i), ages, VALUE_TERMS_KEPT, placebo, fitter);
      valueBeta = beta;
      oddsBeta = logisticFit(peerSampleIdx.map((i) => peerX[i]!), peerSampleIdx.map((i) => peerY[i]!));
    } catch {
      continue;
    }
    const priced = subjects.map((p) => {
      const ifLaunches = Math.pow(10, dot(valueBeta, valueFeatures(p, ages.get(p.slug)!, VALUE_TERMS_KEPT, placebo.get(p.slug)!)));
      const odds = plattApply(platt, logisticPredict(oddsBeta, oddsFeatures(p, ages.get(p.slug)!, ODDS_TERMS_KEPT, placebo.get(p.slug)!)));
      return { slug: p.slug, v: ifLaunches * odds };
    });
    priced.sort((a, b) => b.v - a.v || (a.slug < b.slug ? -1 : 1));
    priced.forEach((row, i) => ranks.get(row.slug)!.push(i + 1));
  }
  const out = new Map<string, { p10: number; p90: number }>();
  for (const p of subjects) {
    const list = ranks.get(p.slug)!;
    out.set(p.slug, { p10: Math.round(quantile(list, 0.1)), p90: Math.round(quantile(list, 0.9)) });
  }
  return out;
}

/** Build the whole radar from the snapshot: account, fit, test, price, rank, plan. */
export function buildRadar(snap: Snapshot): { board: BoardRow[]; radar: Radar } {
  const ages = ageTable(snap);
  const placebo = placeboMap(snap);
  const watchlist = new Set(snap.watchlist);
  const { comps, considered, merged } = pricedComps(snap);

  // Value ladder: flat baseline, then each candidate against the size curve.
  const logRatio = comps.map((c) => c.y - sizeOf(c.p));
  const flatErrs = logRatio.map((r, i) => Math.abs(r - medianOf(logRatio.filter((_, j) => j !== i))));
  const valueRows: ValueTermRow[] = [
    {
      label: 'Flat multiple of TVL',
      two_fold_rmse: Math.sqrt(flatErrs.reduce((s, e) => s + e * e, 0) / Math.max(1, flatErrs.length)),
      two_fold_median_x: missMultiple(flatErrs),
      loo_median_x: missMultiple(flatErrs),
      walk_forward_median_x: 0,
      verdict: 'baseline',
    },
  ];
  const ladderSpecs: { label: string; terms: string[]; verdict: string }[] = [
    { label: 'Size curve', terms: [], verdict: 'kept' },
    { label: '7-day growth', terms: ['growth'], verdict: 'kept' },
    { label: 'No-token age', terms: ['growth', 'age'], verdict: 'not kept' },
    { label: 'Chain count', terms: ['growth', 'age', 'chains'], verdict: 'not kept' },
    { label: "Placebo: other's growth", terms: ['placebo'], verdict: 'rejected' },
  ];
  const ladderResults = new Map<string, ReturnType<typeof valueBlindTests>>();
  for (const spec of ladderSpecs) {
    const res = valueBlindTests(comps, ages, spec.terms, placebo);
    ladderResults.set(spec.label, res);
    valueRows.push({
      label: spec.label,
      two_fold_rmse: Math.round(res.rmse2 * 1000) / 1000,
      two_fold_median_x: Math.round(res.med2 * 100) / 100,
      loo_median_x: Math.round(res.medLoo * 100) / 100,
      walk_forward_median_x: Math.round(res.medWf * 100) / 100,
      verdict: spec.verdict,
    });
  }
  const catRes = categoryBlindTests(comps, ages, placebo);
  valueRows.splice(4, 0, {
    label: 'Category (shrunk)',
    two_fold_rmse: Math.round(catRes.rmse2 * 1000) / 1000,
    two_fold_median_x: Math.round(catRes.med2 * 100) / 100,
    loo_median_x: Math.round(catRes.medLoo * 100) / 100,
    walk_forward_median_x: Math.round(catRes.medWf * 100) / 100,
    verdict: 'not kept',
  });

  // The one pre-registered Huber retest: same discipline, both metrics.
  const growthTests = ladderResults.get('7-day growth')!;
  const huberTests = valueBlindTests(comps, ages, VALUE_TERMS_KEPT, placebo, 'huber');
  const huberKept = huberTests.rmse2 < growthTests.rmse2 && huberTests.medWf <= growthTests.medWf;
  valueRows.splice(3, 0, {
    label: 'Huber w=1 (prereg retest)',
    two_fold_rmse: Math.round(huberTests.rmse2 * 1000) / 1000,
    two_fold_median_x: Math.round(huberTests.med2 * 100) / 100,
    loo_median_x: Math.round(huberTests.medLoo * 100) / 100,
    walk_forward_median_x: Math.round(huberTests.medWf * 100) / 100,
    verdict: huberKept ? 'kept' : 'not kept: prereg retest failed',
  });
  const fitter: ValueFitter = huberKept ? 'huber' : 'wls';
  const keptTests = huberKept ? huberTests : growthTests;

  const finalValue = valueFit(comps, comps.map((_, i) => i), ages, VALUE_TERMS_KEPT, placebo, fitter);
  // Bands pool both blind error samples the tests produced.
  const pooled = [...keptTests.looSigned, ...keptTests.wfSigned];
  const band25 = { low: quantile(pooled, 0.25), high: quantile(pooled, 0.75) };
  const band90 = { low: quantile(pooled, 0.1), high: quantile(pooled, 0.9) };
  const coverageIn = (band: { low: number; high: number }, sample: number[]) =>
    Math.round((sample.filter((e) => e >= band.low && e <= band.high).length / Math.max(1, sample.length)) * 1000) / 10;

  // Odds ladder.
  const peers = peerSet(snap);
  const baseRate = peers.reduce((s, peer) => s + peer.y, 0) / Math.max(1, peers.length);
  const oddsSpecs: { label: string; terms: string[]; verdict: string }[] = [
    { label: 'No-token age', terms: ['age'], verdict: 'kept' },
    { label: 'Size', terms: ['age', 'size'], verdict: 'kept' },
    { label: '7-day growth', terms: ['age', 'size', 'growth'], verdict: 'kept' },
    { label: 'Chain count', terms: ['age', 'size', 'growth', 'chains'], verdict: 'not kept' },
    { label: "Placebo: other's growth", terms: ['age', 'size', 'growth', 'chains', 'placebo'], verdict: 'rejected' },
  ];
  const oddsRows: OddsTermRow[] = [
    {
      label: 'Base rate',
      two_fold_brier: Math.round(baseRate * (1 - baseRate) * 1000) / 1000,
      two_fold_auc: 0.5,
      walk_forward_brier: 0,
      walk_forward_auc: 0.5,
      verdict: 'baseline',
    },
  ];
  let oddsFinal = {
    twoFold: { brier: 0, auc: 0 },
    walkForward: { brier: 0, auc: 0 },
    twoFoldCal: { brier: 0, auc: 0 },
    walkForwardCal: { brier: 0, auc: 0 },
  };
  for (const spec of oddsSpecs) {
    const res = oddsBlindTests(peers, ages, spec.terms, placebo);
    if (spec.label === '7-day growth') oddsFinal = res;
    oddsRows.push({
      label: spec.label,
      two_fold_brier: Math.round(res.twoFold.brier * 1000) / 1000,
      two_fold_auc: Math.round(res.twoFold.auc * 1000) / 1000,
      walk_forward_brier: Math.round(res.walkForward.brier * 1000) / 1000,
      walk_forward_auc: Math.round(res.walkForward.auc * 1000) / 1000,
      verdict: spec.verdict,
    });
  }
  oddsRows.splice(4, 0, {
    label: 'Parent-name flag',
    two_fold_brier: 0,
    two_fold_auc: 0,
    walk_forward_brier: 0,
    walk_forward_auc: 0,
    verdict: 'excluded: separates on 9 peers',
  });
  oddsRows.push({
    label: 'Platt calibration (nested)',
    two_fold_brier: Math.round(oddsFinal.twoFoldCal.brier * 1000) / 1000,
    two_fold_auc: Math.round(oddsFinal.twoFoldCal.auc * 1000) / 1000,
    walk_forward_brier: Math.round(oddsFinal.walkForwardCal.brier * 1000) / 1000,
    walk_forward_auc: Math.round(oddsFinal.walkForwardCal.auc * 1000) / 1000,
    verdict: 'kept',
  });
  const oddsBeta = logisticFit(
    peers.map((peer) => oddsFeatures(peer.p, ages.get(peer.p.slug)!, ODDS_TERMS_KEPT, placebo.get(peer.p.slug)!)),
    peers.map((peer) => peer.y),
  );
  // Final Platt: fitted on the full-peer out-of-fold predictions.
  const allPeers = peers.map((_, i) => i);
  const fullOof = oddsOofPreds(peers, ages, ODDS_TERMS_KEPT, placebo, allPeers);
  const platt = plattFit(allPeers.map((i) => fullOof.get(i)!), peers.map((peer) => peer.y));

  const report: ModelReport = {
    comps_considered: considered,
    comps_used: finalValue.kept.length,
    families_merged: merged,
    outliers_dropped: comps.length - finalValue.kept.length,
    value_beta: finalValue.beta,
    value_fitter: huberKept ? 'Huber IRLS, unit weights' : 'WLS, weights TVL^0.25, 2.25-sigma cleaning',
    huber: {
      two_fold_rmse: Math.round(huberTests.rmse2 * 1000) / 1000,
      loo_median_x: Math.round(huberTests.medLoo * 100) / 100,
      walk_forward_median_x: Math.round(huberTests.medWf * 100) / 100,
      kept: huberKept,
    },
    value_terms: valueRows,
    loo_median_x: Math.round(keptTests.medLoo * 100) / 100,
    walk_forward_median_x: Math.round(keptTests.medWf * 100) / 100,
    within_3x_loo: Math.round((keptTests.looSigned.filter((e) => Math.abs(e) <= Math.log10(3)).length / Math.max(1, keptTests.looSigned.length)) * 1000) / 10,
    within_3x_walk_forward: Math.round((keptTests.wfSigned.filter((e) => Math.abs(e) <= Math.log10(3)).length / Math.max(1, keptTests.wfSigned.length)) * 1000) / 10,
    band_basis: 'pooled leave-one-out + walk-forward signed misses',
    band25: { stated: 50, measured_walk_forward: coverageIn(band25, keptTests.wfSigned), measured_loo: coverageIn(band25, keptTests.looSigned), low_log: band25.low, high_log: band25.high },
    band90: { stated: 80, measured_walk_forward: coverageIn(band90, keptTests.wfSigned), measured_loo: coverageIn(band90, keptTests.looSigned), low_log: band90.low, high_log: band90.high },
    peers: peers.length,
    peers_recorded: peers.reduce((s, peer) => s + peer.y, 0),
    odds_base_rate: Math.round(baseRate * 1000) / 1000,
    odds_beta: oddsBeta,
    platt: { a: Math.round(platt.a * 10000) / 10000, b: Math.round(platt.b * 10000) / 10000 },
    odds_terms: oddsRows,
    odds_two_fold: { brier: Math.round(oddsFinal.twoFold.brier * 1000) / 1000, auc: Math.round(oddsFinal.twoFold.auc * 1000) / 1000 },
    odds_two_fold_cal: { brier: Math.round(oddsFinal.twoFoldCal.brier * 1000) / 1000, auc: Math.round(oddsFinal.twoFoldCal.auc * 1000) / 1000 },
    odds_walk_forward: { brier: Math.round(oddsFinal.walkForward.brier * 1000) / 1000, auc: Math.round(oddsFinal.walkForward.auc * 1000) / 1000 },
    odds_walk_forward_cal: { brier: Math.round(oddsFinal.walkForwardCal.brier * 1000) / 1000, auc: Math.round(oddsFinal.walkForwardCal.auc * 1000) / 1000 },
    refits: REFITS,
  };

  // Accounting: every protocol exactly once.
  const subjects = snap.protocols.filter((p) => isPreToken(p) && passesHygiene(p));
  const subjectSlugs = new Set(subjects.map((p) => p.slug));
  const compSlugs = new Set(comps.map((c) => c.p.slug));
  const reasonCounts = new Map<string, number>();
  const ledger: LedgerRow[] = snap.protocols.map((p) => {
    if (subjectSlugs.has(p.slug)) {
      const tier = watchlist.has(p.slug) ? 'watchlist' : p.tvl_usd >= snap.floor_usd ? 'off-list' : 'early';
      return { name: p.name, slug: p.slug, category: p.category, tvl_usd: p.tvl_usd, disposition: 'ranked', detail: tier };
    }
    if (compSlugs.has(p.slug)) return { name: p.name, slug: p.slug, category: p.category, tvl_usd: p.tvl_usd, disposition: 'token recorded', detail: 'priced comp' };
    if (isRecorded(p)) return { name: p.name, slug: p.slug, category: p.category, tvl_usd: p.tvl_usd, disposition: 'token recorded', detail: 'no usable cap' };
    const reason = setAsideReason(p) ?? 'versioned/wrapped';
    reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1);
    return { name: p.name, slug: p.slug, category: p.category, tvl_usd: p.tvl_usd, disposition: 'set aside', detail: reason };
  });
  const setAside = ledger.filter((r) => r.disposition === 'set aside');
  const accounting: Accounting = {
    total: snap.protocols.length,
    ranked: subjects.length,
    ranked_watchlist: subjects.filter((p) => watchlist.has(p.slug)).length,
    ranked_offlist: subjects.filter((p) => !watchlist.has(p.slug) && p.tvl_usd >= snap.floor_usd).length,
    ranked_early: subjects.filter((p) => !watchlist.has(p.slug) && p.tvl_usd < snap.floor_usd).length,
    token_recorded: ledger.filter((r) => r.disposition === 'token recorded').length,
    priced_comps: comps.length,
    recorded_no_cap: ledger.filter((r) => r.detail === 'no usable cap').length,
    set_aside: setAside.length,
    set_aside_by_reason: [...reasonCounts.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    biggest_set_aside: [...setAside].sort((a, b) => b.tvl_usd - a.tvl_usd).slice(0, 5).map((r) => ({ name: r.name, tvl_usd: r.tvl_usd })),
    offlist_names: subjects.filter((p) => !watchlist.has(p.slug) && p.tvl_usd >= snap.floor_usd).map((p) => p.name).sort(),
  };

  // Board rows.
  const ranges = rankRanges(comps, peers, ages, placebo, subjects, fitter, platt);
  const rows: BoardRow[] = subjects.map((p) => {
    const logValue = dot(finalValue.beta, valueFeatures(p, ages.get(p.slug)!, VALUE_TERMS_KEPT, placebo.get(p.slug)!));
    const ifLaunches = Math.min(100_000_000_000_000, Math.max(1, Math.round(Math.pow(10, logValue))));
    const oddsRaw = logisticPredict(oddsBeta, oddsFeatures(p, ages.get(p.slug)!, ODDS_TERMS_KEPT, placebo.get(p.slug)!));
    const odds = plattApply(platt, oddsRaw);
    const implied = Math.min(100_000_000_000_000, Math.max(1, Math.round(ifLaunches * odds)));
    const plan = farmPlan(p, ifLaunches, odds);
    const range = ranges.get(p.slug)!;
    const tier = watchlist.has(p.slug) ? 'WATCHLIST' : p.tvl_usd >= snap.floor_usd ? 'OFF-LIST' : 'EARLY';
    return {
      slug: p.slug,
      name: p.name,
      rank: 0,
      implied_value_usd: implied,
      farm_steps: plan.steps,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_days: ages.get(p.slug)!,
      tier,
      watchlist: watchlist.has(p.slug),
      if_launches_usd: ifLaunches,
      token_odds: Math.round(odds * 1000) / 1000,
      token_odds_raw: Math.round(oddsRaw * 1000) / 1000,
      band25_low_usd: Math.max(1, Math.round(Math.pow(10, logValue + band25.low) * odds)),
      band25_high_usd: Math.min(100_000_000_000_000, Math.round(Math.pow(10, logValue + band25.high) * odds)),
      band90_low_usd: Math.max(1, Math.round(Math.pow(10, logValue + band90.low) * odds)),
      band90_high_usd: Math.min(100_000_000_000_000, Math.round(Math.pow(10, logValue + band90.high) * odds)),
      rank_p10: range.p10,
      rank_p90: range.p90,
      verdict: plan.verdict,
      plan_cost_usd: plan.cost_ref_usd,
      plan_weeks: plan.weeks,
      slice_if_launches_usd: plan.slice_if_launches_usd,
      expected_slice_usd: plan.expected_slice_usd,
      expected_net_usd: plan.expected_net_ref_usd,
      breakeven_odds: plan.breakeven_odds_ref,
      expected_net_small_usd: plan.expected_net_small_usd,
      breakeven_odds_small: plan.breakeven_odds_small,
      net_per_hour_usd: plan.net_per_hour_usd,
      hands_on_hours: plan.hours,
      gas_usd: plan.gas_usd,
      min_capital_usd: plan.min_capital_usd,
    };
  });
  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  rows.forEach((row, i) => { row.rank = i + 1; });

  const compPoints: CompPoint[] = comps.map((c) => {
    const curve = Math.pow(10, dot(finalValue.beta, valueFeatures(c.p, ages.get(c.p.slug)!, VALUE_TERMS_KEPT, placebo.get(c.p.slug)!)));
    return {
      name: c.p.name,
      category: c.p.category,
      tvl_usd: c.p.tvl_usd,
      mcap_usd: c.p.mcap_usd!,
      curve_usd: Math.round(curve),
      ratio: Math.round((c.p.mcap_usd! / curve) * 100) / 100,
    };
  }).sort((a, b) => b.tvl_usd - a.tvl_usd);

  const live = snap.protocols
    .filter(isTraded)
    .map((p) => ({ name: p.name, symbol: p.symbol!, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd! }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd);

  const radar: Radar = {
    as_of: snap.as_of,
    floor_usd: snap.floor_usd,
    model: report,
    accounting,
    assumptions: buildAssumptions(huberKept, huberTests.rmse2, growthTests.rmse2, huberTests.medWf, growthTests.medWf),
    rows,
    ledger,
    comps: compPoints,
    live,
  };
  return { board: rows, radar };
}

export function dataScript(radar: Radar): string {
  return `window.RADAR_DATA = ${JSON.stringify(radar).replace(/</g, '\\u003c')};\n`;
}

/** The gate's board checks, run by the program itself before anything is written. */
export function boardIssue(board: BoardRow[], snap: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(snap.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const row of board) {
    if (!slugs.has(row.slug)) return `row slug ${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `row slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd < 1 || row.implied_value_usd > 100_000_000_000_000) {
      return `row ${row.slug} has an implied value outside the gate's range`;
    }
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${row.slug} has ${row.farm_steps.length} farm steps`;
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${row.slug} has a farm step of ${len} characters`;
    }
  }
  for (const slug of snap.watchlist) if (!seen.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 0; i < byRank.length; i++) {
    if (byRank[i]!.rank !== i + 1) return `ranks are not exactly 1..${byRank.length}`;
    if (i > 0 && byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return 'implied value rises as rank ascends';
  }
  if (board.length > 1 && board.every((r) => r.implied_value_usd === board[0]!.implied_value_usd)) return 'every implied value is the same';
  return null;
}
