// Core-on check for the macro core (src/lib/macro/). With params.macroCoreOn true and no shock draw
// (macroShockDraw null), runFiscalSimulation(BASE_PARAMS, 75) must reproduce the stored deterministic
// core. Snapshot history: commit 78c17ad (pieces 1-3); refreshed when worker-trust equity began to
// move with equity value rather than enterprise value (Accord debt/GDP +0.000/+0.006/+0.014/+0.018
// points at Years 1/10/30/35, current law unchanged); refreshed when q's reversion speed became
// 1 - rho from the Z.1 AR(1), 0.0247 in place of 0.15 (Accord debt/GDP +0.006/-0.319/-1.830/-2.572
// points at Years 1/10/30/35, current law unchanged); refreshed when the worker trusts' existing stakes
// stopped earning this year's births (Accord debt/GDP +0.000/+0.035/+0.080/+0.099 points at Years
// 1/10/30/35, current law unchanged); refreshed when new firms began entering the worker trusts by
// cohort under the Equity Excise instead of at the full 21% (Accord debt/GDP +0.000/-0.072/-0.087/
// -0.093 points at Years 1/10/30/35, current law unchanged); refreshed when the AMCF diversified pool
// became a developed ex-US equity index and fund cash became its share of US pools' payouts plus the
// ex-US dividend yield (Accord debt/GDP +0.000/+0.000/+0.059/+0.157 points at Years 1/10/30/35,
// fiscal goal Year 57 -> 58, current law unchanged); refreshed when Worker Equity Fund units began to
// be priced like the company pools they claim on under the core (commit 29d4d62; wefPriceReal and
// wefUnits change, 149 values) and seven reporting fields were added to macro.levels (payouts,
// clPayouts, equity, clEquity, equityExLand, passEquity, clPassEquity; 525 values); debt paths,
// revenue and milestones unchanged; the 2024 SOMA rent ratio changes no engine value; refreshed for
// the top-end scoring fixes of 2026-12-09 (the gains share of the top response measured from today's
// 23.8% gains rate, the inheritance base net of the tax at death, the gains part of the 12.4% on the
// gains cycle factor) and the new topEnd row block (top-end.js provisions, all off): Accord debt/GDP
// +0.125/+1.337/+7.943 points at Years 1/10/35, current law unchanged; refreshed for the card 6
// channels and the core defaults ruled 2026-12-09: the debt feedback on the Treasury rate reaches the
// stock through a 5.906-year rollover (MSPD, inputs.js DEBT_AVERAGE_MATURITY_YEARS; the rigid-spending
// response to shocked GDP touches only shock draws), and with the core on the top-end settings default
// to Treasury's step-up base with gifts, SOI 2022 gains shares, the interest charge with the postponed
// share shrunk fully, the borrowing tax, §1031 repeal, the exit tax and the 21-year trust rule (the last
// two unscored); new fields macro.levels.rateMarket/clRateMarket and macro.rate(.clRate).rolloverLag/
// debtRateClamp: Accord debt/GDP -0.60/-6.11/-26.17 points at Years 1/10/35, current law
// +0.00/+0.10/+0.00. Any other refresh needs a stated reason. `--write` stores the
// snapshot; without it the script compares every numeric row field, including the nested macro
// block, to it. Deterministic: no randomness.
// Run: node scripts/measures/check-core-on.mjs [--write]
import { createServer } from 'vite';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const SNAP = 'scripts/output/measures/core-on-snapshot.json';
const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const { rows, milestones } = F.runFiscalSimulation({ ...F.BASE_PARAMS, macroCoreOn: true }, 75);
const flat = (o, pre = '', out = {}) => {
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'number' || typeof v === 'boolean') out[pre + k] = v;
    else if (v && typeof v === 'object') flat(v, `${pre}${k}.`, out);
  }
  return out;
};
const now = { milestones, rows: rows.map(r => flat(r)) };
if (process.argv.includes('--write') || !existsSync(SNAP)) {
  writeFileSync(SNAP, JSON.stringify(now));
  console.log(`wrote ${SNAP}: ${rows.length} rows`);
} else {
  const ref = JSON.parse(readFileSync(SNAP, 'utf8'));
  let diffs = 0, checked = 0;
  ref.rows.forEach((r, i) => {
    const keys = new Set([...Object.keys(r), ...Object.keys(now.rows[i] ?? {})]);
    for (const k of keys) {
      checked++;
      if (now.rows[i]?.[k] !== r[k]) { if (diffs++ < 20) console.log(`year ${i + 1} ${k}: ${r[k]} -> ${now.rows[i]?.[k]}`); }
    }
  });
  const ms = JSON.stringify(ref.milestones) === JSON.stringify(now.milestones);
  console.log(`core on: ${checked} values checked, ${diffs} differ; milestones ${ms ? 'identical' : 'DIFFER'}`);
  if (diffs || !ms) process.exitCode = 1;
}
await server.close();
