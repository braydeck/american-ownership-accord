// Growth core (BUILD-BRIEF piece 1) plus the per-year state for company values (piece 2, Tobin's q,
// valuation.js) and the interest-rate closure (piece 3, ruled 2026-12-07). fiscal-engine.js calls these hooks when
// params.macroCoreOn is true; with it false nothing here runs. Inputs and sources: inputs.js.
// Deterministic.
//
// Output: Y = A K^alpha L^(1-alpha), times the level channels the core does not replace
// (codetermination, housing, entrepreneurship, the high case's late drift, health job mobility).
//   L: native population (current law) or native population plus added residents weighted by the
//      engine's arrival-output path, times the hours response from the engine's labor-supply channel.
//   K: private nonresidential fixed capital. Net investment follows a target at the user cost of the
//      Treasury real rate plus the equity premium: capital moves with its target's expected growth and
//      closes CAPITAL_ADJUSTMENT_SPEED of the gap each year (error-correction form). Target:
//      K* = c (A / uc)^(1/(1-alpha)) L - DEFICIT_CROWDING x E, c set so Year-0 capital is at its
//      current-law target; E is cumulated real federal borrowing above the Year-0 deficit ratio.
//   Deficit offsets (CBO's split, DEFICIT_OFFSETS): federal borrowing above the Year-0 deficit / GDP
//      (FEDERAL_DEFICIT_FY2025) raises private saving the same year (DEFICIT_SAVING_COEF); the private
//      saving response net of lower saving out of national income is calibrated to 43 cents per
//      dollar and the investment response (the user cost through the debt effect on the rate, plus
//      the direct crowding term) to 33 cents (scripts/measures/calibrate-crowding.mjs); borrowing
//      from abroad is the remainder.
//   Open economy: domestic saving (NET_PRIVATE_SAVING_RATE x national income plus the offset, plus
//      federal saving, minus the change in debt with unit-sale proceeds excluded as asset sales) less
//      domestic investment (business net investment plus a residual share of GDP for other investment
//      net of other saving, set so current law's Year-1 borrowing from abroad is FOREIGN_BORROWING_GDP)
//      is borrowed from abroad and added to net foreign liabilities, which set net income paid abroad
//      but not the rate. The Treasury rate (interest-rate.js) is the world real rate plus the
//      published debt effect on federal debt over GDP, measured at the start of the year on last
//      year's GDP.
//   uc: user cost (interest-rate.js), depreciation plus the required real return over the share
//      owners keep. The Accord removes the federal tax; the public fund and worker trust add a
//      dilution wedge on equity-financed projects (red-team FINDINGS 3.6, credited design).
//   A: exogenous within a run. Calibrated so the current-law path reproduces the baseline real GDP
//      growth (CBO's economic projections, cbo-baseline.js CBO_ECON, or the engine's
//      baseRealGdpGrowth): the residual Y_target / (K^alpha L^(1-alpha)) on the previous pass's
//      current-law capital, or, on the first pass, growth of (1-alpha)(g_target - population growth).
// National income = GDP less net income paid abroad: the Year-0 foreign portfolio scaled with GDP
// (a Year-0 residual share of GDP, FOREIGN_DEBT_SHARE of Year-0 debt at this year's Treasury rate, and
// FOREIGN_EQUITY_SHARE of after-tax corporate profits, diluted by the public fund and worker
// trusts) plus this year's Treasury rate on net foreign liabilities above their Year-0 ratio to GDP
// [U: marginal liabilities earn the US rate].
// Shocks (piece 4, params.macroShockDraw; shocks.js; theory-session calls, Claude's interpretation,
// 2026-12-07; Brayden may reverse). Given the same draw, the two paths are independent:
//   TFP level z: current-law real GDP growth = central growth + drawn growth deviation, with capital
//     predetermined in the year (closed form: z = target GDP / (TFP K^alpha L^(1-alpha))); the Accord
//     takes the same z. After current law crosses the market-access threshold, z and the current-law
//     reference output move with the drawn deviation on the central path (outputCL).
//   rate: each path's real Treasury rate = world real rate + the drawn real-rate deviation (the same
//     on both paths) + 2 bp x (the path's own debt/GDP - Year-0 debt/GDP). Stochastic bounds: floor 0%
//     nominal, no ceiling (interest-rate.js).
// Valuation: q = q from the driver on the path's central inputs, its rate input moved only by the
// path's own debt-driven rate deviation from its central path, times exp(x), x_t = rho x_{t-1} + e_t,
// e_t the drawn Z.1 valuation innovation (the residual of the AR(1) on ln q that sets rho), the same x
// on both paths (valuesYear).
// Inflation: the drawn deviation is added to the engine's inflation path (yearInflation).
// Draw-years where a path's rate falls below the floor are held there and recorded in M.shock.inv.
// After the draw ends (Year SHOCK_YEARS) the TFP level holds and the other shocks are
// zero. Expectations (payouts, rates, ownership shares, the TFP calibration) come from the
// deterministic passes: the draws are not foreseen.
import * as I from '@/lib/macro/inputs';
import { closureRate, userCost, worldRealRate, debtMaturity, debtRolloverMode, profileRolledComponent, debtProfileCum, rolloverShare, rolloverComponent, debtRate } from '@/lib/macro/interest-rate';
import { EXUS_POOL_DIVIDEND_YIELD } from '@/lib/macro/shock-history';
import { qDriver, repealIncrease, privateShareOfValue } from '@/lib/macro/valuation';
import { cboEcon } from '@/lib/cbo-baseline';
import { shockPath } from '@/lib/macro/shocks';

const ALPHA = I.CAPITAL_ELASTICITY, DELTA = I.DEPRECIATION_RATE;
const PSI_N = I.NFC_CAPITAL_SHARE;
export const MACRO_EXPECTATION_HORIZON = 120;

const targetGrowth = (p, yr) => (p.macroGrowthBaseline ?? 'cbo') === 'cbo' ? cboEcon(2025 + yr).realGrowth : p.baseRealGdpGrowth;

// Dilution wedge for a project started in year t: 1 - PV-weighted private share of its returns over
// the private share that pays for it. Returns decay with depreciation and are discounted at rE.
function dilutionWedge(sNow, sPath, t, rE) {
  if (!sPath) return 0;
  const q = (1 - DELTA) / (1 + rE);
  let w = 0, kept = 0;
  for (let k = 1, wk = q; k <= 80; k++, wk *= q) {
    const s = sPath[Math.min(sPath.length - 1, t + k)] ?? sNow;
    w += wk; kept += wk * (1 - s);
  }
  return Math.max(0, 1 - kept / ((1 - sNow) * w));
}

// exp: the previous pass's paths ({ A, C } per path arrays, tfp), or null on the first pass.
// p.macroFreeze ({ tfp, o, X } from another run's macroState): holds the TFP path and the Year-1
// residuals fixed, for experiments that perturb current law (scripts/measures/calibrate-crowding.mjs).
export function initMacro(p, exp) {
  const fz = p.macroFreeze;
  const Y0 = p.startingGdp, L0 = p.startingPopulation;
  const K0 = I.CAPITAL_OUTPUT_2024 * Y0;
  const A0 = Y0 / (Math.pow(K0, ALPHA) * Math.pow(L0, 1 - ALPHA));
  const H = MACRO_EXPECTATION_HORIZON;
  const tfp = [A0], yTarget = [Y0];
  for (let t = 1; t <= H + 1; t++) {
    yTarget[t] = yTarget[t - 1] * (1 + targetGrowth(p, t));
    const n = Math.log(1 + p.populationGrowthRate);
    tfp[t] = fz?.tfp ? fz.tfp[Math.min(fz.tfp.length - 1, t)] : exp?.C?.K?.[t] ? yTarget[t] / (Math.pow(exp.C.K[t], ALPHA) * Math.pow(L0 * Math.pow(1 + p.populationGrowthRate, t), 1 - ALPHA))
      : tfp[t - 1] * Math.exp((1 - ALPHA) * (Math.log(1 + targetGrowth(p, t)) - n));
  }
  const nfcEq0 = (p.macroEquityTarget === 'q3_2025' ? I.NFC_EQUITY_GDP.q3_2025 : I.NFC_EQUITY_GDP.avg2015_2025) * Y0;
  const finEq0 = p.financialGrowthTaxOn ? p.financialEquityGdp * Y0 : 0;
  const passEq0 = p.passThroughGrowthTaxOn ? p.passThroughEquityGdp * Y0 : 0;
  const r0 = worldRealRate(p, 1);
  // Equity premium: a fixed value (macroErp) or Damodaran's implied premium of 1 October 2025.
  const erp = typeof p.macroErp === 'number' ? p.macroErp : I.EQUITY_PREMIUM_DAMODARAN_2025_10;
  const K1 = K0 * Math.exp(Math.log(tfp[1] / A0) / (1 - ALPHA) + Math.log(1 + p.populationGrowthRate));
  const n0 = I.NET_FOREIGN_LIABILITIES_T_2025Q3 * 1e12 / Y0;
  // Tobin's q at Year 0: replacement cost at its Z.1 share of GDP; q0 makes q0 x replacement cost
  // equal Year-0 equity plus NFC debt. x0: Hayashi's driver at Year 0.
  const debt0 = I.NFC_DEBT_GDP * Y0, rc0 = I.NFC_REPLACEMENT_COST_GDP * Y0, q0 = (nfcEq0 + debt0) / rc0;
  const x0 = qDriver(ALPHA * Y0 / K0, r0 + erp), b0 = Math.log(1 + repealIncrease(p));
  const path = b => ({ K: K1, Lprev: L0, debtPrev: debt0, rRealPrev: r0, sPrev: 0, nfl: n0 * Y0, yPrevNom: Y0,
    beta: 0, xPrev: x0, b, excessDebt: 0,
    eqShock: 0,
    out: { K: [K0], D: [0], Dnr: [0], rReal: [r0], s: [0], V: [], EV: [], q: [], nfp: [], ni: [], nfl: [n0], Vn: [], Pl: [], VnFloor: [], mpk: [], rE: [] } });
  // Shock draw: drawn deviations, the central path, and the TFP level solved each year (z, z[0] = 1).
  let shock = null;
  if (p.macroShockDraw != null) {
    if (!p.__macroCentral) throw new Error('macroShockDraw needs the central path (p.__macroCentral, driver.js)');
    shock = { ...shockPath(p.macroShockDraw), index: p.macroShockDraw, central: p.__macroCentral, z: [1],
      inv: { rateFloorCL: [], rateFloorAccord: [] }, clYPrev: Y0 };
    // Diagnostic only (run-draws.mjs spread by shock family): p.__macroShockFamilies lists the
    // families kept; the others' drawn deviations are set to zero on the same bootstrap years.
    if (p.__macroShockFamilies) {
      const keep = new Set(p.__macroShockFamilies);
      for (const [fam, keys] of Object.entries(SHOCK_FAMILIES)) {
        if (!keep.has(fam)) for (const k of keys) shock[k] = shock[k].map(() => 0);
      }
    }
  }
  // o: other domestic investment net of other saving, share of GDP (set in savingYear).
  return { p, exp, Y0, L0, K0, K1, A0, tfp, yTarget, nfcEq0, finEq0, passEq0, erp, r0, n0, d0: p.startingDebt / Y0,
    debt0, rc0, q0, x0, b0, deficitRef: I.FEDERAL_DEFICIT_FY2025 / Y0,
    crowding: p.macroDeficitCrowding ?? I.DEFICIT_CROWDING, shock,
    lnc: null, X: fz?.X ?? null, nfpOther: null, o: fz?.o ?? null, A: path(b0), C: withYear0(path(0), nfcEq0) };
}
// Current law's Year-0 nonfinancial equity and price level, for the first year's equity return.
function withYear0(S, v0) { S.out.Vn[0] = v0; S.out.Pl[0] = 1; return S; }

const tfpDet = (M, yr) => M.tfp[Math.min(M.tfp.length - 1, yr)];
const tfpAt = (M, yr) => M.shock ? tfpDet(M, yr) * M.shock.z[Math.min(M.shock.z.length - 1, yr)] : tfpDet(M, yr);
// Shock families for the diagnostic split: the drawn series the engine reads (shockAt), grouped.
// Equity is the US valuation innovation (Z.1 ln q) plus the ex-US pool return; the S&P real return
// (e) is drawn for validation only and is not read by the engine.
export const SHOCK_FAMILIES = { realGdpGrowth: ['g'], realRateFederal: ['r'], inflation: ['pi'], equity: ['v', 'x'] };
// Year yr's drawn deviations (zero after the draw ends), or null without a draw.
export function shockAt(M, yr) {
  const s = M.shock;
  if (!s) return null;
  const i = yr - 1, ok = i >= 0 && i < s.g.length;
  return { g: ok ? s.g[i] : 0, real: ok ? s.r[i] : 0, valuation: ok ? s.v[i] : 0, inflation: ok ? s.pi[i] : 0, exUs: ok ? s.x[i] : 0, inDraw: ok };
}
// Inflation in year yr: the engine's path plus the draw's deviation.
export const yearInflation = (M, yr) => M.shock ? M.p.inflationRate + shockAt(M, yr).inflation : M.p.inflationRate;
// AMCF diversified pool: a passive, market-weighted index of all shares outside the US, developed
// and emerging (Brayden's 2026-12-11 ruling). Emerging markets are 26.4% of it (EXUS_EMERGING_WEIGHT,
// FTSE Global All Cap, 30 November 2026). Expected real USD total return: the world real rate plus
// the equity premium, with no separate emerging premium and no expected currency change. A draw adds
// the developed ex-US return deviation (JST / French history, shock-history.js) to the whole pool:
// French's emerging-markets series starts in 1989 and cannot cover the 1950-2025 draw history.
// Cash yield: Damodaran's January 2026 developed and emerging dividend yields blended by market
// weight (EXUS_POOL_DIVIDEND_YIELD); the rest of the total return is price change.
export function exUsYear(M, yr) {
  const real = worldRealRate(M.p, yr) + M.erp + (M.shock ? shockAt(M, yr).exUs : 0);
  const nominal = (1 + real) * (1 + yearInflation(M, yr)) - 1;
  return { nominal, yield: EXUS_POOL_DIVIDEND_YIELD, priceReturn: nominal - EXUS_POOL_DIVIDEND_YIELD };
}

// Current-law potential output in year yr (real, Year-0 dollars).
// With a draw, this is where the year's TFP level is solved (called before outputAccord). The draw
// sets current law's real GDP growth to the central growth plus the drawn deviation; the TFP level z
// that does so on current law's own capital is the growth shock both paths take, and this output is
// the current-law reference the Accord's level and rigid spending are measured against. Once current
// law's debt has passed the market-access threshold (s.clCrossedYear, set by the engine at the end of
// the crossing year), current law is no longer measured and its capital runs down with the debt
// spiral, so the link stops reading its capital (p.macroClCrossingCut, default on): the reference
// keeps growing at the central growth plus the drawn deviation from its last value, and z moves as
// that rule moves current law's central output, z_t = z_{t-1} (1 + g_t c_{t-1} / c_t), c the central
// output. Both rules are the draw's own definition of current-law growth, applied without current
// law's capital.
export function outputCL(M, yr, nativePop) {
  const s = M.shock;
  const cut = s && s.clCrossedYear != null && yr > s.clCrossedYear && (M.p.macroClCrossingCut ?? true);
  if (s && s.z[yr] == null) {
    const d = shockAt(M, yr), c = s.central.clRealGdp;
    if (!d.inDraw) s.z[yr] = s.z[yr - 1];
    else if (cut) s.z[yr] = s.z[yr - 1] * (1 + d.g * c[yr - 1] / c[yr]);
    else {
      const factors = tfpDet(M, yr) * Math.pow(M.C.K, ALPHA) * Math.pow(nativePop, 1 - ALPHA);
      s.z[yr] = s.clYPrev * (c[yr] / c[yr - 1] + d.g) / factors;
    }
  }
  if (cut) {
    const d = shockAt(M, yr), c = s.central.clRealGdp;
    s.clYPrev *= c[yr] / c[yr - 1] + d.g;
    return s.clYPrev;
  }
  const y = tfpAt(M, yr) * Math.pow(M.C.K, ALPHA) * Math.pow(nativePop, 1 - ALPHA);
  if (s) s.clYPrev = y;
  return y;
}

// Accord potential output: laborPeople = effective persons, hours = 1 + hours response.
export function outputAccord(M, yr, laborPeople, hours, channels) {
  return tfpAt(M, yr) * Math.pow(M.A.K, ALPHA) * Math.pow(laborPeople * hours, 1 - ALPHA) * channels;
}

// Size check (p.macroGrowthRateCoef; null: none): coef x the trailing window-year mean of the gap
// between the Accord's and current law's real growth (per resident or total) in the same year, added to
// the Accord's real rate. Years <= 0 count as a zero gap, since both paths share the pre-enactment
// history. In a draw, each path's own drawn growth. Current law: none. Called for 'C' before 'A'.
function growthRateTerm(M, key, yr, q) {
  const p = M.p, S = M[key];
  if (p.macroGrowthRateCoef == null) return null;
  const perPerson = (p.macroGrowthRateMeasure ?? 'perPerson') === 'perPerson';
  if (S.gLevelPrev == null) S.gLevelPrev = perPerson ? p.startingGdp / p.startingPopulation : p.startingGdp;
  const level = perPerson ? q.realGdp / q.pop : q.realGdp;
  S.gNow = level / S.gLevelPrev - 1; S.gLevelPrev = level;
  if (key === 'C') return null;
  (S.gapHist ??= []).push(S.gNow - M.C.gNow);
  const w = p.macroGrowthRateWindow ?? 5, recent = S.gapHist.slice(-w);
  S.gapTrendNow = recent.reduce((t, x) => t + x, 0) / w;
  return p.macroGrowthRateCoef * S.gapTrendNow;
}

// Investment, profits and payouts for one path in year yr. Sets capital for yr + 1.
// q: { realGdp, priceLevel, labor (incl. hours), tauFed, sExpPath, federalDebt (start of year), pop }
export function corporateYear(M, key, yr, q) {
  const S = M[key], p = M.p;
  if (M.lnc == null) {
    const uc0 = userCost(M.r0 + M.erp, I.FEDERAL_CORP_TAX_RATE, 0);
    M.lnc = Math.log(M.K0) - (Math.log(M.A0) - Math.log(uc0)) / (1 - ALPHA) - Math.log(M.L0);
  }
  // This year's Treasury rate, from federal debt at the start of the year.
  const debtGdp = q.federalDebt / S.yPrevNom;
  const growthTerm = growthRateTerm(M, key, yr, q);
  let rate;
  if (M.shock) {
    // Each path: world real rate + the drawn real-rate deviation (the same on both paths) + the path's
    // own debt effect, so the two paths are independent given the draw. Theory-session call; Brayden
    // may reverse.
    const s = M.shock, d = shockAt(M, yr);
    rate = closureRate(p, yr, debtGdp, M.d0, { real: d.real, inflation: d.inflation }, growthTerm);
    if (rate.terms.clamp > 0) s.inv[key === 'C' ? 'rateFloorCL' : 'rateFloorAccord'][yr] = true;
  } else rate = closureRate(p, yr, debtGdp, M.d0, null, growthTerm);
  // Rate on the stock of debt (card 6): the rolled-over component reaches the stock as it matures,
  // along the MSPD maturity profile ('profile') or at 1/maturity a year ('average'); without the
  // rollover it is the market rate.
  const mat = debtMaturity(p);
  let debt = null;
  if (mat > 0) {
    const comp = rolloverComponent(p, yr, rate.terms), prevStock = S.debtStockPrev ?? q.federalDebt;
    // Debt issued before enactment carries no growth term (size check).
    const init = rate.terms.growthTerm != null ? comp - rate.terms.growthTerm : comp;
    if (debtRolloverMode(p) === 'average') {
      const w = rolloverShare(q.federalDebt, prevStock, mat);
      S.rollL = S.rollL == null ? init : (1 - w) * S.rollL + w * comp;
    } else {
      if (S.rollHist == null) { S.rollHist = []; S.rollInit = init; }
      S.rollHist.push({ dPrev: prevStock, comp });
      S.rollL = profileRolledComponent(S.rollHist, q.federalDebt, S.rollInit, debtProfileCum(p));
    }
    S.debtStockPrev = q.federalDebt;
    debt = debtRate(rate, S.rollL, comp, !!M.shock);
  }
  S.rateNow = { ...rate, debtGdp, debtNominal: debt ? debt.nominal : rate.nominal, debtReal: debt ? debt.real : rate.real,
    ...(debt ? { terms: { ...rate.terms, rolloverLag: debt.rolloverLag, debtRateClamp: debt.clamp } } : {}) };
  const rE = rate.real + M.erp;
  const omega = key === 'A' ? dilutionWedge(S.sPrev, q.sExpPath, yr, rE) : 0;
  const uc = userCost(rE, q.tauFed, omega);
  // Direct crowding: the target falls by DEFICIT_CROWDING real dollars per real dollar of cumulated
  // borrowing above the Year-0 deficit ratio (held above a tenth of the user-cost target).
  const kUc = Math.exp(M.lnc + (Math.log(tfpAt(M, yr)) - Math.log(uc)) / (1 - ALPHA) + Math.log(q.labor));
  const lnTarget = Math.log(Math.max(0.1 * kUc, kUc - M.crowding * S.excessDebt));
  const gap = lnTarget - Math.log(S.K);
  const expGrowth = Math.log(tfpDet(M, yr + 1) / tfpDet(M, yr)) / (1 - ALPHA) + Math.log(q.labor / S.Lprev);
  const Pl = q.priceLevel, Ynom = q.realGdp * Pl;
  // Gross investment cannot be negative.
  const Knext = Math.max((1 - DELTA) * S.K, S.K * Math.exp(expGrowth + (p.macroAdjustmentSpeed ?? I.CAPITAL_ADJUSTMENT_SPEED) * gap));
  const netInv = (Knext - S.K) * Pl;
  // NFC debt held at its Year-0 ratio to capital, so new borrowing finances net investment at that ratio.
  const nfcDebt = I.NFC_DEBT_GDP * M.Y0 * Knext / M.K1 * Pl;
  const newDebt = nfcDebt - S.debtPrev;
  const kappa0 = M.K0 / M.Y0;
  const profits = ((I.NFC_PROFIT_GDP + DELTA * PSI_N * kappa0) * q.realGdp - DELTA * PSI_N * S.K) * Pl;
  const afterTax = profits * (1 - q.tauFed - I.STATE_CORP_TAX_RATE);
  if (M.X == null && key === 'C' && yr === 1) M.X = (afterTax - PSI_N * netInv + newDebt) / Ynom - I.NFC_PAYOUT_GDP;
  const payouts = afterTax - PSI_N * netInv + newDebt - M.X * Ynom;
  const payoutsNoRepeal = payouts - (I.FEDERAL_CORP_TAX_RATE - q.tauFed) * profits;
  const res = { K: S.K, Knext, uc, omega, rE, gap, netInv, nfcDebt, newDebt, profits, afterTax, payouts, payoutsNoRepeal, nfl: S.nfl,
    priceLevel: Pl, mpk: ALPHA * q.realGdp / S.K, crowdingK: kUc - Math.exp(lnTarget) };
  S.Lprev = q.labor; S.debtPrev = nfcDebt; S.Kcur = S.K; S.K = Knext; S.netInvNow = netInv;
  S.out.K[yr] = res.K; S.out.D[yr] = payouts; S.out.Dnr[yr] = payoutsNoRepeal;
  return res;
}

// End of year yr: saving, investment and borrowing from abroad (nominal), which moves net foreign
// liabilities. publicSaving: federal saving (nominal). Federal borrowing above the Year-0 deficit
// ratio raises private saving by DEFICIT_SAVING_COEF per dollar and adds to the cumulated real
// borrowing that crowds the capital target.
export function savingYear(M, key, yr, { nominalGdp, nationalIncome, publicSaving, priceLevel }) {
  const S = M[key];
  const addedBorrowing = -publicSaving - M.deficitRef * nominalGdp;
  const offset = (M.p.macroPrivateSavingOffset ?? I.DEFICIT_SAVING_COEF) * addedBorrowing;
  const privateSaving = (M.p.macroNetPrivateSaving ?? I.NET_PRIVATE_SAVING_RATE) * nationalIncome + offset;
  S.excessDebt += addedBorrowing / priceLevel;
  const saving = privateSaving + publicSaving;
  if (M.o == null && key === 'C' && yr === 1) M.o = (I.FOREIGN_BORROWING_GDP * nominalGdp - S.netInvNow + saving) / nominalGdp;
  const investment = S.netInvNow + M.o * nominalGdp;
  const borrowing = investment - saving;
  S.nfl += borrowing; S.yPrevNom = nominalGdp; S.out.nfl[yr] = S.nfl / nominalGdp;
  return { privateSaving, privateSavingOffset: offset, addedBorrowing, publicSaving, saving, businessInvestment: S.netInvNow, investment, borrowing, nflEnd: S.nfl };
}

// Equity and enterprise values for a path in year yr (nominal, end of year), from Tobin's q
// (valuation.js). c: this year's corporateYear result.
export function valuesYear(M, key, yr, c, lvtFactor = 1) {
  const S = M[key], p = M.p, theta = p.macroQReversion ?? I.Q_REVERSION_SPEED;
  // Shock draw: the drawn valuation innovation already contains q's response to rates and growth, so
  // the driver is evaluated on the path's central inputs plus only its own debt-driven rate deviation
  // from its central path (the debt effect on its debt minus its central debt). Nothing references the
  // other path. Theory-session call; Brayden may reverse.
  let x;
  if (M.shock) {
    const cen = M.shock.central, own = key === 'A' ? cen.accordQ : cen.clQ;
    // The growth term (size check), like the debt term, is the path's own rate deviation.
    const gDev = S.rateNow.terms.growthTerm != null ? S.rateNow.terms.growthTerm - own.growthTerm[yr] : 0;
    x = qDriver(own.mpk[yr], own.rE[yr] + (S.rateNow.terms.debtTerm - own.debtTerm[yr]) + gDev);
  } else x = qDriver(c.mpk, c.rE);
  S.beta = (1 - theta) * S.beta + Math.log(x / S.xPrev); S.xPrev = x;
  if ((p.macroQRepealPath ?? 'decay') === 'decay') S.b *= 1 - theta;
  const rc = M.rc0 * c.Knext / M.K1 * c.priceLevel;
  // Shock draw: the year's Z.1 valuation innovation enters ln q directly on both paths and decays
  // at q's reversion speed (the AR(1) it came from).
  if (M.shock) S.eqShock = (1 - theta) * S.eqShock + shockAt(M, yr).valuation;
  const q = M.shock ? M.q0 * Math.exp(S.beta + S.b + S.eqShock) : M.q0 * Math.exp(S.beta + S.b);
  const qNr = M.shock ? M.q0 * Math.exp(S.beta + S.eqShock) : M.q0 * Math.exp(S.beta);
  const vN = Math.max(0.01 * rc, q * rc - c.nfcDebt), vNr = Math.max(0.01 * rc, qNr * rc - c.nfcDebt);
  const nfc = vN * lvtFactor, fin = vN * lvtFactor * M.finEq0 / M.nfcEq0, pass = vNr * M.passEq0 / M.nfcEq0;
  const equity = nfc + fin + pass;
  const ev = equity + c.nfcDebt;
  S.out.V[yr] = equity; S.out.EV[yr] = ev; S.out.q[yr] = q; S.out.Vn[yr] = nfc; S.out.Pl[yr] = c.priceLevel;
  S.out.VnFloor[yr] = q * rc - c.nfcDebt < 0.01 * rc; S.out.mpk[yr] = c.mpk; S.out.rE[yr] = c.rE;
  return { nfc, fin, pass, equity, ev, q, x, replacementCost: rc, yield: c.payouts / vN, lam: equity / ev };
}

// Year-0 values (enactment) for the Accord's starting pools; current law's for reporting.
// privateShare (Accord): share of the present value of expected payouts that private holders keep
// after the public fund's and worker trusts' stakes (previous pass's paths; null on the first pass).
export function valuesYear0(M, key, lvtFactor = 1) {
  const q = M.q0 * Math.exp(key === 'A' ? M.b0 : 0);
  const vN = q * M.rc0 - M.debt0, vNr = M.nfcEq0;
  const equity = vN * lvtFactor * (1 + M.finEq0 / M.nfcEq0) + vNr * M.passEq0 / M.nfcEq0;
  const ev = equity + M.debt0;
  const e = M.exp?.[key];
  const privateShare = e?.D && e?.s ? privateShareOfValue(e.D, e.s, e.rReal.map(r => r + M.erp + M.p.inflationRate)) : null;
  return { equity, ev, lam: equity / ev, nfc: vN, q, privateShare };
}

// Interest rate for a path in year yr (set in corporateYear). Records the real rate, which owners
// discount at plus the equity premium, for valuation and the next pass's expectations.
export function rateYear(M, key, yr) {
  const S = M[key], r = S.rateNow;
  S.rRealPrev = r.real; S.out.rReal[yr] = r.real;
  return r;
}

// Net income paid abroad and national income (nominal) for a path in year yr.
export function nationalIncomeYear(M, key, yr, { nominalGdp, rate, profits, tauFed, s }) {
  const corpProfitsAfterTax = profits * (1 + M.finEq0 / M.nfcEq0) * (1 - tauFed - I.STATE_CORP_TAX_RATE);
  const S = M[key];
  if (M.nfpOther == null) {
    const interest0 = (M.r0 + M.p.inflationRate) * M.p.startingDebt;
    const prof0 = I.NFC_PROFIT_GDP * M.Y0 * (1 + M.finEq0 / M.nfcEq0) * (1 - I.FEDERAL_CORP_TAX_RATE - I.STATE_CORP_TAX_RATE);
    M.nfpOther = I.NET_INCOME_PAID_ABROAD_GDP_2025 - (I.FOREIGN_DEBT_SHARE * interest0 + I.FOREIGN_EQUITY_SHARE * prof0) / M.Y0;
  }
  const parts = { other: M.nfpOther * nominalGdp, interest: I.FOREIGN_DEBT_SHARE * rate * M.p.startingDebt / M.Y0 * nominalGdp,
    equity: I.FOREIGN_EQUITY_SHARE * (1 - s) * corpProfitsAfterTax, liabilitiesAboveYear0: rate * (S.nfl - M.n0 * S.yPrevNom) };
  const nfp = parts.other + parts.interest + parts.equity + parts.liabilitiesAboveYear0;
  S.out.nfp[yr] = nfp; S.out.ni[yr] = nominalGdp - nfp;
  return { nfp, nationalIncome: nominalGdp - nfp, parts };
}

export function recordShare(M, yr, s) { M.A.sPrev = s; M.A.out.s[yr] = s; }

// Expectation paths for the next pass from this pass's record: current-law capital (TFP
// calibration), ownership shares (dilution wedge), payouts and rates (private share at enactment).
export function expectationsFrom(M) {
  const pack = S => ({ K: S.out.K, D: S.out.D, Dnr: S.out.Dnr, rReal: S.out.rReal, s: S.out.s });
  return { A: pack(M.A), C: pack(M.C), erp: M.erp };
}
