// Cap on the Accord's combined marginal rate at the peer-country maximum, by where the rate starts
// (decided 2026-12-03). Peers: Denmark, France, Austria, Belgium, Japan, Sweden, Portugal, the
// Netherlands. Rates are all-in personal income tax (central + sub-central) plus employee social
// security contributions, single worker, 2025 (OECD Tax Database, "Personal income tax - top
// statutory and marginal tax rate" and Taxing Wages marginal rates at 67/100/133/167% of the
// average wage) [S]. docs/health-research/2026-12-03-medicare-rmd-oecd.md, section 3.
import { accordMarginalRate } from '@/lib/income-tax';

// [multiple of average wage, rate] points per country; the top rate holds from its threshold up.
const PEERS = {
  Denmark:     { pts: [[0.67, 0.3815], [1.0, 0.4169], [1.33, 0.559], [1.67, 0.559]], top: [1.24, 0.559] },
  France:      { pts: [[0.67, 0.3263], [1.0, 0.4298], [1.33, 0.4221], [1.67, 0.4221]], top: [12.94, 0.5557] },
  Austria:     { pts: [[0.67, 0.4508], [1.0, 0.4673], [1.33, 0.4673], [1.67, 0.42]], top: [17.44, 0.55] },
  Belgium:     { pts: [[0.67, 0.5546], [1.0, 0.5546], [1.33, 0.5891], [1.67, 0.5891]], top: [1.03, 0.6004] },
  Japan:       { pts: [[0.67, 0.2456], [1.0, 0.279], [1.33, 0.3761], [1.67, 0.3428]], top: [7.67, 0.5619] },
  Sweden:      { pts: [[0.67, 0.2596], [1.0, 0.3241], [1.33, 0.5241], [1.67, 0.5241]], top: [1.15, 0.5241] },
  Portugal:    { pts: [[0.67, 0.27], [1.0, 0.354], [1.33, 0.424], [1.67, 0.459]], top: [11.58, 0.5817] },
  Netherlands: { pts: [[0.67, 0.4721], [1.0, 0.4721], [1.33, 0.5254], [1.67, 0.5254]], top: [1.17, 0.5254] },
};
// OECD US average wage, 2024 (the BRACKETS snapshot year): $70,695 [S].
export const US_AVERAGE_WAGE_2024 = 70_695;
// Highest known rate a country charges at multiple m: its top rate from the threshold up; below it,
// the highest Taxing Wages point at or below m (rates between published points are not assumed
// higher than the last one published).
function countryRate({ pts, top }, m) {
  if (m >= top[0]) return top[1];
  const known = pts.filter(([x]) => x <= m + 1e-9).map(([, r]) => r);
  return known.length ? Math.max(...known) : pts[0][1];
}
export const peerCapAt = m => Math.max(...Object.values(PEERS).map(c => countryRate(c, m)));
// Average US state and local top rate on the Accord side (Diamond and Saez 2011, n. 3), as in the
// optimizer's combined-rate test.
const STATE_RATE = 0.0586;
// Worst breach of the cap over incomes from 0.5 to 50 times the average wage: the Accord's income
// tax marginal rate + the health contribution + Social Security (6.2% employee share below the
// per-worker cap, the full 12.4% above it, which carries no employer share) + state.
export function peerCapBreach(sched, healthRate, ssCap = 168_600) {
  let worst = -Infinity;
  for (let i = 0; i <= 80; i++) {
    const m = 0.5 * Math.pow(100, i / 80);
    const inc = m * US_AVERAGE_WAGE_2024;
    const combined = accordMarginalRate(inc, 0, sched) + healthRate + (inc > ssCap ? 0.124 : 0.062) + STATE_RATE;
    worst = Math.max(worst, combined - peerCapAt(m));
  }
  return worst;
}
