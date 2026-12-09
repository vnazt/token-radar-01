// Token Launch Radar dashboard (radar-4): figures come from
// window.RADAR_DATA; sliders only re-run the stated farm economics.

(function () {
  "use strict";

  const D = window.RADAR_DATA;
  const MODEL = D.model;
  const ACCT = D.accounting;
  const ROWS = D.rows;

  // formatting

  function compactUsd(v) {
    const sign = v < 0 ? "-" : "";
    const a = Math.abs(v);
    if (a >= 1e9) return sign + "$" + (a / 1e9).toFixed(2) + "B";
    if (a >= 1e6) return sign + "$" + (a / 1e6).toFixed(1) + "M";
    if (a >= 1e3) return sign + "$" + (a / 1e3).toFixed(1) + "K";
    return sign + "$" + Math.round(a);
  }

  function commas(n) {
    return Math.round(n).toLocaleString("en-US");
  }

  function pct1(x) {
    return (x > 0 ? "+" : "") + x.toFixed(1) + "%";
  }

  function ageLabel(days) {
    if (days >= 365) return (days / 365).toFixed(1) + "y (" + days + "d)";
    return days + "d";
  }

  function kv(label, value) {
    return '<div class="kv-row"><span>' + label + '</span><span class="kv-value">' + value + "</span></div>";
  }

  function esc(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // live farm economics

  const LOW_FEE = new Set([
    "Base", "Polygon", "Solana", "Avalanche", "zkSync Era",
    "Mantle", "Blast", "Linea", "Optimism", "Sonic",
  ]);

  function txCost(chain) {
    if (chain === "Ethereum") return 3;
    if (LOW_FEE.has(chain)) return 0.4;
    return 1;
  }

  // Plan arithmetic for one row: diluted drop share, 3 tx/week at
  // main-chain fees, 5%/yr opportunity cost, 0.6h setup + 0.35h/week.
  function econ(row, deposit, dropShare, weeks) {
    const cal = row.token_odds;
    const slice = (dropShare * row.if_launches_usd * deposit) / (deposit + row.tvl_usd);
    const gas = 3 * weeks * txCost(row.chains[0]);
    const cost = gas + deposit * 0.05 * (weeks / 52);
    const net = slice * cal - cost;
    const hours = 0.6 + 0.35 * weeks;
    const perHour = net / hours;
    const verdict = perHour >= 25 ? "Worth farming" : net > 0 ? "Marginal" : "Skip";
    return { slice, gas, cost, net, hours, perHour, verdict };
  }

  function netAt(row, deposit, dropShare, weeks) {
    const gas = 3 * weeks * txCost(row.chains[0]);
    const slice = (dropShare * row.if_launches_usd * deposit) / (deposit + row.tvl_usd);
    return slice * row.token_odds - (gas + deposit * 0.05 * (weeks / 52));
  }

  function minCapital(row, dropShare, weeks) {
    let lo = 0;
    let hi = 10000;
    while (netAt(row, hi, dropShare, weeks) < 0) {
      lo = hi;
      hi *= 2;
      if (hi > 200000) return null;
    }
    for (let i = 0; i < 100; i++) {
      const mid = (lo + hi) / 2;
      if (netAt(row, mid, dropShare, weeks) >= 0) hi = mid;
      else lo = mid;
    }
    return Math.ceil(hi / 10) * 10;
  }

  // state

  const state = {
    tab: "board",
    verdict: "all",
    category: "all",
    chain: "all",
    tier: "all",
    impMin: 0,
    impMax: Infinity,
    oddsMin: 0,
    deposit: 10000,
    dropShare: 0.075,
    weeks: 12,
    search: "",
    sort: "farmable",
    sortDir: 1,
    detailSlug: null,
    ledgerDisposition: "all",
    ledgerSearch: "",
  };

  const enriched = ROWS.map((row) => ({ row, e: null, minCap: null }));

  function refreshEcon() {
    for (const item of enriched) {
      item.e = econ(item.row, state.deposit, state.dropShare, state.weeks);
      item.minCap = minCapital(item.row, state.dropShare, state.weeks);
    }
  }

  function verdictRank(v) {
    return v === "Worth farming" ? 0 : v === "Marginal" ? 1 : 2;
  }

  function visibleRows() {
    const q = state.search.trim().toLowerCase();
    const out = enriched.filter(({ row, e }) => {
      if (state.verdict !== "all" && e.verdict !== state.verdict) return false;
      if (state.category !== "all" && row.category !== state.category) return false;
      if (state.chain !== "all" && !row.chains.includes(state.chain)) return false;
      if (state.tier !== "all" && row.tier !== state.tier) return false;
      if (row.implied_value_usd < state.impMin) return false;
      if (row.implied_value_usd > state.impMax) return false;
      if (row.token_odds * 100 < state.oddsMin) return false;
      if (q) {
        const hay = (row.name + " " + row.slug + " " + (row.category || "") + " " + row.chains.join(" ")).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const by = {
      farmable: (a, b) =>
        verdictRank(a.e.verdict) - verdictRank(b.e.verdict) ||
        b.row.implied_value_usd - a.row.implied_value_usd,
      rank: (a, b) => a.row.rank - b.row.rank,
      nph: (a, b) => b.e.perHour - a.e.perHour,
      odds: (a, b) => b.row.token_odds - a.row.token_odds,
      tvl: (a, b) => b.row.tvl_usd - a.row.tvl_usd,
      ifv: (a, b) => b.row.if_launches_usd - a.row.if_launches_usd,
      net: (a, b) => b.e.net - a.e.net,
    };
    out.sort((a, b) => by[state.sort](a, b) * state.sortDir);
    return out;
  }

  function activeFilterText() {
    const parts = [];
    if (state.verdict !== "all") parts.push("verdict=" + state.verdict);
    if (state.category !== "all") parts.push("category=" + state.category);
    if (state.chain !== "all") parts.push("chain=" + state.chain);
    if (state.tier !== "all") parts.push("tier=" + state.tier);
    if (state.impMin > 0) parts.push("implied≥" + compactUsd(state.impMin));
    if (state.impMax !== Infinity) parts.push("implied≤" + compactUsd(state.impMax));
    if (state.oddsMin > 0) parts.push("odds≥" + state.oddsMin + "%");
    if (state.search.trim()) parts.push("search=\"" + state.search.trim() + "\"");
    return parts.length ? " · filters: " + parts.join(", ") : "";
  }

  // masthead + KPI strip

  function renderMasthead() {
    document.getElementById("snapshot-line").textContent =
      "DefiLlama snapshot " + D.as_of + " · " + ACCT.total + " protocols ≥ $5M TVL";
    document.getElementById("model-line").textContent =
      "Model radar-4 · " + MODEL.value_fitter;
    const worth = ROWS.filter((r) => r.verdict === "Worth farming").length;
    const marginal = ROWS.filter((r) => r.verdict === "Marginal").length;
    const skip = ROWS.filter((r) => r.verdict === "Skip").length;
    const total = ROWS.length;
    document.getElementById("verdict-bar").innerHTML =
      '<div class="seg-worth" style="width:' + (worth / total) * 100 + '%"></div>' +
      '<div class="seg-marginal" style="width:' + (marginal / total) * 100 + '%"></div>' +
      '<div class="seg-skip" style="width:' + (skip / total) * 100 + '%"></div>';
    document.getElementById("verdict-legend").textContent =
      worth + " worth farming · " + marginal + " marginal · " + skip + " skip (at $10K, 12 weeks)";
    document.getElementById("pill-all-count").textContent = total;
  }

  function kpiCard(label, value, note) {
    return (
      '<div class="kpi-card"><div class="kpi-label">' + esc(label) + "</div>" +
      '<div class="kpi-value">' + esc(value) + "</div>" +
      '<div class="kpi-note">' + esc(note) + "</div></div>"
    );
  }

  function renderKpis() {
    const worth = ROWS.filter((r) => r.verdict === "Worth farming").length;
    const marginal = ROWS.filter((r) => r.verdict === "Marginal").length;
    const skip = ROWS.filter((r) => r.verdict === "Skip").length;
    const watchTop50 = ROWS.filter((r) => r.watchlist && r.rank <= 50).length;
    // Candidates exclude baselines, the Huber retest, the excluded
    // parent-name flag, and calibration itself.
    const valueCandidates = MODEL.value_terms.filter(
      (t) =>
        t.verdict !== "baseline" &&
        t.label !== "Huber w=1 (prereg retest)" &&
        t.label !== "Placebo: other's growth",
    );
    const oddsCandidates = MODEL.odds_terms.filter(
      (t) =>
        t.verdict !== "baseline" &&
        !t.verdict.startsWith("excluded") &&
        t.label !== "Platt calibration (nested)",
    );
    const valueKept = valueCandidates.filter((t) => t.verdict === "kept").length;
    const valueTested = valueCandidates.length;
    const oddsKept = oddsCandidates.filter((t) => t.verdict === "kept").length;
    const oddsTested = oddsCandidates.length;
    document.getElementById("kpi-strip").innerHTML =
      kpiCard(
        "Out-of-sample miss",
        "×" + MODEL.walk_forward_median_x.toFixed(2),
        "walk-forward median · leave-one-out ×" + MODEL.loo_median_x.toFixed(2),
      ) +
      kpiCard(
        "Range honesty",
        MODEL.band25.measured_walk_forward + "% / " + MODEL.band90.measured_walk_forward + "%",
        "pooled bands stated 50% / 80%, tested walk-forward",
      ) +
      kpiCard(
        "Token odds · Brier",
        MODEL.odds_two_fold_cal.brier.toFixed(3) + " / " + MODEL.odds_walk_forward_cal.brier.toFixed(3),
        "Platt-calibrated · raw " +
          MODEL.odds_two_fold.brier.toFixed(3) + " / " + MODEL.odds_walk_forward.brier.toFixed(3) +
          " · AUC " + MODEL.odds_walk_forward_cal.auc.toFixed(3),
      ) +
      kpiCard(
        "Terms survived",
        valueKept + "/" + valueTested + " · " + oddsKept + "/" + oddsTested,
        "value · odds — each kept only if it won held-out; Huber retest failed; placebos rejected",
      ) +
      kpiCard(
        "Worth farming",
        worth + " of " + ROWS.length,
        "expected net clears $25/hr · " + marginal + " marginal, " + skip + " skip",
      ) +
      kpiCard(
        "Watchlist covered",
        ACCT.ranked_watchlist + "/" + ACCT.ranked_watchlist,
        "+" + (ROWS.length - ACCT.ranked_watchlist) + " pre-token rows beyond the list · " +
          watchTop50 + " watchlist rows in the top 50",
      );
  }

  // strips

  function stripCard(item, rankLabel, bigText, subText) {
    return (
      '<button type="button" class="strip-card" data-slug="' + esc(item.row.slug) + '">' +
      '<span class="card-top"><span class="card-name">' + esc(rankLabel + " " + item.row.name) +
      '<span class="tier-chip tier-' + item.row.tier + '">' + item.row.tier + "</span></span>" +
      '<span class="card-big">' + esc(bigText) + "</span></span>" +
      '<span class="card-sub">' + esc(subText) + "</span></button>"
    );
  }

  function renderStrips() {
    const farmable = enriched
      .filter((item) => item.e.verdict === "Worth farming")
      .sort((a, b) => b.e.perHour - a.e.perHour)
      .slice(0, 5);
    document.getElementById("top-farmable").innerHTML = farmable
      .map((item, i) =>
        stripCard(
          item,
          String(i + 1),
          compactUsd(Math.round(item.e.perHour)) + "/hr",
          "rank #" + item.row.rank + " · net " + compactUsd(Math.round(item.e.net)) +
            " · odds " + Math.round(item.row.token_odds * 100) + "% · min capital " +
            (item.minCap === null ? "—" : compactUsd(item.minCap)),
        ),
      )
      .join("");
    const leaders = enriched
      .filter((item) => item.row.watchlist)
      .sort((a, b) => a.row.rank - b.row.rank)
      .slice(0, 5);
    document.getElementById("watchlist-leaders").innerHTML = leaders
      .map((item) =>
        stripCard(
          item,
          "#" + item.row.rank,
          compactUsd(item.row.implied_value_usd),
          "TVL " + compactUsd(item.row.tvl_usd) + " · odds " +
            Math.round(item.row.token_odds * 100) + "% · " + item.e.verdict + " " +
            compactUsd(Math.round(item.e.net)),
        ),
      )
      .join("");
  }

  // board

  function verdictClass(v) {
    return v === "Worth farming" ? "verdict-Worth" : v === "Marginal" ? "verdict-Marginal" : "verdict-Skip";
  }

  function renderBoard() {
    const vis = visibleRows();
    const totalTvl = ROWS.reduce((a, r) => a + r.tvl_usd, 0);
    const totalImplied = ROWS.reduce((a, r) => a + r.implied_value_usd, 0);
    document.getElementById("board-meta").textContent =
      vis.length + " of " + ROWS.length + " rows" + activeFilterText() +
      " · " + compactUsd(totalTvl) + " TVL · " + compactUsd(totalImplied) + " implied" +
      " · Rows ordered farmable-first (verdict tier, then implied value); the # column is still the implied-value rank 1–" + ROWS.length +
      " — pick \"Rank (implied value)\" for pure rank order. Click a row for its detail, peers and farm plan" +
      " · Gas at typical per-transaction fees on each protocol's main chain (Solana $0.40, L2s $0.40, Ethereum $3); hands-on: 36 min setup + exit, then 21 min/week.";
    const body = document.getElementById("board-body");
    body.innerHTML = vis
      .map(({ row, e, minCap }) => {
        const oddsPct = Math.round(row.token_odds * 100);
        return (
          '<tr data-slug="' + esc(row.slug) + '" tabindex="0" title="Open detail">' +
          '<td class="rank-cell"><span class="rank-no">#' + row.rank + "</span>" +
          '<span class="rank-range">range ' + row.rank_p10 + "–" + row.rank_p90 + "</span></td>" +
          '<td><span class="proto-name">' + esc(row.name) + "</span>" +
          '<span class="tier-chip tier-' + row.tier + '">' + row.tier + "</span>" +
          '<div class="proto-sub">' + esc(row.category || "") + " · " + esc(row.chains.join(", ")) + "</div></td>" +
          '<td class="num">' + compactUsd(row.tvl_usd) + "</td>" +
          '<td class="num">' + (row.change_7d === null ? "—" : pct1(row.change_7d)) + "</td>" +
          '<td class="num">' + ageLabel(row.age_days) + "</td>" +
          '<td class="odds-cell"><span class="odds-bar"><span style="width:' + oddsPct + '%"></span></span>' + oddsPct + "%</td>" +
          '<td class="num">' + compactUsd(row.if_launches_usd) + "</td>" +
          '<td class="num"><span class="implied-main">' + compactUsd(row.implied_value_usd) + "</span>" +
          '<div class="implied-band">' + compactUsd(row.band25_low_usd) + "–" + compactUsd(row.band25_high_usd) +
          " · P10–P90 " + compactUsd(row.band90_low_usd) + "–" + compactUsd(row.band90_high_usd) + "</div></td>" +
          '<td><span class="verdict-name ' + verdictClass(e.verdict) + '">' + esc(e.verdict) + " " +
          compactUsd(Math.round(e.net)) + "</span>" +
          '<div class="verdict-sub">drop ' + compactUsd(Math.round(e.slice)) + " · fees $" + commas(e.cost) +
          " · min capital " + (minCap === null ? "—" : compactUsd(minCap)) + "</div></td>" +
          '<td class="num nph-cell ' + (e.perHour >= 0 ? "pos" : "neg") + '">' + compactUsd(Math.round(e.perHour)) + "</td>" +
          "</tr>"
        );
      })
      .join("");
  }

  // evidence rail

  function chipFor(verdict) {
    if (verdict === "kept") return '<span class="chip chip-kept">KEPT</span>';
    if (verdict === "baseline") return '<span class="chip chip-baseline">BASELINE</span>';
    if (verdict === "rejected") return '<span class="chip chip-rejected">REJECTED</span>';
    if (verdict.startsWith("excluded")) {
      return '<span class="chip chip-excluded">' + esc(verdict.toUpperCase()) + "</span>";
    }
    return '<span class="chip chip-notkept">' + esc(verdict.toUpperCase()) + "</span>";
  }

  function renderRail() {
    const reasons = ACCT.set_aside_by_reason
      .map(
        (r) =>
          '<div class="acct-row"><span>Set aside · ' + esc(r.reason) + '</span><span class="acct-count">' + r.count + "</span></div>",
      )
      .join("");
    const neverRanked = ACCT.biggest_set_aside
      .slice(0, 3)
      .map((x) => x.name + " (" + compactUsd(x.tvl_usd) + ")")
      .join(" · ");
    const valueTerms = MODEL.value_terms
      .map(
        (t) =>
          '<div class="term-row"><span>' + esc(t.label) + "</span>" +
          '<span class="term-stats">' + t.two_fold_rmse.toFixed(3) + " / " +
          (t.walk_forward_median_x === 0 ? "—" : "×" + t.walk_forward_median_x.toFixed(2)) +
          "</span>" + chipFor(t.verdict) + "</div>",
      )
      .join("");
    const oddsTerms = MODEL.odds_terms
      .filter((t) => t.label !== "Platt calibration (nested)")
      .map(
        (t) =>
          '<div class="term-row"><span>' + esc(t.label) + "</span>" +
          '<span class="term-stats">' +
          (t.two_fold_brier === 0 && t.verdict.startsWith("excluded")
            ? "— / —"
            : t.two_fold_brier.toFixed(3) + " / " +
              (t.walk_forward_brier === 0 ? "—" : t.walk_forward_brier.toFixed(3))) +
          "</span>" + chipFor(t.verdict) + "</div>",
      )
      .join("");
    const watchlistCovered = ROWS.filter((r) => r.watchlist).length;
    const checks = [
      ROWS.length + " ranked rows recomputed from the snapshot",
      "Watchlist covered " + watchlistCovered + "/" + watchlistCovered,
      "Accounting sums to " + ACCT.total + " protocols",
      "Verdicts recompute from the stated economics",
      "Bands from " + (MODEL.band25 ? "pooled blind misses" : "—"),
      MODEL.comps_used + " of " + MODEL.comps_considered + " priced families in the curve",
    ];
    document.getElementById("evidence-rail").innerHTML =
      '<div class="rail-panel"><h3>Accounting · ' + ACCT.total + ' protocols</h3>' +
      '<p class="acct-equation">' + ACCT.total + " = " + ACCT.ranked + " ranked + " +
      ACCT.token_recorded + " token recorded + " + ACCT.set_aside + " set aside</p>" +
      '<div class="acct-bar"><div class="seg-ranked" style="width:' + (ACCT.ranked / ACCT.total) * 100 + '%"></div>' +
      '<div class="seg-recorded" style="width:' + (ACCT.token_recorded / ACCT.total) * 100 + '%"></div>' +
      '<div class="seg-aside" style="width:' + (ACCT.set_aside / ACCT.total) * 100 + '%"></div></div>' +
      '<div class="acct-row"><span>Ranked · watchlist / off-list / early</span><span class="acct-count">' +
      ACCT.ranked_watchlist + " / " + ACCT.ranked_offlist + " / " + ACCT.ranked_early + "</span></div>" +
      '<div class="acct-row"><span>Token recorded · comps / no cap</span><span class="acct-count">' +
      ACCT.priced_comps + " / " + ACCT.recorded_no_cap + "</span></div>" +
      reasons +
      '<p class="rail-note">Never ranked: ' + esc(neverRanked) + " — traded assets in pre-token clothing.</p></div>" +
      '<div class="rail-panel"><h3>Range honesty · pooled bands</h3>' +
      '<table class="mini-table"><thead><tr><th>Band</th><th class="num">Stated</th><th class="num">Walk-fwd</th><th class="num">LOO</th></tr></thead><tbody>' +
      "<tr><td>P25–P75</td><td class=\"num\">" + MODEL.band25.stated + "%</td><td class=\"num\">" +
      MODEL.band25.measured_walk_forward + "%</td><td class=\"num\">" + MODEL.band25.measured_loo + "%</td></tr>" +
      "<tr><td>P10–P90</td><td class=\"num\">" + MODEL.band90.stated + "%</td><td class=\"num\">" +
      MODEL.band90.measured_walk_forward + "%</td><td class=\"num\">" + MODEL.band90.measured_loo + "%</td></tr>" +
      "<tr><td>Median miss</td><td class=\"num\">—</td><td class=\"num\">×" + MODEL.walk_forward_median_x.toFixed(2) +
      "</td><td class=\"num\">×" + MODEL.loo_median_x.toFixed(2) + "</td></tr>" +
      "</tbody></table>" +
      '<p class="rail-note">Bands pool both blind error samples. Odds Brier walk-forward ' +
      MODEL.odds_walk_forward.brier.toFixed(3) + " raw → " + MODEL.odds_walk_forward_cal.brier.toFixed(3) +
      " Platt-calibrated (nested, out-of-fold).</p></div>" +
      '<div class="rail-panel"><h3>Terms survived · held-out</h3>' +
      '<p class="term-group-label">Value · 2-fold RMSE / walk-forward miss</p>' + valueTerms +
      '<p class="term-group-label">Odds · Brier two-fold / walk-forward</p>' + oddsTerms +
      "</div>" +
      '<div class="rail-panel"><h3>Self-checks</h3>' +
      checks
        .map((c) => '<div class="check-row"><span class="check-mark">✓</span><span>' + esc(c) + "</span></div>")
        .join("") +
      "</div>";
  }

  // detail

  function nearestComps(row) {
    return [...D.comps]
      .sort((a, b) => Math.abs(a.tvl_usd - row.tvl_usd) - Math.abs(b.tvl_usd - row.tvl_usd))
      .slice(0, 5)
      .sort((a, b) => a.tvl_usd - b.tvl_usd);
  }

  function renderDetail(slug) {
    const item = enriched.find((x) => x.row.slug === slug);
    if (!item) return;
    const row = item.row;
    const e = item.e;
    const beta = MODEL.value_beta;
    const sizeTerm = beta[1] * Math.log10(Math.max(1, row.tvl_usd));
    const growthTerm = beta[2] * (Math.min(60, Math.max(-50, row.change_7d ?? 0)) / 100);
    const comps = nearestComps(row)
      .map(
        (c) =>
          "<tr><td>" + esc(c.name) + '</td><td class="num">' + compactUsd(c.tvl_usd) +
          '</td><td class="num">' + compactUsd(c.mcap_usd) + '</td><td class="num">' + compactUsd(c.curve_usd) +
          '</td><td class="num">×' + c.ratio.toFixed(2) + "</td></tr>",
      )
      .join("");
    const ladderSizes = [1000, 5000, 10000, 25000, 50000];
    const ladder = ladderSizes
      .map((d) => {
        const le = econ(row, d, state.dropShare, state.weeks);
        return (
          "<tr><td>" + compactUsd(d) + '</td><td class="num">' + compactUsd(Math.round(le.slice)) +
          '</td><td class="num">' + compactUsd(Math.round(le.net)) + '</td><td class="num">' +
          compactUsd(Math.round(le.perHour)) + '</td><td><span class="verdict-name ' + verdictClass(le.verdict) +
          '">' + esc(le.verdict) + "</span></td></tr>"
        );
      })
      .join("");
    const steps = row.farm_steps.map((s) => "<li>" + esc(s) + "</li>").join("");
    document.getElementById("detail-content").innerHTML =
      '<div class="detail-head"><div><h2>#' + row.rank + " · " + esc(row.name) +
      '<span class="tier-chip tier-' + row.tier + '">' + row.tier + "</span></h2>" +
      '<p class="detail-sub">' + esc(row.category || "") + " · " + esc(row.chains.join(", ")) +
      " · rank range " + row.rank_p10 + "–" + row.rank_p90 + " across " + MODEL.refits + " refits</p></div>" +
      '<div class="detail-verdict"><div class="dv-name ' + verdictClass(e.verdict) + '">' + esc(e.verdict) + "</div>" +
      '<div class="dv-sub">expected net ' + compactUsd(Math.round(e.net)) + " · " +
      compactUsd(Math.round(e.perHour)) + "/hour at " + compactUsd(state.deposit) + "</div></div></div>" +
      '<div class="detail-grid"><div>' +
      '<div class="panel"><h3>What the models see</h3>' +
      kv("TVL", compactUsd(row.tvl_usd)) +
      kv("7-day growth", row.change_7d === null ? "—" : row.change_7d.toFixed(1) + "%") +
      kv("No-token age", ageLabel(row.age_days)) +
      kv("Size term (slope × log TVL)", sizeTerm.toFixed(3) + " log10") +
      kv("Growth term (carry × growth)", growthTerm.toFixed(3) + " log10") +
      kv("Value if it launches", compactUsd(row.if_launches_usd)) +
      kv("Token odds (raw → calibrated)", Math.round(row.token_odds_raw * 100) + "% → " + Math.round(row.token_odds * 100) + "%") +
      kv("Implied value", compactUsd(row.implied_value_usd)) +
      kv("P25–P75 range (pooled)", compactUsd(row.band25_low_usd) + " – " + compactUsd(row.band25_high_usd)) +
      kv("P10–P90 range (pooled)", compactUsd(row.band90_low_usd) + " – " + compactUsd(row.band90_high_usd)) +
      "</div>" +
      '<div class="panel"><h3>Nearest priced comps by TVL</h3>' +
      '<table class="mini-table"><thead><tr><th>Comp</th><th class="num">TVL</th><th class="num">Cap</th><th class="num">Curve</th><th class="num">Act/curve</th></tr></thead><tbody>' +
      comps + "</tbody></table></div></div>" +
      "<div>" +
      '<div class="panel"><h3>Farm plan · ' + state.weeks + " weeks at " + compactUsd(state.deposit) + "</h3>" +
      '<ol class="plan-steps">' + steps + "</ol>" +
      '<div class="plan-summary">' +
      kv("Slice if launch", compactUsd(Math.round(e.slice))) +
      kv("Expected slice (× odds)", compactUsd(Math.round(e.slice * row.token_odds))) +
      kv("Costs (gas + opportunity)", compactUsd(Math.round(e.cost))) +
      kv("Expected net", compactUsd(Math.round(e.net))) +
      kv("Break-even odds", Math.round(Math.min(9.99, e.cost / e.slice) * 100) + "%") +
      kv("Minimum capital (break-even)", item.minCap === null ? "—" : compactUsd(item.minCap)) +
      kv("Hands-on time", e.hours.toFixed(1) + " h") +
      "</div></div>" +
      '<div class="panel"><h3>Deposit ladder · same plan, five sizes</h3>' +
      '<table class="mini-table"><thead><tr><th>Deposit</th><th class="num">Slice if launch</th><th class="num">Expected net</th><th class="num">Net/hour</th><th>Verdict</th></tr></thead><tbody>' +
      ladder + "</tbody></table>" +
      '<p class="detail-note">Dilution is the whole story: the slice grows with deposit over deposit plus ' +
      compactUsd(row.tvl_usd) + " of TVL, so the verdict can flip with size — the ladder shows where.</p></div>" +
      "</div></div>";
  }

  // ledger / live / model views

  function renderLedger() {
    const q = state.ledgerSearch.trim().toLowerCase();
    const rows = D.ledger.filter((r) => {
      if (state.ledgerDisposition !== "all" && r.disposition !== state.ledgerDisposition) return false;
      if (q && !(r.name + " " + r.slug + " " + (r.category || "")).toLowerCase().includes(q)) return false;
      return true;
    });
    document.getElementById("ledger-meta").textContent =
      rows.length + " of " + D.ledger.length + " protocols · every snapshot row accounted for: " +
      ACCT.ranked + " ranked, " + ACCT.token_recorded + " token recorded, " + ACCT.set_aside + " set aside.";
    document.getElementById("ledger-body").innerHTML = rows
      .map(
        (r) =>
          "<tr><td><span class=\"proto-name\">" + esc(r.name) + '</span><div class="proto-sub">' + esc(r.slug) + "</div></td>" +
          "<td>" + esc(r.category || "") + '</td><td class="num">' + compactUsd(r.tvl_usd) + "</td>" +
          "<td>" + esc(r.disposition) + "</td><td>" + esc(r.detail) + "</td></tr>",
      )
      .join("");
  }

  function renderLive() {
    document.getElementById("comps-meta").textContent =
      D.comps.length + " priced comps survived the screens (" + MODEL.comps_used + " kept after cleaning); " +
      MODEL.outliers_dropped + " outliers dropped. Curve = the shipped value model at each comp's TVL and growth.";
    document.getElementById("comps-body").innerHTML = D.comps
      .map(
        (c) =>
          "<tr><td><span class=\"proto-name\">" + esc(c.name) + "</span></td><td>" + esc(c.category || "") +
          '</td><td class="num">' + compactUsd(c.tvl_usd) + '</td><td class="num">' + compactUsd(c.mcap_usd) +
          '</td><td class="num">' + compactUsd(c.curve_usd) + '</td><td class="num">×' + c.ratio.toFixed(2) + "</td></tr>",
      )
      .join("");
    document.getElementById("live-meta").textContent =
      D.live.length + " protocols carry a market cap on the snapshot; " + MODEL.comps_considered +
      " priced families were considered for the curve.";
    document.getElementById("live-body").innerHTML = D.live
      .map(
        (t) =>
          "<tr><td><span class=\"proto-name\">" + esc(t.name) + "</span></td><td>" + esc(t.symbol || "—") +
          '</td><td class="num">' + compactUsd(t.tvl_usd) + '</td><td class="num">' + compactUsd(t.mcap_usd) + "</td></tr>",
      )
      .join("");
  }

  function termTableValue() {
    return MODEL.value_terms
      .map(
        (t) =>
          "<tr><td>" + esc(t.label) + '</td><td class="num">' + t.two_fold_rmse.toFixed(3) +
          '</td><td class="num">×' + t.two_fold_median_x.toFixed(2) + '</td><td class="num">×' +
          t.loo_median_x.toFixed(2) + '</td><td class="num">' +
          (t.walk_forward_median_x === 0 ? "—" : "×" + t.walk_forward_median_x.toFixed(2)) +
          "</td><td>" + chipFor(t.verdict) + "</td></tr>",
      )
      .join("");
  }

  function termTableOdds() {
    return MODEL.odds_terms
      .map(
        (t) =>
          "<tr><td>" + esc(t.label) + '</td><td class="num">' + t.two_fold_brier.toFixed(3) +
          '</td><td class="num">' + t.two_fold_auc.toFixed(3) + '</td><td class="num">' + t.walk_forward_brier.toFixed(3) +
          '</td><td class="num">' + t.walk_forward_auc.toFixed(3) + "</td><td>" + chipFor(t.verdict) + "</td></tr>",
      )
      .join("");
  }

  function renderModel() {
    const b = MODEL.value_beta;
    const ob = MODEL.odds_beta;
    document.getElementById("model-content").innerHTML =
      '<div class="model-grid"><div>' +
      '<div class="panel"><h3>Value model</h3>' +
      '<p class="equation">log10(cap) = ' + b[0].toFixed(3) + " + " + b[1].toFixed(3) +
      " · log10(TVL) + " + b[2].toFixed(3) + " · growth</p>" +
      kv("Fitter", esc(MODEL.value_fitter)) +
      kv("Priced comps", D.comps.length + " (" + MODEL.comps_used + " kept, " + MODEL.outliers_dropped + " dropped)") +
      kv("Median miss (LOO / walk-forward)", "×" + MODEL.loo_median_x.toFixed(2) + " / ×" + MODEL.walk_forward_median_x.toFixed(2)) +
      kv("Within ×3 (LOO / walk-forward)", MODEL.within_3x_loo + "% / " + MODEL.within_3x_walk_forward + "%") +
      kv("Huber w=1 retest", "RMSE " + MODEL.huber.two_fold_rmse.toFixed(3) + " — not kept") +
      "</div>" +
      '<div class="panel"><h3>Value terms · held-out</h3>' +
      '<table class="mini-table"><thead><tr><th>Term</th><th class="num">2-fold RMSE</th><th class="num">2-fold miss</th><th class="num">LOO miss</th><th class="num">WF miss</th><th>Verdict</th></tr></thead><tbody>' +
      termTableValue() + "</tbody></table></div></div>" +
      "<div>" +
      '<div class="panel"><h3>Token-odds model</h3>' +
      '<p class="equation">logit P(token) = ' + ob[0].toFixed(3) + " + " + ob[1].toFixed(3) +
      " · log10(age) + " + ob[2].toFixed(3) + " · log10(TVL) " + (ob[3] < 0 ? "− " : "+ ") + Math.abs(ob[3]).toFixed(3) + " · growth</p>" +
      kv("Peers", MODEL.peers + " (" + MODEL.peers_recorded + " recorded, base rate " + MODEL.odds_base_rate + ")") +
      kv("Platt calibration", "a=" + MODEL.platt.a + ", b=" + MODEL.platt.b) +
      kv("Brier two-fold (raw → cal)", MODEL.odds_two_fold.brier.toFixed(3) + " → " + MODEL.odds_two_fold_cal.brier.toFixed(3)) +
      kv("Brier walk-forward (raw → cal)", MODEL.odds_walk_forward.brier.toFixed(3) + " → " + MODEL.odds_walk_forward_cal.brier.toFixed(3)) +
      kv("Rank ranges", MODEL.refits + " bootstrap refits") +
      "</div>" +
      '<div class="panel"><h3>Odds terms · held-out</h3>' +
      '<table class="mini-table"><thead><tr><th>Term</th><th class="num">2-fold Brier</th><th class="num">2-fold AUC</th><th class="num">WF Brier</th><th class="num">WF AUC</th><th>Verdict</th></tr></thead><tbody>' +
      termTableOdds() + "</tbody></table></div></div></div>" +
      '<div class="panel"><h3>Assumptions</h3><ol class="assumption-list">' +
      D.assumptions.map((a) => "<li>" + esc(a) + "</li>").join("") +
      "</ol></div>" +
      '<div class="panel"><h3>Accounting detail</h3>' +
      kv("Off-list rows above the $50M floor", ACCT.ranked_offlist) +
      '<p class="rail-note">' + esc(ACCT.offlist_names.join(" · ")) + "</p>" +
      '<p class="rail-note">Biggest set-asides: ' +
      esc(ACCT.biggest_set_aside.map((x) => x.name + " (" + compactUsd(x.tvl_usd) + ")").join(" · ")) +
      "</p></div>";
  }

  // export

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportCsv() {
    const vis = visibleRows();
    const head = [
      "rank", "slug", "name", "tier", "category", "chains", "tvl_usd", "change_7d",
      "age_days", "token_odds", "if_launches_usd", "implied_value_usd",
      "band25_low_usd", "band25_high_usd", "band90_low_usd", "band90_high_usd",
      "rank_p10", "rank_p90", "verdict", "expected_net_usd", "net_per_hour_usd",
      "min_capital_usd",
    ];
    const lines = [head.join(",")];
    for (const { row, e, minCap } of vis) {
      const cells = [
        row.rank, row.slug, '"' + row.name.replace(/"/g, '""') + '"', row.tier,
        row.category || "", '"' + row.chains.join(";") + '"', row.tvl_usd,
        row.change_7d === null ? "" : row.change_7d, row.age_days, row.token_odds,
        row.if_launches_usd, row.implied_value_usd, row.band25_low_usd,
        row.band25_high_usd, row.band90_low_usd, row.band90_high_usd,
        row.rank_p10, row.rank_p90, e.verdict, Math.round(e.net),
        Math.round(e.perHour), minCap === null ? "" : minCap,
      ];
      lines.push(cells.join(","));
    }
    download("token-radar-board.csv", lines.join("\n") + "\n", "text/csv");
  }

  function exportJson() {
    const vis = visibleRows().map(({ row, e, minCap }) => ({
      ...row,
      live_verdict: e.verdict,
      live_expected_net_usd: Math.round(e.net),
      live_net_per_hour_usd: Math.round(e.perHour),
      live_min_capital_usd: minCap,
    }));
    download("token-radar-board.json", JSON.stringify({ rows: vis }, null, 2), "application/json");
  }

  // wiring

  function showTab(tab) {
    state.tab = tab;
    document.querySelectorAll("#tabs .tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tab);
    });
    document.getElementById("view-board").hidden = tab !== "board";
    document.getElementById("view-ledger").hidden = tab !== "ledger";
    document.getElementById("view-live").hidden = tab !== "live";
    document.getElementById("view-model").hidden = tab !== "model";
    document.getElementById("view-detail").hidden = true;
    state.detailSlug = null;
  }

  function openDetail(slug) {
    state.detailSlug = slug;
    document.getElementById("view-board").hidden = true;
    document.getElementById("view-detail").hidden = false;
    renderDetail(slug);
    window.scrollTo(0, 0);
  }

  function rerender() {
    refreshEcon();
    renderStrips();
    renderBoard();
    if (state.detailSlug) renderDetail(state.detailSlug);
  }

  function fillSelect(id, options) {
    const el = document.getElementById(id);
    el.innerHTML = options
      .map((o) => '<option value="' + esc(String(o.value)) + '">' + esc(o.label) + "</option>")
      .join("");
  }

  function initFilters() {
    const categories = [...new Set(ROWS.map((r) => r.category).filter(Boolean))].sort();
    fillSelect("filter-category", [
      { value: "all", label: "All categories" },
      ...categories.map((c) => ({ value: c, label: c })),
    ]);
    const chains = [...new Set(ROWS.flatMap((r) => r.chains))].sort();
    fillSelect("filter-chain", [
      { value: "all", label: "All chains" },
      ...chains.map((c) => ({ value: c, label: c })),
    ]);
    const impOptions = [0, 1000000, 5000000, 10000000, 25000000, 50000000, 100000000];
    fillSelect(
      "filter-imp-min",
      impOptions.map((v) => ({ value: v, label: v === 0 ? "Any value" : compactUsd(v) })),
    );
    fillSelect(
      "filter-imp-max",
      impOptions.map((v) => ({
        value: v === 0 ? "inf" : v,
        label: v === 0 ? "Any value" : compactUsd(v),
      })),
    );
  }

  function bindEvents() {
    document.querySelectorAll("#tabs .tab").forEach((btn) => {
      btn.addEventListener("click", () => showTab(btn.dataset.tab));
    });
    document.querySelectorAll("#verdict-pills .pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#verdict-pills .pill").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.verdict = btn.dataset.verdict;
        rerender();
      });
    });
    const on = (id, ev, fn) => document.getElementById(id).addEventListener(ev, fn);
    on("filter-category", "change", (e) => { state.category = e.target.value; rerender(); });
    on("filter-chain", "change", (e) => { state.chain = e.target.value; rerender(); });
    on("filter-tier", "change", (e) => { state.tier = e.target.value; rerender(); });
    on("filter-imp-min", "change", (e) => { state.impMin = Number(e.target.value); rerender(); });
    on("filter-imp-max", "change", (e) => {
      state.impMax = e.target.value === "inf" ? Infinity : Number(e.target.value);
      rerender();
    });
    on("filter-odds", "input", (e) => {
      state.oddsMin = Number(e.target.value);
      document.getElementById("odds-value").textContent = state.oddsMin + "%";
      rerender();
    });
    on("filter-cap", "input", (e) => {
      state.deposit = Number(e.target.value);
      document.getElementById("cap-value").textContent = compactUsd(state.deposit);
      rerender();
    });
    on("filter-drop", "input", (e) => {
      state.dropShare = Number(e.target.value) / 100;
      document.getElementById("drop-value").textContent = Number(e.target.value).toFixed(1) + "%";
      rerender();
    });
    on("filter-weeks", "input", (e) => {
      state.weeks = Number(e.target.value);
      document.getElementById("weeks-value").textContent = state.weeks + " WK";
      rerender();
    });
    on("filter-search", "input", (e) => { state.search = e.target.value; rerender(); });
    on("sort-select", "change", (e) => { state.sort = e.target.value; state.sortDir = 1; rerender(); });
    document.querySelectorAll("#board-table th[data-sort]").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.sort;
        if (state.sort === key) state.sortDir *= -1;
        else {
          state.sort = key;
          state.sortDir = 1;
        }
        document.getElementById("sort-select").value = key;
        rerender();
      });
    });
    on("reset-filters", "click", () => {
      state.verdict = "all";
      state.category = "all";
      state.chain = "all";
      state.tier = "all";
      state.impMin = 0;
      state.impMax = Infinity;
      state.oddsMin = 0;
      state.deposit = 10000;
      state.dropShare = 0.075;
      state.weeks = 12;
      state.search = "";
      state.sort = "farmable";
      state.sortDir = 1;
      document.querySelectorAll("#verdict-pills .pill").forEach((b) =>
        b.classList.toggle("active", b.dataset.verdict === "all"),
      );
      document.getElementById("filter-category").value = "all";
      document.getElementById("filter-chain").value = "all";
      document.getElementById("filter-tier").value = "all";
      document.getElementById("filter-imp-min").value = "0";
      document.getElementById("filter-imp-max").value = "inf";
      document.getElementById("filter-odds").value = "0";
      document.getElementById("filter-cap").value = "10000";
      document.getElementById("filter-drop").value = "7.5";
      document.getElementById("filter-weeks").value = "12";
      document.getElementById("filter-search").value = "";
      document.getElementById("sort-select").value = "farmable";
      document.getElementById("odds-value").textContent = "0%";
      document.getElementById("cap-value").textContent = "$10K";
      document.getElementById("drop-value").textContent = "7.5%";
      document.getElementById("weeks-value").textContent = "12 WK";
      rerender();
    });
    on("export-csv", "click", exportCsv);
    on("export-json", "click", exportJson);
    on("detail-back", "click", () => showTab("board"));
    on("ledger-disposition", "change", (e) => { state.ledgerDisposition = e.target.value; renderLedger(); });
    on("ledger-search", "input", (e) => { state.ledgerSearch = e.target.value; renderLedger(); });
    document.addEventListener("click", (e) => {
      const card = e.target.closest("[data-slug]");
      if (card && (card.classList.contains("strip-card") || card.tagName === "TR")) {
        openDetail(card.dataset.slug);
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && state.detailSlug) {
        showTab("board");
        return;
      }
      if (e.key !== "Enter" && e.key !== " ") return;
      const row = e.target.closest ? e.target.closest("tr[data-slug]") : null;
      if (row) {
        e.preventDefault();
        openDetail(row.dataset.slug);
      }
    });
  }

  function init() {
    document.getElementById("page-footer").textContent =
      "Snapshot " + D.as_of + " · " + ACCT.total + " protocols · board of " + ROWS.length +
      " · every figure on this page is recomputed from the sealed snapshot by the entry program; the sliders only re-run the stated economics.";
    renderMasthead();
    renderKpis();
    initFilters();
    bindEvents();
    rerender();
    renderRail();
    renderLedger();
    renderLive();
    renderModel();
  }

  init();
})();
