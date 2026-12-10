// Marginal individual income tax (two-rate by default, any number of brackets for the design search), computed bottom-up from the IRS-SOI
// income distribution in brackets.js. Replaces the legacy flat `nomGdp * 0.078`
// black box with an explicit, tunable structure: a standard deduction (single/joint,
// blended per bracket by the joint-filer fraction), a lower marginal rate up to a
// threshold, and an upper rate above it. The deduction comes off the bottom, so income
// above the threshold is taxed at the upper rate in full (standard marginal structure).
//
// Within-bracket spread: each bracket's filers are spread over its income range as
// POINTS_PER_BRACKET equal-weight income levels (bracketPoints), so a threshold or a rising
// rate inside a bracket taxes the filers above it. Bounded brackets use a truncated exponential
// density fitted to the bracket mean; the open top bracket uses a Pareto tail fitted to its mean.
//
// Behavioral response: reported income above ETI_TOP_INCOME ($200K, about the top 6% of filers)
// shrinks to z = agi × f, f = ((1 − m_new − state) / (1 − m_currentLaw − state − Medicare)) ^ etiTop,
// and the schedule, Social Security and health contribution are re-run on z (Saez, Slemrod and
// Giertz 2012, eq. 3; decided 2026-12-02, red-team 3.9). m_new is the Accord's marginal income tax
// rate plus Social Security and the health contribution; the average state top rate sits on both
// sides (Diamond and Saez 2011, n. 3) and Medicare's 3.8% on the current-law side only, since the
// health contribution replaces it. The income drop is returned as lostIncome; the engine treats part
// of it as postponed and taxes it later. Below $200K the damping factor scales the tax (etiMid, 0).
// m_currentLaw is today's ordinary rate for all income unless gainsBaselineCL is set, in which case
// the gains share of income (cgShare) responds from today's gains rate (20% + 3.8%) instead.
//
// Sources: AGI, filer counts, and joint-filer share (jFrac) per bracket from brackets.js
// (IRS SOI, updated June 2026).

import { BRACKETS } from '@/lib/brackets';
import SOI_BRACKETS from '@/lib/macro/soi-brackets.json';

// Year-1 nominal GDP the BRACKETS AGI snapshot is anchored to. The fiscal engine scales
// year-1 revenue by nominalGdp/INCOME_REF_GDP so income tax grows with the economy
// (progressivity/thresholds held fixed in nominal terms — see lvtRevForFiscal precedent).
export const INCOME_REF_GDP = 28e12;

export const TOTAL_AGI = BRACKETS.reduce((s, b) => s + b.agi, 0); // ≈ $13.55T

export const STATE_TOP_RATE = 0.0586;   // average state top rate (Diamond and Saez 2011, n. 3)
export const MEDICARE_CL_TOP = 0.038;   // current-law Medicare on top incomes (2.9% + 0.9%, or the 3.8% NIIT)

// Shares of AGI by BRACKETS row, IRS SOI 2022 Table 1.4 (all returns; SOI classes mapped to the
// nearest rows). Wages include Schedule C and farm net income, which already pay self-employment
// tax. Market capital income is taxable interest, ordinary dividends, capital gains (distributions,
// net gains and property sales), rent and royalties, partnership, S-corporation and estate and trust
// income, net of losses. The rest (pensions, IRA withdrawals, taxable Social Security, unemployment
// and other) owes no Social Security contribution below the cap (decided 2026-12-02).
export const WAGE_SHARE = [0.937, 0.848, 0.845, 0.861, 0.852, 0.806, 0.771, 0.757, 0.757, 0.727, 0.614, 0.468, 0.345, 0.278, 0.151];
export const MARKET_CAPITAL_SHARE = [0.036, 0.031, 0.025, 0.023, 0.021, 0.031, 0.039, 0.064, 0.064, 0.159, 0.332, 0.498, 0.625, 0.697, 0.833];
// Filing-status mix by BRACKETS row, IRS SOI 2022 Table 1.2 (returns by size of AGI and marital
// status; same class mapping as WAGE_SHARE). Joint includes surviving spouses; the rest of each row
// (single and married filing separately) uses the single schedule.
export const JOINT_SHARE = [0.107, 0.1, 0.129, 0.168, 0.204, 0.299, 0.483, 0.7, 0.7, 0.82, 0.841, 0.842, 0.821, 0.814, 0.792];
// Social Security benefits left out of AGI (total minus taxable benefits) per filer, by BRACKETS
// row, IRS SOI 2022 Table 1.4 ($871.3B total, $458.5B taxable on returns; 2022 dollars), scaled to the
// model's AGI. The health contribution reaches all benefits at every age (decided 2026-12-03); the
// AGI base the engine uses holds only the taxable part. Benefits of people who file no return
// (about $370B) are not added.
const SOI_AGI_2022 = 14.834e12;
const UNTAXED_SS_2022 = [5270, 4372, 3896, 2790, 2064, 1664, 1271, 1196, 1196, 1114, 1122, 1196, 1300, 1335, 1426];
export const UNTAXED_SS_PER_FILER = UNTAXED_SS_2022.map(v => v * BRACKETS.reduce((a, b) => a + b.agi, 0) / SOI_AGI_2022);
export const HOH_SHARE   = [0.069, 0.175, 0.218, 0.214, 0.185, 0.146, 0.104, 0.058, 0.058, 0.028, 0.027, 0.025, 0.024, 0.024, 0.025];

// Defaults for the two-bracket structure.
export const INCOME_TAX_DEFAULTS = {
  lowRate:      0.25,      // marginal rate on taxable income up to the threshold
  highRate:     0.50,      // marginal rate on taxable income above the threshold
  threshold:    1_000_000, // $ income where the high rate kicks in
  exemptSingle: 30_000,    // $ standard deduction for single filers
  exemptJoint:  60_000,    // $ standard deduction for joint filers
  // Elasticity of taxable income with respect to the net-of-tax MARGINAL rate (income tax plus
  // the Social Security contribution above the cap). Below the top rate the real labor response
  // is carried by the engine's labor-supply growth channel, so etiMid is 0 to avoid counting it
  // twice; etiTop covers reporting and avoidance at the top.
  etiMid:       0,
  etiTop:       0.15,      // 0.15 Accord (gains unified, realization backstops) / 0.30 conventional
};

// Income bounds of the BRACKETS rows, in order.
const BRACKET_BOUNDS = [[0, 10e3], [10e3, 15e3], [15e3, 25e3], [25e3, 40e3], [40e3, 55e3], [55e3, 75e3],
  [75e3, 100e3], [100e3, 150e3], [150e3, 200e3], [200e3, 500e3], [500e3, 1e6], [1e6, 2e6], [2e6, 5e6],
  [5e6, 15e6], [15e6, Infinity]];
export const POINTS_PER_BRACKET = 12;

function truncExpQuantile(u, lo, hi, beta) {
  if (Math.abs(beta) < 1e-12) return lo + u * (hi - lo);
  return lo + Math.log(1 + u * Math.expm1(beta * (hi - lo))) / beta;
}
function truncExpMean(lo, hi, beta) {
  const w = hi - lo;
  if (Math.abs(beta * w) < 1e-9) return lo + w / 2;
  return lo + w / -Math.expm1(-beta * w) - 1 / beta;
}
// Equal-weight income levels for one bracket, rescaled so their mean is the bracket mean.
function spreadPoints(lo, hi, mean, n) {
  let xs;
  if (hi === Infinity) {
    const alpha = mean / (mean - lo);
    xs = Array.from({ length: n }, (_, i) => lo * Math.pow(1 - (i + 0.5) / n, -1 / alpha));
  } else {
    let a = -50 / (hi - lo), b = 50 / (hi - lo);
    for (let k = 0; k < 100; k++) { const m = (a + b) / 2; if (truncExpMean(lo, hi, m) < mean) a = m; else b = m; }
    const beta = (a + b) / 2;
    xs = Array.from({ length: n }, (_, i) => truncExpQuantile((i + 0.5) / n, lo, hi, beta));
  }
  const scale = mean / (xs.reduce((s, x) => s + x, 0) / n);
  return xs.map(x => x * scale);
}
const POINTS = BRACKETS.map((b, i) => spreadPoints(BRACKET_BOUNDS[i][0], BRACKET_BOUNDS[i][1], b.agi / b.filers, POINTS_PER_BRACKET));
export const bracketPoints = bi => POINTS[bi];

// Macro core (bracketBase 'soiFy2025', fix 2026-12-10): BRACKETS' returns and AGI are round figures
// with no table behind them ($13.55T over 175.1M filers). Under the core the income tax uses IRS SOI
// Table 1.1, tax year 2023, on the engine's FY2025 base (src/lib/macro/soi-brackets.json,
// scripts/measures/soi-brackets.py): the same 15 rows and bounds, read as FY2025 dollars, $16.84T of
// AGI (TY2023 AGI by nominal GDP) over 163.7M returns (TY2023's 160.6M grown by the Census adult
// population to FY2025's midpoint, 1.0193), scaled from Year 0 by nominal GDP over the FY2025 GDP (CORE_REF_GDP). The
// rows' other fields (joint share, gains share, household size, ...) stay as in BRACKETS; untaxed Social
// Security per filer is rescaled to this AGI as UNTAXED_SS_PER_FILER is to BRACKETS'.
export const CORE_REF_GDP = SOI_BRACKETS.refGdp;
// Per-worker Social Security cap on these rows: the 2025 contribution and benefit base, $176,100 (SSA,
// https://www.ssa.gov/oact/cola/cbb.html), in FY2025 dollars and scaled with the rows as SS_CAP_SNAPSHOT
// is with BRACKETS.
export const SS_CAP_2025 = 176_100;
const CORE_AGI = SOI_BRACKETS.rows.reduce((t, r) => t + r.agi, 0);
export const CORE_BRACKETS = BRACKETS.map((b, i) => {
  const r = SOI_BRACKETS.rows[i];
  return { ...b, filers: r.filers, agi: r.agi, coreIndex: i, untaxedSs: UNTAXED_SS_2022[i] * CORE_AGI / SOI_AGI_2022, ssCap: SS_CAP_2025,
    corePts: spreadPoints(BRACKET_BOUNDS[i][0], BRACKET_BOUNDS[i][1], r.agi / r.filers, POINTS_PER_BRACKET) };
});
const bracketRows = structure => structure.bracketBase === 'soiFy2025' ? CORE_BRACKETS : BRACKETS;
const refGdpOf = structure => structure.bracketBase === 'soiFy2025' ? CORE_REF_GDP : INCOME_REF_GDP;

// Per-bracket blended standard deduction: joint filers (jFrac of the bracket) get the
// larger joint deduction; the rest get the single deduction.
function bracketDeduction(b, exemptSingle, exemptJoint) {
  return b.jFrac * exemptJoint + (1 - b.jFrac) * exemptSingle;
}

// Current law: 2024 federal brackets and standard deduction. Long-term gains and qualified
// dividends are taxed at 0/15/20% stacked on top of ordinary income, plus the 3.8% NIIT.
export const CL_SCHED = {
  single: { sd: 14600, br: [[11600,.10],[47150,.12],[100525,.22],[191950,.24],[243725,.32],[609350,.35],[Infinity,.37]],
            cg: [47025, 518900], niit: 200000 },
  joint:  { sd: 29200, br: [[23200,.10],[94300,.12],[201050,.22],[383900,.24],[487450,.32],[731200,.35],[Infinity,.37]],
            cg: [94050, 583750], niit: 250000 },  // Head of household, 2024 (Rev. Proc. 2023-34). Used only where a family's makeup is given.
  hoh:    { sd: 21900, br: [[16550,.10],[63100,.12],[100500,.22],[191950,.24],[243700,.32],[609350,.35],[Infinity,.37]],
            cg: [63000, 551350], niit: 200000 },
};
// Filing status from a family's makeup: two adults file jointly, one adult with children as head
// of household, one adult alone as single.
export const filingStatus = ({ adults, children = 0 }) => adults >= 2 ? 'joint' : children > 0 ? 'hoh' : 'single';
// Current-law income tax on the schedule above, before any child credits. hhSz ≥ 2 blends toward
// the joint schedule (hhSz − 1, capped at 1); `pref` is the preferential-income share.
function clTaxOne(income, pref, s) {
  const ded = income > 500000 ? Math.max(s.sd, 0.08 * income) : s.sd;
  const ti = Math.max(0, income - ded);
  const prefInc = Math.min(ti, income * pref), ord = ti - prefInc;
  let t = 0, lo = 0;
  for (const [hi, r] of s.br) { if (ord > lo) t += (Math.min(ord, hi) - lo) * r; lo = hi; }
  const seg = (x0, x1, r) => Math.max(0, Math.min(ord + prefInc, x1) - Math.max(ord, x0)) * r;
  t += seg(s.cg[0], s.cg[1], 0.15) + seg(s.cg[1], Infinity, 0.20);
  if (income > s.niit) t += 0.038 * Math.min(income * pref, income - s.niit);
  return t;
}
// Current-law income tax for a bracket's filers, weighted by its filing-status mix (persona model).
export function clIncomeTaxMix(income, bi, pref = 0) {
  const j = JOINT_SHARE[bi], h = HOH_SHARE[bi];
  return j * clTaxOne(income, pref, CL_SCHED.joint) + h * clTaxOne(income, pref, CL_SCHED.hoh) + (1 - j - h) * clTaxOne(income, pref, CL_SCHED.single);
}
export function clIncomeTax(income, hhSz, pref = 0, status) {
  if (status) return clTaxOne(income, pref, CL_SCHED[status]);
  const j = Math.min(1, Math.max(0, hhSz - 1));
  return j * clTaxOne(income, pref, CL_SCHED.joint) + (1 - j) * clTaxOne(income, pref, CL_SCHED.single);
}
function clOrdinaryMarginalOne(income, s) {
  const ti = income - s.sd;
  if (ti <= 0) return 0;
  return s.br.find(([hi]) => ti <= hi)[1];
}
// Current-law ordinary marginal rate at an income, blending single and joint by jFrac.
export function clMarginalRate(income, jFrac) {
  return jFrac * clOrdinaryMarginalOne(income, CL_SCHED.joint) + (1 - jFrac) * clOrdinaryMarginalOne(income, CL_SCHED.single);
}
// Current-law rate on the last dollar of long-term gains, stacked on top of ordinary taxable income:
// 0 / 15 / 20% at the cg thresholds (2024). The 3.8% NIIT is added on the current-law side of the
// top response (MEDICARE_CL_TOP), so the top gains baseline is 20% + 3.8% = 23.8% (red-team 3.9).
function clGainsMarginalOne(income, s) {
  const ti = income - s.sd;
  return ti <= s.cg[0] ? 0 : ti <= s.cg[1] ? 0.15 : 0.20;
}
export function clGainsMarginalRate(income, jFrac) {
  return jFrac * clGainsMarginalOne(income, CL_SCHED.joint) + (1 - jFrac) * clGainsMarginalOne(income, CL_SCHED.single);
}

// Rising schedule: the low rate up to `start`, then a rise to the top rate at `end` following
// low + (top − low) · t^shape, with t running 0 → 1 in log income, stepped in `steps` brackets.
export const RISE_STEPS = 24;
export function risingSchedule({ low, top, start, end, shape = 1, steps = RISE_STEPS }) {
  const b = [[start, low]];
  for (let k = 1; k <= steps; k++)
    b.push([Math.round(start * Math.pow(end / start, k / steps)), +(low + (top - low) * Math.pow((k - 0.5) / steps, shape)).toFixed(4)]);
  return [...b, [Infinity, top]];
}

// The Accord schedule as [[upper AGI bound, rate], ...], last bound Infinity. Thresholds are on
// income; the standard deduction comes off the bottom. `brackets` overrides everything (the design
// search's bracket and curve designs). Otherwise, with riseEnd above the threshold the rate rises
// smoothly from lowRate at the threshold to highRate at riseEnd; without it, the two-rate form.
// floorRate is a minimum rate on every bracket (the design search's zero-start base rate).
export function accordSchedule({ brackets, lowRate = INCOME_TAX_DEFAULTS.lowRate,
  highRate = INCOME_TAX_DEFAULTS.highRate, threshold = INCOME_TAX_DEFAULTS.threshold, riseEnd, riseShape = 1, floorRate = 0 } = {}) {
  const sched = brackets ? brackets
    : riseEnd > threshold ? risingSchedule({ low: lowRate, top: highRate, start: threshold, end: riseEnd, shape: riseShape })
    : [[threshold, lowRate], [Infinity, highRate]];
  return floorRate > 0 ? sched.map(([hi, r]) => [hi, Math.max(r, floorRate)]) : sched;
}
// Top of the band taxed at the schedule's starting rate. With a floor rate the marginal rate can
// stay at the floor well past the threshold, so this is where it first rises.
export function startingBandTop(sched) {
  const j = sched.findIndex(([, r]) => r > sched[0][1]);
  return j > 0 ? sched[j - 1][0] : Infinity;
}
export function accordScheduleTax(income, ded, sched) {
  let t = 0, lo = 0;
  for (const [hi, r] of sched) {
    t += r * Math.max(0, Math.min(income, hi) - Math.max(lo, ded));
    lo = hi;
  }
  return t;
}
export const ETI_TOP_INCOME = 200_000;
export const etiTopFloor = () => ETI_TOP_INCOME;
export function accordMarginalRate(income, ded, sched) {
  if (income <= ded) return 0;
  return sched.find(([hi]) => income <= hi)[1];
}

// Social Security contribution with the taxable maximum removed (canonical gaps item 1): 12.4%
// on all income above the cap (wages, investment and pass-through income), no benefit credit.
// The cap is per worker: $168,600 in 2024, the year the BRACKETS snapshot represents. Earners per
// filer are 1 + 0.6 × the joint share (assumption: 60% of joint returns have two earners).
export const SS_CAP_SNAPSHOT = 168_600;
export const SS_RATE = 0.124;
export const earnersPerFiler = jFrac => 1 + 0.6 * jFrac;
export function ssAboveCapBase(income, jFrac, cap = SS_CAP_SNAPSHOT) {
  const e = earnersPerFiler(jFrac);
  return Math.max(0, income / e - cap) * e;
}
// Social Security on market capital income below the cap (decided 2026-12-02: "capital income is
// income"), with no benefit credit: the capital income that fits under the cap left after wages,
// less a per-filer exemption ($8,000, matching the health contribution). Wages below the cap pay
// the existing payroll tax; pensions, IRA withdrawals and benefits owe nothing. `cap` scales the
// per-worker cap (the household model passes its wage index).
export function ssCapitalBelowCapBase(income, bi, jFrac, exempt, cap = SS_CAP_SNAPSHOT) {
  if (!(bi >= 0)) return 0;
  const room = Math.max(0, cap * earnersPerFiler(jFrac) - WAGE_SHARE[bi] * income);
  return Math.max(0, Math.min(MARKET_CAPITAL_SHARE[bi] * income, room) - exempt);
}

// Per-filer income tax and Social Security contribution for a single bracket, with the ETI
// damping. The single source of the tax math, used by incomeTaxRevenue and by the Income Tax
// Design lab page.
export function bracketIncomeTax(b, {
  brackets,
  lowRate      = INCOME_TAX_DEFAULTS.lowRate,
  highRate     = INCOME_TAX_DEFAULTS.highRate,
  threshold    = INCOME_TAX_DEFAULTS.threshold,
  exemptSingle = INCOME_TAX_DEFAULTS.exemptSingle,
  exemptJoint  = INCOME_TAX_DEFAULTS.exemptJoint,
  etiMid       = INCOME_TAX_DEFAULTS.etiMid,
  etiTop       = INCOME_TAX_DEFAULTS.etiTop,
  ssUncapOn    = true,
  riseEnd,
  riseShape,
  floorRate,
  healthRate   = 0,  // Healthcare Supplement contribution on all income (health.js)
  healthExempt = 0,
  ssCapitalOn  = false, // Social Security on market capital income below the cap
  ssCapitalExempt = 0,
  medicareFolded = false, // Medicare folded into the health contribution: 3.8% leaves the Accord side
  ssEmployeeDeduct = false, // Germany model (decided 2026-12-03): relief for the worker's 6.2% Social Security contribution below the cap
  ssEmployeeRelief = 'credit', // 'credit': a credit of the schedule's bottom rate x the contribution (decided 2026-12-03); 'deduction': it comes off the income-tax base
  ssBenefitTaxShare = 0,    // Germany model: share of today's untaxed Social Security benefits brought into the income-tax base as retirees with deductible careers replace current retirees
  gainsBaselineCL = false,  // the gains share (cgShare) of top income responds from the current-law gains rate, the rest from the ordinary rate (red-team 3.9); false: all income from the ordinary rate
  cgShares = null,          // gains share of AGI by BRACKETS row; null: brackets.js cgShare
  etiVat = 0,               // VAT rate in the Accord's net-of-tax rate at the top (macro core; see below)
} = {}) {
  const meanAgi = b.agi / b.filers;
  const sd = bracketDeduction(b, exemptSingle, exemptJoint);
  const sched = accordSchedule({ brackets, lowRate, highRate, threshold, riseEnd, riseShape, floorRate });
  const floor = etiTopFloor(sched);
  const bi = b.coreIndex ?? BRACKETS.indexOf(b);
  const pts = b.corePts ?? POINTS[bi] ?? [meanAgi];
  const cg = cgShares?.[bi] ?? b.cgShare;
  const hx = typeof healthExempt === 'function' ? healthExempt(b) : healthExempt;
  const ssCap = b.ssCap ?? SS_CAP_SNAPSHOT;
  const ssAt = x => (ssUncapOn ? ssAboveCapBase(x, b.jFrac, ssCap) : 0) + (ssCapitalOn ? ssCapitalBelowCapBase(x, bi, b.jFrac, ssCapitalExempt, ssCap) : 0);
  const ssContrib = x => ssEmployeeDeduct ? 0.062 * Math.min(WAGE_SHARE[bi] * x, ssCap * earnersPerFiler(b.jFrac)) : 0;
  const ssDed = x => ssEmployeeRelief === 'deduction' ? ssContrib(x) : 0;
  const ssCredit = x => ssEmployeeRelief === 'credit' ? sched[0][1] * ssContrib(x) : 0;
  const untaxedSs = b.untaxedSs ?? UNTAXED_SS_PER_FILER[bi] ?? 0;
  const ssBen = untaxedSs * ssBenefitTaxShare;
  const itBase = x => x + ssBen - ssDed(x);
  let raw = 0, perFiler = 0, ssPerFiler = 0, healthPerFiler = 0, lostPerFiler = 0, mNew = 0, mCL = 0;
  for (const agi of pts) {
    const r = Math.max(0, accordScheduleTax(itBase(agi), sd, sched) - ssCredit(agi));
    const ssBase = ssAt(agi);
    const ssU = healthRate > 0 ? untaxedSs : 0;
    const healthBase = Math.max(0, agi + ssU - hx);
    const m = accordMarginalRate(agi, sd, sched) + (ssBase > 0 ? SS_RATE : 0) + (healthBase > 0 ? healthRate : 0);
    const mcOrd = clMarginalRate(agi, b.jFrac);
    const top = agi > floor;
    const cwC = top ? STATE_TOP_RATE + MEDICARE_CL_TOP : 0;
    const cwA = top ? STATE_TOP_RATE + (medicareFolded ? 0 : MEDICARE_CL_TOP) : 0;
    // The net-of-tax rate counts consumption taxes as Diamond and Saez (2011) do: 1 - t = (1 - t_income
    // - t_payroll - t_state) / (1 + v). Current law has no federal VAT and state sales taxes are not
    // carried, so only the Accord side has v (etiVat, set by the engine under the macro core only).
    const respond = mc => Math.pow(Math.max(0.01, 1 - m - cwA) / (1 + etiVat) / Math.max(0.05, 1 - mc - cwC), top ? etiTop : etiMid);
    // With gainsBaselineCL the gains share of income responds from today's gains rate and the rest
    // from today's ordinary rate; each part shrinks by its own factor.
    const mcG = gainsBaselineCL ? clGainsMarginalRate(agi, b.jFrac) : mcOrd;
    const mc = (1 - cg) * mcOrd + cg * mcG;
    const f = gainsBaselineCL ? (1 - cg) * respond(mcOrd) + cg * respond(mcG) : respond(mcOrd);
    raw += r; mNew += m; mCL += mc;
    if (top) {
      const z = agi * f;
      perFiler += Math.max(0, accordScheduleTax(itBase(z), sd, sched) - ssCredit(z));
      ssPerFiler += SS_RATE * ssAt(z);
      healthPerFiler += healthRate * Math.max(0, z + ssU - hx);
      lostPerFiler += agi - z;
    } else {
      perFiler += r * f; ssPerFiler += SS_RATE * ssBase * f; healthPerFiler += healthRate * healthBase * f;
    }
  }
  const n = pts.length;
  raw /= n; perFiler /= n; ssPerFiler /= n; healthPerFiler /= n; lostPerFiler /= n; mNew /= n; mCL /= n;
  return { meanAgi, sd, rawPerFiler: raw, eff: raw / Math.max(meanAgi, 1), mNew, mCL,
    bFactor: raw > 0 ? perFiler / raw : 1, perFiler, ssPerFiler, healthPerFiler, lostPerFiler };
}

// Total individual income tax and Social Security contribution revenue, with a per-bracket
// breakdown, for a given structure.
export function incomeTaxRevenue(structure = {}) {
  const byBracket = bracketRows(structure).map((b, i) => {
    const { sd, eff, bFactor, perFiler, ssPerFiler, healthPerFiler, lostPerFiler, mNew, mCL } = bracketIncomeTax(b, structure);
    const cg = structure.cgShares?.[i] ?? b.cgShare;
    return { label: b.label, sd, eff, bFactor, perFiler, mNew, mCL, revenue: perFiler * b.filers,
             ssRevenue: ssPerFiler * b.filers, healthRevenue: healthPerFiler * b.filers, capGainsRevenue: perFiler * b.filers * cg,
             ssCapGainsRevenue: ssPerFiler * b.filers * cg, lostIncome: lostPerFiler * b.filers };
  });
  const total = byBracket.reduce((s, x) => s + x.revenue, 0);
  // Capital gains are ordinary income under the Accord schedule, so they are already inside
  // `total`. capGains is the part of that revenue levied on gains (each bracket's revenue times
  // its gains share of AGI), split out only so the engine can apply realization cyclicality.
  const capGains = byBracket.reduce((s, x) => s + x.capGainsRevenue, 0);
  const ss = byBracket.reduce((s, x) => s + x.ssRevenue, 0);
  // The part of the 12.4% contribution levied on gains, the same split as capGains.
  const ssCapGains = byBracket.reduce((s, x) => s + x.ssCapGainsRevenue, 0);
  const health = byBracket.reduce((s, x) => s + x.healthRevenue, 0);
  const lostIncome = byBracket.reduce((s, x) => s + x.lostIncome, 0);
  return { total, capGains, ss, ssCapGains, health, lostIncome, byBracket, fracOfGdp: total / refGdpOf(structure) };
}

// ─── FISCAL-ENGINE DROP-IN ───────────────────────────────────────────────────
// Computes the two-bracket revenue and scales it by nominalGdp/INCOME_REF_GDP so income
// tax grows with the economy.
export function incomeTaxRevForFiscal({ nominalGdp, ...structure }) {
  return incomeTaxRevenue(structure).total * (nominalGdp / refGdpOf(structure));
}

// Same revenue split into the tax on capital gains and the tax on all other income.
export function incomeTaxSplitForFiscal({ nominalGdp, ...structure }) {
  const { total, capGains, ss, ssCapGains, health, lostIncome } = incomeTaxRevenue(structure);
  const scale = nominalGdp / refGdpOf(structure);
  return { ordinary: (total - capGains) * scale, capGains: capGains * scale, ss: ss * scale, ssCapGains: ssCapGains * scale, health: health * scale, lostIncome: lostIncome * scale };
}
