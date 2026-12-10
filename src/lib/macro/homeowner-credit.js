// Homeowner credit (ruled card 1, 2026-12-09; DECISIONS.md, 2026-12-09 top-end rulings entry). Runs
// in fiscal-engine.js under the macro core only (params.macroCoreOn and params.homeownerCreditOn).
//
// Rule as ruled: owners of a primary home at enactment get a personal credit equal to their Year-1
// land-tax loss (the capitalized fall in their home's land value), net of the existing land-tax
// credit's gain, up to $50,000. Each year it pays 60% of that owner's land-tax bill until the balance
// is used. It belongs to the owner: it carries to the next home bought and to a surviving spouse. An
// owner aged 65 or over who sells and does not buy again receives the remaining balance in cash on
// the schedule it would have been used, 60% of the last bill each year. Otherwise it lapses 3 years
// after a sale with no new purchase, or at death with no spouse. An owner under water after the land
// loss applies balance to mortgage principal at enactment, up to zero equity (Brayden, 2026-12-09;
// householdCredits below). The loss-share form ('lossShare') is the design the search sets.
//
// Owners at enactment: SCF 2025 owner households (HOUSES > 0) benchmarked to the DFA, collapsed into
// cells (homeowner-credit-cells.json, scripts/measures/homeowner-credit-cells.mjs): head age at Year 0
// in 5-year bands, couple (two adults) or single, home value bin, persona of the household's income
// rank. Each cell carries its households (w), its mean share of SCF owner-occupied home value (th)
// and the household layer's ratio of the land loss net of the existing credit to the gross loss (k).
// A household's Year-1 loss is th x k x the engine's Year-1 owner-occupied land loss over the
// population index, and its bill th x the owner-occupied land tax over the population index, the
// household layer's convention (household-model.js homeLandLoss, household-report.mjs nwParts).
// The balance is a fixed dollar amount set in Year 1 (not indexed) [U]. Balances are set per SCF owner
// household (CELLS.households) and the households of a cell are followed in sub-cells by balance
// (creditInit).
//
// Each cell is followed as expected values (shares of its households) by head age a = Year-0 age + t:
//   death: CDC 2023 life table qx (age-profile.js AGE_QX), both spouses the head's age [U]; a couple
//     loses one spouse with 2q(1-q) and both with q^2; a single owner dies with q.
//   sale: the AHS 2023 sale rate by age; a seller buys again with the AHS share by age and keeps the
//     credit (the next home's bill is taken equal to the last one's [U]); one who does not buy again
//     enters the cash payout if 65 or over, and otherwise loses the balance (lapse at sale: no
//     purchase within the 3-year window is counted beyond the AHS share [U], and no credit is used
//     while renting, so the lapse 3 years on has the same budget effect as one at sale).
//   cash payout: remaining balances and yearly payouts (60% of the last bill) of a cell's 65+ sellers
//     are pooled (couple and single pools) and paid at the pool's yearly rate until the pool is
//     used [U: pooling lets earlier and later sellers' payouts end together]; it ends at death with
//     no spouse.
// Order within a year: the year's bill is paid (credit first), payouts are made, then deaths and sales.
import { AGE_QX } from '@/lib/age-profile';
import CELLS from '@/lib/macro/homeowner-credit-cells.json';

export const HOMEOWNER_CREDIT = { cap: 50_000, billShare: 0.6, cashAge: 65, lapseYears: 3 };

// AHS 2023 national PUF v1.1: owners' yearly sale rate (householder moved in 2022 from a home the
// household owned, over owner households) and the share of those sellers who own the new home, by
// householder age at the 2023 interview (scripts/measures/owner-mobility.py; data/owner-mobility.json,
// standard errors and sample sizes there) [S/D]. It misses owners who stop being householders
// (joining another household, entering care) [U].
export const OWNER_SALE_BY_AGE = [
  // [first age, sale rate, share buying again]
  [0, 0.06205, 0.5384], [35, 0.04729, 0.7522], [45, 0.03786, 0.6473], [55, 0.03203, 0.7952], [65, 0.02539, 0.7756], [75, 0.02105, 0.7016], [85, 0.02369, 0.2047],
];
export const saleRateAt = a => { const [, sale, again] = bandOf(a); return { sale, again }; };
const bandOf = a => { let r = OWNER_SALE_BY_AGE[0]; for (const b of OWNER_SALE_BY_AGE) if (a >= b[0]) r = b; return r; };
const qx = a => AGE_QX[Math.min(AGE_QX.length - 1, Math.max(0, Math.round(a)))];
export const qxAt = qx;

// Cell key shared with the cells script and the household report: Year-0 head age band, couple,
// home value bin (log steps of 0.15), persona.
export const CREDIT_HOME_BIN = 0.15;
export const creditCellKey = (age, adults, houses, k) =>
  `${Math.min(19, Math.floor(Math.min(99, Math.max(18, age)) / 5))}|${adults >= 2 ? 1 : 0}|${Math.floor(Math.log(houses) / CREDIT_HOME_BIN)}|${k}`;
export const CREDIT_CELLS = CELLS;

// Who gets the credit and how much (p.homeownerCreditTarget). Balances are set per SCF owner household
// (CELLS.households: [cell index, households, share of SCF owner-occupied home value (th), home value,
// primary-residence mortgage and home-equity debt (SCF MRTHEL), SCF income, net worth], Year-0 $
// benchmarked to the DFA), from the household's own Year-1 land loss L = th x k x the engine's loss
// over the population index (nominal $, net of the existing land-tax credit's gain):
//   'all' (default, as ruled 2026-12-09): min(cap, L);
//   'lossShare' (Brayden, 2026-12-09, "homeowner credit design"): min(cap, s x max(0, L - kE x E0)) x
//     phase(income), E0 = home value less mortgage at enactment, phase = 1 at or below the phase-out
//     start, 0 at or above its end, linear between (SCF income, Year-0 $). Settings
//     p.homeownerCreditLossShare (s), p.homeownerCreditEquityThreshold (kE), p.homeownerCreditCap (cap),
//     p.homeownerCreditPhaseStart / p.homeownerCreditPhaseEnd; no defaults (the search sets them).
//     Inputs are the ones an agency observes (assessment roll, Form 1098, returns); no wealth test.
//   sizing variants of 2026-12-09 by Year-0 net worth (not administrable, kept for comparison):
//     'bottom80' below the P80 wealth line only; 'phaseP80P90' linear from the P80 to the P90 line;
//     'nwCap' also at most p.homeownerCreditNwCapShare (0.25) of Year-0 net worth.
// Principal paydown (Brayden, 2026-12-09; p.homeownerCreditPrincipalOn, default on): an owner whose
// equity after the land loss is below zero applies balance to mortgage principal at enactment, up to
// the amount that restores zero equity (a lender values the house, not the credit). Home value and
// mortgage at enactment are the SCF values times homeIdx (the engine's Year-1 GDP per person index
// times its price level, the household layer's growth of home values and debt) [D]. The rest of the
// balance stays portable as before. The principal is a federal outlay in Year 1.
// Within a credit cell, households are grouped into sub-cells by the balance left after the principal
// (bins of cap / 40, at least $250), each followed on its own with its members' mean balance and home
// value share [D].
export const CREDIT_TARGETS = ['all', 'lossShare', 'bottom80', 'phaseP80P90', 'nwCap'];
export const CREDIT_NW_CAP_SHARE = 0.25;
export const creditTargetOf = p => p.homeownerCreditTarget ?? 'all';
export const CREDIT_HOUSEHOLDS = CELLS.households;
// Phase-out factor at Year-0 net worth nw (1 at or below the P80 line, 0 at or above the P90 line).
export const phaseFactor = (nw, lines) => Math.max(0, Math.min(1, (lines.p90 - nw) / (lines.p90 - lines.p80)));
const incomePhase = (inc, a, b) => inc <= a ? 1 : inc >= b ? 0 : (b - inc) / (b - a);
const LOSS_SHARE_KEYS = ['homeownerCreditLossShare', 'homeownerCreditEquityThreshold', 'homeownerCreditCap', 'homeownerCreditPhaseStart', 'homeownerCreditPhaseEnd'];
// One owner household's balance at enactment, before the principal paydown (nominal Year-1 $).
// L: its Year-1 land loss; e0: home value less mortgage at enactment (nominal); nw, income Year-0 $.
export function householdGrant(p, target, L, e0, nw, income, cap) {
  const lines = CELLS.targeting.wealthLines, m = Math.max(0, Math.min(cap, L));
  if (target === 'lossShare') {
    const s = p.homeownerCreditLossShare, kE = p.homeownerCreditEquityThreshold;
    return Math.min(cap, s * Math.max(0, L - kE * e0)) * incomePhase(income, p.homeownerCreditPhaseStart, p.homeownerCreditPhaseEnd);
  }
  if (target === 'bottom80') return nw < lines.p80 ? m : 0;
  if (target === 'phaseP80P90') return m * phaseFactor(nw, lines);
  if (target === 'nwCap') return Math.min(m, (p.homeownerCreditNwCapShare ?? CREDIT_NW_CAP_SHARE) * Math.max(0, nw));
  return m;
}
// Underwater relief (p.homeownerUnderwaterRelief, coordinator 2026-12-10; default false, not ruled): an
// owner household with SCF income at or below the P80 household income line (CELLS.incomeLines.p80, Year-0
// $) whose equity after the land loss is still below zero after the credit's principal paydown has the
// rest of the gap paid to its mortgage principal by the government at enactment, up to zero equity.
// The mortgage is the enactment-year balance (SCF MRTHEL times homeIdx), standing for the last Form
// 1098 before announcement, so a cash-out refinance after announcement cannot raise the relief. A
// federal outlay in Year 1, beside the principal paydown. Ruled yes by Brayden, 2026-12-10 (default
// on under the core). Target (p.homeownerUnderwaterTarget): 'zero' (default until ruled), equity
// restored to zero; 'sellingCost', equity restored to the selling cost of the home at its post-loss
// price (SELLING_COST_SHARE), so the owner can sell without bringing cash. Either way the relief
// restores at most the household's equity before the land loss [D: Claude's reading, the relief
// answers the land loss, not negative equity the owner already had].
export const SELLING_COST_SHARE = 0.0484; // buyer's + listing agent commission, Redfin 2025 Q3; lower bound (scripts/measures/data/selling-costs.json)
export const UNDERWATER_TARGETS = ['zero', 'sellingCost'];
// Every SCF owner household's balance, principal applied and balance left (nominal Year-1 $), in
// CELLS.households order; shared by creditInit and the household report.
export function householdCredits(p, lossPerTheta, homeIdx) {
  const target = creditTargetOf(p);
  if (!CREDIT_TARGETS.includes(target)) throw new Error(`homeownerCreditTarget ${target}: one of ${CREDIT_TARGETS.join(', ')}`);
  if (target === 'lossShare') for (const k of LOSS_SHARE_KEYS) if (!Number.isFinite(p[k])) throw new Error(`homeownerCreditTarget 'lossShare' needs ${k} (no default)`);
  const cap = p.homeownerCreditCap ?? HOMEOWNER_CREDIT.cap, principalOn = p.homeownerCreditPrincipalOn !== false;
  const reliefOn = !!p.homeownerUnderwaterRelief, p80 = CELLS.incomeLines.p80, uwTarget = p.homeownerUnderwaterTarget ?? 'zero';
  if (!UNDERWATER_TARGETS.includes(uwTarget)) throw new Error(`homeownerUnderwaterTarget ${uwTarget}: one of ${UNDERWATER_TARGETS.join(', ')}`);
  return CELLS.households.map(([ci, , th, houses, mort, income, nw]) => {
    const L = th * CELLS.cells[ci][5] * lossPerTheta, home = houses * homeIdx, debt = mort * homeIdx;
    const b0 = householdGrant(p, target, L, home - debt, nw, income, cap);
    const under = Math.max(0, debt - (home - L));
    const principal = principalOn ? Math.min(b0, under) : 0;
    const e0 = home - debt, e1 = e0 - L, goal = Math.min(e0, uwTarget === 'sellingCost' ? SELLING_COST_SHARE * Math.max(0, home - L) : 0);
    const relief = reliefOn && income <= p80 ? Math.max(0, goal - e1 - principal) : 0;
    return { L, home, debt, b0, principal, relief, b: b0 - principal, under };
  });
}

// lossPerTheta: Year-1 owner-occupied land loss over the population index (nominal $); homeIdx:
// nominal Year-1 $ per Year-0 $ of home value and mortgage; cap in Year-1 dollars.
export function creditInit(p, lossPerTheta, homeIdx) {
  const cap = p.homeownerCreditCap ?? HOMEOWNER_CREDIT.cap, target = creditTargetOf(p);
  const hh = householdCredits(p, lossPerTheta, homeIdx), bin = Math.max(250, cap / 40);
  const subs = new Map(), subOf = new Int32Array(hh.length);
  let granted = 0, principal = 0, principalOwners = 0, households = 0, under = 0, relief = 0, reliefOwners = 0;
  CELLS.households.forEach(([ci, w, th], i) => {
    const h = hh[i], key = `${ci}#${h.b > 0 ? Math.round(h.b / bin) : -1}`;
    let s = subs.get(key);
    if (!s) { s = { key, cell: ci, w: 0, wb: 0, wth: 0, idx: subs.size }; subs.set(key, s); }
    s.w += w; s.wb += w * h.b; s.wth += w * th; subOf[i] = s.idx;
    granted += w * h.b0; principal += w * h.principal; if (h.principal > 0) principalOwners += w; households += w; under += w * h.under;
    relief += w * h.relief; if (h.relief > 0) reliefOwners += w;
  });
  const cells = [...subs.values()].map(s => {
    const [ckey, a0, couple] = CELLS.cells[s.cell], b0 = s.wb / s.w;
    return { key: s.key, cell: s.cell, a0, couple, w: s.w, th: s.wth / s.w, k: CELLS.cells[s.cell][5], persona: ckey.split('|')[3], b0, b: b0, mC: couple, mS: 1 - couple, RC: 0, QC: 0, RS: 0, QS: 0 };
  });
  // Share of the owners' under-water gap at enactment left after the principal paydown: scales the
  // existing under-water relief (LVT deferral while under water and the cover of the shortfall at sale,
  // land-credit.js), whose paths were built without the paydown [D].
  const underwaterLeft = under > 0 ? Math.max(0, 1 - (principal + relief) / under) : 1;
  return { p, cap, target, lossPerTheta, homeIdx, cells, granted, principal, principalOwners, relief, reliefOwners, households, underwaterGap: under, underwaterLeft, householdCredits: hh, householdSubCell: subOf,
    hist: [], bills: [], paid: [], cum: { onBills: 0, cash: 0, lapsedSale: 0, lapsedDeath: 0, principal: 0, relief: 0 } };
}

// Exits during the owner's life for the expected realized loss (measure (b), Brayden 2026-12-10:
// death is not an exit for the owner; the heir's side flows through inheritance income):
//   sale to rent: AHS 2023 sales without buying again, by head age (OWNER_SALE_BY_AGE).
//   long-term care: a long nursing-home stay (over 100 days). Hurd, Michaud and Rohwedder (2017),
//     "Distribution of lifetime nursing home use and of out-of-pocket spending", PNAS 114(37):
//     9838-9842 (HRS 1998-2010; PMC5603996), p. 9840, text after Table 2: "We estimate that 27.0% of
//     individuals age 57 will have a long nursing home stay." The source gives the lifetime total,
//     not an entry rate by age; the yearly entry hazard is taken proportional to the CDC 2023 death
//     rate, h(a) = c x qx(a), with c set so that the lifetime chance of a first long stay from age
//     57 is 27.0% against the same life table [D: the age profile is Claude's construction]. A
//     single owner who enters care leaves owning at entry; in a couple the other spouse stays and
//     the household continues as a single owner [D]. Every single entrant is taken to sell during
//     life, though some die in the stay with the home unsold [D, overstates the exit].
//   downsizing: sellers who buy again (AHS 2023) with lower housing costs than in the previous home
//     (owner-mobility.json rebuyersCostsDecreased, the AHS's only measure of the move's direction)
//     give up a share p.ownerDownsizeLandShare of their land, the realized loss being on that share
//     only, and hold the rest after. No source for the share (the AHS has no previous-home value or
//     lot size; HRS and PSID need a registered login): no default, null counts no downsizing.
// The cohort's land is followed in expected units (1 at Year 0), so each exit carries the land then
// held. Returns, for t = 1..years, the land given up in year t per Year-0 household and unit of
// Year-0 land: { sale, care, downsize, death } (death reported only, for the old measure). Options:
// { care: false } and { downsizeLandShare } (default 0).
export const LONG_STAY_LIFETIME_FROM_57 = 0.27;
export const OWNER_DOWNSIZE_BY_AGE = [
  // [first age, share of sellers buying again whose housing costs decreased] (AHS 2023, owner-mobility.json)
  [0, 0.198], [35, 0.0718], [45, 0.1439], [55, 0.301], [65, 0.3575], [75, 0.2518], [85, 0.4155],
];
const downOf = a => { let r = OWNER_DOWNSIZE_BY_AGE[0]; for (const b of OWNER_DOWNSIZE_BY_AGE) if (a >= b[0]) r = b; return r[1]; };
// c in h(a) = c x qx(a): first long stay from 57 among survivors of each year's deaths, bisection.
export const CARE_HAZARD_SCALE = (() => {
  const life = c => { let S = 1, P = 0; for (let a = 57; a < AGE_QX.length; a++) { const q = qx(a), h = Math.min(1, c * q); P += S * (1 - q) * h; S *= (1 - q) * (1 - h); } return P; };
  let lo = 0, hi = 5; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (life(m) < LONG_STAY_LIFETIME_FROM_57) lo = m; else hi = m; }
  return (lo + hi) / 2;
})();
export const careHazard = a => Math.min(1, CARE_HAZARD_SCALE * qx(a));
const exitCache = new Map();
export function ownerExits(a0, couple, years, opts = {}) {
  const care = opts.care !== false, g = opts.downsizeLandShare ?? 0;
  const key = `${Math.round(a0)}|${couple}|${years}|${care}|${g}`;
  if (exitCache.has(key)) return exitCache.get(key);
  // mC, mS: shares of Year-0 households still owning as couples / singles; L: land per owning household.
  let mC = couple, mS = 1 - couple, L = 1;
  const death = new Float64Array(years + 1), sale = new Float64Array(years + 1), careX = new Float64Array(years + 1), down = new Float64Array(years + 1);
  for (let t = 1; t <= years; t++) {
    const a = Math.round(a0) + t, q = qx(a);
    death[t] = (mC * q * q + mS * q) * L;
    let nC = mC * (1 - q) * (1 - q), nS = mS * (1 - q) + mC * 2 * q * (1 - q);
    if (care) {
      const h = careHazard(a);
      careX[t] = (nS * h + nC * h * h) * L;
      [nC, nS] = [nC * (1 - h) * (1 - h), nS * (1 - h) + nC * 2 * h * (1 - h)];
    }
    const [, s, again] = bandOf(a), leave = s * (1 - again), dn = s * again * downOf(a) * g;
    sale[t] = (nC + nS) * leave * L;
    // Downsizers stay owners; the cohort's land per owning household falls by their share given up.
    down[t] = (nC + nS) * dn * L;
    mC = nC * (1 - leave); mS = nS * (1 - leave);
    L *= 1 - dn / (1 - leave);
  }
  const out = { death, sale, care: careX, downsize: down };
  exitCache.set(key, out);
  return out;
}

// Scheduled payout after an exit during life (p.homeownerCreditExitCash, ruled by Brayden 2026-12-10;
// default on under the core): the credit's schedule does not depend on ownership. While owning it offsets 60% of
// the land-tax bill; after a sale without buying again, at any age, the remaining balance is paid in
// cash on the same schedule (60% of the last bill each year) until used, and resumes as a bill offset
// on buying again (the payout pool carries the same yearly amount, so a later purchase does not change
// the flows). It removes the lapse at a sale; death with no spouse still ends it. Off: the earlier
// design, cash only to sellers 65 and over. Moves into care and downsizing are not followed in the
// cells: under either design a care entrant's balance keeps its schedule (cash at 65 and over, where
// nearly all long stays begin [D]), and a downsizer's next bill is taken equal to the last [U], which
// is the scheduled payout's flow on the land given up.
const cashAgeOf = p => p.homeownerCreditExitCash ? 0 : (p.homeownerCreditCashAge ?? HOMEOWNER_CREDIT.cashAge);

// One cell, one year at head age a with the cell's bill (nominal $ per Year-0 household that owns):
// the bill is paid (credit first), payouts are made, then deaths and sales. Mutates the cell; returns
// the year's pieces per Year-0 household of the cell (creditYear sums them in the original order).
function stepCell(c, a, bill, share, cashAge) {
  const own = c.mC + c.mS;
  const use = c.b > 0 ? Math.min(c.b, share * bill) : 0;
  c.b -= use;
  const payC = c.RC > 0 ? Math.min(c.RC, c.QC) : 0, payS = c.RS > 0 ? Math.min(c.RS, c.QS) : 0;
  c.RC -= payC; c.RS -= payS;
  if (c.RC <= 1e-9 * c.b0) { c.RC = 0; c.QC = 0; }
  if (c.RS <= 1e-9 * c.b0) { c.RS = 0; c.QS = 0; }
  // Deaths (end of year).
  const q = qx(a), both = q * q, one = 2 * q * (1 - q);
  const died = (c.mC * both + c.mS * q) * c.b + c.RC * both + c.RS * q;
  const mC = c.mC * (1 - q) * (1 - q), mS = c.mS * (1 - q) + c.mC * one;
  const RC = c.RC * (1 - q) * (1 - q), QC = c.QC * (1 - q) * (1 - q);
  const RS = c.RS * (1 - q) + c.RC * one, QS = c.QS * (1 - q) + c.QC * one;
  // Sales among survivors.
  const [, sale, again] = bandOf(a), leave = sale * (1 - again);
  let lapsedMass = 0, lapsedB = 0;
  if (a >= cashAge) {
    c.RC = RC + mC * leave * c.b; c.QC = QC + mC * leave * share * bill;
    c.RS = RS + mS * leave * c.b; c.QS = QS + mS * leave * share * bill;
  } else {
    lapsedMass = (mC + mS) * leave; lapsedB = c.b;
    c.RC = RC; c.QC = QC; c.RS = RS; c.QS = QS;
  }
  c.mC = mC * (1 - leave); c.mS = mS * (1 - leave);
  return { own, use, payC, payS, died, mSurv: mC + mS, leave, lapsedB, lapsed: a < cashAge };
}

// One year: billPerTheta is the owner-occupied land tax over the population index (nominal $).
// Returns the year's credit on bills, cash payouts, lapses and the outstanding balance (nominal $),
// with the credit on bills plus payouts by persona.
export function creditYear(S, yr, billPerTheta) {
  // A path that has turned non-finite (past its crossing in a shock draw): the state stops at the
  // last finite year, so the balances can still be valued from there; the year's flows are NaN, as
  // the land tax they come off is.
  if (!Number.isFinite(billPerTheta)) {
    S.bills[yr] = NaN; S.paid[yr] = NaN;
    return { onBills: NaN, cash: NaN, principal: NaN, relief: NaN, lapsedSale: NaN, lapsedDeath: NaN, balance: NaN, holders: NaN, byPersona: Object.fromEntries(S.cells.map(c => [c.persona, NaN])) };
  }
  const share = S.p.homeownerCreditShare ?? HOMEOWNER_CREDIT.billShare, cashAge = cashAgeOf(S.p);
  let onBills = 0, cash = 0, lapsedSale = 0, lapsedDeath = 0, balance = 0, holders = 0;
  const byPersona = {}, paid = S.keepHistory ? new Float64Array(S.cells.length) : null;
  S.cells.forEach((c, i) => {
    const f = stepCell(c, c.a0 + yr, c.th * billPerTheta, share, cashAge);
    const usedHere = c.w * (f.own * f.use + f.payC + f.payS);
    onBills += c.w * f.own * f.use; cash += c.w * (f.payC + f.payS);
    byPersona[c.persona] = (byPersona[c.persona] ?? 0) + usedHere;
    lapsedDeath += c.w * f.died;
    if (f.lapsed) lapsedSale += c.w * f.mSurv * f.leave * f.lapsedB;
    balance += c.w * ((c.mC + c.mS) * c.b + c.RC + c.RS);
    holders += c.w * (c.mC + c.mS);
    if (paid) paid[i] = f.own * f.use + f.payC + f.payS;
  });
  // Principal paydown at enactment (creditInit), paid in Year 1.
  const principal = yr === 1 ? S.principal : 0, relief = yr === 1 ? S.relief : 0;
  S.cum.onBills += onBills; S.cum.cash += cash; S.cum.lapsedSale += lapsedSale; S.cum.lapsedDeath += lapsedDeath; S.cum.principal += principal; S.cum.relief += relief;
  S.bills[yr] = billPerTheta; S.paid[yr] = onBills + cash + principal; S.lastYear = yr;
  if (paid) S.hist[yr] = { billPerTheta, paid };
  return { onBills, cash, principal, relief, lapsedSale, lapsedDeath, balance, holders, byPersona };
}

// Discount rates for t = 1..T with any non-finite year (a path past its crossing) held at the last
// finite rate.
const finiteRates = (rates, T) => { const out = []; let last = 0; for (let t = 1; t <= T; t++) { if (Number.isFinite(rates[t])) last = rates[t]; out[t] = last; } return out; };

// Present value at the end of the last finite year T of each cell's remaining credit per Year-0
// household (nominal $): its holders and payout pools followed on, with deaths, sales and lapses as in
// creditYear, bills growing at their last year's rate and discounted at the last year's rate. Works on
// copies; the state is not changed.
function creditTail(S, rateT) {
  const share = S.p.homeownerCreditShare ?? HOMEOWNER_CREDIT.billShare, cashAge = cashAgeOf(S.p);
  const T = S.lastYear, g = S.bills[T - 1] > 0 ? S.bills[T] / S.bills[T - 1] : 1;
  return S.cells.map(c0 => {
    if (!(c0.b > 1e-9 * c0.b0 || c0.RC > 0 || c0.RS > 0)) return 0;
    const c = { ...c0 };
    let pv = 0, disc = 1;
    for (let s = T + 1; s <= T + 150 && (c.b > 1e-9 * c.b0 || c.RC > 0 || c.RS > 0) && c.mC + c.mS + c.RC + c.RS > 0; s++) {
      disc /= 1 + rateT;
      const f = stepCell(c, c.a0 + s, c.th * S.bills[T] * Math.pow(g, s - T), share, cashAge);
      pv += disc * (f.own * f.use + f.payC + f.payS);
    }
    return pv;
  });
}

// Present value at the end of each year t = 1..T of each cell's remaining credit per Year-0 household
// (nominal $; needs S.keepHistory): the cell's later payments (credit on bills and cash to 65+
// sellers), discounted at the Treasury rate. The cell's later years in the run are its expected
// path from the end of year t, so the value already takes off the chance of a lapse at a sale without
// a purchase or at a death without a spouse, and counts the cash paid to sellers 65 and over (card 1
// lapses; 2026-12-09). Years after the run: creditTail. rates[t] for t = 1..T (nominal). Returns
// values[t][cell index].
export function creditValues(S, rates) {
  const T = S.lastYear, R = finiteRates(rates, T), out = [];
  out[T] = creditTail(S, R[T]);
  for (let t = T - 1; t >= 1; t--) {
    const next = out[t + 1], paid = S.hist[t + 1].paid, d = 1 + R[t + 1];
    out[t] = next.map((v, i) => paid[i] === 0 && v === 0 ? 0 : (paid[i] + v) / d);
  }
  return out;
}

// Present value of all outstanding credit at the end of each year t = 0..T (nominal $; t = 0 is
// enactment): the government's liability, the sum over cells of creditValues weighted by households,
// from the yearly totals (no history needed). rates[t] for t = 1..T (a path's own market Treasury
// rate); T is the state's last finite year.
export function creditLiability(S, rates) {
  const T = S.lastYear, R = finiteRates(rates, T), out = [];
  const tail = creditTail(S, R[T]);
  out[T] = S.cells.reduce((t, c, i) => t + c.w * tail[i], 0);
  for (let t = T - 1; t >= 0; t--) out[t] = S.paid[t + 1] === 0 && out[t + 1] === 0 ? 0 : (S.paid[t + 1] + out[t + 1]) / (1 + R[t + 1]);
  return out;
}
