// Macro core report (BUILD-BRIEF pieces 1-3; closure ruled 2026-12-07, fourth ruling; deficit offsets,
// Tobin's q and the equity premium, sixth ruling): checks against sources, the core-on vs core-off
// comparison (core off at the site defaults, BASE_PARAMS; core on at CORE_BASE_PARAMS, the core-on default design #2044), the cases, the per-person and gap diagnostics, debt
// dynamics, the current-law check against CBO and the validation targets. Cases that change current
// law (debt effect, equity premium, world rate) re-calibrate the deficit-offset coefficients
// (calibrate-crowding.mjs). Writes scripts/output/measures/core-report.json.
// Provenance: engine inputs in src/lib/fiscal-engine.js; core inputs in src/lib/macro/inputs.js
// (FRED series fetched 2026-12-07 by scripts/measures/fetch-sources.mjs); CBO baseline in
// src/lib/cbo-baseline.js (CBO February 2026). Deterministic; no randomness.
// Run: node scripts/measures/core-report.mjs
import { createServer } from 'vite';
import { writeFileSync, mkdirSync } from 'node:fs';
import { reportArgs } from './lib/report-args.mjs';
import { casesOf, engineCase, CASE_NOTE } from './lib/cautious-cases.mjs';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const C = await server.ssrLoadModule('/src/lib/cbo-baseline.js');
const I = await server.ssrLoadModule('/src/lib/macro/inputs.js');
const G = await server.ssrLoadModule('/src/lib/macro/growth-core.js');
const PS = await server.ssrLoadModule('/src/lib/macro/public-sector.js');
const FG = await server.ssrLoadModule('/src/lib/macro/fiscal-gap.js');
const { calibrateOffsets, measureSplit } = await import('./calibrate-crowding.mjs');

// --params / --out (lib/report-args.mjs): another design on the core-on side; core off stays at the site defaults.
const { overrides, outDir, custom } = reportArgs();
const P = F.BASE_PARAMS, CP = { ...F.CORE_BASE_PARAMS, ...overrides };
const off = F.runFiscalSimulation(P, 75);
const on = F.runFiscalSimulation(CP, 75);
const on35 = F.runFiscalSimulation(CP, 35);
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
const YEARS = [1, 10, 30, 35];
const row = (res, y) => res.rows[y - 1];

// Horizon invariance: the 35-year run must equal the first 35 years of the 75-year run.
const horizonInvariant = on35.rows.every((r, i) => r.debtToGdp === on.rows[i].debtToGdp && r.clDebtToGdp === on.rows[i].clDebtToGdp);

// Headline comparison. Core off has no national-income account; GDP per person is shown instead.
const realGdpPc = r => Math.round(r.nominalGdp * 1e12 / r.priceLevel / r.population);
const clRealGdpPcOff = (r, y) => Math.round(r.clNominalGdp * 1e12 / r.priceLevel / (P.startingPopulation * Math.pow(1 + P.populationGrowthRate, y)));
const headline = YEARS.map(y => {
  const a = row(on, y), b = row(off, y);
  return {
    year: y,
    coreOn: {
      accord: { debtToGdp: a.debtToGdp, realNationalIncomePerCap: a.macro.realNationalIncomePerCap, realGdpPerCap: a.macro.realGdpPerCap, ratePct: a.effectiveRate },
      currentLaw: { debtToGdp: a.clDebtToGdp, realNationalIncomePerCap: a.macro.clRealNationalIncomePerCap, realGdpPerCap: a.macro.clRealGdpPerCap, ratePct: a.clEffectiveRate },
    },
    coreOff: {
      accord: { debtToGdp: b.debtToGdp, realNationalIncomePerCap: null, realGdpPerCap: realGdpPc(b), ratePct: b.effectiveRate },
      currentLaw: { debtToGdp: b.clDebtToGdp, realNationalIncomePerCap: null, realGdpPerCap: clRealGdpPcOff(b, y), ratePct: b.clEffectiveRate },
    },
  };
});

// Interest-rate path with each term's contribution (points).
const rateTerms = [1, 5, 10, 20, 30, 35].map(y => ({ year: y, accord: row(on, y).macro.rate, currentLaw: row(on, y).macro.clRate }));

// Current law: core vs the engine's CBO-based path vs CBO's published debt; growth vs CBO; K/Y vs BEA.
const cboDebt = Object.entries(C.CBO_DEBT_PUBLIC).filter(([fy]) => +fy >= 2026).map(([fy, d]) => {
  const y = +fy - 2025;
  return { fy: +fy, year: y, cbo: d, coreOn: row(on, y).clDebtToGdp, coreOff: row(off, y).clDebtToGdp,
    rateCoreOn: row(on, y).clEffectiveRate, rateCoreOff: row(off, y).clEffectiveRate, rateCbo: r2(C.cboEcon(+fy).rate * 100) };
});
const clGrowth = [1, 5, 10, 20, 30, 35].map(y => ({ year: y, coreOnPct: row(on, y).macro.clRealGdpGrowthPct, cboPct: r3(C.cboEcon(2025 + y).realGrowth * 100), coreOffPct: P.baseRealGdpGrowth * 100 }));
const capitalOutput = [1, 5, 10, 20, 30, 35, 50].map(y => ({ year: y, currentLaw: row(on, y).macro.clCapitalOutput, accord: row(on, y).macro.capitalOutput }));

// Company values at enactment (Tobin's q): current law's Year-0 value equals Z.1 by construction;
// the Accord's adds the repeal increase in q. Private holders keep privateShare of the present value
// of expected payouts after the public fund's and worker trusts' stakes (discounted at the Treasury
// real rate plus the premium plus inflation, the last pass's paths).
const atEnactment = (res, label) => {
  const M = res.macroState, cl = G.valuesYear0(M, 'C'), ac = G.valuesYear0(M, 'A'), Y0 = P.startingGdp;
  return { label, q: { currentLaw: r3(cl.q), accord: r3(ac.q) },
    currentLaw: { nfcEquityPctGdp: r1(cl.nfc / Y0 * 100), totalEquityPctGdp: r1(cl.equity / Y0 * 100), evPctGdp: r1(cl.ev / Y0 * 100) },
    accord: { nfcEquityPctGdp: r1(ac.nfc / Y0 * 100), totalEquityPctGdp: r1(ac.equity / Y0 * 100), totalEquityVsCurrentLawPct: r1((ac.equity / cl.equity - 1) * 100),
      privateShareOfValuePct: r1(ac.privateShare * 100), privateHoldersVsCurrentLawPct: r1((ac.equity * ac.privateShare / cl.equity - 1) * 100) },
    z1: { nfcEquityPctGdp: r1(M.nfcEq0 / Y0 * 100), financialEquityPctGdp: r1(M.finEq0 / Y0 * 100), passThroughEquityPctGdp: r1(M.passEq0 / Y0 * 100), nfcDebtPctGdp: r1(I.NFC_DEBT_GDP * 100),
      replacementCostPctGdp: r1(M.rc0 / Y0 * 100), q0: r3(M.q0) } };
};

// Holdings at market, nominal $T and % of GDP.
const holdings = YEARS.map(y => { const r = row(on, y); return { year: y, treasuryTranche: r.treasuryEquity, citizenUnits: r.citizenEquity, workerTrust: r.workerEquity,
  privateUnits: r.privateUnitEquity, totalEquityValue: r.macro.equityValue, pctGdp: { tranche: r1(r.treasuryEquity / r.nominalGdp * 100), citizen: r1(r.citizenEquity / r.nominalGdp * 100), worker: r1(r.workerEquity / r.nominalGdp * 100) },
  coreOff: { treasuryTranche: row(off, y).treasuryEquity, citizenUnits: row(off, y).citizenEquity, workerTrust: row(off, y).workerEquity } }; });

// Cases (sixth ruling): central = world rate B ('cbo'), s = 2 bp, Damodaran premium 4.01%, q +10%
// at enactment, reverting toward the pre-enactment level. Debt effect 1 and 3 bp, premium 1 point either side and world rate A
// re-calibrate the deficit offsets on their own current law; the q cases leave current law as it is.
const run = extra => F.runFiscalSimulation({ ...CP, ...extra }, 75);
const ERP = I.EQUITY_PREMIUM_DAMODARAN_2025_10, SPREAD = I.EQUITY_PREMIUM_CASE_SPREAD;
const CASE_DEFS = {
  B: {}, B_s1: { macroDebtRateBp: I.DEBT_RATE_BP.low }, B_s3: { macroDebtRateBp: I.DEBT_RATE_BP.high },
  B_erpLow: { macroErp: ERP - SPREAD }, B_erpHigh: { macroErp: ERP + SPREAD }, A: { macroWorldRate: 'flat' },
};
const offsets = { B: { crowding: I.DEFICIT_CROWDING, savingCoef: I.DEFICIT_SAVING_COEF } };
for (const [k, extra] of Object.entries(CASE_DEFS)) if (k !== 'B') {
  const c = calibrateOffsets(F, { ...P, ...extra }, I.DEFICIT_OFFSETS);
  offsets[k] = { crowding: c.crowding, savingCoef: c.savingCoef };
}
const caseParams = Object.fromEntries(Object.entries(CASE_DEFS).map(([k, extra]) => [k, { ...extra, macroDeficitCrowding: offsets[k].crowding, macroPrivateSavingOffset: offsets[k].savingCoef }]));
Object.assign(caseParams, { B_q065: { macroQRepeal: I.Q_REPEAL.low }, B_q15: { macroQRepeal: I.Q_REPEAL.high }, B_qPermanent: { macroQRepealPath: 'permanent' } });
const cases = Object.fromEntries(Object.entries(caseParams).map(([k, extra]) => [k, k === 'B' ? on : run(extra)]));
const WORLD = { B: 'cbo', A: 'flat' };
const caseTable = res => YEARS.map(y => { const r = row(res, y); return { year: y,
  accord: { debtToGdp: r.debtToGdp, realNationalIncomePerCap: r.macro.realNationalIncomePerCap, ratePct: r.effectiveRate },
  currentLaw: { debtToGdp: r.clDebtToGdp, realNationalIncomePerCap: r.macro.clRealNationalIncomePerCap, ratePct: r.clEffectiveRate } }; });
const caseTables = Object.fromEntries(Object.entries(cases).map(([k, res]) => [k, { params: caseParams[k], equityPremiumPct: r3(res.macro.equityPremium * 100), convergence: res.macro, rows: caseTable(res) }]));
const year35Debt = Object.fromEntries(Object.entries(cases).map(([k, res]) => [k, { accord: row(res, 35).debtToGdp, currentLaw: row(res, 35).clDebtToGdp }]));

// Whether the engine's 10% ceiling (and the 0.5% floor) binds, years 1-75.
const clampYears = res => Object.fromEntries([['accord', 'rate', 'effectiveRate'], ['currentLaw', 'clRate', 'clEffectiveRate']].map(([name, k, e]) => {
  const c = res.rows.filter(r => r.macro[k].clamp !== 0 && r[e] >= 9.99).map(r => r.year), f = res.rows.filter(r => r.macro[k].clamp !== 0 && r[e] <= 0.51).map(r => r.year);
  return [name, { ceilingFirstYear: c[0] ?? null, ceilingYearsBound: c.length, floorFirstYear: f[0] ?? null, floorYearsBound: f.length }];
}));
const rateClamps = Object.fromEntries(Object.entries(cases).map(([k, res]) => [k, clampYears(res)]));

const perCase = fn => Object.fromEntries(Object.keys(WORLD).map(w => [w, fn(cases[w])]));
// Rate terms (points) by year.
const rateTermsByCase = perCase(res => [1, 5, 10, 20, 30, 35].map(y => ({ year: y, accord: row(res, y).macro.rate, currentLaw: row(res, y).macro.clRate })));
// Net foreign liabilities / GDP (start of year, on last year's GDP) and borrowing from abroad.
const foreignPosition = perCase(res => [1, 5, 10, 20, 30, 35, 50, 75].map(y => { const m = row(res, y).macro; return { year: y,
  accord: { nflPctGdp: m.netForeignLiabilitiesPctGdpStart, borrowingPctGdp: m.saving.accord.borrowingFromAbroadPctGdp },
  currentLaw: { nflPctGdp: m.clNetForeignLiabilitiesPctGdpStart, borrowingPctGdp: m.saving.currentLaw.borrowingFromAbroadPctGdp } }; }));
// Debt dynamics by year: primary balance, average rate on debt, nominal GDP growth.
const debtDynamics = perCase(res => [1, 2, 3, 5, 10, 15, 20, 25, 30, 35].map(y => { const r = row(res, y); return { year: y, accordDebt: r.debtToGdp, ...r.macro.debtDynamics, currentLawDebt: r.clDebtToGdp }; }));
const capitalOutputByCase = perCase(res => [1, 5, 10, 20, 30, 35, 50].map(y => ({ year: y, currentLaw: row(res, y).macro.clCapitalOutput, accord: row(res, y).macro.capitalOutput })));

// Diagnostic (i): real national income per person (Year-0 dollars), Year-0 population and their
// descendants vs added residents. Labor income is (1 - alpha) of output, split by effective labor;
// the rest of national income goes all to the Year-0 population (bound A) or per person (bound B).
// The engine does not track added residents' descendants apart from added residents.
const ALPHA = I.CAPITAL_ELASTICITY;
const perPerson = res => YEARS.map(y => {
  const L = row(res, y).macro.levels;
  const arrivals = L.pop - L.nativePop, labor = (1 - ALPHA) * L.realGdp, rest = L.realNationalIncome - labor;
  const laborNative = labor * L.nativePop / L.laborPeople, laborArr = labor - laborNative;
  return { year: y, currentLaw: { year0PopAndDescendants: Math.round(L.clRealNationalIncome / L.nativePop) },
    accord: { addedResidents: Math.round(arrivals), addedResidentsShareOfPopPct: r2(arrivals / L.pop * 100), allResidents: Math.round(L.realNationalIncome / L.pop),
      year0PopAndDescendants: { boundA: Math.round((laborNative + rest) / L.nativePop), boundB: Math.round(laborNative / L.nativePop + rest / L.pop) },
      addedResidentsPerPerson: { boundA: arrivals > 0 ? Math.round(laborArr / arrivals) : null, boundB: arrivals > 0 ? Math.round(laborArr / arrivals + rest / L.pop) : null } } };
});
const perPersonDiag = perCase(perPerson);

// Diagnostic (ii): log-point decomposition (x100) of the Accord-vs-current-law gap in real national
// income per person. ln(NI/pop) = ln A + alpha ln(K/(L h)) + ln(L/pop) + ln h + ln(channels)
// + ln(Y/Ypot) + ln(NI/Y); TFP A is common to both paths; current law has h = 1, channels = 1, L = pop.
const lp = v => r2(v * 100);
const decompose = res => [1, 10, 35].map(y => {
  const L = row(res, y).macro.levels;
  if (!(L.realNationalIncome > 0) || !(L.clRealNationalIncome > 0)) return { year: y, undefinedBecause: 'national income not positive' };
  const parts = {
    populationComposition: lp(Math.log(L.laborPeople / L.pop)),
    hours: lp(Math.log(L.hours)),
    capitalPerWorker: lp(ALPHA * (Math.log(L.capital / (L.laborPeople * L.hours)) - Math.log(L.clCapital / L.nativePop))),
    productivityChannels: lp(Math.log(L.channels)),
    netIncomePaidAbroad: lp(Math.log(L.realNationalIncome / L.realGdp) - Math.log(L.clRealNationalIncome / L.clRealGdp)),
    cycle: lp(Math.log(L.realGdp / L.yPot) - Math.log(L.clRealGdp / L.clYPot)),
  };
  const total = lp(Math.log(L.realNationalIncome / L.pop) - Math.log(L.clRealNationalIncome / L.nativePop));
  return { year: y, totalLogPts: total, ...parts, residual: r2(total - Object.values(parts).reduce((t, v) => t + v, 0)) };
});
const gapDecomposition = perCase(decompose);

// Validation only, current law, Years 1-75. (a) Saving-investment: OLS of domestic net investment /
// GDP on domestic (private plus federal) net saving / GDP, levels and yearly changes, beside the US
// 1990-2024 slope on changes (0.69). (b) Twin deficits: OLS of borrowing from abroad / GDP on the
// federal deficit / GDP, levels and yearly changes, beside Chinn and Ito (TWIN_DEFICIT_RANGE).
const ols = (xs, ys) => { const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  const sxy = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0), sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0), syy = ys.reduce((a, y) => a + (y - my) ** 2, 0);
  return { slope: r3(sxy / sxx), correlation: r3(sxy / Math.sqrt(sxx * syy)), n }; };
const diff = a => a.slice(1).map((v, i) => v - a[i]);
const both = (x, y) => ({ levels: ols(x, y), yearlyChanges: ols(diff(x), diff(y)) });
const validationOf = (res, k) => {
  const sv = res.rows.map(r => r.macro.saving.currentLaw);
  const saving = sv.map(v => v.privateSavingPctGdp + v.federalSavingPctGdp), inv = sv.map(v => v.domesticInvestmentPctGdp);
  const split = measureSplit(F, { ...P, ...caseParams[k] }, offsets[k].crowding, offsets[k].savingCoef);
  return { savingInvestment: { target: I.SAVING_INVESTMENT_SLOPE_US, ...both(saving, inv),
      addedDeficitExperiment: r3(split.cumulativeYears1to35.investment / (split.cumulativeYears1to35.privateSaving - 1)) },
    foreignBorrowingPerPointOfDeficit: { target: I.TWIN_DEFICIT_RANGE, ...both(sv.map(v => -v.federalSavingPctGdp), sv.map(v => v.borrowingFromAbroadPctGdp)),
      addedDeficitExperiment: { cumulativeYears1to35: r3(split.cumulativeYears1to35.borrowingFromAbroad), year35Flow: r3(split.year35Flow.borrowingFromAbroad) } },
    deficitSplit: { target: I.DEFICIT_OFFSETS, ...split },
    debtRateBpPerPoint: { byConstruction: I.DEBT_RATE_BP.central, addedDeficitExperimentYear35: r3(split.rateBpPerPointOfDebtYear35) } };
};
const validation = Object.fromEntries(Object.keys(WORLD).map(w => [w, validationOf(cases[w], w)]));
// Split with the rate channel alone and CBO's 43 cents as the coefficient (central case).
const rateChannelOnly = measureSplit(F, P, 0, I.DEFICIT_OFFSETS.privateSaving);

// Current-law check against CBO (FY2030, 2036, 2046, 2056): debt/GDP and the average rate, and the
// debt gap split into the average nominal rate, inflation, real growth and the primary balance.
// Both paths are rebuilt with d_t = d_{t-1} (1 + i_t) / ((1 + g_t)(1 + pi_t)) + primary deficit_t
// from d = CBO's FY2025 debt; each factor's contribution is its Shapley value (average over the 24
// orders of switching factors from CBO's to the engine's). The rebuilt-vs-actual residuals are shown.
const CHECK_FY = [2030, 2036, 2046, 2056];
const perms = arr => arr.length <= 1 ? [arr] : arr.flatMap((x, i) => perms([...arr.slice(0, i), ...arr.slice(i + 1)]).map(p => [x, ...p]));
const clCheck = res => {
  const N = 31, eng = [], cbo = [];
  for (let yr = 1; yr <= N; yr++) {
    const L = row(res, yr).macro.levels, e = C.cboEcon(2025 + yr), sh = C.cboFiscalShares(yr);
    eng.push({ rate: L.clRate, inflation: P.inflationRate, growth: L.clRealGrowth, primary: L.clNoninterestGdp - L.clRevGdp });
    cbo.push({ rate: e.rate, inflation: e.inflation, growth: e.realGrowth, primary: sh.noninterest - sh.revenue });
  }
  const d0 = C.CBO_DEBT_PUBLIC[2025] / 100;
  const path = use => { let d = d0; return eng.map((x, t) => { const f = k => (use.has(k) ? eng : cbo)[t][k];
    d = d * (1 + f('rate')) / ((1 + f('growth')) * (1 + f('inflation'))) + f('primary'); return d; }); };
  const K = ['rate', 'inflation', 'growth', 'primary'];
  const full = path(new Set(K)), none = path(new Set());
  const contrib = Object.fromEntries(K.map(k => [k, Array(N).fill(0)]));
  const P24 = perms(K);
  for (const order of P24) { const on_ = new Set(); let prev = none;
    for (const k of order) { on_.add(k); const cur = path(on_); cur.forEach((v, t) => { contrib[k][t] += (v - prev[t]) / P24.length; }); prev = cur; } }
  return CHECK_FY.map(fy => { const t = fy - 2026, yr = t + 1, r = row(res, yr);
    return { fy, year: yr, debt: { engine: r.clDebtToGdp, cbo: C.CBO_DEBT_PUBLIC[fy], gapPts: r1(r.clDebtToGdp - C.CBO_DEBT_PUBLIC[fy]) },
      averageRatePct: { engine: r.clEffectiveRate, cbo: r2(C.cboEcon(fy).rate * 100) }, inflationPct: { engine: P.inflationRate * 100, cbo: r2(C.cboEcon(fy).inflation * 100) },
      gapDecompositionPts: { total: r1((full[t] - none[t]) * 100), ...Object.fromEntries(K.map(k => [k, r1(contrib[k][t] * 100)])) },
      residualPts: { engineRebuiltLessEngine: r2(full[t] * 100 - r.clDebtToGdp), cboRebuiltLessCboPublished: r2(none[t] * 100 - C.CBO_DEBT_PUBLIC[fy]) },
      sharesPctGdp: { revenue: { engine: r3(r.macro.levels.clRevGdp * 100), cbo: r3(C.cboFiscalShares(yr).revenue * 100) },
        noninterest: { engine: r3(r.macro.levels.clNoninterestGdp * 100), cbo: r3(C.cboFiscalShares(yr).noninterest * 100) } } }; });
};
const currentLawVsCbo = perCase(clCheck);
// Largest gap between the engine's current-law revenue and noninterest shares and CBO's, Years 1-75.
const shareGaps = perCase(res => { let rev = 0, non = 0, ry = null, ny = null;
  res.rows.forEach((r, i) => { const L = r.macro.levels, sh = C.cboFiscalShares(i + 1);
    const dr = Math.abs(L.clRevGdp - sh.revenue), dn = Math.abs(L.clNoninterestGdp - sh.noninterest);
    if (dr > rev) { rev = dr; ry = i + 1; } if (dn > non) { non = dn; ny = i + 1; } });
  return { revenueMaxGapPts: r3(rev * 100), noninterestMaxGapPts: r3(non * 100) }; });

// Saving and investment flows (% of GDP).
const saving = perCase(res => [1, 5, 10, 20, 30, 35].map(y => ({ year: y, ...row(res, y).macro.saving })));

const M0 = on.macroState;
const calibration = { worldRealRateYear1Pct: { B: r3(cases.B.rows[0].macro.rate.worldReal), A: r3(cases.A.rows[0].macro.rate.worldReal) },
  debtRateBp: I.DEBT_RATE_BP, debtGdpYear0Pct: r2(M0.d0 * 100), nflYear0PctGdp: r2(M0.n0 * 100),
  otherInvestmentNetOfOtherSavingPctGdp: r3(M0.o * 100), foreignBorrowingYear1PctGdp: I.FOREIGN_BORROWING_GDP * 100, netPrivateSavingRate: I.NET_PRIVATE_SAVING_RATE,
  equityPremiumPct: r3(M0.erp * 100), deficitReferencePctGdp: r3(M0.deficitRef * 100), deficitOffsetCoefficients: offsets,
  tobinQ: { q0: r3(M0.q0), replacementCostPctGdp: r1(M0.rc0 / P.startingGdp * 100), repealIncrease: I.Q_REPEAL, reversionSpeed: I.Q_REVERSION_SPEED } };
// Tobin's q, equity value and payout yield by year.
const qPath = [1, 2, 5, 10, 20, 30, 35, 50].map(y => { const m = row(on, y).macro; return { year: y, accord: { q: m.tobinQ, equityPctGdp: m.equityValuePctGdp, payoutYieldPct: m.payoutYieldPct },
  currentLaw: { q: m.clTobinQ, equityPctGdp: m.clEquityValuePctGdp, payoutYieldPct: m.clPayoutYieldPct } }; });
const valuesAtEnactment = ['B', 'B_q065', 'B_q15', 'B_qPermanent'].map(k => atEnactment(cases[k], k));

const out = { generated: new Date().toISOString().slice(0, 10), convergence: on.macro, horizonInvariant, headline, rateTerms: rateTermsByCase, currentLaw: { debtVsCbo: cboDebt, growth: clGrowth },
  capitalOutput: capitalOutputByCase, capitalOutputSource: { bea2024: r3(I.CAPITAL_OUTPUT_2024), ...I.CAPITAL_OUTPUT_HISTORY }, valuesAtEnactment, qPath, holdings,
  caseTables, year35Debt, rateClamps, foreignPosition, debtDynamics, perPersonDiag, gapDecomposition, validation, rateChannelOnly, currentLawVsCbo, shareGaps, saving, calibration,
  diagnostics: [1, 5, 10, 30, 35].map(y => ({ year: y, ...row(on, y).macro, amcfOwnershipPct: row(on, y).amcfOwnershipPct, workerOwnershipPct: row(on, y).workerOwnershipPct, growthTax: row(on, y).growthTax, growthTaxCoreOff: row(off, y).growthTax })) };
// Growth-gap rate term: the core-on default design under the default and the two cautious cases (lib/cautious-cases.mjs).
out.growthRateCautiousCases = { note: CASE_NOTE, ...Object.fromEntries(Object.entries(casesOf(F)).map(([k, o]) => [k, engineCase(F, PS, { ...CP, ...o }, FG)])) };
// The citizen fund's spare cash: citizens' dividend cash first buys units other citizens sell (and units
// the Treasury sells); of what is left, the share citizens elect to take as cash is paid out
// (macroSpareCashElection) and the rest is reinvested in the diversified pool (fiscal-engine.js
// fundDiversified). Units citizens' cash does not buy go to private buyers up to their cap, then to the
// Treasury. $T nominal at Years 1, 10, 20 and 35, the first year the pool holds anything, and the
// last year (75 years).
{ const flows = y => { const r = row(on, y); return { citizensSellUnitsT: r.citizenWithdrawals, boughtWithCitizensDividendCashT: r.citizenWithdrawalBuys, citizensBuyTreasurySalesT: r3(r.citizenUnitPurchases - r.citizenWithdrawalBuys),
    boughtByPrivateBuyersT: r.privateWithdrawalBuys, boughtByTreasuryT: r3(r.treasuryRetireeBuys + r.treasuryUnitPurchases),
    spareCashT: r.citizenSpareCash, electedCashT: r.citizenSpareCashPaid, reinvestedInPoolT: r3(r.citizenSpareCash - r.citizenSpareCashPaid),
    poolBalanceT: r.fundDiversified, poolPctGdp: r2(r.fundDiversified / r.nominalGdp * 100),
    poolShareOfFundHoldings: r3(r.fundDiversified / (r.fundDomestic + r.fundDiversified)) }; };
  const first = on.rows.findIndex(r => r.fundDiversified > 0), years = [...new Set([1, 10, 20, 35, ...(first < 0 ? [] : [first + 1]), on.rows.length])].sort((a, b) => a - b);
  out.citizenFundPool = { note: 'citizens\' dividend cash buys units other citizens sell, then Treasury unit sales; of the spare cash left, the share citizens elect to take as cash dividends is paid out (electedCashT; macroSpareCashElection, 15%, Chetty et al. 2014) and the rest is reinvested in the diversified pool (a market-weighted index of all shares outside the US, developed and emerging, in the macro core); poolBalanceT is the pool at year end; units citizens\' cash leaves unbought go to private buyers up to their cap, then the Treasury; $T nominal',
    spareCashElection: CP.macroSpareCashElection,
    firstYearPoolAboveZero: first < 0 ? null : first + 1, horizonYears: on.rows.length,
    electedCashTotalT: r3(on.rows.reduce((t, r) => t + (r.citizenSpareCashPaid ?? 0), 0)), ...Object.fromEntries(years.map(y => [y, flows(y)])) }; }
out.fiscalGap35 = { headline: 'gap35ToYear0Share', note: 'the permanent change in the primary balance, % of each path\'s GDP from Year 1, that brings perimeter net financial worth to its Year-0 share of GDP by Year 35 (headline, gap35ToYear0Share) or to zero (gap35ToZero); positive: tightening needed; src/lib/macro/fiscal-gap.js fiscalGap35, framework section 2.3', ...out.growthRateCautiousCases.default.fiscalGap35PctGdp };
if (custom) out.paramOverrides = overrides;
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/core-report.json`, JSON.stringify(out, null, 2));
const { diagnostics, ...summary } = out;
console.log(JSON.stringify(summary, null, 1));
await server.close();
