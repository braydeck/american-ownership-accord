import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url'; import { readFileSync } from 'node:fs';
const root = process.argv[3];
const { createServer } = await import(pathToFileURL(createRequire(root + '/package.json').resolve('vite')).href);
const v = await createServer({ root, logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const F = await v.ssrLoadModule('/src/lib/fiscal-engine.js');
const { stableRentFrac, RENT_TAX_DEFAULTS } = await v.ssrLoadModule('/src/lib/rent-taxes.js');
const xb = JSON.parse(readFileSync(process.argv[2], 'utf8'))[Number(process.env.IDX ?? 1)];
const bb = xb.brackets.map(([t, r]) => [t ?? Infinity, r]);
const B = { incomeTaxBrackets: bb, incomeTaxFloorRate: 0, incomeTaxLow: bb[0][1], incomeTaxHigh: bb[bb.length - 1][1], incomeTaxThreshold: bb[bb.length - 2][0],
  incomeTaxExemptJoint: 0, incomeTaxExemptSingle: 0, vatRate: xb.vatRate, lvtRate: xb.lvtRate, carbonRate: 0, prebatePerCapita: xb.prebate,
  prebateIndex: xb.prebateIndex, citizenFloorIndex: xb.floorIndex, fttPct: xb.fttPct, stableTaxFrac: stableRentFrac({ ...RENT_TAX_DEFAULTS, fttPct: xb.fttPct }),
  healthContributionRate: xb.healthRate, healthContribExempt: xb.healthExempt, healthPaymentLevel: 'rate150-narrow-sch', replacedProgramsPhaseYears: Math.round(xb.phaseYears ?? 0) };
const CASES = [['normal', {}], ['rec5', { recessionYear: 5 }], ['rec12', { recessionYear: 12 }], ['low', { growthCase: 'low' }]];
const run = (des, extra = {}) => F.runFiscalSimulation({ ...F.BASE_PARAMS, ...des, ...extra }, 35).rows;
function lit(des) {
  return CASES.map(([n, d]) => { const r = run(des, d), dy = y => r[y - 1].debtToGdp;
    const anchor = d.recessionYear ? Math.max(...r.slice(d.recessionYear - 1).map(z => z.debtToGdp)) : dy(10);
    return `${n} ${dy(35).toFixed(1)}${dy(35) < anchor - 0.1 && dy(30) < dy(25) - 0.1 ? '' : ' FAIL'}`; }).join(' | ');
}
for (const [dl, des] of [['current default', {}], ['Design B', B]]) {
  for (const [vl, vx] of [['off', {}], ['on, no drawdown (life-table deaths only)', { amcfAgeDrawdownOn: true, amcfDrawStartAge: 200 }], ['on, drawdown from 65', { amcfAgeDrawdownOn: true }]]) {
    const r = run({ ...des, ...vx });
    const g = y => r[y - 1];
    const pct = (k, y) => (g(y)[k] / g(y).nominalGdp * 100).toFixed(2);
    console.log(`${dl} | ${vl}\n   debt: ${lit({ ...des, ...vx })}`);
    console.log('   ' + [1, 10, 20, 35].map(y => `Y${y}: withdraw ${pct('citizenWithdrawals', y)}% deaths ${pct('deathReturns', y)}% Treasury buys ${pct('treasuryUnitPurchases', y)}% citizen units ${pct('citizenEquity', y)}% grant ${Math.round(r[y-1].grantsPerCapita / r[y-1].priceLevel)} | 70yo draw ${Math.round(r[y-1].amcfDrawByAge?.[70] ?? 0)} bal ${Math.round(r[y-1].amcfBalByAge?.[70] ?? 0)}`).join('\n   '));
  }
}
await v.close();
