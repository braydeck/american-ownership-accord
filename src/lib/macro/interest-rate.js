// Interest-rate closure (BUILD-BRIEF piece 3; ruled 2026-12-07, fourth ruling). The average nominal
// rate on debt held by the public is the world real rate plus s x (federal debt held by the public
// over GDP less its Year-0 level) plus inflation, clamped as in the engine. s is the published
// reduced-form debt effect (DEBT_RATE_BP), which already contains crowding out and the convenience
// yield; foreign borrowing is reported but does not feed back into the rate. Owners require the
// Treasury real rate plus the equity premium. The engine's Treasury-tranche credit is not applied.
// The debt feedback reaches the stock of debt as it matures (card 6, profileRolledComponent).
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

// Size check (default null: the linear term, unchanged): the slope changes above a debt/GDP level.
// p.macroDebtRateAbove = { from, bpStart, bpEnd, to }: slope macroDebtRateBp up to `from`; at `from` it
// is bpStart bp per point, rising linearly to bpEnd at `to`, then bpEnd beyond. bpStart = bpEnd gives a
// kink. The debt term is the integral of the slope over debt/GDP, so a rising slope is convex.
const bpRate = bp => bp / 1e4 * 100;
export function debtTermIntegral(p, x) {
  const s0 = debtRateSlope(p), A = p.macroDebtRateAbove;
  if (!A || x <= A.from) return s0 * x;
  const a = bpRate(A.bpStart), b = bpRate(A.bpEnd), w = A.to - A.from, u = Math.min(x, A.to) - A.from;
  const ramp = w > 0 ? a * u + (b - a) * u * u / (2 * w) : 0;
  return s0 * A.from + ramp + (x > A.to ? b * (x - A.to) : 0);
}
export const debtTermBetween = (p, x, x0) => p.macroDebtRateAbove ? debtTermIntegral(p, x) - debtTermIntegral(p, x0) : debtRateSlope(p) * (x - x0);

const CBO_DEBT_SLOPE = I.DEBT_RATE_BP.central / 1e4 * 100;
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
    return e.rate - e.inflation - worldDebtAdjustment(p, yr);
  }
  return typeof p.macroWorldRate === 'number' ? p.macroWorldRate : I.WORLD_REAL_RATE;
}
// The debt effect the 'cbo' world rate takes out of CBO's average rate (CBO's own 2 bp slope x CBO's start-of-year
// debt/GDP less its FY2025 level; CBO's published rate embeds CBO's slope whatever slope the paths use, Neveu and
// Schafer 2024, CBO WP 2024-05, so the back-out never moves with macroDebtRateBp or macroDebtRateAbove); zero for a flat world rate.
export function worldDebtAdjustment(p, yr) {
  if (p.macroWorldRate !== 'cbo') return 0;
  const fy = 2025 + yr;
  return CBO_DEBT_SLOPE * (cboDebtGdp(fy - 1) - cboDebtGdp(2025));
}

// ── Rollover (card 6) ──
// Average maturity of marketable Treasury debt in years (I.DEBT_AVERAGE_MATURITY_YEARS, MSPD); 0 or
// false turns the rollover off, so the whole stock reprices each year as before.
export const debtMaturity = p => p.macroDebtMaturityYears === undefined || p.macroDebtMaturityYears === null
  ? I.DEBT_AVERAGE_MATURITY_YEARS : (p.macroDebtMaturityYears || 0);
// How the stock reprices when the rollover is on: 'profile' (default) along the MSPD maturity profile
// (I.DEBT_MATURITY_PROFILE); 'average', the earlier single rate of 1/maturity a year.
export const debtRolloverMode = p => p.macroDebtRollover ?? 'profile';
// Cumulative share of the stock repricing within n years, F(n); F(0) = 0, F(n >= 30) = 1. Default:
// FRNs at their weekly reset (I.DEBT_MATURITY_PROFILE); p.macroDebtFrnAtReset = false counts them to
// maturity (I.DEBT_MATURITY_PROFILE_FRN_TO_MATURITY), the earlier profile.
const cumulative = prof => prof.reduce((a, m) => (a.push(a[a.length - 1] + m), a), [0]);
const PROFILE_CUM = { reset: cumulative(I.DEBT_MATURITY_PROFILE), maturity: cumulative(I.DEBT_MATURITY_PROFILE_FRN_TO_MATURITY) };
export const debtProfileCum = p => PROFILE_CUM[(p?.macroDebtFrnAtReset ?? true) ? 'reset' : 'maturity'];
const maturedWithin = (n, cum) => n <= 0 ? 0 : n >= cum.length - 1 ? 1 : cum[n];
// Rolled-over component on the stock under the maturity profile. hist[i] = { dPrev, comp } for the
// path's year i + 1: the stock before that year's repricing (last year's start-of-year stock) and the
// component a dollar priced that year carries. init: the component on the stock outstanding at Year 0.
// Constant composition: at every date the stock's remaining maturities follow the profile, so of the
// stock before year s, the share 1 - F(t - s + 1) has not matured by the end of year t. Working back
// from this year, the amount still carrying year s's component is the stock left unpriced since
// before s less that left since before s + 1. With a constant stock this is the profile itself (the
// share last priced j years ago is the share maturing in bucket j + 1); net new borrowing is priced
// in the year it is issued; when the stock falls faster than it matures (a running minimum), the
// most recently priced debt is retired first [U].
export function profileRolledComponent(hist, stock, init, cum = PROFILE_CUM.reset) {
  const t = hist.length;
  if (!(stock > 0)) return hist[t - 1].comp;
  let later = stock, sum = 0;
  for (let s = t; s >= 1; s--) {
    const unpriced = Math.min(later, hist[s - 1].dPrev * (1 - maturedWithin(t - s + 1, cum)));
    sum += (later - unpriced) * hist[s - 1].comp;
    later = unpriced;
    if (later <= 0) break;
  }
  return (sum + later * init) / stock;
}
// Share of the start-of-year stock carrying this year's market rate: the 1/maturity of last year's
// stock that matured, plus net new borrowing ('average' mode).
export function rolloverShare(stock, prevStock, maturity) {
  if (!(stock > 0)) return 1;
  return Math.min(1, (prevStock / maturity + Math.max(0, stock - prevStock)) / stock);
}
// The part of the market real rate that reaches the stock through rollover.
//   'debtTerms' (default): the path's debt term less the debt effect taken out of CBO's average rate,
//     s x (own debt/GDP - CBO's). CBO's average rate on debt held by the public is already an average
//     over the stock, so it passes through as published.
//   'all': the whole world real rate plus the debt term.
// The Accord's growth term (closureRate growthTerm, a size check) is a path-specific market-rate
// addition like the debt term, so it reaches the stock the same way.
export function rolloverComponent(p, yr, terms) {
  const own = terms.growthTerm != null ? terms.debtTerm + terms.growthTerm : terms.debtTerm;
  return p.macroRolloverScope === 'all' ? terms.worldReal + own : own - worldDebtAdjustment(p, yr);
}
// Rate on the stock of debt from the market rate (closureRate) and the path's rolled-over
// component (the previous year's, blended with this year's at the rollover share). Clamped as the
// market rate is.
export function debtRate(rate, lagged, component, stochastic) {
  const unclamped = rate.nominal - rate.terms.clamp + (lagged - component);
  const nominal = stochastic ? Math.max(STOCHASTIC_RATE_FLOOR, unclamped) : Math.min(RATE_CEILING, Math.max(RATE_FLOOR, unclamped));
  return { nominal, real: nominal - rate.terms.inflation, rolloverLag: lagged - component, clamp: nominal - unclamped };
}

// debtGdp, debtGdp0: federal debt held by the public over GDP at the start of the year and at Year 0.
// shock (growth-core.js corporateYear; null without a draw): { real: the structural rate shock, added
// to the world real rate; inflation: the drawn inflation deviation, added to the engine's inflation }.
// p.macroDebtTermFloorGdp: below this debt/GDP the debt term is held at its value there. Default
// (undefined): the lowest projected debt in the 2 bp estimate's sample, 7.3% of GDP (I.DEBT_RATE_SAMPLE_GDP,
// Neveu and Schafer 2024, CBO WP 2024-05, Figure 3); null or false restores the linear term at every
// debt level; a number sets the bound.
export const debtTermFloor = p => p.macroDebtTermFloorGdp === undefined ? I.DEBT_RATE_SAMPLE_GDP.min
  : typeof p.macroDebtTermFloorGdp === 'number' ? p.macroDebtTermFloorGdp : null;
export const debtTermOf = (p, debtGdp, debtGdp0) => {
  const floor = debtTermFloor(p);
  return debtTermBetween(p, floor != null ? Math.max(debtGdp, floor) : debtGdp, debtGdp0);
};
// growthTerm (growth-core.js growthRateTerm; null unless p.macroGrowthRateCoef is set): the Accord's
// growth-gap addition to the real rate, a size check outside the framework's rule.
export function closureRate(p, yr, debtGdp, debtGdp0, shock = null, growthTerm = null) {
  const world = worldRealRate(p, yr), debtTerm = debtTermOf(p, debtGdp, debtGdp0);
  const own = growthTerm != null ? debtTerm + growthTerm : debtTerm, g = growthTerm != null ? { growthTerm } : {};
  if (shock) {
    const infl = p.inflationRate + shock.inflation;
    const unclampedS = world + shock.real + own + infl;
    const nominalS = Math.max(STOCHASTIC_RATE_FLOOR, unclampedS);
    return { nominal: nominalS, real: nominalS - infl,
      terms: { worldReal: world, worldRealShock: shock.real, debtTerm, ...g, inflation: infl, clamp: nominalS - unclampedS } };
  }
  const unclamped = world + own + p.inflationRate;
  const nominal = Math.min(RATE_CEILING, Math.max(RATE_FLOOR, unclamped));
  return { nominal, real: nominal - p.inflationRate,
    terms: { worldReal: world, debtTerm, ...g, inflation: p.inflationRate, clamp: nominal - unclamped } };
}
