// Inputs to the macro core (growth core, company values from Tobin's q, interest-rate closure).
// Spec: docs/framework.md sections 2-3 and docs/handoffs/theory/BUILD-BRIEF.md pieces 1-3.
//
// Provenance: FRED series fetched 2026-12-07 by scripts/measures/fetch-sources.mjs into
// scripts/measures/data/ (summary.json holds the statistics quoted below). Tags:
//   [S] sourced (publisher, table, series id), [D] derived (arithmetic shown), [U] unsourced.
// No randomness anywhere in the core.
import { Q_AR1 } from '@/lib/macro/shock-history';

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
// Equity premium in the user cost (ruled 2026-12-07, sixth ruling): Damodaran's implied US premium
// over the 10-year Treasury, trailing 12-month cash flows, 1 October 2025 (start of FY2026, engine
// Year 1): 4.01% (ERPbymonth.xlsx, fetched 2026-12-07 by scripts/measures/damodaran-erp.py into
// scripts/measures/data/damodaran_erp.csv; latest, 1 December 2026: 3.97%) [S]. Cases 1 point either
// side (EQUITY_PREMIUM_CASE_SPREAD). The core applies it over the average rate on federal debt, not
// the 10-year rate [U].
export const EQUITY_PREMIUM_DAMODARAN_2025_10 = 0.0401;
// Check only: January 2005-2025 mean 5.1%, range 4.1%-6.4% (histimpl.xls, red-team FINDINGS 4.10) [S].
export const EQUITY_PREMIUM_DAMODARAN = { mean: 0.051, low: 0.041, high: 0.064 };

// ── Company values: Tobin's q (ruled 2026-12-07, sixth ruling) ──
// Nonfinancial corporate value (equity plus debt) = q x replacement cost of nonfinancial assets.
// Replacement cost: Z.1 B.103 nonresidential structures, equipment and intellectual property at
// current cost (BOGZ1FL105013865A), residential structures (BOGZ1FL105012665A) and equipment
// (BOGZ1FL105012265A) at current cost, and inventories (NCBICBA027N); land excluded. Mean over GDP
// (GDPA), 2015-2025 = 0.992 [S/D]. It moves with the core's capital times the price level.
// No Z.1 q ratio series was found on FRED, so q is built from these series.
export const NFC_REPLACEMENT_COST_GDP = 0.9917;
// Year-0 q = (NFC equity + debt) / replacement cost, 2015-2025 means of each over GDP:
// (1.689 + 0.506) / 0.992 = 2.214 [S/D] (summary.json nfcTobinQ.ratioOfMeans2015_2025). The core sets
// q0 = (Year-0 equity + debt) / replacement cost, which is this value at the default equity target.
// Checks: mean of year-end ratios 2015-2025 2.305; year-end 2025 2.915 [S/D].
export const NFC_TOBIN_Q_2015_2025 = 2.214;
// q moves with Hayashi's (1982, Econometrica 50(1)) steady-state marginal q excluding the federal tax,
// x = (1 - state tax) x marginal product of capital / (required return + depreciation), relative to
// its Year-0 value, and its deviation decays toward the path's Year-0 level at this speed each year.
// Speed = 1 - rho, rho from an AR(1) with a constant on ln q, Fed Z.1 nonfinancial-corporate Tobin's
// q at year-end (the q0 construction), OLS 1950-2025: rho = 0.9753 (SE 0.0334), constant 0.0238 (SE
// 0.0147), residual SD 0.120, n = 76; 1951-2025: rho 0.9762 (SE 0.0342) (scripts/measures/shock-history.py,
// src/lib/macro/shock-history.js Q_AR1) [D]. The 95% interval for rho includes 1. Theory-session call
// (Claude's interpretation, 2026-12-07; Brayden may reverse): replaces the [U] 0.15, which was set equal
// to the capital adjustment speed. The decay of the repeal gain (valuation.js) uses the same speed.
export const Q_REVERSION_SPEED = 1 - Q_AR1.rho;
// Corporate tax repeal raises q at enactment: 10%, cases 6.5% and 15% (ruled 4.9) [S, as ruled].
// The increase reverts toward the pre-enactment level at Q_REVERSION_SPEED (valuation.js).
// Pass-throughs pay no corporate tax and get no increase.
export const Q_REPEAL = { central: 0.10, low: 0.065, high: 0.15 };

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

// ── Interest-rate closure (ruled 2026-12-07, fourth ruling) ──
// Treasury rate (nominal) = world real rate + s x (debt held by the public / GDP - Year-0 level)
// + inflation. Business investment follows the user cost at the Treasury real rate plus the equity
// premium; domestic saving less domestic investment is borrowed from abroad (reported; it moves net
// foreign liabilities and net income paid abroad, not the rate).
// Net private saving, held at a constant share: gross private saving (NIPA Table 5.1, FRED
// A126RC1A027NBEA) 22.38% of GDP less private consumption of fixed capital (A024RC1A027NBEA) 13.47%
// = 8.91% of GDP, mean 2015-2024; NIPA's net private saving (W202RC1A027NBEA) gives the same 8.91%
// [S/D]. Applied to national income.
export const NET_PRIVATE_SAVING_RATE = 0.0891;
// Debt effect on the Treasury rate, basis points per point of debt/GDP: 2 central, 1 and 3 cases
// (ruled 2026-12-07; Laubach 2009; Neveu and Schafer 2024, 2.0) [S, as ruled]. A reduced form: it
// includes crowding out and the convenience yield.
export const DEBT_RATE_BP = { central: 2, low: 1, high: 3 };
// Range of the regressor behind the 2 bp estimate: CBO's five-year-ahead projected debt held by the
// public, 83 projections from January 1976 to February 2023 (Neveu and Schafer 2024, CBO WP 2024-05,
// pub 60314, p. 14), read from its Figure 3 (p. 16): lowest 7.3% of GDP (1981), highest 107.2% (2020)
// [S/D: scripts/measures/cbo-dsir-range.py, data/cbo-dsir-range.json]. Below the lowest level the
// debt term is held at its value there (interest-rate.js debtTermOf); above the highest it stays
// linear (not bounded).
export const DEBT_RATE_SAMPLE_GDP = { min: 0.073, max: 1.072 };
// Average maturity of marketable Treasury debt, 5.906 years (70.9 months) at the end of FY2025 [S/D]:
// outstanding-weighted remaining maturity of every security in the Monthly Statement of the Public
// Debt, Table III, 2025-09-30 (Fiscal Data API; scripts/measures/debt-maturity.py, result and URLs
// in scripts/measures/data/treasury/debt-maturity.json); 5.73 years at 2026-11-30. Used only by the
// earlier single-rate rollover (p.macroDebtRollover = 'average': each year 1/5.906 of the stock plus
// net new borrowing reprices), kept for comparison. p.macroDebtMaturityYears = 0 turns the rollover off.
export const DEBT_AVERAGE_MATURITY_YEARS = 5.906;
// Maturity profile of marketable Treasury debt at 2025-09-30 [S/D]: entry k-1 is the share of the
// outstanding amount repricing in year bucket (k-1, k] after the record date, k = 1..30 (same MSPD
// Table III detail and script as above; TIPS at their inflation-adjusted amount). Floating-rate notes
// are counted at their weekly reset to the 13-week bill rate, not at maturity, since that is when
// they reprice: 33.9% reprices within 12 months (32.7% with FRNs counted to maturity,
// DEBT_MATURITY_PROFILE_FRN_TO_MATURITY, p.macroDebtFrnAtReset = false). The default rollover
// (p.macroDebtRollover = 'profile'; interest-rate.js profileRolledComponent) holds the stock's
// remaining-maturity mix at this profile every year, so a lasting change in the debt feedback
// reaches the rate on the stock by the cumulative share repricing within n years after n years
// (33.9% in the first, 61.0% by the fourth, 81.8% by the tenth, all by the thirtieth) [U: constant composition].
export const DEBT_MATURITY_PROFILE = [0.339105, 0.109806, 0.08834, 0.072639, 0.066759, 0.040585, 0.039621, 0.020411, 0.020489, 0.020695, 0.000888, 0.001279, 0.001616, 0.003572, 0.011268, 0.017993, 0.014362, 0.012432, 0.012534, 0.01223, 0.006365, 0.006325, 0.007053, 0.008408, 0.010169, 0.012889, 0.011656, 0.0096, 0.01032, 0.010588];
export const DEBT_MATURITY_PROFILE_FRN_TO_MATURITY = [0.327221, 0.121689, 0.08834, 0.072639, 0.066759, 0.040585, 0.039621, 0.020411, 0.020489, 0.020695, 0.000888, 0.001279, 0.001616, 0.003572, 0.011268, 0.017993, 0.014362, 0.012432, 0.012534, 0.01223, 0.006365, 0.006325, 0.007053, 0.008408, 0.010169, 0.012889, 0.011656, 0.0096, 0.01032, 0.010588];
// World real rate, case A ('flat'): 1.07% [S/D]. New York Fed, Holston-Laubach-Williams one-sided
// estimates of r* (current-estimates spreadsheet, final data point 2026Q2, fetched 2026-12-07 by
// scripts/measures/hlw-rstar.py into scripts/measures/data/hlw_rstar.csv): Canada 1.92% and euro
// area 0.21% in 2025Q3, simple average 1.07% (equal weights are a modeling choice [U]); 2015-2024
// means average 1.10%; last eight quarters 1.01%. HLW r* is a short-term neutral policy rate.
// Case B ('cbo', default pending Brayden's ruling): CBO's projected average real rate on debt held
// by the public, net of the debt effect on CBO's own debt path (interest-rate.js worldRealRate). It
// adds the term premium and maturity mix in the average rate on federal debt, which a short-term
// neutral rate leaves out.
export const WORLD_REAL_RATE = 0.0107;
// Equity premium cases: 1 point either side of the central value (macroErp).
export const EQUITY_PREMIUM_CASE_SPREAD = 0.01;
// ── Deficit offsets (ruled 2026-12-07, sixth ruling) ──
// CBO's long-term (Solow-type) model: "When the deficit increases by 1 dollar, private saving is
// estimated to rise by 43 cents (national saving falls by 57 cents), and net capital inflows rise by
// 24 cents, ultimately leaving a decline of 33 cents in investment. Range of estimates: The decline
// in investment ranges from 15 cents to 50 cents." CBO (Wendy Edelberg), "CBO's Assessment of the
// Long-Term Budget Outlook and Its Approach to Dynamic Analysis," February 23, 2017, publication
// 52430, slide 30; same text in "Dynamic Analysis at CBO," March 7, 2016, publication 51286.
// Excerpt and URLs: scripts/measures/data/cbo-deficit-offsets.txt [S].
// Targets per dollar of federal borrowing above the Year-0 ratio to GDP: private saving +43 cents,
// domestic investment -33 cents (calibrated through DEFICIT_SAVING_COEF and DEFICIT_CROWDING);
// borrowing from abroad is the remainder.
export const DEFICIT_OFFSETS = { privateSaving: 0.43, foreign: 0.24, investment: 0.33, investmentLow: 0.15, investmentHigh: 0.50 };
// Year-0 federal deficit: FY2025 $1,775.4B (FRED FYFSD, Treasury/OMB) [S]; over FY2025 GDP
// (startingGdp) = 5.85% of GDP [D]. The reference for added borrowing on both paths.
export const FEDERAL_DEFICIT_FY2025 = 1775.357e9;
// Both coefficients are calibrated by scripts/measures/calibrate-crowding.mjs on current law with a
// permanent added deficit of 1% of trend GDP, cumulated over Years 1-35, at the central case [D]:
// Private saving offset per dollar of added borrowing, set so the total private saving response,
// including lower saving out of lower national income, is 43 cents.
export const DEFICIT_SAVING_COEF = 0.5064;
// Direct crowding of business capital: the capital target falls by this many real dollars per real
// dollar of cumulated added borrowing, set so domestic investment (business net investment plus the
// residual other investment, which scales with GDP) falls 33 cents per dollar, counting the fall
// that comes through the debt effect on the Treasury rate (15 cents with this term at zero).
export const DEFICIT_CROWDING = 0.1952;
// Validation targets only (not used in the model).
// Saving-investment: OLS slope of the yearly change in net domestic investment / GDP (FRED
// W171RC1A027NBEA) on the change in net national saving / GDP (W201RC1A027NBEA), US 1990-2024 = 0.69
// [D from S]; Feldstein and Horioka (1980) 0.89 gross, 0.94 net.
export const SAVING_INVESTMENT_SLOPE_US = 0.69;
// Twin deficits: current-account response to a 1-point rise in the government budget balance, %
// of GDP. Chinn and Ito, NBER Working Paper 11761 (November 2005): 0.19 for industrial countries
// (Table 2), 0.21 with institutional controls (abstract); robustness range 0.1 to 0.5 as summarized
// in Chinn, Eichengreen and Ito, NBER Working Paper 17513 (October 2011), p. 3, which also quotes
// Abbas et al. (2010) at 0.2 to 0.3 (footnote 15) [S].
export const TWIN_DEFICIT_RANGE = { chinnIto2005: 0.19, withInstitutions: 0.21, low: 0.1, high: 0.5 };
// Rigid noninterest spending's response to a GDP-level shock in the draws (card 6, 2026-12-09): a 1%
// lower GDP level lowers it 0.090% [S/D]. CBO, How Changes in Economic Conditions Might Affect the
// Federal Budget: 2026 to 2036 (April 2026, pub 62257), slower productivity growth: GDP -1.3% in 2036
// (Table 1, p. 4), mandatory outlays -$11B in 2036 and no discretionary change (Table 2, p. 7),
// against CBO's 2036 noninterest outlays of $9,373B (19.848% of GDP); revenues -$122B, elasticity
// 1.12 (scripts/measures/cbo-rules-of-thumb.mjs, data/cbo-rules-of-thumb.json). Over 2027-2036 the
// noninterest change is 0.083 of the revenue change ($51B of $614B). Measured at CBO's 10-year
// horizon. Used only by the earlier flat response (p.macroSpendingResponse = 'flat', held at every
// horizon of a draw); it anchors SPENDING_GDP_RESPONSE. p.macroSpendingGdpElasticity = 0 turns it off.
export const NONINTEREST_OUTLAY_GDP_ELASTICITY = 0.090;
// Rigid noninterest spending's response to a lasting change in the GDP level, by years since the
// change (entry h; h = 0 the year of the change; the last entry holds after h = 60) [S/D/U]: one
// response for GDP the Accord creates and GDP a shock draw moves (default, p.macroSpendingResponse =
// 'horizon'; fiscal-engine.js spendingResponse). Derivation, sources and the [U] readings:
// scripts/measures/spending-gdp-response.py, data/spending-gdp-response.json. Weights are CBO's 2036
// noninterest shares (LTBO 2026, pub 62044, Table 4). Social Security: a worker's PIA follows the
// AWI of the year he turns 60 (Social Security Act sec. 215), so a change reaches benefits as cohorts
// turn over (life-table survivors, 0 at h = 0-1, half by h = 12, all by h = 40). Discretionary: 0
// inside CBO's 10-year window (funding grows with inflation), a fixed share of GDP from 2040 in the
// extended baseline, so 1 from h = 14. Health: the residual that makes the mean of h = 0-9 equal CBO's
// 0.090 (pub 62257, Tables 1-2) inside the window, 0.114; after it, CBO's extended baseline ties
// per-enrollee growth to potential GDP per person: 'level' (default) reads that as full pass-through
// from h = 11, 'locked' keeps the year-10 gap (p.macroHealthSpendingLongRun). Other mandatory: 0.
// Totals: 0.04 at h = 0, 0.16 at h = 10, 0.81 at h = 20, 0.87 from h = 40 ('locked': 0.58).
export const SPENDING_GDP_RESPONSE = {
  level: [0.0383, 0.0383, 0.0535, 0.0684, 0.083, 0.0972, 0.1111, 0.1247, 0.1379, 0.1507, 0.1632, 0.5335, 0.6057, 0.6776, 0.7491, 0.7597, 0.7698, 0.7796, 0.7889, 0.7977, 0.8061, 0.814, 0.8214, 0.8283, 0.8347, 0.8405, 0.8459, 0.8507, 0.8549, 0.8587, 0.8619, 0.8647, 0.867, 0.8689, 0.8704, 0.8716, 0.8725, 0.8731, 0.8736, 0.874, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742, 0.8742],
  locked: [0.0383, 0.0383, 0.0535, 0.0684, 0.083, 0.0972, 0.1111, 0.1247, 0.1379, 0.1507, 0.1632, 0.2358, 0.308, 0.3799, 0.4514, 0.462, 0.4721, 0.4819, 0.4912, 0.5, 0.5084, 0.5163, 0.5237, 0.5306, 0.537, 0.5428, 0.5482, 0.553, 0.5572, 0.561, 0.5642, 0.567, 0.5693, 0.5712, 0.5727, 0.5739, 0.5748, 0.5754, 0.5759, 0.5763, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765, 0.5765],
};
// Social Security's own component of SPENDING_GDP_RESPONSE, by years since the change (same
// derivation: the PIA follows the AWI of the year a worker turns 60, so a lasting change in the wage
// level reaches benefits as cohorts turn over; spending-gdp-response.json socialSecurity.e) [S/D/U].
// Sizes the OASDI trust funds' cost (fiscal-engine.js ssCost) and added residents' benefits, so they
// follow GDP the way the Social Security part of rigid spending does (p.macroSsCostResponse =
// 'horizon', default; 'level' restores the earlier one-for-one scaling with the GDP level).
export const SPENDING_GDP_RESPONSE_SS = [0.0, 0.0, 0.0514, 0.1018, 0.1509, 0.199, 0.2459, 0.2917, 0.3362, 0.3796, 0.4217, 0.4626, 0.5022, 0.5406, 0.5776, 0.6133, 0.6476, 0.6805, 0.7119, 0.7417, 0.77, 0.7967, 0.8217, 0.845, 0.8666, 0.8863, 0.9043, 0.9206, 0.935, 0.9476, 0.9586, 0.9679, 0.9756, 0.982, 0.9871, 0.9911, 0.9942, 0.9964, 0.9981, 0.9992, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0];
// Market-access threshold, debt held by the public / GDP: 259.03%, the highest UK public debt ratio
// (1946) in the Bank of England's millennium dataset (v3.1, sheet A1; scripts/measures/market-access.py,
// data/market-access.json) [S/D]. Reports stop a path when its debt passes it (framework.md section 3);
// in a shock draw the engine stops reading the TFP shock off current law once its debt has passed it
// (growth-core.js outputCL).
export const MARKET_ACCESS_DEBT_GDP = 2.5903;
