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
// Retired couples (65+, no wages) under the model's default 65+ path: SOI average Social Security
// for the income class, today's taxability rule on both income-tax sides, the health contribution
// on all income. Args: optimizer JSON, repo root, optional extra params as JSON.
const extra = process.argv[4] ? JSON.parse(process.argv[4]) : {};
const p = { ...F.BASE_PARAMS, ...B, ...extra }, fx = { ...p, grants: F.realGrantSeries(p), hh: F.householdFiscalSeries(p) };
const R = Math.round;
for (const income of [30000, 40000, 60000, 80000, 120000, 200000]) {
  const f = y => H.householdFlowsAt({ income, hhSz: 2, over65: true, wageIncome: false, family: { adults: 2, children: 0, earnings: 0 } }, y, fx);
  const a = f(1);
  console.log(`65+ couple $${income / 1000}K: Y1 net ${R(a.net)} (prebate ${R(a.prebate)}, income tax ${R(-a.incomeTax)}, VAT ${R(-a.vat)}, health contribution ${R(-a.healthTax)}, health gain ${R(a.healthGain)}, SS contribution ${R(-a.ssAboveCap)}) | Y10 ${R(f(10).net)} | Y20 ${R(f(20).net)} | Y30 ${R(f(30).net)}`);
}
await v.close();
