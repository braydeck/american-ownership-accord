// Household measures (framework.md section 2.1-2.2; BUILD-BRIEF piece 7): wage test, income by group
// (reconciliation only, see `dina.status`), net consumption-tax position, household net worth, added
// residents. Net worth is reported re-sorted (groups re-ranked on each path each year) and for fixed
// households (Year-0 groups followed on both paths, with movement between groups). Both paths from
// the same macro-core run (params.macroCoreOn true), deterministic central case, Years 1, 5, 10, 20,
// 30, 35. Real dollars at the engine's price level, which has no VAT or FAT
// pass-through (a producer price level, cost-of-living.js); Year 0 = FY2025.
// Writes scripts/output/measures/household-report.json and the homeowner-compensation sizing
// overlay, scripts/output/measures/homeowner-compensation.json (measured only, not fed back).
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
const CB = await server.ssrLoadModule('/src/lib/cbo-baseline.js');
const IR = await server.ssrLoadModule('/src/lib/macro/interest-rate.js');
const TE = await server.ssrLoadModule('/src/lib/top-end.js');
const IN = await server.ssrLoadModule('/src/lib/inheritance.js');
const S = JSON.parse(readFileSync('scripts/measures/data/household-sources.json', 'utf8'));

const P = { ...F.BASE_PARAMS, macroCoreOn: true };
const res0 = F.runFiscalSimulation(P, 35), { rows } = res0;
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
U('U6', 'Every SCF household in a persona income group (ranked by SCF income: deciles, P90-99, top 1%) receives that persona\'s non-land Accord layers scaled to the household: the saved prebate, saved worker dividends and Worker Equity Fund units by the household\'s SCF income over the group\'s mean SCF income, and the saved tax change the same way except in the portfolio-paid groups (T10, T1), where it goes by the household\'s net worth over the group\'s mean (theory calls 2026-12-07, Claude\'s interpretation); citizen units by adults; the land-tax credit by home value. The SCF top 0.06% by income takes the T1 persona.');
const scf = readFileSync('scripts/measures/data/scf2025-households.csv', 'utf8').trim().split('\n').slice(1).map(l => {
  const [imp, wgt, income, nw, eq, bus, houses, adults, kids, wageinc, businc, intdiv, kginc, ssret, transf, age, fin, retq, oresre, nnresre, mrthel, debt] = l.split(',').map(Number);
  return { imp, wgt, income, nw, eq, bus, houses, adults, kids, wageinc, businc, intdiv, kginc, ssret, transf, age, fin, retq, oresre, nnresre, mrthel, debt };
});
const dfa = S.dfa2025q3.byWealth;
const DFA_GROUPS = [['Bottom50', 0.5], ['Next40', 0.9], ['Next9', 0.99], ['RemainingTop1', 0.999], ['TopPt1', 1]];
const WEALTH_FIELDS = ['nw', 'eq', 'bus', 'houses', 'fin', 'retq', 'oresre', 'nnresre', 'mrthel', 'debt'];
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
    for (const h of hs) { h.wgt *= wScale; for (const f of WEALTH_FIELDS) h[f] *= vScale; }
  }
  // Persona by SCF income rank.
  scf.sort((a, b) => a.income - b.income);
  const W2 = scf.reduce((s, h) => s + h.wgt, 0) + synth.reduce((s, x) => s + x.households, 0);
  cum = 0;
  for (const h of scf) { cum += h.wgt; const s = cum / W2; h.k = s < 0.9 ? D.DEMO_KEYS[Math.min(8, Math.floor(s * 10))] : s < 0.99 ? 'T10' : 'T1'; }
}
const layerCache = {};
const layers = (k, y) => (layerCache[`${k}${y}`] ??= (() => { const n = H.getNW(k, y, ALL, fx); return { rest: n.total - n.base - n.land - n.amcf, amcf: n.amcf, psuC: n.psuC, tax: n.tax, pre: n.pre, psuD: n.psuD, credit: H.landCreditNetWorth(k, y, fx) }; })());
const synthHoldings = synth.reduce((t, x) => t + x.households * x.nw * (D.DEMOS[x.k].finPct + D.DEMOS[x.k].bizPct), 0);
const sumW = f => scf.reduce((t, x) => t + x.wgt * f(x), 0);
const HOUSES_TOTAL = sumW(x => x.houses), HOLDINGS_TOTAL = sumW(x => Math.max(0, x.eq + x.bus)) + synthHoldings;
const meanHouses = Object.fromEntries(D.DEMO_KEYS.map(k => { const xs = scf.filter(x => x.k === k); const w = xs.reduce((t, x) => t + x.wgt, 0); return [k, w > 0 ? xs.reduce((t, x) => t + x.wgt * x.houses, 0) / w : 0]; }));
const meanIncome = Object.fromEntries(D.DEMO_KEYS.map(k => { const xs = scf.filter(x => x.k === k); const w = xs.reduce((t, x) => t + x.wgt, 0); return [k, w > 0 ? xs.reduce((t, x) => t + x.wgt * Math.max(0, x.income), 0) / w : 0]; }));
const incRatio = x => meanIncome[x.k] > 0 ? Math.max(0, x.income) / meanIncome[x.k] : 1;
// Personas that pay the reform out of their portfolio (household-model.js portfolioPaid: wealth over
// 10x income; T10, T1) have the saved-tax-change layer scaled by net worth instead (theory call
// 2026-12-07, Claude's interpretation).
const portfolioPaid = k => D.DEMOS[k].nw > 10 * D.DEMOS[k].income;
const meanNW = Object.fromEntries(D.DEMO_KEYS.map(k => { const xs = scf.filter(x => x.k === k); const w = xs.reduce((t, x) => t + x.wgt, 0); return [k, w > 0 ? xs.reduce((t, x) => t + x.wgt * Math.max(0, x.nw), 0) / w : 0]; }));
const taxRatio = x => portfolioPaid(x.k) ? (meanNW[x.k] > 0 ? Math.max(0, x.nw) / meanNW[x.k] : 1) : incRatio(x);
const householdLayers = (x, y) => {
  const L = layers(x.k, y), h = fx.hh[y];
  const land = -(h.ownerLandLoss ?? 0) * x.houses / HOUSES_TOTAL - (h.nonResLandLoss ?? 0) * 0.7 * Math.max(0, x.eq + x.bus) / HOLDINGS_TOTAL
    + (meanHouses[x.k] > 0 ? L.credit * x.houses / meanHouses[x.k] : 0);
  return (L.rest - L.tax) * incRatio(x) + L.tax * taxRatio(x) + L.amcf * x.adults / Math.min(D.DEMOS[x.k].hhSz, 2) + land;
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
// Per-household points, SCF households then BILL and ELON, in one fixed order on every path and year.
const nwPointsCache = {};
const nwPoints = y => (nwPointsCache[y] ??= (() => {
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
  return { ac, cl };
})());
const nwYear = y => { const { ac, cl } = nwPoints(y); return { accord: nwStats(ac), currentLaw: nwStats(cl) }; };
const nw0Points = scf.map(x => ({ w: x.wgt, v: x.nw })).concat(synth.map(s => ({ w: s.households, v: s.nw })));
const nw0 = nwStats(nw0Points);
const netWorthYears = Object.fromEntries(YEARS.map(y => [y, nwYear(y)]));

// Fixed-household view (framework 2.1, Brayden 2026-12-09): each household keeps the net worth group
// of its Year-0 rank (same weights and edges as nwStats; a household straddling an edge is split
// between the two groups in proportion), and both paths are compared on those same households.
// Owner status at Year 0: SCF HOUSES > 0; BILL and ELON count as owners (persona homePct > 0) [D].
// The SCF households are a static cross-section, no aging, births or deaths (U14).
const NW_EDGES = { bottom50: [0, 0.5], p50p80: [0.5, 0.8], p80p99: [0.8, 0.99], top1: [0.99, 1] };
const NW_GROUPS = Object.keys(NW_EDGES);
const groupFracs = pts => {
  const idx = pts.map((_, i) => i).sort((a, b) => pts[a].v - pts[b].v), Wt = pts.reduce((t, p) => t + p.w, 0);
  const out = new Array(pts.length); let cw = 0;
  for (const i of idx) {
    const lo = cw / Wt; cw += pts[i].w; const hi = cw / Wt;
    out[i] = Object.fromEntries(NW_GROUPS.map(g => { const [a, b] = NW_EDGES[g]; return [g, Math.max(0, Math.min(hi, b) - Math.max(lo, a)) * Wt / pts[i].w]; }));
  }
  return out;
};
const wMeanMedian = (vals, wts) => {
  const idx = vals.map((_, i) => i).filter(i => wts[i] > 0).sort((a, b) => vals[a] - vals[b]);
  const Wt = idx.reduce((t, i) => t + wts[i], 0); let cw = 0, sv = 0, median = null;
  for (const i of idx) { cw += wts[i]; sv += wts[i] * vals[i]; if (median == null && cw / Wt >= 0.5) median = vals[i]; }
  return { mean: sv / Wt, median };
};
const firstYearThereafter = gapByYear => allYears.find(y => allYears.filter(t => t >= y).every(t => gapByYear[t] >= 0)) ?? null;
const isOwner = [...scf.map(x => x.houses > 0), ...synth.map(() => true)];
const frac0 = groupFracs(nw0Points);
const fixedGroups = (() => {
  const w = nw0Points.map(p => p.w), wIn = g => w.map((wi, i) => wi * frac0[i][g]);
  const gw = Object.fromEntries(NW_GROUPS.map(g => [g, wIn(g)]));
  const at = (y, g) => {
    const { ac, cl } = nwPoints(y), a = wMeanMedian(ac.map(p => p.v), gw[g]), c = wMeanMedian(cl.map(p => p.v), gw[g]);
    return { a, c };
  };
  const year0 = Object.fromEntries(NW_GROUPS.map(g => { const s = wMeanMedian(nw0Points.map(p => p.v), gw[g]);
    return [g, { householdsM: r2(gw[g].reduce((t, v) => t + v, 0) / 1e6), mean: r0(s.mean), median: r0(s.median) }]; }));
  const years = Object.fromEntries(YEARS.map(y => [y, Object.fromEntries(NW_GROUPS.map(g => { const { a, c } = at(y, g);
    return [g, { accord: { mean: r0(a.mean), median: r0(a.median) }, currentLaw: { mean: r0(c.mean), median: r0(c.median) },
      accordMinusCurrentLaw: { mean: r0(a.mean - c.mean), median: r0(a.median - c.median) } }]; }))]));
  const catchUp = Object.fromEntries(['bottom50', 'p50p80'].map(g => {
    const gap = Object.fromEntries(allYears.map(y => { const { a, c } = at(y, g); return [y, a.mean - c.mean]; }));
    return [g, { firstYearAtOrAboveThereafter: firstYearThereafter(gap), meanGapByYear: Object.fromEntries(allYears.map(y => [y, r0(gap[y])])) }];
  }));
  const meanGap = (y, wts) => { const { ac, cl } = nwPoints(y); let s = 0, t = 0; wts.forEach((wi, i) => { s += wi * (ac[i].v - cl[i].v); t += wi; }); return s / t; };
  const ownerRenter = Object.fromEntries(NW_GROUPS.map(g => [g, Object.fromEntries([['owners', true], ['renters', false]].map(([name, o]) => {
    const wts = gw[g].map((v, i) => isOwner[i] === o ? v : 0), n = wts.reduce((t, v) => t + v, 0);
    return [name, { householdsM: r2(n / 1e6), meanGap: Object.fromEntries([1, 5, 10].map(y => [y, n > 0 ? r0(meanGap(y, wts)) : null])) }];
  }))]));
  return { year0, years, catchUp, ownerRenter,
    method: 'Households keep the net worth group of their Year-0 rank (SCF 2025 benchmarked to DFA 2025:Q3, plus BILL and ELON; edge households split in proportion); mean and median per household of the same households on each path; owners = SCF HOUSES > 0 at Year 0 (BILL and ELON owners). Static cross-section (U14).' };
})();
// Movement between groups: weighted share of each Year-0 group's households in each Year-N group,
// Year-N groups re-ranked on that path (as in `years`); rows sum to 1.
const transitions = (() => {
  const w = nw0Points.map(p => p.w);
  const matrix = pts => { const fN = groupFracs(pts);
    return Object.fromEntries(NW_GROUPS.map(g0 => { const row = Object.fromEntries(NW_GROUPS.map(gN => [gN, 0])); let t = 0;
      w.forEach((wi, i) => { const f = wi * frac0[i][g0]; t += f; for (const gN of NW_GROUPS) row[gN] += f * fN[i][gN]; });
      return [g0, Object.fromEntries(NW_GROUPS.map(gN => [gN, r4(row[gN] / t)]))]; })); };
  const years = Object.fromEntries([1, 5, 10].map(y => [y, { accord: matrix(nwPoints(y).ac), currentLaw: matrix(nwPoints(y).cl) }]));
  const composition = pts => { const fN = groupFracs(pts); let t = 0;
    const out = Object.fromEntries(NW_GROUPS.map(g => [g, { owners: 0, renters: 0 }]));
    w.forEach((wi, i) => { const f = wi * fN[i].bottom50; t += f; for (const g of NW_GROUPS) out[g][isOwner[i] ? 'owners' : 'renters'] += f * frac0[i][g]; });
    return Object.fromEntries(NW_GROUPS.map(g => [g, { owners: r4(out[g].owners / t), renters: r4(out[g].renters / t) }])); };
  return { years, year1BottomHalfComposition: { accord: composition(nwPoints(1).ac), currentLaw: composition(nwPoints(1).cl) },
    method: 'Rows: Year-0 net worth group; columns: the group the same households fall in on that path in Year N (re-ranked each path each year); weighted shares, rows sum to 1. Composition: share of each path\'s Year-1 bottom half by Year-0 group and Year-0 owner status (SCF HOUSES > 0).' };
})();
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

// ── 2. Income by group: distributional national accounts ─────────────────────
// Piketty, Saez and Zucman (2018, QJE; data appendix sections cited per item, "PSZ B.x"). Theory
// calls of 2026-12-07 (Claude's interpretation; Brayden may reverse): every item of national
// income net of depreciation goes where PSZ put it; units are equal-split adults ranked by income
// per adult; in-kind health at cost per enrollee by coverage type on both paths; fund income is the
// yield on units held (accrual), withdrawals are asset sales.
// Total: the core's real national income (GDP less net income paid abroad) less consumption of
// fixed capital: the core's business depreciation (DEPRECIATION_RATE x capital) plus the rest of
// NIPA CFC (housing, government), a fixed ratio to output [U11]. Year-0 composition: NIPA FY2025
// national income by type [S]; compensation and proprietors' income grow with output (the core's
// constant labor share), the production-tax residual (taxes on production and imports less
// subsidies, business transfers, government enterprises) with output [U11], and capital income is
// the rest, split corporate : rental : net interest at the Year-0 shares [U12].
// Deflator: the national income deflator (PSZ B.7.2). On the Accord path national income at market
// prices adds the VAT and FAT, which raise consumer prices (World A); the deflator rises by the
// same factor, so real national income equals the core's [D]. Current law: the engine price level.
// Units (PSZ B.7.1): SCF 2025 households benchmarked to DFA (section 4 below), BILL and ELON, each
// household's income split equally among its adults (1, or 2 with a spouse or partner; other adults
// in the household are not counted, U13); ranked by income per adult on each path every year.
// Year 0: the top 0.1% of adults (SCF records, excluding BILL and ELON) have all allocation keys
// scaled by one factor so the top 0.1% share of pre-tax income matches WID 2025 (P99.9-100).
// Added residents (Accord) are one separate unit: their share of compensation (effective labor,
// core laborPeople), their citizen and Worker Equity Fund units, prebate, Health Fund and taxes.
U('U11', 'Housing and government depreciation, proprietors\' income and the production-tax residual keep their Year-0 ratio to output.');
U('U12', 'Capital income other than proprietors\' splits corporate : rental : net interest at the FY2025 NIPA shares on both paths.');
U('U13', 'The SCF public extract has no ages for household members other than the head and spouse, so equal-split adults are the head and any spouse or partner scaled by one factor to the WID adult population (aged 20+, npopul992i, 2025; 265.1M) and grown with the native population; the same factor applies in every household, so ranks and shares are unchanged and only levels per adult are. Household persons are scaled to the Year-0 population the same way. Spouses have the head\'s age for Medicare.');
U('U14', 'Allocation keys are the SCF 2025 cross-section held fixed over time; only citizen units, Worker Equity Fund units and the Accord\'s ownership shares change.');
U('U15', 'Coverage (PSZ B.5.1 allocates by enrollment): 65+ on Medicare; under-65 employer coverage at the KFF ESI rate by poverty ratio in households with wages; Medicaid under 65 = 1 - ESI rate - uninsured rate below 138% of poverty, 0 above; marketplace subsidies to under-65 non-ESI persons at 138-400%; Medicaid and Health Fund long-term care (33% of Medicaid) to 65+ below 200% of poverty.');
U('U16', 'Federal debt interest received by US households is two thirds of federal interest (the rest held abroad or by the Federal Reserve).');
U('U17', 'Current-law Social Security income is the Accord path\'s less the payroll fix, employer retirement contributions and Social Security on converted premiums (scaled to current-law GDP); current-law benefits equal the Accord path\'s benefits to natives.');
U('U18', 'State and local taxes and spending other than Medicaid are left out of post-tax income (assumed allocated by the same key, so they net out); state Medicaid spending (current law) and the state clawback payment (Accord) are financed by a tax allocated by consumption.');
U('U19', 'Federal spending other than health, prebate, childcare, family leave and Social Security is collective consumption allocated by disposable income (PSZ B.5.2 benchmark); this includes cash transfers such as SNAP and SSI.');
U('U20', 'Income tax receipts are allocated by the persona effective rate at the household\'s income group times SCF income; added residents at the native average rate.');
// Taxes on gains not yet sold (top-end audit, 2026-12-09): the tax at death and on gifts, the tax on
// top earners' postponed income, and the top-end provisions (borrowing, exit, trust and like-kind
// realizations; zero unless switched on) are allocated by holdings of unrealized gains, proxied by
// SCF equity plus business wealth (EQUITY + BUS; BILL and ELON by the persona's financial and
// business shares) [U21]. The inheritance tax is allocated by inheritance received: the tax by heir
// income class (inheritance.js, Batchelder 2020 Appendix Table 2) spread over the SCF households in
// each class by SCF income, because the SCF summary extract carries no inheritances [U22]. BILL and
// ELON realize gains at the SOI 2022 $10M-and-over net capital gain share of AGI (0.476, top-end.js)
// on persona income [D].
U('U21', 'Unrealized gains, which the tax at death and on postponed income falls on, are in proportion to equity plus business wealth (SCF KGTOTAL would measure them directly but is not in the extract).');
U('U22', 'Within an heir income class, inheritances are spread evenly over households by weight; class shares are the 2020 TPC distribution held fixed.');
const NIPA = S.nipaFy2025, M0 = res0.macroState;
const ADDED_ADULT_SHARE = S.widAdults['2025'] / P.startingPopulation;
const ADULT_SCALE = S.widAdults['2025'] / (sumW(x => x.adults) + synth.reduce((t, x) => t + 2 * x.households, 0));
const PERSON_SCALE = P.startingPopulation / (sumW(x => x.adults + x.kids) + synth.reduce((t, x) => t + 2 * x.households, 0));
const PERSON_KEYS = new Set(['persons', 'kids', 'u65', 'o65', 'esiP', 'mcaidP', 'mktP', 'ltcP']);
const sh = { comp: NIPA.compensation / NIPA.nationalIncome, prop: NIPA.proprietors / NIPA.nationalIncome, rent: NIPA.rental / NIPA.nationalIncome,
  corp: NIPA.corporateProfits / NIPA.nationalIncome, int: NIPA.netInterest / NIPA.nationalIncome };
sh.prod = 1 - sh.comp - sh.prop - sh.rent - sh.corp - sh.int;
// PSZ B.4.3: 2015 property taxes $415B (residential $166B = 40%), scaled by national income to FY2025.
sh.propTax = 166 / 0.4 / NIPA.nationalIncome2015;
const Y0 = P.startingGdp, cfcShare0 = NIPA.cfc / (NIPA.nationalIncome + NIPA.cfc);
const coreNI0 = Y0 * rows[0].macro.levels.realNationalIncome / rows[0].macro.levels.yPot;
const cfcOther = cfcShare0 * coreNI0 - MI.DEPRECIATION_RATE * M0.K0;
const NNI0 = coreNI0 * (1 - cfcShare0);
const MIX = Object.fromEntries(Object.entries(CB.CBO_REV_MIX_2026).map(([k, v]) => [k, v / Object.values(CB.CBO_REV_MIX_2026).reduce((a, b) => a + b, 0)]));
const DOMESTIC_INTEREST = 2 / 3, LTC = 0.33;
const fplOf = (inc, n) => inc / (15060 + 5380 * Math.max(0, n - 1));          // HHS 2024 guidelines (health.js)
const esiAtFpl = r => r < 1 ? 0.148 : r < 2 ? 0.282 : r < 4 ? 0.577 : 0.803;   // KFF/ACS 2024 (health.js)
const uninsAtFpl = r => r < 2 ? 0.165 : r < 4 ? 0.115 : 0.045;                // KFF/ACS 2024 (health.js)
// Static units: SCF households, then BILL and ELON.
const units = [...scf.map(x => {
  const n = x.adults + x.kids, r = fplOf(x.income, n), old = x.age >= 65, u65 = (old ? 0 : x.adults) + x.kids, o65 = old ? x.adults : 0;
  const esi = x.wageinc > 0 ? esiAtFpl(r) : 0;
  return { src: x, k: x.k, w: x.wgt, adults: x.adults, persons: n, kids: x.kids, u65, o65, wage: Math.max(0, x.wageinc), bizInc: Math.max(0, x.businc),
    bus: Math.max(0, x.bus), eq: Math.max(0, x.eq), kg: Math.max(0, x.kginc), ssret: Math.max(0, x.ssret), fix: Math.max(0, x.fin - x.eq),
    own: Math.max(0, x.houses - x.mrthel), houses: Math.max(0, x.houses), rental: Math.max(0, x.oresre), nonHousing: Math.max(0, x.fin + x.bus + x.oresre + x.nnresre),
    cons: H.consumptionRatio(Math.max(1, x.income)) * Math.max(0, x.income), income: Math.max(0, x.income),
    esiP: u65 * esi, mcaidP: r < 1.38 ? u65 * Math.max(0, 1 - esi - uninsAtFpl(r)) : 0, mktP: r >= 1.38 && r < 4 ? u65 * Math.max(0, 1 - esi - uninsAtFpl(r)) : 0, ltcP: r < 2 ? o65 : 0 };
}), ...synth.map(s => { const d = D.DEMOS[s.k]; return { k: s.k, w: s.households, adults: 2, persons: 2, kids: 0, u65: 2, o65: 0, wage: 0, bizInc: 0,
  bus: s.nw * d.bizPct, eq: s.nw * d.finPct, kg: d.income * TE.SOI_NET_GAIN_SHARE.soi2022[14], ssret: 0, fix: 0, own: 0, houses: 0, rental: 0, nonHousing: s.nw, cons: H.consumptionRatio(d.income) * d.income, income: d.income,
  esiP: 0, mcaidP: 0, mktP: 0, ltcP: 0, synth: true }; })];
const meanWage = Object.fromEntries(D.DEMO_KEYS.map(k => { const xs = units.filter(u => u.k === k && !u.synth); const w = xs.reduce((t, u) => t + u.w, 0); return [k, w > 0 ? xs.reduce((t, u) => t + u.w * u.wage, 0) / w : 0]; }));
const KEY_FIELDS = ['wage', 'bizInc', 'bus', 'eq', 'kg', 'ssret', 'fix', 'own', 'houses', 'rental', 'nonHousing', 'cons', 'income'];
let topScale = 1;
const scaleOf = u => (u.top ? topScale : 1);
// Allocation keys for the taxes on unsold gains and inheritances (U21, U22).
const topEndRev = r => r.topEnd ? r.topEnd.borrowingTax + r.topEnd.exitTax + r.topEnd.trustRealization + r.topEnd.likeKind : 0;
const INH_CLASSES = IN.inheritanceTaxByClass(P);
const inhClassOf = inc => { const i = INH_CLASSES.findIndex(c => inc >= c.lo && inc < c.hi); return i < 0 ? INH_CLASSES.length - 1 : i; };
const inhW = INH_CLASSES.map(() => 0);
for (const u of units) { u.inhClass = inhClassOf(u.income); inhW[u.inhClass] += u.w; }
const inheritKey = u => inhW[u.inhClass] > 0 ? INH_CLASSES[u.inhClass].tax / inhW[u.inhClass] : 0;
const itCache = {}, wefCache = {};
const itRate = (k, y, path) => itCache[`${k}${y}${path}`] ??= (() => { const inc = H.incomeAt(k, y, fx), cl = H.clTaxAt(k, y, fx); return Math.max(0, (path === 'A' ? H.taxAt(k, y, fx) + cl : cl) / inc); })();

// One year, one path: per-unit pre-tax and post-tax income (unit totals, all adults in the unit).
const dinaYear = (y, path) => {
  // Year 0 (current law only): the Year-1 current-law budget and health items scaled to Year-0 output.
  const A = path === 'A', y0 = y === 0, row = rows[Math.max(1, y) - 1], L = row.macro.levels, h = fx.hh[y];
  const Pl = A ? row.priceLevel : L.clNomGdp / L.clRealGdp, s0 = y0 ? Y0 / L.clRealGdp : 1;
  const real = v => v * 1e12 / Pl * s0;                // engine $T nominal -> real Year-0 $
  const clScale = L.clNomGdp / L.nominalGdp, popGrowth = y0 ? 1 : L.nativePop / P.startingPopulation;
  const Y = y0 ? Y0 : A ? L.yPot : L.clYPot;
  const K = y0 ? M0.K0 : (A ? row.macro.capital : row.macro.clCapital) * 1e12 / Pl;
  const cfc = MI.DEPRECIATION_RATE * K + cfcOther * Y / Y0;
  const nni = y0 ? NNI0 : (A ? L.realNationalIncome : L.clRealNationalIncome) - cfc;
  const comp = NNI0 * sh.comp * Y / Y0, mixed = NNI0 * sh.prop * Y / Y0, prod = NNI0 * sh.prod * Y / Y0;
  const capital = nni - comp - mixed - prod, capSh = sh.rent + sh.corp + sh.int;
  const fundOwn = A && y > 0 ? h.fundOwn : 0, workerOwn = A && y > 0 ? h.workerOwn : 0;
  const addedShare = A ? (L.laborPeople - L.nativePop) / L.laborPeople : 0, nAdded = A ? L.pop - L.nativePop : 0;
  // Holdings that change: citizen units and Worker Equity Fund units per unit.
  const us = units.map(u => {
    const ea = u.adults * ADULT_SCALE * popGrowth;
    if (!A || y === 0) return { ...u, ea, cu: 0, wef: 0 };
    if (u.synth) { const n = H.getNW(u.k, y, ALL, fx); return { ...u, ea, cu: n.amcf, wef: n.psuC }; }
    const Lk = layers(u.k, y), wb = wefCache[`${u.k}${y}`] ??= H.wefBalAt(u.k, y, fx);
    return { ...u, ea, cu: Lk.amcf * u.adults / Math.min(D.DEMOS[u.k].hhSz, 2), wef: wb * incRatio(u.src) };
  });
  const ad = A ? addedNW[y] : null;
  const addedUnit = A ? { added: true, w: 1, adults: nAdded * ADDED_ADULT_SHARE, ea: nAdded * ADDED_ADULT_SHARE, persons: nAdded, kids: nAdded * (1 - ADDED_ADULT_SHARE), u65: nAdded, o65: 0,
    wage: 0, bizInc: 0, bus: 0, eq: 0, kg: 0, ssret: 0, fix: 0, own: 0, houses: 0, rental: 0, nonHousing: 0, cons: 0, income: 0,
    esiP: 0, mcaidP: 0, mktP: 0, ltcP: 0, cu: ad.citizenUnits * nAdded, wef: ad.wefUnits * nAdded } : null;
  const all = addedUnit ? [...us, addedUnit] : us;
  const N = all.length, pre = new Float64Array(N), parts = {};
  // Top-0.1% scale on income and wealth keys only; person counts scaled to the population.
  const keyOf = (u, f) => (u[f] ?? 0) * (PERSON_KEYS.has(f) ? (u.added ? 1 : PERSON_SCALE * popGrowth) : scaleOf(u));
  const alloc = (name, amount, f, set = all) => {
    const tot = set.reduce((t, u) => t + u.w * (typeof f === 'function' ? f(u) : keyOf(u, f)), 0);
    const out = new Float64Array(N);
    if (tot > 0) set.forEach(u => { const i = u.i; out[i] = amount * u.w * (typeof f === 'function' ? f(u) : keyOf(u, f)) / tot; });
    parts[name] = amount; out.label = name; return out;
  };
  const pieces = [];
  all.forEach((u, i) => { u.i = i; });
  const natives = all.filter(u => !u.added);
  const add = (arr, s = 1) => { pieces.push({ name: arr.label, arr, s, stage: 'pre' }); for (let i = 0; i < N; i++) pre[i] += s * arr[i]; };
  // Compensation (PSZ codebook flemp; B.3.3 fringe benefits): the added residents' effective-labor
  // share directly; natives by SCF wages, except current-law employer health premiums, which go by
  // employer coverage (the Accord converts them to cash wages, health.js).
  const esiCL = !A ? real(HL.HEALTH_GDP_2024.esiEmployer * HL.clHealthIndex(y) * L.clNomGdp / 1e12) : 0;
  add(alloc('compensationWages', comp * (1 - addedShare) - esiCL, 'wage', natives));
  add(alloc('compensationEmployerHealth', esiCL, 'esiP', natives));
  if (addedUnit) { pre[addedUnit.i] += comp * addedShare; parts.compensationAddedResidents = comp * addedShare; }
  // Proprietors' income (PSZ codebook flmil / fkbus): 70% labor by business income, 30% capital by
  // business assets; the Accord's stake in pass-throughs held through entities (70%, as section 4).
  add(alloc('mixedLabor', 0.7 * mixed, 'bizInc', natives));
  const passFund = 0.3 * mixed * 0.7 * fundOwn;
  add(alloc('mixedCapital', 0.3 * mixed - passFund, 'bus', natives));
  // Corporate profits incl. retained earnings and corporate tax (PSZ B.4.2; codebook fkequ): owners
  // by equity held after the Accord's stakes. Fund stake: citizen units (by units held), private
  // units (by equity), Treasury tranche (government property income, below). Worker trusts:
  // profit-sharing (1/3) by wages, the rest accrues to Worker Equity Fund units by units held.
  const corp = capital * sh.corp / capSh;
  add(alloc('corporateOwners', corp * (1 - fundOwn - workerOwn), 'eq', natives));
  const fundInc = corp * fundOwn + passFund;
  const fe = A ? row.citizenEquity + row.treasuryEquity + row.privateUnitEquity + row.endowmentEquity : 0;
  const cs = fe > 0 ? row.citizenEquity / fe : 0, ps = fe > 0 ? row.privateUnitEquity / fe : 0, ts = 1 - cs - ps;
  add(alloc('fundIncomeCitizenUnits', fundInc * cs, 'cu'));
  add(alloc('fundIncomePrivateUnits', fundInc * ps, 'eq', natives));
  const pf = row.workerDividends > 0 ? row.workerProfitShare / row.workerDividends : 1 / 3;
  const wageTot = Math.max(1, natives.reduce((t, x) => t + x.w * keyOf(x, 'wage'), 0));
  const wagesAll = u => u.added ? comp * addedShare : keyOf(u, 'wage') * (comp * (1 - addedShare) - esiCL) / wageTot;
  add(alloc('workerProfitSharing', corp * workerOwn * pf, wagesAll));
  add(alloc('workerFundUnits', corp * workerOwn * (1 - pf), 'wef'));
  // Rental income of persons (PSZ codebook fkhou): owner-occupied imputed rent to homeowners by home
  // equity, tenant-occupied to landlords by other residential real estate, split by gross values.
  const rentAmt = capital * sh.rent / capSh, ownSh = sumW(x => x.houses) / (sumW(x => x.houses) + sumW(x => x.oresre));
  add(alloc('imputedRentOwners', rentAmt * ownSh, 'own', natives));
  add(alloc('rentalLandlords', rentAmt * (1 - ownSh), 'rental', natives));
  // Net interest (PSZ codebook fkfix): fixed-income holders (financial assets less equity).
  add(alloc('netInterest', capital * sh.int / capSh, 'fix', natives));
  // Production taxes (PSZ B.4.3 property taxes: residential 40% by housing, business 60% by
  // non-housing wealth; B.4.4 and codebook flprl/fkprk: sales and excise taxes by consumption);
  // the Accord's VAT and FAT the same way.
  const propTax = NNI0 * sh.propTax * Y / Y0;
  add(alloc('propertyTaxResidential', 0.4 * propTax, 'houses', natives));
  add(alloc('propertyTaxBusiness', 0.6 * propTax, 'nonHousing', natives));
  const consKey = u => u.added ? addedCons : keyOf(u, 'cons');
  let addedCons = 0;
  if (addedUnit) { const perHh = comp * addedShare / Math.max(1, nAdded / avgHhSz); addedCons = H.consumptionRatio(perHh) * comp * addedShare; }
  add(alloc('salesExciseOther', prod - propTax, consKey));
  const vatFat = A ? real(row.vatGross + row.fatRev) : 0;
  add(alloc('vatFat', vatFat, consKey));
  // Social Security on a distribution basis (PSZ B.6.3): contributions out by wages, benefits in by
  // SCF Social Security and pension income, the surplus by taxes paid and benefits received (50/50).
  // Contributions: the engine's Social Security income (trustees' income rate on taxable payroll,
  // incl. benefit taxation); current law the same less the Accord's additions (payroll fix, employer
  // retirement contributions, Social Security on converted premiums) [U17].
  const itKey = u => u.added ? avgItRate * (comp * addedShare) : itRate(u.k, Math.max(0, y), path) * keyOf(u, 'income');
  const gainsKey = u => keyOf(u, 'eq') + keyOf(u, 'bus');
  const avgItRate = natives.reduce((t, u) => t + u.w * itRate(u.k, y, path) * keyOf(u, 'income'), 0) / natives.reduce((t, u) => t + u.w * keyOf(u, 'income'), 0);
  const ssContrib = A ? real(row.ssIncome) : real((row.ssIncome - row.payrollFix - row.retirementSS - IT.SS_RATE * row.healthConvertedWages) * clScale);
  const ssBen = real(row.ssCost - row.ssImmigrantSpend);
  // Accord contributions beyond payroll-type receipts are Social Security on capital income, collected
  // with the income tax (decided 2026-12-02): deducted by the income-tax key.
  const payGrossA = A ? real(row.payrollTax + row.payrollFix + row.retirementSS) : Infinity;
  const ssWage = Math.min(ssContrib, payGrossA), ssOther = ssContrib - ssWage;
  add(alloc('ssContributions', ssWage, wagesAll), -1);
  add(alloc('ssContributionsCapital', ssOther, itKey), -1);
  add(alloc('ssBenefits', ssBen, 'ssret', natives));

  // Taxes (post-tax; PSZ B.4) and benefits (B.5), needed for the 50/50 keys.
  const taxes = new Float64Array(N), ben = new Float64Array(N), cash = new Float64Array(N), inkind = new Float64Array(N);
  const tAdd = (name, amount, f, set) => { const a = alloc('tax_' + name, amount, f, set); pieces.push({ name: a.label, arr: a, s: -1, stage: 'post' }); for (let i = 0; i < N; i++) taxes[i] += a[i]; };
  const hlth = HL.healthFiscalYear({ yr: Math.max(1, y), p: P, trendNomGdp: 1, immigrantsUnder65: 0 });
  const trend = row.healthFundSpend * 1e12 / hlth.fundSpend;
  if (A) {
    const items = { consumption: row.vatGross + row.fatRev + row.carbonRev + row.stableTaxRev + row.otherTax, propertyOwner: row.lvtCash * row.lvtOwnerOcc / Math.max(1e-12, row.lvtRev),
      propertyBusiness: row.lvtCash * (1 - row.lvtOwnerOcc / Math.max(1e-12, row.lvtRev)), payroll: row.payrollTax + row.payrollFix + row.retirementSS,
      capitalGains: row.capGainsTax, unrealizedGains: row.realizationRev + row.deferredIncomeTax + topEndRev(row), inheritance: row.inheritanceRev,
      income: row.incomeTax + row.retirementRev - row.retirementSS + row.healthContribution + row.publicOptionRev };
    // Post-tax taxes exclude Social Security contributions (deducted in pre-tax income, PSZ B.6.3):
    // the payroll item is net of them; the engine's immigrant revenue factor scales the items to
    // total revenue.
    items.payroll -= ssWage / real(1);
    items.income -= ssOther / real(1);
    const gross = Object.values(items).reduce((a, b) => a + b, 0);
    const f = (row.totalRev - row.healthWageRev - row.healthClawback - row.healthEmployerTransition - ssContrib / real(1)) / gross;
    tAdd('consumption', real(items.consumption * f), consKey);
    tAdd('propertyOwner', real(items.propertyOwner * f), 'houses', natives);
    tAdd('propertyBusiness', real(items.propertyBusiness * f), 'nonHousing', natives);
    tAdd('payroll', real((items.payroll + row.healthEmployerTransition) * f), wagesAll);
    tAdd('capitalGains', real(items.capitalGains * f), 'kg', natives);
    tAdd('unrealizedGains', real(items.unrealizedGains * f), gainsKey, natives);
    tAdd('inheritance', real(items.inheritance * f), inheritKey, natives);
    tAdd('income', real(items.income * f + row.healthWageRev), itKey);
    tAdd('stateClawback', real(row.healthClawback), consKey);
    parts.immigrantRevenueFactor = f;
  } else {
    tAdd('income', real(row.clRev * MIX.individual), itKey);
    tAdd('payroll', Math.max(0, real(row.clRev * MIX.payroll) - ssContrib), wagesAll);
    tAdd('corporate', real(row.clRev * MIX.corporate), 'nonHousing', natives);
    tAdd('other', real(row.clRev * MIX.other), consKey);
    tAdd('stateMedicaid', real(HL.HEALTH_GDP_2024.medicaidState * HL.clHealthIndex(y) * trend * clScale / 1e12), consKey);
  }
  // In-kind health at cost per enrollee (PSZ B.5.1, lump sum by coverage type).
  const bAdd = (name, amount, f, set, arr) => { const a = alloc('benefit_' + name, amount, f, set); pieces.push({ name: a.label, arr: a, s: 1, stage: 'post' }); for (let i = 0; i < N; i++) { ben[i] += a[i]; arr[i] += a[i]; } };
  let healthCounted = 0, fedHealthOutlays = 0, coll = 0;
  {
    const medicare = A ? real(row.medicareBaseline - row.healthMedicareSavings - row.healthMaSavings) : real(row.medicareBaseline * clScale);
    bAdd('medicare', medicare, 'o65', natives, inkind);
    if (A) {
      const fund = real(row.healthFundSpend + row.healthImmigrantSpend - row.healthPaymentSavings - row.healthAdminSavings);
      const ltcAmt = fund * (hlth.fundSpend - hlth.perEnrollee * HL.HEALTH_2024.under65Pop) / hlth.fundSpend;
      bAdd('healthFund', fund - ltcAmt, 'u65', all, inkind);
      bAdd('healthFundLongTermCare', ltcAmt, 'ltcP', natives, inkind);
      healthCounted = medicare + fund;
      const existingFederal = real((HL.HEALTH_GDP_2024.medicaidFederal + HL.HEALTH_GDP_2024.nongroupFederal) * HL.clHealthIndex(y) * trend / 1e12);
      fedHealthOutlays = real(row.medicareBaseline + row.healthNetOutlays) + existingFederal;
      bAdd('prebate', real(row.prebateSpend), 'persons', all, cash);
      bAdd('childcareFamilyLeave', real(row.childcareSpend + row.familyLeaveSpend), 'kids', all, cash);
      coll = real(row.totalOutlays - row.interest - row.prebateSpend - row.childcareSpend - row.familyLeaveSpend) - ssBen - fedHealthOutlays;
    } else {
      const ci = HL.clHealthIndex(y) * trend * clScale / 1e12;
      const mcaid = real(HL.HEALTH_GDP_2024.medicaid * ci), mkt = real(HL.HEALTH_GDP_2024.nongroupFederal * ci);
      bAdd('medicaid', mcaid * (1 - LTC), 'mcaidP', natives, inkind);
      bAdd('medicaidLongTermCare', mcaid * LTC, 'ltcP', natives, inkind);
      bAdd('marketplaceSubsidies', mkt, 'mktP', natives, inkind);
      healthCounted = medicare + mcaid + mkt;
      fedHealthOutlays = medicare + real(HL.HEALTH_GDP_2024.medicaidFederal * ci) + mkt;
      coll = real(row.clRev + row.clDeficit - row.clInterest) - ssBen - fedHealthOutlays;
    }
  }
  // 50/50 key (PSZ B.6.2): half by taxes paid, half by benefits received.
  const T = taxes.reduce((a, b) => a + b, 0), Bn = ben.reduce((a, b) => a + b, 0) + ssBen;
  const ssB = alloc('ssBenefitsKey', ssBen, 'ssret', natives);
  const half = u => (T > 0 ? 0.5 * taxes[u.i] / T : 0) + (Bn > 0 ? 0.5 * (ben[u.i] + ssB[u.i]) / Bn : 0);
  const halfKey = u => half(u) / u.w;
  add(alloc('ssSurplus', ssContrib - ssBen, halfKey));
  // Federal interest (PSZ B.6.2): received by fixed-income holders, deducted 50/50.
  const govInt = real((A ? row.interest : row.clInterest) * DOMESTIC_INTEREST);
  add(alloc('govInterestReceived', govInt, 'fix', natives));
  add(alloc('govInterestDeducted', govInt, halfKey), -1);
  // Treasury tranche income: government property income, 50/50 (PSZ B.6.2, codebook govin).
  add(alloc('treasuryTrancheIncome', fundInc * ts, halfKey));
  // National income deflator: market-price national income over the core's.
  const nid = 1 + vatFat / nni;
  // Factor-cost pre-tax (theory call 2026-12-07): no sales and excise taxes (current-law sales and
  // excise, the VAT and FAT), producer price level.
  const salesArr = pieces.find(q => q.name === 'salesExciseOther').arr, vatArr = pieces.find(q => q.name === 'vatFat').arr;
  const preFactor = new Float64Array(N);
  for (let i = 0; i < N; i++) preFactor[i] = pre[i] - salesArr[i] - vatArr[i];
  for (let i = 0; i < N; i++) pre[i] /= nid;
  // Post-tax: pre-tax less taxes, plus cash and in-kind benefits, collective spending by disposable
  // income (PSZ B.5.2), and the primary balance of the counted items 50/50 (PSZ B.6.2).
  const post = new Float64Array(N);
  const disp = all.map(u => Math.max(0, pre[u.i] - taxes[u.i] / nid + cash[u.i] / nid));
  const collA = alloc('collective', coll, u => disp[u.i] / u.w);
  const primary = T - (cash.reduce((a, b) => a + b, 0) + healthCounted + coll);
  const defA = alloc('primaryBalance', primary, halfKey);
  pieces.push({ name: collA.label, arr: collA, s: 1, stage: 'post' }, { name: defA.label, arr: defA, s: 1, stage: 'post' });
  for (let i = 0; i < N; i++) post[i] = pre[i] + (-taxes[i] + cash[i] + inkind[i] + collA[i] + defA[i]) / nid;
  return { all, pre, preFactor, post, nni, nid, cfc, pieces, parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, typeof v === 'number' && Math.abs(v) > 1e6 ? r2(v / 1e12) : r4(v)])),
    primaryBalanceT: r2(primary / 1e12), engineDeficitT: r2(real(A ? row.deficit - row.interest : row.clDeficit - row.clInterest) / 1e12) };
};
// Group statistics per adult, natives (SCF and BILL/ELON), ranked by the concept's own income.
const dinaStats = (d, arr) => {
  const pts = d.all.filter(u => !u.added).map(u => ({ w: u.w * u.ea, v: arr[u.i] / (u.w * u.ea) })).sort((a, b) => a.v - b.v);
  const Wt = pts.reduce((t, p) => t + p.w, 0), V = pts.reduce((t, p) => t + p.w * p.v, 0);
  const edges = { bottom50: [0, 0.5], p50p80: [0.5, 0.8], p80p99: [0.8, 0.99], top1: [0.99, 1], topPt1: [0.999, 1] };
  const g = Object.fromEntries(Object.keys(edges).map(k => [k, { w: 0, v: 0 }]));
  let cw = 0, median = null;
  for (const p of pts) {
    const lo = cw / Wt; cw += p.w; const hi = cw / Wt;
    if (median == null && hi >= 0.5) median = p.v;
    for (const [k, [a, b]] of Object.entries(edges)) { const ov = Math.max(0, Math.min(hi, b) - Math.max(lo, a)) * Wt; g[k].w += ov; g[k].v += ov * p.v; }
  }
  const addedU = d.all.find(u => u.added), total = arr.reduce((a, b) => a + b, 0);
  return { perAdult: Object.fromEntries(Object.entries(g).map(([k, x]) => [k, r0(x.v / x.w)])), median: r0(median),
    shareOfNativeTotal: Object.fromEntries(Object.entries(g).map(([k, x]) => [k, r4(x.v / V)])),
    addedResidentsPerAdult: addedU ? r0(arr[addedU.i] / addedU.ea) : null, addedResidentsShareOfTotal: addedU ? r4(arr[addedU.i] / total) : 0,
    totalT: r2(total / 1e12), nativeAdultsM: r1(Wt / 1e6) };
};
// Year-0 calibration of the top 0.1% (see above), by bisection on the key scale.
{
  const d0 = dinaYear(0, 'C');
  const pts = d0.all.filter(u => !u.synth).map(u => ({ u, v: d0.pre[u.i] / (u.w * u.adults) })).sort((a, b) => b.v - a.v);
  const Wt = d0.all.reduce((t, u) => t + u.w * u.adults, 0);
  let cw = d0.all.filter(u => u.synth).reduce((t, u) => t + u.w * u.adults, 0);
  for (const p of pts) { if (cw >= 0.001 * Wt) break; units[p.u.i].top = true; cw += p.u.w * p.u.adults; }
  const target = S.widTopPt1['2025'];
  let lo = 0.2, hi = 20;
  for (let it = 0; it < 40; it++) { topScale = (lo + hi) / 2; const d = dinaYear(0, 'C'), s = dinaStats(d, d.pre).shareOfNativeTotal.topPt1; if (s > target) hi = topScale; else lo = topScale; }
}
const dina0 = (() => { const d = dinaYear(0, 'C'); return { pre: dinaStats(d, d.pre), preFactorCost: dinaStats(d, d.preFactor), nniT: r2(d.nni / 1e12) }; })();
const dinaYears = Object.fromEntries(YEARS.map(y => {
  const a = dinaYear(y, 'A'), c = dinaYear(y, 'C');
  const pick = (s1, s2) => ({ accord: s1, currentLaw: s2 });
  return [y, { preTaxFactorCost: pick(dinaStats(a, a.preFactor), dinaStats(c, c.preFactor)), preTax: pick(dinaStats(a, a.pre), dinaStats(c, c.pre)), postTax: pick(dinaStats(a, a.post), dinaStats(c, c.post)),
    reconciliation: { netNationalIncomeT: { accord: r2(a.nni / 1e12), currentLaw: r2(c.nni / 1e12) }, cfcT: { accord: r2(a.cfc / 1e12), currentLaw: r2(c.cfc / 1e12) },
      coreNationalIncomeT: { accord: r2(lv(y).realNationalIncome / 1e12), currentLaw: r2(lv(y).clRealNationalIncome / 1e12) },
      preTaxSumT: { accord: r2(a.pre.reduce((s, v) => s + v, 0) / 1e12), currentLaw: r2(c.pre.reduce((s, v) => s + v, 0) / 1e12) },
      preTaxFactorCostSumT: { accord: r2(a.preFactor.reduce((s, v) => s + v, 0) / 1e12), currentLaw: r2(c.preFactor.reduce((s, v) => s + v, 0) / 1e12) },
      postTaxSumT: { accord: r2(a.post.reduce((s, v) => s + v, 0) / 1e12), currentLaw: r2(c.post.reduce((s, v) => s + v, 0) / 1e12) },
      nationalIncomeDeflatorVsEngine: { accord: r4(a.nid), currentLaw: 1 },
      primaryBalanceAllocatedT: { accord: a.primaryBalanceT, currentLaw: c.primaryBalanceT }, enginePrimaryBalanceT: { accord: -a.engineDeficitT, currentLaw: -c.engineDeficitT } },
    itemsT: { accord: a.parts, currentLaw: c.parts } }];
}));

// DINA items by group: Accord minus current law per adult, groups ranked by pre-tax income on each
// path (the gap in pre-tax and post-tax income, by item category).
const CATS = [['labor', /^(compensation|mixedLabor)/], ['ownCapital', /^(mixedCapital|corporateOwners|fundIncomePrivateUnits|imputedRent|rentalLandlords|netInterest|propertyTax)/],
  ['workerDividendsAndFundUnits', /^worker/], ['citizenUnitIncome', /^fundIncomeCitizenUnits/], ['salesTaxesInPreTax', /^(salesExcise|vatFat)/],
  ['socialSecurity', /^ss/], ['governmentInterestAndTreasuryTranche', /^(govInterest|treasuryTranche)/], ['taxes', /^tax_/],
  ['cashBenefits', /^benefit_(prebate|childcare)/], ['inKindHealth', /^benefit_/], ['collectiveSpending', /^collective/], ['primaryBalance', /^primaryBalance/]];
const catOf = name => CATS.find(([, re]) => re.test(name))?.[0] ?? 'other';
const groupItems = (d, lo, hi) => {
  const pts = d.all.filter(u => !u.added).map(u => ({ u, v: d.pre[u.i] / (u.w * u.ea), w: u.w * u.ea })).sort((a, b) => a.v - b.v);
  const Wt = pts.reduce((t, p) => t + p.w, 0); let cw = 0, gw = 0; const acc = {};
  for (const p of pts) {
    const a = cw / Wt; cw += p.w; const b = cw / Wt, ov = Math.max(0, Math.min(b, hi) - Math.max(a, lo)) * Wt;
    if (ov <= 0) continue; gw += ov;
    for (const pc of d.pieces) { const c = catOf(pc.name); acc[c] = (acc[c] ?? 0) + ov * pc.s * pc.arr[p.u.i] / (p.u.w * p.u.ea) / d.nid; }
  }
  return Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, v / gw]));
};
const dinaItemGaps = Object.fromEntries([1, 10, 35].map(y => {
  const a = dinaYear(y, 'A'), c = dinaYear(y, 'C');
  return [y, Object.fromEntries([['bottom50', 0, 0.5], ['p50p80', 0.5, 0.8], ['top1', 0.99, 1]].map(([g, lo, hi]) => {
    const ga = groupItems(a, lo, hi), gc = groupItems(c, lo, hi);
    return [g, Object.fromEntries(CATS.map(([k]) => [k, r0((ga[k] ?? 0) - (gc[k] ?? 0))]))];
  }))];
}));

// ── Decomposition (a): wage gap ──────────────────────────────────────────────
// Total compensation per hour (household-core.js wage) is (1 - alpha) A k^alpha x channels, k =
// capital per hour, so ln(w_A / w_C) = ln(channels) + alpha ln(k_A / k_C) exactly. Capital follows
// growth-core.js corporateYear: ln K(t+1) = (1 - lambda) ln K(t) + lambda ln target(t) + expected
// growth(t), with ln target = ln kUc + ln(1 - crowding / kUc) and ln kUc = const + (ln A - ln uc) /
// (1 - alpha) + ln(labor). The Accord-current-law gap in ln K is therefore a sum of the gaps in
// those terms carried through the same recursion: labor (target and expected growth), direct deficit
// crowding, and the user cost, which splits (userCost, interest-rate.js, in sequence) into corporate
// tax repeal, the Growth Tax and Equity Excise dilution wedge, and the Treasury rate (deficit). q
// does not enter the capital path (valuation.js prices equity only), so its term is zero. Log points
// x 100; residual = actual minus the sum (rounding of the engine's outputs and the gross-investment floor).
const decompWage = (() => {
  const ALPHA = MI.CAPITAL_ELASTICITY, lam = P.macroAdjustmentSpeed ?? MI.CAPITAL_ADJUSTMENT_SPEED;
  const at = t => {
    const r = rows[t - 1], m = r.macro, L = m.levels, Pc = L.clNomGdp / L.clRealGdp;
    const KA = m.capital * 1e12 / r.priceLevel, KC = m.clCapital * 1e12 / Pc;
    const tgt = (K, gapPct, cPct) => { const e = Math.exp(gapPct / 100); return { lnK: Math.log(K), lnKuc: Math.log(K * (e + cPct / 100)), crowd: Math.log(e / (e + cPct / 100)) }; };
    const a = tgt(KA, m.capitalGapPct, m.crowdedCapitalPctK), c = tgt(KC, m.clCapitalGapPct, m.clCrowdedCapitalPctK);
    const rEA = m.rate.real / 100 + M0.erp, rEC = m.clRate.real / 100 + M0.erp;
    const uC = IR.userCost(rEC, MI.FEDERAL_CORP_TAX_RATE, 0), u1 = IR.userCost(rEC, 0, 0), u2 = IR.userCost(rEC, 0, m.dilutionWedge), uA = IR.userCost(rEA, 0, m.dilutionWedge);
    return { a, c, labA: L.laborPeople * L.hours, labC: L.nativePop, hours: L.hours, added: L.laborPeople / L.nativePop, channels: L.channels,
      uc: { repeal: -Math.log(u1 / uC), wedge: -Math.log(u2 / u1), rate: -Math.log(uA / u2) } };
  };
  const comps = { labor: 0, crowding: 0, repeal: 0, wedge: 0, rate: 0 };
  const out = {};
  let prevLab = { A: null, C: null };
  for (let t = 1; t <= 20; t++) {
    const s = at(t), actual = s.a.lnK - s.c.lnK;
    if ([1, 6, 10, 20].includes(t)) {
      const sum = Object.values(comps).reduce((x, v) => x + v, 0);
      const capPerHour = actual - Math.log(s.labA / s.labC);
      const wageGap = Math.log(core(t).wage.A / core(t).wage.C);
      const pts = v => r2(v * 100);
      out[t] = { wageGapLogPts: pts(wageGap), wageGapPct: r2((core(t).wage.A / core(t).wage.C - 1) * 100),
        outputChannels: pts(Math.log(s.channels)),
        capitalPerHour: pts(ALPHA * capPerHour),
        ofWhichDeficitCrowdingDirect: pts(ALPHA * comps.crowding), ofWhichTreasuryRate: pts(ALPHA * comps.rate),
        ofWhichCorporateTaxRepeal: pts(ALPHA * comps.repeal), ofWhichGrowthTaxAndExciseWedge: pts(ALPHA * comps.wedge), ofWhichQ: 0,
        ofWhichCapitalFollowingLabor: pts(ALPHA * comps.labor), ofWhichHoursAndAddedLabor: pts(-ALPHA * Math.log(s.labA / s.labC)),
        hoursAndAddedLaborSplit: { hours: pts(-ALPHA * Math.log(s.hours)), addedResidentsEffectiveLabor: pts(-ALPHA * Math.log(s.added)) },
        capitalRecursionResidual: pts(ALPHA * (actual - sum)),
        identityResidual: pts(wageGap - Math.log(s.channels) - ALPHA * capPerHour) };
    }
    // Carry the recursion to t + 1.
    const dUcTotal = (s.a.lnKuc - s.c.lnKuc) - Math.log(s.labA / s.labC);
    const ucRaw = s.uc.repeal + s.uc.wedge + s.uc.rate, scale = ucRaw !== 0 ? dUcTotal / (ucRaw / (1 - ALPHA)) : 0;
    const dExp = Math.log(s.labA / s.labC) - (prevLab.A ? Math.log(prevLab.A / prevLab.C) : 0);
    for (const k of Object.keys(comps)) comps[k] *= 1 - lam;
    comps.labor += lam * Math.log(s.labA / s.labC) + dExp;
    comps.crowding += lam * (s.a.crowd - s.c.crowd);
    for (const k of ['repeal', 'wedge', 'rate']) comps[k] += lam * s.uc[k] / (1 - ALPHA) * scale;
    prevLab = { A: s.labA, C: s.labC };
  }
  return out;
})();

// ── Decompositions (b) and (c): net worth by component ──────────────────────
// The same household values as section 4 (nwYear), split into components. Home value: SCF HOUSES
// grown with GDP per person (and the Accord's capital-gains drag); home land: the Accord's owner-
// occupied land-value loss and land-tax credit gain (section 4); other equity: equity and business
// interests after stakes, less the non-owner-occupied land loss; citizen units; Worker Equity Fund
// units; other Accord layers (saving out of tax and prebate changes, worker dividends saved);
// mortgage and other debt (SCF MRTHEL and the rest of DEBT); other (deposits, retirement accounts,
// other real estate, vehicles, ...). Median household: households within one percentile of the
// median on each path [D].
const NW_COMPONENTS = ['homeValue', 'homeLand', 'otherEquity', 'citizenUnits', 'workerFundUnits', 'savedTaxChange', 'savedPrebate', 'savedWorkerDividends', 'mortgageDebt', 'otherDebt', 'other'];
const nwParts = (x, y, A) => {
  const c = core(y), h = fx.hh[y];
  if (!A) return { homeValue: x.houses * c.g.C, homeLand: 0, otherEquity: x.eq * c.price.C + x.bus * c.passPrice.C, citizenUnits: 0, workerFundUnits: 0, savedTaxChange: 0, savedPrebate: 0, savedWorkerDividends: 0,
    mortgageDebt: -x.mrthel * c.g.C, otherDebt: -(x.debt - x.mrthel) * c.g.C, other: (x.nw - x.eq - x.bus - x.houses + x.debt) * c.g.C };
  const dr = drag(x.k, y), own = 1 - h.fundOwn - h.workerOwn, Lk = layers(x.k, y);
  const homeLand = -(h.ownerLandLoss ?? 0) * x.houses / HOUSES_TOTAL + (meanHouses[x.k] > 0 ? Lk.credit * x.houses / meanHouses[x.k] : 0);
  const nonRes = -(h.nonResLandLoss ?? 0) * 0.7 * Math.max(0, x.eq + x.bus) / HOLDINGS_TOTAL;
  return { homeValue: x.houses * c.g.A * dr, homeLand, otherEquity: (x.eq * c.price.A * own + x.bus * c.passPrice.A * (1 - 0.7 * h.fundOwn)) * dr + nonRes,
    citizenUnits: Lk.amcf * x.adults / Math.min(D.DEMOS[x.k].hhSz, 2), workerFundUnits: Lk.psuC * incRatio(x), savedTaxChange: Lk.tax * taxRatio(x), savedPrebate: Lk.pre * incRatio(x), savedWorkerDividends: Lk.psuD * incRatio(x),
    mortgageDebt: -x.mrthel * c.g.A * dr, otherDebt: -(x.debt - x.mrthel) * c.g.A * dr, other: (x.nw - x.eq - x.bus - x.houses + x.debt) * c.g.A * dr };
};
const nwGroupParts = (y, A, lo, hi, byPersona) => {
  const pts = scf.map(x => { const p = nwParts(x, y, A); return { w: x.wgt, k: x.k, own: x.houses > 0 ? 1 : 0, p, v: Object.values(p).reduce((a, b) => a + b, 0) }; })
    .concat(synth.map(s => { const v = H.getNW(s.k, y, A ? ALL : H.BASE_ONLY, fx).total; return { w: s.households, p: { other: v }, v }; }))
    .sort((a, b) => a.v - b.v);
  const Wt = pts.reduce((t, p) => t + p.w, 0); let cw = 0, gw = 0; const acc = Object.fromEntries(NW_COMPONENTS.map(k => [k, 0])); let tot = 0, ownW = 0;
  for (const p of pts) {
    const a = cw / Wt; cw += p.w; const b = cw / Wt, ov = Math.max(0, Math.min(b, hi) - Math.max(a, lo)) * Wt;
    if (ov <= 0) continue; gw += ov; tot += ov * p.v; ownW += ov * (p.own ?? 0);
    for (const k of NW_COMPONENTS) acc[k] += ov * (p.p[k] ?? 0);
    if (byPersona && p.k) { const b = (acc.byPersona ??= {}); b[p.k] ??= { households: 0, value: 0 }; b[p.k].households += ov; b[p.k].value += ov * p.p[byPersona]; }
  }
  if (byPersona) return Object.fromEntries(Object.entries(acc.byPersona).map(([k, v]) => [k, { shareOfGroupHouseholds: r4(v.households / gw), perGroupHousehold: r0(v.value / gw) }]));
  return { total: tot / gw, ...Object.fromEntries(NW_COMPONENTS.map(k => [k, acc[k] / gw])), homeownerSharePct: 100 * ownW / gw };
};
const rowOf = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, r0(v)]));
const diffOf = (a, c) => Object.fromEntries(Object.keys(a).map(k => [k, r0(a[k] - c[k])]));
const decompNetWorth = Object.fromEntries([1, 10].map(y => [y, Object.fromEntries([['bottom50', 0, 0.5], ['median', 0.49, 0.51]].map(([g, lo, hi]) => {
  const a = nwGroupParts(y, true, lo, hi), c = nwGroupParts(y, false, lo, hi);
  return [g, { accord: rowOf(a), currentLaw: rowOf(c), accordMinusCurrentLaw: diffOf(a, c) }];
}))]));
// (c) Bottom-50% net worth per household and the Gini, Accord path, Years 30 to 35, by component;
// the Gini with each component held at its Year-30 value per household (one at a time, each
// household keeping its own Year-35 other components) shows which component moves it.
// P50-P80 net worth gap by component, and the first year the group is at or above current law.
const p5080 = (() => {
  const out = Object.fromEntries([1, 10, 20].map(y => { const a = nwGroupParts(y, true, 0.5, 0.8), c = nwGroupParts(y, false, 0.5, 0.8); return [y, { accord: rowOf(a), currentLaw: rowOf(c), accordMinusCurrentLaw: diffOf(a, c) }]; }));
  const byYear = {};
  for (let y = 1; y <= 35; y++) { const v = nwYear(y); byYear[y] = { accord: v.accord.groupsPerHousehold.p50p80, currentLaw: v.currentLaw.groupsPerHousehold.p50p80 }; }
  const first = Object.keys(byYear).map(Number).find(y => Object.keys(byYear).map(Number).filter(t => t >= y).every(t => byYear[t].accord >= byYear[t].currentLaw)) ?? null;
  return { byComponent: out, firstYearAtOrAboveThereafter: first, perHouseholdByYear: byYear };
})();
const decompNw3035 = (() => {
  const b30 = nwGroupParts(30, true, 0, 0.5), b35 = nwGroupParts(35, true, 0, 0.5);
  const t30 = nwGroupParts(30, true, 0.99, 1), t35 = nwGroupParts(35, true, 0.99, 1);
  const giniWith = hold => {
    const pts = scf.map(x => { const p35 = nwParts(x, 35, true), p30 = hold ? nwParts(x, 30, true) : null; let v = 0; for (const k of NW_COMPONENTS) v += k === hold ? p30[k] : p35[k]; return { w: x.wgt, v }; })
      .concat(synth.map(s => ({ w: s.households, v: H.getNW(s.k, hold ? 35 : 35, ALL, fx).total })));
    return nwStats(pts).gini;
  };
  const g35 = giniWith(null);
  return { bottom50: { year30: rowOf(b30), year35: rowOf(b35), change: diffOf(b35, b30) }, top1: { year30: rowOf(t30), year35: rowOf(t35), change: diffOf(t35, t30) },
    savedTaxChangeByPersona: { year30: nwGroupParts(30, true, 0, 0.5, 'savedTaxChange'), year35: nwGroupParts(35, true, 0, 0.5, 'savedTaxChange') },
    personaTaxLayerPerHousehold: Object.fromEntries(D.DEMO_KEYS.map(k => [k, { 30: r0(layers(k, 30).tax), 35: r0(layers(k, 35).tax) }])),
    gini: { year30: netWorthYears[30].accord.gini, year35: g35, year35WithComponentHeldAtYear30: Object.fromEntries(NW_COMPONENTS.map(k => [k, giniWith(k)])) },
    accordPath: { fundOwn: { 30: r4(fx.hh[30].fundOwn), 35: r4(fx.hh[35].fundOwn) }, workerOwn: { 30: r4(fx.hh[30].workerOwn), 35: r4(fx.hh[35].workerOwn) },
      equityPrice: { 30: r4(core(30).price.A), 35: r4(core(35).price.A) }, gdpPerPerson: { 30: r4(core(30).g.A), 35: r4(core(35).g.A) } } };
})();

// ── Sizing overlay: compensating owner-occupiers for the home land-value loss ─────
// Measured only; nothing here feeds the fiscal engine or changes defaults. Loss per household: the
// Accord's Year-1 home land component (section 4: owner-occupied land-value loss by home value, net
// of the land-tax credit; current law 0), SCF households plus BILL and ELON (persona home layer).
// Groups for incidence: households ranked by current-law Year-1 net worth. Compensation: one-time
// lump sum in Year 1 equal to the loss, capped per household; held as an asset earning the core's
// real Treasury rate (Accord path) from Year 2. Net worth gaps re-rank both paths as section 4 does.
// Writes scripts/output/measures/homeowner-compensation.json.
const compOverlay = (() => {
  const GROUPS_W = [['bottom50', 0, 0.5], ['p50p80', 0.5, 0.8], ['p80p99', 0.8, 0.99], ['top1', 0.99, 1]];
  const hh = [...scf.map(x => ({ w: x.wgt, owner: x.houses > 0, loss: Math.max(0, -nwParts(x, 1, true).homeLand), cl: Object.values(nwParts(x, 1, false)).reduce((a, b) => a + b, 0),
      acc: y => Object.values(nwParts(x, y, true)).reduce((a, b) => a + b, 0), clAt: y => Object.values(nwParts(x, y, false)).reduce((a, b) => a + b, 0) })),
    ...synth.map(s => ({ w: s.households, owner: true, loss: Math.max(0, -H.getNW(s.k, 1, ALL, fx).home), cl: H.getNW(s.k, 1, H.BASE_ONLY, fx).total,
      acc: y => H.getNW(s.k, y, ALL, fx).total, clAt: y => H.getNW(s.k, y, H.BASE_ONLY, fx).total }))];
  // Current-law Year-1 wealth group of each household (fractional at the edges).
  const byCl = [...hh].sort((a, b) => a.cl - b.cl), Wt = byCl.reduce((t, h) => t + h.w, 0);
  let cw = 0;
  for (const h of byCl) { const lo = cw / Wt; cw += h.w; const hi = cw / Wt; h.frac = Object.fromEntries(GROUPS_W.map(([g, a, b]) => [g, Math.max(0, Math.min(hi, b) - Math.max(lo, a)) * Wt / h.w])); }
  const sumG = (g, f) => hh.reduce((t, h) => t + h.w * h.frac[g] * f(h), 0);
  const lossTotal = hh.reduce((t, h) => t + h.w * h.loss, 0);
  const loss = { totalT: r2(lossTotal / 1e12), byGroup: Object.fromEntries(GROUPS_W.map(([g]) => [g, {
    lossPerHousehold: r0(sumG(g, h => h.loss) / sumG(g, () => 1)), lossPerOwnerHousehold: r0(sumG(g, h => h.loss) / Math.max(1, sumG(g, h => h.owner ? 1 : 0))),
    ownerHouseholdsM: r2(sumG(g, h => h.owner ? 1 : 0) / 1e6), householdsM: r2(sumG(g, () => 1) / 1e6), shareOfLoss: r4(sumG(g, h => h.loss) / lossTotal) }])) };
  const gdp1 = lv(1).realGdp;
  const growth = [1, 1]; for (let y = 2; y <= 35; y++) growth[y] = growth[y - 1] * (1 + core(y).realRate.A);
  const statsWith = (y, comp) => {
    const ac = nwStats(hh.map(h => ({ w: h.w, v: h.acc(y) + comp(h) * growth[y] }))), cl = nwStats(hh.map(h => ({ w: h.w, v: h.clAt(y) })));
    return { ac, cl };
  };
  const clByYear = {};
  const scenarios = Object.fromEntries([['cap25K', 25e3], ['cap50K', 50e3], ['cap100K', 100e3], ['uncapped', Infinity]].map(([name, cap]) => {
    const comp = h => Math.min(cap, h.loss);
    const total = hh.reduce((t, h) => t + h.w * comp(h), 0);
    const base = statsWith(1, () => 0), with1 = statsWith(1, comp);
    const gap = (s, g) => r0(s.ac.groupsPerHousehold[g] - s.cl.groupsPerHousehold[g]);
    let first = null; const p5080 = {};
    for (let y = 1; y <= 35; y++) { const s = statsWith(y, comp); p5080[y] = s.ac.groupsPerHousehold.p50p80 - s.cl.groupsPerHousehold.p50p80; }
    for (let y = 1; y <= 35; y++) if (Object.keys(p5080).map(Number).filter(t => t >= y).every(t => p5080[t] >= 0)) { first = y; break; }
    return [name, { costT: r2(total / 1e12), costPctOfYear1Gdp: r2(total / gdp1 * 100),
      shareByGroup: Object.fromEntries(GROUPS_W.map(([g]) => [g, r4(sumG(g, comp) / total)])),
      perHouseholdByGroup: Object.fromEntries(GROUPS_W.map(([g]) => [g, r0(sumG(g, comp) / sumG(g, () => 1))])),
      year1NetWorthGap: Object.fromEntries([...GROUPS_W.map(([g]) => g)].map(g => [g, { without: gap(base, g), with: gap(with1, g) }])),
      year1MedianGap: { without: r0(base.ac.median - base.cl.median), with: r0(with1.ac.median - with1.cl.median) },
      p50p80FirstYearAtOrAboveThereafter: first, p50p80GapByYear: Object.fromEntries([1, 5, 10, 15, 20].map(y => [y, r0(p5080[y])])) }];
  }));
  // Both bases, every cap including none: re-sorted (each path re-ranked each year, as above) and
  // fixed-household (Year-0 net worth groups, section 4 fixedGroups).
  const accY = [], clY = [];
  for (let y = 1; y <= 35; y++) { accY[y] = hh.map(h => h.acc(y)); clY[y] = hh.map(h => h.clAt(y)); }
  const f0 = groupFracs(nw0Points);
  const gapsByBasis = Object.fromEntries([['none', 0], ['cap25K', 25e3], ['cap50K', 50e3], ['cap100K', 100e3], ['uncapped', Infinity]].map(([name, cap]) => {
    const comp = hh.map(h => Math.min(cap, h.loss));
    const resorted = { bottom50: {}, p50p80: {} }, fixed = { bottom50: {}, p50p80: {} };
    for (let y = 1; y <= 35; y++) {
      const ac = nwStats(hh.map((h, i) => ({ w: h.w, v: accY[y][i] + comp[i] * growth[y] }))), cl = nwStats(hh.map((h, i) => ({ w: h.w, v: clY[y][i] })));
      for (const g of ['bottom50', 'p50p80']) {
        resorted[g][y] = ac.groupsPerHousehold[g] - cl.groupsPerHousehold[g];
        let s = 0, t = 0; hh.forEach((h, i) => { const f = h.w * f0[i][g]; s += f * (accY[y][i] + comp[i] * growth[y] - clY[y][i]); t += f; });
        fixed[g][y] = s / t;
      }
    }
    const summary = byYear => Object.fromEntries(['bottom50', 'p50p80'].map(g => [g, { gapByYear: Object.fromEntries([1, 5, 10, 15, 20].map(y => [y, r0(byYear[g][y])])),
      firstYearAtOrAboveThereafter: firstYearThereafter(byYear[g]) }]));
    return [name, { resorted: summary(resorted), fixedHousehold: summary(fixed) }];
  }));
  // Year-0 homeowners (SCF HOUSES > 0; BILL and ELON left out, no SCF head age, income or mortgage),
  // Year-1 home land loss net of the land-tax credit (minus the section 4 home land component, signed),
  // by head age and by loan-to-value after the loss (SCF MRTHEL over the Accord Year-1 home value
  // net of the loss, both grown as in section 4).
  const homeownerIncidence = (() => {
    const c1 = core(1), dr1 = x => drag(x.k, 1);
    const owners = scf.filter(x => x.houses > 0).map(x => {
      const pA = nwParts(x, 1, true), loss = -pA.homeLand, home = pA.homeValue + pA.homeLand, mort = Math.max(0, x.mrthel) * c1.g.A * dr1(x);
      const ltv = mort <= 0 ? null : home > 0 ? mort / home : Infinity;
      return { w: x.wgt, age: x.age, loss, income: x.income, nwCl: Object.values(nwParts(x, 1, false)).reduce((a, b) => a + b, 0), ltv, under: mort > home };
    });
    const median = pts => { const s = pts.filter(p => Number.isFinite(p.v)).sort((a, b) => a.v - b.v), W = s.reduce((t, p) => t + p.w, 0); let cw = 0; for (const p of s) { cw += p.w; if (cw / W >= 0.5) return p.v; } return null; };
    const cell = hs => {
      const W = hs.reduce((t, h) => t + h.w, 0), L = hs.reduce((t, h) => t + h.w * h.loss, 0);
      if (W === 0) return { householdsM: 0 };
      return { householdsM: r2(W / 1e6), meanLossPerHousehold: r0(L / W),
        lossShareOfNetWorth: { ofCellTotal: r4(L / hs.reduce((t, h) => t + h.w * h.nwCl, 0)), medianHousehold: r4(median(hs.filter(h => h.nwCl > 0).map(h => ({ w: h.w, v: h.loss / h.nwCl })))) },
        lossShareOfIncome: { ofCellTotal: r4(L / hs.reduce((t, h) => t + h.w * h.income, 0)), medianHousehold: r4(median(hs.filter(h => h.income > 0).map(h => ({ w: h.w, v: h.loss / h.income })))) },
        shareOwingMoreThanHome: r4(hs.reduce((t, h) => t + (h.under ? h.w : 0), 0) / W) };
    };
    const AGE = [['under35', 0, 35], ['35to54', 35, 55], ['55to64', 55, 65], ['65plus', 65, Infinity]];
    const LTV = [['noMortgage', h => h.ltv == null], ['under60', h => h.ltv != null && h.ltv < 0.6], ['60to80', h => h.ltv >= 0.6 && h.ltv < 0.8], ['80to100', h => h.ltv >= 0.8 && h.ltv <= 1], ['over100', h => h.ltv > 1]];
    return { allOwners: cell(owners),
      byHeadAge: Object.fromEntries(AGE.map(([g, a, b]) => [g, cell(owners.filter(h => h.age >= a && h.age < b))])),
      byLoanToValueAfterLoss: Object.fromEntries(LTV.map(([g, f]) => [g, cell(owners.filter(f))])),
      annualLandTaxBill: null,
      method: 'Year-0 homeowners = SCF households with HOUSES > 0 (BILL and ELON excluded). Loss = Year-1 owner-occupied land-value loss by SCF home value net of the land-tax credit (section 4 home land component, sign flipped; negative = net gain). Net worth = the household\'s current-law Year-1 net worth; income = SCF income (Year 0). ofCellTotal = cell loss over cell net worth or income; medianHousehold = weighted median of the household ratio among households with a positive denominator. Loan-to-value = SCF MRTHEL (primary-residence mortgage and home-equity debt) over home value after the loss, Accord Year 1; bins [0, 0.6), [0.6, 0.8), [0.8, 1], above 1. annualLandTaxBill null: the household layer has a net land-tax bill only per persona (household-model.js lvtNetBr, owners and renters averaged), none per SCF household, so none is derived here.' };
  })();
  return { generated: 'scripts/measures/household-report.mjs (sizing overlay)', note: 'Measured overlay only; not fed back into the fiscal engine. Real Year-0 dollars at the engine price level.',
    year1HomeLandLoss: loss, year1RealGdpT: r2(gdp1 / 1e12), compensation: scenarios, gapsByBasis, homeownerIncidence,
    gapsByBasisMethod: 'Per-household Accord minus current-law net worth gap with compensation min(cap, loss), for bottom50 and p50p80. resorted: each path re-ranked each year (as year1NetWorthGap). fixedHousehold: households kept in their Year-0 net worth group (household-report.json netWorth.fixedGroups), same households on both paths. firstYearAtOrAboveThereafter checks every year 1-35.',
    method: 'Loss = Accord Year-1 home land component (owner-occupied land-value loss by SCF home value net of the land-tax credit), SCF households benchmarked to DFA plus BILL and ELON. Incidence groups by current-law Year-1 net worth. Compensation min(cap, loss) paid in Year 1, held at the core real Treasury rate (Accord path). Gaps re-rank households on each path.' };
})();

const report = {
  generated: 'scripts/measures/household-report.mjs', params: 'BASE_PARAMS, macroCoreOn true, deterministic central case', years: YEARS,
  deflator: 'engine price level (no VAT/FAT pass-through; producer prices), Year 0 = FY2025 dollars',
  wageTest: { result: wageTest, allYears: wageTestAllYears, firstYearAtOrAboveThereafter: firstYearAtOrAbove, groups: wageGroups, addedResidents: wageAdded,
    note: 'Total compensation per hour moves with the core marginal product of labor per native hour; the index is common to every group.' },
  consumptionTax,
  netWorth: { year0: nw0, years: netWorthYears, fixedGroups, transitions, addedResidentsPerPerson: addedNW,
    method: 'SCF 2025 households benchmarked to DFA 2025:Q3 wealth-group counts and net worth; Gini by the Lorenz trapezoid on household-level points, negatives kept; median = weighted 50th percentile household.' },
  dina: { year0: dina0, widPretaxShares2025: S.widPretax['2025'], widTopPt1Share2025: S.widTopPt1['2025'], topPt1KeyScale: r4(topScale), years: dinaYears,
    method: 'Piketty-Saez-Zucman (2018) items and incidence (appendix sections in household-report.mjs); equal-split adults; national income net of depreciation; national income deflator; theory calls 2026-12-07 (Claude interpretation, Brayden may reverse). preTax is the PSZ market-price series (comparable with WID); preTaxFactorCost leaves out sales and excise taxes (incl. VAT and FAT) and is deflated by the producer price level, the headline for the ownership pillars (framework 2.2). State and local taxes and spending other than Medicaid are outside post-tax income (U18; accepted 2026-12-07 for now).' },
  decompositions: { dinaItemGapsPerAdult: dinaItemGaps, wageGap: decompWage, netWorthByComponent: decompNetWorth, netWorthYear30To35: decompNw3035, netWorthP50P80: p5080 },
  unsourced,
};
mkdirSync('scripts/output/measures', { recursive: true });
writeFileSync('scripts/output/measures/household-report.json', JSON.stringify(report, null, 1));
writeFileSync('scripts/output/measures/homeowner-compensation.json', JSON.stringify(compOverlay, null, 1));
console.log('wrote scripts/output/measures/household-report.json');
console.log(JSON.stringify({ wageTest, dina0, dina1: dinaYears[1].reconciliation, topScale }, null, 1));
await server.close();
