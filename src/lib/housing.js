// Housing module (Brayden, 2026-10-25): tracks the housing shortage and rents against current law,
// so the Abundance Floor admission rate and the scale of the National Housing Corporation can be
// tested together. Everything is measured relative to current law: under current law, private
// completions (1.63M units in 2024, Census) just cover need, so the shortage stays at its starting
// level. The Accord adds demand (households formed by Abundance Floor immigrants) and supply (NHC
// units, more private building under the land value tax, and builders responding to higher rents).
// Real rents move with the shortage as a share of the stock.
import { COMPLETIONS_PER_POINT, buildingPointsRemovedAt } from '@/lib/land-credit';

export const HOUSING_STOCK_0 = 148.3e6;        // housing units, July 2025 (Census Housing Vacancy Survey inventory, FRED ETOTALUSQ176N)
export const CL_COMPLETIONS_0 = 1.63e6;        // 2024 completions excluding manufactured homes (Census)
export const NHC_PEAK_UNITS = 325e3;           // midpoint of the doc's 250,000-400,000 units a year at peak
export const NHC_RAMP_YEARS = 8;               // doc §9.7: price-influence scale by Years 8-15
export const LVT_PHASE_YEARS = 5;
const BLDG_TRADES_0 = 7.0494e6;          // building-trades workers at current law
const NEW_RES_WORKERS_0 = 2.016e6;       // of whom on new residential construction
const WORKERS_PER_UNIT = 1.237;          // trades workers per extra completion a year
const ARRIVAL_EMPLOYED = 0.544;          // employed share of arrivals
const BLDG_SHARE_OF_CONSTRUCTION = 0.859; // building trades share of construction employment

export const HOUSING_DEFAULTS = {
  housingShortage0:        4.0e6,  // central of published estimates: Freddie Mac 3.7M, Up for Growth 3.8M, Zillow 4.5-4.7M (CRS IN12628); range ~2M (Moody's) to 5.5M (NAR)
  immigrantPersonsPerHousehold: 2.75, // assumption; the US average is about 2.5
  nhcScale:                3,      // multiple of the doc's 4-6 million unit target, when nhcSizedToAdmissions is off
  nhcSizedToAdmissions:    true,   // NHC builds one unit per household admitted plus a share of the shortage (decided 2026-10-25)
  nhcShortageYears:        15,     // years over which the NHC closes the gap to its surplus target
  // Completions target while a shortage remains (decided 2026-11-30, red-team 3.11): the NHC builds
  // enough that total completions reach 14 per 1,000 residents, the middle of the sustained national
  // building rates in Japan 1968-77, Spain 2001-08 and South Korea 1988-91, ramped in over 5 years
  // from current-law completions, until the surplus reaches nhcTargetSurplusShare of the stock. 0 turns it off.
  nhcCompletionTarget:     0.014,
  nhcTargetRampYears:      5,
  nhcTargetSurplusShare:   0.015,
  nhcMaintainYears:        3,      // once the surplus is reached, the NHC closes any gap back to it over this many years, building more when the surplus dips and less when it runs over (assumption)
  // Building costs split into trades labor and materials (decided 2026-12-02, red-team 3.11;
  // scripts/output/redteam-construction-labor.md). Labor 37.2% and materials 36.0% of structure cost.
  // Materials follow Topel and Rosen (1988, JPE) at elasticity 3; trades wages rise with labor needed over
  // the trades pool at elasticity 0.50, set so small changes reproduce the single 1/3 cost elasticity.
  // The pool trains toward last year's need within CES growth caps and adds employed arrivals in the trades.
  constructionCostSplit:      true,
  constructionCostElasticity: 1 / 3, // used when constructionCostSplit is off (Topel and Rosen 1988)
  constructionLaborShare:     0.372,
  constructionMaterialsShare: 0.360,
  materialsSupplyElasticity:  3,
  tradesWageElasticity:       0.50,
  tradesPoolGrowMax:          0.05,
  tradesPoolShrinkMax:        0.166,
  arrivalConstructionShare:   0.08,
  privateShareOfNewDemand: 0.50,   // share of new immigrant households private builders house as demand rises, without zoning reform (assumption)
  zoningReformOn:          true,   // federal grants and existing federal funds conditioned on by-right mixed-use, mixed-density zoning (decided 2026-10-25)
  zoningShareGain:         0.20,   // zoning reform raises private builders' share of new demand by this much (assumption)
  zoningElasticityGain:    1.0,    // and raises their response to rents by this much (assumption)
  zoningGrantPerUnit:      10000,  // federal grant per private unit permitted above current law, 2024 dollars (assumption)
  nhcOwnershipShare:       0.5,    // share of NHC homes sold as ownership-track (structure only); the rest are market-rate rentals (assumption)
  nhcLandPerUnitRatio:     0.5,    // land value per NHC home relative to the average home, given denser building (assumption)
  nhcLandPaymentShare:     0.75,   // land payment as a share of the LVT the parcel would owe (decided 2026-10-25)
  privateDemandRampYears:  8,      // private builders scale up over this many years
  lvtSupplyBoost:          0,      // extra private completions from the LVT added on top of building taxes: none (decided 2026-12-04; Oates-Schwab theory, Danish null). Building gains come from the land-tax credit's building-tax cut (land-credit.js)
  privateSupplyElasticity: 1.0,    // % rise in private completions per 1% rise in real rents above current law (assumption)
  rentShortageElasticity:  2.0,    // % rise in real rents per 1% of the stock in extra shortage (demand elasticity about 0.5)
};

export function nhcUnits(yr, scale) {
  return NHC_PEAK_UNITS * scale * Math.min(1, yr / NHC_RAMP_YEARS);
}

// One year of the housing account. `state` carries shortage (units), stock (units) and rentGap
// (real rents vs current law, as a fraction) from the previous year.
export function stepHousing(state, yr, extraImmigrantsAdded, hp, priorPop = null, arrivalsEffective = 0) {
  const clCompletions = CL_COMPLETIONS_0 * Math.pow(1.004, yr);
  // Private building from the LVT itself, plus the land-tax credit's cut in local taxes on buildings
  // (land-credit.js; completions response per point of effective building-tax rate removed).
  const lvtUnits = clCompletions * (hp.lvtSupplyBoost * Math.min(1, yr / LVT_PHASE_YEARS) + COMPLETIONS_PER_POINT * buildingPointsRemovedAt(hp, yr));
  const zoningRamp = hp.zoningReformOn ? Math.min(1, yr / hp.privateDemandRampYears) : 0;
  // Builders respond to rents both ways: they build less than current law when rents are below it (decided 2026-11-30).
  const eTot = hp.privateSupplyElasticity + hp.zoningElasticityGain * zoningRamp;
  const responseUnits = clCompletions * eTot * Math.max(-1, state.rentGap);
  // Once the shortage is closed, the NHC builds only what new immigrant households need.
  const extraDemand = Math.max(0, extraImmigrantsAdded) / hp.immigrantPersonsPerHousehold;
  // Private builders answer part of the new demand directly; zoning and permitting reform raise
  // their share. Sized to admissions, the NHC builds the rest plus a share of the existing shortage.
  const privateShare = hp.privateShareOfNewDemand + hp.zoningShareGain * zoningRamp;
  const privateDemandUnits = extraDemand * privateShare * Math.min(1, yr / hp.privateDemandRampYears);
  // Private building above current law, before construction costs respond.
  const privatePlanned = lvtUnits + responseUnits + privateDemandUnits;
  const ramp = Math.min(1, yr / NHC_RAMP_YEARS);
  // Sized to admissions, the NHC nets out all private building above current law actually done
  // (Canonical 9.2) and closes the gap to the surplus target over nhcShortageYears.
  const sizedAt = (ps) => hp.nhcSizedToAdmissions
    ? Math.max(0, (extraDemand - (privateDemandUnits + lvtUnits + responseUnits) * ps + (state.shortage + hp.nhcTargetSurplusShare * state.stock) / (state.targetReached ? hp.nhcMaintainYears : hp.nhcShortageYears)) * ramp)
    : state.shortage > 0 ? nhcUnits(yr, hp.nhcScale) : Math.min(nhcUnits(yr, hp.nhcScale), extraDemand);
  // Until the surplus target, the NHC fills whatever private building leaves short of the completions target.
  // The completions target runs until the surplus is first reached, then stays off (latched).
  const targetCompletions = hp.nhcCompletionTarget && priorPop && !state.targetReached && state.shortage > -hp.nhcTargetSurplusShare * state.stock
    ? clCompletions + (hp.nhcCompletionTarget * priorPop - clCompletions) * Math.min(1, yr / hp.nhcTargetRampYears) : 0;
  // In the last push year the NHC builds only what lands the surplus on its target, so it does not overshoot.
  const s = hp.nhcTargetSurplusShare;
  const supplyToTarget = (state.shortage + extraDemand + s * ((1 - 0.002) * state.stock + clCompletions)) / (1 - s);
  const nhcAt = (ps) => Math.max(sizedAt(ps), targetCompletions
    ? Math.min(targetCompletions - clCompletions, supplyToTarget) - privatePlanned * ps : 0);
  // Construction costs rise with national volume; private builders scale back by their rent elasticity. Solved with the NHC.
  let privScale = 1, nhc = nhcAt(1), costGap = 0, need = 0, pool = 0, arrivalWorkers = 0;
  if (hp.constructionCostSplit) {
    const sc = clCompletions / CL_COMPLETIONS_0;
    arrivalWorkers = arrivalsEffective * ARRIVAL_EMPLOYED * hp.arrivalConstructionShare * BLDG_SHARE_OF_CONSTRUCTION;
    const poolPrev = state.tradesPool ?? BLDG_TRADES_0 * sc / 1.004;
    const needPrev = state.tradesNeed ?? poolPrev;
    pool = (poolPrev - (state.arrivalWorkers ?? 0)) * 1.004 + arrivalWorkers
      + Math.min(hp.tradesPoolGrowMax * poolPrev, Math.max(-hp.tradesPoolShrinkMax * poolPrev, needPrev - poolPrev));
    const otherGrowth = state.stock / (state.clStock ?? state.stock);
    for (let it = 0; it < 60; it++) {
      const extraUnits = nhc + privatePlanned * privScale;
      need = ((BLDG_TRADES_0 - NEW_RES_WORKERS_0) * otherGrowth + NEW_RES_WORKERS_0) * sc + WORKERS_PER_UNIT * extraUnits;
      const wageGap = Math.pow(Math.max(0.2, need / pool), 1 / hp.tradesWageElasticity) - 1;
      const matGap = Math.pow(Math.max(0.01, 1 + extraUnits / clCompletions), 1 / hp.materialsSupplyElasticity) - 1;
      costGap = hp.constructionLaborShare * wageGap + hp.constructionMaterialsShare * matGap;
      privScale = Math.pow(Math.max(0.01, 1 + costGap), -eTot);
      nhc = nhcAt(privScale);
    }
  } else if (hp.constructionCostElasticity > 0) for (let it = 0; it < 60; it++) {
    const volume = (clCompletions + nhc + privatePlanned * privScale) / clCompletions;
    privScale = Math.pow(Math.max(0.01, volume), -hp.constructionCostElasticity * eTot);
    nhc = nhcAt(privScale);
  }
  const extraSupply = nhc + privatePlanned * privScale;
  const stock = state.stock + clCompletions + extraSupply - 0.002 * state.stock;
  const shortage = state.shortage + extraDemand - extraSupply;
  // The shortage as a share of each path's own stock: current law keeps its starting shortage
  // on a stock that grows by current-law completions.
  const clStock = (state.clStock ?? HOUSING_STOCK_0) * (1 - 0.002) + clCompletions;
  const shortageChange = shortage / stock - hp.housingShortage0 / clStock;
  const rentGap = hp.rentShortageElasticity * shortageChange;
  const zoningGrantUnits = hp.zoningReformOn ? Math.max(0, privatePlanned * privScale) : 0;
  const nhcStock = (state.nhcStock ?? 0) + nhc;
  const targetReached = (state.targetReached ?? false) || shortage <= -hp.nhcTargetSurplusShare * stock + 1;
  return { stock, clStock, shortage, rentGap, nhc, nhcStock, targetReached, lvtUnits: lvtUnits * privScale, responseUnits: (responseUnits + privateDemandUnits) * privScale, extraDemand, zoningGrantUnits, privScale, costGap, tradesPool: pool, tradesNeed: need, arrivalWorkers };
}

export function initialHousingState(hp) {
  return { stock: HOUSING_STOCK_0, clStock: HOUSING_STOCK_0, shortage: hp.housingShortage0, rentGap: 0, nhcStock: 0 };
}
