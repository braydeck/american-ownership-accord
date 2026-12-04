# 3.9 engine change: response on income, postponed income taxed later (ruled 2026-12-02)

Reference: `scripts/redteam-deferred-income-review.mjs` (`RT_SHELTERS=1`, case `central 0.15 / 50%`). Not applied by the red team.

## Ruled values

- `incomeTaxEtiTop` 0.15 (unchanged value; now applied to income, not to the tax bill).
- Rate comparison: the Accord side is `m` (top income-tax rate + Social Security + health contribution, the health rate after the Medicare swap) plus the average state top rate 0.0586. The current-law side is `mc` plus 0.0586 plus Medicare 0.038.
- `deferredIncomeShare` 0.50: the share of the income drop that is postponed.
- `deferredRealizeRate` 0.05: the share of the postponed balance realized each year.
- `deferredReturn` 0.07 (nominal).
- Tax rate on realized postponed income: `incomeTaxHigh + 0.124 + healthContributionRate` (computed, so it follows the retune).

## income-tax.js, `bracketIncomeTax` loop

Replace the `f` line and the accumulation line with:

```js
const top = agi > floor;
const cwA = top ? STATE_TOP_RATE : 0;                    // 0.0586, Diamond and Saez 2011 n. 3
const cwC = top ? STATE_TOP_RATE + MEDICARE_CL_TOP : 0;  // + 0.038, current law only
const f = Math.pow(Math.max(0.01, 1 - m - cwA) / Math.max(0.05, 1 - mc - cwC), top ? etiTop : etiMid);
raw += r;
if (top) {
  const z = agi * f;
  perFiler += accordScheduleTax(z, sd, sched);
  ssPerFiler += SS_RATE * (ssUncapOn ? ssAboveCapBase(z, b.jFrac) : 0);
  healthPerFiler += healthRate * Math.max(0, z - healthExempt);
  lostPerFiler += agi - z;
} else {
  perFiler += r * f; ssPerFiler += SS_RATE * ssBase * f; healthPerFiler += healthRate * healthBase * f;
}
```

Average `lostPerFiler` over the points like the others, return it, and have `incomeTaxRevenue` sum `lostPerFiler * b.filers` into `lostIncome`. `incomeTaxSplitForFiscal` returns `lostIncome * scale`.

The Social Security base on `z` must follow the 2026-12-02 ruling that the 12.4% applies to capital income below the cap as well.

## fiscal-engine.js, after the income tax split

```js
// Postponed income (3.9): part of the top earners' income drop is held in companies or unsold
// shares and taxed at sale, on large loans, or at death under carryover basis (Canonical 4.1-4.4).
deferredBalance *= 1 + p.deferredReturn;
const deferredRealized = deferredBalance * p.deferredRealizeRate;
deferredBalance += p.deferredIncomeShare * incomeTaxSplit.lostIncome - deferredRealized;
const deferredIncomeTax = deferredRealized * (p.incomeTaxHigh + SS_RATE + (p.healthSupplementOn ? p.healthContributionRate : 0)) * el('capGains');
```

Add `deferredIncomeTax` to `grossRev`. Initialize `deferredBalance = 0` before the year loop. Report `deferredIncomeTax` and `deferredBalance` in the rows.

## Expected (engine at 94.4, top rate 61.12%, before the retune and the 12.4% capital-income change)

Year-35 debt 97.7, peak 109.4 in Year 9; low growth 100.9. In the red-team run the Medicare swap entered only the rate comparison (+0.033) and the realized income was taxed at 82.4%. With the health rate raised in the engine, realized income is taxed at about 85.7%, so the result should come out slightly lower.
