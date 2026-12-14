// Core-on check for the macro core (src/lib/macro/). With params.macroCoreOn true and no shock draw
// (macroShockDraw null), runFiscalSimulation(CORE_BASE_PARAMS, 75) must reproduce the stored deterministic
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
// +0.00/+0.10/+0.00; refreshed for two card 6 model fixes made defaults on 2026-12-09, after
// --params '{"macroDebtRollover":"average","macroSpendingResponse":"flat"}' reproduced the earlier
// snapshot exactly (38,550 values, 0 differ): (1) the debt feedback reaches the stock along the MSPD
// 2025-09-30 maturity profile (inputs.js DEBT_MATURITY_PROFILE, 32.7% within a year) instead of
// 1/5.906 a year; (2) Accord-created GDP moves rigid spending by one horizon response (inputs.js
// SPENDING_GDP_RESPONSE; scripts/measures/spending-gdp-response.py) instead of the flat 0.5 (the
// same response replaces 0.090 for shocked GDP, which touches only shock draws, as does the cut of
// the TFP link past current law's crossing): Accord debt/GDP +0.063/+1.609/-1.666 points at Years
// 1/10/35, current law +0.000/-0.017/+0.046; fiscal goal Year 53 -> 52, fiscal crossover 60 -> 58,
// debt floor 67 -> 65; refreshed for three changes made defaults on 2026-12-09, after --params
// '{"macroDebtFrnAtReset":false,"macroSsCostResponse":"level","homeownerCreditOn":false}' reproduced the
// earlier snapshot exactly (38,550 values, 0 differ): (1) floating-rate notes reprice at their weekly
// reset (inputs.js DEBT_MATURITY_PROFILE, 33.9% within a year; macroDebtFrnAtReset); (2) the Social
// Security trust fund's cost follows Accord-created GDP by the Social Security part of the horizon
// response (inputs.js SPENDING_GDP_RESPONSE_SS; macroSsCostResponse); (3) the homeowner credit (card 1,
// homeowner-credit.js; homeownerCreditOn) pays 60% of owners' land-tax bills from a Year-1 balance and
// lowers land-tax cash, with the 65+ and underwater deferral now on the bill left after the credit,
// and adds the homeownerCredit row block; macroDebtTermFloorGdp is added, off by default: Accord
// debt/GDP +0.6/+5.5/+18.8 points at Years 1/10/35, current law unchanged through Year 35 (+0.8 at
// Year 75); fiscal goal Year 52 -> 58, fiscal crossover 58 -> 60, debt floor 65 -> 67. Not refreshed
// for the changes of 2026-12-09 (second pass), which leave the snapshot unchanged (39,900 values, 0
// differ): the debt term held at its value below 7.3% of GDP, the lowest debt in the 2 bp estimate's
// sample (Neveu and Schafer 2024, CBO WP 2024-05, Figure 3; macroDebtTermFloorGdp, null restores the
// linear term), which the deterministic run never reaches; the homeowner-credit targeting variants
// (homeownerCreditTarget, default 'all' as ruled); the perimeter hook's market rate and the credit's
// present value (reporting only). Refreshed for the homeowner-credit rulings of 2026-12-09 (third
// pass), after --params '{"homeownerCreditPrincipalOn":false}' reproduced the earlier debt paths
// (Accord and current law debt/GDP equal to 3 decimals at Years 1/10/35/75; milestones identical; the
// differing values are floating-point residue from setting each owner household's balance from its
// own loss instead of the cell mean, and the new homeownerCredit.principal field): owners under
// water after the land loss apply credit balance to mortgage principal at enactment, up to zero
// equity, a Year-1 outlay (homeownerCreditPrincipalOn, default true), and the existing under-water
// deferral and cover are scaled by the share of the under-water gap left after it: Accord debt/GDP
// +0.618/+0.632/+1.611 points at Years 1/10/35, current law unchanged, milestones unchanged. Refreshed
// 2026-12-10 for the underwater relief (Brayden ruled yes; homeownerUnderwaterRelief, default true under
// the core, target 'zero'), after --params '{"homeownerUnderwaterRelief":false}' reproduced the earlier
// snapshot (75 values differ, all the new homeownerCredit.relief field, 0 before): bottom-80%-of-income
// owners still under water after the principal paydown get the rest of the gap paid to principal at
// enactment, a Year-1 outlay of $39.5B to 2.96M owners; Accord debt/GDP +0.11/+0.15/+0.45 points at
// Years 1/10/35, current law unchanged, milestones unchanged. New options default off
// (homeownerCreditExitCash) or household-report only (homeownerCreditSaleClearing,
// ownerDownsizeLandShare) and leave the engine unchanged. Refreshed 2026-12-10 (second pass) for the
// scheduled exit payout (Brayden ruled; homeownerCreditExitCash default true under the core), after
// --params '{"homeownerCreditExitCash":false}' reproduced the previous snapshot: sellers who do not buy
// again are paid the rest of the balance on the bill schedule at any age instead of losing it under
// 65; credit lapses at sale go from $0.188T to 0 over 35 years and cash payouts from $0.070T to
// $0.247T; Accord debt/GDP +0.13/+0.34/+0.71 points at Years 10/20/35, current law unchanged.
// Refreshed 2026-12-10 (third pass) for the VAT in the top earners' net-of-tax rate (income-tax.js
// etiVat, set to the VAT rate under the core; Diamond and Saez 2011 count consumption taxes): more
// reported income at the top shrinks, Year-1 Accord income tax $2.203T to $2.150T; Accord debt/GDP
// +0.13/+1.39/+3.62/+9.55 points at Years 1/10/20/35, current law unchanged; milestones move
// (fiscal goal Year 58 to 62, crossover 60 to 62, debt floor 67 to 69). Refreshed 2026-12-10 (fourth
// pass) for the income tax's brackets on a stated year (incomeBracketBase 'soiFy2025' under the core:
// IRS SOI Table 1.1 TY2023 on the FY2025 base, $16.84T of AGI over 160.6M returns, in place of
// brackets.js's unsourced $13.55T over 175.1M scaled to $14.69T at Year 0), after --params
// '{"incomeBracketBase":null}' reproduced the previous snapshot: Year-1 Accord income tax $2.150T to
// $2.651T; Accord debt/GDP 103.07/130.58/150.08/164.13 to 101.02/107.65/94.29/55.49 at Years
// 1/10/20/35, current law unchanged; fiscal goal Year 62 to 24, crossover 62 to 37, debt floor 69 to
// 44. Check: today's tax on the new rows (brackets.js effCL) is $2.40T against SOI TY2023 total income
// tax $2.148T x 1.091 = $2.34T; on the old rows $2.04T. Refreshed 2026-12-10 (fifth pass) for the
// SOI rows' return counts grown from TY2023 to FY2025 by the Census adult population (1.0193; 160.6M
// to 163.7M returns, AGI unchanged at $16.84T, so AGI per return grows by nominal GDP per adult; a
// data change, no parameter reproduces the old rows): Year-1 Accord income tax $2.651T to $2.631T;
// Accord debt/GDP 101.0/107.7/94.3/55.5 to 101.1/108.8/96.9/59.2 at Years 1/10/20/35, current law
// unchanged; fiscal goal Year 24 to 25, crossover 37 to 38, debt floor 44 to 45. Refreshed
// 2026-12-10 (sixth pass) for the labor-supply response and the Social Security cap on the SOI rows
// (under incomeBracketBase 'soiFy2025' the labor response loops over CORE_BRACKETS with per-filer
// health figures re-derived on them, health.js CORE_HEALTH_PER_FILER, and the per-worker cap on those
// rows is the 2025 base, $176,100, in place of 2024's $168,600; no parameter isolates it): labor
// level 0.9962/0.9900 to 0.9964/0.9904 at Years 1/10; Social Security income $2.115T to $2.105T in
// Year 1; Accord debt/GDP 101.1/108.8/96.9/59.2 to 101.1/108.9/97.3/59.4 at Years 1/10/20/35, current
// law unchanged, milestones unchanged. Refreshed 2026-12-10 (seventh pass) for the tax on converted
// health wages on the SOI rows (health.js convertedWageTaxRates with core: CORE_BRACKETS, their
// converted wages and the 2025 cap; no parameter isolates it): income tax on converted wages 16.8% to
// 18.4% of those wages, Social Security above the cap 1.28% to 1.60%, share under the cap 89.7% to
// 87.1%; Accord debt/GDP 101.1/108.9/97.3/59.4 to 101.1/108.3/95.9/57.8 at Years 1/10/20/35, current
// law unchanged; fiscal goal Year 25 to 24, crossover 38 to 37, debt floor 45 to 44. Refreshed
// 2026-12-10 (eighth pass) for two new zero fields, homeownerCredit.saleCover and saleClearing (the
// relief sale cover and sale clearing enter the budget as household-layer outlay series when their
// options are on; both default off): the 150 differing values were those fields, every other value
// identical. Refreshed 2026-12-10 (ninth pass) for the relief sale cover made the default (Brayden
// ruled zero-equity relief plus the sale cover; homeownerReliefSaleCover true), after --params
// '{"homeownerReliefSaleCover":false}' reproduced the previous snapshot: $0.73B nominal over Years
// 1-4; Accord debt/GDP +0.004 points at Year 35, current law unchanged. Refreshed 2026-12-11 for the
// core-on default design (Brayden ruled search design #2044 the default; the run now starts from
// CORE_BASE_PARAMS = BASE_PARAMS + macroCoreOn + CORE_DESIGN, BASE_PARAMS and the core-off engine
// unchanged), after --params restoring the site design (incomeTaxBrackets null, 6.1% floor, 47,000 /
// 243,930 / 1.457 / 41.78%, VAT 20%, LVT 5%, prebate 5,700, credit target 'all', loss-share settings
// null) reproduced the previous snapshot (40,200 values, 0 differ): Accord debt/GDP 101.1/108.3/95.9/
// 57.8 to 98.9/86.9/56.7/25.0 at Years 1/10/20/35, current law unchanged; fiscal goal Year 24 to 11,
// crossover 37 to 21, debt floor 44 to 29. Refreshed 2026-12-11 (second pass) for two inputs moved onto
// the core-on default design: (1) sale-outlays.json, now the fixed point of the default design's own path
// (sale-outlays.mjs; any design can book its own series, params.saleOutlaySeries), after --params giving
// the earlier series reproduced the previous snapshot (40,200 values, 0 differ); (2) the credit cells'
// net-of-existing-credit loss ratio k from the default design's run (homeowner-credit-cells.mjs; LVT
// 3.91% instead of 5%; k 0.9855-0.9893 to 0.9838-0.9881; no parameter reproduces the old file): sale
// cover $0.73B to $0.27B nominal over Years 1-4, credit granted $6.041T to $6.033T; Accord debt/GDP
// 98.889/86.900/56.715/25.000 to 98.886/86.896/56.710/25.000 at Years 1/10/20/35, current law and
// milestones unchanged. Refreshed 2026-12-11 (third pass) for the growth-gap term in the Accord's
// Treasury rate made the core-on default (Brayden ruled c = 0.5 on the per-person growth gap, trailing
// 5-year mean; framework section 3; CORE_MODEL in CORE_BASE_PARAMS, BASE_PARAMS unchanged), after
// --params '{"macroGrowthRateCoef":null}' reproduced the previous snapshot (40,200 values, 0 differ):
// the term is -0.24/+0.16/+0.28/+0.38 points at Years 5/10/20/35; Accord debt/GDP 98.885/86.896/
// 56.710/25.000 to 98.862/85.303/57.413/25.000 at Years 1/10/20/35, current law unchanged; fiscal
// crossover Year 21 to 22, debt floor 29 to 30. Refreshed 2026-12-11 (fourth pass) for sale-outlays.json
// recomputed as the fixed point of the default path with the growth-gap term, after --params giving the
// previous series reproduced the previous snapshot (40,350 values, 0 differ): sale-cover shares of GDP
// summed over Years 1-4 8.083e-6 to 8.044e-6; Accord debt/GDP unchanged at 3 decimals, milestones
// unchanged. Refreshed 2026-12-12 for the citizen fund's spare cash (Brayden's 2026-12-11 ruling): the
// diversified pool is all shares outside the US, developed and emerging at market weights (emerging
// 26.35%, FTSE Global All Cap, 30 November 2026), its cash yield the blended Damodaran yield (2.681%
// developed, 2.625% emerging, 2.666% pool, from 2.681%); 15% of citizens' spare dividend cash is paid
// out as cash (macroSpareCashElection, Chetty et al. 2014) and two row fields are added
// (citizenSpareCash, citizenSpareCashPaid). With macroSpareCashElection 0 the yield alone moves Year 73
// pool $2.357T to $2.358T. Years 1-65 move by floating-point residue only (largest relative change
// 8e-12 in Years 1-35 and 3e-10 in Years 36-65, from pool amounts that round to zero); citizens' spare
// cash is first above zero in Year 73, paying $0.102T/$0.359T/$0.535T in Years 73/74/75; Year 75 pool
// $10.851T to $9.821T, citizen equity $1,230.299T to $1,229.272T, fund cash $47.463T to $47.449T;
// debt/GDP (25.0 floor from Year 66) and milestones unchanged. Refreshed 2026-12-12 (second pass) for
// one added row field, citizenElectedCashYield (the elected cash over citizens' units, unrounded, read
// by the household layer): the 75 differing values were that field, every other value identical. Any other
// refresh needs a stated reason. `--write` stores the
// snapshot; without it the script compares every numeric row field, including the nested macro
// block, to it. Deterministic: no randomness.
// Run: node scripts/measures/check-core-on.mjs [--write | --params '{json}']
// Refreshed 2026-12-14 for the growth cap's duration under the core (healthCapCutYears 5, Maryland's
// measured span, the level kept; CORE_MODEL), after --params '{"healthCapCutYears":null,"ownerDownsizeLandShare":null}'
// reproduced the previous snapshot (40,575 values, 0 differ). Changed in the same commit and leaving the
// deterministic engine unchanged: ownerDownsizeLandShare 0.27 under the core (household report only), the
// world-rate back-out fixed at CBO's 2 bp (identical at the default slope), macroDebtRateAbove (off by
// default), healthCapGiveBack (off by default) and the health cost shock in the draws (macroHealthShockOn,
// draws only). Years of the cap's cut beyond the fifth no longer count: health outlays on both the Fund and
// Medicare savings are higher after Year 6 (debt Year 35 25.0% -> 29.1% of GDP).
import { createServer } from 'vite';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const SNAP = 'scripts/output/measures/core-on-snapshot.json';
const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
// --params '{json}': overrides merged into the run, to check that earlier settings reproduce the
// stored snapshot before a refresh (compare only; never combined with --write).
const pi = process.argv.indexOf('--params'), over = pi > 0 ? JSON.parse(process.argv[pi + 1]) : {};
if (pi > 0 && process.argv.includes('--write')) throw new Error('--params is for comparison only');
const { rows, milestones } = F.runFiscalSimulation({ ...F.CORE_BASE_PARAMS, ...over }, 75);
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
