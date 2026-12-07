// Growth core (BUILD-BRIEF piece 1) plus the per-year state for company values (piece 2) and the
// interest-rate closure (piece 3, ruled 2026-12-07). fiscal-engine.js calls these hooks when
// params.macroCoreOn is true; with it false nothing here runs. Inputs and sources: inputs.js.
// Deterministic.
//
// Output: Y = A K^alpha L^(1-alpha), times the level channels the core does not replace
// (codetermination, housing, entrepreneurship, the high case's late drift, health job mobility).
//   L: native population (current law) or native population plus added residents weighted by the
//      engine's arrival-output path, times the hours response from the engine's labor-supply channel.
//   K: private nonresidential fixed capital, set by saving with partial openness. Investment demand
//      Id follows a target at the world return (the Year-1 real rate, held fixed): it moves with its
//      target's expected growth and closes CAPITAL_ADJUSTMENT_SPEED of the gap each year. Target:
//      K* = c (A / uc)^(1/(1-alpha)) L, c set so Year-0 capital is at its current-law target. Net
//      investment is I = (1 - beta) Id + beta (domestic saving available + baseline foreign
//      financing), beta = SAVING_RETENTION, so a change in domestic saving moves investment by beta
//      and the rest is financed from abroad. Domestic saving available for business capital is net
//      private saving (NET_PRIVATE_SAVING_RATE x national income) plus federal saving (minus the
//      deficit, unit-sale proceeds excluded as asset sales), less a residual share of GDP for
//      everything else national saving finances, set so current law's Year-1 investment equals its
//      demand with FOREIGN_FINANCED_SHARE of gross business investment financed from abroad. Saving in year t finances
//      investment decided in year t + 1 (the corporate block runs before the budget).
//   uc: user cost (interest-rate.js), depreciation plus the required real return over the share
//      owners keep. The Accord removes the federal tax; the public fund and worker trust add a
//      dilution wedge on equity-financed projects (red-team FINDINGS 3.6, credited design).
//   A: exogenous within a run. Calibrated so the current-law path reproduces the baseline real GDP
//      growth (CBO's economic projections, cbo-baseline.js CBO_ECON, or the engine's
//      baseRealGdpGrowth): the residual Y_target / (K^alpha L^(1-alpha)) on the previous pass's
//      current-law capital, or, on the first pass, growth of (1-alpha)(g_target - population growth).
// Interest rate: interest-rate.js, from alpha Y / K of capital in place.
// National income = GDP less net income paid abroad: a Year-0 residual share of GDP, the foreign
// share of federal interest, and the foreign share of after-tax corporate profits, diluted by the
// public fund and worker trusts; the foreign share of capital moves with each year's foreign
// financing of net investment (signed: a domestic saving surplus lowers it).
import * as I from '@/lib/macro/inputs';
import { closureRate, userCost } from '@/lib/macro/interest-rate';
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
  const r0 = p.baseInterestRate - p.inflationRate;
  // Equity premium: a fixed value (macroErp), the ruled central case (default), Damodaran's mean, or
  // the premium that makes Year-0 current-law value equal Z.1 ('implied'; solved on the previous
  // pass's payouts, on the first pass by Gordon on current law's Year-1 payout share and trend growth).
  let erp = typeof p.macroErp === 'number' ? p.macroErp : p.macroErpMode === 'damodaran' ? I.EQUITY_PREMIUM_DAMODARAN.mean
    : p.macroErpMode === 'implied' ? null : I.EQUITY_PREMIUM_CASES.central;
  if (erp == null && exp) erp = exp.erp;
  if (erp == null) {
    const g = (1 + targetGrowth(p, 1)) * (1 + p.inflationRate) - 1;
    erp = I.NFC_PAYOUT_GDP * (1 + g) / (nfcEq0 / Y0) + g - p.inflationRate - r0;
  }
  const K1 = K0 * Math.exp(Math.log(tfp[1] / A0) / (1 - ALPHA) + Math.log(1 + p.populationGrowthRate));
  // Return share m: current law's Year-1 Treasury rate equals the engine's base rate (inputs.js).
  const L1 = L0 * (1 + p.populationGrowthRate);
  const mpk1 = ALPHA * tfp[1] * Math.pow(K1, ALPHA) * Math.pow(L1, 1 - ALPHA) / K1;
  const m = userCost(r0 + erp, I.FEDERAL_CORP_TAX_RATE, 0) / mpk1;
  const path = () => ({ K: K1, Lprev: L0, debtPrev: I.NFC_DEBT_GDP * Y0, rRealPrev: r0, sPrev: 0, f: I.FOREIGN_EQUITY_SHARE, sDomPrev: null,
    out: { K: [K0], D: [0], Dnr: [0], rReal: [r0], s: [0], V: [], EV: [], nfp: [], ni: [], sDom: [] } });
  // sDom0, fin0: current law's Year-1 domestic and foreign financing of net investment, shares of GDP;
  // o: residual share of GDP of national saving not available for business capital (set in savingYear).
  return { p, exp, Y0, L0, K0, K1, A0, tfp, yTarget, nfcEq0, finEq0, passEq0, erp, r0, m, mpk1,
    lnc: null, X: null, nfpOther: null, sDom0: null, fin0: null, o: null, A: path(), C: path() };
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
// q: { realGdp, priceLevel, labor (incl. hours), tauFed, sExpPath }
export function corporateYear(M, key, yr, q) {
  const S = M[key], p = M.p;
  if (M.lnc == null) {
    const uc0 = userCost(M.r0 + M.erp, I.FEDERAL_CORP_TAX_RATE, 0);
    M.lnc = Math.log(M.K0) - (Math.log(M.A0) - Math.log(uc0)) / (1 - ALPHA) - Math.log(M.L0);
  }
  // Investment demand answers to the world return, held at the Year-1 real rate.
  const rE = M.r0 + M.erp;
  const omega = key === 'A' ? dilutionWedge(S.sPrev, q.sExpPath, yr, rE) : 0;
  const uc = userCost(rE, q.tauFed, omega);
  const lnTarget = M.lnc + (Math.log(tfpAt(M, yr)) - Math.log(uc)) / (1 - ALPHA) + Math.log(q.labor);
  const gap = lnTarget - Math.log(S.K);
  const expGrowth = Math.log(tfpAt(M, yr + 1) / tfpAt(M, yr)) / (1 - ALPHA) + Math.log(q.labor / S.Lprev);
  const Kdemand = S.K * Math.exp(expGrowth + (p.macroAdjustmentSpeed ?? I.CAPITAL_ADJUSTMENT_SPEED) * gap);
  const Pl = q.priceLevel, Ynom = q.realGdp * Pl;
  const demandInv = (Kdemand - S.K) * Pl;
  if (M.sDom0 == null && key === 'C' && yr === 1) {
    M.fin0 = I.FOREIGN_FINANCED_SHARE * (demandInv + DELTA * S.K * Pl) / Ynom; // the source's share is of gross investment
    M.sDom0 = demandInv / Ynom - M.fin0;
  }
  const beta = p.macroSavingRetention ?? I.SAVING_RETENTION;
  const sDom = S.sDomPrev ?? M.sDom0; // domestic saving available this year, share of GDP
  const netInvRaw = (1 - beta) * demandInv + beta * (sDom + M.fin0) * Ynom;
  const netInv = Math.max(-DELTA * S.K * Pl, netInvRaw); // gross investment cannot be negative
  const Knext = S.K + netInv / Pl;
  const foreignFinancing = netInv - sDom * Ynom;
  // NFC debt held at its Year-0 ratio to capital, so new borrowing finances net investment at that ratio.
  const nfcDebt = I.NFC_DEBT_GDP * M.Y0 * Knext / M.K1 * Pl;
  const newDebt = nfcDebt - S.debtPrev;
  const kappa0 = M.K0 / M.Y0;
  const profits = ((I.NFC_PROFIT_GDP + DELTA * PSI_N * kappa0) * q.realGdp - DELTA * PSI_N * S.K) * Pl;
  const afterTax = profits * (1 - q.tauFed - I.STATE_CORP_TAX_RATE);
  if (M.X == null && key === 'C' && yr === 1) M.X = (afterTax - PSI_N * netInv + newDebt) / Ynom - I.NFC_PAYOUT_GDP;
  const payouts = afterTax - PSI_N * netInv + newDebt - M.X * Ynom;
  const payoutsNoRepeal = payouts - (I.FEDERAL_CORP_TAX_RATE - q.tauFed) * profits;
  // Foreign financing buys business capital up to this year's gross investment (and a domestic
  // surplus buys back foreign-held capital down to none); the rest is held as federal debt beyond the
  // FOREIGN_DEBT_SHARE of debt, earning the path's Treasury rate (signed). Depreciation falls on
  // foreign and domestic owners alike.
  const foreignKept = S.f * (1 - DELTA) * S.K * Pl;
  const toCapital = Math.min(netInv + DELTA * S.K * Pl, Math.max(-foreignKept, foreignFinancing));
  const toDebt = foreignFinancing - toCapital;
  const fNext = (foreignKept + toCapital) / (Knext * Pl);
  const res = { K: S.K, Knext, Kdemand, uc, omega, rE, gap, demandInv, netInv, sDom, foreignFinancing, toCapital, toDebt, extraForeignDebt: S.xd ?? 0, nfcDebt, newDebt, profits, afterTax, payouts, payoutsNoRepeal, f: S.f };
  S.Lprev = q.labor; S.debtPrev = nfcDebt; S.Kcur = S.K; S.K = Knext; S.fCur = S.f; S.f = fNext;
  S.xdCur = S.xd ?? 0; S.xd = S.xdCur + toDebt;
  S.out.K[yr] = res.K; S.out.D[yr] = payouts; S.out.Dnr[yr] = payoutsNoRepeal;
  return res;
}

// Domestic saving available for business capital, as a share of GDP, recorded at the end of year
// yr for next year's investment. publicSaving: minus the federal deficit (nominal).
export function savingYear(M, key, yr, { nominalGdp, nationalIncome, publicSaving }) {
  const S = M[key];
  const gross = ((M.p.macroNetPrivateSaving ?? I.NET_PRIVATE_SAVING_RATE) * nationalIncome + publicSaving) / nominalGdp;
  if (M.o == null && key === 'C' && yr === 1) M.o = gross - M.sDom0;
  const sDom = gross - M.o;
  S.sDomPrev = sDom; S.out.sDom[yr] = sDom;
  return { sDom, privateSaving: (M.p.macroNetPrivateSaving ?? I.NET_PRIVATE_SAVING_RATE) * nationalIncome / nominalGdp, publicSaving: publicSaving / nominalGdp };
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

// Interest rate for a path from capital in place this year: yPot is potential output (real).
// Records the real rate for valuation and next pass's expectations.
export function rateYear(M, key, yr, { yPot, tauFed, omega }) {
  const S = M[key];
  const mpk = ALPHA * yPot / S.Kcur;
  const r = closureRate(M.p, { mpk, m: M.m, tauFed, omega, erp: M.erp });
  S.rRealPrev = r.real; S.out.rReal[yr] = r.real;
  return { ...r, mpk };
}

// Net income paid abroad and national income (nominal) for a path in year yr.
export function nationalIncomeYear(M, key, yr, { nominalGdp, interest, rate, profits, tauFed, s }) {
  const corpProfitsAfterTax = profits * (1 + M.finEq0 / M.nfcEq0) * (1 - tauFed - I.STATE_CORP_TAX_RATE);
  const S = M[key];
  if (M.nfpOther == null) {
    const interest0 = (M.r0 + M.p.inflationRate) * M.p.startingDebt;
    const prof0 = I.NFC_PROFIT_GDP * M.Y0 * (1 + M.finEq0 / M.nfcEq0) * (1 - I.FEDERAL_CORP_TAX_RATE - I.STATE_CORP_TAX_RATE);
    M.nfpOther = I.NET_INCOME_PAID_ABROAD_GDP_2025 - (I.FOREIGN_DEBT_SHARE * interest0 + I.FOREIGN_EQUITY_SHARE * prof0) / M.Y0;
  }
  const parts = { other: M.nfpOther * nominalGdp, interest: I.FOREIGN_DEBT_SHARE * interest, equity: S.fCur * (1 - s) * corpProfitsAfterTax,
    extraDebt: S.xdCur * rate };
  const nfp = parts.other + parts.interest + parts.equity + parts.extraDebt;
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
