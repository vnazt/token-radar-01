/* Northbeam farm economics. Modelled drop (a labelled assumption):
   implied x DROP_SHARE x position/TVL. Fees: typical per-tx costs on the
   cheapest chain; 17 tx over 12 weeks, 2.75 hands-on hours. The snapshot
   records no points programme, so none is invented. Estimates only. */
(function (g) {
'use strict';
var POSITION = 7500, DROP_SHARE = 0.075, WEEKS = 12, HANDS_H = 2.75, TXS = 17;
var LADDER = [1000, 2500, 7500, 15000, 30000];
var CHAIN_FEE = { Ethereum: 3, Solana: 0.25, Base: 0.4, Arbitrum: 0.4, Optimism: 0.4, Polygon: 0.1,
  BNB: 0.3, Avalanche: 0.5, Monad: 0.2, Hyperliquid: 0.5, Sui: 0.1, Aptos: 0.1, Berachain: 0.2,
  Sonic: 0.1, Sei: 0.1, Tron: 1, Bitcoin: 2, Bittensor: 0.5 };
function cheapestChain(chains) {
  var best = null, fee = 0.6;
  (chains || []).forEach(function (c) {
    var f = CHAIN_FEE[c] === undefined ? 0.6 : CHAIN_FEE[c];
    if (best === null || f < fee) { best = c; fee = f; }
  });
  return { chain: best || 'its cheapest chain', fee: fee };
}
function economics(row, position, dropShare) {
  var pos = position || POSITION, share = dropShare === undefined ? DROP_SHARE : dropShare;
  var cc = cheapestChain(row.chains);
  var drop = row.implied * share * pos / Math.max(1, row.tvl), fees = cc.fee * TXS;
  var net = drop - fees, carry = pos * 0.04 * WEEKS / 52;
  var verdict = net / HANDS_H >= 50 && net > carry ? 'Farm now' : net > 0 ? 'Marginal' : 'Skip';
  return { chain: cc.chain, fee: cc.fee, drop: drop, fees: fees, net: net, carry: carry,
    netHour: net / HANDS_H, verdict: verdict, position: pos, dropShare: share };
}
/* Smallest ladder deposit whose modelled net clears fees and carry. */
function minCapital(row) {
  for (var i = 0; i < LADDER.length; i++) {
    var e = economics(row, LADDER[i]);
    if (e.net > e.carry && e.net > 0) return LADDER[i];
  }
  return null;
}
function ladder(row) {
  return LADDER.map(function (pos) {
    var e = economics(row, pos);
    return { position: pos, drop: e.drop, fees: e.fees, net: e.net, carry: e.carry, netHour: e.netHour, verdict: e.verdict };
  });
}
  var ACTION = {
    Dexs: 'trade a small pair both ways, then leave modest liquidity only if you can withdraw it in one transaction',
    Lending: 'supply a blue-chip asset, borrow a small sum against it, and repay on schedule so both sides record you',
    Derivatives: 'open a small hedged position, close it inside the same week, and repeat; never leave leverage unattended',
    'Risk Curators': 'deposit into a vault whose curator and markets you can name — stacked vault risk is the real cost',
    RWA: 'buy the smallest eligible tranche only after reading who custodies the asset and how redemption settles',
    Yield: 'deposit into the plainest vault, harvest weekly, and never chase a boosted rate you cannot explain',
    'Yield Aggregator': 'deposit into the plainest vault, harvest weekly, and never chase a boosted rate you cannot explain',
    CDP: 'mint a small amount against over-collateral, keep the ratio dull, and repay ahead of any volatile week',
    'Basis Trading': 'run the cash-and-carry leg at small size and close both legs together; never leave one leg alone',
    'Onchain Capital Allocator': 'deposit into a vault whose curator and markets you can name — stacked vault risk is the real cost',
    Restaking: 'restake a small amount only if you can state the operator and slashing conditions in one sentence',
    'Prediction Market': 'place small priced bets you would defend in writing; guessing volume is just a fee donation',
    Payments: 'route a genuine small payment through it monthly so the activity is real use, not wash volume',
    Chain: 'bridge a small amount in, use two native apps weekly, and bridge back out once to prove the exit works',
    Indexes: 'hold the index position in the same wallet and rebalance only when the protocol itself does'
  };
function actionFor(cat) {
  return ACTION[cat] || 'use the core product at small size in a way you can explain, and log every transaction';
}
function money(v) { return '$' + Math.round(v).toLocaleString('en-US'); }
function gas(v) { return '$' + v.toFixed(2); }
/* Break-evens: position where net first clears 4% carry (null when the
   per-dollar drop never beats carry), and share where net is zero. */
function breakEven(row, position, dropShare) {
  var pos = position || POSITION, share = dropShare === undefined ? DROP_SHARE : dropShare;
  var e = economics(row, pos, share);
  var perDollar = row.implied * share / Math.max(1, row.tvl), carryRate = 0.04 * WEEKS / 52;
  var posNetCarry = perDollar > carryRate ? e.fees / (perDollar - carryRate) : null;
  var shareZero = row.implied > 0 ? e.fees * Math.max(1, row.tvl) / (row.implied * pos) : null;
  return { posNetCarry: posNetCarry, shareZero: shareZero, fees: e.fees };
}
/* Eight steps, each with hands-on time and gas cost. Totals: 17 tx,
   2.75 hands-on hours over 12 weeks. */
function steps(row) {
  var e = economics(row);
  var big = row.tvl >= 5e8, old = row.ageDays !== null && row.ageDays >= 730;
  var out = [
    'Day 1 (~10 min, no gas): set up a fresh wallet used only for ' + row.name + ' on ' + e.chain +
      ', its cheapest chain at ' + gas(e.fee) + ' a transaction; keep the seed on a hardware wallet or offline' +
      (row.watchlist ? '. It sits on the house watchlist.' : '.'),
    'Day 1 (~5 min, no gas): verify ' + row.name + ' on its DefiLlama page (slug ' + row.slug +
      ') and follow only the official app link from there; bookmark it and never sign anything sent by DM.',
    'Day 1 (~5 min, ~' + gas(e.fee) + ' gas): fund the wallet with the plan position of ' + money(POSITION) +
      ' plus a ' + money(Math.max(3, e.fee * 10)) + ' gas buffer on ' + e.chain + ' — one transfer transaction.',
    'Day 1 (~10 min, ~' + gas(e.fee) + ' gas): enter at plan size: ' + actionFor(row.category) + '.',
    'Weekly x12 (~10 min and ~' + gas(e.fee) + ' gas a week, ' + gas(e.fee * 12) + ' over the plan): repeat one qualifying action every week for 12 weeks — a small top-up, swap, borrow or vote — always from the same wallet so the activity reads as one farmer, in the same 10-minute sitting.'
  ];
  if (big) out.push('Weekly (no extra cost): at ' + money(row.tvl) + ' TVL your share is diluted, so consistency beats size; do not raise the position to chase the modelled drop.');
  if (old) out.push('Weekly (in the same 10 minutes, no gas): it has run ' + Math.round(row.ageDays / 30) + ' months recording no token; check its own points or rewards page in the same sitting and claim only through links the protocol itself publishes — never pay to claim.');
  else out.push('Weekly (in the same 10 minutes, no gas): check its own points or rewards page in the same 10 minutes and claim only through links the protocol itself publishes — never pay to claim.');
  out.push('Exit trigger (~5 min to check, ~' + gas(e.fee) + ' gas to exit): stop adding if TVL falls 20% from ' + money(row.tvl) +
    ' or the app asks for an approval you cannot read; queue an exit instead of averaging down.');
  out.push('Week 12 (~15 min, ~' + gas(e.fee * 2) + ' gas): log the wallet, dates, amounts and transaction hashes, then unwind in reverse order and move the funds back to cold storage. Plan totals: 17 transactions, ' + gas(e.fees) + ' in fees, 2.75 hands-on hours.');
  return out;
}
var api = { POSITION: POSITION, DROP_SHARE: DROP_SHARE, WEEKS: WEEKS, HANDS_H: HANDS_H, TXS: TXS,
  LADDER: LADDER, cheapestChain: cheapestChain, economics: economics, minCapital: minCapital,
  ladder: ladder, steps: steps, breakEven: breakEven };
g.NorthbeamFarm = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
