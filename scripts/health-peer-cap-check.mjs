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
// Peer-country cap (src/lib/peer-cap.js) against one design. Args: optimizer JSON, repo root.
const PC = await v.ssrLoadModule('/src/lib/peer-cap.js');
const IT = await v.ssrLoadModule('/src/lib/income-tax.js');
const sched = IT.accordSchedule({ brackets: B.incomeTaxBrackets, floorRate: 0 });
console.log('peer cap by multiple of the average wage:', [0.5, 0.67, 1, 1.03, 1.5, 3, 5, 10, 20].map(m => `${m}x ${(PC.peerCapAt(m) * 100).toFixed(1)}%`).join(' '));
for (const m of [0.5, 1, 1.5, 2, 3, 4.5, 6, 10, 20]) {
  const inc = m * PC.US_AVERAGE_WAGE_2024, mr = IT.accordMarginalRate(inc, 0, sched);
  const combined = mr + B.healthContributionRate + (inc > 168600 ? 0.124 : 0.062) + 0.0586;
  console.log(`  ${m}x ($${Math.round(inc / 1000)}K): income tax ${(mr * 100).toFixed(1)}% combined ${(combined * 100).toFixed(1)}% cap ${(PC.peerCapAt(m) * 100).toFixed(1)}%`);
}
console.log('worst breach', (PC.peerCapBreach(sched, B.healthContributionRate) * 100).toFixed(1), 'points');
await v.close();
