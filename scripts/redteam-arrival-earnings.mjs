// Red team, 3.12 sourcing (2026-12-04): arrivals' earnings path against US longitudinal evidence.
// Ruled path (fiscal-engine.js arrivalOutputWeight): half of arrivals at the average from Year 1, half from 65% to
// 100% at Year 10; blended 0.825 rising to 1.0.
// Source: Villarreal and Tamborini (2018), "Immigrants' Economic Assimilation: Evidence from Longitudinal Earnings
// Records", American Sociological Review 83(4):686-715, Table 2 (https://pmc.ncbi.nlm.nih.gov/articles/PMC6290669/):
// SIPP linked to SSA earnings, legal immigrant men (undocumented excluded by the match) against native men with the
// same education and experience. Log-earnings gap at 1-2 years: -0.283, plus 0.091 for the 1994-2000 cohort, plus
// -0.142 (6-10 years of work experience on arrival) or -0.361 (11+). Catch-up by years in the US: +0.111 (3-4),
// +0.173 (5-6), +0.214 (7-8), +0.242 (9-10), +0.261 (11-12), +0.278 (13-14), +0.273 (15-16), +0.305 (17-18),
// +0.326 (19-20), held flat after 20. Paths below are exp(gap) by years since arrival, 1994-2000 cohort.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
const CATCH = [[1, 0], [3, 0.111], [5, 0.173], [7, 0.214], [9, 0.242], [11, 0.261], [13, 0.278], [15, 0.273], [17, 0.305], [19, 0.326]];
const START = -0.283 + 0.091;
const path = (expAdj) => (t) => { // t = years since arrival (0 = arrival year in the engine's indexing)
  const y = t + 1; let c = 0;
  for (let i = 0; i < CATCH.length; i++) if (y >= CATCH[i][0]) c = CATCH[i][1];
  return Math.min(1.1, Math.exp(START + expAdj + c));
};
const PATHS = { 'experience 0-5 years': path(0), 'experience 6-10 years': path(-0.142), 'experience 11+ years': path(-0.361) };
const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'arrival-earnings', transform(code, id) {
    if (!id.split('?')[0].endsWith('/src/lib/fiscal-engine.js')) return;
    const a = 'const arrivalOutputWeight = t => ARRIVAL_JOB_OFFER_SHARE';
    const n = code.split(a).length - 1; if (n !== 1) throw new Error('anchor ' + n);
    return code.replace(a, 'const arrivalOutputWeight = t => globalThis.__AW ? globalThis.__AW(t) : ARRIVAL_JOB_OFFER_SHARE');
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const P = F.BASE_PARAMS;
const out = { paths: {}, runs: [] };
for (const [k, f] of Object.entries(PATHS)) out.paths[k] = [0, 4, 9, 14, 19, 29].map((t) => [t + 1, +f(t).toFixed(3)]);
const ruled = (t) => 0.5 + 0.5 * (t < 10 ? 0.65 + 0.35 * t / 10 : 1);
out.paths.ruled = [0, 4, 9, 14, 19, 29].map((t) => [t + 1, +ruled(t).toFixed(3)]);
for (const gc of ['central', 'low']) {
  const extra = { growthCase: gc };
  globalThis.__AW = null;
  const base = F.runFiscalSimulation({ ...P, ...extra }, 35).rows;
  out.runs.push({ label: 'ruled path', growthCase: gc, y35: base[34].debtToGdp, y10: base[9].debtToGdp });
  const variants = { ...PATHS, 'job-offer half at the average, other half on the 6-10 path': (t) => 0.5 + 0.5 * PATHS['experience 6-10 years'](t) };
  for (const [label, f] of Object.entries(variants)) {
    globalThis.__AW = f;
    const r = F.runFiscalSimulation({ ...P, ...extra }, 35).rows;
    out.runs.push({ label, growthCase: gc, y35: r[34].debtToGdp, y10: r[9].debtToGdp, dY35: +(r[34].debtToGdp - base[34].debtToGdp).toFixed(1) });
  }
  globalThis.__AW = null;
}
writeFileSync('scripts/output/redteam-arrival-earnings.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out.paths)); for (const r of out.runs) console.log(r.growthCase, r.label, r.y10, r.y35, r.dY35 ?? 0);
process.exit(0);
