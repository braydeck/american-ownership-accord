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
// Inheritance and gift tax (inheritance.js): rates, revenue, debt effect. Args: optimizer JSON, repo root.
const I = await v.ssrLoadModule('/src/lib/inheritance.js');
const p = { ...F.BASE_PARAMS, ...B };
const t = I.inheritanceTax(p);
console.log(`average rate on inheritances ${(t.inheritanceRate * 100).toFixed(1)}%, on gifts ${(t.giftRate * 100).toFixed(1)}%, revenue ${(t.gdpShare * 100).toFixed(2)}% of GDP before the estate tax it replaces (${(I.ESTATE_GIFT_TAX_GDP * 100).toFixed(3)}%)`);
for (const [l, x] of [['on', {}], ['off', { inheritanceTaxOn: false }]]) {
  const r = F.runFiscalSimulation({ ...p, ...x }, 35).rows, r5 = F.runFiscalSimulation({ ...p, ...x, recessionYear: 5 }, 35).rows;
  console.log(`${l}: debt Y35 ${r[34].debtToGdp.toFixed(1)} | rec5 Y35 ${r5[34].debtToGdp.toFixed(1)} | inheritance revenue Y10 ${(r[9].inheritanceRev / r[9].nominalGdp * 100).toFixed(2)}% GDP`);
}
await v.close();
