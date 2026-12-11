// Public-sector perimeter report (BUILD-BRIEF piece 5; docs/framework.md section 2.3). Runs the
// Accord and current law at the core-on defaults (CORE_BASE_PARAMS: BASE_PARAMS, macroCoreOn, design #2044),
// deterministic and over the SHOCK_DRAWS shock draws of src/lib/macro/shocks.js, books the perimeter
// with src/lib/macro/public-sector.js, and writes scripts/output/measures/public-report.json:
//   - net financial worth / GDP (IMF GFSM 2014), net worth including the NHC's and NTC's nonfinancial
//     assets / GDP, consolidated market-access debt / GDP (debt held by the public plus NHC and NTC
//     bonds) and real net interest / GDP, both paths, deterministic at Years 1/10/20/30/35;
//   - over the draws: p10/p50/p90 of net financial worth / GDP and market-access debt / GDP at Years
//     10 and 35, the share of draws where net financial worth / GDP is higher at Year 35 than at Year
//     25, and the stabilized share (that, or debt held at the debt floor in Year 35), real net interest /
//     GDP p50/p90 at Year 35;
//   - the state and local flows the Accord moves (transfer, each side, the perimeter) at Years 1/10/35;
//   - NHC and NTC balance sheets and cash flows at Years 10 and 35, deterministic;
//   - checks: sector sums, the NHC net-worth identity, the deterministic run against the default.
// Over the draws, each path's measures stop the year before its debt held by the public crosses the
// market-access threshold (scripts/measures/data/market-access.json), as in run-draws.mjs; the
// percentiles are censored (a crossed path ranks worst and a percentile landing on one reads 'crossed').
// Provenance: engine inputs in src/lib/fiscal-engine.js and src/lib/macro/; perimeter inputs in
// src/lib/macro/public-sector.js, sources in scripts/measures/data/perimeter/sources.json (fetched by
// scripts/measures/fetch-perimeter-sources.mjs) and soma-sources.json (scripts/measures/fetch-soma.mjs). Randomness: the project PRNG (src/lib/prng.js), seed
// 42, inside shocks.js; the same draws feed both paths.
// Run: node scripts/measures/public-report.mjs
import { createServer } from 'vite';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { reportArgs } from './lib/report-args.mjs';
import { casesOf, engineCase, CASE_NOTE } from './lib/cautious-cases.mjs';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const S = await server.ssrLoadModule('/src/lib/macro/shocks.js');
const Dr = await server.ssrLoadModule('/src/lib/macro/driver.js');
const PS = await server.ssrLoadModule('/src/lib/macro/public-sector.js');
const FG = await server.ssrLoadModule('/src/lib/macro/fiscal-gap.js');

const HORIZON = S.SHOCK_YEARS, W = 35, N = S.SHOCK_DRAWS;
const { overrides, outDir, custom } = reportArgs();   // --params / --out (lib/report-args.mjs)
const P = { ...F.CORE_BASE_PARAMS, ...overrides };
const pct = v => v == null ? null : Math.round(v * 1e4) / 100;      // share -> % with 2 decimals
const tn = v => Math.round(v / 1e9) / 1e3;                           // $ -> $T with 3 decimals
const pctl = (a, q) => { const s = [...a].sort((x, y) => x - y), h = (s.length - 1) * q, lo = Math.floor(h); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (h - lo); };

// ── Deterministic ──
const det = F.runFiscalSimulation(P, HORIZON);
const D = PS.publicPerimeter(det, P);
const at = t => D.years[t - 1];
const YRS = [1, 10, 20, 30, 35];
const pathRow = (y, k) => ({ netFinancialWorthPctGdp: pct(y[k].nfwGdp), netWorthInclNhcNtcNonfinancialPctGdp: pct(y[k].nwGdp),
  marketAccessDebtPctGdp: pct(y[k].marketAccessDebtGdp), debtHeldByPublicPctGdp: pct(y[k].debtHeldByPublicGdp),
  realNetInterestPctGdp: pct(y[k].realNetInterestGdp), realNetInterestPartsPctGdp: Object.fromEntries(Object.entries(y[k].realNetInterestGdpParts).map(([n, v]) => [n, pct(v)])) });
const sectorRow = y => {
  const g = y.accord.nominalGdp, f = y.accord.federal, s = y.accord.stateLocal, n = y.accord.nhc, gc = y.currentLaw.nominalGdp, fc = y.currentLaw.federal;
  return {
    accord: { federal: { debtHeldByPublic: pct(f.debtHeldByPublic / g), otherLiabilities: pct(f.otherLiabilities / g), otherFinancialAssets: pct(f.otherFinancialAssets / g),
      treasuryTranche: pct(f.treasuryTranche / g), citizenReserve: pct(f.citizenReserve / g), lvtLiens: pct(f.lvtLiens / g), homeownerCreditLiability: pct(f.homeownerCredit / g), netFinancialWorth: pct(f.netFinancialWorth / g) },
      stateLocal: { baseline: pct(s.baselineNfw / g), accordBalance: pct(s.accordBalance / g), netFinancialWorth: pct(s.netFinancialWorth / g) },
      nhc: { netFinancialWorth: pct(n.netFinancialWorth / g), nonfinancialAssets: pct(n.nonfinancialAssets / g) }, ntc: { netFinancialWorth: 0, nonfinancialAssets: 0 },
      memoTreasuriesHeldByNhcPctGdp: pct(y.accord.memo.treasuriesHeldByNhc / g) },
    currentLaw: { federal: { debtHeldByPublic: pct(fc.debtHeldByPublic / gc), otherLiabilities: pct(fc.otherLiabilities / gc), otherFinancialAssets: pct(fc.otherFinancialAssets / gc),
      netFinancialWorth: pct(fc.netFinancialWorth / gc) }, stateLocal: { baseline: pct(y.currentLaw.stateLocal.baselineNfw / gc) } },
  };
};
const deterministic = Object.fromEntries(YRS.map(t => [`year${t}`, { accord: pathRow(at(t), 'accord'), currentLaw: pathRow(at(t), 'currentLaw'), sectorsPctGdp: sectorRow(at(t)) }]));
// Every year through Year 35, both paths, for charts: real net interest, net financial worth and debt held by the public, % of GDP.
const deterministicByYear = Object.fromEntries(['accord', 'currentLaw'].map(k => [k, Object.fromEntries([['realNetInterestPctGdp', 'realNetInterestGdp'], ['netFinancialWorthPctGdp', 'nfwGdp'], ['debtHeldByPublicPctGdp', 'debtHeldByPublicGdp']]
  .map(([n, f]) => [n, Array.from({ length: W }, (_, i) => pct(D.years[i][k][f]))]))]));
// 35-year fiscal gap (src/lib/macro/fiscal-gap.js fiscalGap35), both paths, deterministic, % of GDP: the
// headline brings net financial worth back to its Year-0 share of GDP by Year 35; the version to zero
// net financial worth beside it.
const gap35Row = g => ({ gap35ToYear0SharePctGdp: pct(g.gap35ToYear0Share), gap35ToZeroPctGdp: pct(g.gap35ToZero),
  netFinancialWorthPctGdpYear35: pct(g.netFinancialWorthGdpYearT), netFinancialWorthPctGdpYear0: pct(g.nfwGdpYear0) });
const fiscalGapDeterministic = Object.fromEntries(['accord', 'currentLaw'].map(k => [k, gap35Row(FG.fiscalGap35(det, D.years, k, D.nfwGdpYear0))]));

// Homeowner credit outstanding, booked as a federal liability (present value of the payments still to
// come, net of expected lapses, at the Accord's market Treasury rate; homeowner-credit.js
// creditLiability), deterministic, with the change it makes to net financial worth / GDP.
const creditLiabilityTable = Object.fromEntries([1, 5, 10, 15, 20, 25, 30, 35].map(t => { const f = at(t).accord.federal, g = at(t).accord.nominalGdp;
  return [`year${t}`, { usdT: tn(f.homeownerCredit), pctGdp: pct(f.homeownerCredit / g), netFinancialWorthPctGdp: pct(at(t).accord.nfwGdp), netFinancialWorthBeforeCreditPctGdp: pct((at(t).accord.netFinancialWorth + f.homeownerCredit) / g) }]; }));

const flowTable = Object.fromEntries([1, 10, 35].map(t => {
  const y = at(t), g = y.accord.nominalGdp;
  return [`year${t}`, { unit: '$T nominal (and % of Accord GDP)', ...Object.fromEntries(Object.entries(y.stateLocalFlows).map(([k, f]) => [k, {
    transferFederalToStateLocal: tn(f.transfer), federalSide: f.federalSide == null ? null : tn(f.federalSide), stateLocalSide: tn(f.stateLocalSide),
    perimeter: f.perimeter == null ? null : tn(f.perimeter), stateLocalSidePctGdp: pct(f.stateLocalSide / g), note: f.note }])),
    stateLocalNetPctGdp: pct(y.accord.stateLocal.net / g), stateLocalInterestPctGdp: pct(y.accord.stateLocal.interest / g),
    stateLocalAccordBalancePctGdp: pct(y.accord.stateLocal.accordBalance / g) }];
}));

const sheet = (n, g) => ({
  assets: Object.fromEntries(Object.entries(n.assets).map(([k, v]) => [k, { usdT: tn(v), pctGdp: pct(v / g) }])),
  liabilities: Object.fromEntries(Object.entries(n.liabilities).map(([k, v]) => [k, { usdT: tn(v), pctGdp: pct(v / g) }])),
  financialAssets: { usdT: tn(n.financialAssets), pctGdp: pct(n.financialAssets / g) }, nonfinancialAssets: { usdT: tn(n.nonfinancialAssets), pctGdp: pct(n.nonfinancialAssets / g) },
  netFinancialWorth: { usdT: tn(n.netFinancialWorth), pctGdp: pct(n.netFinancialWorth / g) }, netWorth: { usdT: tn(n.netWorth), pctGdp: pct(n.netWorth / g) },
  cashFlows: Object.fromEntries(Object.entries(n.flows).map(([k, v]) => [k, { usdT: tn(v), pctGdp: pct(v / g) }])),
});
const corp = Object.fromEntries([10, 35].map(t => {
  const y = at(t), g = y.accord.nominalGdp, n = y.accord.nhc;
  return [`year${t}`, {
    nhc: { homesBuiltThisYearK: Math.round(n.homesBuilt / 1e3), homesStockM: +(n.homesStock / 1e6).toFixed(2), rentalHomesM: +(n.rentalHomes / 1e6).toFixed(2),
      structureCostPerHomeNominal: Math.round(n.structureCostPerHome), rentPerHomeNominal: Math.round(n.rentPerHome),
      carryOnCostPct: pct(n.carry), canonicalCarryClaimPct: '+2 to +3 (Canonical 9.10)', carryDefinition: '(rents - operating costs - reserve contribution + land payments) / (rental structures + land at book) - bond rate; Canonical 9.10 states 2-3% positive carry',
      ...sheet(n, g) },
    ntc: { ...sheet(y.accord.ntc, g), note: y.accord.ntc.note },
  }];
}));

// ── Checks ──
// NHC cash accounting: the change in net financial worth equals operating income, land payments
// and sales less construction and net interest paid.
const nhcIdentity = (() => {
  let maxErr = 0, prev = 0;
  for (const y of D.years) {
    const n = y.accord.nhc, f = n.flows;
    const predicted = prev + f.rents - f.opex + f.landPayments + f.sales - f.construction - n.netInterest;
    maxErr = Math.max(maxErr, Math.abs(n.netFinancialWorth - predicted) / Math.max(1, Math.abs(n.netFinancialWorth)));
    prev = n.netFinancialWorth;
  }
  return maxErr;
})();
const sectorSum = Math.max(...D.years.map(y => {
  const a = y.accord, s = a.federal.netFinancialWorth + a.stateLocal.netFinancialWorth + a.nhc.netFinancialWorth + a.ntc.netFinancialWorth;
  return Math.abs(s - a.netFinancialWorth) / Math.abs(a.netFinancialWorth);
}));
const { exp } = Dr.macroExpectations(P, HORIZON, F.runFiscalSimulation);
const central = Dr.macroCentral(P, HORIZON, F.runFiscalSimulation, exp);
const detFromExp = F.runFiscalSimulation({ ...P, __macroExp: exp }, HORIZON);
const shockFreeMatches = detFromExp.rows.every((r, i) => r.macro.levels.debtGdpEnd === det.rows[i].macro.levels.debtGdpEnd && r.macro.levels.clDebtGdpEnd === det.rows[i].macro.levels.clDebtGdpEnd);

// ── Draws ──
// Market-access threshold (scripts/measures/data/market-access.json, as in run-draws.mjs): when a
// path's debt held by the public passes it, that path's perimeter measures stop the year before the
// crossing. Censored values sit on the bad side of every measured value (net financial worth -Infinity;
// market-access debt and real net interest +Infinity); a percentile that lands on one reads 'crossed'.
// A path that turns non-finite before it crosses is a failure and is censored the same way.
const MA = JSON.parse(readFileSync('scripts/measures/data/market-access.json', 'utf8'));
const THR = MA.thresholdPctGdp;
const firstYear = (rows, f) => { const i = rows.findIndex(f); return i < 0 ? null : i + 1; };
// Stabilized (2026-12-11, mechanical fix): net financial worth / GDP higher at Year 35 than Year 25, or
// debt held by the public at the debt floor in Year 35 (the floor rule holds debt at exactly
// prebateIndexFloor x GDP; tolerance 1e-6 for floating-point residue, as optimize.mjs FLOOR_TOL), on paths
// measured through Year 35. The former measure (net financial worth higher only) is kept beside it.
const FLOOR = P.debtFloorOn ? P.prebateIndexFloor : null, FLOOR_TOL = 1e-6;
const GAP_KEYS = ['gap35ToYear0Share', 'gap35ToZero'], NFW0 = PS.nfwGdpYear0(P);
const mk = () => ({ nfw: { 10: [], 20: [], 25: [], 35: [] }, mad: { 10: [], 35: [] }, rni: { 10: [], 20: [] }, rni35: [], crossedBy: { 10: 0, 35: 0 }, failedBy: { 10: 0, 35: 0 }, measured35: 0, higher35: 0, atFloor35: 0, stabilized35: 0,
  gap: Object.fromEntries(GAP_KEYS.map(c => [c, []])) });
const acc = { A: { ...mk(), nhcBonds35: [], citizenReserve: { 10: [], 35: [] } }, C: mk() };
const t0 = Date.now();
for (let d = 0; d < N; d++) {
  const res = F.runFiscalSimulation({ ...P, __macroExp: exp, __macroCentral: central, macroShockDraw: d }, HORIZON);
  const LV = res.rows.map(r => r.macro.levels);
  const stop = {};
  for (const [k, key] of [['A', 'debtGdpEnd'], ['C', 'clDebtGdpEnd']]) {
    const c = firstYear(LV, l => Number.isFinite(l[key]) && l[key] * 100 > THR), nf = firstYear(LV, l => !Number.isFinite(l[key]));
    const failure = nf != null && (c == null || nf <= c);
    stop[k] = failure ? nf : (c ?? HORIZON + 1);
    for (const t of [10, 35]) if (stop[k] <= t) acc[k][failure ? 'failedBy' : 'crossedBy'][t]++;
  }
  const last = Math.min(W, Math.max(stop.A, stop.C) - 1);
  const B = last > 0 ? PS.publicPerimeter({ ...res, rows: res.rows.slice(0, last) }, P).years : [];
  for (const [k, path] of [['A', 'accord'], ['C', 'currentLaw']]) {
    const m = t => t < stop[k];
    for (const t of [10, 20, 25, 35]) acc[k].nfw[t].push(m(t) ? B[t - 1][path].nfwGdp * 100 : -Infinity);
    for (const t of [10, 20]) acc[k].rni[t].push(m(t) ? B[t - 1][path].realNetInterestGdp * 100 : Infinity);
    for (const t of [10, 35]) acc[k].mad[t].push(m(t) ? B[t - 1][path].marketAccessDebtGdp * 100 : Infinity);
    acc[k].rni35.push(m(35) ? B[34][path].realNetInterestGdp * 100 : Infinity);
    if (m(35)) {
      const higher = B[34][path].nfwGdp > B[24][path].nfwGdp, atFloor = FLOOR != null && Math.abs(LV[34][k === 'A' ? 'debtGdpEnd' : 'clDebtGdpEnd'] - FLOOR) <= FLOOR_TOL;
      acc[k].measured35++; if (higher) acc[k].higher35++; if (atFloor) acc[k].atFloor35++; if (higher || atFloor) acc[k].stabilized35++;
      const g = FG.fiscalGap35(res, B, path, NFW0);
      for (const c of GAP_KEYS) acc[k].gap[c].push(g[c]);
    } else for (const c of GAP_KEYS) acc[k].gap[c].push(Infinity);
  }
  for (const t of [10, 35]) if (t < stop.A) acc.A.citizenReserve[t].push(B[t - 1].accord.federal.citizenReserve / B[t - 1].accord.nominalGdp * 100);
  if (35 < stop.A) acc.A.nhcBonds35.push(B[34].accord.nhc.liabilities.bonds / B[34].accord.nominalGdp * 100);
}
const r2 = v => Math.round(v * 100) / 100;
const cp = (a, q) => { const v = pctl(a.map(x => x === Infinity ? 1e300 : x === -Infinity ? -1e300 : x), q); return Math.abs(v) > 1e299 ? 'crossed' : r2(v); };
const dist = (a, detV) => ({ p10: cp(a, 0.1), p50: cp(a, 0.5), p90: cp(a, 0.9), deterministic: detV, censoredShare: Math.round(a.filter(x => !Number.isFinite(x)).length / a.length * 1e4) / 1e4 });
const distMeasured = (a, detV) => ({ p10: r2(pctl(a, 0.1)), p50: r2(pctl(a, 0.5)), p90: r2(pctl(a, 0.9)), deterministic: detV, nMeasured: a.length });
const drawsOut = {};
for (const [k, path] of [['A', 'accord'], ['C', 'currentLaw']]) {
  const a = acc[k];
  drawsOut[path] = {
    netFinancialWorthPctGdp: { year10: dist(a.nfw[10], pct(at(10)[path].nfwGdp)), year35: dist(a.nfw[35], pct(at(35)[path].nfwGdp)) },
    marketAccessDebtPctGdp: { year10: dist(a.mad[10], pct(at(10)[path].marketAccessDebtGdp)), year35: dist(a.mad[35], pct(at(35)[path].marketAccessDebtGdp)) },
    nfwGdpHigherYear35ThanYear25: { share: a.measured35 ? Math.round(a.higher35 / a.measured35 * 1e4) / 1e4 : null, higher: a.higher35, measuredThroughYear35: a.measured35 },
    stabilized: { shareOfDraws: Math.round(a.stabilized35 / N * 1e4) / 1e4, shareOfMeasured: a.measured35 ? Math.round(a.stabilized35 / a.measured35 * 1e4) / 1e4 : null, stabilized: a.stabilized35,
      atDebtFloorYear35: a.atFloor35, nfwHigherShareOfDraws: Math.round(a.higher35 / N * 1e4) / 1e4, rule: 'net financial worth / GDP higher at Year 35 than Year 25, or debt held by the public within 1e-6 of the debt floor in Year 35; not past the threshold by Year 35' },
    fiscalGapPctGdp: { headline: 'gap35ToYear0Share', ...Object.fromEntries(Object.entries(a.gap).map(([c, v]) => [c, FG.fiscalGapDrawsSummary(v)])) },
    realNetInterestPctGdpYear35: dist(a.rni35, pct(at(35)[path].realNetInterestGdp)),
    shareRealNetInterestUnder2PctYear35: Math.round(a.rni35.filter(v => v < 2).length / N * 1e4) / 1e4,
    // Spread across the draws at Years 10, 20 and 35 (censored paths rank worst, as above).
    rangeOfFutures: { realNetInterestPctGdp: { year10: dist(a.rni[10], pct(at(10)[path].realNetInterestGdp)), year20: dist(a.rni[20], pct(at(20)[path].realNetInterestGdp)), year35: dist(a.rni35, pct(at(35)[path].realNetInterestGdp)) },
      netFinancialWorthPctGdp: { year10: dist(a.nfw[10], pct(at(10)[path].nfwGdp)), year20: dist(a.nfw[20], pct(at(20)[path].nfwGdp)), year35: dist(a.nfw[35], pct(at(35)[path].nfwGdp)) } },
    crossedThresholdBy: { year10: a.crossedBy[10], year35: a.crossedBy[35] },
    failedBeforeCrossingBy: { year10: a.failedBy[10], year35: a.failedBy[35] },
  };
}
drawsOut.accord.citizenReservePctGdp = { year10: distMeasured(acc.A.citizenReserve[10], pct(at(10).accord.federal.citizenReserve / at(10).accord.nominalGdp)),
  year35: distMeasured(acc.A.citizenReserve[35], pct(at(35).accord.federal.citizenReserve / at(35).accord.nominalGdp)) };
drawsOut.accord.nhcBondsPctGdpYear35 = distMeasured(acc.A.nhcBonds35, pct(at(35).accord.nhc.liabilities.bonds / at(35).accord.nominalGdp));

const U_LIST = [
  'Federal financial assets other than the Treasury tranche and LVT liens, federal liabilities other than debt held by the public, and the pre-Accord state-local balance sheet held at their Year-0 (Z.1 2025:Q3) ratio to each path\'s GDP',
  'State-local net interest before the Accord held at its 2025 ratio to GDP; its real conversion treats the Z.1 interest-bearing positions (incl. unfunded pension claims) as the base',
  'State and local governments keep their policies unchanged: the Accord\'s flows accumulate in their balance, which earns the Accord\'s nominal Treasury rate',
  'Zoning grants are spent by the recipient in the year received',
  'No change in state pension contributions offsets the employer half of Social Security on newly covered state and local payroll',
  'NHC land at 12.5% of development cost (Canonical 9.2 says about 10-15%, unsourced there)',
  'Current-law real rent per rental home grows with real GDP over the current-law housing stock',
  'No property tax on NHC homes',
  'NHC new-unit rent premium held at its 2016 ratio to the stock average for every year and every NHC home, with no discount as NHC homes age',
  'NHC ownership-track structures sold at replacement cost on completion',
  'NHC capital reserve: no draws within the horizon; reserve and development fund held in Treasury securities',
  'NHC bonds at the Treasury rate plus 0.25 points',
  'NHC initial federal endowment zero (not sized in the Canonical; the engine\'s budget carries none)',
  'NHC rents collected on homes standing at the start of the year; homes built and sold in their completion year',
  'NTC bond spread 0.25 points (no NTC volume, so it does not enter)',
  'Engine inputs the NHC accounts inherit: nhcOwnershipShare 0.5, nhcLandPerUnitRatio 0.5 (housing.js, both marked assumption there)',
];
const report = {
  generated: new Date().toISOString().slice(0, 10),
  params: 'CORE_BASE_PARAMS (BASE_PARAMS with macroCoreOn: true and the core-on default design, search #2044, ruled 2026-12-11); deterministic run and the shock draws of src/lib/macro/shocks.js',
  provisional: 'The AMCF cash rule is being changed on branch bd-framework-measures; the Treasury tranche and every draw result that depends on AMCF cash or values are provisional.',
  definitions: {
    perimeter: 'federal government, state and local governments, NHC, NTC, and the AMCF Treasury tranche and citizen reserve (units not yet granted) at market value (net asset value under the q-based company values); citizen units held by people, private units and the worker trusts are outside',
    netFinancialWorth: 'IMF GFSM 2014: financial assets less liabilities, summed over the perimeter (claims inside it cancel in the sum); federal liabilities include the outstanding homeowner credit at present value (homeownerCreditLiability)',
    netWorth: 'net financial worth plus the NHC\'s and NTC\'s nonfinancial assets (structures and lines at depreciated replacement cost, land); other government nonfinancial assets are not counted',
    marketAccessDebt: 'debt held by the public (engine) plus NHC and NTC bonds; Treasury lending to them is internal (none modeled); Treasuries held by the NHC reserve and fund are shown as a memo, not netted',
    realNetInterest: 'nominal interest paid less received, less inflation times net interest-bearing debt at the start of the year, for each sector, summed; federal = engine interest on debt held by the public',
  },
  inputs: {
    sourced: {
      z1Federal2025Q3: PS.Z1_FEDERAL_2025Q3, z1StateLocal2025Q3: PS.Z1_STATE_LOCAL_2025Q3, stateLocalNetInterestGdp2025: PS.SL_NET_INTEREST_GDP_2025,
      rentalVacancy: PS.RENTAL_VACANCY, nhcDepreciation: PS.NHC_DEPRECIATION, ntcDepreciation: PS.NTC_DEPRECIATION, stateLocalEmployerSsShare: PS.SL_EMPLOYER_SS_SHARE,
    },
    derived: { nhcStructureCost0: Math.round(PS.NHC_STRUCTURE_COST_0), rentPerRentalHome0: Math.round(PS.RENT_PER_RENTAL_HOME_0), baselineShares: D.baselineShares,
      nhcOpexShare: PS.NHC_OPEX_SHARE, nhcOpexSource: 'Census/HUD Rental Housing Finance Survey 2024 PUF, calendar 2023, 811 properties with 5+ units, operating expenses excluding real estate taxes over rent collected (scripts/measures/rhfs-opex.py)',
      nhcNewToStockRentRatio: Math.round(PS.NEW_TO_STOCK_RENT_RATIO * 1e4) / 1e4,
      nhcNewToStockRentSource: 'provisional (theory-session call, Claude\'s interpretation; Brayden may reverse): Census SOMA via the Census API (timeseries/soma, scripts/measures/fetch-soma.mjs), median asking rent of unfurnished apartments completed in ' + PS.SOMA_COMPLETION_YEAR + ' (latest completion year published), $' + PS.SOMA_MEDIAN_ASKING_MONTHLY + ' a month, over the ' + PS.SOMA_COMPLETION_YEAR + ' stock average $' + Math.round(PS.STOCK_AVERAGE_MONTHLY_AT_COMPLETION_YEAR) + ' a month (BEA tenant-occupied rent, FRED DTRSRC1A027NBEA, over renter-occupied homes, FRED ERNTOCCUSQ176N, ' + PS.SOMA_COMPLETION_YEAR + ' quarterly mean); year mismatch: a ' + PS.SOMA_COMPLETION_YEAR + ' ratio applied to the 2025 stock-average rent; replaces the 2016 ratio 1.877 (SOMA 2017 report Table 2)' },
    unsourced: { nhcLandShareOfCost: PS.NHC_LAND_SHARE_OF_COST, nhcBondSpread: PS.NHC_BOND_SPREAD },
    unsourcedList: U_LIST,
  },
  deterministic,
  deterministicByYear,
  fiscalGap: { headline: 'gap35ToYear0SharePctGdp', deterministic: fiscalGapDeterministic, unit: '% of each path\'s GDP, a permanent change in the primary balance from Year 1 (positive: tightening needed)',
    method: 'src/lib/macro/fiscal-gap.js fiscalGap35: the permanent change in the primary balance, as a share of GDP from Year 1, that brings the perimeter\'s net financial worth at Year 35 to a target; gap = (target - N_35) D_35 / PV_1..35(GDP), discounted at each path\'s own effective Treasury rate. gap35ToYear0Share (headline): target = the Year-0 share of GDP (end FY2025, Z.1, the same on both paths) times Year-35 GDP; gap35ToZero: target zero. Draws: a path past the market-access threshold (or failed) before Year 35 ranks worst and a percentile landing on one reads crossed',
    framework: 'docs/framework.md section 2.3 (Brayden, 2026-12-11): the Year-0-share version is the measure (Treasury Financial Report convention on the scored horizon), the version to zero beside it; the infinite-horizon gap stays in fiscal-gap.js but is out of the reports' },
  homeownerCreditLiability: { unit: 'nominal $T and % of Accord GDP, end of year', atEnactmentT: tn(D.creditOwed0 ?? 0), years: creditLiabilityTable,
    definition: 'present value of the credit payments still to come on outstanding balances (60% of each land-tax bill until used; cash to 65+ sellers who do not buy again), net of expected lapses at a sale without a purchase or a death without a spouse, at the Accord\'s market Treasury rate; the value owners\' net worth counts in household-report.mjs' },
  draws: { count: N, unit: '% of each path\'s GDP',
    marketAccessThreshold: { pctGdp: THR, year: MA.year, source: MA.source, version: MA.version, measure: MA.measure, measuredOn: 'each path\'s debt held by the public / GDP' },
    censoring: 'a path\'s measures stop the year before its debt crosses the threshold (or turns non-finite); censored values rank worst (net financial worth lowest, market-access debt and real net interest highest) and a percentile landing on one reads crossed; citizen reserve and NHC bonds are memo lines over measured paths only',
    ...drawsOut, runSeconds: (Date.now() - t0) / 1000 },
  stateLocalFlows: flowTable,
  publicCorporations: corp,
  checks: {
    sectorSumMaxRelErr: sectorSum,
    nhcNetFinancialWorthFromFlowsMaxRelErr: nhcIdentity,
    shockFreeFinalRunMatchesDefault: shockFreeMatches,
    note: 'scripts/measures/check-core-on.mjs compares every core-on row field to the stored snapshot; scripts/measures/check-switch-off.mjs covers the core off, including that the perimeter hook adds nothing there',
  },
};
// Growth-gap rate term: the default and the two cautious cases (lib/cautious-cases.mjs).
report.growthRateCautiousCases = { note: CASE_NOTE, ...Object.fromEntries(Object.entries(casesOf(F)).map(([k, o]) => [k, engineCase(F, PS, { ...P, ...o }, FG)])) };
if (custom) report.paramOverrides = overrides;
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/public-report.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ deterministic: Object.fromEntries(Object.entries(deterministic).map(([k, v]) => [k, { accord: { nfw: v.accord.netFinancialWorthPctGdp, mad: v.accord.marketAccessDebtPctGdp, rni: v.accord.realNetInterestPctGdp }, currentLaw: { nfw: v.currentLaw.netFinancialWorthPctGdp, mad: v.currentLaw.marketAccessDebtPctGdp, rni: v.currentLaw.realNetInterestPctGdp } }])), fiscalGap: report.fiscalGap.deterministic, draws: report.draws, checks: report.checks }, null, 2));
await server.close();
