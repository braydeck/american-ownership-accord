// Shock draws through the macro core (BUILD-BRIEF piece 4). Runs the Accord and current law at the
// site defaults with the core on (BASE_PARAMS + macroCoreOn) over the same SHOCK_DRAWS draws of
// src/lib/macro/shocks.js, and writes scripts/output/measures/draws-report.json:
//   - draw checks: reproducibility (two generations from seed 42, and one draw run twice), pooled
//     means, SDs, lag-1 autocorrelations and pairwise correlations of the draws against the
//     demeaned 1950-2025 history, the Politis-White block lengths;
//   - inversion checks (growth-core.js, Shocks): current law's model moments (SD, lag-1
//     autocorrelation, pairwise correlations of growth, the real Treasury rate, the real equity
//     return and inflation) against history, with the spread of each statistic across the 75-year
//     draws as its sampling error; draw-years where the inversion has no solution;
//   - mapping checks: model real GDP growth SD and real equity total return SD against history, how
//     often the 0% nominal rate floor binds (no ceiling in stochastic runs);
//   - the market-access debt measure, debt held by the public / GDP, at Years 10 and 35, both paths:
//     p10/p50/p90 and mean of the draws against the deterministic run; the share of draws where the
//     Accord is below current law at Year 35; diagnostic: the share where Year-35 debt is below
//     Year-25 debt; any draw whose run fails.
// Provenance: history in src/lib/macro/shock-history.js (scripts/measures/shock-history.py, sources
// in scripts/measures/data/shock-sources.json); engine inputs in src/lib/fiscal-engine.js and
// src/lib/macro/inputs.js. Randomness: the project PRNG (src/lib/prng.js), seed 42, inside shocks.js.
// Run: node scripts/measures/run-draws.mjs
import { createServer } from 'vite';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const S = await server.ssrLoadModule('/src/lib/macro/shocks.js');
const H = await server.ssrLoadModule('/src/lib/macro/shock-history.js');
const Dr = await server.ssrLoadModule('/src/lib/macro/driver.js');
const RI = await server.ssrLoadModule('/src/lib/macro/interest-rate.js');

const HORIZON = S.SHOCK_YEARS;
const P = { ...F.BASE_PARAMS, macroCoreOn: true };
const r4 = v => v == null || Number.isNaN(v) ? null : Math.round(v * 1e4) / 1e4;
const r2 = v => Math.round(v * 100) / 100;
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const sd = a => { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); };
const corr = (a, b) => { const ma = mean(a), mb = mean(b); let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < a.length; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; } return sab / Math.sqrt(saa * sbb); };
const pctl = (a, q) => { const s = [...a].sort((x, y) => x - y), h = (s.length - 1) * q, lo = Math.floor(h); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (h - lo); };
const hashIdx = idx => createHash('sha256').update(Buffer.concat(idx.map(a => Buffer.from(a.buffer, a.byteOffset, a.byteLength)))).digest('hex');

// ── Deterministic run and the identity of the shock-free paths ──
const det = F.runFiscalSimulation(P, HORIZON);
const { exp } = Dr.macroExpectations(P, HORIZON, F.runFiscalSimulation);
const central = Dr.macroCentral(P, HORIZON, F.runFiscalSimulation, exp);
const same = (a, b) => a.rows.every((r, i) => r.debtToGdp === b.rows[i].debtToGdp && r.clDebtToGdp === b.rows[i].clDebtToGdp
  && r.macro.levels.debtGdpEnd === b.rows[i].macro.levels.debtGdpEnd && r.macro.levels.clDebtGdpEnd === b.rows[i].macro.levels.clDebtGdpEnd);
const detFromExp = F.runFiscalSimulation({ ...P, __macroExp: exp }, HORIZON);
const detNullDraw = F.runFiscalSimulation({ ...P, macroShockDraw: null }, HORIZON);

// ── Draw checks ──
const idxA = S.generateShockIndices(), idxB = S.generateShockIndices(), idxC = S.shockIndices();
const reproducible = hashIdx(idxA) === hashIdx(idxB) && hashIdx(idxA) === hashIdx(idxC);
const KEYS = S.DRAWN_SERIES, SHORT = { realGdpGrowth: 'g', realRateFederal: 'r', realEquityReturn: 'e', inflation: 'pi', valuationInnovation: 'v', exUsRealEquityReturn: 'x' };
const paths = Array.from({ length: S.SHOCK_DRAWS }, (_, d) => S.shockPath(d));
const pooled = Object.fromEntries(KEYS.map(k => [k, paths.flatMap(p => p[SHORT[k]])]));
const hist = Object.fromEntries(KEYS.map(k => [k, H.SHOCK_HISTORY[k].map(v => v - S.HISTORY_MEANS[k])]));
const lag1 = a => corr(a.slice(1), a.slice(0, -1));
const lag1Draws = k => { const x = [], y = []; for (const p of paths) for (let t = 1; t < p[SHORT[k]].length; t++) { x.push(p[SHORT[k]][t]); y.push(p[SHORT[k]][t - 1]); } return corr(x, y); };
const seriesCheck = Object.fromEntries(KEYS.map(k => [k, {
  historyMean1950_2025: r4(S.HISTORY_MEANS[k]), historyDemeanedMean: r4(mean(hist[k])), drawMean: r4(mean(pooled[k])),
  historySd: r4(sd(hist[k])), drawSd: r4(sd(pooled[k])), historyLag1: r4(lag1(hist[k])), drawLag1: r4(lag1Draws(k)),
  blockLength: !S.BLOCK_LENGTHS[k] ? { note: 'drawn with the block years of the other four', ownPolitisWhite: r2(S.politisWhiteBlockLength(H.SHOCK_HISTORY[k]).b) } : { b: r2(S.BLOCK_LENGTHS[k].b), bUncapped: r2(S.BLOCK_LENGTHS[k].bUncapped), bandwidthM: S.BLOCK_LENGTHS[k].M, mHat: S.BLOCK_LENGTHS[k].mHat, cap: S.BLOCK_LENGTHS[k].bMax },
}]));
// Ex-US pool return (AMCF diversified pool): per-path statistics over each draw's 75 years, the
// statistic history's single 75-year path is comparable to.
const perPathX = { sd: [], corrSp: [], corrV: [], lag1: [] };
for (const q of paths) { perPathX.sd.push(sd(q.x)); perPathX.corrSp.push(corr(q.x, q.e)); perPathX.corrV.push(corr(q.x, q.v)); perPathX.lag1.push(lag1(q.x)); }
const histX = hist.exUsRealEquityReturn;
const exUsCheck = {
  source: 'JST Macrohistory R6 eq_tr in USD, prior-year USD-GDP weights, 15 countries (no Canada or Ireland), Germany out of the 1950 weights, 1950-2020; French Developed ex US Mkt-RF + RF, 2021-2025; deflated by the US GDP deflator (scripts/measures/shock-history.py)',
  historyMean1950_2025: r4(S.HISTORY_MEANS.exUsRealEquityReturn),
  history: { sd: r4(sd(histX)), lag1: r4(lag1(histX)), corrWithSp: r4(corr(histX, hist.realEquityReturn)), corrWithValuationInnovation: r4(corr(histX, hist.valuationInnovation)) },
  perDrawPath: Object.fromEntries(Object.entries(perPathX).map(([k, a]) => [k, { p5: r4(pctl(a, 0.05)), median: r4(pctl(a, 0.5)), p95: r4(pctl(a, 0.95)) }])),
  overlapJstVsFrench: H.EXUS_CHECK,
  dividendYield: { value: r4(H.EXUS_DIVIDEND_YIELD), source: 'Damodaran divfund Europe/Japan/Rest (updated 2026-01-05), total-market rows: sum of Total Dividends (US $ millions) over sum of Market Cap (US $ millions)' },
  expectedReturn: 'deterministic real USD total return = world real rate + equity premium (4.01%), no expected currency change; a draw adds its ex-US deviation (growth-core.js exUsYear)',
};
const pairs = [];
for (let i = 0; i < KEYS.length; i++) for (let j = i + 1; j < KEYS.length; j++)
  pairs.push({ pair: `${KEYS[i]} x ${KEYS[j]}`, history: r4(corr(hist[KEYS[i]], hist[KEYS[j]])), draws: r4(corr(pooled[KEYS[i]], pooled[KEYS[j]])) });

// ── Runs over the draws ──
const growth = (lv, y0) => lv.map((v, i) => v / (i ? lv[i - 1] : y0) - 1);
const series = (res, key) => res.rows.map(r => r.macro.levels[key]);
const equityReturns = (st, from) => { const o = st.out, out = []; for (let t = from; t <= HORIZON; t++) out.push((o.Vn[t] + o.D[t]) / o.Vn[t - 1] / (o.Pl[t] / o.Pl[t - 1]) - 1); return out; };
const detRun = F.runFiscalSimulation({ ...P, __macroExp: exp }, HORIZON);
const detG = { A: growth(series(detRun, 'realGdp'), P.startingGdp), C: growth(series(detRun, 'clRealGdp'), P.startingGdp) };
const detEq = { A: equityReturns(detRun.macroState.A, 2), C: equityReturns(detRun.macroState.C, 2) };
const YRS = [10, 25, 35];
// Statistics window: Years 1-W for every draw that is finite through Year W (the measures horizon);
// 75-year counts use draws that complete all 75 years.
const W = 35;
const EPS = 1e-12;
const N = S.SHOCK_DRAWS;
const MOMENT_NAMES = ['realGdpGrowth', 'realRateFederal', 'realEquityReturn', 'inflation'];
const momentsOf = ser => {
  const m = {};
  for (const k of MOMENT_NAMES) { m[`sd.${k}`] = sd(ser[k]); m[`lag1.${k}`] = lag1(ser[k]); }
  for (let i = 0; i < MOMENT_NAMES.length; i++) for (let j = i + 1; j < MOMENT_NAMES.length; j++) m[`corr.${MOMENT_NAMES[i]} x ${MOMENT_NAMES[j]}`] = corr(ser[MOMENT_NAMES[i]], ser[MOMENT_NAMES[j]]);
  return m;
};
const histMoments = momentsOf(H.SHOCK_HISTORY);
const histMomentsZ1 = momentsOf({ ...H.SHOCK_HISTORY, realEquityReturn: H.Z1_EQUITY_CHECK.realReturn });

const acc = { debt: { A: Object.fromEntries(YRS.map(y => [y, []])), C: Object.fromEntries(YRS.map(y => [y, []])) },
  g: { A: [], C: [] }, gDev: { A: [], C: [] }, gWithinSd: { A: [], C: [] }, eq: { A: [], C: [] }, eqDev: { A: [], C: [] }, eqWithinSd: { A: [], C: [] },
  floorYears: { A: 0, C: 0 }, floorDraws: { y35: { A: 0, C: 0, either: 0 }, y75: { A: 0, C: 0, either: 0 } },
  accordBelowCl35: 0, y35BelowY25: { A: 0, C: 0 }, equityFloor: { y35: { A: 0, C: 0 }, y75: { A: 0, C: 0 } },
  inv: { rateFloorCL: [] }, fund: { amcfMaxRelErr: 0, workerMaxRelErr: 0, amcfYearsOver: 0, workerYearsOver: 0, kMax: -Infinity, kMin: Infinity, kMaxAt: null }, perPathDev: [], perPathLevel: [], pooledDev: Object.fromEntries(MOMENT_NAMES.map(k => [k, []])),
  pooledLevel: Object.fromEntries(MOMENT_NAMES.map(k => [k, []])), maxTargetMiss: { g: 0, r: 0 }, failures: [], ok: 0, complete75: 0, fundNavAbove5xGdpByYear35: 0 };
const runTwice = () => F.runFiscalSimulation({ ...P, __macroExp: exp, __macroCentral: central, macroShockDraw: 0 }, HORIZON).rows;
const sameDrawRunTwiceIdentical = JSON.stringify(runTwice()) === JSON.stringify(runTwice());
const t0 = Date.now();
for (let d = 0; d < N; d++) {
  const res = F.runFiscalSimulation({ ...P, __macroExp: exp, __macroCentral: central, macroShockDraw: d }, HORIZON);
  const nonFinite = r => !Number.isFinite(r.macro.levels.debtGdpEnd) || !Number.isFinite(r.macro.levels.clDebtGdpEnd);
  const bad = res.rows.findIndex(nonFinite);
  if (bad >= 0) acc.failures.push({ draw: d, firstNonFiniteYear: bad + 1, path: !Number.isFinite(res.rows[bad].macro.levels.debtGdpEnd) ? 'accord' : 'currentLaw',
    yearFundNavAbove5xGdp: (res.rows.findIndex(r => r.fundNav / r.nominalGdp > 5) + 1) || null });
  if (bad >= 0 && bad < W) continue;
  acc.ok++;
  if (bad < 0) acc.complete75++;
  if (res.rows.slice(0, W).some(r => r.fundNav / r.nominalGdp > 5)) acc.fundNavAbove5xGdpByYear35++;
  const sh = res.macroState.shock, dp = S.shockPath(d), L = res.rows.map(r => r.macro.levels).slice(0, W);
  const trim = a => a.slice(0, W);
  // Fund conservation (fiscal-engine.js): every finite year of the draw.
  const fc = res.macroState.fundCheck, lastYear = bad >= 0 ? bad : HORIZON;
  for (let t = 1; t <= lastYear; t++) {
    const f = fc[t], rel = x => Math.abs(x.navEnd - x.predicted) / Math.max(1, Math.abs(x.navEnd));
    const ea = rel(f.amcf), ew = rel(f.worker), F_ = acc.fund;
    F_.amcfMaxRelErr = Math.max(F_.amcfMaxRelErr, ea); F_.workerMaxRelErr = Math.max(F_.workerMaxRelErr, ew);
    if (ea > 1e-9) F_.amcfYearsOver++; if (ew > 1e-9) F_.workerYearsOver++;
    if (t > 1) { if (f.amcf.k > F_.kMax) { F_.kMax = f.amcf.k; F_.kMaxAt = { draw: d, year: t, marketReturn: f.amcf.marketReturn }; } F_.kMin = Math.min(F_.kMin, f.amcf.k); }
  }
  for (const y of YRS) { acc.debt.A[y].push(L[y - 1].debtGdpEnd * 100); acc.debt.C[y].push(L[y - 1].clDebtGdpEnd * 100); }
  if (L[34].debtGdpEnd < L[34].clDebtGdpEnd) acc.accordBelowCl35++;
  if (L[34].debtGdpEnd < L[24].debtGdpEnd) acc.y35BelowY25.A++;
  if (L[34].clDebtGdpEnd < L[24].clDebtGdpEnd) acc.y35BelowY25.C++;
  for (const [k, lvKey] of [['A', 'realGdp'], ['C', 'clRealGdp']]) {
    const g = trim(growth(series(res, lvKey), P.startingGdp));
    acc.g[k].push(...g); acc.gDev[k].push(...g.map((v, i) => v - detG[k][i])); acc.gWithinSd[k].push(sd(g));
    const e = trim(equityReturns(res.macroState[k], 2)).slice(0, W - 1);
    acc.eq[k].push(...e); acc.eqDev[k].push(...e.map((v, i) => v - detEq[k][i])); acc.eqWithinSd[k].push(sd(e));
    const fl = res.macroState[k].out.VnFloor;
    if (fl.slice(1, 36).some(Boolean)) acc.equityFloor.y35[k]++;
    if (bad < 0 && fl.slice(1, HORIZON + 1).some(Boolean)) acc.equityFloor.y75[k]++;
  }
  // Rate floor (0% nominal) by path.
  const hit = { y35: { A: false, C: false }, y75: { A: false, C: false } };
  res.rows.forEach((r, i) => {
    const l = r.macro.levels;
    for (const [k, tk] of [['A', 'rateTerms'], ['C', 'clRateTerms']]) if (l[tk].clamp > EPS) { if (i < W) acc.floorYears[k]++; hit.y75[k] = true; if (i < W) hit.y35[k] = true; }
  });
  for (const w of ['y35', 'y75']) {
    if (w === 'y75' && bad >= 0) continue;
    if (hit[w].A) acc.floorDraws[w].A++; if (hit[w].C) acc.floorDraws[w].C++; if (hit[w].A || hit[w].C) acc.floorDraws[w].either++;
  }
  // Inversion: current law's outcomes against the targets, and the years with no solution.
  const clG = trim(growth(series(res, 'clRealGdp'), P.startingGdp));
  const infl = trim(dp.pi.map(v => P.inflationRate + v));
  const clReal = L.map((l, i) => l.clRate - infl[i]);
  const clEq = trim(equityReturns(res.macroState.C, 1));
  const dev = { realGdpGrowth: [], realRateFederal: [], realEquityReturn: [], inflation: trim(dp.pi) };
  for (let t = 1; t <= W; t++) {
    dev.realGdpGrowth.push(clG[t - 1] - (central.clRealGdp[t] / central.clRealGdp[t - 1] - 1));
    dev.realRateFederal.push(clReal[t - 1] - central.clRealRateRef[t]);
    dev.realEquityReturn.push(clEq[t - 1] - central.clEquityReturn[t]);
    if (sh.inv.rateFloorCL[t]) acc.inv.rateFloorCL.push({ draw: d, year: t, historicalYear: dp.years[t - 1] });
    else acc.maxTargetMiss.r = Math.max(acc.maxTargetMiss.r, Math.abs(dev.realRateFederal[t - 1] - dp.r[t - 1]));
    acc.maxTargetMiss.g = Math.max(acc.maxTargetMiss.g, Math.abs(dev.realGdpGrowth[t - 1] - dp.g[t - 1]));
  }
  const lvl = { realGdpGrowth: clG, realRateFederal: clReal, realEquityReturn: clEq, inflation: infl };
  acc.perPathDev.push(momentsOf({ realGdpGrowth: dp.g, realRateFederal: dp.r, realEquityReturn: dp.e, inflation: dp.pi }));
  acc.perPathLevel.push(momentsOf(lvl));
  for (const k of MOMENT_NAMES) { acc.pooledDev[k].push(...dev[k]); acc.pooledLevel[k].push(...lvl[k]); }
}
const runSeconds = (Date.now() - t0) / 1000;
const share = v => r4(v / acc.ok);

// Sampling error: the spread of each statistic across the draws (deviation table: the draws'
// own 75-year statistics, the sampling error of a 75-year history; level table: the model's 35-year
// statistics). Model: pooled over Years 1-W of the included draws.
const momentTable = (perPath, pooledSer) => {
  const pooledM = momentsOf(pooledSer);
  return Object.fromEntries(Object.keys(histMoments).map(k => {
    const v = perPath.map(m => m[k]).filter(Number.isFinite), hv = histMoments[k];
    const p5 = pctl(v, 0.05), p95 = pctl(v, 0.95);
    return [k, { history: r4(hv), ...(k.includes('realEquityReturn') ? { historyZ1: r4(histMomentsZ1[k]) } : {}), model: r4(pooledM[k]), drawsP5: r4(p5), drawsMedian: r4(pctl(v, 0.5)), drawsP95: r4(p95),
      historyPercentileAmongDraws: r4(v.filter(x => x < hv).length / v.length), historyWithinP5P95: hv >= p5 && hv <= p95,
      modelWithinP5P95: pooledM[k] >= p5 && pooledM[k] <= p95 }];
  }));
};
const devTable = momentTable(acc.perPathDev, acc.pooledDev), levelTable = momentTable(acc.perPathLevel, acc.pooledLevel);
const summarizeInv = list => ({ drawYears: list.length, shareOfDrawYears: r4(list.length / (acc.ok * W)), draws: new Set(list.map(x => x.draw)).size,
  historicalYears: Object.entries(list.reduce((m, x) => (m[x.historicalYear] = (m[x.historicalYear] ?? 0) + 1, m), {})).sort((a, b) => b[1] - a[1]).slice(0, 10), first: list.slice(0, 5) });
const sdBlock = (k, a, aDev, aWithin, detSeries) => ({ pooledSd: r4(sd(acc[a][k])), meanWithinDrawSd: r4(mean(acc[aWithin][k])),
  sdOfDeviationFromDeterministic: r4(sd(acc[aDev][k])), deterministicPathSd: r4(sd(detSeries[k])), pooledMean: r4(mean(acc[a][k])) });
const debtTable = {};
for (const [k, lab, detKey] of [['A', 'accord', 'debtGdpEnd'], ['C', 'currentLaw', 'clDebtGdpEnd']]) {
  debtTable[lab] = Object.fromEntries([10, 35].map(y => [`year${y}`, {
    p10: r2(pctl(acc.debt[k][y], 0.1)), p50: r2(pctl(acc.debt[k][y], 0.5)), p90: r2(pctl(acc.debt[k][y], 0.9)),
    meanOfDraws: r2(mean(acc.debt[k][y])), deterministic: r2(det.rows[y - 1].macro.levels[detKey] * 100) }]));
}
const histG = H.SHOCK_HISTORY.realGdpGrowth, histE = H.SHOCK_HISTORY.realEquityReturn;
const report = {
  generated: new Date().toISOString().slice(0, 10),
  params: 'BASE_PARAMS with macroCoreOn: true (site defaults, CBO-consistent world rate, 2 bp debt effect)',
  draws: { count: N, years: HORIZON, seed: S.SHOCK_SEED, prng: 'src/lib/prng.js makeRng (LCG)', method: 'stationary bootstrap (Politis and Romano 1994), joint years for all four series, with the valuation innovation and the ex-US real equity return drawn in the same block years, series demeaned to 1950-2025 means',
    blockLengthMethod: 'Politis and White (2004) automatic selection with the Patton, Politis and White (2009) correction, per series (matches the Python arch package optimal_block_length to 6 decimals); joint mean block length = the largest of the four [U: combining rule]',
    jointMeanBlockLength: r2(S.BLOCK_LENGTH), indicesSha256: hashIdx(idxC), reproducibleFromSeed: reproducible, sameDrawRunTwiceIdentical },
  mappingMethod: 'growth and rate by inversion: each year current law solves the TFP level and rate shock that reproduce the drawn growth and real-rate deviations from the central path, and the Accord takes the same structural shocks; valuation: q = q from the driver on the central path inputs (the Accord driver also seeing its own rate gap against current law) times exp(x), x_t = rho x_{t-1} + drawn Z.1 AR(1) innovation, the same x on both paths; inflation enters directly. Stochastic rate bounds: floor 0% nominal, no ceiling.',
  qAr1: { estimate1950_2025: H.Q_AR1, check1951_2025: H.Q_AR1_1951, reversionSpeed: r4(1 - H.Q_AR1.rho) },
  fundConservation: { tolerance: 1e-9, ...acc.fund, note: 'relative error |NAV_t - (NAV_{t-1}(1 + market return) + inflows)| / max(1, NAV_t), every finite year of every included draw; k = navBefore / claimsPrev, the AMCF claims rescaling' },
  deterministicUnchanged: { shockFreeFinalRunMatchesDefault: same(det, detFromExp), nullDrawMatchesDefault: same(det, detNullDraw),
    note: 'scripts/measures/check-core-on.mjs compares every row field to the stored core-on snapshot; scripts/measures/check-switch-off.mjs covers the core off' },
  drawCheck: { series: seriesCheck, correlations: pairs },
  exUsPool: exUsCheck,
  runs: { includedThroughYear35: acc.ok, completeThroughYear75: acc.complete75, failures: acc.failures.length, failuresByYear35: acc.failures.filter(f => f.firstNonFiniteYear <= W).length,
    includedWithFundNavAbove5xGdpByYear35: acc.fundNavAbove5xGdpByYear35, failureList: acc.failures,
    note: 'a failed draw is one whose run turns non-finite; statistics are over Years 1-35 of draws finite through Year 35, and 75-year counts over draws that complete all 75 years' },
  inversion: {
    noSolution: { resolution: 'the bound is applied for that year (nominal rate at 0%; nonfinancial equity at 1% of replacement cost), so current law misses the drawn value that year',
      rateFloorCurrentLaw: summarizeInv(acc.inv.rateFloorCL) },
    maxAbsMissWhereSolved: { realGdpGrowth: acc.maxTargetMiss.g, realRateFederal: acc.maxTargetMiss.r },
    currentLawMomentsDeviationsFromCentral: devTable,
    currentLawMomentsLevels: levelTable,
    note: 'history = 1950-2025 statistic; model = current law pooled over Years 1-35 of the included draws; deviations table: drawsP5/P95 = spread of the statistic across the draws\' own 75-year paths (sampling error of a 75-year history); levels table: spread of the model\'s 35-year statistics; deviations are from the deterministic central path (the inversion targets), levels include the central path',
  },
  mapping: {
    realGdpGrowth: { historySd1950_2025: r4(sd(histG)), historyMean1950_2025: r4(mean(histG)), years: '1-35',
      accord: sdBlock('A', 'g', 'gDev', 'gWithinSd', detG), currentLaw: sdBlock('C', 'g', 'gDev', 'gWithinSd', detG) },
    realEquityReturn: { historySd1950_2025: r4(sd(histE)), historyMean1950_2025: r4(mean(histE)),
      definition: "nonfinancial corporate equity, (V_t + payouts_t) / V_{t-1} deflated by the year's inflation, Years 2-35",
      accord: sdBlock('A', 'eq', 'eqDev', 'eqWithinSd', detEq), currentLaw: sdBlock('C', 'eq', 'eqDev', 'eqWithinSd', detEq),
      drawsWithEquityAtFloor: { note: 'nonfinancial equity at its floor of 1% of replacement cost in some year',
        years1_35: { accord: share(acc.equityFloor.y35.A), currentLaw: share(acc.equityFloor.y35.C) }, years1_75_completeDraws: { accord: r4(acc.equityFloor.y75.A / acc.complete75), currentLaw: r4(acc.equityFloor.y75.C / acc.complete75) } } },
    rateFloor: { floorNominal: RI.STOCHASTIC_RATE_FLOOR, ceiling: 'none',
      shareOfDrawYearsBinding_years1_35: { accord: r4(acc.floorYears.A / (acc.ok * W)), currentLaw: r4(acc.floorYears.C / (acc.ok * W)) },
      shareOfDrawsBindingAnyYear: {
        years1_35: { accord: share(acc.floorDraws.y35.A), currentLaw: share(acc.floorDraws.y35.C), eitherPath: share(acc.floorDraws.y35.either) },
        years1_75_completeDraws: { accord: r4(acc.floorDraws.y75.A / acc.complete75), currentLaw: r4(acc.floorDraws.y75.C / acc.complete75), eitherPath: r4(acc.floorDraws.y75.either / acc.complete75) } } },
  },
  marketAccessDebt: { measure: 'debt held by the public over GDP, end of year, % (engine debtToGdp; unrounded levels.debtGdpEnd x 100)',
    ...debtTable, accordBelowCurrentLawYear35Share: share(acc.accordBelowCl35),
    diagnosticYear35BelowYear25Share: { accord: share(acc.y35BelowY25.A), currentLaw: share(acc.y35BelowY25.C) } },
  runSeconds,
};
mkdirSync('scripts/output/measures', { recursive: true });
writeFileSync('scripts/output/measures/draws-report.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await server.close();
