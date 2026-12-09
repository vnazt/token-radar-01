/* Northbeam Radar — shared model.
   One file, two readers: main.ts requires it to build board.json, and the
   dashboard page loads it to refit in the browser, so the board on screen
   and the board on disk are the same numbers by construction.
   Inputs are only the sealed snapshot's own fields; no protocol name is
   hardcoded anywhere below.
   Odds: logistic regression for "records a token", judged out-of-fold and
   walk-forward; a term is kept only when it lowers Brier and raises AUC.
   Value: Huber regression of log10 market cap over priced peers, judged
   out-of-fold; a term is kept only when it cuts the median miss without
   inflating RMSE. Placebos are fitted and printed as rejected.
   Implied value = value-if-it-launches x token odds. Every figure carries
   its measured miss next to it; nothing here is a promise. */
(function (g) {
  'use strict';
  var DAY = 86400000;
  var WRAPPED_CATS = { Bridge: 1, 'Canonical Bridge': 1, 'Liquid Staking': 1,
    'Liquid Restaking': 1, 'Restaked BTC': 1, CEX: 1 };
  var VERSION_TAIL = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
  var WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
  var EXCHANGE_HEAD = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

  function num(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
  function clip(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function hasToken(p) { return !!(p.gecko_id || p.symbol); }
  function ageDays(p, asOfMs) {
    if (!p.listed_at) return null;
    var t = Date.parse(String(p.listed_at).slice(0, 10) + 'T00:00:00Z');
    return isFinite(t) ? Math.max(0, Math.round((asOfMs - t) / DAY)) : null;
  }
  function stem(slug) { return String(slug).replace(/-(v\d+(\.\d+)?|\d+(\.\d+)?)$/, ''); }
  /* 1 when a sibling in the same slug family already records a token:
     either a version-stripped stem twin holds a token, or this slug is a
     prefix kin of a token slug (a family head with token siblings). */
  function familyFlag(p, tokenSlugs, tokenStems) {
    if (tokenStems[stem(p.slug)] && !tokenSlugs[p.slug]) return 1;
    for (var s in tokenSlugs) {
      if (s.length >= 4 && (p.slug.indexOf(s + '-') === 0 || s.indexOf(p.slug + '-') === 0)) return 1;
    }
    return 0;
  }
  /* Why a protocol is set aside instead of ranked; mirrors the watchlist rule. */
  function setAside(p) {
    if (hasToken(p)) return 'token recorded';
    if (WRAPPED_CATS[p.category]) return 'wrapped / staked / bridge / CEX';
    if (VERSION_TAIL.test(p.name || '')) return 'version tail';
    if (WRAPPED_WORD.test(p.name || '') || EXCHANGE_HEAD.test(p.name || '')) return 'wrapped / exchange name';
    return null;
  }
  function raw(p, asOfMs, fam) {
    var age = ageDays(p, asOfMs);
    return {
      lt: Math.log10(Math.max(1, num(p.tvl_usd, 0))) - 8,
      age: age === null ? 1.5 : Math.min(age / 365.25, 6),
      ageKnown: age === null ? 0 : 1,
      ch: clip(num(p.change_7d, 0), -40, 40) / 20,
      chains: Math.log1p((p.chains || []).length),
      fam: fam || 0,
      cat: p.category || 'Uncategorised',
      slugLen: String(p.slug).length / 20
    };
  }
  function dot(a, b) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
  function solve(A, b) {
    var n = b.length, i, j, k;
    for (i = 0; i < n; i++) {
      var piv = i;
      for (k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[piv][i])) piv = k;
      var ta = A[i]; A[i] = A[piv]; A[piv] = ta;
      var tb = b[i]; b[i] = b[piv]; b[piv] = tb;
      for (k = i + 1; k < n; k++) {
        var f = A[k][i] / (A[i][i] || 1e-12);
        for (j = i; j < n; j++) A[k][j] -= f * A[i][j];
        b[k] -= f * b[i];
      }
    }
    var w = new Array(n).fill(0);
    for (i = n - 1; i >= 0; i--) {
      var s = b[i];
      for (j = i + 1; j < n; j++) s -= A[i][j] * w[j];
      w[i] = s / (A[i][i] || 1e-12);
    }
    return w;
  }
  function hashSlug(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0) % 5;
  }
  function auc(y, s) {
    var pos = [], neg = [], i, j, win = 0;
    for (i = 0; i < y.length; i++) (y[i] ? pos : neg).push(s[i]);
    for (i = 0; i < pos.length; i++) for (j = 0; j < neg.length; j++)
      win += pos[i] > neg[j] ? 1 : pos[i] === neg[j] ? 0.5 : 0;
    return win / Math.max(1, pos.length * neg.length);
  }
  function brier(y, s) {
    var t = 0; for (var i = 0; i < y.length; i++) t += (s[i] - y[i]) * (s[i] - y[i]);
    return t / Math.max(1, y.length);
  }
  function quantile(sorted, q) {
    if (!sorted.length) return 0;
    var at = clip(q, 0, 1) * (sorted.length - 1), lo = Math.floor(at);
    return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (at - lo);
  }
  function sigmoid(z) { return 1 / (1 + Math.exp(-z)); }
  function logit(p) { p = clip(p, 1e-6, 1 - 1e-6); return Math.log(p / (1 - p)); }

  /* ---------------- odds: logistic, Newton steps, L2 lambda 1 ---------------- */
  var ODDS_SPECS = [
    ['No-token age', ['age'], 0],
    ['+ size (log TVL)', ['age', 'lt'], 0],
    ['+ 7-day growth', ['age', 'lt', 'ch'], 0],
    ['+ category rate (shrunk)', ['age', 'lt', 'ch'], 10],
    ['+ family records a token', ['age', 'lt', 'ch', 'fam'], 10],
    ['+ chain count', ['age', 'lt', 'ch', 'fam', 'chains'], 10],
    ['placebo: slug length', ['age', 'lt', 'ch', 'fam', 'slugLen'], 10]
  ];
  function catRateEncoder(train, shrink) {
    var base = 0, agg = {};
    train.forEach(function (r) {
      base += r.y;
      var a = agg[r.cat] || (agg[r.cat] = { n: 0, k: 0 }); a.n++; a.k += r.y;
    });
    base /= Math.max(1, train.length);
    return function (cat) {
      var a = agg[cat] || { n: 0, k: 0 };
      return ((a.k + shrink * base) / (a.n + shrink) - base) * 2;
    };
  }
  function oddsX(r, spec, enc) {
    var x = [1];
    spec.forEach(function (k) { x.push(r[k]); });
    if (enc) x.push(enc(r.cat));
    return x;
  }
  function fitLogistic(X, y, lambda) {
    var n = X[0].length, w = new Array(n).fill(0), it, i, j;
    for (it = 0; it < 100; it++) {
      var grad = new Array(n).fill(0), H = [];
      for (i = 0; i < n; i++) H.push(new Array(n).fill(0));
      X.forEach(function (x, r) {
        var p = sigmoid(dot(w, x)), d = p - y[r], v = p * (1 - p) + 1e-9;
        for (i = 0; i < n; i++) {
          grad[i] += x[i] * d;
          for (j = 0; j < n; j++) H[i][j] += x[i] * x[j] * v;
        }
      });
      for (i = 1; i < n; i++) { grad[i] += lambda * w[i]; H[i][i] += lambda; }
      var step = solve(H, grad), mx = 0;
      for (i = 0; i < n; i++) { w[i] -= step[i]; mx = Math.max(mx, Math.abs(step[i])); }
      if (mx < 1e-10) break;
    }
    return w;
  }
  function oddsPredict(train, rows, spec, shrink) {
    var enc = shrink ? catRateEncoder(train, shrink) : null;
    var w = fitLogistic(train.map(function (r) { return oddsX(r, spec, enc); }),
      train.map(function (r) { return r.y; }), 1);
    return { w: w, enc: enc, p: rows.map(function (r) { return sigmoid(dot(w, oddsX(r, spec, enc))); }) };
  }
  function oofOdds(train, spec, shrink) {
    var oof = new Array(train.length);
    for (var k = 0; k < 5; k++) {
      var tr = [], te = [], idx = [];
      train.forEach(function (r, i) {
        if (hashSlug(r.slug) === k) { te.push(r); idx.push(i); } else tr.push(r);
      });
      oddsPredict(tr, te, spec, shrink).p.forEach(function (p, j) { oof[idx[j]] = p; });
    }
    return oof;
  }
  function wfOdds(train, spec, shrink) {
    var byDate = train.slice().sort(function (a, b) { return a.listed - b.listed; });
    var wfY = [], wfP = [];
    for (var b = 1; b < 5; b++) {
      var cut = Math.floor(byDate.length * b / 5);
      var end = Math.floor(byDate.length * (b + 1) / 5);
      oddsPredict(byDate.slice(0, cut), byDate.slice(cut, end), spec, shrink)
        .p.forEach(function (p, j) { wfP.push(p); wfY.push(byDate[cut + j].y); });
    }
    return { y: wfY, p: wfP };
  }
  function fitPlatt(y, p) {
    var X = p.map(function (v) { return [1, logit(v)]; });
    var w = fitLogistic(X, y, 0.01);
    return { a: w[1], b: w[0] };
  }
  function applyPlatt(pl, p) { return sigmoid(pl.a * logit(p) + pl.b); }
  /* Nested Platt: the calibration is fitted only on out-of-fold predictions
     inside each training window, never on the block it is judged on. */
  function nestedPlattWf(train, spec, shrink) {
    var byDate = train.slice().sort(function (a, b) { return a.listed - b.listed; });
    var wfY = [], rawP = [], calP = [];
    for (var b = 1; b < 5; b++) {
      var cut = Math.floor(byDate.length * b / 5);
      var end = Math.floor(byDate.length * (b + 1) / 5);
      var tr = byDate.slice(0, cut), te = byDate.slice(cut, end);
      var inner = oofOdds(tr, spec, shrink);
      var pl = fitPlatt(tr.map(function (r) { return r.y; }), inner);
      oddsPredict(tr, te, spec, shrink).p.forEach(function (p, j) {
        rawP.push(p); calP.push(applyPlatt(pl, p)); wfY.push(te[j].y);
      });
    }
    return { y: wfY, rawBrier: brier(wfY, rawP), calBrier: brier(wfY, calP) };
  }
  function oddsEvidence(train) {
    var y = train.map(function (r) { return r.y; });
    var base = y.reduce(function (a, b) { return a + b; }, 0) / y.length;
    var out = [{ term: 'Base rate', brier: brier(y, y.map(function () { return base; })),
      auc: 0.5, wfBrier: null, wfAuc: null, kept: null }];
    ODDS_SPECS.forEach(function (sp) {
      var oof = oofOdds(train, sp[1], sp[2]);
      var wf = wfOdds(train, sp[1], sp[2]);
      out.push({ term: sp[0], brier: brier(y, oof), auc: auc(y, oof),
        wfBrier: brier(wf.y, wf.p), wfAuc: auc(wf.y, wf.p), oof: oof });
    });
    /* Each term must beat the last KEPT spec, not merely the row above it,
       so a placebo is judged against the shipped model it would replace. */
    var lastKept = 0;
    for (var i = 1; i < out.length; i++) {
      out[i].kept = out[i].brier < out[lastKept].brier && out[i].auc > out[lastKept].auc;
      if (out[i].kept && i < out.length - 1) lastKept = i;
    }
    var shipped = lastKept;
    out.shipped = shipped;
    var sp = ODDS_SPECS[shipped - 1];
    out.platt = nestedPlattWf(train, sp[1], sp[2]);
    out.plattKept = out.platt.calBrier < out.platt.rawBrier;
    if (out.plattKept) {
      var oofAll = oofOdds(train, sp[1], sp[2]);
      out.plattFit = fitPlatt(y, oofAll);
    }
    return out;
  }

  /* ------------- value: Huber regression, shrunk category offset ------------- */
  var VALUE_SPECS = [
    ['Flat multiple of TVL', [], 0],
    ['Size curve (log TVL)', ['lt'], 0],
    ['+ category offset (shrunk)', ['lt'], 20],
    ['+ no-token age', ['lt', 'age'], 20],
    ['+ chain count', ['lt', 'age', 'chains'], 20],
    ['+ 7-day growth', ['lt', 'age', 'chains', 'ch'], 20],
    ['placebo: slug length', ['lt', 'age', 'chains', 'slugLen'], 20]
  ];
  function valueX(r, spec) {
    var x = [1];
    spec.forEach(function (k) { x.push(r[k]); });
    return x;
  }
  function fitHuber(X, y, lambda) {
    var n = X[0].length;
    function weighted(wt) {
      var A = [], b = new Array(n).fill(0), i, j;
      for (i = 0; i < n; i++) A.push(new Array(n).fill(0));
      X.forEach(function (x, r) {
        for (i = 0; i < n; i++) {
          b[i] += wt[r] * x[i] * y[r];
          for (j = 0; j < n; j++) A[i][j] += wt[r] * x[i] * x[j];
        }
      });
      for (i = 1; i < n; i++) A[i][i] += lambda;
      return solve(A, b);
    }
    var w = weighted(y.map(function () { return 1; }));
    for (var it = 0; it < 60; it++) {
      var wt = y.map(function (v, r) {
        var e = Math.abs(v - dot(w, X[r]));
        return Math.min(1, 0.5 / Math.max(e, 1e-9));
      });
      var w2 = weighted(wt), mx = 0;
      w2.forEach(function (v, i) { mx = Math.max(mx, Math.abs(v - w[i])); });
      w = w2;
      if (mx < 1e-10) break;
    }
    return w;
  }
  function valueFit(peers, spec, shrink) {
    var X = peers.map(function (r) { return valueX(r, spec); });
    var y = peers.map(function (r) { return r.logCap; });
    var w = fitHuber(X, y, 1), offsets = {}, counts = {};
    if (shrink) {
      var agg = {};
      peers.forEach(function (r, i) {
        var a = agg[r.cat] || (agg[r.cat] = { n: 0, sum: 0 });
        a.n++; a.sum += y[i] - dot(w, X[i]);
      });
      Object.keys(agg).forEach(function (c) {
        counts[c] = agg[c].n;
        offsets[c] = clip((agg[c].sum / agg[c].n) * (agg[c].n / (agg[c].n + shrink)), -0.6, 0.6);
      });
    }
    return { w: w, offsets: offsets, counts: counts, spec: spec,
      predict: function (r) { return dot(w, valueX(r, spec)) + (offsets[r.cat] || 0); },
      parts: function (r) {
        var out = { intercept: w[0], cat: offsets[r.cat] || 0 };
        spec.forEach(function (k, i) { out[k] = w[i + 1] * r[k]; });
        return out;
      } };
  }
  function oofValue(peers, spec, shrink) {
    var oof = new Array(peers.length);
    for (var k = 0; k < 5; k++) {
      var tr = [], te = [], idx = [];
      peers.forEach(function (r, i) {
        if (hashSlug(r.slug) === k) { te.push(r); idx.push(i); } else tr.push(r);
      });
      var fit = valueFit(tr, spec, shrink);
      te.forEach(function (r, j) { oof[idx[j]] = fit.predict(r); });
    }
    return oof;
  }
  function wfValue(peers, spec, shrink) {
    var byDate = peers.slice().sort(function (a, b) { return a.listed - b.listed; });
    var resid = [];
    for (var b = 1; b < 5; b++) {
      var cut = Math.floor(byDate.length * b / 5);
      var end = Math.floor(byDate.length * (b + 1) / 5);
      var fit = valueFit(byDate.slice(0, cut), spec, shrink);
      byDate.slice(cut, end).forEach(function (r) { resid.push(r.logCap - fit.predict(r)); });
    }
    return resid;
  }
  function valueEvidence(peers) {
    var out = [];
    VALUE_SPECS.forEach(function (sp) {
      var oof = oofValue(peers, sp[1], sp[2]);
      var errs = peers.map(function (r, i) { return Math.abs(r.logCap - oof[i]); });
      var sorted = errs.slice().sort(function (a, b) { return a - b; });
      var rmse = Math.sqrt(peers.reduce(function (s, r, i) {
        var e = r.logCap - oof[i]; return s + e * e;
      }, 0) / peers.length);
      out.push({ term: sp[0], miss: Math.pow(10, quantile(sorted, 0.5)), rmse: rmse,
        within4: errs.filter(function (e) { return e < Math.log10(4); }).length / errs.length,
        oof: oof });
    });
    /* Size is judged on RMSE (it sets the scale); every later term must
       beat the last KEPT spec: cut the median miss without RMSE +0.01. */
    var lastKept = 0;
    for (var i = 1; i < out.length; i++) {
      out[i].kept = i === 1 ? out[i].rmse < out[lastKept].rmse
        : out[i].miss < out[lastKept].miss && out[i].rmse < out[lastKept].rmse + 0.01;
      if (out[i].kept && i < out.length - 1) lastKept = i;
    }
    var shipped = lastKept;
    out.shipped = shipped;
    var sp = VALUE_SPECS[shipped];
    out.wfResid = wfValue(peers, sp[1], sp[2]);
    var wfErrs = out.wfResid.map(Math.abs).sort(function (a, b) { return a - b; });
    out.wfMiss = Math.pow(10, quantile(wfErrs, 0.5));
    return out;
  }
  /* Bands from out-of-fold residuals; coverage also measured walk-forward. */
  function residualBands(peers, oof, wfResid) {
    var resid = peers.map(function (r, i) { return r.logCap - oof[i]; })
      .sort(function (a, b) { return a - b; });
    var q = function (v) { return quantile(resid, v); };
    function cov(list, lo, hi) {
      return list.filter(function (e) { return e >= lo && e <= hi; }).length / Math.max(1, list.length);
    }
    return { p10: q(0.1), p25: q(0.25), p75: q(0.75), p90: q(0.9),
      cov50: cov(resid, q(0.25), q(0.75)), cov80: cov(resid, q(0.1), q(0.9)),
      wfCov50: cov(wfResid, q(0.25), q(0.75)), wfCov80: cov(wfResid, q(0.1), q(0.9)) };
  }
  function mulberry(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) >>> 0;
      var t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /* Bootstrap rank ranges: refit both models on resampled peers (seeded). */
  function bootstrapRanks(train, peers, rows, oddsSpec, valueSpec, platt, rounds) {
    var rand = mulberry(20261114), ranks = rows.map(function () { return []; });
    for (var b = 0; b < rounds; b++) {
      var tr = [], pe = [], i;
      for (i = 0; i < train.length; i++) tr.push(train[Math.floor(rand() * train.length)]);
      for (i = 0; i < peers.length; i++) pe.push(peers[Math.floor(rand() * peers.length)]);
      var odds = oddsPredict(tr, rows, oddsSpec[1], oddsSpec[2]).p;
      if (platt) odds = odds.map(function (p) { return applyPlatt(platt, p); });
      var vf = valueFit(pe, valueSpec[1], valueSpec[2]);
      var vals = rows.map(function (r, j) { return Math.pow(10, vf.predict(r)) * odds[j]; });
      var order = vals.map(function (v, j) { return [v, j]; })
        .sort(function (a, c) { return c[0] - a[0] || (rows[a[1]].slug < rows[c[1]].slug ? -1 : 1); });
      order.forEach(function (pair, rank) { ranks[pair[1]].push(rank + 1); });
    }
    return ranks.map(function (list) {
      var s = list.slice().sort(function (a, b) { return a - b; });
      return [Math.round(quantile(s, 0.1)), Math.round(quantile(s, 0.9))];
    });
  }

  var api = { WRAPPED_CATS: WRAPPED_CATS, num: num, clip: clip, hasToken: hasToken,
    ageDays: ageDays, stem: stem, familyFlag: familyFlag, setAside: setAside, raw: raw,
    hashSlug: hashSlug, auc: auc, brier: brier, quantile: quantile,
    ODDS_SPECS: ODDS_SPECS, VALUE_SPECS: VALUE_SPECS,
    oddsPredict: oddsPredict, oddsEvidence: oddsEvidence,
    valueFit: valueFit, valueEvidence: valueEvidence,
    residualBands: residualBands, bootstrapRanks: bootstrapRanks,
    applyPlatt: applyPlatt };
  g.NorthbeamModel = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
