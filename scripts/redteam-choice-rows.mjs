// Red team, 2026-11-30: Year-35 effect of each open choice in FINDINGS 3.9 and 3.11 taken alone, on the
// engine defaults, plus the carbon pricing choice in the cost-of-living module (FINDINGS 1.12).
// Engine files are not edited; variants are in-memory transforms. Writes
// scripts/output/redteam-choice-rows.json.
//   3.9 phase-in: the top elasticity rises linearly from 0 at $150K AGI to etiTop at $300K, instead
//       of switching from 0 to etiTop where the schedule's rate first rises (etiTopFloor).
//   3.9 floor: the 0.05 floor on the share of an extra dollar kept, removed (0.001).
//   3.11 ceiling: total completions at most 9.9 per 1,000 residents (1973: 2,101,000 completions,
//       Census New Residential Construction, over 211.9M residents); Accord-added supply is cut to fit.
//   1.12 carbon: household price per pre-price ton = rate x (1 - a / 2) with the abatement cost
//       (current module), or rate x (1 - a), the price on the tons left only, a = rate / 330.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const CEIL_PER_RESIDENT = 2101e3 / 211.909e6;
const swaps = {
  '/src/lib/income-tax.js': [
    ['const f = Math.pow(Math.max(0.05, 1 - m) / Math.max(0.05, 1 - mc), agi > floor ? etiTop : etiMid);',
     'const lo = globalThis.__RT_FLOOR ?? 0.05; const e = globalThis.__RT_PHASE ? etiMid + (etiTop - etiMid) * Math.min(1, Math.max(0, (agi - 150e3) / 150e3)) : (agi > floor ? etiTop : etiMid); '
     + 'const f = Math.pow(Math.max(lo, 1 - m) / Math.max(lo, 1 - mc), e);'],
  ],
  '/src/lib/fiscal-engine.js': [
    ['housing = stepHousing(housing, yr, admitted, p);', 'housing = stepHousing(housing, yr, admitted, { ...p, __pop: prevPop });'],
  ],
  '/src/lib/housing.js': [
    ['  const extraSupply = nhc + lvtUnits + responseUnits + privateDemandUnits;',
     '  let extraSupply = nhc + lvtUnits + responseUnits + privateDemandUnits;\n'
     + '  if (globalThis.__RT_CEIL && hp.__pop) { const room = Math.max(0, globalThis.__RT_CEIL * hp.__pop - clCompletions); if (extraSupply > room) { globalThis.__RT_CEIL_BINDS = (globalThis.__RT_CEIL_BINDS ?? 0) + 1; extraSupply = room; } }'],
  ],
  '/src/lib/cost-of-living.js': [
    ['export const carbonPriceFactor = rate => 1 - abatedShare(rate) / 2;',
     'export const carbonPriceFactor = rate => 1 - abatedShare(rate) / (globalThis.__RT_REV_ONLY ? 1 : 2);'],
  ],
};
const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'choice-rows', transform(code, id) {
    const key = Object.keys(swaps).find((k) => id.endsWith(k));
    if (!key) return;
    for (const [a, b] of swaps[key]) { if (!code.includes(a)) throw new Error(`anchor not found in ${key}: ${a.slice(0, 60)}`); code = code.replace(a, b); }
    return code;
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const C = await s.ssrLoadModule('/src/lib/cost-of-living.js');

const run = (flags = {}) => {
  Object.assign(globalThis, { __RT_PHASE: false, __RT_FLOOR: undefined, __RT_CEIL: 0, __RT_CEIL_BINDS: 0 }, flags);
  const rows = F.runFiscalSimulation({ ...F.BASE_PARAMS }, 35).rows;
  const peak = Math.max(...rows.map((x) => x.debtToGdp));
  return { y10: rows[9].debtToGdp, y30: rows[29].debtToGdp, y35: rows[34].debtToGdp, peak, peakYear: rows.findIndex((x) => x.debtToGdp === peak) + 1,
    shortageMaxM: +Math.max(...rows.map((x) => x.housingShortageM ?? 0)).toFixed(2), ceilingBindsYears: globalThis.__RT_CEIL_BINDS };
};
const engine = {
  default: run(),
  eti39PhaseIn: run({ __RT_PHASE: true }),
  eti39NoFloor: run({ __RT_FLOOR: 0.001 }),
  housing311Ceiling: run({ __RT_CEIL: CEIL_PER_RESIDENT }),
};
const col = (revOnly) => {
  globalThis.__RT_REV_ONLY = revOnly;
  const c = C.cpiChange(C.DEFAULT_FX, 1);
  return { allItemsPct: +(c.all.total * 100).toFixed(2), carbonPts: +(c.all.carbon * 100).toFixed(2) };
};
const out = { engine, costOfLivingY1: { withAbatementCost: col(false), priceOnTonsLeftOnly: col(true) } };
globalThis.__RT_REV_ONLY = false;
writeFileSync('scripts/output/redteam-choice-rows.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
await s.close();
