// Red team, FINDINGS 3.9 (2026-11-30): with the top earners' response applied to income, how Year-35 debt
// moves with the top income-tax rate (incomeTaxHigh), holding everything else at the working-tree defaults.
// At an elasticity of 0.25 the default 61.12% top rate sits above the revenue peak, so a fixed-rate run
// overstates what a retune would face. Same in-memory transform as scripts/redteam-eti-review.mjs.
// Writes scripts/output/redteam-eti-toprate.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const ENGINE_LINE = 'raw += r; perFiler += r * f; ssPerFiler += SS_RATE * ssBase * f; healthPerFiler += healthRate * healthBase * f;';
const INCOME_LINE = 'raw += r; if (globalThis.__RT_INCOME && agi > floor) { const z = agi * f; perFiler += accordScheduleTax(z, sd, sched); '
  + 'ssPerFiler += SS_RATE * (ssUncapOn ? ssAboveCapBase(z, b.jFrac) : 0); healthPerFiler += healthRate * Math.max(0, z - healthExempt); } '
  + 'else { perFiler += r * f; ssPerFiler += SS_RATE * ssBase * f; healthPerFiler += healthRate * healthBase * f; }';
const F_LINE = 'const f = Math.pow(Math.max(0.05, 1 - m) / Math.max(0.05, 1 - mc), agi > floor ? etiTop : etiMid);';
const F_WEDGE = 'const cw = globalThis.__RT_COMMON && agi > floor ? globalThis.__RT_COMMON : 0; '
  + 'const f = Math.pow(Math.max(0.01, 1 - m - cw) / Math.max(0.05, 1 - mc - cw), agi > floor ? etiTop : etiMid);';

const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'eti-income-form', transform(code, id) {
    if (!id.endsWith('/src/lib/income-tax.js')) return;
    if (!code.includes(ENGINE_LINE) || !code.includes(F_LINE)) throw new Error('anchor not found in income-tax.js');
    return code.replace(ENGINE_LINE, INCOME_LINE).replace(F_LINE, F_WEDGE);
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const IT = await s.ssrLoadModule('/src/lib/income-tax.js');
const P = F.BASE_PARAMS;

const out = {};
for (const eti of [0.15, 0.25]) for (const top of [0.40, 0.45, 0.50, 0.55, 0.6112]) {
  globalThis.__RT_INCOME = true; globalThis.__RT_COMMON = 0;
  const rows = F.runFiscalSimulation({ ...P, incomeTaxEtiTop: eti, incomeTaxHigh: top }, 35).rows;
  globalThis.__RT_INCOME = false;
  out[`eti${eti}_top${top}`] = { y10: rows[9].debtToGdp, y25: rows[24].debtToGdp, y30: rows[29].debtToGdp, y35: rows[34].debtToGdp, peak: Math.max(...rows.map((x) => x.debtToGdp)) };
}
await s.close();
writeFileSync('scripts/output/redteam-eti-toprate.json', JSON.stringify(out, null, 2));
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(18), JSON.stringify(v));
