// Switch-off check for the macro core (src/lib/macro/). With params.macroCoreOn false (the
// default), runFiscalSimulation(BASE_PARAMS, 75) must reproduce the engine as it stood before the
// core was added (commit 3a61d91), and the household layer (src/lib/household-model.js, worker
// equity, the AMCF series) must reproduce its outputs as they stood before the core-on household
// path was added (commit 78c17ad). `--write` stores the snapshots; without it the script compares
// every row of debtToGdp, totalRev and clDebtToGdp (plus all other numeric row fields), and every
// household output, to them.
// Household outputs: getInc, getNW, getETR and cashFlowPt layers for every persona, Years 0-35,
// under each cumulative provision set the pages use; householdFlowsAt for a grid of incomes
// (Years 0-35, three family types); workerEquityAt; childAccountAt18; incomeAt and clTaxAt; the
// fiscal series the household layer reads (FISCAL_DEFAULTS.hh, .grants).
// Also checks that no row field is added with the core off and that the public-sector perimeter hook
// (src/lib/macro/public-sector.js) stays inert there. Deterministic: the engine has no randomness.
// Run: node scripts/measures/check-switch-off.mjs [--write]
import { createServer } from 'vite';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const SNAP = 'scripts/output/measures/engine-snapshot-3a61d91.json';
const HH_SNAP = 'scripts/output/measures/household-snapshot-78c17ad.json';
const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const H = await server.ssrLoadModule('/src/lib/household-model.js');
const D = await server.ssrLoadModule('/src/lib/demographics.js');
const { rows, milestones } = F.runFiscalSimulation(F.BASE_PARAMS, 75);
const strip = r => Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === 'number' || typeof v === 'boolean'));
const now = { milestones, rows: rows.map(strip) };

const SETS = [['BASE'], ['BASE', 'TAX'], ['BASE', 'TAX', 'PRE'], ['BASE', 'TAX', 'PRE', 'AMCF'],
  ['BASE', 'TAX', 'PRE', 'AMCF', 'PSU_D'], ['BASE', 'TAX', 'PRE', 'AMCF', 'PSU_D', 'PSU_C']];
const YEARS = Array.from({ length: 36 }, (_, i) => i);
const fx = H.FISCAL_DEFAULTS;
const household = {
  hh: fx.hh, grants: fx.grants, childAccountAt18: H.childAccountAt18(fx),
  personas: Object.fromEntries(D.DEMO_KEYS.map(k => [k, {
    incomeAt: YEARS.map(y => H.incomeAt(k, y)), clTaxAt: YEARS.map(y => H.clTaxAt(k, y)),
    sets: SETS.map(s => {
      const P = new Set(s);
      return { set: s.join('+'), inc: YEARS.map(y => H.getInc(k, y, P, fx)), nw: YEARS.map(y => H.getNW(k, y, P, fx)),
        etr: YEARS.map(y => H.getETR(k, y, P, fx)), cf: [1, 5, 10, 20, 30, 35].map(y => H.cashFlowPt(k, y, P, false, fx)) };
    }),
  }])),
  flows: [15e3, 30e3, 55e3, 90e3, 150e3, 400e3, 2e6].flatMap(income => [
    { income, hhSz: 2.4 }, { income, hhSz: 1, over65: true }, { income, family: { adults: 2, children: 2, childrenUnder5: 1, coverage: 'uninsured' } },
  ].map(h => ({ h, y: YEARS.map(y => H.householdFlowsAt(h, y, fx)) }))),
  workerEquity: [20e3, 60e3, 150e3].map(inc => YEARS.map(y => H.workerEquityAt(inc, y, fx))),
};
const hhNow = JSON.parse(JSON.stringify(household));

if (process.argv.includes('--write') || !existsSync(SNAP) || !existsSync(HH_SNAP)) {
  if (process.argv.includes('--write') || !existsSync(SNAP)) { writeFileSync(SNAP, JSON.stringify(now)); console.log(`wrote ${SNAP}: ${rows.length} rows`); }
  if (process.argv.includes('--write') || !existsSync(HH_SNAP)) { writeFileSync(HH_SNAP, JSON.stringify(hhNow)); console.log(`wrote ${HH_SNAP}`); }
} else {
  const ref = JSON.parse(readFileSync(SNAP, 'utf8'));
  let diffs = 0, checked = 0;
  ref.rows.forEach((r, i) => {
    for (const [k, v] of Object.entries(r)) {
      checked++;
      if (now.rows[i]?.[k] !== v) { if (diffs++ < 20) console.log(`year ${r.year} ${k}: ${v} -> ${now.rows[i]?.[k]}`); }
    }
  });
  const ms = JSON.stringify(ref.milestones) === JSON.stringify(now.milestones);
  const key = ['debtToGdp', 'totalRev', 'clDebtToGdp'].map(k => ref.rows.every((r, i) => r[k] === now.rows[i][k]) ? `${k} identical` : `${k} DIFFERS`).join(', ');
  // No row field added with the core off beyond the known ones (new modules may only hook in when
  // it is on). Reporting fields added since the snapshot: clEffectiveRate (current law's Treasury
  // rate, 4a9c825) and fundDiversified (the AMCF diversified pool, 07990a1).
  const KNOWN_ADDED = new Set(['clEffectiveRate', 'fundDiversified']);
  const addedKeys = [...new Set(now.rows.flatMap((r, i) => Object.keys(r).filter(k => !(k in ref.rows[i]) && !KNOWN_ADDED.has(k))))];
  const added = addedKeys.length;
  if (added) console.log(`added fields: ${addedKeys.join(', ')}`);
  // Public-sector perimeter (src/lib/macro/public-sector.js): its engine hook records only with the
  // core on, so a core-off run carries no macro state and the perimeter refuses it.
  const PS = await server.ssrLoadModule('/src/lib/macro/public-sector.js');
  const res = F.runFiscalSimulation(F.BASE_PARAMS, 75);
  let refused = false;
  try { PS.publicPerimeter(res, F.BASE_PARAMS); } catch { refused = true; }
  const perimeterInert = res.macroState === undefined && refused;
  console.log(`engine: ${key}; ${checked} values checked, ${diffs} differ, ${added} fields added; milestones ${ms ? 'identical' : 'DIFFER'}; perimeter hook ${perimeterInert ? 'inert' : 'ACTIVE'} with the core off`);
  // Household layer: every leaf compared exactly.
  const hhRef = JSON.parse(readFileSync(HH_SNAP, 'utf8'));
  let hDiffs = 0, hChecked = 0;
  const walk = (a, b, path) => {
    if (a && typeof a === 'object') { for (const k of new Set([...Object.keys(a), ...Object.keys(b ?? {})])) walk(a[k], b?.[k], `${path}.${k}`); return; }
    hChecked++;
    if (a !== b) { if (hDiffs++ < 20) console.log(`household${path}: ${a} -> ${b}`); }
  };
  walk(hhRef, hhNow, '');
  console.log(`household: ${hChecked} values checked, ${hDiffs} differ`);
  if (diffs || added || !ms || !perimeterInert || hDiffs) process.exitCode = 1;
}
await server.close();
