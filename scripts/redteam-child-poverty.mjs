// Red team, item 3.3: sizes a human-capital channel for the long-run return on child poverty
// reduction. GDP effect = labor share × exposed share of earnings × affected share of exposed
// earnings × earnings gain, with the gain capped at the largest studied dose.
// Writes scripts/output/redteam-child-poverty.json. Deterministic (no random draws).
//
// Data, fetched at run time from the primary sources:
//   Census 2023 National Population Projections, main series: np2023_d1_mid.csv (population by single
//     year of age) and np2023_d4_mid.csv (net international migration by single year of age).
//   Opportunity Insights / Opportunity Atlas (Chetty, Friedman, Hendren, Jones and Porter 2018):
//     national_percentile_outcomes.csv (kir_pooled_pooled, child individual income rank by parent
//     income percentile, cohorts born 1978-83, incomes 2014-15) and pctile_to_dollar_cw.csv.
// Hand-entered from published tables (cited at each constant): CPS ASEC POV-01 and PINC-05 (2026
// ASEC, reference year 2025), BLS Employment Projections Table 3.3, CPI-U annual averages, IRS Rev.
// Proc. 2024-40, the 2025 child tax credit, USDA SNAP FY2025 parameters.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const HM = await server.ssrLoadModule('/src/lib/household-model.js');

const ACCORD_YEAR1 = 2026;              // fiscal-engine.js: fy = 2025 + yr
const YEARS = { 10: 2035, 30: 2055 };
const LABOR_SHARE = 0.65;               // engine's labor share (fiscal-engine.js laborSupplyEffect)

// ── Inputs from published tables ───────────────────────────────────────────────────────────────
// CPS ASEC 2026, Table POV-01 (pov01_200_1.xlsx), "Below 200% of Poverty -- All Races", Both
// Sexes: under 18, 23,120K of 71,660K = 32.3% (official measure, 2025 income).
const CHILD_SHARE_BELOW_200 = 23120 / 71660;
// Same table family, below 100%: 9,607K of 71,660K = 13.4% (pov01_100_1.xlsx).
const CHILD_SHARE_BELOW_100 = 9607 / 71660;
// BLS Employment Projections Table 3.3, civilian labor force participation, projected 2035 (%).
// Held at 2035 rates for 2055 [assumption: BLS projects only to 2035].
const LFPR = [[16, 19, 33.9], [20, 24, 69.2], [25, 34, 82.9], [35, 44, 83.7], [45, 54, 82.0],
  [55, 64, 69.5], [65, 74, 29.1], [75, 100, 10.1]];
// CPS ASEC 2026, Table PINC-05 (pinc05_1_{3..6}_1.xlsx), mean 2025 earnings of people who worked.
const EARN_BY_AGE = [[15, 24, 27230], [25, 44, 78560], [45, 64, 91680], [65, 100, 68330]];
// CPI-U, U.S. city average, annual averages (BLS series CUUR0000SA0).
const CPI = { 1999: 166.6, 2013: 232.957, 2019: 255.657, 2020: 258.811, 2024: 313.689 };
const to2024 = (x, yr) => x * CPI[2024] / CPI[yr];

// ── Earnings gain per $1,000 a year of childhood family income, 2024 dollars ─────────────────
// Each entry: the study's estimate converted to percent of adult earnings per $1,000 (2024$) a
// year of family income sustained over the study's exposure window.
const STUDIES = {
  bastianMichelmore: { pct: 2.2 / (to2024(1000, 2013) / 1000), note: 'JOLE 2018 abstract: +2.2% earnings per $1,000 (2013$) of EITC exposure at ages 13-18; reduced form on maximum credit; mostly through parents\' pretax earnings' },
  aizer: { pct: 14 / (to2024(3684, 2019) / 1000), note: 'Aizer et al. 2016: ~14% higher income (NBER w20103 p. 18, Table 9) from transfers of $3,684/yr (2019$, Garfinkel et al. 2022, NBER w29854 sec. III.B.1) for ~3 years; 1911-35 cohorts' },
  baileyTOT: { pct: 7.1 / (to2024(2982, 2019) / 1000), note: 'Bailey et al. 2020/2024: +7.1% earnings TOT for full Food Stamps exposure conception to age 5 (NBER w26942 p. 28); household benefit $2,982/yr (2019$) per Garfinkel et al. 2022 sec. III.B.3' },
  barrInfancy: { pct: 1.25, note: 'Barr, Eggleston and Smith 2022: 1.2-1.3% per $1,000 in the first year of life (NBER w30373 p. 13); one year of transfer, dollar year not converted' },
  chettyFriedmanRockoff: { pct: 0.54, note: 'CFR 2011 NTA Proceedings p. 122: 0.54% lifetime earnings per $1,000 tax credit via test scores (one year)' },
  priceSong: { pct: null, note: 'Price and Song 2018 via Garfinkel et al. 2022 sec. III.B.5: -$33/yr per $1,000 one-year transfer, not significant; sign only' },
  babysFirstYears: { pct: 0, note: 'Noble et al. 2025 NBER w33844: no effect on age-4 development from $333/month' },
};
const GAIN_CASES = { low: 0, central: 1.0, high: +STUDIES.baileyTOT.pct.toFixed(1) };
// Dose cap: the largest dose with an adult earnings outcome, Aizer et al. $3,684 (2019$) a year,
// in 2024 dollars. Sensitivity: Akee et al. 2010's ~$4,000 per adult a year (late 1990s) in 2024$.
const CAP = Math.round(to2024(3684, 2019) / 100) * 100;
const CAP_AKEE = Math.round(to2024(4000, 1999) / 100) * 100;

// ── Census projections: population and net international migration by single year of age ─────
async function csv(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const [head, ...rows] = (await res.text()).trim().split(/\r?\n/).map(l => l.replace(/"/g, '').split(','));
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
const BASE = 'https://www2.census.gov/programs-surveys/popproj/datasets/2023/2023-popproj/';
const d1 = await csv(BASE + 'np2023_d1_mid.csv');
const d4 = await csv(BASE + 'np2023_d4_mid.csv');
const popRow = Object.fromEntries(d1.filter(r => r.SEX === '0' && r.ORIGIN === '0' && r.RACE === '0').map(r => [+r.YEAR, r]));
const nimRow = Object.fromEntries(d4.filter(r => r.SEX === '0' && r.RACE_HISP === '0').map(r => [+r.YEAR, r]));
const pop = (a, Y) => +(popRow[Y][`POP_${Math.min(a, 100)}`] ?? 0);
const nim = (a, t) => (a < 0 ? 0 : +(nimRow[t][`NIM_${Math.min(a, 100)}`] ?? 0));
const band = (tbl, a) => tbl.find(([lo, hi]) => a >= lo && a <= hi)?.[2] ?? 0;

// Childhood years (ages 0-17) lived under the Accord in the US by someone aged a in year Y who
// arrived at age `arr` (0 for natives and residents before Year 1).
function accordChildYears(a, Y, arr = 0) {
  let n = 0;
  for (let k = Math.max(0, arr); k <= Math.min(17, a); k++) if (Y - a + k >= ACCORD_YEAR1) n++;
  return n;
}
const WEIGHTS = {
  anyExposure: n => (n > 0 ? 1 : 0),            // the current text's implicit rule
  sixYearRamp: n => Math.min(1, n / 6),         // full gain after six years, the studies' windows
  proRata18: n => n / 18,                       // gain in proportion to childhood years
};

function exposure(Y) {
  const out = {};
  for (const [wName, w] of Object.entries(WEIGHTS)) {
    let lf = 0, lfExp = 0, earn = 0, earnExp = 0;
    for (let a = 16; a <= 100; a++) {
      const lfpr = band(LFPR, a) / 100, e = band(EARN_BY_AGE, a);
      const total = pop(a, Y);
      // Post-Year-1 arrivals now aged a, by arrival year (net migration, mortality ignored).
      let arrivals = 0, arrivalsExposed = 0;
      for (let t = ACCORD_YEAR1; t <= Y; t++) {
        const arr = a - (Y - t), m = nim(arr, t);
        arrivals += m;
        arrivalsExposed += m * w(accordChildYears(a, Y, arr));
      }
      const residents = Math.max(0, total - arrivals);
      const exposed = residents * w(accordChildYears(a, Y)) + arrivalsExposed;
      lf += total * lfpr; lfExp += exposed * lfpr;
      earn += total * lfpr * e; earnExp += exposed * lfpr * e;
    }
    out[wName] = { laborForceShare: lfExp / lf, earningsShare: earnExp / earn };
  }
  return out;
}
const EXPOSURE = Object.fromEntries(Object.entries(YEARS).map(([yr, Y]) => [yr, exposure(Y)]));

// ── Adult earnings of children from the bottom of the parent income distribution ─────────────
// Gaussian copula fitted to the Atlas's mean individual-income rank by parent percentile, then
// mean dollars by parent group from the Atlas percentile-to-dollar crosswalk (individual income).
const OI = 'https://opportunityinsights.org/wp-content/uploads/2018/10/';
const npo = await csv(OI + 'national_percentile_outcomes.csv');
const cw = await csv(OI + 'pctile_to_dollar_cw.csv');
const kir = npo.map(r => [+r.par_pctile, +r.kir_pooled_pooled]).filter(([p, v]) => p >= 1 && v > 0);
const dollars = Array.from({ length: 101 }, (_, p) => +cw.find(r => +r.percentile === p).kid_indiv_income);
const erf = x => { const s = Math.sign(x); x = Math.abs(x); const t = 1 / (1 + 0.3275911 * x);
  return s * (1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)); };
const Phi = z => 0.5 * (1 + erf(z / Math.SQRT2));
const PhiInv = p => { let lo = -9, hi = 9; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (Phi(m) < p) lo = m; else hi = m; } return (lo + hi) / 2; };
const GRID = Array.from({ length: 801 }, (_, i) => -6 + 12 * i / 800);
const GW = GRID.map(e => Math.exp(-e * e / 2)); const GWS = GW.reduce((s, x) => s + x, 0);
const dollarAtRank = r => { const x = Math.min(100, Math.max(0, r * 100)), i = Math.floor(x); return i >= 100 ? dollars[100] : dollars[i] + (dollars[i + 1] - dollars[i]) * (x - i); };
function childMoments(p, rho) {
  const zp = PhiInv((p - 0.5) / 100), s = Math.sqrt(1 - rho * rho);
  let rank = 0, inc = 0;
  GRID.forEach((e, i) => { const r = Phi(rho * zp + s * e); rank += GW[i] * r; inc += GW[i] * dollarAtRank(r); });
  return { rank: rank / GWS, inc: inc / GWS };
}
let rhoFit = 0, best = Infinity;
for (let rho = 0.2; rho <= 0.6; rho += 0.0025) {
  const sse = kir.reduce((s, [p, v]) => s + (childMoments(p, rho).rank - v) ** 2, 0);
  if (sse < best) { best = sse; rhoFit = rho; }
}
const incByP = Array.from({ length: 100 }, (_, i) => childMoments(i + 1, rhoFit).inc);
const meanAll = incByP.reduce((s, x) => s + x, 0) / 100;
const relEarnings = q => { const n = Math.round(q * 100); return incByP.slice(0, n).reduce((s, x) => s + x, 0) / n / meanAll; };
const AFFECTED = {
  childShareBelow200: CHILD_SHARE_BELOW_200,
  relativeAdultEarnings: relEarnings(CHILD_SHARE_BELOW_200),
  relativeAdultEarningsBottom40: relEarnings(0.40),
  copulaRho: +rhoFit.toFixed(4),
  copulaFitRmseRank: Math.sqrt(best / kir.length),
};
AFFECTED.earningsShare = AFFECTED.childShareBelow200 * AFFECTED.relativeAdultEarnings;
AFFECTED.earningsShareBottom40 = 0.40 * AFFECTED.relativeAdultEarningsBottom40;

// ── Accord net gain for families with children below 200% of poverty (household model) ────────
// HHS 2025 poverty guidelines (48 states): $26,650 for 3 people, $32,150 for 4.
const FPL = { 3: 26650, 4: 32150 };
// Current-law programs for a family with two children, 2025 law, used as a check on the model's
// per-person program interpolation (PROG_LOST / hhSz), which averages over all households.
function eitc2(earn, joint) {   // Rev. Proc. 2024-40 §3.06: two children
  const phaseIn = Math.min(earn, 17880) * 0.40, start = joint ? 30470 : 23350;
  return Math.max(0, Math.min(7152, phaseIn) - Math.max(0, earn - start) * 0.2106);
}
function ctc2(earn, taxBefore) { // 2025: $2,200 a child, refundable portion up to $1,700 a child
  return Math.min(4400, taxBefore + Math.min(3400, 0.15 * Math.max(0, earn - 2500)));
}
function snap(earn, size) {     // USDA FNS FY2025, 48 states: max allotment, standard deduction
  const maxA = { 3: 768, 4: 975 }[size], sd = { 3: 204, 4: 217 }[size];
  const net = Math.max(0, earn / 12 * 0.8 - sd);   // no excess shelter deduction [assumption]
  return Math.max(0, maxA - 0.3 * net) * 12;
}
// Net gain = the household model's net (prebate, carbon dividend, health layer, less taxes, VAT,
// LVT, carbon cost) with its program loss replaced by the 2025-law check above. The health layer's
// gain (converted wages, premiums, absorbed out-of-pocket costs) is cash to the family; the model's
// separate in-kind coverage value is not counted. 2025 nominal program amounts against 2024-dollar
// model flows (about 3% apart) [assumption].
const FAMILIES = [];
for (const [size, joint] of [[3, false], [4, true]]) for (const mult of [0.5, 1.0, 1.5, 2.0]) {
  const income = Math.round(FPL[size] * mult);
  const taxBefore = HM.clIncomeTax(income, size);
  const programsCheck = eitc2(income, joint) + ctc2(income, taxBefore) + snap(income, size);
  const row = { size, joint, income, fplMultiple: mult, programsCheck2025Law: Math.round(programsCheck), byYear: {}, net: [], netExHealth: [] };
  for (let y = 1; y <= 30; y++) {
    const f = HM.householdFlowsAt({ income, hhSz: size }, y);
    const net = f.net + f.programs - programsCheck;
    row.net.push(net); row.netExHealth.push(net - f.healthGain + f.healthTax);
    if ([1, 10, 30].includes(y)) row.byYear[y] = {
      netModel: Math.round(f.net), prebate: Math.round(f.prebate), programsModel: Math.round(f.programs),
      healthGain: Math.round(f.healthGain), healthTax: Math.round(f.healthTax),
      netCheckedPrograms: Math.round(net), netCheckedProgramsExHealthLayer: Math.round(net - f.healthGain + f.healthTax),
    };
  }
  FAMILIES.push(row);
}
const avg = (a, T) => a.slice(0, T).reduce((s, x) => s + x, 0) / T;
// Dose by horizon T: equal-weight mean over the eight family types [assumption] of each family's
// average yearly net gain over Years 1..T, each capped at the dose cap and floored at zero.
const doseAt = (T, cap = CAP, key = 'net') => FAMILIES.reduce((s, r) => s + Math.min(cap, Math.max(0, avg(r[key], T))), 0) / FAMILIES.length;
const DOSE = { 10: doseAt(10), 30: doseAt(30) };
const DOSE_EX_HEALTH = { 10: doseAt(10, CAP, 'netExHealth'), 30: doseAt(30, CAP, 'netExHealth') };
const FAMILY_AVG = FAMILIES.map(r => ({ size: r.size, income: r.income, fplMultiple: r.fplMultiple,
  avgNet1to10: Math.round(avg(r.net, 10)), avgNet1to30: Math.round(avg(r.net, 30)),
  avgNetExHealth1to10: Math.round(avg(r.netExHealth, 10)), avgNetExHealth1to30: Math.round(avg(r.netExHealth, 30)),
  yearsBelowCap: r.net.filter(x => x < CAP).length }));

// ── GDP effect ───────────────────────────────────────────────────────────────────────────────
function gdp(rate, wName, yr, { affected = AFFECTED.earningsShare, dose = DOSE[yr] } = {}) {
  return 100 * LABOR_SHARE * EXPOSURE[yr][wName].earningsShare * affected * rate / 100 * dose / 1000;
}
const GDP = {};
for (const wName of Object.keys(WEIGHTS)) {
  GDP[wName] = {};
  for (const [c, rate] of Object.entries(GAIN_CASES)) GDP[wName][c] = { 10: gdp(rate, wName, 10), 30: gdp(rate, wName, 30) };
}
// The current text's inputs, for comparison: 0.65 × 20% × (20% or 65%) × 4% (high 8.8%).
const OLD = { 10: 100 * 0.65 * 0.20 * 0.20 * 0.04, 30: 100 * 0.65 * 0.20 * 0.65 * 0.04, high30: 100 * 0.65 * 0.20 * 0.65 * 0.088 };
const both = f => ({ 10: f(10), 30: f(30) });
const SENS = {
  capAkee_central_sixYearRamp: both(yr => gdp(1.0, 'sixYearRamp', yr, { dose: doseAt(+yr, CAP_AKEE) })),
  doseExHealthLayer_central_sixYearRamp: both(yr => gdp(1.0, 'sixYearRamp', yr, { dose: DOSE_EX_HEALTH[yr] })),
  doseFullCap_central_sixYearRamp: both(yr => gdp(1.0, 'sixYearRamp', yr, { dose: CAP })),
  bottom40_central_sixYearRamp: both(yr => gdp(1.0, 'sixYearRamp', yr, { affected: AFFECTED.earningsShareBottom40 })),
  laborForceWeightedNotEarnings_central_anyExposure: both(yr => 100 * LABOR_SHARE * EXPOSURE[yr].anyExposure.laborForceShare * AFFECTED.earningsShare * 1.0 / 100 * DOSE[yr] / 1000),
  // Every worker exposed, full cap dose. Compare Holzer et al. 2008 (NASEM 2019 p. 90): the
  // productivity cost of child poverty, 1.3% of GDP, from correlations, children below 100%.
  steadyStateAllExposed: Object.fromEntries(Object.entries(GAIN_CASES).map(([c, r]) => [c, 100 * LABOR_SHARE * AFFECTED.earningsShare * r / 100 * CAP / 1000])),
};

const round = (o, d = 3) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' ? +v.toFixed(d) : v)));
const out = round({
  generated: new Date().toISOString().slice(0, 10),
  structure: 'GDP % = 100 × 0.65 × exposed share of earnings × affected share of exposed earnings × gain%/100 × min(dose, cap)/1000',
  inputs: { CHILD_SHARE_BELOW_200, CHILD_SHARE_BELOW_100, LFPR, EARN_BY_AGE, CPI, CAP, CAP_AKEE, GAIN_CASES, FPL },
  studies: STUDIES,
  affected: AFFECTED,
  exposure: EXPOSURE,
  families: FAMILIES.map(({ net, netExHealth, ...r }) => r),
  familyAverages: FAMILY_AVG,
  dose: DOSE,
  doseExHealthLayer: DOSE_EX_HEALTH,
  gdpEffectPct: GDP,
  currentTextForComparison: OLD,
  sensitivity: SENS,
}, 4);
writeFileSync('scripts/output/redteam-child-poverty.json', JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ affected: out.affected, exposure: out.exposure, dose: out.dose, doseExHealth: out.doseExHealthLayer, gdp: out.gdpEffectPct, old: OLD, sens: out.sensitivity, studies: Object.fromEntries(Object.entries(out.studies).map(([k, v]) => [k, v.pct])), CAP, CAP_AKEE }, null, 1));
console.table(FAMILY_AVG);
console.table(FAMILIES.map(r => ({ size: r.size, income: r.income, progC: r.programsCheck2025Law, ...Object.fromEntries(Object.entries(r.byYear).flatMap(([y, v]) => [[`model${y}`, v.netModel], [`progM${y}`, v.programsModel], [`chk${y}`, v.netCheckedPrograms], [`exH${y}`, v.netCheckedProgramsExHealthLayer]])) })));
await server.close();
