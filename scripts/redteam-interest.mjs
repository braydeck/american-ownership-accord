// Red team, FINDINGS 3.5: interest rate on federal debt. Since the 2026-11-30 ruling the engine uses
// one slope at every debt level (interestReflexivity, bp per point; 2 central per CBO, Neveu &
// Schafer 2024; 1 low, 3 high). Runs each slope at the 3.5% base and a 4.2% stress base (CBO's 2056
// average rate per secondary summaries of the Feb 2026 LTBO).
// Writes scripts/output/redteam-interest.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
const s = await createServer({ root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const out = [];
for (const base of [0.035, 0.042]) for (const slope of [1, 2, 3]) {
  const r = F.runFiscalSimulation({ ...F.BASE_PARAMS, baseInterestRate: base, interestReflexivity: slope }, 35).rows;
  out.push({ base, slope, y10: r[9].debtToGdp, y25: r[24].debtToGdp, y30: r[29].debtToGdp, y35: r[34].debtToGdp, clY35: r[34].clDebtToGdp });
}
writeFileSync('scripts/output/redteam-interest.json', JSON.stringify(out, null, 2));
console.table(out);
await s.close();
