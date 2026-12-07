// Growth core (BUILD-BRIEF piece 1) plus the per-year state for company values (piece 2) and the
// interest-rate closure (piece 3). fiscal-engine.js calls these hooks when params.macroCoreOn is true;
// with it false nothing here runs. Inputs and sources: inputs.js. Deterministic.
//
// Output: Y = A K^alpha L^(1-alpha), times the level channels the core does not replace
// (codetermination, housing, entrepreneurship, the high case's late drift, health job mobility).
//   L: native population (current law) or native population plus added residents weighted by the
//      engine's arrival-output path, times the hours response from the engine's labor-supply channel.
//   K: private nonresidential fixed capital. It follows its target's expected growth and closes a
//      share CAPITAL_ADJUSTMENT_SPEED of the gap to the target each year (error-correction form, so
//      a path at its target stays there). Target: K* = c (A / uc)^(1/(1-alpha)) L, with c set so
//      Year-0 capital is at its current-law target. Investment for year t+1 is decided in year t on
//      last year's interest rate and ownership shares.
//   uc: user cost, depreciation plus the required real return over the share owners keep, for
//      corporations (federal and state corporate tax), Growth Tax pass-throughs and other capital.
//      The Accord removes the federal tax; the public fund and worker trust add a dilution wedge on
//      equity-financed projects: owners pay the cost at today's private share and receive returns at
//      the later, lower private share (red-team FINDINGS 3.6, credited design: invested capital is
//      out of the Growth Tax base, so debt-financed projects at a normal return bear none).
//   A: exogenous within a run. Calibrated so the current-law path reproduces the baseline real GDP
//      growth (CBO's economic projections, cbo-baseline.js CBO_ECON, or the engine's
//      baseRealGdpGrowth): the residual Y_target / (K^alpha L^(1-alpha)) on the previous pass's
//      current-law capital, or, on the first pass, growth of (1-alpha)(g_target - population growth).
// National income = GDP less net income paid abroad: a Year-0 residual share of GDP, the foreign
// share of federal interest, and the foreign share of after-tax corporate profits, diluted by the
// public fund and worker trusts; the foreign share of capital moves as FOREIGN_FINANCED_SHARE of
// each year's net investment is financed from abroad.
import * as I from '@/lib/macro/inputs';
import { closureRate } from '@/lib/macro/interest-rate';
import { valuePath, impliedPremium } from '@/lib/macro/valuation';
import { cboEcon } from '@/lib/cbo-baseline';

const ALPHA = I.CAPITAL_ELASTICITY, DELTA = I.DEPRECIATION_RATE;
const PSI_N = I.NFC_CAPITAL_SHARE, PSI_GT = I.GROWTH_TAX_CAPITAL_SHARE, PHI_E = I.EQUITY_FINANCED_SHARE;
export const MACRO_EXPECTATION_HORIZON = 120;

const targetGrowth = (p, yr) => (p.macroGrowthBaseline ?? 'cbo') === 'cbo' ? cboEcon(2025 + yr).realGrowth : p.baseRealGdpGrowth;

function userCost(rE, tauFed, omega) {
  const keep = 1 - PHI_E * omega;
  const corp = DELTA + rE / ((1 - tauFed - I.STATE_CORP_TAX_RATE) * keep);
  const pass = DELTA + rE / keep;
  const other = DELTA + rE;
  return 1 / (PSI_N / corp + (PSI_GT - PSI_N) / pass + (1 - PSI_GT) / other);
}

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
  // Equity premium: implied by Year-0 current-law value (default) or Damodaran's mean.
  let erp = p.macroErpMode === 'damodaran' ? I.EQUITY_PREMIUM_DAMODARAN.mean : null;
  if (erp == null && exp) erp = exp.erp;
  const r0 = p.baseInterestRate - p.inflationRate;
  const K1 = K0 * Math.exp(Math.log(tfp[1] / A0) / (1 - ALPHA) + Math.log(1 + p.populationGrowthRate));
  const path = () => ({ K: K1, Lprev: L0, LpeoplePrev: L0, debtPrev: I.NFC_DEBT_GDP * Y0, rRealPrev: r0, sPrev: 0, f: I.FOREIGN_EQUITY_SHARE,
    out: { K: [K0], D: [0], Dnr: [0], rReal: [r0], s: [0], V: [], EV: [], nfp: [], ni: [] } });
  return { p, exp, Y0, L0, K0, K1, A0, tfp, yTarget, nfcEq0, finEq0, passEq0, erp, r0, lnc: null, X: null, nfpOther: null, A: path(), C: path() };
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
// q: { realGdp, priceLevel, labor (incl. hours), laborCL, tauFed, sExpPath }
export function corporateYear(M, key, yr, q) {
  const S = M[key], p = M.p;
  if (M.erp == null) {
    // First pass: Gordon on current law's Year-1 payout share and trend growth.
    const g = (1 + targetGrowth(p, 1)) * (1 + p.inflationRate) - 1;
    M.erp = I.NFC_PAYOUT_GDP * (1 + g) / (M.nfcEq0 / M.Y0) + g - p.inflationRate - M.r0;
  }
  if (M.lnc == null) {
    const uc0 = userCost(M.r0 + M.erp, I.FEDERAL_CORP_TAX_RATE, 0);
    M.lnc = Math.log(M.K0) - (Math.log(M.A0) - Math.log(uc0)) / (1 - ALPHA) - Math.log(M.L0);
  }
  const rE = S.rRealPrev + M.erp;
  const omega = key === 'A' ? dilutionWedge(S.sPrev, q.sExpPath, yr, rE) : 0;
  const uc = userCost(rE, q.tauFed, omega);
  const lnTarget = M.lnc + (Math.log(tfpAt(M, yr)) - Math.log(uc)) / (1 - ALPHA) + Math.log(q.labor);
  const gap = lnTarget - Math.log(S.K);
  const expGrowth = Math.log(tfpAt(M, yr + 1) / tfpAt(M, yr)) / (1 - ALPHA) + Math.log(q.labor / S.Lprev);
  const Knext = S.K * Math.exp(expGrowth + (p.macroAdjustmentSpeed ?? I.CAPITAL_ADJUSTMENT_SPEED) * gap);
  const Pl = q.priceLevel;
  const netInv = (Knext - S.K) * Pl;
  // NFC debt held at its Year-0 ratio to capital, so new borrowing finances net investment at that ratio.
  const nfcDebt = I.NFC_DEBT_GDP * M.Y0 * Knext / M.K1 * Pl;
  const newDebt = nfcDebt - S.debtPrev;
  const kappa0 = M.K0 / M.Y0;
  const profits = ((I.NFC_PROFIT_GDP + DELTA * PSI_N * kappa0) * q.realGdp - DELTA * PSI_N * S.K) * Pl;
  const afterTax = profits * (1 - q.tauFed - I.STATE_CORP_TAX_RATE);
  if (M.X == null && key === 'C' && yr === 1) M.X = (afterTax - PSI_N * netInv + newDebt) / (q.realGdp * Pl) - I.NFC_PAYOUT_GDP;
  const payouts = afterTax - PSI_N * netInv + newDebt - M.X * q.realGdp * Pl;
  const payoutsNoRepeal = payouts - (I.FEDERAL_CORP_TAX_RATE - q.tauFed) * profits;
  // Foreign share of business equity: new foreign-financed capital at FOREIGN_FINANCED_SHARE.
  const fNext = Knext > S.K ? (S.f * S.K + I.FOREIGN_FINANCED_SHARE * (Knext - S.K)) / Knext : S.f;
  const res = { K: S.K, Knext, uc, omega, rE, gap, netInv, nfcDebt, newDebt, profits, afterTax, payouts, payoutsNoRepeal, f: S.f };
  S.Lprev = q.labor; S.debtPrev = nfcDebt; S.K = Knext; S.fCur = S.f; S.f = fNext;
  S.out.K[yr] = res.K; S.out.D[yr] = payouts; S.out.Dnr[yr] = payoutsNoRepeal;
  return res;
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

// Interest rate for a path; records the real rate for next year's investment.
export function rateYear(M, key, yr, { debtGdp, laborPeople, creditBp = 0 }) {
  const S = M[key];
  const laborGrowth = Math.log(laborPeople / S.LpeoplePrev);
  const r = closureRate(M.p, { debtGdp, laborGrowth, creditBp });
  S.LpeoplePrev = laborPeople; S.rRealPrev = r.real; S.out.rReal[yr] = r.real;
  return { ...r, laborGrowth };
}

// Net income paid abroad and national income (nominal) for a path in year yr.
export function nationalIncomeYear(M, key, yr, { nominalGdp, interest, profits, tauFed, s }) {
  const corpProfitsAfterTax = profits * (1 + M.finEq0 / M.nfcEq0) * (1 - tauFed - I.STATE_CORP_TAX_RATE);
  const S = M[key];
  if (M.nfpOther == null) {
    const interest0 = (M.r0 + M.p.inflationRate) * M.p.startingDebt;
    const prof0 = I.NFC_PROFIT_GDP * M.Y0 * (1 + M.finEq0 / M.nfcEq0) * (1 - I.FEDERAL_CORP_TAX_RATE - I.STATE_CORP_TAX_RATE);
    M.nfpOther = I.NET_INCOME_PAID_ABROAD_GDP_2025 - (I.FOREIGN_DEBT_SHARE * interest0 + I.FOREIGN_EQUITY_SHARE * prof0) / M.Y0;
  }
  const parts = { other: M.nfpOther * nominalGdp, interest: I.FOREIGN_DEBT_SHARE * interest, equity: S.fCur * (1 - s) * corpProfitsAfterTax };
  const nfp = parts.other + parts.interest + parts.equity;
  S.out.nfp[yr] = nfp; S.out.ni[yr] = nominalGdp - nfp;
  return { nfp, nationalIncome: nominalGdp - nfp, parts };
}

export function recordShare(M, yr, s) { M.A.sPrev = s; M.A.out.s[yr] = s; }

// Expectation paths for the next pass from this pass's record.
// The premium is re-solved on this pass's current-law payouts so expected values hit the Year-0 target.
export function expectationsFrom(M) {
  const infl = M.p.inflationRate;
  const erp = M.p.macroErpMode === 'damodaran' ? M.erp : impliedPremium(M.C.out.D, M.C.out.rReal, infl, M.nfcEq0);
  const pack = S => {
    const R = S.out.rReal.map(r => r + erp + infl);
    return { K: S.out.K, D: S.out.D, Dnr: S.out.Dnr, rReal: S.out.rReal, s: S.out.s, V: valuePath(S.out.D, R), Vnr: valuePath(S.out.Dnr, R) };
  };
  return { A: pack(M.A), C: pack(M.C), erp };
}
