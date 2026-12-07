// Local land-tax credit and age-gated LVT deferral (decided 2026-12-04).
//
// Credit: local land taxes count against the federal LVT owed in a place (combined rate stays
// p.lvtRate). The backfill of localities' shrunken land base is the credit for their existing land
// revenue (fiscal-engine.js lvtBackfill). On top of it, localities may move their property tax off
// buildings onto land; the credit covers the move dollar for dollar. `p.lvtBuildingShiftShare` is the
// share of local building tax moved at full phase-in, over `p.lvtBuildingShiftYears`.
//
// Deferral: owner-occupiers 65+ may defer the LVT as a lien at the Treasury rate, collected at sale or
// death; a surviving spouse continues; the lien moves to a replacement home; deferral stops at about
// 80% of home value.
//
// Inputs: docs/lvt-research/2026-12-04-credit-deferral-inputs.md.

import UNDERWATER from '@/data/underwater-paths.json';

// All values: docs/lvt-research/2026-12-04-credit-deferral-inputs.md (parameter table).
// Local property tax on structures, 2025: $0.53T, 1.72% of GDP (range $0.47-0.55T) [D from S], split
// owner-occupied 0.44, rental 0.12, business 0.44 (commercial and industrial) [D].
export const LOCAL_BUILDING_TAX_GDP = 0.531e12 / 30.86e12;
export const BUILDING_TAX_SECTOR_SHARE = { owner: 0.44, rental: 0.12, business: 0.44 };
// Effective local tax rate on structure value, all sectors: 0.98% (0.85-1.10%); owner-occupied 0.81%,
// rental 0.97%, so housing as a whole 0.84% (tax $298B over $35.5T of structures) [D].
export const BUILDING_TAX_RATE = 0.0098;
export const OWNER_BUILDING_TAX_RATE = 0.0081;
export const HOUSING_BUILDING_TAX_RATE = 0.0084;
// Scope of the credit (decided 2026-12-04: housing only): which sectors' building tax may move.
const scopeShares = p => (p.lvtBuildingShiftScope ?? 'housing') === 'housing'
  ? { owner: BUILDING_TAX_SECTOR_SHARE.owner, rental: BUILDING_TAX_SECTOR_SHARE.rental, business: 0 }
  : BUILDING_TAX_SECTOR_SHARE;
// Credit by sector as a share of GDP in year yr.
export const buildingCreditGdpAt = (p, yr) => {
  const sh = scopeShares(p), f = LOCAL_BUILDING_TAX_GDP * buildingShiftAt(p, yr);
  return { owner: f * sh.owner, rental: f * sh.rental, business: f * sh.business, total: f * (sh.owner + sh.rental + sh.business) };
};
// Private completions, share of current-law completions, per point of effective building-tax rate
// removed: +10% (5-30%), from the user cost of structures; Pennsylvania split-rate and New Hampshire
// estimates run higher but include building drawn from neighbouring towns [D].
export const COMPLETIONS_PER_POINT = 0.10;
// Tenants' share of the rental building-tax cut: 0.40 in Years 1-2, 0.80 from Year 4 (Löffler and
// Siegloch 2024, 83% over 3-4 years; Watson and Ziv 2025) [S, D].
export const rentalPassThroughAt = y => y <= 2 ? 0.4 : y >= 4 ? 0.8 : 0.6;
// Business (commercial and industrial) cut: tenants and customers 0.50, owners 0.40, workers 0.10 [D].
export const BUSINESS_SPLIT = { customers: 0.5, owners: 0.4, workers: 0.1 };
// Capitalization of the building-tax cut into existing home values: 50% of its present value at
// enactment (20-85%), eroding 7% a year as new building responds (3.5-14%; no source measures the
// decay) [D]. Discount rate on structures, return plus depreciation [U].
export const STRUCTURE_CAP_SHARE = 0.5;
export const STRUCTURE_CAP_DECAY = 0.07;
export const STRUCTURE_DISCOUNT = 0.045;
// Deferral: share of eligible 65+ owners' LVT deferred, 17% (5-30%; Denmark's pensioner land-tax
// loan reaches 9.5-13% of households, who owe about twice the average tax) [S, D]; 65+ owners' share
// of owner-occupied home value, 0.35 (SCF) [D]; yearly share of liens collected at the last owner's
// death or exit from ownership, 7.0% (5-9%; ACS cohorts and CDC life table) [D].
export const DEFERRAL_TAKEUP = 0.17;
export const OWNER65_LAND_SHARE = 0.35;
export const LIEN_EXIT_RATE = 0.07;
// Share of each persona's owners who are 65+ (SCF 2022 and 2025 pooled, by family-income group) [D].
export const OWNER65_SHARE = { B10: 0.55, P10: 0.55, P20: 0.49, P30: 0.50, P40: 0.43, P50: 0.31, P60: 0.29, P70: 0.23, P80: 0.22, T10: 0.26, T1: 0.28, BILL: 0.28, ELON: 0.28 };

// Structure value per owner-occupied home by BRACKETS row ($): SCF 2022+2025 mean home value less
// land.js HOME_LAND_BY_BRACKET; $0-10K uses the $15-25K value (SCF $283K rests on 45 families) [D].
// Summed over owner families: $29.3T against Z.1 household residential structures of $28.95T.
export const STRUCTURE_BY_BRACKET = [131_000, 115_000, 131_000, 168_000, 201_000, 228_000, 261_000, 290_000, 346_000, 501_000, 818_000, 1_090_000, 1_910_000, 2_670_000, 4_080_000];

// Share of local building tax moved onto land in year yr.
export const buildingShiftAt = (p, yr) => (p.lvtBuildingShiftShare ?? 0) > 0 && yr >= 1
  ? p.lvtBuildingShiftShare * Math.min(1, yr / Math.max(1, p.lvtBuildingShiftYears ?? 10)) : 0;
// Effective building-tax points removed on housing in year yr (what housing completions respond to).
export const buildingPointsRemovedAt = (p, yr) => 100 * HOUSING_BUILDING_TAX_RATE * buildingShiftAt(p, yr);

// Under-water owners (decided 2026-12-04): refinancing regardless of equity for federally backed
// loans (no budget cost modeled), LVT deferral while under water, and federal cover of the shortfall
// at sale or default up to the LVT-caused loss. Paths from the SCF 2025 microdata,
// docs/lvt-research/scripts/2026-12-04-underwater.py (src/data/underwater-paths.json): by LVT rate and
// year, the share of owner-occupied LVT deferred, and the cover paid per dollar of pre-tax
// owner-occupied land. Interpolated in the rate.
const UW_RATES = Object.keys(UNDERWATER).map(Number).sort((a, b) => a - b);
function uwAt(rate, yr, key) {
  if (yr < 1 || yr > 35 || rate <= 0) return 0;
  const at = r => UNDERWATER[String(r)][key][yr - 1];
  if (rate <= UW_RATES[0]) return at(UW_RATES[0]) * rate / UW_RATES[0];
  for (let i = 1; i < UW_RATES.length; i++) {
    const a = UW_RATES[i - 1], b = UW_RATES[i];
    if (rate <= b) return at(a) + (at(b) - at(a)) * (rate - a) / (b - a);
  }
  return at(UW_RATES.at(-1));
}
export const underwaterDeferShareAt = (rate, yr) => uwAt(rate, yr, 'deferShare');
export const underwaterCoverPerLandAt = (rate, yr) => uwAt(rate, yr, 'coverPerLand');
