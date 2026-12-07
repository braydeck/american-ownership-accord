// Company values from payouts (BUILD-BRIEF piece 2; framework.md section 3, "company values from the
// payouts private and public holders receive, not a fixed multiple of GDP").
//
// Payouts follow the sources-and-uses identity for nonfinancial corporations (red-team FINDINGS 4.10:
// payouts are after-tax profit less net investment plus new borrowing):
//   payouts = profits x (1 - federal - state tax) - net investment + new debt - other uses
// where "other uses" (net acquisition of financial assets and the gap between NIPA and Z.1) is a
// constant share of GDP set so current law's Year-1 payouts equal the 2015-2024 average share [D].
// Value = present value of expected payouts to all holders, discounted at the closure's real rate
// plus an equity premium plus inflation. Expectations are the previous pass's path (perfect
// foresight once the passes converge; driver.js). Values are end-of-year, after that year's payout.

// Backward recursion V_t = (D_{t+1} + V_{t+1}) / (1 + R_{t+1}); Gordon terminal at the last year
// with payout growth equal to its average over the last ten years, held at least one point below R.
export function valuePath(D, R) {
  const H = D.length - 1;
  const g = Math.pow(D[H] / D[Math.max(1, H - 10)], 1 / Math.max(1, Math.min(10, H - 1))) - 1;
  const gT = Math.min(g, R[H] - 0.01);
  const V = new Array(H + 1);
  V.terminalFloorBinds = g > R[H] - 0.01;
  V[H] = D[H] * (1 + gT) / (R[H] - gT);
  for (let t = H - 1; t >= 0; t--) V[t] = (D[t + 1] + V[t + 1]) / (1 + R[t + 1]);
  return V;
}

// Equity premium that makes the Year-0 value of a payout path equal a target (bisection).
// rReal[t]: real closure rate in year t; infl: inflation; D[t]: nominal payouts (D[0] unused).
export function impliedPremium(D, rReal, infl, target) {
  let lo = -0.02, hi = 0.20;
  const v0 = erp => valuePath(D, rReal.map(r => r + erp + infl))[0];
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (v0(mid) > target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
