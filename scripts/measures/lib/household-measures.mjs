// Household measures as a function (framework.md section 2.1-2.2), shared by
// scripts/measures/household-report.mjs (full report) and scripts/measures/optimize.mjs (the
// measures the search tests and scores). Method, provenance and tags: household-report.mjs header.
// Deterministic; no randomness.
import { readFileSync } from 'node:fs';
import { loadScfHouseholds, HOUSEHOLDS } from '../scf-households.mjs';

export async function loadHouseholdModules(server) {
  const L = p => server.ssrLoadModule(p);
  return { F: await L('/src/lib/fiscal-engine.js'), H: await L('/src/lib/household-model.js'), D: await L('/src/lib/demographics.js'),
    W: await L('/src/lib/worker-equity.js'), HL: await L('/src/lib/health.js'), IT: await L('/src/lib/income-tax.js'), B: await L('/src/lib/brackets.js'),
    MI: await L('/src/lib/macro/inputs.js'), CB: await L('/src/lib/cbo-baseline.js'), IR: await L('/src/lib/macro/interest-rate.js'), TE: await L('/src/lib/top-end.js'),
    HC: await L('/src/lib/macro/homeowner-credit.js'), IN: await L('/src/lib/inheritance.js'), PS: await L('/src/lib/macro/public-sector.js'), LD: await L('/src/lib/land.js'),
    S: JSON.parse(readFileSync('scripts/measures/data/household-sources.json', 'utf8')) };
}

// P: engine params (macroCoreOn true). opts.full (default true): every report section; false: only
// what the optimizer needs (net worth, DINA post-tax by year, the credit's loss measures).
export function householdMeasures(M, P, opts = {}) {
const { F, H, D, W, HL, IT, B, MI, CB, IR, TE, HC, IN, LD, S } = M;
const full = opts.full !== false;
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
const wageGroups = !full ? null : Object.fromEntries(['10th', '20th', '30th', '40th', '50th', '60th', '70th', '80th'].map(pk => {
  const cash0 = S.epi2025.percentiles[pk], { bi, prem, conv } = premiumPerHour0(cash0);
  return [`p${parseInt(pk)}`, { year0: { cashWagePerHour: r2(cash0), employerPremiumPerHour: r2(prem), totalCompPerHour: r2((cash0 + prem) / (1 - otherBen)), irsBracket: bi },
    years: Object.fromEntries(YEARS.map(y => [y, wageRow(cash0, prem, conv, y)])) }];
}));
// Added residents: total compensation per hour = effective units per hour x the Accord's marginal
// product, at the native average (EPI average hourly wage / ECEC wage share of compensation) [D].
const avgComp0 = S.epi2025.average / ecec.wagesShare;
const wageAdded = !full ? null : Object.fromEntries(YEARS.map(y => { const a = added(y), c = core(y);
  return [y, { relativeToNativeAverage: r4(a.rel), totalCompPerHour: r2(avgComp0 * c.wage.A * a.rel), nativeAverageAccord: r2(avgComp0 * c.wage.A), nativeAverageCurrentLaw: r2(avgComp0 * c.wage.C) }]; }));
const wageTest = Object.fromEntries(YEARS.map(y => [y, { accordOverCurrentLawPct: pctDiff(core(y).wage.A, core(y).wage.C),
  atOrAbove: core(y).wage.A >= core(y).wage.C }]));
const allYears = Array.from({ length: 35 }, (_, i) => i + 1);
const wageTestAllYears = allYears.map(y => ({ year: y, pct: pctDiff(core(y).wage.A, core(y).wage.C), atOrAbove: core(y).wage.A >= core(y).wage.C }));
const firstYearAtOrAbove = wageTestAllYears.find((r, i) => wageTestAllYears.slice(i).every(x => x.atOrAbove))?.year ?? null;
// Wage test with coverage (framework.md 2.1, card 5): health coverage at the common value on both
// paths, current law's full employer premium (employer + worker shares) for the worker's bracket,
// grown with current-law premium growth. Current law: cash wage + employer coverage at that value
// - the worker's premium (paid out of cash). Accord: cash wage + Health Fund coverage at the same
// value - the worker's share of the taxes that pay for the Fund = the worker's Accord income tax
// (2,080 hours, single, Social Security employee credit at the bottom rate) x the Fund's share of
// income-tax revenue, so the converted premium is not counted twice.
// Fund's share = (Fund net federal outlays - state payment - employer transition payment) / (income
// tax + capital gains tax + postponed income tax + taxes on converted wages) [D, U25, U26].
U('U25', 'In the wage test with coverage, the Health Fund coverage of a worker is valued at the bracket\'s average current-law employer premium (employer + worker shares), the same value on both paths; the Fund\'s added coverage of workers without employer coverage is not credited.');
U('U26', 'The Fund\'s share of income-tax revenue = (Fund net federal outlays - state payment - employer transition payment) / (ordinary income tax + capital gains tax + postponed income tax + taxes on converted wages, which include their Social Security contribution); the worker\'s income tax is on 2,080 hours at the group\'s Accord cash wage, single, with EPI 2025 dollars read as schedule dollars.');
const fundShare = y => { const r = rows[y - 1];
  const cost = r.healthNetOutlays - r.healthClawback - r.healthEmployerTransition;
  const itRev = r.incomeTax + r.capGainsTax + (r.deferredIncomeTax ?? 0) + r.healthWageRev;
  return P.healthSupplementOn && itRev > 0 ? Math.max(0, Math.min(1, cost / itRev)) : 0; };
const ssBottomRate = (fx.incomeTaxBrackets?.[0]?.[1]) ?? Math.max(fx.incomeTaxLow ?? 0, fx.incomeTaxFloorRate ?? 0);
const workerIncomeTaxPerHour = (cashPerHour, y) => { const pay = cashPerHour * 2080, w = fx.hh[y].gdpPerCapIdx ?? 1;
  const contrib = fx.ssEmployeeDeductOn ? 0.062 * Math.min(pay, IT.SS_CAP_SNAPSHOT * w) : 0;
  const t = fx.ssEmployeeRelief === 'deduction' ? H.accordIncomeTax(pay - contrib, 1, fx, y) : Math.max(0, H.accordIncomeTax(pay, 1, fx, y) - ssBottomRate * contrib);
  return t / 2080; };
const coverageRow = (g, y) => {
  const { bi, cash0 } = g, ep = HL.employerContributionPerFiler(bi), wp = HL.workerPremiumPerFiler(bi);
  const perHour = 1 / IT.earnersPerFiler(B.BRACKETS[bi].jFrac) / (2080 * W.PARTTIME_FTE[bi]);
  const x = wageRow(cash0, ep * perHour, HL.convertedWagePerFiler(bi, folded) / ep, y);
  const common = (ep + wp) * perHour * premGrowth(y, 'C'), workerPremC = wp * perHour * premGrowth(y, 'C');
  const cashA = x.cashWagePerHour.accord, cashC = x.cashWagePerHour.currentLaw;
  const fundTax = workerIncomeTaxPerHour(cashA, y) * fundShare(y);
  const A = cashA + common - fundTax, C = cashC + common - workerPremC;
  return { A, C, common, fundTax, workerPremC, cashA, cashC, totalA: x.totalCompPerHour.accord, totalC: x.totalCompPerHour.currentLaw };
};
const covGroups = ['10th', '20th', '30th', '40th', '50th', '60th', '70th', '80th'].map(pk => { const cash0 = S.epi2025.percentiles[pk];
  return { key: `p${parseInt(pk)}`, cash0, bi: H.bracketOf(cash0 * 2080) }; });
const covAll = !full ? null : allYears.map(y => { const xs = covGroups.map(g => coverageRow(g, y)), sum = f => xs.reduce((t, x) => t + f(x), 0);
  return { year: y, fundShareOfIncomeTax: r4(fundShare(y)), withCoveragePct: pctDiff(sum(x => x.A), sum(x => x.C)), atOrAbove: sum(x => x.A) >= sum(x => x.C),
    cashPayPct: pctDiff(sum(x => x.cashA), sum(x => x.cashC)), totalCompPct: pctDiff(sum(x => x.totalA), sum(x => x.totalC)),
    byGroup: Object.fromEntries(covGroups.map((g, i) => [g.key, { accord: r2(xs[i].A), currentLaw: r2(xs[i].C), pct: pctDiff(xs[i].A, xs[i].C),
      commonValue: r2(xs[i].common), fundTax: r2(xs[i].fundTax), workerPremiumCurrentLaw: r2(xs[i].workerPremC) }])) }; });
const firstFrom = (list, ok) => list.find((r, i) => list.slice(i).every(ok))?.year ?? null;
const wageTestWithCoverage = !full ? null : { allYears: covAll,
  firstYearAtOrAboveThereafter: firstFrom(covAll, r => r.atOrAbove),
  firstYearAtOrAboveByGroup: Object.fromEntries(covGroups.map(g => [g.key, firstFrom(covAll, r => r.byGroup[g.key].accord >= r.byGroup[g.key].currentLaw)])),
  cashPayFirstYearAtOrAbove: firstFrom(covAll, r => r.cashPayPct >= 0) };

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
const consumptionTax = !full ? null : Object.fromEntries(YEARS.map(y => {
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
const { scf, synth } = loadScfHouseholds(D, S);
const layerCache = {};
const layers = (k, y) => (layerCache[`${k}${y}`] ??= (() => { const n = H.getNW(k, y, ALL, fx); return { rest: n.total - n.base - n.land - n.amcf, amcf: n.amcf, psuC: n.psuC, tax: n.tax, pre: n.pre, psuD: n.psuD, credit: H.landCreditNetWorth(k, y, fx) }; })());
const synthHoldings = synth.reduce((t, x) => t + x.households * x.nw * (D.DEMOS[x.k].finPct + D.DEMOS[x.k].bizPct), 0);
const sumW = f => scf.reduce((t, x) => t + x.wgt * f(x), 0);
const HOUSES_TOTAL = sumW(x => x.houses), HOLDINGS_TOTAL = sumW(x => Math.max(0, x.eq + x.bus)) + synthHoldings;
const meanHouses = Object.fromEntries(D.DEMO_KEYS.map(k => { const xs = scf.filter(x => x.k === k); const w = xs.reduce((t, x) => t + x.wgt, 0); return [k, w > 0 ? xs.reduce((t, x) => t + x.wgt * x.houses, 0) / w : 0]; }));
const meanIncome = Object.fromEntries(D.DEMO_KEYS.map(k => { const xs = scf.filter(x => x.k === k); const w = xs.reduce((t, x) => t + x.wgt, 0); return [k, w > 0 ? xs.reduce((t, x) => t + x.wgt * Math.max(0, x.income), 0) / w : 0]; }));
const incRatio = x => meanIncome[x.k] > 0 ? Math.max(0, x.income) / meanIncome[x.k] : 1;
// Homeowner credit (ruled card 1, 2026-12-09; engine src/lib/macro/homeowner-credit.js). The unused
// balance counts as an asset of the owner household: its cell's present value at the end of the year
// of the payments still to come (credit on bills and cash to 65+ sellers), at the Accord's market
// Treasury rate (homeowner-credit.js creditValues), scaled by the household's own Year-1 balance over
// the cell's, real at the engine price level. The cell's later payments follow its expected path,
// so the value takes off the chance of a lapse at a sale without a purchase or at a death without a
// spouse (AHS 2023 and CDC 2023 rates, data/owner-mobility.json) and counts the cash paid to sellers
// 65 and over. The same present value, summed, is the public liability (public-sector.js). SCF owner
// households only (BILL and ELON are outside the credit's cells, U23). Under a targeted variant
// (params.homeownerCreditTarget) each household's balance follows its own Year-0 net worth
// (homeowner-credit.js householdGrant) and its sub-cell (creditSubKey).
U('U23', 'Homeowner credit: BILL and ELON (799 households) get no credit; within a credit cell (head age band, couple, home value bin, persona, and under a targeted variant the eligibility sub-cell) the unused balance is valued in proportion to the household\'s own Year-1 balance.');
const HCS = res0.macroState.homeownerCredit ?? null;
const creditPv = HCS ? HC.creditValues(HCS, [null, ...rows.map(r => r.macro.levels.rateMarket)]) : null;
const CREDIT_LINES = HC.CREDIT_CELLS.targeting.wealthLines;
// Each SCF owner household's balance, principal paydown and sub-cell, from the engine's state
// (homeowner-credit.js householdCredits; CELLS.households is in this same order). principal0: the
// principal paid at enactment in Year-0 dollars of mortgage (over the engine's homeIdx), which lowers
// the household's mortgage from then on, scaled like the mortgage (section 4).
{
  const owners = scf.filter(x => x.houses > 0);
  for (const x of scf) { x.creditCell = -1; x.creditB0 = 0; x.creditB = 0; x.creditPrincipal = 0; x.creditRelief = 0; x.principal0 = 0; x.credit = null; x.creditIdx = -1; }
  if (HCS) {
    if (owners.length !== HC.CREDIT_HOUSEHOLDS.length) throw new Error('owner households differ from the credit records: rerun scripts/measures/homeowner-credit-cells.mjs');
    owners.forEach((x, i) => {
      if (Math.abs(HC.CREDIT_HOUSEHOLDS[i][3] - x.houses) > 1) throw new Error('owner household order differs from the credit records: rerun scripts/measures/homeowner-credit-cells.mjs');
      const h = HCS.householdCredits[i];
      x.credit = h; x.creditIdx = i; x.creditCell = HCS.householdSubCell[i]; x.creditB0 = h.b0; x.creditB = h.b; x.creditPrincipal = h.principal; x.creditRelief = h.relief; x.principal0 = (h.principal + h.relief) / HCS.homeIdx;
    });
  }
}
// Share of a sub-cell's balance (after the principal) that is the household's own.
const creditShareOf = x => x.creditCell >= 0 && HCS.cells[x.creditCell].b0 > 0 ? x.creditB / HCS.cells[x.creditCell].b0 : 0;
const creditValueOf = (x, y) => creditPv && y >= 1 && x.creditCell >= 0 ? creditPv[y][x.creditCell] * creditShareOf(x) / rows[y - 1].priceLevel : 0;
// Credit paid to the household in year y (bills and cash; nominal $).
const creditPaidOf = (x, y) => HCS && x.creditCell >= 0 ? HCS.hist[y].paid[x.creditCell] * creditShareOf(x) : 0;
// Principal paid at enactment, real Year-1 $ as section 4 carries the mortgage it pays down.
const principalReal1 = x => x.principal0 * core(1).g.A * drag(x.k, 1);
// The credit's value to the household at enactment (real Year-1 $): principal paid, the Year-1
// payment and the present value at the end of Year 1 of the rest.
const creditAtEnactment = x => principalReal1(x) + creditPaidOf(x, 1) / rows[0].priceLevel + creditValueOf(x, 1);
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
  return (L.rest - L.tax) * incRatio(x) + L.tax * taxRatio(x) + L.amcf * x.adults / Math.min(D.DEMOS[x.k].hhSz, 2) + land + creditValueOf(x, y);
};
const drag = (k, y) => Math.pow(1 - (D.DEMOS[k].nwG - H.computeAccordNWG(k)), y);
// Mortgages amortize on both paths (U30 fix, 2026-12-10): each SCF household's first, second and third
// mortgages on the primary residence (SCF 2025 full public file X805/X802/X806/X816, matched on Y1;
// scripts/measures/scf-mortgage-terms.py) give the share of MRTHEL that amortizes, its balance-weighted
// rate and remaining years. That share pays down on its nominal schedule, deflated by each path's
// price level; the rest (home-equity lines, loans without a usable term) keeps the earlier convention,
// growing with GDP per person. The Accord's principal paydown and relief at enactment come off both
// parts in proportion and the amortizing part keeps its remaining term [D].
const MORT_TERMS = JSON.parse(readFileSync('scripts/measures/data/scf-mortgage-terms.json', 'utf8')).rows;
const amortLeft = (r, n, t) => t >= n ? 0 : r > 0 ? (Math.pow(1 + r, n) - Math.pow(1 + r, t)) / (Math.pow(1 + r, n) - 1) : 1 - t / n;
const pathPrice = (y, A) => y < 1 ? 1 : A ? rows[y - 1].priceLevel : lv(y).clNomGdp / lv(y).clRealGdp;
// Primary-residence mortgage in year y, real Year-0 $ (positive), on the Accord (A) or current law.
const mortgageAt = (x, y, A) => {
  if (!(x.mrthel > 0)) return 0;
  const [sh, r, n] = MORT_TERMS[x.row] ?? [0, 0, 0], m0 = Math.max(0, x.mrthel - (A ? x.principal0 : 0));
  const grow = y < 1 ? 1 : A ? core(y).g.A * drag(x.k, y) : core(y).g.C;
  return sh * m0 * amortLeft(r, n, y) / pathPrice(y, A) + (1 - sh) * m0 * grow;
};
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
    const other = x.nw - x.eq - x.bus + x.mrthel;
    cl.push({ w: x.wgt, v: x.eq * c.price.C + x.bus * c.passPrice.C + other * c.g.C - mortgageAt(x, y, false) });
    ac.push({ w: x.wgt, v: (x.eq * c.price.A * own + x.bus * c.passPrice.A * (1 - 0.7 * h.fundOwn) + other * c.g.A) * drag(x.k, y) - mortgageAt(x, y, true) + householdLayers(x, y) });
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
const fixedGroups = !full ? null : (() => {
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
const transitions = !full ? null : (() => {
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
// units per resident, U1), per added resident; no other saving and no wealth on arrival [U7]. Under the
// spare-cash election the units grow net of the cash paid out (core electedCashYield), which, with no
// saving out of income, is spent.
U('U7', 'Added residents arrive with no wealth and hold only citizen units and Worker Equity Fund units (no saving out of income).');
const addedNW = (() => {
  let units = 0, wef = 0; const out = {};
  for (let y = 1; y <= 35; y++) {
    const c = core(y), h = fx.hh[y], { n } = added(y), liq = 0.375 * (0.5 + 0.5 * Math.exp(-y / 15));
    units = units * (1 + c.unitReturn - (c.electedCashYield ?? 0)) + n * H.amcfG(y, fx) * (1 - liq);
    wef = wef * (h.wefPrice / fx.hh[y - 1].wefPrice) + n * h.wefAccrual / (lv(y).pop);
    out[y] = { perResident: r0(n > 0 ? (units + wef) / n : 0), citizenUnits: r0(n > 0 ? units / n : 0), wefUnits: r0(n > 0 ? wef / n : 0), addedResidentsM: r2(n / 1e6) };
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
U('U24', 'Health coverage at the common value (Accord post-tax income): people uninsured under current law at current law\'s cost of the package for a newly insured person (health.js newCoverage, 0.85 of an insured person\'s use); added residents at current law\'s mean per insured person under 65; nongroup coverage at the full nongroup premium shared over marketplace and other non-employer insured people above 138% of poverty; the Fund\'s care that current-law coverage lacks (cost sharing it absorbs, induced use) at the Fund\'s cost, spread evenly per person under 65 (natives and added residents), per Medicaid long-term-care person and per person 65+.');
const NIPA = S.nipaFy2025, M0 = res0.macroState;
const ADDED_ADULT_SHARE = S.widAdults['2025'] / P.startingPopulation;
const ADULT_SCALE = S.widAdults['2025'] / (sumW(x => x.adults) + synth.reduce((t, x) => t + 2 * x.households, 0));
const PERSON_SCALE = P.startingPopulation / (sumW(x => x.adults + x.kids) + synth.reduce((t, x) => t + 2 * x.households, 0));
const PERSON_KEYS = new Set(['persons', 'kids', 'u65', 'o65', 'esiP', 'mcaidP', 'mktP', 'ltcP', 'uninsP', 'otherP']);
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
    esiP: u65 * esi, mcaidP: r < 1.38 ? u65 * Math.max(0, 1 - esi - uninsAtFpl(r)) : 0, mktP: r >= 1.38 && r < 4 ? u65 * Math.max(0, 1 - esi - uninsAtFpl(r)) : 0, ltcP: r < 2 ? o65 : 0,
    uninsP: u65 * Math.min(uninsAtFpl(r), 1 - esi), otherP: r >= 4 ? u65 * Math.max(0, 1 - esi - uninsAtFpl(r)) : 0 };
}), ...synth.map(s => { const d = D.DEMOS[s.k]; return { k: s.k, w: s.households, adults: 2, persons: 2, kids: 0, u65: 2, o65: 0, wage: 0, bizInc: 0,
  bus: s.nw * d.bizPct, eq: s.nw * d.finPct, kg: d.income * TE.SOI_NET_GAIN_SHARE.soi2022[14], ssret: 0, fix: 0, own: 0, houses: 0, rental: 0, nonHousing: s.nw, cons: H.consumptionRatio(d.income) * d.income, income: d.income,
  esiP: 0, mcaidP: 0, mktP: 0, ltcP: 0, uninsP: 0, otherP: 0, synth: true }; })];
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
    esiP: 0, mcaidP: 0, mktP: 0, ltcP: 0, uninsP: 0, otherP: 0, cu: ad.citizenUnits * nAdded, wef: ad.wefUnits * nAdded } : null;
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
  // Accrual: this is all of the citizen units' fund income, so the cash citizens elect to take under
  // the spare-cash election (fiscal-engine.js macroSpareCashElection) is inside it, not added again.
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
    // The homeowner credit (bills and 65+ payouts) comes off the owner-occupied land tax only.
    const hcPaid = row.homeownerCredit ? row.homeownerCredit.onBills + row.homeownerCredit.cash : 0, lvtGross = row.lvtCash + hcPaid;
    const items = { consumption: row.vatGross + row.fatRev + row.carbonRev + row.stableTaxRev + row.otherTax, propertyOwner: lvtGross * row.lvtOwnerOcc / Math.max(1e-12, row.lvtRev) - hcPaid,
      propertyBusiness: lvtGross * (1 - row.lvtOwnerOcc / Math.max(1e-12, row.lvtRev)), payroll: row.payrollTax + row.payrollFix + row.retirementSS,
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
    tAdd('stateMedicaid', real(HL.HEALTH_GDP_2024.medicaidState * HL.clHealthIndex(y) * trend * (L.clNomGdp / L.clRealGdp) / (L.nominalGdp / L.realGdp) / 1e12), consKey);
  }
  // In-kind health (PSZ B.5.1, lump sum by coverage type). Current law: at cost per enrollee, the
  // part enrollees do not pay themselves (employer premiums in compensation, Medicaid, marketplace
  // subsidies, Medicare net outlays). Accord, headline (ruled card 5, 2026-12-09): one common value
  // on both paths, current law's full cost of the same coverage per covered person by the person's
  // current-law coverage type (employer coverage at the employer and worker premium, Medicaid,
  // nongroup coverage at its full premium, Medicare at net outlays plus the premiums the Fund takes
  // over, long-term care at Medicaid's share), so delivering the same care for less shows as a gain
  // through lower taxes; people uninsured under current law at its cost of the package for a newly
  // insured person, added residents at current law's age-weighted cost per insured person under 65 (U24); care the
  // Fund provides that current-law coverage lacks at the Fund's cost (2026-12-09).
  // Enrollees pay no premiums under the Accord, so the full value is counted there. The at-cost
  // Accord valuation (the Fund's spending by coverage) is kept beside it as postTaxAtCost. The budget
  // identity (primary balance) uses the at-cost amounts, so the common value's excess over cost sits
  // outside national income (reconciliation healthCommonValueAboveCostT).
  const bAdd = (name, amount, f, set, arr) => { const a = alloc('benefit_' + name, amount, f, set); pieces.push({ name: a.label, arr: a, s: 1, stage: 'post' }); for (let i = 0; i < N; i++) { ben[i] += a[i]; arr[i] += a[i]; } };
  let healthCounted = 0, fedHealthOutlays = 0, coll = 0, healthCommon = 0, healthBridge = null;
  const inkindCost = A ? new Float64Array(N) : inkind, commonPieces = [];
  {
    // Current-law health dollars: the engine sizes health on current law's real trend at the
    // Accord's price level (trend, the Fund's nominal base), so current law's own dollars are
    // trend x current law's price level over the Accord's (hs), Medicare at CBO's share of that
    // (health.js medicareGdp), as current law's budget has them (fiscal-engine.js clRigidNom).
    // (Corrected 2026-12-09: these lines used the ratio of the two paths' nominal GDP, which shrank
    // current law's health by the Accord's output level, about a third by Year 35.)
    const PlA = L.nominalGdp / L.realGdp, PlC = L.clNomGdp / L.clRealGdp, hs = PlC / PlA, g = HL.HEALTH_GDP_2024;
    const medicareCl = HL.medicareGdp(2025 + Math.max(1, y)) * trend * hs / 1e12;
    const medicare = A ? real(row.medicareBaseline - row.healthMedicareSavings - row.healthMaSavings) : real(medicareCl);
    bAdd('medicare', medicare, 'o65', natives, inkindCost);
    if (A) {
      const fund = real(row.healthFundSpend + row.healthImmigrantSpend - row.healthPaymentSavings - row.healthAdminSavings);
      // The Fund's payment-level and administrative savings per dollar of its gross spending (the
      // Accord's cost of a dollar of care it buys).
      const keep = 1 - (row.healthPaymentSavings + row.healthAdminSavings) / (row.healthFundSpend + row.healthImmigrantSpend);
      // Long-term care is the Medicaid share of the natives' package; added residents' care has none
      // (health.js perEnrollee). (Corrected 2026-12-09: the share was taken of the Fund including
      // added residents' care.)
      const immigrantAtCost = real(row.healthImmigrantSpend) * keep;
      const ltcAmt = (fund - immigrantAtCost) * (hlth.fundSpend - hlth.perEnrollee * HL.HEALTH_2024.under65Pop) / hlth.fundSpend;
      bAdd('healthFund', fund - ltcAmt, 'u65', all, inkindCost);
      bAdd('healthFundLongTermCare', ltcAmt, 'ltcP', natives, inkindCost);
      // Medicare enrollees' premiums and package cost sharing, paid by the Fund (health.js
      // medicareTerms). (Corrected 2026-12-09: paid in the engine but left out of in-kind health, so
      // they fell into the primary balance.)
      const terms = real(hlth.medicareTerms * trend / 1e12);
      bAdd('healthFundMedicareTerms', terms, 'o65', natives, inkindCost);
      healthCounted = medicare + fund + terms;
      const existingFederal = real((HL.HEALTH_GDP_2024.medicaidFederal + HL.HEALTH_GDP_2024.nongroupFederal) * HL.clHealthIndex(y) * trend / 1e12);
      fedHealthOutlays = real(row.medicareBaseline + row.healthNetOutlays) + existingFederal;
      bAdd('prebate', real(row.prebateSpend), 'persons', all, cash);
      bAdd('childcareFamilyLeave', real(row.childcareSpend + row.familyLeaveSpend), 'kids', all, cash);
      // The homeowner credit's principal paydown (Year 1) is a capital transfer, not collective
      // consumption; it stays in the primary balance.
      coll = real(row.totalOutlays - row.interest - row.prebateSpend - row.childcareSpend - row.familyLeaveSpend - (row.homeownerCredit?.principal ?? 0)) - ssBen - fedHealthOutlays;
      // Common value: current law's dollars of each coverage type, real at current law's price
      // level, given to the same people (keys) on the Accord path. Care the Fund provides that
      // current-law coverage does not (cost sharing it absorbs under and over 65, and the induced
      // use of the package) is valued at its cost under the Accord (2026-12-09), for natives and
      // added residents alike.
      const realCL = v => v * 1e12 / PlC, ciC = HL.clHealthIndex(y) * trend * hs / 1e12;
      const premiums = P.healthMedicareTermsOn ? g.medicare65Premiums * HL.medicareGdp(2025 + y) / HL.medicareGdp(2024) * trend * hs / 1e12 : 0;
      const keyTot = f => natives.reduce((t, u) => t + u.w * (typeof f === 'function' ? f(u) : keyOf(u, f)), 0);
      const nongroupKey = u => keyOf(u, 'mktP') + keyOf(u, 'otherP');
      const types = [['commonEmployer', realCL(g.esiTotal * ciC), 'esiP'], ['commonMedicaid', realCL(g.medicaid * ciC) * (1 - LTC), 'mcaidP'],
        ['commonNongroup', realCL(g.nongroup * ciC), nongroupKey], ['commonMedicaidLongTermCare', realCL(g.medicaid * ciC) * LTC, 'ltcP'],
        ['commonMedicare', realCL(medicareCl + premiums), 'o65']];
      const insuredU65 = keyTot('esiP') + keyTot('mcaidP') + keyTot(nongroupKey);
      const perInsuredU65 = (types[0][1] + types[1][1] + types[2][1]) / insuredU65;
      const perUninsured = realCL(g.newCoverage * ciC) / (HL.HEALTH_2024.lawfulUninsured * popGrowth);
      for (const [name, amt, key] of types) commonPieces.push(alloc(name, amt, key, natives));
      commonPieces.push(alloc('commonUninsured', perUninsured * keyTot('uninsP'), 'uninsP', natives));
      // Added residents at current law's cost per insured person under 65, age-weighted as the Fund's
      // spending on them is (fiscal-engine.js IMMIGRANT_HEALTH_WEIGHT, through healthFiscalYear's
      // immigrantsUnder65): the engine's added-resident spending over its cost per under-65 person
      // gives the age-weighted count (2026-12-09 fix; P.healthAddedResidentValue 'mean' restores the
      // earlier count of all added residents at the under-65 mean).
      const nAddedCost = P.healthAddedResidentValue === 'mean' ? nAdded
        : hlth.perEnrollee > 0 && row.healthImmigrantSpend > 0 ? row.healthImmigrantSpend * 1e12 / (hlth.perEnrollee * trend * (P.healthImmigrantAgeFactor ?? 1)) : 0;
      parts.addedResidentsAgeWeighted = nAddedCost; parts.addedResidentsAll = nAdded;
      if (addedUnit) { const a = new Float64Array(N); a[addedUnit.i] = perInsuredU65 * nAddedCost; a.label = 'commonAddedResidents'; parts.commonAddedResidents = perInsuredU65 * nAddedCost; commonPieces.push(a); }
      const extrasU65 = real(hlth.extrasUnder65 * trend / 1e12) * keep, extrasLtc = real(hlth.extrasLongTermCare * trend / 1e12) * keep;
      const extrasPerU65 = extrasU65 / keyTot('u65'), extras65 = real(hlth.medicareOopAbsorbed * trend / 1e12);
      commonPieces.push(alloc('commonFundAddedCareUnder65', extrasU65, 'u65', natives), alloc('commonFundAddedCareLongTermCare', extrasLtc, 'ltcP', natives),
        alloc('commonFundMedicareCostSharing', extras65, 'o65', natives));
      if (addedUnit) { const a = new Float64Array(N); a[addedUnit.i] = extrasPerU65 * nAddedCost; a.label = 'commonFundAddedCareAddedResidents'; parts.commonFundAddedCareAddedResidents = extrasPerU65 * nAddedCost; commonPieces.push(a); }
      for (const a of commonPieces) for (let i = 0; i < N; i++) inkind[i] += a[i];
      const tot = label => commonPieces.filter(a => a.label === label).reduce((t, a) => t + a.reduce((x, v) => x + v, 0), 0);
      healthCommon = commonPieces.reduce((t, a) => t + a.reduce((x, v) => x + v, 0), 0);
      parts.commonPerInsuredUnder65 = perInsuredU65; parts.commonPerUninsured = perUninsured;
      // Common value less the Fund at cost, by component (real Year-0 $): Medicare (Accord Medicare
      // per enrollee follows Accord-created GDP, fiscal-engine.js spendMult; the cap and Medicare
      // Advantage savings; premiums and cost sharing); under 65 natives' covered package (the growth
      // cap and the payment and administrative savings; uninsured counted on SCF keys); long-term
      // care; added residents (current law's cost per insured person times all added residents
      // against the Fund's spending on them); the Fund's added care (zero by construction).
      const atU65Natives = (fund - immigrantAtCost) - ltcAmt - extrasU65;
      const commonU65Natives = tot('commonEmployer') + tot('commonMedicaid') + tot('commonNongroup') + tot('commonUninsured');
      healthBridge = {
        medicare65: { common: tot('commonMedicare') + extras65, atCost: medicare + terms },
        under65NativesPackage: { common: commonU65Natives, atCost: atU65Natives },
        longTermCare: { common: tot('commonMedicaidLongTermCare') + extrasLtc, atCost: ltcAmt },
        addedResidents: { common: tot('commonAddedResidents') + tot('commonFundAddedCareAddedResidents'), atCost: immigrantAtCost },
        fundAddedCare: { common: extrasU65, atCost: extrasU65 },
        memo: { fundSavingsShareOfGross: 1 - keep, medicareAboveCurrentLawPerEnrolleeCost: real(row.medicareBaseline) - realCL(medicareCl), medicareCapAndAdvantageSavings: real(row.healthMedicareSavings + row.healthMaSavings),
          medicarePremiumsAndCostSharingAtCost: terms, fundAddedCareMedicareCostSharing: extras65, fundAddedCareLongTermCare: extrasLtc },
      };
    } else {
      const ci = HL.clHealthIndex(y) * trend * hs / 1e12;
      const mcaid = real(g.medicaid * ci), mkt = real(g.nongroupFederal * ci);
      bAdd('medicaid', mcaid * (1 - LTC), 'mcaidP', natives, inkind);
      bAdd('medicaidLongTermCare', mcaid * LTC, 'ltcP', natives, inkind);
      bAdd('marketplaceSubsidies', mkt, 'mktP', natives, inkind);
      healthCounted = medicare + mcaid + mkt;
      fedHealthOutlays = medicare + real(g.medicaidFederal * ci) + mkt;
      coll = real(row.clRev + row.clDeficit - row.clInterest) - ssBen - fedHealthOutlays;
      healthCommon = healthCounted;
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
  // The Accord's in-kind health at cost in place of the common value (current law: the same).
  const postAtCost = new Float64Array(N);
  for (let i = 0; i < N; i++) postAtCost[i] = post[i] + (inkindCost[i] - inkind[i]) / nid;
  // Post-tax items by category use the headline (common value) health pieces on the Accord path.
  if (A) { for (const q of pieces) if (/^benefit_(medicare|healthFund)/.test(q.name)) q.s = 0; for (const a of commonPieces) pieces.push({ name: 'benefit_' + a.label, arr: a, s: 1, stage: 'post' }); }
  return { all, pre, preFactor, post, postAtCost, nni, nid, cfc, pieces, healthCommonValueAboveCostT: r2((healthCommon - healthCounted) / 1e12), healthBridge, parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, typeof v === 'number' && Math.abs(v) > 1e6 ? r2(v / 1e12) : r4(v)])),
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
  // The calibration is on current law at Year 0, the same for every design; opts.topScale reuses it.
  if (opts.topScale != null) topScale = opts.topScale;
  else for (let it = 0; it < 40; it++) { topScale = (lo + hi) / 2; const d = dinaYear(0, 'C'), s = dinaStats(d, d.pre).shareOfNativeTotal.topPt1; if (s > target) hi = topScale; else lo = topScale; }
}
const dina0 = !full ? null : (() => { const d = dinaYear(0, 'C'); return { pre: dinaStats(d, d.pre), preFactorCost: dinaStats(d, d.preFactor), nniT: r2(d.nni / 1e12) }; })();
// Fixed-household post-tax groups: natives ranked once by Year-0 current-law post-tax income per
// adult (common value), each group's mean per adult then followed on both paths (fractional edges).
const fixedPostFrac = !full ? null : (() => { const d = dinaYear(0, 'C');
  const pts = d.all.filter(u => !u.added).map(u => ({ i: u.i, w: u.w * u.ea, v: d.post[u.i] / (u.w * u.ea) })).sort((x, z) => x.v - z.v);
  const Wt = pts.reduce((t, q) => t + q.w, 0), edges = { bottom50: [0, 0.5], p50p80: [0.5, 0.8], p80p99: [0.8, 0.99], top1: [0.99, 1] }, frac = new Map(); let cw = 0;
  for (const q of pts) { const lo = cw / Wt; cw += q.w; const hi = cw / Wt; frac.set(q.i, Object.fromEntries(Object.entries(edges).map(([k, [x, z]]) => [k, Math.max(0, Math.min(hi, z) - Math.max(lo, x)) * Wt / q.w]))); }
  return frac; })();
const dinaFixedStats = (d, arr) => { const g = {};
  for (const u of d.all) { const f = fixedPostFrac.get(u.i); if (!f) continue; for (const [k, x] of Object.entries(f)) { g[k] ??= { v: 0, w: 0 }; g[k].v += x * arr[u.i]; g[k].w += x * u.w * u.ea; } }
  return Object.fromEntries(Object.entries(g).map(([k, x]) => [k, r0(x.v / x.w)])); };
const dinaYears = !full ? null : Object.fromEntries(YEARS.map(y => {
  const a = dinaYear(y, 'A'), c = dinaYear(y, 'C');
  const pick = (s1, s2) => ({ accord: s1, currentLaw: s2 });
  return [y, { preTaxFactorCost: pick(dinaStats(a, a.preFactor), dinaStats(c, c.preFactor)), preTax: pick(dinaStats(a, a.pre), dinaStats(c, c.pre)), postTax: pick(dinaStats(a, a.post), dinaStats(c, c.post)),
    postTaxAtCost: pick(dinaStats(a, a.postAtCost), dinaStats(c, c.postAtCost)),
    postTaxFixedHousehold: pick(dinaFixedStats(a, a.post), dinaFixedStats(c, c.post)),
    reconciliation: { netNationalIncomeT: { accord: r2(a.nni / 1e12), currentLaw: r2(c.nni / 1e12) }, cfcT: { accord: r2(a.cfc / 1e12), currentLaw: r2(c.cfc / 1e12) },
      coreNationalIncomeT: { accord: r2(lv(y).realNationalIncome / 1e12), currentLaw: r2(lv(y).clRealNationalIncome / 1e12) },
      preTaxSumT: { accord: r2(a.pre.reduce((s, v) => s + v, 0) / 1e12), currentLaw: r2(c.pre.reduce((s, v) => s + v, 0) / 1e12) },
      preTaxFactorCostSumT: { accord: r2(a.preFactor.reduce((s, v) => s + v, 0) / 1e12), currentLaw: r2(c.preFactor.reduce((s, v) => s + v, 0) / 1e12) },
      postTaxSumT: { accord: r2(a.post.reduce((s, v) => s + v, 0) / 1e12), currentLaw: r2(c.post.reduce((s, v) => s + v, 0) / 1e12) },
      postTaxAtCostSumT: { accord: r2(a.postAtCost.reduce((s, v) => s + v, 0) / 1e12), currentLaw: r2(c.postAtCost.reduce((s, v) => s + v, 0) / 1e12) },
      healthCommonValueAboveCostT: { accord: a.healthCommonValueAboveCostT, currentLaw: c.healthCommonValueAboveCostT },
      healthCommonValueVsCostByComponentT: a.healthBridge ? Object.fromEntries(Object.entries(a.healthBridge).map(([k, v]) => [k, k === 'memo'
        ? Object.fromEntries(Object.entries(v).map(([m, x]) => [m, m === 'fundSavingsShareOfGross' ? r4(x) : r2(x / 1e12)]))
        : { commonValue: r2(v.common / 1e12), fundAtCost: r2(v.atCost / 1e12), commonMinusCost: r2((v.common - v.atCost) / 1e12) }])) : null,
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
const dinaItemGaps = !full ? null : Object.fromEntries([1, 10, 35].map(y => {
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
const decompWage = !full ? null : (() => {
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
const NW_COMPONENTS = ['homeValue', 'homeLand', 'homeownerCredit', 'otherEquity', 'citizenUnits', 'workerFundUnits', 'savedTaxChange', 'savedPrebate', 'savedWorkerDividends', 'mortgageDebt', 'otherDebt', 'other'];
const nwParts = (x, y, A) => {
  const c = core(y), h = fx.hh[y];
  if (!A) return { homeValue: x.houses * c.g.C, homeLand: 0, homeownerCredit: 0, otherEquity: x.eq * c.price.C + x.bus * c.passPrice.C, citizenUnits: 0, workerFundUnits: 0, savedTaxChange: 0, savedPrebate: 0, savedWorkerDividends: 0,
    mortgageDebt: -mortgageAt(x, y, false), otherDebt: -(x.debt - x.mrthel) * c.g.C, other: (x.nw - x.eq - x.bus - x.houses + x.debt) * c.g.C };
  const dr = drag(x.k, y), own = 1 - h.fundOwn - h.workerOwn, Lk = layers(x.k, y);
  const homeLand = -(h.ownerLandLoss ?? 0) * x.houses / HOUSES_TOTAL + (meanHouses[x.k] > 0 ? Lk.credit * x.houses / meanHouses[x.k] : 0);
  const nonRes = -(h.nonResLandLoss ?? 0) * 0.7 * Math.max(0, x.eq + x.bus) / HOLDINGS_TOTAL;
  return { homeValue: x.houses * c.g.A * dr, homeLand, homeownerCredit: creditValueOf(x, y), otherEquity: (x.eq * c.price.A * own + x.bus * c.passPrice.A * (1 - 0.7 * h.fundOwn)) * dr + nonRes,
    citizenUnits: Lk.amcf * x.adults / Math.min(D.DEMOS[x.k].hhSz, 2), workerFundUnits: Lk.psuC * incRatio(x), savedTaxChange: Lk.tax * taxRatio(x), savedPrebate: Lk.pre * incRatio(x), savedWorkerDividends: Lk.psuD * incRatio(x),
    mortgageDebt: -mortgageAt(x, y, true), otherDebt: -(x.debt - x.mrthel) * c.g.A * dr, other: (x.nw - x.eq - x.bus - x.houses + x.debt) * c.g.A * dr };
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
const decompNetWorth = !full ? null : Object.fromEntries([1, 10].map(y => [y, Object.fromEntries([['bottom50', 0, 0.5], ['median', 0.49, 0.51]].map(([g, lo, hi]) => {
  const a = nwGroupParts(y, true, lo, hi), c = nwGroupParts(y, false, lo, hi);
  return [g, { accord: rowOf(a), currentLaw: rowOf(c), accordMinusCurrentLaw: diffOf(a, c) }];
}))]));
// (c) Bottom-50% net worth per household and the Gini, Accord path, Years 30 to 35, by component;
// the Gini with each component held at its Year-30 value per household (one at a time, each
// household keeping its own Year-35 other components) shows which component moves it.
// P50-P80 net worth gap by component, and the first year the group is at or above current law.
const p5080 = !full ? null : (() => {
  const out = Object.fromEntries([1, 10, 20].map(y => { const a = nwGroupParts(y, true, 0.5, 0.8), c = nwGroupParts(y, false, 0.5, 0.8); return [y, { accord: rowOf(a), currentLaw: rowOf(c), accordMinusCurrentLaw: diffOf(a, c) }]; }));
  const byYear = {};
  for (let y = 1; y <= 35; y++) { const v = nwYear(y); byYear[y] = { accord: v.accord.groupsPerHousehold.p50p80, currentLaw: v.currentLaw.groupsPerHousehold.p50p80 }; }
  const first = Object.keys(byYear).map(Number).find(y => Object.keys(byYear).map(Number).filter(t => t >= y).every(t => byYear[t].accord >= byYear[t].currentLaw)) ?? null;
  return { byComponent: out, firstYearAtOrAboveThereafter: first, perHouseholdByYear: byYear };
})();
const decompNw3035 = !full ? null : (() => {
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

// ── Owner loss measures and net worth without the land revaluation (Brayden, 2026-12-09) ──────
// Per SCF owner household at enactment (BILL and ELON have no SCF age or mortgage and are left out):
//   (a) Year-1 net-worth loss after the credit, share of net worth: the Year-1 home land loss (section
//       4 home land component, sign flipped) less the credit's value at enactment (principal paid,
//       the Year-1 payment and the present value at the end of Year 1 of the rest), over the
//       household's current-law Year-1 net worth.
//   (b) expected realized loss on exit during the owner's life, share of net worth (Brayden,
//       2026-12-10; death is not an exit, the heir's side flows through inheritance income): the fall
//       in the home's price (owner-occupied land loss by home value, less the building-tax shift's
//       gain on home value) on the land given up in each year, weighted by the chance of the exit
//       (homeowner-credit.js ownerExits): a sale without buying again (AHS 2023 by head age); a move
//       into long-term care (a first long nursing-home stay, Hurd, Michaud and Rohwedder 2017, age
//       profile proportional to the CDC 2023 death rate [D]); downsizing, only the land given up
//       (P.ownerDownsizeLandShare of the land of sellers who buy again with lower housing costs, AHS
//       2023; 0.27 under the core, sourced, null counts none [U29]). Discounted to Year 1 at the land module's
//       capitalization rate net of local property tax (2.7% plus real land growth per house), through head age 110; less the credit's value at enactment
//       (principal paid, underwater relief, the Year-1 payment and the present value of the rest);
//       over current-law Year-1 net worth. After Year 35 the loss per dollar of home value grows at
//       its Year 34-35 rate and is discounted at the Year-35 land rate [U27]. The measure as first
//       built (deaths and sales, no care) is reported beside it (bOld).
//   (c) owners pushed to negative home equity by the land loss: equity at enactment (home value less
//       mortgage, the engine's enactment values, homeowner-credit.js householdCredits) at or above
//       zero before the loss and below zero after it; after the principal paydown (what a lender
//       sees); and counting the rest of the balance as if it were collateral (it is not). Below zero
//       after the paydown means by more than $1 (rounding).
// Groups: all households ranked by SCF income and, separately, by benchmarked Year-0 net worth (BILL
// and ELON included in the ranking), fractional at the edges; head age at Year 0.
U('U27', 'Expected realized exit loss after Year 35: the land loss per dollar of home value grows at its Year 34-35 rate and is discounted at the Year-35 land rate (2.7% plus real land growth per house); exits follow the AHS 2023 sale rates and the CDC 2023 life table at every later age.');
U('U28', 'An owner who sells and buys again within the AHS window replaces the home at the same lower land price, so no loss is realized beyond the land a downsizer gives up; a move into care is a long nursing-home stay, with the age profile of entry proportional to the death rate (Claude\'s construction from the lifetime total) and every single entrant selling during life.');
U('U29', 'Downsizing: the share of land a downsizer gives up is 0.27 under the core (1 - 0.75 x 0.95^0.7: value ratio from ELSA and PSID, destination 5% cheaper with land-share elasticity 0.7 from FHFA county data; research-downsizing-land-share-2026-12-14.md), range 0.15-0.42; ownerDownsizeLandShare null counts none. Downsizers are sellers who buy again and report lower housing costs (AHS 2023 MVG1COST).');
const realRateAt = t => (1 + lv(t).rateMarket) / (rows[t - 1].priceLevel / (t > 1 ? rows[t - 2].priceLevel : 1)) - 1;
const DISC = [1, 1];
for (let t = 2; t <= 35; t++) DISC[t] = DISC[t - 1] / (1 + realRateAt(t));
// Exit losses are valued on the same footing as the Year-1 land loss. The land module prices land at
// rent / (i + tax) (land.js sectorPriceFactor), i = rho + tau0: rho the net housing discount rate less
// land-value growth (r - g), tau0 the local property tax on land (land.js LOCAL_LAND_TAX_RATE), which
// lowers net rent and is not part of the owner's discount rate. A loss realized in year t is discounted
// in real terms at (1 + rho)(1 + g_t), rho = 3.5% - 0.8% = 2.7%, g_t the real growth of land value per
// house: nominal GDP to the land elasticity (lvtFiscalBreakdown), per person, over inflation, the path
// the loss per dollar of home value follows (the engine's ownerLandLoss is per Year-0 population,
// fiscal-engine.js householdFiscalSeries).
// Sensitivities (opts): exitDiscountYield replaces rho; exitDiscountReal discounts at a flat real rate;
// exitDiscountGrowth 'aggregate' takes the growth term as aggregate real land value growth (not per
// person), the rule before 2026-12-10 (b1b0da3), for attribution runs only.
const LAND_YIELD = opts.exitDiscountYield ?? (P.lvtGroundRentYield ?? LD.LAND_SECTORS.find(s => s.key === 'ownerOcc').yield) - LD.LOCAL_LAND_TAX_RATE;
const landRealGrowthAt = t => Math.pow(rows[t - 1].nominalGdp / rows[t - 2].nominalGdp, P.lvtLandElasticity ?? LD.LAND_GROWTH_ELASTICITY)
  / (opts.exitDiscountGrowth === 'aggregate' ? 1 : rows[t - 1].population / rows[t - 2].population) / (rows[t - 1].priceLevel / rows[t - 2].priceLevel) - 1;
const landRateAt = t => opts.exitDiscountReal != null ? opts.exitDiscountReal : (1 + LAND_YIELD) * (1 + landRealGrowthAt(t)) - 1;
const LAND_DISC = [1, 1];
for (let t = 2; t <= 35; t++) LAND_DISC[t] = LAND_DISC[t - 1] / (1 + landRateAt(t));
// Home price loss per dollar of SCF home value by persona and year (real Year-0 $).
const priceLossCache = {};
const priceLossPerHouse = (k, t) => (priceLossCache[`${k}|${t}`] ??= (fx.hh[t].ownerLandLoss ?? 0) / HOUSES_TOTAL - (meanHouses[k] > 0 ? H.landCreditGain(k, t, fx) / meanHouses[k] : 0));
const exitPvCache = {};
// Present value at Year 1 of the expected realized loss per dollar of home value (gross of the credit),
// by exit: { sale, care, downsize, death }. opts: { care, downsizeLandShare } (homeowner-credit.js ownerExits).
const DOWNSIZE_SHARE = P.ownerDownsizeLandShare ?? 0;
const exitPvParts = (age, couple, k, opts = { downsizeLandShare: DOWNSIZE_SHARE }) => (exitPvCache[`${Math.round(age)}|${couple}|${k}|${opts.care !== false}|${opts.downsizeLandShare ?? 0}`] ??= (() => {
  const n = Math.max(1, 110 - Math.round(age)), e = HC.ownerExits(age, couple, n, opts);
  const l34 = priceLossPerHouse(k, 34), l35 = priceLossPerHouse(k, 35), g = l34 > 0 && l35 > 0 ? l35 / l34 : 1, r35 = landRateAt(35);
  const pv = { sale: 0, care: 0, downsize: 0, death: 0 };
  for (let t = 1; t <= n; t++) {
    const loss = t <= 35 ? priceLossPerHouse(k, t) : l35 * Math.pow(g, t - 35), d = t <= 35 ? LAND_DISC[t] : LAND_DISC[35] / Math.pow(1 + r35, t - 35);
    for (const key of Object.keys(pv)) pv[key] += e[key][t] * loss * d;
  }
  return pv;
})());
// Measure (b): exits during the owner's life (sale to rent, care, downsizing); death is not an exit
// (Brayden, 2026-12-10).
const exitPvPerHouse = (age, couple, k) => { const v = exitPvParts(age, couple, k); return v.sale + v.care + v.downsize; };
const exitLossOf = x => x.houses > 0 ? x.houses * exitPvPerHouse(x.age, x.adults >= 2 ? 1 : 0, x.k) : 0;
const exitPartsOf = x => { const v = exitPvParts(x.age, x.adults >= 2 ? 1 : 0, x.k); return Object.fromEntries(Object.entries(v).map(([k, u]) => [k, x.houses * u])); };
// The measure as first built (2026-12-10 morning): deaths and sales to rent, no care, no downsizing.
const oldExitPartsOf = x => { const v = exitPvParts(x.age, x.adults >= 2 ? 1 : 0, x.k, { care: false, downsizeLandShare: 0 }); return { death: x.houses * v.death, sale: x.houses * v.sale }; };
const LOSS_EDGES = [['bottom50', 0, 0.5], ['p50p80', 0.5, 0.8], ['p80p99', 0.8, 0.99], ['top1', 0.99, 1]];
const LOSS_AGE = [['under35', 0, 35], ['35to54', 35, 55], ['55to64', 55, 65], ['65plus', 65, Infinity]];
const fracsBy = vals => { const pts = vals.map((v, i) => ({ i, v, w: i < scf.length ? scf[i].wgt : synth[i - scf.length].households })).sort((a, b) => a.v - b.v);
  const Wt = pts.reduce((t, p) => t + p.w, 0), out = new Array(vals.length); let cw = 0;
  for (const p of pts) { const lo = cw / Wt; cw += p.w; const hi = cw / Wt; out[p.i] = Object.fromEntries(LOSS_EDGES.map(([g, a, b]) => [g, Math.max(0, Math.min(hi, b) - Math.max(lo, a)) * Wt / p.w])); }
  return out; };
const incFrac = fracsBy([...scf.map(x => x.income), ...synth.map(s => D.DEMOS[s.k].income)]);
const nwFrac = fracsBy([...scf.map(x => x.nw), ...synth.map(s => s.nw)]);
const ownerLoss = (() => {
  const recs = [];
  scf.forEach((x, i) => {
    if (!(x.houses > 0)) return;
    const pA = nwParts(x, 1, true), nwCl = Object.values(nwParts(x, 1, false)).reduce((a, b) => a + b, 0);
    const loss = -pA.homeLand, credit = HCS ? creditAtEnactment(x) : 0, exitLoss = exitLossOf(x), parts = exitPartsOf(x), old = oldExitPartsOf(x);
    const h = x.credit;
    // Equity at enactment, nominal Year-1 $ (engine values); without the credit, section 4's values.
    const e0 = h ? h.home - h.debt : pA.homeValue + pA.mortgageDebt, e1 = h ? e0 - h.L : e0 + pA.homeLand;
    const pr = h ? h.principal : 0, rl = h ? h.relief : 0, rest = h ? creditPaidOf(x, 1) + creditValueOf(x, 1) * rows[0].priceLevel : 0;
    const exitOld = old.death + old.sale;
    recs.push({ x, w: x.wgt, inc: incFrac[i], wl: nwFrac[i], age: x.age, nwCl, loss, credit, exitLoss, parts, exitOld, oldDeath: old.death, principal: pr, relief: rl, principalReal: HCS ? principalReal1(x) : 0,
      a: nwCl > 0 ? (loss - credit) / nwCl : null, b: nwCl > 0 ? (exitLoss - credit) / nwCl : null, bOld: nwCl > 0 ? (exitOld - credit) / nwCl : null,
      under0: e0 < 0, pushed: e0 >= 0 && e1 < 0, afterPrincipalOnly: e0 >= 0 && e1 + pr < -1, afterPrincipal: e0 >= 0 && e1 + pr + rl < -1, countingBalance: e0 >= 0 && e1 + pr + rl + rest < -1,
      unpaidGap: e0 >= 0 ? Math.max(0, -(e1 + pr)) : 0 });
  });
  const LIMIT = 0.10;
  // A relief recipient gets more than $1: owners the principal paydown already brings to zero equity
  // show float residue below $1 (homeowner-credit.js householdCredits), not relief.
  const RELIEF_MIN = 1, gotRelief = r => r.relief > RELIEF_MIN;
  const median = pts => { const s = pts.filter(p => p.v != null).sort((a, b) => a.v - b.v), W = s.reduce((t, p) => t + p.w, 0); let cw = 0; for (const p of s) { cw += p.w; if (cw / W >= 0.5) return p.v; } return null; };
  const cell = wOf => {
    const rs = recs.map(r => ({ r, w: r.w * wOf(r) })).filter(q => q.w > 0), W = rs.reduce((t, q) => t + q.w, 0);
    if (!(W > 0)) return { ownerHouseholdsM: 0 };
    const sum = f => rs.reduce((t, q) => t + q.w * f(q.r), 0), pos = rs.filter(q => q.r.nwCl > 0), Wp = pos.reduce((t, q) => t + q.w, 0);
    const share = f => r4(rs.reduce((t, q) => t + (f(q.r) ? q.w : 0), 0) / W), M_ = f => r2(rs.reduce((t, q) => t + (f(q.r) ? q.w : 0), 0) / 1e6);
    const measure = key => ({ ofGroupTotal: r4(sum(r => (key === 'a' ? r.loss : key === 'bOld' ? r.exitOld : r.exitLoss) - r.credit) / sum(r => r.nwCl)),
      medianHousehold: r4(median(pos.map(q => ({ w: q.w, v: q.r[key] })))),
      shareOver10PctOfNetWorth: r4(pos.reduce((t, q) => t + (q.r[key] > LIMIT ? q.w : 0), 0) / Wp), ownersOver10PctM: r2(pos.reduce((t, q) => t + (q.r[key] > LIMIT ? q.w : 0), 0) / 1e6) });
    return { ownerHouseholdsM: r2(W / 1e6), nonPositiveNetWorthM: r2((W - Wp) / 1e6),
      meanYear1LandLoss: r0(sum(r => r.loss) / W), meanCreditValueAtEnactment: r0(sum(r => r.credit) / W), meanExpectedRealizedExitLoss: r0(sum(r => r.exitLoss) / W),
      a_year1LossAfterCredit: measure('a'), b_expectedRealizedLossAfterCredit: measure('b'), bOld_withDeathNoCare: measure('bOld'),
      expectedExitLossByExit: { saleToRent: r0(sum(r => r.parts.sale) / W), care: r0(sum(r => r.parts.care) / W), downsizing: r0(sum(r => r.parts.downsize) / W),
        oldMeasureDeath: r0(sum(r => r.oldDeath) / W), oldMeasureTotal: r0(sum(r => r.exitOld) / W), oldMeasureShareFromDeath: r4(sum(r => r.oldDeath) / sum(r => r.exitOld)) },
      underwaterRelief: { totalNominalB: r2(sum(r => r.relief) / 1e9), ownersM: M_(gotRelief) },
      principalPaydown: { totalNominalB: r2(sum(r => r.principal) / 1e9), ownersM: M_(r => r.principal > 0), meanPerOwnerPaid: (() => { const n = rs.reduce((t, q) => t + (q.r.principal > 0 ? q.w : 0), 0); return n > 0 ? r0(sum(r => r.principal) / n) : null; })() },
      c_negativeEquity: { alreadyBelowZeroBeforeLossM: M_(r => r.under0), pushedByLossBeforeCreditM: M_(r => r.pushed), pushedByLossBeforeCreditShare: share(r => r.pushed),
        stillBelowZeroAfterPrincipalOnlyM: M_(r => r.afterPrincipalOnly), stillBelowZeroAfterPrincipalOnlyShare: share(r => r.afterPrincipalOnly),
        stillBelowZeroAfterPrincipalAndReliefM: M_(r => r.afterPrincipal), stillBelowZeroAfterPrincipalAndReliefShare: share(r => r.afterPrincipal),
        belowZeroCountingRestOfBalanceM: M_(r => r.countingBalance), belowZeroCountingRestOfBalanceShare: share(r => r.countingBalance) } };
  };
  const byIncome = Object.fromEntries(LOSS_EDGES.map(([g]) => [g, cell(r => r.inc[g])]));
  const byWealth = Object.fromEntries(LOSS_EDGES.map(([g]) => [g, cell(r => r.wl[g])]));
  const byHeadAge = Object.fromEntries(LOSS_AGE.map(([g, lo, hi]) => [g, cell(r => r.age >= lo && r.age < hi ? 1 : 0)]));
  // Limits on bottom-80%-of-income owner households (Brayden, 2026-12-09): no household loses more
  // than 10% of net worth after the credit, on measure (a) or (b) (ruled: (b)); none is pushed under
  // water by the land loss after the principal paydown. Households with zero or negative current-law
  // net worth have no share and are counted separately.
  const w80 = r => r.w * (r.inc.bottom50 + r.inc.p50p80);
  const W80 = recs.reduce((t, r) => t + w80(r), 0), pos80 = recs.filter(r => r.nwCl > 0), Wp80 = pos80.reduce((t, r) => t + w80(r), 0);
  const limitOf = key => { const over = pos80.reduce((t, r) => t + (r[key] > LIMIT ? w80(r) : 0), 0);
    return { ownersOverM: r2(over / 1e6), shareOver: over / Wp80, maxShareOfNetWorth: r4(Math.max(...pos80.filter(r => w80(r) > 0).map(r => r[key]))), passes: over === 0 }; };
  const uw80 = recs.reduce((t, r) => t + (r.afterPrincipal ? w80(r) : 0), 0), uw80Only = recs.reduce((t, r) => t + (r.afterPrincipalOnly ? w80(r) : 0), 0);
  const gap80 = recs.reduce((t, r) => t + w80(r) * r.unpaidGap, 0), relief80 = recs.reduce((t, r) => t + w80(r) * r.relief, 0);
  const lvtY1 = rows[0].lvtRev * 1e12;
  const limits = { bottom80IncomeOwnersM: r2(W80 / 1e6), nonPositiveNetWorthM: r2((W80 - Wp80) / 1e6), limitShareOfNetWorth: LIMIT,
    a: limitOf('a'), b: limitOf('b'), bOld: limitOf('bOld'),
    underwaterAfterPrincipal: { ownersM: r2(uw80 / 1e6), owners: Math.round(uw80), passes: uw80 === 0, ownersBeforeReliefM: r2(uw80Only / 1e6),
      unpaidGapAfterCreditPrincipalB: r2(gap80 / 1e9), unpaidGapShareOfYear1LvtRevenue: r4(gap80 / lvtY1), reliefPaidB: r2(relief80 / 1e9), reliefPaidShareOfYear1LvtRevenue: r4(relief80 / lvtY1), year1LvtRevenueB: r2(lvtY1 / 1e9) } };
  // Owners who received underwater relief: home equity net of selling costs (HC.SELLING_COST_SHARE of
  // the home's price) at Years 1, 2, 3 and 5 on the deterministic path, from section 4's home value,
  // home land component and mortgage (real Year-0 $); unable to sell = below zero by more than 0.1% of
  // the price (the relief is set on the engine's nominal enactment values, rounding). Mortgages amortize
  // on each owner's own SCF rate and remaining term (mortgageAt) [U30 for the rest]. The draws carry no house- or land-price shock (shocks.js draws
  // growth, rates, inflation and equity valuation), and the household layer runs on the central path
  // only, so there is no draws percentile.
  U('U30', 'Mortgage balances not in a first, second or third primary-residence mortgage with a usable SCF term (home-equity lines, about 2% of MRTHEL) grow with GDP per person; amortizing loans keep their remaining term after the Accord paydown; no new borrowing or refinancing after Year 0.');
  const SC = HC.SELLING_COST_SHARE, EQ_YEARS = [1, 2, 3, 5];
  const equityNet = (x, y) => { const q = nwParts(x, y, true), price = q.homeValue + q.homeLand; return { net: price + q.mortgageDebt - SC * price, price, mort: -q.mortgageDebt }; };
  const reliefRecs = recs.filter(gotRelief);
  const eqCell = wOf => { const rs = reliefRecs.map(r => ({ r, w: r.w * wOf(r) })).filter(q => q.w > 0), W = rs.reduce((t, q) => t + q.w, 0);
    if (!(W > 0)) return { ownersM: 0 };
    // couldSellBefore: equity at enactment before the land loss covered the selling cost.
    const cs = rs.filter(q => q.r.x.credit && q.r.x.credit.home - q.r.x.credit.debt >= SC * q.r.x.credit.home), Wc = cs.reduce((t, q) => t + q.w, 0);
    const tol = (q, y) => -Math.max(1, 0.001 * equityNet(q.r.x, y).price);
    return { ownersM: r2(W / 1e6), shareUnableToSellWithoutCash: Object.fromEntries(EQ_YEARS.map(y => [y, r4(rs.reduce((t, q) => t + (equityNet(q.r.x, y).net < tol(q, y) ? q.w : 0), 0) / W)])),
      couldSellBeforeLossM: r2(Wc / 1e6), shareUnableAmongCouldSellBefore: Wc > 0 ? Object.fromEntries(EQ_YEARS.map(y => [y, r4(cs.reduce((t, q) => t + (equityNet(q.r.x, y).net < tol(q, y) ? q.w : 0), 0) / Wc)])) : null,
      meanEquityNetOfSellingCost: Object.fromEntries(EQ_YEARS.map(y => [y, r0(rs.reduce((t, q) => t + q.w * equityNet(q.r.x, y).net, 0) / W)])) }; };
  const reliefEquity = { sellingCostShare: SC, target: P.homeownerUnderwaterTarget ?? 'zero', all: eqCell(() => 1),
    byIncome: Object.fromEntries(LOSS_EDGES.map(([g]) => [g, eqCell(r => r.inc[g])])), byHeadAge: Object.fromEntries(LOSS_AGE.map(([g, lo, hi]) => [g, eqCell(r => r.age >= lo && r.age < hi ? 1 : 0)])),
    drawsPercentile: null, note: 'deterministic path only: the draws carry no house- or land-price shock and the household layer does not run on them; mortgages amortize on each owner\'s SCF rate and remaining term (U30 for home-equity lines)' };
  // Sale clearing (p.homeownerCreditSaleClearing, not ruled): at a sale, the remaining balance pays the
  // lender any shortfall of the sale price net of selling costs below the mortgage; no cash to the
  // owner. Its use is reported whether or not the option is set; in the engine's budget when it is set.
  // Expected use per Year-0 owner household: for t = 1..35, the chance of a sale in year t (any sale,
  // AHS 2023 by head age, among owners surviving deaths, CDC 2023, as a single owner [D]) times the
  // lesser of the balance left (Year-1 balance less 60% of each earlier year's bill on the home,
  // deflated) and the shortfall, discounted to Year 1 at the real Treasury rate.
  // Engine budget (homeownerCreditSaleClearing; src/lib/macro/sale-outlays.json via
  // scripts/measures/sale-outlays.mjs): by year, nominal, the balance paid to lenders at sales less the
  // scheduled payments that balance would have made later (bills on a new home or cash after a sale
  // without buying again), the same balance paid earlier; later payments weighted by the head's survival
  // (CDC 2023, single life [D]) and counted through Year 35 [D].
  const share = P.homeownerCreditShare ?? HC.HOMEOWNER_CREDIT.billShare;
  const clearingByYear = new Float64Array(36);
  const tailPays = (rem, th, t0) => { const out = []; for (let s = t0 + 1; s <= 35; s++) { const pay = Math.min(rem, share * th * HCS.bills[s]); out.push(pay); rem -= pay; } return out; };
  const clearing = recs.map(r => {
    const x = r.x; if (!HCS || x.creditIdx < 0) return { use: 0, any: false };
    const th = HC.CREDIT_HOUSEHOLDS[x.creditIdx][2];
    let own = 1, used = 0, use = 0, any = false;
    for (let t = 1; t <= 35; t++) {
      const a = Math.round(x.age) + t, q = HC.qxAt(a), { sale } = HC.saleRateAt(a);
      const bal = Math.max(0, x.creditB - used) / rows[t - 1].priceLevel, e = equityNet(x, t), short = Math.max(0, e.mort - (1 - SC) * e.price);
      if (short > 1) any = true;
      own *= 1 - q; use += own * sale * Math.min(bal, short) * DISC[t];
      const dN = Math.min(bal, short) * rows[t - 1].priceLevel, wS = r.w * own * sale;
      if (dN > 0 && wS > 0) {
        clearingByYear[t] += wS * dN;
        const remN = Math.max(0, x.creditB - used - share * th * HCS.bills[t]), A = tailPays(remN, th, t), B = tailPays(Math.max(0, remN - dN), th, t);
        let surv = 1;
        for (let j = 0; j < A.length; j++) { surv *= 1 - HC.qxAt(a + j + 1); clearingByYear[t + j + 1] -= wS * surv * (A[j] - B[j]); }
      }
      used += share * th * HCS.bills[t]; own *= 1 - sale;
    }
    return { use, any };
  });
  const W80r = r => r.w * (r.inc.bottom50 + r.inc.p50p80);
  const saleClearing = { on: !!P.homeownerCreditSaleClearing, inBudget: !!P.homeownerCreditSaleClearing,
    expectedUseB: r2(recs.reduce((t, r, i) => t + r.w * clearing[i].use, 0) / 1e9), expectedUseBottom80IncomeB: r2(recs.reduce((t, r, i) => t + W80r(r) * clearing[i].use, 0) / 1e9),
    ownersWithShortfallAnyYearM: r2(recs.reduce((t, r, i) => t + (clearing[i].any ? r.w : 0), 0) / 1e6),
    note: 'real Year-1 $ present value of expected balance paid to lenders at sales, Years 1-35; in the engine budget when the option is on, as the net outlay series (src/lib/macro/sale-outlays.json)' };
  // Expected exit loss against the Year-1 land loss, owner by owner (both gross of the credit, valued
  // at the land capitalization rate): exits during life cannot realize more than the whole loss.
  const overLand = recs.filter(r => r.exitLoss > r.loss + 1), Wall = recs.reduce((t, r) => t + r.w, 0);
  const exitVsLandLoss = { ownersWithExitAboveLandLoss: Math.round(overLand.reduce((t, r) => t + r.w, 0)), holdsForEveryOwner: overLand.length === 0,
    maxExitOverLandLoss: r4(Math.max(...recs.filter(r => r.loss > 0).map(r => r.exitLoss / r.loss))),
    meanExitOverLandLoss: r4(recs.reduce((t, r) => t + r.w * r.exitLoss, 0) / recs.reduce((t, r) => t + r.w * r.loss, 0)), ownerHouseholdsM: r2(Wall / 1e6),
    landYield: LAND_YIELD, flatRealRate: opts.exitDiscountReal ?? null, landRealRateYears: Object.fromEntries([2, 10, 20, 35].map(t => [t, r4(landRateAt(t))])),
    realLandGrowthYears: Object.fromEntries([2, 5, 10, 20, 35].map(t => [t, r4(landRealGrowthAt(t))])), realLandGrowthMean2to35: r4([...Array(34)].reduce((a, _, j) => a + landRealGrowthAt(j + 2), 0) / 34) };
  // Sale cover for relief recipients (p.homeownerReliefSaleCover, not ruled): an owner who received
  // underwater relief and sells in Years 1-5 has the lender's shortfall, the mortgage less the price net
  // of selling costs (HC.SELLING_COST_SHARE), paid by the government; the owner gets nothing, so selling
  // gains nothing. Expected cost per relief recipient: for t = 1..5, the chance the home is sold in year t
  // during life (any sale, including sellers who buy again, AHS 2023 by head age; a move into care,
  // ownerExits' care hazard; among owners surviving deaths, CDC 2023, couples and singles as in
  // ownerExits; deaths excluded, exits during life only) times the shortfall that year on section 4's
  // path (mortgages amortizing on each owner's SCF rate and term), discounted to Year 1 at the real
  // Treasury rate, a government cost. Reported whether or not the option is set; in the engine budget
  // when it is set (saleOutlaySeries below).
  const COVER_YEARS = 5;
  // Also reported: the cost if the cover also reached owners the land loss pushed under water whom the
  // principal paydown alone brought back to zero equity (same position at a sale, no relief paid).
  const coverByYear = new Float64Array(COVER_YEARS + 1);
  const coverOf = (r, byYear = null) => {
    const x = r.x;
    let mC = x.adults >= 2 ? 1 : 0, mS = 1 - mC, cost = 0, any = false;
    for (let t = 1; t <= COVER_YEARS; t++) {
      const a = Math.round(x.age) + t, q = HC.qxAt(a), h = HC.careHazard(a), { sale } = HC.saleRateAt(a);
      let nC = mC * (1 - q) * (1 - q), nS = mS * (1 - q) + mC * 2 * q * (1 - q);
      const toCare = nS * h + nC * h * h;
      [nC, nS] = [nC * (1 - h) * (1 - h), nS * (1 - h) + nC * 2 * h * (1 - h)];
      const e = equityNet(x, t), short = Math.max(0, e.mort - (1 - SC) * e.price);
      if (short > 1) any = true;
      cost += (toCare + (nC + nS) * sale) * short * DISC[t];
      if (byYear) byYear[t] += r.w * (toCare + (nC + nS) * sale) * short * rows[t - 1].priceLevel;
      mC = nC * (1 - sale); mS = nS * (1 - sale);
    }
    return { cost, any };
  };
  const cover = recs.map(r => gotRelief(r) ? coverOf(r, coverByYear) : { cost: 0, any: false });
  const coverWide = recs.map(r => (gotRelief(r) || r.pushed && !r.afterPrincipal && r.principal > RELIEF_MIN) ? coverOf(r) : { cost: 0, any: false });
  const reliefSaleCover = { on: !!P.homeownerReliefSaleCover, inBudget: !!P.homeownerReliefSaleCover, target: P.homeownerUnderwaterTarget ?? 'zero', years: COVER_YEARS,
    expectedCostB: r2(recs.reduce((t, r, i) => t + r.w * cover[i].cost, 0) / 1e9),
    reliefRecipientsM: r2(recs.reduce((t, r) => t + (gotRelief(r) ? r.w : 0), 0) / 1e6),
    ifAlsoPrincipalOnlyToZeroB: r2(recs.reduce((t, r, i) => t + r.w * coverWide[i].cost, 0) / 1e9),
    recipientsPlusPrincipalOnlyToZeroM: r2(recs.reduce((t, r) => t + ((gotRelief(r) || r.pushed && !r.afterPrincipal && r.principal > RELIEF_MIN) ? r.w : 0), 0) / 1e6),
    recipientsWithShortfallAnyYearM: r2(recs.reduce((t, r, i) => t + (cover[i].any ? r.w : 0), 0) / 1e6),
    reliefPaidB: r2(recs.reduce((t, r) => t + r.w * r.relief, 0) / 1e9),
    note: 'expected cost: real Year-1 $ (Year-0 prices) present value at the real Treasury rate of lender shortfalls paid at sales by relief recipients in Years 1-5; relief paid is nominal Year-1 $; in the engine budget when the option is on, as an outlay series (src/lib/macro/sale-outlays.json)' };
  // Outlay series for the engine, share of nominal GDP by year (index = year), on this run's path.
  const gdpN = t => rows[t - 1].nominalGdp * 1e12;
  const saleOutlaySeries = { cover: Array.from(coverByYear, (v, t) => t ? v / gdpN(t) : 0), clearing: Array.from(clearingByYear, (v, t) => t ? v / gdpN(t) : 0) };
  return { byIncome, byWealth, byHeadAge, allOwners: cell(() => 1), limits, reliefEquity, saleClearing, reliefSaleCover, exitVsLandLoss, saleOutlaySeries, exitLossOf: x => exitLossOf(x),
    method: 'SCF 2025 owner households (HOUSES > 0) benchmarked to DFA 2025:Q3; BILL and ELON excluded. Income groups: all households ranked by SCF income; wealth groups by benchmarked Year-0 net worth; fractional at the edges. Net worth = current-law Year-1 net worth; shares of net worth over households with positive net worth (nonPositiveNetWorthM counted apart). Dollars real Year-1 (Year-0 prices) except principal (nominal Year-1). (b) discounts at the land capitalization rate net of local property tax, 2.7% plus real land growth per house (U27, U28).' };
})();

// Net worth reported three ways (framework 2.1, Brayden 2026-12-09): total; excluding owner-occupied
// housing equity (home value, the home land component and the mortgage, Accord net of the principal
// paydown; the homeowner credit balance stays, it is a claim on the Treasury); and owner-occupied land
// at current law's land price on both paths less each owner's expected realized exit loss (measure
// (b), gross of the credit, carried from Year 1 at the land capitalization rate), which removes only the
// uniform revaluation of owner-occupied land and keeps mortgage paydown, structures (the building-tax
// shift's gain on home values), the deferral lien, new homeownership and rental and investment land at
// market. BILL and ELON: home equity at the persona's home share; no exit loss.
const NW_VARIANTS = ['total', 'excludingHousing', 'landAtCurrentLaw'];
const nwVariantCache = {};
const nwVariantPoints = (y, variant) => variant === 'total' ? nwPoints(y) : (nwVariantCache[`${variant}${y}`] ??= (() => {
  const base = nwPoints(y), c = core(y), h = fx.hh[y], ac = [], cl = [];
  scf.forEach((x, i) => {
    const landLoss = (h.ownerLandLoss ?? 0) * x.houses / HOUSES_TOTAL;
    if (variant === 'excludingHousing') {
      const homeLand = -landLoss + (meanHouses[x.k] > 0 ? layers(x.k, y).credit * x.houses / meanHouses[x.k] : 0);
      ac.push({ w: x.wgt, v: base.ac[i].v - x.houses * c.g.A * drag(x.k, y) + mortgageAt(x, y, true) - homeLand });
      cl.push({ w: x.wgt, v: base.cl[i].v - x.houses * c.g.C + mortgageAt(x, y, false) });
    } else {
      ac.push({ w: x.wgt, v: base.ac[i].v + landLoss - (x.houses > 0 ? exitLossOf(x) / (y <= 35 ? LAND_DISC[y] : 1) : 0) });
      cl.push(base.cl[i]);
    }
  });
  synth.forEach((sy, j) => { const i = scf.length + j, d = D.DEMOS[sy.k], n = H.getNW(sy.k, y, ALL, fx);
    if (variant === 'excludingHousing') { ac.push({ w: sy.households, v: base.ac[i].v - n.home - d.homePct * d.nw * c.g.A * drag(sy.k, y) }); cl.push({ w: sy.households, v: base.cl[i].v - d.homePct * d.nw * c.g.C }); }
    else { ac.push({ w: sy.households, v: base.ac[i].v + H.homeLandLoss(sy.k, y, fx) }); cl.push(base.cl[i]); } });
  return { ac, cl };
})());
const fixedW0 = Object.fromEntries(NW_GROUPS.map(g => [g, nw0Points.map((p, i) => p.w * frac0[i][g])]));
// Per household gaps by year for one variant: re-sorted (each path ranked on the variant each year)
// and fixed (Year-0 total net worth groups followed).
const nwVariantGaps = (variant, groups = ['bottom50', 'p50p80']) => {
  const out = { resorted: {}, fixed: {} };
  for (const g of groups) { out.resorted[g] = { A: [], C: [] }; out.fixed[g] = { A: [], C: [] }; }
  for (const y of allYears) {
    const { ac, cl } = nwVariantPoints(y, variant), sa = nwStats(ac), sc = nwStats(cl);
    for (const g of groups) {
      out.resorted[g].A[y] = sa.groupsPerHousehold[g]; out.resorted[g].C[y] = sc.groupsPerHousehold[g];
      out.fixed[g].A[y] = wMeanMedian(ac.map(p => p.v), fixedW0[g]).mean; out.fixed[g].C[y] = wMeanMedian(cl.map(p => p.v), fixedW0[g]).mean;
    }
  }
  return out;
};
const catchUpOf = gaps => Object.fromEntries(Object.entries(gaps).map(([basis, gs]) => [basis, Object.fromEntries(Object.entries(gs).map(([g, s]) => {
  const gap = Object.fromEntries(allYears.map(y => [y, s.A[y] - s.C[y]]));
  return [g, { firstYearAtOrAboveThereafter: firstYearThereafter(gap), gapByYear: Object.fromEntries([1, 5, 10, 15, 20, 25, 30, 35].map(y => [y, r0(gap[y])])) }]; }))]));
const netWorthCatchUp = full ? Object.fromEntries(NW_VARIANTS.map(v => [v, catchUpOf(nwVariantGaps(v))])) : null;
// Goal measure (landAtCurrentLaw, the optimizer's NW_MEASURE) by head age (Brayden request
// 2026-12-10): bottom 50% and P50-P80 net worth gap per household, Accord minus current law in the same
// year, and the first year the gap is at or above zero thereafter, within each head-age band (SCF head
// age at Year 0; the cross-section does not age, U14). Groups are ranked on the whole population
// (BILL and ELON included in the ranking, no age, left out of the bands): re-sorted (each path ranked
// on the measure each year) and fixed (Year-0 net worth groups).
const GOAL_NW = 'landAtCurrentLaw', AGE_BANDS = [['under35', 0, 35], ['35to54', 35, 55], ['55to64', 55, 65], ['65plus', 65, Infinity]];
// goalGapsByAge(variant, groups): the per-household gap series by band and basis, also used by the
// optimizer's per-band catch-up test (cheap: reuses the variant's cached points).
const bandOfPoint = nw0Points.map((_, i) => i < scf.length ? AGE_BANDS.find(([, lo, hi]) => scf[i].age >= lo && scf[i].age < hi)[0] : null);
const goalGapsByAge = (variant = GOAL_NW, groups = ['bottom50', 'p50p80']) => {
  const bands = bandOfPoint;
  const series = { resorted: {}, fixed: {} };
  for (const b of Object.keys(series)) for (const g of groups) for (const [a] of AGE_BANDS) series[b][`${g}|${a}`] = { gap: {}, households: {} };
  const meanOf = (pts, fr, g, a) => { let w = 0, v = 0; pts.forEach((p, i) => { if (bands[i] !== a) return; const wi = p.w * fr[i][g]; w += wi; v += wi * p.v; }); return { mean: w > 0 ? v / w : null, w }; };
  for (const y of allYears) {
    const { ac, cl } = nwVariantPoints(y, variant), fa = groupFracs(ac), fc = groupFracs(cl);
    for (const g of groups) for (const [a] of AGE_BANDS) {
      const rA = meanOf(ac, fa, g, a), rC = meanOf(cl, fc, g, a), xA = meanOf(ac, frac0, g, a), xC = meanOf(cl, frac0, g, a);
      const R = series.resorted[`${g}|${a}`], F = series.fixed[`${g}|${a}`];
      R.gap[y] = rA.mean != null && rC.mean != null ? rA.mean - rC.mean : null; R.households[y] = { accord: rA.w, currentLaw: rC.w };
      F.gap[y] = xA.mean != null ? xA.mean - xC.mean : null; F.households[y] = { both: xA.w };
    }
  }
  return series;
};
const goalCatchUpByAge = !full ? null : (() => {
  const groups = ['bottom50', 'p50p80'], series = goalGapsByAge(GOAL_NW, groups);
  const out = {};
  for (const [b, cells] of Object.entries(series)) {
    out[b] = {};
    for (const g of groups) out[b][g] = Object.fromEntries(AGE_BANDS.map(([a]) => { const c = cells[`${g}|${a}`];
      const ok = allYears.every(y => c.gap[y] != null);
      return [a, { firstYearAtOrAboveThereafter: ok ? firstYearThereafter(c.gap) : null,
        gapByYear: Object.fromEntries([1, 5, 10, 15, 20, 25, 30, 35].map(y => [y, c.gap[y] == null ? null : r0(c.gap[y])])),
        householdsMYear1: b === 'fixed' ? r2(c.households[1].both / 1e6) : { accord: r2(c.households[1].accord / 1e6), currentLaw: r2(c.households[1].currentLaw / 1e6) },
        householdsMYear10: b === 'fixed' ? r2(c.households[10].both / 1e6) : { accord: r2(c.households[10].accord / 1e6), currentLaw: r2(c.households[10].currentLaw / 1e6) } }]; }));
  }
  return { measure: GOAL_NW, ...out, note: 'per household, real Year-0 $; re-sorted groups can hold different households on the two paths, so a band\'s household count differs by path' };
})();
// P50-P80 goal-measure gap by component at Years 1, 5 and 10 (re-sorted and fixed groups). Components
// (section 4 nwParts, with the home land component replaced as the goal measure does):
//   stockUnderGrowthTax: listed and pass-through equity after the public fund's and worker trusts'
//     stakes and nonresidential land loss (otherEquity); citizenUnits; workerFundUnits;
//   exitLossNetOfCredit: minus the expected realized exit loss carried to the year, plus the homeowner
//     credit balance's value and the land-tax credit's gain on the home (Accord only);
//   savingFromIncome: saved tax change, prebate and worker dividends; otherAssets: other financial and
//     nonfinancial assets (SCF residual) at the path's growth;
//   homeAndMortgage: home value (structures and land at current law's land price) less mortgage;
//   otherDebt. BILL and ELON count whole in otherAssets (no parts).
const goalPartsOf = (x, y, A) => {
  const q = nwParts(x, y, A);
  const landLoss = A ? (fx.hh[y].ownerLandLoss ?? 0) * x.houses / HOUSES_TOTAL : 0;
  const exitCarried = A && x.houses > 0 ? exitLossOf(x) / (y <= 35 ? LAND_DISC[y] : 1) : 0;
  return { stockUnderGrowthTax: q.otherEquity, citizenUnits: q.citizenUnits, workerFundUnits: q.workerFundUnits,
    exitLossNetOfCredit: q.homeLand + landLoss - exitCarried + q.homeownerCredit,
    savingFromIncome: q.savedTaxChange + q.savedPrebate + q.savedWorkerDividends, otherAssets: q.other,
    homeAndMortgage: q.homeValue + q.mortgageDebt, otherDebt: q.otherDebt,
    _exit: -exitCarried, _credit: q.homeownerCredit + q.homeLand + landLoss };
};
const GOAL_COMPONENTS = ['stockUnderGrowthTax', 'citizenUnits', 'workerFundUnits', 'exitLossNetOfCredit', 'savingFromIncome', 'otherAssets', 'homeAndMortgage', 'otherDebt'];
const p5080GoalDecomp = !full ? null : (() => {
  const partsAt = (y, A) => [...scf.map(x => goalPartsOf(x, y, A)), ...synth.map((sy, j) => ({ otherAssets: nwVariantPoints(y, GOAL_NW)[A ? 'ac' : 'cl'][scf.length + j].v }))];
  const groupMean = (parts, pts, fr) => { let w = 0; const acc = Object.fromEntries([...GOAL_COMPONENTS, '_exit', '_credit', 'total'].map(k => [k, 0]));
    pts.forEach((p, i) => { const wi = p.w * fr[i].p50p80; if (!(wi > 0)) return; w += wi; for (const k of [...GOAL_COMPONENTS, '_exit', '_credit']) acc[k] += wi * (parts[i][k] ?? 0); acc.total += wi * p.v; });
    return Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, v / w])); };
  const out = { resorted: {}, fixed: {} };
  let maxMismatch = 0;
  for (const y of [1, 5, 10]) {
    const { ac, cl } = nwVariantPoints(y, GOAL_NW), pa = partsAt(y, true), pc = partsAt(y, false);
    scf.forEach((x, i) => { maxMismatch = Math.max(maxMismatch, Math.abs(GOAL_COMPONENTS.reduce((t, k) => t + pa[i][k], 0) - ac[i].v), Math.abs(GOAL_COMPONENTS.reduce((t, k) => t + pc[i][k], 0) - cl[i].v)); });
    for (const [b, fA, fC] of [['resorted', groupFracs(ac), groupFracs(cl)], ['fixed', frac0, frac0]]) {
      const A = groupMean(pa, ac, fA), C = groupMean(pc, cl, fC);
      out[b][y] = { gap: r0(A.total - C.total), byComponent: Object.fromEntries(GOAL_COMPONENTS.map(k => [k, r0(A[k] - C[k])])),
        exitLossNetOfCreditParts: { expectedExitLossCarried: r0(A._exit), creditBalanceAndLandCreditGain: r0(A._credit) },
        accord: rowOf(Object.fromEntries(GOAL_COMPONENTS.map(k => [k, A[k]]))), currentLaw: rowOf(Object.fromEntries(GOAL_COMPONENTS.map(k => [k, C[k]]))) };
    }
  }
  return { measure: GOAL_NW, ...out, partsSumCheckMaxAbsDollars: r2(maxMismatch), note: 'per P50-P80 household, real Year-0 $; Accord minus current law, same year' };
})();
// DINA post-tax income per adult (health at the common value) by year, both paths, for one group.
// opts.clCache (an object shared across designs) keeps current law's values, which no Accord lever moves.
const dinaPostTaxByYear = (group = 'bottom50') => allYears.map(y => { const a = dinaYear(y, 'A'), key = `${group}|${y}`;
  const C = opts.clCache?.[key] ?? (() => { const c = dinaYear(y, 'C'); return dinaStats(c, c.post).perAdult[group]; })();
  if (opts.clCache) opts.clCache[key] = C;
  return { year: y, A: dinaStats(a, a.post).perAdult[group], C }; });
// DINA post-tax income per adult for one group (health at the common value), split by SCF head-age band
// (AGE_BANDS; BILL, ELON and the added residents are ranked but sit in no band). Re-sorted: each path's
// own group, ranked by post-tax income per adult that year, as dinaStats. Fixed: the Year-0 current-law
// group, the same households on both paths. Real Year-0 $.
const bandOfUnit = units.map((u, i) => i < scf.length ? AGE_BANDS.find(([, lo, hi]) => scf[i].age >= lo && scf[i].age < hi)[0] : null);
const DINA_EDGES = { bottom50: [0, 0.5], p50p80: [0.5, 0.8], p80p99: [0.8, 0.99], top1: [0.99, 1] };
const groupFracOfUnits = (d, arr, [a, b]) => {
  const f = new Float64Array(units.length);
  const pts = d.all.filter(u => !u.added).map(u => ({ i: u.i, w: u.w * u.ea, v: arr[u.i] / (u.w * u.ea) })).sort((x, z) => x.v - z.v);
  const Wt = pts.reduce((t, p) => t + p.w, 0);
  let cw = 0;
  for (const p of pts) { const lo = cw / Wt; cw += p.w; const hi = cw / Wt; if (hi > lo) f[p.i] = Math.max(0, Math.min(hi, b) - Math.max(lo, a)) / (hi - lo); }
  return f;
};
const bandMeans = (d, arr, f) => Object.fromEntries(AGE_BANDS.map(([band]) => {
  let w = 0, v = 0;
  for (const u of d.all) { if (u.added || bandOfUnit[u.i] !== band || !f[u.i]) continue; w += f[u.i] * u.w * u.ea; v += f[u.i] * arr[u.i]; }
  return [band, { perAdult: w > 0 ? v / w : null, adults: w }];
}));
const dinaPostTaxByAge = (y, group = 'p50p80') => {
  const e = DINA_EDGES[group], a = dinaYear(y, 'A'), c = dinaYear(y, 'C'), d0 = dinaYear(0, 'C'), f0 = groupFracOfUnits(d0, d0.post, e);
  const cells = (A, C) => Object.fromEntries(AGE_BANDS.map(([band]) => { const x = A[band], z = C[band];
    return [band, { accord: r0(x.perAdult), currentLaw: r0(z.perAdult), gain: r0(x.perAdult - z.perAdult), gainPct: r2(100 * (x.perAdult / z.perAdult - 1)),
      adultsM: { accord: r2(x.adults / 1e6), currentLaw: r2(z.adults / 1e6) } }]; }));
  return { year: y, group, unit: 'post-tax income per adult, real Year-0 $',
    resorted: cells(bandMeans(a, a.post, groupFracOfUnits(a, a.post, e)), bandMeans(c, c.post, groupFracOfUnits(c, c.post, e))),
    fixed: cells(bandMeans(a, a.post, f0), bandMeans(c, c.post, f0)) };
};

// ── Homeowner credit (ruled card 1, 2026-12-09; default under the core) ──────
// The credit is in the engine (src/lib/macro/homeowner-credit.js; lower owner-occupied land-tax
// receipts on every path) and in section 4 (the unused balance as an asset). This report gives its
// size: the Year-1 home land loss it answers (section 4 home land component, sign flipped: the
// owner-occupied land-value loss by SCF home value net of the existing land-tax credit), the balances
// granted, the cost by year, how the balances end (used on bills, paid in cash to 65+ sellers, lapsed
// at a sale without a new purchase or at death without a spouse), and the net worth gaps with the
// credit on both bases. Incidence groups: households ranked by current-law Year-1 net worth.
// Writes scripts/output/measures/homeowner-compensation.json.
const compOverlay = !full ? null : (() => {
  const GROUPS_W = [['bottom50', 0, 0.5], ['p50p80', 0.5, 0.8], ['p80p99', 0.8, 0.99], ['top1', 0.99, 1]];
  const hh = [...scf.map(x => ({ w: x.wgt, owner: x.houses > 0, loss: Math.max(0, -nwParts(x, 1, true).homeLand), b0: x.creditB0, cl: Object.values(nwParts(x, 1, false)).reduce((a, b) => a + b, 0),
      credit: y => creditValueOf(x, y) })),
    ...synth.map(s => ({ w: s.households, owner: true, loss: Math.max(0, -H.getNW(s.k, 1, ALL, fx).home), b0: 0, cl: H.getNW(s.k, 1, H.BASE_ONLY, fx).total, credit: () => 0 }))];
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
  // Balances granted (nominal Year-1 dollars).
  const ownersW = hh.filter(h => h.b0 > 0).reduce((t, h) => t + h.w, 0), capW = HCS ? hh.filter(h => h.b0 >= HCS.cap - 1e-6).reduce((t, h) => t + h.w, 0) : 0;
  const grantedT = HCS ? HCS.granted / 1e12 : 0;
  const granted = !HCS ? null : { totalNominalT: r2(grantedT), pctOfYear1Gdp: r2(grantedT / rows[0].nominalGdp * 100), ownerHouseholdsWithBalanceM: r2(ownersW / 1e6),
    shareOfOwnersAtCap: r4(capW / ownersW), meanBalance: r0(HCS.granted / HCS.households),
    perHouseholdByGroup: Object.fromEntries(GROUPS_W.map(([g]) => [g, r0(sumG(g, h => h.b0) / sumG(g, () => 1))])),
    perOwnerByGroup: Object.fromEntries(GROUPS_W.map(([g]) => [g, r0(sumG(g, h => h.b0) / Math.max(1, sumG(g, h => h.owner ? 1 : 0)))])),
    shareByGroup: Object.fromEntries(GROUPS_W.map(([g]) => [g, r4(sumG(g, h => h.b0) / hh.reduce((t, h) => t + h.w * h.b0, 0))])),
    householdTotalCheckT: r2(hh.reduce((t, h) => t + h.w * h.b0, 0) / 1e12) };
  // Cost by year (engine rows, nominal $T and % of the Accord's nominal GDP).
  const costByYear = !HCS ? null : Object.fromEntries(rows.map(r => { const c = r.homeownerCredit;
    return [r.year, { onBillsT: c.onBills, cashT: c.cash, principalT: c.principal, pctOfGdp: r4((c.onBills + c.cash + c.principal) / r.nominalGdp * 100), outstandingT: r2(c.balance), holdersM: c.holdersM,
      lapsedAtSaleT: c.lapsedSale, lapsedAtDeathT: c.lapsedDeath }]; }));
  const sum = k => rows.reduce((t, r) => t + r.homeownerCredit[k], 0);
  const endShares = !HCS ? null : { appliedToMortgagePrincipal: r4(sum('principal') / grantedT), usedOnBills: r4(sum('onBills') / grantedT), paidInCashTo65PlusSellers: r4(sum('cash') / grantedT), lapsedAtSaleWithoutPurchase: r4(sum('lapsedSale') / grantedT),
    lapsedAtDeathWithoutSpouse: r4(sum('lapsedDeath') / grantedT), outstandingAtYear35: r4(rows[34].homeownerCredit.balance / grantedT),
    note: 'shares of the nominal balances granted in Year 1; they sum to 1' };
  const lastYear = !HCS ? null : rows.findLast(r => r.homeownerCredit.onBills + r.homeownerCredit.cash > 0)?.year ?? null;
  // Credit asset per household (section 4 component) by current-law Year-1 group.
  const assetByYear = Object.fromEntries([1, 5, 10, 20].map(y => [y, Object.fromEntries(GROUPS_W.map(([g]) => [g, r0(sumG(g, h => h.credit(y)) / sumG(g, () => 1))]))]));
  // Net worth gaps with the credit (section 4, both bases).
  const gapsWithCredit = {
    resorted: Object.fromEntries(['bottom50', 'p50p80'].map(g => { const byY = Object.fromEntries(allYears.map(y => { const v = nwYear(y); return [y, v.accord.groupsPerHousehold[g] - v.currentLaw.groupsPerHousehold[g]]; }));
      return [g, { gapByYear: Object.fromEntries([1, 5, 10, 15, 20, 35].map(y => [y, r0(byY[y])])), firstYearAtOrAboveThereafter: firstYearThereafter(byY) }]; })),
    fixedHousehold: Object.fromEntries(['bottom50', 'p50p80'].map(g => [g, { gapByYear: Object.fromEntries([1, 5, 10, 15, 20, 35].map(y => [y, fixedGroups.catchUp[g].meanGapByYear[y]])),
      firstYearAtOrAboveThereafter: fixedGroups.catchUp[g].firstYearAtOrAboveThereafter }])) };
  // Year-0 homeowners (SCF HOUSES > 0; BILL and ELON left out, no SCF head age, income or mortgage),
  // Year-1 home land loss net of the land-tax credit (minus the section 4 home land component, signed),
  // by head age and by loan-to-value after the loss (SCF MRTHEL over the Accord Year-1 home value
  // net of the loss, both grown as in section 4).
  const homeownerIncidence = (() => {
    const c1 = core(1), dr1 = x => drag(x.k, 1);
    const owners = scf.filter(x => x.houses > 0).map(x => {
      const pA = nwParts(x, 1, true), loss = -pA.homeLand, home = pA.homeValue + pA.homeLand, mort = mortgageAt(x, 1, true);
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
  // Who gets the credit (2026-12-09 request): balances granted and the cost by year (credit on bills
  // plus cash to 65+ sellers, nominal $T) by Year-0 wealth group (households ranked by benchmarked
  // SCF net worth with BILL and ELON, fractional at the edges) and by head age at Year 0. A
  // household's yearly cost is its cell's per-household payment times its own balance over the
  // cell's (as its net worth value). The Year-1 loss after the credit, by head age: the Year-1 home
  // land loss (section 4 home land component, sign flipped) less the credit's value at enactment
  // (the Year-1 payment plus the present value at the end of Year 1 of the rest), real Year-0 $.
  const whoGets = (() => {
    if (!HCS) return null;
    const W_EDGES = [['bottom50', 0, 0.5], ['p50p80', 0.5, 0.8], ['p80p90', 0.8, 0.9], ['p90p99', 0.9, 0.99], ['top1', 0.99, 1]];
    const pts = [...scf.map(x => ({ x, w: x.wgt, nw: x.nw })), ...synth.map(sy => ({ x: null, w: sy.households, nw: sy.nw }))];
    const srt = [...pts].sort((a, b) => a.nw - b.nw), WT = srt.reduce((t, q) => t + q.w, 0); let cw = 0;
    for (const q of srt) { const lo = cw / WT; cw += q.w; const hi = cw / WT; q.f = Object.fromEntries(W_EDGES.map(([g, a, b]) => [g, Math.max(0, Math.min(hi, b) - Math.max(lo, a)) * WT / q.w])); }
    const owners = pts.filter(q => q.x && q.x.houses > 0);
    const AGE_G = [['under35', 0, 35], ['35to54', 35, 55], ['55to64', 55, 65], ['65plus', 65, Infinity]];
    const ageOf = x => AGE_G.find(([, a, b]) => x.age >= a && x.age < b)[0];
    const grantedHh = owners.reduce((t, q) => t + q.w * q.x.creditB0, 0);
    const byGroup = (wOf, groups) => Object.fromEntries(groups.map(g => {
      const ws = owners.map(q => q.w * wOf(q, g)), n = ws.reduce((t, v) => t + v, 0), all = pts.reduce((t, q) => t + q.w * (q.f[g] ?? 0), 0);
      const grant = owners.reduce((t, q, i) => t + ws[i] * q.x.creditB0, 0);
      const cost = Object.fromEntries(allYears.map(y => [y, r4(owners.reduce((t, q, i) => t + ws[i] * creditPaidOf(q.x, y), 0) / 1e12)]));
      const costTotal = Object.values(cost).reduce((t, v) => t + v, 0);
      return [g, { ownerHouseholdsM: r2(n / 1e6), ...(all ? { householdsM: r2(all / 1e6) } : {}), grantedT: r2(grant / 1e12), shareOfGranted: r4(grant / grantedHh),
        meanPerOwner: n > 0 ? r0(grant / n) : null, ownersWithBalanceM: r2(owners.reduce((t, q, i) => t + (q.x.creditB0 > 0 ? ws[i] : 0), 0) / 1e6),
        paidThroughYear35T: r2(costTotal), costByYearT: cost }];
    }));
    const wealth = byGroup((q, g) => q.f[g], W_EDGES.map(([g]) => g));
    const age = byGroup((q, g) => ageOf(q.x) === g ? 1 : 0, AGE_G.map(([g]) => g));
    const engineByYear = Object.fromEntries(allYears.map(y => [y, r4((rows[y - 1].homeownerCredit.onBills + rows[y - 1].homeownerCredit.cash))]));
    const lossAfter = Object.fromEntries(AGE_G.map(([g]) => {
      const xs = owners.filter(q => ageOf(q.x) === g), n = xs.reduce((t, q) => t + q.w, 0);
      const loss = xs.reduce((t, q) => t + q.w * -nwParts(q.x, 1, true).homeLand, 0);
      const credit = xs.reduce((t, q) => t + q.w * creditAtEnactment(q.x), 0);
      const nwCl = xs.reduce((t, q) => t + q.w * Object.values(nwParts(q.x, 1, false)).reduce((a, b) => a + b, 0), 0);
      const netPos = xs.filter(q => -nwParts(q.x, 1, true).homeLand - creditAtEnactment(q.x) > 1).reduce((t, q) => t + q.w, 0);
      return [g, { ownerHouseholdsM: r2(n / 1e6), meanLoss: r0(loss / n), meanCreditValue: r0(credit / n), meanLossAfterCredit: r0((loss - credit) / n),
        lossAfterCreditShareOfNetWorth: r4((loss - credit) / nwCl), shareStillLosing: r4(netPos / n) }];
    }));
    return { unit: 'granted and costs nominal $T (costs: credit on bills plus cash to 65+ sellers, by year); per-owner balances nominal Year-1 $; losses real Year-0 $ at the engine price level',
      target: HCS.target, wealthLinesYear0: CREDIT_LINES, grantedEngineT: r2(HCS.granted / 1e12), grantedHouseholdsT: r2(grantedHh / 1e12),
      byYear0Wealth: wealth, byHeadAge: age, engineCostByYearT: engineByYear,
      year1LossAfterCreditByHeadAge: lossAfter,
      deterministicDebtPctGdp: { year10: { accord: r2(lv(10).debtGdpEnd * 100), currentLaw: r2(lv(10).clDebtGdpEnd * 100) }, year35: { accord: r2(lv(35).debtGdpEnd * 100), currentLaw: r2(lv(35).clDebtGdpEnd * 100) } },
      method: 'Year-0 wealth groups: SCF 2025 households benchmarked to DFA 2025:Q3 plus BILL and ELON, ranked by net worth, fractional at the edges; head age = SCF head age at Year 0; a household\'s balance and yearly payments are its cell\'s scaled by its own balance over the cell\'s; loss after credit = Year-1 home land loss (net of the existing land-tax credit) less the Year-1 credit paid and the present value at the end of Year 1 of the rest; shareStillLosing = owners whose loss exceeds the credit\'s value by more than $1' };
  })();
  return { generated: 'scripts/measures/household-report.mjs (homeowner credit)', note: 'The credit is a default under the macro core (src/lib/macro/homeowner-credit.js); engine values are nominal $T, household values real Year-0 dollars at the engine price level.',
    principalPaydown: HCS ? { totalNominalT: r2(HCS.principal / 1e12), ownersM: r2(HCS.principalOwners / 1e6), underwaterGapAtEnactmentT: r2(HCS.underwaterGap / 1e12), shareOfGapLeft: r4(HCS.underwaterLeft),
      note: 'owners under water after the land loss apply balance to mortgage principal at enactment up to zero equity (Brayden 2026-12-09); the existing under-water deferral and cover are scaled by shareOfGapLeft. By group and age: household-report.json ownerLossMeasures.' } : null,
    rule: 'Owners of a primary home at enactment: a personal credit equal to the Year-1 land-tax loss net of the existing land-tax credit, up to $50,000 (Year-1 dollars); an owner under water after the land loss applies balance to mortgage principal at enactment up to zero equity; pays 60% of each year\'s land-tax bill until used; carries to the next home bought and to a surviving spouse; an owner who sells and does not buy again is paid the rest in cash at 60% of the last bill a year, at any age (homeownerCreditExitCash, ruled 2026-12-10; off: only owners 65+, otherwise lapsing 3 years after the sale); it ends at death with no spouse. Bottom-80%-of-income owners still under water after the paydown have the rest of the gap paid to principal (homeownerUnderwaterRelief, ruled 2026-12-10).',
    rates: { source: 'scripts/measures/data/owner-mobility.json (AHS 2023) for sales and purchases by age; CDC 2023 life table (src/lib/age-profile.js) for deaths', saleAndPurchaseByAge: HC.OWNER_SALE_BY_AGE.map(([age, sale, again]) => ({ fromAge: age, saleRate: sale, shareBuyingAgain: again })) },
    year1HomeLandLoss: loss, year1RealGdpT: r2(gdp1 / 1e12), granted, costByYear, lastYearOfUse: lastYear, endShares, creditAssetPerHouseholdByGroup: assetByYear, whoGets,
    gapsWithCredit, homeownerIncidence,
    method: 'Loss = Accord Year-1 home land component (owner-occupied land-value loss by SCF home value net of the land-tax credit), SCF households benchmarked to DFA plus BILL and ELON (no credit, U23). Groups by current-law Year-1 net worth. Credit balances from the engine cells (homeowner-credit-cells.json) scaled to each SCF owner household by its home value; gaps as section 4 (resorted: each path re-ranked; fixedHousehold: Year-0 net worth groups), firstYearAtOrAboveThereafter over Years 1-35.' };
})();

const report = !full ? null : {
  generated: 'scripts/measures/household-report.mjs', params: 'BASE_PARAMS, macroCoreOn true, deterministic central case', years: YEARS,
  deflator: 'engine price level (no VAT/FAT pass-through; producer prices), Year 0 = FY2025 dollars',
  wageTest: { result: wageTest, allYears: wageTestAllYears, firstYearAtOrAboveThereafter: firstYearAtOrAbove, withCoverage: wageTestWithCoverage, groups: wageGroups, addedResidents: wageAdded,
    note: 'Total compensation per hour moves with the core marginal product of labor per native hour; the index is common to every group.' },
  consumptionTax,
  netWorth: { year0: nw0, years: netWorthYears, fixedGroups, transitions, addedResidentsPerPerson: Object.fromEntries(YEARS.map(y => [y, addedNW[y]])),
    goalNetWorthByHeadAge: goalCatchUpByAge, p50p80GoalGapByComponent: p5080GoalDecomp,
    catchUpByMeasure: { measures: { total: 'net worth as in years', excludingHousing: 'without owner-occupied home value, home land component and mortgage (the homeowner credit balance kept)', landAtCurrentLaw: 'owner-occupied land at current law\'s land price on both paths, less the expected realized exit loss (measure b, gross of the credit, carried at the land capitalization rate)' }, resortedAndFixed: netWorthCatchUp },
    method: 'SCF 2025 households benchmarked to DFA 2025:Q3 wealth-group counts and net worth; Gini by the Lorenz trapezoid on household-level points, negatives kept; median = weighted 50th percentile household.' },
  dina: { year0: dina0, widPretaxShares2025: S.widPretax['2025'], widTopPt1Share2025: S.widTopPt1['2025'], topPt1KeyScale: r4(topScale), years: dinaYears,
    method: 'Piketty-Saez-Zucman (2018) items and incidence (appendix sections in household-report.mjs); equal-split adults; national income net of depreciation; national income deflator; theory calls 2026-12-07 (Claude interpretation, Brayden may reverse). preTax is the PSZ market-price series (comparable with WID); preTaxFactorCost leaves out sales and excise taxes (incl. VAT and FAT) and is deflated by the producer price level, the headline for the ownership pillars (framework 2.2). State and local taxes and spending other than Medicaid are outside post-tax income (U18; accepted 2026-12-07 for now).' },
  ownerLossMeasures: (({ exitLossOf, ...o }) => ({ ...o, limits: { ...o.limits, a: { ...o.limits.a, shareOver: r4(o.limits.a.shareOver) }, b: { ...o.limits.b, shareOver: r4(o.limits.b.shareOver) }, bOld: { ...o.limits.bOld, shareOver: r4(o.limits.bOld.shareOver) } },
    exitRates: { care: { source: 'Hurd, Michaud and Rohwedder (2017), PNAS 114(37):9838-9842, p. 9840: 27.0% of individuals age 57 will have a long (over 100 days) nursing home stay; https://pmc.ncbi.nlm.nih.gov/articles/PMC5603996/', lifetimeFrom57: HC.LONG_STAY_LIFETIME_FROM_57, hazardScaleOnDeathRate: r4(HC.CARE_HAZARD_SCALE), hazardAt: Object.fromEntries([60, 70, 80, 85, 90].map(a => [a, r4(HC.careHazard(a))])), tag: 'D (age profile proportional to the CDC 2023 death rate)' }, downsizing: { landShareGivenUp: P.ownerDownsizeLandShare ?? null, rebuyersCostsDecreasedByAge: HC.OWNER_DOWNSIZE_BY_AGE, source: 'scripts/measures/data/owner-mobility.json (AHS 2023 MVG1COST)', tag: 'U29' } } }))(ownerLoss),
  decompositions: { dinaItemGapsPerAdult: dinaItemGaps, wageGap: decompWage, netWorthByComponent: decompNetWorth, netWorthYear30To35: decompNw3035, netWorthP50P80: p5080 },
  unsourced,
};
return { report, compOverlay, api: { P, res0, rows, ownerLoss, nwVariantGaps, goalGapsByAge, AGE_BANDS, catchUpOf, dinaPostTaxByYear, dinaPostTaxByAge, NW_VARIANTS, topScale } };
}

// Sale cover and sale clearing priced on the design's own relief recipients and path. The engine books
// them from a series (params.saleOutlaySeries) that the household layer computes from the engine's
// path, so the design's series is a fixed point: start from the series the run would otherwise use
// (fiscal-engine.js saleOutlaysOf; for the core-on default, sale-outlays.json, itself this fixed point)
// and repeat until the series the household layer returns equals the series the run booked to within
// tol (share of nominal GDP; 1e-15 is about $0.03 at Year-0 GDP). Returns the converged params and the
// household measures of that run (opts as householdMeasures; full false unless set).
export function withOwnSaleOutlays(M, P, opts = {}, { tol = 1e-15, maxIter = 8 } = {}) {
  const diff = (a, b) => { let m = 0; for (const k of ['cover', 'clearing']) { const x = a[k] ?? [], y = b[k] ?? []; for (let i = 0; i < Math.max(x.length, y.length); i++) m = Math.max(m, Math.abs((x[i] ?? 0) - (y[i] ?? 0))); } return m; };
  let s = M.F.saleOutlaysOf(P);
  for (let k = 1; k <= maxIter; k++) {
    const p = { ...P, saleOutlaySeries: s }, result = householdMeasures(M, p, { full: false, ...opts });
    const out = result.api.ownerLoss.saleOutlaySeries, next = { cover: out.cover, clearing: out.clearing }, change = diff(next, s);
    if (change <= tol) return { P: p, result, iterations: k, change };
    s = next;
  }
  throw new Error(`withOwnSaleOutlays: no fixed point within ${maxIter} passes`);
}
