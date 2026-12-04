// Red team, Growth Tax item 4.6 follow-up, 2026-12-04: does a longer high-water mark absorb firm swings?
// Brayden's dispute asked whether a rolling window already smooths value swings. The Canonical's
// window is a rolling 3-year high (§1.1; engine GROWTH_TAX_HWM_YEARS). This reruns the 4.6 firm
// test (1,000 firms, seeded shocks, seed 42) with 3-year, 5-year and permanent (35-year) windows.
// Engine files are not edited; the window length is swapped in memory.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const FE = [
  ['const GROWTH_TAX_HWM_YEARS = 3;', 'const GROWTH_TAX_HWM_YEARS = globalThis.__HWM ?? 3;'],
  ['poolShare = poolShare.map((s, i) => s * (1 + poolDelta[i]));',
   'poolShare = poolShare.map((s, i) => s * (1 + poolDelta[i]) * (globalThis.__MC ? globalThis.__MC(i) : 1));'],
];
const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'growth-tax-hwm', transform(code, id) {
    if (!id.split('?')[0].endsWith('/src/lib/fiscal-engine.js')) return;
    for (const [a, b] of FE) {
      const n = code.split(a).length - 1;
      if (n !== 1) throw new Error(`anchor found ${n} times: ${a.slice(0, 70)}`);
      code = code.replace(a, b);
    }
    return code;
  } }],
});
const { makeRng } = await s.ssrLoadModule('/src/lib/prng.js');
const out = { notes: 'Engine baseline BASE_PARAMS on the working tree at run time; seed 42.', runs: [] };
for (const hwm of [3, 5, 35]) {
  globalThis.__HWM = hwm;
  // fresh module per window, since the constant is read at module load
  const F = await s.ssrLoadModule(`/src/lib/fiscal-engine.js?hwm=${hwm}`);
  const P = F.BASE_PARAMS;
  for (const [label, sig] of [['engine groups', 0], ['1,000 firms, no swings', -1], ['1,000 firms, 31% swings', 0.31]]) {
    const rng = makeRng(42);
    globalThis.__MC = sig > 0 ? () => Math.exp(sig * rng.normal() - sig ** 2 / 2) : null;
    const prm = sig ? { ...P, incumbentPools: 1000, incumbentGrowthSpread: 0 } : P;
    const rows = F.runFiscalSimulation(prm, 35).rows;
    globalThis.__MC = null;
    const at = (y) => rows[y - 1];
    out.runs.push({ hwmYears: hwm, label, debtY35: at(35).debtToGdp, amcfOwnPct: { y10: at(10).amcfOwnershipPct, y20: at(20).amcfOwnershipPct },
      growthTaxPctGdpY10: +(at(10).growthTax / at(10).nominalGdp * 100).toFixed(2), grantY30Real: Math.round(at(30).grantsPerCapita / at(30).priceLevel) });
  }
}
writeFileSync('scripts/output/redteam-growth-tax-hwm.json', JSON.stringify(out, null, 2));
for (const r of out.runs) console.log(JSON.stringify(r));
await s.close();
