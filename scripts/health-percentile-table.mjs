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
const D = await v.ssrLoadModule('/src/lib/demographics.js');
const p = { ...F.BASE_PARAMS, ...B }, fx = { ...p, grants: F.realGrantSeries(p), hh: F.householdFiscalSeries(p) };
const ALL = new Set(['BASE', 'TAX', 'PRE', 'AMCF', 'PSU_D', 'PSU_C']);
const R = Math.round;
const y = +process.argv[4];
const cols = ['group', 'income', 'people', 'prebate', 'programs lost', 'VAT', 'income tax', 'LVT', 'SS contrib', 'health net', 'AMCF cash', 'worker cash', 'other', 'total'];
console.log(cols.join(' | '));
for (const k of ['B10', 'P10', 'P20', 'P30', 'P40', 'P50', 'P60', 'P70', 'P80', 'T10']) {
  const a = H.cashFlowPt(k, y, ALL, false, fx), b = H.cashFlowPt(k, y, H.BASE_ONLY, false, fx);
  const total = a.net - b.net;
  const health = a.health + a.coverage;
  const named = a.pre + a.progLost + a.vat + a.taxRef + a.lvt + a.payFix + health + a.ag + (a.pd + a.psuTax);
  console.log([k, D.DEMOS[k].income, D.DEMOS[k].hhSz, R(a.pre), R(a.progLost), R(a.vat), R(a.taxRef), R(a.lvt), R(a.payFix), R(health), R(a.ag), R(a.pd + a.psuTax), R(total - named), R(total)].join(' | '));
}
await v.close();
