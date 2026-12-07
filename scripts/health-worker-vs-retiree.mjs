import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url'; import { readFileSync } from 'node:fs';
const root = process.argv[3];
const { createServer } = await import(pathToFileURL(createRequire(root + '/package.json').resolve('vite')).href);
const v = await createServer({ root, logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const F = await v.ssrLoadModule('/src/lib/fiscal-engine.js');
const H = await v.ssrLoadModule('/src/lib/household-model.js');
const { stableRentFrac, RENT_TAX_DEFAULTS } = await v.ssrLoadModule('/src/lib/rent-taxes.js');
const xb = JSON.parse(readFileSync(process.argv[2], 'utf8'))[Number(process.env.IDX ?? 1)];
const bb = xb.brackets.map(([t, r]) => [t ?? Infinity, r]);
const B = { incomeTaxBrackets: bb, incomeTaxFloorRate: 0, incomeTaxLow: bb[0][1], incomeTaxHigh: bb[bb.length - 1][1], incomeTaxThreshold: bb[bb.length - 2][0],
  incomeTaxExemptJoint: 0, incomeTaxExemptSingle: 0, vatRate: xb.vatRate, lvtRate: xb.lvtRate, carbonRate: 0, prebatePerCapita: xb.prebate,
  prebateIndex: xb.prebateIndex, citizenFloorIndex: xb.floorIndex, fttPct: xb.fttPct, stableTaxFrac: stableRentFrac({ ...RENT_TAX_DEFAULTS, fttPct: xb.fttPct }),
  healthContributionRate: xb.healthRate, healthContribExempt: xb.healthExempt, healthPaymentLevel: 'rate150-narrow-sch', replacedProgramsPhaseYears: Math.round(xb.phaseYears ?? 0) };
const p = { ...F.BASE_PARAMS, ...B }, fx = { ...p, grants: F.realGrantSeries(p), hh: F.householdFiscalSeries(p) };
const taxableSS = (other, ss) => { const pi = other + 0.5 * ss;
  if (pi <= 32000) return 0; if (pi <= 44000) return Math.min(0.5 * ss, 0.5 * (pi - 32000));
  return Math.min(0.85 * ss, 0.85 * (pi - 44000) + Math.min(0.5 * ss, 6000)); };
const R = Math.round;
for (const income of [60000, 120000]) for (const y of [1, 10]) {
  const w = H.householdFlowsAt({ income, hhSz: 2, family: { adults: 2, children: 0, earnings: income, coverage: 'employer' } }, y, fx);
  const ss = Math.min(36000, income), other = income - ss, taxable = other + taxableSS(other, ss);
  const r = H.householdFlowsAt({ income, taxableIncome: taxable, hhSz: 2, over65: true, wageIncome: false, family: { adults: 2, children: 0, earnings: 0 } }, y, fx);
  const rows = [['prebate', w.prebate, r.prebate], ['income tax change', -w.incomeTax, -r.incomeTax], ['VAT', -w.vat, -r.vat], ['LVT', -w.lvt, -r.lvt],
    ['Social Security contribution', -w.ssAboveCap, 0], ['health contribution', -w.healthTax, -(r.healthTax + p.healthContributionRate * (income - taxable))], ['health gain (premiums to wages, Medicare payroll repeal, cost sharing)', w.healthGain, r.healthGain]];
  console.log(`\n$${income / 1000}K couple, Year ${y}: working (employer coverage) vs retired ($36K Social Security)`);
  for (const [l, a, b] of rows) console.log(`  ${l.padEnd(70)} ${String(R(a)).padStart(8)} ${String(R(b)).padStart(8)}`);
  const nw = rows.reduce((t, x) => t + x[1], 0), nr = rows.reduce((t, x) => t + x[2], 0);
  console.log(`  ${'net'.padEnd(70)} ${String(R(nw)).padStart(8)} ${String(R(nr)).padStart(8)}   (model nets: ${R(w.net)}, retiree corrected)`);
}
await v.close();
