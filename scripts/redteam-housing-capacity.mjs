// Red team, housing capacity (2026-11-30): can the homebuilding the engine assumes be built, and what
// does the engine leave out on construction labor, costs and NHC financing. Engine site defaults,
// normal growth (no recession), 35 years. Engine files are not edited: variants are in-memory vite
// transforms of src/lib/housing.js. Writes scripts/output/redteam-housing-capacity.json.
//
// Sourced inputs (citations in the FINDINGS draft):
//   Residential payroll employment, 2024 average: residential building (CES2023610001) 936.5K plus
//   residential specialty trade contractors (CES2023800101) 2,407.2K = 3,343.7K (BLS CES, API pull
//   2026-11-30). Payroll only; the self-employed are excluded.
//   New-construction share of residential spending, 2024: new single-family $433.3B + new multifamily
//   $129.3B of $933.7B residential = 60.3% (Census C30, Annual Value of Private Construction Put in
//   Place 2022-2025). Value per 2024 completion: $562.6B / 1.63M = $345K.
//   US record residential payroll growth: 2,649.0K (Dec 2001) to 3,395.3K (Dec 2005), +28% in 4 years.
//   Added residents employed: 85.6% aged 16+ at arrival (engine LPR_AGES_FY2023) x 63.5% employment-
//   population ratio of the foreign-born 16+, 2025 (BLS forbrn Table 1). 9.1% of employed foreign-born
//   work in construction and extraction occupations, 2025 (BLS forbrn Table 4).
//   Cost response: Topel and Rosen (1988, JPE 96(4)): long-run supply elasticity of US housing
//   investment about 3.0 (short-run, quarterly, about 1.0), from rising marginal cost of building
//   faster. Inverse elasticity 1/3: marginal construction cost rises (Q/Q0)^(1/3). Estimated on
//   1963-83 swings much smaller than the engine's +140%, so this is an extrapolation.
//   NHC unit cost $260,000 and "2-3% positive carry on construction cost": Canonical 9.2 and 9.10.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const RES_PAYROLL_2024 = 3343.7e3;
const NEW_SHARE = 0.603;
const VALUE_PER_UNIT = 345e3;
const WORKERS_PER_UNIT = RES_PAYROLL_2024 * NEW_SHARE / 1.63e6;           // 1.24 at the average new unit
const WORKERS_PER_NHC_UNIT = WORKERS_PER_UNIT * 260e3 / VALUE_PER_UNIT;     // 0.93 at the NHC's unit cost
const ADDED_EMPLOYED_SHARE = 0.856 * 0.635;
const NHC_COST = 260e3, NHC_RENTAL_SHARE = 0.5, CARRY_CLAIM = 0.025;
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

const server = await createServer({
  root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'housing-capacity', transform(code, id) {
    if (!id.endsWith('/src/lib/housing.js')) return;
    for (const [a, b] of swaps) { if (!code.includes(a)) throw new Error(`anchor not found: ${a.slice(0, 70)}`); code = code.replace(a, b); }
    return code;
  } }],
});
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const H = await server.ssrLoadModule('/src/lib/housing.js');

const run = (flags = {}) => {
  Object.assign(globalThis, { __RT_SYM: false, __RT_SPEC: false, __RT_COST: 0 }, flags);
  return F.runFiscalSimulation({ ...F.BASE_PARAMS, recessionYear: 0 }, 35).rows;
};

// NHC financed on the federal books: ownership-track units sold at cost in the year built; rental
// units debt-financed at the engine's effective rate, net operating income = (rate + carry) x cost.
function nhcDebt(rows, carry, costGapOn) {
  let D = 0, K = 0; const out = [];
  for (const r of rows) {
    const rate = r.effectiveRate / 100;
    const total = H.CL_COMPLETIONS_0 * Math.pow(1.004, r.year) + (r.nhcUnitsK + r.privateExtraUnitsK) * 1e3;
    const costGap = costGapOn ? Math.pow(total / (H.CL_COMPLETIONS_0 * Math.pow(1.004, r.year)), COST_INV_ELASTICITY) - 1 : 0;
    const rentalCost = r.nhcUnitsK * 1e3 * NHC_RENTAL_SHARE * NHC_COST * r.priceLevel * (1 + costGap);
    const noi = (rate + carry) * K;
    D = D * (1 + rate) + rentalCost - noi; K += rentalCost;
    out.push({ year: r.year, debtT: +(D / 1e12).toFixed(2), pctGdp: +(D / (r.nominalGdp * 1e12) * 100).toFixed(1), capitalBn: Math.round(rentalCost / NHC_RENTAL_SHARE / 1e9) });
  }
  return out;
}

const summarize = (rows, label) => rows.map((r) => {
  const cl = H.CL_COMPLETIONS_0 * Math.pow(1.004, r.year);
  const extra = (r.nhcUnitsK + r.privateExtraUnitsK) * 1e3;
  const total = cl + extra;
  const workersAvg = extra * WORKERS_PER_UNIT, workersNhc = extra * WORKERS_PER_NHC_UNIT;
  const addedEmployed = r.extraImmigrantsM * 1e6 * ADDED_EMPLOYED_SHARE;
  return {
    variant: label, year: r.year, nhcK: r.nhcUnitsK, privExtraK: r.privateExtraUnitsK, totalK: Math.round(total / 1e3),
    per1000: +(total / r.population * 1e3).toFixed(1),
    costGapPct: +((Math.pow(total / cl, COST_INV_ELASTICITY) - 1) * 100).toFixed(1),
    extraWorkersM: [+(workersNhc / 1e6).toFixed(2), +(workersAvg / 1e6).toFixed(2)],
    extraWorkersPctOfResPayroll: [Math.round(workersNhc / RES_PAYROLL_2024 * 100), Math.round(workersAvg / RES_PAYROLL_2024 * 100)],
    shareOfAddedEmployedPct: addedEmployed > 0 ? [Math.round(workersNhc / addedEmployed * 100), Math.round(workersAvg / addedEmployed * 100)] : null,
    shortageM: r.housingShortageM, rentPct: r.rentVsCurrentLawPct, nhcStockM: r.nhcStockM, debtToGdp: r.debtToGdp,
    zoningSpendT: r.zoningSpend,
  };
});

const V = {
  engine: run(),
  symmetricRent: run({ __RT_SYM: true }),
  specTarget: run({ __RT_SPEC: true }),
  specAndSymmetric: run({ __RT_SPEC: true, __RT_SYM: true }),
  costResponse: run({ __RT_COST: COST_INV_ELASTICITY }),
  costResponseSpec: run({ __RT_COST: COST_INV_ELASTICITY, __RT_SPEC: true, __RT_SYM: true }),
};
await server.close();

const YEARS = [1, 3, 5, 8, 10, 15, 20, 25, 30, 35];
const variants = Object.fromEntries(Object.entries(V).map(([k, rows]) => {
  const s = summarize(rows, k);
  const peakRent = s.reduce((m, x) => (x.rentPct > m.rentPct ? x : m), s[0]);
  return [k, {
    y35Debt: rows[34].debtToGdp, peakRentPct: peakRent.rentPct, peakRentYear: peakRent.year,
    rentY10: s[9].rentPct, rentY30: s[29].rentPct, rentY35: s[34].rentPct,
    shortageY35M: s[34].shortageM, nhcStockY30M: s[29].nhcStockM, peakPer1000: Math.max(...s.map((x) => x.per1000)),
    rows: YEARS.map((y) => s[y - 1]),
  }];
}));

// NHC on the federal books, engine default path and with the cost response.
const onBudget = {
  carryClaim: nhcDebt(V.engine, CARRY_CLAIM, false),
  zeroCarry: nhcDebt(V.engine, 0, false),
  carryClaimCostResponse: nhcDebt(V.costResponse, CARRY_CLAIM, true),
  zeroCarryCostResponse: nhcDebt(V.costResponse, 0, true),
};
const pickYears = (a) => a.filter((x) => [1, 5, 10, 20, 30, 35].includes(x.year));

// VAT on new homes is a fixed 3.9% of GDP (fiscal-engine.js NEW_HOMES_GDP, private residential fixed
// investment). New construction is 45.7% of it (Census C30 2025: new single-family $423.4B + new
// multifamily $116.2B of BEA's $1.18T). That part should scale with private completions at the
// current-law value per unit; the engine scales it with GDP only. Approximate debt effect, no rate feedback.
function vatNewHomesGap(rows, withNhc) {
  let D = 0; const out = [];
  for (const r of rows) {
    const cl = H.CL_COMPLETIONS_0 * Math.pow(1.004, r.year);
    const units = r.privateExtraUnitsK * 1e3 + (withNhc ? r.nhcUnitsK * 1e3 * 260 / 345 : 0);
    const shouldBe = F.NEW_HOMES_GDP * 0.457 * r.clNominalGdp * (cl + units) / cl;
    const has = F.NEW_HOMES_GDP * 0.457 * r.nominalGdp;
    const rev = (shouldBe - has) * 1e12 * F.BASE_PARAMS.vatRate * Math.min(0.75 + 0.025 * (r.year - 1), 0.9);
    D = D * (1 + r.effectiveRate / 100) - rev;
    out.push({ year: r.year, revBn: Math.round(rev / 1e9), revPctGdp: +(rev / (r.nominalGdp * 1e12) * 100).toFixed(2), debtPctGdp: +(D / (r.nominalGdp * 1e12) * 100).toFixed(1) });
  }
  return out;
}

const out = {
  generated: '2026-11-30', params: 'BASE_PARAMS, recessionYear 0, 35 years',
  inputs: { RES_PAYROLL_2024, NEW_SHARE, VALUE_PER_UNIT, WORKERS_PER_UNIT: +WORKERS_PER_UNIT.toFixed(2), WORKERS_PER_NHC_UNIT: +WORKERS_PER_NHC_UNIT.toFixed(2),
    ADDED_EMPLOYED_SHARE: +ADDED_EMPLOYED_SHARE.toFixed(3), COST_INV_ELASTICITY, NHC_COST, NHC_RENTAL_SHARE, CARRY_CLAIM,
    usRecordResPayrollGrowth: '2,649.0K Dec 2001 to 3,395.3K Dec 2005, +28% in 4 years (BLS CES)' },
  variants,
  nhcOnBudget: Object.fromEntries(Object.entries(onBudget).map(([k, a]) => [k, pickYears(a)])),
  vatNewHomesGap: { privateOnly: pickYears(vatNewHomesGap(V.engine, false)), withNhc: pickYears(vatNewHomesGap(V.engine, true)) },
};
console.log('VAT gap', JSON.stringify(out.vatNewHomesGap));
writeFileSync('scripts/output/redteam-housing-capacity.json', JSON.stringify(out, null, 2));
for (const [k, v] of Object.entries(variants)) {
  console.log(`\n${k}: Y35 debt ${v.y35Debt}, peak rent ${v.peakRentPct}% (Y${v.peakRentYear}), rent Y10 ${v.rentY10} Y30 ${v.rentY30} Y35 ${v.rentY35}, shortage Y35 ${v.shortageY35M}M, NHC stock Y30 ${v.nhcStockY30M}M, peak per 1000 ${v.peakPer1000}`);
  console.table(v.rows.map(({ variant, ...r }) => ({ ...r, extraWorkersM: r.extraWorkersM.join('-'), extraWorkersPctOfResPayroll: r.extraWorkersPctOfResPayroll.join('-'), shareOfAddedEmployedPct: r.shareOfAddedEmployedPct?.join('-') })));
}
for (const [k, a] of Object.entries(out.nhcOnBudget)) console.log(k, JSON.stringify(a));
