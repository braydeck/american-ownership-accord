// Red team, 3.11 sourcing (2026-12-04): labor's share of structure cost and the trades share of arrivals.
// constructionLaborShare 0.372 (BEA 2017 input-output) against about 0.23 (Census 2022); both leave out
// self-employed earnings, so 0.372 is the upper source. arrivalConstructionShare 0.08 against today's foreign-born
// workforce: about 3.0M of 11.9M construction workers were foreign-born in 2023 (NAHB, ACS 1-year), out of about
// 31M foreign-born in the labor force, so about 9-10% work in construction, trades and other jobs together.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
const s = await createServer({ root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const P = F.BASE_PARAMS;
const out = { runs: [] };
for (const gc of ['central', 'low']) {
  const base = F.runFiscalSimulation({ ...P, growthCase: gc }, 35).rows[34].debtToGdp;
  out.runs.push({ label: 'as built', growthCase: gc, y35: base });
  for (const [label, x] of [['labor share 0.23', { constructionLaborShare: 0.23 }], ['arrivals in trades 10%', { arrivalConstructionShare: 0.10 }], ['arrivals in trades 6%', { arrivalConstructionShare: 0.06 }]]) {
    const y35 = F.runFiscalSimulation({ ...P, ...x, growthCase: gc }, 35).rows[34].debtToGdp;
    out.runs.push({ label, growthCase: gc, y35, dY35: +(y35 - base).toFixed(1) });
  }
}
writeFileSync('scripts/output/redteam-housing-inputs.json', JSON.stringify(out, null, 2));
for (const r of out.runs) console.log(r.growthCase, r.label, r.y35, r.dY35 ?? 0);
process.exit(0);
