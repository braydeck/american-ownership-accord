// Interest-rate closure (BUILD-BRIEF piece 3; ruled 2026-12-07). The US real rate is the world real
// rate plus a premium that rises with net foreign liabilities over GDP above their Year-0 level
// (debt-elastic premium, Schmitt-Grohe and Uribe 2003); owners require it plus the equity premium.
// The average rate on debt held by the public is the US real rate less the change in the Treasury
// convenience yield from Year 0, plus inflation, clamped as in the engine. The convenience yield
// falls as federal debt over GDP rises (Krishnamurthy and Vissing-Jorgensen; inputs.js), the debt
// effect that is not crowding out. The engine's Treasury-tranche credit is not applied. All debt
// reprices each year.
import * as I from '@/lib/macro/inputs';
import { cboEcon } from '@/lib/cbo-baseline';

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

// World real rate in engine year yr: flat (default) or CBO's average rate less CBO inflation ('cbo').
export function worldRealRate(p, yr) {
  if (p.macroWorldRate === 'cbo') { const e = cboEcon(2025 + yr); return e.rate - e.inflation; }
  return typeof p.macroWorldRate === 'number' ? p.macroWorldRate : I.WORLD_REAL_RATE;
}

// Convenience yield relative to Year 0: B ln(d / d0), with d federal debt held by the public over GDP.
export function convenienceYield(debtGdp, debtGdp0) {
  return I.CONVENIENCE_YIELD_SEMI_ELASTICITY * Math.log(Math.max(0.01, debtGdp) / debtGdp0);
}

// nflGap: net foreign liabilities over GDP less the Year-0 ratio. debtGdp, debtGdp0: federal debt
// over GDP at the start of the year and at Year 0. Returns the Treasury rate (nominal, real) and the
// US real rate owners discount at (usReal).
export function closureRate(p, yr, nflGap, debtGdp, debtGdp0) {
  const slope = (p.macroNflPremiumBp ?? I.NFL_PREMIUM_BP.central) / 1e4 * 100; // per unit of GDP
  const world = worldRealRate(p, yr), premium = slope * nflGap;
  const cy = convenienceYield(debtGdp, debtGdp0);
  const unclamped = world + premium - cy + p.inflationRate;
  const nominal = Math.min(RATE_CEILING, Math.max(RATE_FLOOR, unclamped));
  return { nominal, real: nominal - p.inflationRate, usReal: world + premium,
    terms: { worldReal: world, nflPremium: premium, convenienceYield: -cy, inflation: p.inflationRate, clamp: nominal - unclamped } };
}
