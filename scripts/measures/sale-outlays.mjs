// Outlay series for two household-layer options the engine's cells cannot compute (they carry no
// mortgage amortization): the relief sale cover (homeownerReliefSaleCover, Years 1-5, by underwater
// target) and the sale clearing (homeownerCreditSaleClearing, net of the later payments the cleared
// balance would have made, Years 1-35). Expected values from the household layer
// (scripts/measures/lib/household-measures.mjs ownerLoss.saleOutlaySeries: SCF 2025 owners, AHS 2023
// sale rates, CDC 2023 deaths, each owner's SCF mortgage terms) on the default macro-core path with
// both options off, as shares of nominal GDP by year; the engine scales them by its own nominal GDP.
// Run: node scripts/measures/sale-outlays.mjs. Writes src/lib/macro/sale-outlays.json. Deterministic.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
import { loadHouseholdModules, householdMeasures } from './lib/household-measures.mjs';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
const M = await loadHouseholdModules(server);
const base = { ...M.F.BASE_PARAMS, macroCoreOn: true, homeownerReliefSaleCover: false, homeownerCreditSaleClearing: false };
const r6 = v => Math.round(v * 1e9) / 1e9;
const out = { generated: 'scripts/measures/sale-outlays.mjs', unit: 'share of nominal GDP, index = engine year (0 unused)', path: 'default macro-core parameters, both options off', cover: {}, clearing: null };
for (const target of M.HC.UNDERWATER_TARGETS) {
  const { api } = householdMeasures(M, { ...base, homeownerUnderwaterTarget: target }, { full: false });
  const s = api.ownerLoss.saleOutlaySeries;
  out.cover[target] = s.cover.map(r6);
  if (target === (M.F.BASE_PARAMS.homeownerUnderwaterTarget ?? 'zero')) out.clearing = s.clearing.map(r6);
}
writeFileSync('src/lib/macro/sale-outlays.json', JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify({ cover: out.cover, clearingFirst10: out.clearing.slice(0, 11), clearingSum: out.clearing.reduce((a, b) => a + b, 0) }));
await server.close();
