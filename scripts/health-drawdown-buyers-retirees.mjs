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
const mk = x => { const p = { ...F.BASE_PARAMS, ...B, ...x }; return { p, rows: F.runFiscalSimulation(p, 35).rows, fx: { ...p, grants: F.realGrantSeries(p), hh: F.householdFiscalSeries(p) } }; };
const ON = mk({ amcfAgeDrawdownOn: true });
console.log('Who buys retirees\' and others\' sold units (drawdown on), % of withdrawals:');
for (const y of [1, 5, 10, 20, 35]) { const r = ON.rows[y - 1], w = r.citizenWithdrawals;
  console.log(`  Y${y}: withdrawals ${(w / r.nominalGdp * 100).toFixed(2)}% GDP | citizens' dividends ${(r.citizenWithdrawalBuys / w * 100).toFixed(0)}% | private ${(r.privateWithdrawalBuys / w * 100).toFixed(0)}% | Treasury ${(r.treasuryUnitPurchases / w * 100).toFixed(0)}%`); }
// 65+ couple: $36K Social Security [U, ~SSA average for a couple both drawing, 2024 $], rest pension/IRA.
// Corrected: current-law taxable Social Security on both income-tax sides (current retirees keep today's rule),
// health contribution on all income (ruled 2026-12-03), no Social Security contribution (no market capital income).
const SS = 36000;
const taxableSS = (other, ss) => { const pi = other + 0.5 * ss;
  if (pi <= 32000) return 0; if (pi <= 44000) return Math.min(0.5 * ss, 0.5 * (pi - 32000));
  return Math.min(0.85 * ss, 0.85 * (pi - 44000) + Math.min(0.5 * ss, 6000)); };
const AGE0 = 67;
for (const income of [40000, 60000, 80000, 120000]) {
  const ss = Math.min(SS, income), other = income - ss, taxable = other + taxableSS(other, ss);
  const line = [];
  for (const [lab, M] of [['old model', mk({})], ['corrected', mk({})], ['corrected + drawdown', ON]]) {
    const cells = [1, 5, 10, 20, 30].map(y => {
      if (lab === 'old model') return Math.round(H.householdFlowsAt({ income, hhSz: 2, over65: true, wageIncome: false, family: { adults: 2, children: 0, earnings: 0 } }, y, M.fx).net);
      const f = H.householdFlowsAt({ income, taxableIncome: taxable, hhSz: 2, over65: true, wageIncome: false, family: { adults: 2, children: 0, earnings: 0 } }, y, M.fx);
      const extraHealth = M.p.healthContributionRate * (income - taxable);
      const draw = lab.includes('drawdown') ? 2 * M.rows[y - 1].amcfDrawByAge[Math.min(100, AGE0 + y - 1)] : 0;
      return Math.round(f.net + f.ssAboveCap - extraHealth + draw);
    });
    line.push(`${lab.padEnd(21)} ${cells.map((c, i) => `Y${[1, 5, 10, 20, 30][i]} ${c}`).join('  ')}`);
  }
  console.log(`\nCouple 67+ in Year 1, $${income / 1000}K ($${ss / 1000}K Social Security):\n  ` + line.join('\n  '));
}
console.log('\nDrawdown per couple (both 67 in Y1):', [1, 5, 10, 20, 30].map(y => `Y${y} ${Math.round(2 * ON.rows[y - 1].amcfDrawByAge[Math.min(100, AGE0 + y - 1)])}`).join(' '));
await v.close();
