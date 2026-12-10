"""Owners' yearly sale rate and the share of selling owners who buy again, by age of householder, for
the homeowner credit (ruled card 1, 2026-12-09; src/lib/macro/homeowner-credit.js).

Source: U.S. Census Bureau and HUD, American Housing Survey 2023, national public use file v1.1
(flat CSV), https://www2.census.gov/programs-surveys/ahs/2023/AHS%202023%20National%20PUF%20v1.1%20Flat%20CSV.zip
and the value labels package (same folder, "AHS 2023 Value Labels Package.zip"). The zip is
downloaded into scripts/measures/data/ahs/ (gitignored); its size and SHA-256 are written to the
output. Death rates come from the CDC life table already in src/lib/age-profile.js, not from here.

Method (interviewed households, INTSTATUS = 1, weight WEIGHT):
  Owner households by age: TENURE = 1 (owned or being bought by someone in the household), by HHAGE.
  Selling owners: households whose householder moved in during calendar 2022 (HHMOVE = 2022, the one
    complete year inside the survey's recent-mover window) whose previous home was owned by someone
    in the household that moved (MVG1STAT = 1 and MVG1TEN = 1; mover group 1 holds the householder).
    Movers with the previous-home items not reported are spread in proportion within each age band.
  Sale rate = selling owners / owner households, by the householder's age at the 2023 interview.
  Share buying again = selling owners who own the new home (TENURE = 1) / selling owners.
  Downsizing proxy (added 2026-12-10, measure (b) of the homeowner credit): among sellers who buy
    again, the share reporting lower housing costs than in the previous home (MVG1COST = 2,
    "Decreased"; unreported spread in proportion). The AHS records no value, lot size or rooms of the
    previous home, so it gives the direction of the move, not the land given up [D].
  Standard errors: AHS replicate weights REPWEIGHT1-160, Fay's method, variance = 4/160 x sum of
    squared replicate deviations (AHS 2023 National Sample Design, Weighting, and Error Estimation).
Not captured [U]: owners who leave owning to join another household or enter care (they are no longer
householders), and sellers who buy again more than a year later; 2022 was a low-mobility year
(mortgage rates rose that year).

Run: python3 scripts/measures/owner-mobility.py [--offline]   (--offline reuses the stored zip)
Writes scripts/measures/data/owner-mobility.json. No randomness.
"""
import datetime as dt
import hashlib
import io
import json
import pathlib
import sys
import urllib.request
import zipfile

import numpy as np
import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parents[2]
RAW = ROOT / 'scripts/measures/data/ahs'
URL = 'https://www2.census.gov/programs-surveys/ahs/2023/AHS%202023%20National%20PUF%20v1.1%20Flat%20CSV.zip'
ZIP = RAW / 'AHS 2023 National PUF v1.1 Flat CSV.zip'
BANDS = [('under35', 15, 35), ('35to44', 35, 45), ('45to54', 45, 55), ('55to64', 55, 65),
         ('65to74', 65, 75), ('75to84', 75, 85), ('85plus', 85, 200)]
REPS = [f'REPWEIGHT{i}' for i in range(1, 161)]

RAW.mkdir(parents=True, exist_ok=True)
if '--offline' not in sys.argv or not ZIP.exists():
    req = urllib.request.Request(URL, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=600) as r:
        ZIP.write_bytes(r.read())
blob = ZIP.read_bytes()
cols = ['TENURE', 'HHAGE', 'HHMOVE', 'WEIGHT', 'MVG1TEN', 'MVG1STAT', 'MVG1COST', 'INTSTATUS'] + REPS
with zipfile.ZipFile(io.BytesIO(blob)) as z:
    with z.open('ahs2023n.csv') as f:
        d = pd.read_csv(f, usecols=cols, dtype=str)
for c in ['TENURE', 'HHMOVE', 'MVG1TEN', 'MVG1STAT', 'MVG1COST', 'INTSTATUS']:
    d[c] = d[c].str.strip("'")
d = d[d.INTSTATUS == '1'].copy()
d['age'] = pd.to_numeric(d.HHAGE.str.strip("'"))
W = ['WEIGHT'] + REPS
for c in W:
    d[c] = pd.to_numeric(d[c])

own = d.TENURE == '1'
mover = d.HHMOVE == '2022'
valid = mover & d.MVG1STAT.isin(['1', '2', '3']) & d.MVG1TEN.isin(['1', '2', '3'])
seller = valid & (d.MVG1STAT == '1') & (d.MVG1TEN == '1')


def estimates(w):
    out = {}
    for name, lo, hi in BANDS:
        band = (d.age >= lo) & (d.age < hi)
        owners = d.loc[own & band, w].sum()
        movers, movers_valid = d.loc[mover & band, w].sum(), d.loc[valid & band, w].sum()
        sellers = d.loc[seller & band, w].sum() * movers / movers_valid
        rebuy = d.loc[seller & band & own, w].sum() / d.loc[seller & band, w].sum()
        rb = seller & band & own
        down = d.loc[rb & (d.MVG1COST == '2'), w].sum() / d.loc[rb & d.MVG1COST.isin(['1', '2', '3']), w].sum()
        out[name] = (sellers / owners, rebuy, owners, down)
    return out


main = estimates('WEIGHT')
reps = [estimates(r) for r in REPS]
se = lambda name, j: float(np.sqrt(4 / 160 * sum((r[name][j] - main[name][j]) ** 2 for r in reps)))
bands = {}
for name, lo, hi in BANDS:
    band = (d.age >= lo) & (d.age < hi)
    bands[name] = {'ageLow': lo, 'ageHigh': None if hi == 200 else hi - 1,
                   'saleRate': round(main[name][0], 5), 'saleRateSE': round(se(name, 0), 5),
                   'shareBuyingAgain': round(main[name][1], 4), 'shareBuyingAgainSE': round(se(name, 1), 4),
                   'ownerHouseholdsM': round(main[name][2] / 1e6, 3),
                   'rebuyersCostsDecreased': round(main[name][3], 4), 'rebuyersCostsDecreasedSE': round(se(name, 3), 4),
                   'sampleRebuyersCostReported': int((seller & band & own & d.MVG1COST.isin(['1', '2', '3'])).sum()),
                   'sampleOwners': int((own & band).sum()), 'sampleSellers': int((seller & band).sum())}
out = {
    'fetched': dt.date.today().isoformat(),
    'source': 'U.S. Census Bureau and HUD, American Housing Survey 2023, national PUF v1.1 (flat CSV)',
    'url': URL,
    'zip': {'bytes': len(blob), 'sha256': hashlib.sha256(blob).hexdigest()},
    'method': 'owner households TENURE=1; selling owners HHMOVE=2022 with MVG1STAT=1 and MVG1TEN=1 (previous home owned by the moving household), unreported previous-home items spread within band; buying again = sellers now TENURE=1; weight WEIGHT; SE from REPWEIGHT1-160 (Fay, 4/160); age = householder age at the 2023 interview',
    'downsizing': 'rebuyersCostsDecreased: share of sellers who buy again with MVG1COST=2 (housing costs decreased vs the previous home), unreported spread in proportion; a direction-of-move proxy only, the AHS has no previous-home value or lot size',
    'notCaptured': 'owners who stop being householders (join another household, enter care) and sellers who buy again after more than a year; 2022 a low-mobility year',
    'bands': bands,
    'ownerHouseholdsTotalM': round(sum(b['ownerHouseholdsM'] for b in bands.values()), 2),
}
(ROOT / 'scripts/measures/data/owner-mobility.json').write_text(json.dumps(out, indent=2) + '\n')
print(json.dumps(out, indent=2))
