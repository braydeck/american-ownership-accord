// Red team, FINDINGS 3.6: engine runs with the Growth Tax / Equity Excise transition wedge on
// investment. The GDP path is the ownership wedge alone (scripts/redteam-growth-tax-wedge.py case
// minus corporate-tax repeal alone), multiplied onto the engine's GDP level in memory; the engine's
// own taxMix channel, which already credits corporate tax repeal, is kept. Engine files are not edited.
// Writes scripts/output/redteam-growth-tax-engine.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

// Same inputs as redteam-growth-tax-wedge.py.
const fAPts = [[0, 0], [5, 0.05], [10, 0.101], [20, 0.176], [30, 0.197], [40, 0.205]];
const interp = (x) => {
  for (let k = 1; k < fAPts.length; k++) {
    const [x0, y0] = fAPts[k - 1], [x1, y1] = fAPts[k];
    if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
  }
  return fAPts.at(-1)[1];
};
function wedgePath(kind, lnuCL, eps, years = 80) {
  const g = [0], gCit = [0];
  for (let t = 1; t <= years; t++) {
    const fA = interp(t), fW = Math.min(0.21, 0.042 * t);
    const wInt = 1 - 0.58 / (1 - fA - fW), wDebt = 1 - 0.79 / (1 - fA);
    const w = kind === 'internal' ? wInt : kind === 'debt' ? wDebt : 0.5 * (wInt + wDebt);
    const tgt = -eps * (-Math.log(1 - w) - lnuCL);
    const tgtCit = -eps * (-lnuCL);
    g.push(g[t - 1] + 0.15 * (tgt - g[t - 1]));
    gCit.push(gCit[t - 1] + 0.15 * (tgtCit - gCit[t - 1]));
  }
  return g.map((v, t) => v - gCit[t]); // ownership wedge only, as a fraction of GDP
}
const CASES = {
  none: null,
  low: wedgePath('debt', 0.055, 0.125),      // smallest drag
  central: wedgePath('blend', 0.045, 0.2),
  high: wedgePath('internal', 0.03, 0.25),  // largest drag
};

const out = {};
for (const [name, path] of Object.entries(CASES)) {
  globalThis.__RT_WEDGE = path;
  const s = await createServer({
    root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
    optimizeDeps: { noDiscovery: true, entries: [] },
    plugins: [{ name: 'gt-wedge', transform(code, id) {
      if (!id.endsWith('/src/lib/fiscal-engine.js')) return;
      const anchor = "if (growthCase === 'high' && yr >= 20) level *= Math.pow(1.001, yr - 19);";
      if (!code.includes(anchor)) throw new Error('growthLevelFactor anchor not found');
      return code.replace(anchor, `${anchor}\n  if (globalThis.__RT_WEDGE) level *= 1 + (globalThis.__RT_WEDGE[yr] ?? 0);`);
    } }],
  });
  const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
  const r = F.runFiscalSimulation({ ...F.BASE_PARAMS }, 35).rows;
  const pick = (k) => ({ y10: r[9][k], y25: r[24][k], y30: r[29][k], y35: r[34][k] });
  out[name] = {
    gdpEffectPct: path ? { y5: +(path[5] * 100).toFixed(2), y10: +(path[10] * 100).toFixed(2), y20: +(path[20] * 100).toFixed(2), y30: +(path[30] * 100).toFixed(2) } : null,
    debtToGdp: pick('debtToGdp'),
    maxDebtY1to35: Math.max(...r.slice(0, 35).map((x) => x.debtToGdp)),
  };
  await s.close();
}
writeFileSync('scripts/output/redteam-growth-tax-engine.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
