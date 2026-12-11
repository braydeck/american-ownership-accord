// Homeowner credit: the core-on default design's credit (CORE_DESIGN, loss share, since 2026-12-11)
// against the flat credit of card 1 (homeownerCreditTarget 'all', $50K) and three targeted variants of it
// (sizing only), with no credit as the reference. Variants (src/lib/macro/homeowner-credit.js):
// 'bottom80', owners below the P80 Year-0 wealth line only; 'phaseP80P90', the balance phases out
// linearly from the P80 to the P90 Year-0 wealth line; 'nwCap', the loss up to $50K capped at 25% of the
// household's Year-0 net worth. --site-design runs every design on the site's tax design (BASE_PARAMS),
// as before 2026-12-11, and writes homeowner-credit-variants-site-design.json.
// Each design books its own sale-cover and sale-clearing outlays (household-measures.mjs
// withOwnSaleOutlays), passed to the household report and used in the deterministic run and the draws.
// For each design, with the macro core on (CORE_BASE_PARAMS):
//   - total balances granted and the cost by year (credit on bills plus cash to 65+ sellers), and the
//     same by Year-0 wealth group and head age (household-report.mjs, homeowner-compensation.json);
//   - Accord debt held by the public / GDP at Years 10 and 35, deterministic;
//   - the share of the 1,000 shock draws (seed 42, src/lib/macro/shocks.js) where debt passes the
//     market-access threshold (259% of GDP, data/market-access.json) by Years 20 and 35, each design
//     with its own expectations and central path, as in run-draws.mjs (a path that turns non-finite
//     first is a failure, not a crossing);
//   - the net worth gap to current law and its catch-up year for the bottom 50% and P50-P80, groups
//     re-sorted each year and fixed Year-0 households (household-report.mjs gapsWithCredit);
//   - the Year-1 loss after the credit for owners under 35 and 65 and over.
// Provenance: as household-report.mjs and run-draws.mjs. Randomness: the project PRNG, seed 42,
// inside shocks.js; the same draws for every design.
// Writes scripts/output/measures/homeowner-credit-variants.json.
// Run: node scripts/measures/homeowner-credit-variants.mjs [--site-design] (about 6 minutes)
import { createServer } from 'vite';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const Sh = await server.ssrLoadModule('/src/lib/macro/shocks.js');
const Dr = await server.ssrLoadModule('/src/lib/macro/driver.js');
const { loadHouseholdModules, withOwnSaleOutlays } = await import('./lib/household-measures.mjs');
const HM = await loadHouseholdModules(server);

const HORIZON = Sh.SHOCK_YEARS, N = Sh.SHOCK_DRAWS;
const THR = JSON.parse(readFileSync('scripts/measures/data/market-access.json', 'utf8')).thresholdPctGdp;
const SITE = process.argv.includes('--site-design');
const P = { ...F.CORE_BASE_PARAMS, ...(SITE ? F.SITE_DESIGN : {}) };
const FLAT = { homeownerCreditTarget: 'all', homeownerCreditLossShare: null, homeownerCreditEquityThreshold: null, homeownerCreditCap: null, homeownerCreditPhaseStart: null, homeownerCreditPhaseEnd: null };
const DESIGNS = {
  ...(SITE ? {} : { defaultLossShare: {} }),
  ruled: FLAT,
  bottom80: { ...FLAT, homeownerCreditTarget: 'bottom80' },
  phaseP80P90: { ...FLAT, homeownerCreditTarget: 'phaseP80P90' },
  nwCap: { ...FLAT, homeownerCreditTarget: 'nwCap' },
  noCredit: { homeownerCreditOn: false },
};
const r2 = v => Math.round(v * 100) / 100, r4 = v => Math.round(v * 1e4) / 1e4;
const firstYear = (rows, f) => { const i = rows.findIndex(f); return i < 0 ? null : i + 1; };

const draws = over => {
  const Pc = { ...P, ...over };
  const exp = Dr.macroExpectations(Pc, HORIZON, F.runFiscalSimulation).exp;
  const central = Dr.macroCentral(Pc, HORIZON, F.runFiscalSimulation, exp);
  const cross = { A: [], C: [] }, failures = { A: 0, C: 0 };
  for (let d = 0; d < N; d++) {
    const LV = F.runFiscalSimulation({ ...Pc, __macroExp: exp, __macroCentral: central, macroShockDraw: d }, HORIZON).rows.map(r => r.macro.levels);
    for (const [k, key] of [['A', 'debtGdpEnd'], ['C', 'clDebtGdpEnd']]) {
      const c = firstYear(LV, l => Number.isFinite(l[key]) && l[key] * 100 > THR), nf = firstYear(LV, l => !Number.isFinite(l[key]));
      if (nf != null && (c == null || nf <= c)) failures[k]++;
      cross[k].push(c != null && (nf == null || c < nf) ? c : null);
    }
  }
  const by = (a, y) => r4(a.filter(c => c != null && c <= y).length / N);
  return { accord: { byYear20: by(cross.A, 20), byYear35: by(cross.A, 35) }, currentLaw: { byYear20: by(cross.C, 20), byYear35: by(cross.C, 35) }, failuresBeforeCrossing: failures };
};

const tmp = mkdtempSync(join(tmpdir(), 'hc-variants-'));
const out = {};
const t0 = Date.now();
for (const [name, design] of Object.entries(DESIGNS)) {
  const dir = join(tmp, name);
  const own = withOwnSaleOutlays(HM, { ...P, ...design }), over = { ...(SITE ? F.SITE_DESIGN : {}), ...design, saleOutlaySeries: own.P.saleOutlaySeries };
  execFileSync('node', ['scripts/measures/household-report.mjs', '--params', JSON.stringify(over), '--out', dir], { stdio: 'ignore' });
  const comp = JSON.parse(readFileSync(join(dir, 'homeowner-compensation.json'), 'utf8'));
  const det = F.runFiscalSimulation({ ...P, ...over }, 35).rows.map(r => r.macro.levels);
  const w = comp.whoGets, g = comp.gapsWithCredit;
  const costByYear = w ? w.engineCostByYearT : null;
  out[name] = {
    params: design, saleOutlayPasses: own.iterations,
    grantedT: w ? w.grantedEngineT : 0,
    grantedPctYear1Gdp: comp.granted ? comp.granted.pctOfYear1Gdp : 0,
    paidThroughYear35T: costByYear ? r2(Object.values(costByYear).reduce((t, v) => t + v, 0)) : 0,
    costByYearT: costByYear,
    grantedByYear0Wealth: w ? Object.fromEntries(Object.entries(w.byYear0Wealth).map(([k, v]) => [k, { grantedT: v.grantedT, shareOfGranted: v.shareOfGranted, meanPerOwner: v.meanPerOwner, ownersWithBalanceM: v.ownersWithBalanceM, ownerHouseholdsM: v.ownerHouseholdsM }])) : null,
    grantedByHeadAge: w ? Object.fromEntries(Object.entries(w.byHeadAge).map(([k, v]) => [k, { grantedT: v.grantedT, shareOfGranted: v.shareOfGranted, meanPerOwner: v.meanPerOwner, ownersWithBalanceM: v.ownersWithBalanceM }])) : null,
    accordDebtPctGdp: { year10: r2(det[9].debtGdpEnd * 100), year35: r2(det[34].debtGdpEnd * 100) },
    currentLawDebtPctGdp: { year10: r2(det[9].clDebtGdpEnd * 100), year35: r2(det[34].clDebtGdpEnd * 100) },
    crossedMarketAccessThreshold: draws(over),
    netWorthGap: {
      resorted: { bottom50: g.resorted.bottom50, p50p80: g.resorted.p50p80 },
      fixedHousehold: { bottom50: g.fixedHousehold.bottom50, p50p80: g.fixedHousehold.p50p80 },
    },
    year1LossAfterCredit: w ? { under35: w.year1LossAfterCreditByHeadAge.under35, '65plus': w.year1LossAfterCreditByHeadAge['65plus'] } : null,
  };
  console.log(name, JSON.stringify({ granted: out[name].grantedT, debt: out[name].accordDebtPctGdp, cross: out[name].crossedMarketAccessThreshold.accord,
    b50: [g.resorted.bottom50.firstYearAtOrAboveThereafter, g.fixedHousehold.bottom50.firstYearAtOrAboveThereafter], p5080: [g.resorted.p50p80.firstYearAtOrAboveThereafter, g.fixedHousehold.p50p80.firstYearAtOrAboveThereafter] }));
}
rmSync(tmp, { recursive: true, force: true });
const report = {
  generated: 'scripts/measures/homeowner-credit-variants.mjs',
  params: (SITE ? 'BASE_PARAMS with macroCoreOn: true (site design)' : 'CORE_BASE_PARAMS (core-on default design #2044)') + '; each design changes only the homeowner-credit parameters shown and books its own sale outlays',
  designs: {
    ...(SITE ? {} : { defaultLossShare: 'core-on default credit: 1.208 x (land loss - 6.7% of home equity), capped at $145,000, phasing out between $228,000 and $445,000 of income' }),
    ruled: 'as ruled (card 1): every owner at enactment, loss up to $50K, 60% of each land-tax bill, portable, cash to 65+ sellers, lapses otherwise',
    bottom80: 'as ruled, owners below the P80 Year-0 wealth line only',
    phaseP80P90: 'as ruled, the balance falls linearly from full at the P80 Year-0 wealth line to zero at the P90 line',
    nwCap: 'as ruled, the balance also capped at 25% of the household\'s Year-0 net worth (none at zero or negative net worth)',
    noCredit: 'reference: no homeowner credit',
  },
  wealthLinesYear0: JSON.parse(readFileSync('src/lib/macro/homeowner-credit-cells.json', 'utf8')).targeting.wealthLines,
  units: 'granted and costs nominal $T (Year-1 dollars for balances); debt % of GDP; net worth gaps real Year-0 $ per household (Accord minus current law, with the credit); losses real Year-0 $ per owner household',
  marketAccessThresholdPctGdp: THR, draws: N,
  ...out,
  runSeconds: (Date.now() - t0) / 1000,
};
mkdirSync('scripts/output/measures', { recursive: true });
const OUT_FILE = SITE ? 'scripts/output/measures/homeowner-credit-variants-site-design.json' : 'scripts/output/measures/homeowner-credit-variants.json';
writeFileSync(OUT_FILE, JSON.stringify(report, null, 1));
console.log('wrote ' + OUT_FILE);
await server.close();
