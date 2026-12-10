// Sensitivity of measure (b), the expected realized exit loss after the credit, and its loss-limit
// counts to the rate exits are discounted at. Central: the land module's capitalization rate,
// (1 + owner-occupied ground-rent yield 3.5%, land.js LAND_SECTORS) x (1 + real land growth) - 1, real
// land growth being nominal GDP growth to the land elasticity (1.0) over inflation on the macro-core
// path. Cases: the yield net of local property tax on land (3.5% - 0.8%, land.js LOCAL_LAND_TAX_RATE,
// = 2.7%, the net housing discount rate the 3.5% is built from), and flat household real rates of 3%
// and 4.5% (roughly real mortgage rates). Default macro-core parameters.
// Run: node scripts/measures/exit-discount-sensitivity.mjs. Writes
// scripts/output/measures/exit-discount-sensitivity.json. Deterministic.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
import { loadHouseholdModules, householdMeasures } from './lib/household-measures.mjs';
const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
const M = await loadHouseholdModules(server);
const P = { ...M.F.BASE_PARAMS, macroCoreOn: true };
const cases = { landRate: {}, rho27: { exitDiscountYield: 0.027 }, flat3: { exitDiscountReal: 0.03 }, flat45: { exitDiscountReal: 0.045 } };
const out = {};
for (const [k, o] of Object.entries(cases)) {
  const { api } = householdMeasures(M, P, { full: false, ...o });
  const L = api.ownerLoss, a = L.allOwners;
  out[k] = { meanLand: a.meanYear1LandLoss, meanExit: a.meanExpectedRealizedExitLoss, exitVsLand: L.exitVsLandLoss, b80: L.limits.b,
    inc: Object.fromEntries(Object.entries(L.byIncome).map(([g, c]) => [g, [c.b_expectedRealizedLossAfterCredit.ownersOver10PctM, c.b_expectedRealizedLossAfterCredit.shareOver10PctOfNetWorth]])),
    age: Object.fromEntries(Object.entries(L.byHeadAge).map(([g, c]) => [g, [c.b_expectedRealizedLossAfterCredit.ownersOver10PctM, c.b_expectedRealizedLossAfterCredit.shareOver10PctOfNetWorth]])),
    all: a.b_expectedRealizedLossAfterCredit };
  console.log(k, JSON.stringify(out[k]));
}
writeFileSync("scripts/output/measures/exit-discount-sensitivity.json", JSON.stringify(out, null, 1) + "\n");
await server.close();
