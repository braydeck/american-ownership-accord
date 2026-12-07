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
const pathAt = y => 1200 * Math.pow(1.01, y - 1);
const C = [['off', {}], ['life', { amcfAgeDrawdownOn: true, amcfDrawStartAge: 200 }], ['on', { amcfAgeDrawdownOn: true }]];
const runs = Object.fromEntries(C.map(([l, x]) => [l, F.runFiscalSimulation({ ...F.BASE_PARAMS, ...B, ...x }, 35).rows]));
const g = (l, y) => runs[l][y - 1].grantsPerCapita / runs[l][y - 1].priceLevel;
const bal = (l, y) => { const r = runs[l][y - 1]; return r.citizenEquity * 1e12 / r.population / r.priceLevel; };
console.log('| Year | Path | 1.2% assumption | Life table | Life table + drawdown | Units held per person, no drawdown | with drawdown |');
for (const y of [1, 5, 10, 15, 18, 20, 25, 30, 35]) console.log(`| ${y} | ${Math.round(pathAt(y))} | ${Math.round(g('off', y))} | ${Math.round(g('life', y))} | ${Math.round(g('on', y))} | ${Math.round(bal('life', y))} | ${Math.round(bal('on', y))} |`);
const cum = l => Math.round(runs[l].reduce((t, r) => t + r.grantsPerCapita / r.priceLevel, 0));
console.log('cumulative grants Y1-35 per person:', C.map(([l]) => `${l} ${cum(l)}`).join(' '), '| path', Math.round(Array.from({ length: 35 }, (_, i) => pathAt(i + 1)).reduce((a, b) => a + b, 0)));
console.log('retiree withdrawals Y20/Y30 % GDP on:', (runs.on[19].citizenWithdrawals / runs.on[19].nominalGdp * 100).toFixed(2), (runs.on[29].citizenWithdrawals / runs.on[29].nominalGdp * 100).toFixed(2), '| life:', (runs.life[19].citizenWithdrawals / runs.life[19].nominalGdp * 100).toFixed(2), (runs.life[29].citizenWithdrawals / runs.life[29].nominalGdp * 100).toFixed(2));
await v.close();
