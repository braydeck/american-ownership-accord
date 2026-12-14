// Shared fiscal engine for the American Ownership Accord. Every page runs this model.
// Design decisions are recorded in docs/engine-spec-2026-10-07.md.
//
// UNITS: everything this module returns is NOMINAL. Year 0 is FY2025 and rows carry
// `priceLevel`, so pages that present real dollars deflate at the boundary:
// realValue = nominalValue / row.priceLevel. See realGrantSeries and householdFiscalSeries.
import { lvtFiscalBreakdown, LAND_GROWTH_ELASTICITY } from '@/lib/land';
import { buildingCreditGdpAt, underwaterDeferShareAt, underwaterCoverPerLandAt, DEFERRAL_TAKEUP, OWNER65_LAND_SHARE, LIEN_EXIT_RATE } from '@/lib/land-credit';
import { incomeTaxSplitForFiscal, INCOME_TAX_DEFAULTS, accordSchedule, accordScheduleTax, accordMarginalRate,
  clMarginalRate, ssAboveCapBase, earnersPerFiler, SS_CAP_SNAPSHOT, SS_CAP_2025, SS_RATE, etiTopFloor, bracketPoints, CORE_BRACKETS } from '@/lib/income-tax';
import { BRACKETS } from '@/lib/brackets';
import { AGE_SHARE, AGE_QX, AGE_EX, RMD_DIVISOR } from '@/lib/age-profile';
import { inheritanceTax, ESTATE_GIFT_TAX_GDP, inheritanceNetOfRealization } from '@/lib/inheritance';
import { withTopEndDefaults, cgSharesFor, realizationGdpFor, accordTopGainsRate, deathInterestFactor, borrowingTaxYear, exitTaxYear, trustRealizationYear, likeKindYear } from '@/lib/top-end';
import { keptWeighted, BUDGET_MIX } from '@/lib/program-phase';
import { retirementYear, EMPLOYER_CREDITED_PAYROLL_SHARE, NONCOVERED_SLG_PAYROLL_GDP, slgCoveredShare } from '@/lib/retirement';
// Germany-model phase-in (decided 2026-12-03): a beneficiary's share of today's untaxed Social
// Security that becomes taxable is the share of a 35-year career worked under the Accord with
// deductible contributions. Beneficiaries 65+ by age (2024 age mix), retiring at 65.
export function ssBenefitPhase(yr) {
  let w = 0, t = 0;
  for (let a = 65; a < AGE_SHARE.length; a++) { w += AGE_SHARE[a]; t += AGE_SHARE[a] * Math.min(1, Math.max(0, yr - (a - 65)) / 35); }
  return w > 0 ? t / w : 0;
}
import { STABLE_RENT_FRAC, pollutionFeeReal } from '@/lib/rent-taxes';
import { HOUSING_DEFAULTS, stepHousing, initialHousingState, CL_COMPLETIONS_0 } from '@/lib/housing';
import { healthShockPath, HEALTH_SHOCK_SD, HEALTH_SHOCK_TRIGGER_SD } from '@/lib/macro/shocks';
import { cboFiscalShares, CBO_REV_MIX_2026 } from '@/lib/cbo-baseline';
import { initMacro, outputCL, outputAccord, corporateYear, valuesYear, valuesYear0, rateYear, savingYear, nationalIncomeYear, recordShare, yearInflation, exUsYear } from '@/lib/macro/growth-core';
import { runWithMacroCore } from '@/lib/macro/driver';
import { householdCoreSeries } from '@/lib/macro/household-core';
import { creditInit, creditYear } from '@/lib/macro/homeowner-credit';
import SALE_OUTLAYS from '@/lib/macro/sale-outlays.json';
import { FEDERAL_CORP_TAX_RATE, GROWTH_TAX_CAPITAL_SHARE, NONINTEREST_OUTLAY_GDP_ELASTICITY, SPENDING_GDP_RESPONSE, SPENDING_GDP_RESPONSE_SS, MARKET_ACCESS_DEBT_GDP } from '@/lib/macro/inputs';
import { HEALTH_DEFAULTS, healthExemptFor, healthFiscalYear, clFederalHealthGdp, clPremiumOffsetRevenueRate, clHealthIndex, HEALTH_GDP_2024, medicareGdp, costShareAbsorbed, untyingGdpGain, convertedWageTaxRates, convertedWagePerFiler, FICA_RATE, workerPremiumPerFiler, oopPerFiler, nongroupPremiumPerFiler, CORE_HEALTH_PER_FILER, coreConvertedWagePerFiler } from '@/lib/health';

const BASE_PARAMS = {
  // ── Corporate base and the Growth Tax ──
  growthTaxRate:          0.21,   // canonical §1.1/§2.4: 21% on EV growth
  // Invested-capital credit (ruled 2026-11-30): the Growth Tax base is the rise in EV less net new
  // capital put into the firm, taken as a share of EV each year. 2.82% of GDP (net private
  // nonresidential fixed investment, 2015-2025 average; BEA NIPA 5.2.5 via FRED, PNFIA less
  // A753RC1A027NBEA, over GDPA) / 3.55, the engine's EV/GDP.
  growthTaxCapitalCredit: 0.00795,
  equityExciseRate:       0.042,  // canonical §6.2: 4.2%/yr → 21% worker equity in 5 yrs
  smallFirmEvShare:       0.08,   // share of corporate EV in Tier 1 firms (<$10M EV), outside the worker trust (assumption)
  smallFirmHeadcountShare: 0.031, // share of value in firms under $10M EV brought into worker trusts by the headcount test, phase-in weighted (Census SUSB 2022, scripts/susb-headcount-share.py; decided 2026-10-26)
  phaseInBandEvShare:     0.03,   // share of all EV in firms worth $10M-$20M, whose worker-trust target phases from 0% to 21% (assumption; decided 2026-10-26)
  creditCapFrac:          0.20,   // codetermination credits offset up to 20% of Growth Tax
  startingEvRatio:        2.4,    // EV/GDP at Year 0: 2015–25 average of nonfinancial equity + debt (Fed Z.1)
  // Financial corporations in the Growth Tax and worker trusts (decided 2026-10-18), on the market
  // value of their equity: $23.19T of financial-sector equity at end-2025 less $14.23T of ETF and
  // other investment-fund shares, which hold already-taxed companies (Fed Z.1). REITs are in;
  // cooperatives (mutual insurers, credit unions) have no shares and are out. Assumption: the
  // same payout yield as nonfinancial corporations.
  financialGrowthTaxOn:   true,
  financialEquityGdp:     0.295,
  // Pass-through entities (partnerships, LLCs) in the Growth Tax and worker trusts on the same
  // terms as corporations (decided 2026-10-19), paying in new nonvoting ownership interests.
  // Base: nonfinancial noncorporate net worth at market value, $15.96T at 2025:Q4 (Fed Z.1
  // B.104), times the share held by multi-owner entities. Sole proprietorships and individual
  // landlords have no separate equity and stay out. Assumption: entities hold 70%. They paid no
  // corporate tax, so repeal does not revalue them. Same payout yield as corporations.
  passThroughGrowthTaxOn: true,
  passThroughEquityGdp:   0.368,  // 0.70 × $15.96T / $30.36T
  passThroughSmallShare:  0.20,   // share of pass-through value in entities under $10M, outside the worker trust (assumption)
  revaluationOn:          true,   // one-time rise in corporate value from repealing the corporate tax
  revaluationPct:         0.18,   // central of +13% to +27% (1/(1−t), capital share of incidence)
  entrantShare:           0.015,  // new firms + net issuance as a share of EV per year (Bernstein & Arnott)
  payoutGdpStart:         0.062,  // dividends + net buybacks, % of GDP, Year 1
  payoutGdpMature:        0.082,  // by Year 20; below the ~8–9% cash-flow ceiling with no corporate tax
  // ── The AMCF ──
  citizenScripShare:      0.35,   // share of each year's Growth Tax scrip issued to citizens as units
  citizenFloor:           500,    // $/person/yr in units, CPI-indexed; topped up from the Treasury tranche
  citizenEndowmentOn:     false,  // citizen scrip goes to a permanent endowment that pays units to every citizen
  citizenPayoutRate:      0.03,   // endowment payout, share of its 5-year average value per year
  citizenAdvanceOn:       false,  // Treasury tranche advances units so endowment grants never fall below the scrip grant; repaid later
  advanceRepayShare:      0.5,    // share of endowment payout above the scrip grant that repays the advance
  advanceRepayRate:       0,      // if > 0, in years the payout covers the scrip grant the endowment repays this share of its own value instead
  grantRatchetOn:         false,  // the real grant per person never falls: the Treasury tranche tops grants up to last year's level
  grantRatchetIndex:      0,      // the ratchet also rises with real GDP per person to this power (0 = flat in real terms)
  grantRatchetAfterGoal:  true,   // the ratchet applies only once net interest is below 10% of revenue
  grantRatchetPauseInRecession: true, // the ratchet pauses while output is below potential, then restores the earlier level
  incumbentPools:         10,     // established companies split into this many groups that grow at different rates
  incumbentGrowthSpread:  0.04,   // the fastest group grows this much faster a year than average, the slowest this much slower (assumption)
  scripReserveShare:      0,      // share of citizen scrip held in a citizen reserve instead of granted at once
  scripReserveRelease:    0.10,   // share of the reserve released into grants each year
  scripReserveStabilize:  false,  // release only what keeps the real grant per person from falling below last year's
  scripReserveTargetIndex: 0,     // the stabilized grant also rises with real GDP per person to this power
  grantPathOn:            true,   // grants follow a steady real path; a citizen reserve absorbs surpluses and fills shortfalls
  grantPathStart:         1200,   // real grant per person in Year 1 (2024 dollars)
  grantPathGrowth:        0.01,   // real growth of the grant path per year
  grantPathRecessionBridge: true,  // while output is below potential, the Treasury tranche tops grants up to the path
  grantPathReserveYears:  5,      // reserve above this many years of path grants is released, a fifth a year, on top of the path
  scripReserveDrain:      0,      // stabilizing reserve: at least this share of the reserve is released each year
  deathReturnsOn:         true,   // direct grants: units returned at death are added to the next grants, equal per person
  deathReturnsToTreasuryUntilGoal: true, // while net interest exceeds 10% of revenue, returned units go to the Treasury tranche instead
  amcfAgeDrawdownOn:      true,   // (on per Brayden 2026-12-03) citizen units tracked by age: deaths from the CDC 2023 life table, and holders from amcfDrawStartAge draw down their balance by amcfDrawRule (age-profile.js)
  amcfDrawStartAge:       65,     // age the drawdown starts; younger holders keep the share-of-grant withdrawal pattern
  amcfDrawRule:           'rmd',  // 'rmd': balance / IRS required-minimum divisor (central, decided 2026-12-03); 'lifeExpectancy': balance / remaining life expectancy (high case)
  retirementReformOn:     true,   // employer retirement contributions pay the 12.4% with credit; new contributions lose the income-tax preference (decided 2026-12-03; retirement.js)
  slgCoverageOn:          true,   // newly hired state and local workers are covered by Social Security (decided 2026-12-03)
  inheritanceTaxOn:       true,   // inheritances and gifts are the recipient's income, all taxes apply, no exclusion; replaces the estate and gift tax (decided 2026-12-03; inheritance.js)
  ssEmployeeRelief:       'credit', // Germany model relief: 'credit' at the schedule's bottom rate (decided 2026-12-03) or 'deduction'
  ssEmployeeDeductOn:     true,   // Germany model (decided 2026-12-03): the worker's 6.2% below the cap is deductible from income tax, and benefits phase into the income-tax base by retirement year (ssBenefitPhase)
  treasuryBuysRetireeUnits: 'off', // variant: the Treasury tranche buys retirees' drawdown units before other buyers ('grants': the units go to the citizen reserve for new grants; 'hold': the tranche keeps them). A budget cost either way.
  deathReturnRate:        0.012,  // share of personal citizen units returned to the endowment each year (assumption: ~0.9% death rate, decedents hold ~1.3x the average)
  unitSalesOn:            true,   // statutory sale of Treasury-tranche units to private investors
  unitSaleRate:           0.02,   // share of the Treasury tranche sold per year
  unitSaleDiscount:       0.05,   // closed-end-fund discount to NAV on sales
  citizensBuyFirst:       true,   // reinvested citizen dividends buy units offered for sale, at NAV, before private buyers
  privateUnitCap:         0.10,   // max share of fund NAV held by private (domestic-only) buyers; 1 = no cap
  privateUnitTerm:        15,     // years until a privately held unit is repurchased at NAV by the Treasury; 0 = permanent
  bankPostBrake:          false,  // false: Treasury-tranche cash is spent once the brake is off
  ceocOn:                 true,   // Care Economy Ownership Credit: Sectoral Fund deposits + enhanced AMCF grants (canonical §6.1C)
  pseuOn:                 true,   // Public Service and Federal Equity Units for government employees (canonical §7)
  pseuMultiple:           2,      // public employees' extra AMCF units, as a multiple of the citizen grant
  workerProfitShare:      1/3,    // share of the worker trust's dividends paid as cash profit-sharing to each company's current workers
  saleProceedsToDebt:     true,   // true: unit-sale proceeds (net of Treasury buybacks) always retire debt
  assetRateCreditBp:      1,      // bp off the Treasury's rate per point of GDP held in the Treasury tranche
  // ── Revenue ──
  // Default tax and transfer settings (decided 2026-12-07): the bottom half's gain maximized under the
  // Year-35 literature tests (debt at Year 35 below Year 10, or below the post-shock peak in a
  // recession; Year 30 below Year 25; real interest under 2% of GDP in Years 20-35; no ceiling),
  // with P80 within $7,500 of current law, every family type in the bottom half ahead, the VAT at
  // most 20%, the LVT fixed at 5%, the health contribution folded into the income tax and the FTT
  // capped at 0.25% (scripts/optimize-below-p80.mjs, retune 2026-12-04c, start 21877).
  vatRate:                0.20,
  // VAT base (decided 2026-10-16): personal consumption (~68% of GDP) less housing services
  // (owner-occupied imputed rent $2.50T and tenant rent $0.77T, 15.9% of PCE in 2025) and less
  // financial services and insurance ($1.69T), which the FAT taxes instead (BEA via FRED).
  // Health care paid by public payers is zero-rated on top of this (vatBase below).
  vatBaseFrac:            0.514,
  vatNewHomesOn:          true,   // VAT on new residential construction at the full price, land included (decided 2026-10-16)
  fatOn:                  true,   // Financial Activities Tax on financial firms' profits plus pay (decided 2026-10-16)
  lvtRate:                0.05,
  lvtModel:               'capitalized', // 'capitalized' | 'legacy'
  lvtFollowsRents:        true,          // residential LVT base moves with the housing module's rents
  lvtExemption:           0,             // 0 = no homeowner exemption; 500000 to restore it
  lvtGroundRentYield:     null,          // null = each land sector's own yield (land.js, decided 2026-12-04); a number sets one yield for all
  lvtEquityLossOn:        true,          // the capitalized loss on corporate land lowers corporate equity value at enactment (decided 2026-12-04)
  lvtLocalBackfillOn:     true,          // the federal side makes up localities' lost property-tax base on land (decided 2026-12-04)
  lvtBuildingShiftShare:  0.5,           // share of local housing building tax moved onto land under the land-tax credit at full phase-in (decided 2026-12-04)
  lvtBuildingShiftYears:  10,            // phase-in of the building-tax shift, years
  lvtBuildingShiftScope:  'housing',     // 'housing' (owner-occupied and rental structures; decided 2026-12-04) or 'all'
  lvtUnderwaterReliefOn:  true,          // owners put under water by the land-price drop defer the LVT while under water; the federal side covers the shortfall at sale or default up to the LVT-caused loss (decided 2026-12-04)
  lvtDeferralOn:          true,          // owner-occupiers 65+ may defer the LVT as a lien, collected at sale or death (decided 2026-12-04)
  lvtLandElasticity:      LAND_GROWTH_ELASTICITY,
  lvtAssessmentBasis:     'capitalized',
  homeownerCreditOn:      true,          // macro core only: owners at enactment get a credit for their Year-1 land loss, up to $50K, paying 60% of each year's land tax (ruled card 1, 2026-12-09; macro/homeowner-credit.js); false restores no credit
  homeownerCreditTarget:  'all',         // macro core only: who gets the credit; 'all' as ruled; 'lossShare' (share x (loss - threshold x equity), capped, income phase-out; settings below, no defaults); sizing variants 'bottom80', 'phaseP80P90', 'nwCap' (macro/homeowner-credit.js)
  healthAddedResidentValue: 'ageWeighted', // household report (macro core): added residents' health at current law's age-weighted cost per insured person under 65 (fix 2026-12-09); 'mean' = the under-65 mean for every added resident
  homeownerCreditPrincipalOn: true,      // macro core only: owners under water after the land loss apply balance to mortgage principal at enactment, up to zero equity (Brayden, 2026-12-09)
  homeownerCreditLossShare: null, homeownerCreditEquityThreshold: null, homeownerCreditPhaseStart: null, homeownerCreditPhaseEnd: null, // 'lossShare' settings (set by the search; homeownerCreditCap is the cap)
  homeownerUnderwaterRelief: true,      // macro core only: bottom-80%-of-income owners still under water after the principal paydown get the rest of the gap paid to principal at enactment (ruled yes, Brayden 2026-12-10; homeowner-credit.js)
  homeownerUnderwaterTarget: 'zero',    // macro core only: relief restores equity to 'zero' or to 'sellingCost' (selling cost of the home); 'zero' until ruled
  homeownerCreditExitCash: true,        // macro core only: scheduled cash payout of the remaining balance after any sale without buying again, at any age (ruled, Brayden 2026-12-10); false = cash only to sellers 65+
  homeownerCreditSaleClearing: false,   // at a sale, remaining balance pays the lender's shortfall after selling costs (not ruled); budget: expected net outlay series from the household layer (sale-outlays.json)
  homeownerReliefSaleCover: true,       // relief recipients selling in Years 1-5 have the lender's shortfall after selling costs paid by the government, owner gets nothing (Brayden ruled 2026-12-10, with zero-equity relief; macro core only); budget: expected outlay series from the household layer (sale-outlays.json)
  saleOutlaySeries:       null,         // macro core only: { cover, clearing }, the design's own sale-cover and sale-clearing outlays as shares of nominal GDP by year (household-measures.mjs withOwnSaleOutlays); null: sale-outlays.json, computed on the core-on default design
  ownerDownsizeLandShare: null,         // household report only: share of land given up by a downsizer (measure (b)); null counts no downsizing (site); CORE_MODEL sets 0.27 (sourced there)
  // Income tax: 6.1% on all income, no exemption; above $47K a smooth rise that passes 6.1% near
  // $76K and reaches 41.78% at $244K (thresholds rise with average wages). The health contribution
  // is folded into this schedule. riseEnd at or below the threshold gives two rates.
  incomeTaxLow:           0,
  incomeTaxHigh:          0.4178,
  incomeTaxThreshold:     47_000,
  incomeTaxRiseEnd:       243_930,
  incomeTaxRiseShape:     1.457,
  incomeTaxFloorRate:     0.061,   // minimum rate on all income
  incomeTaxExemptSingle:  0,
  incomeTaxExemptJoint:   0,
  incomeTaxEtiTop:        INCOME_TAX_DEFAULTS.etiTop,
  incomeBracketBase:      'soiFy2025', // macro core only: income tax on IRS SOI TY2023 brackets in FY2025 dollars (income-tax.js CORE_BRACKETS); null keeps brackets.js BRACKETS
  incomeTaxBrackets:      null,   // [[upper income bound, rate], ...]; null = the two-rate low/high/threshold form
  realizationOn:          true,   // gains realized at death and on gifts (incl. charitable), pledged-asset backstop (gaps item 3)
  ssUncapOn:              true,
  ssCapitalIncomeOn:      true,   // 12.4% on market capital income below the cap too, no benefit credit (decided 2026-12-02)
  ssCapitalExempt:        8000,   // $ of market capital income per filer exempt from it (decided 2026-12-02)
  medicareFolded:         true,   // Medicare's 2.9% payroll tax, the 0.9% surtax and the 3.8% NIIT repealed; the health contribution replaces them (decided 2026-12-02)
  // Top earners' postponed income (3.9, decided 2026-12-02): half the income drop is held in companies
  // or unsold shares and taxed at sale, on large loans or at death (Canonical 4.1-4.4).
  deferredIncomeShare:    0.50,
  deferredRealizeRate:    0.05,   // share of the postponed balance realized a year (assumption)
  deferredReturn:         0.07,   // nominal growth of the postponed balance (assumption)
  // Top-end scoring alternatives and provisions (top-end.js; ruled 2026-12-09). null = top-end.js withTopEndDefaults:
  // the ruled default with the macro core on (TOP_END_CORE_DEFAULTS), the earlier value with it off (TOP_END_OFF_DEFAULTS).
  cgShareSource:          null, // gains share of AGI by bracket: 'model' (brackets.js, unsourced) | 'soi2022' | 'soi2023' (IRS SOI Table 1.4)
  realizationBase:        null,  // tax at death and on gifts: 'pwbm' | 'treasuryStepUp' | 'treasuryStepUpGifts' (Treasury tax expenditures FY2027)
  interestChargeOn:       null,   // (a) interest at the Treasury rate on tax put off until sale or death (Auerbach 1991)
  interestChargeRate:     null,    // (a) rate on put-off tax; null: the path's Treasury rate last year (Auerbach 1991 uses the risk-free rate)
  interestChargePostponedShrink: null, // (a) share of the postponed flow realized at once instead, as waiting no longer pays (not sourced)
  interestChargeDeathHoldYears: null, // (a) average holding period of gains taxed at death; null leaves the at-death charge unscored (no source)
  borrowingTaxOn:         null,   // (b) borrowing above $5M a person is a sale of unrealized gains up to the loan (SCF 2025 base)
  exitTaxOn:              null,   // (c) §877A mark-to-market at Accord rates
  exitTaxGainsGdp:        0,       // (c) expatriates' unrealized gains a year, share of GDP (no source; unscored)
  trustDeemedRealizationOn: null, // (d) trusts realize their gains every 21 years
  trustUnrealizedGainsGdp: 0,      // (d) unrealized gains held in trusts, share of GDP (no source; unscored)
  likeKindEndOn:          null,   // (e) like-kind exchanges no longer postpone gains (Treasury tax expenditure line 78)
  ssBackstopOn:           true,   // general revenue tops the OASDI trust funds up to 100% of a year's cost (decided 2026-10-16)   // 12.4% Social Security contribution on all income above the cap, no benefit credit (gaps item 1)
  carbonRate:             0,      // no carbon tax or dividend (decided 2026-11-30); the air pollution fee stays
  stableTaxFrac:          STABLE_RENT_FRAC,
  pollutionFeeOn:         true,   // air pollution fee on industrial SO2, NOx and PM2.5 at 25% of EPA damages, falling 9%/yr real (decided 2026-11-06)
  publicOptionRevenue:    0.0016, // % of GDP: higher taxable wages as premiums fall (Urban/CBO), phased Yrs 2–6; only with the Healthcare Supplement off
  // ── Healthcare Supplement (health.js): replaces the public-option, rate-setting and drug-pricing placeholders ──
  ...HEALTH_DEFAULTS,
  // ── Spending ──
  prebatePerCapita:       5700,
  programPhase:           { ctc: 0, eitc: 18, snap: 20 }, // { ctc, eitc, snap } phase-out years per program (decided 2026-12-03, program-phase.js); null = replacedProgramsPhaseYears for all
  replacedProgramsPhaseYears: 0,  // phase-out of SNAP, EITC, CTC, TANF and WIC: the share kept falls by 1/N a year (5: 80%, 60%, 40%, 20%, then 0); 0 = all end in Year 1 (tried 2026-12-03)
  keepReplacedPrograms:   false,  // scenario lever: SNAP, refundable EITC and CTC, TANF and WIC continue (for a no-prebate comparison)
  prebateIndex:           0.75,     // share of real GDP-per-person growth the prebate follows on top of CPI (decided 2026-10-25)
  prebateIndexHigh:       1,        // indexing rises from prebateIndex toward this as debt falls toward the floor (null = fixed)
  prebateIndexRampFrom:   0.60,     // debt held by the public / GDP at which the rise begins
  prebateIndexFloor:      0.25,     // debt / GDP at which indexing reaches prebateIndexHigh (the debt floor)
  debtFloorOn:            true,     // surpluses that would take debt below the floor are spent (use left to Congress)
  citizenFloorIndex:      0,      // same, for the $500 citizen grant floor
  spendingAdjustment:     0,      // points of GDP added to CBO-based baseline spending (scenarios)
  rateSettingSavings:     0.0005, // % of GDP, phased Yrs 2–6 (Maryland all-payer result scaled); only with the Healthcare Supplement off
  drugSavings:            0.001,  // % of GDP by Yr 5 (doc §12: $25–40B); only with the Healthcare Supplement off
  patentBuyoutNet:        0,      // % of GDP; central 0 (range −0.3 to +0.4)
  spendingElasticity:     0.5,    // share of baseline spending that rises with Accord-created GDP
  // ── Growth and immigration ──
  growthCase:             'central', // 'low' | 'central' | 'high' one-time level effects by channel
  abundanceFloorOn:       true,
  abundanceTarget:        2.8,    // covered workers per Social Security beneficiary
  abundanceRampYears:     4,      // admissions reach the requirement in equal steps
  abundanceMaxAdmitRate:  0,      // if > 0, extra admissions are capped at this share of population a year instead of the ramp
  abundanceAdmitRate:     0.012,  // statutory floor: extra admissions of this share of population every year (decided 2026-10-25); 0 = use the ramp
  immigrantCostsOn:       true,   // federal public-service and infrastructure costs per added resident (decided 2026-10-25)
  abundanceAdmitPhaseYears: 0,    // the floor rate phases in over this many years (0 = full from Year 1)
  abundanceHousingEscalator: false, // admissions rise above the floor when housing is in surplus
  abundanceEscalatorMax:  0.015,  // ceiling on the escalated admission rate
  // ── Housing ──
  ...HOUSING_DEFAULTS,
  // ── Macro and debt ──
  startingDebt:           30.17e12, // debt held by the public, end FY2025 (CBO)
  startingGdp:            30.36e12, // FY2025 nominal GDP (CBO); Year-0 dollars
  baseRealGdpGrowth:      0.025,
  inflationRate:          0.025,
  baseInterestRate:       0.035,
  // One slope at every debt level (ruled 2026-11-30): the rate moves 2 bp per point of debt/GDP
  // above or below the anchor, the same for the Accord and current law. CBO uses 2 bp, applied
  // linearly (Neveu and Schafer 2024, CBO WP 2024-05, pp. 8-9); Plante, Richter and Zubairy 2025
  // (Dallas Fed WP 2513, Tables 2, 4) estimate 2.8-3.2. Low case 1, high case 3. No study supports a
  // threshold (Gamber and Seliski 2019, CBO WP 2019-01, p. 12).
  interestReflexivity:    2,      // bp per point of debt/GDP, both directions
  reflexivityThreshold:   1.0,    // debt/GDP at which the rate equals baseInterestRate
  startingPopulation:     341e6,
  populationGrowthRate:   0.004,
  recessionYear:          0,
  recessionSeverity:      'severe',
  // ── Macro core (src/lib/macro/; framework.md section 3, BUILD-BRIEF pieces 1-3) ──
  // On: GDP from a production function with capital that responds to after-tax returns, company
  // values from Tobin's q, and the interest rate from the closure, for the Accord and current law
  // alike. The tax-mix level effect, the Growth Tax investment drag and the debt drag on trend growth
  // are replaced. Off (default): the engine as before.
  macroCoreOn:            false,
  macroGrowthBaseline:    'cbo',  // current-law real growth the TFP path reproduces: 'cbo' (CBO_ECON) or 'engine' (baseRealGdpGrowth)
  macroErp:               null,      // equity premium in the user cost; null: Damodaran's implied US premium, 1 October 2025 (4.01%)
  macroWorldRate:         'cbo',     // world real rate: 'cbo' (case B, central: CBO's average real rate net of the debt effect) or 'flat' (case A, low-rate case: 1.07%, HLW r* Canada and euro area) or a number
  macroQRepeal:           null,      // increase in Tobin's q at enactment from corporate tax repeal; null: Q_REPEAL.central (10%)
  macroQRepealPath:       'decay',   // 'decay': the increase is part of q's deviation and reverts toward the pre-enactment level; 'permanent': q reverts toward the Accord's post-enactment level
  macroDeficitCrowding:   null,      // direct crowding of the capital target per dollar of cumulated added borrowing; null: DEFICIT_CROWDING
  macroDebtRateBp:        null,      // bp of Treasury rate per point of debt/GDP above Year 0; null: DEBT_RATE_BP.central (2)
  macroDebtRateAbove:     null,      // size check: { from, bpStart, bpEnd, to } slope above debt/GDP `from` (interest-rate.js debtTermIntegral); null: linear
  macroDebtTermFloorGdp:  undefined, // debt/GDP below which the debt term is held at its value there; undefined: the 2 bp estimate's lowest sample debt, 7.3% (inputs.js DEBT_RATE_SAMPLE_GDP); null restores the linear term
  // Growth-gap term in the Accord's Treasury rate: coef x (Accord's smoothed real growth - current
  // law's, same year) added to the Accord's real Treasury rate. Smoothing: trailing mean of the yearly
  // gap over the window, Years <= 0 counted as a zero gap (the two paths share their history before
  // enactment). null: no growth term (the site path). Core-on default 0.5 per person, window 5
  // (CORE_MODEL below; Brayden 2026-12-11, framework section 3); cautious cases 1.0 per person and 0.5 total.
  macroGrowthRateCoef:    null,
  macroGrowthRateMeasure: 'perPerson', // 'perPerson' (real GDP per resident; current law per native resident) or 'total' (real GDP)
  macroGrowthRateWindow:  5,
  macroEquityTarget:      'avg2015_2025', // Year-0 Z.1 nonfinancial equity: 2015-2025 average or 'q3_2025'
  // Citizen fund's spare dividend cash (citizens' dividend cash left after buying units other citizens
  // sell, then Treasury unit sales; Brayden 2026-12-11): each citizen may take their share as cash
  // instead of the default, reinvestment in the ex-US pool. Share electing cash: 15%, from Chetty,
  // Friedman, Leth-Petersen, Nielsen and Olsen (2014, QJE, "Active vs. Passive Decisions and Crowd-Out
  // in Retirement Savings Accounts"): about 85% of people are passive savers who keep the default.
  // Dividend cash used for unit purchases is outside the election. Macro core only.
  macroSpareCashElection: 0.15,
  macroHealthShockOn:     false,     // draws only: health excess-cost-growth shock on both paths (shocks.js); core default on (CORE_MODEL)
  macroShockDraw:         null,      // shock draw index 0-999 (src/lib/macro/shocks.js, BUILD-BRIEF piece 4), applied to both paths; null: the deterministic run. Needs macroCoreOn
};

// Default design with the macro core on (Brayden, 2026-12-11): design #2044 of the framework-measures
// search (scripts/measures/optimize.mjs, folder optimize-2026-12-10-full/main), mapped exactly as the
// search's fromSummary maps a screened design. BASE_PARAMS keeps the site's design, so the engine with
// the core off is unchanged; core-on runs start from CORE_BASE_PARAMS. Income tax: 11.65% on all
// income from the first dollar, a smooth rise from $73,000 to 56.94% at the top-1% line ($749,700),
// 57.78% above it; homeowner credit 1.208 x (land loss - 6.7% of home equity), capped at $145,000,
// phasing out linearly between $228,000 and $445,000 of income.
const CORE_DESIGN = {
  incomeTaxBrackets: [[73000, 0.1165], [80440, 0.1165], [88638, 0.1165], [97672, 0.12], [107626, 0.1516], [118595, 0.1805], [130681, 0.2075],
    [144000, 0.2331], [158676, 0.2575], [174848, 0.2809], [192667, 0.3034], [212303, 0.3253], [233940, 0.3465], [257783, 0.3672], [284055, 0.3874],
    [313005, 0.4071], [344905, 0.4264], [380056, 0.4453], [418790, 0.4639], [461471, 0.4822], [508503, 0.5002], [560327, 0.5178], [617434, 0.5353],
    [680360, 0.5525], [749700, 0.5694], [Infinity, 0.5778]],
  incomeTaxFloorRate: 0.1165, incomeTaxLow: 0.1165, incomeTaxHigh: 0.5778, incomeTaxThreshold: 73000, incomeTaxRiseEnd: 749700, incomeTaxRiseShape: 0.695,
  incomeTaxExemptSingle: 0, incomeTaxExemptJoint: 0,
  vatRate: 0.1816, lvtRate: 0.0391, prebatePerCapita: 5850,
  homeownerCreditTarget: 'lossShare', homeownerCreditLossShare: 1.208, homeownerCreditEquityThreshold: 0.067, homeownerCreditCap: 145000,
  homeownerCreditPhaseStart: 228000, homeownerCreditPhaseEnd: 445000,
};
// Core-on model settings ruled for the macro core only (not design levers): the growth-gap term in the
// Accord's Treasury rate at half the per-person gap, trailing 5-year mean (Brayden 2026-12-11).
// Brayden-delegated sourced defaults, 2026-12-14 (DECISIONS.md):
//  ownerDownsizeLandShare 0.27 = 1 - r x r_loc^0.7 with value ratio r 0.75 (ELSA downsizer releases, Crawford, IFS BN239 2018 Table 1;
//   PSID household-change coefficients, Banks, Blundell, Oldfield and Smith, NBER WP 13496, Table 14.a), destination 5% cheaper
//   (Banks et al., Economica 2012, Table 7) with land-share elasticity 0.7 (FHFA land data, Davis, Larson, Oliner and Shui, JME 2021);
//   low 0.15, high 0.42 (docs/handoffs/theory/research-downsizing-land-share-2026-12-14.md).
//  healthCapCutYears 5 = Maryland's measured span (Mathematica 2024); the level reached is kept (research-health-cap-duration-2026-12-14.md).
//  macroHealthShockOn: draws carry the health excess-cost-growth shock on both paths (shocks.js).
const CORE_MODEL = { macroGrowthRateCoef: 0.5, macroGrowthRateMeasure: 'perPerson', macroGrowthRateWindow: 5,
  ownerDownsizeLandShare: 0.27, healthCapCutYears: 5, macroHealthShockOn: true };
// Cautious case, reported not tested: half the level the cap reached is given back linearly over Years 10-20.
const HEALTH_CAP_CAUTIOUS = { healthCapGiveBack: { share: 0.5, from: 10, to: 20 } };
// Cautious cases for the growth-gap term, reported beside the core-on default (not tests).
const GROWTH_RATE_CAUTIOUS = {
  perPerson10: { macroGrowthRateCoef: 1.0, macroGrowthRateMeasure: 'perPerson', macroGrowthRateWindow: 5 },
  total05: { macroGrowthRateCoef: 0.5, macroGrowthRateMeasure: 'total', macroGrowthRateWindow: 5 },
};
const CORE_BASE_PARAMS = { ...BASE_PARAMS, macroCoreOn: true, ...CORE_MODEL, ...CORE_DESIGN };
// The site's design (BASE_PARAMS) on the same fields, unset ones as null, so { ...CORE_BASE_PARAMS,
// ...SITE_DESIGN } is the core-on run of the site design (and survives a JSON round trip).
const SITE_DESIGN = Object.fromEntries(Object.keys(CORE_DESIGN).map(k => [k, BASE_PARAMS[k] ?? null]));
// Sale-cover and sale-clearing outlay series a run books (shares of nominal GDP by year): the design's
// own (params.saleOutlaySeries, from the household layer) or, unset, sale-outlays.json, which is the
// fixed point on the core-on default design (scripts/measures/sale-outlays.mjs).
export const saleOutlaysOf = p => p.saleOutlaySeries ?? { cover: SALE_OUTLAYS.cover[p.homeownerUnderwaterTarget ?? 'zero'], clearing: SALE_OUTLAYS.clearing };

// Economic-assumption scenarios (canonical §11.0). Policy parameters are unchanged; only the
// macro, market and growth assumptions move.
const SCENARIO_PRESETS = {
  conservative: { growthCase: 'low', interestReflexivity: 1, startingEvRatio: 2.0, payoutGdpStart: 0.055, payoutGdpMature: 0.07,
                  baseRealGdpGrowth: 0.018, spendingAdjustment: 0.005 },
  optimistic:   { growthCase: 'high', interestReflexivity: 3, startingEvRatio: 2.9, payoutGdpStart: 0.07, payoutGdpMature: 0.085,
                  baseRealGdpGrowth: 0.03, spendingAdjustment: -0.005 },
};

// ─── Recession scenarios ───────────────────────────────────────────────────
// profile: offsets from the trigger year → { ev: equity-value shock, gdp: pp off real growth }
// scar:    permanent reduction in potential output (CBO revised US potential down ~5% post-2008)
// recovery: share of the remaining cyclical gap (output and valuation) closed each year
const RECESSION_SCENARIOS = {
  none:     { label: "None", profile: {}, scar: 0, recovery: 0 },
  mild: {
    label: "Mild (2001 dot-com)",
    profile: { 0: { ev: -0.12, gdp: -0.015 }, 1: { ev: -0.14, gdp: -0.008 } },
    scar: 0.01, recovery: 0.40,
  },
  moderate: {
    label: "Moderate (1990-91)",
    profile: { 0: { ev: -0.15, gdp: -0.025 }, 1: { ev: -0.03, gdp: -0.010 } },
    scar: 0.02, recovery: 0.40,
  },
  severe: {
    label: "Severe (2008 GFC)",
    profile: { 0: { ev: -0.40, gdp: -0.024 }, 1: { ev: 0.08, gdp: -0.051 }, 2: { gdp: -0.010 } },
    scar: 0.05, recovery: 0.35,
  },
};

// LVT 1.0 (2026-12-04): the base already moves with nominal GDP, and assessment lags and a high rate
// damp land-price swings (property-tax revenue elasticity to house prices 0.4 with a 3-year lag,
// Lutz 2008) [S, docs/lvt-research/2026-12-04-lvt-literature.md parameter table].
const REV_ELASTICITY = { incomeTax: 1.8, capGains: 5.0, payroll: 1.0, vat: 0.7, lvt: 1.0 };

const CL_REV_TOTAL_2026 = Object.values(CBO_REV_MIX_2026).reduce((a, b) => a + b, 0);
const CL_REV_MIX = [
  { share: CBO_REV_MIX_2026.individual / CL_REV_TOTAL_2026, elasticity: 1.8 },
  { share: CBO_REV_MIX_2026.payroll    / CL_REV_TOTAL_2026, elasticity: 1.0 },
  { share: CBO_REV_MIX_2026.corporate  / CL_REV_TOTAL_2026, elasticity: 6.0 },
  { share: CBO_REV_MIX_2026.other      / CL_REV_TOTAL_2026, elasticity: 1.0 },
];
const CL_STABILIZER_ELASTICITY = 0.30;

const GROWTH_TAX_HWM_YEARS = 3;   // canonical §1.1: rolling 3-year high-water mark
const MAX_INTEREST_RATE = 0.10;   // both paths
const CARBON_DIVIDEND_SHARE = 0.80;
const AMCF_OWNERSHIP_CAP = 0.21;  // per company
const WORKER_EQUITY_CAP  = 0.21;
const HEALTHCARE_RESERVE_SHARE = 0.10;
// Care Economy Ownership Credit (canonical §6.1C fiscal table): $2,000 per FTE-equivalent a year
// into the Sectoral Wealth Fund for 24.9M FTE-equivalents (child and elder caregivers, SSDI
// recipients, full-time students, bridging unemployed). Caregivers and students get one extra
// citizen grant in AMCF units and SSDI recipients two: 37.8M extra grants a year.
const CEOC_DEPOSIT = 2000;
const CEOC_FTE = 24.9e6;
const CEOC_EXTRA_GRANTS = 37.8e6;
// State, local and federal civilian employees (canonical §7: ~20M state and local, ~3M federal).
const PUBLIC_EMPLOYEES = 23e6;
const BRAKE_THRESHOLD_PCT = 10;   // net interest as % of revenue
const FISCAL_GOAL_WINDOW = 75;    // years over which the fiscal goal must hold
const ASSET_CREDIT_PHASE_YEARS = 6; // the rate credit reaches maturing debt over ~6 years
// Gains realized at death and on gifts (Canonical 4.4): share of GDP from top-end.js
// realizationGdpFor (p.realizationBase; default Penn Wharton 2021 rescaled to the Accord's top rate on
// gains; the alternative is Treasury's step-up tax expenditure).
// Medicare HI payroll taxes, calendar 2024: $396.4B (2025 Medicare Trustees Report, Tables II.B1 and
// III.B1), about 1.36% of GDP. Repealed when Medicare is folded into the health contribution.
const HI_PAYROLL_GDP = 0.0136;
const realizationGdp = realizationGdpFor;
// OASDI trust funds (2026 Trustees Report, intermediate). Cost rate, % of taxable payroll:
// 15.37 in 2026, 16.2 in 2040 (CRR summary), 20.45 in 2085, 20.02 in 2100. Income rate: 12.91
// in 2026 to 13.45 in 2100. Reserves start at 151% of 2026 cost. Taxable payroll is 35% of GDP
// (FY2025: $1.32T of OASDI payroll tax at 12.4%).
const SS_COST_RATE = [[2026, 0.1537], [2040, 0.162], [2085, 0.2045], [2100, 0.2002]];
const SS_INCOME_RATE = [[2026, 0.1291], [2100, 0.1345]];
const SS_START_RATIO = 1.51;
const TAXABLE_PAYROLL_GDP = 0.35;
const SS_IMMIGRANT_COST_LAG = 45; // years from arrival to the full benefit cost of an immigrant cohort (assumption)
const interp = (pts, x) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
  }
  return pts[pts.length - 1][1];
};
// Federal revenue per dollar of GDP added by Abundance Floor residents, relative to the average
// (decided 2026-11-29). CBO July 2024 (60165): revenue +2.2% for nominal GDP +3.2% in 2034, 0.69.
// Of CBO's 0.31 gap, about 0.06 is lower tax compliance among the unauthorized half of the surge
// (p. 12: authorized workers pay like the rest of the population), which lawful residents admitted
// by the floor do not have, and about 0.09 is lower incomes under a progressive income tax, which
// shrinks under the Accord's tax mix (the income tax is about a fifth of revenue); together about
// 0.8. The remaining 0.16, revenue on output beyond immigrants' own pay, is kept. 1.0 is the upper
// bound if the Accord's revenue on that output is measured.
const IMMIGRANT_REVENUE_FACTOR = 0.8;
const FEDERAL_CARBON_SHARE = 0.017;

// Dissolved programs (SNAP, refundable EITC and CTC, TANF, WIC), % of GDP, CBO Feb 2026.
// Share of the replaced programs still paid in year yr under the phase-out.
export const programsKeptShare = (p, yr) => keptWeighted(p, yr, BUDGET_MIX);
function dissolvedProgramsFrac(yr) {
  const fy = 2025 + yr;
  const t = Math.min(1, Math.max(0, (fy - 2026) / 10));
  return 0.0069 + (0.00495 - 0.0069) * t;
}

const ramp = (yr, start, end) => Math.min(1, Math.max(0, (yr - start + 1) / (end - start + 1)));

// One-time level effects on real GDP by channel (docs/a5-a6-research-2026-10-07.md §5e; codetermination
// and entrepreneurship ruled 2026-11-30). Entrepreneurship is the wealth channel only; health
// insurance's effect on startups is in health.js.
const GROWTH_CHANNELS = {
  //                 low     central  high    phase-in years
  taxMix:          [-0.010,  0.005,   0.025,  12],
  codetermination: [-0.003,  0.001,   0.010,   5],
  housing:         [ 0.000,  0.001,   0.010,  15],
  entrepreneurship:[ 0.000,  0.0005,  0.003,  10],
};
// Labor supply responds to the tax and transfer system (replacing the fixed −0.2% channel).
// Substitution: hours follow the earnings-weighted net-of-tax wage, with income tax, payroll and
// the consumption taxes (VAT, carbon) in the wedge. Income effect: hours fall with the rise in
// after-tax income from transfers net of taxes. Elasticities [low case, central, high case]:
// substitution 0.3/0.2/0.1 and income −0.10/−0.05/0 (CBO 2012 review ranges; Bargain & Peichl
// and the 2024 publication-bias meta-analysis put intensive margins near 0.2). Output responds
// with the labor share, 0.65. Phased in over 5 years.
const LABOR_SUB_ELASTICITY = [0.30, 0.20, 0.10];
// Income elasticity: central −0.10 (decided 2026-11-29; Marinescu 2018, NBER w24337; Cesarini et
// al. 2017, AER, lifetime MPE −0.11), up from CBO's 2012 −0.05.
const LABOR_INC_ELASTICITY = [-0.10, -0.10, 0];
const LABOR_OUTPUT_SHARE = 0.65;
const LABOR_PHASE_YEARS = 5;
export const PCE_GDP_SHARE = 0.68; // personal consumption expenditures as a share of GDP (BEA)
// New residential construction: private residential fixed investment, $1.18T in 2025 (BEA),
// 3.9% of GDP. The VAT reaches housing by taxing new homes once, as New Zealand's GST does.
export const NEW_HOMES_GDP = 0.039;
const NEW_HOMES_NEW_CONSTRUCTION_SHARE = 0.457; // new single-family $423.4B + multifamily $116.2B of BEA's $1.18T (Census C30, 2025)
// Financial Activities Tax: financial firms' profits plus pay (their value added), 7.6% of GDP
// (finance and insurance GDP $2.23T in 2024), taxed at the VAT rate times the share households
// buy (household financial services and insurance $1.69T of $2.23T, 76%). This stands in for
// the VAT the sector's margins escape.
export const FINANCE_VA_GDP = 0.076;
export const FAT_HOUSEHOLD_SHARE = 0.76;
// Health care that public payers buy is zero-rated (Brayden, 2026-11-12, red-team item 1.1): a VAT
// on it is revenue the government pays itself. Households keep paying VAT on what they buy
// themselves. PCE health care 2025: services $3,569.1B plus medical products $827.7B over GDP
// $30,861.3B (BEA via FRED DHLCRC1A027NBEA, DMPARC1A027NBEA, GDPA) [S]. Payer shares from 2024 PCE
// health $4,100.3B: out-of-pocket $556.6B (CMS NHE fact sheet) [S]; Medigap $38.3B, employer
// coverage $1,429.1B and direct purchase $215.5B incl. Medigap (CMS NHE Tables 21 and 24) [S].
// With the Healthcare Supplement, every third-party payer but Medigap is the Health Fund, Medicare
// or Medicaid. Under current law, private insurance pays its own share; NHE private insurance
// includes insurers' net cost, which PCE books under insurance, so the current-law public share is
// a slight understatement [D].
const PCE_HEALTH_GDP = (3569.081 + 827.690) / 30861.292;
const PCE_HEALTH_2024 = 3327.162 + 773.159;
export const PUBLIC_HEALTH_PCE_GDP = {
  supplement: PCE_HEALTH_GDP * (PCE_HEALTH_2024 - 556.6 - 38.3) / PCE_HEALTH_2024,
  currentLaw: PCE_HEALTH_GDP * (PCE_HEALTH_2024 - 556.6 - 1429.1 - 215.5) / PCE_HEALTH_2024,
};
export const publicHealthPce = p => p.healthSupplementOn ? PUBLIC_HEALTH_PCE_GDP.supplement : PUBLIC_HEALTH_PCE_GDP.currentLaw;
// VAT base as a share of GDP: consumption less housing, finance and publicly paid care, plus new homes.
export const vatBase = p => p.vatBaseFrac - publicHealthPce(p) + (p.vatNewHomesOn ? NEW_HOMES_GDP : 0);
// Share of household consumption the consumption taxes reach, for household burdens and the
// labor wedge: the VAT base, plus household financial services when the FAT taxes them, over the
// consumption households pay for themselves (PCE less publicly paid care).
export function consumptionTaxCoverage(p) {
  return (vatBase(p) + (p.fatOn ? FINANCE_VA_GDP * FAT_HOUSEHOLD_SHARE : 0)) / (PCE_GDP_SHARE - publicHealthPce(p));
}
const CL_EMPLOYEE_PAYROLL = 0.0765, CL_PAYROLL_ABOVE_CAP = 0.0145;
// Current-law marginal rates from the programs the prebate replaces, by bracket: the EITC
// phase-in (negative) at the bottom, then EITC and SNAP phase-outs. Assumption scaled to CBO
// (2012, 2016): low- and moderate-income workers face ~30% effective marginal rates, about a
// third from neither income nor payroll tax.
const CL_PROGRAM_MARGINAL = [-0.05, -0.02, 0.06, 0.08, 0.05, 0.02, 0, 0, 0, 0, 0, 0, 0, 0, 0];
// Programs the prebate replaces (SNAP, EITC, CTC, TANF, WIC), per person by household income:
// [income, household size, programs per household] for personas B10-T1, copied from demographics.js
// DEMOS and PROG_LOST, which this module cannot import (demographics.js imports it).
const REPLACED_PROGRAMS = [[14500, 1.8, 5500], [28000, 2.1, 5500], [40000, 2.2, 3200], [52000, 2.3, 2200],
  [64000, 2.4, 1800], [79000, 2.5, 1800], [97000, 2.5, 1400], [124000, 2.5, 1300], [186000, 2.5, 900],
  [320000, 2.3, 400], [1500000, 2.1, 0]].map(([inc, hh, lost]) => [inc, lost / hh]);
function replacedProgramsPerPerson(income) {
  const pts = REPLACED_PROGRAMS;
  if (income <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (income <= pts[i][0]) {
    const [x0, v0] = pts[i - 1], [x1, v1] = pts[i];
    return v0 + (v1 - v0) * (income - x0) / (x1 - x0);
  }
  return 0;
}
// Compensation of employees over GDP, 2025: $16,008.4B over $30,861.3B (BEA NIPA Table 1.10, FRED
// A033RC1A027NBEA and GDPA).
const COMP_GDP = 16008.4 / 30861.3;
// wageSupplement: Worker Equity Fund units and profit-sharing, paid by hours, as a share of
// compensation (decided 2026-11-29).
function laborSupplyEffect(p, realIdx, gdpPcIdx, yr, wageSupplement = 0) {
  const i = GROWTH_CASE_INDEX[p.growthCase] ?? 1;
  const sched = accordSchedule({ brackets: p.incomeTaxBrackets ?? undefined,
    lowRate: p.incomeTaxLow, highRate: p.incomeTaxHigh, threshold: p.incomeTaxThreshold,
    riseEnd: p.incomeTaxRiseEnd, riseShape: p.incomeTaxRiseShape, floorRate: p.incomeTaxFloorRate });
  const vatEff = p.vatRate * 0.9 * consumptionTaxCoverage(p);
  const carbonEff = carbonRevenueAtRate(p.carbonRate) * carbonDecayFactor(yr) / (PCE_GDP_SHARE * p.startingGdp * realIdx);
  const tc = vatEff + carbonEff;
  const prebate = p.prebatePerCapita * Math.pow(gdpPcIdx, p.prebateIndex ?? 0) / gdpPcIdx; // in snapshot-income terms
  const cdiv = carbonDividendPerCapita(p.carbonRate) * carbonDecayFactor(yr) / gdpPcIdx;
  // Filers above ETI_TOP_INCOME respond through the elasticity of taxable income in income-tax.js,
  // which already shrinks their base, so they are left out here.
  const topFloor = etiTopFloor(sched);
  // Employers convert their health premiums to cash wages (health.js), so pay per hour rises and,
  // net of tax, so does income at fixed hours (decided 2026-11-15).
  const conversion = p.healthSupplementOn ? Math.min(1, yr / 2) : 0;
  // Macro core: the SOI FY2025 rows the income tax uses (income-tax.js CORE_BRACKETS), their per-filer
  // health figures (health.js CORE_HEALTH_PER_FILER) and the 2025 Social Security cap (fix 2026-12-10).
  const core = !!p.macroCoreOn && p.incomeBracketBase === 'soiFy2025';
  const rowsL = core ? CORE_BRACKETS : BRACKETS, ssCap = core ? SS_CAP_2025 : SS_CAP_SNAPSHOT;
  const hpf = core ? bi => CORE_HEALTH_PER_FILER[bi] : bi => ({ worker: workerPremiumPerFiler(bi), nongroup: nongroupPremiumPerFiler(bi), oop: oopPerFiler(bi) });
  const cwpf = core ? coreConvertedWagePerFiler : convertedWagePerFiler;
  let wSum = 0, sub = 0, inc = 0;
  rowsL.forEach((b, bi) => {
    const pts = core ? b.corePts : bracketPoints(bi), mean = b.agi / b.filers;
    const ded = b.jFrac * p.incomeTaxExemptJoint + (1 - b.jFrac) * p.incomeTaxExemptSingle;
    const raise = conversion * cwpf(bi, p.medicareFolded) / (mean * (1 - b.cgShare));
    const hb = hpf(bi);
    for (const agi of pts) {
      if (agi > topFloor) continue;
      const w = b.agi * (1 - b.cgShare) * agi / mean / pts.length;
      const aboveCap = agi / earnersPerFiler(b.jFrac) > ssCap;
      const pay = aboveCap ? CL_PAYROLL_ABOVE_CAP : CL_EMPLOYEE_PAYROLL;
      // With Medicare folded into the health contribution, the Accord's payroll tax is Social Security only.
      const payA = !(p.medicareFolded && p.healthSupplementOn) ? pay : aboveCap ? 0 : SS_RATE / 2;
      const ssExtra = p.ssUncapOn && aboveCap ? SS_RATE / 2 : 0;
      const nCL = (1 - clMarginalRate(agi, b.jFrac) - CL_PROGRAM_MARGINAL[bi] - pay) / (1 + pay);
      // Healthcare Supplement: the contribution is a marginal rate on all income; the premiums and
      // out-of-pocket costs it replaces were not, so they enter only the income effect.
      const hx = healthExemptFor(p, b.hhSz);
      const hc = p.healthSupplementOn && agi > hx ? p.healthContributionRate : 0;
      const healthNet = p.healthSupplementOn ? hc * (agi - hx)
        - hb.worker - hb.nongroup - hb.oop * costShareAbsorbed(p) : 0;
      const mA = accordMarginalRate(agi, ded, sched);
      const nA = (1 - mA - payA - ssExtra - hc) / (1 + payA + ssExtra) / (1 + tc) * (1 + raise) * (1 + wageSupplement);
      const raiseNet = raise * agi * (1 - b.cgShare) * (1 - mA - hc - payA) / (1 + tc);
      const taxDelta = accordScheduleTax(agi, ded, sched) - b.effCL * agi + tc * b.cRat * agi
        + (p.ssUncapOn ? SS_RATE * ssAboveCapBase(agi, b.jFrac, ssCap) : 0) + healthNet - (pay - payA) * agi * (1 - b.cgShare);
      // The income gain nets out the programs the prebate replaces (decided 2026-11-29).
      const lost = p.keepReplacedPrograms ? 0 : replacedProgramsPerPerson(agi) * b.hhSz / gdpPcIdx * (1 - programsKeptShare(p, yr));
      const dY = ((prebate + cdiv) * b.hhSz - lost - taxDelta + raiseNet) / (agi * (1 - b.effCL - pay));
      wSum += w; sub += w * Math.log(Math.max(0.05, nA) / Math.max(0.05, nCL)); inc += w * dY;
    }
  });
  const dL = LABOR_SUB_ELASTICITY[i] * sub / wSum + LABOR_INC_ELASTICITY[i] * inc / wSum;
  return LABOR_OUTPUT_SHARE * dL * Math.min(1, yr / LABOR_PHASE_YEARS);
}
const GROWTH_CASE_INDEX = { low: 0, central: 1, high: 2 };

// Output of an arrival cohort t years after arrival, relative to the average resident (decided
// 2026-11-30, red-team 3.12). Half of arrivals hold a US job offer or license before arrival and
// produce the average from Year 1 (IRCC Express Entry 2024, p. 67, on job-offer admissions); half are
// trades and health workers selected abroad, who start at 65% and reach the average at Year 10
// (Hou, Picot and Xu 2021, Table 3). Blended: 0.825 rising to 1.0 over 10 years.
const ARRIVAL_JOB_OFFER_SHARE = 0.5, ARRIVAL_ABROAD_START = 0.65, ARRIVAL_CATCHUP_YEARS = 10;
const arrivalOutputWeight = t => ARRIVAL_JOB_OFFER_SHARE
  + (1 - ARRIVAL_JOB_OFFER_SHARE) * (t < ARRIVAL_CATCHUP_YEARS ? ARRIVAL_ABROAD_START + (1 - ARRIVAL_ABROAD_START) * t / ARRIVAL_CATCHUP_YEARS : 1);

// Investment drag left under the invested-capital credit (FINDINGS 3.6, ruled 2026-11-30): until a
// firm reaches the 21% caps, the public fund and worker trust take part of the return on equity
// put into new projects. GDP level effect by year (fractions), from a project-level user-cost model
// on the engine's ownership paths: 7% nominal discount, 9.1% depreciation (BEA Fixed Assets), 0.2%
// of GDP per 1% of user cost (Chodorow-Reich, Zidar and Zwick 2024), capital adjusting 15% a year
// (scripts/redteam-growth-tax-credit.mjs). Debt-financed investment at a normal return bears none,
// so the high growth case is zero; the low growth case takes the retained-earnings path.
const GROWTH_TAX_DRAG = {
  low:     [0, -0.00754, -0.01319, -0.01698, -0.01883, -0.01864, -0.01844, -0.01822, -0.01802, -0.01778, -0.01754, -0.01722, -0.01688, -0.0165, -0.01605, -0.01553, -0.01491, -0.01423, -0.01346, -0.01266, -0.01186, -0.01111, -0.01038, -0.00965, -0.00897, -0.00832, -0.00768, -0.00711, -0.00659, -0.0061, -0.00563, -0.00518, -0.00478, -0.00445, -0.00416, -0.00383, -0.00354, -0.00327, -0.00302, -0.00277, -0.00253, -0.00235, -0.00216, -0.00203, -0.00189, -0.00172, -0.00159, -0.00151, -0.00139, -0.00132, -0.0012, -0.00112, -0.00106, -0.00096, -0.00089, -0.00084, -0.00081, -0.00073, -0.00067, -0.00063, -0.00061, -0.0006, -0.00053, -0.00048, -0.00044, -0.00041, -0.00039, -0.00039, -0.00039, -0.00033, -0.00028, -0.00024, -0.0002, -0.00017, -0.00015, -0.00013, -0.00011, -0.00009, -0.00008, -0.00007, -0.00006],
  central: [0, -0.00301, -0.00528, -0.00679, -0.00753, -0.00746, -0.00738, -0.00729, -0.00721, -0.00711, -0.00702, -0.00689, -0.00675, -0.0066, -0.00642, -0.00621, -0.00596, -0.00569, -0.00539, -0.00506, -0.00474, -0.00444, -0.00415, -0.00386, -0.00359, -0.00333, -0.00307, -0.00284, -0.00264, -0.00244, -0.00225, -0.00207, -0.00191, -0.00178, -0.00166, -0.00153, -0.00142, -0.00131, -0.00121, -0.00111, -0.00101, -0.00094, -0.00087, -0.00081, -0.00075, -0.00069, -0.00064, -0.0006, -0.00056, -0.00053, -0.00048, -0.00045, -0.00042, -0.00038, -0.00036, -0.00034, -0.00032, -0.00029, -0.00027, -0.00025, -0.00024, -0.00024, -0.00021, -0.00019, -0.00018, -0.00016, -0.00016, -0.00016, -0.00016, -0.00013, -0.00011, -0.0001, -0.00008, -0.00007, -0.00006, -0.00005, -0.00004, -0.00004, -0.00003, -0.00003, -0.00002],
};

// coreOn: the macro core replaces the tax-mix channel and the Growth Tax drag, so both are left out.
function growthLevelFactor(yr, growthCase, growthTaxOn = true, coreOn = false) {
  const i = GROWTH_CASE_INDEX[growthCase] ?? 1;
  let level = 1;
  for (const [name, ch] of Object.entries(GROWTH_CHANNELS)) if (!(coreOn && name === 'taxMix')) level *= 1 + ch[i] * Math.min(1, yr / ch[3]);
  if (growthCase === 'high' && yr >= 20) level *= Math.pow(1.001, yr - 19);
  const drag = growthTaxOn && !coreOn ? GROWTH_TAX_DRAG[growthCase ?? 'central'] : null;
  if (drag) level *= 1 + drag[Math.min(yr, drag.length - 1)];
  return level;
}

// Abundance Floor: extra immigrants (millions, cumulative) needed to hold `target` covered
// workers per Social Security beneficiary. Baseline ratio from the 2026 Trustees Report;
// 186M covered workers growing 0.3%/yr; 0.7 covered workers per immigrant. Admissions ramp to
// the requirement in equal steps over `rampYears`.
const SSA_RATIO_POINTS = [[2025, 2.6], [2035, 2.3], [2075, 1.9]];
function baselineWorkerRatio(fy) {
  const pts = SSA_RATIO_POINTS;
  if (fy <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (fy <= pts[i][0]) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      return y0 + (y1 - y0) * (fy - x0) / (x1 - x0);
    }
  }
  return pts[pts.length - 1][1];
}
function abundanceImmigrants(yr, p) {
  if (!p.abundanceFloorOn) return 0;
  const workers = 186e6 * Math.pow(1.003, yr);
  const beneficiaries = workers / baselineWorkerRatio(2025 + yr);
  const extraWorkers = Math.max(0, p.abundanceTarget * beneficiaries - workers);
  const required = extraWorkers / 0.7 / 1e6;
  return required * Math.min(1, yr / Math.max(1, p.abundanceRampYears));
}
// Output of each added resident relative to the average resident (decided 2026-11-15). CBO's July
// 2024 immigration-surge report: real GDP 2.9% higher in 2034 (p. 21) for about 10 million more
// residents, about 3% more people, once US-born children, deaths and emigration are counted (p. 7).
// The GDP level rises by this ratio times added residents over the native population.
const IMMIGRANT_OUTPUT_RATIO = 1.0;
// Entrepreneurship and innovation premium on top of CBO's effect [low, central, high], high case
// only (decided 2026-11-15; CBO's figure already includes innovation). Immigrants found firms at
// 0.83% a year against 0.46% for natives (Azoulay, Jones, Kim & Miranda 2022), and immigrant-founded
// firms are 35% more likely to patent. The size is an assumption; it phases in over 10 years.
const IMMIGRANT_ENTREPRENEURSHIP_PREMIUM = [0, 0, 0.25];
const IMMIGRANT_PREMIUM_PHASE_YEARS = 10;
// Federal cost of each resident added by the Abundance Floor, 2024 dollars per person a year, scaled
// with real GDP per person (decided 2026-10-25). FY2024 outlays per US resident (336M): health function
// (Medicaid, ACA, public health) $911.7B, after the five-year bar on new immigrants' Medicaid; education,
// training and social services $304.6B; Medicare $874.1B, phasing in with years since arrival like
// Social Security; federal transportation and water infrastructure $132B (CBO, 2023).
// One-time capital: state and local fixed assets of $16.0T (BEA, 2023), $47,700 a resident, times the
// federal share of infrastructure spending (132/626 = 21%), spent in the year of arrival.
// Other domestic programs (justice, community development, natural resources, general government,
// science): the rest of FY2024 noninterest outlays after Social Security, defense, income security
// (replaced by the prebate, already per person), Medicare, health, education, transportation and
// veterans, about $0.31T or $925 a resident (approximate).
const IMMIGRANT_COSTS = { health: 2713, education: 907, medicare: 2601, infrastructure: 393, otherDomestic: 925 };
const IMMIGRANT_HEALTH_BAR_YEARS = 5; // current-law Medicaid bar; the Healthcare Supplement covers lawful residents from arrival
// Health Fund cost of added residents by age (decided 2026-11-29, red-team FINDINGS 3.4). Arrivals
// enter with the age mix of new permanent residents, DHS Yearbook FY2023 Table 8 (1,172,910 persons
// by age; five-year bins spread evenly), and age a year a year with no deaths or departures before
// 65 [U]. Cost at each age is the US average, CMS Office of the Actuary, Personal Health Care Spending
// by Age 2020, Table 7: 0-18 $4,217, 19-44 $6,669, 45-64 $12,577; Table 1 totals ($M) 324,242,
// 759,960, 1,039,838 set the populations. IMMIGRANT_HEALTH_WEIGHT[t]: under-65 cost per arrival t
// years after arrival, relative to the US under-65 average (0.92 at arrival; residents who turn 65
// move to Medicare, counted in IMMIGRANT_COSTS).
const LPR_AGES_FY2023 = [[0, 0, 3420], [1, 4, 27610], [5, 9, 55940], [10, 14, 67850], [15, 19, 70230], [20, 24, 90500],
  [25, 29, 120800], [30, 34, 142120], [35, 39, 122850], [40, 44, 103210], [45, 49, 90580], [50, 54, 78780],
  [55, 59, 63560], [60, 64, 50960], [65, 74, 62420], [75, 84, 22090]];
const CMS_UNDER65_2020 = [[18, 4217, 324242], [44, 6669, 759960], [64, 12577, 1039838]]; // [top age, per capita, total $M]
const IMMIGRANT_HEALTH_WEIGHT = (() => {
  const ages = new Array(100).fill(0);
  for (const [a, b, n] of LPR_AGES_FY2023) for (let x = a; x <= b; x++) ages[x] += n / (b - a + 1);
  const total = ages.reduce((t, v) => t + v, 0);
  const pcAt = age => CMS_UNDER65_2020.find(([top]) => age <= top)[1];
  const usPc = CMS_UNDER65_2020.reduce((t, g) => t + g[2], 0) / CMS_UNDER65_2020.reduce((t, g) => t + g[2] / g[1], 0);
  return Array.from({ length: 101 }, (_, t) => ages.reduce((w, n, a) => w + (a + t < 65 ? n * pcAt(a + t) : 0), 0) / total / usPc);
})();
const INFRA_CAPITAL_PER_RESIDENT = 47700 * 0.21;

// Macro core: rigid spending's response to a lasting change in the GDP level. 'horizon' (default):
// one response by years since the change for Accord-created and shocked GDP (inputs.js
// SPENDING_GDP_RESPONSE); 'flat': the earlier constants, p.spendingElasticity for Accord-created GDP
// and p.macroSpendingGdpElasticity for shocked GDP, at every horizon.
const spendingResponseMode = p => p.macroSpendingResponse ?? 'horizon';
const spendingCurve = p => SPENDING_GDP_RESPONSE[p.macroHealthSpendingLongRun ?? 'level'];
// dev[s]: the level's deviation (level - 1) in year s, dev[0] = 0; each year's change in it moves
// spending by the response at its age.
function spendingResponse(dev, t, curve) {
  let r = 0;
  for (let s = 1; s <= t; s++) r += curve[Math.min(t - s, curve.length - 1)] * (dev[s] - (dev[s - 1] ?? 0));
  return r;
}

// Real trend that sizes rigid spending in a shock draw: the central path, moved by the response to
// the path's shocked trend's deviation from it (key: 'A' or 'C', the path's deviation history).
function rigidShockedTrend(M, yr, shockedTrend, key) {
  const c = M.shock.central.trend[yr];
  if (spendingResponseMode(M.p) === 'flat') {
    const e = M.p.macroSpendingGdpElasticity ?? NONINTEREST_OUTLAY_GDP_ELASTICITY;
    return e ? c * (1 + e * (shockedTrend / c - 1)) : c;
  }
  const dev = (M.shock.spendDev ??= { A: [0], C: [0] })[key];
  dev[yr] = shockedTrend / c - 1;
  return c * (1 + spendingResponse(dev, yr, spendingCurve(M.p)));
}

function citizenFloorPerCap(p, priceLevel) {
  return p.citizenFloor * priceLevel;
}

// horizon: years to project. 35 is the default for the fiscal pages; lifetime pages run 60–100.
function runFiscalSimulation(p, horizon = 35) {
  p = withTopEndDefaults(p);
  if (p.macroShockDraw != null && !p.macroCoreOn) throw new Error('macroShockDraw needs macroCoreOn');
  if (p.macroCoreOn && p.__macroExp === undefined) return runWithMacroCore(p, horizon, runFiscalSimulation);
  const M = p.macroCoreOn ? initMacro(p, p.__macroExp) : null;
  const rows = [];
  const rec = RECESSION_SCENARIOS[p.recessionSeverity] ?? RECESSION_SCENARIOS.severe;

  // Macro state. realGdpBase is output without the Accord's level effects; trendBase is the
  // no-shock counterfactual used to size rigid spending commitments.
  let realGdpBase = p.startingGdp, trendBase = p.startingGdp;
  let priceLevel = 1.0;
  let scarLevel = 0, prevCycGap = 0;
  let debt = p.startingDebt;
  let ssTrustFund = null, ssDepletionYear = null, ssBackstopStartYear = null;
  let creditBp = 0; // phased-in borrowing-cost credit, in rate units
  let lienStock = 0, prevEffRate = p.baseInterestRate; // LVT deferral liens (nominal $) and last year's Treasury rate
  let hCredit = null; // homeowner credit state (macro core only)

  // Corporate value. Fundamental values grow with nominal GDP; market value = fundamental ×
  // valuation gap (recession shocks, recovering toward 1). Incumbents and entrants are pools.
  const corpEvPreLvt = (p.startingEvRatio + (p.financialGrowthTaxOn ? p.financialEquityGdp : 0)) * p.startingGdp
    * (p.revaluationOn ? 1 + p.revaluationPct : 1);
  // The LVT's capitalized loss on corporate land comes off corporate value at enactment (decided
  // 2026-12-04): Z.1 corporate land's share of business land, at Year-0 GDP.
  const corpLandLoss0 = p.lvtEquityLossOn && p.lvtRate > 0 ? lvtFiscalBreakdown({ rate: p.lvtRate, year: 0, nominalGdp: p.startingGdp,
    model: p.lvtModel, exemption: p.lvtExemption, assessmentBasis: p.lvtAssessmentBasis, groundRentYield: p.lvtGroundRentYield,
    landGrowthElasticity: p.lvtLandElasticity }).corpLoss : 0;
  // Macro core: Year-0 values from payouts (enactment expectations), the LVT loss as a share of
  // corporate equity, and ownership measured on equity (FINDINGS 4.1 ruling).
  const macro0 = M ? valuesYear0(M, 'A') : null;
  const macroCorpEq0 = macro0 ? macro0.nfc * (1 + M.finEq0 / M.nfcEq0) : 0;
  const lvtFactor = M ? Math.max(0, 1 - corpLandLoss0 / macroCorpEq0) : 1;
  const macroStart = M ? valuesYear0(M, 'A', lvtFactor) : null;
  const corpEv0 = M ? macroCorpEq0 * lvtFactor + (macroStart.ev - macroStart.equity) : Math.max(0, corpEvPreLvt - corpLandLoss0);
  const passEv0 = M ? macroStart.equity - macroCorpEq0 * lvtFactor : p.passThroughGrowthTaxOn ? p.passThroughEquityGdp * p.startingGdp : 0;
  const ev0 = corpEv0 + passEv0;
  let prevCoreEv = ev0, macroLam = macroStart?.lam ?? 1;
  // Share of value in firms under $10M, outside the worker trust, blended across the two bases.
  const smallShare = (corpEv0 * p.smallFirmEvShare + passEv0 * p.passThroughSmallShare) / ev0;
  let fundInc = ev0, fundEnt = 0;
  let valGap = 1;
  let prevNomGdp = p.startingGdp, prevEvTotal = ev0, prevLam = macroStart?.lam ?? 1;
  let prevImmigrants = 0, prevPop = p.startingPopulation, prevWageSupplement = 0;
  // Real prebate per person relative to Year 0: grows each year with real GDP per person to the
  // year's indexing share, which rises toward prebateIndexHigh as debt nears the floor.
  let prebateRealMult = 1, prevPcIdx = 1, prevDebtGdp = p.startingDebt / p.startingGdp;
  const arrivals = []; // millions admitted each year, for the health bar and Medicare aging
  const convertedRates = convertedWageTaxRates(accordSchedule({ brackets: p.incomeTaxBrackets ?? undefined,
    lowRate: p.incomeTaxLow, highRate: p.incomeTaxHigh, threshold: p.incomeTaxThreshold,
    riseEnd: p.incomeTaxRiseEnd, riseShape: p.incomeTaxRiseShape, floorRate: p.incomeTaxFloorRate }), p.incomeTaxExemptSingle, p.incomeTaxExemptJoint, p.ssUncapOn,
    { core: !!p.macroCoreOn && p.incomeBracketBase === 'soiFy2025' });
  let housing = initialHousingState(p);
  let deferredBalance = 0; // top earners' postponed income not yet realized (3.9)
  let histInc = [ev0], histEnt = [0];
  // Incumbent groups: companies grow at different rates, so they reach the 21% cap in different
  // years. Each group's share of incumbent value drifts with its relative growth; the total is unchanged.
  const NP = Math.max(1, p.incumbentPools ?? 1);
  const poolDelta = Array.from({ length: NP }, (_, i) => NP > 1 ? (p.incumbentGrowthSpread ?? 0) * (2 * i / (NP - 1) - 1) : 0);
  let poolShare = Array(NP).fill(1 / NP);
  const poolF = Array(NP).fill(0), poolHist = Array.from({ length: NP }, () => [ev0 / NP]);
  let fInc = 0, fEnt = 0;            // AMCF ownership fraction of each pool (per-company cap proxy)
  let workerEquity = 0, workerAtCap = false, workerCohorts = [];
  let wefUnits = 0, wefPrice = 1; // Worker Equity Fund units outstanding (nominal) and unit price index
  let creditBalance = 0;

  // Claims on the AMCF: Treasury tranche, citizen units, private unit holders; plus a
  // diversified pool bought with reinvested citizen dividends.
  let tClaim = 0, cClaim = 0, pClaim = 0, diversified = 0, amcfAssetsPrev = 0;
  const inheritanceGdpShare = p.inheritanceTaxOn ? inheritanceTax(p).gdpShare : 0;
  // Mechanical top-end scoring fixes (2026-12-09 audit): the gains share of the top response starts
  // from today's gains rate, and the inheritance base is net of the tax the estate pays at death.
  // Applied under the macro core only, so the core-off engine (the live site) is unchanged.
  const topFixes = !!p.macroCoreOn;
  let deferredTaxOwed = 0; // (a) tax owed on the postponed balance, with the interest charge
  const retState = { balance: 0 };
  let eClaim = 0, advanceBalance = 0, brakeLastYear = true;
  let prevRealGrant = 0, prevGdpPcIdx = 1, scripReserve = 0, lastRealGrant = 0; const endowmentHistory = []; // citizen endowment (citizenEndowmentOn)
  const privateCohorts = []; // private purchases by year, for term repurchase
  // Citizen units per person by single year of age (amcfAgeDrawdownOn), scaled to cClaim each year.
  const ageBal = new Array(AGE_SHARE.length).fill(0), ageDraw = new Array(AGE_SHARE.length).fill(0);
  const ageAvg = () => AGE_SHARE.reduce((a, sh, i) => a + sh * ageBal[i], 0);
  const scaleAges = (perPerson) => { const avg = ageAvg(); if (avg > 0) for (let i = 0; i < ageBal.length; i++) ageBal[i] *= perPerson / avg; };
  let selfFundingYear = null;

  // Health excess-cost-growth shock (shocks.js; draws only, both paths): the cumulated shock scales health
  // spending, and a year with the shock above the trigger suspends the growth cap's cut that year.
  const hsE = M?.shock && p.macroHealthShockOn ? healthShockPath(M.shock.index) : null;
  const hsMult = [1], hsSuspended = [];
  if (hsE) for (let t = 1; t <= horizon; t++) { const e = hsE[Math.min(t, hsE.length) - 1] ?? 0; hsMult[t] = hsMult[t - 1] * Math.exp(t <= hsE.length ? e : 0); hsSuspended[t] = t <= hsE.length && e > HEALTH_SHOCK_TRIGGER_SD * HEALTH_SHOCK_SD; }
  const clPremiumRate = hsE ? clPremiumOffsetRevenueRate({ core: !!p.macroCoreOn && p.incomeBracketBase === 'soiFy2025' }) : 0;
  const accordSpendDev = [0]; // macro core: Accord-created GDP level less 1, by year (spendingResponse)

  // Current-law path
  let clDebt = p.startingDebt, clRealGdp = p.startingGdp, clTrend = p.startingGdp, clPriceLevel = 1.0;

  for (let yr = 1; yr <= horizon; yr++) {
    const shockOffset = p.recessionYear > 0 ? yr - p.recessionYear : -1;
    const shock = shockOffset >= 0 ? rec.profile[shockOffset] : undefined;
    const shockWindow = Object.keys(rec.profile).length;
    const inShockWindow = shockOffset >= 0 && shockOffset < shockWindow;

    // ── Output ──
    const prevDebtRatio = debt / prevNomGdp;
    const gdpDrag = 0.002 * Math.max(0, prevDebtRatio - 1.0);
    // Macro core: trend output is current law's potential from the production function; the debt
    // drag is replaced by the closure's rate acting on capital.
    const macroYcl = M ? outputCL(M, yr, p.startingPopulation * Math.pow(1 + p.populationGrowthRate, yr)) : 0;
    const trendGrowth = M ? macroYcl / trendBase - 1 : p.baseRealGdpGrowth - gdpDrag;
    trendBase *= (1 + trendGrowth);
    if (inShockWindow) scarLevel += rec.scar / shockWindow;
    const potentialBase = trendBase * (1 - scarLevel);
    realGdpBase *= (1 + trendGrowth + (shock?.gdp ?? 0));
    if (!inShockWindow) realGdpBase += (potentialBase - realGdpBase) * rec.recovery;
    realGdpBase = Math.min(realGdpBase, potentialBase);
    const cycGap = Math.max(0, 1 - realGdpBase / potentialBase);

    let admitRate = p.abundanceMaxAdmitRate > 0 ? p.abundanceMaxAdmitRate
      : p.abundanceAdmitRate * (p.abundanceAdmitPhaseYears > 0 ? Math.min(1, yr / p.abundanceAdmitPhaseYears) : 1);
    if (p.abundanceAdmitRate > 0 && p.abundanceHousingEscalator && housing.shortage < 0)
      admitRate = Math.min(p.abundanceEscalatorMax, admitRate + 0.5 * -housing.shortage * p.immigrantPersonsPerHousehold / prevPop);
    const required = abundanceImmigrants(yr, { ...p, abundanceRampYears: 1 });
    const immigrants = !p.abundanceFloorOn ? 0 : p.abundanceMaxAdmitRate > 0
      ? Math.min(required, prevImmigrants + p.abundanceMaxAdmitRate * prevPop / 1e6)
      : admitRate > 0
        ? prevImmigrants + admitRate * prevPop / 1e6 // the floor rate every year; it meets the worker target by about Year 14 and exceeds it after
        : abundanceImmigrants(yr, p); // millions, cumulative
    const admitted = (immigrants - prevImmigrants) * 1e6, admitBase = prevPop;
    arrivals.push(Math.max(0, admitted));
    const arrivalsEffective = arrivals.reduce((t, a, k) => t + a * arrivalOutputWeight(yr - (k + 1)), 0);
    housing = stepHousing(housing, yr, admitted, p, prevPop, arrivalsEffective);
    const immPremium = p.immigrantPremiumOff ? 0 : IMMIGRANT_ENTREPRENEURSHIP_PREMIUM[GROWTH_CASE_INDEX[p.growthCase] ?? 1] * Math.min(1, yr / IMMIGRANT_PREMIUM_PHASE_YEARS);
    const nativePop = p.startingPopulation * Math.pow(1 + p.populationGrowthRate, yr);
    // Social Security costs use the unramped level (benefits follow years of covered work, already weighted).
    const immLevelRaw = 1 + IMMIGRANT_OUTPUT_RATIO * immigrants * 1e6 / nativePop * (1 + immPremium);
    const immLevel = 1 + IMMIGRANT_OUTPUT_RATIO * (1 + immPremium) * arrivalsEffective / nativePop;
    const trendRealIdx = trendBase / p.startingGdp;
    const trendPcIdx = trendRealIdx * p.startingPopulation
      / (nativePop + immigrants * 1e6);
    // Fund units and profit-sharing enter with a one-year lag: this year's are set after output.
    const laborLevel = 1 + laborSupplyEffect(p, trendRealIdx, trendPcIdx, yr, prevWageSupplement);
    // Macro core: hours enter the production function as labor (laborLevel's output response over the
    // labor share), added residents as effective persons; the remaining channels are output levels.
    const macroLaborPeople = M ? nativePop + IMMIGRANT_OUTPUT_RATIO * (1 + immPremium) * arrivalsEffective : 0;
    const macroHours = M ? 1 + (laborLevel - 1) / LABOR_OUTPUT_SHARE : 1;
    const macroChannels = M ? growthLevelFactor(yr, p.growthCase, p.growthTaxRate > 0, true) * (1 + untyingGdpGain(yr, p)) : 1;
    const macroYa = M ? outputAccord(M, yr, macroLaborPeople, macroHours, macroChannels) : 0;
    const engineGrowthLevel = M ? 0 : growthLevelFactor(yr, p.growthCase, p.growthTaxRate > 0) * laborLevel * (1 + untyingGdpGain(yr, p));
    const accordLevel = M ? macroYa / macroYcl : engineGrowthLevel * immLevel;
    const growthLevel = M ? accordLevel / immLevel : engineGrowthLevel;
    const realGdp = realGdpBase * accordLevel;
    // Macro core with a shock draw: the engine's inflation plus the draw's deviation (both paths).
    const inflNow = M ? yearInflation(M, yr) : p.inflationRate;
    priceLevel *= (1 + inflNow);
    const nominalGdp = realGdp * priceLevel;
    const trendNomGdpBase = trendBase * priceLevel; // rigid commitments are sized off the trend
    // With a shock draw, rigid spending follows the central (unshocked) real path, moved by the drawn
    // price level and by the horizon response to the drawn GDP-level changes (card 6, 2026-12-09;
    // inputs.js SPENDING_GDP_RESPONSE); revenue follows the shocked economy.
    const rigidTrend = M?.shock ? rigidShockedTrend(M, yr, trendBase, 'A') : trendBase;
    const rigidNomGdp = M?.shock ? rigidTrend * priceLevel : trendNomGdpBase;
    const rigidPotential = M?.shock ? rigidTrend * (1 - scarLevel) : potentialBase;
    const pop = nativePop + immigrants * 1e6;
    const popScale = pop / p.startingPopulation;
    const gdpPcIdx = (realGdp / pop) / (p.startingGdp / p.startingPopulation);
    const nomGrowth = nominalGdp / prevNomGdp - 1;

    // Current-law GDP this year (used by the macro core's corporate block and the VAT on new homes).
    // Macro core: current law's trend is the production function's, the same as trendBase.
    const clTrendGrowth = M ? trendGrowth : p.baseRealGdpGrowth;
    clTrend *= (1 + clTrendGrowth);
    clRealGdp *= (1 + clTrendGrowth + (shock?.gdp ?? 0));
    const clPotential = clTrend * (1 - scarLevel);
    if (!inShockWindow) clRealGdp += (clPotential - clRealGdp) * rec.recovery;
    clRealGdp = Math.min(clRealGdp, clPotential);
    const clCycGap = Math.max(0, 1 - clRealGdp / clPotential);
    clPriceLevel *= (1 + inflNow);
    const clNomGdp = clRealGdp * clPriceLevel;

    // Macro core: investment, payouts and values for both paths; the Accord's pools grow with
    // company value from payouts instead of nominal GDP. Ownership is measured on equity.
    let macroCl = null, macroCorp = null, macroValCl = null, macroVal = null, poolGrowth = nomGrowth;
    if (M) {
      macroCl = corporateYear(M, 'C', yr, { realGdp: clRealGdp, priceLevel: clPriceLevel, labor: nativePop, tauFed: FEDERAL_CORP_TAX_RATE, federalDebt: clDebt, pop: nativePop });
      macroCorp = corporateYear(M, 'A', yr, { realGdp, priceLevel, labor: macroLaborPeople * macroHours, tauFed: 0, sExpPath: M.exp?.A?.s, federalDebt: debt, pop });
      macroValCl = valuesYear(M, 'C', yr, macroCl);
      macroVal = valuesYear(M, 'A', yr, macroCorp, lvtFactor);
      poolGrowth = macroVal.ev / prevCoreEv - 1;
      prevCoreEv = macroVal.ev; macroLam = macroVal.lam;
    }

    // ── Corporate value: incumbents and entrants ──
    const e = p.entrantShare;
    const fundTotalPrev = fundInc + fundEnt;
    const births = e * fundTotalPrev;
    fundInc = fundInc * (1 + poolGrowth - e);
    if (NP > 1) {
      poolShare = poolShare.map((s, i) => s * (1 + poolDelta[i]));
      const sum = poolShare.reduce((a, s) => a + s, 0);
      poolShare = poolShare.map(s => s / sum);
      fInc = poolShare.reduce((a, s, i) => a + s * poolF[i], 0);
    }
    const entSurvivors = fundEnt * (1 + poolGrowth - e);
    fundEnt = entSurvivors + births;
    if (shock?.ev) valGap *= (1 + shock.ev);
    else if (!inShockWindow) valGap += (1 - valGap) * rec.recovery;
    const evInc = fundInc * valGap, evEnt = fundEnt * valGap, totalEV = evInc + evEnt;
    // Births enter with no AMCF stake, diluting the entrant pool's fraction.
    if (fundEnt > 0) fEnt = fEnt * entSurvivors / fundEnt;

    // Growth Tax per pool: 21% of value above the rolling high-water mark, until the fund
    // holds 21% of the pool. Entrants keep arriving, so the entrant pool keeps paying.
    const hwmInc = Math.max(...histInc), hwmEnt = Math.max(...histEnt);
    const poolEv = poolShare.map(s => evInc * s);
    // Invested-capital credit: with the macro core, the core's net investment by Growth Tax firms,
    // as a share of value; otherwise the engine's fixed share.
    const kCredit = M ? Math.max(0, GROWTH_TAX_CAPITAL_SHARE * macroCorp.netInv) / totalEV : p.growthTaxCapitalCredit;
    const lam = M ? macroLam : 1; // equity share of value, for ownership on equity (FINDINGS 4.1)
    const poolTax = poolEv.map((v, i) => poolF[i] < AMCF_OWNERSHIP_CAP ? p.growthTaxRate * Math.max(0, v - Math.max(...poolHist[i]) - kCredit * v) : 0);
    poolEv.forEach((v, i) => { poolHist[i].push(v); if (poolHist[i].length > GROWTH_TAX_HWM_YEARS) poolHist[i].shift(); });
    const taxInc = NP > 1 ? poolTax.reduce((a, v) => a + v, 0)
      : (fInc < AMCF_OWNERSHIP_CAP ? p.growthTaxRate * Math.max(0, evInc - hwmInc - kCredit * evInc) : 0);
    const taxEnt = fEnt < AMCF_OWNERSHIP_CAP ? p.growthTaxRate * Math.max(0, evEnt - hwmEnt - kCredit * evEnt) : 0;
    histInc.push(evInc); histEnt.push(evEnt);
    if (histInc.length > GROWTH_TAX_HWM_YEARS) histInc.shift();
    if (histEnt.length > GROWTH_TAX_HWM_YEARS) histEnt.shift();
    const growthTax = taxInc + taxEnt;
    const evGrowth = Math.max(0, totalEV - prevEvTotal);

    // Equity Excise and codetermination credits
    // Tier 2 and larger firms ($10M+ EV) fund a worker trust; Tier 1 firms pay into the Sectoral Fund instead.
    // Firms in the $10M-$20M band hold a trust target that rises from 0% to 21% across the band,
    // about half the full target on average, so they count at half weight.
    // Headcount test: firms under $10M with 50+ FTE fund a trust, phased in to 100 FTE. The share is
    // already weighted for the phase-in.
    const headcountIn = smallShare * (p.smallFirmHeadcountShare ?? 0);
    const trustEV = lam * totalEV * (1 - smallShare + headcountIn - 0.5 * (p.phaseInBandEvShare ?? 0));
    // The trust holds equity, so its stake moves with equity value (enterprise value x equity share);
    // with the macro core off the equity share is 1 and this is enterprise value.
    // Macro core: the trust's existing stakes earn the return on existing firms, so this year's births
    // (new firms and issuance, entrantShare) do not raise their value; new firms' stakes arrive as
    // inflows (the excise on each entering cohort, below). Core off keeps the engine's carry with total
    // enterprise value, births included.
    const existingEV = M ? totalEV - births * valGap : totalEV;
    const carriedWorker = workerEquity * (prevEvTotal > 0 ? existingEV * lam / (prevEvTotal * prevLam) : 1);
    const workerEquityPrev = workerEquity;
    let equityExcise;
    if (M) {
      // Macro core (theory-session call, Claude's interpretation, 2026-12-07): firms enter the trusts by
      // cohort. Each year's births join at a 0% stake and pay the Equity Excise (equityExciseRate a year
      // in new shares) until their trusts reach 21%, like the Year-0 firms. Existing cohorts' value
      // earns the return on existing firms.
      const growthExisting = prevEvTotal > 0 ? existingEV * lam / (prevEvTotal * prevLam) : 1;
      let held = 0;
      for (const c of workerCohorts) { c.v *= growthExisting; held += c.v; }
      if (trustEV - held > 0) workerCohorts.push({ v: trustEV - held, f: 0 });
      equityExcise = 0; workerEquity = 0;
      for (const c of workerCohorts) {
        const step = Math.min(p.equityExciseRate, Math.max(0, WORKER_EQUITY_CAP - c.f));
        equityExcise += step * c.v; c.f += step; workerEquity += c.f * c.v;
      }
      // Cohorts at the cap merge into one.
      const capped = workerCohorts.filter(c => c.f >= WORKER_EQUITY_CAP * (1 - 1e-12));
      if (capped.length > 1) {
        const v = capped.reduce((a, c) => a + c.v, 0);
        workerCohorts = [{ v, f: WORKER_EQUITY_CAP }, ...workerCohorts.filter(c => !capped.includes(c))];
      }
      workerAtCap = workerCohorts.every(c => c.f >= WORKER_EQUITY_CAP * (1 - 1e-12));
    } else {
      // The excise stops at the cap within the year it is reached, so the trust never overshoots 21%.
      equityExcise = workerAtCap ? 0 : Math.min(trustEV * p.equityExciseRate, Math.max(0, trustEV * WORKER_EQUITY_CAP - carriedWorker));
      workerEquity = workerAtCap ? trustEV * WORKER_EQUITY_CAP : carriedWorker + equityExcise;
      if (!workerAtCap && workerEquity >= trustEV * WORKER_EQUITY_CAP * (1 - 1e-9)) workerAtCap = true;
    }
    const creditGenerated = equityExcise;
    const available = creditBalance + creditGenerated;
    const creditUsed = Math.min(available, growthTax * p.creditCapFrac);
    creditBalance = available - creditUsed;
    const netShare = growthTax > 0 ? (growthTax - creditUsed) / growthTax : 0;
    // Scrip raises the fund's fraction of each pool, never past the cap.
    const poolScrip = poolEv.map((v, i) => Math.min(poolTax[i] * netShare, Math.max(0, AMCF_OWNERSHIP_CAP - poolF[i]) * v * lam));
    const scripInc = NP > 1 ? poolScrip.reduce((a, v) => a + v, 0)
      : Math.min(taxInc * netShare, Math.max(0, AMCF_OWNERSHIP_CAP - fInc) * evInc * lam);
    const scripEnt = Math.min(taxEnt * netShare, Math.max(0, AMCF_OWNERSHIP_CAP - fEnt) * evEnt * lam);
    const amcfNetScrip = scripInc + scripEnt;

    // ── AMCF claims ──
    const domesticBefore = (fInc * evInc + fEnt * evEnt) * lam;
    // Macro core: the diversified pool is a developed ex-US equity index (growth-core.js exUsYear) and
    // revalues at its price return; its dividends are paid as cash below. Core off: the earlier
    // treatment (diluted by new issuance like the domestic stake, earning the domestic yield).
    const exUs = M ? exUsYear(M, yr) : null;
    diversified *= M ? 1 + exUs.priceReturn : 1 + nomGrowth - e;
    const navBefore = domesticBefore + diversified;
    const claimsPrev = tClaim + cClaim + pClaim + eClaim + scripReserve;
    const amcfK = claimsPrev > 0 ? navBefore / claimsPrev : 1;
    if (claimsPrev > 0) {
      const k = amcfK;
      tClaim *= k; cClaim *= k; pClaim *= k; eClaim *= k; advanceBalance *= k; scripReserve *= k;
      for (const c of privateCohorts) c.value *= k;
    }
    if (NP > 1) {
      poolEv.forEach((v, i) => { poolF[i] += v > 0 ? poolScrip[i] / (v * lam) : 0; });
      fInc = poolShare.reduce((a, s, i) => a + s * poolF[i], 0);
    } else fInc += evInc > 0 ? scripInc / (evInc * lam) : 0;
    fEnt += evEnt > 0 ? scripEnt / (evEnt * lam) : 0;
    const citizenScrip = amcfNetScrip * p.citizenScripShare;
    tClaim += amcfNetScrip - citizenScrip;
    // Endowment: citizen scrip and units returned at death stay in a permanent trust, which pays
    // citizenPayoutRate of its 5-year average value to every citizen as units each year.
    let citizenIssue = citizenScrip, deathReturns = 0;
    if (p.citizenEndowmentOn) {
      deathReturns = cClaim * p.deathReturnRate;
      cClaim -= deathReturns;
      eClaim += citizenScrip + deathReturns;
      endowmentHistory.push(eClaim);
      const recent = endowmentHistory.slice(-5);
      citizenIssue = Math.min(eClaim, p.citizenPayoutRate * recent.reduce((a, v) => a + v, 0) / recent.length);
      eClaim -= citizenIssue;
      // Advance: the Treasury tranche lends units to lift grants to the scrip grant; the endowment
      // repays from payouts above it. The balance is in units and earns the fund's return.
      if (p.citizenAdvanceOn) {
        if (citizenIssue < citizenScrip) {
          const adv = Math.min(citizenScrip - citizenIssue, tClaim);
          tClaim -= adv; advanceBalance += adv; citizenIssue += adv;
        } else if (advanceBalance > 0 && p.advanceRepayRate > 0) {
          const repay = Math.min(advanceBalance, p.advanceRepayRate * eClaim);
          eClaim -= repay; tClaim += repay; advanceBalance -= repay;
        } else if (advanceBalance > 0) {
          const repay = Math.min(advanceBalance, p.advanceRepayShare * (citizenIssue - citizenScrip));
          citizenIssue -= repay; tClaim += repay; advanceBalance -= repay;
        }
      }
    }
    // Citizen reserve: part of citizen scrip is held back and released at a steady rate, so grants
    // do not drop when established companies reach the 21% cap.
    if (!p.citizenEndowmentOn && p.scripReserveShare > 0) {
      const held = citizenScrip * p.scripReserveShare;
      scripReserve += held;
      const released = p.scripReserveStabilize ? 0 : scripReserve * p.scripReserveRelease;
      scripReserve -= released;
      citizenIssue += released - held;
    }
    if (p.amcfAgeDrawdownOn) {
      // A year older: each age takes the balance of the age below it; newborns start at zero.
      for (let i = ageBal.length - 1; i > 0; i--) ageBal[i] = ageBal[i - 1];
      ageBal[0] = 0;
      scaleAges(cClaim / pop);
    }
    if (!p.citizenEndowmentOn && p.deathReturnsOn) {
      deathReturns = p.amcfAgeDrawdownOn ? pop * AGE_SHARE.reduce((a, sh, i) => a + sh * AGE_QX[i] * ageBal[i], 0)
        : cClaim * p.deathReturnRate;
      cClaim -= deathReturns;
      if (p.deathReturnsToTreasuryUntilGoal && brakeLastYear) tClaim += deathReturns;
      else citizenIssue += deathReturns;
    }
    if (!p.citizenEndowmentOn && p.grantPathOn) {
      const target = p.grantPathStart * Math.pow(1 + p.grantPathGrowth, yr - 1) * priceLevel * pop;
      if (citizenIssue > target) { scripReserve += citizenIssue - target; citizenIssue = target; }
      else { const released = Math.min(scripReserve, target - citizenIssue); scripReserve -= released; citizenIssue += released; }
      const excess = scripReserve - p.grantPathReserveYears * target;
      if (excess > 0) { scripReserve -= excess / 5; citizenIssue += excess / 5; }
    }
    if (!p.citizenEndowmentOn && p.scripReserveShare > 0 && p.scripReserveStabilize) {
      const target = lastRealGrant * Math.pow(gdpPcIdx / prevGdpPcIdx, p.scripReserveTargetIndex) * priceLevel * pop;
      const released = Math.min(scripReserve, Math.max(target - citizenIssue, p.scripReserveDrain * scripReserve, 0));
      scripReserve -= released; citizenIssue += released;
    }
    cClaim += citizenIssue;
    // Citizen floor in units, topped up from the Treasury tranche.
    let floorTotal = citizenFloorPerCap(p, priceLevel) * Math.pow(gdpPcIdx, p.citizenFloorIndex ?? 0) * pop;
    // Ratchet reference: the highest real grant reached, carried forward with real GDP per person.
    const ratchetRef = prevRealGrant * Math.pow(gdpPcIdx / prevGdpPcIdx, p.grantRatchetIndex);
    const ratchetPaused = (p.grantRatchetAfterGoal && brakeLastYear) || (p.grantRatchetPauseInRecession && cycGap > 0.005);
    if (p.grantRatchetOn && !ratchetPaused) floorTotal = Math.max(floorTotal, ratchetRef * priceLevel * pop);
    if (p.grantPathOn && p.grantPathRecessionBridge && cycGap > 0.005)
      floorTotal = Math.max(floorTotal, p.grantPathStart * Math.pow(1 + p.grantPathGrowth, yr - 1) * priceLevel * pop);
    const topUp = Math.min(Math.max(0, floorTotal - citizenIssue), tClaim);
    tClaim -= topUp; cClaim += topUp;
    // Enhanced grants (care credit, public-employee units) are issued from the Treasury tranche,
    // like the floor top-up, at the same per-person grant as every citizen receives.
    const grantPerCap = (citizenIssue + topUp) / pop;
    prevRealGrant = Math.max(grantPerCap / priceLevel, ratchetRef); prevGdpPcIdx = gdpPcIdx;
    lastRealGrant = grantPerCap / priceLevel;
    const ceocGrants = p.ceocOn ? CEOC_EXTRA_GRANTS * popScale : 0;
    const pseuGrants = p.pseuOn ? p.pseuMultiple * PUBLIC_EMPLOYEES * popScale : 0;
    const extraUnits = Math.min(grantPerCap * (ceocGrants + pseuGrants), tClaim);
    const ceocUnits = ceocGrants + pseuGrants > 0 ? extraUnits * ceocGrants / (ceocGrants + pseuGrants) : 0;
    const pseuUnits = extraUnits - ceocUnits;
    tClaim -= extraUnits; cClaim += extraUnits;
    const citizenDeposit = citizenIssue + topUp + extraUnits;
    if (selfFundingYear == null && citizenIssue >= floorTotal) selfFundingYear = yr;

    // Cash: payouts are a share of GDP, paid as a yield on trend corporate value.
    const payoutGdp = p.payoutGdpStart + (p.payoutGdpMature - p.payoutGdpStart) * Math.min(yr / 20, 1);
    const combinedYield = M ? macroVal.yield : payoutGdp / (p.startingEvRatio * (p.revaluationOn ? 1 + p.revaluationPct : 1));
    const nav = tClaim + cClaim + pClaim + eClaim + scripReserve;
    // Macro core: the fund's cash is its ownership share of each US pool's payouts (the stake times the
    // payout yield on equity) plus the ex-US dividend yield on the diversified pool, so US payouts add
    // up across holders. Theory-session call; Brayden may reverse.
    const amcfCashFlow = M ? (fInc * evInc + fEnt * evEnt) * lam * combinedYield + diversified * exUs.yield : nav * combinedYield;
    const amcfYield = nav > 0 ? amcfCashFlow / nav : combinedYield;
    const cashT = nav > 0 ? amcfCashFlow * tClaim / nav : 0;
    const cashC = nav > 0 ? amcfCashFlow * cClaim / nav : 0;
    const cClaimAtCash = cClaim;
    const cashE = nav > 0 ? amcfCashFlow * eClaim / nav : 0;
    eClaim += cashE; diversified += cashE;
    const cashR = nav > 0 ? amcfCashFlow * scripReserve / nav : 0;
    scripReserve += cashR; diversified += cashR;
    advanceBalance *= 1 + (M ? amcfYield : combinedYield);
    // Worker trust: shares stay in trust permanently, so the 21% stake is a permanent endowment.
    // Its dividends go to current workers: part as cash profit-sharing from their own company,
    // the rest as new Worker Equity Fund units by hours worked. Units are portable property,
    // pay cash dividends, and are diluted by new issuance like any existing holding.
    const workerDividends = workerEquity * combinedYield;
    const workerProfitShare = workerDividends * p.workerProfitShare;
    const workerUnitAccrual = workerDividends - workerProfitShare;
    prevWageSupplement = workerDividends / (COMP_GDP * nominalGdp);
    // Macro core: units are priced like the company pools they claim on (value from Tobin's q).
    const unitGrowth = M ? poolGrowth : nomGrowth;
    wefPrice *= (1 + unitGrowth - e);
    wefUnits = wefUnits * (1 + unitGrowth - e) + workerUnitAccrual;
    // Units offered for sale (citizen withdrawals, then Treasury sales) go first to reinvested
    // citizen dividends when citizensBuyFirst is on, then to private buyers up to the cap.
    // Withdrawals the cap leaves unsold are bought by the Treasury tranche; Treasury sales stop.
    // Dividend cash not spent on units buys diversified assets, less the share citizens elect to take
    // as cash in the macro core (macroSpareCashElection). No company shares are sold.
    const liqRate = 0.375 * (0.5 + 0.5 * Math.exp(-yr / 15));
    let wantWithdraw = citizenDeposit * liqRate, retireeWant = 0;
    if (p.amcfAgeDrawdownOn) {
      // Grants are equal per person at every age (children's are custodial). Holders under the
      // drawdown age keep the share-of-grant pattern, taken from ages 18 and up (children's units
      // are locked); holders at or above it draw 1/(remaining life expectancy) of their balance.
      const startAge = Math.min(ageBal.length, Math.max(18, p.amcfDrawStartAge));
      const perGrant = citizenDeposit / pop;
      for (let i = 0; i < ageBal.length; i++) ageBal[i] += perGrant;
      const shareUnder = AGE_SHARE.slice(0, startAge).reduce((a, v) => a + v, 0);
      const shareAdultUnder = AGE_SHARE.slice(18, startAge).reduce((a, v) => a + v, 0);
      const underPerPerson = shareAdultUnder > 0 ? perGrant * liqRate * shareUnder / shareAdultUnder : 0;
      let total = 0;
      for (let i = 0; i < ageBal.length; i++) {
        const d = i < 18 ? 0 : i < startAge ? Math.min(ageBal[i], underPerPerson) : ageBal[i] / Math.max(1, p.amcfDrawRule === 'lifeExpectancy' ? AGE_EX[i] : (RMD_DIVISOR[i] || AGE_EX[i]));
        ageDraw[i] = d; ageBal[i] -= d; total += AGE_SHARE[i] * d;
        if (i >= startAge) retireeWant += AGE_SHARE[i] * d * pop;
      }
      wantWithdraw = total * pop;
    }
    const withdrawals = Math.min(cClaim + cashC, wantWithdraw);
    const treasuryFirst = p.amcfAgeDrawdownOn && p.treasuryBuysRetireeUnits !== 'off' && wantWithdraw > 0
      ? withdrawals * retireeWant / wantWithdraw : 0;
    let citizenCash = p.citizensBuyFirst ? cashC : 0;
    const citizenBuysW = Math.min(withdrawals - treasuryFirst, citizenCash);
    citizenCash -= citizenBuysW;
    // Units reaching the end of their term return to the Treasury tranche at NAV.
    let expiryBuyback = 0;
    if (p.privateUnitTerm > 0) {
      while (privateCohorts.length && yr - privateCohorts[0].year >= p.privateUnitTerm) {
        expiryBuyback += privateCohorts.shift().value;
      }
      expiryBuyback = Math.min(expiryBuyback, pClaim);
      pClaim -= expiryBuyback; tClaim += expiryBuyback;
    }
    const navNow = tClaim + cClaim + pClaim + eClaim + scripReserve + cashC;
    let privateRoom = Math.max(0, p.privateUnitCap * navNow - pClaim);
    const privateBuysW = Math.min(withdrawals - treasuryFirst - citizenBuysW, privateRoom);
    privateRoom -= privateBuysW;
    const treasuryBuysW = withdrawals - citizenBuysW - privateBuysW;
    const unitsOffered = p.unitSalesOn ? tClaim * p.unitSaleRate : 0;
    const citizenBuysT = Math.min(unitsOffered, citizenCash);
    citizenCash -= citizenBuysT;
    const privateBuysT = Math.min(unitsOffered - citizenBuysT, privateRoom);
    const unitsSold = citizenBuysT + privateBuysT;
    const spareCash = cashC - citizenBuysW - citizenBuysT;
    const spareCashPaid = M ? spareCash * p.macroSpareCashElection : 0;
    const reinvested = spareCash - spareCashPaid;
    cClaim += reinvested + citizenBuysT - withdrawals + citizenBuysW;
    if (p.amcfAgeDrawdownOn) scaleAges(cClaim / pop);
    diversified += reinvested;
    pClaim += privateBuysW + privateBuysT;
    tClaim += treasuryBuysW - unitsSold;
    if (treasuryFirst > 0 && p.treasuryBuysRetireeUnits === 'grants') { tClaim -= treasuryFirst; scripReserve += treasuryFirst; }
    if (privateBuysW + privateBuysT > 0) privateCohorts.push({ year: yr, value: privateBuysW + privateBuysT });
    const unitSaleProceeds = citizenBuysT + privateBuysT * (1 - p.unitSaleDiscount)
      - treasuryBuysW - expiryBuyback;
    const fundDomestic = (fInc * evInc + fEnt * evEnt) * lam;
    // Fund conservation check (macro core only; scripts/measures/run-draws.mjs): NAV_t = NAV_{t-1} x
    // (1 + market return on holdings) + inflows - outflows. AMCF: claims (Treasury tranche, citizen,
    // private and endowment units, the reserve) against holdings (domestic stake + diversified pool);
    // market return = holdings' revaluation before this year's flows; inflows = scrip, reinvested
    // dividends, endowment and reserve cash; unit trades between holders net to zero. Worker trusts:
    // market return on existing firms' equity; inflows = the excise.
    if (M) {
      const amcfReturn = amcfAssetsPrev > 0 ? navBefore / amcfAssetsPrev - 1 : 0;
      const amcfInflows = amcfNetScrip + reinvested + cashE + cashR;
      const workerReturn = prevEvTotal > 0 ? (totalEV - births * valGap) * lam / (prevEvTotal * prevLam) - 1 : 0;
      const workerInflows = equityExcise;
      (M.fundCheck ??= [])[yr] = {
        amcf: { navPrev: claimsPrev, navEnd: tClaim + cClaim + pClaim + eClaim + scripReserve, predicted: claimsPrev * (1 + amcfReturn) + amcfInflows,
          holdingsEnd: fundDomestic + diversified, k: amcfK, marketReturn: amcfReturn, inflows: amcfInflows },
        worker: { navPrev: workerEquityPrev, navEnd: workerEquity, predicted: workerEquityPrev * (1 + workerReturn) + workerInflows,
          marketReturn: workerReturn, excise: equityExcise,
          // What the engine's earlier carry (total enterprise value, births included) added on top.
          birthsCarryExcess: prevEvTotal > 0 ? workerEquityPrev * births * valGap * lam / (prevEvTotal * prevLam) : 0 },
      };
      amcfAssetsPrev = fundDomestic + diversified;
    }
    const amcfOwnershipPct = totalEV > 0 ? fundDomestic / (totalEV * lam) : 0;
    const workerOwnership = totalEV > 0 ? workerEquity / (totalEV * lam) : 0;

    // ── Revenue ──
    const el = line => Math.max(0, 1 - ((REV_ELASTICITY[line] ?? 1.0) - 1) * cycGap);
    const elLvt = Math.max(0, 1 - (REV_ELASTICITY.lvt - 1) * prevCycGap);
    const vatCompliance = Math.min(0.75 + 0.025 * (yr - 1), 0.90);
    // VAT on new homes (decided 2026-11-30, red-team 3.11): the new-construction part of the base
    // (45.7% of NEW_HOMES_GDP, Census C30 2025) follows private completions at the current-law value
    // per unit, in place of growing with Accord GDP. NHC homes are not added.
    const clUnits = CL_COMPLETIONS_0 * Math.pow(1.004, yr);
    const vatNewHomesExtra = p.vatNewHomesOn
      ? NEW_HOMES_NEW_CONSTRUCTION_SHARE * NEW_HOMES_GDP * (clNomGdp * (clUnits + housing.lvtUnits + housing.responseUnits) / clUnits - nominalGdp) / nominalGdp : 0;
    const vatGross = nominalGdp * (vatBase(p) + vatNewHomesExtra) * p.vatRate * vatCompliance * el('vat');
    const fatRev = p.fatOn ? nominalGdp * FINANCE_VA_GDP * p.vatRate * FAT_HOUSEHOLD_SHARE * el('vat') : 0;
    // Residential land values follow the engine's rent path (decided 2026-11-30, red-team 3.11): a
    // rent change moves house values one for one with land absorbing it, so land value moves by the
    // rent change over land's share of house value, 40.9% in 2019 (Davis, Larson, Oliner and Shui,
    // FHFA WP 19-01, p. 25; JME 2021). Applies to owner-occupied and rental land (2026-12-04).
    const lvt = lvtFiscalBreakdown({
      rate: p.lvtRate, year: yr, nominalGdp,
      model: p.lvtModel, exemption: p.lvtExemption,
      assessmentBasis: p.lvtAssessmentBasis,
      groundRentYield: p.lvtGroundRentYield,
      landGrowthElasticity: p.lvtLandElasticity,
    });
    const resFactor = p.lvtFollowsRents ? 1 + Math.max(-0.9, housing.rentGap / RES_LAND_SHARE_OF_VALUE) : 1;
    // Each piece scaled: residential pieces by the rent path, all by the cycle.
    const rentalShare = lvt.residential - lvt.ownerOcc, rentalLossShare = lvt.residentialLoss - lvt.ownerLoss;
    const lvtOwnerOcc = lvt.ownerOcc * resFactor * elLvt;
    const lvtNonRes = (lvt.nonRes + rentalShare * (resFactor - 1)) * elLvt;
    const lvtRev = lvtOwnerOcc + lvtNonRes;
    const landLossOwner = lvt.ownerLoss * resFactor;
    const landLossNonRes = lvt.nonResLoss + rentalLossShare * (resFactor - 1);
    const lvtBackfill = p.lvtLocalBackfillOn ? lvt.backfill * (lvt.ownerLoss + lvt.nonResLoss > 0 ? (landLossOwner + landLossNonRes) / (lvt.ownerLoss + lvt.nonResLoss) : 1) : 0;
    const lvtBackfillOwner = p.lvtLocalBackfillOn ? lvt.backfillOwner * resFactor : 0;
    // Land-tax credit for local building tax moved onto land, an outlay like the backfill, split by
    // the sector whose building tax falls (land-credit.js).
    const bCredit = buildingCreditGdpAt(p, yr);
    const lvtBuildingCredit = bCredit.total * nominalGdp;
    const lvtCreditOwner = bCredit.owner * nominalGdp, lvtCreditRental = bCredit.rental * nominalGdp, lvtCreditBusiness = bCredit.business * nominalGdp;
    // Homeowner credit (ruled card 1, 2026-12-09; macro/homeowner-credit.js), macro core only: owners
    // at enactment hold a balance equal to their Year-1 land loss net of the existing credit's gain,
    // up to $50K, that pays 60% of each year's land tax; 65+ sellers who do not buy again are paid
    // the rest in cash on the same schedule. Both reduce owner-occupied land-tax receipts.
    const creditOn = !!M && p.homeownerCreditOn !== false && p.lvtRate > 0;
    if (creditOn && hCredit == null) { hCredit = creditInit(p, landLossOwner / popScale, gdpPcIdx * priceLevel); hCredit.keepHistory = !M.shock; }
    const hc = creditOn ? creditYear(hCredit, yr, lvtOwnerOcc / popScale) : null;
    const creditOnBills = hc ? hc.onBills : 0, creditCash = hc ? hc.cash : 0;
    // Credit balance applied to underwater owners' mortgage principal at enactment: a Year-1 outlay.
    const creditPrincipal = hc ? hc.principal : 0;
    // Underwater relief beyond the credit balance (homeownerUnderwaterRelief): a Year-1 outlay.
    const creditRelief = hc ? hc.relief : 0;
    // Relief sale cover and sale clearing (household-report options): expected outlays by year from the
    // household layer, as shares of nominal GDP: the design's own (params.saleOutlaySeries) or the default
    // design's (src/lib/macro/sale-outlays.json, scripts/measures/sale-outlays.mjs); saleOutlaysOf above.
    const saleSeries = (arr) => hc && arr && yr < arr.length ? arr[yr] * nominalGdp : 0;
    const SO = saleOutlaysOf(p);
    const creditSaleCover = p.homeownerReliefSaleCover ? saleSeries(SO.cover) : 0;
    const creditSaleClearing = p.homeownerCreditSaleClearing ? saleSeries(SO.clearing) : 0;
    // Deferral by owners 65+: the deferred tax becomes a lien at last year's Treasury rate; a share of
    // the liens is collected each year as owners die or sell without replacing the home. Only the
    // bill left after the homeowner credit can be deferred.
    const lvtDeferrable = lvtOwnerOcc - creditOnBills;
    const lvtDeferred65 = p.lvtDeferralOn ? lvtDeferrable * OWNER65_LAND_SHARE * DEFERRAL_TAKEUP : 0;
    // The homeowner credit's principal paydown leaves this share of the under-water gap (homeowner-credit.js).
    const uwLeft = hCredit && creditOn ? hCredit.underwaterLeft : 1;
    const lvtDeferredUw = p.lvtUnderwaterReliefOn ? lvtDeferrable * underwaterDeferShareAt(p.lvtRate, yr) * uwLeft : 0;
    const lvtDeferred = lvtDeferred65 + lvtDeferredUw;
    const lvtUnderwaterCover = p.lvtUnderwaterReliefOn ? underwaterCoverPerLandAt(p.lvtRate, yr) * lvt.ownerP0 * resFactor * uwLeft : 0;
    const lienGrown = lienStock * (1 + prevEffRate);
    const lvtLienCollected = lienGrown * LIEN_EXIT_RATE;
    lienStock = lienGrown - lvtLienCollected + lvtDeferred;
    const lvtCash = lvtRev - lvtDeferred + lvtLienCollected - creditOnBills - creditCash;
    // NHC ownership-track land payments: 75% of the LVT the parcel would owe. They are NHC revenue,
    // outside the federal budget; NHC land is assumed to come from land outside the LVT base.
    const resLvtPerUnit = (lvtOwnerOcc + rentalShare * resFactor * elLvt) / housing.stock;
    const nhcLandPayments = housing.nhcStock * p.nhcOwnershipShare * resLvtPerUnit * p.nhcLandPerUnitRatio * p.nhcLandPaymentShare;
    const carbonRev = carbonRevenueAtRate(p.carbonRate) * priceLevel
      * carbonDecayFactor(yr) * Math.max(0, 1 - cycGap);
    // The pollution fee is reported with the smaller rent taxes; its real base shrinks as plants abate.
    const pollutionFeeRev = p.pollutionFeeOn ? pollutionFeeReal(yr) * priceLevel * Math.max(0, 1 - cycGap) : 0;
    const stableTaxRev = nominalGdp * (p.stableTaxFrac ?? 0) + pollutionFeeRev;
    const incomeTaxSplit = incomeTaxSplitForFiscal({
      nominalGdp, brackets: p.incomeTaxBrackets ?? undefined,
      lowRate: p.incomeTaxLow, highRate: p.incomeTaxHigh, threshold: p.incomeTaxThreshold,
      riseEnd: p.incomeTaxRiseEnd, riseShape: p.incomeTaxRiseShape, floorRate: p.incomeTaxFloorRate,
      exemptSingle: p.incomeTaxExemptSingle, exemptJoint: p.incomeTaxExemptJoint, etiTop: p.incomeTaxEtiTop,
      ssUncapOn: p.ssUncapOn, ssCapitalOn: p.ssCapitalIncomeOn, ssCapitalExempt: p.ssCapitalExempt,
      medicareFolded: p.medicareFolded && p.healthSupplementOn,
      ssEmployeeDeduct: !!p.ssEmployeeDeductOn, ssEmployeeRelief: p.ssEmployeeRelief, ssBenefitTaxShare: p.ssEmployeeDeductOn ? ssBenefitPhase(yr) : 0,
      healthRate: p.healthSupplementOn ? p.healthContributionRate : 0, healthExempt: p.healthExemptFpl > 0 ? b => healthExemptFor(p, b.hhSz) : p.healthContribExempt,
      gainsBaselineCL: topFixes, cgShares: cgSharesFor(p),
      // Macro core: the VAT enters the top earners' net-of-tax rate (Diamond and Saez 2011; fix 2026-12-10).
      etiVat: M ? p.vatRate : 0,
      // Macro core: brackets from IRS SOI TY2023 on the FY2025 base (income-tax.js CORE_BRACKETS; fix 2026-12-10).
      bracketBase: M ? p.incomeBracketBase : undefined,
    });
    // Postponed income (3.9): part of the top earners' income drop is held in companies or unsold
    // shares and taxed at sale, on large loans or at death under carryover basis (Canonical 4.1-4.4).
    // (a) With the interest charge, the tax owed on the balance grows by the tax on the year's growth
    // and by interest at last year's Treasury rate; the realized share pays its share of it.
    const deferredRate = accordTopGainsRate(p);
    const deferredInflow = p.deferredIncomeShare * incomeTaxSplit.lostIncome;
    const realizedAtOnce = p.interestChargeOn ? p.interestChargePostponedShrink * deferredInflow : 0;
    const chargeRate = p.interestChargeOn ? (p.interestChargeRate ?? prevEffRate) : 0;
    deferredTaxOwed = deferredTaxOwed * (1 + chargeRate) + deferredRate * deferredBalance * p.deferredReturn;
    deferredBalance *= 1 + p.deferredReturn;
    const deferredRealized = deferredBalance * p.deferredRealizeRate;
    const deferredTaxDue = p.interestChargeOn ? deferredTaxOwed * p.deferredRealizeRate : deferredRealized * deferredRate;
    deferredTaxOwed -= deferredTaxOwed * p.deferredRealizeRate;
    deferredBalance += deferredInflow - realizedAtOnce - deferredRealized;
    deferredTaxOwed += deferredRate * (deferredInflow - realizedAtOnce);
    const deferredIncomeTax = (deferredTaxDue + realizedAtOnce * deferredRate) * el('capGains');
    const interestChargeRev = p.interestChargeOn ? (deferredTaxDue - deferredRealized * deferredRate) * el('capGains') : 0;
    // Social Security contribution above the cap (the former "payroll fix"), computed bottom-up. The
    // part levied on gains takes the gains cycle factor.
    const payrollFix = incomeTaxSplit.ss * el('incomeTax') + incomeTaxSplit.ssCapGains * (el('capGains') - el('incomeTax'));
    const incomeTax = incomeTaxSplit.ordinary * el('incomeTax');
    const capGainsTax = incomeTaxSplit.capGains * el('capGains');
    const payrollTax = nominalGdp * (0.054 - (p.medicareFolded && p.healthSupplementOn ? HI_PAYROLL_GDP : 0)) * el('payroll');
    const otherTax = nominalGdp * (0.010 - (p.inheritanceTaxOn ? ESTATE_GIFT_TAX_GDP : 0));
    const realizationGdpYr = p.realizationOn ? realizationGdp(p) * deathInterestFactor(p, yr, chargeRate) : 0;
    const inheritanceRev = p.inheritanceTaxOn ? nominalGdp * inheritanceGdpShare
      * (topFixes ? inheritanceNetOfRealization(realizationGdpYr) : 1) * el('capGains') : 0;
    const ret = retirementYear(p, yr, retState, nomGrowth);
    const retirementRev = nominalGdp * (ret.employerSS + ret.contribTax + ret.earningsTax - ret.lostWithdrawalTax + ret.slgSS) * el('incomeTax');
    const realizationRev = nominalGdp * realizationGdpYr;
    // Provisions (b)-(e), top-end.js; zero unless switched on.
    const borrowingTaxRev = borrowingTaxYear(p, yr, nominalGdp, nomGrowth) * el('capGains');
    const exitTaxRev = exitTaxYear(p, nominalGdp) * el('capGains');
    const trustRealizationRev = trustRealizationYear(p, nominalGdp) * el('capGains');
    const likeKindRev = likeKindYear(p, nominalGdp) * el('capGains');
    const topProvisionsRev = borrowingTaxRev + exitTaxRev + trustRealizationRev + likeKindRev;
    const publicOptionRev = p.healthSupplementOn ? 0 : nominalGdp * p.publicOptionRevenue * ramp(yr, 2, 6);
    // Healthcare Supplement. Converted wages and the state clawback are sized on the no-Accord
    // economy, so they sit outside the immigrant revenue adjustment below.
    const hlth = p.healthSupplementOn
      ? healthFiscalYear({ yr, p, trendNomGdp: trendNomGdpBase,
        immigrantsUnder65: arrivals.reduce((t, a, k) => t + a * IMMIGRANT_HEALTH_WEIGHT[Math.min(100, yr - (k + 1))], 0) }) : null;
    // Health spending on the rigid path; converted wages, the employer transition and the state
    // payment (revenue) stay on the trend above.
    const hlthSpend = hlth && M?.shock ? healthFiscalYear({ yr, p, trendNomGdp: rigidNomGdp, shockMult: hsE ? hsMult[yr] : 1, capSuspended: hsE ? hsSuspended : null,
      immigrantsUnder65: arrivals.reduce((t, a, k) => t + a * IMMIGRANT_HEALTH_WEIGHT[Math.min(100, yr - (k + 1))], 0) }) : hlth;
    const healthContribution = hlth ? incomeTaxSplit.health * el('payroll') : 0;
    const convWages = hlth ? hlth.convertedWages : 0;
    const healthWageRev = hlth ? convWages * ((convertedRates.incomeTax + convertedRates.ssAboveCap) * el('incomeTax')
      + ((p.medicareFolded ? SS_RATE : FICA_RATE) * convertedRates.belowCapShare + p.healthContributionRate) * el('payroll')) : 0;
    const healthClawback = hlth ? hlth.clawback : 0;
    const healthEmployerTransition = hlth ? hlth.employerTransition : 0;
    const grossRev = vatGross + fatRev + lvtCash + carbonRev + stableTaxRev + payrollFix + capGainsTax
      + incomeTax + payrollTax + otherTax + publicOptionRev + realizationRev + healthContribution + deferredIncomeTax + inheritanceRev + retirementRev
      + topProvisionsRev;
    // Output added by immigrants is taxed at a lower average rate (CBO 2024).
    const immGdpShare = 1 - 1 / immLevel;
    const totalRev = grossRev * (1 - (1 - IMMIGRANT_REVENUE_FACTOR) * immGdpShare)
      + healthWageRev + healthClawback + healthEmployerTransition;

    // ── Spending ──
    const cbo = cboFiscalShares(yr);
    const baselineShare = cbo.noninterest - (p.keepReplacedPrograms ? 0 : dissolvedProgramsFrac(yr) * (1 - programsKeptShare(p, yr))) + p.spendingAdjustment - p.patentBuyoutNet
      - (p.healthSupplementOn ? 0 : p.rateSettingSavings * ramp(yr, 2, 6) + p.drugSavings * Math.min(1, yr / 5));
    // Accord-created GDP raises baseline spending at the elasticity, except GDP from added residents,
    // whose costs are counted per person below. Macro core: by the horizon response to each year's
    // change in the level (spendingResponse; 'flat' keeps the elasticity).
    const spendLevel = p.spendingElasticityAllGdp ? accordLevel : growthLevel;
    if (M) accordSpendDev[yr] = spendLevel - 1;
    const spendMult = M && spendingResponseMode(p) === 'horizon' ? 1 + spendingResponse(accordSpendDev, yr, spendingCurve(p))
      : 1 + p.spendingElasticity * (spendLevel - 1);
    const baseSpend = baselineShare * rigidNomGdp * spendMult;
    // Medicare's part of the baseline (CBO net outlays), reported with the Health Fund as one health
    // budget line; the dollars stay in baseSpend, so nothing is counted twice.
    const medicareBaseline = medicareGdp(2025 + yr) * rigidNomGdp * spendMult;
    let healthEligible = 0, medicareWeighted = 0;
    arrivals.forEach((a, k) => {
      const years = yr - (k + 1);
      if (years >= IMMIGRANT_HEALTH_BAR_YEARS && !p.healthSupplementOn) healthEligible += a;
      medicareWeighted += a * Math.min(1, years / SS_IMMIGRANT_COST_LAG);
    });
    const costScale = priceLevel * gdpPcIdx;
    const immigrantServiceSpend = p.immigrantCostsOn ? costScale * (
      IMMIGRANT_COSTS.health * healthEligible + IMMIGRANT_COSTS.medicare * medicareWeighted
      + (IMMIGRANT_COSTS.education + IMMIGRANT_COSTS.infrastructure + IMMIGRANT_COSTS.otherDomestic) * immigrants * 1e6) : 0;
    const immigrantCapitalSpend = p.immigrantCostsOn ? INFRA_CAPITAL_PER_RESIDENT * Math.max(0, admitted) * costScale : 0;
    // Social Security for added residents (decided 2026-11-29): baseline spending covers only the
    // native population, so their benefits are an outlay of their own. Each cohort's cost rises to the
    // average resident's over SS_IMMIGRANT_COST_LAG years since arrival; the trust fund uses the same weight.
    const ssImmigrantShare = immigrants > 0 ? (immLevelRaw - 1) * medicareWeighted / (immigrants * 1e6) : 0;
    // Macro core with the horizon response: Social Security's cost follows Accord-created and shocked
    // GDP by the Social Security component of the spending response (benefits follow the wage index
    // at entry, inputs.js SPENDING_GDP_RESPONSE_SS), as the Social Security part of rigid spending
    // does; 'level' (p.macroSsCostResponse) keeps the earlier one-for-one scaling.
    const ssHorizon = M && spendingResponseMode(p) === 'horizon' && (p.macroSsCostResponse ?? 'horizon') === 'horizon';
    const ssScale = !ssHorizon ? rigidPotential * priceLevel * growthLevel
      : (M.shock ? M.shock.central.trend[yr] * (1 + spendingResponse(M.shock.spendDev.A, yr, SPENDING_GDP_RESPONSE_SS)) * (1 - scarLevel) : potentialBase)
        * priceLevel * (1 + spendingResponse(accordSpendDev, yr, SPENDING_GDP_RESPONSE_SS));
    const ssImmigrantSpend = interp(SS_COST_RATE, 2025 + yr) * TAXABLE_PAYROLL_GDP * ssScale * ssImmigrantShare;
    const rampShare = p.prebateIndexHigh == null ? 0
      : Math.min(1, Math.max(0, (p.prebateIndexRampFrom - prevDebtGdp) / (p.prebateIndexRampFrom - p.prebateIndexFloor)));
    const prebateIndexNow = (p.prebateIndex ?? 0) + ((p.prebateIndexHigh ?? 0) - (p.prebateIndex ?? 0)) * rampShare;
    prebateRealMult *= Math.pow(gdpPcIdx / prevPcIdx, prebateIndexNow);
    prevPcIdx = gdpPcIdx;
    const prebateSpend = p.prebatePerCapita * prebateRealMult * pop * priceLevel;
    const childcareSpend = 100e9 * popScale * priceLevel;
    const familyLeaveSpend = 50e9 * popScale * priceLevel;
    const ceocSpend = p.ceocOn ? CEOC_DEPOSIT * CEOC_FTE * popScale * priceLevel : 0;
    const zoningSpend = housing.zoningGrantUnits * p.zoningGrantPerUnit * priceLevel;
    const carbonDividendSpend = carbonRev * CARBON_DIVIDEND_SHARE;
    // The carbon price and pollution fee raise the cost of federal purchases (decided 2026-11-29,
    // red-team FINDINGS 1.11): the 18% of the fees households do not bear is spread over final demand
    // outside PCE at one intensity, and federal purchases that carry carbon ($931B in 2025, 3.02% of
    // GDP: consumption less compensation and depreciation, plus gross investment; BEA via FRED) take
    // 1.7% of the fees. The equal-intensity assumption is unsourced; the economy-wide average gives 3.0%.
    const federalCarbonSpend = FEDERAL_CARBON_SHARE * (carbonRev + pollutionFeeRev);
    const healthcareAMCF = cashT * HEALTHCARE_RESERVE_SHARE; // spent on new health commitments
    const totalSpend = baseSpend + prebateSpend + childcareSpend + familyLeaveSpend + carbonDividendSpend + ceocSpend + zoningSpend
      + immigrantServiceSpend + immigrantCapitalSpend + ssImmigrantSpend + federalCarbonSpend + (hlthSpend ? hlthSpend.netOutlays : 0) + (hsE ? (hsMult[yr] - 1) * medicareBaseline : 0) + lvtBackfill + lvtBuildingCredit + lvtUnderwaterCover + creditPrincipal + creditRelief + creditSaleCover + creditSaleClearing
      - (hlth && p.healthReserveToFund ? healthcareAMCF : 0);

    // ── Interest ──
    const debtToGdp = debt / nominalGdp;
    prevDebtGdp = debtToGdp;
    const creditTarget = (p.assetRateCreditBp / 10000) * 100 * (tClaim / nominalGdp);
    creditBp += (creditTarget - creditBp) / ASSET_CREDIT_PHASE_YEARS;
    // Macro core: the world real rate plus the debt effect (no asset credit).
    const macroRate = M ? rateYear(M, 'A', yr) : null;
    // Macro core: the rate on the stock of debt (the market rate with the debt feedback rolled over).
    const effectiveRate = M ? macroRate.debtNominal : Math.min(MAX_INTEREST_RATE, Math.max(0.005,
      p.baseInterestRate + p.interestReflexivity * (debtToGdp - p.reflexivityThreshold) / 100 - creditBp));
    const interest = debt * effectiveRate;
    prevEffRate = effectiveRate;
    const totalOutlays = totalSpend + interest;
    // The fiscal-goal test and the brake measure interest against all revenue, the dedicated health
    // contribution included, since the Health Fund's spending is in outlays (decided 2026-10-30).
    const intToRev = totalRev > 0 ? (interest / totalRev) * 100 : 0;
    const solventBrakeActive = intToRev > BRAKE_THRESHOLD_PCT;
    brakeLastYear = solventBrakeActive;

    // Treasury-tranche cash (90%) and unit-sale proceeds retire debt while the brake is on;
    // afterwards they go to the general budget, spent unless banked.
    const treasuryFlow = cashT * (1 - HEALTHCARE_RESERVE_SHARE) + unitSaleProceeds;
    const saleToDebt = p.saleProceedsToDebt ? unitSaleProceeds : 0;
    const debtReductionAMCF = solventBrakeActive ? treasuryFlow : saleToDebt;
    const discretionaryAMCF = solventBrakeActive ? 0 : treasuryFlow - saleToDebt;
    // Net Treasury purchases of units (cap overflow, term repurchases) are a cost even when spent.
    // Discretionary Treasury cash sent to the Health Fund pays its costs; the rest is spent unless banked.
    const healthDiscretionary = hlth ? Math.max(0, discretionaryAMCF) * p.healthDiscretionaryShare : 0;
    let deficit = totalOutlays - totalRev - healthDiscretionary
      - (p.bankPostBrake ? discretionaryAMCF - healthDiscretionary : Math.min(0, discretionaryAMCF));
    const debtStart = debt;
    debt = debt + deficit - debtReductionAMCF;
    // Debt floor (decided 2026-10-25): once debt held by the public reaches the floor, surpluses that
    // would push it lower are spent, with the use left to Congress. Kept as unallocated spending.
    let floorSpend = 0;
    if (p.debtFloorOn && debt < p.prebateIndexFloor * nominalGdp) {
      floorSpend = p.prebateIndexFloor * nominalGdp - debt;
      deficit += floorSpend; debt += floorSpend;
    }
    // OASDI trust funds: scheduled benefits stay in spending (CBO convention); the balance
    // shows whether they are payable under law. The contribution above the cap is credited
    // to the funds by statute. With the backstop on, general revenue tops the funds up to 100%
    // of the year's cost whenever they fall below it. The transfer is intragovernmental, so it
    // leaves the unified deficit unchanged.
    const fy = 2025 + yr;
    // Benefits follow wages, so the Accord's productivity effects raise cost along with payroll.
    // Extra immigrants pay in now and claim later: each cohort's cost phases in over 45 years.
    const ssCostGdp = ssScale * (1 + ssImmigrantShare);
    // Converted wages are covered earnings: they pay in now and raise benefits as cohorts retire
    // (benefits rise 0.7 for 1 with covered earnings under the progressive formula; assumption).
    const convPayrollShare = convWages * convertedRates.belowCapShare / (TAXABLE_PAYROLL_GDP * trendNomGdpBase);
    const ssCost = interp(SS_COST_RATE, fy) * TAXABLE_PAYROLL_GDP * ssCostGdp
      * (1 + 0.7 * (convPayrollShare + (p.retirementReformOn ? EMPLOYER_CREDITED_PAYROLL_SHARE : 0)
        + (p.slgCoverageOn ? NONCOVERED_SLG_PAYROLL_GDP * trendNomGdpBase / (TAXABLE_PAYROLL_GDP * trendNomGdpBase) * slgCoveredShare(yr) : 0)) * Math.min(1, yr / SS_IMMIGRANT_COST_LAG));
    if (ssTrustFund == null) ssTrustFund = SS_START_RATIO * ssCost;
    const ssIncome = interp(SS_INCOME_RATE, fy) * TAXABLE_PAYROLL_GDP * nominalGdp + payrollFix
      + SS_RATE * convWages * convertedRates.belowCapShare + nominalGdp * (ret.employerSS + ret.slgSS);
    ssTrustFund = ssTrustFund * (1 + effectiveRate) + ssIncome - ssCost;
    if (ssDepletionYear == null && ssTrustFund < 0) ssDepletionYear = yr;
    const ssGeneralTransfer = p.ssBackstopOn ? Math.max(0, ssCost - ssTrustFund) : 0;
    if (ssBackstopStartYear == null && ssGeneralTransfer > 0) ssBackstopStartYear = yr;
    ssTrustFund += ssGeneralTransfer;
    const netSovPos = debt - tClaim;

    // ── Current-law path (GDP computed above, before the VAT) ──
    const clRevDamping = CL_REV_MIX.reduce((a, m) => a + m.share * Math.max(0, 1 - (m.elasticity - 1) * clCycGap), 0);
    // Health cost shock (draws): current law's employer premiums rise with the shock and crowd out taxable wages one for one.
    const clPremiumLoss = hsE ? (hsMult[yr] - 1) * HEALTH_GDP_2024.esiEmployer * clHealthIndex(yr) * rigidShockedTrend(M, yr, clTrend, 'C') * clPriceLevel * clPremiumRate : 0;
    const clRev = clNomGdp * cbo.revenue * clRevDamping - clPremiumLoss;
    const clDtG = clDebt / clNomGdp;
    const macroClRate = M ? rateYear(M, 'C', yr) : null;
    const clRate = M ? macroClRate.debtNominal : Math.min(MAX_INTEREST_RATE, Math.max(0.005,
      p.baseInterestRate + p.interestReflexivity * (clDtG - p.reflexivityThreshold) / 100));
    const clInterest = clDebt * clRate;
    // Macro core: national income for both paths, and this year's ownership share for next year's
    // investment decision.
    let macroNi = null, macroNiCl = null, macroRow = {};
    if (M) {
      const sNow = amcfOwnershipPct + workerOwnership;
      macroNi = nationalIncomeYear(M, 'A', yr, { nominalGdp, interest, rate: effectiveRate, profits: macroCorp.profits, tauFed: 0, s: sNow });
      macroNiCl = nationalIncomeYear(M, 'C', yr, { nominalGdp: clNomGdp, interest: clInterest, rate: clRate, profits: macroCl.profits, tauFed: FEDERAL_CORP_TAX_RATE, s: 0 });
      recordShare(M, yr, sNow);
      const r4 = v => +v.toFixed(4), pct = v => +(v * 100).toFixed(3);
      const terms = r => Object.fromEntries(Object.entries(r.terms).map(([k, v]) => [k, pct(v)]));
      macroRow = {
        macro: {
          capital: +(macroCorp.K * priceLevel / 1e12).toFixed(3), clCapital: +(macroCl.K * clPriceLevel / 1e12).toFixed(3),
          capitalOutput: r4(macroCorp.K / realGdp), clCapitalOutput: r4(macroCl.K / clRealGdp),
          tfpIdx: r4(M.tfp[yr] / M.A0), userCost: r4(macroCorp.uc), clUserCost: r4(macroCl.uc), dilutionWedge: r4(macroCorp.omega),
          capitalGapPct: pct(macroCorp.gap), clCapitalGapPct: pct(macroCl.gap),
          netInvestmentPctGdp: pct(macroCorp.netInv / nominalGdp), clNetInvestmentPctGdp: pct(macroCl.netInv / clNomGdp),
          payoutsPctGdp: pct(macroCorp.payouts / nominalGdp), clPayoutsPctGdp: pct(macroCl.payouts / clNomGdp),
          equityValue: +(macroVal.equity / 1e12).toFixed(3), clEquityValue: +(macroValCl.equity / 1e12).toFixed(3), equityValuePctGdp: pct(macroVal.equity / nominalGdp), clEquityValuePctGdp: pct(macroValCl.equity / clNomGdp),
          payoutYieldPct: pct(macroVal.yield), clPayoutYieldPct: pct(macroValCl.yield), equityShareOfEv: r4(macroVal.lam), equityPremiumPct: pct(M.erp),
          tobinQ: r4(macroVal.q), clTobinQ: r4(macroValCl.q), replacementCostPctGdp: pct(macroVal.replacementCost / nominalGdp), clReplacementCostPctGdp: pct(macroValCl.replacementCost / clNomGdp),
          crowdedCapitalPctK: pct(macroCorp.crowdingK / macroCorp.K), clCrowdedCapitalPctK: pct(macroCl.crowdingK / macroCl.K),
          rate: { nominal: pct(macroRate.nominal), real: pct(macroRate.real), ...terms(macroRate) },
          clRate: { nominal: pct(macroClRate.nominal), real: pct(macroClRate.real), ...terms(macroClRate) },
          netForeignLiabilitiesPctGdpStart: pct(macroCorp.nfl / prevNomGdp), clNetForeignLiabilitiesPctGdpStart: pct(macroCl.nfl / M.C.yPrevNom),
          nationalIncome: +(macroNi.nationalIncome / 1e12).toFixed(3), clNationalIncome: +(macroNiCl.nationalIncome / 1e12).toFixed(3),
          realNationalIncomePerCap: Math.round(macroNi.nationalIncome / priceLevel / pop), clRealNationalIncomePerCap: Math.round(macroNiCl.nationalIncome / clPriceLevel / nativePop),
          realGdpPerCap: Math.round(realGdp / pop), clRealGdpPerCap: Math.round(clRealGdp / nativePop),
          netIncomeAbroadPctGdp: Object.fromEntries(Object.entries(macroNi.parts).map(([k, v]) => [k, pct(v / nominalGdp)])),
          clNetIncomeAbroadPctGdp: Object.fromEntries(Object.entries(macroNiCl.parts).map(([k, v]) => [k, pct(v / clNomGdp)])),
          clRealGdpGrowthPct: pct(trendGrowth),
          // Unrounded levels for the per-person and gap diagnostics (real, Year-0 dollars; persons).
          levels: { yPot: macroYa, clYPot: macroYcl, realGdp, clRealGdp, capital: macroCorp.K, clCapital: macroCl.K,
            netInv: macroCorp.netInv, clNetInv: macroCl.netInv, nominalGdp, clNomGdp,
            laborPeople: macroLaborPeople, hours: macroHours, channels: macroChannels, pop, nativePop,
            realNationalIncome: macroNi.nationalIncome / priceLevel, clRealNationalIncome: macroNiCl.nationalIncome / clPriceLevel,
            // Household layer (macro/household-core.js): payouts and equity values, nominal; the
            // Accord's equity before the corporate land-value loss (the household layer charges it).
            payouts: macroCorp.payouts, clPayouts: macroCl.payouts, equity: macroVal.equity, clEquity: macroValCl.equity,
            equityExLand: (macroVal.nfc + macroVal.fin) / (lvtFactor || 1) + macroVal.pass, passEquity: macroVal.pass, clPassEquity: macroValCl.pass },
        },
      };
    }
    const clTrendNom = clTrend * clPriceLevel;
    const clStabilizer = clTrendNom * CL_STABILIZER_ELASTICITY * clCycGap;
    // macroClDeficitShockGdp: added current-law noninterest spending, share of trend GDP, for the
    // deficit-offset calibration (scripts/measures/calibrate-crowding.mjs); macro core only.
    const clRigidNom = M?.shock ? rigidShockedTrend(M, yr, clTrend, 'C') * clPriceLevel : clTrendNom;
    const clDeficit = clRigidNom * (cbo.noninterest + (hsE ? (hsMult[yr] - 1) * clFederalHealthGdp(yr) : 0)) + clStabilizer + clInterest - clRev + (M && p.macroClDeficitShockGdp ? clTrendNom * p.macroClDeficitShockGdp : 0);
    clDebt += clDeficit;
    if (M?.shock && M.shock.clCrossedYear == null && !(clDebt / clNomGdp <= MARKET_ACCESS_DEBT_GDP)) M.shock.clCrossedYear = yr;
    // Macro core: this year's domestic saving finances next year's investment. Federal saving is
    // minus the change in debt; net unit-sale proceeds are an asset sale, not saving.
    if (M) {
      const clNomGdpPrev = M.C.yPrevNom;
      const sv = savingYear(M, 'C', yr, { nominalGdp: clNomGdp, nationalIncome: macroNiCl.nationalIncome, publicSaving: -clDeficit, priceLevel: clPriceLevel });
      const sa = savingYear(M, 'A', yr, { nominalGdp, nationalIncome: macroNi.nationalIncome, publicSaving: -(debt - debtStart) - unitSaleProceeds, priceLevel });
      const pct = v => +(v * 100).toFixed(3);
      const flows = (x, y) => ({ privateSavingPctGdp: pct(x.privateSaving / y), privateSavingOffsetPctGdp: pct(x.privateSavingOffset / y), addedBorrowingPctGdp: pct(x.addedBorrowing / y),
        federalSavingPctGdp: pct(x.publicSaving / y), businessNetInvestmentPctGdp: pct(x.businessInvestment / y),
        domesticInvestmentPctGdp: pct(x.investment / y), borrowingFromAbroadPctGdp: pct(x.borrowing / y), netForeignLiabilitiesPctGdpEnd: pct(x.nflEnd / y) });
      macroRow.macro.saving = { accord: flows(sa, nominalGdp), currentLaw: flows(sv, clNomGdp) };
      Object.assign(macroRow.macro.levels, { savingFlows: sa, clSavingFlows: sv, debtGdpEnd: debt / nominalGdp, clDebtGdpEnd: clDebt / clNomGdp,
        rate: effectiveRate, clRate, rateMarket: macroRate.nominal, clRateMarket: macroClRate.nominal, rateTerms: macroRate.terms, clRateTerms: macroClRate.terms,
        clRevGdp: clRev / clNomGdp, clNoninterestGdp: (clDeficit - clInterest + clRev) / clNomGdp, clRealGrowth: clNomGdp / clNomGdpPrev / (1 + inflNow) - 1,
        debtGdpStart: macroRate.debtGdp, clDebtGdpStart: macroClRate.debtGdp });
      // Debt dynamics: primary balance = interest less the change in debt (Treasury-tranche cash and
      // unit sales that retire debt included); nominal GDP growth.
      macroRow.macro.debtDynamics = {
        accord: { primaryBalancePctGdp: pct((interest - (debt - debtStart)) / nominalGdp), ratePct: pct(effectiveRate), nominalGrowthPct: pct(nomGrowth) },
        currentLaw: { primaryBalancePctGdp: pct((clInterest - clDeficit) / clNomGdp), ratePct: pct(clRate), nominalGrowthPct: pct(clNomGdp / clNomGdpPrev - 1) } };
    }

    // Public-sector perimeter hook (src/lib/macro/public-sector.js, BUILD-BRIEF piece 5), macro core
    // only: the unrounded flows the perimeter books. Read-only; nothing in the engine uses it.
    if (M) (M.perimeter ??= [])[yr] = {
      nominalGdp, clNomGdp, priceLevel, clPriceLevel, inflation: inflNow, trendNomGdpBase,
      rate: effectiveRate, rateMarket: macroRate.nominal, clRate, debtStart, debtEnd: debt, interest, clDebtStart: clDebt - clDeficit, clDebtEnd: clDebt, clInterest,
      treasuryTranche: tClaim, citizenReserve: scripReserve, lvtLienGrown: lienGrown, lvtLienEnd: lienStock,
      lvtBackfill, lvtBuildingCredit, lvtUnderwaterCover, zoningSpend, nhcLandPayments,
      healthOn: !!hlth, healthClawback,
      slgSocialSecurity: nominalGdp * ret.slgSS * el('incomeTax') * (1 - (1 - IMMIGRANT_REVENUE_FACTOR) * immGdpShare),
      housing: { nhc: housing.nhc, nhcStock: housing.nhcStock, rentGap: housing.rentGap, costGap: housing.costGap ?? 0,
        stock: housing.stock, clStock: housing.clStock, resFactor },
    };
    prevCycGap = cycGap;
    prevNomGdp = nominalGdp;
    prevImmigrants = immigrants; prevPop = pop;
    prevEvTotal = totalEV; prevLam = lam;

    const T = v => +(v / 1e12).toFixed(3);
    const T5 = v => +(v / 1e12).toFixed(5);
    rows.push({
      year: yr,
      nominalGdp: T(nominalGdp), priceLevel: +priceLevel.toFixed(4), population: Math.round(pop),
      extraImmigrantsM: +immigrants.toFixed(2), admitRatePct: +(admitted / admitBase * 100).toFixed(2),
      housingShortageM: +(housing.shortage / 1e6).toFixed(2), housingSurplusPctStock: +(-housing.shortage / housing.stock * 100).toFixed(2), buildingCostGapPct: +((housing.costGap ?? 0) * 100).toFixed(1), rentVsCurrentLawPct: +(housing.rentGap * 100).toFixed(1),
      nhcUnitsK: Math.round(housing.nhc / 1e3), nhcStockM: +(housing.nhcStock / 1e6).toFixed(1), nhcLandPayments: T(nhcLandPayments), privateExtraUnitsK: Math.round((housing.lvtUnits + housing.responseUnits) / 1e3), growthLevel: +growthLevel.toFixed(4), accordLevel: +accordLevel.toFixed(4),
      totalEV: T(totalEV), evGrowth: T(evGrowth), growthTax: T(growthTax),
      equityExcise: T(equityExcise), creditGenerated: T(creditGenerated), creditUsed: T(creditUsed), creditBalance: T(creditBalance),
      amcfNetScrip: T(amcfNetScrip), citizenScrip: T(citizenScrip), citizenTopUp: T(topUp),
      amcfEquity: T(tClaim), treasuryEquity: T(tClaim), citizenEquity: T(cClaim), privateUnitEquity: T(pClaim),
      endowmentEquity: T(eClaim), advanceBalance: T(advanceBalance), deathReturns: T(deathReturns),
      scripReserve: T(scripReserve),
      fundNav: T(tClaim + cClaim + pClaim + eClaim + scripReserve), fundDomestic: T(fundDomestic), fundDiversified: T(diversified),
      amcfOwnershipPct: +(amcfOwnershipPct * 100).toFixed(1),
      workerEquity: T(workerEquity), workerDividends: T(workerDividends), workerProfitShare: T(workerProfitShare),
      workerUnitAccrual: T(workerUnitAccrual), wefUnits: T(wefUnits), wefPriceReal: +(wefPrice / priceLevel).toFixed(4), workerOwnershipPct: +(workerOwnership * 100).toFixed(1),
      combinedYield: +(combinedYield * 100).toFixed(2),
      amcfCashFlow: T(amcfCashFlow), amcfDividends: T(amcfCashFlow), treasuryCash: T(cashT),
      healthcareAMCF: T(healthcareAMCF), ssGeneralTransfer: T(ssGeneralTransfer), ssTrustFund: T(ssTrustFund), ssIncome: T(ssIncome), ssCost: T(ssCost), ssTrustFundRatio: +(ssTrustFund / ssCost * 100).toFixed(0), debtReductionAMCF: T(debtReductionAMCF), discretionaryAMCF: T(discretionaryAMCF),
      unitSaleProceeds: T(unitSaleProceeds), citizenWithdrawals: T(withdrawals),
      ...(p.amcfAgeDrawdownOn ? { amcfDrawByAge: ageDraw.map(d => d / priceLevel), amcfBalByAge: ageBal.map(b => b / priceLevel) } : {}),
      citizenUnitPurchases: T(citizenBuysW + citizenBuysT), citizenWithdrawalBuys: T(citizenBuysW), privateWithdrawalBuys: T(privateBuysW), treasuryRetireeBuys: T(treasuryFirst), treasuryUnitPurchases: T(treasuryBuysW), expiryBuyback: T(expiryBuyback),
      // citizenElectedCashYield: the cash paid over citizens' units before this year's flows, unrounded
      // (the household layer's citizen-unit return is net of it; macro/household-core.js).
      ...(M ? { citizenSpareCash: T(spareCash), citizenSpareCashPaid: T(spareCashPaid), citizenElectedCashYield: cClaimAtCash > 0 ? spareCashPaid / cClaimAtCash : 0 } : {}),
      privateUnitPct: +((tClaim + cClaim + pClaim + eClaim) > 0 ? pClaim / (tClaim + cClaim + pClaim + eClaim) * 100 : 0).toFixed(1),
      solventBrakeActive,
      grantsTotal: T(citizenDeposit), grantsPerCapita: +grantPerCap.toFixed(0), budgetGrantCost: 0,
      floorSpend: T(floorSpend), prebateRealPerCapita: Math.round(p.prebatePerCapita * prebateRealMult), prebateIndexNow: +prebateIndexNow.toFixed(3),
      ceocSpend: T(ceocSpend), zoningSpend: T(zoningSpend), immigrantServiceSpend: T(immigrantServiceSpend), ssImmigrantSpend: T(ssImmigrantSpend), federalCarbonSpend: T(federalCarbonSpend), immigrantCapitalSpend: T(immigrantCapitalSpend), ceocUnits: T(ceocUnits), pseuUnits: T(pseuUnits),
      vatGross: T(vatGross), fatRev: T(fatRev), lvtRev: T(lvtRev), lvtOwnerOcc: T(lvtOwnerOcc), lvtNonRes: T(lvtNonRes), lvtBackfill: T(lvtBackfill), lvtBackfillOwner: T(lvtBackfillOwner), landLossOwner: T(landLossOwner), landLossNonRes: T(landLossNonRes), corpLandLoss0: T(corpLandLoss0), lvtBuildingCredit: T(lvtBuildingCredit), lvtCreditOwner: T(lvtCreditOwner), lvtCreditRental: T(lvtCreditRental), lvtCreditBusiness: T(lvtCreditBusiness), lvtDeferred: T(lvtDeferred), lvtDeferredUw: T(lvtDeferredUw), lvtUnderwaterCover: T(lvtUnderwaterCover), lvtLienCollected: T(lvtLienCollected), lvtLienStock: T(lienStock), lvtCash: T(lvtCash), carbonRev: T(carbonRev), stableTaxRev: T(stableTaxRev), pollutionFeeRev: T(pollutionFeeRev),
      payrollFix: T(payrollFix), realizationRev: T(realizationRev), deferredIncomeTax: T(deferredIncomeTax), deferredBalance: T(deferredBalance), gdpPerCapIdx: +gdpPcIdx.toFixed(4), laborLevel: +laborLevel.toFixed(4), capGainsTax: T(capGainsTax), incomeTax: T(incomeTax), payrollTax: T(payrollTax),
      otherTax: T(otherTax), inheritanceRev: T(inheritanceRev), retirementRev: T(retirementRev), retirementSS: T(nominalGdp * (ret.employerSS + ret.slgSS)), publicOptionRev: T(publicOptionRev), totalRev: T(totalRev),
      healthContribution: T(healthContribution), healthWageRev: T(healthWageRev), healthClawback: T(healthClawback),
      healthEmployerTransition: T(healthEmployerTransition), healthConvertedWages: T(convWages),
      healthFundSpend: T(hlthSpend?.fundSpend ?? 0), healthNetOutlays: T(hlthSpend?.netOutlays ?? 0), healthMaSavings: T(hlthSpend?.maSavings ?? 0), medicareBaseline: T(medicareBaseline), healthAllAges: T(medicareBaseline + (hlthSpend?.netOutlays ?? 0)), baseSpendExMedicare: T(baseSpend - medicareBaseline),
      healthMedicareSavings: T(hlthSpend?.medicareSavings ?? 0), healthPaymentSavings: T(hlthSpend?.paymentSavings ?? 0),
      healthAdminSavings: T(hlthSpend?.adminSavings ?? 0), healthDiscretionary: T(healthDiscretionary), healthImmigrantSpend: T(hlthSpend?.immigrantSpend ?? 0),
      healthCapFactor: +(hlthSpend?.capFactor ?? 1).toFixed(4),
      healthShock: hsE ? { e: hsE[yr - 1] ?? 0, mult: hsMult[yr], capSuspended: hsSuspended[yr] } : null,
      cycGap: +(cycGap * 100).toFixed(2), clCycGap: +(clCycGap * 100).toFixed(2),
      prebateSpend: T(prebateSpend), carbonDividendSpend: T(carbonDividendSpend), childcareSpend: T(childcareSpend),
      familyLeaveSpend: T(familyLeaveSpend), baseSpend: T(baseSpend), interest: T(interest), effectiveRate: +(effectiveRate * 100).toFixed(2),
      totalOutlays: T(totalOutlays), deficit: T(deficit),
      grossDebt: +(debt / 1e12).toFixed(2), debtToGdp: +(debt / nominalGdp * 100).toFixed(1),
      netSovPos: +(netSovPos / 1e12).toFixed(2), intToRev: +intToRev.toFixed(1),
      clDeficit: T(clDeficit), clNominalGdp: T(clNomGdp), clGrossDebt: +(clDebt / 1e12).toFixed(1), clDebtToGdp: +(clDebt / clNomGdp * 100).toFixed(1), // end-of-year, like debtToGdp
      clRev: T(clRev), clInterest: T(clInterest), clEffectiveRate: +(clRate * 100).toFixed(2),
      ...macroRow,
      // Top-end provisions (top-end.js), core on only so the core-off rows keep their fields.
      ...(M ? { topEnd: { interestCharge: T(interestChargeRev), borrowingTax: T(borrowingTaxRev), exitTax: T(exitTaxRev),
        trustRealization: T(trustRealizationRev), likeKind: T(likeKindRev), deferredTaxOwed: T(deferredTaxOwed) } } : {}),
      // Homeowner credit ($T nominal, 5 decimals), core on only.
      ...(hc ? { homeownerCredit: { onBills: T5(hc.onBills), cash: T5(hc.cash), principal: T5(hc.principal), relief: T5(hc.relief), saleCover: T5(creditSaleCover), saleClearing: T5(creditSaleClearing), lapsedSale: T5(hc.lapsedSale), lapsedDeath: T5(hc.lapsedDeath),
        balance: T5(hc.balance), granted: T5(hCredit.granted), holdersM: +(hc.holders / 1e6).toFixed(4),
        byPersona: Object.fromEntries(Object.entries(hc.byPersona).map(([k, v]) => [k, T5(v)])) } } : {}),
    });
  }

  // Fiscal goal (decided 2026-10-16): net interest under 10% of revenue and debt/GDP falling,
  // held in every later year of a 75-year window. "Falling" compares each year with five years
  // earlier so a recession's temporary rise does not reset the goal; debt at or below zero passes.
  const longRun = horizon >= FISCAL_GOAL_WINDOW ? null : runFiscalSimulation(p, FISCAL_GOAL_WINDOW);
  const goalRows = longRun?.rows ?? rows;
  const goalOk = goalRows.map((r, i) => r.intToRev < BRAKE_THRESHOLD_PCT
    && (r.grossDebt <= 0 || r.debtToGdp <= goalRows[Math.max(0, i - 5)].debtToGdp));
  let fiscalGoalYear = null;
  for (let i = goalOk.length - 1; i >= 0 && goalOk[i]; i--) fiscalGoalYear = goalRows[i].year;

  // ssDepletionYear: first year the funds would run out without the backstop.
  // ssBackstopStartYear: first year general revenue tops them up (backstop on).
  const ssDepletion = longRun ? longRun.milestones.ssDepletionYear : ssDepletionYear;
  const ssBackstopStart = longRun ? longRun.milestones.ssBackstopStartYear : ssBackstopStartYear;

  const m = {
    fiscalGoalYear,
    ssDepletionYear: ssDepletion,
    ssBackstopStartYear: ssBackstopStart,
    fiscalCrossoverYear:   rows.find(r => r.deficit < 0)?.year ?? null,
    interestThresholdYear: rows.find(r => r.intToRev < BRAKE_THRESHOLD_PCT)?.year ?? null,
    debtPeakYear:          rows.reduce((b, r) => r.grossDebt > b.grossDebt ? r : b, rows[0]).year,
    netCreditorYear:       rows.find(r => r.netSovPos < 0)?.year ?? null,
    amcfSelfFundingYear:   selfFundingYear,
    solvencyBrakeOffYear:  rows.find(r => !r.solventBrakeActive)?.year ?? null,
    debtFreeYear:          rows.find(r => r.grossDebt < 0)?.year ?? null,
    debtFloorYear:         rows.find(r => r.floorSpend > 0)?.year ?? null,
  };
  if (M && hCredit) M.homeownerCredit = hCredit;
  return M ? { rows, milestones: m, macroState: M } : { rows, milestones: m };
}

export {
  BASE_PARAMS, CORE_DESIGN, CORE_MODEL, HEALTH_CAP_CAUTIOUS, GROWTH_RATE_CAUTIOUS, CORE_BASE_PARAMS, SITE_DESIGN, SCENARIO_PRESETS, RECESSION_SCENARIOS, REV_ELASTICITY, CL_REV_MIX,
  CL_STABILIZER_ELASTICITY, GROWTH_TAX_HWM_YEARS, AMCF_OWNERSHIP_CAP, WORKER_EQUITY_CAP,
  GROWTH_CHANNELS, runFiscalSimulation, abundanceImmigrants, growthLevelFactor,
  CEOC_DEPOSIT, CEOC_FTE, CEOC_EXTRA_GRANTS, PUBLIC_EMPLOYEES,
};

// Carbon receipts at a given $/ton, in year-1 real dollars. 5 Gt base with a Laffer
// behavioral response that reaches zero emissions at $330/ton.
export function carbonRevenueAtRate(rate) {
  return rate * 5e9 * (1 - rate / 330);
}

// Real carbon receipts fall 2.5%/yr as the economy decarbonizes (the $/ton rate itself is
// CPI-indexed). Household pages apply the same factor to the dividend and to household
// emissions, so the real-dollar dividend tracks the revenue the engine collects.
export const CARBON_DECARB_RATE = 0.025;
export function carbonDecayFactor(yr) {
  return Math.pow(1 - CARBON_DECARB_RATE, Math.max(yr, 1) - 1);
}

// 80% of carbon receipts are returned as an equal per-capita dividend.
export function carbonDividendPerCapita(rate, pop = BASE_PARAMS.startingPopulation) {
  return carbonRevenueAtRate(rate) * CARBON_DIVIDEND_SHARE / pop;
}

// Citizen unit deposits per person, deflated to Year-0 dollars. Year 0 carries none.
export function realGrantSeries(params = BASE_PARAMS, horizon = 35) {
  const { rows } = runFiscalSimulation(params, horizon);
  return [[0, 0], ...rows.map(r => [r.year, Math.round(r.grantsPerCapita / r.priceLevel)])];
}

// Land's share of house value (Davis, Larson, Oliner and Shui 2021).
const RES_LAND_SHARE_OF_VALUE = 0.409;

// Per-year series the household pages need, in Year-0 dollars: citizen deposits per person,
// ownership paths for dilution, the revaluation factor, and the revenue lines that are
// assigned to households by holdings or statute.
export function householdFiscalSeries(params = BASE_PARAMS, horizon = 35) {
  const res = runFiscalSimulation(params, horizon), { rows } = res;
  // Macro core on: per-year household indices from the core (wages, hours, payouts, equity prices,
  // unit returns); absent with the core off.
  const core = res.macroState ? householdCoreSeries(params, res) : null;
  const withCore = (o, i) => core ? { ...o, core: core[i] } : o;
  const reval = params.revaluationOn ? 1 + params.revaluationPct : 1;
  return [withCore({ year: 0, grant: 0, fundOwn: 0, workerOwn: 0, reval: 1, nonResLvt: 0, ownerLvtNet: 0, ownerLandLoss: 0, nonResLandLoss: 0, ownerBuildingRelief: 0, rentalBuildingRelief: 0, businessBuildingRelief: 0, deferredShare: 0, lienPerDeferred: 0, stableTax: 0, payrollFix: 0, realization: 0, gdpPerCapIdx: 1, popScale: 1,
    wefAccrual: 0, profitShare: 0, wefPrice: 1, wefYield: 0, ceocOn: params.ceocOn, pseuMultiple: 0, rentGap: 0 }, 0),
    ...rows.map((r, i) => withCore({
      year: r.year,
      grant: r.grantsPerCapita / r.priceLevel,
      fundOwn: r.amcfOwnershipPct / 100,
      workerOwn: r.workerOwnershipPct / 100,
      reval,
      // Non-owner-occupied LVT net of the local property tax its owners no longer pay on the lost land
      // value (the federal backfill keeps localities whole), assigned by holdings.
      nonResLvt: (r.lvtNonRes - (r.lvtBackfill - r.lvtBackfillOwner)) * 1e12 / r.priceLevel,
      // Owner-occupied LVT net of the local tax saving, and the capitalized land losses, real, per
      // Year-0 population (household layer distributes them by land per home and holdings).
      ownerLvtNet: (r.lvtOwnerOcc - r.lvtBackfillOwner) * 1e12 / r.priceLevel / (r.population / params.startingPopulation),
      ownerLandLoss: r.landLossOwner * 1e12 / r.priceLevel / (r.population / params.startingPopulation),
      nonResLandLoss: r.landLossNonRes * 1e12 / r.priceLevel,
      // Land-tax credit relief by sector (real; owner and renter per Year-0 population), and the
      // deferral flows on owner-occupied LVT.
      ownerBuildingRelief: r.lvtCreditOwner * 1e12 / r.priceLevel / (r.population / params.startingPopulation),
      rentalBuildingRelief: r.lvtCreditRental * 1e12 / r.priceLevel / (r.population / params.startingPopulation),
      businessBuildingRelief: r.lvtCreditBusiness * 1e12 / r.priceLevel,
      deferredShare: r.lvtOwnerOcc > 0 ? (r.lvtDeferred - r.lvtDeferredUw) / r.lvtOwnerOcc : 0,
      lienPerDeferred: r.lvtDeferred > 0 ? r.lvtLienStock / r.lvtDeferred : 0,
      stableTax: r.stableTaxRev * 1e12 / r.priceLevel,
      payrollFix: r.payrollFix * 1e12 / r.priceLevel,
      realization: r.realizationRev * 1e12 / r.priceLevel,
      gdpPerCapIdx: r.gdpPerCapIdx,
      popScale: r.population / params.startingPopulation,
      wefAccrual: r.workerUnitAccrual * 1e12 / r.priceLevel,
      profitShare: r.workerProfitShare * 1e12 / r.priceLevel,
      wefPrice: r.wefPriceReal,
      wefYield: r.combinedYield / 100,
      ceocOn: params.ceocOn,
      pseuMultiple: params.pseuOn ? params.pseuMultiple : 0,
      rentGap: r.rentVsCurrentLawPct / 100,
      prebateReal: r.prebateRealPerCapita,
      retirement: (r.retirementRev ?? 0) * 1e12 / r.priceLevel,
      // Homeowner credit used on bills plus cash payouts, real, by persona (core on only).
      ...(r.homeownerCredit ? { homeownerCreditReal: Object.fromEntries(Object.entries(r.homeownerCredit.byPersona).map(([k, v]) => [k, v * 1e12 / r.priceLevel])) } : {}),
    }, i + 1))];
}
