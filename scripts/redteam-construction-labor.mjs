// Red team, construction labor (2026-11-30): split the engine's single construction cost elasticity
// (housing.js constructionCostElasticity 1/3, Topel and Rosen 1988) into a labor part and a materials
// part, and let Abundance Floor arrivals who work in construction trades add to the building-trades
// labor pool at the engine's arrival productivity ramp. Engine files are not edited: the variant is an
// in-memory vite transform of src/lib/housing.js. Evidence notes: scripts/output/redteam-construction-labor.md.
// Writes scripts/output/redteam-construction-labor.json.
//
// Sourced inputs (citations and pages in the evidence notes):
//   Building-trades payroll, 2024 annual average (BLS CES, API pull 2026-11-30): construction of
//   buildings (CES2023600001) 1,848.8K + specialty trade contractors (CES2023800001) 5,200.6K =
//   7,049.4K. Heavy and civil engineering (1,156.0K) is left out as a separate trade mix. Residential
//   building 936.5K + residential specialty trades 2,407.2K = 3,343.7K, 60.3% of residential spending
//   on new units (Census C30 2024), so new residential construction uses 2.02M workers, 1.24 per
//   2024 completion (as in scripts/redteam-housing-capacity.mjs).
//   Labor and materials shares of structure cost, materials price elasticity and the new-residential
//   share of building-materials demand: see COST below.
//   Added residents employed: 85.6% aged 16+ at arrival (engine LPR_AGES_FY2023) x 63.5% employment-
//   population ratio of the foreign-born 16+, 2025 (BLS forbrn Table 1), as in the capacity script.
//   Productivity: the engine's arrival ramp (fiscal-engine.js arrivalOutputWeight, ruled 2026-11-30):
//   the job-offer half at 1.0 from arrival, the selected-abroad half from 0.65 to 1.0 over 10 years.
//
// Model. Each year:
//   labor needed     N = L0 x g + w x (extra completions), L0 = building-trades payroll scaled with
//                    current-law completions, g = stock / current-law stock (remodeling and other
//                    building grow with the stock), w = 1.24 workers per extra completion;
//   labor pool       L0 + A, A = arrivals' effective building-trades workers;
//   wage vs current law  (N / (L0 + A))^(1/etaL) - 1 (arrivals and residents leave or join the
//                    trades at the same elasticity, so a surplus of trades workers lowers wages);
//   materials price  (1 + m x (volume - 1))^(1/etaM) - 1, m = new residential share of
//                    building-materials demand, volume = total completions / current-law completions;
//   cost gap         sL x wage gap + sM x materials gap; private builders scale by (1 + cost gap)^(-eTot)
//                    as the engine does now.
//   etaL is set so that with no arrivals and small changes the split reproduces the engine's 1/3:
//   1/3 = sL x (2.02 / 7.05) / etaL + sM x m / etaM.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const BLDG_TRADES_2024 = 7049.4e3;
const NEW_RES_WORKERS = 3343.7e3 * 0.603;
const WORKERS_PER_UNIT = NEW_RES_WORKERS / 1.63e6;          // 1.24
const EMPLOYED_SHARE = 0.856 * 0.635;
const BLDG_SHARE_OF_CONSTRUCTION = BLDG_TRADES_2024 / 8205.3e3; // building trades share of construction payroll (CES2000000001 2024 avg 8,205.3K)

// Labor and materials shares of single-family structure cost: BEA 2017 detail Use table, industry
// 233411 (single-family residential structures): compensation 37.2% of gross output, manufactured-goods
// inputs 36.0%. Census 2022 Economic Census (EC2223BASIC, NAICS 236115 with subcontracted work passed
// through the NAICS 238 cost profile) gives labor 23.0% and materials 50.4%: CENSUS below.
// Materials: no national supply elasticity was found. Central holds materials to Topel and Rosen's
// long-run 3 on residential volume itself (mShare 1: materials markets shared with other building
// would dampen it, unsourced). US cement clinker ran at about 73% of capacity and steel at about 76%
// in 2024 with net import reliance 22% and 13% (USGS MCS 2025 pp. 54-55, 94); ELASTIC_MATERIALS tests 10.
const COST = { sL: 0.372, sM: 0.360, etaM: 3, mShare: 1 };
const CENSUS = { ...COST, sL: 0.230, sM: 0.504 };
const ELASTIC_MATERIALS = { ...COST, etaM: 10 };
const etaLFrom = (c) => c.sL * (NEW_RES_WORKERS / BLDG_TRADES_2024) / (1 / 3 - c.sM * c.mShare / c.etaM);

// Share of employed arrivals working in construction occupations, half job-offer and half selected
// abroad (evidence notes, section 4): job-offer half 1% / 4% / 9% (US employment-based LPRs 0.55%,
// DHS Yearbook FY2022 Table 9; native-born 4.3% and foreign-born 9.1%, BLS forbrn 2025 Table 4);
// selected-abroad half 5% / 12% / 22% (Canada Express Entry trades draws 3.6-3.7%, 2023 Table 41 and
// 2024 Table 5; Australia Skilled Independent carpenters and painters, Migration Program Report
// 2024-25 Table 2.10; Ireland accession-state workers 22.6%, CSO QNHS Q2 2007 Table A2; Spain
// foreign workers 22.2%, 2008).
const OCC = { low: 0.5 * 0.01 + 0.5 * 0.05, central: 0.5 * 0.04 + 0.5 * 0.12, high: 0.5 * 0.09 + 0.5 * 0.22 };

const ANCHOR = `  let privScale = 1, nhc = nhcAt(1);
  if (hp.constructionCostElasticity > 0) for (let it = 0; it < 60; it++) {
    const volume = (clCompletions + nhc + privatePlanned * privScale) / clCompletions;
    privScale = Math.pow(Math.max(0.01, volume), -hp.constructionCostElasticity * eTot);
    nhc = nhcAt(privScale);
  }`;
const REPLACEMENT = `  let privScale = 1, nhc = nhcAt(1);
  const arrivalsHist = [...(state.arrivalsHist ?? []), Math.max(0, extraImmigrantsAdded)];
  const CLB = globalThis.__RT_CLB;
  const arrivalWorkers = CLB ? arrivalsHist.reduce((t, a, k) => t + a * CLB.workersPerArrival * CLB.prod(yr - (k + 1)), 0) : 0;
  let costGap = 0, wageGap = 0, matGap = 0, laborNeed = 0, laborPool = 0;
  // Building-trades pool: last year's pool grows with current-law completions, takes this year's new
  // arrival workers (and ramp gains), and moves toward last year's need at no more than the 2000s
  // record pace (grow) and the 2008-09 contraction (shrink). grow = shrink = 0 holds the pool fixed.
  const scNow = clCompletions / CL_COMPLETIONS_0, scPrev = scNow / 1.004;
  const poolPrev = state.tradesPool ?? globalThis.__RT_DIAG.L0 * scPrev;
  const needPrev = state.tradesNeed ?? poolPrev;
  const adj = CLB ? Math.min(CLB.grow * poolPrev, Math.max(-CLB.shrink * poolPrev, needPrev - poolPrev)) : 0;
  const tradesPool = poolPrev * 1.004 + adj + arrivalWorkers - (state.arrivalWorkers ?? 0) * 1.004; // arrivals' workers are not scaled by current-law growth
  if (hp.constructionCostElasticity > 0) for (let it = 0; it < 60; it++) {
    const extra = nhc * (CLB ? CLB.nhcWeight : 1) + privatePlanned * privScale;
    const volume = (clCompletions + nhc + privatePlanned * privScale) / clCompletions;
    // Current-law building-trades labor grows with current-law completions; remodeling and other
    // building grow with the Accord's stock relative to current law's.
    const D = globalThis.__RT_DIAG, sc = clCompletions / CL_COMPLETIONS_0;
    const g = CLB && CLB.otherFixed ? 1 : state.stock / (state.clStock ?? state.stock);
    laborNeed = ((D.L0 - D.newRes) * g + D.newRes) * sc + D.wpu * extra;
    laborPool = tradesPool;
    if (CLB) {
      wageGap = Math.pow(Math.max(0.2, laborNeed / laborPool), 1 / CLB.etaL) - 1;
      matGap = Math.pow(Math.max(0.2, 1 + CLB.mShare * (volume - 1)), 1 / CLB.etaM) - 1;
      costGap = CLB.sL * wageGap + CLB.sM * matGap;
    } else costGap = Math.pow(Math.max(0.01, volume), hp.constructionCostElasticity) - 1;
    privScale = Math.pow(Math.max(0.01, 1 + costGap), -eTot);
    nhc = nhcAt(privScale);
  }
  if (globalThis.__RT_LOG) globalThis.__RT_LOG[yr] = { costGap, wageGap, matGap, laborNeed, laborPool, arrivalWorkers, nhc, priv: privatePlanned * privScale, cl: clCompletions };`;
const RET_OLD = '  return { stock, clStock, shortage, rentGap, nhc, nhcStock,';
const RET_NEW = '  return { arrivalsHist, tradesPool, tradesNeed: laborNeed, arrivalWorkers, stock, clStock, shortage, rentGap, nhc, nhcStock,';

globalThis.__RT_DIAG = { L0: BLDG_TRADES_2024, newRes: NEW_RES_WORKERS, wpu: WORKERS_PER_UNIT };
const server = await createServer({
  root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'construction-labor', transform(code, id) {
    if (!id.endsWith('/src/lib/housing.js')) return;
    for (const [a, b] of [[ANCHOR, REPLACEMENT], [RET_OLD, RET_NEW]]) {
      if (!code.includes(a)) throw new Error(`anchor not found: ${a.slice(0, 70)}`);
      code = code.replace(a, b);
    }
    return code;
  } }],
});
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');

const prodEngine = (t) => 0.5 + 0.5 * (t < 10 ? 0.65 + 0.35 * t / 10 : 1);
const POOL = { grow: 0.050, shrink: 0.166 }; // building-trades payroll: 2005-06 +5.0%, 2008-09 -16.6% (BLS CES annual averages)
const clbFor = (occ, cost = COST, extra = {}) => ({
  ...cost, ...POOL, etaL: etaLFrom(cost), L0: BLDG_TRADES_2024, wpu: WORKERS_PER_UNIT, nhcWeight: 1,
  workersPerArrival: EMPLOYED_SHARE * occ * BLDG_SHARE_OF_CONSTRUCTION, prod: prodEngine, ...extra,
});

const YEARS = [5, 10, 20, 35];
const run = (clb, params = {}) => {
  globalThis.__RT_CLB = clb; globalThis.__RT_LOG = {};
  const rows = F.runFiscalSimulation({ ...F.BASE_PARAMS, ...params }, 35).rows;
  const log = globalThis.__RT_LOG; globalThis.__RT_CLB = null;
  const at = (y) => rows[y - 1];
  const yr = (y) => ({
    costGapPct: +(log[y].costGap * 100).toFixed(1), wageGapPct: +(log[y].wageGap * 100).toFixed(1), materialsGapPct: +(log[y].matGap * 100).toFixed(1),
    privateExtraK: Math.round(log[y].priv / 1e3), nhcK: Math.round(log[y].nhc / 1e3), nhcStockM: at(y).nhcStockM,
    rentPct: at(y).rentVsCurrentLawPct, surplusM: +(-at(y).housingShortageM).toFixed(2),
    extraWorkersNeededM: +((log[y].laborNeed - BLDG_TRADES_2024 * log[y].cl / 1.63e6) / 1e6).toFixed(2),
    arrivalTradesWorkersM: +(log[y].arrivalWorkers / 1e6).toFixed(2),
  });
  const sum = (f) => Array.from({ length: 35 }, (_, i) => f(log[i + 1])).reduce((a, b) => a + b, 0);
  return { debtY35: at(35).debtToGdp, peakDebt: Math.max(...rows.map((r) => r.debtToGdp)),
    privateExtraY1to35M: +(sum((l) => l.priv) / 1e6).toFixed(1), nhcY1to35M: +(sum((l) => l.nhc) / 1e6).toFixed(1),
    avgCostGapPctY1to35: +(sum((l) => l.costGap) / 35 * 100).toFixed(1), extraImmigrantsY35M: at(35).extraImmigrantsM,
    years: Object.fromEntries(YEARS.map((y) => [`y${y}`, yr(y)])),
    path: Array.from({ length: 35 }, (_, i) => ({ year: i + 1, ...yr(i + 1) })) };
};

const cases = {
  engine: run(null),
  split_noArrivals: run(clbFor(0)),
  split_low: run(clbFor(OCC.low)),
  split_central: run(clbFor(OCC.central)),
  split_high: run(clbFor(OCC.high)),
  central_censusShares: run(clbFor(OCC.central, CENSUS)),
  noArrivals_censusShares: run(clbFor(0, CENSUS)),
  central_elasticMaterials: run(clbFor(OCC.central, ELASTIC_MATERIALS)),
  noArrivals_elasticMaterials: run(clbFor(0, ELASTIC_MATERIALS)),
  central_nhcUnitsAt260K: run(clbFor(OCC.central, COST, { nhcWeight: 260 / 345 })),
  noArrivals_fixedPool: run(clbFor(0, COST, { grow: 0, shrink: 0 })),
  central_fixedPool: run(clbFor(OCC.central, COST, { grow: 0, shrink: 0 })),
  central_otherBuildingAtCurrentLaw: run(clbFor(OCC.central, COST, { otherFixed: true })),
};
await server.close();

const out = {
  generated: '2026-11-30', params: 'BASE_PARAMS (normal growth, no recession), 35 years, NHC off the federal books',
  inputs: { BLDG_TRADES_2024, NEW_RES_WORKERS, WORKERS_PER_UNIT: +WORKERS_PER_UNIT.toFixed(3), EMPLOYED_SHARE: +EMPLOYED_SHARE.toFixed(3),
    BLDG_SHARE_OF_CONSTRUCTION: +BLDG_SHARE_OF_CONSTRUCTION.toFixed(3), COST, etaL: +etaLFrom(COST).toFixed(3), CENSUS, etaLCensus: +etaLFrom(CENSUS).toFixed(3), ELASTIC_MATERIALS, etaLElastic: +etaLFrom(ELASTIC_MATERIALS).toFixed(3), OCC, POOL },
  cases,
};
writeFileSync('scripts/output/redteam-construction-labor.json', JSON.stringify(out, null, 2));
console.log('etaL', etaLFrom(COST).toFixed(3));
for (const [k, v] of Object.entries(cases)) {
  console.log(`\n${k}: debt Y35 ${v.debtY35}, peak ${v.peakDebt}, private Y1-35 ${v.privateExtraY1to35M}M, NHC Y1-35 ${v.nhcY1to35M}M, avg cost gap ${v.avgCostGapPctY1to35}%`);
  console.table(Object.fromEntries(Object.entries(v.years)));
}
