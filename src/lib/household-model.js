// Household persona model shared by Household Impact, Inequality and the About page: income
// layers, net-worth layers, effective tax rates, and the cash-flow decomposition for the 13
// demographic personas. Values are in Year-0 real dollars. The AMCF deposit path, ownership
// paths and assigned revenue come from the shared fiscal engine through `fx`
// (see use-fiscal-params.js); FISCAL_DEFAULTS is the engine default.
// Design decisions: docs/engine-spec-2026-10-07.md.
import { BRACKETS, CARBON_TONS } from '@/lib/brackets';
import { inheritanceTaxPerFiler, inheritanceNetOfRealization } from '@/lib/inheritance';
import { realizationGdpFor } from '@/lib/top-end';
import { RETIREMENT_TAX_SHARE } from '@/lib/retirement';
import { keptShare as programKept, keptWeighted, personaMix } from '@/lib/program-phase';
import { lvtNetIncidenceArray, lvtIncidenceByBracket, PREBATE_BASE, PREBATE_REDIRECTED, EXEMPTION_AMOUNT, OWNER_OCC_P0, ownerLandPerHome, OWNER_FAMILIES_BY_BRACKET, BRACKET_INCOME, RENT_INCOME_SHARE } from '@/lib/land';
import { STRUCTURE_BY_BRACKET, OWNER65_SHARE, OWNER65_LAND_SHARE, DEFERRAL_TAKEUP, rentalPassThroughAt, BUSINESS_SPLIT, STRUCTURE_CAP_SHARE, STRUCTURE_CAP_DECAY, STRUCTURE_DISCOUNT, OWNER_BUILDING_TAX_RATE, buildingShiftAt } from '@/lib/land-credit';
import { DEMOS, DEMO_KEYS, POP, PROG_LOST, CL_TAX_CREDITS, AMCF_LIQ_BASE } from '@/lib/demographics';
import { clIncomeTax, clIncomeTaxMix, filingStatus, accordSchedule, accordScheduleTax, earnersPerFiler, SS_CAP_SNAPSHOT, SS_RATE, ssCapitalBelowCapBase, WAGE_SHARE, MARKET_CAPITAL_SHARE } from '@/lib/income-tax';
import { consumptionTaxCoverage, BASE_PARAMS, carbonDividendPerCapita, carbonDecayFactor, carbonRevenueAtRate, realGrantSeries, householdFiscalSeries } from '@/lib/fiscal-engine';
import { pollutionFeeReal } from '@/lib/rent-taxes';
import { CE_QUINTILES, CE_ROWS, CE_PRICED_TAX } from '@/lib/ce-spending';
import { psuDividendPerFiler, wefBalancePerFiler, wefAccrualPerFiler, sectoralBalancePerFiler, extraGrantsPerFiler } from '@/lib/worker-equity';
import { MEDICARE_TERMS_PER_ENROLLEE, costShareAbsorbed, healthExemptFor, clHealthIndex, healthCapFactor, convertedWagePerFiler, workerPremiumPerFiler, oopPerFiler, nongroupPremiumPerFiler, coverageValuePerFiler, FICA_RATE, oopForFamily, MEDICAID_OOP_RATIO, COVERAGE_VALUE_PER_PERSON } from '@/lib/health';
import { programsLostAt, marketplaceNetPremiumAt } from '@/lib/current-law-benefits';

export const BASE_ONLY = new Set(['BASE']);

// Demo → bracket index mapping (0–14, matching BRACKETS)
export const DEMO_BRACKET = {
  B10:1, P10:3, P20:4, P30:4, P40:5, P50:6, P60:6, P70:7, P80:8, T10:9, T1:11, BILL:14, ELON:14,
};

export const FISCAL_DEFAULTS = {
  ...BASE_PARAMS,
  grants: realGrantSeries(BASE_PARAMS),
  hh: householdFiscalSeries(BASE_PARAMS),
};
const hhAt = (fx, y) => fx.hh[Math.min(Math.max(0, Math.round(y)), fx.hh.length - 1)];
// Macro core indices for year y (src/lib/macro/household-core.js), or undefined with the core off.
// With the core on, persona wages, capital income, equity values and the returns on saved flows come
// from the core; with it off every function below runs exactly as before.
const coreAt = (fx, y) => fx?.hh ? hhAt(fx, y).core : undefined;
// The core's Accord path applies when the tax reform is on (its corporate tax repeal, Growth Tax and
// Equity Excise drive the core); otherwise current law's.
const corePath = P => P.has('TAX') ? 'A' : 'C';

// ─── LVT INCIDENCE (residential owner/renter split) ─────────────────────────
// Per-filer net LVT = homeowner LVT − renter rent relief on the household's primary residence.
// Non-residential land LVT is assigned separately by business and financial holdings
// (assignedRentTax below).
// Net owner-occupied LVT per dollar of owner-occupied land (engine series), so homeowners pay what
// the budget collects; null keeps the per-home formula (used with the homeowner exemption).
const ownerPerP0At = (fx, y, exemption = 0, scale = 1) => {
  const v = hhAt(fx, y).ownerLvtNet;
  return exemption === 0 && v != null ? scale * v / OWNER_OCC_P0 : null;
};
// Homeownership by persona: SCF 2022 and 2025 owner share (HOUSECL = 1) by family-income decile,
// weighted, average of the two waves (docs/lvt-research/data/2026-12-04/scf20{22,25}/SCFP20*.csv;
// scratchpad scf_own.py) [D from S]. T10 is the top decile; T1 and above are set at 95% [U].
// Replaces the bracket `own` rates (filer-based), which ran 6-20 points high from B10 to P50.
export const PERSONA_OWN = { B10: 0.385, P10: 0.435, P20: 0.47, P30: 0.55, P40: 0.63, P50: 0.695, P60: 0.78, P70: 0.85, P80: 0.87, T10: 0.915, T1: 0.95, BILL: 0.95, ELON: 0.95 };
const ownOf = k => PERSONA_OWN[k] ?? BRACKETS[DEMO_BRACKET[k]].own;
// Each persona stands for its whole income group at one bracket's land per home.
// That misses the spread of land within the top groups: B10-P80 hold $9.7T (SCF families under
// $200K: $8.2T), T10 and T1 only $4.3T against $8.4T for SCF families above $200K, and the personas
// together $14.1T of the $16.7T. The shortfall is put on T10 and T1, scaling their land, so the
// personas pay what the budget collects (2026-12-04) [D]. Families at a given income are not scaled.
const TOP_LAND_PERSONAS = ['T10', 'T1'];
const PERSONA_LAND_SCALE = (() => {
  const land = k => POP[k] * 133e6 * ownOf(k) * ownerLandPerHome(DEMO_BRACKET[k]);
  const top = TOP_LAND_PERSONAS.reduce((s, k) => s + land(k), 0);
  const rest = DEMO_KEYS.filter(k => !TOP_LAND_PERSONAS.includes(k)).reduce((s, k) => s + land(k), 0);
  const topScale = top > 0 ? Math.max(1, (OWNER_OCC_P0 - rest) / top) : 1;
  return Object.fromEntries(DEMO_KEYS.map(k => [k, TOP_LAND_PERSONAS.includes(k) ? topScale : 1]));
})();
// ─── LAND-TAX CREDIT AND DEFERRAL (land-credit.js) ───────────────────────────
// Owner-occupied structure value over SCF owner families, and persona-weighted renter rent, so the
// relief the engine books per sector reaches households in full.
const OWNER_STRUCTURE_TOTAL = OWNER_FAMILIES_BY_BRACKET.reduce((s, n, i) => s + n * STRUCTURE_BY_BRACKET[i], 0);
const personaRent = k => DEMOS[k].income * RENT_INCOME_SHARE;
const RENTER_RENT_TOTAL = DEMO_KEYS.reduce((s, k) => s + POP[k] * 133e6 * (1 - ownOf(k)) * personaRent(k), 0);
const PERSONA_STRUCTURE_SCALE = (() => {
  const st = k => POP[k] * 133e6 * ownOf(k) * STRUCTURE_BY_BRACKET[DEMO_BRACKET[k]];
  const top = TOP_LAND_PERSONAS.reduce((s, k) => s + st(k), 0);
  const rest = DEMO_KEYS.filter(k => !TOP_LAND_PERSONAS.includes(k)).reduce((s, k) => s + st(k), 0);
  const topScale = top > 0 ? Math.max(1, (OWNER_STRUCTURE_TOTAL - rest) / top) : 1;
  return Object.fromEntries(DEMO_KEYS.map(k => [k, TOP_LAND_PERSONAS.includes(k) ? topScale : 1]));
})();
// Yearly building-tax relief for one owner household with this structure value, and for one renter
// household paying this rent (tenants' share of the rental cut).
const ownerBuildingReliefAt = (fx, y, structure) => structure * (hhAt(fx, y).ownerBuildingRelief ?? 0) / OWNER_STRUCTURE_TOTAL;
const renterBuildingReliefAt = (fx, y, rent) => rent * rentalPassThroughAt(y) * (hhAt(fx, y).rentalBuildingRelief ?? 0) / RENTER_RENT_TOTAL;
// Customers' and workers' shares of the business building-tax cut, per household, by consumption
// and by wages (persona-weighted totals); owners' share goes by holdings (assignedRentTax).
const personaConsumption = k => consumptionRatio(DEMOS[k].income) * DEMOS[k].income;
const personaWages = k => WAGE_SHARE[DEMO_BRACKET[k]] * DEMOS[k].income;
const totalOver = f => DEMO_KEYS.reduce((s, k) => s + POP[k] * 133e6 * f(k), 0);
let CONSUMPTION_TOTAL = null, WAGES_TOTAL = null;
const businessReliefFor = (fx, y, consumption, wages) => {
  CONSUMPTION_TOTAL ??= totalOver(personaConsumption); WAGES_TOTAL ??= totalOver(personaWages);
  const b = hhAt(fx, y).businessBuildingRelief ?? 0;
  return b * (BUSINESS_SPLIT.customers * consumption / CONSUMPTION_TOTAL + BUSINESS_SPLIT.workers * wages / WAGES_TOTAL);
};
// Share of a persona's owner LVT deferred: the engine's deferred share, scaled by how many of the
// persona's owners are 65+ against the national 65+ share of owner-occupied land.
const deferredFracOf = (k, fx, y) => (hhAt(fx, y).deferredShare ?? 0) * (OWNER65_SHARE[k] ?? OWNER65_LAND_SHARE) / OWNER65_LAND_SHARE;
// Owner LVT per owner household of persona k (before deferral).
const ownerLvtOf = (k, y, fx) => lvtIncidenceByBracket({ rate: fx.lvtRate, exemption: 0, year: y, rentGap: hhAt(fx, y).rentGap ?? null,
  ownerPerP0: ownerPerP0At(fx, y, 0, PERSONA_LAND_SCALE[k]) })[DEMO_BRACKET[k]].ownerLvt;
// Net worth effects of the credit and deferral for persona k in year y (2024 $): the rise in
// existing home values from the building-tax cut (capitalized share, eroding as new building
// responds) less the deferral lien outstanding.
// The rise in existing home values alone, before the deferral lien (the homeowner credit's Year-1
// balance is the land loss net of this gain; scripts/measures/homeowner-credit-cells.mjs).
export function landCreditGain(k, y, fx = FISCAL_DEFAULTS) {
  const h = hhAt(fx, y), own = ownOf(k);
  const structure = PERSONA_STRUCTURE_SCALE[k] * STRUCTURE_BY_BRACKET[DEMO_BRACKET[k]] * (h.gdpPerCapIdx ?? 1);
  return own * structure * OWNER_BUILDING_TAX_RATE * buildingShiftAt(fx, y) / STRUCTURE_DISCOUNT * STRUCTURE_CAP_SHARE * Math.pow(1 - STRUCTURE_CAP_DECAY, Math.max(0, y - 1));
}
export function landCreditNetWorth(k, y, fx = FISCAL_DEFAULTS) {
  const h = hhAt(fx, y), own = ownOf(k);
  const gain = landCreditGain(k, y, fx);
  const lien = (h.lienPerDeferred ?? 0) > 0 ? own * ownerLvtOf(k, y, fx) * deferredFracOf(k, fx, y) * h.lienPerDeferred : 0;
  return gain - lien;
}

// Capitalized land-value loss for a household in year y (2024 $): its home's land (owner share of
// the bracket) plus its holdings' share of non-owner-occupied land held by US households (decided
// 2026-12-04). Market values stay below current law for as long as the tax lasts.
export function homeLandLoss(k, y, fx = FISCAL_DEFAULTS) {
  const h = hhAt(fx, y);
  return PERSONA_LAND_SCALE[k] * ownOf(k) * ownerLandPerHome(DEMO_BRACKET[k]) * (h.ownerLandLoss ?? 0) / OWNER_OCC_P0;
}
export function landValueLoss(k, y, fx = FISCAL_DEFAULTS) {
  const h = hhAt(fx, y);
  if (!h.ownerLandLoss && !h.nonResLandLoss) return 0;
  return homeLandLoss(k, y, fx) + assignedByHoldings(k, y, fx, h.nonResLandLoss ?? 0);
}
export function lvtNetBr(k, y, P, fx = FISCAL_DEFAULTS) {
  const exemption = P.has('LVT_EX') ? EXEMPTION_AMOUNT : 0;
  const li = lvtIncidenceByBracket({ rate: fx.lvtRate, exemption, year: y, rentGap: hhAt(fx, y).rentGap ?? null, ownerPerP0: ownerPerP0At(fx, y, exemption, PERSONA_LAND_SCALE[k]) })[DEMO_BRACKET[k]];
  const own = ownOf(k);
  if (exemption !== 0) return Math.round(own * li.ownerLvt - (1 - own) * li.renterRelief);
  // Owners 65+ who defer pay later (the lien is in net worth); the credit's building-tax cut comes off.
  const structure = PERSONA_STRUCTURE_SCALE[k] * STRUCTURE_BY_BRACKET[DEMO_BRACKET[k]];
  // Macro core: the homeowner credit the engine pays the persona's owners (bills and 65+ payouts),
  // per household of the persona (homeownerCreditReal is absent with the core off).
  const credit = (hhAt(fx, y).homeownerCreditReal?.[k] ?? 0) / (POP[k] * 133e6);
  return Math.round(own * li.ownerLvt * (1 - deferredFracOf(k, fx, y)) - (1 - own) * li.renterRelief
    - own * ownerBuildingReliefAt(fx, y, structure) - (1 - own) * renterBuildingReliefAt(fx, y, personaRent(k))
    - businessReliefFor(fx, y, personaConsumption(k), personaWages(k)) - credit);
}

// Prebate per person. The slider sets the no-exemption (redirected) level; turning the
// $500k homeowner exemption on gives back the redirected portion, as in the engine.
export const PREBATE_REDIRECT_DELTA = PREBATE_REDIRECTED - PREBATE_BASE;
// With prebateIndex > 0 it also follows that share of real GDP-per-person growth.
export const prebatePC = (P, fx = FISCAL_DEFAULTS, y = 0) => !fx.prebatePerCapita ? 0 :
  (P.has('LVT_EX') ? fx.prebatePerCapita - PREBATE_REDIRECT_DELTA : fx.prebatePerCapita)
  * (hhAt(fx, y).prebateReal != null ? hhAt(fx, y).prebateReal / fx.prebatePerCapita : Math.pow(hhAt(fx, y).gdpPerCapIdx ?? 1, fx.prebateIndex ?? 0));

// ─── TAX SCHEDULES ───────────────────────────────────────────────────────────
// Current law: 2024 federal brackets and standard deduction, held fixed in real terms.
// Long-term gains and qualified dividends (prefShare) are taxed at 0/15/20% stacked on top of
// ordinary income, plus the 3.8% NIIT. Above $500K, itemized deductions are taken as 8% of
// income when that beats the standard deduction. Refundable EITC/CTC are not here: they are
// counted in PROG_LOST as programs the prebate replaces. The schedule (CL_SCHED) and clIncomeTax
// are in income-tax.js.
// Preferential share of income: capital gains share by bracket plus qualified dividends, which
// rise with income (IRS SOI pattern). Assumption.
const PREF_EXTRA = [0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.04,0.08,0.15,0.20,0.25,0.30];
const prefShare = k => Math.min(0.9, BRACKETS[DEMO_BRACKET[k]].cgShare + PREF_EXTRA[DEMO_BRACKET[k]]);

export { clIncomeTax };

// Accord thresholds, the standard deduction and the Social Security cap rise with average wages
// (decided 2026-10-16), measured by real GDP per person, the same index the engine's revenue
// scaling implies. Current-law brackets stay CPI-indexed, as in statute.
const wageIndex = (fx, y) => hhAt(fx, y).gdpPerCapIdx ?? 1;

// Accord income tax on the engine's schedule in year y. All income types are ordinary income.
export function accordIncomeTax(income, hhSz, fx, y = 0) {
  const w = wageIndex(fx, y);
  const jFrac = Math.min(1, Math.max(0, hhSz - 1));
  const ded   = (jFrac * fx.incomeTaxExemptJoint + (1 - jFrac) * fx.incomeTaxExemptSingle) * w;
  const sched = accordSchedule({ brackets: fx.incomeTaxBrackets ?? undefined,
    lowRate: fx.incomeTaxLow, highRate: fx.incomeTaxHigh, threshold: fx.incomeTaxThreshold,
    riseEnd: fx.incomeTaxRiseEnd, riseShape: fx.incomeTaxRiseShape, floorRate: fx.incomeTaxFloorRate })
    .map(([hi, r]) => [hi * w, r]);
  return accordScheduleTax(income, ded, sched);
}

// Current-law payroll tax as a rate on income, employer and employee shares: 12.4% Social Security
// up to the per-worker cap, 2.9% Medicare, and the 0.9% surtax above $250,000 (joint) or $200,000
// (single), on the bracket's wage share at the persona's Year-0 income (2024 statute). Corporate
// and excise taxes stay out: persona incomes are already net of corporate tax, and the Accord's
// repeal of it reaches households through company values (dilutionFactor). The same on both sides
// of every comparison; the payroll fix and Medicare repeal carry the Accord's changes.
export const PAYROLL_RATE = Object.fromEntries(DEMO_KEYS.map(k => {
  const d = DEMOS[k], bi = DEMO_BRACKET[k], jFrac = BRACKETS[bi].jFrac;
  const wages = WAGE_SHARE[bi] * d.income;
  const ss = SS_RATE * Math.min(wages, SS_CAP_SNAPSHOT * earnersPerFiler(jFrac));
  const surtax = 0.009 * (jFrac * Math.max(0, wages - 250e3) + (1 - jFrac) * Math.max(0, wages - 200e3));
  return [k, (ss + 0.029 * wages + surtax) / d.income];
}));


// Current-law income. Core on: the persona's Year-0 income split into wages (the bracket's wage
// share), holdings income (holdingsIncomeShare) and the rest, each moved by the core's current-law
// index: wages by compensation per native person (constant group shares of the marginal product of
// labor), holdings income by payouts per native person, the rest by real GDP per person [U]. The
// persona growth rates (incG) do not apply.
export const incomeAt = (k, y, fx) => {
  const c = coreAt(fx, y);
  return c ? coreIncome(k, c, 'C', 1) : DEMOS[k].income * Math.pow(1 + DEMOS[k].incG, y);
};
// Year-0 income parts for the core path: wages capped so wages plus holdings income fit the income.
function incomeParts(k) {
  const d = DEMOS[k], h = holdingsIncomeShare(k), w = Math.min(WAGE_SHARE[DEMO_BRACKET[k]], 1 - h);
  return { wages: d.income * w, holdings: d.income * h, other: d.income * (1 - w - h) };
}
// holdingsKept: private holders' share of payouts relative to current law (1 on current law).
function coreIncome(k, c, path, holdingsKept) {
  const x = incomeParts(k);
  return x.wages * c.earn[path] + x.holdings * c.pay[path] * holdingsKept + x.other * c.g[path];
}
export const clTaxAt = (k, y, fx) => clIncomeTaxMix(incomeAt(k, y, fx), DEMO_BRACKET[k], prefShare(k));
// Income tax reform delta at year y: Accord minus current law on the same income.
export const taxAt = (k, y, fx = FISCAL_DEFAULTS, inc = incomeAt(k, y, fx)) =>
  accordIncomeTaxWithSsRelief(inc, DEMOS[k].hhSz, fx, y, ssEmployeeDeduction(DEMO_BRACKET[k], WAGE_SHARE[DEMO_BRACKET[k]] * inc, y, fx)) - clTaxAt(k, y, fx);
// Germany model (decided 2026-12-03): the worker's 6.2% Social Security contribution on wages below
// the cap comes off the Accord income-tax base.
// Germany-model relief on the worker's contribution: a credit at the schedule's bottom rate
// (decided 2026-12-03) or a deduction from the base.
function accordIncomeTaxWithSsRelief(income, hhSz, fx, y, contrib) {
  if (fx.ssEmployeeRelief === 'deduction') return accordIncomeTax(income - contrib, hhSz, fx, y);
  const bottom = (fx.incomeTaxBrackets?.[0]?.[1]) ?? Math.max(fx.incomeTaxLow ?? 0, fx.incomeTaxFloorRate ?? 0);
  return Math.max(0, accordIncomeTax(income, hhSz, fx, y) - bottom * contrib);
}
function ssEmployeeDeduction(bi, wages, y, fx) {
  if (!fx.ssEmployeeDeductOn) return 0;
  return 0.062 * Math.min(wages, SS_CAP_SNAPSHOT * wageIndex(fx, y) * earnersPerFiler(BRACKETS[bi].jFrac));
}
// Social Security contribution above the cap: 12.4% on all income above the per-worker cap,
// with no benefit credit, plus 12.4% on market capital income below the cap above the $8,000
// exemption (decided 2026-12-02). The cap and exemption follow average wages (wageIndex).
export const payrollFix = (k, y, fx = FISCAL_DEFAULTS, inc = incomeAt(k, y, fx)) =>
  payrollFixBi(DEMO_BRACKET[k], y, fx, inc);
function payrollFixBi(bi, y, fx, inc) {
  const jFrac = BRACKETS[bi].jFrac;
  const e = earnersPerFiler(jFrac);
  const cap = SS_CAP_SNAPSHOT * wageIndex(fx, y);
  const above = fx.ssUncapOn === false ? 0 : SS_RATE * Math.max(0, inc / e - cap) * e;
  return above + ssCapitalAt(bi, y, fx, inc);
}
function ssCapitalAt(bi, y, fx, inc) {
  return fx.ssCapitalIncomeOn ? SS_RATE * ssCapitalBelowCapBase(inc, bi, BRACKETS[bi].jFrac,
    (fx.ssCapitalExempt ?? 0) * wageIndex(fx, y), SS_CAP_SNAPSHOT * wageIndex(fx, y)) : 0;
}
// A household with no wages (retirees): its market capital income is the bracket's market capital
// share of non-wage income, less the exemption; all of it sits below the cap.
function ssCapitalNoWages(bi, y, fx, inc) {
  if (!fx.ssCapitalIncomeOn) return 0;
  const share = Math.min(1, MARKET_CAPITAL_SHARE[bi] / Math.max(0.05, 1 - WAGE_SHARE[bi]));
  return SS_RATE * Math.max(0, share * inc - (fx.ssCapitalExempt ?? 0) * wageIndex(fx, y));
}
// Medicare's payroll taxes repealed when the health contribution replaces them (decided 2026-12-02):
// the 2.9% on wages (employee half saved, employer half paid out as wages at unchanged compensation)
// and the 0.9% surtax on wages above $200,000. The 3.8% NIIT sits only in current-law income tax.
export function medicareRepealed(bi, y, fx, inc) {
  if (!(fx.medicareFolded && fx.healthSupplementOn) || y < 1) return 0;
  const wages = WAGE_SHARE[bi] * inc;
  return 0.029 * wages + 0.009 * Math.max(0, wages - 200000 * wageIndex(fx, y));
}

// ─── ACCORD NW GROWTH ────────────────────────────────────────────────────────
// The capital-gains part of the reform lowers the after-tax return on financial portfolios.
// Dilution of existing equity is applied separately (dilutionFactor).
const CL_CG_RATE  = { B10:0, P10:0, P20:0, P30:0.15, P40:0.15, P50:0.15,
                      P60:0.15, P70:0.15, P80:0.15, T10:0.238, T1:0.238, BILL:0.238, ELON:0.238 };
const ACC_CG_RATE = { B10:0, P10:0, P20:0, P30:0.25, P40:0.25, P50:0.25,
                      P60:0.25, P70:0.25, P80:0.25, T10:0.25, T1:0.50, BILL:0.50, ELON:0.50 };
const CG_FRAC = 0.75;  // share of portfolio return that is capital gain
export function computeAccordNWG(k) {
  const d = DEMOS[k];
  const finDrag = d.finPct * d.ret * CG_FRAC * Math.max(0, ACC_CG_RATE[k] - CL_CG_RATE[k]);
  return Math.max(d.nwG * 0.5, d.nwG - finDrag);
}

// Share of net worth in equities exposed to Growth Tax and Equity Excise dilution: ~60% of
// retirement accounts, ~70% of other financial assets, and private business equity only where
// the businesses are above the $10M threshold (part of T1, all of Billionaires/Musk). Assumption.
const LARGE_BIZ_SHARE = { T1: 0.5, BILL: 1, ELON: 1 };
const dilutableShare = k => {
  const d = DEMOS[k];
  return 0.6 * d.k401Pct + 0.7 * d.finPct + d.bizPct * (LARGE_BIZ_SHARE[k] ?? 0);
};
// Business equity under $10M held through partnerships, LLCs and small corporations. The Growth
// Tax applies to it (no size line, pass-throughs included) but the Equity Excise does not, and
// most of it never paid the corporate tax, so it is diluted by the AMCF's stake only, with no
// revaluation. Sole proprietorships stay out: 70% of the rest is held through entities, the
// engine's pass-through assumption.
const SMALL_BIZ_ENTITY_SHARE = 0.7;
const smallBizShare = k => DEMOS[k].bizPct * (1 - (LARGE_BIZ_SHARE[k] ?? 0)) * SMALL_BIZ_ENTITY_SHARE;
const smallBizFactor = (y, P, fx) => 1 - (P.has('AMCF') ? hhAt(fx, y).fundOwn : 0);
// Private holders' value relative to current law: the corporate-tax revaluation (TAX), less
// the AMCF's stake (AMCF) and the worker pool (PSU) on the engine's ownership paths.
// Core on: the revaluation is the core's Accord equity price over current law's (Tobin's q, the
// repeal increase and the Accord's capital path), in place of the fixed revaluation.
export function dilutionFactor(y, P, fx = FISCAL_DEFAULTS) {
  const h = hhAt(fx, y), c = h.core;
  const reval = P.has('TAX') ? (c ? c.price.A / c.price.C : h.reval) : 1;
  const fund = P.has('AMCF') ? h.fundOwn : 0;
  const worker = (P.has('PSU_D') || P.has('PSU_C')) ? h.workerOwn : 0;
  return reval * (1 - fund - worker);
}

// Share of income that is the return on dilutable holdings: the preferential share (gains and
// qualified dividends) times the dilutable share of financial and business assets. Payouts per
// dollar of company value are unchanged by the reform (the engine holds the payout yield on
// revalued value), so this income moves with dilutionFactor. Assumption.
const holdingsIncomeShare = k => {
  const d = DEMOS[k], held = d.finPct + d.bizPct;
  return held > 0 ? prefShare(k) * (0.7 * d.finPct + d.bizPct * (LARGE_BIZ_SHARE[k] ?? 0)) / held : 0;
};
// Pre-tax income under the active provisions: holdings income is revalued and diluted with the
// household's stakes. Small business payouts (at the engine's payout yield on current-law
// holdings) lose the AMCF's share.
// Core on: wages, holdings income and the rest move with the core's path for these provisions
// (corePath); holdings income keeps the private holders' share of payouts after the AMCF's and the
// worker pool's stakes.
export function accordIncomeAt(k, y, P, fx = FISCAL_DEFAULTS) {
  const s = holdingsIncomeShare(k);
  const smallBizPayout = clBaseNW(k, y, fx) * smallBizShare(k) * hhAt(fx, y).wefYield;
  const c = coreAt(fx, y);
  if (c) {
    const h = hhAt(fx, y);
    const kept = 1 - (P.has('AMCF') ? h.fundOwn : 0) - ((P.has('PSU_D') || P.has('PSU_C')) ? h.workerOwn : 0);
    return coreIncome(k, c, corePath(P), kept) - smallBizPayout * (1 - smallBizFactor(y, P, fx));
  }
  return incomeAt(k, y) * (1 - s + s * dilutionFactor(y, P, fx)) - smallBizPayout * (1 - smallBizFactor(y, P, fx));
}

// ─── REVENUE ASSIGNED BY HOLDINGS ────────────────────────────────────────────
// Non-residential LVT and the smaller rent taxes (FTT, G-SIB levy, royalties, spectrum and
// the rest) fall on owners of business and financial assets. 70% is assigned to US
// households, in proportion to each persona's dilutable holdings; the rest falls on foreign
// and institutional owners. Assumption.
const US_HOUSEHOLD_SHARE = 0.70;
const HOUSEHOLDS_Y0 = 133e6;
const clBaseNW = (k, y, fx) => {
  const d = DEMOS[k], c = coreAt(fx, y);
  if (d.nw < 0) return 0;
  return c ? d.nw * coreWealthGrowth(k, c, 'C') : d.nw * Math.pow(1 + d.nwG, y);
};
// Core on: growth of Year-0 wealth before ownership dilution. Dilutable equity moves with the core's
// equity price, small-business equity with the pass-through price, the rest with real GDP per
// person [U: housing, deposits and pensions keep their ratio to GDP per person]. The persona growth
// rates (nwG), which also carried saving, do not apply.
function coreWealthGrowth(k, c, path) {
  const ds = dilutableShare(k), sb = smallBizShare(k);
  return (1 - ds - sb) * c.g[path] + ds * c.price[path] + sb * c.passPrice[path];
}
// Taxes on gains realized at death and on gifts are assigned by the same holdings weights. With the
// core off they go to the top 1% personas, the payer set from the $5M exclusion at death. That
// exclusion was replaced on 2026-12-02 by installments for illiquid family businesses and farms
// (Canonical 4.4), so with no exclusion estates of every size with gains pay: with the core on, every
// persona with dilutable holdings (the holdings weights' proxy for unrealized gains) is a payer.
const REALIZATION_PAYERS = ['T1', 'BILL', 'ELON'];
const realizationPayers = fx => fx?.macroCoreOn ? DEMO_KEYS : REALIZATION_PAYERS;
// Musk is one living person, so no tax on gains at death falls on him inside the 35-year window;
// his holdings stay in the denominator and his share goes unassigned. T1 and Billionaires are
// groups (about 1.25 million and 800 households) in which some die or give assets away each year.
const REALIZATION_EXEMPT_INDIVIDUALS = ['ELON'];
// A US-household total split by the same holdings weights as assignedRentTax, per household.
function assignedByHoldings(k, y, fx, total) {
  const h = hhAt(fx, y);
  const wt = j => clBaseNW(j, y, fx) * dilutableShare(j);
  const hh = j => POP[j] * HOUSEHOLDS_Y0 * (h.popScale ?? 1);
  const denom = DEMO_KEYS.reduce((s, j) => s + wt(j) * hh(j), 0);
  return denom > 0 ? total * US_HOUSEHOLD_SHARE * wt(k) / denom : 0;
}
export function assignedRentTax(k, y, fx = FISCAL_DEFAULTS) {
  const h = hhAt(fx, y);
  const wt = j => clBaseNW(j, y, fx) * dilutableShare(j);
  const hh = j => POP[j] * HOUSEHOLDS_Y0 * (h.popScale ?? 1);
  const denom = DEMO_KEYS.reduce((s, j) => s + wt(j) * hh(j), 0);
  // Landlords' share of the rental building-tax cut and businesses' cut come off by holdings.
  const buildingRelief = (h.businessBuildingRelief ?? 0) * BUSINESS_SPLIT.owners + (h.rentalBuildingRelief ?? 0) * (1 - rentalPassThroughAt(y)) * (h.popScale ?? 1);
  const rent = denom > 0 ? (h.nonResLvt + h.stableTax - buildingRelief) * US_HOUSEHOLD_SHARE * wt(k) / denom : 0;
  const payers = realizationPayers(fx);
  const denomTop = payers.reduce((s, j) => s + wt(j) * hh(j), 0);
  const realization = payers.includes(k) && !REALIZATION_EXEMPT_INDIVIDUALS.includes(k) && denomTop > 0
    ? (h.realization ?? 0) * wt(k) / denomTop : 0;
  return rent + realization;
}

export function lerp(anc, x) {
  if (x <= anc[0][0]) return anc[0][1];
  if (x >= anc[anc.length-1][0]) return anc[anc.length-1][1];
  for (let i = 0; i < anc.length - 1; i++) {
    if (x >= anc[i][0] && x <= anc[i+1][0]) {
      const t = (x - anc[i][0]) / (anc[i+1][0] - anc[i][0]);
      return anc[i][1] + t * (anc[i+1][1] - anc[i][1]);
    }
  }
  return anc[anc.length-1][1];
}

export const amcfG = (y, fx = FISCAL_DEFAULTS) => lerp(fx.grants, y);
// Carbon dividend and household emissions both fall with the engine's decarbonization path.
export const carbonDivPC = (rate, y) => carbonDividendPerCapita(rate) * carbonDecayFactor(y);
// Households bear 82% of carbon and pollution-fee revenue through prices (decided 2026-11-29,
// red-team FINDINGS 1.5: $338B of $412B in Year 1, from EIA fuel coefficients and Fremstad & Paul
// 2019 embodied intensities on 2025 Consumer Expenditure Survey spending). CARBON_TONS sets each
// bracket's share of that cost; the rest falls on government purchases, investment and exports.
const CARBON_HOUSEHOLD_SHARE = 0.82;
const MODEL_TONS = BRACKETS.reduce((s, b, i) => s + b.filers * CARBON_TONS[i], 0);
export const carbonCostAt = (bi, y, fx) => CARBON_TONS[bi] / MODEL_TONS * CARBON_HOUSEHOLD_SHARE
  * (carbonRevenueAtRate(fx.carbonRate) * carbonDecayFactor(y) + (fx.pollutionFeeOn ? pollutionFeeReal(y) : 0));
// IRS AGI bracket an income falls in (BRACKETS index).
const BRACKET_TOPS = [10e3, 15e3, 25e3, 40e3, 55e3, 75e3, 100e3, 150e3, 200e3, 500e3, 1e6, 2e6, 5e6, 15e6];
export const bracketOf = income => {
  const i = BRACKET_TOPS.findIndex(t => income < t);
  return i < 0 ? BRACKET_TOPS.length : i;
};
// Consumption taxes follow survey spending, not income (decided 2026-11-29, red-team FINDINGS 1.6).
// VAT-taxed cash spending over income in each 2025 Consumer Expenditure Survey fifth sets the shape
// across incomes, interpolated in log income. Below the bottom fifth's mean income the ratio is held
// at the bottom fifth's value, since reported income there is understated. Above the top fifth's
// mean, the old consumption ratios (BRACKETS cRat) carry the taper. Health spending and the FAT's
// insurance line are left out of the shape. The level is scaled so the household layer's total
// consumption-tax charge across IRS brackets is unchanged, since CE cash spending runs below PCE.
const CE_VAT_SHARE = CE_QUINTILES.map((q, i) => [q.income,
  CE_ROWS.reduce((t, [, means, priced]) => t + (CE_PRICED_TAX[priced] === 'vat' ? means[i] : 0), 0) / q.income]);
const TOP_CE = CE_VAT_SHARE[CE_VAT_SHARE.length - 1];
function vatSpendingShape(income) {
  const pts = CE_VAT_SHARE;
  if (income <= pts[0][0]) return pts[0][1];
  if (income > TOP_CE[0]) return TOP_CE[1] * BRACKETS[bracketOf(income)].cRat / BRACKETS[bracketOf(TOP_CE[0])].cRat;
  for (let i = 1; i < pts.length; i++) if (income <= pts[i][0]) {
    const [x0, v0] = pts[i - 1], [x1, v1] = pts[i];
    return v0 + (v1 - v0) * Math.log(income / x0) / Math.log(x1 / x0);
  }
  return TOP_CE[1];
}
const VAT_SHAPE_SCALE = BRACKETS.reduce((t, b) => t + b.cRat * b.agi, 0)
  / BRACKETS.reduce((t, b) => t + vatSpendingShape(b.agi / b.filers) * b.agi, 0);
// Share of income spent on goods and services the consumption taxes reach (before coverage).
export const consumptionRatio = income => VAT_SHAPE_SCALE * vatSpendingShape(income);
export const pressureDecay = y => 0.5 + 0.5 * Math.exp(-y / 15);
export const liqRate = (k, y) => AMCF_LIQ_BASE[k] * pressureDecay(y);

// ─── PSU AND AMCF FLOWS ──────────────────────────────────────────────────────
// PSU_D: worker-equity cash income (Sectoral Fund payouts, profit-sharing, fund-unit dividends).
// PSU_C: Worker Equity Fund units and Sectoral Fund balances held, a wealth layer with no cash
// income. Nothing is redeemed at job changes.
export const psuDAt = (k, y, fx = FISCAL_DEFAULTS) => psuDividendPerFiler(DEMO_BRACKET[k], y, fx.hh);
export const wefBalAt = (k, y, fx = FISCAL_DEFAULTS) =>
  wefBalancePerFiler(DEMO_BRACKET[k], y, fx.hh) + sectoralBalancePerFiler(DEMO_BRACKET[k], y, fx.hh);
// Citizen grants a household receives in a year: one per adult, plus the extra grants from the
// care credit and public-employee units.
const grantCount = (k, y, fx) => Math.min(DEMOS[k].hhSz, 2) + extraGrantsPerFiler(DEMO_BRACKET[k], hhAt(fx, y));
export const psuCAt = () => 0;
// AMCF withdrawals: qualified uses (home, education, business, retirement, hardship) are
// tax-free; the rest is ordinary income. Half assumed qualified.
const AMCF_QUALIFIED_SHARE = 0.5;
export const amcfWithdrawalAt = (k, y, fx = FISCAL_DEFAULTS) =>
  amcfG(y, fx) * grantCount(k, y, fx) * liqRate(k, y);

// Taxable income the Accord adds (worker-equity cash income, non-qualified withdrawals), and the
// income tax on it at the household's marginal rate: Accord schedule with TAX on, current-law
// schedule otherwise.
function extraIncome(k, y, P, fx) {
  return (P.has('PSU_D') ? psuDAt(k, y, fx) : 0)
    + (P.has('AMCF') ? amcfWithdrawalAt(k, y, fx) * (1 - AMCF_QUALIFIED_SHARE) + electedCashAt(k, y, fx) : 0);
}
export function extraIncomeTax(k, y, P, fx = FISCAL_DEFAULTS) {
  const x = extraIncome(k, y, P, fx);
  if (x <= 0) return 0;
  const d = DEMOS[k], inc = accordIncomeAt(k, y, P, fx);
  return P.has('TAX')
    ? accordIncomeTax(inc + x, d.hhSz, fx, y) - accordIncomeTax(inc, d.hhSz, fx, y)
    : clIncomeTaxMix(inc + x, DEMO_BRACKET[k], prefShare(k)) - clIncomeTaxMix(inc, DEMO_BRACKET[k], prefShare(k));
}
// After-tax share of the Accord's taxable flows in year y.
export function extraNetShare(k, y, P, fx = FISCAL_DEFAULTS) {
  const x = extraIncome(k, y, P, fx);
  return x > 0 ? 1 - extraIncomeTax(k, y, P, fx) / x : 1;
}
// Backward-compatible names used by the pages.
export const psuIncomeTax = extraIncomeTax;
export const psuNetShare = extraNetShare;

// ─── HEALTHCARE SUPPLEMENT ───────────────────────────────────────────────────
// Per household, Year-0 dollars, at the persona's income bracket (health.js). Current law: the
// employer's premium contribution (hidden compensation), the worker's premium, individual-market
// premiums and out-of-pocket costs, growing with wages and current-law excess cost growth.
// The Supplement: the employer contribution becomes cash wages (compensation unchanged, so wages
// rise by contribution / 1.0765, half in Year 1), the premiums disappear, the package absorbs part
// of out-of-pocket costs, and the household pays the health contribution on all income plus the
// income tax, Social Security contribution and employee payroll tax on the new wages.
export const healthLayer = (k, y, fx, inc) => healthLayerBi(DEMO_BRACKET[k], DEMOS[k].hhSz, y, fx, inc);
function healthLayerBi(bi, hhSz, y, fx, inc) {
  if (!fx.healthSupplementOn || y < 1) return { tax: 0, gain: 0, wages: 0, coverage: 0 };
  const grow = wageIndex(fx, y) * clHealthIndex(y) / clHealthIndex(0);
  const wages = convertedWagePerFiler(bi, fx.medicareFolded && fx.healthSupplementOn) * grow * Math.min(1, y / 2);
  const premiums = (workerPremiumPerFiler(bi) + nongroupPremiumPerFiler(bi)) * grow;
  const capped = 1 - fx.healthCapScope * (1 - healthCapFactor(y, fx));
  const oop = oopPerFiler(bi) * costShareAbsorbed(fx) * grow * capped;
  const coverage = coverageValuePerFiler(bi) * grow * capped;
  const exempt = healthExemptFor(fx, hhSz) * wageIndex(fx, y);
  const contribution = fx.healthContributionRate * Math.max(0, inc + wages - exempt);
  const wageTax = accordIncomeTax(inc + wages, hhSz, fx, y) - accordIncomeTax(inc, hhSz, fx, y)
    + (payrollFixBi(bi, y, fx, inc + wages) - ssCapitalAt(bi, y, fx, inc + wages)) - (payrollFixBi(bi, y, fx, inc) - ssCapitalAt(bi, y, fx, inc));
  const e = earnersPerFiler(BRACKETS[bi].jFrac);
  const belowCap = Math.max(0, Math.min(wages, SS_CAP_SNAPSHOT * wageIndex(fx, y) * e - inc));
  const payrollOnWages = fx.medicareFolded ? SS_RATE / 2 : FICA_RATE / 2;
  return { tax: contribution + wageTax + payrollOnWages * belowCap - medicareRepealed(bi, y, fx, inc), gain: wages + premiums + oop, wages, coverage };
}
// The health layer for a family whose current coverage is given. 'employer' keeps the bracket logic
// above (scaled to the household's size). For the others no premium is converted to wages, so the
// household pays only the health contribution: 'medicaid' saves the small Medicaid/CHIP out-of-pocket
// share and gains no new coverage; 'marketplace' sheds its net benchmark premium and out-of-pocket
// costs; 'uninsured' gains the coverage value as in-kind income (as for the newly insured in the
// bracket logic), with no out-of-pocket saving counted on top of it.
function healthLayerFamily(bi, hhSz, y, fx, inc, { adults = 1, children = 0, coverage = 'employer' }, size) {
  if (coverage === 'employer') {
    const x = healthLayerBi(bi, hhSz, y, fx, inc);
    return { tax: x.tax, gain: x.gain * size, coverage: x.coverage * size };
  }
  if (!fx.healthSupplementOn || y < 1) return { tax: 0, gain: 0, coverage: 0 };
  const grow = wageIndex(fx, y) * clHealthIndex(y) / clHealthIndex(0);
  const capped = 1 - fx.healthCapScope * (1 - healthCapFactor(y, fx));
  const oop = oopForFamily(adults, children) * costShareAbsorbed(fx) * grow * capped;
  const tax = fx.healthContributionRate * Math.max(0, inc - healthExemptFor(fx, hhSz) * wageIndex(fx, y)) - medicareRepealed(bi, y, fx, inc);
  if (coverage === 'medicaid') return { tax, gain: oop * MEDICAID_OOP_RATIO, coverage: 0 };
  if (coverage === 'marketplace') {
    const premium = Math.min(marketplaceNetPremiumAt({ income: inc, adults, children }),
      marketplaceNetPremiumAt({ income: 0, adults, children }) * grow);
    return { tax, gain: premium + oop, coverage: 0 };
  }
  if (coverage === 'uninsured') return { tax, gain: 0, coverage: COVERAGE_VALUE_PER_PERSON * hhSz * grow * capped };
  throw new Error(`householdFlowsAt: unknown coverage '${coverage}'`);
}

// ─── HOUSEHOLDS OUTSIDE THE PERSONA SET ──────────────────────────────────────
// The lab pages that model their own households (racial groups, retirement quintiles) take the
// Accord's taxes and transfers from here, so they follow the defaults. The rules match
// reformCosts and the PRE layer. Bracket-level inputs (carbon footprint, consumption share,
// residential LVT, health premiums and coverage, worker equity) come from the BRACKETS row the
// income falls in, with the per-person items (carbon footprint, premiums, coverage) scaled to the
// household's size. Programs the prebate replaces are interpolated per person across the personas
// on income. These households hold no dilutable business assets, so no rent taxes are assigned by
// holdings. Households 65 and over keep Medicare and pay the health contribution only, and lose no
// programs: EITC and the child tax credit go to working-age households (assumption). With `family`
// given, a 65+ household loses the SNAP it is entitled to under 2025 rules (and no EITC or CTC).
const PERSONA_PROGRAMS = ['B10','P10','P20','P30','P40','P50','P60','P70','P80','T10','T1']
  .map(k => [DEMOS[k].income, PROG_LOST[k] / DEMOS[k].hhSz]);
const NO_PROVISIONS = new Set();
// A 65+ household's Social Security: the average benefit on returns that report one, in its AGI
// class (IRS SOI 2022 Table 1.4, total benefits / returns with benefits, by BRACKETS row), in 2024
// dollars (CPI-U 313.689 / 292.655), capped at its income.
const AVG_SS_2022 = [21594, 22102, 23444, 25320, 25302, 25541, 28201, 33734, 33734, 38815, 41696, 42568, 44025, 44857, 47268];
const retireeSocialSecurity = income => Math.min(income, AVG_SS_2022[bracketOf(income)] * 313.689 / 292.655);
// People 65+ on the Fund's terms (decided 2026-12-03): premiums and package cost sharing per
// enrollee (health.js), grown like the other health layers, cost sharing under the copay design and cap.
function medicareTermsGain(persons, y, fx) {
  const grow = wageIndex(fx, y) * clHealthIndex(y) / clHealthIndex(0);
  const capped = 1 - fx.healthCapScope * (1 - healthCapFactor(y, fx));
  return persons * (MEDICARE_TERMS_PER_ENROLLEE.premiums + MEDICARE_TERMS_PER_ENROLLEE.oop * costShareAbsorbed(fx)) * grow * capped;
}
// Taxable Social Security under today's rule (IRC §86): provisional income is other income plus half
// of benefits; up to 50% above $32,000 joint / $25,000 single, up to 85% above $44,000 / $34,000.
function taxableSocialSecurity(other, ss, joint) {
  const [t1, t2, mid] = joint ? [32000, 44000, 6000] : [25000, 34000, 4500];
  const pi = other + 0.5 * ss;
  if (pi <= t1) return 0;
  if (pi <= t2) return Math.min(0.5 * ss, 0.5 * (pi - t1));
  return Math.min(0.85 * ss, 0.85 * (pi - t2) + Math.min(0.5 * ss, mid));
}
// Optional: `own`, the household's homeownership rate (default: the bracket's); `taxableIncome`,
// the income the income tax applies to (default: all of it; for a 65+ household, its income less the
// Social Security that today's rule leaves untaxed, which current retirees keep under the Accord too,
// decided 2026-12-03); the health contribution applies to all income at every age; `family`,
// { adults, children, childrenUnder5, earnings, coverage }, which takes the programs from 2025 law
// for that makeup (current-law-benefits.js) and the health layer from the family's current coverage
// (healthLayerFamily). hhSz defaults to the family's size. Without `family` nothing changes.
// Programs the prebate replaces, per persona; none when the scenario keeps them.
const progLost = (k, fx, y) => fx?.keepReplacedPrograms ? 0 : PROG_LOST[k] * (1 - keptWeighted(fx, y, personaMix(k)));
// Persona nearest an income, for the program mix of a household without a given makeup.
const nearestPersona = income => ['B10','P10','P20','P30','P40','P50','P60','P70','P80','T10','T1']
  .reduce((a, k) => Math.abs(Math.log(DEMOS[k].income / income)) < Math.abs(Math.log(DEMOS[a].income / income)) ? k : a, 'B10');
// Programs lost after the phase-out, from a family's program detail.
const lostAfterPhase = (d, fx, y) => d.eitc * (1 - programKept(fx, y, 'eitc')) + d.ctc * (1 - programKept(fx, y, 'ctc'))
  + ((d.snap ?? 0) + (d.tanf ?? 0) + (d.wic ?? 0)) * (1 - programKept(fx, y, 'snap'));

export function householdFlowsAt({ income, family, hhSz = family ? family.adults + (family.children ?? 0) : undefined, own, taxableIncome, over65 = false, wageIncome = true }, y, fx = FISCAL_DEFAULTS) {
  const ssBenefit = over65 && taxableIncome == null ? retireeSocialSecurity(income) : 0;
  const twoAdults = family ? family.adults >= 2 : hhSz >= 2;
  taxableIncome ??= over65 ? income - ssBenefit + taxableSocialSecurity(income - ssBenefit, ssBenefit, twoAdults) : income;
  // Current law's extra standard deduction at 65 (2024: $1,550 per spouse, $1,950 single).
  const clTaxable = over65 ? Math.max(0, taxableIncome - (twoAdults ? 3100 : 1950)) : taxableIncome;
  const bi = bracketOf(income), b = BRACKETS[bi];
  const pref = Math.min(0.9, b.cgShare + PREF_EXTRA[bi]);
  const prebate = prebatePC(NO_PROVISIONS, fx, y) * hhSz;
  const dividend = carbonDivPC(fx.carbonRate, y) * hhSz;
  const size = hhSz / b.hhSz;
  const status = family ? filingStatus(family) : undefined;
  const programsDetail = family && !fx.keepReplacedPrograms ? programsLostAt({ income, adults: family.adults,
    children: family.children ?? 0, childrenUnder5: family.childrenUnder5 ?? 0, over65,
    earnings: family.earnings ?? (wageIncome ? income : 0),
    taxBeforeCredits: clIncomeTax(clTaxable, hhSz, pref, status) }, y, fx) : null;
  const programs = family ? (programsDetail ? lostAfterPhase(programsDetail, fx, y) : 0)
    : over65 || fx.keepReplacedPrograms ? 0 : lerp(PERSONA_PROGRAMS, income) * hhSz * (1 - keptWeighted(fx, y, personaMix(nearestPersona(income))));
  const wagesHere = !wageIncome || over65 ? 0 : family ? (family.earnings ?? income) : WAGE_SHARE[bi] * income;
  const incomeTax = accordIncomeTaxWithSsRelief(taxableIncome, hhSz, fx, y, ssEmployeeDeduction(bi, wagesHere, y, fx))
    - (status ? clIncomeTax(clTaxable, hhSz, pref, status) : clIncomeTaxMix(clTaxable, bi, pref));
  const vat = fx.vatRate * consumptionRatio(income) * income * consumptionTaxCoverage(fx);
  const li = lvtIncidenceByBracket({ rate: fx.lvtRate, exemption: 0, year: y, rentGap: hhAt(fx, y).rentGap ?? null, ownerPerP0: ownerPerP0At(fx, y) })[bi];
  const ownRate = own ?? li.own;
  const famDefer = over65 ? (hhAt(fx, y).deferredShare ?? 0) / OWNER65_LAND_SHARE : 0;
  const lvt = ownRate * li.ownerLvt * (1 - Math.min(1, famDefer)) - (1 - ownRate) * li.renterRelief
    - ownRate * ownerBuildingReliefAt(fx, y, STRUCTURE_BY_BRACKET[bi]) - (1 - ownRate) * renterBuildingReliefAt(fx, y, income * RENT_INCOME_SHARE)
    - businessReliefFor(fx, y, consumptionRatio(income) * income, wagesHere);
  const carbon = carbonCostAt(bi, y, fx) * size;
  const ssAboveCap = wageIncome ? payrollFixBi(bi, y, fx, income) : ssCapitalNoWages(bi, y, fx, taxableIncome);
  const h = !over65 && family ? healthLayerFamily(bi, hhSz, y, fx, income, family, size)
    : !over65 ? (x => ({ tax: x.tax, gain: x.gain * size, coverage: x.coverage * size }))(healthLayerBi(bi, hhSz, y, fx, income))
    : { tax: fx.healthSupplementOn && y >= 1 ? fx.healthContributionRate * Math.max(0, income - healthExemptFor(fx, hhSz) * wageIndex(fx, y)) : 0,
        gain: fx.healthSupplementOn && fx.healthMedicareTermsOn && y >= 1 ? medicareTermsGain(hhSz, y, fx) : 0, coverage: 0 };
  const net = prebate + dividend - programs - incomeTax - vat - lvt - carbon - ssAboveCap - h.tax + h.gain;
  return { bracket: bi, prebate, dividend, programs, incomeTax, vat, lvt, carbon, ssAboveCap,
    healthTax: h.tax, healthGain: h.gain, coverage: h.coverage, net, ...(programsDetail ? { programsDetail } : {}) };
}
// Worker equity per tax filer in the income's bracket: Worker Equity Fund units issued in year y,
// the Sectoral Fund balance held at year y, and the year's cash payouts. `earners` splits a
// filer's values across its workers.
export function workerEquityAt(income, y, fx = FISCAL_DEFAULTS) {
  const bi = bracketOf(income);
  return {
    unitsIssued: wefAccrualPerFiler(bi, y, fx.hh),
    sectoral: sectoralBalancePerFiler(bi, y, fx.hh),
    cash: psuDividendPerFiler(bi, y, fx.hh),
    earners: earnersPerFiler(BRACKETS[bi].jFrac),
  };
}
// Worker Equity Fund unit price at year t relative to Year 1 (units move with the fund's price).
export const wefPriceAt = (t, fx = FISCAL_DEFAULTS) => hhAt(fx, t).wefPrice / hhAt(fx, 1).wefPrice;
// A child's AMCF account at 18 when born at the start of the Accord: one grant a year, units
// compounding at 5% real, as in the custodial layer of getNW.
export function childAccountAt18(fx = FISCAL_DEFAULTS) {
  let acct = 0;
  for (let t = 1; t <= 18; t++) acct = acct * unitGrowthAt(fx, t) + amcfG(t, fx);
  return acct;
}
// Growth of a citizen-unit account over year t: 5% real with the core off; the core's real unit
// return (price plus payout yield) with it on.
const unitGrowthAt = (fx, t) => { const c = coreAt(fx, t); return c ? 1 + c.unitReturn : 1.05; };
// Macro core, citizens' spare-cash election (fiscal-engine.js macroSpareCashElection): units held by
// adults grow net of the share paid out as cash (electedCashYield), and the cash is the household's
// fund dividend income, by units held. Custodial units (children's, until 18) keep every dividend.
const electedYieldAt = (fx, t) => coreAt(fx, t)?.electedCashYield ?? 0;
const adultUnitGrowthAt = (fx, t) => unitGrowthAt(fx, t) - electedYieldAt(fx, t);
// Core on: a persona's adult-held citizen units at the end of year y. cust: custodial accounts that
// have turned 18, one cohort a year averaged over the 47-year working span; retained: the household's
// own grants less withdrawals.
const unitsMemo = new WeakMap();
function adultUnitsAt(k, y, fx) {
  let m = unitsMemo.get(fx);
  if (!m) unitsMemo.set(fx, m = new Map());
  const key = `${k}|${y}`;
  if (m.has(key)) return m.get(key);
  let cust = 0;
  for (let c = 1; c <= y; c++) {
    const grantYears = Math.min(c, 18);
    let acct = 0;
    for (let t = c - grantYears + 1; t <= c; t++) acct = acct * unitGrowthAt(fx, t) + amcfG(t, fx);
    for (let t = c + 1; t <= y; t++) acct *= adultUnitGrowthAt(fx, t);
    cust += acct;
  }
  cust /= 47;
  const retained = y < 1 ? 0 : adultUnitsAt(k, y - 1, fx).retained * adultUnitGrowthAt(fx, y) + amcfG(y, fx) * grantCount(k, y, fx) * (1 - liqRate(k, y));
  const out = { cust, retained };
  m.set(key, out);
  return out;
}
// Cash a persona's household takes under the election in year y (Year-0 dollars; 0 with the core off).
export function electedCashAt(k, y, fx = FISCAL_DEFAULTS) {
  const e = electedYieldAt(fx, y);
  if (!(e > 0)) return 0;
  const u = adultUnitsAt(k, y - 1, fx);
  return e * (u.cust + u.retained);
}
// Return on a persona's saved flows in year t: the persona's return with the core off; with it on,
// the core's Accord-path equity return on the persona's dilutable share and the real Treasury rate
// on the rest [U: saved flows are invested in the persona's Year-0 mix].
const savedReturnAt = (k, fx, t) => {
  const c = coreAt(fx, t);
  if (!c) return DEMOS[k].ret;
  const ds = dilutableShare(k);
  return ds * c.equityReturn.A + (1 - ds) * c.realRate.A;
};

// All tax-reform cash costs for one persona in year y (positive = cost): income tax delta,
// VAT, residential LVT, carbon, the payroll fix and assigned rent taxes.
function reformCosts(k, y, P, fx) {
  const bi = DEMO_BRACKET[k], inc = accordIncomeAt(k, y, P, fx);
  return {
    incomeTax: taxAt(k, y, fx, inc),
    // The VAT, the VAT on new homes and the FAT reach this share of consumption. Assumption:
    // each is the same share of every household's consumption. The spending ratio is the persona's
    // at its starting income, held as its income grows (as the bracket ratio was).
    vat: fx.vatRate * consumptionRatio(DEMOS[k].income) * inc * consumptionTaxCoverage(fx),
    lvt: lvtNetBr(k, y, P, fx),
    carbon: carbonCostAt(bi, y, fx),
    payrollFix: payrollFix(k, y, fx, inc),
    assigned: assignedRentTax(k, y, fx),
    inheritance: fx.inheritanceTaxOn ? inheritanceTaxAt(k, y, fx) : 0,
    retirement: retirementTaxAt(bi, y, fx),
    ...(h => ({ healthTax: h.tax, healthGain: h.gain, healthCoverage: h.coverage }))(healthLayer(k, y, fx, inc)),
  };
}
// healthGain (new wages, premiums and out-of-pocket costs saved) enters as a negative cost.
// healthCoverage (in-kind coverage for the previously uninsured) is income but not savings, so it
// stays out of sumCosts, which getNW saves from.
const sumCosts = c => c.incomeTax + c.vat + c.lvt + c.carbon + c.payrollFix + c.assigned + (c.inheritance ?? 0) + (c.retirement ?? 0) + c.healthTax - c.healthGain;
// Retirement-account and coverage taxes per filer (retirement.js): the year's revenue, by each
// bracket's share, over its filers.
const retirementTaxAt = (bi, y, fx) => y < 1 ? 0 : (hhAt(fx, y).retirement ?? 0) * RETIREMENT_TAX_SHARE[bi] / (BRACKETS[bi].filers * (hhAt(fx, y).popScale ?? 1));
// Expected inheritance and gift tax per filer a year at the persona's income (inheritance.js), grown with wages.
const BRACKET_BOUNDS = [0, 10e3, 15e3, 25e3, 40e3, 55e3, 75e3, 100e3, 150e3, 200e3, 500e3, 1e6, 2e6, 5e6, 15e6, 1e12];
const filersBetween = (lo, hi) => BRACKETS.reduce((t, b, i) => { const a = BRACKET_BOUNDS[i], z = BRACKET_BOUNDS[i + 1];
  return t + b.filers * Math.max(0, Math.min(hi, z) - Math.max(lo, a)) / (z - a); }, 0);
// Under the macro core the base is net of the estate's tax at death (Canonical 4.13; the engine's
// fix, fiscal-engine.js topFixes), without the at-death interest charge.
function inheritanceTaxAt(k, y, fx) {
  const net = fx.macroCoreOn && fx.realizationOn ? inheritanceNetOfRealization(realizationGdpFor(fx)) : 1;
  return inheritanceTaxPerFiler(fx, DEMOS[k].income, filersBetween) * wageIndex(fx, y) * net;
}

// ╔═══════════════════════════════════════╗
// ║  COMPUTATION ENGINE                   ║
// ╚═══════════════════════════════════════╝

// Layered income for (persona, year, active provisions). tax: negative = net cost.
// Households whose wealth is over 10× their income (T1, Billionaires, Musk) pay the taxes assigned
// by holdings out of their portfolios (the companies they own pay them), so those taxes reduce
// net worth (getNW) and not income.
const portfolioPaid = k => DEMOS[k].nw > 10 * DEMOS[k].income;

export function getInc(k, y, P, fx = FISCAL_DEFAULTS) {
  const d = DEMOS[k];
  const base = accordIncomeAt(k, y, P, fx);
  const costs = P.has('TAX') ? reformCosts(k, y, P, fx) : null;
  const tax = costs ? -(sumCosts(costs) - (portfolioPaid(k) ? costs.assigned : 0)) + costs.healthCoverage : 0;
  const carbonDiv = carbonDivPC(fx.carbonRate, y) * d.hhSz;
  const pre = P.has('PRE') ? (prebatePC(P, fx, y) * d.hhSz + carbonDiv - progLost(k, fx, y)) : 0;
  // AMCF and PSU layers are after the income tax on their taxable part.
  const net = extraNetShare(k, y, P, fx);
  const withdrawal = P.has('AMCF') ? amcfWithdrawalAt(k, y, fx) : 0;
  const nqTaxShare = 1 - AMCF_QUALIFIED_SHARE;
  const ag = withdrawal * (AMCF_QUALIFIED_SHARE + nqTaxShare * net) + (P.has('AMCF') ? electedCashAt(k, y, fx) * net : 0);
  const pd = P.has('PSU_D') ? psuDAt(k, y, fx) * net : 0;
  const pc = 0;
  return { base, tax, pre, amcf: ag, psuD: pd, psuC: pc, total: base + tax + pre + ag + pd + pc };
}

// Layered net worth, compounded.
// Pre-reform wealth carried forward under the active provisions (growth, then dilution).
function baseNW(k, y, P, fx) {
  const d = DEMOS[k];
  if (d.nw < 0) return Math.max(d.nw, d.nw + d.income * d.save * Math.min(y, 30));
  const c = coreAt(fx, y);
  if (c) return coreBaseNW(k, y, P, fx, c, true);
  const nwGr = P.has('TAX') ? computeAccordNWG(k) : d.nwG;
  const ds = dilutableShare(k), sb = smallBizShare(k);
  return d.nw * Math.pow(1 + nwGr, y) * (1 - ds - sb + ds * dilutionFactor(y, P, fx) + sb * smallBizFactor(y, P, fx));
}

// Change in pre-reform wealth from the public fund's and worker trusts' new shares alone: the
// diluted base less the same base at the revalued price with no new shares (0 when the layers are off).
// Core on: Year-0 wealth on the provisions' core path, the equity price taken from that path
// (dilutionFactor's reval is A over C), the higher capital-gains tax as a drag on the whole of it
// (computeAccordNWG's drag, compounded), and the stakes when `diluted`.
function coreBaseNW(k, y, P, fx, c, diluted) {
  const d = DEMOS[k], path = corePath(P), h = hhAt(fx, y);
  const ds = dilutableShare(k), sb = smallBizShare(k);
  const own = diluted ? 1 - (P.has('AMCF') ? h.fundOwn : 0) - ((P.has('PSU_D') || P.has('PSU_C')) ? h.workerOwn : 0) : 1;
  const drag = P.has('TAX') ? Math.pow(1 - (d.nwG - computeAccordNWG(k)), y) : 1;
  return d.nw * drag * ((1 - ds - sb) * c.g[path] + ds * c.price[path] * own + sb * c.passPrice[path] * (diluted ? smallBizFactor(y, P, fx) : 1));
}
export function dilutionLoss(k, y, P, fx = FISCAL_DEFAULTS) {
  const d = DEMOS[k];
  if (d.nw < 0) return 0;
  const c = coreAt(fx, y);
  if (c) return coreBaseNW(k, y, P, fx, c, true) - coreBaseNW(k, y, P, fx, c, false);
  const reval = P.has('TAX') ? hhAt(fx, y).reval : 1;
  const ds = dilutableShare(k), sb = smallBizShare(k);
  const undiluted = d.nw * Math.pow(1 + (P.has('TAX') ? computeAccordNWG(k) : d.nwG), y) * (1 - ds - sb + ds * reval + sb);
  return baseNW(k, y, P, fx) - undiluted;
}

export function getNW(k, y, P, fx = FISCAL_DEFAULTS) {
  const d = DEMOS[k], r = d.ret;
  const base = baseNW(k, y, P, fx);

  let tax = 0, pre = 0, ag = 0, pd = 0, pc = 0;
  if (P.has('TAX')) {
    // Taxes assigned by holdings (business-land LVT, the smaller rent taxes, realization) are set
    // on current-law holdings. When the reform has drawn a household's wealth below its
    // current-law path, its holdings and so these taxes shrink in proportion, the year after.
    // Households whose wealth is over 10× their income pay the reform out of their portfolio, so
    // the cost compounds at the portfolio's growth rate, and the tax on their investment income
    // (the bracket's gains share of income) shrinks as the taxes draw their holdings down.
    // Dilution already lowers that income (accordIncomeAt), so only the tax drawdown counts here.
    const capShare = portfolioPaid(k) ? BRACKETS[DEMO_BRACKET[k]].cgShare : 0;
    let c = 0;
    for (let t = 1; t <= y; t++) {
      const rt = savedReturnAt(k, fx, t);
      const rc = portfolioPaid(k) ? Math.min(rt, computeAccordNWG(k)) : rt;
      const costs = reformCosts(k, t, P, fx);
      const clW = clBaseNW(k, t - 1, fx);
      const bW = baseNW(k, t - 1, P, fx);
      const held = clW > 0 ? Math.min(1, Math.max(0, (bW + c) / clW)) : 1;
      const heldAfterTax = bW > 0 ? Math.min(1, Math.max(0, (bW + c) / bW)) : 1;
      const shrink = (1 - held) * costs.assigned
        + (1 - heldAfterTax) * capShare * (costs.incomeTax + costs.payrollFix);
      c = c * (1 + rc) - (sumCosts(costs) - shrink) * d.save;
    }
    tax = c;
  }
  if (P.has('PRE')) {
    let c = 0;
    for (let t = 1; t <= y; t++) {
      const ann = prebatePC(P, fx, t) * d.hhSz + carbonDivPC(fx.carbonRate, t) * d.hhSz - progLost(k, fx, t);
      c = c * (1 + savedReturnAt(k, fx, t)) + ann * d.save;
    }
    pre = c;
  }
  if (P.has('AMCF')) {
    // Custodial accounts: each year one cohort turns 18 with its childhood units, averaged over
    // the 47-year working span. Units compound at 5% real.
    const WORK_SPAN = 47;
    let cust = 0;
    for (let c = 1; c <= y; c++) {
      const grantYears = Math.min(c, 18);
      let acct = 0;
      for (let t = c - grantYears + 1; t <= c; t++) acct = acct * unitGrowthAt(fx, t) + amcfG(t, fx);
      if (coreAt(fx, y)) for (let t = c + 1; t <= y; t++) acct *= unitGrowthAt(fx, t);
      else acct *= Math.pow(1.05, y - c);
      cust += acct;
    }
    cust /= WORK_SPAN;
    let retainedAcc = 0, liqSavings = 0, electedSavings = 0;
    for (let t = 1; t <= y; t++) {
      const grant = amcfG(t, fx) * grantCount(k, t, fx);
      const lr = liqRate(k, t);
      const netShare = extraNetShare(k, t, P, fx);
      const netW = AMCF_QUALIFIED_SHARE + (1 - AMCF_QUALIFIED_SHARE) * netShare;
      retainedAcc = retainedAcc * unitGrowthAt(fx, t) + grant * (1 - lr);
      liqSavings  = liqSavings  * (1 + savedReturnAt(k, fx, t)) + grant * lr * netW * d.save;
      electedSavings = electedSavings * (1 + savedReturnAt(k, fx, t)) + electedCashAt(k, t, fx) * netShare * d.save;
    }
    // Core on: adult-held units net of the elected cash (custodial units keep it); with no cash paid
    // this is the loop above, value for value.
    if (coreAt(fx, y)) {
      const u = adultUnitsAt(k, y, fx);
      cust = u.cust; retainedAcc = u.retained;
    }
    ag = cust + retainedAcc + liqSavings + electedSavings;
  }
  if (P.has('PSU_D')) {
    let c = 0;
    for (let t = 1; t <= y; t++) c = c * (1 + savedReturnAt(k, fx, t)) + psuDAt(k, t, fx) * extraNetShare(k, t, P, fx) * d.save;
    pd = c;
  }
  if (P.has('PSU_C')) pc = wefBalAt(k, y, fx);
  const land = P.has('TAX') ? -landValueLoss(k, y, fx) + landCreditNetWorth(k, y, fx) : 0;
  // Usable net worth (decided 2026-12-04) leaves out the owner-occupied home's change in value and the
  // deferral lien against it: retirees rarely draw on home equity for spending (Poterba, Venti and
  // Wise 2011). The fiscal tests' net-worth guard uses it; total net worth is reported as well.
  const home = P.has('TAX') ? -homeLandLoss(k, y, fx) + landCreditNetWorth(k, y, fx) : 0;
  const total = base + tax + land + pre + ag + pd + pc;
  return { base, tax, land, home, pre, amcf: ag, psuD: pd, psuC: pc, total, usable: total - home };
}

// ─── BILLIONAIRE ECONOMIC-INCOME ETR ─────────────────────────────────────────
// For Billionaires and Musk, reported income understates economic income, so the rate is taken
// on reported income plus unrealized appreciation. Current law taxes reported income; the
// Accord adds the income tax reform, LVT, the Social Security contribution above the cap, and
// assigned rent taxes, which include the tax on gains realized at death and on gifts.
export function billionaireETR(k, y, P, fx = FISCAL_DEFAULTS) {
  const d    = DEMOS[k];
  const nwGr = P.has('TAX') ? computeAccordNWG(k) : d.nwG;
  const nwY  = d.nw * Math.pow(1 + nwGr, y);
  const incY = accordIncomeAt(k, y, P, fx);
  const unrealBiz = nwY * d.bizPct * d.nwG;
  const unrealFin = nwY * d.finPct * d.ret * 0.80;
  const econInc   = incY + unrealBiz + unrealFin;
  let taxes = clTaxAt(k, y, fx) + incomeAt(k, y, fx) * PAYROLL_RATE[k];
  if (P.has('TAX')) {
    const c = reformCosts(k, y, P, fx);
    taxes += sumCosts(c) + c.healthGain;
  }
  if (P.has('PRE')) {
    taxes -= (prebatePC(P, fx, y) * d.hhSz + carbonDivPC(fx.carbonRate, y) * d.hhSz - progLost(k, fx, y));
  }
  return econInc > 0 ? taxes / econInc * 100 : 0;
}

// Effective tax rate: (taxes − transfers) / income × 100, with current-law taxes net of the EITC
// and child tax credit (lost under the Accord through progLost). AMCF and PSU are excluded.
export function getETR(k, y, P, fx = FISCAL_DEFAULTS) {
  if (k === 'BILL' || k === 'ELON') return billionaireETR(k, y, P, fx);
  const d = DEMOS[k];
  let g = accordIncomeAt(k, y, P, fx);
  let taxes = clTaxAt(k, y, fx) + incomeAt(k, y, fx) * PAYROLL_RATE[k] - CL_TAX_CREDITS[k], bens = 0;
  if (P.has('TAX')) {
    const c = reformCosts(k, y, P, fx);
    taxes += sumCosts(c) + c.healthGain;
    g += c.healthGain;
  }
  if (P.has('PRE')) bens += prebatePC(P, fx, y) * d.hhSz + carbonDivPC(fx.carbonRate, y) * d.hhSz - progLost(k, fx, y);
  return g > 0 ? (taxes - bens) / g * 100 : 0;
}

// Gini from weighted distribution points (Lorenz trapezoid method)
export function computeGini(pts) {
  const s = [...pts].filter(p => p.w > 0 && p.v >= 0).sort((a, b) => a.v - b.v);
  const tW = s.reduce((a, p) => a + p.w, 0);
  const tV = s.reduce((a, p) => a + p.v * p.w, 0);
  if (!tV || !tW) return 0;
  let area = 0, cP = 0, cI = 0, pP = 0, pI = 0;
  for (const p of s) {
    cP += p.w / tW;
    cI += p.v * p.w / tV;
    area += (cP - pP) * (pI + cI) / 2;
    pP = cP; pI = cI;
  }
  return Math.max(0, Math.min(1, 1 - 2 * area));
}

// Cash-flow decomposition. Matches getInc: net − current-law net equals the Accord delta.
export function cashFlowPt(k, y, P, norm, fx = FISCAL_DEFAULTS) {
  const d = DEMOS[k];
  const gross = accordIncomeAt(k, y, P, fx);
  const clTax = -(clTaxAt(k, y, fx) + incomeAt(k, y, fx) * PAYROLL_RATE[k]);
  const c = P.has('TAX') ? reformCosts(k, y, P, fx) : null;
  const taxRef = c ? -c.incomeTax : 0;
  const vat  = c ? -c.vat : 0;
  const lvt  = c ? -c.lvt : 0;
  const carb = c ? -c.carbon : 0;
  const payFix = c ? -c.payrollFix : 0;
  const assigned = c && !portfolioPaid(k) ? -c.assigned : 0;
  const inherit = c ? -(c.inheritance ?? 0) - (c.retirement ?? 0) : 0;
  const health = c ? c.healthGain - c.healthTax : 0;
  const coverage = c ? c.healthCoverage : 0;
  const programsLost = P.has('PRE') ? -progLost(k, fx, y) : 0;
  const pre  = P.has('PRE') ? prebatePC(P, fx, y) * d.hhSz : 0;
  const cdiv = P.has('PRE') ? carbonDivPC(fx.carbonRate, y) * d.hhSz : 0;
  const ag   = P.has('AMCF')  ? amcfWithdrawalAt(k, y, fx) + electedCashAt(k, y, fx) : 0;
  const pd   = P.has('PSU_D') ? psuDAt(k, y, fx) : 0;
  const pc   = 0;
  const psuTax = -extraIncomeTax(k, y, P, fx);
  const net  = gross + clTax + taxRef + vat + lvt + carb + payFix + assigned + inherit + health + coverage + programsLost + pre + cdiv + ag + pd + pc + psuTax;
  const div  = norm ? Math.max(Math.abs(gross), 1) / 100 : 1;
  return { grossInc:gross/div, clTax:clTax/div, taxRef:taxRef/div, vat:vat/div, lvt:lvt/div,
    carb:carb/div, payFix:payFix/div, assigned:assigned/div, inherit:inherit/div, health:health/div, coverage:coverage/div, progLost:programsLost/div, pre:pre/div, cdiv:cdiv/div,
    ag:ag/div, pd:pd/div, pc:pc/div, psuTax:psuTax/div, net:net/div };
}
