// Household measures (framework.md section 2.1-2.2; BUILD-BRIEF piece 7): wage test, income by group
// (reconciliation only, see `dina.status`), net consumption-tax position, household net worth, added
// residents. Net worth is reported re-sorted (groups re-ranked on each path each year) and for fixed
// households (Year-0 groups followed on both paths, with movement between groups). Both paths from
// the same macro-core run (params.macroCoreOn true), deterministic central case, Years 1, 5, 10, 20,
// 30, 35. Real dollars at the engine's price level, which has no VAT or FAT
// pass-through (a producer price level, cost-of-living.js); Year 0 = FY2025.
// Writes scripts/output/measures/household-report.json and the homeowner-compensation sizing
// overlay, scripts/output/measures/homeowner-compensation.json (measured only, not fed back).
// Also (Brayden, 2026-12-09): net worth catch-up years on three measures (total, excluding owner-
// occupied housing equity, and owner-occupied land at current law's price less the expected realized
// exit loss; netWorth.catchUpByMeasure) and the homeowner credit's loss measures per owner household
// by income, wealth and head-age group (ownerLossMeasures: Year-1 loss, expected realized exit loss,
// negative equity before and after the principal paydown, the 10% and under-water limits). From
// 2026-12-10 the expected exit loss counts exits during the owner's life only (sale to rent, long-term
// care, the land a downsizer gives up; Brayden: death is not an exit), with the earlier version
// (deaths and sales) beside it; the underwater relief, equity net of selling costs for its
// recipients at Years 1-5, and the sale-clearing option's expected use are reported there too.
// The computation lives in scripts/measures/lib/household-measures.mjs (shared with optimize.mjs).
//
// Provenance (fetched 2026-12-07; extraction in scripts/measures/household-sources.py):
//   Fed Distributional Financial Accounts, 2025:Q3 (net worth by wealth group, household counts).
//   Federal Reserve SCF 2025 public extract (households: weight, income, net worth, equity, business).
//   Federal Reserve SCF 2025 full public file (mortgage rate, year and term; scf-mortgage-terms.py).
//   EPI State of Working America Data Library v2026.11.17, hourly wage percentiles 2025 (CPS-ORG).
//   BLS ECEC, civilian workers, 2025 Q3 (wages, benefits, health insurance as % of compensation).
//   WID.world US, sptinc992j (Piketty-Saez-Zucman 2018 updated by Blanchet-Saez-Zucman), 2025.
//   Engine and household-layer inputs: src/lib/fiscal-engine.js, src/lib/macro/, src/lib/household-model.js.
// Tags: [S] sourced, [D] derived, [U] unsourced (listed in the output's `unsourced`).
// Deterministic; no randomness (seed not needed).
// Run: node scripts/measures/household-report.mjs
import { createServer } from 'vite';
import { writeFileSync, mkdirSync } from 'node:fs';
import { casesOf, engineCase, householdCase, CASE_NOTE } from './lib/cautious-cases.mjs';
import { loadHouseholdModules, householdMeasures, withOwnSaleOutlays } from './lib/household-measures.mjs';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
const M = await loadHouseholdModules(server);
// --params '{json}': overrides merged into the run (for one-change-at-a-time comparisons); --out DIR
// writes the two reports there instead of scripts/output/measures.
const argOf = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const OVERRIDES = JSON.parse(argOf('--params') ?? '{}'), OUT_DIR = argOf('--out') ?? 'scripts/output/measures';
// The run books its own sale-cover and sale-clearing outlays (withOwnSaleOutlays; for the default design
// these equal sale-outlays.json).
const P = withOwnSaleOutlays(M, { ...M.F.CORE_BASE_PARAMS, ...OVERRIDES }).P;
const { report, compOverlay } = householdMeasures(M, P);
// Growth-gap rate term: the design under the default and the two cautious cases (lib/cautious-cases.mjs).
{ const PS = await server.ssrLoadModule('/src/lib/macro/public-sector.js');
  report.growthRateCautiousCases = { note: CASE_NOTE, ...Object.fromEntries(Object.entries(casesOf(M.F)).map(([k, o]) => { const p = { ...M.F.CORE_BASE_PARAMS, ...OVERRIDES, ...o };
    return [k, { ...engineCase(M.F, PS, p), ...householdCase(M, p) }]; })) }; }
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(`${OUT_DIR}/household-report.json`, JSON.stringify(report, null, 1));
writeFileSync(`${OUT_DIR}/homeowner-compensation.json`, JSON.stringify(compOverlay, null, 1));
console.log(`wrote ${OUT_DIR}/household-report.json`);
console.log(JSON.stringify({ wageTest: report.wageTest.result, dina0: report.dina.year0, dina1: report.dina.years[1].reconciliation, topScale: report.dina.topPt1KeyScale }, null, 1));
await server.close();
