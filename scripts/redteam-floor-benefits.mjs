// Red team, population topic: does the Abundance Floor still add debt late when added residents
// get the current-law benefit set? Floor on vs off under the site defaults, with the Healthcare
// Supplement off (current-law health: the engine bars new arrivals for IMMIGRANT_HEALTH_BAR_YEARS),
// with no prebate, and with both. Each case changes the whole Accord path, so compare the floor's
// effect within a case, not levels across cases. Once debt reaches the 25% floor the engine spends
// the surplus, so primaryGap after that year measures that spending: read the no-prebate cases and
// Year 35+ of healthSupplementOff with care. Year 10 of healthSupplementOff is before the floor binds. Writes scripts/output/redteam-floor-benefits.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const H = 75, YEARS = [10, 35, 50, 75];
const run = o => F.runFiscalSimulation({ ...F.BASE_PARAMS, ...o }, H).rows;
const CASES = { defaults: {}, healthSupplementOff: { healthSupplementOn: false }, noPrebate: { prebatePerCapita: 0 },
  both: { healthSupplementOn: false, prebatePerCapita: 0 } };
const out = {};
for (const [k, o] of Object.entries(CASES)) {
  const on = run(o), off = run({ ...o, abundanceFloorOn: false });
  const i = on.findIndex((a, j) => j >= 5 && a.debtToGdp > off[j].debtToGdp);
  // Debt sits at the 25% floor in some cases, so also report the floor's effect on the deficit
  // before interest, % of floor-on GDP and per added resident (2025 dollars), and the prebate's share.
  const per = y => { const a = on[y - 1], b = off[y - 1], added = a.population - b.population;
    const usd = v => Math.round(v * 1e12 / a.priceLevel / added);
    const prim = (a.deficit - a.interest) - (b.deficit - b.interest);
    return { year: y, primaryGapGdpPct: +(prim / a.nominalGdp * 100).toFixed(2), netPerAdded: usd(prim),
      taxesPerAdded: usd(a.totalRev - b.totalRev), prebatePerAdded: usd(a.prebateSpend - b.prebateSpend),
      healthPerAdded: usd(a.healthNetOutlays - b.healthNetOutlays), servicesPerAdded: usd(a.immigrantServiceSpend - b.immigrantServiceSpend) }; };
  out[k] = { on: YEARS.map(y => on[y - 1].debtToGdp), off: YEARS.map(y => off[y - 1].debtToGdp), floorAddsDebtFrom: i < 0 ? null : i + 1,
    perAdded: YEARS.map(per) };
}
writeFileSync('scripts/output/redteam-floor-benefits.json', JSON.stringify({ years: YEARS, ...out }, null, 2));
for (const [k, v] of Object.entries(out)) { console.log(k, 'debt on', v.on, 'off', v.off, 'adds from', v.floorAddsDebtFrom); for (const r of v.perAdded) console.log('  ', JSON.stringify(r)); }
await server.close();
