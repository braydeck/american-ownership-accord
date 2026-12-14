// Shock draws through the macro core (BUILD-BRIEF piece 4). Runs the Accord and current law at the
// core-on defaults (CORE_BASE_PARAMS: BASE_PARAMS, macroCoreOn, design #2044) over the same SHOCK_DRAWS draws of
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
//     Year-25 debt; any draw whose run fails;
//   - two-thirds bands of debt held by the public / GDP (16.67th to 83.33rd percentiles, CBO's
//     two-thirds spread) at Years 6, 10 and 11, both paths, beside p10/p50/p90, against CBO's spread of
//     its own debt-projection errors (pub 60664, Figure 5); the same bands rerun with one shock family
//     active at a time (real GDP growth, the federal real rate, inflation, equity) and with all off,
//     on the same bootstrap years: the other families' drawn deviations are set to zero;
//   - card 6 channels: the bands, crossing shares and failures with the maturity-profile rollover, the
//     horizon spending response and the crossing cut each changed, the earlier defaults, all off, and
//     the rollover on the whole world rate;
//   - card 6 low-start test: current law's bands from the debt levels at CBO's forecast dates
//     (scripts/measures/data/cbo-forecast-debt.json) against CBO's 17.7 and 31.3;
//   - the market-access threshold (scripts/measures/market-access.py, Bank of England millennium
//     dataset): each path's measures stop when its debt passes it; crossing shares by Years 20, 35,
//     50 and 75; the Year-35 tail; a paired diagnosis of draws where the Accord crosses by Year 75.
// Provenance: history in src/lib/macro/shock-history.js (scripts/measures/shock-history.py, sources
// in scripts/measures/data/shock-sources.json); engine inputs in src/lib/fiscal-engine.js and
// src/lib/macro/inputs.js. Randomness: the project PRNG (src/lib/prng.js), seed 42, inside shocks.js.
// Run: node scripts/measures/run-draws.mjs
import { createServer } from 'vite';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { reportArgs } from './lib/report-args.mjs';
import { casesOf, engineCase, drawsCase, CASE_NOTE } from './lib/cautious-cases.mjs';
import { createHash } from 'node:crypto';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const S = await server.ssrLoadModule('/src/lib/macro/shocks.js');
const H = await server.ssrLoadModule('/src/lib/macro/shock-history.js');
const Dr = await server.ssrLoadModule('/src/lib/macro/driver.js');
const RI = await server.ssrLoadModule('/src/lib/macro/interest-rate.js');

const HORIZON = S.SHOCK_YEARS;
const { overrides, outDir, custom } = reportArgs();   // --params / --out (lib/report-args.mjs)
const P = { ...F.CORE_BASE_PARAMS, ...overrides };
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
  dividendYield: { value: r4(H.EXUS_POOL_DIVIDEND_YIELD), developed: r4(H.EXUS_DIVIDEND_YIELD), emerging: r4(H.EMERGING_DIVIDEND_YIELD), emergingWeight: r4(H.EXUS_EMERGING_WEIGHT), emergingCheck: H.EXUS_EMERGING_CHECK,
    source: 'Damodaran divfund (updated 2026-01-05): developed = Europe/Japan/Rest total-market rows, emerging = divfundemerg industry rows (rows with dividends above market cap use Damodaran\'s own Dividend Yield x market cap), each sum of Total Dividends over sum of Market Cap; blended by the FTSE Global All Cap emerging weight (scripts/measures/shock-history.py)' },
  expectedReturn: 'deterministic real USD total return = world real rate + equity premium (4.01%), no separate emerging premium, no expected currency change; a draw adds the developed ex-US deviation to the whole pool (growth-core.js exUsYear)',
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
const YRS = [6, 10, 11, 25, 35];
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

// Market-access threshold (scripts/measures/market-access.py): the highest UK public debt over GDP
// in the Bank of England millennium dataset. When a path's debt held by the public passes it, the
// crossing year is recorded and that path's measures stop: statistics use the years before it. Policy
// is passive, so the path's later years are not measured. A path that turns non-finite before it
// crosses is a failure.
const MA = JSON.parse(readFileSync('scripts/measures/data/market-access.json', 'utf8'));
const THR = MA.thresholdPctGdp;
const CROSS_BY = [20, 35, 50, 75];
const firstYear = (rows, f) => { const i = rows.findIndex(f); return i < 0 ? null : i + 1; };
const acc = { debt: { A: Object.fromEntries(YRS.map(y => [y, []])), C: Object.fromEntries(YRS.map(y => [y, []])) },
  debtEngine: { A: [], C: [] }, cross: { A: [], C: [] },
  g: { A: [], C: [] }, gDev: { A: [], C: [] }, gWithinSd: { A: [], C: [] }, eq: { A: [], C: [] }, eqDev: { A: [], C: [] }, eqWithinSd: { A: [], C: [] },
  floorYears: { A: 0, C: 0 }, measuredYears35: { A: 0, C: 0 }, floorDraws: { y35: { A: 0, C: 0, either: 0 }, y75: { A: 0, C: 0, either: 0 } },
  y35vs: { accordBelow: 0, accordAbove: 0, bothCrossedAccordLater: 0, bothCrossedAccordEarlier: 0, bothCrossedSameYear: 0 },
  y35BelowY25: { A: 0, C: 0 }, y35Measured: { A: 0, C: 0 }, equityFloor: { y35: { A: 0, C: 0 }, y75: { A: 0, C: 0 } },
  inv: { rateFloorCL: [] }, fund: { amcfMaxRelErr: 0, workerMaxRelErr: 0, amcfYearsOver: 0, workerYearsOver: 0, kMax: -Infinity, kMin: Infinity, kMaxAt: null, yearsChecked: 0 },
  perPathDev: [], perPathLevel: [], pooledDev: Object.fromEntries(MOMENT_NAMES.map(k => [k, []])),
  pooledLevel: Object.fromEntries(MOMENT_NAMES.map(k => [k, []])), maxTargetMiss: { g: 0, r: 0 }, failures: [], nonFiniteAfterCrossing: { A: 0, C: 0 },
  diag: [], spareFirst: [] };
const runTwice = () => F.runFiscalSimulation({ ...P, __macroExp: exp, __macroCentral: central, macroShockDraw: 0 }, HORIZON).rows;
const sameDrawRunTwiceIdentical = JSON.stringify(runTwice()) === JSON.stringify(runTwice());
const detRows = det.rows;
const t0 = Date.now();
for (let d = 0; d < N; d++) {
  const res = F.runFiscalSimulation({ ...P, __macroExp: exp, __macroCentral: central, macroShockDraw: d }, HORIZON);
  const LV = res.rows.map(r => r.macro.levels);
  // Crossing and failure years by path (1-based); stop = first unmeasured year (HORIZON + 1 if none).
  const stop = {}, cross = {};
  for (const [k, key] of [['A', 'debtGdpEnd'], ['C', 'clDebtGdpEnd']]) {
    const c = firstYear(LV, l => Number.isFinite(l[key]) && l[key] * 100 > THR), nf = firstYear(LV, l => !Number.isFinite(l[key]));
    if (nf != null && (c == null || nf <= c)) { acc.failures.push({ draw: d, path: k === 'A' ? 'accord' : 'currentLaw', firstNonFiniteYear: nf }); stop[k] = nf; }
    else { stop[k] = c ?? HORIZON + 1; if (nf != null) acc.nonFiniteAfterCrossing[k]++; }
    cross[k] = c != null && (nf == null || c < nf) ? c : null;
    acc.cross[k].push(cross[k]);
  }
  for (const f of acc.failures) if (f.draw === d) { const o = f.path === 'accord' ? 'C' : 'A'; f.otherPathCrossYear = cross[o]; f.otherPathCrossedFirst = cross[o] != null && cross[o] < f.firstNonFiniteYear; }
  const end = { A: Math.min(W, stop.A - 1), C: Math.min(W, stop.C - 1) };  // last measured year within 1-35
  // Citizens' spare dividend cash (fiscal-engine.js macroSpareCashElection): first measured Accord year
  // with any (row citizenSpareCash, $T rounded to 3 decimals, so at least $0.5B).
  { const f = firstYear(res.rows, r => r.citizenSpareCash > 0); acc.spareFirst.push(f != null && f < stop.A ? f : null); }
  const sh = res.macroState.shock, dp = S.shockPath(d);
  // Fund conservation (fiscal-engine.js): the funds belong to the Accord path, so its measured years.
  const fc = res.macroState.fundCheck;
  for (let t = 1; t < stop.A; t++) {
    const f = fc[t], rel = x => Math.abs(x.navEnd - x.predicted) / Math.max(1, Math.abs(x.navEnd));
    const ea = rel(f.amcf), ew = rel(f.worker), F_ = acc.fund;
    F_.yearsChecked++;
    F_.amcfMaxRelErr = Math.max(F_.amcfMaxRelErr, ea); F_.workerMaxRelErr = Math.max(F_.workerMaxRelErr, ew);
    if (ea > 1e-9) F_.amcfYearsOver++; if (ew > 1e-9) F_.workerYearsOver++;
    if (t > 1) { if (f.amcf.k > F_.kMax) { F_.kMax = f.amcf.k; F_.kMaxAt = { draw: d, year: t, marketReturn: f.amcf.marketReturn }; } F_.kMin = Math.min(F_.kMin, f.amcf.k); }
  }
  // Debt: censored at the crossing (a crossed path is recorded as Infinity, above every measured value).
  for (const [k, key] of [['A', 'debtGdpEnd'], ['C', 'clDebtGdpEnd']]) {
    for (const y of YRS) acc.debt[k][y].push(y < stop[k] ? LV[y - 1][key] * 100 : Infinity);
    acc.debtEngine[k].push(LV[34][key] * 100);
    if (stop[k] > 35) { acc.y35Measured[k]++; if (LV[34][key] < LV[24][key]) acc.y35BelowY25[k]++; }
  }
  const a35 = stop.A > 35, c35 = stop.C > 35;
  if (a35 && c35) { if (LV[34].debtGdpEnd < LV[34].clDebtGdpEnd) acc.y35vs.accordBelow++; else acc.y35vs.accordAbove++; }
  else if (a35) acc.y35vs.accordBelow++;
  else if (c35) acc.y35vs.accordAbove++;
  else if (stop.A > stop.C) acc.y35vs.bothCrossedAccordLater++; else if (stop.A < stop.C) acc.y35vs.bothCrossedAccordEarlier++; else acc.y35vs.bothCrossedSameYear++;
  for (const [k, lvKey] of [['A', 'realGdp'], ['C', 'clRealGdp']]) {
    const g = growth(series(res, lvKey), P.startingGdp).slice(0, end[k]);
    acc.g[k].push(...g); acc.gDev[k].push(...g.map((v, i) => v - detG[k][i])); if (g.length >= 3) acc.gWithinSd[k].push(sd(g));
    const e = equityReturns(res.macroState[k], 2).slice(0, Math.max(0, end[k] - 1));
    acc.eq[k].push(...e); acc.eqDev[k].push(...e.map((v, i) => v - detEq[k][i])); if (e.length >= 3) acc.eqWithinSd[k].push(sd(e));
    const fl = res.macroState[k].out.VnFloor;
    if (fl.slice(1, end[k] + 1).some(Boolean)) acc.equityFloor.y35[k]++;
    if (fl.slice(1, stop[k]).some(Boolean)) acc.equityFloor.y75[k]++;
  }
  // Rate floor (0% nominal) by path, measured years only.
  const hit = { y35: { A: false, C: false }, y75: { A: false, C: false } };
  for (const [k, tk] of [['A', 'rateTerms'], ['C', 'clRateTerms']]) {
    for (let t = 1; t < stop[k]; t++) if (LV[t - 1][tk].clamp > EPS) { hit.y75[k] = true; if (t <= W) { acc.floorYears[k]++; hit.y35[k] = true; } }
    acc.measuredYears35[k] += end[k];
  }
  for (const w of ['y35', 'y75']) { if (hit[w].A) acc.floorDraws[w].A++; if (hit[w].C) acc.floorDraws[w].C++; if (hit[w].A || hit[w].C) acc.floorDraws[w].either++; }
  // Inversion: current law's outcomes against the targets over its measured years 1-35.
  const nC = end.C;
  const clG = growth(series(res, 'clRealGdp'), P.startingGdp).slice(0, nC);
  const infl = dp.pi.map(v => P.inflationRate + v).slice(0, nC);
  // The market rate (before the rollover of the debt feedback), the rate the draw's target is set on.
  const clReal = LV.slice(0, nC).map((l, i) => (l.clRateMarket ?? l.clRate) - infl[i]);
  const clEq = equityReturns(res.macroState.C, 1).slice(0, nC);
  const dev = { realGdpGrowth: [], realRateFederal: [], realEquityReturn: [], inflation: dp.pi.slice(0, nC) };
  for (let t = 1; t <= nC; t++) {
    dev.realGdpGrowth.push(clG[t - 1] - (central.clRealGdp[t] / central.clRealGdp[t - 1] - 1));
    dev.realRateFederal.push(clReal[t - 1] - central.clRealRateRef[t]);
    dev.realEquityReturn.push(clEq[t - 1] - central.clEquityReturn[t]);
    if (sh.inv.rateFloorCL[t]) acc.inv.rateFloorCL.push({ draw: d, year: t, historicalYear: dp.years[t - 1] });
    else acc.maxTargetMiss.r = Math.max(acc.maxTargetMiss.r, Math.abs(dev.realRateFederal[t - 1] - dp.r[t - 1]));
    acc.maxTargetMiss.g = Math.max(acc.maxTargetMiss.g, Math.abs(dev.realGdpGrowth[t - 1] - dp.g[t - 1]));
  }
  const lvl = { realGdpGrowth: clG, realRateFederal: clReal, realEquityReturn: clEq, inflation: infl };
  acc.perPathDev.push(momentsOf({ realGdpGrowth: dp.g, realRateFederal: dp.r, realEquityReturn: dp.e, inflation: dp.pi }));
  if (nC >= 10) acc.perPathLevel.push(momentsOf(lvl));
  for (const k of MOMENT_NAMES) { acc.pooledDev[k].push(...dev[k]); acc.pooledLevel[k].push(...lvl[k]); }
  // Diagnosis inputs: drawn variables (levels = 1950-2025 mean + drawn deviation) and Accord outcomes
  // in its measured years.
  const lvlOf = (k, a) => a.map(v => S.HISTORY_MEANS[k] + v);
  const sp = lvlOf('realEquityReturn', dp.e), gg = lvlOf('realGdpGrowth', dp.g), rr = lvlOf('realRateFederal', dp.r), pp = lvlOf('inflation', dp.pi), xx = lvlOf('exUsRealEquityReturn', dp.x);
  const cum = (a, n) => a.slice(0, n).reduce((s, v) => s * (1 + v), 1) - 1, avg = (a, n) => mean(a.slice(0, n)), csum = (a, n) => a.slice(0, n).reduce((s, v) => s + v, 0);
  const rev = (y, f) => y < stop.A ? 100 * res.rows[y - 1][f] / res.rows[y - 1].nominalGdp : null;
  const revDet = (y, f) => 100 * detRows[y - 1][f] / detRows[y - 1].nominalGdp;
  acc.diag.push({ draw: d, crossA: cross.A, crossC: cross.C,
    x: { cumSpReal1_10: cum(sp, 10), cumSpReal1_20: cum(sp, 20), cumValuationInnovation1_10: csum(dp.v, 10), cumValuationInnovation1_20: csum(dp.v, 20),
      meanGrowth1_20: avg(gg, 20), meanRealRate1_20: avg(rr, 20), meanInflation1_20: avg(pp, 20), cumExUsReal1_20: cum(xx, 20),
      meanGrowth1_10: avg(gg, 10), meanRealRate1_10: avg(rr, 10) },
    growthTaxGapPctGdp: Object.fromEntries([5, 10, 20].map(y => [y, rev(y, 'growthTax') == null ? null : rev(y, 'growthTax') - revDet(y, 'growthTax')])),
    equityExciseGapPctGdp: Object.fromEntries([5, 10, 20].map(y => [y, rev(y, 'equityExcise') == null ? null : rev(y, 'equityExcise') - revDet(y, 'equityExcise')])),
    debtGap: Object.fromEntries([10, 20].map(y => [y, y < stop.A && y < stop.C ? 100 * (LV[y - 1].debtGdpEnd - LV[y - 1].clDebtGdpEnd) : null])) });
}
const runSeconds = (Date.now() - t0) / 1000;
const share = v => r4(v / N);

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
const summarizeInv = list => ({ drawYears: list.length, shareOfMeasuredDrawYears: r4(list.length / acc.measuredYears35.C), draws: new Set(list.map(x => x.draw)).size,
  historicalYears: Object.entries(list.reduce((m, x) => (m[x.historicalYear] = (m[x.historicalYear] ?? 0) + 1, m), {})).sort((a, b) => b[1] - a[1]).slice(0, 10), first: list.slice(0, 5) });
const sdBlock = (k, a, aDev, aWithin, detSeries) => ({ pooledSd: r4(sd(acc[a][k])), meanWithinDrawSd: r4(mean(acc[aWithin][k])),
  sdOfDeviationFromDeterministic: r4(sd(acc[aDev][k])), deterministicPathSd: r4(sd(detSeries[k])), pooledMean: r4(mean(acc[a][k])) });
// Censored percentiles: a crossed path sits above every measured value; a percentile that lands on
// a crossed path is reported as 'crossed'.
const cp = (a, q) => { const v = pctl(a.map(x => x === Infinity ? 1e300 : x), q); return v > 1e299 ? 'crossed' : r2(v); };
const uncrossed = a => a.filter(Number.isFinite);
const debtTable = {};
for (const [k, lab, detKey] of [['A', 'accord', 'debtGdpEnd'], ['C', 'currentLaw', 'clDebtGdpEnd']]) {
  debtTable[lab] = Object.fromEntries([10, 35].map(y => [`year${y}`, {
    p10: cp(acc.debt[k][y], 0.1), p50: cp(acc.debt[k][y], 0.5), p90: cp(acc.debt[k][y], 0.9), p95: cp(acc.debt[k][y], 0.95),
    crossedShare: share(acc.debt[k][y].filter(v => v === Infinity).length),
    meanOfUncrossed: r2(mean(uncrossed(acc.debt[k][y]))), nUncrossed: uncrossed(acc.debt[k][y]).length,
    deterministic: r2(det.rows[y - 1].macro.levels[detKey] * 100) }]));
}
// Two-thirds bands (CBO pub 60664: the range left after removing the sixth of errors furthest above
// and the sixth furthest below the median), censored as above. widthScaledFromP10P90 converts the
// p10-p90 range with normal quantiles (0.9674 / 1.2816), the earlier approximation.
const BAND_YEARS = [6, 10, 11];
const pctlRaw = (a, q) => pctl(a.map(x => x === Infinity ? 1e300 : x), q);
const bandOf = a => {
  const lo = pctlRaw(a, 1 / 6), hi = pctlRaw(a, 5 / 6), p10 = pctlRaw(a, 0.1), p90 = pctlRaw(a, 0.9), ok = v => v < 1e299;
  return { p10: cp(a, 0.1), p16_67: cp(a, 1 / 6), p50: cp(a, 0.5), p83_33: cp(a, 5 / 6), p90: cp(a, 0.9),
    twoThirdsWidth: ok(hi) ? r2(hi - lo) : null, p10p90Width: ok(p90) ? r2(p90 - p10) : null,
    widthScaledFromP10P90: ok(p90) ? r2((p90 - p10) * 0.96742 / 1.28155) : null,
    crossedShare: share(a.filter(v => v === Infinity).length) };
};
const bandTable = debt => Object.fromEntries([['A', 'accord'], ['C', 'currentLaw']].map(([k, lab]) =>
  [lab, Object.fromEntries(BAND_YEARS.map(y => [`year${y}`, bandOf(debt[k][y])]))]));
// Spread by shock family: the same draws (bootstrap years) with only one family's deviations kept
// (growth-core.js SHOCK_FAMILIES). The families are drawn jointly (the same historical years), so
// the family runs keep each family's own path but drop its co-movement with the others; the
// additivity check compares the sum of the family runs' deviations from the deterministic run with
// the all-on run's deviation, draw by draw.
// realRateAndInflation: the drawn real rate on federal debt is history's effective rate less
// inflation, so a year of surprise inflation shows as a low real rate; drawn together, the two
// credit inflation's erosion of the debt to inflation and the real rate jointly (card 6).
const FAMILY_RUNS = { realGdpGrowth: ['realGdpGrowth'], realRateFederal: ['realRateFederal'], inflation: ['inflation'],
  realRateAndInflation: ['realRateFederal', 'inflation'], equity: ['equity'], allOff: [] };
const tF = Date.now(), famDebt = {};
for (const [name, fams] of Object.entries(FAMILY_RUNS)) {
  const debt = { A: Object.fromEntries(BAND_YEARS.map(y => [y, []])), C: Object.fromEntries(BAND_YEARS.map(y => [y, []])) };
  for (let d = 0; d < N; d++) {
    const LV = F.runFiscalSimulation({ ...P, __macroExp: exp, __macroCentral: central, macroShockDraw: d, __macroShockFamilies: fams }, HORIZON).rows.map(r => r.macro.levels);
    for (const [k, key] of [['A', 'debtGdpEnd'], ['C', 'clDebtGdpEnd']]) {
      const c = firstYear(LV, l => !Number.isFinite(l[key]) || l[key] * 100 > THR) ?? HORIZON + 1;
      for (const y of BAND_YEARS) debt[k][y].push(y < c ? LV[y - 1][key] * 100 : Infinity);
    }
  }
  famDebt[name] = debt;
}
const additivity = Object.fromEntries([['A', 'accord', 'debtGdpEnd'], ['C', 'currentLaw', 'clDebtGdpEnd']].map(([k, lab, key]) =>
  [lab, Object.fromEntries(BAND_YEARS.map(y => {
    const base = det.rows[y - 1].macro.levels[key] * 100, fams = ['realGdpGrowth', 'realRateFederal', 'inflation', 'equity'];
    const all = acc.debt[k][y], sumDev = all.map((_, d) => fams.reduce((s, f) => s + famDebt[f][k][y][d] - base, 0));
    const ok = all.map((v, d) => Number.isFinite(v) && Number.isFinite(sumDev[d]));
    const allDev = all.filter((_, d) => ok[d]).map(v => v - base), sd_ = sumDev.filter((_, d) => ok[d]);
    return [`year${y}`, { n: allDev.length, sdAllOn: r2(sd(allDev)), sdSumOfFamilyRuns: r2(sd(sd_)),
      sdResidual: r2(sd(allDev.map((v, i) => v - sd_[i]))), corrAllOnWithSum: r4(corr(allDev, sd_)) }];
  }))]));
const familySpread = {
  method: 'same 1,000 draws and bootstrap years (seed 42) as the all-on run; in each family run the drawn deviations of the other families are zero for the whole draw; families: realGdpGrowth (g), realRateFederal (r), inflation (pi), realRateAndInflation (r and pi together, so inflation\'s erosion of the debt, which history records as a low real rate in high-inflation years, is credited jointly; not in the additivity sum), equity (the Z.1 valuation innovation v and the ex-US pool return x; the S&P return is not read by the engine); allOff keeps the stochastic-run machinery (rate floor, central-path rigid spending) with every deviation zero',
  jointDrawsNote: 'the four families are drawn jointly (the same historical years for all series), so a family run keeps that family\'s own path but not its co-movement with the others; the family widths need not add up to the all-on width; additivity reports how far the sum of the family runs\' deviations from the deterministic run is from the all-on deviation, draw by draw',
  allOn: bandTable(acc.debt),
  ...Object.fromEntries(Object.entries(famDebt).map(([name, debt]) => [name, bandTable(debt)])),
  additivity,
  runSeconds: (Date.now() - tF) / 1000,
};
// Card 6 channels (2026-12-09): the rollover of the debt feedback along the MSPD maturity profile
// (macroDebtRollover 'profile'; 'average' = the earlier 1/5.906 a year; macroDebtMaturityYears 0 =
// none), the horizon response of rigid spending to GDP (macroSpendingResponse 'horizon'; 'flat' = the
// earlier 0.5 for Accord-created GDP and 0.090 for shocked GDP; macroHealthSpendingLongRun 'locked'
// keeps health at its 10-year response) and the cut of the TFP link past current law's crossing
// (macroClCrossingCut), all on by default; the same draws with each changed, the earlier defaults
// (f8b9e85) and the pre-card-6 engine. Each configuration takes its own expectations and central path.
const CARD6 = { both: null,
  earlierDefaults: { macroDebtRollover: 'average', macroSpendingResponse: 'flat', macroClCrossingCut: false },
  rolloverAverage: { macroDebtRollover: 'average' }, rolloverOff: { macroDebtMaturityYears: 0 },
  spendingFlat: { macroSpendingResponse: 'flat' }, spendingHealthLocked: { macroHealthSpendingLongRun: 'locked' },
  crossingCutOff: { macroClCrossingCut: false },
  bothOff: { macroDebtMaturityYears: 0, macroSpendingResponse: 'flat', macroSpendingGdpElasticity: 0, macroClCrossingCut: false },
  bothRolloverAllScope: { macroRolloverScope: 'all' } };
const tC = Date.now();
// Debt bands and crossings for one configuration over the N draws (failure = non-finite before crossing).
const drawBands = (Pc, years) => {
  const expC = Dr.macroExpectations(Pc, HORIZON, F.runFiscalSimulation).exp;
  const centralC = Dr.macroCentral(Pc, HORIZON, F.runFiscalSimulation, expC);
  const detRowsC = F.runFiscalSimulation({ ...Pc, __macroExp: expC }, HORIZON).rows;
  const debt = { A: Object.fromEntries(years.map(y => [y, []])), C: Object.fromEntries(years.map(y => [y, []])) };
  const cr = { A: [], C: [] }, failures = { A: 0, C: 0 };
  for (let d = 0; d < N; d++) {
    const LV = F.runFiscalSimulation({ ...Pc, __macroExp: expC, __macroCentral: centralC, macroShockDraw: d }, HORIZON).rows.map(r => r.macro.levels);
    for (const [k, key] of [['A', 'debtGdpEnd'], ['C', 'clDebtGdpEnd']]) {
      const c = firstYear(LV, l => Number.isFinite(l[key]) && l[key] * 100 > THR), nf = firstYear(LV, l => !Number.isFinite(l[key]));
      const fail = nf != null && (c == null || nf <= c), stopK = fail ? nf : c ?? HORIZON + 1;
      if (fail) failures[k]++;
      cr[k].push(c != null && (nf == null || c < nf) ? c : null);
      for (const y of years) debt[k][y].push(y < stopK ? LV[y - 1][key] * 100 : Infinity);
    }
  }
  return { debt, cross: cr, failures, detRows: detRowsC };
};
const crossBy = (a, y) => share(a.filter(c => c != null && c <= y).length);
const card6 = {};
for (const [name, over] of Object.entries(CARD6)) {
  const r = over ? drawBands({ ...P, ...over }, BAND_YEARS)
    : { debt: acc.debt, cross: acc.cross, failures: { A: acc.failures.filter(f => f.path === 'accord').length, C: acc.failures.filter(f => f.path === 'currentLaw').length }, detRows: det.rows };
  card6[name] = { params: over ?? 'defaults', bands: bandTable(r.debt),
    crossedShare: { accord: { byYear20: crossBy(r.cross.A, 20), byYear35: crossBy(r.cross.A, 35) }, currentLaw: { byYear20: crossBy(r.cross.C, 20), byYear35: crossBy(r.cross.C, 35) } },
    failuresBeforeCrossing: { accord: r.failures.A, currentLaw: r.failures.C },
    deterministicDebtPctGdp: Object.fromEntries([1, 10, 35].map(y => [`year${y}`, { accord: r2(100 * r.detRows[y - 1].macro.levels.debtGdpEnd), currentLaw: r2(100 * r.detRows[y - 1].macro.levels.clDebtGdpEnd) }])) };
}
const card6Seconds = (Date.now() - tC) / 1000;
// Card 6 low-start test: current law's draws from the average debt held by the public at the dates of
// the CBO projections behind each error window (scripts/measures/cbo-forecast-debt.py: 6th-year errors
// from projections published 1984-2018, start debt end FY1983-2017; 11th-year from 1996-2013, end
// FY1995-2012), against today's start (end FY2025). Only the Year-0 debt stock changes; the shocks,
// world rate path, CBO spending and revenue shares are as in the default run.
const CFD = JSON.parse(readFileSync('scripts/measures/data/cbo-forecast-debt.json', 'utf8'));
const tL = Date.now();
const lowStart = { method: 'current-law two-thirds bands of debt held by the public / GDP (16.67th-83.33rd percentiles) over the same 1,000 draws, with startingDebt set to the window average ratio x startingGdp; each start takes its own expectations and central path',
  source: CFD.source, timing: CFD.timing, cboSpread: { year6: 17.7, year11: 31.3 } };
for (const [name, win, ys] of [['startYear6Window', 'year6', [6, 10, 11]], ['startYear11Window', 'year11', [6, 10, 11]]]) {
  const ratio = CFD[win].meanStartDebtPctGdp / 100;
  const r = drawBands({ ...P, startingDebt: ratio * P.startingGdp }, ys);
  lowStart[name] = { startDebtPctGdp: r2(100 * ratio), startDebtYears: CFD[win].startDebtYears, nProjections: CFD[win].n,
    currentLaw: Object.fromEntries(ys.map(y => [`year${y}`, bandOf(r.debt.C[y])])),
    deterministicCurrentLawDebtPctGdp: Object.fromEntries([1, 6, 10, 11].map(y => [`year${y}`, r2(100 * r.detRows[y - 1].macro.levels.clDebtGdpEnd)])) };
}
lowStart.today = { startDebtPctGdp: r2(100 * P.startingDebt / P.startingGdp), currentLaw: bandTable(acc.debt).currentLaw };
lowStart.ratioToCbo = { year6FromYear6WindowStart: r2(lowStart.startYear6Window.currentLaw.year6.twoThirdsWidth / 17.7),
  year11FromYear11WindowStart: r2(lowStart.startYear11Window.currentLaw.year11.twoThirdsWidth / 31.3),
  year6FromToday: r2(lowStart.today.currentLaw.year6.twoThirdsWidth / 17.7), year11FromToday: r2(lowStart.today.currentLaw.year11.twoThirdsWidth / 31.3) };
lowStart.runSeconds = (Date.now() - tL) / 1000;
const card6Channels = { note: 'same 1,000 draws (seed 42); both = the default run above; crossing = debt held by the public past the market-access threshold', ...card6, runSeconds: card6Seconds };
const cboBenchmark = { twoThirdsSpreadPctGdp: { budgetYear: 3.8, year6: 17.7, year11: 31.3 },
  measure: 'two-thirds spread of errors in CBO\'s debt projections, % of GDP: the range left after removing the sixth of errors furthest above the median and the sixth furthest below; budget year 1985-2023, 6th year 1989-2023, 11th year 2006-2023',
  source: 'CBO, An Evaluation of CBO\'s Projections of Deficits and Debt From 1984 to 2023 (December 2024, publication 60664), p. 9 and the data file\'s Figure 5 sheet (scripts/measures/data/60664-Data.xlsx, https://www.cbo.gov/publication/60664)',
  note: 'CBO\'s spread is of forecast errors; the model\'s is the spread of outcomes around its own central path under historical shocks, with policy held fixed' };

const crossShares = Object.fromEntries([['accord', 'A'], ['currentLaw', 'C']].map(([lab, k]) =>
  [lab, Object.fromEntries(CROSS_BY.map(y => [`byYear${y}`, share(acc.cross[k].filter(c => c != null && c <= y).length)]))]));
crossShares.eitherPath = Object.fromEntries(CROSS_BY.map(y => [`byYear${y}`, share(acc.cross.A.filter((c, i) => (c != null && c <= y) || (acc.cross.C[i] != null && acc.cross.C[i] <= y)).length)]));
// Tail: engine values at Year 35 (finite in every draw that has not failed), the passive path carried
// past the threshold, as a diagnostic beside the censored table.
const eA = acc.debtEngine.A, eC = acc.debtEngine.C, okBoth = eA.map((v, i) => Number.isFinite(v) && Number.isFinite(eC[i]));
const tail = {
  censored: { accord: { p90: debtTable.accord.year35.p90, p95: debtTable.accord.year35.p95 }, currentLaw: { p90: debtTable.currentLaw.year35.p90, p95: debtTable.currentLaw.year35.p95 } },
  engineValuesYear35: { n: okBoth.filter(Boolean).length,
    accord: { p90: r2(pctl(eA.filter((v, i) => okBoth[i]), 0.9)), p95: r2(pctl(eA.filter((v, i) => okBoth[i]), 0.95)) },
    currentLaw: { p90: r2(pctl(eC.filter((v, i) => okBoth[i]), 0.9)), p95: r2(pctl(eC.filter((v, i) => okBoth[i]), 0.95)) },
    accordAboveCurrentLawBy20PointsShare: r4(eA.filter((v, i) => okBoth[i] && v - eC[i] > 20).length / okBoth.filter(Boolean).length) },
  note: 'censored: the threshold rule (crossed paths unmeasured); engineValuesYear35: the engine debt ratio at Year 35, including paths already past the threshold',
};
// Diagnosis: draws where the Accord crosses by Year 75 against the rest, paired on the same draws.
const grp = { crossed: acc.diag.filter(x => x.crossA != null), notCrossed: acc.diag.filter(x => x.crossA == null) };
const gm = (list, f) => { const v = list.map(f).filter(x => x != null && Number.isFinite(x)); return { mean: r4(mean(v)), n: v.length }; };
const XK = Object.keys(acc.diag[0].x);
const diagGroup = list => ({ n: list.length,
  drawn: Object.fromEntries(XK.map(k => [k, gm(list, x => x.x[k])])),
  accordGrowthTaxPctGdpMinusDeterministic: Object.fromEntries([5, 10, 20].map(y => [`year${y}`, gm(list, x => x.growthTaxGapPctGdp[y])])),
  accordEquityExcisePctGdpMinusDeterministic: Object.fromEntries([5, 10, 20].map(y => [`year${y}`, gm(list, x => x.equityExciseGapPctGdp[y])])),
  accordMinusCurrentLawDebtPoints: Object.fromEntries([10, 20].map(y => [`year${y}`, gm(list, x => x.debtGap[y])])) });
// Separation of each drawn variable: difference in means, standardized difference (pooled SD), AUC
// (probability a crossed draw's value exceeds a non-crossed draw's; 0.5 = no separation).
const auc = (a, b) => { let s = 0; for (const u of a) for (const v of b) s += u > v ? 1 : u === v ? 0.5 : 0; return s / (a.length * b.length); };
const separation = Object.fromEntries(XK.map(k => {
  const a = grp.crossed.map(x => x.x[k]), b = grp.notCrossed.map(x => x.x[k]);
  const ps = Math.sqrt(((a.length - 1) * sd(a) ** 2 + (b.length - 1) * sd(b) ** 2) / (a.length + b.length - 2));
  const A = auc(a, b);
  return [k, { diffInMeans: r4(mean(a) - mean(b)), standardizedDiff: r4((mean(a) - mean(b)) / ps), auc: r4(A), separation: r4(Math.abs(A - 0.5) * 2) }];
}));
const best = Object.entries(separation).sort((u, v) => v[1].separation - u[1].separation)[0][0];
// Logit of crossing on standardized drawn variables, Newton-Raphson.
const LOGIT_VARS = ['cumValuationInnovation1_20', 'meanGrowth1_20', 'meanRealRate1_20', 'meanInflation1_20'];
const logit = (() => {
  const X = acc.diag.map(x => [1, ...LOGIT_VARS.map(k => x.x[k])]), y = acc.diag.map(x => (x.crossA != null ? 1 : 0));
  const mu = LOGIT_VARS.map((_, j) => mean(X.map(r => r[j + 1]))), sg = LOGIT_VARS.map((_, j) => sd(X.map(r => r[j + 1])));
  const Z = X.map(r => [1, ...r.slice(1).map((v, j) => (v - mu[j]) / sg[j])]), K = Z[0].length;
  let b = Array(K).fill(0), H = null;
  const solve = (A, v) => { const n = v.length, M = A.map((r, i) => [...r, v[i]]); for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r; [M[i], M[p]] = [M[p], M[i]]; for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; } } return M.map((r, i) => r[n] / r[i]); };
  for (let it = 0; it < 50; it++) {
    const g = Array(K).fill(0); H = Array.from({ length: K }, () => Array(K).fill(0));
    Z.forEach((z, i) => { const p = 1 / (1 + Math.exp(-z.reduce((s, v, j) => s + v * b[j], 0))); for (let j = 0; j < K; j++) { g[j] += (y[i] - p) * z[j]; for (let l = 0; l < K; l++) H[j][l] += p * (1 - p) * z[j] * z[l]; } });
    const step = solve(H, g); b = b.map((v, j) => v + step[j]);
    if (Math.max(...step.map(Math.abs)) < 1e-10) break;
  }
  const se = Array.from({ length: K }, (_, j) => { const e = Array(K).fill(0); e[j] = 1; return Math.sqrt(solve(H, e)[j]); });
  return { n: Z.length, crossed: y.reduce((s, v) => s + v, 0), note: 'coefficients per one SD of each drawn variable (standardized), log-odds of the Accord crossing by Year 75',
    coefficients: Object.fromEntries(['constant', ...LOGIT_VARS].map((k, j) => [k, { b: r4(b[j]), se: r4(se[j]), z: r2(b[j] / se[j]) }])) };
})();
const diagnosis = { groups: { accordCrossesByYear75: diagGroup(grp.crossed), accordDoesNotCross: diagGroup(grp.notCrossed) },
  separation, bestSeparatingDrawnVariable: best, logit,
  note: 'drawn variables are levels (1950-2025 mean + drawn deviation); cumulative returns compound Years 1-n; cumValuationInnovation sums the drawn Z.1 ln-q innovations; revenue gaps are the draw minus the deterministic run in % of GDP (both paid in shares), Accord measured years only; debt gap in points of GDP where both paths are measured' };
const histG = H.SHOCK_HISTORY.realGdpGrowth, histE = H.SHOCK_HISTORY.realEquityReturn;
const report = {
  generated: new Date().toISOString().slice(0, 10),
  params: 'CORE_BASE_PARAMS (BASE_PARAMS with macroCoreOn: true and the core-on default design, search #2044, ruled 2026-12-11; CBO-consistent world rate, 2 bp debt effect reaching the stock along the MSPD 2025-09-30 maturity profile, rigid spending following Accord-created and shocked GDP by the horizon response of spending-gdp-response.py, the TFP link cut past current law\'s crossing, top-end core defaults)',
  draws: { count: N, years: HORIZON, seed: S.SHOCK_SEED, prng: 'src/lib/prng.js makeRng (LCG)', method: 'stationary bootstrap (Politis and Romano 1994), joint years for all four series, with the valuation innovation and the ex-US real equity return drawn in the same block years, series demeaned to 1950-2025 means',
    blockLengthMethod: 'Politis and White (2004) automatic selection with the Patton, Politis and White (2009) correction, per series (matches the Python arch package optimal_block_length to 6 decimals); joint mean block length = the largest of the four [U: combining rule]',
    jointMeanBlockLength: r2(S.BLOCK_LENGTH), indicesSha256: hashIdx(idxC), reproducibleFromSeed: reproducible, sameDrawRunTwiceIdentical },
  mappingMethod: 'growth by inversion: each year current law solves the TFP level that reproduces the drawn growth deviation from the central path, and the Accord takes the same TFP level; once current law has crossed the market-access threshold, the TFP level and the current-law reference output move with the drawn deviation on the central path instead of current law\'s capital (growth-core.js outputCL); rate: each path = world real rate + the drawn real-rate deviation (the same on both paths) + 2 bp x (its own debt/GDP - Year-0 debt/GDP); valuation: q = q from the driver on the path central inputs, its rate input moved only by its own debt-driven rate deviation from its central path, times exp(x), x_t = rho x_{t-1} + drawn Z.1 AR(1) innovation, the same x on both paths; nothing references the other path; inflation enters directly. Stochastic rate bounds: floor 0% nominal, no ceiling.',
  qAr1: { estimate1950_2025: H.Q_AR1, check1951_2025: H.Q_AR1_1951, reversionSpeed: r4(1 - H.Q_AR1.rho) },
  fundConservation: { tolerance: 1e-9, ...acc.fund, note: 'relative error |NAV_t - (NAV_{t-1}(1 + market return) + inflows)| / max(1, NAV_t), every finite year of every included draw; k = navBefore / claimsPrev, the AMCF claims rescaling' },
  deterministicUnchanged: { shockFreeFinalRunMatchesDefault: same(det, detFromExp), nullDrawMatchesDefault: same(det, detNullDraw),
    note: 'scripts/measures/check-core-on.mjs compares every row field to the stored core-on snapshot; scripts/measures/check-switch-off.mjs covers the core off' },
  drawCheck: { series: seriesCheck, correlations: pairs },
  exUsPool: exUsCheck,
  citizenSpareCash: (() => { const all = acc.spareFirst, by35 = all.filter(f => f != null && f <= 35), any = all.filter(f => f != null);
    const med = a => a.length ? pctl(a, 0.5) : null;
    return { note: 'first measured Accord year in which citizens have spare dividend cash (left after buying units other citizens sell and Treasury unit sales; 15% of it paid out as cash, the rest to the ex-US pool), at least $0.5B; deterministic #2044: Year 73',
      draws: all.length, drawsWithSpareCashByYear35: by35.length, shareByYear35: r4(by35.length / all.length), medianFirstYearAmongDrawsByYear35: med(by35),
      drawsWithSpareCashByYear75: any.length, medianFirstYearAmongDrawsByYear75: med(any),
      firstYearPercentilesAllDraws: { note: `draws with none in their measured years count as ${HORIZON + 1} (none by Year ${HORIZON})`,
        ...Object.fromEntries([['p10', 0.1], ['p50', 0.5], ['p90', 0.9]].map(([k, q]) => [k, pctl(all.map(f => f ?? HORIZON + 1), q)])) } }; })(),
  runs: { draws: N, failuresBeforeCrossing: acc.failures.length, failuresAfterOtherPathCrossed: acc.failures.filter(f => f.otherPathCrossedFirst).length, failureList: acc.failures, nonFiniteAfterCrossing: acc.nonFiniteAfterCrossing,
    note: 'every draw is included; each path is measured up to the year before it crosses the market-access threshold; a failure is a path that turns non-finite before crossing' },
  marketAccessThreshold: { pctGdp: THR, year: MA.year, source: MA.source, version: MA.version, measure: MA.measure,
    tag: '[S] figure (Bank of England millennium dataset, UK public sector debt at par, 1946 peak); [U] its use as the line past which a path is treated as having lost market access; gross public debt at par, a broader concept than debt held by the public',
    crossingShares: crossShares },
  inversion: {
    noSolution: { resolution: 'the bound is applied for that year (nominal rate at 0%; nonfinancial equity at 1% of replacement cost); rateFloorCurrentLaw counts the draw-years where current law\'s rate is held at the floor',
      rateFloorCurrentLaw: summarizeInv(acc.inv.rateFloorCL) },
    maxAbsMissWhereSolved: { realGdpGrowth: acc.maxTargetMiss.g, realRateFederalOwnDebtFeedback: acc.maxTargetMiss.r, note: 'growth: inversion miss; rate: largest gap between current law\'s rate deviation from its central path and the drawn deviation, off the floor (its own debt feedback, 2 bp x its debt gap against the central path)' },
    currentLawMomentsDeviationsFromCentral: devTable,
    currentLawMomentsLevels: levelTable,
    note: 'history = 1950-2025 statistic; model = current law pooled over its measured years within 1-35; deviations table: drawsP5/P95 = spread of the statistic across the draws\' own 75-year paths (sampling error of a 75-year history); levels table: spread of the model\'s 35-year statistics; deviations are from the deterministic central path (the inversion targets), levels include the central path',
  },
  mapping: {
    realGdpGrowth: { historySd1950_2025: r4(sd(histG)), historyMean1950_2025: r4(mean(histG)), years: '1-35',
      accord: sdBlock('A', 'g', 'gDev', 'gWithinSd', detG), currentLaw: sdBlock('C', 'g', 'gDev', 'gWithinSd', detG) },
    realEquityReturn: { historySd1950_2025: r4(sd(histE)), historyMean1950_2025: r4(mean(histE)),
      definition: "nonfinancial corporate equity, (V_t + payouts_t) / V_{t-1} deflated by the year's inflation, Years 2-35",
      accord: sdBlock('A', 'eq', 'eqDev', 'eqWithinSd', detEq), currentLaw: sdBlock('C', 'eq', 'eqDev', 'eqWithinSd', detEq),
      drawsWithEquityAtFloor: { note: 'nonfinancial equity at its floor of 1% of replacement cost in some year',
        years1_35: { accord: share(acc.equityFloor.y35.A), currentLaw: share(acc.equityFloor.y35.C) }, years1_75: { accord: share(acc.equityFloor.y75.A), currentLaw: share(acc.equityFloor.y75.C) } } },
    rateFloor: { floorNominal: RI.STOCHASTIC_RATE_FLOOR, ceiling: 'none',
      shareOfMeasuredDrawYearsBinding_years1_35: { accord: r4(acc.floorYears.A / acc.measuredYears35.A), currentLaw: r4(acc.floorYears.C / acc.measuredYears35.C) },
      shareOfDrawsBindingAnyYear: {
        years1_35: { accord: share(acc.floorDraws.y35.A), currentLaw: share(acc.floorDraws.y35.C), eitherPath: share(acc.floorDraws.y35.either) },
        years1_75: { accord: share(acc.floorDraws.y75.A), currentLaw: share(acc.floorDraws.y75.C), eitherPath: share(acc.floorDraws.y75.either) } } },
  },
  marketAccessDebt: { measure: 'debt held by the public over GDP, end of year, % (engine debtToGdp; unrounded levels.debtGdpEnd x 100)',
    ...debtTable, tail,
    twoThirdsBands: { ...bandTable(acc.debt), cboBenchmark },
    year35AccordAgainstCurrentLaw: { accordBelow: share(acc.y35vs.accordBelow), accordAbove: share(acc.y35vs.accordAbove),
      bothCrossedAccordLater: share(acc.y35vs.bothCrossedAccordLater), bothCrossedAccordEarlier: share(acc.y35vs.bothCrossedAccordEarlier), bothCrossedSameYear: share(acc.y35vs.bothCrossedSameYear),
      note: 'a path that has crossed by Year 35 counts as above one that has not; when both have crossed, the earlier crossing counts as higher' },
    diagnosticYear35BelowYear25: { accord: r4(acc.y35BelowY25.A / acc.y35Measured.A), currentLaw: r4(acc.y35BelowY25.C / acc.y35Measured.C), nAccord: acc.y35Measured.A, nCurrentLaw: acc.y35Measured.C } },
  diagnosis,
  debtSpreadByShockFamily: familySpread,
  card6Channels,
  card6LowStartTest: lowStart,
  runSeconds,
};
// Growth-gap rate term: the default and the two cautious cases over the same draws (lib/cautious-cases.mjs).
{ const PSm = await server.ssrLoadModule('/src/lib/macro/public-sector.js'), FG = await server.ssrLoadModule('/src/lib/macro/fiscal-gap.js');
  report.growthRateCautiousCases = { note: CASE_NOTE, ...Object.fromEntries(Object.entries(casesOf(F)).map(([k, o]) => [k, { ...engineCase(F, PSm, { ...P, ...o }, FG), ...drawsCase(F, PSm, S, Dr, { ...P, ...o }, S.SHOCK_DRAWS, FG) }])) };
  const D0 = report.growthRateCautiousCases.default;
  report.fiscalGap35 = { headline: 'gap35ToYear0Share', note: 'the permanent change in the primary balance, % of each path\'s GDP from Year 1, that brings perimeter net financial worth to its Year-0 share of GDP by Year 35 (headline, gap35ToYear0Share) or to zero (gap35ToZero); positive: tightening needed; src/lib/macro/fiscal-gap.js fiscalGap35, framework section 2.3; draws: a path past the threshold or failed before Year 35 ranks worst (crossed)', deterministic: D0.fiscalGap35PctGdp, draws: D0.fiscalGap35DrawsPctGdp }; }
{ const hs = S.healthShockStats(35), T = S.HEALTH_SHOCK;
  report.healthShock = { note: 'excess cost growth shock (shocks.js): realized over all draws, Years 1-35, against targets; trigger at 1 stationary SD [U]', draws: hs.draws, years: hs.years,
    mean: { target: 0, realized: r4(hs.mean) }, sdPp: { target: r4(S.HEALTH_SHOCK_SD * 100), realized: r4(hs.sd * 100) }, ar1: { target: T.rho, realized: r4(hs.ar1) },
    corrSameYearGdpGrowth: { target: T.corrSame, realized: r4(hs.corrSameYear) }, corrGdpGrowthTwoYearsEarlier: { target: T.corrLag2, realized: r4(hs.corrLag2) } }; }
if (custom) report.paramOverrides = overrides;
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/draws-report.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await server.close();
