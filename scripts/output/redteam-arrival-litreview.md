# Arrival path for points-selected added residents: literature review

Red team, 2026-11-30. Input under review: added residents produce the average resident's output from their first year (`IMMIGRANT_OUTPUT_RATIO` 1.0 and `immLevel`, `src/lib/fiscal-engine.js`), taxed at a revenue factor of 0.8, admitted at 1.2% of population a year (`abundanceAdmitRate`). The level of 1.0 is settled (FINDINGS 3.1). This review covers the timing only: how far below that level a points-selected arrival starts and how long it takes to reach it. Engine runs: `scripts/redteam-arrival-litreview.mjs`, output `scripts/output/redteam-arrival-litreview.json`.

Sources were opened and checked unless marked [U]. Page numbers are printed pages unless marked "PDF p.".

## Answer

- **All US immigrants.** Men earn 15-21% less than natives with the same age and education in their first years, and the gap closes to 3-7% by Year 10 (NAS 2017, Table 3-12, p. 110). Without the education control the gap is 27-33% for 1975-99 arrivals, and it barely closes for 1985-99 arrivals. US tax records give a slower catch-up: 10-15% relative growth over 20 years, about half the census estimate, because low earners leave more often (Lubotsky 2007).
- **Points-selected immigrants selected abroad.** They start further behind and catch up faster. Canada's skilled-worker principal applicants admitted 2000-09 without Canadian work experience earned a median $29,000 in their first year, about 0.59 of the national median. They passed the national median by Year 5 and reached $65,500 by Year 10 (Hou 2026, Table 1).
- **Points-selected immigrants with a job offer or prior work in the country.** They have no entry gap. Canadian two-step principal applicants who had earned above the national median before admission made $98,700 in Year 1 (Hou 2026, Table 1). Express Entry's high-skilled 2017 cohort earned 1.43 times the Canadian median in Year 1 and 1.90 times by Year 5 (IRCC Express Entry Year-End Report 2024, p. 67). US university-educated immigrant men show no entry gap against native men entering the labor market at the same time (Clarke, Ferrer & Skuterud 2016, p. 16).
- **Trades and health care.** Weighting toward trades and health care flattens the path. Skilled-trades principal applicants in Canada start with 10 points higher employment and 13-16% higher earnings than other economic principals, then grow half as fast: 42% against 91% over nine years (Hou, Picot & Xu 2021, PDF pp. 8-9; Table 3). Health care depends on licensing. Nursing-educated immigrants in Canada work in health care at 69%, against 87% for Canadian-educated nurses (Health Canada and Statistics Canada, 2021 Census report on internationally educated health professionals, Tables 4-8). US law already requires a credential certificate before a nurse's immigrant visa (INA 212(a)(5)(C); 8 CFR 212.15).
- **Scale.** Large inflows widen the entry gap without stopping catch-up. Highly educated Soviet immigrants to Israel earned about 70% of the average native wage on arrival, and college graduates closed the gap from 45 to 26 log points in ten years (Eckstein & Weiss 2003, pp. 2, 27-28 PDF). During Canada's record 2022-24 intake, recent immigrants' employment gap widened only from 7.8 to 8.5 points (Hardy 2026, p. 8). Median entry wages for new immigrants fell 10.6% in tax year 2023, the largest drop since 1991 (Statistics Canada 2025).
- **Engine.** The average-from-arrival assumption holds for an inflow where most admits already hold a US job offer or US work history. It overstates early output for an inflow selected mostly from abroad, which is what 4.1 million admissions a year implies. In FY2022, 221,373 employment-based green cards went to people already in the US (DHS Yearbook 2022, Table 6), about 5% of the floor's Year-1 admissions.

## Evidence table

Entry gap: earnings at arrival (or Year 1) against the comparison group, negative means below. Converge: years until the gap closes, or the share closed by a stated year.

| Study | Country | Stream | Entry gap | Converge | Method |
| --- | --- | --- | --- | --- | --- |
| NAS 2017, Table 3-12, p. 110 | US | All, men | −17.6% (1985-89 arrivals), −14.9% (1995-99), age and education controls; −33.1% and −27.3% age only | To −5.6% and −7.4% by Year 10 (education controls); age only, −25.2% at Year 20 for 1985-89 | Census synthetic cohorts, weekly wages |
| NAS 2017, p. 112 | US | All | n/a | "Slowed somewhat in more recent decades" for post-1979 arrivals | Review |
| Lubotsky 2007, JPE 115(5): 820-867, abstract | US | All, men | n/a | Gap closes 10-15% over first 20 years, about half the census estimate | SSA earnings records linked to SIPP/CPS; corrects for selective emigration |
| Villarreal & Tamborini 2018, ASR 83: 686-715, Figs. 3-4 | US | Legal (tax-matched), men 25+ | Asian −45%, Hispanic −39% vs native whites with same education and experience | Asian −9%, Hispanic −23% after 20 years; white immigrants get 86% of their catch-up by Years 9-10; college graduates catch up fastest | SIPP linked to W-2 records, annual earnings |
| Villarreal & Tamborini 2018, Fig. 3 | US | By prior work experience | n/a | Arrivals with 0-5 years' prior experience close the gap by Year 20; 11+ years stay 31% below | Same |
| Borjas 2015 (NBER w19116, abstract) | US | All | Entry wages fell across cohorts through 1990 | Slower growth for recent cohorts; weaker for larger national-origin groups | Census synthetic cohorts |
| Abramitzky, Boustan & Eriksson 2014 (NBER w18011, abstract) | US 1850-1913 | All (open entry, about 30 million) | No large penalty on arrival for the typical immigrant | Same occupational progress as natives | Linked census panel, occupation-based earnings |
| Akee & Jones 2019 (NBER w25639, abstract) | US | 2005-07 arrivals | n/a | About 40% left within 10 years; leavers' earnings fell in the 2-3 years before leaving | Census surveys linked to IRS records |
| Mukhopadhyay & Oxborrow 2012, Demography 49(1), abstract | US | Employment-based | Green card raises annual wages about $11,860, partly from job mobility denied on temporary visas | n/a | New Immigrant Survey, matched difference-in-difference |
| Clarke, Ferrer & Skuterud 2016, pp. 16-17 (JOLE 2019) | US, Canada, Australia | University-educated men | US: no gap; Canada −18 to −20 log points (late 1980s-early 1990s cohorts), −13 for 2006-10; Australia −16 to −30 | First 5 years only | Census, vs native labor-market entrants |
| CBO 2024, pp. 9, 19-21 | US | 2021-26 surge (half high school or less) | Lower income "especially in immigrants' initial years" (p. 9) | Wages converge within education groups over 8 years (p. 21) | Projection; ACS and CPS |
| Hou 2026 (IRPP Data Brief 7), Table 1 | Canada | Economic principals, one-step, 2000-09 | $29,000 Year 1; national median $49,500 (2010) | $51,300 Year 5, $65,500 Year 10, $74,400 Year 15 (2023 dollars) | IMDB tax records, ages 20-54 |
| Hou 2026, Table 1 | Canada | Two-step, prior earnings above median | $98,700 Year 1 | $117,900 Year 10 | Same |
| Hou 2026, Table 1 | Canada | Two-step, prior earnings at or below median | $31,600 Year 1 | $53,400 Year 10; one-step passes them by Year 3 | Same |
| IRCC Express Entry Year-End Report 2024, p. 67, Fig. 4 | Canada | Express Entry high-skilled, 2017 cohort | $58,700 Year 1 vs Canadian median $41,144 (1.43x) | $82,000 Year 5 vs $43,060 (1.90x) | IMDB, 2022 dollars |
| IRCC 2024 Year-End Report, Table 9 and Table 27 | Canada | Express Entry | 64% of 2024 invitees had 1+ year of Canadian work | Year 2: arranged employment (other occupations) $82,600-$90,200 vs $63,100-$71,600 without | IMDB |
| IRCC Express Entry evaluation 2020, exec. summary | Canada | Express Entry vs other principals | Express Entry principals earn 20% more; 43% vs 25% start in university-level jobs | Early years only | IMDB |
| Statistics Canada, The Daily, 2025-12-08 | Canada | Tax year 2023 entry wages | Economic principals $51,500, spouses and dependants $34,400, family $30,300, refugees $25,900, all $39,800; Canadian median $47,650 | 2013 skilled worker and trades cohort: $31,300 (2014) to $72,300 (2023) | IMDB; not adjusted for characteristics |
| IRCC Minister Transition Binder 2023 | Canada | 2010 cohort, 2020 earnings | Economic principals 36% above the Canadian average; spouses 29% below; refugees 36% below | Refugees still below at Year 10 | IMDB |
| Picot, Hou, Xu & Bonikowska 2020 (IRCC), Tables 1, 4 | Canada | Economic principals | Pre-landing Canadian earnings is the strongest single predictor | Its predictive power fades from short to long term | IMDB regressions |
| Hou, Picot & Xu 2021, Table 3, PDF pp. 8-9 | Canada | Skilled-trades principals | +13-16% vs other economic principals in Year 1; employment 91-95% (men), 10 points higher | Advantage gone by Year 2-3; −14% by Year 9; growth 42% vs 91% | IMDB |
| Health Canada / StatCan, IEHPs 2021, Tables 4-8 | Canada | Internationally educated health professionals | 2016-21 arrivals: 52% of employed work in health care; mean earnings $45,520 | 2000-09 arrivals: 60%, $68,400 | 2021 Census |
| Hardy 2026 (StatCan 71-222-X), pp. 7-8 | Canada | Recent immigrants, 2024 | Employment 75.5% vs 85.4% Canadian-born; hourly wage −23.7% | Employment gap 7.8 points (2021), 8.5 (2024) | LFS supplement |
| Varela & Breunig 2024 (ANU, for Home Affairs and Treasury), pp. 2, 10-12 | Australia | All permanent migrants | Slightly below non-migrants of same age | About 10 years; skilled visas above non-migrants; secondary applicants start lower and improve faster | MADIP tax records |
| Treasury & Home Affairs 2018, Shaping a Nation, PDF p. 30 | Australia | Skill stream (primary and secondary) | n/a | Unemployment comparable to the general population after 18 months | DIBP survey |
| Cobb-Clark 2003 (IZA DP 620), PDF pp. 5, 14 | Australia | LSIA cohorts 1993-95 vs 1999-2000 | Employment-to-population at 6 months 31.5% vs 47.9%; Independent (points) men's unemployment 27.9% vs 9.5% | n/a | Longitudinal survey; after pre-migration English and credential screening |
| Cortés & Pan 2015, JHR 50(4) (working paper figures) | US | Philippine-educated RNs | Wage premium over US-educated nurses: 2% (1980, 1990), 8% (2000), 4% (2010) | n/a | Census |
| Cassidy & Dacass 2021, JLE 64(1), abstract | US | All licensed occupations | Immigrants less often licensed than comparable natives; weak English lowers licensing | Licensing rises with years in the US | CPS, SIPP |
| Eckstein & Weiss 2003 (IZA DP 710; JEEA 2004), PDF pp. 5, 16, 27-28 | Israel 1990s | Soviet immigrants, unselected, 78% with 13+ years of school | About 70% of average native wage; college grads −45 log points | −26 at Year 10; college grads' wages +81% in 10 years | Income surveys, 1991-2000 |
| Friedberg 2000, JOLE 18(2), abstract | Israel | Soviet immigrants | Foreign schooling and experience earn far lower returns than Israeli-acquired | Explains the whole gap with comparable natives | Census |
| IAB Kurzbericht 17/2025, pp. 1, 3 | Germany | 2015 refugees | Employment under 10% in Year 1 | 64% after 9 years (population 70%); full-time median 70% of all full-time workers after 8 years | Survey linked to social insurance records |

## Output versus earnings

- **Standard model.** Immigrants earn almost all of what they add to output. NAS puts the gain to natives from the whole immigrant workforce (16.5% of hours) at $54.2 billion, 0.31% of native income, in the short run (NAS 2017, p. 171), and 0.02-0.03% of GDP once capital adjusts (p. 187). So earnings track output closely, and a ramp on earnings is a ramp on output.
- **Innovation.** Immigrants are 16% of US inventors and author 23% of patents. Counting their spillovers on US-born co-inventors, they account for 32% of US innovation (Bernstein et al. 2022, NBER w30797). A 1-point rise in the college-educated immigrant share raises patents per person 9-18% (Hunt & Gauthier-Loiselle 2010, AEJ: Macro 2(2)). Peri (2012, REStat 94(1)) finds immigration raises state total factor productivity through task specialization.
- **CBO's version.** Over 2024-34, the surge adds $7.8 trillion of GDP from population at average characteristics, plus $1.5 trillion from higher labor force participation and $0.6 trillion from innovation, minus $1.1 trillion from lower education and experience (CBO 2024, p. 19). Within a year of arrival, surge men over 30 participate about 10% more than other men their age (p. 20). Innovation peaks 5 to 15 years after arrival (p. 19), and it offsets the employment-mix drag after about 10 years (p. 21). CBO assumed 3% of surge adults work in STEM (p. 19).
- **For the engine.** Ramp output and taxes together, as `immLevel` does now. Earnings explain most of output and catch up over the first decade. Innovation adds to output beyond earnings, and it arrives late. A points system with STEM degrees weighted equally to trades and health care would have far more than CBO's 3% in STEM. That raises the long-run level and makes the early years relatively weaker. Both effects point the same way for timing.

## Family members and the per-resident count

- **Principals are about half of admits.** Of FY2022 employment-based green cards in EB-1 to EB-3, 116,556 of 241,876 (48%) went to principals and the rest to spouses and children (DHS Yearbook 2022, Table 7). Canada's 2023 economic class admitted 149,549 principal applicants and 123,195 spouses and dependants, so 55% were principals (IRCC Annual Report 2024, Table 4).
- **Spouses start lower.** Spouses and dependants of Canadian economic immigrants had a 2023 median entry wage of $34,400, against $51,500 for principals and $47,650 for all Canadians (Statistics Canada 2025). Australian secondary skilled applicants start with lower participation and higher unemployment, and they improve faster than primaries (Varela & Breunig 2024, pp. 11-12).
- **The engine counts output per added resident.** Its 1.0 comes from CBO's total GDP effect over all added residents, including 2 million US-born children (FINDINGS 3.1). That number already nets the surge's higher participation against its lower earnings per worker. A ramp should therefore cover only what changes with years since arrival: earnings per worker, weeks worked, and spouses' employment. It should not apply the full gap between immigrant and native workers. All of those components rise over the first decade, so a per-resident ramp is at least as deep as a per-worker earnings ramp. This translation is inferred, not measured.

## Scale

- **Israel 1990s.** A large, highly educated inflow that Eckstein and Weiss describe as almost free of selection. Entry wages were about 70% of the average native's, and college graduates' wages rose 81% in ten years (Eckstein & Weiss 2003). Foreign credentials were heavily discounted (Friedberg 2000).
- **Canada 2022-24.** Canada's 2023 permanent-resident admissions equalled 1.2% of its population, the floor's rate (Canonical 8.1). Recent immigrants' employment gap widened slightly (Hardy 2026). Entry wages fell 10.6% in tax year 2023 while the Canadian median rose 1.1% (Statistics Canada 2025). Statistics Canada notes that the comparison does not adjust for characteristics.
- **Germany 2015** was a humanitarian inflow and does not bear on points selection. It is listed only as the slow end of the range.
- **US 1850-1913.** Open entry at large scale showed no large penalty at arrival on average (Abramitzky, Boustan & Eriksson 2014).
- **Concentration.** Borjas (2015) finds weaker catch-up for larger national-origin groups. At 4.1 million a year, groups would be larger than any in the US record.

## Recommended paths

f(t) = 1 − g(1 − t/T) for t < T and 1 after, on each arrival cohort in `immLevel`. Keep the revenue factor at 0.8 and Social Security unramped, as in `scripts/redteam-arrival-ramp.mjs`. In every case, g is the shortfall at arrival relative to the engine's level of 1.0, which CBO measures about 10 years after arrival.

| Case | g | T | Basis |
| --- | --- | --- | --- |
| Central: points-selected, mostly selected abroad | 0.30 | 10 | Canada one-step principals at about 0.59 of the national median in Year 1, above it by Year 5 (Hou 2026). US legal Asian immigrant men start 45% below native whites with the same education and experience and end 9% below after 20 years; white immigrants make 86% of their catch-up by Years 9-10 (Villarreal & Tamborini 2018). A US premium in selection (Clarke et al.) and the trades tilt (Hou, Picot & Xu 2021) both make the entry gap shallower. The 10 years matches CBO's horizon (8 years) and Australia's (10 years). |
| Optimistic: most admits hold a US job offer or US work history | 0.10 | 5 | Canada's two-step and Express Entry principals and US university-educated immigrants have no entry gap. The 0.10 covers spouses and partial first years. |
| Pessimistic: selected abroad at scale, credentials discounted | 0.45 | 15 | Israel 1990s (−45 log points for college graduates, −26 at Year 10). Canada one-step principals' unadjusted Year-1 shortfall. Weaker catch-up for larger groups (Borjas 2015). Slower licensing for health care (Health Canada IEHP report). |

The central g of 0.30 is a judgment weighting the Canadian one-step evidence, which supports about 0.4-0.5 after allowing for native wage growth, against two-step evidence near 0. The weight reflects the roughly 5% of the floor that adjustments of status could supply at current levels. The FINDINGS 3.12 central (g 0.125, T 20) takes Lubotsky's 20-year catch-up as the entry gap. Lubotsky's figure measures catch-up among men's earnings and does not say where the path starts. It also leaves out weeks worked and spouses' employment, both of which rise over the first years.

## Engine results

Normal growth, BASE_PARAMS, 35 years. The engine in the working tree changed during this review (`fiscal-engine.js` saved 22:15 on 2026-11-30). All rows below come from one run on that version and were confirmed by a second run. The engine baseline is 90.6% at Year 35, against 86.5% in FINDINGS 3.12, which used an earlier version.

| Case | g, T | Debt Yr 10 | Debt Yr 30 | Debt Yr 35 | Peak | Avg f at Yr 10 / 35 |
| --- | --- | --- | --- | --- | --- | --- |
| Engine (1.0 from arrival) | 0 | 96.8 | 90.7 | 90.6 | 100.7 (Yr 4) | 1.00 / 1.00 |
| Lit review optimistic | 0.10, 5 | 97.3 | 92.2 | 92.4 | 101.2 (Yr 4) | 0.97 / 0.99 |
| Lit review central | 0.30, 10 | 100.4 | 97.8 | 97.4 | 102.6 (Yr 5) | 0.83 / 0.94 |
| Lit review pessimistic | 0.45, 15 | 104.0 | 99.2 | 98.3 | 104.0 (Yr 5) | 0.68 / 0.88 |
| Central gap, 8-year timing | 0.30, 8 | 99.8 | 97.5 | 96.9 | 102.5 (Yr 5) | 0.86 / 0.95 |
| Central gap, 15-year timing | 0.30, 15 | 101.2 | 98.8 | 98.1 | 102.7 (Yr 5) | 0.79 / 0.92 |
| FINDINGS 3.12 central | 0.125, 20 | 98.3 | 96.8 | 97.0 | 101.5 (Yr 4) | 0.90 / 0.96 |
| FINDINGS 3.12 optimistic | 0.15, 8 | 97.9 | 94.1 | 94.6 | 101.5 (Yr 4) | 0.93 / 0.98 |
| FINDINGS 3.12 pessimistic | 0.215, 20 | 100.0 | 98.1 | 97.3 | 102.1 (Yr 5) | 0.83 / 0.93 |
| Floor off | n/a | 111.1 | 119.1 | 119.6 | 119.7 (Yr 33) | n/a |

- The central path raises Year-35 debt 6.8 points above the engine. The range runs from 1.8 points (optimistic) to 7.7 points (pessimistic).
- Year-35 debt barely separates the central and pessimistic cases (97.4 and 98.3), though Year-10 debt differs by 3.6 points. The gap at Year 10 shows the difference more clearly.
- The floor lowers debt against floor off by at least 21 points at Year 35 in every case.

## Not verified or not modeled

- **Not opened:** Duleep and Regets' longitudinal estimates (lower entry earnings paired with faster growth), the Ottaviano-Peri complementarity estimates, Australia's Continuous Survey of Australia's Migrants tables, Friedberg (2001) on Israeli native wages, and the full text of Lubotsky (2007) beyond its abstract. None of them is used for a number above.
- **Not found:** US evidence on entry earnings by green-card class over years since arrival. The New Immigrant Survey is the candidate (Jasso, Rosenzweig and Smith) [U]. No study gives entry earnings for foreign-trained US electricians or plumbers, or how state licensing treats their foreign experience. Whether NCLEX passage is required before a nurse's immigrant visa is unconfirmed; the credential certificate requirement is confirmed.
- **Per-resident translation:** inferred from CBO's decomposition and the stream evidence, not measured.
- **Emigration:** the engine has none. Akee and Jones find about 40% of 2005-07 arrivals had left within 10 years. Their sample includes temporary residents, and the rate for green-card holders admitted on points is not established.
