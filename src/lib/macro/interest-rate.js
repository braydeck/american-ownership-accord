// Interest-rate closure (BUILD-BRIEF piece 3; framework.md section 3, "interest rate from a
// saving-and-investment closure"). The average rate on debt held by the public:
//   real = base + debt term + national-saving term + demographic term
//   nominal = real + inflation - the engine's Treasury-tranche credit, clamped as in the engine.
// All debt reprices each year (the engine's simplification; FINDINGS item 2). Inputs and sources in
// inputs.js. With the demographic and saving terms at zero this is the engine's formula exactly.
import { DEMOGRAPHIC_RATE_ELASTICITY, PRIVATE_SAVING_GDP, SAVING_RATE_ELASTICITY } from '@/lib/macro/inputs';

export const RATE_FLOOR = 0.005, RATE_CEILING = 0.10; // the engine's clamps (MAX_INTEREST_RATE)

// debtGdp: debt held by the public over this year's GDP. laborGrowth: growth of effective labor
// supply this year (log points, hours response excluded). privateSavingGdp: held at its sourced
// share (no private-saving model), so the saving term is zero. creditBp: the engine's asset credit.
export function closureRate(p, { debtGdp, laborGrowth, privateSavingGdp = PRIVATE_SAVING_GDP, creditBp = 0 }) {
  const base = p.baseInterestRate - p.inflationRate;
  const debt = p.interestReflexivity * (debtGdp - p.reflexivityThreshold) / 100;
  const saving = SAVING_RATE_ELASTICITY == null ? 0 : SAVING_RATE_ELASTICITY * (privateSavingGdp - PRIVATE_SAVING_GDP);
  const demographic = (p.macroDemographicElasticity ?? DEMOGRAPHIC_RATE_ELASTICITY) * (laborGrowth - Math.log(1 + p.populationGrowthRate));
  const real = base + debt + saving + demographic;
  const unclamped = real + p.inflationRate - creditBp;
  const nominal = Math.min(RATE_CEILING, Math.max(RATE_FLOOR, unclamped));
  return { nominal, real: nominal - p.inflationRate, terms: { base, debt, saving, demographic, assetCredit: -creditBp, inflation: p.inflationRate, clamp: nominal - unclamped } };
}
