"""Horizon-dependent response of rigid noninterest spending to a lasting change in the GDP level (card 6
follow-on, 2026-12-09; src/lib/macro/inputs.js SPENDING_GDP_RESPONSE). One response for both GDP the
Accord creates and GDP moved by a shock draw: e(h) is the percent change in rigid noninterest outlays h
years after a 1% lasting change in the GDP level (h = 0: the year of the change). The engine applies it
to each year's change in the level (fiscal-engine.js spendingResponse).

e(h) = sum over CBO's four noninterest categories of its share of 2036 noninterest outlays times its
own response, each from the program rule or projection convention that links it to GDP:
  Social Security. A worker's primary insurance amount (PIA) indexes his earnings to the national
    average wage index (AWI) of the year he turns 60, and the formula's bend points to the same AWI
    (Social Security Act sec. 215(a)-(b); 20 CFR 404.211-404.212); after eligibility, benefits move
    only with the CPI-W (sec. 215(i)). A lasting x% change in the wage level therefore changes, by x%,
    the benefits of every worker who turns 60 in or after the year of the change, and nobody else's.
    e_SS(h) = benefit-weighted share of beneficiaries aged 62+ who were 60 or younger h years before:
    beneficiaries by age from the CDC 2023 life table's survivors (a stationary population), each
    older cohort's real benefit lower by CBO's growth of real earnings per worker (1.117% a year,
    LTBO 2026 Table 13, 2026-2056) for each year of age. The GDP change is taken to move the AWI one
    for one (wages per worker move with GDP per worker at a constant labor share) [U]. Everyone 62+ is
    counted as a beneficiary at the full benefit; disabled workers, young survivors and dependents
    are given the retired workers' age pattern [U: SSA's beneficiary tables by age could replace
    this; ssa.gov refused the scripted request (HTTP 403) on 2026-12-09].
  Major health care programs. In CBO's 10-year baseline, spending follows program rules (provider
    payment updates by input prices less a productivity adjustment), so its 10-year response is small;
    it is the residual that makes the total match CBO's measured 10-year response (below). Beyond the
    10-year window, CBO's extended baseline lets spending per enrollee grow with potential GDP per
    person plus additional cost growth (LTBO 2026 Table 7 note: "Additional cost growth is the amount
    by which the growth rate of nominal health care spending per person ... exceeds the growth rate of
    potential GDP per person"). Read as a horizon response:
      'level' (default): from horizon 11 on, spending per enrollee follows the GDP level, response 1.
      'locked': growth rates are tied but the level gap left at year 10 stays, response = the 10-year
        value at every later horizon.
    [U: CBO states the rule by calendar year (after 2036), not by years since a change; which reading
    holds for a change made inside the window needs CBO's methods text, which is not in the data file.]
  Discretionary. CBO's 10-year convention grows funding with inflation (a GDP-price and wage mix), so
    a real GDP change moves nothing inside 10 years (62257 Table 2: no discretionary line). Beyond it,
    the extended baseline falls from 4.804% of GDP in 2036 to 4.641% in 2040 and holds that share
    through 2056 (LTBO 2026 Table 4), so discretionary outlays follow GDP from the fourth extended
    year on: response 0 through horizon 10, rising in equal steps to 1 at horizon 14 [U: the horizon
    reading of a calendar convention].
  Other mandatory (refundable credits, income support, federal retirement and the rest): 0 at every
    horizon [U]; CBO's +$5B refundable-credit offset is inside the 10-year residual.
Anchor: CBO publication 62257 (April 2026), slower productivity growth: GDP 1.3% lower in 2036 after
0.1 point slower productivity growth each year 2027-2036 (Table 1, p. 4), noninterest outlays -$11B in
2036 (Table 2, p. 7), elasticity 0.0903 (scripts/measures/data/cbo-rules-of-thumb.json). The GDP level
falls in equal steps over 2027-2036 [U: Table 1 gives 2036 only], so the 2036 response is the mean of
e(0)..e(9); the health residual is set so that mean is 0.0903.
Category shares: LTBO 2026 Table 4, 2036 (health 6.669, Social Security 5.880, other mandatory 2.497,
discretionary 4.804, % of GDP).

Inputs: scripts/measures/data/62044-2026-LTBO.xlsx (CBO, The Long-Term Budget Outlook Data: 2026 to
2056, February 2026, https://www.cbo.gov/publication/62044; gitignored, browser download, hash in
data/cbo-sources.json); scripts/measures/data/cbo-rules-of-thumb.json (62257); src/lib/age-profile.js
(CDC/NCHS United States Life Tables 2023, NVSR 74-06, Table 1; Census Vintage 2024 population by age).
Writes scripts/measures/data/spending-gdp-response.json. Run: python3 scripts/measures/spending-gdp-response.py
No randomness.
"""
import json
import pathlib
import re

import openpyxl

ROOT = pathlib.Path(__file__).resolve().parents[2]
DATA = ROOT / 'scripts/measures/data'
H_MAX = 60
WINDOW = 10           # CBO's 10-year baseline window
DISC_FULL = 14        # horizon at which discretionary reaches its fixed GDP share (2040 - 2026)
AWI_AGE, FIRST_AGE = 60, 62

wb = openpyxl.load_workbook(DATA / '62044-2026-LTBO.xlsx', read_only=True, data_only=True)


def table_rows(sheet):
    return [[c for c in r if c is not None] for r in wb[sheet].iter_rows(values_only=True)]


t4 = {r[0]: r[1:] for r in table_rows('4. Outlays, by Category') if r and isinstance(r[0], int)}
_, health36, ss36, other36, disc36, _ = t4[2036][:6]
noninterest36 = health36 + ss36 + other36 + disc36
weights = {'health': health36 / noninterest36, 'socialSecurity': ss36 / noninterest36,
           'otherMandatory': other36 / noninterest36, 'discretionary': disc36 / noninterest36}
disc_path = {y: t4[y][4] for y in range(2036, 2057)}
t13 = {r[0]: r[1:] for r in table_rows("13. Add'l Econ Variables") if r and isinstance(r[0], str)}
real_earnings_growth = t13['Growth of real earnings per worker'][4] / 100  # overall 2026-2056

age_js = (ROOT / 'src/lib/age-profile.js').read_text()
arr = lambda name: [float(x) for x in re.search(rf'export const {name} = \[([^\]]*)\]', age_js).group(1).split(',')]
qx, pop2024 = arr('AGE_QX'), arr('AGE_POP_2024')
lx = [1.0]
for a in range(1, len(qx)):
    lx.append(lx[-1] * (1 - qx[a - 1]))
ages = range(FIRST_AGE, len(qx))
benefit = lambda a: (1 + real_earnings_growth) ** -(a - FIRST_AGE)


def ss_share(h, people):
    num = den = 0.0
    for a in ages:
        w = people(a, h) * benefit(a)
        den += w
        num += w if a - h <= AWI_AGE else 0
    return num / den


stationary = lambda a, h: lx[a]
cohort2024 = lambda a, h: pop2024[a - h] * lx[a] / lx[a - h] if a - h >= 0 else 0.0
e_ss = [ss_share(h, stationary) for h in range(H_MAX + 1)]
e_ss_2024 = [ss_share(h, cohort2024) for h in range(H_MAX + 1)]
e_disc = [0.0 if h <= WINDOW else min(1.0, (h - WINDOW) / (DISC_FULL - WINDOW)) for h in range(H_MAX + 1)]

rot = json.loads((DATA / 'cbo-rules-of-thumb.json').read_text())
anchor = rot['derived']['noninterestOutlayElasticity2036']
mean10 = lambda e: sum(e[:WINDOW]) / WINDOW
# Health's 10-year response: the residual so that the mean of e(0..9) is CBO's 2036 response.
health_window = (anchor - weights['socialSecurity'] * mean10(e_ss) - weights['discretionary'] * mean10(e_disc)) / weights['health']
health_window_2024 = (anchor - weights['socialSecurity'] * mean10(e_ss_2024) - weights['discretionary'] * mean10(e_disc)) / weights['health']
e_health = {'level': [health_window if h <= WINDOW else 1.0 for h in range(H_MAX + 1)],
            'locked': [health_window] * (H_MAX + 1)}


def total(health, ss):
    return [weights['socialSecurity'] * ss[h] + weights['health'] * health[h] + weights['discretionary'] * e_disc[h]
            for h in range(H_MAX + 1)]


curves = {k: total(v, e_ss) for k, v in e_health.items()}
r4 = lambda v: round(v, 4)
out = {
    'what': 'percent change in rigid noninterest outlays h years after a 1% lasting change in the GDP level; h = 0 is the year of the change; held at the last value past h = 60',
    'anchor': {'value': anchor, 'source': 'CBO pub 62257 (April 2026) Tables 1-2, slower productivity: -$11B noninterest outlays in 2036 against GDP -1.3% (data/cbo-rules-of-thumb.json)',
               'check_mean_e0_e9': {k: r4(mean10(c)) for k, c in curves.items()}},
    'weights2036': {k: r4(v) for k, v in weights.items()},
    'weightsSource': f'CBO LTBO 2026 data (pub 62044) Table 4, 2036, percent of GDP: health {health36}, Social Security {ss36}, other mandatory {other36}, discretionary {disc36}',
    'socialSecurity': {
        'rule': 'PIA indexes earnings and bend points to the AWI of the year the worker turns 60 (Social Security Act sec. 215(a)-(b); 20 CFR 404.211-404.212); CPI-W only after eligibility (sec. 215(i)); a beneficiary aged a at horizon h is affected iff a - h <= 60',
        'population': 'stationary: CDC 2023 life table survivors l(a), ages 62-100 (src/lib/age-profile.js AGE_QX)',
        'benefitByAge': f'real benefit lower by CBO growth of real earnings per worker {real_earnings_growth:.5f} a year per year of age (LTBO 2026 Table 13, 2026-2056)',
        'e': [r4(v) for v in e_ss],
        'eWith2024AgeStructure': [r4(v) for v in e_ss_2024],
        'eWith2024AgeStructureNote': f'Census Vintage 2024 population aged forward with the life table; not used (the horizon response should not depend on the year of the change); health window residual would be {health_window_2024:.4f}',
    },
    'health': {'windowResponse': r4(health_window), 'windowNote': 'residual that matches the anchor; contains Medicare, Medicaid, UI and the +$5B refundable-credit offset (62257 pp. 6-7)',
               'longRun': {'level': 'response 1 from horizon 11 (CBO extended baseline: per-enrollee growth = potential GDP per person growth + additional cost growth, LTBO 2026 Table 7 note), default',
                           'locked': 'growth tied, level gap at year 10 kept: the window response at every horizon'}},
    'discretionary': {'e': [r4(v) for v in e_disc], 'source': 'CBO 10-year convention: funding grows with inflation (62257 p. 11 and note 5), so 0 through horizon 10; LTBO 2026 Table 4 discretionary % of GDP: '
                      + ', '.join(f'{y} {v}' for y, v in disc_path.items() if y in (2036, 2037, 2038, 2039, 2040, 2056)) + ' (constant from 2040), so 1 from horizon 14, equal steps between'},
    'otherMandatory': 'response 0 at every horizon [U]',
    'curves': {k: [r4(v) for v in c] for k, c in curves.items()},
    'selected': {h: {k: r4(c[h]) for k, c in curves.items()} for h in (0, 2, 5, 9, 10, 11, 14, 20, 30, 40, 60)},
    'earlierValues': {'spendingElasticity': 0.5, 'spendingElasticityNote': 'share of baseline spending that rose with Accord-created GDP (fiscal-engine.js, unsourced)',
                      'macroSpendingGdpElasticity': 0.090, 'macroSpendingGdpElasticityNote': 'CBO 10-year response held at every horizon of a shock draw'},
    'gaps': ['ssa.gov refused scripted requests (HTTP 403, 2026-12-09): SSA beneficiary counts and benefits by age not used',
             "cbo.gov refuses scripts: CBO's long-term methods text (pub 62044 page) not read; the health and discretionary horizon readings rest on the data file"],
}
(DATA / 'spending-gdp-response.json').write_text(json.dumps(out, indent=2) + '\n')
print(json.dumps({k: out[k] for k in ('anchor', 'weights2036', 'selected')}, indent=2))
print('health window', r4(health_window), 'SS mean e0-9', r4(mean10(e_ss)), 'SS(2024 structure) mean', r4(mean10(e_ss_2024)))
print('e_ss', [r4(v) for v in e_ss[:45]])
