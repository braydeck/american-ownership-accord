// Optimizer for Brayden's distributional goal (2026-10-18): P80 (the 80th-90th percentile) never
// behind current law on income or net worth in any year 1-35, and the largest income gains for the
// eight groups below it (B10-P70, equal population shares), averaged over Years 1-30. Designs must
// also meet the design search's robust conditions. Top income tax rate allowed up to 62%.
// No searched robust design keeps P80's net worth even in Years 5-9 (the Growth Tax dilutes P80's
// stock holdings before AMCF units build up), so the climb is two-stage: while P80's net worth
// falls behind in some year, a move is kept if it raises P80's lowest net-worth gain; once P80 is
// never behind, a move must keep that and raise the gain below P80.
// Three schedule families: two rates (low rate to a threshold, top rate above), the curve, and the
// zero-start curve with no standard deduction (both from scripts/lib/design-search-eval.js). Hill climbing from the best robust designs of both searches,
// moving one or two levers at a time; seeded (42), deterministic.
// Run: node scripts/optimize-below-p80.mjs [iterations=250] [p80NetWorthFloor=0] [recoverBy=1] [shard=0/1] [families=two,curve,zero] [lvtMin=0] [minRise=1.2]; SEEDS=file adds starts
//   → scripts/output/optimize-below-p80[-floor][-recover{Y}][-shard].json
// P80's net-worth gain must be at or above the floor from Year recoverBy on (Brayden, 2026-10-18:
// a dip in Years 5-9 is acceptable if net worth is back to even by Year 10, so floor 0, recoverBy
// 10). shard i/n runs every n-th start, for parallel runs.
import { createServer } from 'vite';
import { writeFileSync, readFileSync } from 'node:fs';

const ITERS = Number(process.argv[2] ?? 250);
const NW_FLOOR = Number(process.argv[3] ?? 0);
const RECOVER_BY = Number(process.argv[4] ?? 1);
const [SHARD, SHARDS] = (process.argv[5] ?? '0/1').split('/').map(Number);
const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const E = await server.ssrLoadModule('/scripts/lib/design-search-eval.js');
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
// Optional long-run condition (2026-10-25): the government becomes a net creditor by this year
// (Brayden: judge designs on 35 years, so NET_CREDITOR_BY=35 runs 35 years). Without it, the optimizer traded the long-run debt path for household gains.
const NET_CREDITOR_BY = process.env.NET_CREDITOR_BY ? Number(process.env.NET_CREDITOR_BY) : null;
// Guard past the scoring window (Brayden, 2026-10-25: score on 35 years, but nothing may break after):
// in a 75-year run, net interest stays below 10% of revenue every year from 35 to 75 and debt/GDP at
// Year 75 is no more than 5 points above Year 35.
const LONGRUN_GUARD = !!process.env.LONGRUN_GUARD;
// Hold prebate indexing at the default rule (Brayden, 2026-10-25: 0.75 rising to 1 between 60% and
// 25% debt) instead of searching it.
const FIX_PREBATE_INDEX = process.env.FIX_PREBATE_INDEX != null ? Number(process.env.FIX_PREBATE_INDEX) : null;
// Hold the health contribution's per-filer exemption fixed (Brayden, 2026-11-06: keep $8,000) instead of searching it.
const FIX_HEALTH_EXEMPT = process.env.FIX_HEALTH_EXEMPT != null ? Number(process.env.FIX_HEALTH_EXEMPT) : null;
// Healthcare Supplement (2026-10-28): HEALTH_PAYMENT=<payment level key in health.js> searches the
// dedicated health contribution as one more lever (it may go to 0) at that provider payment level.
// Starts are the SEEDS and named designs only, each raised to the lowest contribution (1-pt steps)
// at which it passes, since no pre-Supplement design covers the Health Fund unchanged.
const HEALTH_PAYMENT = process.env.HEALTH_PAYMENT ?? null;
// HEALTH_RATE_MAX caps the dedicated contribution (0 = the Fund is paid from the income tax, VAT,
// LVT and carbon mix alone). The contribution's income exemption per filer is searched with it.
const HEALTH_RATE_MAX = Number(process.env.HEALTH_RATE_MAX ?? 0.25);
// BOTTOM_HALF_GUARD (Brayden, 2026-10-30): B10-P40 do no worse in any year 1-35 than under the
// pre-Supplement default, counting coverage gained by the previously uninsured as income.
const BOTTOM_HALF_GUARD = !!process.env.BOTTOM_HALF_GUARD;
const BOTTOM_HALF = ['B10', 'P10', 'P20', 'P30', 'P40'];
// FAMILY_GUARD (Brayden, 2026-12-03): no family type in B10 behind current law in any year from
// Year 1, and none in P10-P40 behind from FAMILY_GUARD_FROM (default 3). Family types, coverage and
// cash layers as in E.familyGrid, the 65+ couple included.
const FAMILY_GUARD = !!process.env.FAMILY_GUARD;
const FAMILY_GUARD_FROM = Number(process.env.FAMILY_GUARD_FROM ?? 3);
function familyShort(des) {
  if (!FAMILY_GUARD) return { max: 0, mean: 0 };
  const g = E.familyGrid(des, BOTTOM_HALF, YEARS_FOR_FAMILY);
  const s = BOTTOM_HALF.flatMap(k => Object.values(g[k]).flatMap(v => v.map((x, i) => (k === 'B10' || YEARS_FOR_FAMILY[i] >= FAMILY_GUARD_FROM) ? Math.max(0, -x) : 0)));
  return { max: Math.max(...s), mean: avg(s) };
}
// Income-tax top-rate bound: 62% with a dedicated health contribution; with health folded into
// the income tax (HEALTH_RATE_MAX=0) the bound rises so the combined cap, not the bound, binds.
const FOLDED = Number(process.env.HEALTH_RATE_MAX ?? 0.25) === 0;
// PROGRAM_PHASE=search: the optimizer chooses how many years SNAP, EITC, CTC, TANF and WIC take to
// phase out (5-15; tried 2026-12-03). A number fixes it.
const PHASE_SEARCH = process.env.PROGRAM_PHASE === 'search';
// PROGRAM_PHASE=split (decided 2026-12-03): the child tax credit ends in Year 1; the EITC and SNAP
// (with TANF and WIC) each get their own phase-out, searched over 5-25 years.
const PHASE_SPLIT = process.env.PROGRAM_PHASE === 'split';
const TOP_MAX = Number(process.env.TOP_MAX ?? (FOLDED ? 0.70 : 0.62));
// The zero family's base rate carries the health money too when it is folded in.
const BASE_RATE_MAX = Number(process.env.BASE_RATE_MAX ?? (FOLDED ? 0.25 : 0.08));
// OBJECTIVE=bottomHalf climbs on the bottom half's (B10-P40) average income gain, Years 1-30, in place
// of the average for all eight groups below P80; every condition is unchanged.
const OBJECTIVE = process.env.OBJECTIVE ?? 'below80';
const climbScore = s => OBJECTIVE === 'bottomHalf' ? s.bottomHalfAvg1to30 : s.objective;
// ZERO_SHAPE_MAX widens how late the zero-start curve may bend (default 3).
const ZERO_SHAPE_MAX = Number(process.env.ZERO_SHAPE_MAX ?? 3);
// FTT_MAX caps the FTT rate in percent (Brayden, 2026-11-05: 0.25%, where the volume response is
// best measured; starts above it are lowered to it).
const FTT_MAX = Number(process.env.FTT_MAX ?? 0.5);
// CARBON_MAX caps the carbon tax ($/ton). 0 since the carbon tax and dividend were dropped (Brayden, 2026-11-30).
const CARBON_MAX = Number(process.env.CARBON_MAX ?? 0);
// TOP_CAP (Brayden, 2026-12-02): a top rate that starts below TOP_CAP_BELOW may not push the combined
// top marginal rate (income tax + 12.4% Social Security + health contribution + the 5.86% average
// state top rate) above TOP_CAP, so early top rates stay near peer countries. 0 turns it off.
const TOP_CAP = Number(process.env.TOP_CAP ?? 0);
// VAT_MAX: the VAT ceiling the search may reach (default 15%, the standing ceiling).
const VAT_MAX = Number(process.env.VAT_MAX ?? 0.15);
const TOP_CAP_BELOW = Number(process.env.TOP_CAP_BELOW ?? 500e3);
const topStartIncome = x => x.fam === 'zero' ? x.zeroEnd * x.zeroEndRatio : x.fam === 'curve' ? x.start * x.endRatio : x.threshold;
const combinedTop = x => x.top + 0.124 + (x.healthRate ?? 0) + 0.0586;
// PEER_CAP (Brayden, 2026-12-03): at every income, as a multiple of the average wage, the combined
// marginal rate may not exceed the highest peer-country all-in rate there (src/lib/peer-cap.js).
const PEER_CAP = !!process.env.PEER_CAP;
const PC = await server.ssrLoadModule('/src/lib/peer-cap.js');
const IT = await server.ssrLoadModule('/src/lib/income-tax.js');
const peerBreach = x => { const d = toDesign(x);
  return PC.peerCapBreach(IT.accordSchedule({ brackets: d.incomeTaxBrackets, floorRate: d.incomeTaxFloorRate }), d.healthContributionRate ?? 0); };
const PEER_TOP = 0.6004; // Belgium, the highest peer top rate
const breaksTopCap = x => (TOP_CAP > 0 && topStartIncome(x) < TOP_CAP_BELOW && combinedTop(x) > TOP_CAP + 1e-9) || (PEER_CAP && peerBreach(x) > 1e-9);
const capBreachSize = x => Math.max(TOP_CAP > 0 && topStartIncome(x) < TOP_CAP_BELOW ? combinedTop(x) - TOP_CAP : 0, PEER_CAP ? peerBreach(x) : 0);
const { makeRng } = await server.ssrLoadModule('/src/lib/prng.js');
const { stableRentFrac, RENT_TAX_DEFAULTS } = await server.ssrLoadModule('/src/lib/rent-taxes.js');
const B = JSON.parse(readFileSync('src/data/design-search.json', 'utf8'));
const C = JSON.parse(readFileSync('src/data/curve-search.json', 'utf8'));
const Z = JSON.parse(readFileSync('src/data/zero-curve-search.json', 'utf8'));
const FAMS = (process.argv[6] ?? 'two,curve,zero').split(',');
// Lowest LVT allowed (Brayden, 2026-10-18: ideally 10% or above). Starts below it are raised to it.
const LVT_MIN = Number(process.argv[7] ?? 0);
// Highest LVT allowed (LVT_MAX env, default 15%); LVT_MAX = LVT_MIN fixes the rate (2026-12-04: 5% vs 10%).
const LVT_MAX = Number(process.env.LVT_MAX ?? 0.15);
const LVT_FIXED = Math.abs(LVT_MAX - LVT_MIN) < 1e-9;
// Narrowest rise allowed for the curve, as end income ÷ start income (Brayden, 2026-10-19: no
// near-jumps like 4148's; 2.5 spreads the rise over at least a 2.5× income range).
const MIN_RISE = Number(process.argv[8] ?? 1.2);
// Optional extra starts in this script's design format (SEEDS=path to a JSON array), e.g. the
// current default, which the searches' robust pool may not contain.
const SEEDS = process.env.SEEDS ? JSON.parse(readFileSync(process.env.SEEDS, 'utf8')) : [];
const rng = makeRng(42);
const normal = () => Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next());

const BELOW = ['B10', 'P10', 'P20', 'P30', 'P40', 'P50', 'P60', 'P70'];
const YEARS = Array.from({ length: 35 }, (_, i) => i + 1);
const YEARS_FOR_FAMILY = YEARS;
const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
const BOUNDS = {
  low: [0.10, 0.25], top: [0.40, TOP_MAX], threshold: [100e3, 400e3], start: [100e3, 300e3], endRatio: [MIN_RISE, 10], shape: [0.33, 1.5],
  baseRate: [0, BASE_RATE_MAX], zeroEnd: [15e3, 150e3], zeroEndRatio: [3, 60], zeroShape: [0.5, ZERO_SHAPE_MAX],
  phaseYears: [5, 15], eitcYears: [5, 25], snapYears: [5, 25], healthRate: [0, HEALTH_RATE_MAX], healthExempt: [0, 80e3], exemptJoint: [30e3, 80e3], vatRate: [0, VAT_MAX], lvtRate: [LVT_MIN, Math.max(LVT_MIN, LVT_MAX)], carbonRate: [0, CARBON_MAX], prebate: [3000, 10000], fttPct: [0, FTT_MAX],
};
const LOG = new Set(['threshold', 'start', 'endRatio', 'shape', 'zeroEnd', 'zeroEndRatio', 'zeroShape']);
const INDEX = { prebateIndex: E.PREBATE_INDEX_OPTIONS, floorIndex: E.FLOOR_INDEX_OPTIONS };
const keysFor = fam => [...(fam === 'two' ? ['low', 'top', 'threshold'] : fam === 'zero' ? ['top', 'baseRate', 'zeroEnd', 'zeroEndRatio', 'zeroShape']
  : ['low', 'top', 'start', 'endRatio', 'shape']), ...(fam === 'zero' ? [] : ['exemptJoint']), 'vatRate', ...(LVT_FIXED ? [] : ['lvtRate']), 'carbonRate', 'prebate', 'fttPct', ...(PHASE_SEARCH ? ['phaseYears'] : []), ...(PHASE_SPLIT ? ['eitcYears', 'snapYears'] : []), ...(FIX_PREBATE_INDEX != null ? [] : ['prebateIndex']), 'floorIndex', ...(HEALTH_PAYMENT && HEALTH_RATE_MAX > 0 ? ['healthRate', ...(FIX_HEALTH_EXEMPT != null ? [] : ['healthExempt'])] : [])];

function schedule(x) {
  if (x.fam === 'two') return [[x.threshold, x.low], [Infinity, x.top]];
  // baseRate (Brayden, 2026-10-18): a rate on the bottom band in place of 0%; no later rate falls below it.
  if (x.fam === 'zero') return E.zeroCurveBrackets({ zeroEnd: x.zeroEnd, end: x.zeroEnd * x.zeroEndRatio, top: x.top, shape: x.zeroShape })
    .map(([t, r]) => [t, Math.max(r, x.baseRate ?? 0)]);
  return E.curveBrackets({ low: x.low, top: x.top, start: x.start, end: x.start * x.endRatio, shape: x.shape });
}
function toDesign(x) {
  const b = schedule(x);
  return {
    // The schedule carries its own base rate, so the engine default's minimum rate is cleared.
    incomeTaxBrackets: b, incomeTaxFloorRate: 0, incomeTaxLow: b[0][1], incomeTaxHigh: b[b.length - 1][1], incomeTaxThreshold: b[b.length - 2][0],
    incomeTaxExemptJoint: x.exemptJoint, incomeTaxExemptSingle: x.exemptJoint / 2, vatRate: x.vatRate, lvtRate: x.lvtRate,
    carbonRate: x.carbonRate, prebatePerCapita: x.prebate, prebateIndex: FIX_PREBATE_INDEX ?? x.prebateIndex, citizenFloorIndex: x.floorIndex,
    fttPct: x.fttPct, stableTaxFrac: stableRentFrac({ ...RENT_TAX_DEFAULTS, fttPct: x.fttPct }),
    ...(PHASE_SPLIT ? { programPhase: { ctc: 0, eitc: Math.round(x.eitcYears ?? 15), snap: Math.round(x.snapYears ?? 15) } } : {}),
    ...(PHASE_SEARCH ? { replacedProgramsPhaseYears: Math.round(x.phaseYears ?? 10) } : process.env.PROGRAM_PHASE ? { replacedProgramsPhaseYears: Number(process.env.PROGRAM_PHASE) } : {}),
    ...(HEALTH_PAYMENT ? { healthContributionRate: Math.min(HEALTH_RATE_MAX, x.healthRate ?? 0), healthContribExempt: FIX_HEALTH_EXEMPT ?? x.healthExempt ?? 0, healthPaymentLevel: HEALTH_PAYMENT } : {}),
  };
}
function fromRecord(d) {
  const shared = { exemptJoint: d.exemptJoint, vatRate: d.vatRate, lvtRate: d.lvtRate, carbonRate: d.carbonRate, prebate: d.prebate,
    fttPct: d.fttPct, prebateIndex: d.prebateIndex, floorIndex: d.floorIndex, from: d.id };
  if (d.zeroCurve) return { fam: 'zero', ...shared, exemptJoint: 0, low: 0, baseRate: d.zeroCurve.baseRate ?? 0, top: d.zeroCurve.top, zeroEnd: d.zeroCurve.zeroEnd,
    zeroEndRatio: d.zeroCurve.end / d.zeroCurve.zeroEnd, zeroShape: d.zeroCurve.shape };
  if (d.curve) return { fam: 'curve', ...shared, low: d.curve.low, top: d.curve.top, start: d.curve.start, endRatio: d.curve.end / d.curve.start, shape: d.curve.shape };
  if (d.brackets.length !== 2) return null;
  return { fam: 'two', ...shared, low: d.brackets[0][1], top: d.brackets[1][1], threshold: d.brackets[0][0] };
}

// GOAL=debt (Brayden, 2026-10-28): the primary goal is debt held at 20-30% of GDP, sustainably, with
// the bottom 80% ahead. A design passes when debt is at or below DEBT_MAX by Year 35 and through
// Year 75 in the base case, and by Year 35 after a Year-5 or Year-12 recession and under low growth,
// with the bottom 80% ahead in each. P80 may be behind by up to P80_TOLERANCE (default $1,000).
// The fiscal-goal and net-creditor years are reported, not required.
// GOAL=trajectory (Brayden, 2026-10-30): judged on Years 1-35 only, on trajectory and interest; the
// 30% debt level is a direction, not a test (2026-11-02). Every case (normal, Year-5 and Year-12
// recessions, low growth): debt lower at
// Year 35 than Year 10, Year-35 debt no more than DRIFT_MAX points above its Year 20-35 low, net
// interest under 10% of revenue in Years 26-35, and real net interest under
// INT_GDP_MAX % of GDP from Year 20 (Furman and Summers 2020; real = net interest less inflation
// times the year-start debt, Brayden 2026-11-02). Fiscal room beyond these goes to household gains.
const GOAL_TRAJ = process.env.GOAL === 'trajectory';
// Interest may top 10% of revenue during a shock; the end state counts (Brayden, 2026-11-02): it
// must be under 10% in each of the last INT_REV_END_YEARS years of the window.
// DEBT_TARGET: optional normal-growth Year-35 debt ceiling, for tracing gains against debt.
const DEBT_TARGET = +(process.env.DEBT_TARGET ?? 0);
const DRIFT_MAX = 3, INT_REV_END_YEARS = 10, INT_GDP_MAX = 2;
const realInterestGdp = rows => rows.map((r, i) => i === 0 ? r.interest / r.nominalGdp * 100
  : (r.interest - (r.priceLevel / rows[i - 1].priceLevel - 1) * rows[i - 1].grossDebt) / r.nominalGdp * 100);
function trajMiss(des) {
  let miss = 0;
  const cases = [{}, ...STRESS_CASES].map(d => {
    const rows = F.runFiscalSimulation({ ...F.BASE_PARAMS, ...des, ...d }, 35).rows;
    const d35 = rows[34].debtToGdp;
    if (DEBT_TARGET && !Object.keys(d).length) miss += Math.max(0, d35 - DEBT_TARGET);
    miss += Math.max(0, d35 - rows[9].debtToGdp + 0.1);
    miss += Math.max(0, d35 - Math.min(...rows.slice(19).map(r => r.debtToGdp)) - DRIFT_MAX);
    miss += rows.slice(35 - INT_REV_END_YEARS).filter(r => r.intToRev >= 10).length;
    // Interest's share of revenue keeps falling (Brayden, 2026-11-03): Year 35 below Years 10 and 20.
    miss += Math.max(0, rows[34].intToRev - rows[9].intToRev + 0.1) + Math.max(0, rows[34].intToRev - rows[19].intToRev + 0.1);
    miss += realInterestGdp(rows).slice(19).reduce((t, v) => t + Math.max(0, v - INT_GDP_MAX), 0);
    const pass = Object.keys(d).length ? E.evaluate({ ...des, ...d }).bottom80Pass : true;
    if (!pass) miss += 10;
    return { d35, maxIntOutlays: Math.max(...rows.map(r => r.interest / r.totalOutlays * 100)), intOutlays35: rows[34].interest / rows[34].totalOutlays * 100, intGdp35: rows[34].interest / rows[34].nominalGdp * 100, realIntGdpMax20: Math.max(...realInterestGdp(rows).slice(19)) };
  });
  return { miss, cases };
}
// GOAL=literature (Brayden, 2026-11-13; replaces the interest-share tests): fiscal tests from the debt
// sustainability literature, judged over the 35-year scoring window (Brayden, 2026-11-29, dropped the
// Year 50-75 guard). Every case: debt/GDP falls (Year 35 below Year 10; Blanchard 2019 and 2023, IMF
// 2021 sovereign risk and debt sustainability framework) and Year 30 below Year 25 (Brayden, 2026-11-29),
// never exceeds DEBT_CEILING % of GDP in Years
// 1-35 (default 100, about the Year-1 level and where the engine's interest-rate premium starts; 0
// turns it off), and real net interest stays under INT_GDP_MAX % of GDP in Years 20-35 (Furman and
// Summers 2020). In the recession cases debt may rise past the ceiling and is judged on falling
// from its post-shock peak by Year 35 (Brayden, 2026-11-30). Interest's share of revenue is reported, not tested. DEBT_TARGET, if set, still caps
// normal-growth Year-35 debt.
const GOAL_LIT = process.env.GOAL === 'literature';
const DEBT_CEILING = +(process.env.DEBT_CEILING ?? 100);
function litMiss(des) {
  let miss = 0;
  const cases = [{}, ...STRESS_CASES].map(d => {
    const rows = F.runFiscalSimulation({ ...F.BASE_PARAMS, ...des, ...d }, 35).rows;
    const dy = y => rows[y - 1].debtToGdp;
    const maxDebt = Math.max(...rows.map(r => r.debtToGdp));
    if (DEBT_TARGET && !Object.keys(d).length) miss += Math.max(0, dy(35) - DEBT_TARGET);
    // Recessions may raise debt, past the ceiling too (Brayden, 2026-11-30): a recession case must
    // bring Year-35 debt below its peak after the shock, in place of below Year 10.
    const shock = d.recessionYear;
    const anchor = shock ? Math.max(...rows.slice(shock - 1).map(r => r.debtToGdp)) : dy(10);
    miss += Math.max(0, dy(35) - anchor + 0.1) + Math.max(0, dy(30) - dy(25) + 0.1);
    if (DEBT_CEILING && !shock) miss += Math.max(0, maxDebt - DEBT_CEILING);
    const realInt = realInterestGdp(rows).slice(19);
    miss += realInt.reduce((t, v) => t + Math.max(0, v - INT_GDP_MAX), 0);
    const pass = Object.keys(d).length ? E.evaluate({ ...des, ...d }).bottom80Pass : true;
    if (!pass) miss += 10;
    return { d35: dy(35), maxDebt, intToRev35: rows[34].intToRev, intGdp35: rows[34].interest / rows[34].nominalGdp * 100, realIntGdpMax20: Math.max(...realInt) };
  });
  // Floating-point residue (a design that meets a 0.1-point margin exactly can miss by 1e-15) is not a miss.
  return { miss: miss > 1e-9 ? miss : 0, cases };
}
const GOAL_DEBT = process.env.GOAL === 'debt' || GOAL_TRAJ || GOAL_LIT;
const DEBT_MAX = 30;
const P80_TOLERANCE = Number(process.env.P80_TOLERANCE ?? 1000);
// P80 net-worth guard; P80_NW_TOLERANCE=off drops it and keeps only the P80 income guard.
const P80_NW_TOLERANCE = process.env.P80_NW_TOLERANCE === 'off' ? Infinity : Number(process.env.P80_NW_TOLERANCE ?? P80_TOLERANCE);
const STRESS = [{ recessionYear: 5 }, { recessionYear: 12 }, { growthCase: 'low' }];
const STRESS_CASES = STRESS;
const PRE_SUPPLEMENT = BOTTOM_HALF_GUARD ? E.gainsTable({ healthSupplementOn: false }, BOTTOM_HALF, YEARS) : null;
// Largest shortfall of B10-P40 against the pre-Supplement default in any year, and its average.
function bottomHalfShort(g) {
  if (!PRE_SUPPLEMENT) return { max: 0, mean: 0 };
  const s = BOTTOM_HALF.flatMap(k => g[k].map((v, i) => Math.max(0, PRE_SUPPLEMENT[k][i].income - v.income)));
  return { max: Math.max(...s), mean: avg(s) };
}
const debtAt = (des, years) => F.runFiscalSimulation({ ...F.BASE_PARAMS, ...des }, years).rows;
function debtMiss(des) {
  const lr = debtAt(des, 75);
  let miss = Math.max(0, lr[34].debtToGdp - DEBT_MAX) + Math.max(0, Math.max(...lr.slice(34).map(r => r.debtToGdp)) - DEBT_MAX)
    + lr.slice(34).filter(r => r.intToRev >= 10).length;
  const stress = STRESS.map(d => ({ d35: debtAt({ ...des, ...d }, 35)[34].debtToGdp, pass: E.evaluate({ ...des, ...d }).bottom80Pass }));
  for (const t of stress) miss += Math.max(0, t.d35 - DEBT_MAX) + (t.pass ? 0 : 10);
  return { miss, lr, stress };
}
function scoreDebtGoal(x) {
  const des = toDesign(x);
  const r = E.evaluate(des);
  if (!(r.bottom80Pass && r.minIncomeGain >= 1000 && r.minNwGain >= 1000)) return null;
  const g = E.gainsTable(des, [...BELOW, 'P80'], YEARS);
  const p80IncMin = Math.min(...g.P80.map(v => v.income));
  const p80NwMin = Math.min(...g.P80.slice(RECOVER_BY - 1).map(v => v.netWorth));
  if (p80IncMin < -P80_TOLERANCE || p80NwMin < -P80_NW_TOLERANCE) return null;
  if (bottomHalfShort(g).max > 0) return null;
  if (familyShort(des).max > 0) return null;
  if (GOAL_TRAJ || GOAL_LIT) {
    const t = GOAL_LIT ? litMiss(des) : trajMiss(des);
    if (t.miss > 0) return null;
    const below = BELOW.map(k => g[k].map(v => v.income));
    return {
      objective: Math.round(avg(below.map(s => avg(s.slice(0, 30))))),
      belowAvg1to10: Math.round(avg(below.map(s => avg(s.slice(0, 10))))),
      bottomHalfAvg1to30: Math.round(avg(below.slice(0, 5).map(s => avg(s.slice(0, 30))))),
      byGroupAvg1to30: Object.fromEntries(BELOW.map((k, i) => [k, Math.round(avg(below[i].slice(0, 30)))])),
      p80MinIncome: Math.round(p80IncMin), p80MinNetWorth: Math.round(p80NwMin), p80NeverBehind: true,
      bottomHalfVsPreSupplementMin: PRE_SUPPLEMENT ? Math.round(Math.min(...BOTTOM_HALF.flatMap(k => g[k].map((v, i) => v.income - PRE_SUPPLEMENT[k][i].income)))) : null,
      cases: Object.fromEntries(['base', 'rec5', 'rec12', 'low'].map((n, i) => [n, Object.fromEntries(Object.entries(t.cases[i]).map(([k, v]) => [k, +v.toFixed(1)]))])),
      incomeGiniY30: r.incomeGiniY30, nwGiniY30: r.nwGiniY30, laborLevelY10: r.laborLevelY10,
    };
  }
  const { miss, lr, stress } = debtMiss(des);
  if (miss > 0) return null;
  const below = BELOW.map(k => g[k].map(v => v.income));
  const m = F.runFiscalSimulation({ ...F.BASE_PARAMS, ...des }, 75).milestones;
  return {
    objective: Math.round(avg(below.map(s => avg(s.slice(0, 30))))),
    belowAvg1to10: Math.round(avg(below.map(s => avg(s.slice(0, 10))))),
    bottomHalfAvg1to30: Math.round(avg(below.slice(0, 5).map(s => avg(s.slice(0, 30))))),
    byGroupAvg1to30: Object.fromEntries(BELOW.map((k, i) => [k, Math.round(avg(below[i].slice(0, 30)))])),
    p80MinIncome: Math.round(p80IncMin), p80MinNetWorth: Math.round(p80NwMin), p80NeverBehind: true,
    p80AvgIncome1to10: Math.round(avg(g.P80.slice(0, 10).map(v => v.income))),
    bottomHalfVsPreSupplementMin: PRE_SUPPLEMENT ? Math.round(Math.min(...BOTTOM_HALF.flatMap(k => g[k].map((v, i) => v.income - PRE_SUPPLEMENT[k][i].income)))) : null,
    debtPath: [10, 20, 30, 35, 50, 75].map(y => [y, lr[y - 1].debtToGdp]), stressDebt35: stress.map(t => t.d35),
    fiscalGoalYear: r.fiscalGoalYear, netCreditorYear: m.netCreditorYear, debtFloorYear: m.debtFloorYear,
    incomeGiniY30: r.incomeGiniY30, nwGiniY30: r.nwGiniY30, laborLevelY10: r.laborLevelY10,
  };
}

// null when the design fails a condition; otherwise its scores.
function score(x) {
  if (breaksTopCap(x)) return null;
  if (GOAL_DEBT) return scoreDebtGoal(x);
  const des = toDesign(x);
  const r = E.evaluate(des);
  if (!(r.bottom80Pass && r.fiscalGoalYear != null && r.fiscalGoalYear <= 10 && r.minIncomeGain >= 1000 && r.minNwGain >= 1000)) return null;
  const g = E.gainsTable(des, [...BELOW, 'P80'], YEARS);
  const p80IncMin = Math.min(...g.P80.map(v => v.income));
  const p80NwMin = Math.min(...g.P80.slice(RECOVER_BY - 1).map(v => v.netWorth));
  if (p80IncMin < 0) return null;
  const rec5 = E.evaluate({ ...des, recessionYear: 5 });
  if (!(rec5.fiscalGoalYear != null && rec5.fiscalGoalYear <= 16 && rec5.bottom80Pass)) return null; // Year 16 accepted 2026-10-23 with the grant bridge
  const rec12 = E.evaluate({ ...des, recessionYear: 12 });
  if (!(rec12.fiscalGoalYear != null && rec12.fiscalGoalYear <= 22 && rec12.bottom80Pass)) return null;
  const low = E.evaluate({ ...des, growthCase: 'low' });
  if (!(low.fiscalGoalYear != null && low.fiscalGoalYear <= 20 && low.bottom80Pass)) return null;
  if (LONGRUN_GUARD) {
    const lr = F.runFiscalSimulation({ ...F.BASE_PARAMS, ...des }, 75).rows;
    if (lr.slice(34).some(r => r.intToRev >= 10) || lr[74].debtToGdp > lr[34].debtToGdp + 5) return null;
  }
  let netCreditorYear = null;
  if (NET_CREDITOR_BY) {
    netCreditorYear = F.runFiscalSimulation({ ...F.BASE_PARAMS, ...des }, Math.max(35, NET_CREDITOR_BY)).milestones.netCreditorYear;
    if (!(netCreditorYear != null && netCreditorYear <= NET_CREDITOR_BY)) return null;
  }
  const below = BELOW.map(k => g[k].map(v => v.income));
  return {
    objective: Math.round(avg(below.map(s => avg(s.slice(0, 30))))),
    belowAvg1to10: Math.round(avg(below.map(s => avg(s.slice(0, 10))))),
    bottomHalfAvg1to30: Math.round(avg(below.slice(0, 5).map(s => avg(s.slice(0, 30))))),
    byGroupAvg1to30: Object.fromEntries(BELOW.map((k, i) => [k, Math.round(avg(below[i].slice(0, 30)))])),
    p80MinIncome: Math.round(p80IncMin), p80MinNetWorth: Math.round(p80NwMin), p80LowestNetWorthAnyYear: Math.round(Math.min(...g.P80.map(v => v.netWorth))), p80NeverBehind: p80NwMin >= NW_FLOOR,
    p80NetWorth: [1, 3, 5, 7, 10, 20, 30].map(y => [y, Math.round(g.P80[y - 1].netWorth)]),
    p80AvgIncome1to10: Math.round(avg(g.P80.slice(0, 10).map(v => v.income))),
    netCreditorYear, fiscalGoalYear: r.fiscalGoalYear, goalRecession5: rec5.fiscalGoalYear, goalRecession12: rec12.fiscalGoalYear, goalLowGrowth: low.fiscalGoalYear,
    incomeGiniY30: r.incomeGiniY30, nwGiniY30: r.nwGiniY30, laborLevelY10: r.laborLevelY10,
  };
}

function mutate(x) {
  const y = { ...x };
  const keys = keysFor(x.fam);
  const n = rng.next() < 0.6 ? 1 : 2;
  for (let i = 0; i < n; i++) {
    const k = keys[Math.floor(rng.next() * keys.length)];
    if (INDEX[k]) { const opts = INDEX[k], j = opts.indexOf(y[k]); y[k] = opts[Math.max(0, Math.min(opts.length - 1, j + (rng.next() < 0.5 ? -1 : 1)))]; continue; }
    const [a, b] = BOUNDS[k];
    if (LOG.has(k)) y[k] = Math.min(b, Math.max(a, y[k] * Math.exp(0.15 * normal())));
    else y[k] = Math.min(b, Math.max(a, y[k] + 0.08 * (b - a) * normal()));
  }
  if (y.healthRate != null) y.healthRate = +y.healthRate.toFixed(4);
  if (y.healthExempt != null) y.healthExempt = Math.round(y.healthExempt / 1000) * 1000;
  if (y.baseRate != null) y.baseRate = +y.baseRate.toFixed(3);
  if (y.zeroEnd) { y.zeroEnd = Math.round(y.zeroEnd / 1e3) * 1e3; y.zeroShape = +y.zeroShape.toFixed(3); y.zeroEndRatio = +y.zeroEndRatio.toFixed(3); }
  y.low = +y.low.toFixed(4); y.top = +y.top.toFixed(4); y.vatRate = +y.vatRate.toFixed(4); y.lvtRate = +y.lvtRate.toFixed(4); y.fttPct = +y.fttPct.toFixed(3);
  y.carbonRate = Math.round(y.carbonRate); y.prebate = Math.round(y.prebate / 50) * 50; y.exemptJoint = Math.round(y.exemptJoint / 1000) * 1000;
  if (y.threshold) y.threshold = Math.round(y.threshold / 5e3) * 5e3;
  if (y.start) { y.start = Math.round(y.start / 5e3) * 5e3; y.shape = +y.shape.toFixed(3); y.endRatio = +y.endRatio.toFixed(3); }
  if (y.fam !== 'zero' && y.low >= y.top) return x;
  return y;
}

const better = (s, c) => s.p80NeverBehind && !c.p80NeverBehind ? true
  : s.p80NeverBehind && c.p80NeverBehind ? climbScore(s) > climbScore(c)
  : !s.p80NeverBehind && !c.p80NeverBehind ? s.p80MinNetWorth > c.p80MinNetWorth : false;

// Starts per family: the 5 robust designs with the highest P80 net-worth floor and the 3 with the
// largest gain below P80, plus the named designs (4148, 1976, 14007, 13610, 21877) when their family runs.
const pool = [...[...B.passing, ...C.passing, ...Z.passing].filter(d => d.robust).map(d => fromRecord(d)).filter(Boolean), ...SEEDS]
  .filter(x => FAMS.includes(x.fam))
  .map(x => PHASE_SEARCH && x.phaseYears == null ? { ...x, phaseYears: 10 } : x)
  .map(x => PHASE_SPLIT && x.eitcYears == null ? { ...x, eitcYears: 15, snapYears: 15 } : x)
  // Folded runs: a seed's health rate moves onto its income-tax schedule, so it keeps the revenue.
  .map(x => FOLDED && (x.healthRate ?? 0) > 0 ? { ...x, top: x.top + x.healthRate, ...(x.fam === 'zero' ? { baseRate: Math.min(BASE_RATE_MAX, (x.baseRate ?? 0) + x.healthRate) } : { low: Math.min(0.25, x.low + x.healthRate) }) } : x)
  .map(x => breaksTopCap(x) ? { ...x, top: +((PEER_CAP ? PEER_TOP : TOP_CAP) - 0.124 - (x.healthRate ?? 0) - 0.0586).toFixed(4) } : x).map(x => ({ ...x, lvtRate: Math.min(Math.max(LVT_MIN, LVT_MAX), Math.max(x.lvtRate, LVT_MIN)), fttPct: Math.min(x.fttPct, FTT_MAX), vatRate: Math.min(x.vatRate, VAT_MAX), carbonRate: Math.min(x.carbonRate ?? 0, CARBON_MAX), ...(x.endRatio ? { endRatio: Math.max(x.endRatio, MIN_RISE) } : {}) }));
const NAMED_IDS = [4148, 1976, 14007, 13610, 21877];
function withLowestPassingRate(x) {
  for (let r = 0; r <= HEALTH_RATE_MAX + 1e-9; r += 0.01) {
    const y = { ...x, healthRate: +r.toFixed(2) }, s = score(y);
    if (s) return { x: y, s };
  }
  return { x, s: null };
}
// When no contribution rate alone makes a start pass, climb on how far it misses the conditions
// (fiscal goal by Year 10, bottom 80% and P80 ahead on income) until it passes or iterations run out.
function violation(x) {
  const des = toDesign(x), r = E.evaluate(des);
  const p80g = E.gainsTable(des, ['P80'], YEARS).P80;
  const p80 = Math.min(...p80g.map(v => v.income));
  if (GOAL_DEBT) {
    const bh = bottomHalfShort(E.gainsTable(des, BOTTOM_HALF, YEARS));
    const p80Nw = Math.min(...p80g.slice(RECOVER_BY - 1).map(v => v.netWorth));
    const dist = Math.max(0, 1000 - r.minIncomeGain) / 2000 + Math.max(0, 1000 - r.minNwGain) / 2000 + Math.max(0, -P80_TOLERANCE - p80) / 2000
      + Math.max(0, -P80_NW_TOLERANCE - p80Nw) / 2000
      + (bh.max + 10 * bh.mean) / 2000 + ((fs => (fs.max + 10 * fs.mean) / 2000)(familyShort(des))) + (breaksTopCap(x) ? 1 + 20 * capBreachSize(x) : 0);
    // The fiscal miss counts while household conditions still fail, so the climb cannot pass them by
    // cutting revenue (2026-12-03: without it, repair reached Year-35 debt of 767% of GDP).
    const fm = (GOAL_LIT ? litMiss(des) : GOAL_TRAJ ? trajMiss(des) : debtMiss(des)).miss;
    return dist > 0 ? dist + 50 + fm / 20 : fm / 10;
  }
  const miss = (e, by) => e.fiscalGoalYear == null ? 30 + e.debtToGdpY30 / 10 : Math.max(0, e.fiscalGoalYear - by);
  const base = miss(r, 10) + Math.max(0, 1000 - r.minIncomeGain) / 2000 + Math.max(0, 1000 - r.minNwGain) / 2000 + Math.max(0, -p80) / 2000;
  if (base > 0 || process.env.REPAIR_STRESS == null) return base;
  // Stress conditions, once the base case passes: recessions, low growth, and the long-run debt path.
  const shocks = [[{ recessionYear: 5 }, 16], [{ recessionYear: 12 }, 22], [{ growthCase: 'low' }, 20]]
    .reduce((t, [d, by]) => { const e = E.evaluate({ ...des, ...d }); return t + miss(e, by) + (e.bottom80Pass ? 0 : 5); }, 0);
  const debt35 = F.runFiscalSimulation({ ...F.BASE_PARAMS, ...des }, 35).rows[34].debtToGdp;
  return shocks + Math.max(0, debt35 - 25) / 5;
}
function repair(x) {
  let cur = { x, v: violation(x) };
  for (let i = 0; i < ITERS && cur.v > 0; i++) {
    const y = mutate(cur.x);
    if (y === cur.x) continue;
    const v = violation(y);
    if (v < cur.v) { cur = { x: y, v }; console.log(`repair ${x.from} ${i}: violation ${v.toFixed(2)} health ${y.healthRate}`); }
  }
  const s = cur.v === 0 ? score(cur.x) : null;
  return { x: cur.x, s, v: cur.v };
}
const healthStarts = HEALTH_PAYMENT ? pool.filter(x => SEEDS.some(sd => sd.from === x.from) || NAMED_IDS.includes(x.from)) : [];
// DIAG='<design JSON from the log>' prints how far that design misses each condition, then exits.
if (process.env.DIAG) {
  const x = JSON.parse(process.env.DIAG), des = toDesign(x), r = E.evaluate(des);
  const g = E.gainsTable(des, [...BELOW, 'P80'], YEARS);
  const fam = E.familyGrid(des, BOTTOM_HALF, YEARS);
  const famMiss = Object.entries(fam).flatMap(([k, t]) => Object.entries(t).flatMap(([n, v]) => v.map((z, i) => [k, n, i + 1, z])))
    .filter(([k, , y, z]) => z < 0 && (k === 'B10' || y >= FAMILY_GUARD_FROM));
  console.log(JSON.stringify({
    minIncomeGain: r.minIncomeGain, minNwGain: r.minNwGain,
    p80MinIncome: Math.round(Math.min(...g.P80.map(v => v.income))),
    bottomHalfShort: bottomHalfShort(g), familyMisses: famMiss.length,
    worstFamily: famMiss.sort((a, b) => a[3] - b[3]).slice(0, 6).map(([k, n, y, z]) => `${k} ${n} Y${y} ${Math.round(z)}`),
    capBreach: breaksTopCap(x) ? capBreachSize(x) : 0,
    fiscal: GOAL_LIT ? litMiss(des) : null,
  }, null, 1));
  await server.close(); process.exit(0);
}
const scored = HEALTH_PAYMENT
  ? healthStarts.map(withLowestPassingRate).map((o, i) => o.s ? o : repair({ ...healthStarts[i], healthRate: Math.min(HEALTH_RATE_MAX, healthStarts[i].healthRate ?? 0.12), healthExempt: healthStarts[i].healthExempt ?? 0 }))
    .map(o => { if (!o.s) console.log(`no passing design from ${o.x.from}: violation ${o.v?.toFixed(2)} ${JSON.stringify(o.x)}`); return o; }).filter(o => o.s)
  : pool.map(x => ({ x, s: score(x) })).filter(o => o.s);
const starts = [];
for (const fam of FAMS) {
  const f = scored.filter(o => o.x.fam === fam);
  for (const o of [...[...f].sort((a, b) => b.s.p80MinNetWorth - a.s.p80MinNetWorth).slice(0, 5), ...[...f].sort((a, b) => b.s.objective - a.s.objective).slice(0, 3)])
    if (!starts.includes(o)) starts.push(o);
}
const NAMED_STARTS = [...(FAMS.includes('two') ? [4148, 1976, 14007] : []), ...(FAMS.includes('curve') ? [13610] : []), ...(FAMS.includes('zero') ? [21877] : [])];
for (const sd of SEEDS) { const o = scored.find(o => o.x.from === sd.from && o.x.zeroEnd === sd.zeroEnd && o.x.top === sd.top); if (o && !starts.includes(o)) starts.push(o); }
for (const id of NAMED_STARTS) if (!starts.some(o => o.x.from === id)) { const o = scored.find(o => o.x.from === id); if (o) starts.push(o); }
console.log(`robust designs ${pool.length}, meet P80 condition ${scored.length}, starts ${starts.length}`);

const results = [];
for (const st of starts.filter((_, i) => i % SHARDS === SHARD)) {
  let cur = st;
  for (let i = 0; i < ITERS; i++) {
    const x = mutate(cur.x);
    if (x === cur.x) continue;
    const s = score(x);
    if (s && better(s, cur.s)) cur = { x, s };
  }
  results.push({ start: st.x.from, startObjective: st.s.objective, ...cur.x, brackets: schedule(cur.x).map(([t, r]) => [t === Infinity ? null : Math.round(t), r]), ...cur.s });
  console.log(`from ${st.x.from} (${st.x.fam}): ${st.s.objective} → ${cur.s.objective} | P80 min inc ${cur.s.p80MinIncome} nw ${cur.s.p80MinNetWorth} | goal ${cur.s.fiscalGoalYear} | health ${cur.x.healthRate ?? '-'} | Gini ${cur.s.incomeGiniY30} ${cur.s.nwGiniY30}`);
}
results.sort((a, b) => (b.p80NeverBehind - a.p80NeverBehind) || (b.p80NeverBehind ? climbScore(b) - climbScore(a) : b.p80MinNetWorth - a.p80MinNetWorth));
writeFileSync(`scripts/output/optimize-below-p80${NW_FLOOR ? `-${-NW_FLOOR}` : ''}${RECOVER_BY > 1 ? `-recover${RECOVER_BY}` : ''}${process.argv[6] ? `-${FAMS.join('-')}` : ''}${LVT_MIN ? `-lvt${Math.round(LVT_MIN * 100)}` : ''}${LVT_MAX < 0.15 ? `-lvtmax${Math.round(LVT_MAX * 1000) / 10}` : ''}${MIN_RISE > 1.2 ? `-rise${MIN_RISE}` : ''}${NET_CREDITOR_BY ? `-nc${NET_CREDITOR_BY}` : ''}${LONGRUN_GUARD ? '-guard' : ''}${FIX_PREBATE_INDEX != null ? `-pi${FIX_PREBATE_INDEX}` : ''}${FIX_HEALTH_EXEMPT != null ? `-hx${FIX_HEALTH_EXEMPT}` : ''}${HEALTH_PAYMENT ? `-health-${HEALTH_PAYMENT}` : ''}${GOAL_LIT ? `-literature35r${DEBT_CEILING ? `-ceil${DEBT_CEILING}` : '-noceil'}${DEBT_TARGET ? `-debt${DEBT_TARGET}` : ''}` : GOAL_TRAJ ? `-trajectory${DEBT_TARGET ? `-debt${DEBT_TARGET}` : ''}` : GOAL_DEBT ? '-debtgoal' : ''}${HEALTH_RATE_MAX < 0.25 ? `-rate${HEALTH_RATE_MAX}` : ''}${BOTTOM_HALF_GUARD ? '-bhguard' : ''}${FAMILY_GUARD ? `-famguard${FAMILY_GUARD_FROM}` : ''}${P80_TOLERANCE !== 1000 ? `-p80tol${P80_TOLERANCE}` : ''}${P80_NW_TOLERANCE !== P80_TOLERANCE ? `-p80nw${P80_NW_TOLERANCE === Infinity ? 'off' : P80_NW_TOLERANCE}` : ''}${OBJECTIVE !== 'below80' ? `-obj${OBJECTIVE}` : ''}${ZERO_SHAPE_MAX !== 3 ? `-zshape${ZERO_SHAPE_MAX}` : ''}${FTT_MAX !== 0.5 ? `-ftt${FTT_MAX}` : ''}${TOP_CAP ? `-cap${TOP_CAP}${TOP_CAP_BELOW !== 500e3 ? `-below${TOP_CAP_BELOW >= 1e12 ? 'all' : TOP_CAP_BELOW}` : ''}` : ''}${PEER_CAP ? '-peercap' : ''}${process.env.PROGRAM_PHASE ? `-phase${process.env.PROGRAM_PHASE}` : ''}${VAT_MAX !== 0.15 ? `-vat${VAT_MAX}` : ''}${SHARDS > 1 ? `-${SHARD}` : ''}.json`, JSON.stringify(results, null, 1));
for (const r of results.slice(0, 6)) console.log(JSON.stringify(r));
await server.close();
