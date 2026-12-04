// Red team, 3.9 sourcing (2026-12-04): the gains part of the top earners' response.
// The 3.9 ruling blends ordinary income 0.10 (75.2% of AGI above $200K) and gains 0.30 [U] (24.8%) into
// incomeTaxEtiTop 0.15, with the gains part postponed (deferredIncomeShare 0.50).
// Source: Agersnap and Zidar (2021, AER: Insights 3(4):399-416, https://doi.org/10.1257/aeri.20200535): the
// ten-year elasticity of realizations with respect to the tax rate is -0.3 to -0.5 under current law (deferral,
// step-up at death). Converted to the engine's net-of-tax form over the actual change, from today's top rate on
// gains (20% + 3.8% + state 5.86% = 29.66%) to the Accord's (top income rate + 12.4% + health contribution +
// state 5.86%): e = ln((t1/t0)^eps) / ln((1-t1)/(1-t0)). Taxing gains at death removes the step-up motive, which
// lowers the response (Sarin, Summers, Zidar and Zwick 2022, Tax Policy and the Economy 36), so this is an upper range.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
const s = await createServer({ root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const P = F.BASE_PARAMS;
const t0 = 0.20 + 0.038 + 0.0586;
const t1 = P.incomeTaxHigh + 0.124 + (P.healthSupplementOn ? P.healthContributionRate : 0) + 0.0586;
const toNet = (eps) => Math.log(Math.pow(t1 / t0, -eps)) / Math.log((1 - t1) / (1 - t0));
const ORD = 0.10, GAINS_SHARE = 0.248;
const blend = (g) => ({ etiTop: ORD * (1 - GAINS_SHARE) + g * GAINS_SHARE, deferredShare: g * GAINS_SHARE / (ORD * (1 - GAINS_SHARE) + g * GAINS_SHARE) });
const out = { t0, t1, mapped: {}, runs: [] };
for (const eps of [0.3, 0.4, 0.5]) out.mapped[eps] = +toNet(eps).toFixed(3);
function run(label, g, extra = {}) {
  const b = blend(g);
  const rows = F.runFiscalSimulation({ ...P, incomeTaxEtiTop: b.etiTop, deferredIncomeShare: b.deferredShare, ...extra }, 35).rows;
  return { label, g, etiTop: +b.etiTop.toFixed(4), deferredShare: +b.deferredShare.toFixed(3), growthCase: extra.growthCase ?? 'central',
    y35: rows[34].debtToGdp, peak: +Math.max(...rows.map((r) => r.debtToGdp)).toFixed(1) };
}
for (const gc of ['central', 'low']) {
  const extra = { growthCase: gc };
  const base = run('as ruled, gains 0.30', 0.30, extra); out.runs.push(base);
  for (const [label, g] of [['Agersnap-Zidar -0.3', out.mapped[0.3]], ['Agersnap-Zidar -0.4', out.mapped[0.4]], ['Agersnap-Zidar -0.5', out.mapped[0.5]]]) {
    const r = run(label, g, extra); r.dY35 = +(r.y35 - base.y35).toFixed(1); out.runs.push(r);
  }
}
writeFileSync('scripts/output/redteam-gains-response.json', JSON.stringify(out, null, 2));
console.log(out.t0.toFixed(4), out.t1.toFixed(4), out.mapped);
for (const r of out.runs) console.log(r.growthCase, r.label, r.g, r.etiTop, r.deferredShare, r.y35, r.peak, r.dY35 ?? 0);


// Postponed balance inputs (3.9): return and realization rate.
// Return: the postponed balance is unsold shares, so it grows with share prices; payouts are taxed yearly. The
// engine holds enterprise value at a fixed multiple of GDP, so prices grow with nominal GDP (engine path below).
// Realization: sales of holdings plus deaths and gifts (carryover basis taxes the gain at death).
//   Sales: 4.7's top-1% realized corporate-stock gains are 1.28% of holdings a year (IRS SOI 2013-15 over Fed DFA);
//   if 50-70% of a sold holding's value is gain, 1.8-2.6% of holdings are sold a year [D].
//   Deaths: 0.9-2.8% a year at ages 60-75 (CDC 2023 life table, AGE_QX in src/lib/age-profile.js) [S].
//   Together about 3-5% a year; the engine uses 5%.
const F2 = F; const rows0 = F2.runFiscalSimulation(P, 35).rows;
const g = rows0.slice(1).map((r, i) => r.nominalGdp / rows0[i].nominalGdp - 1);
out.nominalGdpGrowth = { y2to10: +(g.slice(0, 9).reduce((a, v) => a + v, 0) / 9).toFixed(4), y11to35: +(g.slice(9).reduce((a, v) => a + v, 0) / g.slice(9).length).toFixed(4) };
const { AGE_QX } = await (await import('vite')).createServer({ root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } }).then((v) => v.ssrLoadModule('/src/lib/age-profile.js'));
out.qx60to75 = [AGE_QX[60], AGE_QX[70], AGE_QX[75]];
out.postponedRuns = [];
for (const [label, extra] of [['return 6.2%', { deferredReturn: 0.062 }], ['realize 3%', { deferredRealizeRate: 0.03 }], ['realize 4%', { deferredRealizeRate: 0.04 }], ['return 6.2%, realize 4%', { deferredReturn: 0.062, deferredRealizeRate: 0.04 }]]) {
  const rows = F.runFiscalSimulation({ ...P, ...extra }, 35).rows;
  out.postponedRuns.push({ label, y35: rows[34].debtToGdp, dY35: +(rows[34].debtToGdp - out.runs[0].y35).toFixed(1) });
}
writeFileSync('scripts/output/redteam-gains-response.json', JSON.stringify(out, null, 2));
console.log(out.nominalGdpGrowth, out.qx60to75, out.postponedRuns);
// All sourced 3.9 values together: gains response from Agersnap-Zidar -0.4, return at the engine's nominal GDP
// growth, realization 4% a year.
{
  const b = blend(out.mapped[0.4]);
  out.combined = [];
  for (const gc of ['central', 'low']) {
    const base = F.runFiscalSimulation({ ...P, growthCase: gc }, 35).rows[34].debtToGdp;
    const rows = F.runFiscalSimulation({ ...P, growthCase: gc, incomeTaxEtiTop: b.etiTop, deferredIncomeShare: b.deferredShare, deferredReturn: 0.062, deferredRealizeRate: 0.04 }, 35).rows;
    out.combined.push({ growthCase: gc, y35: rows[34].debtToGdp, dY35: +(rows[34].debtToGdp - base).toFixed(1), peak: +Math.max(...rows.map((r) => r.debtToGdp)).toFixed(1) });
  }
  writeFileSync('scripts/output/redteam-gains-response.json', JSON.stringify(out, null, 2));
  console.log('combined', out.combined);
}
process.exit(0);
