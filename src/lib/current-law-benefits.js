// Current-law (2025) benefits the prebate replaces, for a household whose makeup is given: the EITC,
// the child tax credit, SNAP, TANF and WIC (red-team finding 3.13, accepted 2026-11-30). The persona
// layer's per-person average (PROG_LOST in demographics.js) is unchanged; household-model.js uses
// this module only when householdFlowsAt is given a `family`.
//
// Parameters are 2025 law in 2025 dollars. programsLostAt converts the household's income from the
// model's 2024 dollars to 2025 dollars, applies 2025 law, and converts the benefits back, which is
// the same as deflating every dollar parameter by the CPI-U. The programs are held fixed in real
// terms in later years (EITC, SNAP and the CTC amounts are inflation-indexed), so a household whose
// real income rises phases down the schedule. Two exceptions are held real anyway [U]: the CTC
// phase-out thresholds are fixed in nominal dollars by statute, and state TANF benefits are not
// indexed. Amounts are entitlements at full take-up; TAKE_UP gives documented rates for expected values.
//
// Every input carries a tag: [S] read from the cited source, [D] arithmetic on sourced figures,
// [U] unsourced or a judgment call. Sources (fetched 2026-11-30):
//   IRS Rev. Proc. 2024-40 §3.05 (refundable CTC $1,700) and §3.06 (EITC table, investment income limit).
//   IRS 2025 Instructions for Schedule 8812 and 2025 Schedule 8812 (CTC $2,200 a child after P.L.
//     119-21, 15% of earnings above $2,500, 5% per $1,000 above $200K/$400K).
//   IRS Rev. Proc. 2024-35 §3.01 (2025 premium tax credit applicable percentage table).
//   USDA FNS, SNAP FY2025 Cost-of-Living Adjustments, memo of Aug 2, 2024, and attachments (fns.usda.gov
//     blocks automated fetches; read from the Internet Archive copy of snap-cola-fy25.pdf).
//   USDA FNS, SNAP BBCE state chart, Oct 2024 (Internet Archive copy).
//   USDA FNS, Characteristics of SNAP Households: FY2023 (SNAP-23-CHAR), Table A.18 (AgEcon Search copy).
//   USDA FNS, Reaching Those in Need: SNAP Participation Rates in 2022.
//   IRS SOI / Census, EITC Participation Results, Tax Year 2021 (irs.gov/pub/irs-soi/24rpeitcunderclaimsty2021census.pdf).
//   ACF OPRE / Urban Institute, Graphical Overview of State and Territory TANF Policies as of July 2023
//     (Dec 2024; acf.gov blocks automated fetches; Internet Archive copy).
//   CRS R43634, TANF: Eligibility and Benefit Amounts in State TANF Cash Assistance Programs (Dec 2014).
//   USDA FNS WIC Program Participation and Costs (data as of May 8, 2026); WIC 2025/2026 Income
//     Eligibility Guidelines, 90 FR (Mar 10, 2025); HHS 2025 Poverty Guidelines, 90 FR 5917.
//   BLS CPI-U, U.S. city average, series CUUR0000SA0, annual averages (BLS public API).
//   KFF, Marketplace Average Benchmark Premiums, 2025.
import { clIncomeTax, filingStatus } from '@/lib/income-tax';

// ─── Dollars ─────────────────────────────────────────────────────────────────
export const CPI_U = { 2023: 304.702, 2024: 313.689, 2025: 321.943 };   // [S] BLS CPI-U annual averages
export const TO_2024 = CPI_U[2024] / CPI_U[2025];                       // [D] 2025 dollars → 2024 dollars

// HHS 2025 poverty guidelines, 48 states and DC [S]: WIC limits (2025/26), TANF line, family-check grid.
export const POVERTY_2025 = n => 15650 + 5500 * Math.max(0, n - 1);
// HHS 2024 poverty guidelines [S], which set FY2025 SNAP income standards and 2025 premium tax credits.
const POVERTY_2024 = n => 15060 + 5380 * Math.max(0, n - 1);

// ─── EITC, tax year 2025 ─────────────────────────────────────────────────────
// Rev. Proc. 2024-40 §3.06(1) [S], by qualifying children 0, 1, 2, 3+. Phase-in and phase-out rates
// are statutory (IRC §32(b)(1)) [S]; each reproduces the table (max ÷ earned amount; max ÷
// (completed − threshold phase-out)).
const EITC = {
  earnedAmount:  [8490, 12730, 17880, 17880],
  maxCredit:     [649, 4328, 7152, 8046],
  phaseInRate:   [0.0765, 0.34, 0.40, 0.45],
  phaseOutRate:  [0.0765, 0.1598, 0.2106, 0.2106],
  phaseOutStart: { single: [10620, 23350, 23350, 23350], joint: [17730, 30470, 30470, 30470] },
  investmentIncomeLimit: 11950,   // §3.06(2) [S]
};
// Childless filers must be 25-64 (IRC §32(c)(1)(A)(ii)(II)) [S, statute; not fetched].
function eitc2025({ earnings, agi, joint, children, over65, investmentIncome }) {
  if (investmentIncome > EITC.investmentIncomeLimit) return 0;
  const n = Math.min(3, children);
  if (n === 0 && over65) return 0;
  const phasedIn = Math.min(EITC.maxCredit[n], EITC.phaseInRate[n] * earnings);
  const start = EITC.phaseOutStart[joint ? 'joint' : 'single'][n];
  return Math.max(0, phasedIn - EITC.phaseOutRate[n] * Math.max(0, Math.max(agi, earnings) - start));
}

// ─── Child tax credit, tax year 2025 (after P.L. 119-21) ─────────────────────
// $2,200 a child under 17 (2025 Sch. 8812 instructions, "CTC amount increased") [S]; refundable
// part up to $1,700 a child (Rev. Proc. 2024-40 §3.05; Sch. 8812 instructions) [S] at 15% of
// earnings above $2,500 (Sch. 8812 lines 19-20) [S]; reduced by 5% of each $1,000 (or part) of
// income above $200K, $400K joint (Sch. 8812 lines 9-11) [S]. All children are taken to be under
// 17 with valid SSNs [U]; the $500 credit for other dependents is not modeled.
const CTC = { perChild: 2200, refundablePerChild: 1700, earnedFloor: 2500, phaseInRate: 0.15,
  phaseOutStart: { single: 200000, joint: 400000 }, phaseOutPer1000: 50 };
// The whole credit counts: the nonrefundable part against income tax before credits plus the
// refundable part. The model's current-law income tax (clIncomeTax) takes no child credits, and
// PROG_LOST counts the whole CTC, so the whole credit is what the prebate replaces.
function ctc2025({ earnings, agi, joint, children, taxBeforeCredits }) {
  if (children <= 0) return 0;
  const over = Math.max(0, agi - CTC.phaseOutStart[joint ? 'joint' : 'single']);
  const credit = Math.max(0, CTC.perChild * children - CTC.phaseOutPer1000 * Math.ceil(over / 1000));
  const refundable = Math.min(CTC.refundablePerChild * children, CTC.phaseInRate * Math.max(0, earnings - CTC.earnedFloor));
  return Math.min(credit, Math.max(0, taxBeforeCredits) + refundable);
}

// ─── SNAP, FY2025 (Oct 2024 - Sep 2025), 48 states and DC ────────────────────
// FNS FY2025 COLA memo attachments [S]: maximum allotments, standard deductions, the $712 excess
// shelter cap and the $23 minimum benefit (households of 1-2). Earned-income deduction 20% and
// benefit = maximum − 30% of net income (SNAP-23-CHAR ch. 1) [S]. Net income standard = 100% of
// the 2024 poverty guideline, which the memo's net table matches ($1,255 a month for one) [S].
const SNAP = {
  maxAllotment: [292, 536, 768, 975, 1158, 1390, 1536, 1756], addlPerson: 220,
  standardDeduction: n => (n <= 3 ? 204 : n === 4 ? 217 : n === 5 ? 254 : 291),
  shelterCap: 712, minBenefit: 23, earnedDeduction: 0.20, benefitReduction: 0.30,
  // Broad-based categorical eligibility: 27 of the 45 BBCE jurisdictions on the Oct 2024 FNS chart
  // set the gross limit at 200% of poverty, and BBCE has no net income test (SNAP-23-CHAR ch. 1)
  // [S]. The household is assumed to live in one of the 200% states [U]; the federal test is 130%.
  grossLimitFpl: 2.0,
  // Shelter costs (rent plus utilities) a month, FY2023 dollars [D]: households with children in
  // SNAP-23-CHAR Table A.18 average $485 of excess shelter deduction among claimers, at $956 of
  // income after other deductions (gross $1,374 less $764 total deductions plus $346 average shelter
  // deduction), so costs ≈ 485 + 0.5 × 956. Mixing averages over claimers and all households, and
  // using one figure for every household and income, are both [U].
  shelterCostFy2023: 485 + 0.5 * (1374 - (764 - 346)),
};
const snapMaxAllotment = n => n <= 8 ? SNAP.maxAllotment[n - 1] : SNAP.maxAllotment[7] + SNAP.addlPerson * (n - 8);
// Elderly households (a member 60+) face only the net income test and no shelter cap
// (SNAP-23-CHAR ch. 1) [S]; their medical expense deduction is not modeled [U].
function snap2025({ earnings, unearned, size, over65, shelter = true }) {
  const gross = (earnings + unearned) / 12, fpl = POVERTY_2024(size) / 12;
  if (!over65 && gross > SNAP.grossLimitFpl * fpl) return 0;
  const adjusted = Math.max(0, gross - SNAP.earnedDeduction * earnings / 12 - SNAP.standardDeduction(size));
  const shelterCost = shelter ? SNAP.shelterCostFy2023 * CPI_U[2025] / CPI_U[2023] : 0;
  const excess = Math.max(0, shelterCost - 0.5 * adjusted);
  const net = Math.max(0, adjusted - (over65 ? excess : Math.min(SNAP.shelterCap, excess)));
  if (over65 && net > fpl) return 0;
  let benefit = Math.max(0, snapMaxAllotment(size) - SNAP.benefitReduction * net);
  if (size <= 2 && net <= fpl) benefit = Math.max(SNAP.minBenefit, benefit);
  return benefit * 12;
}

// ─── TANF ────────────────────────────────────────────────────────────────────
// Average monthly benefit for a family of three with no other income, FFY2023: $545 (Urban/ACF
// OPRE Graphical Overview, July 2023 policies, p. 1) [S]. Eligibility ends, in the median state, at
// earnings of about 49% of the poverty line for a family of three (CRS R43634, July 2013 rules)
// [S, dated]; the 2023 overview gives only the range ($307 Alabama to $2,935 Minnesota a month).
// The same benefit for every family size, a linear taper from no income to the 49% line, and the
// 2013 line holding in 2025 are [U]. Families with children only.
const TANF = { monthlyNoIncome2023: 545, eligibilityFpl: 0.49 };
function tanf2025({ income, size, children }) {
  if (children <= 0) return 0;
  const line = TANF.eligibilityFpl * POVERTY_2025(size);
  const full = TANF.monthlyNoIncome2023 * 12 * CPI_U[2025] / CPI_U[2023];
  return Math.max(0, full * (1 - income / line));
}

// ─── WIC ─────────────────────────────────────────────────────────────────────
// Average monthly food cost per participant, FY2025: $64.92 (FNS WIC Program Participation and
// Costs, preliminary) [S], for each child under 5 in a family at or under 185% of the poverty
// guideline (WIC 2025/26 Income Eligibility Guidelines; 42 U.S.C. 1786(d)(2)(A)) [S]. Adjunctive
// eligibility through Medicaid above 185%, and infants' formula costing more than the average, are
// not modeled [U].
const WIC = { monthlyFood: 64.92, incomeLimitFpl: 1.85 };
const wic2025 = ({ income, size, childrenUnder5 }) =>
  childrenUnder5 > 0 && income <= WIC.incomeLimitFpl * POVERTY_2025(size) ? childrenUnder5 * WIC.monthlyFood * 12 : 0;

// ─── Take-up ─────────────────────────────────────────────────────────────────
// For expected values in aggregate checks; programsLostAt returns entitlements.
export const TAKE_UP = {
  eitc: 0.78,          // [S] eligible taxpayers claiming, TY2021 (IRS-Census); 0.81 of dollars
  eitcDollars: 0.81,   // [S] same source
  snap: 0.88,          // [S] eligible people receiving SNAP, FY2022 (FNS, Reaching Those in Need 2022)
};

// Household benefits under 2025 law in 2025 dollars, on 2025-dollar income. `taxBeforeCredits` is
// the current-law income tax before child credits (2025 dollars). `opts` turns off the shelter
// deduction, TANF or WIC (the red-team check in scripts/redteam-child-poverty.mjs uses none of them).
export function programs2025({ earnings, income, adults = 1, children = 0, childrenUnder5 = 0, over65 = false,
  investmentIncome = 0, taxBeforeCredits = 0 }, { shelter = true, tanf = true, wic = true } = {}) {
  const size = adults + children, joint = adults >= 2;
  const ctx = { earnings, agi: income, joint, children, over65, investmentIncome, taxBeforeCredits };
  const tanfAmt = tanf ? tanf2025({ income, size, children }) : 0;
  const out = {
    eitc: eitc2025(ctx),
    ctc: ctc2025(ctx),
    snap: snap2025({ earnings, unearned: Math.max(0, income - earnings) + tanfAmt, size, over65, shelter }),
    tanf: tanfAmt,
    wic: wic ? wic2025({ income, size, childrenUnder5 }) : 0,
  };
  return { ...out, total: out.eitc + out.ctc + out.snap + out.tanf + out.wic };
}

// The household's 2025-law benefits in the model's 2024 dollars, by program and in total.
// `income` and `earnings` are 2024 dollars (earnings default to all of income). The current-law
// tax before child credits defaults to clIncomeTax on the model's single/joint schedule (2024
// dollars); householdFlowsAt passes its own, with the bracket's preferential-income share.
// Programs are held fixed in real terms, so the result does not vary with `y` or `fx`; both are
// taken so the call matches the rest of the household layer.
export function programsLostAt({ earnings, income, adults = 1, children = 0, childrenUnder5 = 0, over65 = false,
  investmentIncome = 0, taxBeforeCredits }, y = 0, fx = undefined) {
  const to25 = 1 / TO_2024;
  const tax24 = taxBeforeCredits ?? clIncomeTax(income, adults + children, 0, filingStatus({ adults, children }));
  const p = programs2025({
    earnings: (earnings ?? income) * to25, income: income * to25, adults, children, childrenUnder5, over65,
    investmentIncome: investmentIncome * to25, taxBeforeCredits: tax24 * to25,
  });
  return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v * TO_2024]));
}

// ─── Marketplace net premium (current law, 2025) ─────────────────────────────
// The household's premium for the benchmark silver plan after the premium tax credit, 2024 dollars:
// the 2025 applicable percentage of income (Rev. Proc. 2024-35 §3.01, ARPA/IRA table, linear within
// each band) [S] on income as a share of the 2024 poverty guideline [S], capped at the benchmark
// premium. Benchmark: $497 a month for a 40-year-old, 2025 US average (KFF) [S]; children are rated at
// 0.765 / 1.278 of a 40-year-old (CMS default age curve, not fetched) [U]. Below 100% of poverty
// there is no credit (Medicaid territory) and the full benchmark is charged [S, IRC §36B(c)(1)].
const APPLICABLE_PCT = [[1.5, 0, 0], [2.0, 0, 0.02], [2.5, 0.02, 0.04], [3.0, 0.04, 0.06], [4.0, 0.06, 0.085]];
const BENCHMARK_40 = 497 * 12, CHILD_RATING = 0.765 / 1.278;
export function marketplaceNetPremiumAt({ income, adults = 1, children = 0 }) {
  const to25 = 1 / TO_2024, inc = income * to25;
  const benchmark = BENCHMARK_40 * (adults + CHILD_RATING * children);
  const r = inc / POVERTY_2024(adults + children);
  let pct = 0.085;
  if (r < 1) return benchmark * TO_2024;
  let lo = 1;
  for (const [hi, p0, p1] of APPLICABLE_PCT) {
    if (r < hi) { pct = p0 + (p1 - p0) * (r - lo) / (hi - lo); break; }
    lo = hi;
  }
  return Math.min(benchmark, pct * inc) * TO_2024;
}
