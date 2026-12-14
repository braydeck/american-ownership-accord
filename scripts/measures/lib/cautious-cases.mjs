// Cautious cases for the growth-gap term in the Accord's Treasury rate (Brayden 2026-12-11; framework
// section 3): the core-on default takes half the Accord's trailing five-year real growth gap per person
// against current law; the reports show beside it 1.0 per person and 0.5 on total growth
// (fiscal-engine.js GROWTH_RATE_CAUTIOUS). Report-only, not tests. Each case is the design's run with
// only the three growth-term fields changed.
//   engineCase: peak real net interest of the consolidated public perimeter, Years 20-35 (the
//     optimizer's hard-test measure), debt held by the public / GDP at Years 1/10/20/35 and the first
//     year at the debt floor, net financial worth / GDP at Year 35; with FG (src/lib/macro/fiscal-gap.js), the 35-year fiscal gap of both paths,
//     to the Year-0 share of GDP (headline) and to zero, % of GDP.
//   householdCase: P50-P80 goal-measure (landAtCurrentLaw) catch-up, the latest of the overall group and
//     the four head-age bands on the later of the re-sorted and fixed bases, and the deepest shortfall
//     before catch-up (the optimizer's evaluate()); the run books its own sale outlays.
//   drawsCase: over the shock draws (common random numbers), the share with real net interest under 2%
//     of GDP at Year 35, stabilization (net financial worth higher at Year 35 than Year 25, or held at the
//     debt floor, and not past the market-access threshold by Year 35) and the share past the threshold
//     by Year 35, Accord only (the optimizer's drawsEval); with FG, the 35-year fiscal gaps' percentiles
//     on both paths (a path past the threshold or failed before Year 35 ranks worst and reads crossed).
import { readFileSync } from 'node:fs';
import { householdMeasures, withOwnSaleOutlays } from './household-measures.mjs';

const H = 35, RNI_FROM = 20, RNI_TO = 35, FLOOR_TOL = 1e-6;
const r4 = v => v == null || !Number.isFinite(v) ? null : Math.round(v * 1e4) / 1e4;
const firstFrom = gap => { for (let y = 1; y <= H; y++) { let ok = true; for (let t = y; t <= H; t++) if (!(gap[t] >= 0)) { ok = false; break; } if (ok) return y; } return null; };
const deepestBefore = gap => { const c = firstFrom(gap) ?? H + 1; let m = null;
  for (let y = 1; y < c; y++) if (gap[y] != null && gap[y] < 0 && (m == null || gap[y] < m.dollars)) m = { dollars: gap[y], year: y };
  return m && { dollars: Math.round(m.dollars), year: m.year }; };
const laterOf = (r, f) => r == null || f == null ? null : Math.max(r, f);

export const casesOf = F => ({ default: {}, ...F.GROWTH_RATE_CAUTIOUS, healthCapGiveBack: F.HEALTH_CAP_CAUTIOUS });
export const CASE_NOTE = 'growth-gap term in the Accord Treasury rate: default 0.5 x per-person gap (trailing 5-year mean); cautious cases 1.0 per person and 0.5 on total growth; healthCapGiveBack: half the level the growth cap reached given back linearly over Years 10-20 (research-health-cap-duration-2026-12-14.md); report-only, not tests';

const GAP_KEYS = ['gap35ToYear0Share', 'gap35ToZero'];
export function engineCase(F, PS, p, FG = null) {
  const res = F.runFiscalSimulation(p, H), per = PS.publicPerimeter(res, p).years, lv = y => res.rows[y - 1].macro.levels;
  const gaps = FG ? { fiscalGap35PctGdp: Object.fromEntries(['accord', 'currentLaw'].map(k => { const g = FG.fiscalGap35(res, per, k, PS.nfwGdpYear0(p));
    return [k, Object.fromEntries(GAP_KEYS.map(c => [c, r4(g[c] * 100)]))]; })) } : {};
  const rni = per.map(y => y.accord.realNetInterestGdp);
  const fl = p.debtFloorOn ? res.rows.findIndex(r => Math.abs(r.macro.levels.debtGdpEnd - p.prebateIndexFloor) <= FLOOR_TOL) : -1;
  return { peakRealNetInterestPctGdpYears20to35: r4(Math.max(...rni.slice(RNI_FROM - 1, RNI_TO)) * 100),
    debtHeldByPublicPctGdp: Object.fromEntries([1, 10, 20, 35].map(y => [y, r4(lv(y).debtGdpEnd * 100)])), debtFloorFirstYear: fl < 0 ? null : fl + 1,
    netFinancialWorthPctGdpYear35: r4(per[H - 1].accord.nfwGdp * 100), ...gaps };
}

export function householdCase(M, p, opts = {}) {
  const { api } = withOwnSaleOutlays(M, p, opts).result;
  const nw = api.nwVariantGaps('landAtCurrentLaw', ['p50p80']), byAge = api.goalGapsByAge('landAtCurrentLaw', ['p50p80']);
  const gapOf = b => Object.fromEntries(Array.from({ length: H }, (_, i) => [i + 1, nw[b].p50p80.A[i + 1] - nw[b].p50p80.C[i + 1]]));
  const bands = ['overall', ...api.AGE_BANDS.map(([a]) => a)], seriesOf = (b, a) => a === 'overall' ? gapOf(b) : byAge[b][`p50p80|${a}`].gap;
  const byBand = Object.fromEntries(bands.map(a => [a, laterOf(firstFrom(seriesOf('resorted', a)), firstFrom(seriesOf('fixed', a)))]));
  const deepest = bands.map(a => [deepestBefore(seriesOf('resorted', a)), deepestBefore(seriesOf('fixed', a))]).flat().filter(Boolean).sort((x, y) => x.dollars - y.dollars)[0] ?? null;
  const deepestBand = deepest ? bands.find(a => [deepestBefore(seriesOf('resorted', a)), deepestBefore(seriesOf('fixed', a))].some(d => d && d.dollars === deepest.dollars && d.year === deepest.year)) : null;
  return { p50p80CatchUpLatestBand: bands.some(a => byBand[a] == null) ? null : Math.max(...bands.map(a => byBand[a])), p50p80CatchUpByBand: byBand,
    p50p80DeepestShortfallBeforeCatchUp: deepest && { ...deepest, band: deepestBand } };
}

export function drawsCase(F, PS, SH, Dr, p, nDraws = SH.SHOCK_DRAWS, FG = null) {
  const THR = JSON.parse(readFileSync('scripts/measures/data/market-access.json', 'utf8')).thresholdPctGdp, HZ = SH.SHOCK_YEARS;
  const { exp } = Dr.macroExpectations(p, HZ, F.runFiscalSimulation), central = Dr.macroCentral(p, HZ, F.runFiscalSimulation, exp);
  const FLOOR = p.debtFloorOn ? p.prebateIndexFloor : null;
  let under2 = 0, stab = 0, cross35 = 0; const trig = [];
  const NFW0 = PS.nfwGdpYear0(p), gap = { accord: Object.fromEntries(GAP_KEYS.map(c => [c, []])), currentLaw: Object.fromEntries(GAP_KEYS.map(c => [c, []])) };
  const stopOf = (LV, key) => { const c = LV.findIndex(l => Number.isFinite(l[key]) && l[key] * 100 > THR), nf = LV.findIndex(l => !Number.isFinite(l[key]));
    const ci = c < 0 ? null : c + 1, ni = nf < 0 ? null : nf + 1, failure = ni != null && (ci == null || ni <= ci); return { stop: failure ? ni : (ci ?? HZ + 1), failure }; };
  for (let d = 0; d < nDraws; d++) {
    const res = F.runFiscalSimulation({ ...p, __macroExp: exp, __macroCentral: central, macroShockDraw: d }, HZ);
    const LV = res.rows.map(r => r.macro.levels);
    { const capEnd = p.healthCapCutYears == null ? 35 : Math.min(35, 1 + p.healthCapCutYears); let n = 0; for (let t = 2; t <= capEnd; t++) if (res.rows[t - 1].healthShock?.capSuspended) n++; trig.push(n); }
    const { stop, failure } = stopOf(LV, 'debtGdpEnd');
    if (stop <= 35 && !failure) cross35++;
    if (FG) {
      const stopC = stopOf(LV, 'clDebtGdpEnd').stop, last = Math.min(35, Math.max(stop, stopC) - 1);
      const Bg = last > 0 ? PS.publicPerimeter({ ...res, rows: res.rows.slice(0, last) }, p).years : [];
      for (const [path, s] of [['accord', stop], ['currentLaw', stopC]]) {
        const g = s > 35 ? FG.fiscalGap35(res, Bg, path, NFW0) : null;
        for (const c of GAP_KEYS) gap[path][c].push(g ? g[c] : Infinity);
      }
    }
    if (stop <= 35) continue;
    const B = PS.publicPerimeter({ ...res, rows: res.rows.slice(0, 35) }, p).years;
    if (B[34].accord.realNetInterestGdp < 0.02) under2++;
    if (B[34].accord.nfwGdp > B[24].accord.nfwGdp || (FLOOR != null && Math.abs(LV[34].debtGdpEnd - FLOOR) <= FLOOR_TOL)) stab++;
  }
  const gaps = FG ? { fiscalGap35DrawsPctGdp: Object.fromEntries(Object.entries(gap).map(([path, v]) => [path, Object.fromEntries(GAP_KEYS.map(c => [c, FG.fiscalGapDrawsSummary(v[c])]))])) } : {};
  return { draws: nDraws, shareRealNetInterestUnder2PctYear35: r4(under2 / nDraws), stabilizationProbability: r4(stab / nDraws), past259PctByYear35: r4(cross35 / nDraws), accessTriggerYearsInCapWindow: { median: trig.slice().sort((a, b) => a - b)[Math.floor((nDraws - 1) * 0.5)], p90: trig.slice().sort((a, b) => a - b)[Math.floor((nDraws - 1) * 0.9)], shareOfDrawsAny: r4(trig.filter(v => v > 0).length / nDraws) }, ...gaps };
}
