// Macro core report (BUILD-BRIEF pieces 1-3; closure ruled 2026-12-07): checks against sources, the
// core-on vs core-off comparison at the site defaults (BASE_PARAMS), the equity-premium cases and the
// per-person and gap diagnostics. Writes scripts/output/measures/core-report.json.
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
const valuesVsZ1 = [z1({}, 'central premium 3.84% (default)'), z1({ macroErp: I.EQUITY_PREMIUM_CASES.low }, 'low premium 3%'), z1({ macroErp: I.EQUITY_PREMIUM_CASES.high }, 'high premium 5%'),
  z1({ macroErpMode: 'implied' }, 'implied premium, Z.1 2015-2025 average'), z1({ macroErpMode: 'damodaran' }, 'Damodaran mean premium 5.1%'), z1({ macroErpMode: 'implied', macroEquityTarget: 'q3_2025' }, 'implied premium, Z.1 2025Q3')];

// Holdings at market, nominal $T and % of GDP.
const holdings = YEARS.map(y => { const r = row(on, y); return { year: y, treasuryTranche: r.treasuryEquity, citizenUnits: r.citizenEquity, workerTrust: r.workerEquity,
  privateUnits: r.privateUnitEquity, totalEquityValue: r.macro.equityValue, pctGdp: { tranche: r1(r.treasuryEquity / r.nominalGdp * 100), citizen: r1(r.citizenEquity / r.nominalGdp * 100), worker: r1(r.workerEquity / r.nominalGdp * 100) },
  coreOff: { treasuryTranche: row(off, y).treasuryEquity, citizenUnits: row(off, y).citizenEquity, workerTrust: row(off, y).workerEquity } }; });

// Equity premium cases (ruled 2026-12-07): central implied premium; low 3% and high 5%.
const premiumCase = (erp) => F.runFiscalSimulation({ ...P, macroCoreOn: true, macroErp: erp }, 75);
const cases = { low: premiumCase(I.EQUITY_PREMIUM_CASES.low), high: premiumCase(I.EQUITY_PREMIUM_CASES.high) };
const caseTable = res => YEARS.map(y => { const r = row(res, y); return { year: y,
  accord: { debtToGdp: r.debtToGdp, realNationalIncomePerCap: r.macro.realNationalIncomePerCap, ratePct: r.effectiveRate },
  currentLaw: { debtToGdp: r.clDebtToGdp, realNationalIncomePerCap: r.macro.clRealNationalIncomePerCap, ratePct: r.clEffectiveRate } }; });
const implied = F.runFiscalSimulation({ ...P, macroCoreOn: true, macroErpMode: 'implied' }, 75);
const premiumCases = { central: { equityPremiumPct: r3(on.macro.equityPremium * 100), rows: caseTable(on) },
  impliedOnThisClosure: { equityPremiumPct: r3(implied.macro.equityPremium * 100), rows: caseTable(implied) },
  low: { equityPremiumPct: 3, rows: caseTable(cases.low) }, high: { equityPremiumPct: 5, rows: caseTable(cases.high) } };

// Whether the engine's 10% ceiling (and the 0.5% floor) binds, first year and years bound in 1-75.
const clampYears = (res) => {
  const bind = (k, lim) => res.rows.map((r, i) => (k === 'A' ? r.macro.rate : r.macro.clRate).clamp !== 0 && Math.abs((k === 'A' ? r.effectiveRate : r.clEffectiveRate) - lim) < 1e-9 ? i + 1 : null).filter(Boolean);
  const out = {};
  for (const [k, name] of [['A', 'accord'], ['C', 'currentLaw']]) {
    const c = bind(k, 10), f = bind(k, 0.5);
    out[name] = { ceilingFirstYear: c[0] ?? null, ceilingYearsBound: c.length, ceilingBindsByYear35: c.some(y => y <= 35), floorFirstYear: f[0] ?? null, floorYearsBound: f.length };
  }
  return out;
};
const rateClamps = { central: clampYears(on), low: clampYears(cases.low), high: clampYears(cases.high) };

// Diagnostic (i): real national income per person (Year-0 dollars), Year-0 population and their
// descendants vs added residents. Labor income is (1 - alpha) of output, split by effective labor;
// the rest of national income (capital income, less net income paid abroad) goes all to the Year-0
// population (bound A) or per person (bound B). Added residents' descendants are not tracked apart
// from added residents in the engine (population = native path + cumulative admissions).
const ALPHA = I.CAPITAL_ELASTICITY;
const perPerson = res => YEARS.map(y => {
  const L = row(res, y).macro.levels;
  const arrivals = L.pop - L.nativePop, labor = (1 - ALPHA) * L.realGdp, rest = L.realNationalIncome - labor;
  const laborNative = labor * L.nativePop / L.laborPeople, laborArr = labor - laborNative;
  return { year: y, currentLaw: { year0PopAndDescendants: Math.round(L.clRealNationalIncome / L.nativePop) },
    accord: { addedResidents: Math.round(arrivals), addedResidentsShareOfPopPct: r2(arrivals / L.pop * 100),
      year0PopAndDescendants: { boundA: Math.round((laborNative + rest) / L.nativePop), boundB: Math.round(laborNative / L.nativePop + rest / L.pop) },
      addedResidents_: { boundA: arrivals > 0 ? Math.round(laborArr / arrivals) : null, boundB: arrivals > 0 ? Math.round(laborArr / arrivals + rest / L.pop) : null },
      allResidents: Math.round(L.realNationalIncome / L.pop) } };
});
const perPersonDiag = { central: perPerson(on), low: perPerson(cases.low), high: perPerson(cases.high) };

// Diagnostic (ii): log-point decomposition (x100) of the Accord-vs-current-law gap in real national
// income per person. ln(NI/pop) = ln A + alpha ln(K/(L h)) + ln(L/pop) + ln h + ln(channels)
// + ln(Y/Ypot) + ln(NI/Y); TFP A is common to both paths, current law has h = 1, channels = 1, L = pop.
const lp = v => r2(v * 100);
const decompose = res => [1, 10, 35].map(y => {
  const L = row(res, y).macro.levels;
  if (!(L.realNationalIncome > 0) || !(L.clRealNationalIncome > 0)) return { year: y, undefinedBecause: 'national income not positive', accordRealNationalIncome: L.realNationalIncome };
  const parts = {
    populationComposition: lp(Math.log(L.laborPeople / L.pop)),
    hours: lp(Math.log(L.hours)),
    capitalPerWorker: lp(ALPHA * (Math.log(L.capital / (L.laborPeople * L.hours)) - Math.log(L.clCapital / L.nativePop))),
    productivityChannels: lp(Math.log(L.channels)),
    netIncomePaidAbroad: lp(Math.log(L.realNationalIncome / L.realGdp) - Math.log(L.clRealNationalIncome / L.clRealGdp)),
    cycle: lp(Math.log(L.realGdp / L.yPot) - Math.log(L.clRealGdp / L.clYPot)),
  };
  const total = lp(Math.log(L.realNationalIncome / L.pop) - Math.log(L.clRealNationalIncome / L.nativePop));
  return { year: y, totalLogPts: total, ...parts, residual: r2(total - Object.values(parts).reduce((a, b) => a + b, 0)) };
});
const gapDecomposition = { central: decompose(on), low: decompose(cases.low), high: decompose(cases.high) };

// Saving and foreign financing on both paths (% of GDP).
const saving = [1, 5, 10, 20, 30, 35].map(y => { const m = row(on, y).macro; return { year: y, ...m.saving, netInvestmentPctGdp: m.netInvestmentPctGdp, clNetInvestmentPctGdp: m.clNetInvestmentPctGdp,
  foreignFinancingPctGdp: m.foreignFinancingPctGdp, clForeignFinancingPctGdp: m.clForeignFinancingPctGdp, foreignEquityShare: m.foreignEquityShare, clForeignEquityShare: m.clForeignEquityShare,
  extraForeignDebtPctGdp: m.extraForeignDebtPctGdp, clExtraForeignDebtPctGdp: m.clExtraForeignDebtPctGdp }; });

// Closure calibration.
const M0 = on.macroState;
const calibration = { returnShareM: r3(M0.m), grossMpkYear1Pct: r2(M0.mpk1 * 100), netMpkYear1Pct: r2((M0.mpk1 - I.DEPRECIATION_RATE) * 100),
  baselineDomesticFinancingPctGdp: r3(M0.sDom0 * 100), baselineForeignFinancingPctGdp: r3(M0.fin0 * 100), savingResidualPctGdp: r3(M0.o * 100),
  netPrivateSavingRate: I.NET_PRIVATE_SAVING_RATE, savingRetention: I.SAVING_RETENTION };

const out = { generated: new Date().toISOString().slice(0, 10), convergence: on.macro, horizonInvariant, headline, rateTerms, currentLaw: { debtVsCbo: cboDebt, growth: clGrowth }, capitalOutput,
  capitalOutputSource: { bea2024: r3(I.CAPITAL_OUTPUT_2024), ...I.CAPITAL_OUTPUT_HISTORY }, valuesVsZ1, holdings, premiumCases, rateClamps, perPersonDiag, gapDecomposition, saving, calibration,
  diagnostics: [1, 5, 10, 30, 35].map(y => ({ year: y, ...row(on, y).macro, amcfOwnershipPct: row(on, y).amcfOwnershipPct, workerOwnershipPct: row(on, y).workerOwnershipPct, growthTax: row(on, y).growthTax, growthTaxCoreOff: row(off, y).growthTax })) };
mkdirSync('scripts/output/measures', { recursive: true });
writeFileSync('scripts/output/measures/core-report.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify({ convergence: out.convergence, caseConvergence: { low: cases.low.macro, high: cases.high.macro }, horizonInvariant, headline, rateTerms, currentLaw: out.currentLaw, capitalOutput, valuesVsZ1, premiumCases, rateClamps, perPersonDiag, gapDecomposition, saving, calibration }, null, 1));
await server.close();
