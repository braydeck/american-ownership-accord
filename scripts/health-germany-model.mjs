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
// Germany model (deductible 6.2%, benefits phased into the income-tax base): revenue effect, Design B.
// Args: optimizer JSON, repo root.
const run = x => F.runFiscalSimulation({ ...F.BASE_PARAMS, ...B, ...x }, 35).rows;
const on = run({}), off = run({ ssEmployeeDeductOn: false }), dedOnly = null;
const key = Object.keys(on[0]).find(k => k === 'incomeTax') ?? Object.keys(on[0]).find(k => /^incomeTax/.test(k));
for (const y of [1, 10, 20, 35]) console.log(`Y${y}: income tax ${key} on ${(on[y - 1][key] / on[y - 1].nominalGdp * 100).toFixed(2)}% GDP vs off ${(off[y - 1][key] / off[y - 1].nominalGdp * 100).toFixed(2)}% | phase ${F.ssBenefitPhase(y).toFixed(2)} | debt on ${on[y - 1].debtToGdp.toFixed(1)} off ${off[y - 1].debtToGdp.toFixed(1)}`);
await v.close();
