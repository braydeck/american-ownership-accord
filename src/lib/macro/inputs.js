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
// 4.10) [S]. The core's default premium is EQUITY_PREMIUM_CASES.central below; macroErpMode
// 'implied' solves for the premium that makes Year-0 current-law equity equal Z.1.
export const EQUITY_PREMIUM_DAMODARAN = { mean: 0.051, low: 0.041, high: 0.064 };

// ── Open economy ──
// Share of investment financed from abroad: minus (private plus government net lending, NIPA Table
// 5.1, FRED W994RC1A027NBEA + AD01RC1A027NBEA) over gross domestic investment (W170RC1A027NBEA),
// mean 2015-2024 = 0.132 [S/D]. The core applies it to current law's Year-1 gross business investment
// to set the baseline split of business investment between domestic and foreign financing; changes
// from there follow SAVING_RETENTION.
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

// ── Interest-rate closure (ruled 2026-12-07) ──
// The Treasury rate is the return on capital less the equity premium. Capital is set partly by
// national saving (Solow-style) and partly by investment that answers to a world return (partial
// openness), so deficits and faster labor growth raise the return through capital per worker.
// Net private saving, held at a constant share: gross private saving (NIPA Table 5.1, FRED
// A126RC1A027NBEA) 22.38% of GDP less private consumption of fixed capital (A024RC1A027NBEA) 13.47%
// = 8.91% of GDP, mean 2015-2024; NIPA's net private saving (W202RC1A027NBEA) gives the same 8.91%
// [S/D]. Applied to national income.
export const NET_PRIVATE_SAVING_RATE = 0.0891;
// Saving retention: the share of a change in domestic net saving that stays in domestic investment.
// OLS slope of the yearly change in net domestic investment / GDP (FRED W171RC1A027NBEA) on the
// change in net national saving / GDP (W201RC1A027NBEA), US 1990-2024 = 0.69 [D from S]. The original
// Feldstein and Horioka estimate (NBER WP 310, 1979, published Economic Journal 1980; 16 OECD
// countries 1960-74) is 0.89 on gross and 0.94 on net flows, 0.867 with gross saving as the
// instrument for net (pp. 18-19) [S, earlier period]. The rest of investment follows the user-cost
// target at a world return held at the Year-1 rate.
export const SAVING_RETENTION = 0.69;
// The premium of the return on capital over the Treasury rate is the equity premium (EQUITY_PREMIUM
// cases below). The production function's net marginal product (alpha Y/K - depreciation, about 19.7%
// at Year 0) is far above any measured return to capital, because alpha Y includes returns to land,
// unmeasured intangibles and rents. The return to reproducible capital is taken as a fixed share of
// alpha Y/K, set so current law's Year-1 Treasury rate equals the engine's 3.5% nominal (CBO: 3.44% in
// FY2026, cbo-baseline.js) [D, calibrated].
// Equity premium cases (ruled 2026-12-07): central 3.84%, the premium that made Year-0 current-law
// equity equal Z.1 under the core's first closure (core report of 2026-12-07, commit 4769a8f), kept
// as a fixed value; low 3%, high 5%. macroErpMode 'implied' re-solves it on the current closure.
export const EQUITY_PREMIUM_CASES = { central: 0.0384, low: 0.03, high: 0.05 };
