# Red team, FINDINGS 3.7 follow-up (2026-11-30): cost of holding sole community hospitals (SCH,
# incl. essential access community hospitals) and rural referral centers (RRC) harmless at 150% of
# Medicare, on top of rate150-narrow (critical access + safety net).
# Data: CMS cost reports 2023 (same calibration as scripts/health-hospitals.py and
# scripts/redteam-hospital-repricing.py, copied below); SCH/RRC flags from the CMS FY 2026 IPPS
# Final Rule Impact File, Provider Type (cms.gov/files/zip/fy2026-ipps-fr-impact-file.zip,
# downloaded 2026-11-30, kept at scripts/output/redteam-data/fy2026-ipps-fr-impact-file.txt).
# Output: top-up share of the hospital saving (the engine's HOLD_HARMLESS definition) on two bases:
# the engine's current basis (all non-Medicare, non-Medicaid revenue repriced as commercial) and the
# private-only basis of FINDINGS 3.7. Writes scripts/output/redteam-hospital-protection.json.
import csv, json, statistics as st

SRC = 'docs/health-research/data/CostReport_2023_Final.csv'
IMPACT = 'scripts/output/redteam-data/fy2026-ipps-fr-impact-file.txt'
MEDICARE_PCR, CAH_PCR = 0.82, 1.01
NHE_MEDICARE_SHARE, NHE_MEDICAID_SHARE = 439.8 / 1634.7, 318.9 / 1634.7
HOSPITAL_NHE_2024, NHE_2024 = 1634.7e9, 5278.6e9
RATE, UNINS_COLLECT = 1.5, 0.8


def num(x):
    try:
        return float(x)
    except ValueError:
        return 0.0


f = open(IMPACT, encoding='latin-1'); next(f)
ptype = {r['Provider Number'].strip().zfill(6): r['Provider Type'].strip() for r in csv.DictReader(f, delimiter='\t')}
SCH_TYPES, RRC_TYPES = {'16', '17', '21', '22'}, {'7', '17', '22'}

raw = [r for r in csv.DictReader(open(SRC, newline='', encoding='latin-1')) if r['CCN Facility Type'] in ('STH', 'CAH')]
H = []
for r in raw:
    npr, cost = num(r['Net Patient Revenue']), num(r['Total Costs'])
    days = num(r['Hospital Total Days (V + XVIII + XIX + Unknown) For Adults & Peds'])
    if npr <= 0 or cost <= 0 or days <= 0 or npr + num(r['Total Other Income']) <= 0:
        continue
    ccn = r['Provider CCN'].strip().zfill(6)
    H.append({
        'ccn': ccn, 'rural': r['Rural Versus Urban'] == 'R', 'cah': r['CCN Facility Type'] == 'CAH',
        'sch': ptype.get(ccn) in SCH_TYPES, 'rrc': ptype.get(ccn) in RRC_TYPES, 'inImpact': ccn in ptype,
        'npr': npr, 'cost': cost, 'other': num(r['Total Other Income']), 'net': num(r['Net Income']),
        'ffsShare': min(1, num(r['Hospital Total Days Title XVIII For Adults & Peds']) / days),
        'mcdRev': max(0, num(r['Net Revenue from Medicaid'])),
        'mcdCost': max(0, num(r['Medicaid Charges']) * num(r['Cost To Charge Ratio'])),
        'uninsCost': max(0, num(r['Cost of Uncompensated Care'])),
    })
k = NHE_MEDICARE_SHARE * sum(h['npr'] for h in H) / sum(h['ffsShare'] * h['npr'] for h in H)
km = NHE_MEDICAID_SHARE * sum(h['npr'] for h in H) / sum(h['mcdRev'] for h in H)
for h in H:
    h['pcr'] = CAH_PCR if h['cah'] else MEDICARE_PCR
    h['mcdRev'] *= km; h['mcdCost'] *= km
    h['mcrRev'] = min(0.9, k * h['ffsShare']) * h['npr']
    h['mcrCost'] = h['mcrRev'] / h['pcr']
    h['comRev'] = max(0, h['npr'] - h['mcrRev'] - h['mcdRev'])
    h['comCost'] = max(0.02 * h['cost'], h['cost'] - h['mcrCost'] - h['mcdCost'] - h['uninsCost'])
    h['vCom'], h['vMcd'], h['vUnins'] = (h[c] * h['pcr'] for c in ('comCost', 'mcdCost', 'uninsCost'))
    h['u65Rev'] = h['comRev'] + h['mcdRev']
    h['snShare'] = (h['mcdCost'] + h['uninsCost']) / h['cost']
    h['margin'] = h['net'] / (h['npr'] + h['other'])
sn_cut = sorted(h['snShare'] for h in H)[int(0.75 * len(H))]
for h in H:
    h['narrow'] = h['cah'] or h['snShare'] >= sn_cut
scale = HOSPITAL_NHE_2024 / sum(h['npr'] for h in H)
S_PRIV = 558.9e9 / (sum(h['comRev'] for h in H) * scale)

SETS = {
    'narrow (CAH + safety net)': lambda h: h['narrow'],
    'narrow + SCH': lambda h: h['narrow'] or h['sch'],
    'narrow + SCH + rural RRC': lambda h: h['narrow'] or h['sch'] or (h['rrc'] and h['rural']),
    'narrow + SCH + all RRC': lambda h: h['narrow'] or h['sch'] or h['rrc'],
    'broad (all rural + safety net)': lambda h: h['rural'] or h['snShare'] >= sn_cut,
}


def new_u65(h, s, prot):
    new = RATE * (s * h['vCom'] + h['vMcd'] + h['vUnins']) + (1 - s) * h['comRev']
    return max(new, h['u65Rev']) if prot else new


out = {'hospitals': len(H), 'matchedToImpactFile': sum(h['inImpact'] for h in H),
       'sch': sum(h['sch'] for h in H), 'rrc': sum(h['rrc'] for h in H),
       'ruralRrc': sum(h['rrc'] and h['rural'] for h in H), 'privateShare': round(S_PRIV, 3), 'bases': {}}
for basis, s, uc in (('engine basis (all residual commercial, uninsured collect 0)', 1.0, 0.0),
                     ('private-only basis (FINDINGS 3.7, uninsured collect 0.8x)', S_PRIV, UNINS_COLLECT)):
    saving = -sum(new_u65(h, s, False) - RATE * h['vUnins'] - h['u65Rev'] for h in H) * scale
    rows = {}
    for name, f_ in SETS.items():
        hh = sum(new_u65(h, s, f_(h)) - new_u65(h, s, False) for h in H) * scale
        prot = [h for h in H if f_(h)]
        rural_unprot = [h for h in H if h['rural'] and not f_(h)]
        d = [new_u65(h, s, f_(h)) - h['u65Rev'] - uc * h['vUnins'] for h in H]
        losers10 = sum(x / (h['npr'] + h['other']) < -0.10 for x, h in zip(d, H))
        rows[name] = {
            'protectedHospitals': len(prot),
            'topUpShareOfSaving': round(hh / saving, 3),
            'topUp$B': round(hh / 1e9, 1),
            'topUpPctNhe': round(hh / NHE_2024 * 100, 2),
            'ruralUnprotected': len(rural_unprot),
            'ruralUnprotectedPctOfRural': round(len(rural_unprot) / sum(h['rural'] for h in H) * 100, 1),
            'hospitalsLosingOver10pctRevenue': losers10,
        }
    out['bases'][basis] = {'grossSaving$B': round(saving / 1e9, 1), 'grossSavingPctNhe': round(saving / NHE_2024 * 100, 2), 'sets': rows}
json.dump(out, open('scripts/output/redteam-hospital-protection.json', 'w'), indent=1)
print(json.dumps(out, indent=1))

# Rural hospitals outside each protection set that lose more than 10% of revenue (private-only basis).
for name, f_ in SETS.items():
    R = [h for h in H if h['rural']]
    lose = [h for h in R if not f_(h) and (new_u65(h, S_PRIV, False) - h['u65Rev'] - UNINS_COLLECT * h['vUnins']) / (h['npr'] + h['other']) < -0.10]
    print(f"{name}: rural unprotected losing >10% of revenue {len(lose)} of {len(R)} rural ({len(lose) / len(R) * 100:.1f}%)")

# Full HOLD_HARMLESS table on both bases, for the engine's rates (engine keys: narrow, broad, narrow-sch).
ENGINE_SETS = {'narrow': SETS['narrow (CAH + safety net)'], 'broad': SETS['broad (all rural + safety net)'], 'narrow-sch': SETS['narrow + SCH']}
table = {}
for basis, s in (('engine', 1.0), ('privateOnly', S_PRIV)):
    table[basis] = {}
    for key, f_ in ENGINE_SETS.items():
        table[basis][key] = {}
        for rate in (1.23, 1.42, 1.5, 1.6):
            RATE = rate
            saving = -sum(new_u65(h, s, False) - rate * h['vUnins'] - h['u65Rev'] for h in H)
            hh = sum(new_u65(h, s, f_(h)) - new_u65(h, s, False) for h in H)
            table[basis][key][rate] = {'share': round(hh / saving, 3), 'topUpPctNhe': round(hh * scale / NHE_2024 * 100, 3), 'savingPctNhe': round(saving * scale / NHE_2024 * 100, 3)}
RATE = 1.5
out['holdHarmlessTable'] = table
json.dump(out, open('scripts/output/redteam-hospital-protection.json', 'w'), indent=1)
print(json.dumps(table, indent=1))
