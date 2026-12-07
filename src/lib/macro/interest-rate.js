// Interest-rate closure (BUILD-BRIEF piece 3; ruled 2026-12-07). The average rate on debt held by
// the public is the return owners earn on capital less the equity premium:
//   owners' real return rE solves userCost(rE) = m x alpha Y / K   (m: return share, see inputs.js)
//   real Treasury rate = rE - equity premium; nominal = real + inflation, clamped as in the engine.
// Capital comes from saving and partial openness (growth-core.js), so the rate moves only through
// capital per worker and the taxes and dilution owners face. No separate debt or demographic term:
// the published debt slopes (Laubach 2009; Neveu and Schafer 2024) are reduced-form and include
// crowding out, and no separately sourced non-crowding component was found. The engine's
// Treasury-tranche credit is not applied for the same reason. All debt reprices each year.
import * as I from '@/lib/macro/inputs';

export const RATE_FLOOR = 0.005, RATE_CEILING = 0.10; // the engine's clamps (MAX_INTEREST_RATE)
const DELTA = I.DEPRECIATION_RATE, PSI_N = I.NFC_CAPITAL_SHARE, PSI_GT = I.GROWTH_TAX_CAPITAL_SHARE, PHI_E = I.EQUITY_FINANCED_SHARE;

// User cost of capital: depreciation plus the owners' real return over the share they keep, for
// corporations (federal and state corporate tax), Growth Tax pass-throughs and other capital.
// omega: dilution wedge on equity-financed projects from the public fund and worker trusts.
export function userCost(rE, tauFed, omega) {
  const keep = 1 - PHI_E * omega;
  const corp = DELTA + rE / ((1 - tauFed - I.STATE_CORP_TAX_RATE) * keep);
  const pass = DELTA + rE / keep;
  const other = DELTA + rE;
  return 1 / (PSI_N / corp + (PSI_GT - PSI_N) / pass + (1 - PSI_GT) / other);
}

// Owners' real return at which the user cost equals a given marginal return (bisection; userCost
// rises with rE).
export function ownersReturn(marginalReturn, tauFed, omega) {
  let lo = -DELTA + 1e-6, hi = 1;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (userCost(mid, tauFed, omega) < marginalReturn) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// p: params (inflation); mpk: alpha Y/K; m: return share; erp: equity premium.
export function closureRate(p, { mpk, m, tauFed, omega, erp }) {
  const rE = ownersReturn(m * mpk, tauFed, omega);
  const unclamped = rE - erp + p.inflationRate;
  const nominal = Math.min(RATE_CEILING, Math.max(RATE_FLOOR, unclamped));
  return { nominal, real: nominal - p.inflationRate,
    terms: { ownersReturn: rE, premium: -erp, inflation: p.inflationRate, clamp: nominal - unclamped, mpkNet: mpk - DELTA } };
}
