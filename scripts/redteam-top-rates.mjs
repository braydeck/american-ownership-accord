// Red team, 2026-12-02: marginal and average tax rates for a single wage earner under the Accord
// defaults, snapshot-year (2024) dollars. Layers: Accord income tax (engine schedule), Social
// Security 12.4% above the $168,600 cap, health contribution 8.88% above $8,000, Medicare 2.9% on
// all wages plus 0.9% above $200K (stays under the Accord: engine payroll tax is current law), and
// California 2024 single brackets (FTB Schedule X, plus the 1% Mental Health Services Tax above $1M).
// Engine files are imported, not edited. Writes scripts/output/redteam-top-rates.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const s = await createServer({ root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const I = await s.ssrLoadModule('/src/lib/income-tax.js');
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const p = F.BASE_PARAMS;
const sched = I.accordSchedule({ lowRate: p.incomeTaxLow, highRate: p.incomeTaxHigh, threshold: p.incomeTaxThreshold, riseEnd: p.incomeTaxRiseEnd, riseShape: p.incomeTaxRiseShape, floorRate: p.incomeTaxFloorRate });

const CA = [[10756, 0.01], [25499, 0.02], [40245, 0.04], [55866, 0.06], [70606, 0.08], [360659, 0.093], [432787, 0.103], [721314, 0.113], [1e6, 0.123], [Infinity, 0.133]];
const band = (x, b) => { let t = 0, lo = 0; for (const [hi, r] of b) { t += r * Math.max(0, Math.min(x, hi) - lo); lo = hi; } return t; };
const layers = (x) => ({
  accord: I.accordScheduleTax(x, 0, sched),
  ss: I.SS_RATE * Math.max(0, x - I.SS_CAP_SNAPSHOT),
  health: p.healthContributionRate * Math.max(0, x - p.healthContribExempt),
  medicare: 0.029 * x + 0.009 * Math.max(0, x - 200e3),
  ca: band(x, CA),
});
const sum = (o, keys) => keys.reduce((t, k) => t + o[k], 0);
const FED = ['accord', 'ss', 'health'], FEDM = [...FED, 'medicare'], ALL = [...FEDM, 'ca'];
const rows = [100e3, 200e3, 288279, 500e3, 1e6, 2e6, 5e6, 20e6].map((x) => {
  const a = layers(x), b = layers(x + 1000);
  const m = (keys) => +((sum(b, keys) - sum(a, keys)) / 10).toFixed(1);
  const avg = (keys) => +(sum(a, keys) / x * 100).toFixed(1);
  return { income: x,
    marginal: { accordSsHealth: m(FED), plusMedicare: m(FEDM), plusCalifornia: m(ALL) },
    average: { accordSsHealth: avg(FED), plusMedicare: avg(FEDM), plusCalifornia: avg(ALL) },
    currentLawMarginalFederalIncomeTax: +(I.clMarginalRate(x, 0) * 100).toFixed(1) };
});
writeFileSync('scripts/output/redteam-top-rates.json', JSON.stringify({ topRateFrom: p.incomeTaxRiseEnd, rows }, null, 2));
console.table(rows.map((r) => ({ income: r.income, mFed: r.marginal.accordSsHealth, mMed: r.marginal.plusMedicare, mCA: r.marginal.plusCalifornia, aFed: r.average.accordSsHealth, aMed: r.average.plusMedicare, aCA: r.average.plusCalifornia, clM: r.currentLawMarginalFederalIncomeTax })));
await s.close();
