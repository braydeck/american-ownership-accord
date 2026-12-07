// Bottom-up land-value model and Land Value Tax (LVT) revenue.
// Replaces the legacy top-down black box `nomGdp * 0.20 * rate` with an explicit
// model where the $500k homeowner exemption and land-price capitalization are
// separable, tunable inputs.
//
// Sources (all values are tunable planning assumptions, not point estimates):
//   - Sector land values: Fed Financial Accounts B.101 (real estate at market value),
//     USDA farm real estate, Larson (2015) & Albouy et al. aggregate US land value,
//     Lincoln Institute land-share series.
//   - Per-home land distribution: calibrated to the IRS-SOI bracket table in
//     brackets.js (homeownership rate `own`, filer counts) so median per-home land
//     ≈ $100k and only top brackets exceed the $500k exemption.
//
// THE CORE MECHANISM — capitalization:
//   A permanent LVT at rate t drives land prices down because buyers capitalize the
//   ongoing carrying cost. Market value = P0 * i/(i+t), where i = ground-rent yield.
//   At i=4%, t=10% the factor is 0.04/0.14 = 0.2857. With ~$20T taxable land after the
//   exemption, revenue = 0.10 * $20T * 0.2857 ≈ $571B — reproducing the canonical
//   "~$570B at 10%". And 0.70 (taxable land / GDP) * 0.2857 (capitalization) = 0.20 —
//   i.e. the legacy `0.20` constant was silently bundling both factors.

import { BRACKETS, LVT_NET_BASE } from '@/lib/brackets';

// ─── SECTOR LAND VALUES (pre-tax market value P0, $) ─────────────────────────
// Rebuilt 2026-12-04 on the Fed Financial Accounts (Z.1) 2024 land series, scaled from 2024 GDP
// ($29.38T) to LAND_REF_GDP (docs/lvt-research/2026-12-04-lvt-literature.md, section 5) [S]:
// household land (owner-occupied real estate less household residential structures) $17.09T;
// household vacant land $1.33T; noncorporate business $8.27T, nonfinancial corporate $1.71T and
// corporate farm $0.86T of land. Agricultural land is kept at $3.0T (USDA farm real estate $3.60T
// with structures) [D]; the remaining business land ($7.84T) splits rental:commercial 1:2, the
// previous model's ratio [U]. REIT, nonprofit and government land are left out (Z.1 residual
// method; transaction-based estimates run higher, Albouy, Ehrlich and Shin 2018) [S].
// `yield` is the pre-federal-tax ground-rent yield, rent / price, gross of local property tax:
//   residential (owner-occupied, rental): net housing discount rate 1.9-3.5% real, central 2.7%,
//     plus local property tax on land about 0.8% (0.55-1.0%) = 3.5% [D from S];
//   commercial: ground-lease cap rates 4.5-5.5% (low confidence), 4.0% [D];
//   agricultural: USDA cropland cash rent / value 2.7%, pasture 0.8%, 2.5% [D from S];
//   vacant: current rent about 0; priced on rent expected from VACANT_DEVELOPMENT_YEARS on, at the
//     residential yield (see sectorPriceFactor) [D].
const Z1_TO_REF = 28.7 / 29.38;
const BUSINESS_LAND_Z1 = 8.27e12 + 1.71e12 + 0.86e12;
export const LAND_SECTORS = [
  { key: 'ownerOcc',     label: 'Owner-occupied residential', p0: 17.09e12 * Z1_TO_REF,                    exempt: true,  yield: 0.035, residential: true },
  { key: 'rental',       label: 'Rental / multifamily',       p0: (BUSINESS_LAND_Z1 - 3.0e12 / Z1_TO_REF) / 3 * Z1_TO_REF, exempt: false, yield: 0.035, residential: true },
  { key: 'commercial',   label: 'Commercial',                 p0: (BUSINESS_LAND_Z1 - 3.0e12 / Z1_TO_REF) * 2 / 3 * Z1_TO_REF, exempt: false, yield: 0.040 },
  { key: 'agricultural', label: 'Agricultural',               p0: 3.0e12,                                 exempt: false, yield: 0.025 },
  { key: 'vacant',       label: 'Vacant / speculative',       p0: 1.33e12 * Z1_TO_REF,                     exempt: false, yield: 0.035, vacant: true },
];
// Share of business land (rental, commercial, agricultural) held by corporations: Z.1 nonfinancial
// corporate + corporate farm over all business land, 2024 [D from S]. The capitalized loss on it
// lowers corporate equity value.
export const CORPORATE_SHARE_OF_BUSINESS_LAND = (1.71e12 + 0.86e12) / BUSINESS_LAND_Z1;
// Existing state and local property tax on land, share of land value: 0.55% (Kumhof et al. 2021)
// to about 1.0% (state-local property tax receipts over Z.1 land plus structures, 2025) [D from S].
// A federal LVT shrinks this base; the federal side makes the localities whole (decided 2026-12-04).
export const LOCAL_LAND_TAX_RATE = 0.008;
// Years until vacant land earns rent [U].
export const VACANT_DEVELOPMENT_YEARS = 10;

export const TOTAL_LAND_P0   = LAND_SECTORS.reduce((s, x) => s + x.p0, 0); // ≈ $33T
export const GROUND_RENT_YIELD = 0.035;    // residential ground-rent yield (LAND_SECTORS); sectors carry their own
export const EXEMPTION_AMOUNT  = 500_000;  // $/home owner-occupied primary-residence exemption (when applied)
export const POPULATION        = 335e6;    // for prebate-per-capita conversion
export const LAND_REF_GDP      = 28.7e12;  // Year-1 nominal GDP the sector P0 values are anchored to
export const PREBATE_BASE      = 5000;     // $/person/yr universal prebate (pre-redirect)

// Land-base growth coupling to nominal GDP. 1.0 (decided 2026-12-04): a land tax lowers the price
// of land once (sectorPriceFactor) and leaves the growth of rents alone; US housing rents grew
// 1.08-1.11x as fast as nominal GDP over 1960-2025 and land values rose relative to GDP (Knoll,
// Schularick and Steger 2017) [S, docs/lvt-research/2026-12-04-lvt-literature.md section 6]. Rent
// changes from new building come through the housing module's rent path only.
export const LAND_GROWTH_ELASTICITY = 1.0;

// DEFAULT POLICY SCENARIO: the homeowner exemption is OFF and the recovered revenue is
// redirected into a higher prebate. Toggle the exemption back ON (EXEMPTION_AMOUNT) to
// restore the original $500k shield and the base prebate.
export const EXEMPTION_DEFAULT = 0;        // default scenario: no homeowner exemption

// ─── PER-HOME LAND DISTRIBUTION (scaled to ownerOcc p0) ──────────────────────
// Land under an owner-occupied home by income bracket ($), parallel to BRACKETS, and owner families
// per bracket. Rebuilt 2026-12-04 (docs/lvt-research/2026-12-04-home-land-by-income.md): SCF 2022 and
// 2025 primary-residence values by family income at the BRACKETS boundaries, times the land share
// (midpoint of the FHFA tract land-share curve by home value and the flat Z.1 share), scaled to
// $16.69T and averaged over the two waves [D from S]. $0-10K: the SCF figure ($125K) rests on 34-57
// families, so the $15-25K value is used [judgment]. Owner families are SCF counts (87.6M), not tax
// filers x ownership (101M, which counted two filers in one home as two homes).
export const HOME_LAND_BY_BRACKET = [
     57_000,   //  $0-10K
     51_400,   //  $10-15K
     56_800,   //  $15-25K
     72_900,   //  $25-40K
     92_900,   //  $40-55K
    107_600,   //  $55-75K
    124_600,   //  $75-100K
    144_500,   //  $100-150K
    182_900,   //  $150-200K
    312_200,   //  $200-500K
    608_600,   //  $500K-1M
    871_200,   //  $1-2M
  1_567_400,   //  $2-5M
  2_219_900,   //  $5-15M
  3_447_100,   //  $15M+
];
export const OWNER_FAMILIES_BY_BRACKET = [1.003e6, 1.163e6, 4.386e6, 6.345e6, 7.728e6, 10.373e6, 10.323e6, 18.105e6, 9.081e6, 14.268e6, 2.934e6, 1.291e6, 0.485e6, 0.110e6, 0.014e6];

const HOMES_BY_BRACKET = OWNER_FAMILIES_BY_BRACKET;

// ─── OWNER-OCCUPIED EXEMPTION MATH ───────────────────────────────────────────
// Returns owner-occupied land split by a per-home exemption, in $:
//   { gross, shielded, taxable }. The per-home distribution is rescaled so `gross`
//   equals the ownerOcc sector p0.
export function ownerOccTaxable(exemption = EXEMPTION_DEFAULT) {
  const sector = LAND_SECTORS.find(s => s.key === 'ownerOcc');
  const rawGross = HOME_LAND_BY_BRACKET.reduce((s, land, i) => s + land * HOMES_BY_BRACKET[i], 0);
  const scale = sector.p0 / rawGross;
  let gross = 0, shielded = 0;
  HOME_LAND_BY_BRACKET.forEach((land, i) => {
    const perHome = land * scale;
    const homes = HOMES_BY_BRACKET[i];
    gross += perHome * homes;
    shielded += Math.min(perHome, exemption) * homes;
  });
  return { gross, shielded, taxable: gross - shielded };
}

// Total pre-tax taxable land base ($). The exemption applies to owner-occ only.
//   exemption 0       → ~$33T (full TOTAL_LAND_P0)
//   exemption 500_000 → ~$20T
export function taxableBaseP0({ exemption = EXEMPTION_DEFAULT } = {}) {
  const nonOwnerOcc = LAND_SECTORS
    .filter(s => !s.exempt)
    .reduce((s, x) => s + x.p0, 0);
  return nonOwnerOcc + ownerOccTaxable(exemption).taxable;
}

// ─── CAPITALIZATION ──────────────────────────────────────────────────────────
// Market (assessed) value of pre-tax land value `p0` under a permanent LVT at rate t on market value:
// price = rent / (yield + t), so value = p0 * i/(i+t) (Høj, Jørgensen and Schou 2018).
//   'capitalized' → p0 * i/(i+t)   (realistic — buyers capitalize the carrying cost)
//   'preTax'      → p0             (naive — assumes assessment ignores the tax)
export function capitalizedValue(p0, rate, {
  assessmentBasis = 'capitalized',
  groundRentYield = GROUND_RENT_YIELD,
} = {}) {
  if (assessmentBasis === 'preTax') return p0;
  return p0 * (groundRentYield / (groundRentYield + rate));
}
// Price factor for one sector. Vacant land earns its rent only from year T on, so its untaxed price
// is R e^(-iT)/i and its taxed price R e^(-(i+t)T)/(i+t): the factor is e^(-tT) i/(i+t) [D, review
// section 8]. `yieldOverride` (a single yield for every sector) keeps the old single-yield runs.
export function sectorPriceFactor(sector, rate, { assessmentBasis = 'capitalized', yieldOverride = null } = {}) {
  if (assessmentBasis === 'preTax') return 1;
  const i = yieldOverride ?? sector.yield;
  const base = i / (i + rate);
  return sector.vacant ? Math.exp(-rate * VACANT_DEVELOPMENT_YEARS) * base : base;
}

export function landPremiumFactor(year) {
  return 1 + 0.005 * (year - 1); // land appreciates ~0.5%/yr above the GDP-linked base
}

// ─── CORE REVENUE ──────────────────────────────────────────────────────────
// Total LVT revenue + per-sector breakdown for a given rate/year/exemption.
// Each sector: assessed = taxableP0 * landPremium * coverage; value = capitalize(assessed);
//   rev = min(rate * value, groundRentYield * assessed)   ← can't exceed 100% of ground rent.
// Note: this returns Year-1-level absolute revenue. The fiscal engines additionally
// scale by nominal GDP via lvtRevForFiscal() so LVT grows with the economy.
export function lvtRevenue({
  rate,
  year = 1,
  exemption = EXEMPTION_DEFAULT,
  assessmentBasis = 'capitalized',
  groundRentYield = null,
  coverage = 1.0,
} = {}) {
  const landPremium = landPremiumFactor(year);
  const ownerTaxable = ownerOccTaxable(exemption).taxable;
  const bySector = LAND_SECTORS.map(s => {
    const taxableP0 = s.exempt ? ownerTaxable : s.p0;
    const assessed = taxableP0 * landPremium * coverage;
    const value = assessed * sectorPriceFactor(s, rate, { assessmentBasis, yieldOverride: groundRentYield });
    const revenue = Math.min(rate * value, (groundRentYield ?? s.yield) * assessed);
    return { key: s.key, label: s.label, revenue };
  });
  const total = bySector.reduce((sum, x) => sum + x.revenue, 0);
  return {
    total,
    bySector,
    capFactor: assessmentBasis === 'preTax' ? 1 : (groundRentYield ?? GROUND_RENT_YIELD) / ((groundRentYield ?? GROUND_RENT_YIELD) + rate),
    landPremium,
    base: taxableBaseP0({ exemption }),
  };
}

// Exemption cost made explicit: revenue with vs without the homeowner exemption,
// holding all else equal. prebatePerCapitaBump = exemptionCost / population.
export function lvtRevenueExemptionComparison({
  rate = 0.10,
  year = 1,
  population = POPULATION,
  ...opts
} = {}) {
  const withExemption    = lvtRevenue({ rate, year, exemption: EXEMPTION_AMOUNT, ...opts }).total;
  const withoutExemption = lvtRevenue({ rate, year, exemption: 0, ...opts }).total;
  const exemptionCost = withoutExemption - withExemption;
  return {
    withExemption,
    withoutExemption,
    exemptionCost,
    prebatePerCapitaBump: exemptionCost / population,
  };
}

// ─── PER-BRACKET NET HOUSEHOLD BURDEN ────────────────────────────────────────
// Net LVT burden per filer by income bracket. The legacy LVT_NET_BASE vector is a
// hand-calibrated NO-exemption, 10%-rate net burden (LVT paid by homeowners net of
// renter rent relief) — which is exactly the default scenario, so at the default
// (exemption 0, rate 10%) this returns LVT_NET_BASE unchanged (no regression).
//
// Two adjustments flow through:
//   • rate / capitalization — scale by (rate/0.10)·(capFactor/capRef), so a different
//     LVT rate moves the whole curve along the concave capitalized path.
//   • homeowner exemption — SUBTRACT the LVT on the shielded portion of each home's land:
//       reduction_i = own_i · min(perHomeLand_i, exemption) · rate · capFactor
//     This zeroes the brackets whose land sits below the exemption (the canonical
//     "shields the vast majority of homeowners") and trims the luxury-residential tail.
export function lvtNetBurdenByBracket({
  rate = 0.10,
  exemption = EXEMPTION_DEFAULT,
  assessmentBasis = 'capitalized',
  groundRentYield = GROUND_RENT_YIELD,
} = {}) {
  const sector = LAND_SECTORS.find(s => s.key === 'ownerOcc');
  const rawGross = HOME_LAND_BY_BRACKET.reduce((s, land, i) => s + land * HOMES_BY_BRACKET[i], 0);
  const scale = sector.p0 / rawGross;
  const capFactor = assessmentBasis === 'preTax' ? 1 : groundRentYield / (groundRentYield + rate);
  const capRef = groundRentYield / (groundRentYield + 0.10); // 10% reference point
  const rateScale = (rate / 0.10) * (capFactor / capRef);
  return LVT_NET_BASE.map((base, i) => {
    const own = BRACKETS[i].own;
    const perHome = HOME_LAND_BY_BRACKET[i] * scale;
    const shieldedReduction = own * Math.min(perHome, exemption) * rate * capFactor;
    return Math.max(0, Math.round(base * rateScale - shieldedReduction));
  });
}

// ─── EXPLICIT HOMEOWNER / RENTER INCIDENCE ───────────────────────────────────
// Splits the blended net burden into its two real components so the household sims
// can show who actually pays:
//   ownerLvt_i     = max(perHomeLand_i − exemption, 0) · rate · capFactor · ownerScalar
//                    (what an OWNING household in bracket i pays — capitalized, exemption-aware)
//   renterRelief_i = rentEstimate_i · rentMax · saveFrac · rampFrac
//                    (what a RENTING household saves as LVT expands housing supply; ramps over years)
//   net_i          = own_i · ownerLvt_i − (1−own_i) · renterRelief_i   (SIGNED — low brackets go
//                    net-negative: renters made better off, which the old floored array hid)
// Homeowners pay what the budget collects from owner-occupied land (decided 2026-12-04; the earlier
// 0.70 calibration to LVT_NET_BASE left about 30% of that revenue unpaid). With `ownerPerP0` (the
// engine's net owner-occupied LVT per dollar of LAND_SECTORS ownerOcc p0, real, per Year-0
// household: federal LVT less the local property tax owners no longer pay on the lost land value)
// each home pays its land's share of that total.
export const LVT_OWNER_SCALAR   = 1.0;
export const LVT_RENT_MAX       = 0.25;  // max rent reduction at full ramp (matches RacialWealthGap)
export const LVT_RENT_RAMP_YRS  = 10;    // years to full housing-supply rent relief
export const LVT_RENT_SAVE_FRAC = 0.5;   // half the rent relief is "kept" (matches RacialWealthGap)
export const RENT_INCOME_SHARE  = 0.30;  // renters spend ~30% of income on rent
// Representative household income per bracket (parallel to BRACKETS / HOME_LAND_BY_BRACKET),
// used only to estimate renter rent exposure (personas carry no rent field).
export const BRACKET_INCOME = [
  14500, 28000, 40000, 52000, 64000, 79000, 97000, 124000, 186000,
  320000, 750000, 1500000, 3500000, 10000000, 30000000,
];

export function lvtIncidenceByBracket({
  rate = 0.10,
  exemption = EXEMPTION_DEFAULT,
  year = LVT_RENT_RAMP_YRS,
  assessmentBasis = 'capitalized',
  groundRentYield = GROUND_RENT_YIELD,
  ownerScalar = LVT_OWNER_SCALAR,
  rentMax = LVT_RENT_MAX,
  rentRampYrs = LVT_RENT_RAMP_YRS,
  rentGap = null, // real rents vs current law from the housing module (fraction); replaces the assumed rent relief
  ownerPerP0 = null,
} = {}) {
  const sector = LAND_SECTORS.find(s => s.key === 'ownerOcc');
  const rawGross = HOME_LAND_BY_BRACKET.reduce((s, land, i) => s + land * HOMES_BY_BRACKET[i], 0);
  const scale = sector.p0 / rawGross;
  const capFactor = assessmentBasis === 'preTax' ? 1 : groundRentYield / (groundRentYield + rate);
  const rampFrac = Math.min(Math.max(year, 0) / rentRampYrs, 1);
  return BRACKETS.map((b, i) => {
    const own = b.own;
    const perHome = HOME_LAND_BY_BRACKET[i] * scale;
    const taxableLand = Math.max(perHome - exemption, 0);
    const ownerLvt = ownerPerP0 != null ? taxableLand * ownerPerP0 : taxableLand * rate * capFactor * ownerScalar;
    const annualRent = BRACKET_INCOME[i] * RENT_INCOME_SHARE;
    // With the housing module, renters gain (or lose) exactly the modeled change in rents.
    const renterRelief = rentGap == null ? annualRent * rentMax * LVT_RENT_SAVE_FRAC * rampFrac : -annualRent * rentGap;
    const net = own * ownerLvt - (1 - own) * renterRelief;
    return {
      bracket: b.label,
      own,
      ownerLvt: Math.round(ownerLvt),
      renterRelief: Math.round(renterRelief),
      net: Math.round(net),
    };
  });
}

// Plain signed per-bracket net array (parallel to LVT_NET_BASE, but incidence-aware and signed).
export function lvtNetIncidenceArray(opts = {}) {
  return lvtIncidenceByBracket(opts).map(x => x.net);
}

// Total LVT on NON-residential land (rental + commercial + ag + vacant ≈ $18.5T), capitalized
// ≈ $529B at 10%. NOTE: this is NOT attributed to the household personas — its incidence falls
// on REITs/pensions/foreign/corporate owners and a ~7–10% landlord minority spread across the
// distribution, which a median-household-per-bracket model can't represent. It is captured in
// the fiscal/revenue aggregate (lvtRevForFiscal taxes the full land base), not per-persona.
export function investmentLandLvtTotal({ rate = 0.10, groundRentYield = GROUND_RENT_YIELD } = {}) {
  const nonRes = LAND_SECTORS.filter(s => !s.exempt).reduce((s, x) => s + x.p0, 0);
  const capFactor = groundRentYield / (groundRentYield + rate);
  return nonRes * rate * capFactor;
}

// ─── FISCAL-ENGINE DROP-IN ───────────────────────────────────────────────────
// Replaces `nomGdp * 0.20 * landPremium * rate`. The land base grows with nominal GDP
// raised to `landGrowthElasticity`: elasticity 1.0 tracks GDP (≈ legacy every year, since
// taxableBase * capFactor / LAND_REF_GDP ≈ 0.20 at rate=10%); the default 0.7 grows the
// base ~30% slower than GDP to reflect the LVT's anti-speculation suppression of land
// prices. Off-10% the rate follows the concave capitalized curve. model='legacy'
// reproduces the old constant exactly (for side-by-side comparison).
export function lvtFiscalBreakdown({
  rate,
  year,
  nominalGdp,
  model = 'capitalized',
  exemption = EXEMPTION_DEFAULT,
  assessmentBasis = 'capitalized',
  groundRentYield = null,
  landGrowthElasticity = LAND_GROWTH_ELASTICITY,
}) {
  if (model === 'legacy') {
    const total = nominalGdp * 0.20 * landPremiumFactor(year) * rate;
    return { total, ownerOcc: 0, nonRes: total, residential: 0, ownerLoss: 0, nonResLoss: 0, corpLoss: 0, residentialLoss: 0, backfill: 0, backfillOwner: 0, backfillResidential: 0 };
  }
  const landGrowth = Math.pow(nominalGdp / LAND_REF_GDP, landGrowthElasticity);
  const ownerTaxable = ownerOccTaxable(exemption).taxable;
  const out = { total: 0, ownerOcc: 0, nonRes: 0, residential: 0, ownerLoss: 0, nonResLoss: 0, corpLoss: 0, residentialLoss: 0, ownerP0: 0 };
  for (const s of LAND_SECTORS) {
    const assessed = (s.exempt ? ownerTaxable : s.p0) * landGrowth;
    const factor = sectorPriceFactor(s, rate, { assessmentBasis, yieldOverride: groundRentYield });
    const revenue = Math.min(rate * assessed * factor, (groundRentYield ?? s.yield) * assessed);
    const loss = assessed * (1 - factor);
    out.total += revenue;
    if (s.exempt) { out.ownerOcc += revenue; out.ownerLoss += loss; out.ownerP0 += assessed; } else { out.nonRes += revenue; out.nonResLoss += loss; }
    if (s.residential) { out.residential += revenue; out.residentialLoss += loss; }
    if (!s.exempt && !s.vacant) out.corpLoss += loss * CORPORATE_SHARE_OF_BUSINESS_LAND;
  }
  // The local property-tax base on land falls by the capitalized loss (localities keep their rates).
  out.backfill = LOCAL_LAND_TAX_RATE * (out.ownerLoss + out.nonResLoss);
  out.backfillOwner = LOCAL_LAND_TAX_RATE * out.ownerLoss;
  out.backfillResidential = LOCAL_LAND_TAX_RATE * out.residentialLoss;
  return out;
}
// Total federal LVT revenue. The land base grows with nominal GDP raised to `landGrowthElasticity`
// (1.0 default). model='legacy' reproduces the old `nomGdp * 0.20 * landPremium * rate` constant.
export function lvtRevForFiscal(opts) {
  return lvtFiscalBreakdown(opts).total;
}
// Owner-occupied land per home in bracket i at LAND_SECTORS ownerOcc p0 ($).
export function ownerLandPerHome(i) {
  const sector = LAND_SECTORS.find(s => s.key === 'ownerOcc');
  const rawGross = HOME_LAND_BY_BRACKET.reduce((s, land, j) => s + land * HOMES_BY_BRACKET[j], 0);
  return HOME_LAND_BY_BRACKET[i] * sector.p0 / rawGross;
}
export const OWNER_OCC_P0 = LAND_SECTORS.find(s => s.key === 'ownerOcc').p0;

// Default-scenario prebate: base $5,000 plus the per-capita value of the revenue recovered
// by removing the homeowner exemption. The exact deficit-neutral figure is ~$6,122
// ($5,000 + $376B/335M); we round UP to a clean $6,250, a deliberate ~$43B/yr (≈$128/person)
// net increase beyond the exemption swap — small enough to remain approximately deficit-neutral.
export function redirectedPrebate({ rate = 0.10, ...opts } = {}) {
  return PREBATE_BASE + lvtRevenueExemptionComparison({ rate, ...opts }).prebatePerCapitaBump;
}
export const PREBATE_REDIRECTED = 6250; // clean round-up of the ~$6,122 deficit-neutral redirect
