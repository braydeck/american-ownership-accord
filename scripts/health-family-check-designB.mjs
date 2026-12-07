// Family-level check of the Accord against 2025 law (red-team finding 3.13, accepted 2026-11-30).
// For each family type, income and current coverage: the Accord's net cash gain over current law
// at Years 1, 5, 10 and 30 (householdFlowsAt with `family`), the 2025-law programs the prebate
// replaces by program (current-law-benefits.js), and the model's old per-person programs figure
// and net beside them. Site defaults: BASE_PARAMS (fiscal-engine.js) with HEALTH_DEFAULTS
// (health.js), which FISCAL_DEFAULTS in household-model.js already carries.
// Writes scripts/output/family-check.json. Deterministic.
//
// Conventions:
//   Income is the model's 2024 dollars and is held fixed in real terms across years. The poverty
//   rows use the HHS 2025 guideline for the family's size converted to 2024 dollars (CPI-U).
//   Working-age families earn all of their income; the 65+ couple earns none (Social Security and
//   pensions) and keeps Medicare.
//   Coverage: every working-age family is run with employer coverage (the bracket logic). Medicaid
//   is run as well where the whole family would plausibly qualify: income at or under 138% of the
//   2025 poverty line, the ACA expansion limit for adults (children qualify for Medicaid/CHIP higher up).
//   `net` excludes the in-kind coverage value, as householdFlowsAt does; it is reported separately.
//   Red-team check: scripts/redteam-child-poverty.mjs targets (eitc2 + ctc2 + snap, 2025 dollars on
//   model income, no shelter deduction, TANF or WIC) are reproduced and set beside the full
//   calculation, with the gap split into deflator, shelter deduction, TANF and WIC.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';

const req = createRequire(process.cwd() + '/package.json');
const { createServer } = await import(pathToFileURL(req.resolve('vite')).href);
const v = await createServer({ root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const H = await v.ssrLoadModule('/src/lib/household-model.js');
const C = await v.ssrLoadModule('/src/lib/current-law-benefits.js');
const F = await v.ssrLoadModule('/src/lib/fiscal-engine.js');
const { stableRentFrac, RENT_TAX_DEFAULTS } = await v.ssrLoadModule('/src/lib/rent-taxes.js');
const { readFileSync } = await import('node:fs');
const xb = JSON.parse(readFileSync(process.argv[2], 'utf8'))[Number(process.env.IDX ?? 1)];
const bb = xb.brackets.map(([t, r]) => [t ?? Infinity, r]);
const p = { ...F.BASE_PARAMS, incomeTaxBrackets: bb, incomeTaxFloorRate: 0, incomeTaxLow: bb[0][1], incomeTaxHigh: bb[bb.length - 1][1], incomeTaxThreshold: bb[bb.length - 2][0],
  incomeTaxExemptJoint: 0, incomeTaxExemptSingle: 0, vatRate: xb.vatRate, lvtRate: xb.lvtRate, carbonRate: 0, prebatePerCapita: xb.prebate,
  prebateIndex: xb.prebateIndex, citizenFloorIndex: xb.floorIndex, fttPct: xb.fttPct, stableTaxFrac: stableRentFrac({ ...RENT_TAX_DEFAULTS, fttPct: xb.fttPct }),
  healthContributionRate: xb.healthRate, healthContribExempt: xb.healthExempt, healthPaymentLevel: 'rate150-narrow-sch', replacedProgramsPhaseYears: Math.round(xb.phaseYears ?? 0) };
const fx = { ...p, grants: F.realGrantSeries(p), hh: F.householdFiscalSeries(p) };

const YEARS = [1, 5, 10, 30];
const FAMILIES = [
  { id: 'single-0', label: 'Single adult, no children', adults: 1, children: 0, childrenUnder5: 0 },
  { id: 'single-1', label: 'Single parent, 1 child (under 5)', adults: 1, children: 1, childrenUnder5: 1 },
  { id: 'single-2', label: 'Single parent, 2 children (1 under 5)', adults: 1, children: 2, childrenUnder5: 1 },
  { id: 'single-3', label: 'Single parent, 3 children (1 under 5)', adults: 1, children: 3, childrenUnder5: 1 },
  { id: 'married-0', label: 'Married couple, no children', adults: 2, children: 0, childrenUnder5: 0 },
  { id: 'married-2', label: 'Married couple, 2 children (1 under 5)', adults: 2, children: 2, childrenUnder5: 1 },
  { id: 'married-3', label: 'Married couple, 3 children (1 under 5)', adults: 2, children: 3, childrenUnder5: 1 },
  { id: 'married-65', label: 'Married couple 65+', adults: 2, children: 0, childrenUnder5: 0, over65: true },
];
const FIXED_INCOMES = [25000, 40000, 60000, 80000, 120000, 200000];
const MEDICAID_LIMIT_FPL = 1.38;
const fpl24 = n => C.POVERTY_2025(n) * C.TO_2024;
const r0 = x => Math.round(x);
const roundAll = o => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, r0(x)]));

const rows = [];
for (const fam of FAMILIES) {
  const size = fam.adults + fam.children, pov = fpl24(size);
  const incomes = [['100% FPL', pov], ['150% FPL', 1.5 * pov], ['200% FPL', 2 * pov],
    ...FIXED_INCOMES.map(x => [`$${x / 1000}K`, x])];
  for (const [incomeLabel, income] of incomes) {
    const coverages = fam.over65 ? ['medicare'] : ['employer', ...(income <= MEDICAID_LIMIT_FPL * pov ? ['medicaid'] : [])];
    for (const coverage of coverages) {
      const family = { adults: fam.adults, children: fam.children, childrenUnder5: fam.childrenUnder5,
        earnings: fam.over65 ? 0 : income, ...(fam.over65 ? {} : { coverage }) };
      const opts = { income, hhSz: size, over65: !!fam.over65, wageIncome: !fam.over65 };
      const byYear = {};
      for (const y of YEARS) {
        const f = H.householdFlowsAt({ ...opts, family }, y, fx);
        const old = H.householdFlowsAt(opts, y, fx);
        byYear[y] = {
          net: r0(f.net), coverageValue: r0(f.coverage), prebate: r0(f.prebate), dividend: r0(f.dividend),
          programs: r0(f.programs), vat: r0(f.vat), incomeTaxDelta: r0(f.incomeTax), healthGain: r0(f.healthGain), healthTax: r0(f.healthTax),
          taxesAndCosts: r0(f.incomeTax + f.vat + f.lvt + f.carbon + f.ssAboveCap),
          oldNet: r0(old.net), oldPrograms: r0(old.programs), oldHealthGain: r0(old.healthGain),
        };
      }
      const detail = H.householdFlowsAt({ ...opts, family }, 1, fx).programsDetail;
      rows.push({ family: fam.id, label: fam.label, incomeLabel, income: r0(income), fplMultiple: +(income / pov).toFixed(2),
        coverage, programs2025Law: roundAll(detail), oldPerPersonPrograms: byYear[1].oldPrograms, byYear });
    }
  }
}

// Red-team targets: single parent of 2 (3 people) and married couple with 2 children (4 people) at
// 50/100/150/200% of the nominal 2025 guideline, treated as model income.
const TARGETS = { 3: [13706, 13411, 8407, 5245], 4: [17089, 15258, 8720, 4427] };
const redTeam = [];
for (const [size, adults] of [[3, 1], [4, 2]]) [0.5, 1, 1.5, 2].forEach((m, i) => {
  const income = Math.round(C.POVERTY_2025(size) * m);
  const fam = { earnings: income, income, adults, children: 2, childrenUnder5: 1 };
  const tax = H.clIncomeTax(income, size);
  const nominalCheck = C.programs2025({ ...fam, taxBeforeCredits: tax }, { shelter: false, tanf: false, wic: false });
  const full = C.programsLostAt({ ...fam, taxBeforeCredits: tax }, 1, fx);
  // Deflator step: the check's programs on 2024-dollar income in 2024 dollars, no shelter/TANF/WIC.
  const k = C.TO_2024;
  const deflated = C.programs2025({ ...fam, earnings: income / k, income: income / k, taxBeforeCredits: tax / k },
    { shelter: false, tanf: false, wic: false }).total * k;
  const withShelter = C.programs2025({ ...fam, earnings: income / k, income: income / k, taxBeforeCredits: tax / k },
    { shelter: true, tanf: false, wic: false }).total * k;
  redTeam.push({ size, adults, income, target: TARGETS[size][i], reproduced2025Dollars: r0(nominalCheck.total),
    full2024Dollars: r0(full.total), byProgram: roundAll(full),
    gap: { deflator: r0(deflated - nominalCheck.total), shelterDeduction: r0(withShelter - deflated),
      tanf: r0(full.tanf), wic: r0(full.wic), total: r0(full.total - TARGETS[size][i]) } });
});

// Who comes out behind current law: rows with a negative net in any reported year.
const behind = rows.filter(r => YEARS.some(y => r.byYear[y].net < 0)).map(r => ({
  family: r.family, incomeLabel: r.incomeLabel, income: r.income, coverage: r.coverage,
  net: Object.fromEntries(YEARS.map(y => [y, r.byYear[y].net])),
  oldNet: Object.fromEntries(YEARS.map(y => [y, r.byYear[y].oldNet])) }));

const out = {
  generated: new Date().toISOString().slice(0, 10),
  conventions: {
    dollars: 'model 2024 dollars; income held fixed in real terms; 2025-law programs deflated by CPI-U 2024/2025 = ' + C.TO_2024.toFixed(5),
    medicaidRule: `Medicaid run where income <= ${MEDICAID_LIMIT_FPL * 100}% of the 2025 poverty line (ACA adult expansion limit)`,
    net: 'Accord minus current law, cash; excludes in-kind coverage value (coverageValue)',
    takeUp: C.TAKE_UP,
  },
  redTeamCheck: redTeam,
  behindCurrentLaw: behind,
  rows,
};
writeFileSync('scripts/output/family-check-designB.json', JSON.stringify(out, null, 2) + '\n');

console.table(rows.map(r => ({ fam: r.family, inc: r.incomeLabel, income: r.income, cov: r.coverage, programs: r.byYear[5].programs, prebate: r.byYear[5].prebate, vat: r.byYear[5].vat, itax: r.byYear[5].incomeTaxDelta, hGain: r.byYear[5].healthGain, hTax: r.byYear[5].healthTax, net1: r.byYear[1].net, net5: r.byYear[5].net, net30: r.byYear[30].net })));
await v.close();
