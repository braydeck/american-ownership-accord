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
// Net gain vs current law by income group x family type, Design B, 2024 $.
// Cash taxes and transfers (householdFlowsAt with family) plus AMCF cash-outs (adults x grant x the
// income group's cash-out rate) and worker trust cash (the income bracket's per-filer payout).
// Coverage: Medicaid where income <= 138% of the 2025 poverty line for the family size, else employer.
const D = await v.ssrLoadModule('/src/lib/demographics.js');
const C = await v.ssrLoadModule('/src/lib/current-law-benefits.js');
const p = { ...F.BASE_PARAMS, ...B }, fx = { ...p, grants: F.realGrantSeries(p), hh: F.householdFiscalSeries(p) };
const GROUPS = ['B10', 'P10', 'P20', 'P30', 'P40', 'P50', 'P60', 'P70', 'P80', 'T10'];
const FAMS = [['Single', 1, 0], ['Single + 1 child', 1, 1], ['Single + 2', 1, 2], ['Married', 2, 0], ['Married + 2', 2, 2], ['Married + 3', 2, 3]];
const y = +process.argv[4];
const R = Math.round;
const out = [];
for (const k of GROUPS) {
  const income = D.DEMOS[k].income;
  const cells = FAMS.map(([, adults, children]) => {
    const size = adults + children, medicaid = income <= 1.38 * C.POVERTY_2025(size) * C.TO_2024;
    const family = { adults, children, childrenUnder5: children > 0 ? 1 : 0, earnings: income, coverage: medicaid ? 'medicaid' : 'employer' };
    const f = H.householdFlowsAt({ income, family }, y, fx);
    const amcf = adults * H.amcfG(y, fx) * H.liqRate(k, y);
    const we = H.workerEquityAt(income, y, fx);
    return `${R(f.net + amcf + we.cash).toLocaleString('en-US')}${medicaid ? '*' : ''}`;
  });
  out.push(`| ${k} ($${income / 1000}K) | ${cells.join(' | ')} |`);
}
console.log(`| Group | ${FAMS.map(f => f[0]).join(' | ')} |\n|${'---|'.repeat(FAMS.length + 1)}\n${out.join('\n')}`);
await v.close();
