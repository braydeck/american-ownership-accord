// Design B with the health-contribution exemption set to 138% of the poverty line by household size.
import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
const { createServer } = await import(pathToFileURL(createRequire(process.cwd() + '/package.json').resolve('vite')).href);
const v = await createServer({ root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const F = await v.ssrLoadModule('/src/lib/fiscal-engine.js');
const H = await v.ssrLoadModule('/src/lib/household-model.js');
const E = await v.ssrLoadModule('/scripts/lib/design-search-eval.js');
const { stableRentFrac, RENT_TAX_DEFAULTS } = await v.ssrLoadModule('/src/lib/rent-taxes.js');
const x = JSON.parse(readFileSync(process.argv[2], 'utf8'))[Number(process.env.IDX ?? 1)];
const b = x.brackets.map(([t, r]) => [t ?? Infinity, r]);
const B = {
  incomeTaxBrackets: b, incomeTaxFloorRate: 0, incomeTaxLow: b[0][1], incomeTaxHigh: b[b.length - 1][1], incomeTaxThreshold: b[b.length - 2][0],
  incomeTaxExemptJoint: 0, incomeTaxExemptSingle: 0, vatRate: x.vatRate, lvtRate: x.lvtRate, carbonRate: 0, prebatePerCapita: x.prebate,
  prebateIndex: x.prebateIndex, citizenFloorIndex: x.floorIndex, fttPct: x.fttPct, stableTaxFrac: stableRentFrac({ ...RENT_TAX_DEFAULTS, fttPct: x.fttPct }),
  healthContributionRate: x.healthRate, healthContribExempt: x.healthExempt, healthPaymentLevel: 'rate150-narrow-sch',
};
const run = (des, extra = {}) => F.runFiscalSimulation({ ...F.BASE_PARAMS, ...des, ...extra }, 35).rows;
const CASES = [['normal', {}], ['rec5', { recessionYear: 5 }], ['rec12', { recessionYear: 12 }], ['low', { growthCase: 'low' }]];
function lit(des) {
  return CASES.map(([n, d]) => {
    const r = run(des, d), dy = y => r[y - 1].debtToGdp;
    const anchor = d.recessionYear ? Math.max(...r.slice(d.recessionYear - 1).map(z => z.debtToGdp)) : dy(10);
    return `${n} ${dy(35).toFixed(1)}${dy(35) < anchor - 0.1 && dy(30) < dy(25) - 0.1 ? '' : ' FAIL'}`;
  }).join(' | ');
}
const healthRevKey = Object.keys(run(B)[0]).find(k => /^healthContrib|healthRevenue|healthIncomeRev/i.test(k));
const y35 = des => run(des)[34].debtToGdp;
const target = y35(B);
const M = { ...B, healthExemptFpl: 1.38 };
let lo = x.healthRate, hi = 0.25;
for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (y35({ ...M, healthContributionRate: m }) > target) lo = m; else hi = m; }
const M2 = { ...M, healthContributionRate: +hi.toFixed(4) };
const keys = ['B10', 'P10', 'P20', 'P30', 'P40', 'P50', 'P60', 'P70', 'P80', 'T10'];
const years = Array.from({ length: 30 }, (_, i) => i + 1);
const fam = [['single parent, 2 children, $25K, Medicaid', { income: 25000, hhSz: 3, family: { adults: 1, children: 2, childrenUnder5: 1, earnings: 25000, coverage: 'medicaid' } }],
  ['single parent, 1 child, $20.6K, Medicaid', { income: 20608, hhSz: 2, family: { adults: 1, children: 1, childrenUnder5: 1, earnings: 20608, coverage: 'medicaid' } }],
  ['married, 2 children, $25K, Medicaid', { income: 25000, hhSz: 4, family: { adults: 2, children: 2, childrenUnder5: 1, earnings: 25000, coverage: 'medicaid' } }],
  ['single adult, $15.2K, Medicaid', { income: 15249, hhSz: 1, family: { adults: 1, children: 0, earnings: 15249, coverage: 'medicaid' } }],
  ['single parent, 2 children, $25K, employer', { income: 25000, hhSz: 3, family: { adults: 1, children: 2, childrenUnder5: 1, earnings: 25000, coverage: 'employer' } }],
  ['single adult, $60K, employer', { income: 60000, hhSz: 1, family: { adults: 1, children: 0, earnings: 60000, coverage: 'employer' } }],
  ['married, 2 children, $80K, employer', { income: 80000, hhSz: 4, family: { adults: 2, children: 2, childrenUnder5: 1, earnings: 80000, coverage: 'employer' } }],
  ['couple 65+, $60K', { income: 60000, hhSz: 2, over65: true, wageIncome: false, family: { adults: 2, children: 0, earnings: 0 } }],
  ['couple 65+, $120K', { income: 120000, hhSz: 2, over65: true, wageIncome: false, family: { adults: 2, children: 0, earnings: 0 } }]];
for (const [label, des] of [['Design B', B], ['B + 138% FPL exemption, same rate', M], [`B + 138% FPL exemption, rate ${(M2.healthContributionRate * 100).toFixed(2)}%`, M2]]) {
  const r = run(des), p = { ...F.BASE_PARAMS, ...des }, fx = { ...p, grants: F.realGrantSeries(p), hh: F.householdFiscalSeries(p) };
  console.log('\n== ' + label);
  console.log('debt Y35:', lit(des), healthRevKey ? `| health contribution Y10 ${(r[9][healthRevKey] / r[9].nominalGdp * 100).toFixed(2)}% GDP` : '');
  const g = E.gainsTable(des, keys, years);
  console.log('avg income gain Y1-30:', keys.map(k => k + ' ' + Math.round(g[k].reduce((t, z) => t + z.income, 0) / 30)).join(' '));
  for (const [fl, o] of fam) console.log('  ' + fl.padEnd(44), 'Y5 net', Math.round(H.householdFlowsAt(o, 5, fx).net), '| health tax', Math.round(H.householdFlowsAt(o, 5, fx).healthTax));
}
await v.close();
