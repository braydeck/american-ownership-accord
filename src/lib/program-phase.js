// Phase-out of the programs the prebate replaces, program by program (decided 2026-12-03): the
// child tax credit can end in Year 1 because each child's prebate exceeds it; the EITC and the food
// and cash programs (SNAP, TANF, WIC) step down over their own number of years. The share still paid
// falls by 1/N a year (N = 0 ends it in Year 1).
// p.programPhase = { ctc, eitc, snap } in years; without it, p.replacedProgramsPhaseYears applies
// to all three (the earlier single schedule).
const yearsFor = (p, prog) => p?.programPhase ? (p.programPhase[prog] ?? 0) : (p?.replacedProgramsPhaseYears ?? 0);
export const keptShare = (p, y, prog) => { const n = yearsFor(p, prog); return n > 0 ? Math.max(0, 1 - y / n) : 0; };
// Federal spending mix (demographics.js PROG_LOST note): CTC ~$120B, EITC ~$70B, SNAP ~$110B +
// TANF ~$16B + WIC ~$6B, of ~$322B [S per that note].
export const BUDGET_MIX = { ctc: 120 / 322, eitc: 70 / 322, snap: 132 / 322 };
// Share of a program mix (weights summing to 1) still paid in year y.
export const keptWeighted = (p, y, mix) => mix.ctc * keptShare(p, y, 'ctc') + mix.eitc * keptShare(p, y, 'eitc') + mix.snap * keptShare(p, y, 'snap');
// Program mix inside each persona's PROG_LOST (demographics.js breakdown comments).
export const PERSONA_MIX = {
  B10: { ctc: 800 / 5500, eitc: 1000 / 5500, snap: 3700 / 5500 },
  P10: { ctc: 2200 / 5500, eitc: 2500 / 5500, snap: 800 / 5500 },
  P20: { ctc: 2200 / 3200, eitc: 800 / 3200, snap: 200 / 3200 },
  P30: { ctc: 2100 / 2200, eitc: 100 / 2200, snap: 0 },
};
export const personaMix = k => PERSONA_MIX[k] ?? { ctc: 1, eitc: 0, snap: 0 };
