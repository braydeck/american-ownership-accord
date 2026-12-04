// Red team, Growth Tax items 4.1 and 4.3 (2026-12-04; plan in docs/handoffs/red-team/growth-tax-plan.md).
// Engine files are not edited; variants are in-memory vite transforms with string anchors.
//
// 4.1 Ownership counted against debt plus equity. The engine's nonfinancial corporate value is
// equity plus debt (startingEvRatio 2.4, engine-spec "nonfinancial equity plus debt"). Scrip is
// equity, so the fund's share of a company is scrip over the company's equity, the 21% cap is a
// share of equity, and payouts (dividends + net buybacks) go to equity. The engine divides scrip by
// EV, so the fund reaches the cap later, holds more dollars at the cap than 21% of the shares are
// worth, and its unit NAV is in EV dollars. The worker trust is built the same way.
//   Variant 'equity': ownership, caps, NAV and payout yield on equity. Scrip stays 21% of EV growth
//   (Canonical 1.1-1.2: equity worth 21% of the value increase).
//   Variant 'equity+reval': also applies the 18% corporate-tax revaluation to equity only; repeal
//   raises what shares are worth, not what the debt is owed.
// Debt share of nonfinancial EV: 2015-2025 average of Fed Z.1 debt securities and loans
// (BCNSDODNS) over equity at market value (NCBEILQ027S) plus that debt, quarterly, from FRED
// fredgraph CSVs fetched 2026-12-04: equity 1.689x GDP, debt 0.507x, debt share 23.1%. 2025Q4:
// 17.4%. Financial-corporate equity and pass-through net worth are already equity (share 0).
// Side note: the same average gives EV/GDP 2.20, against the engine's 2.4.
//
// 4.3 Codetermination credits: balance by year and the year it drains, read from engine rows.
//   Variant 'credits per firm': credits are earned by the firms that paid the Equity Excise
//   (incumbents) and offset only their own Growth Tax; the entrant group's tax goes to the fund in
//   full. Upper bound: entrants that cross $10M also pay the excise and earn credits, which the
//   engine does not model after Year 5 (the worker-trust cap flag is economy-wide).
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const FE = [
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

const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'growth-tax-accounting', transform(code, id) {
    if (!id.endsWith('/src/lib/fiscal-engine.js')) return;
    for (const [a, b] of FE) {
      const n = code.split(a).length - 1;
      if (n !== 1) throw new Error(`anchor found ${n} times in fiscal-engine.js: ${a.slice(0, 70)}`);
      code = code.replace(a, b);
    }
    return code;
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const P = F.BASE_PARAMS;
const r1 = (x) => +x.toFixed(1), r2 = (x) => +x.toFixed(2);

function run(label, gt, extra = {}) {
  globalThis.__GT = gt;
  const rows = F.runFiscalSimulation({ ...P, ...extra }, 35).rows;
  globalThis.__GT = undefined;
  const at = (y) => rows[y - 1], pg = (y, k) => r2(at(y)[k] / at(y).nominalGdp * 100);
  const peak = Math.max(...rows.map((x) => x.debtToGdp));
  return { label, growthCase: extra.growthCase ?? 'central',
    debt: { y10: at(10).debtToGdp, y20: at(20).debtToGdp, y30: at(30).debtToGdp, y35: at(35).debtToGdp }, peak: r1(peak),
    amcfOwnPct: { y10: at(10).amcfOwnershipPct, y20: at(20).amcfOwnershipPct, y35: at(35).amcfOwnershipPct },
    workerOwnPct: { y5: at(5).workerOwnershipPct, y35: at(35).workerOwnershipPct },
    fundNavPctGdp: { y10: pg(10, 'fundNav'), y35: pg(35, 'fundNav') },
    amcfCashPctGdp: { y10: pg(10, 'amcfCashFlow'), y35: pg(35, 'amcfCashFlow') },
    unitSalePctGdp: { y10: pg(10, 'unitSaleProceeds'), y35: pg(35, 'unitSaleProceeds') },
    growthTaxPctGdp: { y1: pg(1, 'growthTax'), y20: pg(20, 'growthTax'), y35: pg(35, 'growthTax') },
    grantY30Real: Math.round(at(30).grantsPerCapita / at(30).priceLevel),
    prebateY30: Math.round(at(30).prebateRealPerCapita),
    creditBalancePctGdp: Object.fromEntries([1, 5, 6, 10, 20, 30, 35].map((y) => [`y${y}`, r1(at(y).creditBalance / at(y).nominalGdp * 100)])),
    creditDrainYear: (rows.find((x, i) => i > 5 && x.creditBalance <= 0)?.year) ?? '>35',
    creditUsedShareOfGtY10: r2(at(10).creditUsed / at(10).growthTax),
  };
}

const out = { notes: 'Engine baseline is BASE_PARAMS on the working tree of 2026-12-04, before the 12-03 retune lands.', runs: [] };
for (const gc of [undefined, 'low']) {
  const ex = gc ? { growthCase: gc } : {};
  out.runs.push(run('engine', undefined, ex));
  out.runs.push(run('equity (debt 23.1%)', { debtShare: 0.231 }, ex));
  out.runs.push(run('equity+reval (debt 23.1%)', { debtShare: 0.231, revalEquityOnly: true }, ex));
  out.runs.push(run('equity+reval (debt 17.4%, 2025Q4)', { debtShare: 0.174, revalEquityOnly: true }, ex));
  out.runs.push(run('credits per firm', { creditsIncOnly: true }, ex));
}
writeFileSync('scripts/output/redteam-growth-tax-accounting.json', JSON.stringify(out, null, 2));
for (const r of out.runs) console.log(r.growthCase.padEnd(8), r.label.padEnd(34), JSON.stringify(r.debt), 'pk', r.peak,
  'amcf', JSON.stringify(r.amcfOwnPct), 'wkr', JSON.stringify(r.workerOwnPct), 'nav', JSON.stringify(r.fundNavPctGdp),
  'cash', JSON.stringify(r.amcfCashPctGdp), 'sales', JSON.stringify(r.unitSalePctGdp), 'gt', JSON.stringify(r.growthTaxPctGdp),
  'grant30', r.grantY30Real, 'prebate30', r.prebateY30, 'credit', JSON.stringify(r.creditBalancePctGdp), 'drain', r.creditDrainYear);
await s.close();
