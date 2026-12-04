# Construction labor and arrivals: evidence notes (red team, 2026-11-30)

Engine runs: `scripts/redteam-construction-labor.mjs` -> `scripts/output/redteam-construction-labor.json`. BASE_PARAMS, normal growth, no recession, NHC off the federal books. [U] marks anything not verified from a primary source opened in this review. Literature retrieval was done by three research subagents; each number below was read from the cited table or PDF text by that agent.

## 1. Labor and materials shares of structure cost

| Source | Labor | Materials | Note |
| --- | --- | --- | --- |
| BEA 2017 detail Use table (Supply-Use framework), industry 233411 single-family structures, $254.6B gross output | 37.2% (compensation) | 36.0% (manufactured goods); all intermediate inputs 46.6% | Gross operating surplus 15.7% holds self-employed earnings, so labor is understated. Multifamily 233412: compensation 34.2%, intermediate 45.4%. |
| Census 2022 Economic Census (EC2223BASIC), NAICS 236115 new single-family general contractors, subcontracted work passed through the NAICS 238 cost profile | about 23.0% | about 50.4% | Employer firms only, so labor is understated; NAICS 238 includes nonresidential trades. Labor is 31% of labor plus materials (35% for all of 2361). |
| NAHB Cost of Constructing a Home 2024, Table 1 p. 3 | not split | not split | Construction cost $428,215 is 64.4% of the sales price; NAHB states each category includes labor, subcontractors and materials together (p. 1). |

Central: BEA (labor 0.372, materials 0.360). Census shares run as a sensitivity. The other 27% of cost (overhead, profit, services) is held at current law.

## 2. Materials supply

- Cement 2024: production 86 Mt, consumption 110 Mt, imports 24 Mt, net import reliance 22%; clinker 73 Mt on about 100 Mt capacity (USGS MCS 2025, pp. 54-55).
- Steel 2024: raw steel 81 Mt on about 107 Mt capacity; imports 26 Mt of 93 Mt consumption; net import reliance 13%; construction 28% of shipments (USGS MCS 2025, p. 94).
- Softwood lumber: Canada supplies about a quarter of US consumption; US sawmills ran about 79% of capacity in 2024 (Fastmarkets, industry source). Song, Chang and Aguilar (2011, J. Forest Economics 17(1)) find small supply elasticities with Canadian supply more elastic than US supply; abstract only, no numbers.
- Gyourko and Saiz (WP 453, 2004; JRS 2006): across metros, costs are "not sensitive to the number of housing units built" (p. 16); IV elasticity of costs to permits 0.026 (p. 18). Footnote 18 warns this does not carry to national booms.
- Korea 1990 (Seoul Shinmun): rebar up 17% since end-1989 and about 200,000 t imported on an emergency basis (27 Mar, 25 Apr); construction wages up more than 30% since January (27 Mar); first-half cement demand 16.54 Mt against 15.93 Mt supply, 1.56 Mt of imports planned, exports halted, luxury building permits restricted, resale cement above 2.7 times the ex-factory price (26 Jul). Unwashed sea sand and demolished apartments: secondary account only (Asia Business Daily 2021).
- No national materials supply elasticity was found. Central applies Topel and Rosen's long-run 3 to materials on residential volume itself. That overstates the response because materials markets are shared with other building. Elastic sensitivity: 10, reflecting spare capacity and imports. Gyourko and Saiz's local estimate is a ceiling.

## 3. Immigrants and construction

- Share of the workforce:
  - Construction and extraction occupations employ 9.1% of employed foreign-born workers and 4.3% of native-born workers (BLS forbrn 2025, Table 4).
  - The foreign-born are 26.3% of the construction workforce (NAHB Eye on Housing, 6 Apr 2026, 2024 ACS). By trade: drywall 57%, plasterers 56%, roofers 53%, painters 53%, laborers 43%, carpenters 35%.
  - Electricians and plumbers "attract fewer immigrants"; NAHB gives no figure for them.
- Enforcement cuts building. Howard, Wang and Zhang, "Cracking Down, Pricing Up" (working paper, Oct 2024), measure Secure Communities rollout by county:
  - Likely-undocumented construction workers fall by 1,296 per county by Year 2 (p. 16).
  - Higher-skilled trades lose about 1,300 workers, 73% of them US-born (pp. 17-18). The authors read this as complementarity.
  - Permits fall by 2,578 units through Year 3, against a baseline of 1,896 a year (p. 19).
  - Quality-adjusted new-home prices rise 6% at Year 2 and 18.5% at Year 3 (p. 24).
  - Union journeyman wages rise 4.6% by Year 3 (p. 4).
  - East, Luck, Mansour and Velasquez (IZA DP 11486, 2018), appendix tables: low-skill non-citizen men in construction fall about 17% (Table A7, p. 50). Citizen men in construction show no significant change (Table A6, p. 49).
- Inflows have small effects on construction wages and prices:
  - Bratsberg and Raaum (2012, EJ 122), Norway: 10% more immigrant labor lowers native construction wages 0.6% (Table 1) and prices of construction services 1.1% (Table 5). Electricians and plumbers drive much of the price effect.
  - Wilson and Zhou (Dallas Fed WP 2607, 2026): unauthorized inflows equal to 1% of local employment raise house prices 2.2% and rents 1.4% (Table 6). Construction employment, wages and permits show no significant change (Fig. 7).
- Demand side: Saiz (2007, JUE) finds an inflow equal to 1% of population raises rents about 1%. González and Ortega (2013, JRS) find 100 immigrants brought about 46 new units in Spain. The engine already counts arrivals' housing demand.
- Correction to the brief. Howard, Liebersohn and Ozimek (2023, JFE 150) is a paper on remote work and housing demand, not immigration. The construction findings above are by Troup Howard, a different author.

## 4. Training speed and scale

- Registered apprenticeship requires at least 2,000 hours of on-the-job learning (29 CFR 29.5(b)(2)). The DOL electrician national guideline is 4 years, 8,000 hours on the job plus 576 hours of instruction (Bulletin 2025-12). For plumbers, BLS OOH gives 4-5 years and states require 2-5 years of experience for a license. The plumber RAPIDS figure is [U].
- Building-trades payroll (BLS CES, construction of buildings plus specialty trades, annual averages): fastest growth +5.0% in 2005-06; fastest fall -16.6% in 2008-09. 2002-06 averaged +3.8% a year, with large immigrant inflows. The model caps domestic expansion of the trades workforce at 5.0% a year and contraction at 16.6%.
- No solid number was found for the productivity of new workers against experienced ones. The model uses the engine's arrival ramp: the job-offer half produces at 1.0 from arrival; the selected-abroad half starts at 0.65 and reaches 1.0 at Year 10.
- Construction occupation share of employed arrivals:
  - Job-offer half, 1% / 4% / 9%. US employment-based green-card holders are 0.55% construction, extraction, maintenance and repair (DHS Yearbook FY2022, Table 9). Native-born workers are 4.3% and the foreign-born 9.1% (BLS).
  - Selected-abroad half, 5% / 12% / 22%:
    - Canada's trades draws are 3.6-3.7% of Express Entry invitations (2023 Table 41; 2024 Table 5).
    - In Australia's Skilled Independent visa, carpenters and painters hold at least 6.7% of places, about 12% of primary applicants by inference (Migration Program Report 2024-25, Table 2.10).
    - Accession-state migrants in Ireland were 22.6% in construction (CSO QNHS Q2 2007, Table A2). Foreign workers in Spain were 22.2% (2008, secondary citation). Both are industry shares.
  - Blended: 3% / 8% / 15.5%. No points system found puts more than about 7% of skilled admissions into construction trades. The central and high cases assume a US system steered further toward trades.

## 5. Model and results

Cost gap = 0.372 × wage gap + 0.360 × materials gap. The wage gap is (trades labor needed / trades pool)^(1/0.50) − 1. Labor needed is 7.05M building-trades workers at current law, plus 1.24 workers per extra completion, with remodeling and other building scaled to the Accord's housing stock. The pool moves toward last year's need at the CES caps and adds arrivals' effective workers. The labor elasticity 0.50 is set so that, with no arrivals and small changes, labor and materials together reproduce the engine's 1/3. With no arrivals, the Year-5 wage gap of 78% is in line with Korea's construction wage rises of 31% and then 40% in 1989-90.

| Case | Cost gap Yr 5 / 10 / 35 | Private extra homes Yrs 1-35 | NHC homes built Yrs 1-35 | Rent vs current law Yr 5 / 10 / 20 / 35 | Debt Yr 35 |
| --- | --- | --- | --- | --- | --- |
| Engine (single elasticity) | 45% / 23% / 29% | 24.4M | 54.0M | −3.1 / −8.7 / −7.7 / −8.4 | 96.4 |
| Split, no arrivals in trades | 45% / 9% / 12% | 31.6M | 45.0M | −3.1 / −8.6 / −9.8 / −7.1 | 95.8 |
| Split, low (3%) | 41% / 9% / 11% | 32.1M | 44.4M | −3.1 / −8.6 / −9.7 / −7.0 | 95.8 |
| Split, central (8%) | 35% / 2% / 10% | 33.1M | 43.3M | −3.1 / −8.5 / −9.7 / −6.9 | 95.7 |
| Split, high (15.5%) | 28% / 0% / 51%* | 33.5M | 46.7M* | −3.1 / −8.5 / −9.7 / −9.6* | 95.7 |

*Year 35 in the high case is a one-year NHC burst; see the engine note below. NHC stock at Year 34 runs 44.1M with no arrivals, 43.5M low, 42.4M central and 41.2M high.

Workers needed above current law against arrivals' effective building-trades workers (millions; low / central / high):

| Year | Needed | Arrivals |
| --- | --- | --- |
| 1 | 0.78 | 0.05 / 0.13 / 0.24 |
| 3 | 2.50 | 0.15 / 0.39 / 0.76 |
| 5 | 4.45 | 0.25 / 0.68 / 1.31 |
| 8 | 5.07 | 0.43 / 1.14 / 2.22 |
| 10 | 2.40 | 0.56 / 1.48 / 2.87 |
| 35 | 4.9 | 2.55 / 6.80 / 13.2 |

Sensitivities, central share, Year-35 debt with no-arrivals in brackets:
- Census cost shares: 95.9 (96.0).
- Materials elasticity 10: 95.5 (95.7).
- Pool held fixed with no domestic training response: 95.8 (96.6). Without training, the labor gap never closes; the Year-5 cost gap is 77% with no arrivals and 61% central.
- NHC homes at 0.93 workers each (Canonical $260,000 against the $345,000 average unit): 95.7.

Engine note. The completions target switches back on for one year each time the surplus falls below 1.5% of the stock. In the engine as it stands, this produces NHC bursts of 3.6M, 4.3M and 5.2M homes in Years 14, 22 and 32, against about 1M in neighboring years. The split cases have the same bursts, moved to Years 13, 20 and 27-28. Each burst sets that year's cost gap, so a single-year snapshot can land on one. Year 20 in every split row is a burst year.

## 6. Proposed housing.js change (not applied)

New defaults: `constructionLaborShare` 0.372, `constructionMaterialsShare` 0.360, `materialsSupplyElasticity` 3, `tradesWageElasticity` 0.50, `tradesPoolGrowMax` 0.05, `tradesPoolShrinkMax` 0.166, `arrivalConstructionShare` 0.08. New constants: `BLDG_TRADES_0` 7.0494e6, `NEW_RES_WORKERS_0` 2.016e6, `WORKERS_PER_UNIT` 1.237, `ARRIVAL_EMPLOYED` 0.544, `BLDG_SHARE_OF_CONSTRUCTION` 0.859. `stepHousing` gains a sixth argument, `arrivalsEffective`. `fiscal-engine.js` passes the sum it already builds for `immLevel`: `arrivals.reduce((t, a, k) => t + a * arrivalOutputWeight(yr - (k + 1)), 0)`. The cost loop becomes:

```js
const sc = clCompletions / CL_COMPLETIONS_0;
const arrivalWorkers = arrivalsEffective * ARRIVAL_EMPLOYED * hp.arrivalConstructionShare * BLDG_SHARE_OF_CONSTRUCTION;
const poolPrev = state.tradesPool ?? BLDG_TRADES_0 * sc / 1.004;
const needPrev = state.tradesNeed ?? poolPrev;
const pool = (poolPrev - (state.arrivalWorkers ?? 0)) * 1.004 + arrivalWorkers
  + Math.min(hp.tradesPoolGrowMax * poolPrev, Math.max(-hp.tradesPoolShrinkMax * poolPrev, needPrev - poolPrev));
const otherGrowth = state.stock / (state.clStock ?? state.stock);
let privScale = 1, nhc = nhcAt(1), need = 0, costGap = 0;
for (let it = 0; it < 60; it++) {
  const extraUnits = nhc + privatePlanned * privScale;
  need = ((BLDG_TRADES_0 - NEW_RES_WORKERS_0) * otherGrowth + NEW_RES_WORKERS_0) * sc + WORKERS_PER_UNIT * extraUnits;
  const wageGap = Math.pow(Math.max(0.2, need / pool), 1 / hp.tradesWageElasticity) - 1;
  const matGap = Math.pow(Math.max(0.01, 1 + extraUnits / clCompletions), 1 / hp.materialsSupplyElasticity) - 1;
  costGap = hp.constructionLaborShare * wageGap + hp.constructionMaterialsShare * matGap;
  privScale = Math.pow(Math.max(0.01, 1 + costGap), -eTot);
  nhc = nhcAt(privScale);
}
// return also: tradesPool: pool, tradesNeed: need, arrivalWorkers, costGap
```

## 7. Not verified

- The published JOLE version of East et al. (2023).
- Cox and East (NBER w35129); the site blocked access.
- The plumber RAPIDS hours.
- Any national supply elasticity for construction materials.
- Any ratio of new-worker to experienced-worker productivity in the trades.
- Electrician and plumber immigrant shares.
- New Zealand skilled-migrant occupations.
- Fussell (2009) content.
- Somerville (1999); paywalled.
- Australia's primary-applicant share of places, which is inferred.
- BLS forbrn Table 4 was read through a fetch summary, not the raw table.
