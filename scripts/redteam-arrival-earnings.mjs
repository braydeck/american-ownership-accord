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
// These gaps are against natives with the same schooling and years of work, not against the average resident,
// so they do not give arrivals' output relative to the average (what arrivalOutputWeight is). Kept for reference.
// What sizes the question instead (added 2026-12-04):
//   Break-even: the flat share of the average resident's output at which added residents leave Year-35 debt where
//   it would be with no added admissions (abundanceFloorOn false).
//   Points-system intake, Canada: Statistics Canada, The Daily 2021-12-06, Longitudinal Immigration Database
//   (https://www150.statcan.gc.ca/n1/daily-quotidien/211206/dq211206b-eng.htm), 2019 dollars, median wage among
//   those with wages one year after admission: economic principal applicants admitted 2018 $43,600; their spouses
//   and dependants $27,600; Canadian median $38,800 (2019). Principal applicants admitted 2009 at 18+: men $62,300
//   and women $44,900 in 2019.
//   Social Security check: added residents' benefits are sized at average earnings (immLevelRaw); the variant
//   sizes them at their weighted output (immLevel).
import { createServer } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';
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
    code = code.replace(a, 'const arrivalOutputWeight = t => globalThis.__AW ? globalThis.__AW(t) : ARRIVAL_JOB_OFFER_SHARE');
    const c = 'const ssImmigrantShare = immigrants > 0 ? (immLevelRaw - 1)';
    if (code.split(c).length !== 2) throw new Error('anchor ss');
    return code.replace(c, 'const ssImmigrantShare = immigrants > 0 ? ((globalThis.__SSE ? immLevel : immLevelRaw) - 1)');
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
// Break-even and the no-admissions comparison.
out.breakEven = []; out.canada = { source: 'Statistics Canada, The Daily 2021-12-06 (LIMDB), median wages, 2019 dollars',
  canadianMedian2019: 38800, principalYear1: 43600, dependantsYear1: 27600, principal2009MenIn2019: 62300, principal2009WomenIn2019: 44900 };
for (const k of ['principalYear1', 'dependantsYear1', 'principal2009MenIn2019', 'principal2009WomenIn2019']) out.canada[k + 'Ratio'] = +(out.canada[k] / 38800).toFixed(3);
for (const gc of ['central', 'low']) {
  const y = (w, x = {}, sse = false) => { globalThis.__AW = w == null ? null : () => w; globalThis.__SSE = sse;
    const r = F.runFiscalSimulation({ ...P, growthCase: gc, ...x }, 35).rows; globalThis.__AW = null; globalThis.__SSE = false;
    return { y10: r[9].debtToGdp, y35: r[34].debtToGdp }; };
  const ruledRun = y(null), none = y(null, { abundanceFloorOn: false });
  let lo = 0.3, hi = 1.2;
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (y(m).y35 > none.y35) lo = m; else hi = m; }
  out.breakEven.push({ growthCase: gc, ruled: ruledRun, noAddedAdmissions: none, breakEvenOutputShare: +((lo + hi) / 2).toFixed(3),
    flat: Object.fromEntries([1.1, 1.0, 0.9, 0.8].map((w) => [w, y(w)])), ruledSsFollowsEarnings: y(null, {}, true) });
}
// Canada's points-selected intake (scripts/redteam-arrival-canada.py writes the paths; t = 0..9, flat after).
const CA = JSON.parse(readFileSync('scripts/output/redteam-arrival-canada.json', 'utf8'));
const caW = (arr) => (t) => arr[Math.min(t, arr.length - 1)];
out.canadaRuns = [];
for (const gc of ['central', 'low']) {
  const go = (w) => { globalThis.__AW = w; const r = F.runFiscalSimulation({ ...P, growthCase: gc }, 35).rows; globalThis.__AW = null; return { y10: r[9].debtToGdp, y35: r[34].debtToGdp }; };
  const base = go(null);
  const strict = Object.fromEntries(Object.entries(CA.paths).map(([k, v]) => [k, Array.from({ length: 10 }, (_, i) => v.vsAge25to54[i + 1].ratio)]));
  for (const [label, arr] of [['economic, principal applicants and spouses', CA.engineWeights['economic, principal applicants and spouses']],
    ['economic, no pre-admission experience in Canada', CA.engineWeights['economic, no pre-admission experience in Canada']],
    ['all immigrants, every admission category', CA.engineWeights['all immigrants, every admission category']],
    ['strict: economic intake against Canadians 25-54', strict['economic, principal applicants and spouses']],
    ['strict: no pre-admission experience, against Canadians 25-54', strict['economic, no pre-admission experience in Canada']]]) {
    const r = go(caW(arr)); out.canadaRuns.push({ label, growthCase: gc, ...r, dY35: +(r.y35 - base.y35).toFixed(1), weights: arr });
  }
}
writeFileSync('scripts/output/redteam-arrival-earnings.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out.paths)); for (const r of out.runs) console.log(r.growthCase, r.label, r.y10, r.y35, r.dY35 ?? 0); console.log(JSON.stringify(out.breakEven), out.canada); for (const r of out.canadaRuns) console.log(r.growthCase, r.label, r.y10, r.y35, r.dY35);
process.exit(0);
