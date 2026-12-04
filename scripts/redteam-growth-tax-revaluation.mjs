// Red team, Growth Tax item 4.9 (plan item 7): the revaluation of corporate equity when the federal
// corporate income tax is repealed, 2026-12-04. Plan: docs/handoffs/red-team/growth-tax-plan.md.
// Engine files are not edited. Draft entry: docs/handoffs/red-team/drafts/4.9-revaluation.md.
//
// Runs on the ruled 4.1 basis (ownership on equity, revaluation on equity only;
// scripts/lib/redteam-growth-tax-equity-basis.mjs, globalThis.__GT = { debtShare: 0.231, revalEquityOnly: true }).
// No randomness: the engine's deterministic path, so no seed is needed.
//
// Data provenance (fetched 2026-12-04 from FRED fredgraph.csv, BEA NIPA, current vintage; annual averages of
// quarterly SAAR values, $billions):
//   B075RC1Q027SBEA  Federal government current tax receipts: taxes on corporate income (excludes Federal
//                    Reserve remittances in the current vintage: 2014 value 339.6 equals the discontinued
//                    "Other (excluding Federal Reserve banks)" line A678RC1A027NBEA).
//   A054RC1Q027SBEA  Taxes on corporate income, domestic industries (federal, state and local).
//   CPROFIT          Corporate profits with IVA and CCAdj (economic profit, after net interest).
//   N3093C0A144NBEA  Corporate profits before tax, Federal Reserve banks ($millions; through 2023 only).
//   GDP              Nominal GDP.
// Federal tax / (profits less Federal Reserve profits), 2018-2025 average: 10.9%; state and local 4.4%.
// Federal tax / after-tax profits (federal and state taxes out), 2018-2025: 13.0% (annual 10.0%-15.4%).
// Federal tax / GDP, 2018-2025: 1.34%. 2024-2025 profits include the Federal Reserve (losses those years;
// series not published), which overstates those two years' rates slightly.
//
// Revaluation cases (equity value rise at enactment), each a literature view:
//   statutory   1/(1-0.21) - 1 = 26.6%: full capitalization at the statutory rate (engine comment's upper end).
//   paidGrowth  federal tax paid as a yield on equity / payout yield = 1.34% of GDP / 2.14 x GDP of equity
//               (engine Year-0 equity: 2.4 x (1 - 0.231) + 0.295) / 3.36% (engine Year-1 payout yield before
//               revaluation) = 18.6%: owners keep the whole tax saving, on today's capital and all future growth.
//   paidInPlace federal tax / after-tax profits = 13.0%: owners keep the whole saving on today's capital only.
//   owner shares applied to 13.0%-18.6%: CBO (2018) and JCT (2013) 75% (as reported by Gale and Thorpe 2024,
//               NTJ, fn 22); Treasury OTA (Cronin et al. 2013, NTJ; TP-5) 82%; TPC base 80% (Gale and Thorpe
//               Table 5); Kennedy, Dobridge, Landefeld and Mortenson (July 2026 draft) 60% of short-run gains to
//               owners; Fuest, Peichl and Siegloch (2018, AER) and Gale and Thorpe's central case 50%.
//   market      TCJA: corporate tax expectations explain 2-6 points of the 2016-17 rise (Blanchard et al. 2018,
//               PIIE PB18-4). Scaled to full repeal by the tax removed (federal tax fell 1.80% -> 1.04% of GDP,
//               2014-16 vs 2018-19; repeal removes 1.34%: x1.76) gives 3.5%-10.6%; by statutory full
//               capitalization (21.5% for 35 -> 21, 26.6% for 21 -> 0: x1.24) gives 2.5%-7.4%.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
import { FE_EQUITY_BASIS } from './lib/redteam-growth-tax-equity-basis.mjs';

const HOOKS = [
  ['const __LAM = globalThis.__GT ? (ev0 - __debt0) / ev0 : 1;',
   'const __LAM = globalThis.__GT ? (ev0 - __debt0) / ev0 : 1;\n  globalThis.__H9?.init?.(ev0, __LAM);'],
];
const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'growth-tax-revaluation', transform(code, id) {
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
const EQ_CL0 = (P.startingEvRatio * (1 - GT.debtShare) + P.financialEquityGdp + P.passThroughEquityGdp) * P.startingGdp;
const r1 = (x) => +x.toFixed(1), pct = (x) => +(x * 100).toFixed(1);

const CASES = [
  ['engine (18%)', 0.18],
  ['statutory full capitalization', 0.266],
  ['tax paid, owners keep all, future growth included', 0.186],
  ['tax paid, owners keep all, today\'s capital only', 0.130],
  ['Treasury 82% owners (on 13.0%-18.6%), high', 0.153],
  ['CBO/JCT 75% owners, high', 0.140],
  ['CBO/JCT 75% owners, low', 0.098],
  ['Kennedy et al. 60% owners, low', 0.078],
  ['Fuest et al. 50% owners, low', 0.065],
  ['TCJA market, scaled, high', 0.106],
  ['TCJA market, scaled, low', 0.025],
  ['no revaluation', 0],
];

function run(reval, extra = {}) {
  let init = null;
  globalThis.__GT = GT;
  globalThis.__H9 = { init: (ev0, lam) => { init = { ev0, lam }; } };
  const rows = F.runFiscalSimulation({ ...P, ...extra, revaluationOn: reval > 0, revaluationPct: reval }, 35).rows;
  globalThis.__GT = globalThis.__H9 = undefined;
  const peak = rows.reduce((m, x) => (x.debtToGdp > m.debtToGdp ? x : m), rows[0]);
  return {
    debtY35: rows[34].debtToGdp, debtY20: rows[19].debtToGdp, peak: peak.debtToGdp, peakYear: peak.year,
    grantY30Real: Math.round(rows[29].grantsPerCapita / rows[29].priceLevel),
    fundSharePctY20: rows[19].amcfOwnershipPct,
    // 4.7's "revaluationLessLandPct": private equity at enactment vs current law, before any pricing of transfers.
    enactmentEquityChangePct: pct((init.ev0 * init.lam - EQ_CL0) / EQ_CL0),
  };
}

const out = { notes: 'Ruled 4.1 equity basis on the working tree at run time. d* = difference from the engine (18%) in the same growth case, points of GDP.', cases: [] };
for (const growthCase of ['central', 'low']) {
  const base = run(0.18, { growthCase });
  for (const [label, v] of CASES) {
    const r = run(v, { growthCase });
    out.cases.push({ growthCase, label, revaluationPct: v, ...r,
      dDebtY35: r1(r.debtY35 - base.debtY35), dPeak: r1(r.peak - base.peak) });
  }
}
// Household layer (central growth): change against current law for selected personas, Year-0 dollars, all
// provisions on (HouseholdImpact.jsx DEFAULT_PROVS). The household layer reads the engine series through fx.
const HM = await s.ssrLoadModule('/src/lib/household-model.js');
const ALL = new Set(['BASE', 'TAX', 'PRE', 'AMCF', 'PSU_D', 'PSU_C']);
function fxFor(v) {
  globalThis.__GT = GT;
  const prm = { ...P, revaluationOn: v > 0, revaluationPct: v };
  const fx = { ...prm, grants: F.realGrantSeries(prm), hh: F.householdFiscalSeries(prm) };
  globalThis.__GT = undefined;
  return fx;
}
out.household = [];
for (const v of [0.18, 0.13, 0.098, 0.065, 0.025, 0]) {
  const fx = fxFor(v), row = { revaluationPct: v };
  for (const k of ['P50', 'P80', 'T10', 'T1']) {
    const dNW = (y) => Math.round(HM.getNW(k, y, ALL, fx).total - HM.getNW(k, y, HM.BASE_ONLY, fx).total);
    const dInc = (y) => Math.round(HM.getInc(k, y, ALL, fx).total - HM.getInc(k, y, HM.BASE_ONLY, fx).total);
    row[k] = { netWorthVsCurrentLaw: { y1: dNW(1), y10: dNW(10), y30: dNW(30) }, incomeVsCurrentLaw: { y1: dInc(1), y2: dInc(2), y10: dInc(10) } };
  }
  out.household.push(row);
}
console.log(JSON.stringify(out.household));
writeFileSync('scripts/output/redteam-growth-tax-revaluation.json', JSON.stringify(out, null, 2));
for (const c of out.cases) console.log(JSON.stringify(c));
await s.close();
