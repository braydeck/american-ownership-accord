// Macro core report (BUILD-BRIEF pieces 1-3; open-economy closure ruled 2026-12-07): checks against
// sources, the core-on vs core-off comparison at the site defaults (BASE_PARAMS), the cases, the
// per-person and gap diagnostics, debt dynamics and the validation targets. Writes scripts/output/measures/core-report.json.
// Provenance: engine inputs in src/lib/fiscal-engine.js; core inputs in src/lib/macro/inputs.js
// (FRED series fetched 2026-12-07 by scripts/measures/fetch-sources.mjs); CBO baseline in
// src/lib/cbo-baseline.js (CBO February 2026). Deterministic; no randomness.
// Run: node scripts/measures/core-report.mjs
import { createServer } from 'vite';
import { writeFileSync, mkdirSync } from 'node:fs';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const C = await server.ssrLoadModule('/src/lib/cbo-baseline.js');
const I = await server.ssrLoadModule('/src/lib/macro/inputs.js');
const G = await server.ssrLoadModule('/src/lib/macro/growth-core.js');

const P = F.BASE_PARAMS;
const off = F.runFiscalSimulation(P, 75);
const on = F.runFiscalSimulation({ ...P, macroCoreOn: true }, 75);
const on35 = F.runFiscalSimulation({ ...P, macroCoreOn: true }, 35);
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
const YEARS = [1, 10, 30, 35];
const row = (res, y) => res.rows[y - 1];

// Horizon invariance: the 35-year run must equal the first 35 years of the 75-year run.
const horizonInvariant = on35.rows.every((r, i) => r.debtToGdp === on.rows[i].debtToGdp && r.clDebtToGdp === on.rows[i].clDebtToGdp);

// Headline comparison. Core off has no national-income account; GDP per person is shown instead.
const realGdpPc = r => Math.round(r.nominalGdp * 1e12 / r.priceLevel / r.population);
const clRealGdpPcOff = (r, y) => Math.round(r.clNominalGdp * 1e12 / r.priceLevel / (P.startingPopulation * Math.pow(1 + P.populationGrowthRate, y)));
const headline = YEARS.map(y => {
  const a = row(on, y), b = row(off, y);
  return {
    year: y,
    coreOn: {
      accord: { debtToGdp: a.debtToGdp, realNationalIncomePerCap: a.macro.realNationalIncomePerCap, realGdpPerCap: a.macro.realGdpPerCap, ratePct: a.effectiveRate },
      currentLaw: { debtToGdp: a.clDebtToGdp, realNationalIncomePerCap: a.macro.clRealNationalIncomePerCap, realGdpPerCap: a.macro.clRealGdpPerCap, ratePct: a.clEffectiveRate },
    },
    coreOff: {
      accord: { debtToGdp: b.debtToGdp, realNationalIncomePerCap: null, realGdpPerCap: realGdpPc(b), ratePct: b.effectiveRate },
      currentLaw: { debtToGdp: b.clDebtToGdp, realNationalIncomePerCap: null, realGdpPerCap: clRealGdpPcOff(b, y), ratePct: b.clEffectiveRate },
    },
  };
});

// Interest-rate path with each term's contribution (points).
const rateTerms = [1, 5, 10, 20, 30, 35].map(y => ({ year: y, accord: row(on, y).macro.rate, currentLaw: row(on, y).macro.clRate }));

// Current law: core vs the engine's CBO-based path vs CBO's published debt; growth vs CBO; K/Y vs BEA.
const cboDebt = Object.entries(C.CBO_DEBT_PUBLIC).filter(([fy]) => +fy >= 2026).map(([fy, d]) => {
  const y = +fy - 2025;
  return { fy: +fy, year: y, cbo: d, coreOn: row(on, y).clDebtToGdp, coreOff: row(off, y).clDebtToGdp,
    rateCoreOn: row(on, y).clEffectiveRate, rateCoreOff: row(off, y).clEffectiveRate, rateCbo: r2(C.cboEcon(+fy).rate * 100) };
});
const clGrowth = [1, 5, 10, 20, 30, 35].map(y => ({ year: y, coreOnPct: row(on, y).macro.clRealGdpGrowthPct, cboPct: r3(C.cboEcon(2025 + y).realGrowth * 100), coreOffPct: P.baseRealGdpGrowth * 100 }));
const capitalOutput = [1, 5, 10, 20, 30, 35, 50].map(y => ({ year: y, currentLaw: row(on, y).macro.clCapitalOutput, accord: row(on, y).macro.capitalOutput }));

// Year-0 company values vs Fed Z.1 under each premium; the implied premium pins current law's Year-0
// value to Z.1.
// Year-0 values: rerun the final pass to get the state (values at enactment and current law's).
const stateOf = (params) => {
  let exp = null;
  const blend = (a, b) => Array.isArray(a) ? a.map((v, i) => b?.[i] == null ? v : 0.5 * v + 0.5 * b[i])
    : a && typeof a === 'object' ? Object.fromEntries(Object.entries(a).map(([k, v]) => [k, blend(v, b?.[k])]))
      : typeof a === 'number' && typeof b === 'number' ? 0.5 * a + 0.5 * b : a;
  let res;
  for (let i = 0; i < 10; i++) { res = F.runFiscalSimulation({ ...params, __macroExp: exp }, G.MACRO_EXPECTATION_HORIZON); const ne = G.expectationsFrom(res.macroState); exp = exp ? blend(ne, exp) : ne; }
  res = F.runFiscalSimulation({ ...params, __macroExp: exp }, G.MACRO_EXPECTATION_HORIZON);
  return res.macroState;
};
const z1 = (params, label) => {
  const M = stateOf({ ...P, macroCoreOn: true, ...params });
  const cl = G.valuesYear0(M, 'C'), ac = G.valuesYear0(M, 'A');
  const Y0 = P.startingGdp;
  return { label, equityPremiumPct: r3(M.erp * 100),
    currentLaw: { nfcEquityT: r2(cl.nfc / 1e12), nfcEquityPctGdp: r1(cl.nfc / Y0 * 100), totalEquityPctGdp: r1(cl.equity / Y0 * 100), evPctGdp: r1(cl.ev / Y0 * 100) },
    accordAtEnactment: { nfcEquityPctGdp: r1(ac.nfc / Y0 * 100), totalEquityPctGdp: r1(ac.equity / Y0 * 100), revaluationVsCurrentLawPct: r1((ac.equity / cl.equity - 1) * 100) },
    z1Target: { nfcEquityPctGdp: r1(M.nfcEq0 / Y0 * 100), financialEquityPctGdp: r1(M.finEq0 / Y0 * 100), passThroughEquityPctGdp: r1(M.passEq0 / Y0 * 100), nfcDebtPctGdp: r1(I.NFC_DEBT_GDP * 100) },
    engineCoreOff: { startingEvRatio: P.startingEvRatio, revaluationPct: P.revaluationPct } };
};
const ERP = on.macro.equityPremium, SPREAD = I.EQUITY_PREMIUM_CASE_SPREAD;
const valuesVsZ1 = [z1({}, 'implied premium, Z.1 2015-2025 average (default)'), z1({ macroErp: ERP - SPREAD }, 'implied less 1 point'), z1({ macroErp: ERP + SPREAD }, 'implied plus 1 point'),
  z1({ macroErpMode: 'damodaran' }, 'Damodaran mean premium 5.1%'), z1({ macroEquityTarget: 'q3_2025' }, 'implied premium, Z.1 2025Q3')];

// Holdings at market, nominal $T and % of GDP.
const holdings = YEARS.map(y => { const r = row(on, y); return { year: y, treasuryTranche: r.treasuryEquity, citizenUnits: r.citizenEquity, workerTrust: r.workerEquity,
  privateUnits: r.privateUnitEquity, totalEquityValue: r.macro.equityValue, pctGdp: { tranche: r1(r.treasuryEquity / r.nominalGdp * 100), citizen: r1(r.citizenEquity / r.nominalGdp * 100), worker: r1(r.workerEquity / r.nominalGdp * 100) },
  coreOff: { treasuryTranche: row(off, y).treasuryEquity, citizenUnits: row(off, y).citizenEquity, workerTrust: row(off, y).workerEquity } }; });

// Cases: equity premium 1 point either side of the implied value (ruled 2026-12-07); the premium
// slope on net foreign liabilities at its calibrated low case (1 bp per point of debt, Years 1-75) and
// at zero (the Years 1-35 maximum); the CBO-based world rate as a stress case only.
const run = extra => F.runFiscalSimulation({ ...P, macroCoreOn: true, ...extra }, 75);
const cases = {
  central: on,
  erpLow: run({ macroErp: ERP - SPREAD }), erpHigh: run({ macroErp: ERP + SPREAD }),
  slope1bp: run({ macroNflPremiumBp: I.NFL_PREMIUM_BP.low }), slopeZero: run({ macroNflPremiumBp: I.NFL_PREMIUM_BP.convenienceOnly }),
  stressWorldRateCbo: run({ macroWorldRate: 'cbo' }),
};
const caseLabel = { central: `implied premium ${r2(ERP * 100)}%, slope ${I.NFL_PREMIUM_BP.central} bp (max reachable, Years 1-75), world rate 1%`,
  erpLow: `premium ${r2((ERP - SPREAD) * 100)}%`, erpHigh: `premium ${r2((ERP + SPREAD) * 100)}%`,
  slope1bp: `slope ${I.NFL_PREMIUM_BP.low} bp (1 bp per point of debt, Years 1-75)`, slopeZero: 'slope 0 (convenience yield only; Years 1-35 maximum)',
  stressWorldRateCbo: 'stress: world rate = CBO average rate less CBO inflation' };
const caseTable = res => YEARS.map(y => { const r = row(res, y); return { year: y,
  accord: { debtToGdp: r.debtToGdp, realNationalIncomePerCap: r.macro.realNationalIncomePerCap, ratePct: r.effectiveRate },
  currentLaw: { debtToGdp: r.clDebtToGdp, realNationalIncomePerCap: r.macro.clRealNationalIncomePerCap, ratePct: r.clEffectiveRate } }; });
const caseTables = Object.fromEntries(Object.entries(cases).map(([k, res]) => [k, { label: caseLabel[k], convergence: res.macro, rows: caseTable(res) }]));

// Whether the engine's 10% ceiling (and the 0.5% floor) binds, years 1-75.
const clampYears = res => Object.fromEntries([['accord', 'rate', 'effectiveRate'], ['currentLaw', 'clRate', 'clEffectiveRate']].map(([name, k, e]) => {
  const c = res.rows.filter(r => r.macro[k].clamp !== 0 && r[e] >= 9.99).map(r => r.year), f = res.rows.filter(r => r.macro[k].clamp !== 0 && r[e] <= 0.51).map(r => r.year);
  return [name, { ceilingFirstYear: c[0] ?? null, ceilingYearsBound: c.length, floorFirstYear: f[0] ?? null, floorYearsBound: f.length }];
}));
const rateClamps = Object.fromEntries(Object.entries(cases).map(([k, res]) => [k, clampYears(res)]));

// Net foreign liabilities / GDP (start of year, on last year's GDP) and the premium, both paths.
// Convenience yield (change from Year 0, bp; positive lowers the Treasury rate) with debt/GDP at the
// start of the year.
const foreignPositionOf = res => [1, 5, 10, 20, 30, 35, 50, 75].map(y => { const m = row(res, y).macro; return { year: y,
  accord: { nflPctGdp: m.netForeignLiabilitiesPctGdpStart, premiumBp: r1(m.rate.nflPremium * 100), convenienceYieldBp: r1(m.convenienceYieldPct * 100), debtGdpStartPct: r1(m.levels.debtGdpStart * 100), borrowingPctGdp: m.saving.accord.borrowingFromAbroadPctGdp },
  currentLaw: { nflPctGdp: m.clNetForeignLiabilitiesPctGdpStart, premiumBp: r1(m.clRate.nflPremium * 100), convenienceYieldBp: r1(m.clConvenienceYieldPct * 100), debtGdpStartPct: r1(m.levels.clDebtGdpStart * 100), borrowingPctGdp: m.saving.currentLaw.borrowingFromAbroadPctGdp } }; });
const foreignPosition = Object.fromEntries(['central', 'slope1bp', 'slopeZero'].map(k => [k, foreignPositionOf(cases[k])]));

// Debt dynamics by year: primary balance, average rate on debt, nominal GDP growth.
const debtDynamicsOf = res => [1, 2, 3, 5, 10, 15, 20, 25, 30, 35].map(y => { const r = row(res, y); return { year: y, accordDebt: r.debtToGdp, ...r.macro.debtDynamics, currentLawDebt: r.clDebtToGdp }; });
const debtDynamics = Object.fromEntries(['central', 'slope1bp', 'slopeZero'].map(k => [k, debtDynamicsOf(cases[k])]));

// Diagnostic (i): real national income per person (Year-0 dollars), Year-0 population and their
// descendants vs added residents. Labor income is (1 - alpha) of output, split by effective labor;
// the rest of national income goes all to the Year-0 population (bound A) or per person (bound B).
// The engine does not track added residents' descendants apart from added residents.
const ALPHA = I.CAPITAL_ELASTICITY;
const perPerson = res => YEARS.map(y => {
  const L = row(res, y).macro.levels;
  const arrivals = L.pop - L.nativePop, labor = (1 - ALPHA) * L.realGdp, rest = L.realNationalIncome - labor;
  const laborNative = labor * L.nativePop / L.laborPeople, laborArr = labor - laborNative;
  return { year: y, currentLaw: { year0PopAndDescendants: Math.round(L.clRealNationalIncome / L.nativePop) },
    accord: { addedResidents: Math.round(arrivals), addedResidentsShareOfPopPct: r2(arrivals / L.pop * 100), allResidents: Math.round(L.realNationalIncome / L.pop),
      year0PopAndDescendants: { boundA: Math.round((laborNative + rest) / L.nativePop), boundB: Math.round(laborNative / L.nativePop + rest / L.pop) },
      addedResidentsPerPerson: { boundA: arrivals > 0 ? Math.round(laborArr / arrivals) : null, boundB: arrivals > 0 ? Math.round(laborArr / arrivals + rest / L.pop) : null } } };
});
const perPersonDiag = Object.fromEntries(['central', 'erpLow', 'erpHigh', 'slope1bp', 'slopeZero'].map(k => [k, perPerson(cases[k])]));

// Diagnostic (ii): log-point decomposition (x100) of the Accord-vs-current-law gap in real national
// income per person. ln(NI/pop) = ln A + alpha ln(K/(L h)) + ln(L/pop) + ln h + ln(channels)
// + ln(Y/Ypot) + ln(NI/Y); TFP A is common to both paths; current law has h = 1, channels = 1, L = pop.
const lp = v => r2(v * 100);
const decompose = res => [1, 10, 35].map(y => {
  const L = row(res, y).macro.levels;
  if (!(L.realNationalIncome > 0) || !(L.clRealNationalIncome > 0)) return { year: y, undefinedBecause: 'national income not positive' };
  const parts = {
    populationComposition: lp(Math.log(L.laborPeople / L.pop)),
    hours: lp(Math.log(L.hours)),
    capitalPerWorker: lp(ALPHA * (Math.log(L.capital / (L.laborPeople * L.hours)) - Math.log(L.clCapital / L.nativePop))),
    productivityChannels: lp(Math.log(L.channels)),
    netIncomePaidAbroad: lp(Math.log(L.realNationalIncome / L.realGdp) - Math.log(L.clRealNationalIncome / L.clRealGdp)),
    cycle: lp(Math.log(L.realGdp / L.yPot) - Math.log(L.clRealGdp / L.clYPot)),
  };
  const total = lp(Math.log(L.realNationalIncome / L.pop) - Math.log(L.clRealNationalIncome / L.nativePop));
  return { year: y, totalLogPts: total, ...parts, residual: r2(total - Object.values(parts).reduce((t, v) => t + v, 0)) };
});
const gapDecomposition = Object.fromEntries(['central', 'erpLow', 'erpHigh', 'slope1bp', 'slopeZero'].map(k => [k, decompose(cases[k])]));

// Validation only. (a) Saving-investment slope on each path: OLS of domestic net investment / GDP on
// domestic (private plus federal) net saving / GDP, in levels and in yearly changes, Years 1-75,
// beside the US 1990-2024 slope on changes (0.69). (b) Treasury rate per point of federal debt on
// current law: OLS of the rate on debt/GDP over the path, beside the published 2-3 bp.
const ols = (xs, ys) => { const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  const sxy = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0), sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0), syy = ys.reduce((a, y) => a + (y - my) ** 2, 0);
  return { slope: r3(sxy / sxx), correlation: r3(sxy / Math.sqrt(sxx * syy)), n }; };
const diff = a => a.slice(1).map((v, i) => v - a[i]);
const siSlope = (res, path) => {
  const S = res.rows.map(r => r.macro.saving[path].privateSavingPctGdp + r.macro.saving[path].federalSavingPctGdp);
  const Iv = res.rows.map(r => r.macro.saving[path].domesticInvestmentPctGdp);
  return { levels: ols(S, Iv), yearlyChanges: ols(diff(S), diff(Iv)) };
};
// Rate per point of debt, split into its terms (each term's OLS slope on the same debt series).
const slopeRaw = (xs, ys) => { const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  return xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0); };
const rateOnDebt = (res, n) => { const L = res.rows.slice(0, n).map(r => r.macro.levels), d = L.map(l => l.clDebtGdpEnd), b = v => r3(v * 100);
  return { years: n, bpPerPointOfDebt: b(slopeRaw(d, L.map(l => l.clRate))), nflPremium: b(slopeRaw(d, L.map(l => l.clRateTerms.nflPremium))),
    convenienceYield: b(slopeRaw(d, L.map(l => l.clRateTerms.convenienceYield))), clamp: b(slopeRaw(d, L.map(l => l.clRateTerms.clamp))) }; };
const validation = {
  savingInvestment: { usTarget_changes_1990_2024: I.SAVING_INVESTMENT_SLOPE_US,
    ...Object.fromEntries(['central', 'slope1bp', 'slopeZero'].map(k => [k, { currentLaw: siSlope(cases[k], 'currentLaw'), accord: siSlope(cases[k], 'accord') }])) },
  treasuryRatePerPointOfDebt_currentLaw: { published: '2 bp (Laubach 2009; Neveu and Schafer 2024)',
    ...Object.fromEntries(['central', 'slope1bp', 'slopeZero'].map(k => [k, { y35: rateOnDebt(cases[k], 35), y75: rateOnDebt(cases[k], 75) }])) },
};

// Saving and investment flows (% of GDP).
const saving = [1, 5, 10, 20, 30, 35].map(y => ({ year: y, ...row(on, y).macro.saving }));

const M0 = on.macroState;
const calibration = { worldRealRatePct: r2(M0.r0 * 100), nflYear0PctGdp: r2(M0.n0 * 100), nflPremiumBpPerPoint: I.NFL_PREMIUM_BP,
  convenienceYieldSemiElasticity: I.CONVENIENCE_YIELD_SEMI_ELASTICITY, debtGdpYear0Pct: r2(M0.d0 * 100),
  otherInvestmentNetOfOtherSavingPctGdp: r3(M0.o * 100), foreignBorrowingYear1PctGdp: I.FOREIGN_BORROWING_GDP * 100, netPrivateSavingRate: I.NET_PRIVATE_SAVING_RATE,
  impliedEquityPremiumPct: r3(ERP * 100) };

const out = { generated: new Date().toISOString().slice(0, 10), convergence: on.macro, horizonInvariant, headline, rateTerms, currentLaw: { debtVsCbo: cboDebt, growth: clGrowth }, capitalOutput,
  capitalOutputSource: { bea2024: r3(I.CAPITAL_OUTPUT_2024), ...I.CAPITAL_OUTPUT_HISTORY }, valuesVsZ1, holdings, caseTables, rateClamps, foreignPosition, debtDynamics,
  perPersonDiag, gapDecomposition, validation, saving, calibration,
  diagnostics: [1, 5, 10, 30, 35].map(y => ({ year: y, ...row(on, y).macro, amcfOwnershipPct: row(on, y).amcfOwnershipPct, workerOwnershipPct: row(on, y).workerOwnershipPct, growthTax: row(on, y).growthTax, growthTaxCoreOff: row(off, y).growthTax })) };
mkdirSync('scripts/output/measures', { recursive: true });
writeFileSync('scripts/output/measures/core-report.json', JSON.stringify(out, null, 2));
const { diagnostics, ...summary } = out;
console.log(JSON.stringify(summary, null, 1));
await server.close();
