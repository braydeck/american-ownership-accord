// Calibrates the foreign-liability premium slope (NFL_PREMIUM_BP in src/lib/macro/inputs.js) so that
// current law's Treasury rate rises a target number of basis points per point of federal debt over
// GDP: OLS of the rate on end-of-year debt/GDP along the core-on current-law path, Years 1-35 and
// Years 1-75 (ruled 2026-12-07; targets 1, 2 and 3 bp from Laubach 2009 and Neveu and Schafer 2024).
// Splits each slope into the premium, convenience-yield and clamp terms. Writes
// scripts/output/measures/closure-calibration.json. Deterministic; no randomness.
// Run: node scripts/measures/calibrate-closure.mjs
import { createServer } from 'vite';
import { writeFileSync, mkdirSync } from 'node:fs';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const P = { ...F.BASE_PARAMS, macroCoreOn: true };
const slopeOf = (xs, ys) => { const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  return xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0); };
const bp = v => Math.round(v * 100 * 1000) / 1000; // rate per unit of debt/GDP -> bp per point of debt/GDP, 3 decimals

function measure(psi) {
  const res = F.runFiscalSimulation({ ...P, macroNflPremiumBp: psi }, 75);
  const win = n => {
    const L = res.rows.slice(0, n).map(r => r.macro.levels), d = L.map(l => l.clDebtGdpEnd);
    const t = k => slopeOf(d, L.map(l => l.clRateTerms[k]));
    return { total: bp(slopeOf(d, L.map(l => l.clRate))), nflPremium: bp(t('nflPremium')), convenienceYield: bp(t('convenienceYield')), clamp: bp(t('clamp')),
      clDebtYearN: +(d[n - 1] * 100).toFixed(1), clNflStartYearN: res.rows[n - 1].macro.clNetForeignLiabilitiesPctGdpStart,
      clampYears: L.filter(l => l.clRateTerms.clamp !== 0).length };
  };
  return { psi, equityPremium: res.macro.equityPremium, y35: win(35), y75: win(75) };
}

// Slopes above about 5 bp give cycles in net foreign liabilities that hit the rate clamps; the search
// is limited to slopes where the current-law rate never clamps in Years 1-75.
const grid = Array.from({ length: 41 }, (_, i) => i * 0.15).map(measure);
const clean = g => g.y75.clampYears === 0;
// Bisection on psi for a target total slope in a window, where the grid brackets it.
function solve(target, w) {
  for (let i = 1; i < grid.length; i++) {
    const a = grid[i - 1], b = grid[i];
    if (clean(a) && clean(b) && (a[w].total - target) * (b[w].total - target) <= 0) {
      let lo = a.psi, hi = b.psi, flo = a[w].total - target;
      for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2, f = measure(mid)[w].total - target; if (f * flo <= 0) hi = mid; else { lo = mid; flo = f; } }
      const psi = Math.round((lo + hi) / 2 * 1000) / 1000;
      return { target, window: w, psi, check: measure(psi) };
    }
  }
  // Unreachable: refine the maximum by golden-section search around the best grid point.
  const best = grid.filter(clean).reduce((m, g) => g[w].total > m[w].total ? g : m);
  let lo = Math.max(0, best.psi - 0.15), hi = best.psi + 0.15;
  if (best.psi === 0) return { target, window: w, psi: null, unreachable: true, maxReachableBp: best[w].total, atPsi: 0, check: best };
  const phi = (Math.sqrt(5) - 1) / 2;
  for (let k = 0; k < 25; k++) {
    const a = hi - phi * (hi - lo), b = lo + phi * (hi - lo);
    if (measure(a)[w].total > measure(b)[w].total) hi = b; else lo = a;
  }
  const psi = Math.round((lo + hi) / 2 * 1000) / 1000, check = measure(psi);
  return { target, window: w, psi: null, unreachable: true, maxReachableBp: check[w].total, atPsi: psi, check };
}
const solutions = [1, 2, 3].flatMap(t => ['y35', 'y75'].map(w => solve(t, w)));
const out = { generated: new Date().toISOString().slice(0, 10), grid, solutions };
mkdirSync('scripts/output/measures', { recursive: true });
writeFileSync('scripts/output/measures/closure-calibration.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(solutions.map(s => ({ target: s.target, window: s.window, psi: s.psi, unreachable: s.unreachable, max: s.maxReachableBp, atPsi: s.atPsi,
  y35: s.check?.y35, y75: s.check?.y75 })), null, 1));
await server.close();
