// Red team, FINDINGS 3.11 (2026-11-30): the NHC surplus target as a share of the housing stock
// instead of a fixed 2M homes (Brayden: "share of housing stock for sure"). Rule tested:
//   desired surplus D = share x housing stock (previous year);
//   the 14-per-1,000 completions target runs while the surplus is below D;
//   sized to admissions, the NHC closes the gap to D over nhcShortageYears (15), building less when
//   the surplus is above D (floored at zero NHC homes).
// Run on the engine as it stands (builders respond to rents only upward, NHC nets only private
// demand units, no cost response, LVT follows rents). Engine files are not edited.
// Writes scripts/output/redteam-housing-share.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

// The rent-formula reference fix (current-law stock) is now in the engine (applied 2026-11-30).
const SWAPS = [
  ['  const stock = state.stock + clCompletions + extraSupply - 0.002 * state.stock;',
   '  const stock = state.stock + clCompletions + extraSupply - 0.002 * state.stock; (globalThis.__RT_STOCK ??= {})[yr] = stock;'],
  ['    ? (extraDemand - privateDemandUnits + Math.max(0, state.shortage) / hp.nhcShortageYears) * Math.min(1, yr / NHC_RAMP_YEARS)',
   '    ? (globalThis.__RT_SHARE ? Math.max(0, (extraDemand - privateDemandUnits + (state.shortage + globalThis.__RT_SHARE * state.stock) / hp.nhcShortageYears) * Math.min(1, yr / NHC_RAMP_YEARS))\n'
   + '      : (extraDemand - privateDemandUnits + Math.max(0, state.shortage) / hp.nhcShortageYears) * Math.min(1, yr / NHC_RAMP_YEARS))'],
  ['state.shortage > -(hp.nhcTargetSurplus ?? 0)',
   'state.shortage > -(globalThis.__RT_SHARE ? globalThis.__RT_SHARE * state.stock : (hp.nhcTargetSurplus ?? 0))'],
];
const server = await createServer({
  root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'housing-share', transform(code, id) {
    if (!id.endsWith('/src/lib/housing.js')) return;
    for (const [a, b] of SWAPS) { if (!code.includes(a)) throw new Error(`anchor not found: ${a.slice(0, 70)}`); code = code.replace(a, b); }
    return code;
  } }],
});
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const run = (share, extra = {}) => {
  globalThis.__RT_SHARE = share;
  const rows = F.runFiscalSimulation({ ...F.BASE_PARAMS, ...extra }, 35).rows;
  const at = (y) => rows[y - 1];
  return {
    debtY35: at(35).debtToGdp, peak: Math.max(...rows.slice(0, 35).map((r) => r.debtToGdp)),
    rentPct: Object.fromEntries([5, 10, 15, 20, 25, 30, 35].map((y) => [`y${y}`, at(y).rentVsCurrentLawPct])),
    surplusM: Object.fromEntries([5, 10, 20, 35].map((y) => [`y${y}`, +(-at(y).housingShortageM).toFixed(2)])),
    nhcK: Object.fromEntries([5, 10, 20, 35].map((y) => [`y${y}`, at(y).nhcUnitsK])),
    nhcStockY35M: at(35).nhcStockM,
    surplusPctOfStock: Object.fromEntries([10, 20, 35].map((y) => [`y${y}`, +(globalThis.__RT_STOCK?.[y] ? -at(y).housingShortageM * 1e6 / globalThis.__RT_STOCK[y] * 100 : NaN).toFixed(2)])),
    lowGrowthY35: null,
  };
};
const out = { fixed2M: run(0) };
for (const s of [0.01, 0.015, 0.02]) out[`share${s * 100}pct`] = run(s);
// Stress cases the retune is tested on, for the 1.5% share and the fixed 2M rule.
for (const [k, s] of [['fixed2M', 0], ['share1.5pct', 0.015]]) {
  out[k].lowGrowthY35 = run(s, { growthCase: 'low' }).debtY35;
  out[k].recessionY5Y35 = run(s, { recessionYear: 5 }).debtY35;
}
await server.close();
writeFileSync('scripts/output/redteam-housing-share.json', JSON.stringify(out, null, 2));
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(12), JSON.stringify(v));
