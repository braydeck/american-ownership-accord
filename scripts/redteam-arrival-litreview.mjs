// Red team, arrival-path literature review (2026-11-30): runs the central, optimistic and pessimistic
// arrival paths recommended in scripts/output/redteam-arrival-litreview.md through the engine in memory.
// Engine files are not edited. Same in-memory transform as scripts/redteam-arrival-ramp.mjs: each arrival
// cohort's output is weighted by f(years since arrival); the revenue factor stays 0.8 and Social Security
// for added residents stays unramped.
// f(t) = 1 - g * (1 - t/T) for t < T, else 1 (the engine's 1.0 is the level reached at T).
// Writes scripts/output/redteam-arrival-litreview.json.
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

const ramp = (g, T) => t => (t < T ? 1 - g * (1 - t / T) : 1);

const CASES = [
  { key: 'engine', label: 'Engine as is (average output from arrival)' },
  { key: 'floorOff', label: 'Floor off', params: { abundanceFloorOn: false } },
  { key: 'lrCentral', label: 'Lit review central: points-selected, mostly one-step, g 0.30, T 10', ramp: ramp(0.30, 10) },
  { key: 'lrOptimistic', label: 'Lit review optimistic: job offer or prior US work for most admits, g 0.10, T 5', ramp: ramp(0.10, 5) },
  { key: 'lrPessimistic', label: 'Lit review pessimistic: one-step at scale, slow licensing, g 0.45, T 15', ramp: ramp(0.45, 15) },
  { key: 'lrCentralT8', label: 'Sensitivity: central gap, CBO 8-year timing, g 0.30, T 8', ramp: ramp(0.30, 8) },
  { key: 'lrCentralT15', label: 'Sensitivity: central gap, 15-year timing, g 0.30, T 15', ramp: ramp(0.30, 15) },
  { key: 'rt312Central', label: 'FINDINGS 3.12 central: g 0.125, T 20', ramp: ramp(0.125, 20) },
  { key: 'rt312Optimistic', label: 'FINDINGS 3.12 optimistic: g 0.15, T 8', ramp: ramp(0.15, 8) },
  { key: 'rt312Pessimistic', label: 'FINDINGS 3.12 pessimistic: g 0.215, T 20', ramp: ramp(0.215, 20) },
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

writeFileSync('scripts/output/redteam-arrival-litreview.json', JSON.stringify({ generated: '2026-11-30',
  params: 'BASE_PARAMS, recessionYear 0 (normal growth), 35 years', results, rampAverages }, null, 2));
console.table(results.map(r => ({ case: r.key, d10: r.debt.y10, d30: r.debt.y30, d35: r.debt.y35, peak: `${r.debt.peak} (Y${r.debt.peakYear})`,
  imm10: r.immLevel.y10, imm35: r.immLevel.y35, gpc35: r.gdpPerCapIdx.y35, rev10: r.totalRevPctGdp.y10, rev35: r.totalRevPctGdp.y35 })));
console.table(rampAverages);
