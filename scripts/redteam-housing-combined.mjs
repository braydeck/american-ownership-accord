// Red team, FINDINGS 3.11 (2026-11-30): the five housing modeling items run together, in the engine.
// Housing swaps are copied from scripts/redteam-housing-capacity.mjs (cost response, NHC target netting
// per Canonical 9.2, builders responding to rents both ways). Two budget items are wired into
// fiscal-engine.js in memory so the interest-rate feedback applies:
//   VAT on new homes: new construction (45.7% of NEW_HOMES_GDP, Census C30 2025) scales with
//     completions at the current-law value per unit instead of with GDP; optionally NHC homes too,
//     at $260K against a $345K average.
//   NHC on the federal books: rental units (half of NHC output) financed by federal borrowing at
//     $260K a unit (FY2025 dollars, times the cost gap when the cost response is on); rents return
//     (federal rate + carry) on the capital; ownership units sold at cost in the year built.
// Engine files are not edited. Writes scripts/output/redteam-housing-combined.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const COST_INV_ELASTICITY = 1 / 3;
const ANCHOR_A = '  const responseUnits = clCompletions * (hp.privateSupplyElasticity + hp.zoningElasticityGain * zoningRamp) * Math.max(0, state.rentGap);';
const ANCHOR_B = '  const extraSupply = nhc + lvtUnits + responseUnits + privateDemandUnits;';
const ANCHOR_C = '    ? (extraDemand - privateDemandUnits + Math.max(0, state.shortage) / hp.nhcShortageYears) * Math.min(1, yr / NHC_RAMP_YEARS)';
const swaps = [
  // symmetric: builders also cut back when rents fall below current law (the engine clamps at 0).
  [ANCHOR_A, '  const eTot = hp.privateSupplyElasticity + hp.zoningElasticityGain * zoningRamp;\n'
    + '  const responseUnits = clCompletions * eTot * (globalThis.__RT_SYM ? Math.max(-1, state.rentGap) : Math.max(0, state.rentGap));'],
  // spec: the NHC target nets out all projected private building above current law (Canonical 9.2),
  // and a housing surplus lowers it, floored at zero.
  [ANCHOR_C, '    ? Math.max(0, (extraDemand - privateDemandUnits - (globalThis.__RT_SPEC ? lvtUnits + Math.max(0, responseUnits) : 0) '
    + '+ (globalThis.__RT_SPEC ? state.shortage : Math.max(0, state.shortage)) / hp.nhcShortageYears) * Math.min(1, yr / NHC_RAMP_YEARS))'],
  // cost: marginal construction cost rises with national volume (Topel-Rosen); private builders cut
  // their extra building with the engine's own elasticity to profitability. Solved within the year.
  [ANCHOR_B, '  let extraSupply = nhc + lvtUnits + responseUnits + privateDemandUnits;\n'
    + '  let privScale = 1;\n'
    + '  if (globalThis.__RT_COST) { const pe = lvtUnits + responseUnits + privateDemandUnits;\n'
    + '    for (let it = 0; it < 30; it++) { const q = (clCompletions + nhc + pe * privScale) / clCompletions;\n'
    + '      const costGap = Math.pow(q, globalThis.__RT_COST) - 1; privScale = Math.pow(1 + costGap, -eTot); }\n'
    + '    extraSupply = nhc + pe * privScale; }'],
  ['  return { stock, shortage, rentGap, nhc, nhcStock, lvtUnits, responseUnits: responseUnits + privateDemandUnits, extraDemand, zoningGrantUnits };',
   '  return { stock, shortage, rentGap, nhc, nhcStock, lvtUnits: lvtUnits * privScale, responseUnits: (responseUnits + privateDemandUnits) * privScale, extraDemand, zoningGrantUnits: zoningGrantUnits * privScale };'],
];


// Correction (2026-11-30): with the cost response and the Canonical 9.2 netting both on, the NHC must
// net out the private units actually built after the cost response, not the units planned before it;
// the first version netted the planned units, so the NHC under-built and the shortage compounded.
swaps.unshift(['  const nhc = hp.nhcSizedToAdmissions', '  let nhc = hp.nhcSizedToAdmissions']);
const COST_IDX = swaps.findIndex(([a]) => a === ANCHOR_B);
swaps[COST_IDX] = [ANCHOR_B, '  let extraSupply = nhc + lvtUnits + responseUnits + privateDemandUnits;\n'
  + '  let privScale = 1;\n'
  + '  if (globalThis.__RT_COST) { const pe = lvtUnits + responseUnits + privateDemandUnits;\n'
  + '    const nhcAt = (ps) => !hp.nhcSizedToAdmissions ? nhc : globalThis.__RT_SPEC\n'
  + '      ? Math.max(0, (extraDemand - privateDemandUnits * ps - (lvtUnits + Math.max(0, responseUnits)) * ps + state.shortage / hp.nhcShortageYears) * Math.min(1, yr / NHC_RAMP_YEARS))\n'
  + '      : (extraDemand - privateDemandUnits * ps + Math.max(0, state.shortage) / hp.nhcShortageYears) * Math.min(1, yr / NHC_RAMP_YEARS);\n'
  + '    for (let it = 0; it < 50; it++) { nhc = nhcAt(privScale); const q = (clCompletions + nhc + pe * privScale) / clCompletions;\n'
  + '      const costGap = Math.pow(q, globalThis.__RT_COST) - 1; privScale = Math.pow(1 + costGap, -eTot); }\n'
  + '    nhc = nhcAt(privScale); extraSupply = nhc + pe * privScale; }'];
const ENGINE_SWAPS = [
  ['    const vatGross = nominalGdp * vatBase(p) * p.vatRate * vatCompliance * el(\'vat\');',
   '    const vatGross = nominalGdp * (vatBase(p) + (globalThis.__RT_VATH ? globalThis.__RT_VATH(yr, nominalGdp, housing, p) : 0)) * p.vatRate * vatCompliance * el(\'vat\');'],
  ['    let deficit = totalOutlays - totalRev - healthDiscretionary',
   '    let rtNhc = 0;\n'
   + '    if (globalThis.__RT_NHC !== undefined) { const g = globalThis.__RT_NHCS; if (yr === 1) g.K = 0;\n'
   + '      const cl = 1.63e6 * Math.pow(1.004, yr), total = cl + housing.nhc + housing.lvtUnits + housing.responseUnits;\n'
   + '      const cg = globalThis.__RT_COST ? Math.pow(total / cl, globalThis.__RT_COST) - 1 : 0;\n'
   + '      const rentalCost = housing.nhc * 0.5 * 260e3 * priceLevel * (1 + cg);\n'
   + '      rtNhc = rentalCost - (effectiveRate + globalThis.__RT_NHC) * g.K; g.K += rentalCost; g.byYear[yr] = { K: g.K, net: rtNhc }; }\n'
   + '    let deficit = rtNhc + totalOutlays - totalRev - healthDiscretionary'],
];
const server = await createServer({
  root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'housing-combined', transform(code, id) {
    const list = id.endsWith('/src/lib/housing.js') ? swaps : id.endsWith('/src/lib/fiscal-engine.js') ? ENGINE_SWAPS : null;
    if (!list) return;
    for (const [a, b] of list) { if (!code.includes(a)) throw new Error(`anchor not found: ${a.slice(0, 70)}`); code = code.replace(a, b); }
    return code;
  } }],
});
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const P = { ...F.BASE_PARAMS, recessionYear: 0 };

const clNom = [0, ...F.runFiscalSimulation(P, 35).rows.map((r) => r.clNominalGdp * 1e12)];
const vatHomes = (withNhc) => (yr, nom, h, p) => {
  if (!p.vatNewHomesOn) return 0;
  const cl = 1.63e6 * Math.pow(1.004, yr);
  const units = h.lvtUnits + h.responseUnits + (withNhc ? h.nhc * 260 / 345 : 0);
  return F.NEW_HOMES_GDP * 0.457 * (clNom[yr] * (cl + units) / cl - nom) / nom;
};
const run = (flags = {}) => {
  Object.assign(globalThis, { __RT_SYM: false, __RT_SPEC: false, __RT_COST: 0, __RT_VATH: null, __RT_NHC: undefined, __RT_NHCS: { K: 0, byYear: {} } }, flags);
  const rows = F.runFiscalSimulation(P, 35).rows;
  const nhcK = globalThis.__RT_NHCS.byYear;
  const pick = (y) => rows[y - 1];
  return {
    debt: { y10: pick(10).debtToGdp, y20: pick(20).debtToGdp, y30: pick(30).debtToGdp, y35: pick(35).debtToGdp },
    peak: Math.max(...rows.map((r) => r.debtToGdp)),
    rentPct: { y10: pick(10).rentVsCurrentLawPct, y30: pick(30).rentVsCurrentLawPct, y35: pick(35).rentVsCurrentLawPct },
    shortageM: { y10: pick(10).housingShortageM, y35: pick(35).housingShortageM },
    nhcStockY30M: pick(30).nhcStockM,
    nhcRentalCapitalPctGdpY20: nhcK[20] ? +(nhcK[20].K / (pick(20).nominalGdp * 1e12) * 100).toFixed(1) : null,
  };
};
const HOUSING = { __RT_COST: COST_INV_ELASTICITY, __RT_SPEC: true, __RT_SYM: true };
const cases = {
  engine: run(),
  threeHousingFixes: run(HOUSING),
  housingPlusVatHomes: run({ ...HOUSING, __RT_VATH: vatHomes(false) }),
  allFive_nhcCarry25: run({ ...HOUSING, __RT_VATH: vatHomes(false), __RT_NHC: 0.025 }),
  allFive_nhcCarry0: run({ ...HOUSING, __RT_VATH: vatHomes(false), __RT_NHC: 0 }),
  allFive_nhcCarry25_nhcPaysVat: run({ ...HOUSING, __RT_VATH: vatHomes(true), __RT_NHC: 0.025 }),
  noCostResponse_specSym_vat: run({ __RT_SPEC: true, __RT_SYM: true, __RT_VATH: vatHomes(false) }),
  costResponseAlone: run({ __RT_COST: COST_INV_ELASTICITY }),
  vatHomesAlone: run({ __RT_VATH: vatHomes(false) }),
  nhcCarry25Alone: run({ __RT_NHC: 0.025 }),
};
await server.close();
writeFileSync('scripts/output/redteam-housing-combined.json', JSON.stringify(cases, null, 2));
for (const [k, v] of Object.entries(cases)) console.log(k.padEnd(32), JSON.stringify(v));
