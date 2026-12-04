// Red team (2026-12-02): benefits of added immigrant health workers beyond the wage channel.
// scripts/redteam-health-workforce.mjs sized the wage-to-price channel (about zero). This script sizes
// the other channels that map to engine quantities, each alone and then together:
//   1. shortage / vacancies: added workers fill vacancies, so they raise staffing rather than lower wages;
//      the staffing gain is capped at the RN vacancy rate (NSI 2026) in the central case.
//   2. contract labor premium: a health-price multiplier, only where payment rates follow provider costs.
//   3. staffing and outcomes: (a) fewer elderly deaths (Grabowski, Gruber and McGarry 2026, NBER w34791),
//      which adds Social Security benefit years, a cost; (b) fewer hospital readmissions, a saving.
//   4. family caregivers' labor supply: a GDP level effect.
//   5. Medicaid home care access: more home care hours, net of nursing home offsets, a cost.
// Evidence: scripts/output/redteam-health-benefits.md. Engine files are not edited: a vite transform adds
// three hooks in memory (health price multiplier as in redteam-health-workforce.mjs, an outlay term in
// totalSpend as a share of trend GDP, and a GDP level factor on growthLevel).
// Writes scripts/output/redteam-health-benefits.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

// ─── Supply inputs (reused from redteam-health-workforce.mjs) ────────────────
// [S] BLS Employment Projections 2025-35, Table 1.2: 2025 employment.
const OCC = { rn: 3465.4e3, lpn: 666.9e3, na: 1505.9e3, hhpca: 4677.1e3 };
const TOTAL_EMP_2025 = 170280.8e3;
const POP_2025 = 341e6;
const EMP_RATE = TOTAL_EMP_2025 / POP_2025;
const PC_BY_AGE = a => a <= 18 ? 4217 : a <= 44 ? 6669 : a <= 64 ? 12577 : 22356;   // [S] CMS PHC by age, 2020
const PC_ALL = 10191;
const SUPPLY = {
  low:     { h: 0.10, lic: 0.8, mix: { rn: 0.75, lpn: 0.05, na: 0.05, hhpca: 0.15 }, crowd: { rn: 1.0, lpn: 1.0, na: 0, hhpca: 0 } },
  central: { h: 0.15, lic: 0.9, mix: { rn: 0.60, lpn: 0.05, na: 0.085, hhpca: 0.265 }, crowd: { rn: 0.5, lpn: 0.5, na: 0, hhpca: 0 } },
  high:    { h: 0.25, lic: 0.9, mix: { rn: 0.45, lpn: 0.05, na: 0.12, hhpca: 0.38 }, crowd: { rn: 0, lpn: 0, na: 0, hhpca: 0 } },
};

// ─── Channel inputs ──────────────────────────────────────────────────────────
// 1. Staffing gains are capped at the vacancy rate: added workers fill budgeted positions, and beyond that
// the measured effects (all at margins of a few percent) are out of sample. [S] NSI 2026 Retention Report,
// p. 8: hospital RN vacancy 8.6% of budgeted FTEs (CY2025, central) and 17.0% in the 2022 report (peak, high).
const VACANCY = { low: 0.086, central: 0.086, high: 0.17 };

// 2. Contract labor premium as a share of national health spending.
// [S] MedPAC March 2026, Ch. 3, p. 76: hospital direct patient-care contract labor fell $8B (about 25%) in
//     2024, so about $24B in 2024 [D]. [S] Cleverley (2023, HCRIS S-3): 1.18% of hospital expenses in 2019.
// [S] CMS NHE 2024: hospital care $1,634.7B; nursing care facilities and CCRCs $219.9B; NHE $5.3T.
// [S] NSI 2026, Appendix: travel fee $91.23/h vs staff RN $59.46/h loaded, premium 35% of the bill [D].
const NHE_2024 = 5278.6e9, HOSP_2024 = 1634.7e9, NF_2024 = 219.9e9;
const HOSP_CONTRACT_2024 = 24e9, HOSP_CONTRACT_FLOOR = 0.0118 * HOSP_2024;     // [D]
const HOSP_PREMIUM_SHARE = 1 - 59.46 / 91.23;                                    // [D] 0.348
const hospExcessPremium = Math.max(0, HOSP_CONTRACT_2024 - HOSP_CONTRACT_FLOOR) * HOSP_PREMIUM_SHARE; // [D]
// [S] Bowblis et al. 2024 Health Affairs, Exhibits 2 and 4: nursing home agency share of nursing hours
//     3.2% (2018-19) and 11% (2022); premium 50-66% (RN, LPN, aide). Nursing staff cost share of facility
//     spending 0.5 [U]; 2022 share held for the latest year [U] (post-2022 shares not in the sources).
const NF_AGENCY_EXCESS_HOURS = 0.11 - 0.032, NF_PREMIUM = 0.58, NF_NURSING_COST_SHARE = 0.5;
const nfExcessPremium = NF_2024 * NF_NURSING_COST_SHARE * NF_AGENCY_EXCESS_HOURS * NF_PREMIUM / (1 + NF_AGENCY_EXCESS_HOURS * NF_PREMIUM); // [D]
const CONTRACT = {
  low: 0,
  // Medicare and the Health Fund pay prospective rates (IPPS market basket uses ECI, not contract prices),
  // so a fall in providers' contract spending raises margins and does not lower payments [D, 90 FR 36862].
  central: 0,
  // Bound: added supply removes the whole excess premium over 2019 levels in hospitals and nursing homes,
  // and rate setting passes all of it to payers.
  high: (hospExcessPremium + nfExcessPremium) / NHE_2024,
};

// 3a. Elderly mortality. [S] Grabowski, Gruber and McGarry 2026 (NBER w34791): 1,000 immigrants -> 142
//     foreign health workers (Table 2) and 9.821 fewer deaths among the 65+ a year (Table 4, col. 2);
//     national scaling 325,000 more immigrants -> about 5,000 fewer deaths (p. 20 and fn. 12).
//     No meaningful change in total Medicare spending (Table 7, p. 23-24 text), which the authors read as
//     lower nursing home spending offset by "the mechanical increase in spending that likely results from
//     reduced mortality".
const DEATHS_PER_WORKER = { low: 0, central: 9.821 / 142, high: 5000 / 325 / 142 };   // [D] 0.069 / 0.108
// Remaining life of an averted death, years. [S] Friedrich and Hackmann (NBER w23174, p. 31 and fn. 28)
// value an averted nursing home death as one year of life. High 3 years [U].
const EXTRA_YEARS = { low: 1, central: 1, high: 3 };
// [S, snippet] 2025 OASDI Trustees Report: about 68 million beneficiaries at end-2024. [S] CMS: Medicare
// 67.6 million beneficiaries in 2024. Per-beneficiary cost is the engine's own Year-1 cost divided by these.
const SS_BENEFICIARIES = 68e6, MEDICARE_BENEFICIARIES = 67.6e6;
// Medicare for survivors: central 0 (w34791 measured null on total Medicare spending); high adds the
// average beneficiary's cost [D].
const MEDICARE_ON_SURVIVORS = { low: 0, central: 0, high: 1 };

// 3b. Hospital readmissions. [S] HCUP SB #304: 3,850,413 30-day readmissions in 2020 (Table 3), average
//     cost $16,300 (Figure 2). [S] CMS NHE 2020 $4.1T [snippet-level; fact sheet history]. Under the Accord
//     the Health Fund and Medicare pay nearly all readmissions [D]. [S] McHugh et al. 2021 Lancet: 7-day
//     readmission OR 0.93 per one fewer patient per nurse, about 22% more staffing at 5.5 patients per
//     nurse, so about -0.33% per 1% RN staffing [D]. Low 0 (Cook et al. 2012, no measured safety effect
//     of California's ratio law); high -0.7% (Lasater et al. 2021 New York, OR 1.06-1.08 per patient at
//     6.3 patients per nurse, cross-sectional) [D].
const READMIT_SHARE_NHE = 3850413 * 16300 / 4.1e12;   // [D] 1.53%
const READMIT_PER_PCT = { low: 0, central: 0.0033, high: 0.007 };

// 4 and 5 share one mechanism: added home health and personal care aides (net of the arrivals' own care
// needs, capped at the vacancy rate) deliver more paid home care hours.
// [U] Client hours per aide job a week: central 30, high 35 (BLS counts jobs, not FTEs; travel and part-time).
const AIDE_HOURS = { low: 0, central: 30, high: 35 };
// 4. Family caregivers. [S] Shen (J. Public Econ. 2024; May 2021 draft, pp. 3, 21-22, 43, Table 6): Medicaid
//    personal care raised paid care 2.8 h/week per eligible senior, about 40 h/week per new recipient; one of
//    every 2.4-3 daughters of new recipients works full time as a result; 1.65 daughters per eligible senior;
//    $50,000 full-time earnings for comparable women. Full-time daughters per 40 paid hours a week [D]:
//    1.65 / 3 = 0.55 (central), 1.65 / 2.4 = 0.69 (high). Low 0.
const DAUGHTERS_PER_40H = { low: 0, central: 1.65 / 3, high: 1.65 / 2.4 };
// [S] BLS OEWS May 2024: mean annual wage, all occupations, $67,920 [snippet-level, see md]. Relative
// earnings of an added full-time daughter: 50,000 / 67,920 [D]. Output per unit of labor added follows the
// engine's labor-supply convention, LABOR_OUTPUT_SHARE 0.65 (fiscal-engine.js) [D].
const DAUGHTER_REL_WAGE = 50000 / 67920, LABOR_OUTPUT_SHARE = 0.65;
// 5. Medicaid home care spending on the added hours. [S] KFF "Payment Rates for Medicaid Home Care in 2026"
//    (Nov 20 2026): median personal care agency rate $27/h. [S] KFF "Medicaid Home Care (HCBS) in 2025":
//    Medicaid paid nearly two-thirds of US home care spending in 2023. [S] Guo, Konetzka and Manning 2015
//    (Health Econ 24 S1, abstract): $1,000 more Medicaid home care avoids $351 of nursing facility spending.
//    Under the Accord the Health Fund pays Medicaid, so the net cost is federal [D]. Expressed per 1% more
//    aides, as a share of national health spending in 2026 (NHE 2024 x 1.054^2, CMS projection) [D].
const NHE_2026 = NHE_2024 * 1.054 ** 2;
const HOMECARE_RATE = 27, MEDICAID_HOMECARE_SHARE = 2 / 3, NF_OFFSET = 0.351;
const homeCareCostSharePerUnit = h => OCC.hhpca * h * 52 * HOMECARE_RATE * MEDICAID_HOMECARE_SHARE * (1 - NF_OFFSET) / NHE_2026;
// Context only: [S] KFF (Oct 5 2026) 649,900 on HCBS waiting lists, 25% older adults and people with
// physical disabilities; [S] KFF (Aug 14 2023) $36,275 Medicaid spending per HCBS user (2020).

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
   '  const clawback = g.medicaidState * cl * capped * (1 - rtW) * clawbackShare;'],
  ['    netOutlays: fundSpend - existingFederal + immigrantSpend - medicareSavings - paymentSavings - adminSavings,',
   '    netOutlays: fundSpend - existingFederal + immigrantSpend - medicareSavings - paymentSavings - adminSavings - rtMedicare,'],
];
const ENGINE_SWAPS = [
  ['IMMIGRANT_COSTS.health * healthEligible + IMMIGRANT_COSTS.medicare * medicareWeighted',
   'IMMIGRANT_COSTS.health * healthEligible + IMMIGRANT_COSTS.medicare * medicareWeighted * (1 - (globalThis.__RT_HW ? globalThis.__RT_HW(yr) : 0))'],
  ['    const growthLevel = growthLevelFactor(yr, p.growthCase, p.growthTaxRate > 0) * laborLevel * (1 + untyingGdpGain(yr, p));',
   '    const growthLevel = growthLevelFactor(yr, p.growthCase, p.growthTaxRate > 0) * laborLevel * (1 + untyingGdpGain(yr, p)) * (1 + (globalThis.__RT_GDP ? globalThis.__RT_GDP(yr) : 0));'],
  ['    const totalSpend = baseSpend + prebateSpend',
   '    const totalSpend = (globalThis.__RT_SPEND ? globalThis.__RT_SPEND(yr) * trendNomGdpBase : 0) + baseSpend + prebateSpend'],
];
const swap = (code, swaps) => {
  for (const [a, b] of swaps) { if (!code.includes(a)) throw new Error(`anchor not found: ${a.slice(0, 80)}`); code = code.replace(a, b); }
  return code;
};
const server = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'health-benefits', transform(code, id) {
    if (id.endsWith('/src/lib/health.js')) return swap(code, HEALTH_SWAPS);
    if (id.endsWith('/src/lib/fiscal-engine.js')) return swap(code, ENGINE_SWAPS) + '\nexport const __RT_LPR_AGES = LPR_AGES_FY2023;\n';
  } }],
});
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const HL = await server.ssrLoadModule('/src/lib/health.js');
const healthGrowth = yr => HL.clHealthIndex(yr) / HL.clHealthIndex(0);
const NHE_GDP = yr => HL.HEALTH_GDP_2024.nhe * HL.clHealthIndex(yr);   // current-law NHE, share of trend GDP
const P = { ...F.BASE_PARAMS, recessionYear: 0 };
const run = ({ hw = null, spend = null, gdp = null } = {}) => {
  globalThis.__RT_HW = hw; globalThis.__RT_SPEND = spend; globalThis.__RT_GDP = gdp;
  const rows = F.runFiscalSimulation(P, 35).rows;
  globalThis.__RT_HW = globalThis.__RT_SPEND = globalThis.__RT_GDP = null;
  return rows;
};

// ─── Baseline, arrivals and staffing path ────────────────────────────────────
const base = run();
const A = [0, ...base.map(r => r.extraImmigrantsM * 1e6)];
const POP = [POP_2025, ...base.map(r => r.population)];
const arrivals = A.map((a, t) => t ? a - A[t - 1] : 0);
const ages = new Array(100).fill(0);
for (const [a, b, n] of F.__RT_LPR_AGES) for (let x = a; x <= b; x++) ages[x] += n / (b - a + 1);
const ageTotal = ages.reduce((s, v) => s + v, 0);
const useAt = t => ages.reduce((s, n, a) => s + n * PC_BY_AGE(Math.min(99, a + t)), 0) / ageTotal / PC_ALL;
const relUse = A.map((a, yr) => a > 0 ? arrivals.reduce((s, x, k) => s + (k && k <= yr ? x * useAt(yr - k) : 0), 0) / a : 0);

// Net workers added (after crowd-out and arrivals' own care needs), by occupation and in total, and the
// staffing gain relative to the current-law workforce, with and without the vacancy cap.
function staffing(s, cap) {
  return Array.from({ length: 36 }, (_, yr) => {
    const clPop = POP[yr] - A[yr];
    let netAll = 0, clAll = 0;
    const occ = {};
    for (const [k, emp] of Object.entries(OCC)) {
      const cl = emp * clPop / POP_2025 * healthGrowth(yr);
      const gross = A[yr] * EMP_RATE * s.h * s.lic * s.mix[k];
      const demand = A[yr] * relUse[yr] * emp / POP_2025 * healthGrowth(yr);
      let net = gross * (1 - s.crowd[k]) - demand;
      net = Math.min(net, cap * cl);
      occ[k] = { net, cl, pct: net / cl };
      netAll += net; clAll += cl;
    }
    return { yr, occ, netAll, clAll, pctAll: netAll / clAll };
  });
}

// ─── Channel sizers: each returns hook functions for run() ───────────────────
const r1 = base[0];
const ssPerBenGdpPc = (r1.ssCost * 1e12 / SS_BENEFICIARIES) / (r1.nominalGdp * 1e12 / r1.population);   // [D]
const mcrPerBenGdpPc = (0.03332 * r1.nominalGdp * 1e12 / MEDICARE_BENEFICIARIES) / (r1.nominalGdp * 1e12 / r1.population); // [D] CBO Medicare 3.33% of GDP

function mortality(caseKey, st) {
  const perWorker = DEATHS_PER_WORKER[caseKey], L = EXTRA_YEARS[caseKey];
  const perBen = ssPerBenGdpPc + MEDICARE_ON_SURVIVORS[caseKey] * mcrPerBenGdpPc;
  const averted = [], survivors = [];
  let S = 0;
  for (let yr = 0; yr <= 35; yr++) {
    const d = perWorker * Math.max(0, st[yr].netAll);
    S = S * (1 - 1 / L) + d;   // survivors still alive this year (mean extra life L years)
    averted.push(d); survivors.push(S);
  }
  // Benefit cost as a share of GDP: survivors per resident x per-beneficiary cost relative to GDP per person.
  const spend = yr => yr <= 35 ? survivors[yr] / POP[yr] * perBen : 0;
  return { spend, averted, survivors };
}
function readmissions(caseKey, st) {
  const k = READMIT_PER_PCT[caseKey];
  // RN staffing gain drives readmissions; a 1-year lag to payments [U].
  const share = yr => yr >= 1 && yr <= 35 ? k * 100 * Math.max(0, st[yr - 1].occ.rn.pct) * READMIT_SHARE_NHE : 0;
  return { spend: yr => -share(yr) * NHE_GDP(yr), share };
}
function contract(caseKey, st) {
  // The premium falls in proportion to the staffing gain relative to the vacancy rate.
  const full = CONTRACT[caseKey];
  return { hw: yr => yr >= 1 && yr <= 35 ? full * Math.min(1, Math.max(0, st[yr - 1].pctAll) / VACANCY[caseKey]) : 0 };
}
function homeCare(caseKey, st) {
  const k = homeCareCostSharePerUnit(AIDE_HOURS[caseKey]);
  return { spend: yr => yr <= 35 ? k * Math.max(0, st[yr].occ.hhpca.pct) * NHE_GDP(yr) : 0 };
}
function caregivers(caseKey, st) {
  // Full-time daughters added = aides x (client hours / 40) x daughters per 40 paid hours; labor input in
  // average-earnings units over current-law employment (which scales with the native population).
  const perAide = AIDE_HOURS[caseKey] / 40 * DAUGHTERS_PER_40H[caseKey] * DAUGHTER_REL_WAGE;
  const daughters = yr => Math.max(0, st[yr].occ.hhpca.net) * AIDE_HOURS[caseKey] / 40 * DAUGHTERS_PER_40H[caseKey];
  return { daughters, gdp: yr => yr <= 35 ? LABOR_OUTPUT_SHARE * perAide * Math.max(0, st[yr].occ.hhpca.net)
    / (TOTAL_EMP_2025 * (POP[yr] - A[yr]) / POP_2025) : 0 };
}

// ─── Runs ────────────────────────────────────────────────────────────────────
const at = (rows, y) => rows[y - 1];
// Debt held by the public, % of GDP, from the unrounded-enough row fields (debtToGdp is rounded to 0.1).
const dg = (rows, y) => at(rows, y).grossDebt / at(rows, y).nominalGdp * 100;
const dd = (rows, y) => +(dg(rows, y) - dg(base, y)).toFixed(2);
const d35 = rows => dd(rows, 35);
const combine = (...hs) => ({
  hw: hs.some(h => h.hw) ? yr => hs.reduce((s, h) => s + (h.hw ? h.hw(yr) : 0), 0) : null,
  spend: hs.some(h => h.spend) ? yr => hs.reduce((s, h) => s + (h.spend ? h.spend(yr) : 0), 0) : null,
  gdp: hs.some(h => h.gdp) ? yr => hs.reduce((s, h) => s + (h.gdp ? h.gdp(yr) : 0), 0) : null,
});
const results = {};
for (const c of ['low', 'central', 'high']) {
  const st = staffing(SUPPLY[c], VACANCY[c]);
  const ch = {
    contract: contract(c, st),
    mortality: mortality(c, st),
    readmissions: readmissions(c, st),
    caregivers: caregivers(c, st),
    homeCare: homeCare(c, st),
  };
  const out = {};
  for (const [k, h] of Object.entries(ch)) {
    const rows = run(h);
    out[k] = { debtY35: +dg(rows, 35).toFixed(2), y35Change: d35(rows),
      y10Change: dd(rows, 10),
      pctGdpY10: h.spend ? +(h.spend(10) * 100).toFixed(4) : h.gdp ? +(h.gdp(10) * 100).toFixed(4) : h.hw ? +(h.hw(10) * 100).toFixed(4) : 0,
      pctGdpY35: h.spend ? +(h.spend(35) * 100).toFixed(4) : h.gdp ? +(h.gdp(35) * 100).toFixed(4) : h.hw ? +(h.hw(35) * 100).toFixed(4) : 0,
      unit: h.spend ? 'outlays, % of GDP (+ = cost)' : h.gdp ? 'GDP level, %' : 'health price, % (+ = lower)' };
  }
  const all = run(combine(...Object.values(ch)));
  out.all = { debtY35: +dg(all, 35).toFixed(2), y35Change: d35(all), y10Change: dd(all, 10) };
  results[c] = {
    staffing: Object.fromEntries([1, 10, 20, 35].map(y => [`y${y}`, {
      netWorkersK: Math.round(st[y].netAll / 1e3), pctAll: +(st[y].pctAll * 100).toFixed(1),
      rnPct: +(st[y].occ.rn.pct * 100).toFixed(1), aidePct: +(st[y].occ.hhpca.pct * 100).toFixed(1),
      hhpcaNetK: Math.round(st[y].occ.hhpca.net / 1e3) }])),
    elderlyDeathsAverted: Object.fromEntries([1, 10, 20, 35].map(y => [`y${y}`, Math.round(ch.mortality.averted[y])])),
    survivorsAlive: Object.fromEntries([10, 35].map(y => [`y${y}`, Math.round(ch.mortality.survivors[y])])),
    fullTimeDaughtersK: Object.fromEntries([1, 10, 20, 35].map(y => [`y${y}`, Math.round(ch.caregivers.daughters(y) / 1e3)])),
    readmissionShareNhePct: Object.fromEntries([10, 35].map(y => [`y${y}`, +(ch.readmissions.share(y) * 100).toFixed(4)])),
    channels: out,
  };
}
await server.close();

const summary = {
  generated: '2026-12-02',
  params: 'BASE_PARAMS (working tree), recessionYear 0, 35 years',
  baseline: { debtY10: +dg(base, 10).toFixed(2), debtY35: +dg(base, 35).toFixed(2), debtY35Rounded: base[34].debtToGdp,
    addedResidentsM: { y1: +(A[1] / 1e6).toFixed(2), y10: +(A[10] / 1e6).toFixed(1), y35: +(A[35] / 1e6).toFixed(1) } },
  inputs: { vacancyCap: VACANCY, hospExcessPremiumB: +(hospExcessPremium / 1e9).toFixed(2), nfExcessPremiumB: +(nfExcessPremium / 1e9).toFixed(2),
    contractHighShareNhePct: +(CONTRACT.high * 100).toFixed(3), deathsPerWorker: DEATHS_PER_WORKER, extraYears: EXTRA_YEARS,
    ssPerBenOverGdpPc: +ssPerBenGdpPc.toFixed(3), medicarePerBenOverGdpPc: +mcrPerBenGdpPc.toFixed(3),
    readmitShareNhePct: +(READMIT_SHARE_NHE * 100).toFixed(2), readmitPerPct: READMIT_PER_PCT,
    homeCareCostPctNhePerDoubling: { central: +(homeCareCostSharePerUnit(30) * 100).toFixed(2), high: +(homeCareCostSharePerUnit(35) * 100).toFixed(2) },
    daughtersPer40h: DAUGHTERS_PER_40H, aideHours: AIDE_HOURS, daughterRelWage: +DAUGHTER_REL_WAGE.toFixed(3) },
  supplyCases: SUPPLY, results,
};
writeFileSync('scripts/output/redteam-health-benefits.json', JSON.stringify(summary, null, 2));
console.log('baseline', JSON.stringify(summary.baseline));
console.log('inputs', JSON.stringify(summary.inputs));
for (const [c, r] of Object.entries(results)) {
  console.log(`\n${c}: staffing ${JSON.stringify(r.staffing)}`);
  console.log('  deaths averted', JSON.stringify(r.elderlyDeathsAverted), 'survivors', JSON.stringify(r.survivorsAlive));
  for (const [k, v] of Object.entries(r.channels)) console.log(`  ${k}: ${JSON.stringify(v)}`);
}
