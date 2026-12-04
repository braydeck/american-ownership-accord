// Red team, FINDINGS 3.9 (2026-12-02): top earners' response split into postponed income and lost
// income. Engine files are not edited; in-memory vite transforms. Writes
// scripts/output/redteam-deferred-income.json.
//
// Rulings applied (Brayden, 2026-12-02):
//   - The response applies to income: reported income above $200K shrinks to z = agi x f and the
//     schedule, Social Security and health contribution are re-run on z (Saez, Slemrod and Giertz
//     2012, eq. 3).
//   - Medicare 3.8% and the average state top rate 5.86% sit on both sides of the rate comparison
//     (Saez, Slemrod and Giertz p. 8 n. 12; Diamond and Saez 2011 n. 3).
//   - Carryover basis everywhere, gains taxed at death and on gifts with no exclusion (installments
//     instead), loans over $5M against assets taxed as a sale. So income kept in a company or in
//     unsold shares is postponed, not lost.
// Model of the postponed part: each year a share d of the income that drops out of the top base
// goes into a balance (nominal dollars). The balance grows at R and a share rho of it is realized
// each year (sales, large loans, deaths), taxed at TAU. The remainder of the response (timing
// around enactment, pay bargaining, any real effort response, startup rollover until realized) is
// lost, as in the engine.
//   R = 7% nominal: 4.5% real plus the engine's 2.5% inflation (as in redteam-growth-tax-credit.mjs). [U]
//   TAU = 82.4%: top income-tax rate 61.12% + Social Security 12.4% + health 8.88% (engine defaults).
//   d: central 0.40. The literature review's central response is 0.25 on income without
//      attributing closely held companies' retained profits to owners and 0.15 with it, so 0.10 of
//      0.25 is income kept in companies [D]. Norway: the personal-income response above 0.9 falls to
//      about 0.5 once retained profits are counted (Alstadsaeter et al., NBER w22888, Table 1), 45%
//      [S, via redteam-eti-litreview.md]. Low 0.25, high 0.55. [U ranges]
//   rho: central 5% a year (mean holding about 20 years). Low 3%: realized only at death, about 30
//      years after the income is held back by a filer in their mid-50s. High 10%. [U]
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const ENGINE_LINE = 'raw += r; perFiler += r * f; ssPerFiler += SS_RATE * ssBase * f; healthPerFiler += healthRate * healthBase * f;';
const INCOME_LINE = 'raw += r; if (globalThis.__RT_INCOME && agi > floor) { const z = agi * f; perFiler += accordScheduleTax(z, sd, sched); '
  + 'ssPerFiler += SS_RATE * (ssUncapOn ? ssAboveCapBase(z, b.jFrac) : 0); healthPerFiler += healthRate * Math.max(0, z - healthExempt); '
  + 'globalThis.__RT_LOST = (globalThis.__RT_LOST ?? 0) + (agi - z) * b.filers / pts.length / INCOME_REF_GDP; } '
  + 'else { perFiler += r * f; ssPerFiler += SS_RATE * ssBase * f; healthPerFiler += healthRate * healthBase * f; }';
const F_LINE = 'const f = Math.pow(Math.max(0.05, 1 - m) / Math.max(0.05, 1 - mc), agi > floor ? etiTop : etiMid);';
const F_WEDGE = 'const cw = globalThis.__RT_COMMON && agi > floor ? globalThis.__RT_COMMON : 0; '
  + 'const f = Math.pow(Math.max(0.01, 1 - m - cw) / Math.max(0.05, 1 - mc - cw), agi > floor ? etiTop : etiMid);';

const FE = [
  ['const incomeTaxSplit = incomeTaxSplitForFiscal({', 'globalThis.__RT_LOST = 0;\n    const incomeTaxSplit = incomeTaxSplitForFiscal({'],
  ['const publicOptionRev = ',
   ''
   + '    const __pl = globalThis.__RT_POOL; let poolRev = 0;\n'
   + '    if (__pl) { if (yr === 1) { __pl.P = 0; __pl.hist = []; } __pl.P *= 1 + __pl.R; const rel = __pl.P * __pl.rho; __pl.P -= rel;'
   + ' __pl.P += __pl.d * globalThis.__RT_LOST * nominalGdp; poolRev = rel * __pl.tau * el(\'capGains\');'
   + ' __pl.hist.push({ yr, balancePctGdp: __pl.P / nominalGdp * 100, revPctGdp: poolRev / nominalGdp * 100, lostIncomePctGdp: globalThis.__RT_LOST * 100 }); }\n    const publicOptionRev = '],
  ['+ incomeTax + payrollTax + otherTax + publicOptionRev + realizationRev + healthContribution;',
   '+ incomeTax + payrollTax + otherTax + publicOptionRev + realizationRev + healthContribution + poolRev;'],
];

const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'deferred-income', transform(code, id) {
    if (id.endsWith('/src/lib/income-tax.js')) {
      if (!code.includes(ENGINE_LINE) || !code.includes(F_LINE)) throw new Error('anchor not found in income-tax.js');
      return code.replace(ENGINE_LINE, INCOME_LINE).replace(F_LINE, F_WEDGE);
    }
    if (id.endsWith('/src/lib/fiscal-engine.js')) {
      for (const [a, b] of FE) { if (!code.includes(a)) throw new Error(`anchor not found in fiscal-engine.js: ${a.slice(0, 60)}`); code = code.replace(a, b); }
      return code;
    }
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const P = F.BASE_PARAMS;
const COMMON = 0.038 + 0.0586;
const TAU = P.incomeTaxHigh + 0.124 + P.healthContributionRate;
const r1 = (x) => +x.toFixed(1), r2 = (x) => +x.toFixed(2);

function run(label, { eti = 0.15, rulings = true, d = 0, rho = 0.05, growthCase } = {}) {
  globalThis.__RT_INCOME = rulings; globalThis.__RT_COMMON = rulings ? COMMON : 0;
  globalThis.__RT_POOL = d > 0 ? { R: 0.07, rho, d, tau: TAU, P: 0, hist: [] } : null;
  const rows = F.runFiscalSimulation({ ...P, incomeTaxEtiTop: eti, ...(growthCase ? { growthCase } : {}) }, 35).rows;
  const pool = globalThis.__RT_POOL;
  globalThis.__RT_INCOME = false; globalThis.__RT_COMMON = 0; globalThis.__RT_POOL = null;
  const peak = Math.max(...rows.map((x) => x.debtToGdp));
  const h = (y) => pool?.hist[y - 1];
  return { label, eti, rulings, d, rho, growthCase: growthCase ?? 'normal',
    debtToGdp: { y10: rows[9].debtToGdp, y20: rows[19].debtToGdp, y30: rows[29].debtToGdp, y35: rows[34].debtToGdp },
    peak: r1(peak), peakYear: rows.findIndex((x) => x.debtToGdp === peak) + 1,
    ...(pool ? {
      lostIncomeY10PctGdp: r2(h(10).lostIncomePctGdp),
      deferredTaxRevPctGdp: { y10: r2(h(10).revPctGdp), y20: r2(h(20).revPctGdp), y35: r2(h(35).revPctGdp) },
      balanceY35PctGdp: r2(h(35).balancePctGdp),
      taxStillOwedY35PctGdp: r2(h(35).balancePctGdp * TAU),
    } : {}) };
}

if (process.env.RT_SWEEP) {
  const rates = [0.40, 0.45, 0.50, 0.55, 0.6112];
  const cases = { central: { eti: 0.25, d: 0.40, rho: 0.05 }, favorable: { eti: 0.15, d: 0.40, rho: 0.05 }, harsh: { eti: 0.50, d: 0.40, rho: 0.05 } };
  const sweep = {};
  for (const [k, c] of Object.entries(cases)) sweep[k] = rates.map((h) => { const save = P.incomeTaxHigh; P.incomeTaxHigh = h; const r = run(k, c); P.incomeTaxHigh = save; return { topRate: h, y35: r.debtToGdp.y35, peak: r.peak }; });
  writeFileSync('scripts/output/redteam-deferred-income-toprate.json', JSON.stringify(sweep, null, 2));
  for (const [k, v] of Object.entries(sweep)) console.log(k, v.map((x) => `${(x.topRate * 100).toFixed(1)}%: ${x.y35}`).join('  '));
  await s.close(); process.exit(0);
}
const runs = [
  run('Engine now (0.15 on the tax bill)', { rulings: false }),
  run('Rulings, 0.15, nothing postponed', { eti: 0.15 }),
  run('Rulings, 0.25, nothing postponed', { eti: 0.25 }),
  run('Rulings, 0.25, 40% postponed, 5% realized a year (central)', { eti: 0.25, d: 0.40, rho: 0.05 }),
  run('Central, realized only at death (3% a year)', { eti: 0.25, d: 0.40, rho: 0.03 }),
  run('Central, realized faster (10% a year)', { eti: 0.25, d: 0.40, rho: 0.10 }),
  run('Central, 25% postponed', { eti: 0.25, d: 0.25, rho: 0.05 }),
  run('Central, 55% postponed', { eti: 0.25, d: 0.55, rho: 0.05 }),
  run('Rulings, 0.15, 40% postponed (favorable)', { eti: 0.15, d: 0.40, rho: 0.05 }),
  run('Rulings, 0.50, 40% postponed (harsh)', { eti: 0.50, d: 0.40, rho: 0.05 }),
  run('Engine now, low growth', { rulings: false, growthCase: 'low' }),
  run('Central, low growth', { eti: 0.25, d: 0.40, rho: 0.05, growthCase: 'low' }),
];
const out = { inputs: { R: 0.07, TAU: r2(TAU), COMMON }, runs };
writeFileSync('scripts/output/redteam-deferred-income.json', JSON.stringify(out, null, 2));
console.table(runs.map((r) => ({ label: r.label.slice(0, 52), y10: r.debtToGdp.y10, y20: r.debtToGdp.y20, y35: r.debtToGdp.y35, peak: r.peak, rev35: r.deferredTaxRevPctGdp?.y35, owed35: r.taxStillOwedY35PctGdp })));
await s.close();
