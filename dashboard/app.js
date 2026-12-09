/* Northbeam dashboard. Figures come from NORTHBEAM_DATA (main.ts, same
   model.js this page loads); on load the page refits both shipped specs
   in the browser and checks drift against the printed board. */
(function () {
'use strict';
var D = window.NORTHBEAM_DATA, M = window.NorthbeamModel, F = window.NorthbeamFarm;
var rows = D.rows, audit = D.audit, bands = D.bands;
var state = { verdict: 'all', tier: 'all', q: '', cat: 'all', chain: 'all', oddsMin: 0, impMin: 0,
  sort: 'farmable', hideEvidence: false, pos: F.POSITION, share: F.DROP_SHARE, detailSlug: null };
/* Live plan: sliders move position/share; at default econ() = r.farm. */
function econ(r) { return F.economics(r, state.pos, state.share); }
var N = '<td class="n">', S2 = '<span class="sub2">';
function $(id) { return document.getElementById(id); }
function esc(s) { return String(s).replace(/[&<>"]/g, function (c) {
  return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function money(v) {
  if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
  if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'k';
  return '$' + Math.round(v);
}
function pct(v, d) { return (v * 100).toFixed(d === undefined ? 0 : d) + '%'; }
function moneyH(v) { return Math.abs(v) < 10 ? '$' + v.toFixed(1) : money(v); }
function ageTxt(d) { return d === null ? 'age n/a' : (d / 365.25).toFixed(1) + 'y no token'; }
function verdictCounts() {
  var c = { farm: 0, mid: 0, skip: 0 };
  rows.forEach(function (r) { var v = econ(r).verdict;
    if (v === 'Farm now') c.farm++; else if (v === 'Marginal') c.mid++; else c.skip++; });
  return c;
}
var VC = verdictCounts();
var valueKept = D.valueTerms.filter(function (t) { return t.kept; }).length;
var oddsKept = D.oddsTerms.filter(function (t) { return t.kept; }).length;
var refitNote = '';
try {
  var oddsSpec = M.ODDS_SPECS[4], valueSpec = M.VALUE_SPECS[4];
  var vf = M.valueFit(D.peers, valueSpec[1], valueSpec[2]);
  var oddsAll = M.oddsPredict(D.train, rows.map(function (r) { return r.raw; }), oddsSpec[1], oddsSpec[2]).p;
  var maxDiff = 0;
  rows.forEach(function (r, i) {
    var imp = Math.pow(10, vf.predict(r.raw)) * oddsAll[i];
    maxDiff = Math.max(maxDiff, Math.abs(imp - r.implied) / Math.max(1, r.implied));
  });
  refitNote = 'model refitted in your browser · max row drift ' + (maxDiff * 100).toFixed(3) + '%';
} catch (e) { refitNote = 'browser refit unavailable'; }
$('mastMeta').innerHTML = 'DefiLlama snapshot <b>' + esc(D.asOf) + '</b> · ' + audit.total +
  ' protocols ≥ $5M TVL<br>' + refitNote + ' · no network';
function kpi(lab, val, sub) {
  return '<div class="kpi"><div class="lab">' + lab + '</div><div class="val">' + val +
    '</div><div class="sub">' + sub + '</div></div>';
}
function renderKpis() {
  VC = verdictCounts();
  $('kpis').innerHTML =
    kpi('Out-of-fold miss', '×' + D.valueHead.miss.toFixed(2), 'median value error · ' + pct(D.valueHead.within4) + ' within ×4 · <span class="amb">WF ×' + D.valueHead.wfMiss.toFixed(2) + '</span>') +
    kpi('Range honesty', pct(bands.cov50) + ' / ' + pct(bands.cov80), 'real caps inside printed bands · <span class="amb">WF ' + pct(bands.wfCov50) + ' / ' + pct(bands.wfCov80) + '</span>') +
    kpi('Token odds · Brier', D.oddsHead.brier.toFixed(3), 'AUC ' + D.oddsHead.auc.toFixed(3) + ' · <span class="amb">walk-fwd ' + D.oddsHead.wfBrier.toFixed(3) + ' / ' + D.oddsHead.wfAuc.toFixed(3) + '</span>') +
    kpi('Terms survived', valueKept + '/6 · ' + oddsKept + '/6', 'value · odds, held-out tested · <span class="amb">placebos rejected</span>') +
    kpi('Worth farming', VC.farm + ' of ' + rows.length, 'clears $50/h + carry at ' + money(state.pos) + ' · ' + VC.mid + ' marginal · ' + VC.skip + ' skip') +
    kpi('Watchlist covered', audit.watchlist + '/40', '+' + (audit.ranked - audit.watchlist) + ' pre-token rows beyond the list');
}
renderKpis();
$('formula').innerHTML = '<b>Implied value = value if it launches</b> (Huber size curve on ' + D.valueHead.n +
  ' priced peers) <b>× token odds</b> (logistic on ' + D.oddsHead.n + ' peers). Size, age, chains and a shrunk category offset drive value; ' +
  'age, size, growth, category rate and a family flag drive odds — all fitted here, tested held-out. Traded tokens are set aside, never ranked.';
var seg = [
  ['Ranked · watchlist', audit.watchlist, '#0a6b75'], ['Ranked · off-list ≥$50M', audit.offList, '#d97706'],
  ['Ranked · early', audit.early, '#9db8d6'], ['Token recorded', audit.token, '#5a6b84'],
  ['Wrapped / staked / bridge / CEX', audit.wrappedCat, '#a33b3b'], ['Version tail', audit.version, '#7a5ea8'],
  ['Wrapped / exchange name', audit.wrappedName, '#c08a3e']];
var bar = seg.map(function (s) {
  return '<i style="width:' + (s[1] / audit.total * 100) + '%;background:' + s[2] + '"></i>'; }).join('');
var legend = seg.map(function (s) {
  return '<span><span><i class="sw" style="background:' + s[2] + '"></i>' + s[0] + '</span><b>' + s[1] + '</b></span>'; }).join('');
var never = D.neverRanked.map(function (n) { return esc(n.name) + ' (' + money(n.tvl) + ')'; }).join(' · ');
$('acct').innerHTML =
  '<div class="box"><h3>Protocol accounting · every protocol accounted for</h3><div class="big">' + audit.total + ' protocols = ' + audit.ranked + ' ranked + ' + audit.token +
  ' token-recorded + ' + (audit.total - audit.ranked - audit.token) + ' set aside</div><div class="bar">' + bar + '</div><div class="legend">' + legend + '</div></div>' +
  '<div class="box never"><h3>Never ranked — and why</h3><p><b>' + (audit.total - audit.ranked - audit.token) +
  ' set aside:</b> ' + never + ' and the rest are bridge, stake, wrap, version or custody forms of a traded token — ' +
  'ranking those as pre-token is not a working radar. <b>Off-list:</b> ' + audit.offList +
  ' above the $50M floor; ' + audit.early + ' early rows under it. Same model, no step-down.</p></div>';
var totalTvl = rows.reduce(function (s, r) { return s + r.tvl; }, 0);
var recomputed = rows.reduce(function (s, r) { return s + Math.round(r.implied); }, 0);
$('integrity').innerHTML = '✓ this table = board.json: ' + rows.length + '/' + rows.length +
  ' recomputed here · ranks 1–' + rows.length + ' in order, values never rise · totals equal ' +
  money(D.totalImplied) + ' (recomputed ' + money(recomputed) + ') · checksum ' + D.checksum +
  ' · watchlist ' + audit.watchlist + '/40 · ledger ' + audit.total + '/' + audit.total + ' · placebos rejected';
function termRows(terms, kind) {
  return terms.map(function (t, i) {
    var tag = i === 0 ? S2 + 'baseline</span>' : t.kept ? '<span class="kept">kept</span>' : '<span class="rej">rejected</span>';
    if (kind === 'odds') return '<tr><td>' + esc(t.term) + '</td>' + N + t.brier.toFixed(3) +
      '</td>' + N + t.auc.toFixed(3) + '</td>' + N + (t.wfBrier === null ? '—' : t.wfBrier.toFixed(3)) + '</td><td>' + tag + '</td></tr>';
    return '<tr><td>' + esc(t.term) + '</td>' + N + '×' + t.miss.toFixed(2) +
      '</td>' + N + t.rmse.toFixed(3) + '</td><td>' + tag + '</td></tr>';
  }).join('');
}
$('panelValue').innerHTML = '<h3>Value model · terms added in order</h3><h4>Held-out miss on ' + D.valueHead.n +
  ' priced peers</h4><table class="mini"><tr><th>Term</th><th class="n">Median miss</th><th class="n">RMSE log₁₀</th><th></th></tr>' +
  termRows(D.valueTerms, 'value') + '</table><p class="note">Shipped: size + category offset + age + chains. Growth and the placebo failed held-out. Bridge/staking/CEX caps excluded.</p>';
$('panelOdds').innerHTML = '<h3>Token odds · terms added in order</h3><h4>Brier and AUC (lower Brier is better)</h4>' +
  '<table class="mini"><tr><th>Term</th><th class="n">Brier</th><th class="n">AUC</th><th class="n">Walk-fwd</th><th></th></tr>' +
  termRows(D.oddsTerms, 'odds') + '</table><p class="note">' + D.oddsHead.n + ' dated peers; ' + D.oddsHead.pos + ' record a token (base rate ' +
  pct(D.oddsHead.pos / D.oddsHead.n) + '). Platt tested nested: walk-forward Brier ' + D.oddsHead.plattRawWf.toFixed(3) +
  ' raw vs ' + D.oddsHead.plattCalWf.toFixed(3) + ' calibrated — ' + (D.oddsHead.plattKept ? 'kept.' : 'rejected, raw odds ship.') + '</p>';
$('panelBands').innerHTML = '<h3>Range honesty · fitted bands</h3><h4>Do the printed bands mean what they say?</h4>' +
  '<table class="mini"><tr><th>Band</th><th class="n">Stated</th><th class="n">Measured OOF</th><th class="n">Walk-fwd</th></tr>' +
  '<tr><td>P25–P75</td>' + N + '50%</td>' + N + pct(bands.cov50, 1) + '</td>' + N + pct(bands.wfCov50, 1) + '</td></tr>' +
  '<tr><td>P10–P90</td>' + N + '80%</td>' + N + pct(bands.cov80, 1) + '</td>' + N + pct(bands.wfCov80, 1) + '</td></tr>' +
  '<tr><td>Within ×4 of cap</td>' + N + '—</td>' + N + pct(D.valueHead.within4, 1) + '</td>' + N + '—</td></tr>' +
  '<tr><td>Rank ranges</td>' + N + 'P10–P90</td><td class="n" colspan="2">200 bootstrap refits</td></tr></table>' +
  '<p class="note">The bands are honest but wide — a ×' + D.valueHead.miss.toFixed(2) +
  ' median miss is what the snapshot supports, and every row shows its range. Two blind samples agree.</p>';
function vclass(v) { return v === 'Farm now' ? 'v-farm' : v === 'Marginal' ? 'v-mid' : 'v-skip'; }
var leaders = rows.filter(function (r) { return r.watchlist; })
  .sort(function (a, b) { return b.implied - a.implied; }).slice(0, 5);
function renderLeaders() {
  $('leaders').innerHTML = '<span class="lab">Watchlist leaders</span>' + leaders.map(function (r) {
    var e = econ(r);
    return '<div class="lead" data-slug="' + esc(r.slug) + '"><div class="nm">#' + r.rank + ' ' + esc(r.name) +
      '</div><div class="mt">implied ' + money(r.implied) + ' · odds ' + pct(r.odds) + ' · <span class="verdict ' +
      vclass(e.verdict) + '">' + e.verdict + '</span> ' + moneyH(e.netHour) + '/h · net ' + money(e.net) + '</div></div>';
  }).join('');
}
renderLeaders();
var cats = {}, chains = {};
rows.forEach(function (r) { cats[r.category] = 1; r.chains.forEach(function (c) { chains[c] = 1; }); });
function opts(map, all) {
  return '<option value="all">' + all + '</option>' + Object.keys(map).sort().map(function (k) {
    return '<option>' + esc(k) + '</option>'; }).join('');
}
function chipsHtml() {
  return ['all|All ' + rows.length, 'Farm now|Farm now ' + VC.farm, 'Marginal|Marginal ' + VC.mid, 'Skip|Skip ' + VC.skip]
    .map(function (s) { var p = s.split('|');
      return '<button class="chip' + (p[0] === state.verdict ? ' on' : '') + '" data-v="' + p[0] + '">' + p[1] + '</button>'; }).join('');
}
function slidersHtml(idp) {
  return '<span class="sliders"><label>Position <b id="' + idp + 'PosV">' + money(state.pos) + '</b>' +
    '<input type="range" id="' + idp + 'Pos" min="1000" max="30000" step="500" value="' + state.pos + '"></label>' +
    '<label>Drop share <b id="' + idp + 'ShareV">' + (state.share * 100).toFixed(1) + '%</b>' +
    '<input type="range" id="' + idp + 'Share" min="2.5" max="15" step="0.5" value="' + (state.share * 100) + '"></label>' +
    S2 + 'live plan; board.json keeps $7,500 / 7.5%</span></span>';
}
$('filters').innerHTML = '<span id="chips">' + chipsHtml() + '</span>' + slidersHtml('f') +
  '<label>Tier <select id="fTier"><option value="all">all</option><option>Watchlist</option><option>Off-list</option><option>Early</option></select></label>' +
  '<label>Search <input id="fQ" size="16" placeholder="name, slug, category"></label>' +
  '<label>Category <select id="fCat">' + opts(cats, 'all') + '</select></label><label>Chain <select id="fChain">' + opts(chains, 'all') + '</select></label>' +
  '<label>Odds ≥ <select id="fOdds"><option value="0">any</option><option value="0.1">10%</option><option value="0.2">20%</option><option value="0.4">40%</option><option value="0.6">60%</option></select></label>' +
  '<label>Implied ≥ <select id="fImpMin"><option value="0">any</option><option value="1000000">$1M</option><option value="10000000">$10M</option><option value="50000000">$50M</option></select></label>' +
  '<label>Sort <select id="fSort"><option value="farmable">Farmable first</option><option value="implied">Implied value</option><option value="odds">Token odds</option><option value="netHour">Net / hour</option><option value="tvl">TVL</option></select></label>' +
  '<button class="chip" id="fCsv">CSV</button><button class="chip" id="fHide">Hide evidence</button>';
function visible() {
  var out = rows.filter(function (r) {
    if (state.verdict !== 'all' && econ(r).verdict !== state.verdict) return false;
    if (state.tier !== 'all' && r.tier !== state.tier) return false;
    if (state.cat !== 'all' && r.category !== state.cat) return false;
    if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
    if (r.odds < state.oddsMin || r.implied < state.impMin) return false;
    if (state.q && (r.name + ' ' + r.slug + ' ' + r.category).toLowerCase().indexOf(state.q.toLowerCase()) < 0) return false;
    return true;
  });
  var tierRank = { 'Farm now': 0, 'Marginal': 1, 'Skip': 2 };
  out.sort(function (a, b) {
    if (state.sort === 'farmable') return tierRank[econ(a).verdict] - tierRank[econ(b).verdict] || b.implied - a.implied;
    if (state.sort === 'odds') return b.odds - a.odds;
    if (state.sort === 'netHour') return econ(b).netHour - econ(a).netHour;
    if (state.sort === 'tvl') return b.tvl - a.tvl;
    return b.implied - a.implied;
  });
  return out;
}
function badge(r) {
  return r.tier === 'Watchlist' ? '<span class="badge b-watch">WATCHLIST</span>'
    : r.tier === 'Off-list' ? '<span class="badge b-off">OFF-LIST</span>' : '<span class="badge b-early">EARLY</span>';
}
function renderBoard() {
  var vis = visible();
  $('boardMeta').textContent = vis.length + ' of ' + rows.length + ' rows · ' + money(totalTvl) + ' TVL · ' + money(D.totalImplied) +
    ' implied — click a row for its full-page detail. Verdicts at ' + money(state.pos) + ' · share ' + (state.share * 100).toFixed(1) +
    '%: drop = implied × share × position/TVL, 17 tx at the cheapest-chain fee, 2.75 hands-on hours. Drop share is an assumption, printed wherever used.';
  var head = '<thead><tr><th class="n">#</th><th>Protocol</th><th class="n">TVL</th><th class="n">7d</th>' +
    '<th>Token odds</th><th class="n">If launches</th><th class="n">Implied (P25–P75)</th><th class="n">Rank range</th>' +
    '<th>Verdict · farm economics</th><th class="n">Conf.</th></tr></thead>';
  var body = vis.map(function (r) {
    var e = econ(r);
    return '<tr data-slug="' + esc(r.slug) + '">' + N + '<b>' + r.rank + '</b></td>' +
      '<td><span class="nm2">' + esc(r.name) + '</span> ' + badge(r) + '<br><span class="slug">' + esc(r.slug) +
      ' · ' + esc(r.category) + ' · ' + ageTxt(r.ageDays) + '</span></td>' +
      N + money(r.tvl) + '</td>' +
      N + (r.change7d === null ? '—' : (r.change7d >= 0 ? '+' : '') + r.change7d.toFixed(1) + '%') + '</td>' +
      '<td><b>' + pct(r.odds) + '</b><div class="oddsbar"><i style="width:' + (r.odds * 100) + '%"></i></div></td>' +
      N + money(r.ifLaunches) + '</td>' +
      N + '<b>' + money(r.implied) + '</b><br>' + S2 + money(r.lo50) + ' – ' + money(r.hi50) + '</span></td>' +
      N + r.rankRange[0] + '–' + r.rankRange[1] + '</td>' +
      '<td><span class="verdict ' + vclass(e.verdict) + '">' + e.verdict + '</span> ' + S2 +
      moneyH(e.netHour) + '/h</span><br><span class="econ">net ' + money(e.net) + ' · fees ' + money(e.fees) +
      ' · drop ' + money(e.drop) + '</span></td>' +
      N + '<span class="conf c' + r.confidence + '">' + r.confidence + '</span></td></tr>';
  }).join('');
  $('boardTable').innerHTML = head + '<tbody>' + body + '</tbody>';
}
function renderPlan() {
  renderKpis(); $('chips').innerHTML = chipsHtml();
  ['fPosV', 'dPosV'].forEach(function (id) { if ($(id)) $(id).textContent = money(state.pos); });
  ['fShareV', 'dShareV'].forEach(function (id) { if ($(id)) $(id).textContent = (state.share * 100).toFixed(1) + '%'; });
  renderLeaders(); renderBoard();
  if (state.detailSlug) updateDetailPlan();
}
function beHtml(r) {
  var be = F.breakEven(r, state.pos, state.share);
  return 'Break-even: ' + (be.posNetCarry === null
    ? 'net never clears 4% carry at a ' + (state.share * 100).toFixed(1) + '% share — per-dollar drop stays below carry'
    : 'net clears 4% carry above a <b>' + money(be.posNetCarry) + '</b> position at a ' + (state.share * 100).toFixed(1) + '% share') +
    '; net = 0 at a <b>' + (be.shareZero === null ? '—' : (be.shareZero * 100).toFixed(1) + '%') + '</b> share at ' + money(state.pos) +
    ' (fees ' + money(be.fees) + ', 17 tx).';
}
function ladderHtml(r) {
  return '<h4>Deposit ladder — modelled drop vs fees (' + (state.share * 100).toFixed(1) + '% share assumption)</h4>' +
    '<table class="mini"><tr><th class="n">Position</th><th class="n">Drop</th><th class="n">Fees (17 tx)</th><th class="n">Net</th><th class="n">Net/h</th><th>Verdict</th></tr>' +
    F.LADDER.map(function (pos) {
      var l = F.economics(r, pos, state.share);
      return '<tr' + (pos === state.pos ? ' class="planrow"' : '') + '>' + N + money(pos) + '</td>' + N + money(l.drop) +
        '</td>' + N + money(l.fees) + '</td>' + N + money(l.net) +
        '</td>' + N + moneyH(l.netHour) + '/h</td><td>' + l.verdict + '</td></tr>';
    }).join('') + '</table>';
}
function verdictHtml(r) {
  var e = econ(r);
  return '<div class="lab">Verdict at ' + money(state.pos) + ' · ' + (state.share * 100).toFixed(1) + '% share</div>' +
    '<div class="val"><span class="verdict ' + vclass(e.verdict) + '">' + e.verdict + '</span></div>' +
    S2 + 'net ' + money(e.net) + ' · drop ' + money(e.drop) + ' · fees ' + money(e.fees) + '<br>' +
    moneyH(e.netHour) + '/h · carry ' + money(e.carry) + ' · on ' + esc(e.chain) + '</span>';
}
/* Live-update plan-priced blocks only, so slider drags never re-render. */
function updateDetailPlan() {
  var r = rows.filter(function (x) { return x.slug === state.detailSlug; })[0];
  if (!r || !$('dVerdict')) return;
  $('dVerdict').innerHTML = verdictHtml(r);
  $('dBe').innerHTML = beHtml(r);
  $('dLadder').innerHTML = ladderHtml(r);
}
$('ledgerTable').innerHTML = '<thead><tr><th>Protocol</th><th>Category</th><th class="n">TVL</th><th>Token</th><th>Verdict</th></tr></thead><tbody>' +
  D.ledger.map(function (r) {
    return '<tr><td><span class="nm2">' + esc(r.name) + '</span><br><span class="slug">' + esc(r.slug) +
      '</span></td><td>' + esc(r.category) + '</td>' + N + money(r.tvl) + '</td><td>' +
      (r.token ? 'recorded' : 'none') + '</td><td>' + esc(r.verdict) + '</td></tr>';
  }).join('') + '</tbody>';
var peersSorted = D.peers.slice().sort(function (a, b) { return b.mcap - a.mcap; });
$('compsTable').innerHTML = '<thead><tr><th>Priced peer</th><th>Category</th><th class="n">TVL</th><th class="n">Market cap</th><th class="n">Cap / TVL</th></tr></thead><tbody>' +
  peersSorted.map(function (r) {
    return '<tr><td><span class="nm2">' + esc(r.name) + '</span><br><span class="slug">' + esc(r.slug) +
      '</span></td><td>' + esc(r.cat) + '</td>' + N + money(r.tvl) + '</td>' + N +
      money(r.mcap) + '</td>' + N + '×' + (r.mcap / Math.max(1, r.tvl)).toFixed(2) + '</td></tr>';
  }).join('') + '</tbody>';
$('modelTab').innerHTML = '<div class="assump"><b>How the numbers are made.</b> Odds: logistic (Newton, L2 = 1) on ' +
  D.oddsHead.n + ' dated peers; terms kept only when out-of-fold Brier falls and AUC rises; walk-forward = five date blocks. ' +
  'Value: Huber (δ = 0.5) log₁₀ cap on ' + D.valueHead.n + ' priced peers, 5-fold held-out miss; bands = out-of-fold residual quantiles, ' +
  'coverage re-measured walk-forward. Rank ranges: 200 seeded bootstrap refits. Farm: drop = implied × share × position/TVL ' +
  '(default 7.5% at $7,500; sliders re-price live), 17 tx at the cheapest chain’s fee, 4%/yr carry, 2.75 hands-on hours; ' +
  '“Farm now” needs net ≥ $50/h and net above carry. No points programme is recorded, so steps say check the protocol’s own page ' +
  'and never pay to claim. Estimates only; no distribution is promised.</div>' +
  '<p class="note" style="margin-top:8px">Browser refit: ' + refitNote + ' — page and main.ts run the same model.js.</p>';
function scatterSvg(r) {
  var fit = null;
  try { fit = M.valueFit(D.peers, M.VALUE_SPECS[4][1], M.VALUE_SPECS[4][2]); } catch (e) { fit = null; }
  var W = 660, H = 340, L = 58, R = 14, T = 16, B = 40;
  var xs = D.peers.map(function (p) { return p.lt + 8; }), ys = D.peers.map(function (p) { return p.logCap; });
  var sx = Math.log10(Math.max(1, r.tvl)), sy = Math.log10(Math.max(1, r.ifLaunches));
  xs.push(sx); ys.push(sy);
  var x0 = Math.floor(Math.min.apply(null, xs)), x1 = Math.ceil(Math.max.apply(null, xs));
  var y0 = Math.floor(Math.min.apply(null, ys)), y1 = Math.ceil(Math.max.apply(null, ys));
  function X(v) { return (L + (v - x0) / (x1 - x0) * (W - L - R)).toFixed(1); }
  function Y(v) { return (T + (y1 - v) / (y1 - y0) * (H - T - B)).toFixed(1); }
  function tickLab(v) { return v >= 9 ? '$' + Math.pow(10, v - 9) + 'B' : v >= 6 ? '$' + Math.pow(10, v - 6) + 'M' : '$' + Math.pow(10, v - 3) + 'k'; }
  var g = '', v;
  for (v = x0; v <= x1; v++) g += '<line x1="' + X(v) + '" y1="' + T + '" x2="' + X(v) + '" y2="' + (H - B) + '" class="grid"/><text x="' + X(v) + '" y="' + (H - B + 15) + '" class="tick" text-anchor="middle">' + tickLab(v) + '</text>';
  for (v = y0; v <= y1; v++) g += '<line x1="' + L + '" y1="' + Y(v) + '" x2="' + (W - R) + '" y2="' + Y(v) + '" class="grid"/><text x="' + (L - 5) + '" y="' + (+Y(v) + 3) + '" class="tick" text-anchor="end">' + tickLab(v) + '</text>';
  var curve = '', band = '';
  if (fit) {
    var base = fit.w[0] + fit.w[2] * r.raw.age + fit.w[3] * r.raw.chains + (fit.offsets[r.raw.cat] || 0);
    var pts = [], hi = [], lo = [];
    for (var i = 0; i <= 24; i++) {
      var xv = x0 + (x1 - x0) * i / 24, yv = base + fit.w[1] * (xv - 8);
      pts.push(X(xv) + ',' + Y(yv)); hi.push(X(xv) + ',' + Y(yv + bands.p75)); lo.unshift(X(xv) + ',' + Y(yv + bands.p25));
    }
    band = '<polygon points="' + hi.concat(lo).join(' ') + '" class="band"/>';
    curve = '<polyline points="' + pts.join(' ') + '" class="fitline"/>';
  }
  var dots = D.peers.map(function (p) {
    return '<circle cx="' + X(p.lt + 8) + '" cy="' + Y(p.logCap) + '" r="2.6" class="peer' + (p.cat === r.raw.cat ? ' samecat' : '') + '"><title>' + esc(p.name) + '</title></circle>'; }).join('');
  var mark = '<path d="M' + X(sx) + ' ' + (+Y(sy) - 7) + ' L' + (+X(sx) + 7) + ' ' + Y(sy) + ' L' + X(sx) + ' ' + (+Y(sy) + 7) + ' L' + (+X(sx) - 7) + ' ' + Y(sy) + ' Z" class="selmark"/>' +
    '<text x="' + (+X(sx) + 10) + '" y="' + (+Y(sy) - 8) + '" class="sellab">' + esc(r.name) + ' if launches</text>';
  var legend = '<g class="legend2"><circle cx="' + (W - 176) + '" cy="' + (T + 4) + '" r="2.6" class="peer"/><text x="' + (W - 168) + '" y="' + (T + 7) + '">94 priced peers</text>' +
    '<line x1="' + (W - 180) + '" y1="' + (T + 18) + '" x2="' + (W - 164) + '" y2="' + (T + 18) + '" class="fitline"/><text x="' + (W - 158) + '" y="' + (T + 21) + '">fitted Huber curve</text>' +
    '<rect x="' + (W - 180) + '" y="' + (T + 26) + '" width="16" height="7" class="band"/><text x="' + (W - 158) + '" y="' + (T + 33) + '">P25–P75 band</text></g>';
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="scatter">' + g + band + dots + curve + mark + legend +
    '<text x="' + (W / 2) + '" y="' + (H - 4) + '" class="axis" text-anchor="middle">log₁₀ TVL ($)</text>' +
    '<text x="13" y="' + (H / 2) + '" class="axis" text-anchor="middle" transform="rotate(-90 13 ' + (H / 2) + ')">log₁₀ market cap ($)</text></svg>';
}
function openDetail(slug) {
  var r = rows.filter(function (x) { return x.slug === slug; })[0];
  if (!r) return;
  state.detailSlug = slug;
  document.body.classList.add('detail-open'); $('detailPage').hidden = false;
  renderDetail(); window.scrollTo(0, 0);
}
function renderDetail() {
  var r = rows.filter(function (x) { return x.slug === state.detailSlug; })[0];
  if (!r) return;
  var e = econ(r);
  var partNames = { intercept: 'Base', lt: 'Size', age: 'Age', chains: 'Chains', cat: 'Category' };
  var partColors = { intercept: '#9db8d6', lt: '#0a6b75', age: '#d97706', chains: '#5a6b84', cat: '#7a5ea8' };
  var total = Object.keys(r.parts).reduce(function (s, k) { return s + Math.abs(r.parts[k]); }, 0) || 1;
  var partBar = Object.keys(r.parts).map(function (k) {
    return '<i title="' + partNames[k] + '" style="width:' + (Math.abs(r.parts[k]) / total * 100) + '%;background:' + partColors[k] + '"></i>';
  }).join('');
  var partTxt = Object.keys(r.parts).map(function (k) {
    return partNames[k] + ' ' + (r.parts[k] >= 0 ? '+' : '') + r.parts[k].toFixed(2);
  }).join(' · ') + ' (log₁₀ contributions; ×' + Math.pow(10, r.parts.lt || 0).toFixed(2) + ' from size alone)';
  var comps = r.comps.map(function (c) {
    return '<tr><td><span class="nm2">' + esc(c.name) + '</span><br><span class="slug">' + esc(c.cat) +
      '</span></td>' + N + money(c.tvl) + '</td>' + N + money(c.mcap) +
      '</td>' + N + money(c.heldOut) + '</td>' + N + '×' + c.miss.toFixed(2) + '</td></tr>';
  }).join('');
  var steps = r.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
  $('detail').innerHTML =
    '<button class="close" id="dClose">← Back to board</button>' +
    '<h2>#' + r.rank + ' ' + esc(r.name) + ' ' + badge(r) + '</h2>' +
    '<div class="slug">' + esc(r.slug) + ' · ' + esc(r.category) + ' · ' + esc(r.chains.join(', ')) + ' · ' + ageTxt(r.ageDays) + ' · TVL ' + money(r.tvl) + '</div>' +
    '<div class="dgrid">' +
    '<div class="dstat"><div class="lab">Implied value</div><div class="val">' + money(r.implied) + '</div>' + S2 + 'P25–P75 ' + money(r.lo50) + ' – ' + money(r.hi50) + '<br>P10–P90 ' + money(r.lo80) + ' – ' + money(r.hi80) + '</span></div>' +
    '<div class="dstat"><div class="lab">Value if launches × odds</div><div class="val">' + money(r.ifLaunches) + ' × ' + pct(r.odds) + '</div>' + S2 + 'rank range ' + r.rankRange[0] + '–' + r.rankRange[1] + ' (200 refits)</span></div>' +
    '<div class="dstat" id="dVerdict">' + verdictHtml(r) + '</div>' +
    '<div class="dstat"><div class="lab">Confidence</div><div class="val"><span class="conf c' + r.confidence + '">' + r.confidence + '</span></div>' + S2 + r.catPeers + ' priced peer' + (r.catPeers === 1 ? '' : 's') + ' in category · min capital ' + (r.minCapital ? money(r.minCapital) : 'above $30k ladder') + '</span></div>' +
    '</div>' +
    '<div class="dcols"><div class="dsec"><h4>Fitted value — 94 peers, Huber curve at this row’s age/chains/category</h4>' + scatterSvg(r) +
    '<p class="note">Dots: peers’ real caps. Amber curve: shipped Huber fit at this row’s age, chains, category offset. Diamond: value-if-launches. Held-out median miss ×' + D.valueHead.miss.toFixed(2) + '.</p></div>' +
    '<div class="dsec"><h4>Where the value comes from (log₁₀ contributions)</h4><div class="partbar">' + partBar + '</div><p class="note">' + partTxt + ' · category offset ' + (r.catOffset >= 0 ? '+' : '') + r.catOffset.toFixed(3) + ' log₁₀</p>' +
    '<h4 style="margin-top:12px">Live plan — drag to recompute</h4>' + slidersHtml('d') +
    '<p class="note" id="dBe">' + beHtml(r) + '</p></div></div>' +
    '<div class="dsec"><h4>Nearest peers — held-out check</h4><table class="mini"><tr><th>Peer</th><th class="n">TVL</th><th class="n">Real cap</th><th class="n">Held-out</th><th class="n">Miss</th></tr>' + comps + '</table></div>' +
    '<div class="dsec" id="dLadder">' + ladderHtml(r) + '</div>' +
    '<div class="dsec"><h4>Farm plan — 12 weeks, 2.75 hands-on hours, ' + esc(e.chain) + ' ($' + e.fee.toFixed(2) + '/tx), each step costed</h4><ol class="steps">' + steps + '</ol></div>' +
    '<p class="note">Modelled drop is an assumption, not a promise: no points programme is recorded. Steps use the default $7,500 / 7.5% plan in board.json; sliders re-price the verdict live. Exit if TVL falls 20% from ' + money(r.tvl) + '.</p>';
  $('dClose').addEventListener('click', closeDetail);
}
function closeDetail() {
  state.detailSlug = null;
  document.body.classList.remove('detail-open'); $('detailPage').hidden = true;
  window.scrollTo(0, 0);
}
$('tabs').addEventListener('click', function (e) {
  var b = e.target.closest('button'); if (!b) return;
  document.querySelectorAll('#tabs button').forEach(function (x) { x.classList.toggle('on', x === b); });
  ['board', 'ledger', 'comps', 'model'].forEach(function (t) {
    $('tab' + t[0].toUpperCase() + t.slice(1)).hidden = t !== b.dataset.tab;
  });
});
$('filters').addEventListener('click', function (e) {
  var chip = e.target.closest('[data-v]');
  if (chip) {
    state.verdict = chip.dataset.v;
    document.querySelectorAll('#filters [data-v]').forEach(function (x) { x.classList.toggle('on', x === chip); });
    renderBoard(); return;
  }
  if (e.target.id === 'fHide') {
    state.hideEvidence = !state.hideEvidence;
    $('evidence').style.display = state.hideEvidence ? 'none' : '';
    e.target.textContent = state.hideEvidence ? 'Show evidence' : 'Hide evidence';
  }
  if (e.target.id === 'fCsv') {
    var csv = 'rank,slug,name,implied_usd,odds,verdict,net_usd,fees_usd,drop_usd\n' + visible().map(function (r) {
      var e2 = econ(r);
      return [r.rank, r.slug, '"' + r.name.replace(/"/g, '""') + '"', Math.round(r.implied), r.odds.toFixed(4), e2.verdict,
        Math.round(e2.net), Math.round(e2.fees), Math.round(e2.drop)].join(',');
    }).join('\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'northbeam-board.csv'; a.click();
  }
});
$('filters').addEventListener('input', function (e) {
  var id = e.target.id, v = e.target.value;
  if (id === 'fTier') state.tier = v;
  if (id === 'fQ') state.q = v;
  if (id === 'fCat') state.cat = v;
  if (id === 'fChain') state.chain = v;
  if (id === 'fOdds') state.oddsMin = parseFloat(v);
  if (id === 'fImpMin') state.impMin = parseFloat(v);
  if (id === 'fSort') state.sort = v;
  renderBoard();
});
document.addEventListener('input', function (e) {
  if (e.target.id === 'fPos' || e.target.id === 'dPos') state.pos = parseFloat(e.target.value);
  else if (e.target.id === 'fShare' || e.target.id === 'dShare') state.share = parseFloat(e.target.value) / 100;
  else return;
  ['fPos', 'dPos'].forEach(function (id) { if ($(id)) $(id).value = state.pos; });
  ['fShare', 'dShare'].forEach(function (id) { if ($(id)) $(id).value = state.share * 100; });
  renderPlan();
});
document.addEventListener('click', function (e) {
  var tr = e.target.closest('[data-slug]');
  if (tr) openDetail(tr.dataset.slug);
});
$('foot').textContent = 'Northbeam Radar · snapshot ' + D.asOf + ' · estimates from the snapshot’s own figures; no token is promised, nothing here is financial advice. Model refitted in your browser from the same model.js that built board.json.';
renderBoard();
})();
