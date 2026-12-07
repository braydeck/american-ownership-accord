import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
const { createServer } = await import(pathToFileURL(createRequire(process.cwd() + '/package.json').resolve('vite')).href);
const v = await createServer({ root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const F = await v.ssrLoadModule('/src/lib/fiscal-engine.js');
const H = await v.ssrLoadModule('/src/lib/household-model.js');
const T = await v.ssrLoadModule('/src/lib/income-tax.js');
const { stableRentFrac, RENT_TAX_DEFAULTS } = await v.ssrLoadModule('/src/lib/rent-taxes.js');
const x = JSON.parse(readFileSync(process.argv[2], 'utf8'))[Number(process.env.IDX ?? 1)];
const b = x.brackets.map(([t, r]) => [t ?? Infinity, r]);
const des = {
  incomeTaxBrackets: b, incomeTaxFloorRate: 0, incomeTaxLow: b[0][1], incomeTaxHigh: b[b.length - 1][1], incomeTaxThreshold: b[b.length - 2][0],
  incomeTaxExemptJoint: 0, incomeTaxExemptSingle: 0, vatRate: x.vatRate, lvtRate: x.lvtRate, carbonRate: 0, prebatePerCapita: x.prebate,
  prebateIndex: x.prebateIndex, citizenFloorIndex: x.floorIndex, fttPct: x.fttPct, stableTaxFrac: stableRentFrac({ ...RENT_TAX_DEFAULTS, fttPct: x.fttPct }),
  healthContributionRate: x.healthRate, healthContribExempt: x.healthExempt, healthPaymentLevel: 'rate150-narrow-sch',
};
const p = { ...F.BASE_PARAMS, ...des };
const fx = { ...p, grants: F.realGrantSeries(p), hh: F.householdFiscalSeries(p) };
const y = +(process.argv[3] ?? 3);
const w = fx.hh[y].gdpPerCapIdx ?? 1;
const CAP = T.SS_CAP_SNAPSHOT * w;
const pct = z => (z * 100).toFixed(1).padStart(5);
// Married couple, two people, one earner; incomes in 2024 wage-indexed dollars (scaled by w so the
// Accord thresholds line up). Payroll counts employer + employee shares on both sides.
console.log('Year', y, 'wage index', w.toFixed(3));
for (const [inc0, pref] of [[150e3, 0.04], [315e3, 0.05], [500e3, 0.1], [1e6, 0.3], [10e6, 0.5], [100e6, 0.7]]) {
  const inc = inc0 * w, wages = inc * (1 - pref);
  const it = H.accordIncomeTax(inc, 2, fx, y);
  const ss = 0.124 * Math.min(wages, CAP) + 0.124 * Math.max(0, inc - CAP);
  const hc = fx.healthContributionRate * Math.max(0, inc - fx.healthContribExempt * w);
  const f = H.householdFlowsAt({ income: inc, hhSz: 2 }, y, fx);
  const direct = it + ss + hc, all = direct + f.vat + f.lvt, net = all - f.prebate;
  const cl = T.clIncomeTax(inc / (1 + 0.025) ** y, 2, pref) * (1 + 0.025) ** y + 0.124 * Math.min(wages, CAP) + 0.029 * wages + 0.009 * Math.max(0, wages - 250e3) + 0.038 * Math.max(0, inc * pref);
  console.log('$' + (inc0 / 1e3) + 'K', 'cap share', pref, '| income tax', pct(it / inc), 'SS', pct(ss / inc), 'health', pct(hc / inc), '= direct', pct(direct / inc),
    '| VAT', pct(f.vat / inc), 'land', pct(f.lvt / inc), '= all-in', pct(all / inc), '| prebate', pct(f.prebate / inc), `($${Math.round(f.prebate)})`, '→ net', pct(net / inc), '| current law', pct(cl / inc));
}
await v.close();
