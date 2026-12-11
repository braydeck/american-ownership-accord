// Public-sector perimeter (docs/framework.md section 2.3; BUILD-BRIEF piece 5). Reads a macro-core
// run of the engine (params.macroCoreOn; deterministic or one shock draw) and books, for the Accord
// and current law:
//   1. the state and local flows the Accord moves, as the engine already computes them, so every
//      transfer between levels of government nets to zero inside the perimeter and the state-local
//      side's own change shows;
//   2. National Housing Corporation (NHC) and National Transmission Corporation (NTC) balance sheets;
//   3. public-sector net financial worth (IMF GFSM 2014: financial assets less liabilities) over
//      GDP for the perimeter federal + state and local + NHC + NTC + the AMCF's Treasury tranche and
//      citizen reserve at market value (citizen units held by people, private units and the worker
//      trusts are outside), with the outstanding homeowner credit a federal liability at present
//      value (homeowner-credit.js creditLiability), net worth
//      including the NHC's and NTC's nonfinancial assets, and the consolidated market-access debt
//      (debt held by the public plus NHC and NTC bonds);
//   4. real net interest of the consolidated perimeter over GDP.
// The engine is not changed by any of this: fiscal-engine.js only records the unrounded flows in
// macroState.perimeter (core on). Summing sectors' net positions is their consolidation, because a
// claim held inside the perimeter is an asset of one sector and a liability of another.
//
// Tags: [S] sourced (publisher, table, series), [D] derived (arithmetic shown), [U] unsourced.
// Sources fetched by scripts/measures/fetch-perimeter-sources.mjs into scripts/measures/data/perimeter/
// (sources.json: URLs, dates, SHA-256). No randomness.
import { HEALTH_GDP_2024, clHealthIndex } from '@/lib/health';
import { HOUSING_STOCK_0 } from '@/lib/housing';
import { creditLiability } from '@/lib/macro/homeowner-credit';

// ── Year-0 general-government balance sheets: Fed Z.1 (release of 2026-09-10), 2025:Q3, the end of
// FY2025 (Year 0), $M ──
// Federal government (S.1311, FL314090005 total financial assets, FL314190005 total liabilities) [S].
export const Z1_FEDERAL_2025Q3 = { financialAssets: 5_527_690e6, liabilities: 35_615_728e6, marketableTreasuries: 29_571_648e6 };
// State and local governments (S.13M, FL214090005 / FL214190005) [S]. Interest-bearing positions for
// the real-interest conversion: assets = deposits and currency (FL213020005, FL213030000), debt
// securities (LM214022005), loans (FL214035005), money market fund shares (FL213034003); liabilities =
// municipal securities (FL213162005), short-term loans (FL214141005), claims of pension funds on the
// sponsor (FL223073045, on which the accounts impute interest) [S].
export const Z1_STATE_LOCAL_2025Q3 = {
  financialAssets: 5_227_333e6, liabilities: 7_718_664e6,
  interestBearingAssets: (390_370 + 352_948 + 2_755_492 + 575_338 + 79_266) * 1e6,
  interestBearingLiabilities: (3_497_406 + 150_529 + 2_641_523) * 1e6,
};
// State and local interest paid and received, calendar 2025, IMA (S.13M income account FU216130095,
// FU216130101), $M, over 2025 GDP $30,861.3B (FRED GDPA) [S]. Includes the imputed interest on
// unfunded pension claims (GFSM 2014 records it as interest).
export const SL_NET_INTEREST_GDP_2025 = (270_236 - 105_175) / 30_861_292;

// Paths of the parts the engine does not model. Federal financial assets other than the Treasury
// tranche and the LVT liens, federal liabilities other than debt held by the public (federal
// employee pension claims, payables, other), and the whole state-local balance sheet before the
// Accord's flows are held at their Year-0 ratio to each path's own GDP, on both paths [U: no
// projection of them is sourced; the same ratio on both paths, so they shift levels, not the
// Accord-current law gap]. Federal other liabilities = Z.1 total liabilities less CBO's debt held
// by the public at end FY2025 (params.startingDebt), which Z.1's marketable Treasuries ($29.57T) plus
// nonmarketable debt held by the public make up [D].
export function baselineShares(p) {
  const g0 = p.startingGdp;
  return {
    federalOtherAssets: Z1_FEDERAL_2025Q3.financialAssets / g0,
    federalOtherLiabilities: (Z1_FEDERAL_2025Q3.liabilities - p.startingDebt) / g0,
    stateLocalNfw: (Z1_STATE_LOCAL_2025Q3.financialAssets - Z1_STATE_LOCAL_2025Q3.liabilities) / g0,
    stateLocalNetInterestBearingDebt: (Z1_STATE_LOCAL_2025Q3.interestBearingLiabilities - Z1_STATE_LOCAL_2025Q3.interestBearingAssets) / g0,
    stateLocalNetInterest: SL_NET_INTEREST_GDP_2025,
  };
}

// Perimeter net financial worth / GDP at Year 0 (end FY2025, before enactment, the same on both paths):
// federal and state-local Z.1 financial assets less liabilities (debt held by the public cancels out of
// baselineShares) over params.startingGdp; no tranche, NHC, NTC or homeowner credit yet.
export function nfwGdpYear0(p) {
  const b = baselineShares(p);
  return b.federalOtherAssets - p.startingDebt / p.startingGdp - b.federalOtherLiabilities + b.stateLocalNfw;
}

// ── State and local: what the Accord's own change earns ──
// The state-local side's cumulated balance from the Accord's flows earns (or pays) the Accord's
// nominal Treasury rate, and states and localities keep their policies unchanged (passive, as the
// stochastic runs keep federal policy passive) [U].
// Zoning grants are spent by the recipient in the year received [U], so they leave the state-local
// balance unchanged and cost the perimeter what they cost the federal side.
// Newly covered state and local workers: the employer pays half the 12.4% (IRC §3111(a), 6.2%) [S],
// with no offsetting change in state pension contributions [U].
export const SL_EMPLOYER_SS_SHARE = 0.5;

// ── NHC inputs ──
// Structure cost per home, Year-0 dollars: new private residential construction put in place in
// 2025, single-family $423.4B plus multifamily $116.2B (Census C30, as cited in fiscal-engine.js
// NEW_HOMES_NEW_CONSTRUCTION_SHARE), over 1.63M completions (Census 2024, housing.js
// CL_COMPLETIONS_0) = $331K [D]; C30 excludes land. Moves with the price level and the housing
// module's construction-cost gap (housing.costGap).
export const NHC_STRUCTURE_COST_0 = (423.4e9 + 116.2e9) / 1.63e6;
// Land as a share of NHC development cost: 12.5%, midpoint of Canonical 9.2's "approximately 10-15%",
// which the Canonical does not source [U]. Land cost is paid in cash at completion.
export const NHC_LAND_SHARE_OF_COST = 0.125;
// Market rent per occupied rental home, Year 0: BEA rental of tenant-occupied nonfarm housing 2025
// $703.254B (FRED DTRSRC1A027NBEA) over 46.157M renter-occupied homes, 2025:Q3 (Census HVS, FRED
// ERNTOCCUSQ176N) = $15,236 a year, the stock average [D]. Current law: real rent per home grows with
// real GDP over the current-law housing stock (tenant rent a constant share of GDP) [U].
export const RENT_PER_RENTAL_HOME_0 = 703.254e9 / 46.157e6;
// The NHC rents newly built homes, so its rent is the market rent for new units (theory-session call
// 2026-12-07, Claude's interpretation; Brayden may reverse): the stock average times the ratio of new
// to stock rent. Ratio 1.495 [D, provisional]: Census Survey of Market Absorption via the Census API
// (timeseries/soma; scripts/measures/fetch-soma.mjs, raw pull in data/perimeter/), apartments completed
// in 2024, the latest completion year published, annual estimate: median asking rent $1,825 a month
// (margin of error $36) for privately financed, nonsubsidized, unfurnished apartments in 5+ unit
// buildings [S], over the 2024 stock average $1,220.5 a month (BEA tenant rent 2024 $662.564B, FRED
// DTRSRC1A027NBEA, over 45.240M renter-occupied homes, the 2024 quarterly mean of FRED
// ERNTOCCUSQ176N) [D]. Replaces the 2016 ratio 1.877 (SOMA 2017 report Table 2, $1,480 over $788);
// the API gives $1,481 for 2016 on the same concept. The 2024 ratio is applied to the 2025 stock
// average (one-year mismatch). Held for every NHC rental home in every year: no ageing discount as
// homes get older [U].
// NHC rents are at market (Canonical 9.5): new-unit rent times the housing module's rent gap.
export const SOMA_COMPLETION_YEAR = 2024;
export const SOMA_MEDIAN_ASKING_MONTHLY = 1825;
export const STOCK_AVERAGE_MONTHLY_AT_COMPLETION_YEAR = 662.564e9 / ((44_980 + 45_123 + 45_450 + 45_407) / 4 * 1e3) / 12;
export const NEW_TO_STOCK_RENT_RATIO = SOMA_MEDIAN_ASKING_MONTHLY / STOCK_AVERAGE_MONTHLY_AT_COMPLETION_YEAR;
// Rental vacancy, 2025:Q3: 7.1% (Census HVS, FRED RRVRUSQ156N) [S].
export const RENTAL_VACANCY = 0.071;
// Operating costs as a share of rent collected: 36.62%, the Census/HUD Rental Housing Finance Survey
// 2024 (calendar 2023): weighted operating expenses excluding real estate taxes over rent collected,
// 811 properties with 5 or more units (35.21% for 50 or more units; scripts/measures/rhfs-opex.py)
// [D from S]. Items: payroll, insurance, utilities, water and sewer, maintenance and repairs,
// management, professional services, security, grounds, other; capital improvements excluded.
// Theory-session call 2026-12-07 (Claude's interpretation; Brayden may reverse): sourced ratio in
// place of the earlier 35% [U]. No property tax: federal instrumentalities are immune from state and
// local tax absent consent, and the engine puts NHC land outside the LVT base [U].
export const NHC_OPEX_SHARE = 0.3662;
// Ownership-track structures are sold at their replacement cost when completed [U]; the NHC keeps the
// land (Canonical 9.6) and collects the land payments the engine computes (nhcLandPayments).
// Depreciation of rental structures: BEA geometric rate for new 5-or-more-unit residential structures,
// 0.0140 (service life 65 years, declining-balance rate 0.91; BEA Depreciation Estimates) [S].
export const NHC_DEPRECIATION = 0.0140;
// Capital reserve (Canonical 9.1, set aside from revenue before any other expenditure, sized
// actuarially on lifecycle maintenance): each year's contribution equals the year's depreciation of
// the rental structures at replacement cost [D]; it is held in Treasury securities at the Treasury
// rate and no draws fall inside the horizon [U]. Draws would move value from the reserve to the
// structures, leaving net worth unchanged and lowering net financial worth.
// NHC bonds (Canonical 9.1) pay the Treasury rate plus 0.25 points [U; TVA's bonds are the
// Canonical's model]. A cash surplus first retires bonds, then accumulates in the development fund,
// held in Treasury securities [U]. The initial federal endowment is not sized in the Canonical and
// is set to zero, like the engine's federal budget, which carries none.
export const NHC_BOND_SPREAD = 0.0025;
// Land is valued at acquisition cost, then moves with residential land values in the engine (nominal
// GDP times the rent-path factor resFactor; Canonical 3.2: after the drop, land values grow with the
// economy) [D].

// ── NTC ──
// The engine does not model the NTC, and the Canonical (Part 9A) sizes no NTC volume: no miles, no
// capacity contracts, no loans, no bond issuance. Only the structure is built; its build path is
// zero. When a path is given, lines are valued at depreciated replacement cost at BEA's rate for
// electric light and power structures (1946 and later), 0.0211 (service life 45 years; BEA
// Depreciation Estimates) [S], financed by NTC bonds at the same spread as the NHC [U].
export const NTC_DEPRECIATION = 0.0211;
export const NTC_BUILD_PATH = null;

const sum = a => a.reduce((s, v) => s + v, 0);

// NHC balance sheet and cash flows by year from the engine's housing path. y: macroState.perimeter.
function nhcAccounts(p, y, H) {
  const own = p.nhcOwnershipShare;
  let structures = 0, land = 0, reserve = 0, net = 0, prevCost = null, prevStock = 0, prevLandIdx = null;
  const out = [];
  for (let t = 1; t <= H; t++) {
    const r = y[t], h = r.housing;
    const cost = NHC_STRUCTURE_COST_0 * r.priceLevel * (1 + h.costGap);
    const reval = prevCost ? cost / prevCost : 1;
    const landIdx = r.nominalGdp * h.resFactor, landReval = prevLandIdx ? landIdx / prevLandIdx : 1;
    const built = h.nhc, devCost = cost / (1 - NHC_LAND_SHARE_OF_COST), landCost = devCost - cost;
    // Rents on the rental homes standing at the start of the year.
    const clRealRent = RENT_PER_RENTAL_HOME_0 * (r.clNomGdp / r.clPriceLevel / p.startingGdp) / (h.clStock / HOUSING_STOCK_0);
    const rentPerHome = clRealRent * NEW_TO_STOCK_RENT_RATIO * (1 + h.rentGap) * r.priceLevel;
    const rents = prevStock * (1 - own) * (1 - RENTAL_VACANCY) * rentPerHome;
    const opex = NHC_OPEX_SHARE * rents;
    const depreciation = structures * reval * NHC_DEPRECIATION;
    const reserveInterest = reserve * r.rate;
    const bondRate = r.rate + NHC_BOND_SPREAD;
    const netDebtStart = net - reserve;
    const bondInterest = Math.max(0, net) * bondRate, fundInterest = Math.max(0, -net) * r.rate;
    const construction = built * devCost, sales = built * own * cost;
    const landPayments = r.nhcLandPayments;
    // Cash: operating income, land payments and sales, less the reserve contribution, construction
    // and net interest. A shortfall is borrowed; a surplus retires bonds, then builds the fund.
    const cash = rents - opex + landPayments + sales - depreciation - construction - bondInterest + fundInterest;
    net -= cash;
    reserve += reserveInterest + depreciation;
    structures = structures * reval * (1 - NHC_DEPRECIATION) + built * (1 - own) * cost;
    land = land * landReval + built * landCost;
    const bonds = Math.max(0, net), fund = Math.max(0, -net);
    out[t] = {
      homesBuilt: built, homesStock: h.nhcStock, rentalHomes: h.nhcStock * (1 - own), structureCostPerHome: cost, rentPerHome,
      assets: { structures, land, capitalReserve: reserve, developmentFund: fund, loansToDevelopers: 0 },
      liabilities: { bonds, treasuryBorrowing: 0 },
      financialAssets: reserve + fund, nonfinancialAssets: structures + land,
      netFinancialWorth: reserve + fund - bonds, netWorth: reserve + fund - bonds + structures + land,
      flows: { rents, opex, landPayments, sales, construction, reserveContribution: depreciation, bondInterest, fundInterest, reserveInterest, netCash: cash,
        // Net cash split: operations (rents and land payments less operating costs, the reserve
        // contribution and net interest on bonds and fund) and building (construction less sales).
        operatingNetCash: rents - opex + landPayments - depreciation - bondInterest + fundInterest, constructionNetOfSales: construction - sales },
      // Net interest paid, nominal: bonds less the reserve and the fund (both held in Treasuries).
      netInterest: bondInterest - fundInterest - reserveInterest,
      // Net interest-bearing debt at the start of the year (bonds less the fund and the reserve).
      netDebtStart,
      // Canonical 9.10's carry check: net operating income (rents less operating costs and the reserve,
      // plus land payments) over the book cost of rental structures and all land, less the bond rate.
      carry: structures + land > 0 ? (rents - opex - depreciation + landPayments) / (structures + land) - bondRate : null,
    };
    prevCost = cost; prevStock = h.nhcStock; prevLandIdx = landIdx;
  }
  return out;
}

function ntcAccounts(H) {
  const zero = { structures: 0, land: 0, capitalReserve: 0, developmentFund: 0, loansToDevelopers: 0 };
  return Array.from({ length: H + 1 }, (_, t) => t === 0 ? undefined : {
    linesBuiltMiles: 0, assets: { ...zero, lines: 0, capacityContracts: 0 }, liabilities: { bonds: 0, treasuryBorrowing: 0 },
    financialAssets: 0, nonfinancialAssets: 0, netFinancialWorth: 0, netWorth: 0, netInterest: 0, netDebtStart: 0,
    flows: { transmissionCharges: 0, debtService: 0, reserveContribution: 0 },
    note: 'not modeled: the engine has no NTC and the Canonical sizes no NTC volume (NTC_BUILD_PATH null)',
  });
}

// Accounts for one engine run. res: runFiscalSimulation(...) with macroCoreOn; p: its params.
export function publicPerimeter(res, p) {
  const y = res.macroState?.perimeter;
  if (!y) throw new Error('publicPerimeter needs a macro-core run (params.macroCoreOn)');
  const H = res.rows.length, b = baselineShares(p);
  const nhc = nhcAccounts(p, y, H), ntc = ntcAccounts(H);
  if (NTC_BUILD_PATH) throw new Error('NTC build path given but not implemented: the Canonical sizes none');
  const years = [];
  let slBalance = 0, prevLien = 0;
  // Homeowner credit outstanding (card 1; 2026-12-09): a federal liability at the present value of
  // the payments still to come on the balances (credit on bills and cash to 65+ sellers, net of
  // expected lapses), discounted at the Accord's market Treasury rate, the value the household report
  // counts in owners' net worth (homeowner-credit.js creditLiability; the run's own later years).
  const hcs = res.macroState.homeownerCredit;
  const creditOwed = hcs ? creditLiability(hcs, y.map(v => v?.rateMarket)) : null;
  for (let t = 1; t <= H; t++) {
    const r = y[t];
    // ── State and local flows the Accord moves, by flow: federal side, state-local side ──
    // Signs: + improves that side's balance. "transfer" is the intergovernmental part (nets to zero).
    const stateMedicaid = r.healthOn ? HEALTH_GDP_2024.medicaidState * clHealthIndex(t) * r.trendNomGdpBase : 0;
    const slSS = SL_EMPLOYER_SS_SHARE * r.slgSocialSecurity;
    // transfer: federal to state-local (+) or back (-); federalOwn and stateLocalOwn: each side's
    // change outside the transfer. Federal side = federalOwn - transfer, state-local side =
    // stateLocalOwn + transfer; the perimeter sees federalOwn + stateLocalOwn (the transfer nets out).
    const flows = {
      landTaxBackfill: { transfer: r.lvtBackfill, federalOwn: 0, stateLocalOwn: -r.lvtBackfill,
        note: 'localities lose property tax on the land value the LVT capitalizes away (0.8% of the loss); the federal side pays it to them' },
      localBuildingTaxCredit: { transfer: 0, federalOwn: -r.lvtBuildingCredit, stateLocalOwn: 0,
        note: 'localities cut building tax and raise land tax by the same amount, and the land tax is credited against the federal LVT; reading it as a federal payment to localities that cut building tax gives the same sides' },
      underwaterCover: { transfer: 0, federalOwn: -r.lvtUnderwaterCover, stateLocalOwn: 0, note: 'federal payment to owners and lenders; no state-local side' },
      medicaidStateShare: { transfer: 0, federalOwn: null, stateLocalOwn: stateMedicaid,
        note: 'states stop paying their current-law Medicaid share; the Health Fund pays it, inside the engine\'s health net outlays (not separated there), so federalOwn is not reported' },
      healthStatePayment: { transfer: -r.healthClawback, federalOwn: 0, stateLocalOwn: 0, note: 'the state payment (clawback) to the Health Fund, engine revenue' },
      zoningGrants: { transfer: r.zoningSpend, federalOwn: 0, stateLocalOwn: -r.zoningSpend, note: 'spent by the recipient in the year received [U]' },
      stateLocalSocialSecurity: { transfer: -slSS, federalOwn: 0, stateLocalOwn: 0, note: 'employer half of the 12.4% on newly covered state and local payroll (engine revenue); the worker half is households\'' },
    };
    for (const f of Object.values(flows)) {
      f.federalSide = f.federalOwn == null ? null : f.federalOwn - f.transfer;
      f.stateLocalSide = f.stateLocalOwn + f.transfer;
      f.perimeter = f.federalOwn == null ? null : f.federalOwn + f.stateLocalOwn;
    }
    const slNet = sum(Object.values(flows).map(f => f.stateLocalSide));
    const slInterest = slBalance * r.rate;
    const slBalanceStart = slBalance;
    slBalance += slInterest + slNet;
    // ── Sectors, Accord ──
    const lienInterest = r.lvtLienGrown - prevLien; prevLien = r.lvtLienEnd;
    const fedA = {
      debtHeldByPublic: r.debtEnd, otherLiabilities: b.federalOtherLiabilities * r.nominalGdp,
      otherFinancialAssets: b.federalOtherAssets * r.nominalGdp, treasuryTranche: r.treasuryTranche, lvtLiens: r.lvtLienEnd,
      // AMCF units not yet granted (the citizen reserve) stay public until they reach households
      // (GFSM 2014 ownership rule; theory-session call 2026-12-07, Brayden may reverse), at NAV.
      citizenReserve: r.citizenReserve,
      homeownerCredit: creditOwed ? creditOwed[t] : 0,
    };
    fedA.netFinancialWorth = fedA.otherFinancialAssets + fedA.treasuryTranche + fedA.citizenReserve + fedA.lvtLiens - fedA.debtHeldByPublic - fedA.otherLiabilities - fedA.homeownerCredit;
    const slA = { baselineNfw: b.stateLocalNfw * r.nominalGdp, accordBalance: slBalance };
    slA.netFinancialWorth = slA.baselineNfw + slA.accordBalance;
    const N = nhc[t], T = ntc[t];
    const nfwA = fedA.netFinancialWorth + slA.netFinancialWorth + N.netFinancialWorth + T.netFinancialWorth;
    const nwA = nfwA + N.nonfinancialAssets + T.nonfinancialAssets;
    const madA = r.debtEnd + N.liabilities.bonds + T.liabilities.bonds;
    // Real net interest: nominal net interest less inflation times net interest-bearing debt at the
    // start of the year (Furman and Summers 2020 on federal debt), sector by sector.
    const pi = r.inflation;
    const rniA = {
      federal: r.interest - pi * r.debtStart,
      lvtLiens: -(lienInterest - pi * (r.lvtLienGrown - lienInterest)),
      stateLocalBaseline: (b.stateLocalNetInterest - pi * b.stateLocalNetInterestBearingDebt) * r.nominalGdp,
      stateLocalAccord: -(slInterest - pi * slBalanceStart),
      nhc: N.netInterest - pi * N.netDebtStart,
      ntc: T.netInterest - pi * T.netDebtStart,
    };
    // ── Current law: the same perimeter with no Accord flows, no tranche, no NHC or NTC ──
    const fedC = { debtHeldByPublic: r.clDebtEnd, otherLiabilities: b.federalOtherLiabilities * r.clNomGdp, otherFinancialAssets: b.federalOtherAssets * r.clNomGdp };
    fedC.netFinancialWorth = fedC.otherFinancialAssets - fedC.debtHeldByPublic - fedC.otherLiabilities;
    const slC = { baselineNfw: b.stateLocalNfw * r.clNomGdp };
    const nfwC = fedC.netFinancialWorth + slC.baselineNfw;
    const rniC = { federal: r.clInterest - pi * r.clDebtStart, stateLocalBaseline: (b.stateLocalNetInterest - pi * b.stateLocalNetInterestBearingDebt) * r.clNomGdp };
    years.push({
      year: t,
      accord: {
        nominalGdp: r.nominalGdp, netFinancialWorth: nfwA, netWorthInclNhcNtcNonfinancial: nwA, marketAccessDebt: madA,
        nfwGdp: nfwA / r.nominalGdp, nwGdp: nwA / r.nominalGdp, marketAccessDebtGdp: madA / r.nominalGdp, debtHeldByPublicGdp: r.debtEnd / r.nominalGdp,
        realNetInterest: sum(Object.values(rniA)), realNetInterestGdp: sum(Object.values(rniA)) / r.nominalGdp,
        realNetInterestGdpParts: Object.fromEntries(Object.entries(rniA).map(([k, v]) => [k, v / r.nominalGdp])),
        federal: fedA, stateLocal: { ...slA, net: slNet, interest: slInterest }, nhc: N, ntc: T,
        memo: { treasuriesHeldByNhc: N.assets.capitalReserve + N.assets.developmentFund },
      },
      currentLaw: {
        nominalGdp: r.clNomGdp, netFinancialWorth: nfwC, netWorthInclNhcNtcNonfinancial: nfwC, marketAccessDebt: r.clDebtEnd,
        nfwGdp: nfwC / r.clNomGdp, nwGdp: nfwC / r.clNomGdp, marketAccessDebtGdp: r.clDebtEnd / r.clNomGdp, debtHeldByPublicGdp: r.clDebtEnd / r.clNomGdp,
        realNetInterest: sum(Object.values(rniC)), realNetInterestGdp: sum(Object.values(rniC)) / r.clNomGdp,
        realNetInterestGdpParts: Object.fromEntries(Object.entries(rniC).map(([k, v]) => [k, v / r.clNomGdp])),
        federal: fedC, stateLocal: slC,
      },
      stateLocalFlows: flows,
    });
  }
  return { years, baselineShares: b, nfwGdpYear0: nfwGdpYear0(p), creditOwed0: creditOwed ? creditOwed[0] : null };
}
