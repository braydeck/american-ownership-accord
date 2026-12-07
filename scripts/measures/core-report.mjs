// Macro core report (BUILD-BRIEF pieces 1-3): checks against sources and the core-on vs core-off
// comparison at the site defaults (BASE_PARAMS). Writes scripts/output/measures/core-report.json.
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

// Year-0 company values vs Fed Z.1. Current law's Year-0 value is pinned to Z.1 by the implied
// premium; the Damodaran-premium and 2025Q3-target runs show the alternative.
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
const valuesVsZ1 = [z1({}, 'implied premium, Z.1 2015-2025 average (default)'), z1({ macroErpMode: 'damodaran' }, 'Damodaran mean premium 5.1%'), z1({ macroEquityTarget: 'q3_2025' }, 'implied premium, Z.1 2025Q3')];

// Holdings at market, nominal $T and % of GDP.
const holdings = YEARS.map(y => { const r = row(on, y); return { year: y, treasuryTranche: r.treasuryEquity, citizenUnits: r.citizenEquity, workerTrust: r.workerEquity,
  privateUnits: r.privateUnitEquity, totalEquityValue: r.macro.equityValue, pctGdp: { tranche: r1(r.treasuryEquity / r.nominalGdp * 100), citizen: r1(r.citizenEquity / r.nominalGdp * 100), worker: r1(r.workerEquity / r.nominalGdp * 100) },
  coreOff: { treasuryTranche: row(off, y).treasuryEquity, citizenUnits: row(off, y).citizenEquity, workerTrust: row(off, y).workerEquity } }; });

// Attribution of core-on vs core-off (debt/GDP): growth baseline and the demographic term.
const variant = (extra) => { const r = F.runFiscalSimulation({ ...P, macroCoreOn: true, ...extra }, 35); return YEARS.map(y => ({ year: y, accord: row(r, y).debtToGdp, currentLaw: row(r, y).clDebtToGdp })); };
const attribution = {
  coreOff: YEARS.map(y => ({ year: y, accord: row(off, y).debtToGdp, currentLaw: row(off, y).clDebtToGdp })),
  coreOnEngineGrowthNoDemographic: variant({ macroGrowthBaseline: 'engine', macroDemographicElasticity: 0 }),
  coreOnEngineGrowth: variant({ macroGrowthBaseline: 'engine' }),
  coreOnNoDemographic: variant({ macroDemographicElasticity: 0 }),
  coreOn: YEARS.map(y => ({ year: y, accord: row(on, y).debtToGdp, currentLaw: row(on, y).clDebtToGdp })),
};

const out = { generated: new Date().toISOString().slice(0, 10), convergence: on.macro, horizonInvariant, headline, rateTerms, currentLaw: { debtVsCbo: cboDebt, growth: clGrowth }, capitalOutput,
  capitalOutputSource: { bea2024: r3(I.CAPITAL_OUTPUT_2024), ...I.CAPITAL_OUTPUT_HISTORY }, valuesVsZ1, holdings, attribution,
  diagnostics: [1, 5, 10, 30, 35].map(y => ({ year: y, ...row(on, y).macro, amcfOwnershipPct: row(on, y).amcfOwnershipPct, workerOwnershipPct: row(on, y).workerOwnershipPct, growthTax: row(on, y).growthTax, growthTaxCoreOff: row(off, y).growthTax })) };
mkdirSync('scripts/output/measures', { recursive: true });
writeFileSync('scripts/output/measures/core-report.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify({ convergence: out.convergence, horizonInvariant, headline, rateTerms, currentLaw: out.currentLaw, capitalOutput, valuesVsZ1, holdings, attribution }, null, 1));
await server.close();
