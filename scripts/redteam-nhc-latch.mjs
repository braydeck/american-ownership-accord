// Red team, FINDINGS 3.11 (2026-11-30): the NHC completions target switches back on for a single year
// whenever the surplus dips below 1.5% of the stock, building several million homes in that year. The ruled
// intent is to build at the target until the surplus is first reached, then size to admissions (the sized
// rule already closes the gap to the surplus over nhcShortageYears). This run latches the target off once
// the surplus is first reached and compares. Engine files are not edited. Writes
// scripts/output/redteam-nhc-latch.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const SWAPS = [
  // The NHC nets out the private building actually done, including builders' cutbacks when rents are
  // low (the reference implementation clamped the rent response at zero here, so cutbacks went unreplaced).
  ['(privateDemandUnits + lvtUnits + Math.max(0, responseUnits)) * ps', '(privateDemandUnits + lvtUnits + (globalThis.__RT_SIGNED ? responseUnits : Math.max(0, responseUnits))) * ps'],
  ['  const targetCompletions = hp.nhcCompletionTarget && priorPop && state.shortage > -hp.nhcTargetSurplusShare * state.stock',
   '  const targetCompletions = hp.nhcCompletionTarget && priorPop && !(globalThis.__RT_LATCH && state.targetReached) && state.shortage > -hp.nhcTargetSurplusShare * state.stock'],
  ['  return { stock, clStock, shortage, rentGap, nhc, nhcStock,',
   '  const targetReached = (state.targetReached ?? false) || shortage <= -hp.nhcTargetSurplusShare * stock;\n  return { targetReached, stock, clStock, shortage, rentGap, nhc, nhcStock,'],
];
const server = await createServer({
  root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'nhc-latch', transform(code, id) {
    if (!id.endsWith('/src/lib/housing.js')) return;
    for (const [a, b] of SWAPS) { if (!code.includes(a)) throw new Error(`anchor not found: ${a.slice(0, 70)}`); code = code.replace(a, b); }
    return code;
  } }],
});
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const run = (latch, extra = {}, signed = false) => {
  globalThis.__RT_LATCH = latch; globalThis.__RT_SIGNED = signed;
  const rows = F.runFiscalSimulation({ ...F.BASE_PARAMS, ...extra }, 35).rows;
  return {
    nhcK: rows.map((r) => r.nhcUnitsK),
    rentPct: Object.fromEntries([5, 10, 15, 20, 25, 30, 35].map((y) => [`y${y}`, rows[y - 1].rentVsCurrentLawPct])),
    debt: { y25: rows[24].debtToGdp, y30: rows[29].debtToGdp, y35: rows[34].debtToGdp, peak: Math.max(...rows.map((r) => r.debtToGdp)) },
    nhcStockY35M: rows[34].nhcStockM, maxNhcK: Math.max(...rows.map((r) => r.nhcUnitsK)),
  };
};
const out = { engine: run(false), latched: run(true), latchedSigned: run(true, {}, true), latchedSigned_low: run(true, { growthCase: 'low' }, true).debt, latchedSigned_rec5: run(true, { recessionYear: 5 }, true).debt, engine_low: run(false, { growthCase: 'low' }).debt, latched_low: run(true, { growthCase: 'low' }).debt,
  engine_rec5: run(false, { recessionYear: 5 }).debt, latched_rec5: run(true, { recessionYear: 5 }).debt };
await server.close();
writeFileSync('scripts/output/redteam-nhc-latch.json', JSON.stringify(out, null, 2));
for (const k of ['engine', 'latched', 'latchedSigned']) console.log(k, 'nhcK', out[k].nhcK.join(' '), '\n ', JSON.stringify({ rent: out[k].rentPct, debt: out[k].debt, stock: out[k].nhcStockY35M, max: out[k].maxNhcK }));
console.log('low', out.engine_low, out.latched_low, out.latchedSigned_low, '\nrec5', out.engine_rec5, out.latched_rec5, out.latchedSigned_rec5);
