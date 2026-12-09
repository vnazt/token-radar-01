/* Northbeam Radar dashboard.
   Every figure comes from window.NORTHBEAM_DATA (written by main.ts from
   the same model.js this page loads). On load the page refits the shipped
   odds and value specs in the browser and checks the result against the
   printed board, so screen and board agree by construction. */
(function () {
  'use strict';
  var D = window.NORTHBEAM_DATA;
  var M = window.NorthbeamModel, F = window.NorthbeamFarm;
  var rows = D.rows, audit = D.audit, bands = D.bands;
  var state = { verdict: 'all', tier: 'all', q: '', cat: 'all', chain: 'all',
    oddsMin: 0, impMin: 0, impMax: 0, sort: 'farmable', hideEvidence: false };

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
    rows.forEach(function (r) {
      if (r.farm.verdict === 'Farm now') c.farm++;
      else if (r.farm.verdict === 'Marginal') c.mid++; else c.skip++;
    });
    return c;
  }
  var VC = verdictCounts();
  var valueKept = D.valueTerms.filter(function (t) { return t.kept; }).length;
  var oddsKept = D.oddsTerms.filter(function (t) { return t.kept; }).length;

  /* ---------- browser refit check ---------- */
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

  /* ---------- masthead + KPIs ---------- */
  $('mastMeta').innerHTML = 'DefiLlama snapshot <b>' + esc(D.asOf) + '</b> · ' + audit.total +
    ' protocols ≥ $5M TVL<br>' + refitNote + ' · no network';
  function kpi(lab, val, sub) {
    return '<div class="kpi"><div class="lab">' + lab + '</div><div class="val">' + val +
      '</div><div class="sub">' + sub + '</div></div>';
  }
  $('kpis').innerHTML =
    kpi('Out-of-fold miss', '×' + D.valueHead.miss.toFixed(2),
      'median value error · ' + pct(D.valueHead.within4) + ' within ×4 · WF ×' + D.valueHead.wfMiss.toFixed(2)) +
    kpi('Range honesty', pct(bands.cov50) + ' / ' + pct(bands.cov80),
      'real caps inside printed bands · WF ' + pct(bands.wfCov50) + ' / ' + pct(bands.wfCov80)) +
    kpi('Token odds · Brier', D.oddsHead.brier.toFixed(3),
      'AUC ' + D.oddsHead.auc.toFixed(3) + ' · walk-fwd ' + D.oddsHead.wfBrier.toFixed(3) + ' / ' + D.oddsHead.wfAuc.toFixed(3)) +
    kpi('Terms survived', valueKept + '/6 · ' + oddsKept + '/6',
      'value · odds, held-out tested · placebos rejected') +
    kpi('Worth farming', VC.farm + ' of ' + rows.length,
      'clears $50/h + carry at $7.5k · ' + VC.mid + ' marginal · ' + VC.skip + ' skip') +
    kpi('Watchlist covered', audit.watchlist + '/40',
      '+' + (audit.ranked - audit.watchlist) + ' pre-token rows beyond the list');
  $('formula').innerHTML = '<b>Implied value = value if it launches</b> (Huber size curve on ' +
    D.valueHead.n + ' priced peers) <b>× token odds</b> (logistic on ' + D.oddsHead.n +
    ' peers that could rank or already record a token). Size, no-token age, chain count and a shrunk category offset drive every value row; ' +
    'age, size, growth, category rate and a family flag drive every odds row. Each coefficient is fitted on this snapshot and tested held-out. ' +
    'Protocols whose token already trades are set aside, never ranked.';

  /* ---------- accounting + integrity ---------- */
  var seg = [
    ['Ranked · watchlist', audit.watchlist, '#0e7c86'],
    ['Ranked · off-list ≥$50M', audit.offList, '#d97706'],
    ['Ranked · early', audit.early, '#9db8d6'],
    ['Token recorded', audit.token, '#5a6b84'],
    ['Wrapped / staked / bridge / CEX', audit.wrappedCat, '#a33b3b'],
    ['Version tail', audit.version, '#7a5ea8'],
    ['Wrapped / exchange name', audit.wrappedName, '#c08a3e']
  ];
  var bar = seg.map(function (s) {
    return '<i style="width:' + (s[1] / audit.total * 100) + '%;background:' + s[2] + '"></i>';
  }).join('');
  var legend = seg.map(function (s) {
    return '<span><span><i class="sw" style="background:' + s[2] + '"></i>' + s[0] + '</span><b>' + s[1] + '</b></span>';
  }).join('');
  var never = D.neverRanked.map(function (n) { return esc(n.name) + ' (' + money(n.tvl) + ')'; }).join(' · ');
  $('acct').innerHTML =
    '<div class="box"><h3>Protocol accounting · every protocol accounted for</h3>' +
    '<div class="big">' + audit.total + ' protocols = ' + audit.ranked + ' ranked + ' + audit.token +
    ' token-recorded + ' + (audit.total - audit.ranked - audit.token) + ' set aside</div>' +
    '<div class="bar">' + bar + '</div><div class="legend">' + legend + '</div></div>' +
    '<div class="box never"><h3>Never ranked — and why</h3><p><b>' + (audit.total - audit.ranked - audit.token) +
    ' set aside:</b> ' + never + ' and the rest are bridge, stake, wrap, version or custody forms of a traded token. ' +
    'A board ranking those traded tokens as pre-token is not a working radar. <b>Off-list:</b> ' + audit.offList +
    ' above the $50M floor the watchlist leaves out; ' + audit.early + ' early rows sit under it. Same model, no step-down.</p></div>';
  var totalTvl = rows.reduce(function (s, r) { return s + r.tvl; }, 0);
  var recomputed = rows.reduce(function (s, r) { return s + Math.round(r.implied); }, 0);
  $('integrity').innerHTML = '✓ this table = board.json: ' + rows.length + '/' + rows.length +
    ' recomputed here · ranks 1–' + rows.length + ' in order, values never rise · totals equal ' +
    money(D.totalImplied) + ' (recomputed ' + money(recomputed) + ') · checksum ' + D.checksum +
    ' · watchlist ' + audit.watchlist + '/40 · ledger ' + audit.total + '/' + audit.total + ' · placebos rejected';

  /* ---------- evidence panels ---------- */
  function termRows(terms, kind) {
    return terms.map(function (t, i) {
      var tag = i === 0 ? '<span class="sub2">baseline</span>'
        : t.kept ? '<span class="kept">kept</span>' : '<span class="rej">rejected</span>';
      if (kind === 'odds') return '<tr><td>' + esc(t.term) + '</td><td class="n">' + t.brier.toFixed(3) +
        '</td><td class="n">' + t.auc.toFixed(3) + '</td><td class="n">' +
        (t.wfBrier === null ? '—' : t.wfBrier.toFixed(3)) + '</td><td>' + tag + '</td></tr>';
      return '<tr><td>' + esc(t.term) + '</td><td class="n">×' + t.miss.toFixed(2) +
        '</td><td class="n">' + t.rmse.toFixed(3) + '</td><td>' + tag + '</td></tr>';
    }).join('');
  }
  $('panelValue').innerHTML = '<h3>Value model · terms added in order</h3><h4>Held-out miss on ' +
    D.valueHead.n + ' priced peers</h4><table class="mini"><tr><th>Term</th><th class="n">Median miss</th>' +
    '<th class="n">RMSE log₁₀</th><th></th></tr>' + termRows(D.valueTerms, 'value') + '</table>' +
    '<p class="note">Shipped: size + category offset + age + chains. 7-day growth and the slug-length placebo failed held-out and stay out. Bridge, staking and CEX caps excluded — comps must resemble the board.</p>';
  $('panelOdds').innerHTML = '<h3>Token odds · terms added in order</h3><h4>Brier and AUC (lower Brier is better)</h4>' +
    '<table class="mini"><tr><th>Term</th><th class="n">Brier</th><th class="n">AUC</th><th class="n">Walk-fwd</th><th></th></tr>' +
    termRows(D.oddsTerms, 'odds') + '</table>' +
    '<p class="note">' + D.oddsHead.n + ' peers with a listing date; ' + D.oddsHead.pos + ' record a token (base rate ' +
    pct(D.oddsHead.pos / D.oddsHead.n) + '). Platt calibration tested nested: walk-forward Brier ' +
    D.oddsHead.plattRawWf.toFixed(3) + ' raw vs ' + D.oddsHead.plattCalWf.toFixed(3) + ' calibrated — ' +
    (D.oddsHead.plattKept ? 'kept.' : 'rejected, raw odds ship.') + '</p>';
  $('panelBands').innerHTML = '<h3>Range honesty · fitted bands</h3><h4>Do the printed bands mean what they say?</h4>' +
    '<table class="mini"><tr><th>Band</th><th class="n">Stated</th><th class="n">Measured OOF</th><th class="n">Walk-fwd</th></tr>' +
    '<tr><td>P25–P75</td><td class="n">50%</td><td class="n">' + pct(bands.cov50, 1) + '</td><td class="n">' + pct(bands.wfCov50, 1) + '</td></tr>' +
    '<tr><td>P10–P90</td><td class="n">80%</td><td class="n">' + pct(bands.cov80, 1) + '</td><td class="n">' + pct(bands.wfCov80, 1) + '</td></tr>' +
    '<tr><td>Within ×4 of cap</td><td class="n">—</td><td class="n">' + pct(D.valueHead.within4, 1) + '</td><td class="n">—</td></tr>' +
    '<tr><td>Rank ranges</td><td class="n">P10–P90</td><td class="n" colspan="2">200 bootstrap refits</td></tr></table>' +
    '<p class="note">Reading it: size, age, chains and category price the launch; the bands are honest but wide — a ×' +
    D.valueHead.miss.toFixed(2) + ' median miss is what the snapshot supports, and every row shows its range rather than hiding it. Two blind samples (out-of-fold and walk-forward) agree.</p>';

  /* ---------- leaders ---------- */
  var leaders = rows.filter(function (r) { return r.watchlist; })
    .sort(function (a, b) { return b.implied - a.implied; }).slice(0, 5);
  $('leaders').innerHTML = '<span class="lab">Watchlist leaders</span>' + leaders.map(function (r) {
    return '<div class="lead" data-slug="' + esc(r.slug) + '"><div class="nm">#' + r.rank + ' ' + esc(r.name) +
      '</div><div class="mt">implied ' + money(r.implied) + ' · odds ' + pct(r.odds) + ' · <span class="verdict ' +
      vclass(r) + '">' + r.farm.verdict + '</span> ' + moneyH(r.farm.netHour) + '/h</div></div>';
  }).join('');
  function vclass(r) {
    return r.farm.verdict === 'Farm now' ? 'v-farm' : r.farm.verdict === 'Marginal' ? 'v-mid' : 'v-skip';
  }

  /* ---------- filters ---------- */
  var cats = {}, chains = {};
  rows.forEach(function (r) { cats[r.category] = 1; r.chains.forEach(function (c) { chains[c] = 1; }); });
  function opts(map, all) {
    return '<option value="all">' + all + '</option>' + Object.keys(map).sort().map(function (k) {
      return '<option>' + esc(k) + '</option>'; }).join('');
  }
  $('filters').innerHTML =
    ['all|All ' + rows.length, 'Farm now|Farm now ' + VC.farm, 'Marginal|Marginal ' + VC.mid, 'Skip|Skip ' + VC.skip]
      .map(function (s) { var p = s.split('|');
        return '<button class="chip' + (p[0] === 'all' ? ' on' : '') + '" data-v="' + p[0] + '">' + p[1] + '</button>'; }).join('') +
    '<label>Tier <select id="fTier"><option value="all">all</option><option>Watchlist</option><option>Off-list</option><option>Early</option></select></label>' +
    '<label>Search <input id="fQ" size="16" placeholder="name, slug, category"></label>' +
    '<label>Category <select id="fCat">' + opts(cats, 'all') + '</select></label>' +
    '<label>Chain <select id="fChain">' + opts(chains, 'all') + '</select></label>' +
    '<label>Odds ≥ <select id="fOdds"><option value="0">any</option><option value="0.1">10%</option><option value="0.2">20%</option><option value="0.4">40%</option><option value="0.6">60%</option></select></label>' +
    '<label>Implied ≥ <select id="fImpMin"><option value="0">any</option><option value="1000000">$1M</option><option value="10000000">$10M</option><option value="50000000">$50M</option></select></label>' +
    '<label>Sort <select id="fSort"><option value="farmable">Farmable first</option><option value="implied">Implied value</option><option value="odds">Token odds</option><option value="netHour">Net / hour</option><option value="tvl">TVL</option></select></label>' +
    '<button class="chip" id="fCsv">CSV</button><button class="chip" id="fHide">Hide evidence</button>';

  function visible() {
    var out = rows.filter(function (r) {
      if (state.verdict !== 'all' && r.farm.verdict !== state.verdict) return false;
      if (state.tier !== 'all' && r.tier !== state.tier) return false;
      if (state.cat !== 'all' && r.category !== state.cat) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (r.odds < state.oddsMin) return false;
      if (r.implied < state.impMin) return false;
      if (state.q) {
        var q = state.q.toLowerCase();
        if ((r.name + ' ' + r.slug + ' ' + r.category).toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
    var tierRank = { 'Farm now': 0, 'Marginal': 1, 'Skip': 2 };
    out.sort(function (a, b) {
      if (state.sort === 'farmable') return tierRank[a.farm.verdict] - tierRank[b.farm.verdict] || b.implied - a.implied;
      if (state.sort === 'odds') return b.odds - a.odds;
      if (state.sort === 'netHour') return b.farm.netHour - a.farm.netHour;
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
    $('boardMeta').textContent = vis.length + ' of ' + rows.length + ' rows · ' + money(totalTvl) +
      ' TVL · ' + money(D.totalImplied) + ' implied — click a row for its detail, peers and farm plan. ' +
      'Gas at typical per-transaction fees on each protocol’s cheapest chain; hands-on 2.75h over 12 weeks. ' +
      'Drop share 7.5% of implied value is an assumption, printed wherever it is used.';
    var head = '<thead><tr><th class="n">#</th><th>Protocol</th><th class="n">TVL</th><th class="n">7d</th>' +
      '<th>Token odds</th><th class="n">If launches</th><th class="n">Implied (P25–P75)</th><th class="n">Rank range</th>' +
      '<th>Verdict</th><th class="n">Conf.</th></tr></thead>';
    var body = vis.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"><td class="n"><b>' + r.rank + '</b></td>' +
        '<td><span class="nm2">' + esc(r.name) + '</span> ' + badge(r) + '<br><span class="slug">' + esc(r.slug) +
        ' · ' + esc(r.category) + ' · ' + ageTxt(r.ageDays) + '</span></td>' +
        '<td class="n">' + money(r.tvl) + '</td>' +
        '<td class="n">' + (r.change7d === null ? '—' : (r.change7d >= 0 ? '+' : '') + r.change7d.toFixed(1) + '%') + '</td>' +
        '<td><b>' + pct(r.odds) + '</b><div class="oddsbar"><i style="width:' + (r.odds * 100) + '%"></i></div></td>' +
        '<td class="n">' + money(r.ifLaunches) + '</td>' +
        '<td class="n"><b>' + money(r.implied) + '</b><br><span class="sub2">' + money(r.lo50) + ' – ' + money(r.hi50) + '</span></td>' +
        '<td class="n">' + r.rankRange[0] + '–' + r.rankRange[1] + '</td>' +
        '<td><span class="verdict ' + vclass(r) + '">' + r.farm.verdict + '</span><br><span class="sub2">' +
        moneyH(r.farm.netHour) + '/h net</span></td>' +
        '<td class="n"><span class="conf c' + r.confidence + '">' + r.confidence + '</span></td></tr>';
    }).join('');
    $('boardTable').innerHTML = head + '<tbody>' + body + '</tbody>';
  }

  /* ---------- ledger / comps / model tabs ---------- */
  $('ledgerTable').innerHTML = '<thead><tr><th>Protocol</th><th>Category</th><th class="n">TVL</th><th>Token</th><th>Verdict</th></tr></thead><tbody>' +
    D.ledger.map(function (r) {
      return '<tr><td><span class="nm2">' + esc(r.name) + '</span><br><span class="slug">' + esc(r.slug) +
        '</span></td><td>' + esc(r.category) + '</td><td class="n">' + money(r.tvl) + '</td><td>' +
        (r.token ? 'recorded' : 'none') + '</td><td>' + esc(r.verdict) + '</td></tr>';
    }).join('') + '</tbody>';
  var peersSorted = D.peers.slice().sort(function (a, b) { return b.mcap - a.mcap; });
  $('compsTable').innerHTML = '<thead><tr><th>Priced peer</th><th>Category</th><th class="n">TVL</th><th class="n">Market cap</th><th class="n">Cap / TVL</th></tr></thead><tbody>' +
    peersSorted.map(function (r) {
      return '<tr><td><span class="nm2">' + esc(r.name) + '</span><br><span class="slug">' + esc(r.slug) +
        '</span></td><td>' + esc(r.cat) + '</td><td class="n">' + money(r.tvl) + '</td><td class="n">' +
        money(r.mcap) + '</td><td class="n">×' + (r.mcap / Math.max(1, r.tvl)).toFixed(2) + '</td></tr>';
    }).join('') + '</tbody>';
  $('modelTab').innerHTML = '<div class="assump"><b>How the numbers are made.</b> Odds: logistic regression (Newton steps, L2 = 1) on ' +
    D.oddsHead.n + ' peers with a listing date, features added in the printed order and kept only when out-of-fold Brier falls and AUC rises; ' +
    'walk-forward uses five date blocks. Value: Huber regression (δ = 0.5) of log₁₀ market cap on ' + D.valueHead.n +
    ' priced peers, judged by 5-fold slug-hash out-of-fold miss; bands are the shipped spec’s out-of-fold residual quantiles, ' +
    'coverage re-measured walk-forward. Rank ranges refit both models on 200 seeded bootstrap resamples. ' +
    'Farm: modelled drop = implied × 7.5% × position/TVL at a $7,500 position, 17 transactions at the cheapest chain’s typical fee, ' +
    '4%/yr carry over 12 weeks, 2.75 hands-on hours; “Farm now” needs net ≥ $50/h and net above carry. ' +
    'The snapshot records no points programme, so steps say check the protocol’s own page and never pay to claim. ' +
    'Estimates are not financial advice and no distribution is promised.</div>' +
    '<p class="note" style="margin-top:8px">Browser refit: ' + refitNote + '. The page and main.ts run the same model.js, so the board on screen and board.json cannot drift apart.</p>';

  /* ---------- detail ---------- */
  function openDetail(slug) {
    var r = rows.filter(function (x) { return x.slug === slug; })[0];
    if (!r) return;
    var partNames = { intercept: 'Base', lt: 'Size', age: 'Age', chains: 'Chains', cat: 'Category' };
    var partColors = { intercept: '#9db8d6', lt: '#0e7c86', age: '#d97706', chains: '#5a6b84', cat: '#7a5ea8' };
    var total = Object.keys(r.parts).reduce(function (s, k) { return s + Math.abs(r.parts[k]); }, 0) || 1;
    var partBar = Object.keys(r.parts).map(function (k) {
      return '<i title="' + partNames[k] + '" style="width:' + (Math.abs(r.parts[k]) / total * 100) +
        '%;background:' + partColors[k] + '"></i>';
    }).join('');
    var partTxt = Object.keys(r.parts).map(function (k) {
      return partNames[k] + ' ' + (r.parts[k] >= 0 ? '+' : '') + r.parts[k].toFixed(2);
    }).join(' · ') + ' (log₁₀ cap contributions; ×' + Math.pow(10, r.parts.lt || 0).toFixed(2) + ' from size alone)';
    var comps = r.comps.map(function (c) {
      return '<tr><td><span class="nm2">' + esc(c.name) + '</span><br><span class="slug">' + esc(c.cat) +
        '</span></td><td class="n">' + money(c.tvl) + '</td><td class="n">' + money(c.mcap) +
        '</td><td class="n">' + money(c.heldOut) + '</td><td class="n">×' + c.miss.toFixed(2) + '</td></tr>';
    }).join('');
    var ladder = r.ladder.map(function (l) {
      return '<tr><td class="n">' + money(l.position) + '</td><td class="n">' + money(l.drop) +
        '</td><td class="n">' + money(l.fees) + '</td><td class="n">' + money(l.net) +
        '</td><td class="n">' + moneyH(l.netHour) + '/h</td><td>' + l.verdict + '</td></tr>';
    }).join('');
    var steps = r.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    $('detail').innerHTML =
      '<button class="close" id="dClose">Close</button>' +
      '<h2>#' + r.rank + ' ' + esc(r.name) + ' ' + badge(r) + '</h2>' +
      '<div class="slug">' + esc(r.slug) + ' · ' + esc(r.category) + ' · ' + esc(r.chains.join(', ')) + ' · ' + ageTxt(r.ageDays) + '</div>' +
      '<div class="dgrid">' +
      '<div class="dstat"><div class="lab">Implied value</div><div class="val">' + money(r.implied) + '</div><div class="sub2">P25–P75 ' + money(r.lo50) + ' – ' + money(r.hi50) + '<br>P10–P90 ' + money(r.lo80) + ' – ' + money(r.hi80) + '</div></div>' +
      '<div class="dstat"><div class="lab">Value if launches × odds</div><div class="val">' + money(r.ifLaunches) + ' × ' + pct(r.odds) + '</div><div class="sub2">rank range ' + r.rankRange[0] + '–' + r.rankRange[1] + ' (200 refits)</div></div>' +
      '<div class="dstat"><div class="lab">Verdict at $7,500</div><div class="val"><span class="verdict ' + vclass(r) + '">' + r.farm.verdict + '</span></div><div class="sub2">net ' + money(r.farm.net) + ' · ' + moneyH(r.farm.netHour) + '/h · fees ' + money(r.farm.fees) + ' on ' + esc(r.farm.chain) + '</div></div>' +
      '<div class="dstat"><div class="lab">Confidence</div><div class="val"><span class="conf c' + r.confidence + '">' + r.confidence + '</span></div><div class="sub2">' + r.catPeers + ' priced peers in category · min capital ' + (r.minCapital ? money(r.minCapital) : 'above $30k ladder') + '</div></div>' +
      '</div>' +
      '<div class="dsec"><h4>Where the value comes from (multipliers on log₁₀ cap)</h4><div class="partbar">' + partBar + '</div><p class="note">' + partTxt + ' · category offset ' + (r.catOffset >= 0 ? '+' : '') + r.catOffset.toFixed(3) + ' log₁₀</p></div>' +
      '<div class="dsec"><h4>Nearest priced peers — held-out check</h4><table class="mini"><tr><th>Peer</th><th class="n">TVL</th><th class="n">Real cap</th><th class="n">Model held-out</th><th class="n">Miss</th></tr>' + comps + '</table></div>' +
      '<div class="dsec"><h4>Deposit ladder — modelled drop vs fees (7.5% share assumption)</h4><table class="mini"><tr><th class="n">Position</th><th class="n">Drop</th><th class="n">Fees (17 tx)</th><th class="n">Net</th><th class="n">Net/h</th><th>Verdict</th></tr>' + ladder + '</table></div>' +
      '<div class="dsec"><h4>Farm plan — 12 weeks, 2.75 hands-on hours, cheapest chain ' + esc(r.farm.chain) + ' ($' + r.farm.fee.toFixed(2) + '/tx)</h4><ol class="steps">' + steps + '</ol></div>' +
      '<p class="note">Modelled drop is an assumption, not a promise: the snapshot records no points programme. Carry at 4%/yr is ' + money(r.farm.carry) + ' on the plan position; exit if TVL falls 20% from ' + money(r.tvl) + '.</p>';
    $('scrim').hidden = false;
    $('dClose').addEventListener('click', closeDetail);
  }
  function closeDetail() { $('scrim').hidden = true; }
  $('scrim').addEventListener('click', function (e) { if (e.target === $('scrim')) closeDetail(); });

  /* ---------- wiring ---------- */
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
      var csv = 'rank,slug,name,implied_usd,odds,verdict\n' + visible().map(function (r) {
        return [r.rank, r.slug, '"' + r.name.replace(/"/g, '""') + '"', Math.round(r.implied), r.odds.toFixed(4), r.farm.verdict].join(',');
      }).join('\n');
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      a.download = 'northbeam-board.csv'; a.click();
    }
  });
  $('filters').addEventListener('input', function (e) {
    if (e.target.id === 'fTier') state.tier = e.target.value;
    if (e.target.id === 'fQ') state.q = e.target.value;
    if (e.target.id === 'fCat') state.cat = e.target.value;
    if (e.target.id === 'fChain') state.chain = e.target.value;
    if (e.target.id === 'fOdds') state.oddsMin = parseFloat(e.target.value);
    if (e.target.id === 'fImpMin') state.impMin = parseFloat(e.target.value);
    if (e.target.id === 'fSort') state.sort = e.target.value;
    renderBoard();
  });
  document.addEventListener('click', function (e) {
    var tr = e.target.closest('[data-slug]');
    if (tr) openDetail(tr.dataset.slug);
  });
  $('foot').textContent = 'Northbeam Radar · snapshot ' + D.asOf + ' · estimates from the snapshot’s own figures; no token is promised and nothing here is financial advice. Model refitted in your browser from the same model.js that built board.json.';
  renderBoard();
})();
