// Noninterest outlays' response to a GDP-level shock, from CBO's rules of thumb (card 6; src/lib/macro/
// inputs.js NONINTEREST_OUTLAY_GDP_ELASTICITY). Writes scripts/measures/data/cbo-rules-of-thumb.json.
// Source: CBO, How Changes in Economic Conditions Might Affect the Federal Budget: 2026 to 2036
// (April 2026, publication 62257), scripts/measures/data/62257-Rules-of-Thumb.pdf (gitignored;
// downloaded through a browser, cbo.gov refuses scripts; URL and hash in data/cbo-sources.json).
//   Table 1 (p. 4): slower productivity growth (0.1 percentage point a year) lowers the level of real
//     and nominal GDP by 1.3% in 2036.
//   Table 2 (p. 7), same scenario: revenues -$122B in 2036 and -$614B over 2027-2036; mandatory
//     outlays -$11B in 2036 and -$51B over 2027-2036; no discretionary line (discretionary funding
//     follows prices and wages in CBO's baseline, p. 11). Text, pp. 6-7: Medicare, Medicaid,
//     unemployment insurance and Social Security -$57B, refundable credits +$5B.
// CBO's 2036 noninterest outlays and revenues as shares of GDP: Budget and Economic Outlook 2026-2036,
// Table 1-1 (src/lib/cbo-baseline.js CBO_FISCAL); 2036 GDP: FY2026 GDP grown by CBO's real growth and
// GDP price inflation (cbo-baseline.js cboEcon), the method top-end.js uses.
// Elasticity = (outlay change / 2036 outlays) / (GDP change / GDP). Needs pdftotext (poppler).
// Run: node scripts/measures/cbo-rules-of-thumb.mjs. No randomness.
import { execFileSync } from 'node:child_process';
import { writeFileSync, existsSync } from 'node:fs';
import { CBO_GDP_FY2026, CBO_FISCAL, cboEcon } from '../../src/lib/cbo-baseline.js';

const PDF = 'scripts/measures/data/62257-Rules-of-Thumb.pdf';
if (!existsSync(PDF)) throw new Error(`${PDF} missing: download it from https://www.cbo.gov/publication/62257 in a browser`);
const page = n => execFileSync('pdftotext', ['-layout', '-f', String(n), '-l', String(n), PDF, '-']).toString();
const nums = line => line.trim().split(/\s+/).filter(t => /^-?\d+(\.\d+)?$|^\*$/.test(t)).map(t => (t === '*' ? 0 : +t));

// Table 1, p. 4: the slower-productivity row (real GDP, nominal GDP, labor force, 10-year rate, prices, ECI).
const t1 = page(4).split('\n').find(l => /^\s*Slower productivity growth/.test(l));
const [realGdp2036, nominalGdp2036] = nums(t1);
// Table 2, p. 7: the first block (productivity). Columns 2026..2036, then 2027-2031 and 2027-2036 totals.
const p7 = page(7).split('\n');
const start = p7.findIndex(l => /Productivity growth is 0\.1 percentage point slower/.test(l));
const block = p7.slice(start, start + 12);
const row = re => nums(block.find(l => re.test(l)));
const rev = row(/^\s*Changes in revenues/), mand = row(/^\s*Mandatory/), total = row(/Total change in outlays/);
if (rev.length !== 13 || mand.length !== 13) throw new Error('Table 2 parse failed');
const at = (r, label) => ({ y2036: r[10], total2027_2036: r[12], label });

let gdp = CBO_GDP_FY2026;
for (let fy = 2027; fy <= 2036; fy++) { const e = cboEcon(fy); gdp *= (1 + e.realGrowth) * (1 + e.inflation); }
const fy2036 = CBO_FISCAL.find(r => r[0] === 2036);
const outlays2036 = fy2036[2] / 100 * gdp, revenues2036 = fy2036[1] / 100 * gdp;
const gdpChange = nominalGdp2036 / 100;
const outlayElasticity = (mand[10] * 1e9 / outlays2036) / gdpChange;
const revenueElasticity = (rev[10] * 1e9 / revenues2036) / gdpChange;
const out = {
  source: 'CBO publication 62257 (April 2026), Table 1 p. 4 and Table 2 p. 7, slower productivity growth scenario; 2036 shares from CBO Table 1-1 (cbo-baseline.js)',
  table1: { realGdpLevel2036Pct: realGdp2036, nominalGdpLevel2036Pct: nominalGdp2036 },
  table2: { revenues: at(rev, '$B'), mandatoryOutlays: at(mand, '$B'), totalOutlaysInclNetInterest: at(total, '$B'), discretionary: 'no line (unchanged)' },
  cbo2036: { nominalGdpB: +(gdp / 1e9).toFixed(1), noninterestOutlaysPctGdp: fy2036[2], revenuesPctGdp: fy2036[1],
    noninterestOutlaysB: +(outlays2036 / 1e9).toFixed(1), revenuesB: +(revenues2036 / 1e9).toFixed(1) },
  derived: {
    noninterestOverRevenueChange2027_2036: +(mand[12] / rev[12]).toFixed(4),
    noninterestOverRevenueChange2036: +(mand[10] / rev[10]).toFixed(4),
    noninterestOutlayElasticity2036: +outlayElasticity.toFixed(4),
    revenueElasticity2036: +revenueElasticity.toFixed(4),
    arithmetic: `(${mand[10]}B / ${(outlays2036 / 1e9).toFixed(0)}B) / (${nominalGdp2036}%) = ${outlayElasticity.toFixed(4)}; revenue check (${rev[10]}B / ${(revenues2036 / 1e9).toFixed(0)}B) / (${nominalGdp2036}%) = ${revenueElasticity.toFixed(4)}`,
    rounding: 'Table 1 rounds the GDP change to 0.1 point and Table 2 rounds to $1B: 1.25-1.35% and $10.5-11.5B give 0.083-0.098',
  },
  used: { NONINTEREST_OUTLAY_GDP_ELASTICITY: +outlayElasticity.toFixed(3), note: 'a 1% lower GDP level lowers rigid noninterest spending 0.09%; the 10-year horizon response, held over the 75 draw years' },
};
writeFileSync('scripts/measures/data/cbo-rules-of-thumb.json', JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 2));
