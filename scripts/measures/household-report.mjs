// Household measures (framework.md section 2.1-2.2; BUILD-BRIEF piece 7): wage test, income by group
// (reconciliation only, see `dina.status`), net consumption-tax position, household net worth, added
// residents. Both paths from the same macro-core run (params.macroCoreOn true), deterministic central
// case, Years 1, 5, 10, 20, 30, 35. Real dollars at the engine's price level, which has no VAT or FAT
// pass-through (a producer price level, cost-of-living.js); Year 0 = FY2025.
// Writes scripts/output/measures/household-report.json.
//
// Provenance (fetched 2026-12-07; extraction in scripts/measures/household-sources.py):
//   Fed Distributional Financial Accounts, 2025:Q3 (net worth by wealth group, household counts).
//   Federal Reserve SCF 2025 public extract (households: weight, income, net worth, equity, business).
//   EPI State of Working America Data Library v2026.11.17, hourly wage percentiles 2025 (CPS-ORG).
//   BLS ECEC, civilian workers, 2025 Q3 (wages, benefits, health insurance as % of compensation).
//   WID.world US, sptinc992j (Piketty-Saez-Zucman 2018 updated by Blanchet-Saez-Zucman), 2025.
//   Engine and household-layer inputs: src/lib/fiscal-engine.js, src/lib/macro/, src/lib/household-model.js.
// Tags: [S] sourced, [D] derived, [U] unsourced (listed in the output's `unsourced`).
// Deterministic; no randomness (seed not needed).
// Run: node scripts/measures/household-report.mjs
import { createServer } from 'vite';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const H = await server.ssrLoadModule('/src/lib/household-model.js');
const D = await server.ssrLoadModule('/src/lib/demographics.js');
const W = await server.ssrLoadModule('/src/lib/worker-equity.js');
const HL = await server.ssrLoadModule('/src/lib/health.js');
const IT = await server.ssrLoadModule('/src/lib/income-tax.js');
const B = await server.ssrLoadModule('/src/lib/brackets.js');
const MI = await server.ssrLoadModule('/src/lib/macro/inputs.js');
const S = JSON.parse(readFileSync('scripts/measures/data/household-sources.json', 'utf8'));

const P = { ...F.BASE_PARAMS, macroCoreOn: true };
const { rows } = F.runFiscalSimulation(P, 35);
const fx = { ...P, grants: F.realGrantSeries(P), hh: F.householdFiscalSeries(P, 35) };
const ALL = new Set(['BASE', 'TAX', 'PRE', 'AMCF', 'PSU_D', 'PSU_C']);
const YEARS = [1, 5, 10, 20, 30, 35];
const core = y => fx.hh[y].core, lv = y => rows[y - 1].macro.levels;
const r0 = v => Math.round(v), r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, r4 = v => Math.round(v * 1e4) / 1e4;
const pctDiff = (a, c) => r2((a / c - 1) * 100);
const unsourced = [];
const U = (id, text) => { unsourced.push({ id, text }); return id; };

// Persona groups (household income; DEMOS / POP in demographics.js).
const HOUSEHOLDS = 133e6;
const GROUPS = { bottom50: ['B10', 'P10', 'P20', 'P30', 'P40'], p50p80: ['P50', 'P60', 'P70'], p80p99: ['P80', 'T10'], top1: ['T1', 'BILL', 'ELON'] };
const wavg = (keys, f) => keys.reduce((s, k) => s + D.POP[k] * f(k), 0) / keys.reduce((s, k) => s + D.POP[k], 0);
const avgHhSz = wavg(D.DEMO_KEYS, k => D.DEMOS[k].hhSz);
// Added residents (Accord path only): stock, and effective labor units per added resident relative
// to a native (the engine's arrival-output weights times IMMIGRANT_OUTPUT_RATIO and the premium) [D].
const added = y => { const L = lv(y); const n = L.pop - L.nativePop; return { n, rel: n > 0 ? (L.laborPeople - L.nativePop) / n : 0 }; };
U('U1', 'Added residents work the same hours per person as natives (pay per hour, wage income, Worker Equity Fund units by hours).');
// Inputs of the core-on household layer (src/lib/household-model.js, src/lib/macro/household-core.js).
U('U8', 'Core-on persona income: the Year-0 split into wages (WAGE_SHARE), holdings income and the rest is held; the rest (transfers, pensions, other) grows with real GDP per person; the persona growth rates (incG) are dropped.');
U('U9', 'Core-on persona saved flows (prebate, tax changes, withdrawals, worker dividends) earn the core Accord equity return on the persona\'s dilutable share and the real Treasury rate on the rest.');
U('U10', 'Citizen units\' diversified holdings (grown with nominal GDP in the engine) earn the same return as the unit price plus payout yield.');

// ── 1. Wage test ─────────────────────────────────────────────────────────────
// Groups: workers at the EPI hourly wage percentiles p10-p80, 2025 (CPS-ORG) [S], taken as Year-0
// pay. Total compensation per hour at Year 0 = (cash wage + employer health premium per hour) /
// (1 - non-health benefits share), non-health benefits = ECEC civilian benefits less health
// insurance, 2025 Q3 (31.2% - 7.8% = 23.4% of compensation) [S/D], the same share at every wage
// [U2]. Employer premium per hour: the engine's employer contribution per tax filer in the IRS
// bracket of a full-year (2,080-hour) worker at that wage [U3], over earners per filer and the
// bracket's hours (2,080 x PARTTIME_FTE) [D from health.js, worker-equity.js].
// Paths: total compensation per hour moves with the core's marginal product of labor per native
// hour (household-core.js `wage`), the same index for every group (constant group shares, the core
// has no channel that moves one group's pay relative to another). Premiums grow with GDP per person
// times current-law excess health cost growth (health.js clHealthIndex) on both paths until the
// Supplement converts them to cash wages (half in Year 1, all from Year 2, net of the employer's
// payroll tax on the new wages; health.js healthLayer).
U('U2', 'Non-health employer benefits are the same share of compensation at every wage (ECEC civilian average, 23.4%).');
U('U3', 'A worker at an EPI wage percentile is placed in the IRS bracket of a 2,080-hour year at that wage, single earner, for the employer premium per hour.');
const ecec = S.ecec2025q3, otherBen = ecec.benefitsShare - ecec.healthShare;
const folded = P.medicareFolded && P.healthSupplementOn;
const premiumPerHour0 = hourly => {
  const bi = H.bracketOf(hourly * 2080);
  return { bi, prem: HL.employerContributionPerFiler(bi) / IT.earnersPerFiler(B.BRACKETS[bi].jFrac) / (2080 * W.PARTTIME_FTE[bi]),
    conv: HL.convertedWagePerFiler(bi, folded) / HL.employerContributionPerFiler(bi) };
};
const premGrowth = (y, path) => core(y).g[path] * HL.clHealthIndex(y) / HL.clHealthIndex(0);
const conversion = y => P.healthSupplementOn ? Math.min(1, y / 2) : 0;
const wageRow = (cash0, prem0, conv, y) => {
  const c = core(y), comp0 = (cash0 + prem0) / (1 - otherBen);
  const compA = comp0 * c.wage.A, compC = comp0 * c.wage.C;
  const premA = prem0 * premGrowth(y, 'A'), premC = prem0 * premGrowth(y, 'C'), m = conversion(y);
  const cashC = compC * (1 - otherBen) - premC;
  const converted = m * premA * conv;
  const cashA = compA * (1 - otherBen) - premA + converted;
  return { totalCompPerHour: { accord: r2(compA), currentLaw: r2(compC), diffPct: pctDiff(compA, compC) },
    cashWagePerHour: { accord: r2(cashA), currentLaw: r2(cashC) }, convertedPremiumPerHour: r2(converted),
    hoursIndex: { accord: r4(c.hours.A), currentLaw: 1 } };
};
const wageGroups = Object.fromEntries(['10th', '20th', '30th', '40th', '50th', '60th', '70th', '80th'].map(pk => {
  const cash0 = S.epi2025.percentiles[pk], { bi, prem, conv } = premiumPerHour0(cash0);
  return [`p${parseInt(pk)}`, { year0: { cashWagePerHour: r2(cash0), employerPremiumPerHour: r2(prem), totalCompPerHour: r2((cash0 + prem) / (1 - otherBen)), irsBracket: bi },
    years: Object.fromEntries(YEARS.map(y => [y, wageRow(cash0, prem, conv, y)])) }];
}));
// Added residents: total compensation per hour = effective units per hour x the Accord's marginal
// product, at the native average (EPI average hourly wage / ECEC wage share of compensation) [D].
const avgComp0 = S.epi2025.average / ecec.wagesShare;
const wageAdded = Object.fromEntries(YEARS.map(y => { const a = added(y), c = core(y);
  return [y, { relativeToNativeAverage: r4(a.rel), totalCompPerHour: r2(avgComp0 * c.wage.A * a.rel), nativeAverageAccord: r2(avgComp0 * c.wage.A), nativeAverageCurrentLaw: r2(avgComp0 * c.wage.C) }]; }));
const wageTest = Object.fromEntries(YEARS.map(y => [y, { accordOverCurrentLawPct: pctDiff(core(y).wage.A, core(y).wage.C),
  atOrAbove: core(y).wage.A >= core(y).wage.C }]));
const allYears = Array.from({ length: 35 }, (_, i) => i + 1);
const wageTestAllYears = allYears.map(y => ({ year: y, pct: pctDiff(core(y).wage.A, core(y).wage.C), atOrAbove: core(y).wage.A >= core(y).wage.C }));
const firstYearAtOrAbove = wageTestAllYears.find((r, i) => wageTestAllYears.slice(i).every(x => x.atOrAbove))?.year ?? null;

// ── 3. Net consumption-tax position ──────────────────────────────────────────
// Per household: prebate received (prebatePC x household size) minus VAT and FAT paid. Spending
// from the 2025 Consumer Expenditure Survey shape (household-model.js consumptionRatio, ce-spending.js)
// at the persona's Year-0 income, on its Accord-path income; the VAT and FAT reach their shares of
// consumption (fiscal-engine.js consumptionTaxCoverage, split by its two terms) [D]. Current law:
// no VAT, FAT or prebate (0). Groups: personas by household income.
const covDen = F.PCE_GDP_SHARE - F.publicHealthPce(P);
const vatCov = F.vatBase(P) / covDen, fatCov = (P.fatOn ? F.FINANCE_VA_GDP * F.FAT_HOUSEHOLD_SHARE : 0) / covDen;
const consTax = (k, y) => {
  const d = D.DEMOS[k], cons = H.consumptionRatio(d.income) * H.accordIncomeAt(k, y, ALL, fx);
  const prebate = H.prebatePC(ALL, fx, y) * d.hhSz, vat = P.vatRate * cons * vatCov, fat = P.vatRate * cons * fatCov;
  return { prebate, vat, fat, net: prebate - vat - fat };
};
const groupAvg = (keys, f) => { const out = {}; for (const key of ['prebate', 'vat', 'fat', 'net']) out[key] = r0(wavg(keys, k => f(k)[key])); return out; };
// Added residents: a household of the native average size earning `rel` times the native average
// wage income per household on the Accord path, with no capital income [D, U1].
const nativeWagePerHh = y => wavg(D.DEMO_KEYS, k => { const x = H.accordIncomeAt(k, y, ALL, fx); return x * Math.min(IT.WAGE_SHARE[H.DEMO_BRACKET[k]], 1); });
const consumptionTax = Object.fromEntries(YEARS.map(y => {
  const byPersona = Object.fromEntries(D.DEMO_KEYS.map(k => [k, Object.fromEntries(Object.entries(consTax(k, y)).map(([a, v]) => [a, r0(v)]))]));
  const inc = added(y).rel * nativeWagePerHh(y);
  const cons = H.consumptionRatio(inc) * inc, prebate = H.prebatePC(ALL, fx, y) * avgHhSz;
  return [y, { groups: Object.fromEntries(Object.entries(GROUPS).map(([g, ks]) => [g, { accord: groupAvg(ks, k => consTax(k, y)), currentLaw: 0 }])),
    personas: byPersona,
    addedResidentHousehold: { income: r0(inc), prebate: r0(prebate), vat: r0(P.vatRate * cons * vatCov), fat: r0(P.vatRate * cons * fatCov), net: r0(prebate - P.vatRate * cons * (vatCov + fatCov)) } }];
}));
U('U4', 'An added-resident household has the native average household size (persona-weighted, ' + r2(avgHhSz) + ') and earns its effective labor units times the native average wage income per household, with no capital income.');

// ── 4. Household net worth ───────────────────────────────────────────────────
// Starting distribution: SCF 2025 households, ranked by net worth and benchmarked to the DFA 2025:Q3
// wealth groups (bottom 50%, next 40%, next 9%, next 0.9%, top 0.1%): weights scaled to each group's
// DFA household count and values to its DFA net worth [D]. The Forbes billionaires the SCF leaves
// out enter as the BILL (798 households) and ELON personas, inside the DFA top 0.1%. Gini and the
// median come from this household-level distribution (the DFA groups' totals with the SCF's spread
// within each group), re-ranked on each path every year; negative net worth is kept.
// Paths: each household's equity (SCF EQUITY, direct and indirect) moves with the core's equity
// price, business interests (BUS) with the pass-through price, the rest with real GDP per person
// [U5]. Accord: equity after the public fund's and worker trusts' stakes, business after the AMCF's
// stake on 70% held through entities (household-model.js SMALL_BIZ_ENTITY_SHARE), the persona's
// capital-gains drag, plus the persona layers of its income group (household-model.js getNW total
// less base and land): saving out of the tax and prebate changes, Worker Equity Fund and Sectoral
// Fund units, worker dividends saved, and citizen units scaled by the household's adults over the
// persona's (min(household size, 2)) [U6]. Land goes by the household's own holdings: the engine's
// owner-occupied land-value loss in proportion to its home value (SCF HOUSES), the non-owner-occupied
// loss in proportion to equity plus business (70% to US households, household-model.js
// assignedByHoldings), and the persona's land-tax credit gain scaled by its home value over the
// persona group's mean [D].
U('U5', 'Household wealth other than equity and business interests (housing, deposits, pensions, debt) grows with real GDP per person on each path; no baseline saving model.');
U('U6', 'Every SCF household in a persona income group (ranked by SCF income: deciles, P90-99, top 1%) receives that persona\'s non-land Accord layers in dollars (citizen units scaled by adults); the SCF top 0.06% by income takes the T1 persona.');
const scf = readFileSync('scripts/measures/data/scf2025-households.csv', 'utf8').trim().split('\n').slice(1).map(l => {
  const [imp, wgt, income, nw, eq, bus, houses, adults, kids] = l.split(',').map(Number); return { imp, wgt, income, nw, eq, bus, houses, adults, kids };
});
const dfa = S.dfa2025q3.byWealth;
const DFA_GROUPS = [['Bottom50', 0.5], ['Next40', 0.9], ['Next9', 0.99], ['RemainingTop1', 0.999], ['TopPt1', 1]];
const synth = ['BILL', 'ELON'].map(k => ({ k, households: D.POP[k] * HOUSEHOLDS, nw: D.DEMOS[k].nw }));
{
  const totW = scf.reduce((s, h) => s + h.wgt, 0);
  scf.sort((a, b) => a.nw - b.nw);
  let cum = 0;
  for (const h of scf) { cum += h.wgt; h.dfa = DFA_GROUPS.find(([, top]) => cum / totW <= top + 1e-12)?.[0] ?? 'TopPt1'; }
  for (const [g] of DFA_GROUPS) {
    const hs = scf.filter(h => h.dfa === g), w = hs.reduce((s, h) => s + h.wgt, 0), v = hs.reduce((s, h) => s + h.wgt * h.nw, 0);
    const sy = g === 'TopPt1' ? synth : [];
    const count = dfa[g].households - sy.reduce((s, x) => s + x.households, 0), value = dfa[g]['Net worth'] - sy.reduce((s, x) => s + x.households * x.nw, 0);
    const wScale = count / w, vScale = value / (v * wScale);
    for (const h of hs) { h.wgt *= wScale; h.nw *= vScale; h.eq *= vScale; h.bus *= vScale; h.houses *= vScale; }
  }
  // Persona by SCF income rank.
  scf.sort((a, b) => a.income - b.income);
  const W2 = scf.reduce((s, h) => s + h.wgt, 0) + synth.reduce((s, x) => s + x.households, 0);
  cum = 0;
  for (const h of scf) { cum += h.wgt; const s = cum / W2; h.k = s < 0.9 ? D.DEMO_KEYS[Math.min(8, Math.floor(s * 10))] : s < 0.99 ? 'T10' : 'T1'; }
}
const layerCache = {};
const layers = (k, y) => (layerCache[`${k}${y}`] ??= (() => { const n = H.getNW(k, y, ALL, fx); return { rest: n.total - n.base - n.land - n.amcf, amcf: n.amcf, credit: H.landCreditNetWorth(k, y, fx) }; })());
const synthHoldings = synth.reduce((t, x) => t + x.households * x.nw * (D.DEMOS[x.k].finPct + D.DEMOS[x.k].bizPct), 0);
const sumW = f => scf.reduce((t, x) => t + x.wgt * f(x), 0);
const HOUSES_TOTAL = sumW(x => x.houses), HOLDINGS_TOTAL = sumW(x => Math.max(0, x.eq + x.bus)) + synthHoldings;
const meanHouses = Object.fromEntries(D.DEMO_KEYS.map(k => { const xs = scf.filter(x => x.k === k); const w = xs.reduce((t, x) => t + x.wgt, 0); return [k, w > 0 ? xs.reduce((t, x) => t + x.wgt * x.houses, 0) / w : 0]; }));
const householdLayers = (x, y) => {
  const L = layers(x.k, y), h = fx.hh[y];
  const land = -(h.ownerLandLoss ?? 0) * x.houses / HOUSES_TOTAL - (h.nonResLandLoss ?? 0) * 0.7 * Math.max(0, x.eq + x.bus) / HOLDINGS_TOTAL
    + (meanHouses[x.k] > 0 ? L.credit * x.houses / meanHouses[x.k] : 0);
  return L.rest + L.amcf * x.adults / Math.min(D.DEMOS[x.k].hhSz, 2) + land;
};
const drag = (k, y) => Math.pow(1 - (D.DEMOS[k].nwG - H.computeAccordNWG(k)), y);
const nwStats = (pts, totalPop) => {
  const s = [...pts].sort((a, b) => a.v - b.v), Wt = s.reduce((t, p) => t + p.w, 0), V = s.reduce((t, p) => t + p.w * p.v, 0);
  let cw = 0, cv = 0, area = 0, median = null;
  const groupEdges = { bottom50: [0, 0.5], p50p80: [0.5, 0.8], p80p99: [0.8, 0.99], top1: [0.99, 1] };
  const g = Object.fromEntries(Object.keys(groupEdges).map(k => [k, { w: 0, v: 0 }]));
  for (const p of s) {
    const lo = cw / Wt; cw += p.w; const hi = cw / Wt;
    // Lorenz trapezoid on the household-level distribution (exact for the weighted discrete data).
    area += (p.w / Wt) * (2 * cv + p.w * p.v) / V / 2; cv += p.w * p.v;
    if (median == null && hi >= 0.5) median = p.v;
    for (const [k, [a, b]] of Object.entries(groupEdges)) { const ov = Math.max(0, Math.min(hi, b) - Math.max(lo, a)) * Wt; g[k].w += ov; g[k].v += ov * p.v; }
  }
  return { median: r0(median), mean: r0(V / Wt), gini: r4(1 - 2 * area), bottomHalfShare: r4(g.bottom50.v / V),
    groupsPerHousehold: Object.fromEntries(Object.entries(g).map(([k, x]) => [k, r0(x.v / x.w)])), totalT: r2(V / 1e12) };
};
const nwYear = y => {
  const c = core(y), h = fx.hh[y];
  const own = 1 - h.fundOwn - h.workerOwn;
  const cl = [], ac = [];
  for (const x of scf) {
    const other = x.nw - x.eq - x.bus;
    cl.push({ w: x.wgt, v: x.eq * c.price.C + x.bus * c.passPrice.C + other * c.g.C });
    ac.push({ w: x.wgt, v: (x.eq * c.price.A * own + x.bus * c.passPrice.A * (1 - 0.7 * h.fundOwn) + other * c.g.A) * drag(x.k, y) + householdLayers(x, y) });
  }
  for (const sy of synth) {
    cl.push({ w: sy.households, v: H.getNW(sy.k, y, H.BASE_ONLY, fx).total });
    ac.push({ w: sy.households, v: H.getNW(sy.k, y, ALL, fx).total });
  }
  return { accord: nwStats(ac), currentLaw: nwStats(cl) };
};
const nw0 = (() => { const pts = scf.map(x => ({ w: x.wgt, v: x.nw })).concat(synth.map(s => ({ w: s.households, v: s.nw }))); return nwStats(pts); })();
const netWorthYears = Object.fromEntries(YEARS.map(y => [y, nwYear(y)]));
// Added residents (Accord only): citizen units (grant per person each year, less the engine's
// aggregate withdrawal share, growing at the unit return) and Worker Equity Fund units (the year's
// units per resident, U1), per added resident; no other saving and no wealth on arrival [U7].
U('U7', 'Added residents arrive with no wealth and hold only citizen units and Worker Equity Fund units (no saving out of income).');
const addedNW = (() => {
  let units = 0, wef = 0; const out = {};
  for (let y = 1; y <= 35; y++) {
    const c = core(y), h = fx.hh[y], { n } = added(y), liq = 0.375 * (0.5 + 0.5 * Math.exp(-y / 15));
    units = units * (1 + c.unitReturn) + n * H.amcfG(y, fx) * (1 - liq);
    wef = wef * (h.wefPrice / fx.hh[y - 1].wefPrice) + n * h.wefAccrual / (lv(y).pop);
    if (YEARS.includes(y)) out[y] = { perResident: r0(n > 0 ? (units + wef) / n : 0), citizenUnits: r0(n > 0 ? units / n : 0), wefUnits: r0(n > 0 ? wef / n : 0), addedResidentsM: r2(n / 1e6) };
  }
  return out;
})();

// ── 2. Income by group: reconciliation only ──────────────────────────────────
// Persona-basis pre-tax income per household (current law: incomeAt; Accord: accordIncomeAt plus
// worker dividends psuDAt plus fund income = citizen-unit holdings x the payout yield) and the sum
// over personas against the core's national income. Not the framework's measure: see dina.status.
const fundIncome = (k, y) => H.getNW(k, y - 1, ALL, fx).amcf * fx.hh[y].wefYield;
const preTax = (k, y) => ({ cl: H.incomeAt(k, y, fx), accord: H.accordIncomeAt(k, y, ALL, fx) + H.psuDAt(k, y, fx) + fundIncome(k, y) });
const dinaYears = Object.fromEntries(YEARS.map(y => {
  const L = lv(y), hhN = HOUSEHOLDS * L.nativePop / P.startingPopulation;
  const sum = path => D.DEMO_KEYS.reduce((s, k) => s + D.POP[k] * hhN * preTax(k, y)[path], 0);
  const groups = Object.fromEntries(Object.entries(GROUPS).map(([g, ks]) => [g, { accord: r0(wavg(ks, k => preTax(k, y).accord)), currentLaw: r0(wavg(ks, k => preTax(k, y).cl)) }]));
  const med = path => (preTax('P40', y)[path] + preTax('P50', y)[path]) / 2;
  const a = added(y);
  return [y, { personaBasisPreTaxPerHousehold: groups, addedResidentWageIncomePerHousehold: r0(a.rel * nativeWagePerHh(y)), medianPersonaBasis: { accord: r0(med('accord')), currentLaw: r0(med('cl')) },
    reconciliation: { personaSumT: { accord: r2(sum('accord') / 1e12), currentLaw: r2(sum('cl') / 1e12) },
      coreNationalIncomeT: { accord: r2(L.realNationalIncome / 1e12), currentLaw: r2(L.clRealNationalIncome / 1e12) },
      gapT: { accord: r2((L.realNationalIncome - sum('accord')) / 1e12), currentLaw: r2((L.clRealNationalIncome - sum('cl')) / 1e12) },
      // Labor income of added residents in the production function, (1 - alpha) Y x their share of
      // effective labor (Accord only; not in the personas) [D].
      addedResidentLaborIncomeT: r2((1 - MI.CAPITAL_ELASTICITY) * L.yPot * (L.laborPeople - L.nativePop) / L.laborPeople / 1e12),
      // The core's national income is GDP less net income paid abroad, before depreciation; the
      // business capital stock's depreciation (DEPRECIATION_RATE x capital) is one part of the
      // difference from net national income, the DINA total [D].
      businessDepreciationT: { accord: r2(MI.DEPRECIATION_RATE * L.capital / 1e12), currentLaw: r2(MI.DEPRECIATION_RATE * L.clCapital / 1e12) },
      gapPctOfNationalIncome: { accord: r1((1 - sum('accord') / L.realNationalIncome) * 100), currentLaw: r1((1 - sum('cl') / L.clRealNationalIncome) * 100) } } }];
}));
const personaShares0 = (() => {
  const tot = D.DEMO_KEYS.reduce((s, k) => s + D.POP[k] * D.DEMOS[k].income, 0);
  return Object.fromEntries(Object.entries(GROUPS).map(([g, ks]) => [g, r4(ks.reduce((s, k) => s + D.POP[k] * D.DEMOS[k].income, 0) / tot)]));
})();

const report = {
  generated: 'scripts/measures/household-report.mjs', params: 'BASE_PARAMS, macroCoreOn true, deterministic central case', years: YEARS,
  deflator: 'engine price level (no VAT/FAT pass-through; producer prices), Year 0 = FY2025 dollars',
  wageTest: { result: wageTest, allYears: wageTestAllYears, firstYearAtOrAboveThereafter: firstYearAtOrAbove, groups: wageGroups, addedResidents: wageAdded,
    note: 'Total compensation per hour moves with the core marginal product of labor per native hour; the index is common to every group.' },
  consumptionTax,
  netWorth: { year0: nw0, years: netWorthYears, addedResidentsPerPerson: addedNW,
    method: 'SCF 2025 households benchmarked to DFA 2025:Q3 wealth-group counts and net worth; Gini by the Lorenz trapezoid on household-level points, negatives kept; median = weighted 50th percentile household.' },
  dina: { status: 'not built as written; see theory questions in the report', personaGroupShareOfIncomeYear0: personaShares0,
    widPretaxShares2025: S.widPretax['2025'], years: dinaYears,
    mapping: { bottom50: GROUPS.bottom50, p50p80: GROUPS.p50p80, p80p99: GROUPS.p80p99, top1: GROUPS.top1, unit: 'households ranked by CBO household income (personas) vs equal-split adults ranked by pre-tax national income (DINA)', populationCovered: r4(D.DEMO_KEYS.reduce((s, k) => s + D.POP[k], 0)) } },
  unsourced,
};
mkdirSync('scripts/output/measures', { recursive: true });
writeFileSync('scripts/output/measures/household-report.json', JSON.stringify(report, null, 1));
console.log('wrote scripts/output/measures/household-report.json');
console.log(JSON.stringify({ wageTest, nw0, nw35: netWorthYears[35], dina1: dinaYears[1].reconciliation, personaShares0 }, null, 1));
await server.close();
