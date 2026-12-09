// Inheritances and gifts taxed as the recipient's income (decided 2026-12-03): the income tax
// schedule, the 12.4% Social Security contribution and the health contribution apply to what an
// heir or gift recipient receives, with no lifetime exclusion. Spouses, tuition and medical bills
// paid directly, and the first $2,000 a year per recipient are exempt; gifts to entities the giver's
// family controls are the family's inheritance. Replaces the estate and gift tax.
// Sources: docs/health-research/2026-12-03-inheritance-charity.md.
import { accordSchedule, accordScheduleTax, SS_RATE } from '@/lib/income-tax';

const GDP_2021 = 23_745.8e9;
const GDP_2024 = 29_184e9;
const CPI_2020_TO_2024 = 313.689 / 258.811; // CPI-U annual averages [S]

// Inheritances received by heir economic income, 2020 (TPC via Batchelder 2020, Appendix Table 2)
// [S]: [class midpoint income, average current inheritance, share of inheritance dollars]. Economic
// income includes 1/5 of the inheritance, which is taken back out below. Top class midpoint [U].
const BY_HEIR_INCOME = [
  [5e3, 23802, 0.003], [15e3, 17442, 0.008], [25e3, 70285, 0.034], [35e3, 53172, 0.020],
  [45e3, 118392, 0.052], [62.5e3, 124894, 0.110], [87.5e3, 107992, 0.059], [150e3, 151840, 0.194],
  [350e3, 379737, 0.242], [750e3, 1009075, 0.109], [2.5e6, 2707537, 0.122], [10e6, 6893587, 0.022],
];
// Class bounds (2020 dollars) and tax units receiving, same table [S], for the per-household layer.
const CLASS_BOUNDS = [[0, 10e3], [10e3, 20e3], [20e3, 30e3], [30e3, 40e3], [40e3, 50e3], [50e3, 75e3], [75e3, 100e3], [100e3, 200e3], [200e3, 500e3], [500e3, 1e6], [1e6, 5e6], [5e6, 1e9]];
const UNITS_BY_HEIR_INCOME = [94215, 339638, 365792, 288649, 334711, 675873, 416450, 977820, 487794, 82610, 34511, 2465];

// Taxable base, share of GDP (2021 flows, Sabelhaus 2024, SCF; non-spousal by survey design) [S]:
// inheritances received $599.1B and gifts made $247.5B. Less, [U] Claude's estimates where no
// source splits the exemption: half of gifts under $5,000 ($24.9B) for the $2,000 floor, half of
// gifts to children 18-24 ($16.6B) for tuition and medical bills paid directly. Plus bequests to
// private foundations the family controls, $11.7-18.4B a year [D] (1995 IRS foundation shares of
// charitable bequests applied to 2024's $37.96B), midpoint, taxed at the top class's rate.
const INHERIT_GDP = 599.1e9 / GDP_2021;
const GIFT_GDP = (247.5e9 - 24.9e9 / 2 - 16.6e9 / 2) / GDP_2021;
const FOUNDATION_GDP = 15.05e9 / GDP_2024;
// Gifts by size (Sabelhaus 2024 Table 3, gifts made, 2021) [S]: [midpoint, $B]. Recipients'
// income before the gift is set at $79,000, the P50 group's [U].
const GIFTS_BY_SIZE = [[2.5e3, 24.9], [7.5e3, 29.7], [17.5e3, 57.8], [37.5e3, 35.7], [75e3, 23.1], [300e3, 38.7], [750e3, 12.9], [2e6, 49.5]];
const GIFT_RECIPIENT_INCOME = 79e3;
// Current-law estate and gift tax repealed: $29.46B in FY2025, 0.097% of GDP (Treasury) [S].
export const ESTATE_GIFT_TAX_GDP = 0.00097;
// Response of reported transfers to the tax (avoidance, lifetime spending, giving to independent
// charities): elasticity of the base to the net-of-tax share, 0.15 [U], in the range the estate-tax
// literature reports (not verified this session). Current law taxes most of these transfers at 0.
export const TRANSFER_ELASTICITY = 0.15;
// The estate pays the tax on its unrealized gains first and the heir is taxed on what remains
// (Canonical 4.13), so the transfer base falls by the tax at death and on gifts. realizationGdp: that
// tax as a share of GDP; the factor scales inheritanceTax's revenue.
export const TRANSFER_BASE_GDP = INHERIT_GDP + GIFT_GDP + FOUNDATION_GDP;
export const inheritanceNetOfRealization = realizationGdp => Math.max(0, 1 - realizationGdp / TRANSFER_BASE_GDP);

function scheduleOf(p) {
  return accordSchedule({ brackets: p.incomeTaxBrackets ?? undefined, lowRate: p.incomeTaxLow, highRate: p.incomeTaxHigh,
    threshold: p.incomeTaxThreshold, riseEnd: p.incomeTaxRiseEnd, riseShape: p.incomeTaxRiseShape, floorRate: p.incomeTaxFloorRate });
}
// Tax on receiving `x` on top of income `inc` (snapshot dollars), as a share of x.
function rateOn(sched, p, inc, x) {
  const health = p.healthSupplementOn ? p.healthContributionRate : 0;
  const it = accordScheduleTax(inc + x, 0, sched) - accordScheduleTax(inc, 0, sched);
  return Math.min(0.95, it / x + SS_RATE + health);
}
// Dollar-weighted average rate on inheritances, gifts and controlled-foundation gifts, after the
// response, and the revenue as a share of GDP.
export function inheritanceTax(p) {
  const sched = scheduleOf(p);
  const k = CPI_2020_TO_2024;
  const inhRate = BY_HEIR_INCOME.reduce((t, [mid, x, w]) => t + w * rateOn(sched, p, Math.max(0, mid - x / 5) * k, x * k), 0);
  const giftTot = GIFTS_BY_SIZE.reduce((t, g) => t + g[1], 0);
  const giftRate = GIFTS_BY_SIZE.reduce((t, [x, b]) => t + b / giftTot * rateOn(sched, p, GIFT_RECIPIENT_INCOME, x), 0);
  const topRate = rateOn(sched, p, BY_HEIR_INCOME.at(-1)[0] * k, BY_HEIR_INCOME.at(-1)[1] * k);
  const kept = r => Math.pow(1 - r, TRANSFER_ELASTICITY);
  const gdpShare = INHERIT_GDP * kept(inhRate) * inhRate + GIFT_GDP * kept(giftRate) * giftRate + FOUNDATION_GDP * kept(topRate) * topRate;
  return { inheritanceRate: inhRate, giftRate, gdpShare };
}
// Expected inheritance tax per tax filer by heir income (snapshot dollars a year), for the household
// layer: units receiving x average inheritance x rate, spread over every filer in the class.
// `filersBetween(lo, hi)` returns the number of filers with income in [lo, hi) (snapshot dollars).
export function inheritanceTaxPerFiler(p, income, filersBetween) {
  const sched = scheduleOf(p);
  const k = CPI_2020_TO_2024;
  let best = 0;
  for (let i = 0; i < BY_HEIR_INCOME.length; i++) if (Math.abs(Math.log(BY_HEIR_INCOME[i][0] * k / income)) < Math.abs(Math.log(BY_HEIR_INCOME[best][0] * k / income))) best = i;
  const [mid, x] = BY_HEIR_INCOME[best];
  const r = rateOn(sched, p, Math.max(0, mid - x / 5) * k, x * k);
  const [lo, hi] = CLASS_BOUNDS[best];
  return UNITS_BY_HEIR_INCOME[best] * x * k * r * Math.pow(1 - r, TRANSFER_ELASTICITY) / Math.max(1, filersBetween(lo * k, hi * k));
}
// Inheritance tax dollars a year by heir income class (snapshot dollars), with the class bounds, for
// allocating the tax by inheritance received (household measures): units receiving x average
// inheritance x rate after the response (Batchelder 2020, Appendix Table 2) [S/D].
export function inheritanceTaxByClass(p) {
  const sched = scheduleOf(p);
  const k = CPI_2020_TO_2024;
  return BY_HEIR_INCOME.map(([mid, x], i) => {
    const r = rateOn(sched, p, Math.max(0, mid - x / 5) * k, x * k);
    return { lo: CLASS_BOUNDS[i][0] * k, hi: CLASS_BOUNDS[i][1] * k, tax: UNITS_BY_HEIR_INCOME[i] * x * k * r * Math.pow(1 - r, TRANSFER_ELASTICITY) };
  });
}
