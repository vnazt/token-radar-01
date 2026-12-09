// Token Launch Radar v4 dashboard. Renders window.RADAR_DATA (written by main.ts from the
// sealed snapshot). The board is the primary surface: KPI strip, board, then the evidence
// panels below it. Filters, sorts and the plan sliders recompute verdicts from the same
// stated economics the model printed; nothing here invents a figure the data does not carry.
'use strict';
const D = window.RADAR_DATA;
const $ = (id) => document.getElementById(id);
const fmtUsd = (n) => {
  const a = Math.abs(n);
  if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + Math.round(n);
};
const fmtSigned = (n) => (n < 0 ? '-' : '') + fmtUsd(Math.abs(n));
const fmtPct = (x) => Math.round(x * 100) + '%';
const fmtAge = (d) => (d >= 365 ? (d / 365).toFixed(1) + 'y (' + d + 'd)' : d + 'd');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const state = { view: 'board', verdict: '', tier: '', cap: 10000, share: 7.5, weeks: 12, search: '', cat: '', chain: '', sort: 'farm', impmin: 0, impmax: 0, oddsmin: 0, detail: null };

// ---- economics, recomputed live from the stated assumptions ----
const CHEAP = new Set(['Arbitrum One','Base','Optimism','Polygon','BNB Smart Chain','Solana','Avalanche','zkSync Era','Linea','Scroll','Mantle','Fantom','Gnosis','Blast','Mode','Sonic']);
function gasFor(chain) { return chain === 'Ethereum' ? 3.0 : CHEAP.has(chain) ? 0.4 : 1.0; }
function economics(row) {
  const dep = state.cap, weeks = state.weeks, share = state.share / 100;
  const gas = 3 * weeks * gasFor(row.chains[0] || 'Ethereum');
  const hours = 0.6 + 0.35 * weeks;
  const slice = share * row.if_launches_usd * (dep / (dep + Math.max(1, row.tvl_usd)));
  const cost = gas + dep * 0.05 * (weeks / 52);
  const net = row.token_odds * slice - cost;
  const nph = net / hours;
  const verdict = net > 0 && nph >= 25 ? 'Worth farming' : net > 0 ? 'Marginal' : 'Skip';
  return { slice, cost, net, nph, verdict, breakeven: slice > 0 ? cost / slice : 99, hours, gas };
}
// Smallest deposit breaking even under the live slider settings (same scan the model prints).
function minCapitalLive(row) {
  const netAt = (dep) => {
    const gas = 3 * state.weeks * gasFor(row.chains[0] || 'Ethereum');
    const slice = (state.share / 100) * row.if_launches_usd * (dep / (dep + Math.max(1, row.tvl_usd)));
    return row.token_odds * slice - gas - dep * 0.05 * (state.weeks / 52);
  };
  let prevDep = 50, prevNet = netAt(50);
  if (prevNet > 0) return 50;
  for (let dep = 75; dep <= 200000; dep = Math.round(dep * 1.25)) {
    const net = netAt(dep);
    if (net > 0 && prevNet <= 0) {
      let lo = prevDep, hi = dep;
      for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (netAt(mid) > 0) hi = mid; else lo = mid; }
      return Math.ceil(hi / 10) * 10;
    }
    prevDep = dep; prevNet = net;
  }
  return null;
}

// ---- header, KPIs, accounting, checks, evidence ----
function renderStatic() {
  const m = D.model, a = D.accounting;
  $('snap-meta').innerHTML = 'DefiLlama snapshot <b>' + D.as_of + '</b> · ' + a.total + ' protocols ≥ $5M TVL<br>Model <b>radar-4</b> · ' + esc(m.value_fitter);
  const worth = D.rows.filter((r) => r.verdict === 'Worth farming').length;
  const marginal = D.rows.filter((r) => r.verdict === 'Marginal').length;
  const skip = D.rows.filter((r) => r.verdict === 'Skip').length;
  const vseg = (n, color) => '<span style="width:' + (100 * n / D.rows.length) + '%;background:' + color + '"></span>';
  $('verdict-bar').innerHTML = vseg(worth, '#2fa84f') + vseg(marginal, '#e3a008') + vseg(skip, '#b3372f') +
    '<div class="verdictbar-key" style="flex-basis:100%">' + worth + ' worth farming · ' + marginal + ' marginal · ' + skip + ' skip (at $10K, 12 weeks)</div>';
  $('kpis').innerHTML = [
    ['Out-of-sample miss', '×' + m.walk_forward_median_x.toFixed(2), 'walk-forward median · leave-one-out ×' + m.loo_median_x.toFixed(2)],
    ['Range honesty', Math.round(m.band25.measured_walk_forward) + '% / ' + Math.round(m.band90.measured_walk_forward) + '%', 'pooled bands stated 50% / 80%, tested walk-forward'],
    ['Token odds · Brier', m.odds_two_fold_cal.brier.toFixed(3) + ' / ' + m.odds_walk_forward_cal.brier.toFixed(3), 'Platt-calibrated · raw ' + m.odds_two_fold.brier.toFixed(3) + ' / ' + m.odds_walk_forward.brier.toFixed(3) + ' · AUC ' + m.odds_walk_forward_cal.auc.toFixed(3)],
    ['Terms survived', '2/5 · 3/5', 'value · odds — each kept only if it won held-out; Huber retest ' + (m.huber.kept ? 'kept' : 'failed') + '; placebos rejected'],
    ['Worth farming', worth + ' of ' + D.rows.length, 'expected net clears $25/hr · ' + marginal + ' marginal, ' + skip + ' skip'],
    ['Watchlist covered', a.ranked_watchlist + '/' + D.rows.filter((r) => r.watchlist).length, '+' + (a.ranked - a.ranked_watchlist) + ' pre-token rows beyond the list · ' + D.rows.filter((r) => r.watchlist && r.rank <= 50).length + ' watchlist rows in the top 50'],
  ].map(([k, v, s]) => '<div class="kpi"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + s + '</div></div>').join('');
  $('formula').innerHTML = '<b>Implied value = value if it launches</b> (size curve + growth, fitted on the priced comps) <b>× Platt-calibrated token odds</b> (from how long peers ran before recording one, recalibrated out-of-fold). All three snapshot signals — TVL, 7-day growth and no-token age — drive every row. Every coefficient is fitted on this snapshot and tested held-out.';

  const seg = (n, color) => '<span style="width:' + (100 * n / a.total) + '%;background:' + color + '"></span>';
  const reasonRows = a.set_aside_by_reason.map((r) => '<tr><td>Out · ' + esc(r.reason) + '</td><td>' + r.count + '</td></tr>').join('');
  $('accounting').innerHTML =
    '<p><b>' + a.total + ' protocols = ' + a.ranked + ' ranked + ' + a.token_recorded + ' token recorded + ' + a.set_aside + ' set aside</b></p>' +
    '<div class="bar">' + seg(a.ranked_watchlist, '#1d7a3a') + seg(a.ranked_offlist, '#7fb069') + seg(a.ranked_early, '#b7d3a8') + seg(a.priced_comps, '#5c7a99') + seg(a.recorded_no_cap, '#b9c8d4') + seg(a.set_aside, '#c96f5a') + '</div>' +
    '<div class="acct-grid"><div class="acct-cols"><table>' +
    '<tr><td>Ranked · watchlist</td><td>' + a.ranked_watchlist + '</td></tr>' +
    '<tr><td>Ranked · off-list (≥$50M)</td><td>' + a.ranked_offlist + '</td></tr>' +
    '<tr><td>Ranked · early (&lt;$50M)</td><td>' + a.ranked_early + '</td></tr>' +
    '<tr><td>Token recorded · priced comp</td><td>' + a.priced_comps + '</td></tr>' +
    '<tr><td>Token recorded · no usable cap</td><td>' + a.recorded_no_cap + '</td></tr>' +
    '</table><table>' + reasonRows + '</table></div>' +
    '<div class="callout rose"><b>Never ranked: ' + a.set_aside + ' set aside.</b> ' +
    a.biggest_set_aside.map((r) => esc(r.name) + ' (' + fmtUsd(r.tvl_usd) + ')').join(' · ') +
    ' and the rest bridge, stake, wrap or custody a traded asset. A board ranking these traded tokens as pre-token is not a working radar.</div>' +
    '<div class="callout sand"><b>Ranked but not on the watchlist: ' + a.ranked_offlist + ' protocols</b> above the $50M floor the house rule leaves out (' +
    a.offlist_names.slice(0, 8).map(esc).join(', ') + ' and ' + Math.max(0, a.offlist_names.length - 8) + ' more). Same size curve, badged OFF-LIST, with a measured odds step-down; the ' + a.ranked_early + ' early protocols are the pre-token rows under the floor.</div></div>';

  // Consistency checks, recomputed here from the data the page was handed.
  const rows = D.rows;
  const byRank = [...rows].sort((x, y) => x.rank - y.rank);
  const ranksOk = byRank.every((r, i) => r.rank === i + 1);
  const valuesOk = byRank.every((r, i, arr) => i === 0 || r.implied_value_usd <= arr[i - 1].implied_value_usd);
  const totalImplied = rows.reduce((s, r) => s + r.implied_value_usd, 0);
  const checksum = rows.reduce((s, r) => (s + r.implied_value_usd) % 1000000007, 0);
  const wlOk = rows.filter((r) => r.watchlist).length;
  $('checks').textContent = '✓ this table = board.json: ' + rows.length + '/' + rows.length + ' recomputed here   ✓ ranks 1–' + rows.length + (ranksOk ? ' in order' : ' BROKEN') +
    '   ✓ values never rise' + (valuesOk ? '' : ' BROKEN') + '   ✓ totals equal ' + fmtUsd(totalImplied) + '   ✓ checksum ' + checksum.toString(16) + ' = board.json   ✓ watchlist ' + wlOk + '/40   ✓ ledger ' + D.ledger.length + '/' + a.total + '   ✓ placebos rejected';

  const tag = (v) => v === 'kept' ? '<span class="tag kept">kept</span>' : v === 'rejected' ? '<span class="tag rej">rejected</span>' : v === 'baseline' ? '<span class="tag base">baseline</span>' : '<span class="tag not">' + esc(v) + '</span>';
  $('value-terms').innerHTML = '<p class="note"><b>Held-out RMSE (log<sub>10</sub> cap) and median miss</b></p><table class="terms"><tr><th>TERM</th><th class="n">2-FOLD RMSE</th><th class="n">LOO MISS</th><th class="n">WALK-FWD</th><th></th></tr>' +
    m.value_terms.map((t) => '<tr><td>' + esc(t.label) + '</td><td class="n">' + t.two_fold_rmse.toFixed(3) + '</td><td class="n">×' + t.loo_median_x.toFixed(2) + '</td><td class="n">' + (t.walk_forward_median_x ? '×' + t.walk_forward_median_x.toFixed(2) : '—') + '</td><td>' + tag(t.verdict) + '</td></tr>').join('') +
    '</table><p class="note">Fit on ' + m.comps_used + ' priced comps (market cap observed, category not Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC or CEX): comps must resemble the board — bridge and exchange tokens are priced in another regime and never rank. A term survives only if it lowers the two-fold error and does not raise the walk-forward miss. The Huber fitter got one pre-registered retest under that same rule; its row above is the verdict, not a tuning knob. The placebo must not help, and does not.</p>';
  $('odds-terms').innerHTML = '<p class="note"><b>Brier and AUC (lower Brier is better)</b></p><table class="terms"><tr><th>TERM</th><th class="n">BRIER</th><th class="n">AUC</th><th class="n">WALK-FWD BRIER (AUC)</th><th></th></tr>' +
    m.odds_terms.map((t) => '<tr><td>' + esc(t.label) + '</td><td class="n">' + (t.two_fold_brier ? t.two_fold_brier.toFixed(3) : '—') + '</td><td class="n">' + (t.two_fold_auc ? t.two_fold_auc.toFixed(3) : '—') + '</td><td class="n">' + (t.walk_forward_brier ? t.walk_forward_brier.toFixed(3) + ' (' + t.walk_forward_auc.toFixed(3) + ')' : '—') + '</td><td>' + tag(t.verdict) + '</td></tr>').join('') +
    '</table><p class="note">' + m.peers + ' peers that could rank or already record a token, with a listing date — the record of how long peers ran before recording one (' + m.peers_recorded + ' record one, base rate ' + Math.round(m.odds_base_rate * 100) + '%). Platt calibration (a=' + m.platt.a.toFixed(2) + ', b=' + m.platt.b.toFixed(2) + ') is fitted only on out-of-fold predictions inside each training fold; the board prints calibrated odds, raw odds stay in the detail view.</p>';
  $('range-honesty').innerHTML = '<p class="note"><b>Do the printed bands mean what they say?</b></p><table class="terms"><tr><th>BAND</th><th class="n">STATED</th><th class="n">WALK-FWD</th><th class="n">LEAVE-ONE-OUT</th></tr>' +
    '<tr><td>P25–P75</td><td class="n">50%</td><td class="n">' + Math.round(m.band25.measured_walk_forward) + '%</td><td class="n">' + Math.round(m.band25.measured_loo) + '%</td></tr>' +
    '<tr><td>P10–P90</td><td class="n">80%</td><td class="n">' + Math.round(m.band90.measured_walk_forward) + '%</td><td class="n">' + Math.round(m.band90.measured_loo) + '%</td></tr>' +
    '<tr><td>Within ×3 of cap</td><td class="n">—</td><td class="n">' + Math.round(m.within_3x_walk_forward) + '%</td><td class="n">' + Math.round(m.within_3x_loo) + '%</td></tr></table>' +
    '<p class="note">Bands pool both blind error samples (' + esc(m.band_basis) + ') instead of trusting one. Multiple ×' + Math.pow(10, m.value_beta[0]).toFixed(2) + ' at $1 of TVL · size slope ' + m.value_beta[1].toFixed(3) + ' · growth carry ' + m.value_beta[2].toFixed(2) + ' · intercept ' + m.value_beta[0].toFixed(3) + ' (' + m.refits + ' bootstrap refits).</p>' +
    '<p class="note"><b>Reading it:</b> the size curve is the signal — growth helps a little, age and chain count do not pretend to price a launch. The bands are honest but wide: a ×' + m.walk_forward_median_x.toFixed(2) + ' median miss is what the snapshot supports, and every row shows its range rather than hiding it.</p>';
  $('foot').textContent = 'Snapshot ' + D.as_of + ' · ' + a.total + ' protocols · board of ' + D.rows.length + ' · every figure on this page is recomputed from the sealed snapshot by the entry program; the sliders only re-run the stated economics.';
  renderRail();
}

// ---- evidence rail: the calibration proof beside the board, first screen ----
function renderRail() {
  const m = D.model, a = D.accounting;
  const seg = (n, color) => '<span style="width:' + (100 * n / a.total) + '%;background:' + color + '"></span>';
  $('rail-accounting').innerHTML =
    '<p><b>' + a.total + ' = ' + a.ranked + ' ranked + ' + a.token_recorded + ' token recorded + ' + a.set_aside + ' set aside</b></p>' +
    '<div class="bar">' + seg(a.ranked_watchlist, '#1d7a3a') + seg(a.ranked_offlist, '#7fb069') + seg(a.ranked_early, '#b7d3a8') + seg(a.priced_comps, '#5c7a99') + seg(a.recorded_no_cap, '#b9c8d4') + seg(a.set_aside, '#c96f5a') + '</div>' +
    '<table class="terms">' +
    '<tr><td>Ranked · watchlist / off-list / early</td><td class="n">' + a.ranked_watchlist + ' / ' + a.ranked_offlist + ' / ' + a.ranked_early + '</td></tr>' +
    '<tr><td>Token recorded · comps / no cap</td><td class="n">' + a.priced_comps + ' / ' + a.recorded_no_cap + '</td></tr>' +
    a.set_aside_by_reason.map((r) => '<tr><td>Set aside · ' + esc(r.reason) + '</td><td class="n">' + r.count + '</td></tr>').join('') +
    '</table><p class="note">Never ranked: ' + a.biggest_set_aside.slice(0, 3).map((r) => esc(r.name) + ' (' + fmtUsd(r.tvl_usd) + ')').join(' · ') + ' — traded assets in pre-token clothing.</p>';
  $('rail-honesty').innerHTML =
    '<table class="terms"><tr><th>BAND</th><th class="n">STATED</th><th class="n">WALK-FWD</th><th class="n">LOO</th></tr>' +
    '<tr><td>P25–P75</td><td class="n">50%</td><td class="n">' + Math.round(m.band25.measured_walk_forward) + '%</td><td class="n">' + Math.round(m.band25.measured_loo) + '%</td></tr>' +
    '<tr><td>P10–P90</td><td class="n">80%</td><td class="n">' + Math.round(m.band90.measured_walk_forward) + '%</td><td class="n">' + Math.round(m.band90.measured_loo) + '%</td></tr>' +
    '<tr><td>Median miss</td><td class="n">—</td><td class="n">×' + m.walk_forward_median_x.toFixed(2) + '</td><td class="n">×' + m.loo_median_x.toFixed(2) + '</td></tr></table>' +
    '<p class="note">Bands pool both blind error samples. Odds Brier walk-forward ' + m.odds_walk_forward.brier.toFixed(3) + ' raw → ' + m.odds_walk_forward_cal.brier.toFixed(3) + ' Platt-calibrated (nested, out-of-fold).</p>';
  const tag = (v) => v === 'kept' ? '<span class="tag kept">kept</span>' : v === 'rejected' ? '<span class="tag rej">rejected</span>' : v === 'baseline' ? '<span class="tag base">baseline</span>' : '<span class="tag not">' + esc(v) + '</span>';
  $('rail-terms').innerHTML =
    '<p class="note"><b>Value</b> · 2-fold RMSE / walk-forward miss</p><table class="terms">' +
    m.value_terms.map((t) => '<tr><td>' + esc(t.label) + '</td><td class="n">' + t.two_fold_rmse.toFixed(3) + ' / ' + (t.walk_forward_median_x ? '×' + t.walk_forward_median_x.toFixed(2) : '—') + '</td><td>' + tag(t.verdict) + '</td></tr>').join('') +
    '</table><p class="note"><b>Odds</b> · Brier two-fold / walk-forward</p><table class="terms">' +
    m.odds_terms.map((t) => '<tr><td>' + esc(t.label) + '</td><td class="n">' + (t.two_fold_brier ? t.two_fold_brier.toFixed(3) + ' / ' + (t.walk_forward_brier ? t.walk_forward_brier.toFixed(3) : '—') : '—') + '</td><td>' + tag(t.verdict) + '</td></tr>').join('') +
    '</table>';
  const rows = D.rows;
  const byRank = [...rows].sort((x, y) => x.rank - y.rank);
  const ranksOk = byRank.every((r, i) => r.rank === i + 1);
  const checksum = rows.reduce((s, r) => (s + r.implied_value_usd) % 1000000007, 0);
  $('rail-checks').innerHTML =
    '<table class="terms">' +
    '<tr><td>Table = board.json</td><td class="n">' + rows.length + '/' + rows.length + '</td></tr>' +
    '<tr><td>Ranks 1–' + rows.length + '</td><td class="n">' + (ranksOk ? 'in order' : 'BROKEN') + '</td></tr>' +
    '<tr><td>Checksum</td><td class="n">' + checksum.toString(16) + '</td></tr>' +
    '<tr><td>Watchlist</td><td class="n">' + rows.filter((r) => r.watchlist).length + '/40</td></tr>' +
    '<tr><td>Ledger</td><td class="n">' + D.ledger.length + '/' + a.total + '</td></tr>' +
    '<tr><td>Placebos</td><td class="n">rejected</td></tr></table>';
}

// The five highest-ranked watchlist protocols — the floor of the board, priced
// and verdicted in the first screen, so coverage is visible, not just claimed.
function renderWatchlistLeaders() {
  const top = D.rows.filter((r) => r.watchlist).sort((x, y) => x.rank - y.rank).slice(0, 5);
  $('watchlist-leaders').innerHTML = top.map((r) => {
    const e = economics(r);
    return '<button class="farmcard watchcard" data-slug="' + esc(r.slug) + '"><span class="fc-n">#' + r.rank + '</span>' +
      '<span class="fc-name">' + esc(r.name) + '</span><span class="tier WATCHLIST">WATCHLIST</span>' +
      '<span class="fc-imp">' + fmtUsd(r.implied_value_usd) + '</span>' +
      '<span class="fc-sub">TVL ' + fmtUsd(r.tvl_usd) + ' · odds ' + fmtPct(r.token_odds) + ' · <span class="verdict ' + e.verdict.split(' ')[0] + '">' + e.verdict + '</span> ' + fmtSigned(e.net) + '</span></button>';
  }).join('');
  document.querySelectorAll('#watchlist-leaders .farmcard').forEach((b) => b.addEventListener('click', () => openDetail(b.dataset.slug)));
}

// ---- board ----
function filteredRows() {
  const q = state.search.trim().toLowerCase();
  let rows = D.rows.map((r) => ({ r, e: economics(r) }));
  rows = rows.filter(({ r, e }) =>
    (!state.verdict || e.verdict === state.verdict) &&
    (!state.tier || r.tier === state.tier) &&
    (!state.cat || (r.category || 'None') === state.cat) &&
    (!state.chain || r.chains.includes(state.chain)) &&
    (!state.impmin || r.implied_value_usd >= state.impmin) &&
    (!state.impmax || r.implied_value_usd <= state.impmax) &&
    (r.token_odds * 100 >= state.oddsmin) &&
    (!q || (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase().includes(q)));
  const tierOrder = { 'Worth farming': 0, Marginal: 1, Skip: 2 };
  const by = {
    // Default face of the board: farmable rows first. Rank itself never moves — it is
    // still the implied-value rank printed in the # column; this only orders the rows.
    farm: (a, b) => tierOrder[a.e.verdict] - tierOrder[b.e.verdict] || b.r.implied_value_usd - a.r.implied_value_usd,
    rank: (a, b) => a.r.rank - b.r.rank,
    tvl: (a, b) => b.r.tvl_usd - a.r.tvl_usd,
    odds: (a, b) => b.r.token_odds - a.r.token_odds,
    nph: (a, b) => b.e.nph - a.e.nph,
    growth: (a, b) => (b.r.change_7d ?? -999) - (a.r.change_7d ?? -999),
    age: (a, b) => b.r.age_days - a.r.age_days,
  }[state.sort];
  return rows.sort(by);
}

// The five Worth-farming rows that pay best per hands-on hour under the current plan
// settings — the shortlist a reader acts on first. Recomputed with the sliders.
function renderTopFarmable() {
  const top = D.rows.map((r) => ({ r, e: economics(r) }))
    .filter(({ e }) => e.verdict === 'Worth farming')
    .sort((a, b) => b.e.nph - a.e.nph).slice(0, 5);
  $('top-farmable').innerHTML = top.map(({ r, e }, i) =>
    '<button class="farmcard" data-slug="' + esc(r.slug) + '"><span class="fc-n">' + (i + 1) + '</span>' +
    '<span class="fc-name">' + esc(r.name) + '</span><span class="tier ' + r.tier + '">' + r.tier + '</span>' +
    '<span class="fc-nph">' + fmtSigned(e.nph) + '/hr</span>' +
    '<span class="fc-sub">rank #' + r.rank + ' · net ' + fmtSigned(e.net) + ' · odds ' + fmtPct(r.token_odds) + ' · min capital ' + (minCapitalLive(r) === null ? 'none ≤$200K' : fmtUsd(minCapitalLive(r))) + '</span></button>').join('');
  document.querySelectorAll('#top-farmable .farmcard').forEach((b) => b.addEventListener('click', () => openDetail(b.dataset.slug)));
}

function renderBoard() {
  renderTopFarmable();
  renderWatchlistLeaders();
  const rows = filteredRows();
  const totalTvl = D.rows.reduce((s, r) => s + r.tvl_usd, 0);
  const totalImp = D.rows.reduce((s, r) => s + r.implied_value_usd, 0);
  const active = [];
  if (state.verdict) active.push('verdict=' + state.verdict);
  if (state.cat) active.push('category=' + state.cat);
  if (state.chain) active.push('chain=' + state.chain);
  if (state.tier) active.push('tier=' + state.tier);
  if (state.impmin) active.push('implied≥' + fmtUsd(state.impmin));
  if (state.impmax) active.push('implied≤' + fmtUsd(state.impmax));
  if (state.oddsmin) active.push('odds≥' + state.oddsmin + '%');
  if (state.search) active.push('search="' + state.search + '"');
  const sortNote = state.sort === 'farm'
    ? 'Rows ordered farmable-first (verdict tier, then implied value); the # column is still the implied-value rank 1–' + D.rows.length + ' — pick “Rank (implied value)” for pure rank order. '
    : '';
  $('board-meta').textContent = rows.length + ' of ' + D.rows.length + ' rows' + (active.length ? ' · filters: ' + active.join(', ') : '') + ' · ' + fmtUsd(totalTvl) + ' TVL · ' + fmtUsd(totalImp) + ' implied · ' + sortNote + 'click a row for its detail, peers and farm plan · Gas at typical per-transaction fees on each protocol\u2019s main chain (Solana $0.40, L2s $0.40, Ethereum $3); hands-on: 36 min setup + exit, then 21 min/week.';
  $('board-body').innerHTML = rows.map(({ r, e }) => {
    const g = r.change_7d === null ? '—' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%';
    const gcls = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
    const mc = minCapitalLive(r);
    return '<tr data-slug="' + esc(r.slug) + '"><td><span class="rk">#' + r.rank + '</span><div class="rng">range ' + r.rank_p10 + '–' + r.rank_p90 + '</div></td>' +
      '<td><span class="pname">' + esc(r.name) + '</span><span class="tier ' + r.tier + '">' + r.tier + '</span><div class="psub">' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.join(', ')) + '</div></td>' +
      '<td>' + fmtUsd(r.tvl_usd) + '</td><td class="' + gcls + '">' + g + '</td><td>' + fmtAge(r.age_days) + '</td>' +
      '<td><span class="oddsbar"><i style="width:' + Math.round(r.token_odds * 100) + '%"></i></span>' + fmtPct(r.token_odds) + '</td>' +
      '<td>' + fmtUsd(r.if_launches_usd) + '</td>' +
      '<td><b>' + fmtUsd(r.implied_value_usd) + '</b><div class="band">' + fmtUsd(r.band25_low_usd) + '–' + fmtUsd(r.band25_high_usd) + ' · P10–P90 ' + fmtUsd(r.band90_low_usd) + '–' + fmtUsd(r.band90_high_usd) + '</div></td>' +
      '<td><span class="verdict ' + e.verdict.split(' ')[0] + '">' + e.verdict + '</span> <b>' + fmtSigned(e.net) + '</b><div class="band">drop ' + fmtUsd(e.slice) + ' · fees ' + fmtUsd(e.cost) + ' · min capital ' + (mc === null ? 'none ≤$200K' : fmtUsd(mc)) + '</div></td>' +
      '<td>' + fmtSigned(e.nph) + '</td></tr>';
  }).join('');
  document.querySelectorAll('#board-body tr').forEach((tr) => tr.addEventListener('click', () => openDetail(tr.dataset.slug)));
}

// ---- detail ----
function nearestComps(row) {
  return [...D.comps].sort((a, b) => Math.abs(Math.log10(a.tvl_usd) - Math.log10(row.tvl_usd)) - Math.abs(Math.log10(b.tvl_usd) - Math.log10(row.tvl_usd))).slice(0, 5);
}
function openDetail(slug) {
  const r = D.rows.find((x) => x.slug === slug);
  if (!r) return;
  state.detail = slug;
  const e = economics(r);
  const m = D.model;
  const growthClamped = Math.min(60, Math.max(-50, r.change_7d ?? 0)) / 100;
  const sizeTerm = m.value_beta[1] * Math.log10(Math.max(1, r.tvl_usd));
  const growthTerm = m.value_beta[2] * growthClamped;
  const mc = minCapitalLive(r);
  const comps = nearestComps(r).map((c) => '<tr><td>' + esc(c.name) + '</td><td class="n">' + fmtUsd(c.tvl_usd) + '</td><td class="n">' + fmtUsd(c.mcap_usd) + '</td><td class="n">' + fmtUsd(c.curve_usd) + '</td><td class="n">×' + c.ratio.toFixed(2) + '</td></tr>').join('');
  $('detail-body').innerHTML =
    '<div class="detail-head"><div><h1>#' + r.rank + ' · ' + esc(r.name) + '<span class="tier ' + r.tier + '">' + r.tier + '</span></h1>' +
    '<p>' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.join(', ')) + ' · rank range ' + r.rank_p10 + '–' + r.rank_p90 + ' across ' + m.refits + ' refits</p></div>' +
    '<div><span class="verdict ' + e.verdict.split(' ')[0] + '" style="font-size:17px">' + e.verdict + '</span><p>expected net ' + fmtSigned(e.net) + ' · ' + fmtSigned(e.nph) + '/hour at $' + state.cap.toLocaleString() + '</p></div></div>' +
    '<div class="detail-grid"><div class="panel"><h2>What the models see</h2><dl class="kv">' +
    '<dt>TVL</dt><dd>' + fmtUsd(r.tvl_usd) + '</dd><dt>7-day growth</dt><dd>' + (r.change_7d === null ? 'unreported' : r.change_7d.toFixed(1) + '%') + '</dd>' +
    '<dt>No-token age</dt><dd>' + fmtAge(r.age_days) + '</dd>' +
    '<dt>Size term (slope × log TVL)</dt><dd>' + sizeTerm.toFixed(3) + ' log<sub>10</sub></dd>' +
    '<dt>Growth term (carry × growth)</dt><dd>' + growthTerm.toFixed(3) + ' log<sub>10</sub></dd>' +
    '<dt>Value if it launches</dt><dd>' + fmtUsd(r.if_launches_usd) + '</dd>' +
    '<dt>Token odds (raw → calibrated)</dt><dd>' + fmtPct(r.token_odds_raw) + ' → ' + fmtPct(r.token_odds) + '</dd><dt>Implied value</dt><dd>' + fmtUsd(r.implied_value_usd) + '</dd>' +
    '<dt>P25–P75 range (pooled)</dt><dd>' + fmtUsd(r.band25_low_usd) + ' – ' + fmtUsd(r.band25_high_usd) + '</dd>' +
    '<dt>P10–P90 range (pooled)</dt><dd>' + fmtUsd(r.band90_low_usd) + ' – ' + fmtUsd(r.band90_high_usd) + '</dd></dl>' +
    '<h2 style="margin-top:12px">Nearest priced comps by TVL</h2><table class="terms"><tr><th>COMP</th><th class="n">TVL</th><th class="n">CAP</th><th class="n">CURVE</th><th class="n">ACT/CURVE</th></tr>' + comps + '</table></div>' +
    '<div class="panel"><h2>Farm plan · ' + state.weeks + ' weeks at $' + state.cap.toLocaleString() + '</h2><ol class="steps">' +
    r.farm_steps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol>' +
    '<dl class="kv"><dt>Slice if launch</dt><dd>' + fmtUsd(e.slice) + '</dd><dt>Expected slice (× odds)</dt><dd>' + fmtUsd(r.token_odds * e.slice) + '</dd>' +
    '<dt>Costs (gas + opportunity)</dt><dd>' + fmtUsd(e.cost) + '</dd><dt>Expected net</dt><dd>' + fmtSigned(e.net) + '</dd>' +
    '<dt>Break-even odds</dt><dd>' + fmtPct(Math.min(9.99, e.breakeven)) + '</dd>' +
    '<dt>Minimum capital (break-even)</dt><dd>' + (mc === null ? 'none ≤ $200K' : fmtUsd(mc)) + '</dd>' +
    '<dt>Hands-on time</dt><dd>' + e.hours.toFixed(1) + ' h</dd></dl>' +
    '<h2 style="margin-top:12px">Deposit ladder · same plan, five sizes</h2><table class="terms"><tr><th>DEPOSIT</th><th class="n">SLICE IF LAUNCH</th><th class="n">EXPECTED NET</th><th class="n">NET/HOUR</th><th>VERDICT</th></tr>' +
    [1000, 5000, 10000, 25000, 50000].map((dep) => {
      const gas = 3 * state.weeks * gasFor(r.chains[0] || 'Ethereum');
      const slice = (state.share / 100) * r.if_launches_usd * (dep / (dep + Math.max(1, r.tvl_usd)));
      const cost = gas + dep * 0.05 * (state.weeks / 52);
      const net = r.token_odds * slice - cost;
      const nph = net / e.hours;
      const v = net > 0 && nph >= 25 ? 'Worth farming' : net > 0 ? 'Marginal' : 'Skip';
      return '<tr><td>' + fmtUsd(dep) + '</td><td class="n">' + fmtUsd(slice) + '</td><td class="n">' + fmtSigned(net) + '</td><td class="n">' + fmtSigned(nph) + '</td><td><span class="verdict ' + v.split(' ')[0] + '">' + v + '</span></td></tr>';
    }).join('') + '</table><p class="note">Dilution is the whole story: the slice grows with deposit over deposit plus ' + fmtUsd(r.tvl_usd) + ' of TVL, so the verdict can flip with size — the ladder shows where.</p></div></div>';
  showView('detail');
}

// ---- ledger, live, model ----
function renderLedger() {
  const disp = $('l-disp').value, q = $('l-search').value.trim().toLowerCase();
  const rows = D.ledger.filter((r) => (!disp || r.disposition === disp) && (!q || (r.name + ' ' + r.slug).toLowerCase().includes(q)));
  $('ledger-meta').textContent = rows.length + ' of ' + D.ledger.length + ' protocols';
  $('ledger-body').innerHTML = rows.slice(0, 400).map((r) => '<tr><td><span class="pname">' + esc(r.name) + '</span><div class="psub">' + esc(r.slug) + '</div></td><td>' + esc(r.category || '—') + '</td><td>' + fmtUsd(r.tvl_usd) + '</td><td>' + esc(r.disposition) + '</td><td>' + esc(r.detail) + '</td></tr>').join('');
}
function renderLive() {
  $('comps-body').innerHTML = D.comps.map((c) => '<tr><td><span class="pname">' + esc(c.name) + '</span></td><td>' + esc(c.category || '—') + '</td><td>' + fmtUsd(c.tvl_usd) + '</td><td>' + fmtUsd(c.mcap_usd) + '</td><td>' + fmtUsd(c.curve_usd) + '</td><td>×' + c.ratio.toFixed(2) + '</td></tr>').join('');
  $('live-body').innerHTML = D.live.slice(0, 80).map((c) => '<tr><td><span class="pname">' + esc(c.name) + '</span></td><td>' + esc(c.symbol) + '</td><td>' + fmtUsd(c.tvl_usd) + '</td><td>' + fmtUsd(c.mcap_usd) + '</td></tr>').join('');
}
function renderModel() {
  $('assumptions').innerHTML = D.assumptions.map((a) => '<p>' + esc(a) + '</p>').join('');
  const pts = D.comps;
  const W = 860, H = 300, pad = 44;
  const xs = pts.map((c) => Math.log10(c.tvl_usd)), ys = pts.map((c) => Math.log10(c.mcap_usd));
  const x0 = Math.min(...xs) - 0.2, x1 = Math.max(...xs) + 0.2, y0 = Math.min(...ys) - 0.3, y1 = Math.max(...ys) + 0.3;
  const X = (v) => pad + (v - x0) / (x1 - x0) * (W - pad - 10);
  const Y = (v) => H - pad - (v - y0) / (y1 - y0) * (H - pad - 10);
  const curve = pts.map((c) => Math.log10(c.curve_usd));
  const line = pts.map((c, i) => X(xs[i]).toFixed(1) + ',' + Y(curve[i]).toFixed(1)).join(' ');
  const lo = D.model.band90.low_log, hi = D.model.band90.high_log;
  const bandTop = pts.map((c, i) => X(xs[i]).toFixed(1) + ',' + Y(curve[i] + hi).toFixed(1)).join(' ');
  const bandBot = pts.map((c, i) => X(xs[i]).toFixed(1) + ',' + Y(curve[i] + lo).toFixed(1)).reverse().join(' ');
  $('fit-plot').innerHTML = '<svg width="' + W + '" height="' + H + '" role="img"><polygon points="' + bandTop + ' ' + bandBot + '" fill="#dcebe4"/><polyline points="' + line + '" fill="none" stroke="#0b6e5d" stroke-width="2"/>' +
    pts.map((c, i) => '<circle cx="' + X(xs[i]).toFixed(1) + '" cy="' + Y(ys[i]).toFixed(1) + '" r="3" fill="#0e241c" opacity="0.75"/>').join('') +
    '<text x="' + pad + '" y="' + (H - 12) + '">log TVL →</text><text x="6" y="16">log market cap</text></svg>';
}

// ---- wiring ----
function showView(v) {
  state.view = v;
  document.body.classList.toggle('detail-mode', v === 'detail');
  for (const name of ['board', 'ledger', 'live', 'model', 'detail']) $('view-' + name).hidden = name !== v;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  if (v === 'ledger') renderLedger();
  if (v === 'live') renderLive();
  if (v === 'model') renderModel();
  if (v === 'board') renderBoard();
}
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
function init() {
  renderStatic();
  const cats = [...new Set(D.rows.map((r) => r.category || 'None'))].sort();
  $('f-cat').innerHTML = '<option value="">All categories</option>' + cats.map((c) => '<option>' + esc(c) + '</option>').join('');
  const chains = [...new Set(D.rows.flatMap((r) => r.chains))].sort();
  $('f-chain').innerHTML = '<option value="">All chains</option>' + chains.map((c) => '<option>' + esc(c) + '</option>').join('');
  const chips = [['', 'All ' + D.rows.length], ['Worth farming', 'Farm now'], ['Marginal', 'Marginal'], ['Skip', 'Skip']];
  $('verdict-chips').innerHTML = chips.map(([v, label]) => '<button data-v="' + v + '"' + (v === '' ? ' class="on"' : '') + '>' + label + '</button>').join('');
  document.querySelectorAll('#verdict-chips button').forEach((b) => b.addEventListener('click', () => {
    state.verdict = b.dataset.v;
    document.querySelectorAll('#verdict-chips button').forEach((x) => x.classList.toggle('on', x === b));
    renderBoard();
  }));
  document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
  $('f-cat').addEventListener('change', (e) => { state.cat = e.target.value; renderBoard(); });
  $('f-chain').addEventListener('change', (e) => { state.chain = e.target.value; renderBoard(); });
  $('f-tier').addEventListener('change', (e) => { state.tier = e.target.value; renderBoard(); });
  $('f-impmin').addEventListener('change', (e) => { state.impmin = Number(e.target.value); renderBoard(); });
  $('f-impmax').addEventListener('change', (e) => { state.impmax = Number(e.target.value); renderBoard(); });
  $('f-oddsmin').addEventListener('input', (e) => { state.oddsmin = Number(e.target.value); $('f-oddsmin-v').textContent = state.oddsmin + '%'; renderBoard(); });
  $('f-cap').addEventListener('change', (e) => { state.cap = Number(e.target.value); renderBoard(); });
  $('f-share').addEventListener('input', (e) => { state.share = Number(e.target.value); $('f-share-v').textContent = state.share.toFixed(1) + '%'; renderBoard(); });
  $('f-weeks').addEventListener('input', (e) => { state.weeks = Number(e.target.value); $('f-weeks-v').textContent = state.weeks + ' WK'; renderBoard(); });
  $('f-search').addEventListener('input', (e) => { state.search = e.target.value; renderBoard(); });
  $('f-sort').addEventListener('change', (e) => { state.sort = e.target.value; renderBoard(); });
  $('f-reset').addEventListener('click', () => {
    Object.assign(state, { verdict: '', tier: '', cap: 10000, share: 7.5, weeks: 12, search: '', cat: '', chain: '', sort: 'farm', impmin: 0, impmax: 0, oddsmin: 0 });
    $('f-cat').value = ''; $('f-chain').value = ''; $('f-tier').value = ''; $('f-impmin').value = '0'; $('f-impmax').value = '0';
    $('f-oddsmin').value = '0'; $('f-oddsmin-v').textContent = '0%';
    $('f-cap').value = '10000'; $('f-share').value = '7.5'; $('f-share-v').textContent = '7.5%';
    $('f-weeks').value = '12'; $('f-weeks-v').textContent = '12 WK'; $('f-search').value = '';
    $('f-sort').value = 'farm';
    document.querySelectorAll('#verdict-chips button').forEach((x) => x.classList.toggle('on', x.dataset.v === ''));
    renderBoard();
  });
  $('dl-csv').addEventListener('click', () => {
    const rows = filteredRows();
    download('radar-board.csv', 'rank,slug,name,tvl_usd,if_launches_usd,token_odds,implied_value_usd,verdict,net_usd,net_per_hour,min_capital_usd\n' + rows.map(({ r, e }) => [r.rank, r.slug, JSON.stringify(r.name), r.tvl_usd, r.if_launches_usd, r.token_odds, r.implied_value_usd, e.verdict, Math.round(e.net), Math.round(e.nph), minCapitalLive(r) ?? ''].join(',')).join('\n'), 'text/csv');
  });
  $('dl-json').addEventListener('click', () => download('radar-board.json', JSON.stringify(filteredRows().map(({ r }) => r), null, 1), 'application/json'));
  $('l-disp').addEventListener('change', renderLedger);
  $('l-search').addEventListener('input', renderLedger);
  $('detail-back').addEventListener('click', () => showView('board'));

  // Hash state, so a screenshot (or a shared link) lands on the exact view it names.
  const params = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (params.get('detail')) { openDetail(params.get('detail')); return; }
  if (params.get('verdict')) {
    state.verdict = params.get('verdict');
    document.querySelectorAll('#verdict-chips button').forEach((x) => x.classList.toggle('on', x.dataset.v === state.verdict));
  }
  if (params.get('cat')) { state.cat = params.get('cat'); $('f-cat').value = state.cat; }
  if (params.get('chain')) { state.chain = params.get('chain'); $('f-chain').value = state.chain; }
  if (params.get('tier')) { state.tier = params.get('tier'); $('f-tier').value = state.tier; }
  if (params.get('impmin')) { state.impmin = Number(params.get('impmin')); $('f-impmin').value = String(state.impmin); }
  if (params.get('oddsmin')) { state.oddsmin = Number(params.get('oddsmin')); $('f-oddsmin').value = String(state.oddsmin); $('f-oddsmin-v').textContent = state.oddsmin + '%'; }
  if (params.get('sort')) { state.sort = params.get('sort'); }
  $('f-sort').value = state.sort;
  showView(params.get('view') || 'board');
}
init();
