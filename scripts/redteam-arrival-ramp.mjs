// Red team, Abundance Floor earnings ramp (2026-11-30): added residents' output by years since
// arrival, run through the engine in memory. Engine files are not edited.
// Writes scripts/output/redteam-arrival-ramp.json.
//
// The engine gives every added resident the average resident's output from arrival:
//   immLevel = 1 + IMMIGRANT_OUTPUT_RATIO * immigrants / nativePop   (fiscal-engine.js:600)
// and every revenue line follows nominal GDP, with IMMIGRANT_REVENUE_FACTOR applied to the share of
// GDP from added residents (fiscal-engine.js:885-886). So scaling immLevel lowers output and taxes
// together; the revenue factor is left at 0.8 so the ramp is not counted twice.
//
// The ramp replaces immLevel with 1 + sum_k arrivals_k * f(yr - k) / nativePop, where f(t) is output
// per added resident t years after arrival relative to the engine's 1.0. Social Security for added
// residents (fiscal-engine.js:910) keeps the unramped level, so benefits are not cut by the ramp.
//
// Ramp size: Lubotsky (2007, JPE 115(5), abstract) finds immigrant earnings grow 10-15% relative to
// natives over the first 20 years in SSA longitudinal records, about half the census cross-section
// estimate. NAS (2017) Table 3-12 (p. 110), men, age controls only: 1965-69 arrivals close 21.5
// log points in 20 years, 1975-79 13.8, 1985-89 7.9; 1995-99 arrivals close 0.4 in 10 years.
//   'converge': f(t) = 1 - g * (1 - t/20) for t < 20, else 1. The engine's 1.0 is the converged level.
//   'cbo8': CBO (July 2024, p. 21): within education groups surge wages converge over eight years;
//           gap at arrival 0.149 log points, NAS Table 3-12, 1995-99 male arrivals, age and education controls.
//   'anchor10': f(t) = 1 + g * (t - 10)/20 for t < 20, else 1 + g/2. The engine's 1.0 is the level
//               about 10 years after arrival, where CBO measures it (2034 for 2022-26 arrivals).
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

async function runEngine({ ramp = null, years = 35, params = {} } = {}) {
  globalThis.__RT_RAMP = ramp;
  const s = await createServer({
    root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
    optimizeDeps: { noDiscovery: true, entries: [] },
    plugins: [{ name: 'arrival-ramp', transform(code, id) {
      if (!id.endsWith('/src/lib/fiscal-engine.js')) return;
      const swaps = [
        ['const immLevel = 1 + IMMIGRANT_OUTPUT_RATIO * immigrants * 1e6 / nativePop * (1 + immPremium);',
         `const immLevelRaw = 1 + IMMIGRANT_OUTPUT_RATIO * immigrants * 1e6 / nativePop * (1 + immPremium);
    const immLevel = !globalThis.__RT_RAMP ? immLevelRaw : 1 + IMMIGRANT_OUTPUT_RATIO * (1 + immPremium)
      * arrivals.reduce((t, a, k) => t + a * globalThis.__RT_RAMP(yr - (k + 1)), 0) / nativePop;`],
        ['const ssImmigrantShare = immigrants > 0 ? (immLevel - 1) * medicareWeighted',
         'const ssImmigrantShare = immigrants > 0 ? (immLevelRaw - 1) * medicareWeighted'],
      ];
      for (const [a, b] of swaps) { if (!code.includes(a)) throw new Error(`anchor not found: ${a}`); code = code.replace(a, b); }
      return code;
    } }],
  });
  const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
  const rows = F.runFiscalSimulation({ ...F.BASE_PARAMS, recessionYear: 0, ...params }, years).rows;
  await s.close();
  return rows;
}

const converge = g => t => (t < 20 ? 1 - g * (1 - t / 20) : 1);
const convergeN = (g, n) => t => (t < n ? 1 - g * (1 - t / n) : 1);
const anchor10 = g => t => (t < 20 ? 1 + g * (t - 10) / 20 : 1 + g / 2);

const CASES = [
  { key: 'engine', label: 'Engine as is (average output from arrival)' },
  { key: 'floorOff', label: 'Floor off', params: { abundanceFloorOn: false } },
  { key: 'cbo8', label: 'CBO timing: 15% gap (NAS Table 3-12, 1995-99 men, age+education), converge over 8 yrs', ramp: convergeN(0.15, 8) },
  { key: 'conv10', label: 'Converge to 1.0 over 20 yrs, 10% gap at arrival (Lubotsky low)', ramp: converge(0.10) },
  { key: 'conv125', label: 'Converge to 1.0 over 20 yrs, 12.5% gap (Lubotsky midpoint)', ramp: converge(0.125) },
  { key: 'conv15', label: 'Converge to 1.0 over 20 yrs, 15% gap (Lubotsky high)', ramp: converge(0.15) },
  { key: 'conv215', label: 'Converge to 1.0 over 20 yrs, 21.5% gap (NAS 1965-69 cohort, cross-section)', ramp: converge(0.215) },
  { key: 'anc125', label: 'Anchored at 1.0 in year 10, 12.5% rise over 20 yrs', ramp: anchor10(0.125) },
];

const results = [];
for (const c of CASES) {
  const rows = await runEngine({ ramp: c.ramp ?? null, params: c.params ?? {} });
  const at = y => rows[y - 1];
  let peak = rows[0];
  for (const r of rows) if (r.debtToGdp > peak.debtToGdp) peak = r;
  const rampCum = y => +(at(y).accordLevel / rows[y - 1].growthLevel).toFixed(4); // immLevel
  results.push({
    key: c.key, label: c.label,
    debt: { y10: at(10).debtToGdp, y30: at(30).debtToGdp, y35: at(35).debtToGdp, peak: peak.debtToGdp, peakYear: peak.year },
    immLevel: { y10: rampCum(10), y30: rampCum(30), y35: rampCum(35) },
    gdpPerCapIdx: { y10: at(10).gdpPerCapIdx, y30: at(30).gdpPerCapIdx, y35: at(35).gdpPerCapIdx },
    totalRevPctGdp: { y10: +(at(10).totalRev / at(10).nominalGdp * 100).toFixed(2), y35: +(at(35).totalRev / at(35).nominalGdp * 100).toFixed(2) },
  });
}

// Average f over the added population at Years 10, 20, 30, 35 for each ramp (cohort weights from the engine run).
const engineRows = await runEngine();
const arrivals = engineRows.map((r, i) => r.extraImmigrantsM - (i ? engineRows[i - 1].extraImmigrantsM : 0));
const avgF = (f, yr) => arrivals.slice(0, yr).reduce((t, a, k) => t + a * f(yr - (k + 1)), 0) / arrivals.slice(0, yr).reduce((t, a) => t + a, 0);
const rampAverages = CASES.filter(c => c.ramp).map(c => ({ key: c.key, ...Object.fromEntries([10, 20, 30, 35].map(y => [`y${y}`, +avgF(c.ramp, y).toFixed(3)])) }));

writeFileSync('scripts/output/redteam-arrival-ramp.json', JSON.stringify({ generated: '2026-11-30',
  params: 'BASE_PARAMS, recessionYear 0 (normal growth), 35 years', results, rampAverages }, null, 2));
console.table(results.map(r => ({ case: r.key, d10: r.debt.y10, d30: r.debt.y30, d35: r.debt.y35, peak: `${r.debt.peak} (Y${r.debt.peakYear})`,
  imm10: r.immLevel.y10, imm35: r.immLevel.y35, gpc35: r.gdpPerCapIdx.y35, rev10: r.totalRevPctGdp.y10, rev35: r.totalRevPctGdp.y35 })));
console.table(rampAverages);
