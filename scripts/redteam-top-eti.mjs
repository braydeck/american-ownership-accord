// Red team, top elasticity of taxable income (2026-11-30). Engine files are not edited.
// Writes scripts/output/redteam-top-eti.json.
//
//   1. Fiscal path at etiTop 0.15 (default), 0.25, 0.30, 0.40 via BASE_PARAMS.incomeTaxEtiTop.
//   2. The ETI factor by bracket (Accord vs current-law marginal rate) at 0.15 and 0.30.
//   3. How the engine applies the response: it scales each filer's whole tax by the factor
//      (revenue = T(z) x f), so the income that disappears is taxed at the average rate. The
//      textbook form shrinks income (z' = z x f) and taxes what remains, so the lost income comes
//      off the top at the marginal rate. Static, snapshot year, filers above $200K.
//   4. Current-law marginal rate on gains: the engine compares the Accord rate with the ordinary
//      rate (37% top) for all income, though 8-56% of top-bracket AGI is gains taxed at 23.8% today.
//   5. Laffer side: revenue from the top rate (the rate above the schedule's $288K end point),
//      engine form and textbook form, and the Saez (2001) formula 1/(1 + a e) with a from the
//      engine's own BRACKETS.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

// The textbook-form engine run swaps one line of income-tax.js in memory: tax at the shrunken
// income instead of the full tax times the factor.
const ENGINE_LINE = 'raw += r; perFiler += r * f; ssPerFiler += SS_RATE * ssBase * f; healthPerFiler += healthRate * healthBase * f;';
const TEXTBOOK_LINE = 'raw += r; if (globalThis.__RT_TEXTBOOK && agi > floor) { const z = agi * f; perFiler += accordScheduleTax(z, sd, sched); '
  + 'ssPerFiler += SS_RATE * (ssUncapOn ? ssAboveCapBase(z, b.jFrac) : 0); healthPerFiler += healthRate * Math.max(0, z - healthExempt); } '
  + 'else { perFiler += r * f; ssPerFiler += SS_RATE * ssBase * f; healthPerFiler += healthRate * healthBase * f; }';
const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'eti-textbook', transform(code, id) {
    if (!id.endsWith('/src/lib/income-tax.js')) return;
    if (!code.includes(ENGINE_LINE)) throw new Error('anchor not found');
    const F_LINE = 'const f = Math.pow(Math.max(0.05, 1 - m) / Math.max(0.05, 1 - mc), agi > floor ? etiTop : etiMid);';
    const F_WEDGE = 'const cw = globalThis.__RT_COMMON && agi > floor ? globalThis.__RT_COMMON : 0; '
      + 'const f = Math.pow(Math.max(0.01, 1 - m - cw) / Math.max(0.05, 1 - mc - cw), agi > floor ? etiTop : etiMid);';
    if (!code.includes(F_LINE)) throw new Error('factor anchor not found');
    return code.replace(ENGINE_LINE, TEXTBOOK_LINE).replace(F_LINE, F_WEDGE);
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const IT = await s.ssrLoadModule('/src/lib/income-tax.js');
const B = await s.ssrLoadModule('/src/lib/brackets.js');
const { BRACKETS } = B;
const P = F.BASE_PARAMS;

const r1 = (x) => +x.toFixed(1), r2 = (x) => +x.toFixed(2), r3 = (x) => +x.toFixed(3), r4 = (x) => +x.toFixed(4);

// ── 1. Engine runs ──
const itRev = (x) => x.incomeTax + x.capGainsTax + x.payrollFix + x.healthContribution;
const runs = {};
for (const eti of [0.15, 0.25, 0.30, 0.40]) {
  const rows = F.runFiscalSimulation({ ...P, incomeTaxEtiTop: eti }, 35).rows;
  runs[eti] = rows;
}
globalThis.__RT_TEXTBOOK = true;
for (const eti of [0.15, 0.25, 0.30]) runs[`textbook ${eti}`] = F.runFiscalSimulation({ ...P, incomeTaxEtiTop: eti }, 35).rows;
globalThis.__RT_COMMON = 0.038 + 0.0586; // Medicare 3.8% + average state top rate 5.86%, both sides
runs['textbook + Medicare and state 0.15'] = F.runFiscalSimulation({ ...P, incomeTaxEtiTop: 0.15 }, 35).rows;
globalThis.__RT_TEXTBOOK = false;
runs['engine form + Medicare and state 0.15'] = F.runFiscalSimulation({ ...P, incomeTaxEtiTop: 0.15 }, 35).rows;
globalThis.__RT_COMMON = 0;
const base = runs[0.15];
const engineRuns = Object.fromEntries(Object.entries(runs).map(([eti, rows]) => [eti, {
  debtToGdp: { y1: rows[0].debtToGdp, y10: rows[9].debtToGdp, y30: rows[29].debtToGdp, y35: rows[34].debtToGdp },
  peak1to35: Math.max(...rows.map((x) => x.debtToGdp)),
  peakYear: rows.findIndex((x) => x.debtToGdp === Math.max(...rows.map((y) => y.debtToGdp))) + 1,
  incomeTaxRevY10T: r3(itRev(rows[9])), // income tax + gains + SS above cap + health contribution, $T nominal
  incomeTaxRevY10PctGdp: r2(itRev(rows[9]) / rows[9].nominalGdp * 100),
  changeVsDefaultY10T: r3(itRev(rows[9]) - itRev(base[9])),
  changeVsDefaultY10PctGdp: r2((itRev(rows[9]) - itRev(base[9])) / rows[9].nominalGdp * 100),
  changeVsDefaultY10Pct: r1((itRev(rows[9]) / itRev(base[9]) - 1) * 100),
  totalRevY10PctGdp: r2(rows[9].totalRev / rows[9].nominalGdp * 100),
}]));

// ── Structure the engine passes to income-tax.js ──
const structure = {
  brackets: P.incomeTaxBrackets ?? undefined, lowRate: P.incomeTaxLow, highRate: P.incomeTaxHigh,
  threshold: P.incomeTaxThreshold, riseEnd: P.incomeTaxRiseEnd, riseShape: P.incomeTaxRiseShape,
  floorRate: P.incomeTaxFloorRate, exemptSingle: P.incomeTaxExemptSingle, exemptJoint: P.incomeTaxExemptJoint,
  ssUncapOn: P.ssUncapOn, healthRate: P.healthSupplementOn ? P.healthContributionRate : 0, healthExempt: P.healthContribExempt,
};
const sched = IT.accordSchedule(structure);
const topRate = sched[sched.length - 1][1];
const topCombined = topRate + IT.SS_RATE + structure.healthRate;

// ── 2. Factor by bracket ──
const byBracket = (eti) => IT.incomeTaxRevenue({ ...structure, etiTop: eti }).byBracket
  .filter((b, i) => i >= 9).map((b) => ({ label: b.label, mAccord: r3(b.mNew), mCurrentLaw: r3(b.mCL), factor: r3(b.bFactor) }));

// ── 3 & 4. Engine form vs textbook form, and the gains-blended current-law rate ──
const GAINS_CL = 0.238; // 20% + 3.8% NIIT
// Full-wedge variant: layers the engine leaves out of both rates. Medicare 3.8% on income above
// $200K (2.9% HI + 0.9% additional; kept under the Accord, payroll stays 5.4% of GDP) and the
// average state top rate 5.86% (Diamond and Saez 2011, n. 3), on both sides; with vat, the Accord's
// consumption-tax wedge of 12.2% (FINDINGS 3.2) against today's 2.32% average sales tax (Diamond-Saez).
const COMMON = 0.038 + 0.0586, VAT_ACCORD = 0.122, SALES_CL = 0.0232;
function topRevenue({ eti, form = 'engine', gainsBlend = false, sch = sched, fixedPoint = false, wedge = null }) {
  let rev = 0, raw = 0;
  BRACKETS.forEach((b, bi) => {
    const pts = IT.bracketPoints(bi);
    const sd = b.jFrac * structure.exemptJoint + (1 - b.jFrac) * structure.exemptSingle;
    for (const z of pts) {
      if (z <= IT.ETI_TOP_INCOME) continue;
      const taxAt = (y) => IT.accordScheduleTax(y, sd, sch) + IT.SS_RATE * IT.ssAboveCapBase(y, b.jFrac)
        + structure.healthRate * Math.max(0, y - structure.healthExempt);
      const mAt = (y) => IT.accordMarginalRate(y, sd, sch) + (IT.ssAboveCapBase(y, b.jFrac) > 0 ? IT.SS_RATE : 0)
        + (y > structure.healthExempt ? structure.healthRate : 0);
      const mcOrd = IT.clMarginalRate(z, b.jFrac);
      const mc = gainsBlend ? (1 - b.cgShare) * mcOrd + b.cgShare * GAINS_CL : mcOrd;
      const fOf = wedge
        ? (m) => Math.pow(Math.max(0.01, (1 - m - COMMON) / (wedge === 'vat' ? 1 + VAT_ACCORD : 1))
            / ((1 - mc - COMMON) / (wedge === 'vat' ? 1 + SALES_CL : 1)), eti)
        : (m) => Math.pow(Math.max(0.05, 1 - m) / Math.max(0.05, 1 - mc), eti);
      let f = fOf(mAt(z));
      if (form === 'textbook' && fixedPoint) {
        for (let k = 0; k < 50; k++) f = fOf(mAt(z * f)); // marginal rate at the shrunken income
      }
      const w = b.filers / pts.length;
      raw += w * taxAt(z);
      rev += w * (form === 'engine' ? taxAt(z) * f : taxAt(z * f));
    }
  });
  return { rev, raw };
}
const forms = {};
for (const eti of [0.15, 0.25, 0.30, 0.40]) {
  const eng = topRevenue({ eti });
  const tb = topRevenue({ eti, form: 'textbook' });
  const tbFp = topRevenue({ eti, form: 'textbook', fixedPoint: true });
  const engG = topRevenue({ eti, gainsBlend: true });
  const tbG = topRevenue({ eti, form: 'textbook', gainsBlend: true });
  const engW = topRevenue({ eti, wedge: 'income' }), engV = topRevenue({ eti, wedge: 'vat' });
  const tbW = topRevenue({ eti, form: 'textbook', wedge: 'income' });
  forms[eti] = {
    engineMedicareStateLossPct: r1((1 - engW.rev / engW.raw) * 100), engineMedicareStateVatLossPct: r1((1 - engV.rev / engV.raw) * 100),
    textbookMedicareStateLossPct: r1((1 - tbW.rev / tbW.raw) * 100),
    staticNoResponseB: r1(eng.raw / 1e9),
    engineFormB: r1(eng.rev / 1e9), engineLossPct: r1((1 - eng.rev / eng.raw) * 100),
    textbookFormB: r1(tb.rev / 1e9), textbookLossPct: r1((1 - tb.rev / tb.raw) * 100),
    textbookFixedPointB: r1(tbFp.rev / 1e9),
    engineFormGainsBlendB: r1(engG.rev / 1e9), engineGainsBlendLossPct: r1((1 - engG.rev / engG.raw) * 100),
    textbookGainsBlendB: r1(tbG.rev / 1e9), textbookGainsBlendLossPct: r1((1 - tbG.rev / tbG.raw) * 100),
  };
}

// ── 5. Laffer side ──
// Pareto parameter a = mean / (mean - threshold) for filers above a threshold, from BRACKETS points.
function paretoA(threshold) {
  let n = 0, sum = 0;
  BRACKETS.forEach((b, bi) => {
    for (const z of IT.bracketPoints(bi)) if (z > threshold) { const w = b.filers / 12; n += w; sum += w * z; }
  });
  const mean = sum / n;
  return { threshold, filersM: r2(n / 1e6), meanIncome: Math.round(mean), a: r3(mean / (mean - threshold)) };
}
const riseEnd = P.incomeTaxRiseEnd;
const paretoTable = [200e3, riseEnd, 500e3, 1e6, 5e6].map(paretoA);
const aTop = paretoA(riseEnd).a;
const saezRate = (a, e) => r3(1 / (1 + a * e));
const saez = Object.fromEntries([0.15, 0.25, 0.30, 0.40, 0.57].map((e) => [e, {
  aEngineData: saezRate(aTop, e), a1_5: saezRate(1.5, e), a2_0: saezRate(2.0, e) }]));

// Revenue as the top rate (above riseEnd) varies, with everything below fixed. Combined top rate
// = top rate + SS 12.4% + health 8.04%. Static, snapshot year, all filers above $200K.
function lafferCurve(eti, form) {
  const pts = [];
  for (let t = 0.30; t <= 0.9001; t += 0.01) {
    const sch2 = sched.map(([hi, r], i) => [hi, i === sched.length - 1 ? +t.toFixed(2) : r]);
    pts.push({ topRate: +t.toFixed(2), combined: r3(t + IT.SS_RATE + structure.healthRate), revB: topRevenue({ eti, form, sch: sch2, fixedPoint: form === 'textbook' }).rev / 1e9 });
  }
  const best = pts.reduce((a, b) => (b.revB > a.revB ? b : a));
  const bestBelowFloor = pts.filter((x) => x.combined < 0.95).reduce((a, b) => (b.revB > a.revB ? b : a));
  const at = { revB: topRevenue({ eti, form, fixedPoint: form === 'textbook' }).rev / 1e9 };
  return { peakTopRate: best.topRate, peakCombined: best.combined, revAtPeakB: r1(best.revB),
    peakBelowFloorTopRate: bestBelowFloor.topRate, peakBelowFloorCombined: bestBelowFloor.combined, revAtDefaultB: r1(at.revB),
    revAt50B: r1(pts.find((x) => Math.abs(x.topRate - 0.5) < 1e-9).revB) };
}
const laffer = {};
for (const eti of [0.15, 0.25, 0.30, 0.40]) laffer[eti] = { engineForm: lafferCurve(eti, 'engine'), textbookForm: lafferCurve(eti, 'textbook') };

// ── 6. Factor behavior at high rates ──
const mcTop = 0.37;
const factorShape = [0.5, 0.7, 0.8, 0.9, 0.94, 0.95, 0.96, 0.99, 1.0].map((m) => ({
  m, factor015: r4(Math.pow(Math.max(0.05, 1 - m) / (1 - mcTop), 0.15)), factor030: r4(Math.pow(Math.max(0.05, 1 - m) / (1 - mcTop), 0.30)) }));
// The switch from etiMid (0) to etiTop at $200K: revenue per filer just below vs just above.
const b200 = BRACKETS.findIndex((b) => b.label === '$200-500K');
const sd200 = BRACKETS[b200].jFrac * structure.exemptJoint + (1 - BRACKETS[b200].jFrac) * structure.exemptSingle;
const m200 = IT.accordMarginalRate(200e3, sd200, sched) + IT.SS_RATE + structure.healthRate;
const jump200 = { mAccordAt200K: r3(m200), mCurrentLawAt200K: r3(IT.clMarginalRate(200e3, BRACKETS[b200].jFrac)),
  factorJustAbove: r3(Math.pow((1 - m200) / (1 - IT.clMarginalRate(200e3, BRACKETS[b200].jFrac)), 0.15)) };

// ── 7. Retention shelter: $1 of pre-tax business income kept in a closely held company for T years
// at return R, then taxed as a gain at death (Accord, no basis in retained earnings) vs taken as pay,
// taxed at once, and invested in assets that also defer to death. Current law: 21% corporate tax,
// step-up at death; pay at 37% + 3.8% Medicare. The Accord case can lose up to 21% of value to the
// Growth Tax before the AMCF cap (more if the worker trust applies); shown with and without it.
function shelter(T = 30, R = 0.07) {
  const g = Math.pow(1 + R, T);
  const acc = topCombined + 0.038;                      // income tax + SS + health + Medicare on pay
  const accRetain = g * (1 - topCombined);              // whole value taxed as gain at death
  const accRetainGt = accRetain * (1 - 0.21);
  const accPay = (1 - acc) * (g - topCombined * (g - 1)); // invested after tax, gain taxed at death
  const clRetain = (1 - 0.21) * g;                      // step-up: no tax at death
  const clPay = (1 - 0.408) * g;
  return { years: T, return: R, accordRetainVsPay: r2(accRetain / accPay), accordRetainAfterGrowthTaxVsPay: r2(accRetainGt / accPay),
    currentLawRetainVsPay: r2(clRetain / clPay) };
}
const shelterCases = [shelter(10), shelter(20), shelter(30)];

await s.close();

const out = {
  generated: '2026-11-30',
  defaults: { incomeTaxFloorRate: P.incomeTaxFloorRate, vatRate: P.vatRate, prebatePerCapita: P.prebatePerCapita, topIncomeTaxRate: topRate, ssAboveCap: IT.SS_RATE, healthContribution: structure.healthRate,
    topCombinedInEtiFunction: r4(topCombined), riseEnd, etiTopDefault: IT.INCOME_TAX_DEFAULTS.etiTop, etiMid: IT.INCOME_TAX_DEFAULTS.etiMid },
  engineRuns, factorByBracket: { eti015: byBracket(0.15), eti030: byBracket(0.30) },
  responseForm: forms, paretoTable, saezRevenueMaxCombinedRate: saez, laffer, factorShape, jump200, shelter: shelterCases,
};
writeFileSync('scripts/output/redteam-top-eti.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
