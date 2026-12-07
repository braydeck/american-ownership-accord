// Growth core (BUILD-BRIEF piece 1) plus the per-year state for company values (piece 2) and the
// interest-rate closure (piece 3, ruled 2026-12-07). fiscal-engine.js calls these hooks when
// params.macroCoreOn is true; with it false nothing here runs. Inputs and sources: inputs.js.
// Deterministic.
//
// Output: Y = A K^alpha L^(1-alpha), times the level channels the core does not replace
// (codetermination, housing, entrepreneurship, the high case's late drift, health job mobility).
//   L: native population (current law) or native population plus added residents weighted by the
//      engine's arrival-output path, times the hours response from the engine's labor-supply channel.
//   K: private nonresidential fixed capital. Net investment follows a target at the user cost of the
//      US real rate plus the equity premium: capital moves with its target's expected growth and
//      closes CAPITAL_ADJUSTMENT_SPEED of the gap each year (error-correction form). Target:
//      K* = c (A / uc)^(1/(1-alpha)) L, c set so Year-0 capital is at its current-law target.
//   Open economy: domestic saving (NET_PRIVATE_SAVING_RATE x national income plus federal saving,
//      minus the change in debt with unit-sale proceeds excluded as asset sales) less domestic
//      investment (business net investment plus a residual share of GDP for other investment net of
//      other saving, set so current law's Year-1 borrowing from abroad is FOREIGN_BORROWING_GDP) is
//      borrowed from abroad and added to net foreign liabilities. The US real rate (interest-rate.js)
//      is the world rate plus a premium on net foreign liabilities over GDP above the Year-0 level;
//      the Treasury rate also carries the change in the convenience yield with federal debt over GDP.
//      Both ratios are measured at the start of the year on last year's GDP.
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
import * as I from '@/lib/macro/inputs';
import { closureRate, userCost, worldRealRate } from '@/lib/macro/interest-rate';
import { valuePath, impliedPremium } from '@/lib/macro/valuation';
import { cboEcon } from '@/lib/cbo-baseline';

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
export function initMacro(p, exp) {
  const Y0 = p.startingGdp, L0 = p.startingPopulation;
  const K0 = I.CAPITAL_OUTPUT_2024 * Y0;
  const A0 = Y0 / (Math.pow(K0, ALPHA) * Math.pow(L0, 1 - ALPHA));
  const H = MACRO_EXPECTATION_HORIZON;
  const tfp = [A0], yTarget = [Y0];
  for (let t = 1; t <= H + 1; t++) {
    yTarget[t] = yTarget[t - 1] * (1 + targetGrowth(p, t));
    const n = Math.log(1 + p.populationGrowthRate);
    tfp[t] = exp?.C?.K?.[t] ? yTarget[t] / (Math.pow(exp.C.K[t], ALPHA) * Math.pow(L0 * Math.pow(1 + p.populationGrowthRate, t), 1 - ALPHA))
      : tfp[t - 1] * Math.exp((1 - ALPHA) * (Math.log(1 + targetGrowth(p, t)) - n));
  }
  const nfcEq0 = (p.macroEquityTarget === 'q3_2025' ? I.NFC_EQUITY_GDP.q3_2025 : I.NFC_EQUITY_GDP.avg2015_2025) * Y0;
  const finEq0 = p.financialGrowthTaxOn ? p.financialEquityGdp * Y0 : 0;
  const passEq0 = p.passThroughGrowthTaxOn ? p.passThroughEquityGdp * Y0 : 0;
  const r0 = worldRealRate(p, 1);
  // Equity premium: a fixed value (macroErp), Damodaran's mean, or the premium that makes Year-0
  // current-law value equal Z.1 ('implied', default; solved on the previous pass's payouts, on the
  // first pass by Gordon on current law's Year-1 payout share and trend growth).
  let erp = typeof p.macroErp === 'number' ? p.macroErp : p.macroErpMode === 'damodaran' ? I.EQUITY_PREMIUM_DAMODARAN.mean : null;
  if (erp == null && exp) erp = exp.erp;
  if (erp == null) {
    const g = (1 + targetGrowth(p, 1)) * (1 + p.inflationRate) - 1;
    erp = I.NFC_PAYOUT_GDP * (1 + g) / (nfcEq0 / Y0) + g - p.inflationRate - r0;
  }
  const K1 = K0 * Math.exp(Math.log(tfp[1] / A0) / (1 - ALPHA) + Math.log(1 + p.populationGrowthRate));
  const n0 = I.NET_FOREIGN_LIABILITIES_T_2025Q3 * 1e12 / Y0;
  const path = () => ({ K: K1, Lprev: L0, debtPrev: I.NFC_DEBT_GDP * Y0, rRealPrev: r0, sPrev: 0, nfl: n0 * Y0, yPrevNom: Y0,
    out: { K: [K0], D: [0], Dnr: [0], rReal: [r0], s: [0], V: [], EV: [], nfp: [], ni: [], nfl: [n0] } });
  // o: other domestic investment net of other saving, share of GDP (set in savingYear).
  return { p, exp, Y0, L0, K0, K1, A0, tfp, yTarget, nfcEq0, finEq0, passEq0, erp, r0, n0, d0: p.startingDebt / Y0,
    lnc: null, X: null, nfpOther: null, o: null, A: path(), C: path() };
}

const tfpAt = (M, yr) => M.tfp[Math.min(M.tfp.length - 1, yr)];

// Current-law potential output in year yr (real, Year-0 dollars).
export function outputCL(M, yr, nativePop) {
  return tfpAt(M, yr) * Math.pow(M.C.K, ALPHA) * Math.pow(nativePop, 1 - ALPHA);
}

// Accord potential output: laborPeople = effective persons, hours = 1 + hours response.
export function outputAccord(M, yr, laborPeople, hours, channels) {
  return tfpAt(M, yr) * Math.pow(M.A.K, ALPHA) * Math.pow(laborPeople * hours, 1 - ALPHA) * channels;
}

// Investment, profits and payouts for one path in year yr. Sets capital for yr + 1.
// q: { realGdp, priceLevel, labor (incl. hours), tauFed, sExpPath, federalDebt (start of year) }
export function corporateYear(M, key, yr, q) {
  const S = M[key], p = M.p;
  if (M.lnc == null) {
    const uc0 = userCost(M.r0 + M.erp, I.FEDERAL_CORP_TAX_RATE, 0);
    M.lnc = Math.log(M.K0) - (Math.log(M.A0) - Math.log(uc0)) / (1 - ALPHA) - Math.log(M.L0);
  }
  // This year's US rate, from net foreign liabilities at the start of the year.
  const nflGap = S.nfl / S.yPrevNom - M.n0;
  const debtGdp = q.federalDebt / S.yPrevNom;
  const rate = closureRate(p, yr, nflGap, debtGdp, M.d0);
  S.rateNow = { ...rate, nflGap, debtGdp };
  const rE = rate.usReal + M.erp;
  const omega = key === 'A' ? dilutionWedge(S.sPrev, q.sExpPath, yr, rE) : 0;
  const uc = userCost(rE, q.tauFed, omega);
  const lnTarget = M.lnc + (Math.log(tfpAt(M, yr)) - Math.log(uc)) / (1 - ALPHA) + Math.log(q.labor);
  const gap = lnTarget - Math.log(S.K);
  const expGrowth = Math.log(tfpAt(M, yr + 1) / tfpAt(M, yr)) / (1 - ALPHA) + Math.log(q.labor / S.Lprev);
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
  const res = { K: S.K, Knext, uc, omega, rE, gap, netInv, nfcDebt, newDebt, profits, afterTax, payouts, payoutsNoRepeal, nfl: S.nfl, nflGap };
  S.Lprev = q.labor; S.debtPrev = nfcDebt; S.Kcur = S.K; S.K = Knext; S.netInvNow = netInv;
  S.out.K[yr] = res.K; S.out.D[yr] = payouts; S.out.Dnr[yr] = payoutsNoRepeal;
  return res;
}

// End of year yr: saving, investment and borrowing from abroad (nominal), which moves net foreign
// liabilities for next year's rate. publicSaving: federal saving (nominal).
export function savingYear(M, key, yr, { nominalGdp, nationalIncome, publicSaving }) {
  const S = M[key];
  const privateSaving = (M.p.macroNetPrivateSaving ?? I.NET_PRIVATE_SAVING_RATE) * nationalIncome;
  const saving = privateSaving + publicSaving;
  if (M.o == null && key === 'C' && yr === 1) M.o = (I.FOREIGN_BORROWING_GDP * nominalGdp - S.netInvNow + saving) / nominalGdp;
  const investment = S.netInvNow + M.o * nominalGdp;
  const borrowing = investment - saving;
  S.nfl += borrowing; S.yPrevNom = nominalGdp; S.out.nfl[yr] = S.nfl / nominalGdp;
  return { privateSaving, publicSaving, saving, businessInvestment: S.netInvNow, investment, borrowing, nflEnd: S.nfl };
}

// Equity and enterprise values for a path in year yr (nominal, end of year). Uses the previous
// pass's payout and rate paths; on the first pass, Gordon on this year's payouts at trend growth.
export function valuesYear(M, key, yr, c, lvtFactor = 1) {
  const p = M.p, exp = M.exp?.[key];
  let vN, vNr;
  if (exp?.V?.[yr] != null) { vN = exp.V[yr]; vNr = exp.Vnr[yr]; }
  else {
    const g = (1 + targetGrowth(p, yr + 1)) * (1 + p.inflationRate) - 1;
    const R = M[key].rRealPrev + M.erp + p.inflationRate;
    const k = (1 + g) / Math.max(0.01, R - g);
    vN = c.payouts * k; vNr = c.payoutsNoRepeal * k;
  }
  const nfc = vN * lvtFactor, fin = vN * lvtFactor * M.finEq0 / M.nfcEq0, pass = vNr * M.passEq0 / M.nfcEq0;
  const equity = nfc + fin + pass;
  const ev = equity + c.nfcDebt;
  const S = M[key];
  S.out.V[yr] = equity; S.out.EV[yr] = ev;
  return { nfc, fin, pass, equity, ev, yield: c.payouts / vN, lam: equity / ev };
}

// Year-0 values (enactment) for the Accord's starting pools; current law's for reporting.
export function valuesYear0(M, key, lvtFactor = 1) {
  const exp = M.exp?.[key];
  const vN = exp?.V ? exp.V[0] : M.nfcEq0, vNr = exp?.Vnr ? exp.Vnr[0] : M.nfcEq0;
  const equity = vN * lvtFactor * (1 + M.finEq0 / M.nfcEq0) + vNr * M.passEq0 / M.nfcEq0;
  const ev = equity + I.NFC_DEBT_GDP * M.Y0;
  return { equity, ev, lam: equity / ev, nfc: vN };
}

// Interest rate for a path in year yr (set in corporateYear). Records the US real rate, which owners
// discount at (plus the equity premium; capital earns no convenience yield), for valuation and the
// next pass's expectations.
export function rateYear(M, key, yr) {
  const S = M[key], r = S.rateNow;
  S.rRealPrev = r.usReal; S.out.rReal[yr] = r.usReal;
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

// Expectation paths for the next pass from this pass's record.
// The premium is re-solved on this pass's current-law payouts so expected values hit the Year-0 target.
export function expectationsFrom(M) {
  const infl = M.p.inflationRate;
  const fixed = typeof M.p.macroErp === 'number' || M.p.macroErpMode !== 'implied';
  const erp = fixed ? M.erp : impliedPremium(M.C.out.D, M.C.out.rReal, infl, M.nfcEq0);
  const pack = S => {
    const R = S.out.rReal.map(r => r + erp + infl);
    return { K: S.out.K, D: S.out.D, Dnr: S.out.Dnr, rReal: S.out.rReal, s: S.out.s, V: valuePath(S.out.D, R), Vnr: valuePath(S.out.Dnr, R) };
  };
  return { A: pack(M.A), C: pack(M.C), erp };
}
