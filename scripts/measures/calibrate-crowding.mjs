// Calibrates the macro core's deficit offsets (src/lib/macro/inputs.js DEFICIT_SAVING_COEF and
// DEFICIT_CROWDING) to CBO's split of a dollar of added federal borrowing (DEFICIT_OFFSETS; ruled
// 2026-12-07, sixth ruling) and measures the split the core produces.
// Experiment: current law with and without a permanent added deficit of 1% of trend GDP from Year 1
// (macroClDeficitShockGdp), with TFP and the Year-1 residuals (other investment net of other saving,
// other payout uses) frozen at the unshocked run's values (macroFreeze), so the calibrations do not
// absorb the shock. Responses are sums of nominal differences over
// Years 1-35, per dollar of added federal borrowing (the change in the federal deficit, interest
// included). The investment response contains the user-cost channel (the debt effect on the
// Treasury rate) and the direct term; the direct term is set so the total is 33 cents, so the rate
// channel is not counted twice. The private saving response contains the offset coefficient and the
// fall in saving out of national income (lower output, more income paid abroad); the coefficient is
// set so the total is 43 cents. Borrowing from abroad is the remainder (24 cents).
// Provenance: engine and core inputs in src/lib/; CBO's split in scripts/measures/data/cbo-deficit-offsets.txt.
// Deterministic; no randomness.
// Run: node scripts/measures/calibrate-crowding.mjs   (prints the central value for inputs.js)

import { pathToFileURL } from 'node:url';

const SHOCK = 0.01, YEARS = 35;

const sumDiff = (a, b, f) => a.rows.slice(0, YEARS).reduce((t, r, i) => t + f(b.rows[i]) - f(r), 0);
const flows = r => r.macro.levels.clSavingFlows;

// Split of a dollar of added borrowing on current law for direct-crowding value c and private
// saving offset coefficient a.
export function measureSplit(F, params, c, a) {
  const p = { ...params, macroCoreOn: true, macroDeficitCrowding: c, macroPrivateSavingOffset: a };
  const base = F.runFiscalSimulation(p, YEARS);
  const M = base.macroState;
  const frozen = { ...p, macroFreeze: { tfp: M.tfp, o: M.o, X: M.X }, __macroExp: null };
  const r0 = F.runFiscalSimulation(frozen, YEARS);
  const r1 = F.runFiscalSimulation({ ...frozen, macroClDeficitShockGdp: SHOCK }, YEARS);
  const dB = sumDiff(r0, r1, r => -flows(r).publicSaving);
  const share = f => sumDiff(r0, r1, f) / dB;
  const last = YEARS - 1, L0 = r0.rows[last].macro.levels, L1 = r1.rows[last].macro.levels;
  const flowAt = k => (flows(r1.rows[last])[k] - flows(r0.rows[last])[k]) / (-flows(r1.rows[last]).publicSaving + flows(r0.rows[last]).publicSaving);
  return {
    crowding: c, savingCoef: a,
    cumulativeYears1to35: {
      privateSaving: share(r => flows(r).privateSaving), investment: share(r => flows(r).investment),
      businessInvestment: share(r => flows(r).businessInvestment), borrowingFromAbroad: share(r => flows(r).borrowing),
    },
    year35Flow: { privateSaving: flowAt('privateSaving'), investment: flowAt('investment'), borrowingFromAbroad: flowAt('borrowing') },
    // bp of Treasury rate per point of start-of-year debt/GDP, Year 35, shocked less unshocked.
    rateBpPerPointOfDebtYear35: (L1.clRate - L0.clRate) * 1e4 / ((L1.clDebtGdpStart - L0.clDebtGdpStart) * 100),
    debtGdpStartYear35Pts: (L1.clDebtGdpStart - L0.clDebtGdpStart) * 100,
    currentLawUnchangedByFreezing: r0.rows.every((r, i) => r.clDebtToGdp === base.rows[i].clDebtToGdp),
  };
}

// Secant root of g on [x0, x1].
const secant = (g, x0, x1) => {
  let a = x0, fa = g(a), b = x1, fb = g(b);
  for (let i = 0; i < 20 && Math.abs(fb) > 1e-5; i++) { const c = b - fb * (b - a) / (fb - fa); a = b; fa = fb; b = c; fb = g(b); }
  return b;
};

// Coefficients that give the target split: alternate the two one-dimensional solves (each total
// depends mostly on its own coefficient). Also the split with the rate channel alone and CBO's
// 43 cents applied directly as the coefficient (c = 0, a = 0.43).
export function calibrateOffsets(F, params, targets) {
  const { privateSaving, investment } = targets;
  let a = privateSaving, c = 0;
  for (let k = 0; k < 4; k++) {
    c = secant(x => -measureSplit(F, params, x, a).cumulativeYears1to35.investment - investment, 0, 0.3);
    a = secant(x => measureSplit(F, params, c, x).cumulativeYears1to35.privateSaving - privateSaving, privateSaving, privateSaving + 0.1);
  }
  return { crowding: c, savingCoef: a, calibrated: measureSplit(F, params, c, a),
    rateChannelOnlyDirectCoef: measureSplit(F, params, 0, privateSaving), crowdingOnlyDirectCoef: measureSplit(F, params, secant(x => -measureSplit(F, params, x, privateSaving).cumulativeYears1to35.investment - investment, 0, 0.3), privateSaving) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { createServer } = await import('vite');
  const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
  const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
  const I = await server.ssrLoadModule('/src/lib/macro/inputs.js');
  const out = calibrateOffsets(F, F.BASE_PARAMS, I.DEFICIT_OFFSETS);
  console.log(JSON.stringify(out, null, 1));
  await server.close();
}
