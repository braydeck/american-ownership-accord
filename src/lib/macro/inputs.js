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
// 4.10) [S]. Check only; the core's default (macroErpMode 'implied') solves for the premium that
// makes Year-0 current-law equity equal Z.1.
export const EQUITY_PREMIUM_DAMODARAN = { mean: 0.051, low: 0.041, high: 0.064 };

// ── Open economy ──
// Rest of the world's share of US corporate equities at market value, 2025Q3: Z.1 L.133
// (BOGZ1LM263064105Q) over all domestic sectors' corporate equity liabilities (BOGZ1LM883164105Q)
// = 0.206 [S/D]. Part of the Year-0 foreign portfolio, held at this share and diluted by the public
// fund and worker trusts.
export const FOREIGN_EQUITY_SHARE = 0.206;
// Foreign and international holdings of federal debt held by the public, 2025Q3: FRED FDHBFIN over
// FYGFDPUN = 0.305 [S/D]. Part of the Year-0 foreign portfolio, held at this share of Year-0 debt
// scaled with GDP.
export const FOREIGN_DEBT_SHARE = 0.305;
// GNP less GDP, 2025 (FRED GNPA - GDPA): -$15.2B, -0.05% of GDP [S]. Net income paid abroad at Year 0.
export const NET_INCOME_PAID_ABROAD_GDP_2025 = -(30_846.099 - 30_861.292) / 30_861.292;
// Net foreign liabilities at Year 0: minus the US net international investment position at the end
// of FY2025 (BEA, FRED IIPUSNETIQ, 2025Q3) $22.04T, over FY2025 GDP (startingGdp) [S/D]. The
// position moves only with net borrowing from abroad; valuation changes are not modeled [U].
export const NET_FOREIGN_LIABILITIES_T_2025Q3 = 22.041007;
// Net borrowing from abroad, minus (private plus government net lending, NIPA Table 5.1, FRED
// W994RC1A027NBEA + AD01RC1A027NBEA) over GDP (GDPA), mean 2015-2024 = 2.84% [S/D]. Current law's
// Year-1 borrowing from abroad is set to it (calibrates the residual for investment outside the
// core's business capital, net of saving outside private and federal saving).
export const FOREIGN_BORROWING_GDP = 0.0284;

// ── Interest-rate closure (ruled 2026-12-07, second ruling) ──
// US real rate = world real rate + a premium that rises with net foreign liabilities over GDP above
// their Year-0 level (the debt-elastic premium of Schmitt-Grohe and Uribe 2003, JIE). Business
// investment follows the user cost at that rate plus the equity premium; domestic saving less
// domestic investment is borrowed from abroad. Treasury rate = US real rate + inflation, clamped.
// Net private saving, held at a constant share: gross private saving (NIPA Table 5.1, FRED
// A126RC1A027NBEA) 22.38% of GDP less private consumption of fixed capital (A024RC1A027NBEA) 13.47%
// = 8.91% of GDP, mean 2015-2024; NIPA's net private saving (W202RC1A027NBEA) gives the same 8.91%
// [S/D]. Applied to national income.
export const NET_PRIVATE_SAVING_RATE = 0.0891;
// World real rate: 1%, held flat [S/D]. New York Fed, Holston-Laubach-Williams one-sided estimates of
// r* (current-estimates spreadsheet, final data point 2026Q2, fetched 2026-12-07 by
// scripts/measures/hlw-rstar.py into scripts/measures/data/hlw_rstar.csv): Canada 1.92% and euro
// area 0.21% in 2025Q3, simple average 1.07%; 2015-2024 means 1.71% and 0.48%, average 1.10%; last
// eight quarters 1.86% and 0.16%, average 1.01%. The unweighted average of the two is a modeling
// choice [U]. It equals the engine's base rate on debt (3.5%) less its inflation (2.5%), so current
// law's Year-1 Treasury rate is 3.5% (CBO's FY2026 average rate is 3.44%, cbo-baseline.js).
// Stress case only, 'cbo' (macroWorldRate): CBO's average rate on debt less CBO's GDP price
// inflation (CBO_ECON), 0.77% in 2026 rising to 2.17% by 2056, a US projection.
export const WORLD_REAL_RATE = 0.01;
// Treasury convenience yield: semi-elasticity of the spread between Moody's Aaa long-maturity
// corporate yields and long-maturity (> 10 years) Treasury yields, in percent, on log(privately held
// Treasury debt / GDP): -0.77 [S]. Krishnamurthy and Vissing-Jorgensen, "The Demand for Treasury
// Debt," NBER Working Paper 12881 (January 2007), Table I-A, Panel A, column (1), OLS, annual
// 1925-2005, N = 81 (Newey-West t = 8.09); with the Baa-Aaa control -0.70 (column 2); GLS AR(1)
// -0.63 and -0.55 (Panel B). Only the working-paper version was obtained; the JPE (2012) version
// was not checked. Specification used: convenience yield = A + B ln(debt held by the public / GDP),
// B = -0.0077 per unit of log debt/GDP. The table does not report A; the level is set so the
// convenience yield is zero at the Year-0 debt ratio, so current law's Year-1 rate is 3.5% (the
// 1% world rate is read as the safe real rate at Year-0 debt). Debt held by the public includes
// the Federal Reserve's holdings, as KVJ's privately held debt does.
export const CONVENIENCE_YIELD_SEMI_ELASTICITY = -0.0077;
// Premium slope, basis points of US real rate per point of net foreign liabilities to GDP above the
// Year-0 level [D, calibrated; scripts/measures/calibrate-closure.mjs, output/measures/
// closure-calibration.json]. Target (ruled 2026-12-07): current law's Treasury rate rises 2 bp per point
// of federal debt over GDP (OLS on the path), 1 and 3 bp as cases (Laubach 2009; Neveu and Schafer
// 2024). Searched over slopes at which current law's rate never clamps (0 to 5.7 bp):
//   Years 1-35: no positive slope reaches 1, 2 or 3 bp; net foreign liabilities fall (72.6% to about
//     61-70% of GDP) while debt rises, so the premium term is negative. Maximum 0.62 bp at slope 0
//     (convenience yield alone).
//   Years 1-75: 1 bp at slope 0.962; 2 and 3 bp unreachable, maximum 1.965 bp at slope 3.344.
// central: the Years 1-75 maximum; low: the Years 1-75 1 bp slope; high: none (3 bp unreachable);
// convenienceOnly: slope 0, the Years 1-35 maximum.
export const NFL_PREMIUM_BP = { central: 3.344, low: 0.962, high: null, convenienceOnly: 0 };
// Equity premium (ruled 2026-12-07, second ruling): central = the premium that makes Year-0
// current-law equity equal Z.1, re-solved on this closure (macroErpMode 'implied'); low and high
// cases are 1 point either side (macroErp).
export const EQUITY_PREMIUM_CASE_SPREAD = 0.01;
// Saving-investment validation target only (not used in the model): OLS slope of the yearly change
// in net domestic investment / GDP (FRED W171RC1A027NBEA) on the change in net national saving / GDP
// (W201RC1A027NBEA), US 1990-2024 = 0.69 [D from S]; Feldstein and Horioka (1980) 0.89 gross, 0.94 net.
export const SAVING_INVESTMENT_SLOPE_US = 0.69;
