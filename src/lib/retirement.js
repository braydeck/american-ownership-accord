// Retirement accounts and Social Security coverage (decided 2026-12-03):
//  - employer pension and 401(k) contributions pay the 12.4% Social Security contribution when made,
//    like wages, with benefit credit below the cap (employee deferrals already do, IRC §3121(v)(1));
//  - new contributions to 401(k)s, IRAs, pensions and similar plans lose their income-tax preference:
//    employer contributions and traditional deferrals are income when made, and the earnings on that
//    new money are ordinary investment income each year (income tax, health contribution, 12.4%);
//    balances held at enactment keep current rules, so their withdrawals stay taxable and their
//    growth stays sheltered;
//  - newly hired state and local workers are covered by Social Security.
// Sources: docs/health-research/2026-12-03-retirement-public-payroll.md.
import { accordSchedule, accordMarginalRate } from '@/lib/income-tax';
import { BRACKETS } from '@/lib/brackets';

const GDP_2023 = 27_720.7e9, GDP_2024 = 29_184e9;
// Employer contributions for employee pension plans, accrual basis, 2024 (BEA NIPA Table 6.11D
// line 23): private DC $284.2B, private DB $86.5B, state and local $201.3B, federal $118.7B [S].
export const EMPLOYER_CONTRIB_GDP = 690.7e9 / GDP_2024;
// State and local workers outside Social Security: 6,264,500 of 22.9M in 2023, 27.3% (CRS R46961)
// [S]; their share of state and local employer contributions is set at the same 27.3% [U].
const NONCOVERED_SLG_SHARE = 0.273;
const EMPLOYER_COVERED_GDP = (690.7e9 - 201.3e9 * NONCOVERED_SLG_SHARE) / GDP_2024;
// Share of employer contributions for workers above the taxable maximum: the share of employee
// deferrals made by people with wages of $160K or more, 30.6% (IRS W-2 Table 2.B, TY2023) [U proxy].
// Under the Accord the 12.4% applies above the cap too, without benefit credit.
const ABOVE_CAP_SHARE = 0.306;
// Taxable payroll, 2024: $10,124B (2025 Trustees Report) [S].
const TAXABLE_PAYROLL_2024 = 10_124e9;
export const EMPLOYER_CREDITED_PAYROLL_SHARE = EMPLOYER_COVERED_GDP * GDP_2024 * (1 - ABOVE_CAP_SHARE) / TAXABLE_PAYROLL_2024;
// New contributions that lose the income-tax exclusion, share of GDP: employer contributions
// (above), traditional employee deferrals $416.9B (2023: $479.5B less $62.6B Roth, IRS W-2 Table
// 4.D), deductible IRA contributions $13.8B and Keogh deductions $30.1B (IRS SOI Table 1.4, 2023) [S].
export const NEW_CONTRIB_GDP = EMPLOYER_CONTRIB_GDP + (416.9e9 + 13.8e9 + 30.1e9) / GDP_2023;
// Contributions by AGI class (employee deferrals, IRS W-2 Table 2.D, TY2023) [S], used for every
// contribution type [U]: [representative AGI, share].
export const CONTRIB_BY_AGI = [[35e3, 0.058], [75e3, 0.174], [140e3, 0.335], [350e3, 0.403], [2e6, 0.030]];
// Withdrawals from DC plans and IRAs, $948.4B (NIPA 7.25, 2024) + $515.2B (IRS 5498, 2023), over
// retirement assets of about $51T: 2.9% of balances a year [D]. Nominal return on balances 6% [U].
const WITHDRAW_RATE = 0.029, NOMINAL_RETURN = 0.06;
// Share of that return taxed in the year earned (interest, dividends, realized gains); the rest is
// unrealized appreciation, taxed at sale or death (counted nowhere here, so conservative) [U].
const TAXED_RETURN_SHARE = 0.5;
// Response of contributions and of new-money earnings to the tax: base x (1 - rate)^0.15, the
// same form and elasticity as the transfer tax (inheritance.js) [U].
const kept = r => Math.pow(Math.max(0.05, 1 - r), 0.15);
// Non-covered state and local payroll, $339-355B in 2023 [D, memo], midpoint 1.25% of GDP.
// New hires replace the non-covered workforce at about 5% a year (45% hired 2010-2021 [S]) [D].
export const NONCOVERED_SLG_PAYROLL_GDP = 347e9 / GDP_2023;
const SLG_REPLACEMENT = 0.05;
export const slgCoveredShare = yr => yr <= 0 ? 0 : 1 - Math.pow(1 - SLG_REPLACEMENT, yr);

function scheduleOf(p) {
  return accordSchedule({ brackets: p.incomeTaxBrackets ?? undefined, lowRate: p.incomeTaxLow, highRate: p.incomeTaxHigh,
    threshold: p.incomeTaxThreshold, riseEnd: p.incomeTaxRiseEnd, riseShape: p.incomeTaxRiseShape, floorRate: p.incomeTaxFloorRate });
}
// Contributor-weighted marginal income-tax rate, plus the health contribution.
export function contributorRate(p) {
  const sched = scheduleOf(p);
  const health = p.healthSupplementOn ? p.healthContributionRate : 0;
  return CONTRIB_BY_AGI.reduce((t, [agi, w]) => t + w * accordMarginalRate(agi, 0, sched), 0) + health;
}
// One year on the federal budget, shares of GDP. `state.balance` is the new-money balance (share of
// GDP), carried by the caller. Withdrawals of new money are already taxed, so the income tax and
// health contribution current law would collect on them are lost, at a retiree's rate (the
// schedule's rate at $60,000 plus the health contribution) [U].
export function retirementYear(p, yr, state, nomGrowth) {
  const out = { employerSS: 0, contribTax: 0, earningsTax: 0, lostWithdrawalTax: 0, slgSS: 0 };
  if (p.retirementReformOn && yr >= 1) {
    const rate = contributorRate(p);
    const retireeRate = accordMarginalRate(60e3, 0, scheduleOf(p)) + (p.healthSupplementOn ? p.healthContributionRate : 0);
    out.employerSS = 0.124 * EMPLOYER_COVERED_GDP;
    out.contribTax = rate * NEW_CONTRIB_GDP * kept(rate);
    out.earningsTax = (rate + 0.124) * NOMINAL_RETURN * TAXED_RETURN_SHARE * state.balance * kept(rate + 0.124);
    out.lostWithdrawalTax = retireeRate * WITHDRAW_RATE * state.balance;
    // The balance grows with returns net of the tax paid on them, less withdrawals, relative to GDP.
    state.balance = (state.balance * (1 + NOMINAL_RETURN * (1 - TAXED_RETURN_SHARE * (rate + 0.124)) - WITHDRAW_RATE) + NEW_CONTRIB_GDP * kept(rate) * (1 - rate)) / (1 + nomGrowth);
  }
  if (p.slgCoverageOn && yr >= 1) out.slgSS = 0.124 * NONCOVERED_SLG_PAYROLL_GDP * slgCoveredShare(yr);
  return out;
}

// Share of these taxes paid by each BRACKETS row: the contribution shares by AGI class spread over
// the rows in the class by AGI; the $40-55K row splits 2/3 under $50K, 1/3 above [D]. Used by the
// household layer for every part of the change [U].
const ROW_CLASS = [[0, 1], [0, 1], [0, 1], [0, 1], [0, 2 / 3, 1, 1 / 3], [1, 1], [1, 1], [2, 1], [2, 1], [3, 1], [3, 1], [4, 1], [4, 1], [4, 1], [4, 1]];
export const RETIREMENT_TAX_SHARE = (() => {
  const classAgi = [0, 0, 0, 0, 0];
  ROW_CLASS.forEach((rc, i) => { for (let j = 0; j < rc.length; j += 2) classAgi[rc[j]] += BRACKETS[i].agi * rc[j + 1]; });
  return ROW_CLASS.map((rc, i) => { let t = 0; for (let j = 0; j < rc.length; j += 2) t += CONTRIB_BY_AGI[rc[j]][1] * BRACKETS[i].agi * rc[j + 1] / classAgi[rc[j]]; return t; });
})();
