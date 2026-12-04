// Red team, Growth Tax item 4.7 (plan item 6): pricing of future transfers at enactment, 2026-12-04.
// Plan: docs/handoffs/red-team/growth-tax-plan.md. Engine files are not edited.
//
// Runs on the ruled 4.1 basis (ownership on equity; scripts/lib/redteam-growth-tax-equity-basis.mjs).
// Transfers out of existing shareholders: Growth Tax scrip from established companies plus their
// share of the Equity Excise, in dollars as the engine issues them, 75 years plus a growing tail.
// A share is a claim on future payouts, so a market that prices the law at enactment marks existing
// shares down by the present value of those transfers (full pricing). The corporate-tax repeal
// revaluation and the LVT land loss also land at enactment.
//   Full pricing: Wagner, Zeckhauser and Ziegler (2018, JFE) on the 2016 election and the expected
//     corporate tax cut; Auerbach and Hassett (2007) on the 2003 dividend tax cut.
//   Partial: markets price predictable shifts about 5 years ahead and not beyond (DellaVigna and
//     Pollet 2007, AER), so only Years 1-5 are priced at enactment and the rest arrives later.
//   Repeal risk: a 3% yearly chance of repeal, for scale only (no source).
// Discount: 9% nominal (engine nominal growth about 6.2% plus the equity payout yield about 3%);
// 8% and 10% as a range.
//
// Capital gains. The engine taxes capital gains as a fixed share of GDP (income-tax.js brackets,
// cgShare). Private holders' gains are the change in the market value of private shares:
//   no pricing: (1 - public and worker share) x equity value, the engine's implicit path;
//   full pricing: the same less the present value of future transfers.
// against gains on equity at its Year-0 ratio to GDP (what a fixed share of GDP assumes). Net
// losses carry forward against later gains. The equity share of realized gains: IRS SOI Sales of
// Capital Assets 2013-2015 (Feb 2022, Figure D): corporate stock, mutual funds, partnership and S
// corporation interests and capital gain distributions are 37% of net gains; adding passthrough
// gains (partnerships and funds, which hold both stock and real estate) gives 84%.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
import { FE_EQUITY_BASIS } from './lib/redteam-growth-tax-equity-basis.mjs';

const MC = [
  ['poolShare = poolShare.map((s, i) => s * (1 + poolDelta[i]));',
   'poolShare = poolShare.map((s, i) => s * (1 + poolDelta[i]) * (globalThis.__MC ? globalThis.__MC(i) : 1));'],
];
const HOOKS = [
  ['const __LAM = globalThis.__GT ? (ev0 - __debt0) / ev0 : 1;',
   'const __LAM = globalThis.__GT ? (ev0 - __debt0) / ev0 : 1;\n  globalThis.__H6?.init?.(ev0, __LAM);'],
  ['const amcfNetScrip = scripInc + scripEnt;',
   'const amcfNetScrip = scripInc + scripEnt;\n    globalThis.__H6?.year?.({ yr, scripInc, scripEnt, equityExcise, evInc, evEnt, totalEV });'],
  ["const capGainsTax = incomeTaxSplit.capGains * el('capGains');",
   "const capGainsTax = incomeTaxSplit.capGains * el('capGains') * (globalThis.__CGF?.[yr - 1] ?? 1) + (globalThis.__WT ? globalThis.__WT[yr - 1] * withdrawals : 0) + (globalThis.__WT2 ? globalThis.__WT2[yr - 1] * cClaim : 0);"],
];
const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'growth-tax-pricing', transform(code, id) {
    if (!id.endsWith('/src/lib/fiscal-engine.js')) return;
    for (const [a, b] of [...MC, ...FE_EQUITY_BASIS, ...HOOKS]) {
      const n = code.split(a).length - 1;
      if (n !== 1) throw new Error(`anchor found ${n} times: ${a.slice(0, 70)}`);
      code = code.replace(a, b);
    }
    return code;
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const HM = await s.ssrLoadModule('/src/lib/household-model.js');
const DM = await s.ssrLoadModule('/src/lib/demographics.js');
// 4.8: tax on non-qualified AMCF withdrawals as a share of all withdrawals, by year, from the household model
// (half non-qualified, taxed at each household's marginal rate on the Accord schedule), weighted by filer share.
const WT = Array.from({ length: 75 }, (_, i) => {
  const y = Math.min(i + 1, 35), P = new Set(['AMCF', 'TAX']);
  let tax = 0, wd = 0;
  for (const k of DM.DEMO_KEYS) { tax += DM.POP[k] * HM.extraIncomeTax(k, y, P); wd += DM.POP[k] * HM.amcfWithdrawalAt(k, y); }
  return wd > 0 ? tax / wd : 0;
});
// 4.8 alternative (Brayden, 2026-12-04): citizens realize gains on their units at the rate their income group
// realizes stock gains today, half non-qualified, taxed at the group's marginal rate (Canonical: basis = NAV at grant,
// so only the gain is taxed). Realization rates = realized net corporate-stock gains (IRS SOI Sales of Capital
// Assets 2013-2015, Table 2B, by AGI) / corporate equities and mutual fund shares held outside retirement accounts
// (Fed Distributional Financial Accounts by income percentile, 2013-15 average). AGI under $100K ~ bottom 80%,
// $100K-$500K ~ 80th-99th, $500K+ ~ top 1% (IRS 2014 thresholds: top 1% $465,626, top 10% $133,445).
const REAL_RATE = { bottom80: 0.0026, top20to1: 0.0034, top1: 0.0128 };
const GROUP = { B10: 'bottom80', P10: 'bottom80', P20: 'bottom80', P30: 'bottom80', P40: 'bottom80', P50: 'bottom80', P60: 'bottom80', P70: 'bottom80', P80: 'top20to1', T10: 'top20to1', T1: 'top1', BILL: 'top1', ELON: 'top1' };
const unitTaxRate = (rateOf) => Array.from({ length: 75 }, (_, i) => {
  const y = Math.min(i + 1, 35), P = new Set(['AMCF', 'TAX']);
  let num = 0, den = 0;
  for (const k of DM.DEMO_KEYS) {
    const units = DM.POP[k] * Math.min(DM.DEMOS[k].hhSz, 2), w = HM.amcfWithdrawalAt(k, y);
    const mrate = w > 0 ? HM.extraIncomeTax(k, y, P) / (w / 2) : 0.611; // persona's marginal rate on extra income
    num += units * rateOf(k) * 0.5 * mrate; den += units;
  }
  return num / den; // tax per dollar of citizen unit value, a year
});
const WT2 = unitTaxRate((k) => REAL_RATE[GROUP[k]]);
// Ceiling: every citizen sells every year's full gain on their units (nominal equity return ~6.2%, engine), half
// non-qualified. No withdrawal pattern, however heavy at the bottom, taxes more gain than this.
const WTMAX = unitTaxRate(() => 0.062);
const { makeRng } = await s.ssrLoadModule('/src/lib/prng.js');
const P = F.BASE_PARAMS;
const GT = { debtShare: 0.231, revalEquityOnly: true };
const H = 75, r1 = (x) => +x.toFixed(1), r2 = (x) => +x.toFixed(2), pct = (x) => +(x * 100).toFixed(1);
const EQ_CL0 = (P.startingEvRatio * (1 - GT.debtShare) + P.financialEquityGdp + P.passThroughEquityGdp) * P.startingGdp;

function simulate({ sig = 0, extra = {}, cgf = null, wt = null, wt2 = null } = {}) {
  const rng = makeRng(42), log = [];
  let init = null;
  globalThis.__GT = GT;
  globalThis.__MC = sig ? () => Math.exp(sig * rng.normal() - sig ** 2 / 2) : null;
  // The engine runs a second, 75-year pass after the main one (fiscal-goal milestone); keep the main pass only.
  globalThis.__H6 = { init: (ev0, lam) => { if (!init) init = { ev0, lam }; }, year: (x) => { if (log.length < H && x.yr === log.length + 1) log.push(x); } };
  globalThis.__CGF = cgf; globalThis.__WT = wt; globalThis.__WT2 = wt2;
  const prm = { ...P, ...extra, ...(sig ? { incumbentPools: 1000, incumbentGrowthSpread: 0 } : {}) };
  const rows = F.runFiscalSimulation(prm, H).rows;
  globalThis.__GT = globalThis.__MC = globalThis.__H6 = globalThis.__CGF = globalThis.__WT = globalThis.__WT2 = undefined;
  return { rows, log, init };
}

// Present value at time t of transfers after t, with a tail growing at the last decade's rate.
function pvAfter(T, t, r, weight = () => 1) {
  let pv = 0;
  for (let s2 = t + 1; s2 <= H; s2++) pv += T[s2 - 1] * weight(s2) / (1 + r) ** (s2 - t);
  if (T[H - 1] > 0 && T[H - 11] > 0) { // established companies stop paying at the cap; entrants keep paying
    const gT = (T[H - 1] / T[H - 11]) ** 0.1 - 1, q = (1 + gT) / (1 + r);
    pv += T[H - 1] * weight(H + 1) * q / (1 - q) / (1 + r) ** (H - t);
  }
  return pv;
}

function analyze(label, opts) {
  const { rows, log, init } = simulate(opts);
  const lam = init.lam, E = rows.map((x) => x.totalEV * 1e12 * lam), gdp = rows.map((x) => x.nominalGdp * 1e12);
  const own = rows.map((x) => (x.amcfOwnershipPct + x.workerOwnershipPct) / 100);
  // Fund units bought by private buyers (up to 10% of the fund) earn taxable gains like any stock (2026-12-04): their
  // appreciation is the units held at the start of the year times the year's equity return. Buying and selling units
  // (the 15-year NAV buyback) is cash for units, not a gain or loss. Citizens' own units are taxed only on
  // non-qualified withdrawal, which the engine does not collect (filed separately).
  const unitGain = rows.map((x, t) => (t ? rows[t - 1].privateUnitEquity * 1e12 * (E[t] / E[t - 1] - 1) : 0));
  const Tall = log.map((x) => x.scripInc + x.scripEnt + x.equityExcise);
  const Tinc = log.map((x) => x.scripInc + x.equityExcise * x.evInc / x.totalEV);
  const birthScrip = log.map((x, t) => {
    const cu = rows[t].growthTax > 0 ? rows[t].creditUsed / rows[t].growthTax : 0;
    const births = P.entrantShare * (t ? log[t - 1].totalEV : init.ev0);
    return Math.min(x.scripEnt, P.growthTaxRate * (1 - cu) * births);
  });
  const Texist = Tall.map((v, t) => v - birthScrip[t]);
  const E0 = init.ev0 * lam, rv = (E0 - EQ_CL0) / EQ_CL0;
  const price = {};
  for (const r of [0.08, 0.09, 0.10]) {
    price[`r${r * 100}`] = {
      revaluationLessLandPct: pct(rv),
      full: pct(rv - pvAfter(Tinc, 0, r) / EQ_CL0),
      partial5yr: pct(rv - pvAfter(Tinc, 0, r, (t) => (t <= 5 ? 1 : 0)) / EQ_CL0),
      repealRisk3pct: pct(rv - pvAfter(Tinc, 0, r, (t) => 0.97 ** t) / EQ_CL0),
      transfersPvPct: pct(pvAfter(Tinc, 0, r) / EQ_CL0),
      exciseShareOfTransfersPv: pct(pvAfter(log.map((x) => x.equityExcise * x.evInc / x.totalEV), 0, r) / pvAfter(Tinc, 0, r)),
      fullYear1WealthPctGdp: r1((rv - pvAfter(Tinc, 0, r) / EQ_CL0) * EQ_CL0 / P.startingGdp * 100),
    };
  }
  // Capital gains factors.
  const r = 0.09, eqGdp0 = EQ_CL0 / P.startingGdp;
  const clGain = gdp.map((g, t) => eqGdp0 * (g - (t ? gdp[t - 1] : P.startingGdp)));
  const paths = {
    noPricing: E.map((e, t) => (1 - own[t]) * e),
    // Holders at t bear future transfers from firms that exist at t, not the scrip new firms pay in
    // their first year (a firm's first-year value is taxed as growth above a zero high-water mark).
    fullPricing: E.map((e, t) => (1 - own[t]) * e - pvAfter(Texist, t + 1, r)),
  };
  const cg = {};
  for (const [k, M] of Object.entries(paths)) {
    let carry = 0;
    const ratio = M.map((m, t) => {
      const g = m - (t ? M[t - 1] : EQ_CL0) + (globalThis.__NOUNITS ? 0 : unitGain[t]);
      const net = g - carry;
      if (net < 0) { carry = -net; return 0; }
      carry = 0; return net / clGain[t];
    });
    cg[k] = { ratio, yearsWithNoEquityGains: ratio.slice(0, 35).filter((x) => x === 0).length,
      privateEquityVsFixedShare: Object.fromEntries([1, 10, 20, 35].map((y) => [`y${y}`, pct(M[y - 1] / (eqGdp0 * gdp[y - 1]))])) };
  }
  return { label, rows, cg, price, own };
}

function debtWith(label, opts, factors, wt = null, wt2 = null) {
  const { rows } = simulate({ ...opts, cgf: factors, wt, wt2 });
  const at = (y) => rows[y - 1];
  return { label, debt: { y10: at(10).debtToGdp, y20: at(20).debtToGdp, y35: at(35).debtToGdp },
    capGainsTaxPctGdp: { y1: r2(at(1).capGainsTax / at(1).nominalGdp * 100), y5: r2(at(5).capGainsTax / at(5).nominalGdp * 100), y20: r2(at(20).capGainsTax / at(20).nominalGdp * 100) } };
}

const out = { withdrawalTaxRate: WT.slice(0, 35).map((v) => +v.toFixed(3)), unitGainsTaxRate: WT2.slice(0, 35).map((v) => +v.toFixed(6)), unitGainsTaxCeiling: WTMAX.slice(0, 35).map((v) => +v.toFixed(5)), notes: 'Ruled 4.1 equity basis on the working tree at run time. Capital gains effects are differences from the 4.1-basis run in the same growth case.', cases: [] };
// Sourced 2026-12-04 (scripts/redteam-growth-tax-gains-share.py): share of realized gains on assets the trusts own a
// part of, 0.77 central (other and unidentified assets split like the rest, 17% foreign stock), 0.68 low (other and
// unidentified assets outside, 22% foreign as in 2013-15). The old bounds 0.37 and 0.84 are kept for comparison.
const SHARES = { sourced: 0.77, sourcedLow: 0.68, oldLow: 0.37, oldHigh: 0.84 };
for (const [label, opts] of [['engine groups', {}], ['firm volatility 31%', { sig: 0.31 }], ['engine groups, low growth', { extra: { growthCase: 'low' } }], ['engine groups, revaluation 9.8% (4.9 proposal)', { extra: { revaluationPct: 0.098 } }]]) {
  const a = analyze(label, opts);
  const base = debtWith('4.1 basis', opts, null);
  const runs = [base];
  for (const [pk, c] of Object.entries(a.cg)) for (const [sk, sh] of Object.entries(SHARES)) {
    runs.push(debtWith(`${pk}, equity share ${sh}`, opts, c.ratio.map((x) => 1 - sh + sh * x)));
  }
  // 4.8 alone and 4.7 (sourced share, full pricing) together with 4.8: the net of the trusts on capital-income tax.
  runs.push(debtWith('4.8 withdrawal tax alone', opts, null, WT));
  const f77 = a.cg.fullPricing.ratio.map((x) => 1 - 0.77 + 0.77 * x), n77 = a.cg.noPricing.ratio.map((x) => 1 - 0.77 + 0.77 * x);
  runs.push(debtWith('4.7 full pricing 0.77 + 4.8', opts, f77, WT));
  runs.push(debtWith('4.7 no pricing 0.77 + 4.8', opts, n77, WT));
  runs.push(debtWith('4.7 full pricing 0.77 + 4.8 at today\'s realization rates', opts, f77, null, WT2));
  runs.push(debtWith('4.7 full pricing 0.77, every unit gain sold each year (ceiling)', opts, f77, null, WTMAX));
  if (label === 'engine groups') {
    const base = simulate({ ...opts }).rows, corr = simulate({ ...opts, cgf: f77, wt: WT }).rows, corr2 = simulate({ ...opts, cgf: f77, wt2: WT2 }).rows, cmax = simulate({ ...opts, cgf: f77, wt2: WTMAX }).rows;
    const pg = (rs) => rs.slice(0, 35).map((x) => +(x.capGainsTax / x.nominalGdp * 100).toFixed(3));
    out.capGainsPath = { modelAsIs: pg(base), corrected: pg(corr), correctedTodayRates: pg(corr2), correctedCeiling: pg(cmax),
      debt: { modelAsIs: base.slice(0, 35).map((x) => x.debtToGdp), corrected: corr.slice(0, 35).map((x) => x.debtToGdp), correctedCeiling: cmax.slice(0, 35).map((x) => x.debtToGdp) } };
  }
  const at = (y) => a.rows[y - 1];
  out.cases.push({ label, ownershipPct: { y10: pct(a.own[9]), y20: pct(a.own[19]), y35: pct(a.own[34]), y75: pct(a.own[74]) }, ownershipPath: a.own.slice(0, 35).map(pct),
    capGainsTaxBasePctGdp: { y1: r2(at(1).capGainsTax / at(1).nominalGdp * 100), y10: r2(at(10).capGainsTax / at(10).nominalGdp * 100) },
    enactmentPrice: a.price,
    capitalGains: Object.fromEntries(Object.entries(a.cg).map(([k, c]) => [k, { yearsWithNoEquityGains: c.yearsWithNoEquityGains,
      ratioToFixedShare: Object.fromEntries([1, 2, 5, 10, 20, 35].map((y) => [`y${y}`, r2(c.ratio[y - 1])])), privateEquityVsFixedShare: c.privateEquityVsFixedShare }])),
    gainsRatioPath: Object.fromEntries(Object.entries(a.cg).map(([k, c]) => [k, c.ratio.slice(0, 35).map(r2)])),
    runs: runs.map((x) => ({ ...x, dY35: r1(x.debt.y35 - base.debt.y35) })) });
}
writeFileSync('scripts/output/redteam-growth-tax-pricing.json', JSON.stringify(out, null, 2));
for (const c of out.cases) console.log(JSON.stringify(c));
await s.close();
