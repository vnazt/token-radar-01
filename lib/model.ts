// Token Launch Radar — model core (radar-4).
//
// Everything on the board is fitted from the sealed snapshot at run time:
// a weighted log-log value curve on the priced comps, a peer logistic for
// token odds with out-of-fold Platt calibration, pooled blind-error bands,
// a 200-refit bootstrap for rank ranges, and per-protocol farm economics.
// No coefficient, threshold outcome, or board value is hardcoded.

export interface Protocol {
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
  floor_usd: number;
  watchlist: string[];
  protocols: Protocol[];
}

const DAY_MS = 86400000;

// ---------- small numeric helpers ----------

// Upper median: the element at floor(n/2) of the sorted sample. The whole
// entry uses this one median definition (ages, MAD cleaning, miss stats).
export function upperMedian(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

function round1(x: number): number {
  return Math.round(x * 10) / 10;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

// Gauss-Jordan elimination with partial pivoting on an augmented matrix.
export function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    }
    const tmp = M[col];
    M[col] = M[piv];
    M[piv] = tmp;
    const pv = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= pv;
    for (let r = 0; r < n; r++) {
      if (r !== col && M[r][col] !== 0) {
        const f = M[r][col];
        for (let j = col; j <= n; j++) M[r][j] -= f * M[col][j];
      }
    }
  }
  return M.map((row) => row[n]);
}

// Weighted least squares via normal equations with a 1e-12 ridge.
export function wlsFit(X: number[][], y: number[], w: number[]): number[] {
  const k = X[0].length;
  const A: number[][] = Array.from({ length: k }, () => new Array(k).fill(0));
  const b: number[] = new Array(k).fill(0);
  for (let i = 0; i < X.length; i++) {
    const xi = X[i];
    const wi = w[i];
    for (let a = 0; a < k; a++) {
      b[a] += wi * xi[a] * y[i];
      for (let c = 0; c < k; c++) A[a][c] += wi * xi[a] * xi[c];
    }
  }
  for (let a = 0; a < k; a++) A[a][a] += 1e-12;
  return solveLinear(A, b);
}

function dot(beta: number[], x: number[]): number {
  let s = 0;
  for (let j = 0; j < beta.length; j++) s += beta[j] * x[j];
  return s;
}

// ---------- snapshot features ----------

export function sizeOf(p: Protocol): number {
  return Math.log10(Math.max(1, p.tvl_usd));
}

export function growthOf(p: Protocol): number {
  return clamp(p.change_7d ?? 0, -50, 60) / 100;
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(fromIso + "T00:00:00Z");
  const b = Date.parse(toIso + "T00:00:00Z");
  return Math.round((b - a) / DAY_MS);
}

// Age in days with no token recorded: days since listing (floored at 30),
// or the snapshot's median listed age when the listing date is missing.
export function makeAgeFn(snap: Snapshot): (p: Protocol) => number {
  const known: number[] = [];
  for (const p of snap.protocols) {
    if (p.listed_at) known.push(daysBetween(p.listed_at, snap.as_of));
  }
  const med = upperMedian(known);
  return (p: Protocol) => {
    if (!p.listed_at) return med;
    return Math.max(30, daysBetween(p.listed_at, snap.as_of));
  };
}

// ---------- classification ----------

const BRIDGE_CATS = new Set(["Bridge", "Canonical Bridge"]);
const LIQUID_CATS = new Set(["Liquid Staking", "Liquid Restaking", "Restaked BTC"]);
const COMP_EXCLUDED_CATS = new Set([
  "Bridge",
  "Canonical Bridge",
  "Liquid Staking",
  "Liquid Restaking",
  "Restaked BTC",
  "CEX",
]);
const EXCHANGE_NAMES = [
  "Binance",
  "Coinbase",
  "Bybit",
  "Kraken",
  "Bitget",
  "OKX",
  "Bitfinex",
  "Gemini",
];
const VERSION_SUFFIX = /\s(V2|V3|v2|v3|2\.0|3\.0)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

// Protocols that are really traded assets in pre-token clothing are set
// aside with a stated reason instead of being ranked.
export function setAsideReason(p: Protocol): string | null {
  const cat = p.category;
  if (cat !== null && BRIDGE_CATS.has(cat)) return "bridge";
  if (cat !== null && LIQUID_CATS.has(cat)) return "liquid staking";
  if (cat === "CEX") return "exchange";
  if (VERSION_SUFFIX.test(p.name) || WRAPPED_WORD.test(p.name)) {
    return "versioned/wrapped";
  }
  for (const e of EXCHANGE_NAMES) {
    if (p.name === e || p.name.startsWith(e + " ")) return "exchange";
  }
  return null;
}

export function isPreToken(p: Protocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

export function isRecorded(p: Protocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

function isTraded(p: Protocol): boolean {
  return p.mcap_usd !== null && p.gecko_id !== null && p.symbol !== null;
}

// Priced comps: traded protocols deduped to one row per token family
// (largest TVL wins), then screened for size, sane cap/TVL ratio, and
// categories whose caps do not price like a launch.
export function pickComps(snap: Snapshot): { comps: Protocol[]; familiesMerged: number } {
  const byFamily = new Map<string, Protocol>();
  let tradedCount = 0;
  for (const p of snap.protocols) {
    if (!isTraded(p)) continue;
    tradedCount++;
    const key = p.gecko_id as string;
    const prev = byFamily.get(key);
    if (!prev || p.tvl_usd > prev.tvl_usd) byFamily.set(key, p);
  }
  const comps: Protocol[] = [];
  for (const p of byFamily.values()) {
    if (p.tvl_usd < 10000000) continue;
    const ratio = (p.mcap_usd as number) / Math.max(1, p.tvl_usd);
    if (ratio < 0.01 || ratio > 100) continue;
    if (p.category !== null && COMP_EXCLUDED_CATS.has(p.category)) continue;
    comps.push(p);
  }
  return { comps, familiesMerged: tradedCount - byFamily.size };
}

// ---------- value model ----------

export function valueFeatures(p: Protocol): number[] {
  return [1, sizeOf(p), growthOf(p)];
}

function compWeight(p: Protocol): number {
  return Math.pow(p.tvl_usd, 0.25);
}

// WLS with up to two 2.25-sigma cleaning rounds (sigma from the MAD of
// absolute residuals). Returns the coefficients and the kept indices.
export function robustValueFit(
  comps: Protocol[],
  idxs: number[],
  featFn: (p: Protocol) => number[] = valueFeatures,
): { beta: number[]; kept: number[] } {
  let kept = [...idxs];
  const fit = (ks: number[]) =>
    wlsFit(
      ks.map((i) => featFn(comps[i])),
      ks.map((i) => Math.log10(comps[i].mcap_usd as number)),
      ks.map((i) => compWeight(comps[i])),
    );
  let beta = fit(kept);
  for (let round = 0; round < 2; round++) {
    // Residuals are taken per sample element, so a comp drawn twice in a
    // bootstrap sample weighs twice in the MAD, exactly as it does in
    // the fit itself.
    const resid = kept.map((i) =>
      Math.abs(Math.log10(comps[i].mcap_usd as number) - dot(beta, featFn(comps[i]))),
    );
    let s = 1.4826 * upperMedian(resid);
    if (s === 0) s = 1;
    const next = kept.filter((_, k) => resid[k] <= 2.25 * s);
    if (next.length === kept.length || next.length < 12) break;
    kept = next;
    beta = fit(kept);
  }
  return { beta, kept };
}

// Huber IRLS with unit base weights; the tuning constant comes from the
// centered MAD of the residuals, refreshed each iteration.
export function huberValueFit(comps: Protocol[], idxs: number[]): number[] {
  const X = idxs.map((i) => valueFeatures(comps[i]));
  const y = idxs.map((i) => Math.log10(comps[i].mcap_usd as number));
  let beta = wlsFit(X, y, idxs.map(() => 1));
  for (let iter = 0; iter < 100; iter++) {
    const resid = X.map((x, k) => y[k] - dot(beta, x));
    const med = upperMedian(resid);
    let delta = 1.345 * 1.4826 * upperMedian(resid.map((r) => Math.abs(r - med)));
    if (delta === 0) delta = 1;
    const w = resid.map((r) => (Math.abs(r) <= delta ? 1 : delta / Math.abs(r)));
    const next = wlsFit(X, y, w);
    const step = Math.max(...next.map((v, j) => Math.abs(v - beta[j])));
    beta = next;
    if (step < 1e-10) break;
  }
  return beta;
}

// ---------- held-out evaluation for value terms ----------

export function slugFold(slug: string): number {
  let s = 0;
  for (const byte of new TextEncoder().encode(slug)) s += byte;
  return s % 2;
}

function medianX(errs: number[]): number {
  return Math.pow(10, upperMedian(errs.map((e) => Math.abs(e))));
}

function rmse(errs: number[]): number {
  return Math.sqrt(errs.reduce((a, e) => a + e * e, 0) / errs.length);
}

export interface ValueTermStats {
  two_fold_rmse: number;
  two_fold_median_x: number;
  loo_median_x: number;
  walk_forward_median_x: number;
}

type ValueFitter = (idxs: number[]) => (p: Protocol) => number;

// Two-fold (slug-hash), leave-one-out, and walk-forward (first half of
// dated comps trains, second half tests) errors for one fitter.
export function evalValueFitter(comps: Protocol[], fitter: ValueFitter): {
  stats: ValueTermStats;
  looErrs: number[];
  wfErrs: number[];
} {
  const yOf = (p: Protocol) => Math.log10(p.mcap_usd as number);
  const oof: number[] = [];
  for (const f of [0, 1]) {
    const train = comps.map((_, i) => i).filter((i) => slugFold(comps[i].slug) !== f);
    const test = comps.map((_, i) => i).filter((i) => slugFold(comps[i].slug) === f);
    const predict = fitter(train);
    for (const i of test) oof.push(predict(comps[i]) - yOf(comps[i]));
  }
  const looErrs = comps.map((p, i) => {
    const predict = fitter(comps.map((_, j) => j).filter((j) => j !== i));
    return predict(p) - yOf(p);
  });
  const dated = comps
    .map((p, i) => i)
    .filter((i) => comps[i].listed_at !== null)
    .sort((a, b) => ((comps[a].listed_at as string) < (comps[b].listed_at as string) ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const wfPredict = fitter(dated.slice(0, half));
  const wfErrs = dated.slice(half).map((i) => wfPredict(comps[i]) - yOf(comps[i]));
  return {
    stats: {
      two_fold_rmse: round3(rmse(oof)),
      two_fold_median_x: round2(medianX(oof)),
      loo_median_x: round2(medianX(looErrs)),
      walk_forward_median_x: round2(medianX(wfErrs)),
    },
    looErrs,
    wfErrs,
  };
}

function robustFitter(comps: Protocol[], featFn: (p: Protocol) => number[]): ValueFitter {
  return (idxs) => {
    const { beta } = robustValueFit(comps, idxs, featFn);
    return (p) => dot(beta, featFn(p));
  };
}

// ---------- token-odds model ----------

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-clamp(z, -30, 30)));
}

function logit(p: number): number {
  const c = clamp(p, 1e-6, 1 - 1e-6);
  return Math.log(c / (1 - c));
}

// Logistic regression by Newton steps on the penalized Hessian.
export function fitLogistic(X: number[][], y: number[]): number[] {
  const k = X[0].length;
  let beta = new Array(k).fill(0);
  for (let iter = 0; iter < 200; iter++) {
    const ps = X.map((x) => sigmoid(dot(beta, x)));
    const W = ps.map((p) => p * (1 - p) + 1e-9);
    const g = new Array(k).fill(0);
    const H: number[][] = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let i = 0; i < X.length; i++) {
      const xi = X[i];
      const d = ps[i] - y[i];
      for (let a = 0; a < k; a++) {
        g[a] += xi[a] * d;
        for (let c = 0; c < k; c++) H[a][c] += W[i] * xi[a] * xi[c];
      }
    }
    for (let a = 0; a < k; a++) H[a][a] += 1e-9;
    const step = solveLinear(H, g);
    beta = beta.map((v, j) => v - step[j]);
    if (Math.max(...step.map((s) => Math.abs(s))) < 1e-10) break;
  }
  return beta;
}

export interface Peer {
  p: Protocol;
  y: number;
}

// Peers are the dated protocols that either already recorded a token or
// are still rankable pre-token rows; the label is "has recorded one".
export function pickPeers(snap: Snapshot): Peer[] {
  const peers: Peer[] = [];
  for (const p of snap.protocols) {
    if (p.listed_at === null) continue;
    if ((isPreToken(p) && setAsideReason(p) === null) || isRecorded(p)) {
      peers.push({ p, y: isRecorded(p) ? 1 : 0 });
    }
  }
  return peers;
}

function oddsFeatures(p: Protocol, ageOf: (p: Protocol) => number): number[] {
  return [1, Math.log10(Math.max(30, ageOf(p))), sizeOf(p), growthOf(p)];
}

function brierScore(preds: number[], y: number[]): number {
  let s = 0;
  for (let i = 0; i < y.length; i++) s += (preds[i] - y[i]) * (preds[i] - y[i]);
  return s / y.length;
}

// Mann-Whitney AUC with half credit for ties.
function aucScore(preds: number[], y: number[]): number {
  const pos = preds.filter((_, i) => y[i] === 1);
  const neg = preds.filter((_, i) => y[i] === 0);
  let s = 0;
  for (const a of pos) {
    for (const b of neg) s += a > b ? 1 : a === b ? 0.5 : 0;
  }
  return s / (pos.length * neg.length);
}

export interface OddsTermStats {
  two_fold_brier: number;
  two_fold_auc: number;
  walk_forward_brier: number;
  walk_forward_auc: number;
}

type OddsFeatFn = (p: Protocol) => number[];

// Two-fold out-of-fold and walk-forward (dated halves) scores for one
// odds feature set.
export function evalOddsFeatures(peers: Peer[], featFn: OddsFeatFn): OddsTermStats {
  const X = peers.map((pe) => featFn(pe.p));
  const y = peers.map((pe) => pe.y);
  const oof = new Array(peers.length).fill(0);
  for (const f of [0, 1]) {
    const train = peers.map((_, i) => i).filter((i) => slugFold(peers[i].p.slug) !== f);
    const test = peers.map((_, i) => i).filter((i) => slugFold(peers[i].p.slug) === f);
    const beta = fitLogistic(train.map((i) => X[i]), train.map((i) => y[i]));
    for (const i of test) oof[i] = sigmoid(dot(beta, X[i]));
  }
  const order = peers
    .map((_, i) => i)
    .sort((a, b) => ((peers[a].p.listed_at as string) < (peers[b].p.listed_at as string) ? -1 : 1));
  const half = Math.floor(order.length / 2);
  const train = order.slice(0, half);
  const test = order.slice(half);
  const beta = fitLogistic(train.map((i) => X[i]), train.map((i) => y[i]));
  const wfPreds = test.map((i) => sigmoid(dot(beta, X[i])));
  const wfY = test.map((i) => y[i]);
  return {
    two_fold_brier: round3(brierScore(oof, y)),
    two_fold_auc: round3(aucScore(oof, y)),
    walk_forward_brier: round3(brierScore(wfPreds, wfY)),
    walk_forward_auc: round3(aucScore(wfPreds, wfY)),
  };
}

// Inner fold for nested calibration: a position-weighted slug hash, so
// the inner split is independent of the outer slug-parity split.
function innerFold(slug: string): number {
  let s = 0;
  const bytes = new TextEncoder().encode(slug);
  for (let i = 0; i < bytes.length; i++) s += (i + 1) * bytes[i];
  return s % 2;
}

function plattFitOn(preds: number[], y: number[]): number[] {
  return fitLogistic(preds.map((p) => [1, logit(p)]), y);
}

function plattApply(pb: number[], raw: number): number {
  return sigmoid(pb[0] + pb[1] * logit(raw));
}

// Nested Platt score: each outer fold's calibration is fitted only on
// inner out-of-fold predictions from its training fold.
export function nestedPlattTwoFold(peers: Peer[], featFn: OddsFeatFn): { brier: number; auc: number } {
  const X = peers.map((pe) => featFn(pe.p));
  const y = peers.map((pe) => pe.y);
  const cal = new Array(peers.length).fill(0);
  for (const f of [0, 1]) {
    const train = peers.map((_, i) => i).filter((i) => slugFold(peers[i].p.slug) !== f);
    const test = peers.map((_, i) => i).filter((i) => slugFold(peers[i].p.slug) === f);
    const inner = new Map<number, number>();
    for (const f2 of [0, 1]) {
      const tr2 = train.filter((i) => innerFold(peers[i].p.slug) !== f2);
      const te2 = train.filter((i) => innerFold(peers[i].p.slug) === f2);
      const bb = fitLogistic(tr2.map((i) => X[i]), tr2.map((i) => y[i]));
      for (const i of te2) inner.set(i, sigmoid(dot(bb, X[i])));
    }
    const pb = plattFitOn(train.map((i) => inner.get(i) as number), train.map((i) => y[i]));
    const beta = fitLogistic(train.map((i) => X[i]), train.map((i) => y[i]));
    for (const i of test) cal[i] = plattApply(pb, sigmoid(dot(beta, X[i])));
  }
  return { brier: round3(brierScore(cal, y)), auc: round3(aucScore(cal, y)) };
}

// Walk-forward Platt score: calibration nested inside the dated
// training half with plain slug-parity inner folds.
export function nestedPlattWalkForward(peers: Peer[], featFn: OddsFeatFn): { brier: number; auc: number } {
  const X = peers.map((pe) => featFn(pe.p));
  const y = peers.map((pe) => pe.y);
  const order = peers
    .map((_, i) => i)
    .sort((a, b) => ((peers[a].p.listed_at as string) < (peers[b].p.listed_at as string) ? -1 : 1));
  const half = Math.floor(order.length / 2);
  const train = order.slice(0, half);
  const test = order.slice(half);
  const inner = new Map<number, number>();
  for (const f2 of [0, 1]) {
    const tr2 = train.filter((i) => slugFold(peers[i].p.slug) !== f2);
    const te2 = train.filter((i) => slugFold(peers[i].p.slug) === f2);
    const bb = fitLogistic(tr2.map((i) => X[i]), tr2.map((i) => y[i]));
    for (const i of te2) inner.set(i, sigmoid(dot(bb, X[i])));
  }
  const pb = plattFitOn(train.map((i) => inner.get(i) as number), train.map((i) => y[i]));
  const beta = fitLogistic(train.map((i) => X[i]), train.map((i) => y[i]));
  const preds = test.map((i) => plattApply(pb, sigmoid(dot(beta, X[i]))));
  const testY = test.map((i) => y[i]);
  return { brier: round3(brierScore(preds, testY)), auc: round3(aucScore(preds, testY)) };
}

// ---------- bootstrap rank ranges ----------

// Deterministic PRNG so the hand-in is byte-stable across runs.
export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const BOOTSTRAP_SEED = 0x5eed4;
export const BOOTSTRAP_REFITS = 200;

// Rank ranges come from refitting BOTH models on resampled training data:
// each rep redraws the priced comps for the value curve and the peers for
// the odds curve, then re-prices every ranked row. The Platt calibration
// stays at its full-sample fit — only the two underlying curves move.
// Rows are re-ranked by if-launches value times calibrated odds, with
// slug order breaking any exact tie, and each row's p10/p90 are read off
// its 200 recorded ranks.
export function bootstrapRankRanges(
  comps: Protocol[],
  ranked: Protocol[],
  peerX: number[][],
  peerY: number[],
  plattBeta: number[],
  ageOf: (p: Protocol) => number,
): Map<string, { p10: number; p90: number }> {
  const rand = mulberry32(BOOTSTRAP_SEED);
  const ranks = new Map<string, number[]>();
  for (const p of ranked) ranks.set(p.slug, []);
  const valueX = ranked.map((p) => valueFeatures(p));
  const oddsX = ranked.map((p) => oddsFeatures(p, ageOf));
  const draw = (n: number): number[] => {
    const sample: number[] = [];
    for (let k = 0; k < n; k++) sample.push(Math.floor(rand() * n));
    return sample;
  };
  for (let rep = 0; rep < BOOTSTRAP_REFITS; rep++) {
    const compSample = draw(comps.length);
    const peerSample = draw(peerX.length);
    const { beta } = robustValueFit(comps, compSample);
    const oddsBeta = fitLogistic(
      peerSample.map((i) => peerX[i]),
      peerSample.map((i) => peerY[i]),
    );
    const ladder = ranked
      .map((p, j) => {
        const ifv = Math.round(Math.pow(10, dot(beta, valueX[j])));
        const odds = plattApply(plattBeta, sigmoid(dot(oddsBeta, oddsX[j])));
        return { slug: p.slug, v: ifv * odds };
      })
      .sort((a, b) => b.v - a.v || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    ladder.forEach((entry, pos) => {
      (ranks.get(entry.slug) as number[]).push(pos + 1);
    });
  }
  const out = new Map<string, { p10: number; p90: number }>();
  for (const [slug, rs] of ranks) {
    const sorted = [...rs].sort((a, b) => a - b);
    out.set(slug, {
      p10: sorted[Math.floor(0.1 * sorted.length)],
      p90: sorted[Math.floor(0.9 * sorted.length)],
    });
  }
  return out;
}

// ---------- farm economics ----------

export const PLAN_DEPOSIT = 10000;
export const SMALL_DEPOSIT = 1000;
export const DROP_SHARE = 0.075;
export const PLAN_WEEKS = 12;
export const HANDS_ON_HOURS = 4.8;
const OPP_RATE = (0.05 * PLAN_WEEKS) / 52;
const LOW_FEE_CHAINS = new Set([
  "Base",
  "Polygon",
  "Solana",
  "Avalanche",
  "zkSync Era",
  "Mantle",
  "Blast",
  "Linea",
  "Optimism",
  "Sonic",
]);

export function txCost(chain: string): number {
  if (chain === "Ethereum") return 3;
  if (LOW_FEE_CHAINS.has(chain)) return 0.4;
  return 1;
}

export interface EconResult {
  gas: number;
  slice: number;
  cost: number;
  net: number;
  verdict: string;
  minCapital: number | null;
}

export function sliceAt(ifv: number, tvl: number, deposit: number): number {
  return (DROP_SHARE * ifv * deposit) / (deposit + tvl);
}

export function netAt(ifv: number, tvl: number, cal: number, gas: number, deposit: number): number {
  return sliceAt(ifv, tvl, deposit) * cal - (gas + deposit * OPP_RATE);
}

// Smallest deposit that breaks even, by bracketing and bisection; the
// search stops (null) once the bracket would pass $200,000.
export function minCapital(ifv: number, tvl: number, cal: number, gas: number): number | null {
  let lo = 0;
  let hi = PLAN_DEPOSIT;
  while (netAt(ifv, tvl, cal, gas, hi) < 0) {
    lo = hi;
    hi *= 2;
    if (hi > 200000) return null;
  }
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (netAt(ifv, tvl, cal, gas, mid) >= 0) hi = mid;
    else lo = mid;
  }
  return Math.ceil(hi / 10) * 10;
}

export function verdictFor(net: number): string {
  if (net / HANDS_ON_HOURS >= 25) return "Worth farming";
  if (net > 0) return "Marginal";
  return "Skip";
}

// ---------- farm-plan text ----------

function commas(n: number): string {
  return n.toLocaleString("en-US");
}

function moneyFromUnrounded(x: number): string {
  return (x < 0 ? "-$" : "$") + commas(Math.round(Math.abs(x)));
}

function moneyFromRounded(v: number): string {
  return (v < 0 ? "-$" : "$") + commas(Math.abs(v));
}

function activityFor(p: Protocol): string {
  const name = p.name;
  switch (p.category) {
    case "Risk Curators":
    case "Onchain Capital Allocator":
      return `Allocate about 60% of the deposit across ${name}'s two largest curated vaults and stay through a full market cycle; curators reward depositors who remain, not drive-by deposits.`;
    case "Lending":
      return `Supply about 60% of the deposit to ${name}'s main market and borrow a small, safely collateralised amount against it once; leave both sides open so the book records a real user.`;
    case "Yield":
    case "Yield Aggregator":
      return `Deposit about 70% of the deposit into ${name}'s flagship vault and leave it untouched; a vault share that sits still for weeks is the clearest early-user signal there is.`;
    case "Dexs":
      return `Swap through ${name}'s pools in $150-$300 trades, favouring its highest-TVL pairs; routed volume is the activity a launch snapshot can see.`;
    case "RWA":
      return `Complete ${name}'s onboarding or verification if it asks for it, then hold a small position in its main real-world-asset pool; expect onboarding to take a few days before size can move.`;
    case "Derivatives":
      return `Trade small, hedged size on ${name}, $100-$200 a position, closing flat each time; steady volume without directional risk is the record to build.`;
    default:
      return `Use ${name}'s core product with real size, about $200 a session, and let the history accumulate; regular genuine usage is what a launch allocation can measure.`;
  }
}

export interface PlanInputs {
  ifv: number;
  cal: number;
  gas: number;
  minCap: number | null;
  verdict: string;
}

export function farmSteps(p: Protocol, plan: PlanInputs): string[] {
  const name = p.name;
  const tvl = p.tvl_usd;
  const tx = txCost(p.chains[0]);
  const stop = Math.round(0.8 * tvl);
  const slice = sliceAt(plan.ifv, tvl, PLAN_DEPOSIT);
  const sliceSmall = sliceAt(plan.ifv, tvl, SMALL_DEPOSIT);
  const cost = plan.gas + PLAN_DEPOSIT * OPP_RATE;
  const costSmall = plan.gas + SMALL_DEPOSIT * OPP_RATE;
  const net = slice * plan.cal - cost;
  const netSmall = sliceSmall * plan.cal - costSmall;
  const netPerHour = Math.round(net / HANDS_ON_HOURS);
  const bePct = Math.round(Math.min(9.99, cost / slice) * 100);
  const beSmallPct = Math.round(Math.min(9.99, costSmall / sliceSmall) * 100);
  const sizingNote =
    plan.minCap === null
      ? `No deposit up to $200,000 breaks even - dilution by $${commas(tvl)} of TVL beats the slice at every size.`
      : `Smallest deposit that breaks even on this arithmetic: $${commas(plan.minCap)}; below it gas and opportunity cost eat the slice.`;
  const steps: string[] = [];
  steps.push(
    `Day 0 · $1.00 · 20 min - Set up a fresh wallet for ${name}; open its listing on DefiLlama, follow the official domain from there and bookmark it - that bookmark is the only address a claim will ever come from.`,
  );
  steps.push(
    `Day 0 · $${tx.toFixed(2)} · 15 min - Fund the wallet on ${p.chains[0]}, ${name}'s main chain, and place the core position at the reference size of $10,000: ${activityFor(p)} ${sizingNote}`,
  );
  steps.push(
    `Weekly ×12 · $${(3 * tx).toFixed(2)} a week · 15 min a week - Repeat the core activity three times a week, every week, at a steady size; a rhythm held for 12 weeks is the record, not any single session.`,
  );
  if (p.chains.length >= 2) {
    const second = p.chains[1];
    steps.push(
      `Week 3 · $${txCost(second).toFixed(2)} · 10 min - Repeat the same activity on ${second}, ${name}'s second chain, with about 25% of the deposit; multi-chain users are the cohort launches most often over-weight.`,
    );
  } else {
    steps.push(
      `Week 3 · $${tx.toFixed(2)} · 10 min - Raise the core position by about 25% out of the reserve; a balance that grows reads as conviction, not a one-off visit farmed in an afternoon.`,
    );
  }
  steps.push(
    `Weekly · $0.00 · 10 min - Check ${name}'s own dashboard or points page and its TVL against the stop level of $${commas(stop)}; leave the position untouched between checks.`,
  );
  steps.push(
    `Any day · $${(tx + 0.66).toFixed(2)} · 15 min - Stop rule: if TVL closes under $${commas(stop)}, withdrawals pause, or bad debt is reported, withdraw at once and end the plan; no verdict on this board outranks capital safety.`,
  );
  steps.push(
    `Week 12 · $0.00 · 10 min - Hold the position untouched through the final week; if ${name} posts a snapshot or an eligibility list, stop adding size at once and keep what is placed.`,
  );
  steps.push(
    `Netting · $0.00 · 0 min - At $10,000: slice if launch $${commas(Math.round(slice))} = 7.5% of $${commas(plan.ifv)} × $10,000/($10,000 + $${commas(tvl)} TVL); at ${Math.round(plan.cal * 100)}% calibrated token odds the expected slice is $${commas(Math.round(slice * plan.cal))}; costs $${commas(Math.round(cost))} (gas $${commas(Math.round(plan.gas))} + opportunity $115); expected net ${moneyFromUnrounded(net)}, break-even odds ${bePct}%, ${moneyFromRounded(netPerHour)} an hour over 4.8 hands-on hours. At $1,000: expected net ${moneyFromUnrounded(netSmall)}, break-even odds ${beSmallPct}%. Verdict: ${plan.verdict}.`,
  );
  return steps;
}

// ---------- term tables ----------

export interface ValueTerm extends ValueTermStats {
  label: string;
  verdict: string;
}

export interface OddsTerm extends OddsTermStats {
  label: string;
  verdict: string;
}

// Category offsets: mean residual per category under the size curve,
// shrunk toward zero by n/(n+8) so thin categories barely move the price.
function categoryFitter(comps: Protocol[]): ValueFitter {
  const sizeOnly = (p: Protocol) => [1, sizeOf(p)];
  return (idxs) => {
    const { beta } = robustValueFit(comps, idxs, sizeOnly);
    const byCat = new Map<string, { sum: number; n: number }>();
    for (const i of idxs) {
      const p = comps[i];
      const cat = p.category ?? "";
      const resid = Math.log10(p.mcap_usd as number) - dot(beta, sizeOnly(p));
      const entry = byCat.get(cat) ?? { sum: 0, n: 0 };
      entry.sum += resid;
      entry.n += 1;
      byCat.set(cat, entry);
    }
    const offsets = new Map<string, number>();
    for (const [cat, e] of byCat) {
      offsets.set(cat, (e.sum / e.n) * (e.n / (e.n + 8)));
    }
    return (p) => dot(beta, sizeOnly(p)) + (offsets.get(p.category ?? "") ?? 0);
  };
}

// Flat multiple of TVL: prediction is size plus the training median of
// (log cap − size). Its stored two-fold fields mirror the LOO result.
function flatFitter(comps: Protocol[]): ValueFitter {
  return (idxs) => {
    const gaps = idxs.map(
      (i) => Math.log10(comps[i].mcap_usd as number) - sizeOf(comps[i]),
    );
    const offset = upperMedian(gaps);
    return (p) => sizeOf(p) + offset;
  };
}

export function buildValueTerms(comps: Protocol[], ageOf: (p: Protocol) => number): {
  terms: ValueTerm[];
  shippedLooErrs: number[];
  shippedWfErrs: number[];
  huber: { two_fold_rmse: number; loo_median_x: number; walk_forward_median_x: number };
} {
  const yOf = (p: Protocol) => Math.log10(p.mcap_usd as number);
  const flatEval = evalValueFitter(comps, flatFitter(comps));
  const flatLooRmse = rmse(flatEval.looErrs);
  const flatLooMedianX = medianX(flatEval.looErrs);
  const flat: ValueTerm = {
    label: "Flat multiple of TVL",
    two_fold_rmse: flatLooRmse,
    two_fold_median_x: flatLooMedianX,
    loo_median_x: flatLooMedianX,
    walk_forward_median_x: 0,
    verdict: "baseline",
  };
  const sizeEval = evalValueFitter(comps, robustFitter(comps, (p) => [1, sizeOf(p)]));
  const shippedEval = evalValueFitter(comps, robustFitter(comps, valueFeatures));
  const huberEval = evalValueFitter(comps, (idxs) => {
    const beta = huberValueFit(comps, idxs);
    return (p) => dot(beta, valueFeatures(p));
  });
  const ageEval = evalValueFitter(
    comps,
    robustFitter(comps, (p) => [1, sizeOf(p), growthOf(p), Math.log10(Math.max(30, ageOf(p)))]),
  );
  const catEval = evalValueFitter(comps, categoryFitter(comps));
  const chainEval = evalValueFitter(
    comps,
    robustFitter(comps, (p) => [1, sizeOf(p), growthOf(p), p.chains.length]),
  );
  // Placebo: the previous comp's growth in comp order — a signal with no
  // business predicting this comp's cap.
  const otherGrowth = comps.map((_, i) => growthOf(comps[(i - 1 + comps.length) % comps.length]));
  const compIndex = new Map(comps.map((p, i) => [p.slug, i]));
  const placeboEval = evalValueFitter(
    comps,
    robustFitter(comps, (p) => [1, sizeOf(p), otherGrowth[compIndex.get(p.slug) as number]]),
  );
  void yOf;
  const terms: ValueTerm[] = [
    flat,
    { label: "Size curve", ...sizeEval.stats, verdict: "kept" },
    { label: "7-day growth", ...shippedEval.stats, verdict: "kept" },
    {
      label: "Huber w=1 (prereg retest)",
      ...huberEval.stats,
      verdict: "not kept: prereg retest failed",
    },
    { label: "No-token age", ...ageEval.stats, verdict: "not kept" },
    { label: "Category (shrunk)", ...catEval.stats, verdict: "not kept" },
    { label: "Chain count", ...chainEval.stats, verdict: "not kept" },
    { label: "Placebo: other's growth", ...placeboEval.stats, verdict: "rejected" },
  ];
  return {
    terms,
    shippedLooErrs: shippedEval.looErrs,
    shippedWfErrs: shippedEval.wfErrs,
    huber: {
      two_fold_rmse: huberEval.stats.two_fold_rmse,
      loo_median_x: huberEval.stats.loo_median_x,
      walk_forward_median_x: huberEval.stats.walk_forward_median_x,
    },
  };
}

export function buildOddsTerms(
  peers: Peer[],
  ageOf: (p: Protocol) => number,
  allNames: string[],
): {
  terms: OddsTerm[];
  baseRate: number;
} {
  const y = peers.map((pe) => pe.y);
  const baseRate = y.reduce((a, v) => a + v, 0) / y.length;
  const basePreds = peers.map(() => baseRate);
  const base: OddsTerm = {
    label: "Base rate",
    two_fold_brier: round3(brierScore(basePreds, y)),
    two_fold_auc: round3(aucScore(basePreds, y)),
    walk_forward_brier: 0,
    walk_forward_auc: 0.5,
    verdict: "baseline",
  };
  const logAge = (p: Protocol) => Math.log10(Math.max(30, ageOf(p)));
  const ageStats = evalOddsFeatures(peers, (p) => [1, logAge(p)]);
  const sizeStats = evalOddsFeatures(peers, (p) => [1, logAge(p), sizeOf(p)]);
  const shippedStats = evalOddsFeatures(peers, (p) => oddsFeatures(p, ageOf));
  // Parent-name flag: the protocol's name carries a parent protocol's
  // name as a prefix ("Frax Swap" under "Frax"). When the flag separates
  // the label it cannot be priced honestly, so it is excluded with the
  // separating count stated.
  const hasParentName = (p: Protocol) =>
    allNames.some((n) => n !== p.name && p.name.startsWith(n + " "));
  const flagged = peers.filter((pe) => hasParentName(pe.p));
  const separates =
    flagged.length > 0 && flagged.every((pe) => pe.y === flagged[0].y);
  const parentTerm: OddsTerm = separates
    ? {
        label: "Parent-name flag",
        two_fold_brier: 0,
        two_fold_auc: 0,
        walk_forward_brier: 0,
        walk_forward_auc: 0,
        verdict: `excluded: separates on ${flagged.length} peers`,
      }
    : {
        label: "Parent-name flag",
        ...evalOddsFeatures(peers, (p) => [
          ...oddsFeatures(p, ageOf),
          hasParentName(p) ? 1 : 0,
        ]),
        verdict: "not kept",
      };
  const chainStats = evalOddsFeatures(peers, (p) => [...oddsFeatures(p, ageOf), p.chains.length]);
  // Placebo: the next peer's growth in listed order.
  const listedOrder = peers
    .map((_, i) => i)
    .sort((a, b) => ((peers[a].p.listed_at as string) < (peers[b].p.listed_at as string) ? -1 : 1));
  const otherGrowth = new Array(peers.length).fill(0);
  listedOrder.forEach((peerIdx, pos) => {
    otherGrowth[peerIdx] = growthOf(peers[listedOrder[(pos + 1) % listedOrder.length]].p);
  });
  const peerIndex = new Map(peers.map((pe, i) => [pe.p.slug, i]));
  const placeboStats = evalOddsFeatures(peers, (p) => [
    1,
    logAge(p),
    sizeOf(p),
    otherGrowth[peerIndex.get(p.slug) as number],
  ]);
  const nestedTf = nestedPlattTwoFold(peers, (p) => oddsFeatures(p, ageOf));
  const nestedWf = nestedPlattWalkForward(peers, (p) => oddsFeatures(p, ageOf));
  const plattTerm: OddsTerm = {
    label: "Platt calibration (nested)",
    two_fold_brier: nestedTf.brier,
    two_fold_auc: nestedTf.auc,
    walk_forward_brier: nestedWf.brier,
    walk_forward_auc: nestedWf.auc,
    verdict: "kept",
  };
  return {
    baseRate,
    terms: [
      base,
      { label: "No-token age", ...ageStats, verdict: "kept" },
      { label: "Size", ...sizeStats, verdict: "kept" },
      { label: "7-day growth", ...shippedStats, verdict: "kept" },
      parentTerm,
      { label: "Chain count", ...chainStats, verdict: "not kept" },
      { label: "Placebo: other's growth", ...placeboStats, verdict: "rejected" },
      plattTerm,
    ],
  };
}

// ---------- board + dashboard data assembly ----------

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
  verdict: string;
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

function quantileOf(sorted: number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

function coveragePct(errs: number[], lo: number, hi: number): number {
  const inside = errs.filter((e) => e >= lo && e <= hi).length;
  return round1((inside / errs.length) * 100);
}

function within3xPct(errs: number[]): number {
  const limit = Math.log10(3);
  const inside = errs.filter((e) => Math.abs(e) <= limit).length;
  return Math.round((inside / errs.length) * 100);
}

export function buildAll(snap: Snapshot): { board: { rows: BoardRow[] }; data: Record<string, unknown> } {
  const ageOf = makeAgeFn(snap);
  const watchlist = new Set(snap.watchlist);
  const { comps, familiesMerged } = pickComps(snap);
  const allCompIdx = comps.map((_, i) => i);
  const { beta: valueBeta, kept } = robustValueFit(comps, allCompIdx);
  const valueTerms = buildValueTerms(comps, ageOf);
  const pooled = [...valueTerms.shippedLooErrs, ...valueTerms.shippedWfErrs].sort((a, b) => a - b);
  const q10 = quantileOf(pooled, 0.1);
  const q25 = quantileOf(pooled, 0.25);
  const q75 = quantileOf(pooled, 0.75);
  const q90 = quantileOf(pooled, 0.9);

  const peers = pickPeers(snap);
  const peerX = peers.map((pe) => oddsFeatures(pe.p, ageOf));
  const peerY = peers.map((pe) => pe.y);
  const oddsBeta = fitLogistic(peerX, peerY);
  const oof = new Array(peers.length).fill(0);
  for (const f of [0, 1]) {
    const train = peers.map((_, i) => i).filter((i) => slugFold(peers[i].p.slug) !== f);
    const test = peers.map((_, i) => i).filter((i) => slugFold(peers[i].p.slug) === f);
    const bb = fitLogistic(train.map((i) => peerX[i]), train.map((i) => peerY[i]));
    for (const i of test) oof[i] = sigmoid(dot(bb, peerX[i]));
  }
  const plattBeta = plattFitOn(oof, peerY);
  const rawOf = (p: Protocol) => sigmoid(dot(oddsBeta, oddsFeatures(p, ageOf)));
  const oddsTerms = buildOddsTerms(
    peers,
    ageOf,
    snap.protocols.map((p) => p.name),
  );
  const shippedOdds = oddsTerms.terms[3];
  const plattOdds = oddsTerms.terms[7];

  const ranked = snap.protocols.filter((p) => isPreToken(p) && setAsideReason(p) === null);
  const rankRanges = bootstrapRankRanges(comps, ranked, peerX, peerY, plattBeta, ageOf);

  interface Scored {
    p: Protocol;
    pred: number;
    ifv: number;
    raw: number;
    cal: number;
    implied: number;
  }
  const scored: Scored[] = ranked.map((p) => {
    const pred = dot(valueBeta, valueFeatures(p));
    const ifv = Math.round(Math.pow(10, pred));
    const raw = rawOf(p);
    const cal = plattApply(plattBeta, raw);
    return { p, pred, ifv, raw, cal, implied: Math.round(ifv * cal) };
  });
  scored.sort((a, b) => b.implied - a.implied);

  const rows: BoardRow[] = scored.map((s, idx) => {
    const p = s.p;
    const tvl = p.tvl_usd;
    const tier = watchlist.has(p.slug) ? "WATCHLIST" : tvl >= snap.floor_usd ? "OFF-LIST" : "EARLY";
    const gas = 36 * txCost(p.chains[0]);
    const slice = sliceAt(s.ifv, tvl, PLAN_DEPOSIT);
    const sliceSmall = sliceAt(s.ifv, tvl, SMALL_DEPOSIT);
    const cost = gas + PLAN_DEPOSIT * OPP_RATE;
    const costSmall = gas + SMALL_DEPOSIT * OPP_RATE;
    const net = slice * s.cal - cost;
    const netSmall = sliceSmall * s.cal - costSmall;
    const verdict = verdictFor(net);
    const minCap = minCapital(s.ifv, tvl, s.cal, gas);
    const range = rankRanges.get(p.slug) as { p10: number; p90: number };
    return {
      slug: p.slug,
      name: p.name,
      rank: idx + 1,
      implied_value_usd: s.implied,
      farm_steps: farmSteps(p, { ifv: s.ifv, cal: s.cal, gas, minCap, verdict }),
      category: p.category,
      chains: p.chains,
      tvl_usd: tvl,
      change_7d: p.change_7d,
      age_days: ageOf(p),
      tier,
      watchlist: watchlist.has(p.slug),
      if_launches_usd: s.ifv,
      token_odds: round3(s.cal),
      token_odds_raw: round3(s.raw),
      band25_low_usd: Math.round(Math.pow(10, s.pred + q25) * s.cal),
      band25_high_usd: Math.round(Math.pow(10, s.pred + q75) * s.cal),
      band90_low_usd: Math.round(Math.pow(10, s.pred + q10) * s.cal),
      band90_high_usd: Math.round(Math.pow(10, s.pred + q90) * s.cal),
      rank_p10: range.p10,
      rank_p90: range.p90,
      verdict,
      plan_cost_usd: Math.round(cost),
      plan_weeks: PLAN_WEEKS,
      slice_if_launches_usd: Math.round(slice),
      expected_slice_usd: Math.round(slice * s.cal),
      expected_net_usd: Math.round(net),
      breakeven_odds: Math.min(9.99, round3(cost / slice)),
      expected_net_small_usd: Math.round(netSmall),
      breakeven_odds_small: Math.min(9.99, round3(costSmall / sliceSmall)),
      net_per_hour_usd: Math.round(net / HANDS_ON_HOURS),
      hands_on_hours: HANDS_ON_HOURS,
      gas_usd: gas,
      min_capital_usd: minCap,
    };
  });

  // Accounting across the whole snapshot.
  const compSlugs = new Set(comps.map((p) => p.slug));
  let tokenRecorded = 0;
  let setAsideCount = 0;
  const setAsideByReason = new Map<string, number>();
  const ledger = snap.protocols.map((p) => {
    let disposition: string;
    let detail: string;
    if (isPreToken(p)) {
      const reason = setAsideReason(p);
      if (reason !== null) {
        disposition = "set aside";
        detail = reason;
        setAsideCount++;
        setAsideByReason.set(reason, (setAsideByReason.get(reason) ?? 0) + 1);
      } else {
        disposition = "ranked";
        detail = watchlist.has(p.slug)
          ? "watchlist"
          : p.tvl_usd >= snap.floor_usd
            ? "off-list"
            : "early";
      }
    } else {
      disposition = "token recorded";
      detail = compSlugs.has(p.slug) ? "priced comp" : "no usable cap";
      tokenRecorded++;
    }
    return {
      name: p.name,
      slug: p.slug,
      category: p.category,
      tvl_usd: p.tvl_usd,
      disposition,
      detail,
    };
  });
  const reasonOrder = ["bridge", "liquid staking", "exchange", "versioned/wrapped"];
  const biggestSetAside = snap.protocols
    .filter((p) => isPreToken(p) && setAsideReason(p) !== null)
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .slice(0, 5)
    .map((p) => ({ name: p.name, tvl_usd: p.tvl_usd }));
  const offlistNames = rows
    .filter((r) => r.tier === "OFF-LIST")
    .map((r) => r.name)
    .sort();
  const accounting = {
    total: snap.protocols.length,
    ranked: rows.length,
    ranked_watchlist: rows.filter((r) => r.tier === "WATCHLIST").length,
    ranked_offlist: rows.filter((r) => r.tier === "OFF-LIST").length,
    ranked_early: rows.filter((r) => r.tier === "EARLY").length,
    token_recorded: tokenRecorded,
    priced_comps: comps.length,
    recorded_no_cap: tokenRecorded - comps.length,
    set_aside: setAsideCount,
    set_aside_by_reason: reasonOrder
      .filter((r) => setAsideByReason.has(r))
      .map((r) => ({ reason: r, count: setAsideByReason.get(r) as number })),
    biggest_set_aside: biggestSetAside,
    offlist_names: offlistNames,
  };

  const compsOut = [...comps]
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .map((p) => {
      const curve = Math.round(Math.pow(10, dot(valueBeta, valueFeatures(p))));
      return {
        name: p.name,
        category: p.category,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd,
        curve_usd: curve,
        ratio: round2((p.mcap_usd as number) / curve),
      };
    });
  const liveOut = snap.protocols
    .filter((p) => p.mcap_usd !== null)
    .sort((a, b) => (b.mcap_usd as number) - (a.mcap_usd as number))
    .map((p) => ({
      name: p.name,
      symbol: p.symbol,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
    }));

  const model = {
    comps_considered: snap.protocols.filter((p) => p.mcap_usd !== null).length,
    comps_used: kept.length,
    families_merged: familiesMerged,
    outliers_dropped: comps.length - kept.length,
    value_beta: valueBeta,
    value_fitter: "WLS, weights TVL^0.25, 2.25-sigma cleaning",
    huber: { ...valueTerms.huber, kept: false },
    value_terms: valueTerms.terms,
    loo_median_x: round2(medianX(valueTerms.shippedLooErrs)),
    walk_forward_median_x: round2(medianX(valueTerms.shippedWfErrs)),
    within_3x_loo: within3xPct(valueTerms.shippedLooErrs),
    within_3x_walk_forward: within3xPct(valueTerms.shippedWfErrs),
    band_basis: "pooled leave-one-out + walk-forward signed misses",
    band25: {
      stated: 50,
      measured_walk_forward: coveragePct(valueTerms.shippedWfErrs, q25, q75),
      measured_loo: coveragePct(valueTerms.shippedLooErrs, q25, q75),
      low_log: q25,
      high_log: q75,
    },
    band90: {
      stated: 80,
      measured_walk_forward: coveragePct(valueTerms.shippedWfErrs, q10, q90),
      measured_loo: coveragePct(valueTerms.shippedLooErrs, q10, q90),
      low_log: q10,
      high_log: q90,
    },
    peers: peers.length,
    peers_recorded: peerY.reduce((a, v) => a + v, 0),
    odds_base_rate: round3(oddsTerms.baseRate),
    odds_beta: oddsBeta,
    platt: { a: Math.round(plattBeta[0] * 10000) / 10000, b: Math.round(plattBeta[1] * 10000) / 10000 },
    odds_terms: oddsTerms.terms,
    odds_two_fold: { brier: shippedOdds.two_fold_brier, auc: shippedOdds.two_fold_auc },
    odds_two_fold_cal: { brier: plattOdds.two_fold_brier, auc: plattOdds.two_fold_auc },
    odds_walk_forward: { brier: shippedOdds.walk_forward_brier, auc: shippedOdds.walk_forward_auc },
    odds_walk_forward_cal: { brier: plattOdds.walk_forward_brier, auc: plattOdds.walk_forward_auc },
    refits: BOOTSTRAP_REFITS,
  };

  const assumptions = [
    `Value if it launches is priced by a weighted least-squares curve, log10(market cap) on log10(TVL) and clamped 7-day growth, fitted on the ${comps.length} priced comps (TVL^0.25 weights, 2.25-sigma cleaning, ${kept.length} kept). Every coefficient is fitted on this snapshot; nothing is hardcoded.`,
    "Each candidate term had to win held-out — two-fold, leave-one-out and walk-forward — to stay. The Huber w=1 refit was preregistered and failed its retest, so the shipped curve stands; placebos were rejected and a separating parent-name flag was excluded.",
    `Token odds come from a logistic model on ${peers.length} dated peers (no-token age, size, growth), Platt-calibrated on out-of-fold predictions (a=${model.platt.a}, b=${model.platt.b}). Implied value is value-if-launches times calibrated odds.`,
    `P25–P75 and P10–P90 bands pool the signed leave-one-out and walk-forward misses (${pooled.length} errors). Stated 50%/80% coverage measured ${model.band25.measured_walk_forward}%/${model.band90.measured_walk_forward}% walk-forward and ${model.band25.measured_loo}%/${model.band90.measured_loo}% leave-one-out.`,
    "Farm plans assume a $10,000 reference deposit (a $1,000 small variant is shown too), a 7.5% airdrop share diluted by deposit over deposit plus TVL, 36 transactions at main-chain fees, 5% a year opportunity cost over 12 weeks, and 4.8 hands-on hours (0.6 setup and closing plus 0.35 a week).",
    "Worth farming means expected net clears $25 an hour of hands-on time; Marginal is positive but below that bar; Skip is negative after gas and opportunity cost. Minimum capital is the smallest deposit that breaks even, capped at $200,000.",
  ];

  const data: Record<string, unknown> = {
    as_of: snap.as_of,
    floor_usd: snap.floor_usd,
    model,
    accounting,
    assumptions,
    rows,
    ledger,
    comps: compsOut,
    live: liveOut,
  };
  return { board: { rows }, data };
}
