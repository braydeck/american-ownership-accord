"""Red team, 3.12 arrivals (2026-12-04): earnings path of a points-selected intake, from Canada's tax records.

Sources (Statistics Canada Web Data Service, fetched 2026-12-04; raw responses cached in
scripts/output/redteam-arrival-canada-raw.json, refetched only with --refresh):
  Table 43-10-0026-01, Income of immigrant tax-filers by admission category and tax year (Longitudinal Immigration
    Database, 2023 constant dollars). Canada, both sexes, all pre-admission experience (and 'without pre-admission
    experience'), all languages; admission years 2009-2022; economic principal applicants and economic spouses and
    dependants, and all admission categories together; median employment income, incidence of employment income, number of tax-filers; tax years to 2023.
  Table 11-10-0239-01, Income of individuals (Canadian Income Survey, 2024 constant dollars). Canada, 15 and over and
    25-54, employment income: median excluding zeros, number of persons, number with income. Moved to 2023 dollars
    by CPI all-items 157.1 / 160.9 (Table 18-10-0005-01).
Measure: median employment income times the share with employment income, immigrants over Canadians 15 and over.
It stands in for mean earnings per adult, which the tables do not give. The 15-and-over comparison is the one that
matches the engine: arrivalOutputWeight is output per added resident against output per resident, and both
populations include non-working adults (Canadians 15+ include retirees; the engine's arrivals keep the DHS age mix,
about as many children as residents). The 25-54 comparison is reported as a strict lower end.
Blend: principal applicants and spouses/dependants weighted by tax-filers in the cohort's first full year, which
counts adults and working teenagers, not young children.
Years since admission: Canada's '1 year' is the first full tax year after landing, the engine's t = 0 (the arrival
year's cohort enters arrivalOutputWeight at t = 0). Values are averaged over the admission cohorts observed at each
t; t = 1-10 have 5-14 cohorts. Held flat after t = 10.
"""
import json, statistics as st, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'scripts/output/redteam-arrival-canada-raw.json'
OUT = ROOT / 'scripts/output/redteam-arrival-canada.json'
URL = 'https://www150.statcan.gc.ca/t1/wds/rest/getDataFromCubePidCoordAndLatestNPeriods'
CPI_2023, CPI_2024 = 157.1, 160.9
PA, SD = 6, 12          # admission category members
ALL_PRE, NO_PRE = 1, 7  # pre-admission experience members
ALL_CAT = 1             # all admission categories (economic, family, refugees, other)
ADM = range(2, 16)      # member 2 = admission year 2009 ... 15 = 2022
adm_year = lambda m: 2007 + m


def post(body):
    if len(body) > 100: return post(body[:100]) + post(body[100:])
    r = subprocess.run(['curl', '-s', '-m', '120', '-A', 'Mozilla/5.0', '-X', 'POST', '-H', 'Content-Type: application/json',
                        '-d', json.dumps(body), URL], check=True, capture_output=True, text=True)
    return json.loads(r.stdout)


if '--refresh' in sys.argv or not RAW.exists():
    imm = post([{'productId': 43100026, 'coordinate': f'1.1.{p}.1.{a}.{c}.{s}.0.0.0', 'latestN': 15}
                for p in (ALL_PRE, NO_PRE) for a in ADM for c in (PA, SD, ALL_CAT) for s in (1, 3, 6)])
    can = post([{'productId': 11100239, 'coordinate': f'1.{g}.1.3.{s}.0.0.0.0.0', 'latestN': 16} for g in (1, 3) for s in (1, 2, 5)])
    RAW.write_text(json.dumps({'fetched': '2026-12-04', 'imm': imm, 'can': can}))
raw = json.loads(RAW.read_text())

imm = {}
for x in raw['imm']:
    o = x['object']; c = [int(v) for v in o['coordinate'].split('.')]
    for p in o['vectorDataPoint']:
        if p['value'] is not None: imm[(c[2], c[4], c[5], c[6], int(p['refPer'][:4]))] = p['value']
can = {}
for x in raw['can']:
    o = x['object']; c = [int(v) for v in o['coordinate'].split('.')]
    for p in o['vectorDataPoint']: can[(c[1], c[4], int(p['refPer'][:4]))] = p['value']
canMean = lambda g, y: can[(g, 5, y)] * CPI_2023 / CPI_2024 * can[(g, 2, y)] / can[(g, 1, y)]  # median x incidence, 2023 $


def path(pre, cats, g):
    """Average over cohorts of (filer-weighted median x incidence) / Canadian median x incidence, t = 1..14."""
    out = {}
    for t in range(1, 15):
        vals = []
        for a in ADM:
            y = adm_year(a) + t
            if y > 2023: continue
            num = den = 0
            ok = True
            for c in cats:
                k = (pre, a, c)
                w = imm.get(k + (1, adm_year(a) + 1))
                if w is None or k + (3, y) not in imm or k + (6, y) not in imm: ok = False; break
                num += w * imm[k + (3, y)] * imm[k + (6, y)] / 100; den += w
            if ok: vals.append(num / den / canMean(g, y))
        if vals: out[t] = {'ratio': round(st.mean(vals), 3), 'cohorts': len(vals)}
    return out


res = {'notes': __doc__.strip().split('\n\n')[0], 'paths': {}}
for name, pre, cats in [('economic, principal applicants and spouses', ALL_PRE, (PA, SD)), ('principal applicants', ALL_PRE, (PA,)),
                        ('spouses and dependants', ALL_PRE, (SD,)), ('all immigrants, every admission category', ALL_PRE, (ALL_CAT,)), ('economic, no pre-admission experience in Canada', NO_PRE, (PA, SD))]:
    res['paths'][name] = {'vsAll15plus': path(pre, cats, 1), 'vsAge25to54': path(pre, cats, 3)}
# Engine weights: t = 0..9 from Canada's years 1..10, flat after.
res['engineWeights'] = {k: [v['vsAll15plus'][t]['ratio'] for t in range(1, 11)] for k, v in res['paths'].items()}
res['filerShareSpouses'] = {adm_year(a): round(imm[(ALL_PRE, a, SD, 1, adm_year(a) + 1)] / (imm[(ALL_PRE, a, SD, 1, adm_year(a) + 1)] + imm[(ALL_PRE, a, PA, 1, adm_year(a) + 1)]), 3) for a in ADM}
res['incidenceCanada15plus'] = {y: round(can[(1, 2, y)] / can[(1, 1, y)], 3) for y in range(2010, 2024)}
OUT.write_text(json.dumps(res, indent=1))
for k, v in res['paths'].items():
    print(k, '| vs 15+:', {t: v['vsAll15plus'][t]['ratio'] for t in (1, 3, 5, 10)}, '| vs 25-54:', {t: v['vsAge25to54'][t]['ratio'] for t in (1, 5, 10)})
print('spouse share of filers:', res['filerShareSpouses'])
