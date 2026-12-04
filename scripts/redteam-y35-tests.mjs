// Red team: the untuned site defaults against the fiscal tests at both horizons. Brayden dropped the
// Year 50-75 guard on 2026-11-29; the Year-35 tests are debt falling (Year 35 below Year 10), debt never
// above 100% of GDP through Year 35, and real net interest under 2% of GDP in Years 20-35. Real net
// interest is defined as in scripts/optimize-below-p80.mjs:136. Also reports the debt slope over
// Years 30-35, to show whether Year 35 sits at the bottom of a U. Writes scripts/output/redteam-y35-tests.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
const server = await createServer({ root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const realInt = rows => rows.map((r, i) => i === 0 ? r.interest / r.nominalGdp * 100
  : (r.interest - (r.priceLevel / rows[i - 1].priceLevel - 1) * rows[i - 1].grossDebt) / r.nominalGdp * 100);
const CASES = { normal: {}, recessionY5: { recessionYear: 5 }, recessionY12: { recessionYear: 12 }, lowGrowth: { growthCase: 'low' } };
const out = {};
for (const [k, o] of Object.entries(CASES)) {
  const r = F.runFiscalSimulation({ ...F.BASE_PARAMS, ...o }, 75).rows, d = y => r[y - 1].debtToGdp, ri = realInt(r);
  out[k] = { y10: d(10), y30: d(30), y35: d(35), y50: d(50), y75: d(75),
    maxDebtTo35: Math.max(...r.slice(0, 35).map(x => x.debtToGdp)), maxRealIntY20to35: +Math.max(...ri.slice(19, 35)).toFixed(2),
    pass35: d(35) < d(10) && Math.max(...r.slice(0, 35).map(x => x.debtToGdp)) <= 100 && Math.max(...ri.slice(19, 35)) < 2,
    pass75: d(35) < d(10) && d(50) < d(35) && d(75) < d(50) && Math.max(...r.map(x => x.debtToGdp)) <= 100 && Math.max(...ri.slice(19)) < 2 };
}
writeFileSync('scripts/output/redteam-y35-tests.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));
await server.close();
