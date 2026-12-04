// Red team, FINDINGS 3.11 (2026-11-30): the four housing items Brayden accepted, applied together on the
// current engine as a reference implementation for the healthcare supplement session:
//   1. Builders respond to rents both ways (no Math.max(0, rentGap) clamp; floored at -100%).
//   2. The NHC nets out all private building above current law actually done (Canonical 9.2):
//      private-demand, LVT and rent-response units, after the cost response.
//   3. Construction costs rise with national volume: cost +1% per 3% more completions (Topel and Rosen
//      1988, JPE, long-run housing supply elasticity about 3); private builders scale back by their own
//      rent elasticity; solved jointly with the NHC each year. `constructionCostElasticity` 1/3.
//   4. VAT on new homes: the new-construction part of the base (45.7% of NEW_HOMES_GDP, Census C30 2025:
//      new single-family $423.4B + multifamily $116.2B of BEA's $1.18T) scales with private completions
//      at the current-law value per unit instead of with GDP. NHC homes are not added (not ruled).
// NHC debt stays off the federal books (Brayden, 2026-11-30). Engine files are not edited.
// Writes scripts/output/redteam-housing-ruled.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const OLD_SIZED_TO_SUPPLY = `  const sized = hp.nhcSizedToAdmissions
    ? Math.max(0, (extraDemand - privateDemandUnits + (state.shortage + hp.nhcTargetSurplusShare * state.stock) / hp.nhcShortageYears) * Math.min(1, yr / NHC_RAMP_YEARS))
    : state.shortage > 0 ? nhcUnits(yr, hp.nhcScale) : Math.min(nhcUnits(yr, hp.nhcScale), extraDemand);
  // Until the surplus target, the NHC fills whatever private building leaves short of the completions target.
  const targetCompletions = hp.nhcCompletionTarget && priorPop && state.shortage > -hp.nhcTargetSurplusShare * state.stock
    ? clCompletions + (hp.nhcCompletionTarget * priorPop - clCompletions) * Math.min(1, yr / hp.nhcTargetRampYears) : 0;
  const nhc = Math.max(sized, targetCompletions - clCompletions - (lvtUnits + responseUnits + privateDemandUnits));
  const extraSupply = nhc + lvtUnits + responseUnits + privateDemandUnits;`;
const NEW_SIZED_TO_SUPPLY = `  // Private building above current law, before construction costs respond.
  const privatePlanned = lvtUnits + responseUnits + privateDemandUnits;
  const ramp = Math.min(1, yr / NHC_RAMP_YEARS);
  // Sized to admissions, the NHC nets out all private building above current law actually done
  // (Canonical 9.2) and closes the gap to the surplus target over nhcShortageYears.
  const sizedAt = (ps) => hp.nhcSizedToAdmissions
    ? Math.max(0, (extraDemand - (privateDemandUnits + lvtUnits + Math.max(0, responseUnits)) * ps + (state.shortage + hp.nhcTargetSurplusShare * state.stock) / hp.nhcShortageYears) * ramp)
    : state.shortage > 0 ? nhcUnits(yr, hp.nhcScale) : Math.min(nhcUnits(yr, hp.nhcScale), extraDemand);
  // Until the surplus target, the NHC fills whatever private building leaves short of the completions target.
  const targetCompletions = hp.nhcCompletionTarget && priorPop && state.shortage > -hp.nhcTargetSurplusShare * state.stock
    ? clCompletions + (hp.nhcCompletionTarget * priorPop - clCompletions) * Math.min(1, yr / hp.nhcTargetRampYears) : 0;
  const nhcAt = (ps) => Math.max(sizedAt(ps), targetCompletions - clCompletions - privatePlanned * ps);
  // Construction costs rise with national volume (Topel and Rosen 1988: cost +1% per 3% more
  // completions); private builders scale back by their rent elasticity. Solved with the NHC.
  let privScale = 1, nhc = nhcAt(1);
  if (hp.constructionCostElasticity > 0) for (let it = 0; it < 60; it++) {
    const volume = (clCompletions + nhc + privatePlanned * privScale) / clCompletions;
    privScale = Math.pow(Math.max(0.01, volume), -hp.constructionCostElasticity * eTot);
    nhc = nhcAt(privScale);
  }
  const extraSupply = nhc + privatePlanned * privScale;`;
const H_SWAPS = [
  ['  const responseUnits = clCompletions * (hp.privateSupplyElasticity + hp.zoningElasticityGain * zoningRamp) * Math.max(0, state.rentGap);',
   '  // Builders respond to rents both ways: they build less than current law when rents are below it.\n'
   + '  const eTot = hp.privateSupplyElasticity + hp.zoningElasticityGain * zoningRamp;\n'
   + '  const responseUnits = clCompletions * eTot * Math.max(-1, state.rentGap);'],
  [OLD_SIZED_TO_SUPPLY, NEW_SIZED_TO_SUPPLY],
  ['  const zoningGrantUnits = hp.zoningReformOn ? lvtUnits + responseUnits + privateDemandUnits : 0;',
   '  const zoningGrantUnits = hp.zoningReformOn ? Math.max(0, privatePlanned * privScale) : 0;'],
  ['  return { stock, clStock, shortage, rentGap, nhc, nhcStock, lvtUnits, responseUnits: responseUnits + privateDemandUnits, extraDemand, zoningGrantUnits };',
   '  return { stock, clStock, shortage, rentGap, nhc, nhcStock, lvtUnits: lvtUnits * privScale, responseUnits: (responseUnits + privateDemandUnits) * privScale, extraDemand, zoningGrantUnits, privScale };'],
];
const E_SWAPS = [
  ["    const vatGross = nominalGdp * vatBase(p) * p.vatRate * vatCompliance * el('vat');",
   "    const vatGross = nominalGdp * (vatBase(p) + (globalThis.__RT_VATH ? globalThis.__RT_VATH(yr, nominalGdp, housing, p) : 0)) * p.vatRate * vatCompliance * el('vat');"],
];
const server = await createServer({
  root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'housing-ruled', transform(code, id) {
    const list = id.endsWith('/src/lib/housing.js') ? (globalThis.__RT_HOUSING_OFF ? [] : H_SWAPS) : id.endsWith('/src/lib/fiscal-engine.js') ? E_SWAPS : null;
    if (!list) return;
    for (const [a, b] of list) { if (!code.includes(a)) throw new Error(`anchor not found: ${a.slice(0, 70)}`); code = code.replace(a, b); }
    return code;
  } }],
});
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
globalThis.__RT_VATH = null;
const base = (extra = {}) => ({ ...F.BASE_PARAMS, constructionCostElasticity: 1 / 3, ...extra });
const clNomByCase = {};
const vatHomes = (key) => (yr, nom, h, p) => {
  if (!p.vatNewHomesOn) return 0;
  const cl = 1.63e6 * Math.pow(1.004, yr);
  return F.NEW_HOMES_GDP * 0.457 * (clNomByCase[key][yr] * (cl + h.lvtUnits + h.responseUnits) / cl - nom) / nom;
};
const run = (key, extra = {}, vat = true) => {
  globalThis.__RT_VATH = null;
  clNomByCase[key] = [0, ...F.runFiscalSimulation(base(extra), 35).rows.map((r) => r.clNominalGdp * 1e12)];
  globalThis.__RT_VATH = vat ? vatHomes(key) : null;
  const rows = F.runFiscalSimulation(base(extra), 35).rows;
  const at = (y) => rows[y - 1];
  return {
    debtY35: at(35).debtToGdp, peak: Math.max(...rows.map((r) => r.debtToGdp)), debtY25: at(25).debtToGdp, debtY30: at(30).debtToGdp,
    rentPct: Object.fromEntries([5, 10, 20, 35].map((y) => [`y${y}`, at(y).rentVsCurrentLawPct])),
    surplusM: Object.fromEntries([10, 20, 35].map((y) => [`y${y}`, +(-at(y).housingShortageM).toFixed(2)])),
    nhcStockY35M: at(35).nhcStockM,
  };
};
const out = {
  allFour: run('allFour'),
  allFourNoVat: run('noVat', {}, false),
  allFourNoCost: run('noCost', { constructionCostElasticity: 0 }),
  allFour_lowGrowth: run('low', { growthCase: 'low' }),
  allFour_recessionY5: run('rec', { recessionYear: 5 }),
};
await server.close();
writeFileSync('scripts/output/redteam-housing-ruled.json', JSON.stringify(out, null, 2));
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(20), JSON.stringify(v));
