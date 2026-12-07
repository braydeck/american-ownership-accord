import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url'; import { readFileSync } from 'node:fs';
const root = process.argv[3];
const { createServer } = await import(pathToFileURL(createRequire(root + '/package.json').resolve('vite')).href);
const v = await createServer({ root, logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const F = await v.ssrLoadModule('/src/lib/fiscal-engine.js');
const E = await v.ssrLoadModule("/scripts/lib/design-search-eval.js");
const { stableRentFrac, RENT_TAX_DEFAULTS } = await v.ssrLoadModule('/src/lib/rent-taxes.js');
const xb = JSON.parse(readFileSync(process.argv[2], 'utf8'))[Number(process.env.IDX ?? 1)];
const bb = xb.brackets.map(([t, r]) => [t ?? Infinity, r]);
const B = { incomeTaxBrackets: bb, incomeTaxFloorRate: 0, incomeTaxLow: bb[0][1], incomeTaxHigh: bb[bb.length - 1][1], incomeTaxThreshold: bb[bb.length - 2][0],
  incomeTaxExemptJoint: 0, incomeTaxExemptSingle: 0, vatRate: xb.vatRate, lvtRate: xb.lvtRate, carbonRate: 0, prebatePerCapita: xb.prebate,
  prebateIndex: xb.prebateIndex, citizenFloorIndex: xb.floorIndex, fttPct: xb.fttPct, stableTaxFrac: stableRentFrac({ ...RENT_TAX_DEFAULTS, fttPct: xb.fttPct }),
  healthContributionRate: xb.healthRate, healthContribExempt: xb.healthExempt, healthPaymentLevel: 'rate150-narrow-sch', replacedProgramsPhaseYears: Math.round(xb.phaseYears ?? 0) };
// Family-type guard check (FAMILY_GUARD in optimize-below-p80.mjs) for one design.
// Args: optimizer JSON, repo root, optional extra params as JSON, optional guard start year (default 3).
const extra = process.argv[4] ? JSON.parse(process.argv[4]) : {};
const from = Number(process.argv[5] ?? 3);
const years = Array.from({ length: 35 }, (_, i) => i + 1);
const g = E.familyGrid({ ...B, ...extra }, ['B10', 'P10', 'P20', 'P30', 'P40'], years);
for (const [k, types] of Object.entries(g)) for (const [t, v] of Object.entries(types)) {
  const bad = v.map((x, i) => [i + 1, x]).filter(([y, x]) => x < 0 && (k === 'B10' || y >= from));
  if (bad.length) console.log(`${k} ${t}: behind in ${bad.length} years (worst ${Math.round(Math.min(...bad.map(b => b[1])))} in Y${bad.reduce((a, b) => b[1] < a[1] ? b : a)[0]}; last Y${bad[bad.length - 1][0]})`);
}
await v.close();
