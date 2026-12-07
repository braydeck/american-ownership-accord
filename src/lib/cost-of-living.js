// Cost of living under the Accord: what the plan does to the prices people pay, by CPI category,
// against current law. Shared by the Cost of Living lab page and scripts/redteam-cost-of-living.mjs.
// Red-team workstream (docs/handoffs/red-team/), 2026-11-12. The fiscal engine has no price-level
// shift (priceLevel grows at inflationRate every year), so this module sits beside it: prices are
// measured relative to the engine's current-law price path, in percent.
//
// Price change of a CPI line in year y =
//   VAT and FAT pass-through on the line's taxed share
// + carbon price and pollution fee on the line's carbon content
// + real rent change from the engine's housing module (rent and owners' equivalent rent only)
// + the Healthcare Supplement's change in what households pay (medical lines only).
// Sources are tagged [S] sourced, [D] derived from sources, [U] unsourced assumption.
import { carbonDecayFactor, FINANCE_VA_GDP, FAT_HOUSEHOLD_SHARE, BASE_PARAMS } from '@/lib/fiscal-engine';
import { pollutionFeeReal } from '@/lib/rent-taxes';
import { costShareAbsorbed, workerPremiumPerFiler, nongroupPremiumPerFiler, oopPerFiler, clHealthIndex, healthCapFactor } from '@/lib/health';
import { BRACKETS } from '@/lib/brackets';
import { householdFlowsAt, bracketOf } from '@/lib/household-model';
import { CE_QUINTILES, CE_ROWS, CE_PRICED_TAX } from '@/lib/ce-spending';

// ─── Pass-through ────────────────────────────────────────────────────────────
// VAT: standard-rate changes pass through about fully in 17 euro-area countries, 1999-2013
// (Benedek, de Mooij, Keen & Wingender 2020, ITAX 27(4); IMF WP/15/214) [S]. Germany's 2007
// increase passed through 73% (Carare & Danninger, IMF WP/08/175) [S]. Increases pass through more
// than cuts (Benzarti, Carloni, Harju & Kosonen 2020, JPE 128(12)) [S].
export const VAT_PASS_THROUGH = { low: 0.73, central: 1.0 };
// Household financial services and insurance, $1.69T of PCE in 2025 (BEA, the engine's VAT-base
// comment) [S]. The FAT's revenue as a share of that spending is the price rise if it passes through.
const HH_FINANCE_GDP = 1.69e12 / 30.36e12;
export const fatPriceRate = vatRate => vatRate * FAT_HOUSEHOLD_SHARE * FINANCE_VA_GDP / HH_FINANCE_GDP;

// ─── Carbon ──────────────────────────────────────────────────────────────────
// Direct fuels: price rise = $/t × kg CO2 per unit / 2025 retail price. Full pass-through: state
// gasoline taxes pass through fully (Marion & Muehlegger 2011, JPubE 95) [S].
//   gasoline 8.49 kg/gal finished motor gasoline incl. ethanol (EIA CO2 coefficients, Sep 2024) [S],
//     $3.097/gal regular, 2025 (EIA EMM_EPMR_PTE_NUS_DPG) [S]
//   natural gas 54.81 kg/Mcf (EIA) [S], $15.34/Mcf residential, 2025 (EIA N3010US3) [S]
//   electricity 0.356 kg/kWh, 2024 generation (EIA State Electricity Profiles, US Table 1:
//     1,537 Mt / 4,309 TWh) [D], 17.23 ¢/kWh residential, 2025 (EIA Electric Power Monthly 5.3) [S]
//   fuel oil 10.19 kg/gal (EIA) [S]; no 2025 retail price pulled, so the Fremstad-Paul intensity below
const DIRECT_KG_PER_DOLLAR = {
  gasoline: 8.49 / 3.097,
  natgas: 54.81 / 15.34,
  electricity: 0.356 / 0.1723,
};
// Everything else: Fremstad & Paul (2019, Ecological Economics 163; PERI WP 434 Table 2), kg CO2 per
// 2013 dollar by CE category, including the carbon embodied in production [S]. Carried to 2025 dollars
// in two steps:
//   1. Tons per unit of real output: energy CO2 5,359 Mt in 2013 and 4,916 Mt in 2025 (EIA MER Table
//      11.1, Oct 2026) over real GDP $17,812.2B and $23,943.3B, chained 2017 dollars (BEA via FRED
//      GDPCA) [D], a factor of 0.682. Every category's real intensity is assumed to fall at this
//      economy-wide rate [U]: no category-level 2013-2025 series was sourced (USEEIO or EXIOBASE
//      time series would supply one).
//   2. Dollars: each line's own CPI-U price change, 2013 to 2025 annual averages (BLS series in
//      CPI_2013_2025, via FRED) [S]. Motor vehicle insurance, leased cars and rentals, and financial
//      services have no FRED series, so they take CPI-U all items (CUUR0000SA0, 232.957 -> 321.943) [D].
//   Fuel oil is a direct fuel: its carbon per gallon does not change, so only step 2 applies [D].
// Before 2026-11-30 both steps used the GDP deflator (one factor, 0.502, for every line).
const REAL_INTENSITY_2013_TO_2025 = (4916 / 5359) / (23943.305 / 17812.167);
const CPI_ALL_ITEMS = [232.957, 321.943];
const CPI_2013_2025 = {
  foodHome: [233.869, 313.266], foodAway: [243.069, 382.378], alcohol: [234.623, 295.641], // SAF11, SEFV, SAF116
  rent: [267.725, 434.889], oer: [270.685, 427.633], lodging: [142.439, 186.674], tenantIns: [135.372, 165.684], // SEHA, SEHC, SEHB, SEHD
  fuelOil: [332.022, 361.741], water: [197.646, 316.943], furnishings: [124.765, 151.690], // SEHE, SEHG, SAH3
  apparel: [127.411, 131.311], newVehicles: [145.783, 178.462], usedVehicles: [149.887, 184.931], // SAA, SETA01, SETA02
  vehicleParts: [(0.349 * 146.422 + 1.039 * 261.641) / 1.388, (0.349 * 184.705 + 1.039 * 431.435) / 1.388], // SETC, SETD by weight
  airfare: [312.709, 256.118], transit: [278.851, 258.756], medCommodities: [335.109, 416.730], // SETG01, SETG, SAM1
  recreation: [115.266, 141.085], education: [224.521, 309.644], communication: [82.613, 73.031], // SAR, SAE1, SAE2
  tobacco: [55.289, 103.503], personalCare: [214.979, 290.831], personalServices: [381.912, 578.842], // SEGA, SAG1, SEGD
};
const priceRatio = line => { const [p13, p25] = CPI_2013_2025[line] ?? CPI_ALL_ITEMS; return p25 / p13; };
const FP = { airfare: 1.00, alcohol: 0.33, education: 0.24, autoIns: 0.05, autos: 0.73, books: 0.22,
  charity: 0.19, clothes: 0.22, foodHome: 0.39, foodAway: 0.24, furnishings: 0.71, health: 0.22,
  healthBeauty: 0.52, heatingFuel: 2.75, hhSupplies: 0.36, massTransit: 0.94, carServices: 0.23,
  otherRentals: 0.06, otherRec: 0.25, recSports: 0.70, telephone: 0.18, tenantDwell: 0.05,
  tobacco: 0.36, toiletry: 0.38, water: 0.38, business: 0.11 };
const fpKg = (k, line, real = REAL_INTENSITY_2013_TO_2025) => FP[k] * real / priceRatio(line);
// Pollution fee (engine, rent-taxes.js) on power-plant and industrial SO2, NOx and PM2.5. Sector split
// of its $199.9B damage base, rebuilt from the same inputs (EPA Air Pollutant Emissions Trends, Tier 1,
// 2025, released 4 Sep 2026; EPA BenMAP sector benefit-per-ton, 2025, 2016$, 2% discount, Turner et al.
// 2015 mortality): electric utilities $58.26B (79.5 kt PM2.5 x $113,000 + 755.9 kt SO2 x $57,000 +
// 801.6 kt NOx x $7,710), industrial boilers $60.83B, other industrial processes at cement-kiln values
// $47.84B, metals at EAF and integrated iron and steel values $14.90B, oil and gas $13.35B, chemicals
// $4.72B; the six sum to $199.90B [D]. Electric utilities are 29.1% of the fee.
//   Electricity: the utility share per kWh of 2024 generation (4,309 TWh, above) [D].
//   Embodied-carbon lines: the rest of the fee in proportion to carbon cost [U]. With embodied carbon
//     at the national power/non-power mix this equals spreading the whole fee per ton, as before; a
//     category-level allocation needs BEA use tables (or Muller, Mendelsohn & Nordhaus 2011 damages by
//     industry), not built.
//   Fuels households burn directly (gasoline, piped gas, fuel oil) do not pay it. Oil and gas
//     production and refining (6.7% of the fee) raise those fuels' prices a little; not counted.
const POLLUTION_EGU_SHARE = 58.26 / 199.90;
const GENERATION_KWH = 4309e9;
const pollutionElectricity = yr => POLLUTION_EGU_SHARE * pollutionFeeReal(yr) / GENERATION_KWH / 0.1723;
// The intensities above are before the carbon price. The engine cuts taxed tons by rate/330 of the
// 5 Gt base (carbonRevenueAtRate), a straight-line abatement response. With that response, each unit
// of pre-price carbon costs the buyer the price on the tons left, rate x (1 - a), plus the cost of
// abating the rest, rate x a / 2 (the average of a marginal cost rising from 0 to the price) [D].
// Before 2026-11-30 the module charged the full price on pre-price tons, so households paid $558B in
// Year 1 against $477B of engine carbon and pollution revenue (FINDINGS 1.12).
// Fuels households burn directly (gasoline, piped gas, fuel oil) keep their carbon per unit, so each
// gallon or Mcf pays the full price; their tons fall because people buy less, not through abatement.
// Pollution fee on embodied lines: the whole fee per ton of carbon still emitted, on the line's tons
// still emitted; the tons-left factor cancels, leaving each line's share of the 5 Gt base.
const ENGINE_BASE_TONS = 5e9;
const abatedShare = rate => Math.min(1, rate / 330);
export const carbonPriceFactor = rate => 1 - abatedShare(rate) / 2;
const pollutionPerBaseTon = yr => pollutionFeeReal(yr) / ENGINE_BASE_TONS;

// ─── Healthcare Supplement ───────────────────────────────────────────────────
// Share of package out-of-pocket spending (hospital, physician, other professional, prescription
// drugs) incurred under 65: 2024 OOP by service (CMS NHE Table 4) × 2020 under-65 shares (CMS age
// Table 12), as in health.js HEALTH_2024.oopUnder65Package [D].
const OOP_UNDER65_SHARE = (40.6 * 0.817 + 94.3 * 0.724 + 44.8 * 0.806 + 55.0 * 0.670) / (40.6 + 94.3 + 44.8 + 55.0);
// Share of the CPI health insurance index on under-65 coverage the Fund replaces: consumer units with a
// reference person under 65 make 63.8% of aggregate health insurance spending (BLS CE 2025, Table 1300,
// shares of aggregate expenditures by age: 65 and older 36.2%) [S]. Medicare premiums and Medigap stay.
// Cross-check by product (CE 2025, Table 2500): Medicare payments $1,021.84, Part D $60.57 and Medicare
// supplements $349.75 are 33.2% of $4,310.30 per consumer unit.
const PREMIUM_UNDER65_SHARE = 1 - 0.362;
// Official CPI (opts.officialCpi): BLS prices medical care at the total reimbursement to the provider
// (patient plus insurer, Medicare counted, Medicaid out of scope), and weights it by consumers' own
// spending ("Measuring Price Change in the CPI: Medical care", BLS, modified 3 Nov 2026) [S]. Moving a
// copay or a premium from the household to the Fund changes the weights at the next weight update, not
// the measured price. The health insurance index prices insurers' retained earnings (NAIC filings, 2-year
// moving average; "Improvements to the CPI Health Insurance Index", BLS) [S], so plans leaving the market
// are an exit, not a price cut. Japan's CPI, which prices what households pay, fell 0.6 points when
// preschool became free in October 2019 (Statistics Bureau of Japan, Column 2, 2015-base CPI,
// stat.go.jp/data/cpi/2015/pdf/tsuikaz201910.pdf) [S]; the US CPI has no such step. The cost-of-living view (default) counts the Supplement's savings.

// BLS keeps only insurers' retained earnings in the health insurance index and moves the part of
// premiums that pays claims into the medical services weights ("Measuring Price Change in the CPI:
// Medical care") [S]. Split of medical care services (6.935, less health insurance 0.890) between that
// premium-paid part and out-of-pocket care, from CE 2025 Table 1101 means across the five fifths
// (CE_ROWS 'health': health insurance $4,314, medical services $1,261 per consumer unit) [D]:
// premium-paid 4.48 of 6.045, out-of-pocket 1.57. Claims paid through premiums on drugs sit in medical
// care commodities and are left there, VAT-taxed, with no Supplement saving [U].
const MED_CARE_SERVICES_W = 6.935, HEALTH_INS_RETAINED_W = 0.890;
const MED_SERVICES_W = MED_CARE_SERVICES_W - HEALTH_INS_RETAINED_W;
const CE_HEALTH_INS = [2600, 3466, 4177, 5027, 6301], CE_MED_SERVICES = [805, 836, 1017, 1444, 2204];
const ceMean = xs => xs.reduce((s, x, i) => s + x * CE_QUINTILES[i].cus, 0) / CE_QUINTILES.reduce((s, q) => s + q.cus, 0);
const MED_SERVICES_PREMIUM_SHARE = (MED_CARE_SERVICES_W * ceMean(CE_HEALTH_INS) / (ceMean(CE_HEALTH_INS) + ceMean(CE_MED_SERVICES)) - HEALTH_INS_RETAINED_W) / MED_SERVICES_W;

// ─── CPI-U lines ─────────────────────────────────────────────────────────────
// Relative importance, CPI-U, December 2025 (BLS, "Relative importance of components in the Consumer
// Price Indexes", 2024 weights) [S]. `tax`: 'vat' (VAT base), 'fat' (financial services and insurance,
// taxed by the FAT), 'none' (rents, government fees), 'health'. `kg`: kg CO2 per 2025 dollar.
export const CPI_GROUPS = [
  { key: 'food', label: 'Food and beverages' },
  { key: 'housing', label: 'Housing' },
  { key: 'apparel', label: 'Apparel' },
  { key: 'transport', label: 'Transportation' },
  { key: 'medical', label: 'Medical care' },
  { key: 'recreation', label: 'Recreation' },
  { key: 'educomm', label: 'Education and communication' },
  { key: 'other', label: 'Other goods and services' },
];
export const CPI_LINES = [
  { key: 'foodHome', group: 'food', label: 'Food at home', w: 8.325, tax: 'vat', kg: fpKg('foodHome', 'foodHome') },
  { key: 'foodAway', group: 'food', label: 'Food away from home', w: 5.373, tax: 'vat', kg: fpKg('foodAway', 'foodAway') },
  { key: 'alcohol', group: 'food', label: 'Alcoholic beverages', w: 0.840, tax: 'vat', kg: fpKg('alcohol', 'alcohol') },
  { key: 'rent', group: 'housing', label: 'Rent of primary residence', w: 7.840, tax: 'none', kg: fpKg('tenantDwell', 'rent'), rent: true },
  { key: 'oer', group: 'housing', label: "Owners' equivalent rent", w: 26.204, tax: 'none', kg: fpKg('tenantDwell', 'oer'), rent: true },
  { key: 'lodging', group: 'housing', label: 'Lodging away from home', w: 1.289, tax: 'vat', kg: fpKg('otherRentals', 'lodging') },
  { key: 'tenantIns', group: 'housing', label: "Tenants' and household insurance", w: 0.292, tax: 'fat', kg: fpKg('autoIns', 'tenantIns') },
  { key: 'electricity', group: 'housing', label: 'Electricity', w: 2.489, tax: 'vat', kg: DIRECT_KG_PER_DOLLAR.electricity, egu: true },
  { key: 'natgas', group: 'housing', label: 'Utility (piped) gas', w: 0.773, tax: 'vat', kg: DIRECT_KG_PER_DOLLAR.natgas, direct: true },
  { key: 'fuelOil', group: 'housing', label: 'Fuel oil and other fuels', w: 0.140, tax: 'vat', kg: fpKg('heatingFuel', 'fuelOil', 1), direct: true },
  { key: 'water', group: 'housing', label: 'Water, sewer and trash', w: 1.144, tax: 'vat', kg: fpKg('water', 'water') },
  { key: 'furnishings', group: 'housing', label: 'Household furnishings and operations', w: 4.298, tax: 'vat', kg: fpKg('furnishings', 'furnishings') },
  { key: 'apparel', group: 'apparel', label: 'Apparel', w: 2.368, tax: 'vat', kg: fpKg('clothes', 'apparel') },
  { key: 'newVehicles', group: 'transport', label: 'New vehicles', w: 3.838, tax: 'vat', kg: fpKg('autos', 'newVehicles') },
  { key: 'usedVehicles', group: 'transport', label: 'Used cars and trucks', w: 2.759, tax: 'vat', kg: fpKg('autos', 'usedVehicles') },
  { key: 'motorFuel', group: 'transport', label: 'Motor fuel', w: 2.981, tax: 'vat', kg: DIRECT_KG_PER_DOLLAR.gasoline, direct: true },
  { key: 'vehicleParts', group: 'transport', label: 'Parts, maintenance and repair', w: 0.349 + 1.039, tax: 'vat', kg: fpKg('carServices', 'vehicleParts') },
  { key: 'vehicleIns', group: 'transport', label: 'Motor vehicle insurance', w: 2.754, tax: 'fat', kg: fpKg('autoIns', 'vehicleIns') },
  { key: 'vehicleFees', group: 'transport', label: 'Motor vehicle fees', w: 0.505, tax: 'none', kg: 0 },
  { key: 'otherPrivate', group: 'transport', label: 'Leased cars and rentals', w: 14.832 - 14.225, tax: 'vat', kg: fpKg('autos', 'otherPrivate') },
  { key: 'airfare', group: 'transport', label: 'Airline fares', w: 0.881, tax: 'vat', kg: fpKg('airfare', 'airfare') },
  { key: 'transit', group: 'transport', label: 'Other public transportation', w: 1.485 - 0.881, tax: 'vat', kg: fpKg('massTransit', 'transit') },
  { key: 'medCommodities', group: 'medical', label: 'Medical care commodities', w: 1.489, tax: 'vat', kg: fpKg('health', 'medCommodities') },
  { key: 'medServicesOop', group: 'medical', label: 'Medical care services, paid out of pocket', w: MED_SERVICES_W * (1 - MED_SERVICES_PREMIUM_SHARE), tax: 'health', kg: 0, health: 'oop' },
  { key: 'medServicesPremium', group: 'medical', label: 'Medical care services, paid by premiums', w: MED_SERVICES_W * MED_SERVICES_PREMIUM_SHARE, tax: 'health', kg: 0, health: 'premium' },
  { key: 'healthIns', group: 'medical', label: 'Health insurance', w: 0.890, tax: 'health', kg: 0, health: 'premium' },
  { key: 'recreation', group: 'recreation', label: 'Recreation', w: 5.137, tax: 'vat', kg: fpKg('recSports', 'recreation') },
  { key: 'education', group: 'educomm', label: 'Education', w: 2.602, tax: 'vat', kg: fpKg('education', 'education') },
  { key: 'communication', group: 'educomm', label: 'Communication', w: 3.244, tax: 'vat', kg: fpKg('telephone', 'communication') },
  { key: 'tobacco', group: 'other', label: 'Tobacco', w: 0.445, tax: 'vat', kg: fpKg('tobacco', 'tobacco') },
  { key: 'personalCare', group: 'other', label: 'Personal care products and services', w: 2.456 - 0.922, tax: 'vat', kg: fpKg('toiletry', 'personalCare') },
  { key: 'personalServices', group: 'other', label: 'Miscellaneous personal services', w: 0.922 - 0.236, tax: 'vat', kg: fpKg('business', 'personalServices') },
  { key: 'finServices', group: 'other', label: 'Financial services', w: 0.236, tax: 'fat', kg: fpKg('business', 'finServices') },
];

for (const [, , priced] of CE_ROWS) {
  const line = CPI_LINES.find(l => l.key === priced);
  if (line && line.tax !== CE_PRICED_TAX[priced]) throw new Error(`ce-spending.js tax type for ${priced} does not match CPI_LINES`);
}

// Price change of one CPI line in year y, as a fraction, split by source.
// opts: passThrough (VAT and FAT), rentGap (real rents vs current law), officialCpi.
// officialCpi: the BLS treatment of the Supplement (no measured price change; see PREMIUM_UNDER65_SHARE).
export function linePriceChange(line, y, fx, { passThrough = VAT_PASS_THROUGH.central, rentGap = 0, officialCpi = false } = {}) {
  const vat = line.tax === 'vat' ? fx.vatRate * passThrough
    : line.tax === 'fat' && fx.fatOn !== false ? fatPriceRate(fx.vatRate) * passThrough : 0;
  const pollution = fx.pollutionFeeOn && !line.direct;
  const carbon = line.kg / 1000 * fx.carbonRate * (line.direct ? 1 : carbonPriceFactor(fx.carbonRate)) * carbonDecayFactor(y)
    + (pollution && !line.egu ? line.kg / 1000 * pollutionPerBaseTon(y) : 0)
    + (pollution && line.egu ? pollutionElectricity(y) : 0);
  const housing = line.rent ? rentGap : 0;
  const health = !fx.healthSupplementOn || y < 1 || officialCpi ? 0
    : line.health === 'oop' ? -costShareAbsorbed(fx) * OOP_UNDER65_SHARE
    : line.health === 'premium' ? -PREMIUM_UNDER65_SHARE : 0;
  return { vat, carbon, housing, health, total: vat + carbon + housing + health };
}

const rentGapAt = (fx, y) => fx.hh?.[Math.min(Math.max(0, Math.round(y)), fx.hh.length - 1)]?.rentGap ?? 0;

// CPI-U all items and by major group: weighted price change vs current law in year y.
export function cpiChange(fx, y, opts = {}) {
  const rentGap = opts.rentGap ?? rentGapAt(fx, y);
  const lines = CPI_LINES.map(l => ({ ...l, ...linePriceChange(l, y, fx, { ...opts, rentGap }) }));
  const W = lines.reduce((s, l) => s + l.w, 0);
  const parts = ['vat', 'carbon', 'housing', 'health', 'total'];
  const agg = ls => {
    const w = ls.reduce((s, l) => s + l.w, 0);
    return Object.fromEntries([['w', w], ...parts.map(p => [p, ls.reduce((s, l) => s + l.w * l[p], 0) / w])]);
  };
  const groups = CPI_GROUPS.map(g => ({ ...g, ...agg(lines.filter(l => l.group === g.key)) }));
  // Contribution of each source to the all-items change, in index points per 100.
  const all = agg(lines);
  return { all, groups, lines, totalWeight: W };
}

// ─── Households by income quintile ───────────────────────────────────────────
// Data in src/lib/ce-spending.js (BLS CE 2025, Table 1101), re-exported here.
export { CE_QUINTILES, CE_ROWS, CE_PRICED_TAX };
export const CE_BASKET_LABELS = {
  foodHome: 'Food at home', foodAway: 'Food away', alcohol: 'Alcohol', rent: 'Rent', owned: 'Owned home costs',
  lodging: 'Lodging away', electricity: 'Electricity', natgas: 'Natural gas', fuelOil: 'Fuel oil',
  communication: 'Phone and internet', water: 'Water and trash', furnishings: 'Household goods and services',
  apparel: 'Apparel', vehicles: 'Vehicle purchases', motorFuel: 'Gasoline', vehicleOther: 'Vehicle upkeep and fees',
  vehicleIns: 'Vehicle insurance', transit: 'Public transport and airfare', health: 'Health premiums and care',
  medSupplies: 'Medical supplies', recreation: 'Recreation and reading', personalCare: 'Personal care',
  education: 'Education', tobacco: 'Tobacco', misc: 'Other services',
};

// What the Supplement removes from a household's health spending (premiums and the absorbed share of
// out-of-pocket costs), Year-0 dollars, from the same health.js layer the household pages use.
function healthSavings(income, persons, y, fx) {
  if (!fx.healthSupplementOn || y < 1) return 0;
  const bi = bracketOf(income), size = persons / BRACKETS[bi].hhSz;
  const w = fx.hh?.[Math.min(y, fx.hh.length - 1)]?.gdpPerCapIdx ?? 1;
  const grow = w * clHealthIndex(y) / clHealthIndex(0);
  const capped = 1 - fx.healthCapScope * (1 - healthCapFactor(y, fx));
  return (workerPremiumPerFiler(bi) + nongroupPremiumPerFiler(bi) + oopPerFiler(bi) * costShareAbsorbed(fx)) * grow * capped * size;
}

// One quintile in year y: the basket's price change by line, the dollar cost of those price changes
// on the current-law basket (Year-0 dollars), and the Accord's cash flows from householdFlowsAt.
export function quintileCostOfLiving(q, y, fx, opts = {}) {
  const qi = CE_QUINTILES.indexOf(q);
  const rentGap = opts.rentGap ?? rentGapAt(fx, y);
  const byKey = Object.fromEntries(CPI_LINES.map(l => [l.key, l]));
  const healthSpend = CE_ROWS.find(r => r[0] === 'health')[1][qi];
  const savings = healthSavings(q.income, q.persons, y, fx);
  const rows = CE_ROWS.map(([key, means, priced]) => {
    const spend = means[qi];
    let ch;
    if (priced === 'owned') ch = { vat: 0, carbon: 0, housing: 0, health: 0 };
    else if (priced === 'health') {
      const h = -Math.min(spend, savings) / spend;
      ch = { vat: 0, carbon: 0, housing: 0, health: h };
    } else ch = linePriceChange(byKey[priced], y, fx, { ...opts, rentGap });
    const total = ch.vat + ch.carbon + ch.housing + ch.health;
    return { key, label: CE_BASKET_LABELS[key], spend, ...ch, total, cost: spend * total };
  });
  const spend = rows.reduce((s, r) => s + r.spend, 0);
  const sum = p => rows.reduce((s, r) => s + r.spend * r[p], 0);
  const flows = householdFlowsAt({ income: q.income, hhSz: q.persons }, y, fx);
  return {
    ...q, year: y, rows, spend,
    priceChange: sum('total') / spend,
    parts: { vat: sum('vat') / spend, carbon: sum('carbon') / spend, housing: sum('housing') / spend, health: sum('health') / spend },
    cost: { vat: sum('vat'), carbon: sum('carbon'), housing: sum('housing'), health: sum('health'), total: sum('total') },
    healthSavingsUncapped: savings, healthSpend,
    flows,
  };
}

export const DEFAULT_FX = BASE_PARAMS;
