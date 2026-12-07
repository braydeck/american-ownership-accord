// Inputs to the macro core (growth core, company values from payouts, interest-rate closure).
// Spec: docs/framework.md sections 2-3 and docs/handoffs/theory/BUILD-BRIEF.md pieces 1-3.
//
// Provenance: FRED series fetched 2026-12-07 by scripts/measures/fetch-sources.mjs into
// scripts/measures/data/ (summary.json holds the statistics quoted below). Tags:
//   [S] sourced (publisher, table, series id), [D] derived (arithmetic shown), [U] unsourced.
// No randomness anywhere in the core.

// ── Production ──
// Capital's output elasticity: 1 minus the engine's labor output share (LABOR_OUTPUT_SHARE 0.65 in
// fiscal-engine.js), so the core's response to hours equals the engine's labor channel before capital
// responds [D]. Check: Penn World Table 10.01 labor share (FRED LABSHPUSA156NRUG) averaged 0.591 in
// 2015-2019, which would put alpha at 0.41 [S, check only].
export const CAPITAL_ELASTICITY = 0.35;

// Capital in the production function is private nonresidential fixed assets (housing is in the
// housing module, government capital is outside). BEA Fixed Assets Table 4.1, current-cost net
// stock (FRED K1NTOTL1ES000) over GDP (FRED GDPA): 1.222 in 2024 (latest year), 1.243 mean
// 2015-2024, 1.200 mean 1990-2024 [S]. Year 0 uses 2024.
export const CAPITAL_OUTPUT_2024 = 35_899_940 / 1e3 / 29_380.991;  // [S] $35,899.9B / GDPA 2024 $29,381.0B = 1.222
export const CAPITAL_OUTPUT_HISTORY = { mean2015_2024: 1.243, mean1990_2024: 1.200 }; // [S] check values
// Depreciation rate: BEA Fixed Assets Table 4.4 current-cost depreciation (FRED M1NTOTL1ES000)
// over the average of year-end net stocks, mean 2015-2024 = 0.0893 [S/D].
export const DEPRECIATION_RATE = 0.0893;

// Partial adjustment: share of the gap between target and actual capital closed each year. 0.15
// carried from the red team's 3.6 user-cost model (scripts/redteam-growth-tax-credit.mjs, LAM),
// which gives no source [U].
export const CAPITAL_ADJUSTMENT_SPEED = 0.15;

// ── Who owns capital, and the taxes on its return ──
// Nonfinancial corporate share of private nonresidential fixed assets: Fed Z.1 B.103 (FRED
// BOGZ1FL105013865A) over BEA K1NTOTL1ES000, mean 2015-2024 = 0.688 [S/D]. Financial corporations'
// fixed assets sit in the remainder with noncorporate business (no FRED series by legal form found).
export const NFC_CAPITAL_SHARE = 0.688;
// Share of capital in firms inside the Growth Tax and worker trusts: corporations plus the engine's
// 70% multi-owner share of noncorporate value (passThroughEquityGdp comment, an engine assumption
// [U]): 0.688 + 0.70 x 0.312 = 0.906 [D].
export const GROWTH_TAX_CAPITAL_SHARE = NFC_CAPITAL_SHARE + 0.70 * (1 - NFC_CAPITAL_SHARE);
// Federal tax on nonfinancial corporate profits, an average rate, used in place of a marginal
// effective rate [U as a modeling choice; the inputs are S]: NFC taxes on corporate income, all
// levels (FRED B465RC1Q027SBEA) x the federal share of all corporate income taxes (B075RC1Q027SBEA /
// A054RC1Q027SBEA, 0.713 mean 2018-2025) / NFC profits with IVA and CCAdj (A463RC1Q027SBEA),
// mean 2018-2025 = 0.124 [S/D]. Repealed under the Accord.
export const FEDERAL_CORP_TAX_RATE = 0.124;
// State and local corporate income tax on NFC profits: (1.407% of GDP all levels, 2015-2025 mean,
// less 0.124 x 7.73% federal) / 7.73% = 0.058 [D]. Unchanged under the Accord.
export const STATE_CORP_TAX_RATE = (0.01407 - FEDERAL_CORP_TAX_RATE * 0.0773) / 0.0773;
// NFC profits with IVA and CCAdj over GDP, mean 2015-2025 (FRED A463RC1Q027SBEA / GDPA) [S].
export const NFC_PROFIT_GDP = 0.0773;
// NFC debt securities and loans (FRED BCNSDODNS) over GDP, mean 2015-2025 = 0.506; debt share of
// equity plus debt = 0.234 [S/D]. The equity-financed share of a marginal project is 1 - 0.234 [D],
// the market-value mix (an assumption that the marginal mix equals the average [U]).
export const NFC_DEBT_GDP = 0.506;
export const EQUITY_FINANCED_SHARE = 1 - 0.234;
// Nonfinancial corporate payouts, dividends plus net buybacks, over GDP, mean 2015-2024: Z.1 F.103
// net dividends (BOGZ1FA106121075Q) less net equity issuance (NCBCEBQ027S), over GDPA = 0.0575 [S/D].
export const NFC_PAYOUT_GDP = 0.0575;
// Equity value at Year 0: nonfinancial corporate equities at market value (Z.1 B.103, FRED
// NCBEILQ027S) over GDP, 2015-2025 mean 1.689 (the engine's startingEvRatio convention of a 2015-2025
// average) or 2.319 at 2025Q3 ($70.40T over FY2025 GDP $30.36T) [S]. Financial-firm and pass-through
// equity keep the engine's Z.1-based Year-0 values (financialEquityGdp, passThroughEquityGdp).
export const NFC_EQUITY_GDP = { avg2015_2025: 1.689, q3_2025: 70.397 / 30.36 };
// Equity premium over the rate on federal debt. Damodaran's implied US premium over the 10-year
// Treasury, January 2005-2025: mean 5.1%, range 4.1%-6.4% (histimpl.xls, quoted in red-team FINDINGS
// 4.10) [S]. By default the core solves for the premium that makes Year-0 current-law equity equal
// Z.1 (macroErpMode 'implied') and reports it against this range.
export const EQUITY_PREMIUM_DAMODARAN = { mean: 0.051, low: 0.041, high: 0.064 };

// ── Open economy ──
// Share of investment financed from abroad: minus (private plus government net lending, NIPA Table
// 5.1, FRED W994RC1A027NBEA + AD01RC1A027NBEA) over gross domestic investment (W170RC1A027NBEA),
// mean 2015-2024 = 0.132 [S/D]. Applied to net business investment.
export const FOREIGN_FINANCED_SHARE = 0.132;
// Rest of the world's share of US corporate equities at market value, 2025Q3: Z.1 L.133
// (BOGZ1LM263064105Q) over all domestic sectors' corporate equity liabilities (BOGZ1LM883164105Q)
// = 0.206 [S/D].
export const FOREIGN_EQUITY_SHARE = 0.206;
// Foreign and international holdings of federal debt held by the public, 2025Q3: FRED FDHBFIN over
// FYGFDPUN = 0.305 [S/D]. Held at this share of debt on both paths.
export const FOREIGN_DEBT_SHARE = 0.305;
// GNP less GDP, 2025 (FRED GNPA - GDPA): -$15.2B, -0.05% of GDP [S]. Net income paid abroad at Year 0.
export const NET_INCOME_PAID_ABROAD_GDP_2025 = -(30_846.099 - 30_861.292) / 30_861.292;

// ── Interest-rate closure ──
// Real rate = base + debt term + national-saving term + demographic term, nominal = real + inflation.
// Base: the engine's 3.5% nominal at 100% debt (baseInterestRate, reflexivityThreshold; CBO's 3.4%
// average rate on debt held by the public in 2025, FINDINGS 3.5) less its 2.5% inflation = 1.0% [D].
// Debt term: 2 bp per point of debt held by the public over GDP, both directions (ruled 2026-11-30,
// Neveu and Schafer 2024; the engine's interestReflexivity).
// Demographic term: 0.8 points of real rate per point of labor-supply growth [D] from Gagnon,
// Johannsen and Lopez-Salido, "Understanding the New Normal: The Role of Demographics," FEDS
// 2016-080 (working-paper version of IMF Economic Review 2021; the journal version was not
// fetched): demographics lowered the equilibrium real rate 1 1/4 points and real GDP growth 1 1/4
// points from 1980 to 2015, the growth decline "primarily through lower growth in the labor supply"
// (p. 3); of the rate decline, falling fertility and rising employment rates contribute 1/2 point
// each and longer life 1/4 point (pp. 4, 19). The labor-supply factors give 1.0 point of rate for
// about 1.25 points of growth: 1.0 / 1.25 = 0.8. The model is closed-economy and holds net migration
// at baseline (p. 19, fn. 14), so the ratio is read across from fertility and participation shocks to
// added residents.
export const DEMOGRAPHIC_RATE_ELASTICITY = 0.8;
// National-saving term: the framework asks for a response to private saving. The core has no
// private-saving model (life-cycle model tabled, DECISIONS 2026-12-07), so private saving is held
// at its sourced share of GDP on both paths and the term is zero by construction. Gross private
// saving, NIPA Table 5.1 (FRED A126RC1A027NBEA / GDPA), mean 2015-2024 = 0.224 [S]. Elasticity [U],
// not set. Public saving enters through the ruled debt term only, to avoid counting it twice.
export const PRIVATE_SAVING_GDP = 0.224;
export const SAVING_RATE_ELASTICITY = null;
