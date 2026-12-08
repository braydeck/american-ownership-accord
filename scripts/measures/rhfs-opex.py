"""Operating-expense ratio of US multifamily rental properties, from the Census/HUD Rental Housing
Finance Survey 2024 public-use file (calendar 2023 income and expenses).

Provenance: scripts/measures/data/perimeter/rhfs2024_opex_columns.csv, the columns used here from
https://www2.census.gov/programs-surveys/rhfs/Information/rhfspuf2024.csv (PUF V1.0, released
2026-02-19), saved by scripts/measures/fetch-perimeter-sources.mjs with the full file's SHA-256. Item definitions: 2024 RHFS Respondent Questionnaire, items 12a (TOTCOLL, total rent
collected) and 16 (operating expenses by type, capital improvements excluded).

Ratio = weighted sum of operating expenses excluding real estate taxes (OPTAX_R; the NHC pays none)
over the weighted sum of rent collected, for properties with 5 or more units (NUMUNITS_R >= 5),
rent collected > 0 and every expense item reported (-8, not applicable, counted as 0; -9, not
reported, excluded). Weights: WEIGHT (property weight); dollar sums already weight by property
size. Also shown for properties with 50 or more units. No randomness. Run: python3 scripts/measures/rhfs-opex.py
"""
import csv
import json
import sys

PATH = 'scripts/measures/data/perimeter/rhfs2024_opex_columns.csv'
ITEMS = ['OPPAY', 'OPINSUR', 'OPELGAS', 'OPWTRSWR', 'OPREP', 'OPMNG', 'OPPROTH', 'OPSECUR', 'OPLAND', 'OPOTHEX']

rows = list(csv.DictReader(open(PATH)))
def ratio(sel):
    num = den = 0.0
    n = 0
    for r in sel:
        coll = float(r['TOTCOLL'])
        vals = [float(r[k]) for k in ITEMS]
        if coll <= 0 or any(v == -9 for v in vals):
            continue
        w = float(r['WEIGHT'])
        num += w * sum(max(0.0, v) for v in vals)
        den += w * coll
        n += 1
    return {'ratio': round(num / den, 4) if den else None, 'properties': n}

mf = [r for r in rows if int(r['NUMUNITS_R']) >= 5]
out = {
    'source': 'Census/HUD Rental Housing Finance Survey 2024 PUF (calendar 2023), properties with 5+ units',
    'excludesRealEstateTaxes': True,
    'all5plus': ratio(mf),
    'units50plus': ratio([r for r in mf if int(r['NUMUNITS_R']) >= 50]),
}
json.dump(out, sys.stdout, indent=2)
print()
