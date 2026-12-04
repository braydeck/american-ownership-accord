// Red team, Growth Tax item 4.10, 2026-12-04: what the public gets in cash from its company stakes
// against the corporate income tax the Accord repeals. Engine files are not edited.
//
// Runs on the ruled 4.1 equity basis (scripts/lib/redteam-growth-tax-equity-basis.mjs,
// globalThis.__GT = { debtShare: 0.231, revalEquityOnly: true }). 4.2 and 4.7 (accepted) are not in
// the engine yet and are not added here.
//
// Inputs and sources:
//   Current-law corporate income tax: CBO, Budget and Economic Outlook 2026-2036 (Feb 2026), Table 1-1,
//     FY2026 corporate income taxes 1.266% of GDP (src/lib/cbo-baseline.js CBO_REV_MIX_2026), held at
//     that share of GDP for 35 years. Charged on Accord GDP (the tax the Accord economy would have paid)
//     and on the engine's current-law GDP.
//   Public cash from the stakes: Treasury-tranche cash (rows.treasuryCash, of which 10% pays Health Fund
//     costs) plus net unit-sale proceeds (rows.unitSaleProceeds). Cash counted against debt:
//     rows.debtReductionAMCF + rows.healthcareAMCF (+ sale proceeds, inside debtReductionAMCF). With
//     bankPostBrake false, the other 90% is spent once the solvency brake is off.
//   History, nonfinancial corporations, 2005-2025 annual (Fed Z.1 and BEA via FRED, fetched 2026-12-04):
//     net dividends BOGZ1FA106121075Q, net equity issuance BOGZ1FU103164103Q (quarterly flows summed;
//     negative = net buybacks), equity at market value NCBEILQ027S, GDP. Payouts = dividends + net
//     buybacks. Federal taxes on corporate income B075RC1Q027SBEA (NIPA; includes Federal Reserve
//     remittances, so not used for the level). The table is computed by hand in the draft; constants below.
//
// Returns. The engine sets value (a fixed multiple of GDP) and payouts (a share of GDP) separately, so
// the return on equity is whatever the two imply: a holder of the whole market earns the payout yield
// plus value growth, and value growth for existing holders is nominal GDP growth less entrantShare
// (new firms and net issuance). Current-law return in the engine's own numbers: Year-1 payouts 6.2% of
// GDP on equity of 2.4 x (1 - 0.231) x GDP, plus 5.06% nominal growth (2.5% real, 2.5% inflation), less 1.5%.
//
// Discounting. Budget convention: each year's engine interest rate (rows.effectiveRate). Fair value
// (Lucas 2012, Annual Review of Financial Economics 4:39-58; CBO fair-value practice): risky cash
// discounted at the return investors require for its risk; here the engine's own implied equity
// return, with 9% (item 4.7) as a check. Applied to the stake only, and to both streams (corporate tax
// receipts move with profits: NIPA federal corporate taxes fell 53% from 2007 to 2009 while
// nonfinancial payouts fell 55%, FRED series above).
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
import { FE_EQUITY_BASIS } from './lib/redteam-growth-tax-equity-basis.mjs';

const HOOKS = [
  ['const combinedYield = payoutGdp / (p.startingEvRatio * (1 - __D) * (p.revaluationOn ? 1 + p.revaluationPct : 1));',
   'const __y0 = payoutGdp / (p.startingEvRatio * (1 - __D) * (p.revaluationOn ? 1 + p.revaluationPct : 1));\n'
   + '    const combinedYield = globalThis.__Y ? globalThis.__Y(yr, nomGrowth, e, __y0) : __y0;\n'
   + '    globalThis.__LOG?.push({ yr, nomGrowth, e, y: combinedYield, y0: __y0 });'],
];
const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'growth-tax-intake', transform(code, id) {
    if (!id.endsWith('/src/lib/fiscal-engine.js')) return;
    for (const [a, b] of [...FE_EQUITY_BASIS, ...HOOKS]) {
      const n = code.split(a).length - 1;
      if (n !== 1) throw new Error(`anchor found ${n} times: ${a.slice(0, 70)}`);
      code = code.replace(a, b);
    }
    return code;
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const P = F.BASE_PARAMS;
const GT = { debtShare: 0.231, revalEquityOnly: true };
const CORP_TAX_GDP = 0.01266;
const H = 35, r1 = (x) => +x.toFixed(1), r2 = (x) => +x.toFixed(2), r3 = (x) => +x.toFixed(3);

// Current-law return implied by the engine's Year-0 numbers.
const eqGdpCL = P.startingEvRatio * (1 - GT.debtShare);
const gCL = (1 + P.baseRealGdpGrowth) * (1 + P.inflationRate) - 1;
const R_CL = P.payoutGdpStart / eqGdpCL + gCL - P.entrantShare;

function run(extra = {}, yieldFn = null) {
  globalThis.__GT = GT; globalThis.__LOG = []; globalThis.__Y = yieldFn;
  const rows = F.runFiscalSimulation({ ...P, ...extra }, H).rows;
  const log = globalThis.__LOG;
  globalThis.__GT = globalThis.__LOG = globalThis.__Y = undefined;
  return { rows, log };
}

// Present value at Year 0 of a yearly series, discounting year t by the product of (1 + rate) to t.
const pv = (xs, rates) => { let d = 1, v = 0; xs.forEach((x, i) => { d *= 1 + rates[i]; v += x / d; }); return v; };
const disc = (rates, t) => rates.slice(0, t).reduce((d, r) => d * (1 + r), 1);

function analyze(label, extra, yieldFn) {
  const { rows, log } = run(extra, yieldFn);
  const gdp = rows.map((x) => x.nominalGdp), Y0 = P.startingGdp / 1e12;
  const tCash = rows.map((x) => x.treasuryCash + x.unitSaleProceeds);
  const tToDebt = rows.map((x) => x.debtReductionAMCF + x.healthcareAMCF);
  const corpA = gdp.map((g) => CORP_TAX_GDP * g);
  const corpCL = rows.map((x) => CORP_TAX_GDP * x.clNominalGdp);
  const rTsy = rows.map((x) => x.effectiveRate / 100); // rows carry the rate in percent
  // The engine runs a second, 75-year pass internally; the first H log entries are the main run.
  const rEq = log.slice(0, H).map((l) => l.y + l.nomGrowth - l.e);
  const r9 = rows.map(() => 0.09);
  const stake35 = rows[H - 1].treasuryEquity;
  const pctY0 = (v) => r1(v / Y0 * 100); // PV as % of Year-0 GDP
  const pvs = (rates) => ({
    treasuryCash: pctY0(pv(tCash, rates)), cashCountedAgainstDebt: pctY0(pv(tToDebt, rates)),
    corpTaxOnAccordGdp: pctY0(pv(corpA, rates)), corpTaxOnCurrentLawGdp: pctY0(pv(corpCL, rates)),
    trancheValueYear35: pctY0(stake35 / disc(rates, H)),
    ratioCashToCorpTax: r2(pv(tCash, rates) / pv(corpA, rates)),
  });
  const pick = (y) => rows[y - 1];
  const debt = rows.map((x) => x.debtToGdp);
  const peak = Math.max(...debt);
  return {
    label,
    debt: { y35: r1(debt[H - 1]), peak: r1(peak), peakYear: debt.indexOf(peak) + 1 },
    brakeYears: rows.filter((x) => x.solventBrakeActive).map((x) => x.year),
    pctGdp: Object.fromEntries([1, 5, 10, 20, 35].map((y) => [`y${y}`, {
      payoutsImplied: r2(log[y - 1].y * eqGdpCL * (1 + P.revaluationPct) * 100),
      treasuryCash: r2(tCash[y - 1] / gdp[y - 1] * 100), cashToDebt: r2(tToDebt[y - 1] / gdp[y - 1] * 100),
      unitSales: r2(pick(y).unitSaleProceeds / gdp[y - 1] * 100), corpTax: r2(CORP_TAX_GDP * 100),
      treasuryTranche: r1(pick(y).treasuryEquity / gdp[y - 1] * 100),
      amcfOwnershipPct: pick(y).amcfOwnershipPct,
    }])),
    equityReturn: Object.fromEntries([1, 5, 10, 20, 35].map((y) => [`y${y}`, {
      payoutYield: r2(log[y - 1].y * 100), nominalGrowth: r2(log[y - 1].nomGrowth * 100), entrants: r2(log[y - 1].e * 100),
      totalReturn: r2(rEq[y - 1] * 100), treasuryRate: r2(rTsy[y - 1] * 100) }])),
    meanEquityReturnPct: r2(rEq.reduce((a, b) => a + b, 0) / H * 100),
    meanTreasuryRatePct: r2(rTsy.reduce((a, b) => a + b, 0) / H * 100),
    firstYearCashAboveCorpTax: (() => { const i = tCash.findIndex((c, t) => c >= corpA[t]); return i < 0 ? null : i + 1; })(),
    cumulative35: { treasuryCash: pctY0(tCash.reduce((a, b) => a + b, 0)), corpTax: pctY0(corpA.reduce((a, b) => a + b, 0)) },
    pv: {
      budgetConvention: pvs(rTsy),
      fairValueEngineEquityReturn: pvs(rEq),
      fairValue9pct: pvs(r9),
      // Fair value charged on the stake only: stake cash at the equity return, the tax at the Treasury rate.
      stakeOnly: { treasuryCash: pctY0(pv(tCash, rEq)), corpTaxOnAccordGdp: pctY0(pv(corpA, rTsy)),
        ratioCashToCorpTax: r2(pv(tCash, rEq) / pv(corpA, rTsy)) },
    },
    _series: { year: rows.map((x) => x.year), treasuryCashPctGdp: tCash.map((c, t) => r3(c / gdp[t] * 100)),
      cashToDebtPctGdp: tToDebt.map((c, t) => r3(c / gdp[t] * 100)), equityReturnPct: rEq.map((r) => r2(r * 100)),
      treasuryRatePct: rTsy.map((r) => r2(r * 100)), debtToGdp: debt },
  };
}

// Variants of the payout path. Each is a payout share of GDP turned into a yield the way the engine does.
const VARIANTS = [
  ['engine: payouts 6.2% of GDP rising to 8.2% by Year 20', {}, null],
  ['payouts flat at 6.2% of GDP', { payoutGdpMature: P.payoutGdpStart }, null],
  ['payouts rise to the 2005-2025 high, 7.15% of GDP', { payoutGdpMature: 0.0715 }, null],
  ['conservative preset path, 5.5% to 7.0%', { payoutGdpStart: 0.055, payoutGdpMature: 0.07 }, null],
  [`equity return held at current law's ${(R_CL * 100).toFixed(2)}%`, {}, (yr, g, e) => Math.max(0, R_CL - (g - e))],
];

const out = {
  generated: '2026-12-04', basis: '4.1 equity basis (debt share 23.1%, revaluation on equity only)',
  corpTaxGdp: CORP_TAX_GDP * 100,
  currentLawReturn: { payoutYieldPct: r2(P.payoutGdpStart / eqGdpCL * 100), nominalGrowthPct: r2(gCL * 100),
    entrantsPct: P.entrantShare * 100, totalReturnPct: r2(R_CL * 100) },
  history2005to2025: {
    source: 'FRED: BOGZ1FA106121075Q, BOGZ1FU103164103Q, NCBEILQ027S, GDP, B075RC1Q027SBEA; fetched 2026-12-04',
    nfcPayoutsPctGdp: { mean2005to2025: 5.39, mean2015to2025: 5.74, max: 7.15, maxYear: 2023, min: 3.16, minYear: 2009, y2025: 5.67 },
    nfcPayoutYieldOnEquityPct: { mean2005to2025: 4.05, mean2015to2025: 3.49, y2025: 2.62 },
    nfcEquityPctGdp: { mean2005to2025: 140, mean2015to2025: 169, y2025: 216 },
    recession2007to2009: { nfcPayoutsPctGdp: [7.08, 3.16], federalCorpTaxNipaPctGdp: [2.27, 1.06] },
  },
  cases: [],
};
for (const [growthCase, gx] of [['central', {}], ['low', { growthCase: 'low' }]]) {
  const res = VARIANTS.map(([label, extra, yf]) => analyze(label, { ...gx, ...extra }, yf));
  const base = res[0];
  for (const r of res) r.debt.dY35 = r1(r.debt.y35 - base.debt.y35), r.debt.dPeak = r1(r.debt.peak - base.debt.peak);
  out.cases.push({ growthCase, runs: res });
}
writeFileSync('scripts/output/redteam-growth-tax-intake.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out.currentLawReturn));
for (const c of out.cases) for (const r of c.runs) {
  console.log(`\n[${c.growthCase}] ${r.label}\n debt ${JSON.stringify(r.debt)} brake ${JSON.stringify(r.brakeYears)} crossYr ${r.firstYearCashAboveCorpTax}`);
  console.log(' ret', JSON.stringify(r.equityReturn), 'meanEq', r.meanEquityReturnPct, 'meanTsy', r.meanTreasuryRatePct);
  console.log(' gdp', JSON.stringify(r.pctGdp));
  console.log(' pv', JSON.stringify(r.pv), 'cum', JSON.stringify(r.cumulative35));
}
await s.close();
