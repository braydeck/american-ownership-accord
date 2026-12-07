// Company values (BUILD-BRIEF piece 2; ruled 2026-12-07, sixth ruling: Tobin's q).
//
// Nonfinancial corporate value, equity plus debt, = q x replacement cost of nonfinancial assets
// (inputs.js NFC_REPLACEMENT_COST_GDP at Year 0, moving with the core's capital times the price
// level); equity = value less NFC debt. Financial-firm equity moves in proportion to nonfinancial
// equity and pass-through equity in proportion to nonfinancial equity without the repeal increase.
//   ln q_t = ln q0 + beta_t + b_t
//   beta_t = (1 - theta) beta_{t-1} + ln(x_t / x_{t-1}),  beta_0 = 0
//   x_t = (1 - state tax) x MPK_t / (required return_t + depreciation)   (Hayashi 1982 steady state,
//         federal tax excluded; the repeal enters through b)
//   b: ln(1 + repeal increase) on the Accord path at enactment, 0 on current law. Default
//      (macroQRepealPath 'decay', theory-session call 2026-12-07, Claude's interpretation): b decays
//      at theta like beta, so the increase is one more part of q's deviation and q reverts toward
//      the pre-enactment level, with no repeal term in the long run; the gain passes into a larger
//      capital stock (with adjustment costs, long-run q is set by adjustment costs, not the tax).
//      The driver x also falls as that capital raises MPK's denominator, so during the transition q
//      falls through both the reversion and the driver. 'permanent': b stays, and q reverts toward
//      the Accord's post-enactment level.
// Payouts (sources-and-uses identity, growth-core.js corporateYear) are the cash the public fund and
// trusts receive; the payout yield is payouts over nonfinancial equity. Values are end-of-year.
import * as I from '@/lib/macro/inputs';

const DELTA = I.DEPRECIATION_RATE;

export const qDriver = (mpk, rE) => (1 - I.STATE_CORP_TAX_RATE) * mpk / (rE + DELTA);

export const repealIncrease = p => typeof p.macroQRepeal === 'number' ? p.macroQRepeal : I.Q_REPEAL.central;

// Share of the present value of a payout path that private holders keep: payouts D[t] (nominal),
// public ownership share s[t], discount rates R[t] (nominal). Years 1..H.
export function privateShareOfValue(D, s, R) {
  let pv = 0, kept = 0, disc = 1;
  for (let t = 1; t < D.length; t++) {
    disc /= 1 + R[t];
    pv += D[t] * disc; kept += D[t] * (1 - (s[t] ?? s[s.length - 1] ?? 0)) * disc;
  }
  return pv > 0 ? kept / pv : null;
}
