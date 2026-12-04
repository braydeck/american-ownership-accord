// Red team, Abundance Floor scale (2026-11-30): how many people the floor admits, how fast, and
// what the housing block assumes gets built to house them. Engine site defaults, normal growth
// (no recession), 35 years. Engine files are not edited. Writes scripts/output/redteam-immigration-scale.json.
//
// Comparison benchmarks (sourced in the FINDINGS draft, not in code):
//   US gross immigration peak: 1,285,349 admitted in FY1907 (DHS Yearbook 2023, Table 1) over a
//   resident population of 87.0M (Census, Historical Statistics Series A7) = 1.48%. 1905-1914
//   average about 1.0M a year over about 90M = 1.1%.
//   US housing completions peak: 2,101,000 privately owned units in 1973 (Census New Residential
//   Construction, annual completions) over 211.9M residents = 9.9 per 1,000 residents.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] } });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const H = await server.ssrLoadModule('/src/lib/housing.js');
const H_YEARS = 35;
const run = o => F.runFiscalSimulation({ ...F.BASE_PARAMS, recessionYear: 0, ...o }, H_YEARS).rows;
const on = run({}), off = run({ abundanceFloorOn: false });
// Admissions phased in with the NHC ramp (existing knob abundanceAdmitPhaseYears; NHC_RAMP_YEARS is 8).
const variants = Object.fromEntries([['engine', {}], ['phase8', { abundanceAdmitPhaseYears: 8 }], ['phase8rate08', { abundanceAdmitPhaseYears: 8, abundanceAdmitRate: 0.008 }],
  ['rate08', { abundanceAdmitRate: 0.008 }], ['floorOff', { abundanceFloorOn: false }]].map(([k, o]) => {
  const r = run(o);
  const peakShort = r.reduce((m, x) => (x.housingShortageM > m.housingShortageM ? x : m), r[0]);
  const peakRent = r.reduce((m, x) => (x.rentVsCurrentLawPct > m.rentVsCurrentLawPct ? x : m), r[0]);
  return [k, { extraM: { y10: r[9].extraImmigrantsM, y30: r[29].extraImmigrantsM }, peakShortageM: peakShort.housingShortageM, peakShortageYear: peakShort.year,
    peakRentPct: peakRent.rentVsCurrentLawPct, peakRentYear: peakRent.year, debt: { y10: r[9].debtToGdp, y30: r[29].debtToGdp, y35: r[34].debtToGdp } }];
}));
await server.close();

const PEAK_COMPLETIONS_PER_1000 = 2101 / 211.909; // 1973
const rows = on.map((r, i) => {
  const prevPop = i === 0 ? F.BASE_PARAMS.startingPopulation : on[i - 1].population;
  const admitted = r.admitRatePct / 100 * prevPop;
  const clCompl = H.CL_COMPLETIONS_0 * Math.pow(1.004, r.year);
  const totalCompl = clCompl + (r.nhcUnitsK + r.privateExtraUnitsK) * 1e3;
  return {
    year: r.year,
    extraResidentsM: r.extraImmigrantsM,
    extraShareOfPopPct: +(r.extraImmigrantsM * 1e6 / r.population * 100).toFixed(1),
    admittedM: +(admitted / 1e6).toFixed(2),
    admitRatePct: r.admitRatePct,
    populationM: +(r.population / 1e6).toFixed(1),
    populationFloorOffM: +(off[i].population / 1e6).toFixed(1),
    nhcUnitsK: r.nhcUnitsK,
    privateExtraUnitsK: r.privateExtraUnitsK,
    currentLawCompletionsK: Math.round(clCompl / 1e3),
    totalCompletionsK: Math.round(totalCompl / 1e3),
    completionsPer1000: +(totalCompl / r.population * 1e3).toFixed(1),
    completionsVs1973PerCapita: +(totalCompl / r.population * 1e3 / PEAK_COMPLETIONS_PER_1000).toFixed(2),
    newHouseholdsFromFloorK: Math.round(admitted / F.BASE_PARAMS.immigrantPersonsPerHousehold / 1e3),
    housingShortageM: r.housingShortageM,
    rentVsCurrentLawPct: r.rentVsCurrentLawPct,
    debtToGdp: r.debtToGdp,
  };
});

const pick = y => rows[y - 1];
const out = {
  generated: '2026-11-30', params: 'BASE_PARAMS, recessionYear 0, 35 years',
  benchmarks: { usPeakGrossAdmitPct1907: 1.48, usCompletionsPeak1973K: 2101, usCompletionsPeakPer1000: +PEAK_COMPLETIONS_PER_1000.toFixed(1) },
  summary: [1, 2, 5, 8, 10, 15, 20, 25, 30, 35].map(pick),
  cumulativeAdmittedM: { y10: +rows.slice(0, 10).reduce((t, r) => t + r.admittedM, 0).toFixed(1),
    y30: +rows.slice(0, 30).reduce((t, r) => t + r.admittedM, 0).toFixed(1) },
  variants,
  rows,
};
writeFileSync('scripts/output/redteam-immigration-scale.json', JSON.stringify(out, null, 2));
console.table(out.summary.map(r => ({ yr: r.year, extraM: r.extraResidentsM, sharePct: r.extraShareOfPopPct, admitM: r.admittedM,
  rate: r.admitRatePct, popM: r.populationM, nhcK: r.nhcUnitsK, privXK: r.privateExtraUnitsK, totK: r.totalCompletionsK,
  per1k: r.completionsPer1000, vs1973: r.completionsVs1973PerCapita, hhK: r.newHouseholdsFromFloorK, shortM: r.housingShortageM, rent: r.rentVsCurrentLawPct })));
console.log(out.cumulativeAdmittedM);
console.log(JSON.stringify(variants, null, 1));
