// Interest-rate closure (BUILD-BRIEF piece 3; ruled 2026-12-07, fourth ruling). The average nominal
// rate on debt held by the public is the world real rate plus s x (federal debt held by the public
// over GDP less its Year-0 level) plus inflation, clamped as in the engine. s is the published
// reduced-form debt effect (DEBT_RATE_BP), which already contains crowding out and the convenience
// yield; foreign borrowing is reported but does not feed back into the rate. Owners require the
// Treasury real rate plus the equity premium. The engine's Treasury-tranche credit is not applied.
// All debt reprices each year.
import * as I from '@/lib/macro/inputs';
import { cboEcon, CBO_DEBT_PUBLIC } from '@/lib/cbo-baseline';

export const RATE_FLOOR = 0.005, RATE_CEILING = 0.10; // the engine's clamps (MAX_INTEREST_RATE)
// Stochastic runs (a shock draw): floor at 0% nominal, no ceiling (theory-session call, Claude's
// interpretation, 2026-12-07). Deterministic runs keep the engine's clamps.
export const STOCHASTIC_RATE_FLOOR = 0;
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

// s in rate units per unit of debt/GDP.
export const debtRateSlope = p => (p.macroDebtRateBp ?? I.DEBT_RATE_BP.central) / 1e4 * 100;

// CBO debt held by the public / GDP at the end of fiscal year fy, linear between published points.
export function cboDebtGdp(fy) {
  const pts = Object.entries(CBO_DEBT_PUBLIC).map(([y, d]) => [+y, d / 100]).sort((a, b) => a[0] - b[0]);
  if (fy <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (fy <= pts[i][0]) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    return y0 + (fy - x0) / (x1 - x0) * (y1 - y0);
  }
  return pts[pts.length - 1][1];
}

// World real rate in engine year yr (fiscal year 2025 + yr).
//   'flat' (case A): WORLD_REAL_RATE.
//   'cbo' (case B, default): CBO's average real rate on debt held by the public (nominal average rate
//     less GDP price inflation) less s x (CBO's start-of-year debt/GDP less its FY2025 level), so a
//     path with CBO's debt has CBO's real rate.
export function worldRealRate(p, yr) {
  if (p.macroWorldRate === 'cbo') {
    const fy = 2025 + yr, e = cboEcon(fy);
    return e.rate - e.inflation - debtRateSlope(p) * (cboDebtGdp(fy - 1) - cboDebtGdp(2025));
  }
  return typeof p.macroWorldRate === 'number' ? p.macroWorldRate : I.WORLD_REAL_RATE;
}

// debtGdp, debtGdp0: federal debt held by the public over GDP at the start of the year and at Year 0.
// shock (growth-core.js corporateYear; null without a draw): { real: the structural rate shock, added
// to the world real rate; inflation: the drawn inflation deviation, added to the engine's inflation }.
export function closureRate(p, yr, debtGdp, debtGdp0, shock = null) {
  const world = worldRealRate(p, yr), debtTerm = debtRateSlope(p) * (debtGdp - debtGdp0);
  if (shock) {
    const infl = p.inflationRate + shock.inflation;
    const unclampedS = world + shock.real + debtTerm + infl;
    const nominalS = Math.max(STOCHASTIC_RATE_FLOOR, unclampedS);
    return { nominal: nominalS, real: nominalS - infl,
      terms: { worldReal: world, worldRealShock: shock.real, debtTerm, inflation: infl, clamp: nominalS - unclampedS } };
  }
  const unclamped = world + debtTerm + p.inflationRate;
  const nominal = Math.min(RATE_CEILING, Math.max(RATE_FLOOR, unclamped));
  return { nominal, real: nominal - p.inflationRate,
    terms: { worldReal: world, debtTerm, inflation: p.inflationRate, clamp: nominal - unclamped } };
}
