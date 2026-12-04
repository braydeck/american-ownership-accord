// Red team, top ETI literature review runs (2026-11-30). Engine files are not edited.
// Companion to scripts/output/redteam-eti-litreview.md. Writes scripts/output/redteam-eti-review.json.
//
//   1. Year-35 debt with the response applied to income (the ETI definition: taxed income
//      shrinks to z x f and the schedule is re-run on it), at the review's low / central / high
//      values (0.15 / 0.25 / 0.50), with the engine's rate comparison and with Medicare 3.8% and the
//      average state top rate 5.86% on both sides (the convention in Saez-Slemrod-Giertz 2012, p. 8 n. 12).
//   2. The income-form ETI that reproduces the engine's default (tax-form 0.15) top-filer revenue,
//      static snapshot year: what the engine's 0.15 is in the units the literature reports.
// In-memory vite transform of income-tax.js only, same anchors as scripts/redteam-top-eti.mjs.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const ENGINE_LINE = 'raw += r; perFiler += r * f; ssPerFiler += SS_RATE * ssBase * f; healthPerFiler += healthRate * healthBase * f;';
const INCOME_LINE = 'raw += r; if (globalThis.__RT_INCOME && agi > floor) { const z = agi * f; perFiler += accordScheduleTax(z, sd, sched); '
  + 'ssPerFiler += SS_RATE * (ssUncapOn ? ssAboveCapBase(z, b.jFrac) : 0); healthPerFiler += healthRate * Math.max(0, z - healthExempt); } '
  + 'else { perFiler += r * f; ssPerFiler += SS_RATE * ssBase * f; healthPerFiler += healthRate * healthBase * f; }';
const F_LINE = 'const f = Math.pow(Math.max(0.05, 1 - m) / Math.max(0.05, 1 - mc), agi > floor ? etiTop : etiMid);';
const F_WEDGE = 'const cw = globalThis.__RT_COMMON && agi > floor ? globalThis.__RT_COMMON : 0; '
  + 'const f = Math.pow(Math.max(0.01, 1 - m - cw) / Math.max(0.05, 1 - mc - cw), agi > floor ? etiTop : etiMid);';

const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'eti-income-form', transform(code, id) {
    if (!id.endsWith('/src/lib/income-tax.js')) return;
    if (!code.includes(ENGINE_LINE) || !code.includes(F_LINE)) throw new Error('anchor not found in income-tax.js');
    return code.replace(ENGINE_LINE, INCOME_LINE).replace(F_LINE, F_WEDGE);
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const IT = await s.ssrLoadModule('/src/lib/income-tax.js');
const P = F.BASE_PARAMS;
const r1 = (x) => +x.toFixed(1), r3 = (x) => +x.toFixed(3);

const COMMON = 0.038 + 0.0586; // Medicare 3.8% + average state top rate 5.86% (Diamond and Saez 2011, n. 3)
const itRev = (x) => x.incomeTax + x.capGainsTax + x.payrollFix + x.healthContribution;

function run(label, { eti, incomeForm, common }) {
  globalThis.__RT_INCOME = incomeForm; globalThis.__RT_COMMON = common ? COMMON : 0;
  const rows = F.runFiscalSimulation({ ...P, incomeTaxEtiTop: eti }, 35).rows;
  globalThis.__RT_INCOME = false; globalThis.__RT_COMMON = 0;
  const peak = Math.max(...rows.map((x) => x.debtToGdp));
  return { label, eti, form: incomeForm ? 'income' : 'engine (tax x factor)', medicareAndState: !!common,
    debtToGdp: { y10: rows[9].debtToGdp, y30: rows[29].debtToGdp, y35: rows[34].debtToGdp },
    peak1to35: peak, peakYear: rows.findIndex((x) => x.debtToGdp === peak) + 1,
    incomeTaxRevY10PctGdp: +(itRev(rows[9]) / rows[9].nominalGdp * 100).toFixed(2) };
}

const runs = [
  run('Engine default', { eti: 0.15, incomeForm: false, common: false }),
  run('Engine form, central value', { eti: 0.25, incomeForm: false, common: false }),
  run('Income form, low', { eti: 0.15, incomeForm: true, common: false }),
  run('Income form, central', { eti: 0.25, incomeForm: true, common: false }),
  run('Income form, high', { eti: 0.50, incomeForm: true, common: false }),
  run('Income form + Medicare and state, low', { eti: 0.15, incomeForm: true, common: true }),
  run('Income form + Medicare and state, central', { eti: 0.25, incomeForm: true, common: true }),
  run('Income form + Medicare and state, high', { eti: 0.50, incomeForm: true, common: true }),
];

// ── 2. Income-form ETI equivalent to the engine default, static snapshot year, filers above $200K ──
const structure = {
  brackets: P.incomeTaxBrackets ?? undefined, lowRate: P.incomeTaxLow, highRate: P.incomeTaxHigh,
  threshold: P.incomeTaxThreshold, riseEnd: P.incomeTaxRiseEnd, riseShape: P.incomeTaxRiseShape,
  floorRate: P.incomeTaxFloorRate, exemptSingle: P.incomeTaxExemptSingle, exemptJoint: P.incomeTaxExemptJoint,
  ssUncapOn: P.ssUncapOn, healthRate: P.healthSupplementOn ? P.healthContributionRate : 0, healthExempt: P.healthContribExempt,
};
const topRev = (eti, incomeForm) => {
  globalThis.__RT_INCOME = incomeForm;
  const { byBracket } = IT.incomeTaxRevenue({ ...structure, etiTop: eti });
  globalThis.__RT_INCOME = false;
  return byBracket.slice(9).reduce((a, b) => a + b.revenue + b.ssRevenue + b.healthRevenue, 0);
};
const target = topRev(0.15, false);
let lo = 0, hi = 0.15;
for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (topRev(mid, true) > target) lo = mid; else hi = mid; }
const equivalent = { engineDefaultTopRevenueB: r1(target / 1e9), noResponseTopRevenueB: r1(topRev(0, false) / 1e9),
  incomeFormEtiMatchingEngine015: r3((lo + hi) / 2) };

await s.close();
const out = { generated: '2026-11-30', note: 'Normal growth, working-tree defaults. Debt held by the public, % of GDP.', runs, equivalent };
writeFileSync('scripts/output/redteam-eti-review.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
