# Extracts the sourced inputs for the top-end scoring alternatives and provisions (src/lib/top-end.js,
# src/lib/brackets.js SOI_NET_GAIN_SHARE) into scripts/measures/data/top-end-sources.json.
# Raw files were fetched 2026-12-09 into scripts/measures/data/top-end/ (not committed; refetch with
# the URLs below):
#   22in14ar.xls, 23in14ar.xls  IRS SOI Table 1.4, all returns, sources of income by size of AGI,
#                               tax years 2022 and 2023 (https://www.irs.gov/pub/irs-soi/22in14ar.xls,
#                               https://www.irs.gov/pub/irs-soi/23in14ar.xls).
#   Tax-Expenditures-FY2027.pdf U.S. Treasury, Office of Tax Analysis, Tax Expenditures FY2027
#                               (December 16, 2025), Table 1
#                               (https://home.treasury.gov/system/files/131/Tax-Expenditures-FY2027.pdf).
#   FRB_Z1_csv.zip              Federal Reserve Z.1 Financial Accounts, all series
#                               (https://www.federalreserve.gov/releases/z1/data/FRB_Z1_csv.zip).
#   SCF 2025 summary extract, SCFP2025.csv (Federal Reserve Survey of Consumer Finances 2025), read from
#                               the same place as scripts/measures/household-sources.py (argument 1).
# Needs pdftotext (poppler) for the Treasury table and xlrd for the SOI tables.
# Deterministic; no randomness.
# Run: python3 -I scripts/measures/top-end-sources.py [path/to/SCFP2025.csv]
import csv, hashlib, io, json, os, re, subprocess, sys, zipfile
import xlrd

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'data', 'top-end')
SCF_REL = os.path.join('docs', 'lvt-research', 'data', '2026-12-04', 'scf2025', 'SCFP2025.csv')
SCF = sys.argv[1] if len(sys.argv) > 1 else next((p for p in (os.path.join(HERE, '..', '..', SCF_REL), os.path.join(HERE, '..', '..', '..', '..', '..', SCF_REL)) if os.path.exists(p)), SCF_REL)
sha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
out = {'files': {}}

# 1. Net capital gain as a share of AGI by BRACKETS row. Net capital gain = capital gain distributions
# reported on Form 1040 + Schedule D taxable net gain - taxable net loss (Table 1.4 columns 36, 38, 40;
# column 2 is AGI less deficit). SOI classes map to BRACKETS rows as WAGE_SHARE does (income-tax.js),
# except that the $0-10K row leaves out returns with no AGI, whose AGI is negative.
ROWS = [[10, 11], [12], [13, 14], [15, 16], [17], [18], [19], [20], [20], [21], [22], [23, 24], [25], [26], [27]]
LABELS = ['$1 under $5,000', '$10,000 under $15,000', '$15,000 under $20,000', '$25,000 under $30,000', '$40,000 under $50,000',
          '$50,000 under $75,000', '$75,000 under $100,000', '$100,000 under $200,000', '$100,000 under $200,000',
          '$200,000 under $500,000', '$500,000 under $1,000,000', '$1,000,000 under $1,500,000', '$2,000,000 under $5,000,000',
          '$5,000,000 under $10,000,000', '$10,000,000 or more']
for ty, name in [(2022, '22in14ar.xls'), (2023, '23in14ar.xls')]:
    path = os.path.join(RAW, name)
    s = xlrd.open_workbook(path).sheet_by_index(0)
    v = lambda r, c: float(s.cell_value(r, c) or 0)
    for rows, lab in zip(ROWS, LABELS):
        assert s.cell_value(rows[0], 0).strip() == lab, (name, rows, s.cell_value(rows[0], 0))
    gain = lambda r: v(r, 36) + v(r, 38) - v(r, 40)
    shares = [round(sum(gain(r) for r in rows) / sum(v(r, 2) for r in rows), 4) for rows in ROWS]
    out[f'soiNetGainShare{ty}'] = shares
    out[f'soiNetGainTotal{ty}'] = {'netCapitalGain_B': round(gain(8) / 1e6, 1), 'agi_B': round(v(8, 2) / 1e6, 1)}
    out['files'][name] = {'url': f'https://www.irs.gov/pub/irs-soi/{name}', 'sha256': sha(path)}

# 2. Treasury tax expenditures, $ millions, FY2025-FY2035 and the FY2026-35 total: Table 1 (all
# taxpayers), then the corporate and individual tables, in that order in the document. The Accord has
# no corporate income tax, so the individual line is the base.
pdf = os.path.join(RAW, 'Tax-Expenditures-FY2027.pdf')
txt = subprocess.run(['pdftotext', '-layout', pdf, '-'], capture_output=True, text=True, check=True).stdout
def te_lines(no, title):
    found = []
    for l in txt.splitlines():
        if re.match(rf'\s*{no}\s+{re.escape(title)}', l):
            nums = [int(x.replace(',', '')) for x in re.findall(r'\d[\d,]*', l[l.index(title) + len(title):])]
            if len(nums) == 12: found.append({'byFiscalYear_M': dict(zip(range(2025, 2036), nums[:11])), 'total2026to2035_M': nums[11]})
    assert len(found) == 3, (title, len(found))
    return {'title': title, 'total': found[0], 'corporate': found[1], 'individual': found[2]}
out['treasuryTE'] = {
    'stepUpAtDeath': te_lines(75, 'Step-up basis of capital gains at death'),
    'carryoverGifts': te_lines(76, 'Carryover basis of capital gains on gifts'),
    'likeKind': te_lines(78, 'Deferral of capital gains from like-kind exchanges'),
}
out['files']['Tax-Expenditures-FY2027.pdf'] = {'url': 'https://home.treasury.gov/system/files/131/Tax-Expenditures-FY2027.pdf', 'sha256': sha(pdf)}

# 3. Fed Z.1, households and nonprofits, security credit (liabilities), year-end levels, $ millions:
# margin accounts at brokers and dealers (FL153167005.A) and margin loans due to U.S. depository
# institutions (FL153168015.A). The Z.1 household sector includes nonprofits and domestic hedge funds.
z = os.path.join(RAW, 'FRB_Z1_csv.zip')
want = {'Z1/Z1/FL153167005.A': 'marginAtBrokers', 'Z1/Z1/FL153168015.A': 'marginLoansBanks'}
z1 = {}
with zipfile.ZipFile(z) as zf:
    for row in csv.reader(io.TextIOWrapper(zf.open('Z1.csv'), encoding='utf-8-sig')):
        if row[0] in want and row[-2] in ('2024-12-31', '2025-12-31'):
            z1.setdefault(want[row[0]], {})[row[-2][:4]] = float(row[-1])
out['z1SecurityCredit_M'] = z1
out['files']['FRB_Z1_csv.zip'] = {'url': 'https://www.federalreserve.gov/releases/z1/data/FRB_Z1_csv.zip', 'sha256': sha(z)}

# 4. SCF 2025: borrowing above $5M and unrealized gains. WGT sums to households across the five
# implicates. DEBT is all household debt; KGTOTAL unrealized capital gains (homes, other real estate,
# businesses, stocks and funds). Per person: a married or partnered household's debt and gains split
# equally between two adults.
R = list(csv.DictReader(open(SCF)))
g = lambda r, k: float(r[k])
W = sum(g(r, 'WGT') for r in R)
def above(line, per_person):
    tot = cap = hh = 0.0
    for r in R:
        a = 2 if per_person and r['MARRIED'] == '1' else 1
        ex = max(0.0, g(r, 'DEBT') / a - line) * a
        if ex > 0:
            hh += g(r, 'WGT')
            tot += g(r, 'WGT') * ex
            cap += g(r, 'WGT') * min(ex, max(0.0, g(r, 'KGTOTAL')))
    return {'households': round(hh), 'excessDebt_B': round(tot / 1e9, 2), 'excessCappedAtUnrealizedGains_B': round(cap / 1e9, 2)}
ranked = sorted(R, key=lambda r: g(r, 'NETWORTH'))
cum, top = 0.0, []
for r in ranked:
    cum += g(r, 'WGT')
    if cum / W > 0.999: top.append(r)
tot = lambda rows, k: round(sum(g(r, 'WGT') * g(r, k) for r in rows) / 1e9, 1)
out['scf2025'] = {
    'households_M': round(W / 1e6, 2),
    'borrowingAbove5M_perPerson': above(5e6, True),
    'borrowingAbove5M_perHousehold': above(5e6, False),
    'topPt1ByNetWorth_B': {k: tot(top, k) for k in ['DEBT', 'MRTHEL', 'RESDBT', 'OTHLOC', 'ODEBT', 'KGTOTAL', 'KGSTMF', 'KGBUS', 'TRUSTS', 'NETWORTH']},
    'all_B': {k: tot(R, k) for k in ['DEBT', 'ODEBT', 'OTHLOC', 'KGTOTAL', 'TRUSTS', 'NETWORTH']},
    'url': 'https://www.federalreserve.gov/econres/scfindex.htm (SCFP2025 summary extract)',
}
with open(os.path.join(HERE, 'data', 'top-end-sources.json'), 'w') as f:
    json.dump(out, f, indent=1)
print(json.dumps({k: v for k, v in out.items() if k != 'files'}, indent=1))
