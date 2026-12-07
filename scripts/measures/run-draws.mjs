// Shock draws through the macro core (BUILD-BRIEF piece 4). Runs the Accord and current law at the
// site defaults with the core on (BASE_PARAMS + macroCoreOn) over the same SHOCK_DRAWS draws of
// src/lib/macro/shocks.js, and writes scripts/output/measures/draws-report.json:
//   - draw checks: reproducibility (two generations from seed 42, and one draw run twice), pooled
//     means, SDs, lag-1 autocorrelations and pairwise correlations of the draws against the
//     demeaned 1950-2025 history, the Politis-White block lengths;
//   - mapping checks: model real GDP growth SD and real equity total return SD against history, how
//     often the Treasury rate's floor or ceiling binds;
//   - debt held by the public / GDP (the engine's debtToGdp) at Years 10 and 35, both paths:
//     p10/p50/p90 and mean of the draws against the deterministic run; the share of draws where the
//     Accord is below current law at Year 35;
//   - each channel alone (macroShockChannels) over the same draws, and any draw whose run fails.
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
const same = (a, b) => a.rows.every((r, i) => r.debtToGdp === b.rows[i].debtToGdp && r.clDebtToGdp === b.rows[i].clDebtToGdp
  && r.macro.levels.debtGdpEnd === b.rows[i].macro.levels.debtGdpEnd && r.macro.levels.clDebtGdpEnd === b.rows[i].macro.levels.clDebtGdpEnd);
const detFromExp = F.runFiscalSimulation({ ...P, __macroExp: exp }, HORIZON);
const detNullDraw = F.runFiscalSimulation({ ...P, macroShockDraw: null }, HORIZON);

// ── Draw checks ──
const idxA = S.generateShockIndices(), idxB = S.generateShockIndices(), idxC = S.shockIndices();
const reproducible = hashIdx(idxA) === hashIdx(idxB) && hashIdx(idxA) === hashIdx(idxC);
const KEYS = S.SHOCK_SERIES, SHORT = { realGdpGrowth: 'g', realRateFederal: 'r', realEquityReturn: 'e', inflation: 'pi' };
const paths = Array.from({ length: S.SHOCK_DRAWS }, (_, d) => S.shockPath(d));
const pooled = Object.fromEntries(KEYS.map(k => [k, paths.flatMap(p => p[SHORT[k]])]));
const hist = Object.fromEntries(KEYS.map(k => [k, H.SHOCK_HISTORY[k].map(v => v - S.HISTORY_MEANS[k])]));
const lag1 = a => corr(a.slice(1), a.slice(0, -1));
const lag1Draws = k => { const x = [], y = []; for (const p of paths) for (let t = 1; t < p[SHORT[k]].length; t++) { x.push(p[SHORT[k]][t]); y.push(p[SHORT[k]][t - 1]); } return corr(x, y); };
const seriesCheck = Object.fromEntries(KEYS.map(k => [k, {
  historyMean1950_2025: r4(S.HISTORY_MEANS[k]), historyDemeanedMean: r4(mean(hist[k])), drawMean: r4(mean(pooled[k])),
  historySd: r4(sd(hist[k])), drawSd: r4(sd(pooled[k])), historyLag1: r4(lag1(hist[k])), drawLag1: r4(lag1Draws(k)),
  blockLength: { b: r2(S.BLOCK_LENGTHS[k].b), bUncapped: r2(S.BLOCK_LENGTHS[k].bUncapped), bandwidthM: S.BLOCK_LENGTHS[k].M, mHat: S.BLOCK_LENGTHS[k].mHat, cap: S.BLOCK_LENGTHS[k].bMax },
}]));
const pairs = [];
for (let i = 0; i < KEYS.length; i++) for (let j = i + 1; j < KEYS.length; j++)
  pairs.push({ pair: `${KEYS[i]} x ${KEYS[j]}`, history: r4(corr(hist[KEYS[i]], hist[KEYS[j]])), draws: r4(corr(pooled[KEYS[i]], pooled[KEYS[j]])) });

// ── Runs over the draws ──
const series = (res, key) => res.rows.map(r => r.macro.levels[key]);
const growth = (lv, y0) => lv.map((v, i) => v / (i ? lv[i - 1] : y0) - 1);
const equityReturns = (st) => { const o = st.out, out = []; for (let t = 2; t <= HORIZON; t++) out.push((o.Vn[t] + o.D[t]) / o.Vn[t - 1] / (o.Pl[t] / o.Pl[t - 1]) - 1); return out; };
const detG = { A: growth(series(det, 'realGdp'), P.startingGdp), C: growth(series(det, 'clRealGdp'), P.startingGdp) };
const detRun = F.runFiscalSimulation({ ...P, __macroExp: exp }, HORIZON);
const detEq = { A: equityReturns(detRun.macroState.A), C: equityReturns(detRun.macroState.C) };
const YRS = [10, 35];
const EPS = 1e-12;
const N = S.SHOCK_DRAWS;
// Runs every draw with the given channels (null: all four). A draw whose run turns non-finite is
// counted and left out of the statistics (failures lists it with the first non-finite year).
function runAll(channels) {
  const acc = { debt: { A: Object.fromEntries(YRS.map(y => [y, []])), C: Object.fromEntries(YRS.map(y => [y, []])) },
    g: { A: [], C: [] }, gDev: { A: [], C: [] }, gWithinSd: { A: [], C: [] }, eq: { A: [], C: [] }, eqDev: { A: [], C: [] }, eqWithinSd: { A: [], C: [] },
    bind: { A: { floor: 0, ceiling: 0 }, C: { floor: 0, ceiling: 0 } }, drawBind: { y35: { A: 0, C: 0, either: 0 }, y75: { A: 0, C: 0, either: 0 } },
    drawBindKind: { y35: { floor: 0, ceiling: 0 }, y75: { floor: 0, ceiling: 0 } }, accordBelowCl35: 0,
    equityFloor: { y35: { A: 0, C: 0 }, y75: { A: 0, C: 0 } }, failures: [], ok: 0 };
  for (let d = 0; d < N; d++) {
    const res = F.runFiscalSimulation({ ...P, __macroExp: exp, macroShockDraw: d, macroShockChannels: channels }, HORIZON);
    const bad = res.rows.findIndex(r => !Number.isFinite(r.macro.levels.debtGdpEnd) || !Number.isFinite(r.macro.levels.clDebtGdpEnd));
    if (bad >= 0) { acc.failures.push({ draw: d, firstNonFiniteYear: bad + 1, historicalYearsDrawn1to5: S.shockPath(d).years.slice(0, 5) }); continue; }
    acc.ok++;
    for (const y of YRS) { acc.debt.A[y].push(res.rows[y - 1].macro.levels.debtGdpEnd * 100); acc.debt.C[y].push(res.rows[y - 1].macro.levels.clDebtGdpEnd * 100); }
    if (res.rows[34].macro.levels.debtGdpEnd < res.rows[34].macro.levels.clDebtGdpEnd) acc.accordBelowCl35++;
    for (const [k, lvKey] of [['A', 'realGdp'], ['C', 'clRealGdp']]) {
      const g = growth(series(res, lvKey), P.startingGdp);
      acc.g[k].push(...g); acc.gDev[k].push(...g.map((v, i) => v - detG[k][i])); acc.gWithinSd[k].push(sd(g));
      const e = equityReturns(res.macroState[k]);
      acc.eq[k].push(...e); acc.eqDev[k].push(...e.map((v, i) => v - detEq[k][i])); acc.eqWithinSd[k].push(sd(e));
      const fl = res.macroState[k].out.VnFloor;
      if (fl.slice(1, 36).some(Boolean)) acc.equityFloor.y35[k]++;
      if (fl.slice(1, HORIZON + 1).some(Boolean)) acc.equityFloor.y75[k]++;
    }
    const hit = { y35: { A: false, C: false, floor: false, ceiling: false }, y75: { A: false, C: false, floor: false, ceiling: false } };
    res.rows.forEach((r, i) => {
      for (const [k, termsKey] of [['A', 'rateTerms'], ['C', 'clRateTerms']]) {
        const c = r.macro.levels[termsKey].clamp, kind = c > EPS ? 'floor' : c < -EPS ? 'ceiling' : null;
        if (!kind) continue;
        acc.bind[k][kind]++;
        for (const w of ['y35', 'y75']) if (w === 'y75' || i < 35) { hit[w][k] = true; hit[w][kind] = true; }
      }
    });
    for (const w of ['y35', 'y75']) {
      if (hit[w].A) acc.drawBind[w].A++; if (hit[w].C) acc.drawBind[w].C++; if (hit[w].A || hit[w].C) acc.drawBind[w].either++;
      if (hit[w].floor) acc.drawBindKind[w].floor++; if (hit[w].ceiling) acc.drawBindKind[w].ceiling++;
    }
  }
  return acc;
}
const debtTableOf = acc => {
  const out = {};
  for (const [k, lab, detKey] of [['A', 'accord', 'debtGdpEnd'], ['C', 'currentLaw', 'clDebtGdpEnd']]) {
    out[lab] = Object.fromEntries(YRS.map(y => [`year${y}`, {
      p10: r2(pctl(acc.debt[k][y], 0.1)), p50: r2(pctl(acc.debt[k][y], 0.5)), p90: r2(pctl(acc.debt[k][y], 0.9)),
      meanOfDraws: r2(mean(acc.debt[k][y])), deterministic: r2(det.rows[y - 1].macro.levels[detKey] * 100),
    }]));
  }
  return out;
};
const sdBlock = (acc, k, a, aDev, aWithin, detSeries) => ({ pooledSd: r4(sd(acc[a][k])), meanWithinDrawSd: r4(mean(acc[aWithin][k])),
  sdOfDeviationFromDeterministic: r4(sd(acc[aDev][k])), deterministicPathSd: r4(sd(detSeries[k])), pooledMean: r4(mean(acc[a][k])) });

let repeatIdentical;
{
  const a = F.runFiscalSimulation({ ...P, __macroExp: exp, macroShockDraw: 0 }, HORIZON), b = F.runFiscalSimulation({ ...P, __macroExp: exp, macroShockDraw: 0 }, HORIZON);
  repeatIdentical = JSON.stringify(a.rows) === JSON.stringify(b.rows);
}
const t0 = Date.now();
const acc = runAll(null);
const share = v => r4(v / acc.ok);
// One channel at a time over the same draws: how much each mapping contributes.
const channelDiagnostics = {};
for (const ch of ['g', 'r', 'e', 'pi']) {
  const a = runAll([ch]), sh = v => r4(v / a.ok);
  channelDiagnostics[ch] = { failures: a.failures.length, realGdpGrowthSd: { accord: r4(sd(a.g.A)), currentLaw: r4(sd(a.g.C)) },
    realEquityReturnSd: { accord: r4(sd(a.eq.A)), currentLaw: r4(sd(a.eq.C)) },
    debtYear35: { accord: { p10: r2(pctl(a.debt.A[35], 0.1)), p50: r2(pctl(a.debt.A[35], 0.5)), p90: r2(pctl(a.debt.A[35], 0.9)) }, currentLaw: { p10: r2(pctl(a.debt.C[35], 0.1)), p50: r2(pctl(a.debt.C[35], 0.5)), p90: r2(pctl(a.debt.C[35], 0.9)) } },
    drawsWithRateClampYears1_35: sh(a.drawBind.y35.either), drawsWithEquityAtFloorYears1_35: { accord: sh(a.equityFloor.y35.A), currentLaw: sh(a.equityFloor.y35.C) } };
}
const runSeconds = (Date.now() - t0) / 1000;
const detBind = { A: det.rows.filter(r => Math.abs(r.macro.levels.rateTerms.clamp) > EPS).length, C: det.rows.filter(r => Math.abs(r.macro.levels.clRateTerms.clamp) > EPS).length };
const histG = H.SHOCK_HISTORY.realGdpGrowth, histE = H.SHOCK_HISTORY.realEquityReturn;
const report = {
  generated: new Date().toISOString().slice(0, 10),
  params: 'BASE_PARAMS with macroCoreOn: true (site defaults, CBO-consistent world rate, 2 bp debt effect)',
  draws: { count: N, years: HORIZON, seed: S.SHOCK_SEED, prng: 'src/lib/prng.js makeRng (LCG)', method: 'stationary bootstrap (Politis and Romano 1994), joint years for all four series, series demeaned to 1950-2025 means',
    blockLengthMethod: 'Politis and White (2004) automatic selection with the Patton, Politis and White (2009) correction, per series (matches the Python arch package optimal_block_length to 6 decimals); joint mean block length = the largest of the four [U: combining rule]',
    jointMeanBlockLength: r2(S.BLOCK_LENGTH), indicesSha256: hashIdx(idxC), reproducibleFromSeed: reproducible, sameDrawRunTwiceIdentical: repeatIdentical },
  deterministicUnchanged: { shockFreeFinalRunMatchesDefault: same(det, detFromExp), nullDrawMatchesDefault: same(det, detNullDraw),
    note: 'scripts/measures/check-core-on.mjs compares every row field to the stored core-on snapshot; scripts/measures/check-switch-off.mjs covers the core off' },
  drawCheck: { series: seriesCheck, correlations: pairs },
  runs: { completed: acc.ok, failures: acc.failures, note: 'statistics below are over completed draws; a failed draw is one whose run turns non-finite' },
  mapping: {
    realGdpGrowth: { historySd1950_2025: r4(sd(histG)), historyMean1950_2025: r4(mean(histG)), years: '1-75',
      accord: sdBlock(acc, 'A', 'g', 'gDev', 'gWithinSd', detG), currentLaw: sdBlock(acc, 'C', 'g', 'gDev', 'gWithinSd', detG) },
    realEquityReturn: { historySd1950_2025: r4(sd(histE)), historyMean1950_2025: r4(mean(histE)),
      definition: "nonfinancial corporate equity, (V_t + payouts_t) / V_{t-1} deflated by the year's inflation, Years 2-75",
      accord: sdBlock(acc, 'A', 'eq', 'eqDev', 'eqWithinSd', detEq), currentLaw: sdBlock(acc, 'C', 'eq', 'eqDev', 'eqWithinSd', detEq),
      drawsWithEquityAtFloor: { note: 'nonfinancial equity at its floor of 1% of replacement cost (q x replacement cost below NFC debt) in some year',
        years1_35: { accord: share(acc.equityFloor.y35.A), currentLaw: share(acc.equityFloor.y35.C) }, years1_75: { accord: share(acc.equityFloor.y75.A), currentLaw: share(acc.equityFloor.y75.C) } } },
    rateClamp: { floorNominal: RI.RATE_FLOOR, ceilingNominal: RI.RATE_CEILING,
      shareOfDrawYearsBinding: { accord: { floor: r4(acc.bind.A.floor / (acc.ok * HORIZON)), ceiling: r4(acc.bind.A.ceiling / (acc.ok * HORIZON)) }, currentLaw: { floor: r4(acc.bind.C.floor / (acc.ok * HORIZON)), ceiling: r4(acc.bind.C.ceiling / (acc.ok * HORIZON)) } },
      shareOfDrawsBindingAnyYear: {
        years1_35: { accord: share(acc.drawBind.y35.A), currentLaw: share(acc.drawBind.y35.C), eitherPath: share(acc.drawBind.y35.either), floorEitherPath: share(acc.drawBindKind.y35.floor), ceilingEitherPath: share(acc.drawBindKind.y35.ceiling) },
        years1_75: { accord: share(acc.drawBind.y75.A), currentLaw: share(acc.drawBind.y75.C), eitherPath: share(acc.drawBind.y75.either), floorEitherPath: share(acc.drawBindKind.y75.floor), ceilingEitherPath: share(acc.drawBindKind.y75.ceiling) } },
      deterministicYearsBinding: { accord: detBind.A, currentLaw: detBind.C,
        currentLawYears: det.rows.filter(r => Math.abs(r.macro.levels.clRateTerms.clamp) > EPS).map(r => r.year) } },
  },
  debtHeldByPublicPctGdp: { note: 'engine debtToGdp: federal debt held by the public over GDP, end of year (unrounded levels.debtGdpEnd x 100); gross debt including intragovernmental holdings is not in the engine',
    ...debtTableOf(acc), accordBelowCurrentLawYear35Share: share(acc.accordBelowCl35) },
  channelDiagnostics: { note: 'each channel alone (macroShockChannels), same draws', ...channelDiagnostics },
  runSeconds,
};
mkdirSync('scripts/output/measures', { recursive: true });
writeFileSync('scripts/output/measures/draws-report.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await server.close();
