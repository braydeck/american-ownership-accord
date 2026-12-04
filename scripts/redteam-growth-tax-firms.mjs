// Red team, Growth Tax item 4.6 (plan item 4): the high-water mark firm by firm, 2026-12-04.
// Plan: docs/handoffs/red-team/growth-tax-plan.md. Engine files are not edited.
//
// The engine splits established companies into 10 groups whose values grow 4% a year faster or
// slower than average along smooth paths (incumbentPools, incumbentGrowthSpread). Firms' values
// are not smooth: each year's value moves with firm and industry news, and the Growth Tax is 21% of
// the rise above the highest of the last three year-end values. A firm that falls and takes more
// than three years to recover pays again on the recovery.
//   Variant: 1,000 equal-sized firms in place of the 10 groups, no fixed growth differences, each
//   firm's share of incumbent value hit every year by a seeded shock exp(s*z - s^2/2). Shares are
//   renormalized every year (engine code), so total incumbent value follows the engine's path and
//   only its split across firms changes.
// Volatility: value-weighted US stocks since 1997, firm-level 28% a year and industry-level 14%
// (Campbell, Lettau, Malkiel and Xu, "Idiosyncratic Equity Risk Two Decades Later", Critical Finance
// Review 12, 2023; NBER WP 29916, p. 3), so relative to the market sqrt(28^2 + 14^2) = 31%. Low end
// 20%: the quiet 2000s, read as evidence that high idiosyncratic volatility is episodic (Brandt,
// Brav, Graham and Kumar 2010, RFS). These come from daily returns; annual-horizon volatility may be
// lower if part of the daily movement reverses. Private firms' true volatility is not observed.
// Mixed run: half the firms at 20%, half at 40%, to compare firms of different risk.
// Entrants stay one smooth group (engine), so the entrant side is not tested here.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const FE = [
  ['poolShare = poolShare.map((s, i) => s * (1 + poolDelta[i]));',
   'poolShare = poolShare.map((s, i) => s * (1 + poolDelta[i]) * (globalThis.__MC ? globalThis.__MC(i) : 1));'],
  ['poolEv.forEach((v, i) => { poolF[i] += v > 0 ? poolScrip[i] / v : 0; });',
   'poolEv.forEach((v, i) => { poolF[i] += v > 0 ? poolScrip[i] / v : 0; });\n      globalThis.__MCLOG?.(yr, poolF, poolEv, poolScrip);'],
];
const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'growth-tax-firms', transform(code, id) {
    if (!id.endsWith('/src/lib/fiscal-engine.js')) return;
    for (const [a, b] of FE) {
      const n = code.split(a).length - 1;
      if (n !== 1) throw new Error(`anchor found ${n} times: ${a.slice(0, 70)}`);
      code = code.replace(a, b);
    }
    return code;
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const { makeRng } = await s.ssrLoadModule('/src/lib/prng.js');
const P = F.BASE_PARAMS;
const r1 = (x) => +x.toFixed(1), r2 = (x) => +x.toFixed(2), pct = (x) => +(x * 100).toFixed(1);
const DISC = 0.09; // nominal discount for scrip PV: engine nominal growth ~6.2% + payout yield ~2.9%
const CAP = 0.21 * (1 - 1e-6);

function run(label, { n = P.incumbentPools, spread = P.incumbentGrowthSpread, sig = null, seed = 42, extra = {} } = {}) {
  const sigma = sig == null ? null : Array.from({ length: n }, (_, i) => (typeof sig === 'function' ? sig(i) : sig));
  const rng = makeRng(seed);
  globalThis.__MC = sigma ? (i) => Math.exp(sigma[i] * rng.normal() - sigma[i] ** 2 / 2) : null;
  const capYear = Array(n).fill(null), ev0 = Array(n).fill(null), pvScrip = Array(n).fill(0);
  const atCapValShare = {};
  // runFiscalSimulation(…, 35) runs a second, 75-year pass afterward for the fiscal-goal milestone; record only
  // the main pass, whose rows are the ones reported (the second pass draws different shocks).
  let lastYr = 0, mainPass = true;
  globalThis.__MCLOG = (yr, f, ev, scrip) => {
    if (yr <= lastYr) mainPass = false;
    lastYr = yr;
    if (!mainPass) return;
    const tot1 = ev0[0] == null ? ev.reduce((a, v) => a + v, 0) : 0;
    for (let i = 0; i < n; i++) {
      if (ev0[i] == null) ev0[i] = tot1 / n / (1 + 0.062); // firms are equal at Year 0; one year of nominal growth back
      pvScrip[i] += scrip[i] / (1 + DISC) ** yr;
      if (capYear[i] == null && f[i] >= CAP) capYear[i] = yr;
    }
    if ([5, 10, 15, 20, 25, 30, 35].includes(yr)) {
      const tot = ev.reduce((a, v) => a + v, 0);
      atCapValShare[`y${yr}`] = pct(ev.reduce((a, v, i) => a + (f[i] >= CAP ? v : 0), 0) / tot);
    }
  };
  const rows = F.runFiscalSimulation({ ...P, incumbentPools: n, incumbentGrowthSpread: spread, ...extra }, 35).rows;
  globalThis.__MC = null; globalThis.__MCLOG = null;
  const at = (y) => rows[y - 1], pg = (y, k) => r2(at(y)[k] / at(y).nominalGdp * 100);
  const quant = (idx) => {
    const ys = idx.map((i) => capYear[i] ?? 99).sort((a, b) => a - b), q = (p) => ys[Math.floor(p * (ys.length - 1))];
    const fmt = (v) => (v === 99 ? '>35' : v);
    return { p10: fmt(q(0.1)), median: fmt(q(0.5)), p90: fmt(q(0.9)), shareCappedBy35: pct(ys.filter((v) => v <= 35).length / ys.length),
      pvScripPerDollarY0: r2(idx.reduce((a, i) => a + pvScrip[i], 0) / idx.reduce((a, i) => a + ev0[i], 0)) };
  };
  const all = [...Array(n).keys()];
  const res = { label, growthCase: extra.growthCase ?? 'central', firms: n,
    debt: { y10: at(10).debtToGdp, y20: at(20).debtToGdp, y35: at(35).debtToGdp }, peak: r1(Math.max(...rows.map((x) => x.debtToGdp))),
    amcfOwnPct: { y10: at(10).amcfOwnershipPct, y20: at(20).amcfOwnershipPct, y35: at(35).amcfOwnershipPct },
    incumbentValueAtCapPct: atCapValShare,
    growthTaxPctGdp: { y2: pg(2, 'growthTax'), y10: pg(10, 'growthTax'), y20: pg(20, 'growthTax'), y30: pg(30, 'growthTax') },
    unitSalePctGdp: { y10: pg(10, 'unitSaleProceeds'), y20: pg(20, 'unitSaleProceeds') },
    fundNavPctGdp35: pg(35, 'fundNav'), grantY30Real: Math.round(at(30).grantsPerCapita / at(30).priceLevel),
    yearsToCap: quant(all), amcfOwnPath: rows.map((x) => x.amcfOwnershipPct) };
  if (typeof sig === 'function') {
    res.byRisk = { low: quant(all.filter((i) => sigma[i] < 0.3)), high: quant(all.filter((i) => sigma[i] >= 0.3)) };
  }
  return res;
}

const out = { notes: 'Engine baseline is BASE_PARAMS on the working tree at run time. Scrip PV discounted at 9% nominal, per dollar of Year-0 firm value (EV basis, engine).', runs: [] };
for (const gc of ['central', 'low']) {
  const extra = { growthCase: gc };
  out.runs.push(run('engine (10 smooth groups, +/-4%)', { extra }));
  out.runs.push(run('1,000 firms, no shocks', { n: 1000, spread: 0, sig: 0, extra }));
  out.runs.push(run('1,000 firms, volatility 20%', { n: 1000, spread: 0, sig: 0.20, extra }));
  out.runs.push(run('1,000 firms, volatility 31%', { n: 1000, spread: 0, sig: 0.31, extra }));
}
for (const seed of [43, 44]) out.runs.push(run(`1,000 firms, volatility 31%, seed ${seed}`, { n: 1000, spread: 0, sig: 0.31, seed }));
out.runs.push(run('1,000 firms, half 20% half 40%', { n: 1000, spread: 0, sig: (i) => (i % 2 ? 0.40 : 0.20) }));
writeFileSync('scripts/output/redteam-growth-tax-firms.json', JSON.stringify(out, null, 2));
for (const r of out.runs) console.log(JSON.stringify(r));
await s.close();
