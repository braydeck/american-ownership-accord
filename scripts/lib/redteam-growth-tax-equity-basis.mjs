// Ruled 2026-12-04 (FINDINGS 4.1): AMCF and worker-trust ownership, caps, values and payout yield on
// equity, 18% revaluation on equity only. In-memory transforms of fiscal-engine.js, active when
// globalThis.__GT is set ({ debtShare: 0.231, revalEquityOnly: true } is the ruled case). Copied from
// scripts/redteam-growth-tax-accounting.mjs, which keeps its own copy for the 4.1 record.
export const FE_EQUITY_BASIS = [
  ['const ev0 = corpEv0 + passEv0;',
   'const __D = globalThis.__GT?.debtShare ?? 0, __R = p.revaluationOn ? 1 + p.revaluationPct : 1;\n'
   + '  const __debt0 = p.startingEvRatio * __D * p.startingGdp * (globalThis.__GT?.revalEquityOnly ? 1 : __R);\n'
   + '  const __corpEv0 = globalThis.__GT?.revalEquityOnly ? corpEv0 - p.startingEvRatio * __D * p.startingGdp * (__R - 1) : corpEv0;\n'
   + '  const ev0 = __corpEv0 + passEv0;\n'
   + '  const __LAM = globalThis.__GT ? (ev0 - __debt0) / ev0 : 1;'],
  ['const smallShare = (corpEv0 * p.smallFirmEvShare', 'const smallShare = (__corpEv0 * p.smallFirmEvShare'],
  ['const trustEV = totalEV * (1 - smallShare', 'const trustEV = __LAM * totalEV * (1 - smallShare'],
  ['Math.max(0, AMCF_OWNERSHIP_CAP - poolF[i]) * v));', 'Math.max(0, AMCF_OWNERSHIP_CAP - poolF[i]) * v * __LAM));'],
  ['Math.max(0, AMCF_OWNERSHIP_CAP - fInc) * evInc);', 'Math.max(0, AMCF_OWNERSHIP_CAP - fInc) * evInc * __LAM);'],
  ['Math.max(0, AMCF_OWNERSHIP_CAP - fEnt) * evEnt);', 'Math.max(0, AMCF_OWNERSHIP_CAP - fEnt) * evEnt * __LAM);'],
  ['const domesticBefore = fInc * evInc + fEnt * evEnt;', 'const domesticBefore = (fInc * evInc + fEnt * evEnt) * __LAM;'],
  ['poolF[i] += v > 0 ? poolScrip[i] / v : 0;', 'poolF[i] += v > 0 ? poolScrip[i] / (v * __LAM) : 0;'],
  ['} else fInc += evInc > 0 ? scripInc / evInc : 0;', '} else fInc += evInc > 0 ? scripInc / (evInc * __LAM) : 0;'],
  ['fEnt += evEnt > 0 ? scripEnt / evEnt : 0;', 'fEnt += evEnt > 0 ? scripEnt / (evEnt * __LAM) : 0;'],
  ['const combinedYield = payoutGdp / (p.startingEvRatio * (p.revaluationOn ? 1 + p.revaluationPct : 1));',
   'const combinedYield = payoutGdp / (p.startingEvRatio * (1 - __D) * (p.revaluationOn ? 1 + p.revaluationPct : 1));'],
  ['const creditUsed = Math.min(available, growthTax * p.creditCapFrac);',
   'const creditUsed = Math.min(available, (globalThis.__GT?.creditsIncOnly ? taxInc : growthTax) * p.creditCapFrac);'],
  ['const netShare = growthTax > 0 ? (growthTax - creditUsed) / growthTax : 0;',
   'const netShare = globalThis.__GT?.creditsIncOnly ? (taxInc > 0 ? (taxInc - creditUsed) / taxInc : 0) : growthTax > 0 ? (growthTax - creditUsed) / growthTax : 0;'],
  ['const scripEnt = Math.min(taxEnt * netShare,', 'const scripEnt = Math.min(taxEnt * (globalThis.__GT?.creditsIncOnly ? 1 : netShare),'],
  ['const fundDomestic = fInc * evInc + fEnt * evEnt;', 'const fundDomestic = (fInc * evInc + fEnt * evEnt) * __LAM;'],
  ['const amcfOwnershipPct = totalEV > 0 ? fundDomestic / totalEV : 0;', 'const amcfOwnershipPct = totalEV > 0 ? fundDomestic / (totalEV * __LAM) : 0;'],
  ['workerOwnershipPct: +((totalEV > 0 ? workerEquity / totalEV : 0) * 100).toFixed(1)',
   'workerOwnershipPct: +((totalEV > 0 ? workerEquity / (totalEV * __LAM) : 0) * 100).toFixed(1)'],
];
