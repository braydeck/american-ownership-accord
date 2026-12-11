// One searched design beside the core-on default (CORE_DESIGN, #2044) without making it the default.
// Data: a design record from the optimizer's output (scripts/measures/optimize.mjs, summaryOf), the
// engine (src/lib/fiscal-engine.js, CORE_BASE_PARAMS) and the household layer (lib/household-measures.mjs).
// Deterministic; no random draws here (the draws reports use seed 42 through src/lib/macro/shocks.js).
//
//   node scripts/measures/design-compare.mjs --record FILE.jsonl --id N --out DIR
//
// Writes DIR/params.json: the design's levers over CORE_BASE_PARAMS plus its own sale-cover and
// sale-clearing outlay series (withOwnSaleOutlays), for the reports' --params @DIR/params.json.
// Writes DIR/design-compare.json: a check that the rebuilt design reproduces the record's objective, and
// P50-P80 post-tax income per adult by head-age band at Years 1, 10 and 35 for the design and the default
// (household-measures.mjs dinaPostTaxByAge, re-sorted and fixed groups), and public net financial worth
// at Years 10, 25 and 35 for both.
import { createServer } from 'vite';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { loadHouseholdModules, withOwnSaleOutlays } from './lib/household-measures.mjs';

const argOf = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const RECORD = argOf('--record'), ID = Number(argOf('--id')), OUT = argOf('--out');
if (!RECORD || !Number.isFinite(ID) || !OUT) throw new Error('usage: --record FILE.jsonl --id N --out DIR');
const rec = readFileSync(RECORD, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).find(r => r.id === ID);
if (!rec?.design?.brackets) throw new Error(`no design with brackets for id ${ID} in ${RECORD}`);

// The design's levers, as optimize.mjs fromSummary rebuilds them.
const d = rec.design, c = d.credit ?? {};
const brackets = d.brackets.map(([b, r]) => [b == null ? Infinity : b, r]);
const levers = { incomeTaxBrackets: brackets, incomeTaxFloorRate: d.floor, incomeTaxLow: brackets[0][1], incomeTaxHigh: brackets.at(-1)[1],
  incomeTaxThreshold: d.start, incomeTaxRiseEnd: d.riseEnd, incomeTaxRiseShape: d.shape, incomeTaxExemptSingle: 0, incomeTaxExemptJoint: 0,
  vatRate: d.vat, lvtRate: d.lvt, prebatePerCapita: d.prebate,
  ...(c.target === 'lossShare' ? { homeownerCreditTarget: 'lossShare', homeownerCreditLossShare: c.share, homeownerCreditEquityThreshold: c.equityThreshold,
    homeownerCreditCap: c.cap, homeownerCreditPhaseStart: c.phaseStart, homeownerCreditPhaseEnd: c.phaseEnd } : {}) };

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
const M = await loadHouseholdModules(server);
const CB = M.F.CORE_BASE_PARAMS;
const des = withOwnSaleOutlays(M, { ...CB, ...levers }), def = withOwnSaleOutlays(M, CB);
const params = { ...levers, saleOutlaySeries: des.P.saleOutlaySeries };
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/params.json`, JSON.stringify(params));

// Objective as optimize.mjs evaluate: mean Year 1-35 bottom-50% post-tax income gain and goal net-worth
// gain (re-sorted), equal weights.
const mean = a => a.reduce((s, v) => s + v, 0) / a.length, r4 = v => Math.round(v * 1e4) / 1e4;
const objectiveOf = api => { const inc = api.dinaPostTaxByYear('bottom50'), nw = api.nwVariantGaps('landAtCurrentLaw', ['bottom50']).resorted.bottom50;
  const incPct = mean(inc.map(r => r.A / r.C - 1)), nwPct = mean(Array.from({ length: 35 }, (_, i) => nw.A[i + 1] / nw.C[i + 1] - 1));
  return { objective: r4(0.5 * incPct + 0.5 * nwPct), bottom50PostTaxGainPct1to35: r4(incPct * 100), bottom50NetWorthGainPct1to35: r4(nwPct * 100) }; };
const A = des.result.api, D = def.result.api;
// Public net financial worth, % of GDP, at Years 10, 25 and 35 (public-report.mjs gives Years 1, 10, 20, 30, 35).
const PS = await server.ssrLoadModule('/src/lib/macro/public-sector.js'), r2 = v => Math.round(v * 100) / 100;
const nfwOf = api => { const per = PS.publicPerimeter(api.res0, api.P).years;
  return Object.fromEntries([10, 25, 35].map(y => [y, { accord: r2(per[y - 1].accord.nfwGdp * 100), currentLaw: r2(per[y - 1].currentLaw.nfwGdp * 100) }])); };
const byAge = api => Object.fromEntries([1, 10, 35].map(y => [y, api.dinaPostTaxByAge(y, 'p50p80')]));
const ageD = byAge(A), ageDef = byAge(D);
const vsDefault = Object.fromEntries([1, 10, 35].map(y => [y, Object.fromEntries(['resorted', 'fixed'].map(b => [b, Object.fromEntries(Object.keys(ageD[y][b]).map(band => {
  const x = ageD[y][b][band], z = ageDef[y][b][band];
  return [band, { designGain: x.gain, defaultGain: z.gain, designGainPct: x.gainPct, defaultGainPct: z.gainPct, designMinusDefault: x.accord - z.accord }]; }))]))]));
const out = {
  generated: new Date().toISOString().slice(0, 10), record: RECORD, id: ID, prebate: { design: d.prebate, default: CB.prebatePerCapita },
  check: { record: { objective: rec.objective, bottom50PostTaxGainPct1to35: rec.bottom50PostTaxGainPct1to35, bottom50NetWorthGainPct1to35: rec.bottom50NetWorthGainPct1to35 },
    rebuilt: objectiveOf(A), default: objectiveOf(D), topScale: { design: A.topScale, default: D.topScale }, saleOutlayIterations: { design: des.iterations, default: def.iterations } },
  netFinancialWorthPctGdp: { design: nfwOf(A), default: nfwOf(D) },
  p50p80PostTaxByHeadAge: { note: 'post-tax income per adult (DINA, health at the common value), real Year-0 $, Accord minus current law; re-sorted: each path\'s own P50-P80 by post-tax income per adult; fixed: Year-0 current-law P50-P80. designMinusDefault: the design\'s Accord level less the default\'s (current law is the same path)',
    design: ageD, default: ageDef, vsDefault },
};
writeFileSync(`${OUT}/design-compare.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify({ check: out.check, year1: vsDefault[1] }, null, 1));
await server.close();
