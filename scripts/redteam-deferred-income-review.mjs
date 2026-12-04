// Red team, FINDINGS 3.9 (2026-12-02), review of the deferred-income cases against an outside note.
// Same model as scripts/redteam-deferred-income.mjs, plus Medicare handled per side of the rate
// comparison: 'both' = 3.8% on both sides (first build); 'wages' = Accord side carries 3.8% only on
// the wage share of income (1 - cgShare), since the engine keeps Medicare payroll tax (5.4% of GDP,
// current law) but its Accord income tax does not collect the 3.8% net investment income tax;
// 'none' = no 3.8% on the Accord side (NIIT and Medicare folded into the health contribution).
// Current-law side always carries 3.8%. State 5.86% on both sides.
// Superseded header follows:
// Top earners' response split into postponed income and lost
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
const F_WEDGE = 'const on = globalThis.__RT_COMMON && agi > floor; const md = globalThis.__RT_MED ?? "both"; '
  + 'const cwC = on ? 0.0586 + 0.038 : 0; const cwA = on ? 0.0586 + (md === "both" ? 0.038 : md === "wages" ? 0.038 * (1 - b.cgShare) : md === "swap" ? 0.033 : 0) : 0; '
  + 'const f = Math.pow(Math.max(0.01, 1 - m - cwA) / Math.max(0.05, 1 - mc - cwC), agi > floor ? etiTop : etiMid);';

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

function run(label, { eti = 0.15, rulings = true, d = 0, rho = 0.05, growthCase, med = 'both' } = {}) {
  globalThis.__RT_MED = med; globalThis.__RT_INCOME = rulings; globalThis.__RT_COMMON = rulings ? COMMON : 0;
  globalThis.__RT_POOL = d > 0 ? { R: 0.07, rho, d, tau: TAU, P: 0, hist: [] } : null;
  const rows = F.runFiscalSimulation({ ...P, incomeTaxEtiTop: eti, ...(growthCase ? { growthCase } : {}) }, 35).rows;
  const pool = globalThis.__RT_POOL;
  globalThis.__RT_INCOME = false; globalThis.__RT_COMMON = 0; globalThis.__RT_POOL = null;
  const peak = Math.max(...rows.map((x) => x.debtToGdp));
  const h = (y) => pool?.hist[y - 1];
  return { label, eti, rulings, d, rho, med, growthCase: growthCase ?? 'normal',
    debtToGdp: { y10: rows[9].debtToGdp, y20: rows[19].debtToGdp, y30: rows[29].debtToGdp, y35: rows[34].debtToGdp },
    peak: r1(peak), peakYear: rows.findIndex((x) => x.debtToGdp === peak) + 1,
    ...(pool ? {
      lostIncomeY10PctGdp: r2(h(10).lostIncomePctGdp),
      deferredTaxRevPctGdp: { y10: r2(h(10).revPctGdp), y20: r2(h(20).revPctGdp), y35: r2(h(35).revPctGdp) },
      balanceY35PctGdp: r2(h(35).balancePctGdp),
      taxStillOwedY35PctGdp: r2(h(35).balancePctGdp * TAU),
    } : {}) };
}

if (process.env.RT_SHELTERS) {
  // 2026-12-02: shelters closed (Canonical 4.9-4.12). Kept profits of closely held firms are taxed to owners
  // yearly, so they leave the response. Remaining response by income type: gains (postponed: taxed at sale or
  // death) and ordinary income (lost: bargaining gap, evasion, emigration). Gains share of AGI above $200K
  // 0.248 (brackets.js cgShare, AGI-weighted). Central e_ordinary 0.10 (Romer-Romer 0.11 gross income;
  // Kleven-Schultz 0.05-0.10), e_gains 0.30 [U]: total 0.248*0.30 + 0.752*0.10 = 0.15, postponed 0.074/0.15 = 0.50.
  const out = { grid: [], sweep: [] };
  out.grid.push(run('Engine now', { rulings: false }));
  const cases = [['central 0.15 / 50%', 0.15, 0.50], ['0.15 / 40%', 0.15, 0.40], ['0.15 / 60%', 0.15, 0.60],
    ['favorable 0.10 / 45%', 0.10, 0.45], ['harsh 0.20 / 55%', 0.20, 0.55], ['0.20 / 45%', 0.20, 0.45]];
  for (const [l, eti, d] of cases) out.grid.push(run(l, { eti, d, rho: 0.05, med: 'swap' }));
  out.grid.push(run('central, 3% a year', { eti: 0.15, d: 0.50, rho: 0.03, med: 'swap' }));
  out.grid.push(run('central, 10% a year', { eti: 0.15, d: 0.50, rho: 0.10, med: 'swap' }));
  out.grid.push(run('central, low growth', { eti: 0.15, d: 0.50, rho: 0.05, med: 'swap', growthCase: 'low' }));
  out.grid.push(run('harsh, low growth', { eti: 0.20, d: 0.55, rho: 0.05, med: 'swap', growthCase: 'low' }));
  for (const [l, eti, d] of [cases[0], cases[3], cases[4]])
    out.sweep.push({ case: l, rows: [0.40, 0.45, 0.50, 0.55, 0.6112].map((h) => { const sv = P.incomeTaxHigh; P.incomeTaxHigh = h; const r = run(l, { eti, d, rho: 0.05, med: 'swap' }); P.incomeTaxHigh = sv; return { topRate: h, y35: r.debtToGdp.y35, peak: r.peak }; }) });
  writeFileSync('scripts/output/redteam-deferred-income-shelters.json', JSON.stringify(out, null, 2));
  for (const r of out.grid) console.log(r.label.padEnd(24), r.debtToGdp.y10, r.debtToGdp.y35, r.peak, r.peakYear, r.taxStillOwedY35PctGdp ?? '');
  for (const sw of out.sweep) console.log(sw.case, sw.rows.map((x) => `${(x.topRate * 100).toFixed(0)}%: ${x.y35} (pk ${x.peak})`).join('  '));
  await s.close(); process.exit(0);
}
if (process.env.RT_RULED) {
  // Ruling 2026-12-02: Medicare HI, the 0.9% and the NIIT repealed, health contribution +3.3 pts (revenue-neutral
  // swap per the healthcare supplement session), so the Accord side carries 3.3 instead of 3.8 (CY2024 HI payroll $396.4B, Trustees 2025 Table II.B1).
  const out = { grid: [], sweep: {} };
  out.grid.push(run('Engine now', { rulings: false }));
  for (const eti of [0.15, 0.20, 0.25]) for (const d of [0.40, 0.60, 0.75]) out.grid.push(run(`swap e${eti} d${d}`, { eti, d, rho: 0.05, med: 'swap' }));
  for (const rho of [0.03, 0.10]) out.grid.push(run(`swap e0.2 d0.6 rho${rho}`, { eti: 0.20, d: 0.60, rho, med: 'swap' }));
  out.grid.push(run('swap e0.2 d0.6 low growth', { eti: 0.20, d: 0.60, rho: 0.05, med: 'swap', growthCase: 'low' }));
  for (const [k, c] of Object.entries({ e15d60: [0.15, 0.6], e20d60: [0.20, 0.6], e25d40: [0.25, 0.4] }))
    out.sweep[k] = [0.40, 0.45, 0.50, 0.55, 0.6112].map((h) => { const sv = P.incomeTaxHigh; P.incomeTaxHigh = h; const r = run(k, { eti: c[0], d: c[1], rho: 0.05, med: 'swap' }); P.incomeTaxHigh = sv; return { topRate: h, y10: r.debtToGdp.y10, y35: r.debtToGdp.y35, peak: r.peak }; });
  writeFileSync('scripts/output/redteam-deferred-income-ruled.json', JSON.stringify(out, null, 2));
  for (const r of out.grid) console.log(r.label.padEnd(28), r.debtToGdp.y10, r.debtToGdp.y35, r.peak, r.peakYear);
  for (const [k, v] of Object.entries(out.sweep)) console.log(k, v.map((x) => `${(x.topRate * 100).toFixed(0)}%: ${x.y35} (pk ${x.peak})`).join('  '));
  await s.close(); process.exit(0);
}
const runs = [run('Engine now', { rulings: false })];
for (const med of ['both', 'wages', 'none'])
  for (const eti of [0.15, 0.20, 0.25])
    for (const d of [0.40, 0.60, 0.75]) runs.push(run(`${med} e${eti} d${d}`, { eti, d, rho: 0.05, med }));
for (const rho of [0.03, 0.10]) runs.push(run(`wages e0.2 d0.6 rho${rho}`, { eti: 0.20, d: 0.60, rho, med: 'wages' }));
runs.push(run('wages e0.2 d0.6 low growth', { eti: 0.20, d: 0.60, rho: 0.05, med: 'wages', growthCase: 'low' }));
runs.push(run('wages e0.25 d0.4 low growth', { eti: 0.25, d: 0.40, rho: 0.05, med: 'wages', growthCase: 'low' }));
writeFileSync('scripts/output/redteam-deferred-income-review.json', JSON.stringify({ runs }, null, 2));
for (const r of runs) console.log(r.label.padEnd(30), r.debtToGdp.y35, r.lostIncomeY10PctGdp ?? '');
await s.close();
