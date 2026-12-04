// Red team, item 1: prices under the Accord and what they do to the fiscal path.
// Writes scripts/output/redteam-cost-of-living.json. Run: node scripts/redteam-cost-of-living.mjs
// Price model: src/lib/cost-of-living.js. Engine variants run through BASE_PARAMS overrides; the
// defaults are never edited. Dollar figures for households are Year-0 (2025) dollars.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const C = await server.ssrLoadModule('/src/lib/cost-of-living.js');
const B = await server.ssrLoadModule('/src/lib/brackets.js');

const p = F.BASE_PARAMS;
const fx = { ...p, hh: F.householdFiscalSeries(p), grants: F.realGrantSeries(p) };
const base = F.runFiscalSimulation(p, 35);
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, pct = v => r2(v * 100);
const YEARS = [1, 2, 3, 5, 10, 20, 30, 35];

// ── 1. CPI-U by group ──
const cpi = (y, pt) => {
  const c = C.cpiChange(fx, y, { passThrough: pt });
  return { year: y, allItems: pct(c.all.total), parts: { vat: pct(c.all.vat), carbon: pct(c.all.carbon), housing: pct(c.all.housing), health: pct(c.all.health) },
    groups: Object.fromEntries(c.groups.map(g => [g.key, pct(g.total)])) };
};
const cpiCentral = YEARS.map(y => cpi(y, C.VAT_PASS_THROUGH.central));
const cpiLow = YEARS.map(y => cpi(y, C.VAT_PASS_THROUGH.low));
const lines1 = C.cpiChange(fx, 1).lines.map(l => ({ key: l.key, label: l.label, weight: l.w, vat: pct(l.vat), carbon: pct(l.carbon), housing: pct(l.housing), health: pct(l.health), total: pct(l.total) }));
// Share of the CPI-U basket in the VAT base, and the all-items change with health excluded.
const c1 = C.cpiChange(fx, 1);
const vatShareCpi = c1.lines.filter(l => l.tax === 'vat').reduce((s, l) => s + l.w, 0) / c1.totalWeight;

// ── 2. Households by quintile ──
const quint = y => C.CE_QUINTILES.map(q => {
  const r = C.quintileCostOfLiving(q, y, fx);
  const f = r.flows;
  return {
    key: q.key, label: q.label, year: y, income: q.income, persons: q.persons, cashSpending: Math.round(r.spend),
    priceChangePct: pct(r.priceChange), parts: Object.fromEntries(Object.entries(r.parts).map(([k, v]) => [k, pct(v)])),
    priceCost: Object.fromEntries(Object.entries(r.cost).map(([k, v]) => [k, Math.round(v)])),
    householdModel: Object.fromEntries(Object.entries(f).filter(([k]) => k !== 'bracket').map(([k, v]) => [k, Math.round(v)])),
    // The household model's VAT and carbon charges against the bottom-up price cost of the same taxes.
    vatModelVsPrices: r2(f.vat / Math.max(1, r.cost.vat)),
    carbonModelVsPrices: r2(f.carbon / Math.max(1, r.cost.carbon)),
  };
});
const quintiles = Object.fromEntries([1, 3, 10, 30].map(y => [y, quint(y)]));

// ── 3. Carbon: household price cost vs engine revenue vs the household model's footprint ──
const y1q = quintiles[1];
const hhCarbonPrices = y1q.reduce((s, q, i) => s + q.priceCost.carbon * C.CE_QUINTILES[i].cus, 0);
const engineCarbonY1Real = base.rows[0].carbonRev * 1e12 / base.rows[0].priceLevel;
const pollutionY1Real = base.rows[0].pollutionFeeRev * 1e12 / base.rows[0].priceLevel;
const modelTons = B.BRACKETS.reduce((s, b, i) => s + b.filers * B.CARBON_TONS[i], 0);
const carbon = {
  householdPriceCostY1B: Math.round(hhCarbonPrices / 1e9),
  engineCarbonPlusPollutionY1B: Math.round((engineCarbonY1Real + pollutionY1Real) / 1e9),
  householdModelCarbonCostY1B: Math.round(modelTons * p.carbonRate / 1e9),
  householdModelTonsMt: Math.round(modelTons / 1e6),
  engineTaxedTonsMt: Math.round(5e9 * (1 - p.carbonRate / 330) / 1e6),
};

// ── 4. Engine variants ──
const summarize = (label, s) => {
  const row = y => s.rows[y - 1];
  return { label, fiscalGoalYear: s.milestones.fiscalGoalYear,
    debtY1: row(1).debtToGdp, debtY10: row(10).debtToGdp, debtY30: row(30).debtToGdp, debtY35: row(35).debtToGdp,
    intToRevY1: row(1).intToRev, intToRevY30: row(30).intToRev, intToRevY35: row(35).intToRev,
    peakDebt: r1(Math.max(...s.rows.map(r => r.debtToGdp))),
    // Fiscal test of 2026-11-13 (healthcare-supplement DECISIONS.md): net interest less inflation on
    // last year's debt, % of GDP, at most 2 from Year 20 (Furman and Summers 2020). Same formula as
    // realInterestGdp in scripts/optimize-below-p80.mjs.
    realIntGdpMaxY20: r2(Math.max(...s.rows.slice(19).map((r, i) => { const q = s.rows[18 + i];
      return (r.interest - (r.priceLevel / q.priceLevel - 1) * q.grossDebt) / r.nominalGdp * 100; }))) };
};
const run = over => F.runFiscalSimulation({ ...p, ...over }, 35);

// 4a. VAT on publicly paid health care. PCE health care 2025: services $3,569.1B + medical products
// $827.7B (BEA via FRED DHLCRC1A027NBEA, DMPARC1A027NBEA) over 2025 GDP $30,861.3B (FRED GDPA).
// Third-party share: 2024 PCE health $4,100.3B less out-of-pocket $556.6B (CMS NHE fact sheet) and
// Medigap $38.3B (CMS NHE Table 21, health.js). Under the Supplement nearly all third-party payment is
// public (Health Fund, Medicare, Medicaid long-term care, VA). The engine's health spending carries no
// VAT, so the VAT on that care is revenue the government pays itself.
const PCE_HEALTH_GDP = (3569.081 + 827.690) / 30861.292;
const THIRD_PARTY_SHARE = (3327.162 + 773.159 - 556.6 - 38.3) / (3327.162 + 773.159);
const publicHealthBase = PCE_HEALTH_GDP * THIRD_PARTY_SHARE;
// The engine zero-rates this care since 2026-11-12 (vatBase in fiscal-engine.js subtracts
// PUBLIC_HEALTH_PCE_GDP), so the defaults already carry item 1.1. `beforeFix` adds the care back to
// the base to show the pre-ruling path for reference.
if (Math.abs(F.PUBLIC_HEALTH_PCE_GDP.supplement - publicHealthBase) > 1e-9) throw new Error('public health base differs from engine');
const beforeFix = { vatBaseFrac: p.vatBaseFrac + F.publicHealthPce(p) };
const healthVat = base;
const healthVatBefore = run(beforeFix);
const healthVatY1 = r2(p.vatRate * 0.75 * publicHealthBase * 100);

// 4b. Indexation. CPI-indexed outlays besides Social Security, FY2025 (CBO Feb 2026, Table 3-2):
// SSI $64.6B, federal civilian retirement $129.5B, military retirement $80.5B, veterans' income
// security $200.6B, over FY2025 GDP $30.36T. Social Security at the engine's own cost path,
// averaged over 35 years. COLAs follow the one-time CPI jump.
const dCpi = cpiCentral[0].allItems / 100;
const dCpiNoHealth = (cpiCentral[0].allItems - cpiCentral[0].parts.health) / 100;
const otherIndexedGdp = (64.6 + 129.5 + 80.5 + 200.6) / 30360;
const ssGdpAvg = base.rows.reduce((s, r) => s + r.ssCost / r.nominalGdp, 0) / base.rows.length;
const indexedGdp = otherIndexedGdp + ssGdpAvg;
const colaOnly = run({ spendingAdjustment: dCpi * indexedGdp });
const colaPrebate = run({ spendingAdjustment: dCpi * indexedGdp, prebatePerCapita: p.prebatePerCapita * (1 + dCpi) });
// TIPS principal accretes with CPI: 6.71% of marketable debt (MSPD Table 1, 2026-10-31).
const tipsY1B = Math.round(dCpi * 0.0671 * p.startingDebt / 1e9);

// 4c. Fed reaction to the Year-1 jump (overlay; the engine's rate is fixed). Debt reprices by cohort:
// bills, 23.0% of marketable debt, roll each year; notes and bonds roll at 1/5.76 a year (weighted
// average maturity 69.1 months, Treasury TBAC Nov 2026) and keep the rate they were issued at.
const BILLS = 0.23, COUPON_ROLL = (1 - BILLS) * 12 / 69.1, COUPON_LIFE = Math.round(69.1 / 12);
function fedOverlay(shocks) { // shocks[y] = rate rise in points in year y
  let extraDebt = 0; const out = [];
  for (const r of base.rows) {
    const y = r.year;
    let extraRate = 0;
    for (const [s, d] of Object.entries(shocks)) {
      const age = y - +s;
      if (age === 0) extraRate += d / 100 * BILLS;
      if (age >= 0 && age < COUPON_LIFE) extraRate += d / 100 * COUPON_ROLL;
    }
    extraDebt = extraDebt * (1 + r.effectiveRate / 100) + extraRate * r.grossDebt;
    out.push({ year: y, addedDebtPctGdp: r2(extraDebt / r.nominalGdp * 100) });
  }
  return out;
}
const taylor = { 1: 1.5 * cpiCentral[0].allItems };
const fed = {
  lookThrough: fedOverlay({}),
  onePointTwoYears: fedOverlay({ 1: 1, 2: 1 }),
  taylorHeadline: fedOverlay(taylor),
  taylorHeadlineRisePts: r1(taylor[1]),
  // Official CPI does not count the shift of copays and premiums to the Fund (BLS medical care factsheet), so a Fed reading it sees the larger jump.
  taylorOfficialCpi: fedOverlay({ 1: 1.5 * dCpiNoHealth * 100 }),
  taylorOfficialCpiRisePts: r1(1.5 * dCpiNoHealth * 100),
};
const pick = (o, ys) => Object.fromEntries(ys.map(y => [`Y${y}`, o[y - 1].addedDebtPctGdp]));

// 4d. Phasing the VAT and FAT in over three years (5%, 10%, 15%) to hold the yearly CPI jump near
// precedent (Australia's GST added a little over 3 points, RBA RDP 2011-07; Japan's 2014 rise about
// 2, Statistics Bureau of Japan). Overlay on the default run: VAT and FAT revenue forgone, optionally
// with the prebate phased in on the same schedule, compounded at the engine's rate.
function phaseOverlay(withPrebate) {
  let extra = 0; const out = [];
  for (const r of base.rows) {
    const share = r.year === 1 ? 1 / 3 : r.year === 2 ? 2 / 3 : 1;
    const lost = (r.vatGross + r.fatRev) * (1 - share) - (withPrebate ? r.prebateSpend * (1 - share) : 0);
    extra = extra * (1 + r.effectiveRate / 100) + lost;
    out.push({ year: r.year, addedDebtPctGdp: r2(extra / r.nominalGdp * 100) });
  }
  return out;
}
const phase = { vatOnly: pick(phaseOverlay(false), [1, 3, 30, 35]), vatAndPrebate: pick(phaseOverlay(true), [1, 3, 30, 35]),
  cpiJumpPerYearPts: r1(cpiCentral[0].parts.vat / 3) };

// 4e. Two consistent worlds. The engine adds the consumption taxes on top of an unchanged GDP and
// unchanged income and payroll bases, and never moves the price level. A consistent model picks one:
//   World A, prices rise (the Fed accommodates, as Part 12 assumes): nominal GDP at market prices
//     rises by the new consumption-tax revenue, and indexed programs follow the jump only if their
//     index includes it.
//   World B, factor prices fall: wages and profits fall by the tax, and income and payroll receipts
//     fall with them. CBO and JCT approximate this with a 25% offset on excise-type receipts (CBO
//     2009, "The Role of the 25 Percent Revenue Offset in Estimating the Budgetary Effects of
//     Legislation").
// Count one world or the other, never both.
const ctax = r => r.vatGross + r.fatRev + r.carbonRev + r.pollutionFeeRev;
// Who gets the jump in World A. Social Security: only people already collecting get the higher COLA;
// new retirees' first benefits follow the wage index, which the jump does not move. The extra cost
// fades as Year-1 beneficiaries leave the rolls: 4,167,618 benefits terminated in 2024 (SSA Annual
// Statistical Supplement 2025, Table 6.F1) over an average 67.77M beneficiaries (Table 5.A1, Dec 2023
// 67,076,966 and Dec 2024 68,455,973), 6.15% a year [D]. Federal civilian and military retirement set
// first benefits from salary, so they fade at the same rate [U: SSA rate used]. SSI and veterans'
// compensation are flat schedules, so their increase is permanent. The prebate is a flat amount:
// permanent.
const SS_TERMINATION = 4167618 / ((67076966 + 68455973) / 2);
const FED_RETIREMENT_GDP = (129.5 + 80.5) / 30360, FLAT_SCHEDULE_GDP = (64.6 + 200.6) / 30360;
function worldA(s, { colas }) {
  let extra = 0, prevExtra = 0, worstIntToRev = 0; const out = {};
  for (const r of s.rows) {
    const fade = Math.pow(1 - SS_TERMINATION, r.year - 1);
    const added = colas ? dCpi * ((r.ssCost + FED_RETIREMENT_GDP * r.nominalGdp) * fade + FLAT_SCHEDULE_GDP * r.nominalGdp) : 0;
    const extraInterest = prevExtra * r.effectiveRate / 100;
    // TIPS principal accretes with the CPI jump in Year 1: 6.71% of marketable debt (MSPD, 2026-10-31).
    const tips = r.year === 1 ? dCpi * 0.0671 * p.startingDebt / 1e12 : 0;
    extra = prevExtra + extraInterest + added + tips;
    const marketGdp = r.nominalGdp + ctax(r);
    const intToRev = (r.interest + extraInterest) / r.totalRev * 100;
    worstIntToRev = Math.max(worstIntToRev, intToRev);
    if ([1, 10, 30, 35].includes(r.year)) out[`debtY${r.year}`] = r1((r.grossDebt + extra) / marketGdp * 100);
    if (r.year === 35) out.intToRevY35 = r1(intToRev);
    prevExtra = extra;
  }
  return out;
}
const prebateUp = { prebatePerCapita: p.prebatePerCapita * (1 + dCpi) };
const offsetRun = over => {
  const s0 = run(over);
  const avg = s0.rows.reduce((a, r) => a + ctax(r) / r.nominalGdp, 0) / s0.rows.length;
  return { ...summarize('', run({ ...over, spendingAdjustment: (over.spendingAdjustment ?? 0) + 0.25 * avg })), avgCtaxPct: pct(avg) };
};
const worlds = {
  ssTerminationRatePct: pct(SS_TERMINATION),
  marketGdpUpliftY1Pct: pct(ctax(base.rows[0]) / base.rows[0].nominalGdp),
  A: [
    { label: 'Indexes exclude the jump', ...worldA(base, { colas: false }) },
    { label: 'Cost-of-living adjustments follow the jump', ...worldA(base, { colas: true }) },
    { label: 'Adjustments and prebate follow the jump', ...worldA(run(prebateUp), { colas: true }) },
    { label: 'Before item 1.1, indexes exclude the jump', ...worldA(healthVatBefore, { colas: false }) },
    { label: 'Before item 1.1, adjustments and prebate follow the jump', ...worldA(run({ ...beforeFix, ...prebateUp }), { colas: true }) },
  ],
  B: [
    { ...offsetRun({}), label: '25% income and payroll offset' },
    { ...offsetRun(beforeFix), label: 'Before item 1.1, 25% offset' },
  ],
};
// Year-1 jump if the VAT gap is untaxed informal output whose prices do not rise (compliance 75%).
const cpiCompliance1 = C.cpiChange(fx, 1, { passThrough: 0.75 }).all.total;

// ── 5. Demand side: the Accord's deficit against current law ──
const impulse = [1, 2, 3, 5].map(y => {
  const r = base.rows[y - 1];
  return { year: y, accordDeficitPctGdp: r2(r.deficit / r.nominalGdp * 100), currentLawDeficitPctGdp: r2(r.clDeficit / r.clNominalGdp * 100) };
});

const out = {
  generated: new Date().toISOString().slice(0, 10),
  note: 'Prices vs the current-law price path, percent. Households in Year-0 (2025) dollars. See src/lib/cost-of-living.js for sources.',
  cpi: { central: cpiCentral, lowPassThrough: cpiLow, linesYear1: lines1, vatShareOfCpiBasketPct: pct(vatShareCpi) },
  quintiles, carbon,
  healthVat: { publicHealthBasePctGdp: pct(publicHealthBase), vatOnPublicHealthY1PctGdp: healthVatY1, thirdPartyShare: r2(THIRD_PARTY_SHARE) },
  indexation: { cpiJumpPct: pct(dCpi), cpiJumpExHealthPct: pct(dCpiNoHealth), indexedOutlaysPctGdp: pct(indexedGdp), ssAvgPctGdp: pct(ssGdpAvg), tipsAccretionY1B: tipsY1B },
  vatPhaseIn: phase,
  worlds, cpiYear1UntaxedInformalPct: pct(cpiCompliance1),
  fed: { lookThrough: pick(fed.lookThrough, [1, 5, 30, 35]), onePointTwoYears: pick(fed.onePointTwoYears, [1, 5, 30, 35]), taylorHeadline: pick(fed.taylorHeadline, [1, 5, 30, 35]), taylorHeadlineRisePts: fed.taylorHeadlineRisePts, taylorOfficialCpi: pick(fed.taylorOfficialCpi, [1, 5, 30, 35]), taylorOfficialCpiRisePts: fed.taylorOfficialCpiRisePts },
  variants: [
    summarize('Defaults (publicly paid care zero-rated)', base),
    summarize('Before item 1.1 (VAT on publicly paid care)', healthVatBefore),
    summarize('COLAs follow the VAT jump', colaOnly),
    summarize('COLAs and prebate follow the VAT jump', colaPrebate),
  ],
  demand: impulse,
};
writeFileSync('scripts/output/redteam-cost-of-living.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify({ cpi1: cpiCentral[0], cpi3: cpiCentral[2], cpi30: cpiCentral[6], cpiLow1: cpiLow[0].allItems, vatShareCpi: pct(vatShareCpi),
  q1: quintiles[1].map(q => [q.key, q.priceChangePct, q.priceCost.total, q.householdModel.net, q.vatModelVsPrices, q.carbonModelVsPrices]),
  carbon, healthVat: out.healthVat, indexation: out.indexation, fed: out.fed, phase, worlds, cpiCompliance1: pct(cpiCompliance1), variants: out.variants, demand: impulse }, null, 1));
await server.close();
