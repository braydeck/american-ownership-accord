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
// Retirement-account and Social Security coverage changes (retirement.js): rates, revenue by part, debt.
// Args: optimizer JSON, repo root.
const R = await v.ssrLoadModule('/src/lib/retirement.js');
const p = { ...F.BASE_PARAMS, ...B };
console.log(`contributor rate (income tax + health) ${(R.contributorRate(p) * 100).toFixed(1)}%; new contributions ${(R.NEW_CONTRIB_GDP * 100).toFixed(2)}% of GDP; employer ${(R.EMPLOYER_CONTRIB_GDP * 100).toFixed(2)}%`);
const st = { balance: 0 };
for (let y = 1; y <= 35; y++) { const o = R.retirementYear(p, y, st, 0.04); if ([1, 10, 20, 35].includes(y)) console.log(`Y${y}: employer 12.4% ${(o.employerSS * 100).toFixed(2)} | tax on contributions ${(o.contribTax * 100).toFixed(2)} | tax on new-money earnings ${(o.earningsTax * 100).toFixed(2)} | lost withdrawal tax ${(o.lostWithdrawalTax * 100).toFixed(2)} | state-local 12.4% ${(o.slgSS * 100).toFixed(2)} | new-money balance ${(st.balance * 100).toFixed(0)}% GDP`); }
for (const [l, x] of [['all on', {}], ['retirement off', { retirementReformOn: false }], ['state-local off', { slgCoverageOn: false }], ['both off', { retirementReformOn: false, slgCoverageOn: false }]]) {
  const r = F.runFiscalSimulation({ ...p, ...x }, 35).rows; console.log(`${l}: debt Y10 ${r[9].debtToGdp.toFixed(1)} Y35 ${r[34].debtToGdp.toFixed(1)}`);
}
await v.close();
