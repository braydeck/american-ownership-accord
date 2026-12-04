// Red team, Growth Tax item 4.12 (accepted 2026-12-04): a sourced schedule for the share of each grant citizens sell.
// Engine and household files are not edited; the schedule is written as a proposal and sized in an in-memory engine variant.
//
// Source of the shares: Fagereng, Holm and Natvik, "MPC heterogeneity and household balance sheets", version of
// 2016-11-25 (SED 2017 meeting paper 65, https://red-files-public.s3.amazonaws.com/meetpapers/2017/paper_65.pdf),
// Table 9: share of a lottery prize spent within the year of winning (LAD), by deposit quartile the year before and
// prize size. Row "Small" (prizes USD 1,100-2,150 in 2000 prices, about $2,000-3,900 in 2024 dollars) matches a
// one- or two-adult household's grant. Cells: 1.047, 0.745, 0.720, 0.490. Median deposits in each quartile (fn 22):
// USD 270, 2,385, 9,140, 36,967 (2000 prices, converted at the 2000 NOK/USD rate). The published version (AEJ: Macro
// 2021, 13(4):1-54) reports the same corners in its abstract (low-liquidity small-prize winners spend all of it; high-
// liquidity large-prize winners just under half); its full table was not available to check the middle cells.
//
// Mapping to US households: Survey of Consumer Finances 2025 summary extract (SCFP2025.csv, weights WGT / 5 implicates).
// Deposits = LIQ (checking, savings, money market, call, prepaid) + CDS, in 2025 dollars, deflated to 2024 by CPI-U.
// Each household's sale share = the Table 9 small-prize share interpolated on log deposits through the four quartile
// medians (2000 dollars moved to 2024 by CPI-U 313.689/172.2), capped at 1, held flat outside the end points.
// Income tenths by SCF INCOME (the year before the survey), as the household pages' groups B10..T1.
// Fall over time: the grant units a household keeps count as deposits the next year (they are exchange-listed and can
// be sold any day), so the share falls as holdings build. Kept units are counted at their grant value with no return,
// which understates holdings and so overstates later sales a little. Each household's other deposits stay at their
// 2025 level in real terms, and the cross-section does not age.
// Spending a grant and selling it differ for households with deposits: they can spend out of deposits and keep units.
// The schedule treats the lottery spending share as the sale share, which makes it an upper end for the top tenths.
import { createServer } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';
import { FE_EQUITY_BASIS } from './lib/redteam-growth-tax-equity-basis.mjs';

const CPI = { 2000: 172.2, 2024: 313.689, 2025: 321.943 }; // BLS CPI-U annual averages
const T9_SMALL = [1.047, 0.745, 0.720, 0.490];
const T9_MED_2000 = [270, 2385, 9140, 36967];
const MED24 = T9_MED_2000.map((v) => v * CPI[2024] / CPI[2000]);
const shareAt = (dep) => {
  const x = Math.log(Math.max(dep, 1));
  const xs = MED24.map(Math.log);
  let s;
  if (x <= xs[0]) s = T9_SMALL[0];
  else if (x >= xs[3]) s = T9_SMALL[3];
  else for (let i = 1; i < 4; i++) if (x <= xs[i]) { s = T9_SMALL[i - 1] + (T9_SMALL[i] - T9_SMALL[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]); break; }
  return Math.min(1, s);
};

// SCF 2025 households
const lines = readFileSync('docs/lvt-research/data/2026-12-04/scf2025/SCFP2025.csv', 'utf8').trim().split('\n');
const head = lines[0].split(',').map((h) => h.replace(/"/g, ''));
const col = (n) => head.indexOf(n);
const [cW, cInc, cLiq, cCds, cAge, cMar] = ['WGT', 'INCOME', 'LIQ', 'CDS', 'AGE', 'MARRIED'].map(col);
const hh = lines.slice(1).map((l) => {
  const v = l.split(',').map(Number);
  return { w: v[cW] / 5, inc: v[cInc], dep: (v[cLiq] + v[cCds]) * CPI[2024] / CPI[2025], age: v[cAge], adults: v[cMar] === 1 ? 2 : 1 };
});
const byInc = [...hh].sort((a, b) => a.inc - b.inc);
const W = byInc.reduce((a, h) => a + h.w, 0);
const CUTS = [['B10', 0.1], ['P10', 0.2], ['P20', 0.3], ['P30', 0.4], ['P40', 0.5], ['P50', 0.6], ['P60', 0.7], ['P70', 0.8], ['P80', 0.9], ['T10', 0.99], ['T1', 1.0001]];
let cum = 0;
for (const h of byInc) { cum += h.w; h.grp = CUTS.find(([, c]) => (cum - h.w / 2) / W < c)[0]; }

// Grant path (2024 dollars per person) from the household model, and the engine's age shares.
const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'withdrawal-schedule', transform(code, id) {
    if (!id.split('?')[0].endsWith('/src/lib/fiscal-engine.js')) return;
    const HOOK = [['const liqRate = 0.375 * (0.5 + 0.5 * Math.exp(-yr / 15));',
      'const liqRate = globalThis.__LIQS ? globalThis.__LIQS[Math.min(yr, globalThis.__LIQS.length) - 1] : (globalThis.__LIQ?.base ?? 0.375) * (globalThis.__LIQ?.noDecay ? 1 : 0.5 + 0.5 * Math.exp(-yr / 15));']];
    for (const [a, b] of [...FE_EQUITY_BASIS, ...HOOK]) {
      const n = code.split(a).length - 1;
      if (n !== 1) throw new Error(`anchor found ${n} times: ${a.slice(0, 70)}`);
      code = code.replace(a, b);
    }
    return code;
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const HM = await s.ssrLoadModule('/src/lib/household-model.js');
const { AGE_SHARE } = await s.ssrLoadModule('/src/lib/age-profile.js');
const { AMCF_LIQ_BASE } = await s.ssrLoadModule('/src/lib/demographics.js');
const P = F.BASE_PARAMS;
const START = P.amcfDrawStartAge;
const shareUnder = AGE_SHARE.slice(0, START).reduce((a, v) => a + v, 0);
const shareAdultUnder = AGE_SHARE.slice(18, START).reduce((a, v) => a + v, 0);
const Y = 75;
const grant = Array.from({ length: Y }, (_, i) => HM.amcfG(i + 1));

// Year-by-year schedule. unitsCount: kept units count as deposits (main) or not (no fall over time).
function schedule(unitsCount, keepTop = false) {
  for (const h of hh) h.units = 0;
  const groups = Object.fromEntries(CUTS.map(([k]) => [k, []]));
  const adultUnder65 = [];
  for (let y = 0; y < Y; y++) {
    const acc = {}; let ua = 0, uw = 0;
    for (const h of hh) {
      const sh = keepTop && TOP.includes(h.grp) ? AMCF_LIQ_BASE[h.grp] * HM.pressureDecay(y + 1) : shareAt(h.dep + (unitsCount ? h.units : 0));
      const wa = h.w * h.adults;
      (acc[h.grp] ??= [0, 0]); acc[h.grp][0] += wa * sh; acc[h.grp][1] += wa;
      if (h.age < START) { ua += wa * sh; uw += wa; }
      h.units += h.adults * grant[y] * (1 - sh);
    }
    for (const [k] of CUTS) groups[k].push(acc[k][0] / acc[k][1]);
    adultUnder65.push(ua / uw);
  }
  return { groups, adultUnder65 };
}
// Lower end for the top: the top fifth can spend from deposits and keep units, so it keeps the model's current shares.
const TOP = ['P80', 'T10', 'T1'];
const main = schedule(true), flat = schedule(false), topKept = schedule(true, true);

// Engine runs, ruled 4.1 basis. The engine's liqRate is a share of all under-65 grants (children's are locked).
const toEngine = (adultShares) => adultShares.map((v) => v * shareAdultUnder / shareUnder);
function run(label, liqs, extra = {}) {
  globalThis.__GT = { debtShare: 0.231, revalEquityOnly: true }; globalThis.__LIQS = liqs;
  const rows = F.runFiscalSimulation({ ...P, ...extra }, 35).rows;
  globalThis.__GT = globalThis.__LIQS = undefined;
  const at = (y) => rows[y - 1], pg = (y, k) => +(at(y)[k] / at(y).nominalGdp * 100).toFixed(2);
  return { label, growthCase: extra.growthCase ?? 'central', debt: { y10: at(10).debtToGdp, y20: at(20).debtToGdp, y35: at(35).debtToGdp },
    peak: Math.max(...rows.map((x) => x.debtToGdp)), withdrawalsPctGdp: { y5: pg(5, 'citizenWithdrawals'), y20: pg(20, 'citizenWithdrawals'), y35: pg(35, 'citizenWithdrawals') } };
}
const engineNow = Array.from({ length: Y }, (_, i) => 0.375 * (0.5 + 0.5 * Math.exp(-(i + 1) / 15)));
const r2 = (x) => +x.toFixed(3);
const out = {
  source: 'Fagereng, Holm and Natvik (2016 version) Table 9 small-prize row; SCF 2025 deposits (LIQ + CDS) by income tenth',
  depositMedians2024: MED24.map(Math.round),
  adultSaleShareUnder65: { proposed: [1, 5, 10, 20, 30, 35].map((y) => [y, r2(main.adultUnder65[y - 1])]),
    proposedNoFall: [1, 35].map((y) => [y, r2(flat.adultUnder65[y - 1])]),
    proposedTopFifthKept: [1, 10, 35].map((y) => [y, r2(topKept.adultUnder65[y - 1])]),
    engineNow: [1, 5, 10, 20, 30, 35].map((y) => [y, r2(engineNow[y - 1] * shareUnder / shareAdultUnder)]) },
  byGroup: Object.fromEntries(CUTS.map(([k]) => [k, { now: r2(AMCF_LIQ_BASE[k] * HM.pressureDecay(1)), y1: r2(main.groups[k][0]), y10: r2(main.groups[k][9]), y30: r2(main.groups[k][29]), y35: r2(main.groups[k][34]),
    nowY30: r2(AMCF_LIQ_BASE[k] * HM.pressureDecay(30)) }])),
  // Ruled default 2026-12-04: top fifth keeps the model's shares. Full paths for the engine and household model.
  ruledDefault: {
    note: 'Year 1..75. byGroupByYear: share of each adult grant sold. engineLiqRate: replaces 0.375*(0.5+0.5*exp(-yr/15)), a share of all under-65 grants.',
    byGroupByYear: Object.fromEntries(CUTS.map(([k]) => [k, topKept.groups[k].map(r2)])),
    engineLiqRate: toEngine(topKept.adultUnder65).map((v) => +v.toFixed(4)),
  },
  runs: [],
};
for (const gc of ['central', 'low']) {
  const extra = { growthCase: gc };
  const base = run('engine shares now', engineNow, extra);
  out.runs.push(base);
  for (const [label, liqs] of [['proposed: lottery shares by deposits, kept units count as deposits', toEngine(main.adultUnder65)],
    ['proposed, no fall over time (kept units do not count)', toEngine(flat.adultUnder65)],
    ['proposed, top fifth keeps the model shares', toEngine(topKept.adultUnder65)]]) {
    const r = run(label, liqs, extra); r.dY35 = +(r.debt.y35 - base.debt.y35).toFixed(1); out.runs.push(r);
  }
}
writeFileSync('scripts/output/redteam-growth-tax-withdrawal-schedule.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify({ med: out.depositMedians2024, adult: out.adultSaleShareUnder65, byGroup: out.byGroup }, null, 1));
for (const r of out.runs) console.log(r.growthCase, '|', r.label, r.debt, 'peak', r.peak.toFixed(1), 'wd', r.withdrawalsPctGdp, 'dY35', r.dY35 ?? 0);
await s.close();
