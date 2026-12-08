# Extracts the sourced starting distributions for the household measures
# (scripts/measures/household-report.mjs) into scripts/measures/data/household-sources.json and
# scripts/measures/data/scf2025-households.csv. Raw files were fetched 2026-12-07 into
# scripts/measures/data/ (the large raw files are not committed; refetch with the commands below):
#   dfa/            Federal Reserve Distributional Financial Accounts, all files (dfa.zip,
#                   https://www.federalreserve.gov/releases/z1/dataviz/download/zips/dfa.zip),
#                   latest quarter 2025:Q3.
#   epi/            EPI State of Working America Data Library, version 2026.11.17
#                   (https://github.com/Economic/data/releases/latest/download/epi_swa_data_library.zip):
#                   hourly_wage_percentiles.csv, hourly_wage_average.csv (CPS-ORG, 2025).
#   bls-ecec/       BLS Employer Costs for Employee Compensation flat files
#                   (https://download.bls.gov/pub/time.series/cm/), cm.data.0.Current.
#   wid/            World Inequality Database bulk file, US members only (WID_data_US.csv,
#                   WID_metadata_US.csv; scripts/measures/zip-range.py on
#                   https://wid.world/bulk_download/wid_all_data.zip). Pre-tax national income
#                   shares, equal-split adults (sptinc992j): Piketty, Saez and Zucman (2018) series as
#                   updated by Blanchet, Saez and Zucman (realtime inequality), g-percentiles.
#   NIPA national income by type, FY2025 (2024Q4-2025Q3 average of SAAR quarters), FRED CSVs in
#                   data/ (https://fred.stlouisfed.org/graph/fredgraph.csv?id=ID): NICUR national
#                   income, COFC consumption of fixed capital, COE compensation of employees,
#                   PROPINC proprietors' income, RENTIN rental income of persons, CPROFIT corporate
#                   profits (IVA, CCAdj), W255RC1Q027SBEA net interest and miscellaneous payments.
#   SCF 2025 public extract, SCFP2025.csv (Federal Reserve Survey of Consumer Finances 2025,
#                   summary extract), read from the docs repository (argument 1, default below).
# Deterministic; no randomness.
# Run: python3 -I scripts/measures/household-sources.py [path/to/SCFP2025.csv]
import csv, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, 'data')
SCF_REL = os.path.join('docs', 'lvt-research', 'data', '2026-12-04', 'scf2025', 'SCFP2025.csv')
# Default: docs/ in the repository root, or in the main checkout when run from a worktree.
SCF = sys.argv[1] if len(sys.argv) > 1 else next((p for p in (os.path.join(HERE, '..', '..', SCF_REL), os.path.join(HERE, '..', '..', '..', '..', '..', SCF_REL)) if os.path.exists(p)), SCF_REL)
out = {}

# DFA 2025:Q3, households by wealth group and by income group: net worth, corporate equities and
# mutual funds, DC pensions, unincorporated business, real estate; $ millions; household counts.
def dfa(name):
    rows = [r for r in csv.DictReader(open(os.path.join(DATA, 'dfa', name))) if r['Date'] == '2025:Q3']
    keep = ['Net worth', 'Corporate equities and mutual fund shares', 'DC pension entitlements', 'Unincorporated businesses', 'Real estate', 'Liabilities']
    det = {r['Category']: r for r in csv.DictReader(open(os.path.join(DATA, 'dfa', name.replace('-levels', '-levels-detail')))) if r['Date'] == '2025:Q3'}
    return {r['Category']: {**{k: float(r[k]) * 1e6 for k in keep}, 'households': float(det[r['Category']]['Household count'])} for r in rows}
out['dfa2025q3'] = {'byWealth': dfa('dfa-networth-levels.csv'), 'byIncome': dfa('dfa-income-levels.csv')}

# EPI hourly wage percentiles, 2025, nominal (CPS-ORG); average hourly wage 2025.
epi = {}
for r in csv.DictReader(open(os.path.join(DATA, 'epi', 'hourly_wage_percentiles.csv'))):
    if r['year'] == '2025' and r['geo_type'] == 'national' and r['group'] == 'Wage percentile' and r['measure'] == 'Nominal hourly wage':
        epi[r['group_value'].split(' ')[0]] = float(r['value'])
avg = [float(r['value']) for r in csv.DictReader(open(os.path.join(DATA, 'epi', 'hourly_wage_average.csv')))
       if r['year'] == '2025' and r['geo_type'] == 'national' and r['group_value'] == 'Overall' and r['measure'] == 'Average nominal hourly wage']
out['epi2025'] = {'percentiles': epi, 'average': avg[0] if avg else None}

# ECEC civilian workers, 2025 Q3: wages, benefits and health insurance as % of total compensation.
ecec = {}
for line in open(os.path.join(DATA, 'bls-ecec', 'cm.data.0.Current')):
    f = [x.strip() for x in line.split('\t')]
    if f[1:3] == ['2025', 'Q03'] and f[0] in ('CMU1020000000000P', 'CMU1030000000000P', 'CMU1150000000000P', 'CMU1210000000000P'):
        ecec[f[0]] = float(f[3]) / 100
out['ecec2025q3'] = {'wagesShare': ecec['CMU1020000000000P'], 'benefitsShare': ecec['CMU1030000000000P'],
                     'healthShare': ecec['CMU1150000000000P'], 'legallyRequiredShare': ecec['CMU1210000000000P']}

# WID pre-tax national income shares by g-percentile, equal-split adults, latest full year.
g = {}
for r in csv.reader(open(os.path.join(DATA, 'wid', 'WID_data_US.csv')), delimiter=';'):
    if r[1] == 'sptinc992j' and r[3] in ('2024', '2025') and r[2].startswith('p'):
        g.setdefault(r[3], {})[r[2]] = float(r[4])
def share(yr, lo, hi):
    pts = g[yr]
    if f'p{lo}p{hi}' in pts: return pts[f'p{lo}p{hi}']
    return sum(pts[f'p{a}p{a + 1}'] for a in range(lo, hi))
# WID adult population (individuals aged 20+, npopul992i), the equal-split-adult base PSZ use.
out['widAdults'] = {r[3]: float(r[4]) for r in csv.reader(open(os.path.join(DATA, 'wid', 'WID_data_US.csv')), delimiter=';')
                    if r[1] == 'npopul992i' and r[2] == 'p0p100' and r[3] in ('2024', '2025')}
out['widTopPt1'] = {yr: g[yr]['p99.9p100'] for yr in sorted(g) if 'p99.9p100' in g[yr]}
out['widPretax'] = {yr: {'bottom50': share(yr, 0, 50), 'p50p80': share(yr, 50, 80), 'p80p99': share(yr, 80, 99), 'top1': g[yr]['p99p100']}
                    for yr in sorted(g)}
# NIPA FY2025 national income by type, $ billions (SAAR quarterly average, 2024Q4-2025Q3).
def fy2025(i):
    rows = list(csv.reader(open(os.path.join(DATA, i + '.csv'))))[1:]
    v = [float(x) for d, x in rows if d[:7] in ('2024-10', '2025-01', '2025-04', '2025-07')]
    assert len(v) == 4, i
    return round(sum(v) / 4, 1)
out['nipaFy2025'] = {k: fy2025(i) for k, i in [('nationalIncome', 'NICUR'), ('cfc', 'COFC'), ('compensation', 'COE'), ('proprietors', 'PROPINC'),
                                                ('rental', 'RENTIN'), ('corporateProfits', 'CPROFIT'), ('netInterest', 'W255RC1Q027SBEA')]}
# Calendar 2015 national income, to scale PSZ's 2015 property-tax total (appendix B.4.3).
ni = [float(x) for d, x in list(csv.reader(open(os.path.join(DATA, 'NICUR.csv'))))[1:] if d[:4] == '2015']
out['nipaFy2025']['nationalIncome2015'] = round(sum(ni) / len(ni), 1)
json.dump(out, open(os.path.join(DATA, 'household-sources.json'), 'w'), indent=1)

# SCF 2025 households: weight (already divided across the five implicates), income, net worth,
# equity (direct and indirect), business interests, primary residence value, adults (1, or 2 if
# married or living with a partner), children; income by source (wages; business, farm and
# self-employment; interest and dividends; capital gains; Social Security and pensions; other
# transfers); head's age; financial assets; retirement accounts; other residential and
# nonresidential real estate; mortgage and home-equity debt; all debt.
rows = list(csv.DictReader(open(SCF)))
with open(os.path.join(DATA, 'scf2025-households.csv'), 'w', newline='') as f:
    w = csv.writer(f)
    w.writerow(['implicate', 'wgt', 'income', 'networth', 'equity', 'bus', 'houses', 'adults', 'kids',
                'wageinc', 'businc', 'intdiv', 'kginc', 'ssret', 'transf', 'age', 'fin', 'retq', 'oresre', 'nnresre', 'mrthel', 'debt'])
    for r in rows:
        w.writerow([r['Y1'][-1], round(float(r['WGT']), 3), round(float(r['INCOME'])), round(float(r['NETWORTH'])),
                    round(float(r['EQUITY'])), round(float(r['BUS'])), round(float(r['HOUSES'])), 1 + (1 if r['MARRIED'] == '1' else 0), int(r['KIDS']),
                    *[round(float(r[c])) for c in ('WAGEINC', 'BUSSEFARMINC', 'INTDIVINC', 'KGINC', 'SSRETINC', 'TRANSFOTHINC', 'AGE', 'FIN', 'RETQLIQ', 'ORESRE', 'NNRESRE', 'MRTHEL', 'DEBT')]])
print('wrote household-sources.json and scf2025-households.csv', len(rows))
