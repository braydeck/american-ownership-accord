// Red team, FINDINGS 3.11 (2026-11-30): what happens if the NHC builds to a national-program target,
// total completions per 1,000 residents, instead of only sizing to admissions. Benchmarks
// (scripts/output/redteam-housing-capacity.json): sustained 12.6-18.4 per 1,000 (Korea 1988-91 12.6,
// Spain 2001-08 13.3, Japan 1968-77 13.9, Ireland 2002-07 18.4). The target ramps in over 5 years
// from current-law completions (Korea went from about 220K to 750K a year in 3 years).
// Front-loaded cases build to the target only while a shortage remains, then size to admissions.
// All cases include the housing fixes in scripts/redteam-housing-combined.mjs: NHC netting per
// Canonical 9.2 against private units actually built, builders responding to rents both ways, and
// the VAT on new homes scaling with private completions. Cost response (Topel-Rosen, cost +1% per 3%
// volume) on and off. NHC debt reported off the books (engine) and on the books at the Canonical's
// 2.5% carry. Engine files are not edited. Writes scripts/output/redteam-housing-target.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const COST_INV = 1 / 3, TARGET_RAMP = 5, WORKERS_PER_UNIT = 3343.7e3 * 0.603 / 1.63e6, RES_PAYROLL = 3343.7e3;
const H_SWAPS = [
  ['  const responseUnits = clCompletions * (hp.privateSupplyElasticity + hp.zoningElasticityGain * zoningRamp) * Math.max(0, state.rentGap);',
   '  const eTot = hp.privateSupplyElasticity + hp.zoningElasticityGain * zoningRamp;\n  const responseUnits = clCompletions * eTot * Math.max(-1, state.rentGap);'],
  ['  const nhc = Math.max(sized, targetCompletions - clCompletions - (lvtUnits + responseUnits + privateDemandUnits));\n  const extraSupply = nhc + lvtUnits + responseUnits + privateDemandUnits;',
   '  const pe = lvtUnits + responseUnits + privateDemandUnits, ramp = Math.min(1, yr / NHC_RAMP_YEARS);\n'
   + '  const sizedNew = (ps) => Math.max(0, (extraDemand - privateDemandUnits * ps - (lvtUnits + Math.max(0, responseUnits)) * ps) * ramp);\n'
   + '  const sizedShort = Math.max(0, state.shortage / hp.nhcShortageYears * ramp);\n'
   + '  const need = globalThis.__RT_TARGET && hp.__pop && (!globalThis.__RT_FRONT || state.shortage > -(globalThis.__RT_STOPAT ?? 0)) ? clCompletions + (globalThis.__RT_TARGET / 1000 * hp.__pop - clCompletions) * Math.min(1, yr / ' + TARGET_RAMP + ') : 0;\n'
   + '  const nhcAt = (ps) => Math.max(sizedNew(ps) + sizedShort, need - clCompletions - pe * ps);\n'
   + '  let privScale = 1, nhc = nhcAt(1);\n'
   + '  if (globalThis.__RT_COST) for (let it = 0; it < 60; it++) { const q = (clCompletions + nhc + pe * privScale) / clCompletions;\n'
   + '    privScale = Math.pow(Math.pow(q, globalThis.__RT_COST), -eTot); nhc = nhcAt(privScale); }\n'
   + '  const split = { newHouseholds: sizedNew(privScale), shortage: sizedShort, target: Math.max(0, nhc - sizedNew(privScale) - sizedShort) };\n'
   + '  const extraSupply = nhc + pe * privScale;'],
  ['  return { stock, shortage, rentGap, nhc, nhcStock, lvtUnits, responseUnits: responseUnits + privateDemandUnits, extraDemand, zoningGrantUnits };',
   '  return { stock, shortage, rentGap, nhc, nhcStock, split, lvtUnits: lvtUnits * privScale, responseUnits: (responseUnits + privateDemandUnits) * privScale, extraDemand, zoningGrantUnits: zoningGrantUnits * privScale };'],
];
const E_SWAPS = [
  ['    const resLvtPerUnit = lvtRev * (1 - NONRES_LAND_SHARE) / housing.stock;',
   '    if (globalThis.__RT_LVTLEV) lvtRev *= 1 + (1 - NONRES_LAND_SHARE) * Math.max(-0.9, globalThis.__RT_LVTLEV * housing.rentGap);\n    const resLvtPerUnit = lvtRev * (1 - NONRES_LAND_SHARE) / housing.stock;'],
  ['    const lvtRev = lvtRevForFiscal({', '    let lvtRev = lvtRevForFiscal({'],
  ['housing = stepHousing(housing, yr, admitted, p, prevPop);', 'housing = stepHousing(housing, yr, admitted, { ...p, __pop: prevPop }, prevPop); (globalThis.__RT_SPLIT ??= {})[yr] = housing.split;'],
  ["    const vatGross = nominalGdp * vatBase(p) * p.vatRate * vatCompliance * el('vat');",
   "    const vatGross = nominalGdp * (vatBase(p) + globalThis.__RT_VATH(yr, nominalGdp, housing, p)) * p.vatRate * vatCompliance * el('vat');"],
  ['    let deficit = totalOutlays - totalRev - healthDiscretionary',
   '    let rtNhc = 0;\n'
   + '    { const g = globalThis.__RT_NHCS; if (yr === 1) g.K = 0;\n'
   + '      const cl = 1.63e6 * Math.pow(1.004, yr), total = cl + housing.nhc + housing.lvtUnits + housing.responseUnits;\n'
   + '      const cg = globalThis.__RT_COST ? Math.pow(total / cl, globalThis.__RT_COST) - 1 : 0;\n'
   + '      const rentalCost = housing.nhc * 0.5 * 260e3 * priceLevel * (1 + cg);\n'
   + '      const net = rentalCost - (effectiveRate + 0.025) * g.K; g.K += rentalCost;\n'
   + '      if (globalThis.__RT_ONBOOKS) rtNhc = net; }\n'
   + '    let deficit = rtNhc + totalOutlays - totalRev - healthDiscretionary'],
];
const server = await createServer({
  root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'housing-target', transform(code, id) {
    const list = id.endsWith('/src/lib/housing.js') ? H_SWAPS : id.endsWith('/src/lib/fiscal-engine.js') ? E_SWAPS : null;
    if (!list) return;
    for (const [a, b] of list) { if (!code.includes(a)) throw new Error(`anchor not found: ${a.slice(0, 70)}`); code = code.replace(a, b); }
    return code;
  } }],
});
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
// The engine's own NHC target (nhcCompletionTarget, ruled 2026-11-30) is switched off here; this script
// applies its own version so the cost response and the netting fixes can interact with it.
const P = { ...F.BASE_PARAMS, recessionYear: 0, nhcCompletionTarget: 0 };
globalThis.__RT_VATH = () => 0; globalThis.__RT_NHCS = { K: 0 };
const clNom = [0, ...F.runFiscalSimulation(P, 35).rows.map((r) => r.clNominalGdp * 1e12)];
globalThis.__RT_VATH = (yr, nom, h, p) => {
  if (!p.vatNewHomesOn) return 0;
  const cl = 1.63e6 * Math.pow(1.004, yr);
  return F.NEW_HOMES_GDP * 0.457 * (clNom[yr] * (cl + h.lvtUnits + h.responseUnits) / cl - nom) / nom;
};
const run = (target, cost, front = false, extra = {}) => {
  const res = {};
  for (const onBooks of [false, true]) {
    Object.assign(globalThis, { __RT_TARGET: target, __RT_FRONT: front, __RT_COST: cost ? COST_INV : 0, __RT_ONBOOKS: onBooks, __RT_NHCS: { K: 0 }, __RT_SPLIT: {}, __RT_STOPAT: 0, __RT_LVTLEV: 0 }, extra);
    const rows = F.runFiscalSimulation(P, 35).rows;
    if (onBooks) { res.debtY35NhcOnBooks = rows[34].debtToGdp; res.peakNhcOnBooks = Math.max(...rows.map((r) => r.debtToGdp)); continue; }
    const sp = globalThis.__RT_SPLIT;
    const sum = (k, a, b) => { let t = 0; for (let y = a; y <= b; y++) t += sp[y][k]; return t; };
    const nhcTot = (a, b) => sum('newHouseholds', a, b) + sum('shortage', a, b) + sum('target', a, b);
    const closeYear = rows.findIndex((r) => r.housingShortageM <= 0) + 1;
    const per1000 = rows.map((r) => (1.63e6 * Math.pow(1.004, r.year) + (r.nhcUnitsK + r.privateExtraUnitsK) * 1e3) / r.population * 1e3);
    const extraWorkers = (y) => (rows[y - 1].nhcUnitsK + rows[y - 1].privateExtraUnitsK) * 1e3 * WORKERS_PER_UNIT;
    Object.assign(res, {
      shortageClosedYear: closeYear || null, debtY35: rows[34].debtToGdp, peak: Math.max(...rows.map((r) => r.debtToGdp)),
      rentPct: { y5: rows[4].rentVsCurrentLawPct, y10: rows[9].rentVsCurrentLawPct, y20: rows[19].rentVsCurrentLawPct, y35: rows[34].rentVsCurrentLawPct },
      shortageM: { y5: rows[4].housingShortageM, y10: rows[9].housingShortageM, y35: rows[34].housingShortageM },
      per1000: { y5: +per1000[4].toFixed(1), y10: +per1000[9].toFixed(1), y20: +per1000[19].toFixed(1), max: +Math.max(...per1000).toFixed(1) },
      nhcStockY30M: rows[29].nhcStockM,
      nhcShareYears1to35Pct: { newHouseholds: Math.round(sum('newHouseholds', 1, 35) / nhcTot(1, 35) * 100), shortage: Math.round(sum('shortage', 1, 35) / nhcTot(1, 35) * 100), target: Math.round(sum('target', 1, 35) / nhcTot(1, 35) * 100) },
      extraConstructionWorkersM: { y5: +(extraWorkers(5) / 1e6).toFixed(2), y10: +(extraWorkers(10) / 1e6).toFixed(2), pctOfResPayrollY10: Math.round(extraWorkers(10) / RES_PAYROLL * 100) },
    });
  }
  return res;
};
const out = {};
for (const cost of [false, true]) for (const target of [0, 12.6, 14, 16]) out[`${cost ? 'cost' : 'noCost'}_${target || 'sized'}`] = run(target, cost);
// Front-loaded: build to the target only while a shortage remains, then back to sizing by admissions.
for (const cost of [false, true]) for (const target of [12.6, 14, 16]) out[`front_${cost ? 'cost' : 'noCost'}_${target}`] = run(target, cost, true);
// Building past the shortage: stop the target once the surplus reaches 2M or 4M homes.
for (const k of [2e6, 4e6]) out[`front_cost_14_surplus${k / 1e6}M`] = run(14, true, true, { __RT_STOPAT: k });
// Ruled case (2M surplus) with the LVT following rents, with and without the cost response.
for (const cost of [false, true]) for (const lev of [0, 1 / 0.409]) out[`ruled_${cost ? 'cost' : 'noCost'}_lvtRent${lev.toFixed(1)}`] = run(14, cost, true, { __RT_STOPAT: 2e6, __RT_LVTLEV: lev });
// Residential LVT base follows the engine's rent path. Land value = home value - structure cost, so a
// rent change moves land value by rent change / land share of home value. Land share 0.409: aggregate
// US single-family land share of house value, 2019 (38.2% in 2012), Davis, Larson, Oliner and Shui,
// FHFA Working Paper 19-01, p. 25 (JME 118, 2021) [S]. 1.0 = no leverage, as a bound.
for (const lev of [1, 1 / 0.409]) {
  out[`sized_cost_lvtRent${lev.toFixed(1)}`] = run(0, true, false, { __RT_LVTLEV: lev });
  out[`front_cost_14_lvtRent${lev.toFixed(1)}`] = run(14, true, true, { __RT_LVTLEV: lev });
}
await server.close();
writeFileSync('scripts/output/redteam-housing-target.json', JSON.stringify(out, null, 2));
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(14), JSON.stringify(v));
