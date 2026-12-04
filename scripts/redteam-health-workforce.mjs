// Red team (2026-11-30): the health-workforce wage channel. Points Reform weights nursing, home health
// and primary care equally with STEM degrees (Canonical 8.2), and the Abundance Floor admits 1.2% of the
// population a year. The engine gives arrivals no occupations and health.js has no wage channel, so
// health prices are unaffected by who arrives. This script builds the chain in memory:
//   arrivals -> health workers added (net of crowd-out and of the arrivals' own demand for care)
//   -> health wage against current law (inverse elasticity of wages to supply)
//   -> health price (compensation share of national health spending) -> federal health outlays -> debt.
// Evidence and sources: scripts/output/redteam-health-workforce.md. Engine files are not edited: vite
// transforms apply a price multiplier (1 - dp) inside healthFiscalYear (health.js) and on added residents'
// Medicare cost (fiscal-engine.js), the same in-memory pattern as scripts/redteam-housing-ruled.mjs.
// Writes scripts/output/redteam-health-workforce.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

// ─── Inputs ──────────────────────────────────────────────────────────────────
// [S] BLS Employment Projections 2025-35, Table 1.2: 2025 employment (thousands) and 2025 median wage.
const OCC = {
  rn:    { label: 'Registered nurses (29-1141)', emp: 3465.4e3, wage: 97550 },
  lpn:   { label: 'LPNs and LVNs (29-2061)', emp: 666.9e3, wage: 64400 },
  na:    { label: 'Nursing assistants (31-1131)', emp: 1505.9e3, wage: 42260 },
  hhpca: { label: 'Home health and personal care aides (31-1120)', emp: 4677.1e3, wage: 35800 },
};
const TOTAL_EMP_2025 = 170280.8e3;   // [S] BLS EP Table 1.2, total all occupations, 2025
// [S] FY2026 IPPS final rule, 2023-based market basket (90 FR 36862, Table IV-01/IV-02): wages and
// salaries 40.6%, employee benefits 10.5%, compensation 51.1% of hospital costs. Benefit load on wages:
const BENEFIT_LOAD = 1 + 10.5 / 40.6;
// [S] CMS NHE 2024 $5,278.6B; [S] CMS projects 5.4%/yr for 2025-34 (NHE fact sheet). 2025 = 2024 x 1.054 [D].
const NHE_2025 = 5278.6e9 * 1.054;
// [D] Compensation of each occupation as a share of national health spending (median wages; the price
// weight of a 1% wage change in that occupation). Held constant over time [U]: hospital wages have grown
// close to all wages (ECI Q4 2005-Q4 2025: hospitals 177.1, all civilian 173.7; FRED CIU1026220000000I,
// CIU1020000000000I).
const COMP_SHARE = Object.fromEntries(Object.entries(OCC).map(([k, o]) => [k, o.emp * o.wage * BENEFIT_LOAD / NHE_2025]));
// [D] Arrivals' health use relative to the average resident, by age: CMS PHC per person 2020: 0-18 $4,217,
// 19-44 $6,669, 45-64 $12,577 (engine's CMS_UNDER65_2020), 65+ $22,356, all ages $10,191 (CMS NHE fact sheet).
const PC_BY_AGE = a => a <= 18 ? 4217 : a <= 44 ? 6669 : a <= 64 ? 12577 : 22356;
const PC_ALL = 10191;
// Employed share of added residents: the engine credits each added resident average output, so the
// consistent employment rate is the national employed-per-resident ratio [D].
const POP_2025 = 341e6;   // engine FY2025 population (Canonical Phase timeline)
const EMP_RATE = TOTAL_EMP_2025 / POP_2025;
// Tax lost on lower health wages (income tax, payroll, health contribution), share of compensation [U].
const TAX_ON_WAGES = 0.25;
const PASS_THROUGH_LAG = 1;   // Medicare market basket uses the hospital ECI with about a year's lag [D]

// ─── Cases ───────────────────────────────────────────────────────────────────
// h: share of employed arrivals working in the four occupations. Today 6.1% of US employment is in them
//    (10.3M / 170.3M), so h = 6.1% only covers the arrivals' own demand at average use.
// lic: share of health-selected arrivals who practice (half licensed or job offer before arrival = 1.0;
//    half selected abroad = 0.69/0.87, Canada foreign- vs Canadian-educated nurses working in health care).
// mix: occupation split of health arrivals. crowd: natives who leave per arrival worker.
// inv: inverse elasticity, % wage change per 1% net supply increase in the occupation.
const CASES = [
  { key: 'zero', label: 'Zero: direct health-sector wage evidence (no wage response to immigrant inflows)',
    h: 0.15, lic: 0.9, mix: { rn: 0.60, lpn: 0.05, na: 0.085, hhpca: 0.265 }, crowd: { rn: 0.5, lpn: 0.5, na: 0, hhpca: 0 }, inv: 0 },
  { key: 'low', label: 'Low: nurse-heavy selection, full RN crowd-out (Cortes-Pan), inverse elasticity 0.1',
    h: 0.10, lic: 0.8, mix: { rn: 0.75, lpn: 0.05, na: 0.05, hhpca: 0.15 }, crowd: { rn: 1.0, lpn: 1.0, na: 0, hhpca: 0 }, inv: 0.1 },
  { key: 'central', label: 'Central: 15% health share, half RN crowd-out, no aide crowd-out, inverse elasticity 0.2',
    h: 0.15, lic: 0.9, mix: { rn: 0.60, lpn: 0.05, na: 0.085, hhpca: 0.265 }, crowd: { rn: 0.5, lpn: 0.5, na: 0, hhpca: 0 }, inv: 0.2 },
  { key: 'centralNoCrowdOut', label: 'Sensitivity: central with no RN crowd-out (Chung and Arends-Kuenning 2020)',
    h: 0.15, lic: 0.9, mix: { rn: 0.60, lpn: 0.05, na: 0.085, hhpca: 0.265 }, crowd: { rn: 0, lpn: 0, na: 0, hhpca: 0 }, inv: 0.2 },
  { key: 'centralBorjas', label: 'Sensitivity: central with inverse elasticity 0.35 (Borjas 2003 midpoint)',
    h: 0.15, lic: 0.9, mix: { rn: 0.60, lpn: 0.05, na: 0.085, hhpca: 0.265 }, crowd: { rn: 0.5, lpn: 0.5, na: 0, hhpca: 0 }, inv: 0.35 },
  { key: 'high', label: 'High: 25% health share (half of trades-and-health abroad), no crowd-out, inverse elasticity 0.4 (Borjas upper)',
    h: 0.25, lic: 0.9, mix: { rn: 0.45, lpn: 0.05, na: 0.12, hhpca: 0.38 }, crowd: { rn: 0, lpn: 0, na: 0, hhpca: 0 }, inv: 0.4 },
];

// ─── Engine with in-memory hooks ─────────────────────────────────────────────
const HEALTH_SWAPS = [
  ['  const cl = clHealthIndex(yr) * trendNomGdp;   // current-law health dollars per 2024 GDP share',
   '  const cl = clHealthIndex(yr) * trendNomGdp;   // current-law health dollars per 2024 GDP share\n  const rtW = globalThis.__RT_HW ? globalThis.__RT_HW(yr) : 0;'],
  ['  const fundSpend = fundBase * cl * capped;', '  const fundSpend = fundBase * cl * capped * (1 - rtW);'],
  ['  const perEnrollee = (fundBase - g.medicaid * H.medicaidLtcShare) * cl * capped / H.under65Pop;',
   '  const perEnrollee = (fundBase - g.medicaid * H.medicaidLtcShare) * cl * capped * (1 - rtW) / H.under65Pop;'],
  ['  const medicareSavings = p.healthCapMedicareOn ? medicareGdp(fy) * trendNomGdp * p.healthCapScope * (1 - cap) : 0;',
   '  const medicareSavings = (p.healthCapMedicareOn ? medicareGdp(fy) * trendNomGdp * p.healthCapScope * (1 - cap) : 0) * (1 - rtW);\n'
   + '  const rtMedicare = medicareGdp(fy) * trendNomGdp * (p.healthCapMedicareOn ? capped : 1) * rtW;'],
  ['  const nheCapped = g.nhe * cl * capped;', '  const nheCapped = g.nhe * cl * capped * (1 - rtW);'],
  ['  const clawback = g.medicaidState * cl * capped * clawbackShare;',
   '  const clawback = g.medicaidState * cl * capped * (1 - rtW) * clawbackShare;\n'
   + '  const rtNhe = g.nhe * cl * capped * (1 - (paymentLevelCut(p) + (ADMIN_SAVING[p.healthAdminSaving] ?? 0)) * ramp(yr, 2, 6));\n'
   + '  const rtTax = (globalThis.__RT_TAX ?? 0) * rtNhe * rtW;\n'
   + '  if (globalThis.__RT_LOG) globalThis.__RT_LOG[yr] = { rtW, rtMedicare, rtTax, rtNhe, fundSpend, immigrantSpend };'],
  ['    netOutlays: fundSpend - existingFederal + immigrantSpend - medicareSavings - paymentSavings - adminSavings,',
   '    netOutlays: fundSpend - existingFederal + immigrantSpend - medicareSavings - paymentSavings - adminSavings - rtMedicare + rtTax,'],
];
const ENGINE_SWAPS = [
  ['IMMIGRANT_COSTS.health * healthEligible + IMMIGRANT_COSTS.medicare * medicareWeighted',
   'IMMIGRANT_COSTS.health * healthEligible + IMMIGRANT_COSTS.medicare * medicareWeighted * (1 - (globalThis.__RT_HW ? globalThis.__RT_HW(yr) : 0))'],
];
const swap = (code, swaps) => {
  for (const [a, b] of swaps) { if (!code.includes(a)) throw new Error(`anchor not found: ${a.slice(0, 80)}`); code = code.replace(a, b); }
  return code;
};
const server = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'health-workforce', transform(code, id) {
    if (id.endsWith('/src/lib/health.js')) return swap(code, HEALTH_SWAPS);
    if (id.endsWith('/src/lib/fiscal-engine.js')) return swap(code, ENGINE_SWAPS) + '\nexport const __RT_LPR_AGES = LPR_AGES_FY2023;\n';
  } }],
});
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const HL = await server.ssrLoadModule('/src/lib/health.js');
// Health employment per resident grows with health spending relative to GDP on the current-law path
// (clHealthIndex, CMS then CBO excess cost growth) at constant relative productivity [U].
const healthGrowth = yr => HL.clHealthIndex(yr) / HL.clHealthIndex(0);
const P = { ...F.BASE_PARAMS, recessionYear: 0 };
const run = (hw = null) => {
  globalThis.__RT_HW = hw; globalThis.__RT_TAX = TAX_ON_WAGES; globalThis.__RT_LOG = [];
  const rows = F.runFiscalSimulation(P, 35).rows;
  const log = globalThis.__RT_LOG; globalThis.__RT_HW = null; globalThis.__RT_LOG = null;
  return { rows, log };
};

// ─── Baseline: arrivals and their age path ───────────────────────────────────
const base = run();
const A = [0, ...base.rows.map(r => r.extraImmigrantsM * 1e6)];              // cumulative added residents
const POP = [POP_2025, ...base.rows.map(r => r.population)];
const arrivals = A.map((a, t) => t ? a - A[t - 1] : 0);
const ages = new Array(100).fill(0);
for (const [a, b, n] of F.__RT_LPR_AGES) for (let x = a; x <= b; x++) ages[x] += n / (b - a + 1);
const ageTotal = ages.reduce((s, v) => s + v, 0);
// Relative use of an arrival cohort t years after arrival (no deaths or departures, as in the engine).
const useAt = t => ages.reduce((s, n, a) => s + n * PC_BY_AGE(Math.min(99, a + t)), 0) / ageTotal / PC_ALL;
const relUse = A.map((a, yr) => a > 0 ? arrivals.reduce((s, x, k) => s + (k && k <= yr ? x * useAt(yr - k) : 0), 0) / a : 0);

function chain(c) {
  const out = [];
  for (let yr = 0; yr <= 35; yr++) {
    const clPop = POP[yr] - A[yr];
    const occ = {};
    let dp = 0;
    for (const [k, o] of Object.entries(OCC)) {
      const clWorkers = o.emp * clPop / POP_2025 * healthGrowth(yr);  // current-law workforce: population x health share
      const gross = A[yr] * EMP_RATE * c.h * c.lic * c.mix[k];       // arrivals working in the occupation
      const demand = A[yr] * relUse[yr] * o.emp / POP_2025 * healthGrowth(yr); // workers the arrivals' own care needs
      const net = gross * (1 - c.crowd[k]) - demand;
      const dw = -c.inv * Math.log(Math.max(0.05, 1 + net / clWorkers)); // log wage change against current law
      dp += COMP_SHARE[k] * dw;
      occ[k] = { grossK: Math.round(gross / 1e3), demandK: Math.round(demand / 1e3), netK: Math.round(net / 1e3),
        netPct: +(net / clWorkers * 100).toFixed(1), wagePct: +(dw * 100).toFixed(2) };
    }
    out.push({ yr, occ, pricePct: +(dp * 100).toFixed(3), dp });
  }
  return out;
}

const results = [];
const b = base.rows;
for (const c of CASES) {
  const path = chain(c);
  // A wage change lowers prices with a lag; dp < 0 means lower prices, so the multiplier is (1 - (-dp)).
  const hw = yr => { const y = yr - PASS_THROUGH_LAG; return y >= 0 && y <= 35 ? -path[y].dp : 0; };
  const v = c.inv === 0 ? base : run(hw);
  const at = (rows, y) => rows[y - 1];
  const fedSave = y => {
    const L = v.log[y]; if (!L) return null;
    return { grossSavingB: +((L.rtW * (L.fundSpend / (1 - L.rtW) + L.immigrantSpend / (1 - L.rtW)) + L.rtMedicare) / 1e9).toFixed(1),
      taxOffsetB: +(L.rtTax / 1e9).toFixed(1), pctNhe: +(L.rtW * 100).toFixed(2) };
  };
  results.push({
    key: c.key, label: c.label,
    healthWorkersAdded: Object.fromEntries([1, 10, 20, 35].map(y => [`y${y}`, path[y].occ])),
    healthPricePct: Object.fromEntries([5, 10, 20, 30, 35].map(y => [`y${y}`, path[y].pricePct])),
    federalEffect: Object.fromEntries([10, 20, 35].map(y => [`y${y}`, fedSave(y)])),
    debt: { y10: at(v.rows, 10).debtToGdp, y30: at(v.rows, 30).debtToGdp, y35: at(v.rows, 35).debtToGdp,
      y35Change: +(at(v.rows, 35).debtToGdp - at(b, 35).debtToGdp).toFixed(1) },
    healthNetOutlaysPctGdpY35: +(at(v.rows, 35).healthNetOutlays / at(v.rows, 35).nominalGdp * 100).toFixed(2),
  });
}
await server.close();

const summary = {
  generated: '2026-11-30',
  params: 'BASE_PARAMS (working tree), recessionYear 0, 35 years',
  baseline: { debtY10: b[9].debtToGdp, debtY30: b[29].debtToGdp, debtY35: b[34].debtToGdp,
    addedResidentsM: { y1: A[1] / 1e6, y10: +(A[10] / 1e6).toFixed(1), y35: +(A[35] / 1e6).toFixed(1) },
    // Health share of employed arrivals (with lic 0.9) at which the workers they bring equal their own demand.
    breakEvenHealthShare: Object.fromEntries([1, 10, 20, 35].map(y => [`y${y}`, +(relUse[y] * healthGrowth(y)
      * Object.values(OCC).reduce((s, o) => s + o.emp, 0) / POP_2025 / (EMP_RATE * 0.9)).toFixed(3)])),
    arrivalsRelativeHealthUse: { y1: +relUse[1].toFixed(3), y10: +relUse[10].toFixed(3), y20: +relUse[20].toFixed(3), y35: +relUse[35].toFixed(3) } },
  inputs: { compShareOfNhe: Object.fromEntries(Object.entries(COMP_SHARE).map(([k, v]) => [k, +v.toFixed(4)])),
    compShareTotal: +Object.values(COMP_SHARE).reduce((s, v) => s + v, 0).toFixed(4),
    usShareOfEmploymentInFour: +(Object.values(OCC).reduce((s, o) => s + o.emp, 0) / TOTAL_EMP_2025).toFixed(4),
    empRate: +EMP_RATE.toFixed(3), benefitLoad: +BENEFIT_LOAD.toFixed(3), taxOnWages: TAX_ON_WAGES, lagYears: PASS_THROUGH_LAG },
  cases: CASES, results,
};
writeFileSync('scripts/output/redteam-health-workforce.json', JSON.stringify(summary, null, 2));
console.log('baseline', JSON.stringify(summary.baseline));
console.log('inputs', JSON.stringify(summary.inputs));
for (const r of results) {
  console.log(`\n${r.key}: debt Y35 ${r.debt.y35} (${r.debt.y35Change >= 0 ? '+' : ''}${r.debt.y35Change}), price ${JSON.stringify(r.healthPricePct)}`);
  console.log('  fed', JSON.stringify(r.federalEffect));
  for (const y of ['y10', 'y35']) console.log(`  ${y}`, JSON.stringify(r.healthWorkersAdded[y]));
}
