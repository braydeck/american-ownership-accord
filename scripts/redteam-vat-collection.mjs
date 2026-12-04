// Red team (2026-11-30): can the federal government collect the Year-1 VAT the engine assumes?
// Runs the engine in memory with alternative VAT start dates and compliance paths. Engine files are
// not edited. Writes scripts/output/redteam-vat-collection.json.
//
// Evidence behind the variants:
//   Lead time. Treasury (1984), Tax Reform for Fairness, Simplicity, and Economic Growth, Vol. 3,
//   ch. 1 p. 1 and ch. 9 p. 124: the IRS "would need at least 18 months after enactment before it
//   could begin to administer a value-added tax"; 20,000 added staff. GAO/GGD-93-78 (1993): "from 18
//   to 24 months optimally". GAO-08-566 (2008): Australia, Canada and New Zealand "took 15 to 24
//   months to implement the VAT".
//   Compliance ramp. OECD Revenue Statistics (SDMX DF_RSOECD, tax 5111, % of GDP): Australia GST
//   3.37 (FY2000-01), 3.62, 3.89, 3.91 (FY2003-04); New Zealand GST 5.85 (FY1987), 6.19 (FY1988) at an
//   unchanged rate. First full year = 86% to 95% of the later level; the engine's Year 1 is 83%
//   (0.75 / 0.90), so the engine's ramp is at least as slow as these precedents.
//   Steady state. EU VAT compliance gap 2023 9.5% of liability (EC, VAT Gap in Europe, report 2025);
//   UK 12.4% to 16.1% in 2002-07 (GAO-08-566). The 0.86 stress case uses the UK range midpoint.
//
// Variants (all at normal growth, site defaults):
//   base             engine as is: VAT from Year 1 at 0.75 compliance, +2.5 points a year to 0.90.
//   lag18_prebateDay1 VAT and FAT start 18 months after enactment (none in Year 1, half of Year 2),
//                    compliance path starts at the VAT's start; prebate still paid from Year 1.
//   lag18_together   same VAT/FAT start, and the prebate starts with the VAT (none in Year 1, half in
//                    Year 2), with the programs it replaces (SNAP, EITC, CTC, TANF, WIC) running
//                    until it starts.
//   steady86         VAT from Year 1, path capped at 0.86 instead of 0.90.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const ANCHORS = [
  ['const vatCompliance = Math.min(0.75 + 0.025 * (yr - 1), 0.90);',
   'const vatCompliance = globalThis.__RT_VAT.compliance(yr);'],
  ["const fatRev = p.fatOn ? nominalGdp * FINANCE_VA_GDP * p.vatRate * FAT_HOUSEHOLD_SHARE * el('vat') : 0;",
   "const fatRev = (p.fatOn ? nominalGdp * FINANCE_VA_GDP * p.vatRate * FAT_HOUSEHOLD_SHARE * el('vat') : 0) * globalThis.__RT_VAT.start(yr);"],
  ['const vatGross = nominalGdp * vatBase(p) * p.vatRate * vatCompliance * el(\'vat\');',
   'const vatGross = nominalGdp * vatBase(p) * p.vatRate * vatCompliance * el(\'vat\') * globalThis.__RT_VAT.start(yr);'],
  ['const prebateSpend = p.prebatePerCapita * prebateRealMult * pop * priceLevel;',
   'const prebateSpend = p.prebatePerCapita * prebateRealMult * pop * priceLevel * globalThis.__RT_VAT.prebate(yr);'],
  ['const baselineShare = cbo.noninterest - dissolvedProgramsFrac(yr) +',
   'const baselineShare = cbo.noninterest - dissolvedProgramsFrac(yr) * globalThis.__RT_VAT.prebate(yr) +'],
];

const pathFrom = (startYr, cap = 0.90) => (yr) => Math.min(0.75 + 0.025 * Math.max(0, yr - startYr), cap);
const startShare = (yr) => (yr <= 1 ? 0 : yr === 2 ? 0.5 : 1);
const one = () => 1;

const VARIANTS = {
  base: { compliance: pathFrom(1), start: one, prebate: one },
  lag18_prebateDay1: { compliance: pathFrom(2), start: startShare, prebate: one },
  lag18_together: { compliance: pathFrom(2), start: startShare, prebate: startShare },
  steady86: { compliance: pathFrom(1, 0.86), start: one, prebate: one },
};

async function runEngine(variant, years = 35) {
  globalThis.__RT_VAT = variant;
  const s = await createServer({
    root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
    optimizeDeps: { noDiscovery: true, entries: [] },
    plugins: [{ name: 'vat-collection', transform(code, id) {
      if (!id.endsWith('/src/lib/fiscal-engine.js')) return;
      for (const [a, b] of ANCHORS) { if (!code.includes(a)) throw new Error(`anchor not found: ${a}`); code = code.replace(a, b); }
      return code;
    } }],
  });
  const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
  const p = { ...F.BASE_PARAMS };
  const rows = F.runFiscalSimulation(p, years).rows;
  const meta = { vatBase: +F.vatBase(p).toFixed(4), publicHealthPce: +F.publicHealthPce(p).toFixed(4), vatRate: p.vatRate };
  await s.close();
  return { rows, meta };
}

const pctGdp = (r, k) => +(r[k] / r.nominalGdp * 100).toFixed(2);
// US final consumption expenditure (SNA P3) = PCE $20,870.2B + government consumption $4,256.5B over
// GDP $30,861.3B, 2025 (BEA via FRED PCECA, A955RC1A027NBEA, GDPA). OECD VRR = VAT / ((FCE - VAT) x rate);
// the engine's GDP excludes the VAT, so FCE - VAT is taken as 0.814 x engine GDP.
const FCE_GDP = (20870.150 + 4256.471) / 30861.292;

function summarize({ rows, meta }) {
  const r1 = rows[0];
  const health = ['healthContribution', 'healthWageRev', 'healthClawback', 'healthEmployerTransition'];
  const newSystems = ['vatGross', 'fatRev', 'lvtRev', 'carbonRev', 'stableTaxRev'];
  const sum = (r, ks) => +ks.reduce((a, k) => a + pctGdp(r, k), 0).toFixed(2);
  const vrr = (r, withFat) => +(((r.vatGross + (withFat ? r.fatRev : 0)) / r.nominalGdp) / (meta.vatRate * FCE_GDP)).toFixed(3);
  return {
    year1: {
      totalRevPctGdp: pctGdp(r1, 'totalRev'),
      currentLawRevPctGdp: +(r1.clRev / r1.clNominalGdp * 100).toFixed(2),
      healthMoneyPctGdp: sum(r1, health),
      newSystemsPctGdp: sum(r1, newSystems),
      byLine: Object.fromEntries([...newSystems, ...health, 'incomeTax', 'capGainsTax', 'payrollFix', 'payrollTax', 'otherTax', 'realizationRev', 'prebateSpend'].map((k) => [k, pctGdp(r1, k)])),
    },
    vatPctGdp: Object.fromEntries([1, 2, 3, 7, 10, 35].map((y) => [`y${y}`, pctGdp(rows[y - 1], 'vatGross')])),
    vrrVatOnly: { y1: vrr(rows[0], false), y10: vrr(rows[9], false) },
    vrrWithFat: { y1: vrr(rows[0], true), y10: vrr(rows[9], true) },
    debtToGdp: Object.fromEntries([1, 2, 3, 5, 10, 30, 35].map((y) => [`y${y}`, rows[y - 1].debtToGdp])),
    peak1to35: Math.max(...rows.slice(0, 35).map((x) => x.debtToGdp)),
    peakYear: rows.slice(0, 35).reduce((b, x) => (x.debtToGdp > b.debtToGdp ? x : b)).year,
    meta,
  };
}

const out = { generated: new Date().toISOString().slice(0, 10), fceGdp: +FCE_GDP.toFixed(4), variants: {} };
for (const [name, v] of Object.entries(VARIANTS)) out.variants[name] = summarize(await runEngine(v));
const b = out.variants.base;
for (const [name, v] of Object.entries(out.variants)) {
  v.deltaVsBase = Object.fromEntries(['y10', 'y30', 'y35'].map((k) => [k, +(v.debtToGdp[k] - b.debtToGdp[k]).toFixed(1)]));
  v.deltaVsBase.peak = +(v.peak1to35 - b.peak1to35).toFixed(1);
}
writeFileSync('scripts/output/redteam-vat-collection.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
