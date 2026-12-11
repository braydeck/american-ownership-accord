// Outlay series for two household-layer options the engine's cells cannot compute (they carry no
// mortgage amortization): the relief sale cover (homeownerReliefSaleCover, Years 1-5, by underwater
// target) and the sale clearing (homeownerCreditSaleClearing, net of the later payments the cleared
// balance would have made, Years 1-35). Expected values from the household layer
// (scripts/measures/lib/household-measures.mjs ownerLoss.saleOutlaySeries: SCF 2025 owners, AHS 2023
// sale rates, CDC 2023 deaths, each owner's SCF mortgage terms) on the core-on default design
// (CORE_BASE_PARAMS; the sale cover on, Brayden 2026-12-10; the sale clearing off), as shares of nominal
// GDP by year; the engine scales them by its own nominal GDP. Each series is the fixed point of the
// engine path it is booked on (withOwnSaleOutlays), stored at full precision, so a default run reproduces
// it exactly. Other designs compute their own series the same way (params.saleOutlaySeries).
// Run: node scripts/measures/sale-outlays.mjs. Writes src/lib/macro/sale-outlays.json. Deterministic.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
import { loadHouseholdModules, withOwnSaleOutlays } from './lib/household-measures.mjs';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
const M = await loadHouseholdModules(server);
const base = M.F.CORE_BASE_PARAMS;
const out = { generated: 'scripts/measures/sale-outlays.mjs', unit: 'share of nominal GDP, index = engine year (0 unused)', path: 'core-on default design (CORE_BASE_PARAMS: sale cover on, sale clearing off), fixed point of its own path', cover: {}, clearing: null, passes: {} };
for (const target of M.HC.UNDERWATER_TARGETS) {
  const r = withOwnSaleOutlays(M, { ...base, homeownerUnderwaterTarget: target });
  out.cover[target] = r.P.saleOutlaySeries.cover;
  out.passes[target] = { iterations: r.iterations, maxChange: r.change };
  if (target === (base.homeownerUnderwaterTarget ?? 'zero')) out.clearing = r.P.saleOutlaySeries.clearing;
}
writeFileSync('src/lib/macro/sale-outlays.json', JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify({ cover: out.cover, passes: out.passes, clearingFirst10: out.clearing.slice(0, 11), clearingSum: out.clearing.reduce((a, b) => a + b, 0) }));
await server.close();
