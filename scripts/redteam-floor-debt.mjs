// Red team, population topic: why the Abundance Floor adds debt after Year 50.
// Runs the engine (site defaults, 75 years) with the floor on and off and splits the difference in
// each budget line by year, as a share of floor-on GDP and per added resident (2025 dollars).
// Writes scripts/output/redteam-floor-debt.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');

const H = 75, YEARS = [10, 20, 35, 50, 60, 75];
const run = o => F.runFiscalSimulation({ ...F.BASE_PARAMS, ...o }, H).rows;
const on = run({}), off = run({ abundanceFloorOn: false });

// Budget lines that differ between the runs ($ trillions in rows). Revenue enters with a minus sign
// so that every positive number below adds to the deficit.
const SPEND = ['baseSpend', 'prebateSpend', 'childcareSpend', 'familyLeaveSpend', 'ceocSpend', 'zoningSpend',
  'carbonDividendSpend', 'immigrantServiceSpend', 'immigrantCapitalSpend', 'healthNetOutlays', 'floorSpend'];
const REV = ['incomeTax', 'payrollTax', 'vatGross', 'fatRev', 'lvtRev', 'carbonRev', 'capGainsTax', 'otherTax',
  'stableTaxRev', 'healthContribution', 'healthWageRev', 'totalRev'];

const pct = v => +(v * 100).toFixed(2);
const byYear = YEARS.map(y => {
  const a = on[y - 1], b = off[y - 1];
  const gdp = a.nominalGdp;
  const added = (a.population - b.population);
  const real = v => v * 1e12 / a.priceLevel / added; // 2025 dollars per added resident
  const lines = {};
  for (const k of SPEND) lines[k] = { gdpPct: pct((a[k] - b[k]) / gdp), perAdded: Math.round(real(a[k] - b[k])) };
  for (const k of REV) lines[k] = { gdpPct: pct(-(a[k] - b[k]) / gdp), perAdded: Math.round(real(-(a[k] - b[k]))) };
  const primaryOn = a.deficit - a.interest, primaryOff = b.deficit - b.interest;
  return {
    year: y,
    addedResidentsM: +(added / 1e6).toFixed(1),
    addedShareOfPopPct: pct(added / a.population),
    gdpRatioOnOff: +((a.nominalGdp / a.priceLevel) / (b.nominalGdp / b.priceLevel)).toFixed(4),
    gdpPerPersonRatio: +(((a.nominalGdp / a.priceLevel) / a.population) / ((b.nominalGdp / b.priceLevel) / b.population)).toFixed(4),
    debtGdp: { on: a.debtToGdp, off: b.debtToGdp },
    primaryDeficitGdpPct: { on: pct(primaryOn / gdp), off: pct(primaryOff / b.nominalGdp) },
    interestGdpPct: { on: pct(a.interest / gdp), off: pct(b.interest / b.nominalGdp) },
    treasuryToDebtGdpPct: { on: pct(a.debtReductionAMCF / gdp), off: pct(b.debtReductionAMCF / b.nominalGdp) },
    revenueGdpPct: { on: pct(a.totalRev / gdp), off: pct(b.totalRev / b.nominalGdp) },
    outlaysExInterestGdpPct: { on: pct((a.totalOutlays - a.interest) / gdp), off: pct((b.totalOutlays - b.interest) / b.nominalGdp) },
    // Net primary cost of each added resident, 2025 dollars: extra primary deficit / added residents.
    netPrimaryPerAdded: Math.round(real(primaryOn - primaryOff)),
    revenuePerAddedVsAvg: +((a.totalRev - b.totalRev) / added / (b.totalRev / b.population)).toFixed(3),
    lines,
  };
});

// Overlays on the floor-on path (debt carried forward at each year's effective rate; no feedback
// on the brake, the prebate ramp or interest rates). Floor-off is unaffected by both.
// (1) Social Security for added residents. The trust-fund block charges it (ssCostGdp phases the
//     immigrant share in over 45 years, fiscal-engine.js:889) but the unified deficit does not:
//     baseSpend excludes GDP from added residents and IMMIGRANT_COSTS lists no Social Security
//     (fiscal-engine.js:417-428, 816-829). Their payroll tax is in revenue.
// (2) Revenue per dollar of added-resident GDP at CBO's ratio: revenue +2.2% ($167B) for nominal GDP
//     +3.2% ($1.3T) in 2034 (CBO July 2024, pp. 1, 3) = 0.69, against the engine's
//     IMMIGRANT_REVENUE_FACTOR 0.6. Revenue follows nominal GDP, so real GDP (+2.9%) is the wrong
//     denominator (healthcare-supplement session's check, 2026-11-18).
const CBO_REV_FACTOR = 2.2 / 3.2, ENGINE_REV_FACTOR = 0.6;
const overlay = (fn) => {
  let d = 0;
  return on.map((a, i) => { d = d * (1 + a.effectiveRate / 100) + fn(a, off[i]); return +((a.grossDebt + d) / a.nominalGdp * 100).toFixed(1); });
};
// The engine phases the added residents' share of cost in by calendar year (min(1, yr/45)), so a
// cohort arriving in Year 44 draws full benefits in Year 45. Re-weight by years since each cohort
// arrived, as the engine already does for Medicare (medicareWeighted, fiscal-engine.js:819-824).
const cohortWeight = on.map((a, i) => {
  let w = 0, n = 0;
  for (let k = 0; k <= i; k++) {
    const arr = on[k].extraImmigrantsM - (k ? on[k - 1].extraImmigrantsM : 0);
    w += arr * Math.min(1, (i - k) / 45); n += arr;
  }
  return n > 0 ? w / n : 0;
});
const ssExtraCalendar = (a, b) => a.ssCost - b.ssCost;
const ssExtra = (a, b) => ssExtraCalendar(a, b) * cohortWeight[a.year - 1] / Math.min(1, a.year / 45);
const revExtra = a => {
  const sh = 1 - a.growthLevel / a.accordLevel;
  const gross = (a.totalRev - a.healthWageRev - a.healthClawback - a.healthEmployerTransition) / (1 - (1 - ENGINE_REV_FACTOR) * sh);
  return -gross * (CBO_REV_FACTOR - ENGINE_REV_FACTOR) * sh;
};
const ov = { ssCalendar: overlay(ssExtraCalendar), ss: overlay(ssExtra), rev: overlay(revExtra), both: overlay((a, b) => ssExtra(a, b) + revExtra(a)) };
const overlays = YEARS.map(y => ({ year: y, floorOff: off[y - 1].debtToGdp, engine: on[y - 1].debtToGdp,
  withSocialSecurityCalendar: ov.ssCalendar[y - 1], withSocialSecurity: ov.ss[y - 1], cohortWeight: +cohortWeight[y - 1].toFixed(3), withCboRevenue: ov.rev[y - 1], withBoth: ov.both[y - 1],
  ssCostAddedGdpPct: pct(ssExtra(on[y - 1], off[y - 1]) / on[y - 1].nominalGdp),
  cboRevenueGainGdpPct: pct(-revExtra(on[y - 1]) / on[y - 1].nominalGdp) }));
const firstYear = (arr, test) => { const i = arr.findIndex(test); return i < 0 ? null : i + 1; };
const crossover = {
  engine: firstYear(on, (a, i) => a.debtToGdp > off[i].debtToGdp),
  withSocialSecurity: firstYear(ov.ss, (v, i) => v > off[i].debtToGdp),
  withCboRevenue: firstYear(ov.rev, (v, i) => v > off[i].debtToGdp),
  withBoth: firstYear(ov.both, (v, i) => v > off[i].debtToGdp),
};

// Full engine runs at other revenue factors. IMMIGRANT_REVENUE_FACTOR is a constant, not a
// parameter, so a fresh vite server swaps it in memory when it loads the engine; the file on disk
// is untouched. These runs let the brake and the prebate respond, which the overlay above does not.
// The Social Security overlay (cohort-weighted) is then added on top of each run.
const revFactorRuns = [];
for (const f of [0.69, 0.75, 0.8]) {
  const srv = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom', configFile: false,
    resolve: { alias: { '@': process.cwd() + '/src' } },
    plugins: [{ name: 'rev-factor', transform(code, id) {
      if (!id.endsWith('/src/lib/fiscal-engine.js')) return;
      const out = code.replace('const IMMIGRANT_REVENUE_FACTOR = 0.6;', `const IMMIGRANT_REVENUE_FACTOR = ${f};`);
      if (out === code) throw new Error('IMMIGRANT_REVENUE_FACTOR line not found');
      return out;
    } }] });
  const FF = await srv.ssrLoadModule('/src/lib/fiscal-engine.js');
  const r = FF.runFiscalSimulation({ ...FF.BASE_PARAMS }, H).rows;
  let d = 0;
  const withSs = r.map((a, i) => { d = d * (1 + a.effectiveRate / 100) + ssExtra(a, off[i]); return +((a.grossDebt + d) / a.nominalGdp * 100).toFixed(1); });
  revFactorRuns.push({ factor: f,
    debt: Object.fromEntries(YEARS.map(y => [`y${y}`, r[y - 1].debtToGdp])),
    debtWithSocialSecurity: Object.fromEntries(YEARS.map(y => [`y${y}`, withSs[y - 1]])),
    floorAddsDebtFrom: firstYear(r, (a, i) => a.debtToGdp > off[i].debtToGdp),
    floorAddsDebtFromWithSocialSecurity: firstYear(withSs, (v, i) => v > off[i].debtToGdp) });
  await srv.close();
}

// Added residents' Health Fund cost relative to the under-65 average (health.js:166, default 1, [U]).
const ageFactor = [1, 0.8, 0.6].map(f => {
  const r = run({ healthImmigrantAgeFactor: f });
  return { factor: f, debt: Object.fromEntries(YEARS.map(y => [`y${y}`, r[y - 1].debtToGdp])) };
});

const out = {
  generated: new Date().toISOString().slice(0, 10),
  note: 'Abundance Floor on vs off, site defaults, 75 years. lines: floor-on minus floor-off, positive = adds to the deficit; gdpPct over floor-on GDP; perAdded in 2025 dollars per added resident.',
  byYear, overlays, crossoverYearFloorAddsDebt: crossover, revenueFactorEngineRuns: revFactorRuns, healthAgeFactor: ageFactor,
};
writeFileSync('scripts/output/redteam-floor-debt.json', JSON.stringify(out, null, 2));
for (const r of byYear) {
  console.log(`Y${r.year} added ${r.addedResidentsM}M (${r.addedShareOfPopPct}%), debt ${r.debtGdp.on} vs ${r.debtGdp.off}, primary def ${r.primaryDeficitGdpPct.on} vs ${r.primaryDeficitGdpPct.off}, int ${r.interestGdpPct.on} vs ${r.interestGdpPct.off}, treasury ${r.treasuryToDebtGdpPct.on} vs ${r.treasuryToDebtGdpPct.off}, rev ${r.revenueGdpPct.on} vs ${r.revenueGdpPct.off}, outlays ${r.outlaysExInterestGdpPct.on} vs ${r.outlaysExInterestGdpPct.off}, net/added $${r.netPrimaryPerAdded}, rev/added vs avg ${r.revenuePerAddedVsAvg}, gdppc ${r.gdpPerPersonRatio}`);
  console.log('   ', Object.entries(r.lines).filter(([, v]) => Math.abs(v.perAdded) > 50).map(([k, v]) => `${k} ${v.perAdded}`).join(', '));
}
console.log(JSON.stringify({ overlays, crossover, revFactorRuns }, null, 1));
await server.close();
