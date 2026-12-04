// Red team, FINDINGS 3.4 (ruled 2026-11-29: source the health cost factor before the retune).
// Sources healthImmigrantAgeFactor (health.js:166, [U] = 1) and IMMIGRANT_UNDER_65
// (fiscal-engine.js:463, [U] = 0.9) from the age of new permanent residents and health spending by age.
//   Ages at arrival: DHS OHSS Yearbook of Immigration Statistics FY2023, Table 8, persons obtaining
//     LPR status by age, total 1,172,910 (ohss.dhs.gov/topics/immigration/yearbook/2023/table8) [S].
//     Each five-year bin is spread evenly over its single years [U].
//   Spending by age: CMS Office of the Actuary, Personal Health Care Spending by Age and Sex, 2020
//     (Age20 tables 3-27-24.xlsx): Table 7 per capita 0-18 $4,217, 19-44 $6,669, 45-64 $12,577;
//     Table 1 totals ($M) 324,242 / 759,960 / 1,039,838, so population = total / per capita [S].
// Each year's arrivals (the engine's default floor path) enter with the FY2023 age mix and age one year
// a year. No deaths or departures before 65 [U]. Per-person cost at the same age is the US average:
// no healthy-immigrant discount, since the Health Fund covers everyone on the same terms [U].
// Writes scripts/output/redteam-health-age-factor.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
const server = await createServer({ root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const rows = F.runFiscalSimulation({ ...F.BASE_PARAMS }, 35).rows;
await server.close();

const LPR = [[0, 0, 3420], [1, 4, 27610], [5, 9, 55940], [10, 14, 67850], [15, 19, 70230], [20, 24, 90500], [25, 29, 120800],
  [30, 34, 142120], [35, 39, 122850], [40, 44, 103210], [45, 49, 90580], [50, 54, 78780], [55, 59, 63560], [60, 64, 50960],
  [65, 74, 62420], [75, 84, 22090]];
const arrAge = new Array(100).fill(0);
for (const [a, b, n] of LPR) for (let x = a; x <= b; x++) arrAge[x] += n / (b - a + 1);
const tot = arrAge.reduce((s, v) => s + v, 0);
const CMS = { '0-18': { pc: 4217, total: 324242 }, '19-44': { pc: 6669, total: 759960 }, '45-64': { pc: 12577, total: 1039838 } };
const pcAt = age => age <= 18 ? CMS['0-18'].pc : age <= 44 ? CMS['19-44'].pc : CMS['45-64'].pc;
const usPop = Object.values(CMS).reduce((s, g) => s + g.total / g.pc, 0);
const usUnder65Pc = Object.values(CMS).reduce((s, g) => s + g.total, 0) / usPop; // $ per person under 65, 2020

const stock = rows.map(r => r.extraImmigrantsM);
const arrivals = stock.map((v, i) => v - (i ? stock[i - 1] : 0));
const byYear = stock.map((_, i) => {
  let under65 = 0, all = 0, cost = 0;
  for (let k = 0; k <= i; k++) {
    const t = i - k; // years since arrival
    for (let a = 0; a < 100; a++) {
      const n = arrivals[k] * arrAge[a] / tot, age = a + t;
      all += n;
      if (age < 65) { under65 += n; cost += n * pcAt(age); }
    }
  }
  return { year: i + 1, under65Share: +(under65 / all).toFixed(3), ageFactor: +(cost / under65 / usUnder65Pc).toFixed(3) };
});
const avg = k => +(byYear.reduce((s, r) => s + r[k], 0) / byYear.length).toFixed(3);
const out = { generated: new Date().toISOString().slice(0, 10), usUnder65PerCapita2020: Math.round(usUnder65Pc),
  atArrival: byYear[0], year10: byYear[9], year20: byYear[19], year35: byYear[34], avgY1to35: { under65Share: avg('under65Share'), ageFactor: avg('ageFactor') }, byYear };
writeFileSync('scripts/output/redteam-health-age-factor.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify({ ...out, byYear: undefined }, null, 1));
