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
// Treasury-buys-retirees'-units variants vs the plain drawdown (Design B). Args: optimizer JSON, repo root.
const CASES = [['drawdown', { amcfAgeDrawdownOn: true }], ['Treasury buys, to grants', { amcfAgeDrawdownOn: true, treasuryBuysRetireeUnits: 'grants' }], ['Treasury buys, holds', { amcfAgeDrawdownOn: true, treasuryBuysRetireeUnits: 'hold' }]];
const TESTS = [['normal', {}], ['rec5', { recessionYear: 5 }], ['rec12', { recessionYear: 12 }], ['low', { growthCase: 'low' }]];
const run = x => F.runFiscalSimulation({ ...F.BASE_PARAMS, ...B, ...x }, 35).rows;
for (const [l, x] of CASES) {
  const r = run(x);
  const lit = TESTS.map(([n, d]) => { const q = run({ ...x, ...d }), dy = y => q[y - 1].debtToGdp;
    const anchor = d.recessionYear ? Math.max(...q.slice(d.recessionYear - 1).map(z => z.debtToGdp)) : dy(10);
    return `${n} ${dy(35).toFixed(1)}${dy(35) < anchor - 0.1 && dy(30) < dy(25) - 0.1 ? '' : ' FAIL'}`; }).join(' | ');
  const g = y => Math.round(r[y - 1].grantsPerCapita / r[y - 1].priceLevel), tb = y => (r[y - 1].treasuryRetireeBuys / r[y - 1].nominalGdp * 100).toFixed(2);
  console.log(`${l}: debt ${lit}\n   grants Y10 ${g(10)} Y20 ${g(20)} Y30 ${g(30)} Y35 ${g(35)} | Treasury retiree buys % GDP Y10 ${tb(10)} Y20 ${tb(20)} Y30 ${tb(30)} | debt Y10 ${r[9].debtToGdp.toFixed(1)} Y20 ${r[19].debtToGdp.toFixed(1)}`);
}
await v.close();
