"""Average maturity of marketable Treasury debt, for the rollover of the debt feedback on the Treasury
rate (card 6; src/lib/macro/inputs.js DEBT_AVERAGE_MATURITY_YEARS).

Source: U.S. Treasury, Bureau of the Fiscal Service, Monthly Statement of the Public Debt (MSPD),
Table III (detail of marketable Treasury securities outstanding), through the Fiscal Data API:
  https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/debt/mspd/mspd_table_3_market
Record dates 2025-09-30 (end of FY2025, the engine's Year 0) and 2026-11-30 (latest, a check).
Raw responses are stored in scripts/measures/data/treasury/; the result is written to
scripts/measures/data/treasury/debt-maturity.json.

Method: weighted average remaining maturity = sum over securities of outstanding amount x (maturity
date - record date) / total outstanding, every bill, note, bond, TIPS and FRN line with a CUSIP and
a maturity date (subtotal and total lines left out). FRNs are counted to maturity, not to their
next rate reset (Treasury's WANRR in the TBAC presentation counts them to the reset); TIPS at their
inflation-adjusted outstanding amount. Also reported: the share maturing within 12 months, and the
maturity profile used by the engine (inputs.js DEBT_MATURITY_PROFILE): the share of the counted
outstanding amount maturing in each year bucket (0,1], (1,2], ..., (29,30] years after the record
date (a security maturing exactly on a bucket edge falls in the lower bucket). FRNs reprice at their
weekly reset (the 13-week bill auction rate, reset every week), so the profile the engine uses counts
them in the first bucket (maturityProfileSharesFrnAtReset; 33.9% within a year at 2025-09-30); the
profile with FRNs counted to maturity is kept beside it (maturityProfileShares, 32.7%).
Treasury publishes the weighted average maturity only as a chart (Treasury Presentation to TBAC,
Q4 2026 refunding, p. 24, WANRR), so the figure is computed from the MSPD detail.

Run: python3 scripts/measures/debt-maturity.py [--offline]   (--offline reuses the stored responses)
No randomness.
"""
import datetime as dt
import math
import json
import pathlib
import sys
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / 'scripts/measures/data/treasury'
API = 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/debt/mspd/mspd_table_3_market'
DATES = ['2025-09-30', '2026-11-30']


def fetch(date):
    path = OUT / f'mspd_table_3_market_{date}.json'
    if '--offline' not in sys.argv:
        url = f'{API}?filter=record_date:eq:{date}&page%5Bsize%5D=10000'
        with urllib.request.urlopen(url, timeout=60) as r:
            path.write_bytes(r.read())
    return json.loads(path.read_text()), path


def maturity(rows, date):
    rd = dt.date.fromisoformat(date)
    tot = wsum = within1 = frn = 0.0
    by = {}
    buckets = [0.0] * 31
    buckets_reset = [0.0] * 31
    for r in rows:
        cusip, mat, amt = r['security_class2_desc'], r['maturity_date'], r['outstanding_amt']
        if mat in (None, 'null') or amt in (None, 'null', '*') or cusip in (None, 'null') or cusip.startswith('Total'):
            continue
        a = float(amt)
        yrs = (dt.date.fromisoformat(mat) - rd).days / 365.25
        if yrs < 0:
            continue
        tot += a
        wsum += a * yrs
        within1 += a if yrs <= 1 else 0
        k = min(30, max(0, math.ceil(yrs) - 1))
        buckets[k] += a
        is_frn = r['security_class1_desc'] == 'Floating Rate Notes'
        buckets_reset[0 if is_frn else k] += a
        frn += a if is_frn and yrs > 1 else 0
        by[r['security_class1_desc']] = by.get(r['security_class1_desc'], 0) + a
    total_line = next(float(r['outstanding_amt']) for r in rows if r['security_class1_desc'] == 'Total Marketable')
    return {
        'recordDate': date,
        'weightedAverageMaturityYears': round(wsum / tot, 4),
        'weightedAverageMaturityMonths': round(12 * wsum / tot, 2),
        'shareMaturingWithin12Months': round(within1 / tot, 4),
        'shareWithin12MonthsFrnAtReset': round((within1 + frn) / tot, 4),
        'maturityProfileShares': [round(b / tot, 6) for b in buckets[:30]] + ([round(buckets[30] / tot, 6)] if buckets[30] else []),
        'maturityProfileSharesFrnAtReset': [round(b / tot, 6) for b in buckets_reset[:30]] + ([round(buckets_reset[30] / tot, 6)] if buckets_reset[30] else []),
        'outstandingCountedMillions': round(tot, 1),
        'totalMarketableLineMillions': round(total_line, 1),
        'mixShares': {k: round(v / tot, 4) for k, v in by.items()},
    }


OUT.mkdir(parents=True, exist_ok=True)
results = []
for d in DATES:
    data, path = fetch(d)
    res = maturity(data['data'], d)
    res['file'] = str(path.relative_to(ROOT))
    res['url'] = f'{API}?filter=record_date:eq:{d}&page[size]=10000'
    results.append(res)
summary = {
    'fetched': dt.date.today().isoformat() if '--offline' not in sys.argv
    else json.loads((OUT / 'debt-maturity.json').read_text()).get('fetched', 'offline rerun'),
    'source': 'U.S. Treasury, Bureau of the Fiscal Service, Monthly Statement of the Public Debt, Table III (marketable), Fiscal Data API',
    'method': 'outstanding-weighted average remaining maturity of every marketable security line with a CUSIP; FRNs to maturity; TIPS at inflation-adjusted outstanding',
    'used': {'value': results[0]['weightedAverageMaturityYears'], 'recordDate': DATES[0],
             'note': 'end of FY2025, the engine Year 0; inputs.js DEBT_AVERAGE_MATURITY_YEARS (the earlier single-rate rollover, kept for comparison)'},
    'usedProfile': {'shares': results[0]['maturityProfileSharesFrnAtReset'], 'recordDate': DATES[0],
                    'note': 'share repricing in year bucket k = (k-1, k] years after 2025-09-30, FRNs in the first bucket (weekly reset); inputs.js DEBT_MATURITY_PROFILE (the default rollover)'},
    'earlierProfile': {'shares': results[0]['maturityProfileShares'], 'recordDate': DATES[0],
                       'note': 'FRNs counted to maturity; inputs.js DEBT_MATURITY_PROFILE_FRN_TO_MATURITY (p.macroDebtFrnAtReset = false)'},
    'corroboration': 'Treasury Presentation to TBAC, Q4 2026 refunding (https://home.treasury.gov/system/files/221/TreasuryPresentationToTBACQ42026.pdf), p. 24: WANRR chart, values not printed',
    'results': results,
}
(OUT / 'debt-maturity.json').write_text(json.dumps(summary, indent=2) + '\n')
print(json.dumps(summary, indent=2))
