// Tax-and-credit search under the framework measures (docs/framework.md section 2; Brayden's rulings of
// 2026-12-09 in docs/handoffs/theory/DECISIONS.md, "homeowner credit design and optimizer objective",
// and the coordinator's brief of the same day). Replaces scripts/optimize-below-p80.mjs (site engine,
// macro core off, B10-P70 personas and debt-to-GDP tests), which is kept for the record.
//
// Every run: BASE_PARAMS with macroCoreOn and all current defaults (candidate 0 the core-on default
// design, CORE_BASE_PARAMS, #2044 of optimize-2026-12-10-full since 2026-12-11), the top-end provisions pinned on
// (gains taxed at the wage schedule, the interest charge on tax put off, the exit tax), and the
// homeowner credit's loss-share form ('lossShare', homeowner-credit.js) with its settings searched.
// Candidate 0 is the current default for reference (before 2026-12-11 the site design with the ruled flat
// credit; screen records with brackets null are that design).
//
// Levers (unit-cube Latin hypercube, seed 42; bounds in BOUNDS below, every one a parameter):
//   income tax: a floor rate on all income; a smooth rise from a start income to the first top rate
//     (income-tax.js risingSchedule, the default's form) with end / start of at least MIN_RISE (2.5, no
//     near-jumps); a second smooth rise from the top-1% income line to the top rate, end / start of at
//     least MIN_RISE. No tax jumps: both rises are continuous, steps of 1/24 of the rise.
//   the top rate is capped so the combined top marginal rate is at most the Diamond and Saez (2011)
//     optimum 1 / (1 + a e) with a = 1.5 (81.6% at e = 0.15, the model's top elasticity, central;
//     72.7% at 0.25; 57.1% at 0.5; --e, and a sensitivity run also sets the engine's top elasticity
//     incomeTaxEtiTop to e). The combined rate counts consumption taxes, as Diamond and Saez do:
//     1 - t_combined = (1 - t_schedule - t_other) x (1 - v / (1 + v)), v the candidate's VAT rate and
//     t_other = 12.4% Social Security on all income + health contribution + the average state top
//     rate 5.86% (+ Medicare 3.8% when not folded). So the schedule's cap is
//     1 - t_other - (1 - t*) x (1 + v), set per candidate from its VAT (mechanical fix, 2026-12-10).
//     The engine's top income response counts the VAT the same way under the core (income-tax.js etiVat).
//   top-1% income line: IRS SOI's published top-1% AGI floor (Table 4.1, tax year 2022, $663,164),
//     scaled to FY2025 by AGI per return (nominal GDP per adult, Census): $749,700
//     (scripts/measures/soi-top1-line.py, data/soi-top1-line.json; replaces Pareto interpolation in the
//     engine's brackets, 2026-12-10), the same per-return basis as the core's income brackets
//     (income-tax.js CORE_BRACKETS, SOI TY2023, returns grown by adult population).
//   VAT, LVT, prebate per person; the credit's share s, equity threshold k, cap C and income phase-out
//     (start, end; linear). The phase-out start may not be below the P80 household income line
//     (homeowner-credit-cells.json incomeLines.p80, SCF income, Year-0 $), since the credit's rules
//     protect bottom-80% owners (2026-12-10).
// Growth-gap term in the Accord's Treasury rate: every run carries the core-on default, 0.5 x the
//   per-person gap, trailing 5-year mean (fiscal-engine.js CORE_MODEL; Brayden 2026-12-11).
//   GROWTH_RATE_COEF=c [GROWTH_RATE_MEASURE=perPerson|total] overrides it for cautious cases
//   (growth-core.js growthRateTerm).
// Credit options (env, default as BASE_PARAMS): EXIT_CASH=1 sets homeownerCreditExitCash (scheduled
//   payout after any exit during life); UNDERWATER_RELIEF=0 turns off homeownerUnderwaterRelief
//   (ruled yes 2026-12-10, default on); UNDERWATER_TARGET=zero|sellingCost.
//
// Hard tests (a design passes only if all hold):
//   1. real net interest of the consolidated public perimeter (public-sector.js realNetInterestGdp,
//      the core and public reports' definition: nominal net interest less inflation times net
//      interest-bearing debt at the start of the year) under 2% of GDP (Furman and Summers 2020) in
//      every year of RNI_YEARS (default 20-35, the years the literature test applied it).
//   2. the credit's 10% limit: no bottom-80%-of-income owner household loses more than 10% of its
//      net worth after the credit, on LOSS_MEASURE ('b', expected realized loss on exit, ruled
//      2026-12-09; 'a', Year-1 loss); households with zero or negative net worth have no share and
//      are reported apart (household-measures.mjs ownerLoss.limits).
//   3. no bottom-80%-of-income owner household pushed into negative home equity by the land loss after
//      the principal paydown and the underwater relief (ruled 2026-12-09 and 2026-12-10).
//   4. P50-P80 net worth at or above current law from P50P80_CATCHUP_BY on, on NW_MEASURE and NW_BASIS
//      (default 'later': the later of the re-sorted and fixed-household years, 2026-12-10), overall and
//      within each head-age band (under 35, 35-54, 55-64, 65+; Brayden, 2026-12-11). No default year:
//      unset, the catch-up years are reported, not tested. Reported beside it, not tested (2026-12-11):
//      the deepest P50-P80 shortfall in the years before catch-up, overall and per band, each basis.
//   5. bottom-50% post-tax income per adult (distributional national accounts, health at the common
//      value) at or above current law from BOTTOM50_AHEAD_FROM (default 3, the year the current family
//      guard requires P10-P40 ahead; B10 is guarded from Year 1 there).
// Reported, not tested: net financial worth / GDP (Years 10, 25, 35), debt held by the public / GDP,
// the first year past the 259% market-access threshold (deterministic; and in the draws).
// Objective among passing designs: the bottom 50%'s gain over current law, averaged over Years 1-35:
//   OBJ_INCOME_WEIGHT x mean percent gain in post-tax income per adult + (1 - OBJ_INCOME_WEIGHT) x
//   mean percent gain in net worth per household (NW_MEASURE, NW_BASIS). Default weight 0.5.
//   Percent gains put the two on one scale [D: the weighting is Brayden's call].
// Stage 2 (--stage draws): the stochastic draws (src/lib/macro/shocks.js, seed 42; draw d is the same
// history for every design, so the comparison uses common random numbers) on the SHORTLIST best
// designs: stabilization probability (net financial worth / GDP higher at Year 35 than Year 25, or debt
// held by the public at the debt floor in Year 35, FLOOR_TOL; in both cases not past 259% by Year 35;
// share of all draws and among measured paths), the former measure without the floor beside it, the
// 35-year fiscal gap (src/lib/macro/fiscal-gap.js fiscalGap35; to the Year-0 share of GDP, headline, and to zero),
// real net interest / GDP at Year 35, net financial worth / GDP at Years 10 and 35, the 259% crossing
// by Years 20 and 35, for the Accord and current law.
//
// Deterministic, seed 42; shardable (--shard i/n evaluates candidates i, i+n, ...) and resumable
// (each result is appended to a JSONL file as it finishes and skipped on restart).
// Provenance: engine inputs in src/lib/ and src/lib/macro/; household inputs in
// scripts/measures/data/ (household-sources.py, homeowner-credit-cells.mjs, owner-mobility.py);
// threshold in scripts/measures/data/market-access.json.
// Run:
//   node scripts/measures/optimize.mjs --stage screen --candidates 2000 [--shard 0/4] [--e 0.15] [--out DIR]
//   node scripts/measures/optimize.mjs --stage draws --shortlist 10 | --ids 2044,1519 [--draws 1000] [--tag T] [--out DIR]
//     (--tag writes draws-<n>-T.jsonl and summary-draws-<n>-T.json, keeping earlier files)
//   node scripts/measures/optimize.mjs --stage rescore --ids passers|0,17 [--tag T] [--shard i/n] [--out DIR]
//     (screened designs re-evaluated under the current tests, to rescore-T.jsonl)
//   node scripts/measures/optimize.mjs --stage detail --ids 0,17 [--out DIR]   (full household measures
//     for screened designs: post-tax income and goal-measure net worth by group, catch-up by head age)
//   --seeds FILE (screen): a JSON array of design summaries (the screen records' `design`) evaluated
//     after the default as candidates 1..k; the Latin hypercube fills the rest. Stages draws and
//     detail rebuild each design from its screen record's summary (fromSummary).
//   env: LOSS_MEASURE=b|a  NW_MEASURE=landAtCurrentLaw|total|excludingHousing  NW_BASIS=resorted|fixed
//        P50P80_CATCHUP_BY=<year>  BOTTOM50_AHEAD_FROM=3  OBJ_INCOME_WEIGHT=0.5  RNI_YEARS=20-35
//        LOSS_LIMIT_TOL=0 (share of bottom-80% owners allowed over the limit)  MIN_RISE=2.5
//        PARAM_OVERRIDE='{json}' merged under the stage's fixed settings (size checks: slopes, cautious cases)
//        attribution only: EXIT_DISCOUNT_YIELD=<rate>  EXIT_DISCOUNT_GROWTH=aggregate
import { createServer } from 'vite';
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { loadHouseholdModules, householdMeasures, withOwnSaleOutlays } from './lib/household-measures.mjs';

const argOf = (name, d = null) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : d; };
const STAGE = argOf('--stage', 'screen');
const N_CAND = Number(argOf('--candidates', 2000));
const [SHARD, SHARDS] = argOf('--shard', '0/1').split('/').map(Number);
const SHORTLIST = Number(argOf('--shortlist', 10));
const E = Number(argOf('--e', 0.15));
const OUT = argOf('--out', `scripts/output/measures/optimize-e${E}`);
const LOSS_MEASURE = process.env.LOSS_MEASURE ?? 'b';
const NW_MEASURE = process.env.NW_MEASURE ?? 'landAtCurrentLaw';
const NW_BASIS = process.env.NW_BASIS ?? 'later';
const CATCHUP_BY = process.env.P50P80_CATCHUP_BY ? Number(process.env.P50P80_CATCHUP_BY) : null;
const B50_FROM = Number(process.env.BOTTOM50_AHEAD_FROM ?? 3);
const W_INC = Number(process.env.OBJ_INCOME_WEIGHT ?? 0.5);
const [RNI_FROM, RNI_TO] = (process.env.RNI_YEARS ?? '20-35').split('-').map(Number);
const LOSS_TOL = Number(process.env.LOSS_LIMIT_TOL ?? 0);
const MIN_RISE = Number(process.env.MIN_RISE ?? 2.5);
const RNI_MAX = 0.02, H = 35;
// Draws: a path held at the debt floor in Year 35 counts as stabilized. The floor rule sets debt to
// exactly prebateIndexFloor x that year's nominal GDP (fiscal-engine.js floorSpend), so a held path sits at
// 25% to machine precision; the tolerance admits floating-point residue only (in 150 draws of #2763 the
// 144 held paths were at 0.25 exactly and the nearest path not held was 0.75 points above).
const FLOOR_TOL = 1e-6;
if (!['a', 'b'].includes(LOSS_MEASURE)) throw new Error('LOSS_MEASURE: a or b');
if (!['total', 'excludingHousing', 'landAtCurrentLaw'].includes(NW_MEASURE)) throw new Error('NW_MEASURE: total, excludingHousing or landAtCurrentLaw');
if (!['resorted', 'fixed', 'later'].includes(NW_BASIS)) throw new Error('NW_BASIS: resorted, fixed or later');

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
const M = await loadHouseholdModules(server);
const { F, IT, PS } = M;
const BR = (await server.ssrLoadModule('/src/lib/brackets.js')).BRACKETS;
const SH = await server.ssrLoadModule('/src/lib/macro/shocks.js');
const Dr = await server.ssrLoadModule('/src/lib/macro/driver.js');
const FG = await server.ssrLoadModule('/src/lib/macro/fiscal-gap.js');
const { makeRng } = await server.ssrLoadModule('/src/lib/prng.js');
const THR = JSON.parse(readFileSync('scripts/measures/data/market-access.json', 'utf8')).thresholdPctGdp;
mkdirSync(OUT, { recursive: true });

// ── Fixed settings ──
const OPTIONS = { ...(process.env.EXIT_CASH ? { homeownerCreditExitCash: process.env.EXIT_CASH === '1' } : {}),
  ...(process.env.UNDERWATER_RELIEF ? { homeownerUnderwaterRelief: process.env.UNDERWATER_RELIEF === '1' } : {}),
  ...(process.env.UNDERWATER_TARGET ? { homeownerUnderwaterTarget: process.env.UNDERWATER_TARGET } : {}),
  ...(process.env.GROWTH_RATE_COEF ? { macroGrowthRateCoef: Number(process.env.GROWTH_RATE_COEF), macroGrowthRateMeasure: process.env.GROWTH_RATE_MEASURE ?? 'perPerson' } : {}) };
// LEGACY_BASE: the site's design (BASE_PARAMS) under the core, with the core-on model settings (CORE_MODEL), the default of searches before 2026-12-11
// (screen records with brackets null). BASE: the core-on default design (CORE_BASE_PARAMS, #2044 of
// optimize-2026-12-10-full), candidate 0 of new screens; every other candidate overwrites each design field.
const SETTINGS_OVER = { ...(process.env.PARAM_OVERRIDE ? JSON.parse(process.env.PARAM_OVERRIDE) : {}), macroCoreOn: true, interestChargeOn: true, exitTaxOn: true, ...(E !== 0.15 ? { incomeTaxEtiTop: E } : {}), ...OPTIONS };
const LEGACY_BASE = { ...F.BASE_PARAMS, ...F.CORE_MODEL, ...SETTINGS_OVER };
const BASE = { ...F.CORE_BASE_PARAMS, ...SETTINGS_OVER, ...F.CORE_DESIGN };
const otherTop = IT.SS_RATE + (BASE.healthSupplementOn ? BASE.healthContributionRate ?? 0 : 0) + IT.STATE_TOP_RATE + (BASE.medicareFolded ? 0 : IT.MEDICARE_CL_TOP);
const DS_COMBINED = 1 / (1 + 1.5 * E);
// Schedule top-rate cap at VAT rate v (Diamond and Saez 2011 count consumption taxes in the combined rate).
const topCapAt = v => 1 - otherTop - (1 - DS_COMBINED) * (1 + v);
const P80_INCOME = M.HC.CREDIT_CELLS.incomeLines.p80;
const SOI_TOP1 = JSON.parse(readFileSync('scripts/measures/data/soi-top1-line.json', 'utf8'));
const TOP1_LINE = SOI_TOP1.top1LineFy2025;
// The former line (Pareto within BRACKETS), reported for comparison only.
const LOWER = [0, 10e3, 15e3, 25e3, 40e3, 55e3, 75e3, 100e3, 150e3, 200e3, 500e3, 1e6, 2e6, 5e6, 15e6];
const TOP1_LINE_PARETO = (() => {
  const total = BR.reduce((t, b) => t + b.filers, 0), target = 0.01 * total;
  let above = 0;
  for (let i = BR.length - 1; i >= 0; i--) {
    if (above + BR[i].filers >= target) {
      const nAbove = above + BR[i].filers, agiAbove = BR.slice(i).reduce((t, b) => t + b.agi, 0), lo = LOWER[i];
      const alpha = (agiAbove / nAbove) / (agiAbove / nAbove - lo);
      return Math.round(lo * Math.pow(nAbove / target, 1 / alpha));
    }
    above += BR[i].filers;
  }
  return null;
})();
// high and top are drawn as shares u of their range and mapped in toParams to [0.25, cap(v)] once the
// candidate's VAT v is known.
const BOUNDS = {
  floor: [0, 0.12], start: [20e3, 150e3], riseRatio: [MIN_RISE, 15], shape: [0.33, 3], high: [0, 1],
  top: [0, 1], riseRatio2: [MIN_RISE, 20], shape2: [0.33, 3],
  vat: [0.10, 0.20], lvt: [0.02, 0.10], prebate: [3000, 9000],
  share: [0, 1.5], equityK: [0, 0.5], cap: [10e3, 150e3], phaseStart: [Math.max(50e3, P80_INCOME), 400e3], phaseRatio: [1.25, 4],
};
const TOP_CAP_RANGE = { atVat10: topCapAt(0.10), atVat20: topCapAt(0.20), atDefaultVat: topCapAt(BASE.vatRate) };
const LOG = new Set(['start', 'riseRatio', 'shape', 'riseRatio2', 'shape2', 'cap', 'phaseStart', 'phaseRatio']);
const DIMS = Object.keys(BOUNDS);
const lever = (k, u) => { const [a, b] = BOUNDS[k]; return LOG.has(k) ? a * Math.pow(b / a, u) : a + (b - a) * u; };

// Latin hypercube over all candidates, seed 42: candidate i takes stratum perm[d][i] in dimension d.
function candidates(n) {
  const rng = makeRng(42), perms = DIMS.map(() => { const p = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } return p; });
  return Array.from({ length: n }, (_, i) => Object.fromEntries(DIMS.map((d, j) => [d, lever(d, (perms[j][i] + rng.next()) / n)])));
}
const rnd = (v, s) => Math.round(v / s) * s;
function toParams(x) {
  if (x.default) return { ...BASE };
  const vat = +x.vat.toFixed(4), cap = topCapAt(vat);
  const start = rnd(x.start, 1000), end1 = Math.min(TOP1_LINE, rnd(start * x.riseRatio, 1000));
  const high = +(0.25 + (Math.min(0.65, cap) - 0.25) * x.high).toFixed(4), top = +Math.max(high, 0.25 + (cap - 0.25) * x.top).toFixed(4);
  const first = IT.risingSchedule({ low: 0, top: high, start, end: Math.max(end1, start * MIN_RISE), shape: +x.shape.toFixed(3) });
  // Flat at the first top rate up to the top-1% line, then the second rise.
  const second = top > high ? IT.risingSchedule({ low: high, top, start: TOP1_LINE, end: rnd(TOP1_LINE * x.riseRatio2, 1000), shape: +x.shape2.toFixed(3) }) : [[Infinity, high]];
  const brackets = [...first.slice(0, -1), ...second].map(([b, r]) => [b, Math.max(r, +x.floor.toFixed(4))]);
  const phaseStart = rnd(x.phaseStart, 1000);
  return { ...BASE, incomeTaxBrackets: brackets, incomeTaxFloorRate: +x.floor.toFixed(4), incomeTaxLow: brackets[0][1], incomeTaxHigh: brackets.at(-1)[1],
    incomeTaxThreshold: start, incomeTaxRiseEnd: end1, incomeTaxRiseShape: +x.shape.toFixed(3), incomeTaxExemptSingle: 0, incomeTaxExemptJoint: 0,
    vatRate: vat, lvtRate: +x.lvt.toFixed(4), prebatePerCapita: rnd(x.prebate, 50),
    homeownerCreditTarget: 'lossShare', homeownerCreditLossShare: +x.share.toFixed(3), homeownerCreditEquityThreshold: +x.equityK.toFixed(3),
    homeownerCreditCap: rnd(x.cap, 500), homeownerCreditPhaseStart: phaseStart, homeownerCreditPhaseEnd: rnd(phaseStart * x.phaseRatio, 1000) };
}
// Rebuilds the parameters from a design summary (summaryOf); brackets null is the default design.
function fromSummary(d) {
  if (!d.brackets) {
    // Only the site design was ever recorded without brackets; refuse anything else.
    const L = LEGACY_BASE, same = d.floor === L.incomeTaxFloorRate && d.start === L.incomeTaxThreshold && d.riseEnd === L.incomeTaxRiseEnd && d.shape === L.incomeTaxRiseShape
      && d.top === L.incomeTaxHigh && d.vat === L.vatRate && d.lvt === L.lvtRate && d.prebate === L.prebatePerCapita && (d.credit?.target ?? 'all') === (L.homeownerCreditTarget ?? 'all');
    if (!same) throw new Error('fromSummary: a design without brackets must be the site design (BASE_PARAMS)');
    return { ...LEGACY_BASE };
  }
  const brackets = d.brackets.map(([b, r]) => [b == null ? Infinity : b, r]), c = d.credit ?? {};
  return { ...BASE, incomeTaxBrackets: brackets, incomeTaxFloorRate: d.floor, incomeTaxLow: brackets[0][1], incomeTaxHigh: brackets.at(-1)[1],
    incomeTaxThreshold: d.start, incomeTaxRiseEnd: d.riseEnd, incomeTaxRiseShape: d.shape, incomeTaxExemptSingle: 0, incomeTaxExemptJoint: 0,
    vatRate: d.vat, lvtRate: d.lvt, prebatePerCapita: d.prebate,
    ...(c.target === 'lossShare' ? { homeownerCreditTarget: 'lossShare', homeownerCreditLossShare: c.share, homeownerCreditEquityThreshold: c.equityThreshold,
      homeownerCreditCap: c.cap, homeownerCreditPhaseStart: c.phaseStart, homeownerCreditPhaseEnd: c.phaseEnd } : {}) };
}
const summaryOf = p => ({ brackets: p.incomeTaxBrackets?.map(([b, r]) => [b === Infinity ? null : b, r]) ?? null, floor: p.incomeTaxFloorRate, start: p.incomeTaxThreshold, riseEnd: p.incomeTaxRiseEnd,
  shape: p.incomeTaxRiseShape, top: p.incomeTaxHigh, combinedTop: +(p.incomeTaxHigh + otherTop).toFixed(4), combinedTopWithVat: +(1 - (1 - p.incomeTaxHigh - otherTop) / (1 + p.vatRate)).toFixed(4), scheduleTopCap: +topCapAt(p.vatRate).toFixed(4), vat: p.vatRate, lvt: p.lvtRate, prebate: p.prebatePerCapita,
  credit: p.homeownerCreditTarget === 'lossShare' ? { target: 'lossShare', share: p.homeownerCreditLossShare, equityThreshold: p.homeownerCreditEquityThreshold, cap: p.homeownerCreditCap, phaseStart: p.homeownerCreditPhaseStart, phaseEnd: p.homeownerCreditPhaseEnd } : { target: p.homeownerCreditTarget ?? 'all', cap: p.homeownerCreditCap ?? 50000 } });

const firstFrom = gap => { for (let y = 1; y <= H; y++) { let ok = true; for (let t = y; t <= H; t++) if (!(gap[t] >= 0)) { ok = false; break; } if (ok) return y; } return null; };
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const r4 = v => v == null || !Number.isFinite(v) ? null : Math.round(v * 1e4) / 1e4;

// Reported (2026-12-14): current-law peak real net interest, deterministic path-years above 107.2% of GDP, and in the
// draws the share of path-years above it and the access-trigger years (the growth cap's cut suspended by the health shock).
const KINK = 1.072;
// ── Stage 1: one deterministic evaluation ──
// The Year-0 top-0.1% calibration (household-measures.mjs topScale) is computed once per process on the
// core-on default (BASE) and shared. It used to be taken from the first design a process evaluated,
// which made a design's record depend on where its shard (re)started: the bisection compares a share
// rounded to 4 decimals, so the scale lands anywhere on a plateau that moves slightly with the design,
// and rounded per-adult dollars then flip in some years (bottom-50% post-tax gain off by 0.0001 in 10 of
// 48 rescored passers; fixed 2026-12-11).
// Each design books its own sale-cover and sale-clearing outlays (withOwnSaleOutlays, a fixed point of
// its path), not the default design's series.
// Current law's DINA post-tax values move slightly with the design (up to $95 per adult for the
// bottom 50% in the smoke test, --check-shared), so by default they are recomputed for every design;
// --share-current-law caches them across designs (faster, approximate).
const SHARE_CL = process.argv.includes('--share-current-law');
const SHARED = { topScale: null, clCache: {} };
// Attribution only (default unset = the model's rule): EXIT_DISCOUNT_YIELD replaces the 2.7% net housing
// discount rate in the exit-loss discount; EXIT_DISCOUNT_GROWTH=aggregate takes its growth term as
// aggregate rather than per-person real land growth (household-measures.mjs).
const HH_OPTS = { ...(process.env.EXIT_DISCOUNT_YIELD ? { exitDiscountYield: Number(process.env.EXIT_DISCOUNT_YIELD) } : {}),
  ...(process.env.EXIT_DISCOUNT_GROWTH ? { exitDiscountGrowth: process.env.EXIT_DISCOUNT_GROWTH } : {}) };
// Deepest P50-P80 shortfall before catch-up: the most negative gap in the years before the series'
// catch-up year (all 35 years if it never catches up); null if no year before it is below zero.
const deepestBefore = gap => { const c = firstFrom(gap) ?? H + 1; let m = null;
  for (let y = 1; y < c; y++) if (gap[y] != null && gap[y] < 0 && (m == null || gap[y] < m.dollars)) m = { dollars: gap[y], year: y };
  return m && { dollars: Math.round(m.dollars), year: m.year }; };
const laterOf = (r, f) => r == null || f == null ? null : Math.max(r, f);
const refTopScale = () => (SHARED.topScale ??= householdMeasures(M, BASE, { full: false, ...HH_OPTS }).api.topScale);
// Params with the design's own sale outlays, and the household measures of that run.
const ownSale = (p0, opts = {}) => withOwnSaleOutlays(M, p0, { topScale: refTopScale(), clCache: SHARE_CL ? SHARED.clCache : null, ...HH_OPTS, ...opts });
function evaluate(p0) {
  const t0 = Date.now();
  const own = ownSale(p0), p = own.P, { api } = own.result;
  const { res0, rows, ownerLoss } = api;
  const per = PS.publicPerimeter(res0, p).years;
  const rni = per.map(y => y.accord.realNetInterestGdp), rniC = per.map(y => y.currentLaw.realNetInterestGdp);
  const rniMax = Math.max(...rni.slice(RNI_FROM - 1, RNI_TO));
  const nwAll = api.nwVariantGaps(NW_MEASURE, ['bottom50', 'p50p80']), nw = nwAll[NW_BASIS === 'later' ? 'resorted' : NW_BASIS];
  const gapOf = b => Object.fromEntries(Array.from({ length: H }, (_, i) => [i + 1, nwAll[b].p50p80.A[i + 1] - nwAll[b].p50p80.C[i + 1]]));
  const gapP = gapOf(NW_BASIS === 'later' ? 'resorted' : NW_BASIS);
  const catchUpYears = { resorted: firstFrom(gapOf('resorted')), fixed: firstFrom(gapOf('fixed')) };
  const p5080Year = NW_BASIS === 'later' ? (catchUpYears.resorted == null || catchUpYears.fixed == null ? null : Math.max(catchUpYears.resorted, catchUpYears.fixed)) : catchUpYears[NW_BASIS];
  // P50-P80 within each head-age band (Brayden, 2026-12-11): the same goal measure and bases, groups
  // ranked on the whole population, means over the band's households (household-measures.mjs goalGapsByAge).
  const tAge = Date.now(), byAge = api.goalGapsByAge(NW_MEASURE, ['p50p80']), msByAge = Date.now() - tAge;
  const BANDS = api.AGE_BANDS.map(([a]) => a);
  const seriesOf = (b, a) => a === 'overall' ? gapOf(b) : byAge[b][`p50p80|${a}`].gap;
  const p5080ByBand = Object.fromEntries(['overall', ...BANDS].map(a => { const r = firstFrom(seriesOf('resorted', a)), f = firstFrom(seriesOf('fixed', a));
    return [a, { resorted: r, fixed: f, later: laterOf(r, f) }]; }));
  const bandYear = a => p5080ByBand[a][NW_BASIS];
  const p5080AllYear = ['overall', ...BANDS].some(a => bandYear(a) == null) ? null : Math.max(...['overall', ...BANDS].map(bandYear));
  const p5080Deepest = Object.fromEntries(['overall', ...BANDS].map(a => { const r = deepestBefore(seriesOf('resorted', a)), f = deepestBefore(seriesOf('fixed', a));
    const worst = [r, f].filter(Boolean).sort((x, y) => x.dollars - y.dollars)[0] ?? null;
    return [a, { resorted: r, fixed: f, deeper: worst }]; }));
  const inc = api.dinaPostTaxByYear('bottom50');
  const b50IncGap = Object.fromEntries(inc.map(r => [r.year, r.A - r.C]));
  const b50AheadFrom = firstFrom(b50IncGap);
  const L = ownerLoss.limits, lim = L[LOSS_MEASURE];
  const tests = {
    realNetInterestUnder2Pct: rniMax < RNI_MAX,
    creditLossLimit: lim.shareOver <= LOSS_TOL,
    noOwnerUnderwaterAfterPrincipal: L.underwaterAfterPrincipal.passes,
    p50p80CatchUp: CATCHUP_BY == null ? null : p5080AllYear != null && p5080AllYear <= CATCHUP_BY,
    bottom50Ahead: inc.filter(r => r.year >= B50_FROM).every(r => r.A >= r.C),
  };
  const pass = Object.values(tests).every(v => v !== false);
  const incPct = mean(inc.map(r => r.A / r.C - 1)), nwPct = mean(Array.from({ length: H }, (_, i) => nw.bottom50.A[i + 1] / nw.bottom50.C[i + 1] - 1));
  const lv = y => rows[y - 1].macro.levels;
  const cross = (key) => { const i = rows.findIndex(r => r.macro.levels[key] * 100 > THR); return i < 0 ? null : i + 1; };
  return {
    pass, tests, failed: Object.entries(tests).filter(([, v]) => v === false).map(([k]) => k),
    objective: r4(W_INC * incPct + (1 - W_INC) * nwPct), bottom50PostTaxGainPct1to35: r4(incPct * 100), bottom50NetWorthGainPct1to35: r4(nwPct * 100),
    measures: { realNetInterestPctGdp: { maxInTestYears: r4(rniMax * 100), year35: r4(rni[34] * 100), currentLawYear35: r4(rniC[34] * 100) },
      creditLimit: { measure: LOSS_MEASURE, bottom80OwnersOverM: lim.ownersOverM, shareOver: r4(lim.shareOver), other: LOSS_MEASURE === 'b' ? { aShareOver: r4(L.a.shareOver) } : { bShareOver: r4(L.b.shareOver) }, nonPositiveNetWorthM: L.nonPositiveNetWorthM },
      underwaterAfterPrincipalBottom80M: L.underwaterAfterPrincipal.ownersM,
      p50p80NetWorthCatchUpYear: p5080Year, p50p80CatchUpByBasis: catchUpYears, bottom50PostTaxAheadFromYear: b50AheadFrom,
      p50p80CatchUpYearAllBands: p5080AllYear, p50p80CatchUpOverallOnlyPasses: CATCHUP_BY == null ? null : p5080Year != null && p5080Year <= CATCHUP_BY,
      p50p80CatchUpByHeadAge: p5080ByBand, p50p80DeepestShortfallBeforeCatchUp: p5080Deepest,
      p50p80NetWorthGapByYear: Object.fromEntries(['resorted', 'fixed'].map(b => [b, Object.fromEntries([1, 5, 10].map(y => [y, Math.round(gapOf(b)[y])]))])),
      bottom50PostTaxGapYear1: Math.round(b50IncGap[1]), p50p80NetWorthGapYear1: Math.round(gapP[1]) },
    reported: { rniMaxCurrentLaw: r4(Math.max(...rniC.slice(RNI_FROM - 1, RNI_TO)) * 100), rniMaxAccordYears20to35: r4(rniMax * 100),
      yearsAbove107: { accord: rows.filter(r => r.macro.levels.debtGdpEnd > KINK).length, currentLaw: rows.filter(r => r.macro.levels.clDebtGdpEnd > KINK).length, of: rows.length },
      netFinancialWorthPctGdp: Object.fromEntries([10, 25, 35].map(y => [y, { accord: r4(per[y - 1].accord.nfwGdp * 100), currentLaw: r4(per[y - 1].currentLaw.nfwGdp * 100) }])),
      debtHeldByPublicPctGdp: Object.fromEntries([1, 10, 20, 35].map(y => [y, { accord: r4(lv(y).debtGdpEnd * 100), currentLaw: r4(lv(y).clDebtGdpEnd * 100) }])),
      debtFloorFirstYear: p.debtFloorOn ? (() => { const i = rows.findIndex(r => Math.abs(r.macro.levels.debtGdpEnd - p.prebateIndexFloor) <= FLOOR_TOL); return i < 0 ? null : i + 1; })() : null,
      realNetInterestPctGdpByYear: Object.fromEntries([1, 10, 15, 20, 25, 30, 35].map(y => [y, { accord: r4(rni[y - 1] * 100), currentLaw: r4(rniC[y - 1] * 100) }])),
      // Accord less current law real growth (points): per resident (current law per native resident)
      // and total, the year's and the trailing five-year mean (Years <= 0 a zero gap); the rate's growth term.
      growthGapPts: Object.fromEntries([10, 20, 35].map(y => { const g = (t, pp) => { const l = lv(t), q = t > 1 ? lv(t - 1) : null;
          const a = pp ? l.realGdp / l.pop / (q ? q.realGdp / q.pop : p.startingGdp / p.startingPopulation) : l.realGdp / (q ? q.realGdp : p.startingGdp);
          const c = pp ? l.clRealGdp / l.nativePop / (q ? q.clRealGdp / q.nativePop : p.startingGdp / p.startingPopulation) : l.clRealGdp / (q ? q.clRealGdp : p.startingGdp);
          return (a - c) * 100; };
        const trail = pp => { let t = 0; for (let k = y - 4; k <= y; k++) if (k >= 1) t += g(k, pp); return t / 5; };
        return [y, { perPerson: r4(g(y, true)), perPersonTrend5: r4(trail(true)), total: r4(g(y, false)), totalTrend5: r4(trail(false)),
          rateGrowthTermPts: lv(y).rateTerms.growthTerm != null ? r4(lv(y).rateTerms.growthTerm * 100) : null }]; })),
      past259PctYear: { accord: cross('debtGdpEnd'), currentLaw: cross('clDebtGdpEnd') },
      fiscalGapPctGdp: Object.fromEntries(['accord', 'currentLaw'].map(k => { const g = FG.fiscalGap35(res0, per, k, PS.nfwGdpYear0(p));
        return [k, { gap35ToYear0Share: r4(g.gap35ToYear0Share * 100), gap35ToZero: r4(g.gap35ToZero * 100) }]; })),
      creditGrantedT: res0.macroState.homeownerCredit ? r4(res0.macroState.homeownerCredit.granted / 1e12) : 0,
      saleOutlays: { passes: own.iterations, coverNominalB: r4(p.saleOutlaySeries.cover.reduce((t, v, i) => t + (i ? v * rows[i - 1].nominalGdp * 1e3 : 0), 0)),
        clearingNominalB: r4(p.saleOutlaySeries.clearing.reduce((t, v, i) => t + (i && i <= rows.length ? v * rows[i - 1].nominalGdp * 1e3 : 0), 0)), sellCoverOn: !!p.homeownerReliefSaleCover, clearingOn: !!p.homeownerCreditSaleClearing } },
    ms: Date.now() - t0, msByAge, householdOptions: Object.keys(HH_OPTS).length ? HH_OPTS : undefined,
  };
}

// ── Stage 2: draws with common random numbers ──
function drawsEval(p, nDraws) {
  const t0 = Date.now(), HZ = SH.SHOCK_YEARS;
  const { exp } = Dr.macroExpectations(p, HZ, F.runFiscalSimulation);
  const central = Dr.macroCentral(p, HZ, F.runFiscalSimulation, exp);
  // 35-year fiscal gap over the draws, both paths (fiscal-gap.js fiscalGap35): to the Year-0 share of
  // GDP (headline) and to zero; a path past the threshold before Year 35 ranks worst (crossed).
  const GAP_KEYS = ['gap35ToYear0Share', 'gap35ToZero'], NFW0 = PS.nfwGdpYear0(p);
  const mk = () => ({ rni35: [], nfw10: [], nfw35: [], cross20: 0, cross35: 0, yrsAbove: 0, yrsRun: 0, trig: [], stab: 0, measured35: 0, higher35: 0, atFloor35: 0, floorOnly35: 0, fail35: 0, gap: { gap35ToYear0Share: [], gap35ToZero: [] } });
  const acc = { A: mk(), C: mk() }, FLOOR = p.debtFloorOn ? p.prebateIndexFloor : null;
  for (let d = 0; d < nDraws; d++) {
    const res = F.runFiscalSimulation({ ...p, __macroExp: exp, __macroCentral: central, macroShockDraw: d }, HZ);
    const LV = res.rows.map(r => r.macro.levels), stop = {};
    for (const [k, key] of [['A', 'debtGdpEnd'], ['C', 'clDebtGdpEnd']]) {
      const c = LV.findIndex(l => Number.isFinite(l[key]) && l[key] * 100 > THR), nf = LV.findIndex(l => !Number.isFinite(l[key]));
      const ci = c < 0 ? null : c + 1, ni = nf < 0 ? null : nf + 1, failure = ni != null && (ci == null || ni <= ci);
      stop[k] = failure ? ni : (ci ?? HZ + 1);
      for (let t = 1; t <= Math.min(35, stop[k] - 1); t++) { acc[k].yrsRun++; if (LV[t - 1][key] > KINK) acc[k].yrsAbove++; }
      if (!failure && ci != null && ci <= 20) acc[k].cross20++;
      if (stop[k] <= 35) { if (failure) acc[k].fail35++; else acc[k].cross35++; }
    }
    { const capEnd = p.healthCapCutYears == null ? 35 : Math.min(35, 1 + p.healthCapCutYears); let n = 0; for (let t = 2; t <= capEnd; t++) if (res.rows[t - 1].healthShock?.capSuspended) n++; acc.A.trig.push(n); acc.C.trig.push(n); }
    const last = Math.min(35, Math.max(stop.A, stop.C) - 1);
    const B = last > 0 ? PS.publicPerimeter({ ...res, rows: res.rows.slice(0, last) }, p).years : [];
    for (const [k, path] of [['A', 'accord'], ['C', 'currentLaw']]) {
      const m = t => t < stop[k], a = acc[k];
      a.nfw10.push(m(10) ? B[9][path].nfwGdp * 100 : -Infinity);
      a.nfw35.push(m(35) ? B[34][path].nfwGdp * 100 : -Infinity);
      a.rni35.push(m(35) ? B[34][path].realNetInterestGdp * 100 : Infinity);
      if (m(35)) {
        a.measured35++;
        const higher = B[34][path].nfwGdp > B[24][path].nfwGdp, atFloor = FLOOR != null && Math.abs(LV[34][path === 'accord' ? 'debtGdpEnd' : 'clDebtGdpEnd'] - FLOOR) <= FLOOR_TOL;
        if (higher) a.higher35++;
        if (atFloor) { a.atFloor35++; if (!higher) a.floorOnly35++; }
        if (higher || atFloor) a.stab++;
        const g = FG.fiscalGap35(res, B, path, NFW0);
        for (const c of GAP_KEYS) a.gap[c].push(g[c]);
      } else for (const c of GAP_KEYS) a.gap[c].push(Infinity);
    }
  }
  const pctl = (arr, q) => { const s = arr.map(x => x === Infinity ? 1e300 : x === -Infinity ? -1e300 : x).sort((x, y) => x - y), h = (s.length - 1) * q, lo = Math.floor(h); const v = s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (h - lo); return Math.abs(v) > 1e299 ? 'crossed' : Math.round(v * 100) / 100; };
  const dist = a => ({ p10: pctl(a, 0.1), p50: pctl(a, 0.5), p90: pctl(a, 0.9) });
  const out = Object.fromEntries([['A', 'accord'], ['C', 'currentLaw']].map(([k, path]) => { const a = acc[k];
    return [path, { stabilizationProbability: r4(a.stab / nDraws), stabilizedShareOfMeasured: a.measured35 ? r4(a.stab / a.measured35) : null,
      stabilizationProbabilityNfwHigherOnly: r4(a.higher35 / nDraws), stabilizedShareOfMeasuredNfwHigherOnly: a.measured35 ? r4(a.higher35 / a.measured35) : null,
      atDebtFloorYear35: r4(a.atFloor35 / nDraws), stabilizedByFloorOnly: r4(a.floorOnly35 / nDraws),
      fiscalGapPctGdp: { headline: 'gap35ToYear0Share', ...Object.fromEntries(Object.entries(a.gap).map(([c, v]) => [c, FG.fiscalGapDrawsSummary(v)])) },
      realNetInterestPctGdpYear35: dist(a.rni35), shareRealNetInterestUnder2PctYear35: r4(a.rni35.filter(v => v < 2).length / nDraws),
      netFinancialWorthPctGdp: { year10: dist(a.nfw10), year35: dist(a.nfw35) },
      shareYearsAbove107: r4(a.yrsAbove / a.yrsRun), accessTriggerYearsInCapWindow: k === 'A' ? { median: pctl(a.trig, 0.5), p90: pctl(a.trig, 0.9), mean: r4(mean(a.trig)), shareOfDrawsAny: r4(a.trig.filter(v => v > 0).length / nDraws) } : undefined, pathYearsRun: a.yrsRun, past259Pct: { byYear20: r4(a.cross20 / nDraws), byYear35: r4(a.cross35 / nDraws) }, failedBeforeCrossingByYear35: a.fail35 }]; }));
  return { draws: nDraws, healthShock: p.macroHealthShockOn ? SH.healthShockStats(35) : null, ...out, ms: Date.now() - t0 };
}

const readJsonl = f => existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
const settings = { E, dsCombinedCap: r4(DS_COMBINED), scheduleTopCap: Object.fromEntries(Object.entries(TOP_CAP_RANGE).map(([k, v]) => [k, r4(v)])), otherTopRates: r4(otherTop), top1Line: TOP1_LINE, top1LineSource: SOI_TOP1, top1LineParetoFormer: TOP1_LINE_PARETO, p80IncomeLine: P80_INCOME, options: OPTIONS, LOSS_MEASURE, NW_MEASURE, NW_BASIS, P50P80_CATCHUP_BY: CATCHUP_BY,
  BOTTOM50_AHEAD_FROM: B50_FROM, OBJ_INCOME_WEIGHT: W_INC, RNI_YEARS: [RNI_FROM, RNI_TO], LOSS_LIMIT_TOL: LOSS_TOL, MIN_RISE, bounds: BOUNDS, candidates: N_CAND };

if (STAGE === 'screen') {
  const file = `${OUT}/screen-${SHARD}of${SHARDS}.jsonl`, done = new Set(readJsonl(file).map(r => r.id));
  const SEEDS = argOf('--seeds') ? JSON.parse(readFileSync(argOf('--seeds'), 'utf8')) : [];
  const list = [{ default: true }, ...SEEDS.map(d => ({ seed: d })), ...candidates(N_CAND - 1 - SEEDS.length)];
  writeFileSync(`${OUT}/settings.json`, JSON.stringify({ ...settings, seeds: SEEDS }, null, 1));
  console.log(`screen: ${N_CAND} candidates, shard ${SHARD}/${SHARDS}, ${done.size} already done; DS cap ${(DS_COMBINED * 100).toFixed(1)}% combined, schedule top <= ${(TOP_CAP_RANGE.atVat10 * 100).toFixed(2)}% (VAT 10%) to ${(TOP_CAP_RANGE.atVat20 * 100).toFixed(2)}% (VAT 20%), top-1% line $${TOP1_LINE} (Pareto was $${TOP1_LINE_PARETO}); options ${JSON.stringify(OPTIONS)}`);
  if (process.argv.includes('--check-shared')) {
    // Seed the shared values from the default, then recompute them for candidate 1 from scratch.
    { const d0 = householdMeasures(M, toParams(list[0]), { full: false, clCache: SHARED.clCache }).api; SHARED.topScale = d0.topScale; d0.dinaPostTaxByYear('bottom50'); }
    const p1 = toParams(list[1]), own = householdMeasures(M, p1, { full: false }).api, ownC = own.dinaPostTaxByYear('bottom50');
    const maxDiff = Math.max(...ownC.map(r => Math.abs(r.C - SHARED.clCache['bottom50|' + r.year])));
    console.log('shared check: topScale default ' + SHARED.topScale + ' vs candidate 1 ' + own.topScale + '; current-law bottom-50% post-tax max difference ' + maxDiff);
    writeFileSync(OUT + '/shared-check.json', JSON.stringify({ topScaleDefault: SHARED.topScale, topScaleCandidate1: own.topScale, currentLawPostTaxMaxDiff: maxDiff }));
  }
  for (let i = SHARD; i < list.length; i += SHARDS) {
    if (done.has(i)) continue;
    const p = list[i].seed ? fromSummary(list[i].seed) : toParams(list[i]);
    let r;
    try { r = evaluate(p); } catch (e) { r = { pass: false, error: String(e.message ?? e) }; }
    appendFileSync(file, JSON.stringify({ id: i, design: summaryOf(p), ...r }) + '\n');
    console.log(`#${i} ${r.pass ? 'PASS' : 'fail'} [${(r.failed ?? [r.error]).join(',')}] obj ${r.objective} | rni35 ${r.measures?.realNetInterestPctGdp.year35} | ${r.ms} ms`);
  }
} else if (STAGE === 'draws') {
  const nDraws = Number(argOf('--draws', SH.SHOCK_DRAWS));
  const all = [...new Map(readdirJsonl().map(r => [r.id, r])).values()].filter(r => !r.error);
  // Shortlist: passing designs by objective; if fewer than SHORTLIST pass, the rest by fewest failed
  // tests, then objective (flagged passedAllTests false).
  const byId = new Map(all.map(r => [r.id, r]));
  const ranked = argOf('--ids') ? argOf('--ids').split(',').map(Number).map(id => byId.get(id)).filter(Boolean)
    : [...all].sort((a, b) => (b.pass - a.pass) || (a.failed.length - b.failed.length) || (b.objective - a.objective)).slice(0, SHORTLIST);
  const TAG = argOf('--tag') ? `-${argOf('--tag')}` : '';
  const file = `${OUT}/draws-${nDraws}${TAG}.jsonl`, done = new Set(readJsonl(file).map(r => r.id));
  for (const r of ranked) {
    if (done.has(r.id)) continue;
    // The design's own sale outlays from its deterministic path, scaled by each draw's nominal GDP.
    const d = drawsEval(ownSale(fromSummary(r.design)).P, nDraws);
    appendFileSync(file, JSON.stringify({ id: r.id, passedAllTests: r.pass, failed: r.failed, objective: r.objective, design: r.design, ...d }) + '\n');
    console.log(`draws #${r.id}: stabilization A ${d.accord.stabilizationProbability} C ${d.currentLaw.stabilizationProbability}; rni35 p50 ${d.accord.realNetInterestPctGdpYear35.p50}; past 259% by 35 A ${d.accord.past259Pct.byYear35} C ${d.currentLaw.past259Pct.byYear35} | ${d.ms} ms`);
  }
  writeFileSync(`${OUT}/summary-draws-${nDraws}${TAG}.json`, JSON.stringify({ settings: { ...settings, debtFloorTolerance: FLOOR_TOL }, shortlist: readJsonl(file) }, null, 1));
} else if (STAGE === 'rescore') {
  // Re-evaluates screened designs under the current tests (stage 1 evaluate, rebuilt with fromSummary)
  // and appends to rescore-<tag>.jsonl. --ids 1,17 or --ids passers (every design that passed the screen).
  const all = new Map(readdirJsonl().map(r => [r.id, r])), idsArg = argOf('--ids', 'passers');
  const ids = idsArg === 'passers' ? [...all.values()].filter(r => r.pass).sort((a, b) => b.objective - a.objective).map(r => r.id) : idsArg.split(',').map(Number);
  const file = `${OUT}/rescore-${argOf('--tag', 'current')}.jsonl`, done = new Set(readJsonl(file).map(r => r.id));
  console.log(`rescore: ${ids.length} designs -> ${file} (${done.size} done); P50P80_CATCHUP_BY ${CATCHUP_BY}; household options ${JSON.stringify(HH_OPTS)}`);
  for (const [k, id] of ids.entries()) {
    if (k % SHARDS !== SHARD || done.has(id)) continue;
    const old = all.get(id); if (!old) { console.log(`#${id} not screened`); continue; }
    let r;
    try { r = evaluate(fromSummary(old.design)); } catch (e) { r = { pass: false, error: String(e.message ?? e) }; }
    appendFileSync(file, JSON.stringify({ id, design: old.design, screenPass: old.pass, screenObjective: old.objective, ...r }) + '\n');
    const m = r.measures;
    console.log(`#${id} ${r.pass ? 'PASS' : 'fail'} [${(r.failed ?? [r.error]).join(',')}] obj ${r.objective} (screen ${old.objective}) | catch-up all bands ${m?.p50p80CatchUpYearAllBands} | deepest ${JSON.stringify(m?.p50p80DeepestShortfallBeforeCatchUp.overall.deeper)} | ${r.ms} ms (by age ${r.msByAge} ms)`);
  }
} else if (STAGE === 'detail') {
  // Full household measures for chosen designs (goal measure = NW_MEASURE).
  const all = new Map(readdirJsonl().map(r => [r.id, r]));
  const G4 = ['bottom50', 'p50p80', 'p80p99', 'top1'], YS = [1, 10, 35];
  for (const id of argOf('--ids', '0').split(',').map(Number)) {
    const r = all.get(id); if (!r) { console.log(`#${id} not screened`); continue; }
    const t0 = Date.now(), p = ownSale(fromSummary(r.design)).P;
    const { report, api } = householdMeasures(M, p, { full: true, topScale: refTopScale(), ...HH_OPTS });
    const inc = Object.fromEntries(G4.map(g => { const s = api.dinaPostTaxByYear(g);
      return [g, Object.fromEntries(YS.map(y => { const q = s[y - 1]; return [y, { accord: q.A, currentLaw: q.C, gainPct: r4((q.A / q.C - 1) * 100) }]; }))]; }));
    const gaps = api.nwVariantGaps(NW_MEASURE, G4);
    const nw = Object.fromEntries(['resorted', 'fixed'].map(b => [b, Object.fromEntries(G4.map(g => [g, {
      byYear: Object.fromEntries(YS.map(y => [y, { accord: Math.round(gaps[b][g].A[y]), currentLaw: Math.round(gaps[b][g].C[y]), gainPct: r4((gaps[b][g].A[y] / gaps[b][g].C[y] - 1) * 100) }])),
      catchUpYear: firstFrom(Object.fromEntries(Array.from({ length: H }, (_, i) => [i + 1, gaps[b][g].A[i + 1] - gaps[b][g].C[i + 1]]))) }]))]));
    const out = { id, design: r.design, screen: { pass: r.pass, tests: r.tests, objective: r.objective, measures: r.measures, reported: r.reported },
      postTaxIncomePerAdult: inc, goalNetWorthPerHousehold: nw, goalNetWorthByHeadAge: report.netWorth.goalNetWorthByHeadAge,
      p50p80GoalGapByComponent: report.netWorth.p50p80GoalGapByComponent, ownerLossLimits: report.ownerLossMeasures.limits, ms: Date.now() - t0 };
    writeFileSync(`${OUT}/detail-${id}.json`, JSON.stringify(out, null, 1));
    console.log(`detail #${id} written (${out.ms} ms)`);
  }
}
function readdirJsonl() {
  const out = [];
  for (let s = 0; s < 64; s++) for (let n = 1; n <= 64; n++) out.push(...readJsonl(`${OUT}/screen-${s}of${n}.jsonl`));
  return out;
}
await server.close();
