import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url'; import { readFileSync } from 'node:fs';
// Net gain vs current law by income group x family type (2024 $) for optimizer designs, with each
// design's own program phase-out. Same cash layers as E.familyGrid (household flows + AMCF cash-outs
// + worker trust cash; Medicaid at or under 138% FPL for working families), plus a single 65+.
// noHealth* drop the health layer (health gain less the health line in taxes); in the folded
// design the Fund's financing stays inside the income tax, so it is still counted.
// Args: repo root, then one or more "label=optimizer.json:IDX". Prints JSON.
const root = process.argv[2];
const { createServer } = await import(pathToFileURL(createRequire(root + '/package.json').resolve('vite')).href);
const v = await createServer({ root, logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const F = await v.ssrLoadModule('/src/lib/fiscal-engine.js');
const H = await v.ssrLoadModule('/src/lib/household-model.js');
const D = await v.ssrLoadModule('/src/lib/demographics.js');
const C = await v.ssrLoadModule('/src/lib/current-law-benefits.js');
const { stableRentFrac, RENT_TAX_DEFAULTS } = await v.ssrLoadModule('/src/lib/rent-taxes.js');
const GROUPS = ['B10', 'P10', 'P20', 'P30', 'P40', 'P50', 'P60', 'P70', 'P80', 'T10'];
const TYPES = [['Single', 1, 0], ['Single + 1', 1, 1], ['Single + 2', 1, 2], ['Married', 2, 0], ['Married + 2', 2, 2], ['Married + 3', 2, 3], ['Single 65+', 1, 0, true], ['Couple 65+', 2, 0, true]];
const YEARS = Array.from({ length: 30 }, (_, i) => i + 1);
function design(xb) {
  const bb = xb.brackets.map(([t, r]) => [t ?? Infinity, r]);
  return { incomeTaxBrackets: bb, incomeTaxFloorRate: 0, incomeTaxLow: bb[0][1], incomeTaxHigh: bb[bb.length - 1][1], incomeTaxThreshold: bb[bb.length - 2][0],
    incomeTaxExemptJoint: 0, incomeTaxExemptSingle: 0, vatRate: xb.vatRate, lvtRate: xb.lvtRate, carbonRate: 0, prebatePerCapita: xb.prebate,
    prebateIndex: xb.prebateIndex, citizenFloorIndex: xb.floorIndex, fttPct: xb.fttPct, stableTaxFrac: stableRentFrac({ ...RENT_TAX_DEFAULTS, fttPct: xb.fttPct }),
    healthContributionRate: xb.healthRate, healthContribExempt: xb.healthExempt, healthPaymentLevel: 'rate150-narrow-sch',
    ...(xb.eitcYears != null ? { programPhase: { ctc: 0, eitc: Math.round(xb.eitcYears), snap: Math.round(xb.snapYears) } } : { replacedProgramsPhaseYears: Math.round(xb.phaseYears ?? 0) }) };
}
const out = {};
for (const arg of process.argv.slice(3)) {
  const [label, spec] = arg.split('='); const [file, idx] = spec.split(':');
  const p = { ...F.BASE_PARAMS, ...design(JSON.parse(readFileSync(file, 'utf8'))[Number(idx ?? 0)]) };
  const fx = { ...p, grants: F.realGrantSeries(p), hh: F.householdFiscalSeries(p) };
  out[label] = Object.fromEntries(GROUPS.map(k => {
    const income = D.DEMOS[k].income;
    return [k, Object.fromEntries(TYPES.map(([t, adults, children, over65]) => {
      const medicaid = !over65 && income <= 1.38 * C.POVERTY_2025(adults + children) * C.TO_2024;
      const family = { adults, children, childrenUnder5: children > 0 ? 1 : 0, earnings: over65 ? 0 : income, ...(over65 ? {} : { coverage: medicaid ? 'medicaid' : 'employer' }) };
      const s = YEARS.map(y => {
        const f = H.householdFlowsAt({ income, family, over65: !!over65, wageIncome: !over65 }, y, fx);
        const total = f.net + adults * H.amcfG(y, fx) * H.liqRate(k, y) + (over65 ? 0 : H.workerEquityAt(income, y, fx).cash);
        return [total, total - (f.healthGain - f.healthTax)];
      });
      const noHealth = s.map(r => r[1]); s.splice(0, s.length, ...s.map(r => r[0]));
      return [t, { avg: s.reduce((a, b) => a + b, 0) / s.length, y1: s[0], y10: s[9], y30: s[29], min: Math.min(...s), minYear: s.indexOf(Math.min(...s)) + 1, medicaid, series: s.map(Math.round),
        noHealthAvg: noHealth.reduce((a, b) => a + b, 0) / noHealth.length, noHealthY1: noHealth[0], noHealthMin: Math.min(...noHealth) }];
    }))];
  }));
}
console.log(JSON.stringify({ incomes: Object.fromEntries(GROUPS.map(k => [k, D.DEMOS[k].income])), out }));
await v.close();
