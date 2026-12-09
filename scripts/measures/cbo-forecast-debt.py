"""Debt held by the public at the dates of the CBO projections behind its forecast-error record (card 6
low-start test, scripts/measures/run-draws.mjs). Writes scripts/measures/data/cbo-forecast-debt.json.

CBO, An Evaluation of CBO's Projections of Deficits and Debt From 1984 to 2023 (December 2024, pub 60664),
data file Figure 6 (scripts/measures/data/60664-Data.xlsx, https://www.cbo.gov/publication/60664): debt
projection errors by the fiscal year projected, budget year 1985-2023, 6th year 1989-2023, 11th year
2006-2023. A projection published early in fiscal year X has budget year X + 1, its 6th year is X + 5
(the last year of the five-year period) and its 11th year X + 10 (the last of the 10-year period), so
the 6th-year errors come from projections published 1984-2018 and the 11th-year errors from 1996-2013
(the first 10-year projections). The last actual debt at publication is the end of fiscal year X - 1,
the analog of the engine's Year 0 (end FY2025) for its projection from FY2026 (Year 1 = X, Year 6 =
X + 5, Year 11 = X + 10).
Debt: CBO, The Long-Term Budget Outlook Data: 2026 to 2056 (February 2026, pub 62044), Table 2, federal
debt held by the public, % of GDP (scripts/measures/data/62044-2026-LTBO.xlsx,
https://www.cbo.gov/publication/62044). Both files are browser downloads (cbo.gov refuses scripts);
hashes in data/cbo-sources.json.
Run: python3 scripts/measures/cbo-forecast-debt.py. No randomness.
"""
import json
import pathlib

import openpyxl

ROOT = pathlib.Path(__file__).resolve().parents[2]
DATA = ROOT / 'scripts/measures/data'


def rows(path, sheet):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    return [[c for c in r] for r in wb[sheet].iter_rows(values_only=True)]


debt = {r[0]: r[4] for r in ([c for c in r if c is not None] for r in rows(DATA / '62044-2026-LTBO.xlsx', '2. Debt and Deficits'))
        if len(r) >= 5 and isinstance(r[0], int)}
fig6 = [r for r in rows(DATA / '60664-Data.xlsx', 'Figure 6') if isinstance(r[0], int) or (isinstance(r[0], float) and r[0].is_integer())]
# Figure 6 columns: year, budget-year error, 6th-year error, 11th-year error, then the averages.
cols = {'year6': 2, 'year11': 3}
offset = {'year6': 5, 'year11': 10}
out = {'source': 'CBO pub 60664 data, Figure 6 (target years of the debt-projection errors); CBO pub 62044 data, Table 2 (debt held by the public, % of GDP)',
       'timing': 'projection published in fiscal year X: 6th year X + 5, 11th year X + 10; start debt = end of FY X - 1 (last actual at publication)'}
for k, c in cols.items():
    targets = [int(r[0]) for r in fig6 if r[c] is not None]
    pubs = [t - offset[k] for t in targets]
    starts = {x - 1: debt[x - 1] for x in pubs}
    out[k] = {'targetYears': [targets[0], targets[-1]], 'n': len(targets), 'publicationYears': [pubs[0], pubs[-1]],
              'startDebtYears': [min(starts), max(starts)], 'startDebtPctGdp': {str(y): round(v, 3) for y, v in starts.items()},
              'meanStartDebtPctGdp': round(sum(starts.values()) / len(starts), 3),
              'minMax': [round(min(starts.values()), 3), round(max(starts.values()), 3)]}
out['today'] = {'year': 2025, 'debtPctGdp': debt[2025], 'note': 'end FY2025, the engine Year 0 (startingDebt / startingGdp = 30.17 / 30.36)'}
(DATA / 'cbo-forecast-debt.json').write_text(json.dumps(out, indent=2) + '\n')
print(json.dumps({k: (v if not isinstance(v, dict) else {kk: vv for kk, vv in v.items() if kk != 'startDebtPctGdp'}) for k, v in out.items()}, indent=2))
