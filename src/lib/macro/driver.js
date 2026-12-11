// Runs the engine with the macro core on (params.macroCoreOn). Company values, the dilution wedge
// and the TFP calibration look forward, so the engine is run in passes over a 120-year horizon:
// each pass takes its expectations (payouts, rates, ownership shares, current-law capital) from the
// previous pass's path, the first from static rules. The final run uses the last pass's
// expectations, so results for overlapping years do not depend on the requested horizon.
// Deterministic; no randomness (shock draws, when selected, are fixed paths from shocks.js).
import { expectationsFrom, MACRO_EXPECTATION_HORIZON } from '@/lib/macro/growth-core';

export const MACRO_PASSES = 10;
// Each pass's expectations are the average of the new path and the previous expectations, which
// damps the oscillation between the equity premium, capital and the TFP calibration.
const RELAX = 0.5;
const blend = (a, b) => {
  if (Array.isArray(a)) return a.map((v, i) => b?.[i] == null ? v : RELAX * v + (1 - RELAX) * b[i]);
  if (a && typeof a === 'object') return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, blend(v, b?.[k])]));
  return typeof a === 'number' && typeof b === 'number' ? RELAX * a + (1 - RELAX) * b : a;
};

// Expectations from the deterministic passes. A shock draw (p.macroShockDraw) is left out of the
// passes, so expectations and the TFP calibration are the central path's and the draw is not
// foreseen; it enters only the final run, measured against macroCentral.
export function macroExpectations(p, horizon, run) {
  const pd = { ...p, macroShockDraw: null };
  let exp = null, prev = null, change = null;
  for (let pass = 0; pass < (p.macroPasses ?? MACRO_PASSES); pass++) {
    const res = run({ ...pd, __macroExp: exp }, Math.max(MACRO_EXPECTATION_HORIZON, horizon));
    if (prev) change = Math.max(...res.rows.slice(0, 35).flatMap((r, i) => [Math.abs(r.debtToGdp - prev[i].debtToGdp), Math.abs(r.clDebtToGdp - prev[i].clDebtToGdp)]));
    prev = res.rows;
    exp = exp ? blend(expectationsFrom(res.macroState), exp) : expectationsFrom(res.macroState);
  }
  return { exp, change };
}

// The deterministic central path a shock draw is measured against (growth-core.js, Shocks): current
// law's real GDP (index 0 = Year 0), real Treasury rate before the engine's clamps, real nonfinancial
// equity total return, the real trend that sizes rigid spending (fiscal-engine.js), and q's driver
// inputs on both paths, by year.
export function macroCentral(p, horizon, run, exp) {
  const res = run({ ...p, macroShockDraw: null, __macroExp: exp }, horizon), o = res.macroState.C.out, oA = res.macroState.A.out;
  const lv = res.rows.map(r => r.macro.levels);
  return {
    clRealGdp: [p.startingGdp, ...lv.map(l => l.clRealGdp)],
    clRealRateRef: [null, ...lv.map(l => l.clRateTerms.worldReal + l.clRateTerms.debtTerm)],
    clEquityReturn: [null, ...lv.map((_, i) => (o.Vn[i + 1] + o.D[i + 1]) / o.Vn[i] / (o.Pl[i + 1] / o.Pl[i]) - 1)],
    trend: [p.startingGdp, ...lv.map(l => l.clYPot)],
    // q's driver inputs by path: marginal product of capital, required return, debt term of the rate.
    accordQ: { mpk: oA.mpk, rE: oA.rE, debtTerm: [null, ...lv.map(l => l.rateTerms.debtTerm)], growthTerm: [null, ...lv.map(l => l.rateTerms.growthTerm ?? 0)] },
    clQ: { mpk: o.mpk, rE: o.rE, debtTerm: [null, ...lv.map(l => l.clRateTerms.debtTerm)] },
  };
}

export function runWithMacroCore(p, horizon, run) {
  const { exp, change } = macroExpectations(p, horizon, run);
  const central = p.macroShockDraw != null ? macroCentral(p, horizon, run, exp) : undefined;
  const out = run(central ? { ...p, __macroExp: exp, __macroCentral: central } : { ...p, __macroExp: exp }, horizon);
  // Convergence: largest change in debt/GDP (either path, Years 1-35) between the last two passes.
  out.macro = { passes: p.macroPasses ?? MACRO_PASSES, lastPassMaxDebtChangePts: change, equityPremium: exp.erp };
  return out;
}
