# Red team, FINDINGS 3.7 (2026-11-30): variant of scripts/health-hospitals.py that reprices only the
# private-insurance share (0.629) of hospitals' non-Medicare, non-Medicaid revenue and credits today's
# uninsured collections at CBO's 0.8x Medicare. Prints results; writes nothing.
"""Hospital-level check of the Healthcare Supplement's provider payment levels.

Data: CMS Hospital Provider Cost Report public use file, 2023 (data.cms.gov, "Hospital Provider
Cost Report : 2023-12-06", CostReport_2023_Final.csv, downloaded 2026-10-30), short-term acute
(STH) and critical access (CAH) hospitals. Kept locally at
docs/health-research/data/CostReport_2023_Final.csv (gitignored).

What the Supplement changes for a hospital: patients under 65 (today's privately insured, Medicaid
and uninsured patients) are paid by the Health Fund; Medicare patients are unchanged.

Per hospital, from the cost report:
  - Medicaid revenue: "Net Revenue from Medicaid" (Worksheet S-10) [S]; Medicaid cost: Medicaid
    charges x cost-to-charge ratio [S]. S-10 totals 11% of the sample's revenue against Medicaid's
    19.5% of hospital spending in CMS NHE Table 7 (2024), likely supplemental and DSH payments
    missing from S-10, so both are scaled by one national factor to the NHE share [D].
  - Uninsured cost: "Cost of Uncompensated Care" (S-10, charity care plus non-Medicare bad debt
    at cost) [S]. Hospitals are assumed to collect nothing net on it [D].
  - Medicare revenue: not reported. Estimated as the hospital's traditional-Medicare share of
    inpatient days times net patient revenue, scaled by one national factor so the sample's
    Medicare share of revenue equals CMS NHE Table 7's 2024 share (439.8 / 1,634.7) [D]. One
    factor for every hospital assumes Medicare Advantage penetration and the outpatient mix are
    the same everywhere [D]; rural areas have lower MA penetration, so this overstates rural
    Medicare shares and understates rural exposure to the commercial cut.
  - Medicare pays 82 cents per dollar of cost (AHA, 2022) [S]; critical access hospitals are paid
    101% of reasonable cost (42 CFR 413.70) [S].
  - Commercial revenue = net patient revenue - Medicare - Medicaid [D]; commercial cost = total
    costs - Medicare, Medicaid and uninsured costs [D]. Commercial price relative to Medicare =
    (commercial revenue / commercial cost) / Medicare's payment-to-cost ratio [D].
Volumes are in Medicare-equivalent dollars: what Medicare would pay for the care (cost x the
Medicare payment-to-cost ratio). Static: 2023 volumes and costs, no added use by the newly insured.

Payment rules for patients under 65:
  rate r    one rate, r x Medicare, for every under-65 patient (formerly uninsured included);
            r = today's national average is the engine's revenue-neutral start
  cap c     each payer's current rate, commercial capped at c x Medicare (Urban 2026 design);
            formerly uninsured paid at the national average rate
  corridor  rate r, with protected hospitals held harmless (no lower under-65 revenue than
            today). narrow: critical access plus safety net; broad: all rural plus safety net.
            Safety net = top quartile of (Medicaid + uncompensated) cost share [D].
Run: python3 scripts/health-hospitals.py  ->  scripts/output/health-hospitals.json
"""
import csv
import json
import statistics as st
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / 'docs/health-research/data/CostReport_2023_Final.csv'
MEDICARE_PCR = 0.82
CAH_PCR = 1.01
NHE_MEDICARE_SHARE = 439.8 / 1634.7
NHE_MEDICAID_SHARE = 318.9 / 1634.7
HOSPITAL_NHE_2024 = 1634.7e9
NHE_2024 = 5278.6e9


def num(x):
    try:
        return float(x)
    except ValueError:
        return 0.0


raw = [r for r in csv.DictReader(open(SRC, newline='', encoding='latin-1')) if r['CCN Facility Type'] in ('STH', 'CAH')]
H = []
for r in raw:
    npr, cost = num(r['Net Patient Revenue']), num(r['Total Costs'])
    days = num(r['Hospital Total Days (V + XVIII + XIX + Unknown) For Adults & Peds'])
    if npr <= 0 or cost <= 0 or days <= 0 or npr + num(r['Total Other Income']) <= 0:
        continue
    H.append({
        'ccn': r['Provider CCN'], 'name': r['Hospital Name'], 'state': r['State Code'],
        'rural': r['Rural Versus Urban'] == 'R', 'cah': r['CCN Facility Type'] == 'CAH',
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
    h['mcdRev'] *= km
    h['mcdCost'] *= km
    h['mcrRev'] = min(0.9, k * h['ffsShare']) * h['npr']
    h['mcrCost'] = h['mcrRev'] / h['pcr']
    h['comRev'] = max(0, h['npr'] - h['mcrRev'] - h['mcdRev'])
    h['comCost'] = max(0.02 * h['cost'], h['cost'] - h['mcrCost'] - h['mcdCost'] - h['uninsCost'])
    h['comPrice'] = h['comRev'] / h['comCost'] / h['pcr']
    h['vCom'], h['vMcd'], h['vUnins'] = (h[c] * h['pcr'] for c in ('comCost', 'mcdCost', 'uninsCost'))
    h['u65Rev'] = h['comRev'] + h['mcdRev']
    h['snShare'] = (h['mcdCost'] + h['uninsCost']) / h['cost']
    h['margin'] = h['net'] / (h['npr'] + h['other'])

sn_cut = sorted(h['snShare'] for h in H)[int(0.75 * len(H))]
r_nat = sum(h['u65Rev'] for h in H) / sum(h['vCom'] + h['vMcd'] for h in H)
for h in H:
    h['narrow'] = h['cah'] or h['snShare'] >= sn_cut
    h['broad'] = h['rural'] or h['snShare'] >= sn_cut


def new_u65(h, rule):
    kind, x, prot = rule
    if kind == 'rate':
        new = x * (h['vCom'] + h['vMcd'] + h['vUnins'])
    else:
        new = h['comRev'] * (min(1, x / h['comPrice']) if h['comPrice'] > 0 else 1) + h['mcdRev'] + r_nat * h['vUnins']
    return max(new, h['u65Rev']) if prot and h[prot] else new


def uninsured_pay(h, rule):
    return (rule[1] if rule[0] == 'rate' else r_nat) * h['vUnins']


def summarize(group, rule):
    d = [new_u65(h, rule) - h['u65Rev'] for h in group]
    pct = [x / (h['npr'] + h['other']) * 100 for x, h in zip(d, group)]
    after = [(h['net'] + x) / (h['npr'] + h['other'] + x) for x, h in zip(d, group)]
    return {
        'hospitals': len(group),
        'shareLosingRevenue': round(sum(x < 0 for x in d) / len(group) * 100, 1),
        'medianChangePctRevenue': round(st.median(pct), 1),
        'shareNegativeMarginBefore': round(sum(h['margin'] < 0 for h in group) / len(group) * 100, 1),
        'shareNegativeMarginAfter': round(sum(m < 0 for m in after) / len(group) * 100, 1),
        'shareMarginBelowMinus10After': round(sum(m < -0.10 for m in after) / len(group) * 100, 1),
    }



scale = HOSPITAL_NHE_2024 / sum(h['npr'] for h in H)
comTot = sum(h['comRev'] for h in H) * scale
S_PRIV = 558.9e9 / comTot
print('scaled residual commercial revenue $B', round(comTot/1e9,1), 'private share s', round(S_PRIV,3))
def new2(h, x, prot, s):
    new = x * (s*h['vCom'] + h['vMcd'] + h['vUnins']) + (1-s)*h['comRev']
    return max(new, h['u65Rev']) if prot and h[prot] else new
def summ(group, x, prot, s):
    d=[new2(h,x,prot,s)-h['u65Rev'] for h in group]
    after=[(h['net']+v)/(h['npr']+h['other']+v) for v,h in zip(d,group)]
    pct=[v/(h['npr']+h['other'])*100 for v,h in zip(d,group)]
    return dict(n=len(group), losing=round(sum(v<0 for v in d)/len(group)*100,1), medPct=round(st.median(pct),1),
      negBefore=round(sum(h['margin']<0 for h in group)/len(group)*100,1), negAfter=round(sum(m<0 for m in after)/len(group)*100,1),
      below10=round(sum(m<-0.10 for m in after)/len(group)*100,1))
GROUPS = {'all': H,'urban':[h for h in H if not h['rural']],'rural':[h for h in H if h['rural']],'cah':[h for h in H if h['cah']],'sn':[h for h in H if h['snShare']>=sn_cut]}
for s,label in ((1.0,'script as is (all residual = commercial)'),(S_PRIV,'only private-insurance share repriced')):
    for prot in (None,'narrow'):
        net = sum(new2(h,1.5,prot,s) - 1.5*h['vUnins'] - h['u65Rev'] for h in H)*scale
        hh = sum(new2(h,1.5,prot,s)-new2(h,1.5,None,s) for h in H)*scale
        print(label, prot, 'net change to insured-under-65 revenue $B', round(net/1e9,1), '%NHE', round(-net/NHE_2024*100,2), 'hh $B', round(hh/1e9,1))
        for g,v in GROUPS.items(): print('   ',g,summ(v,1.5,prot,s))
print('---totals incl. formerly uninsured, $B (2024 NHE scale)')
for s in (1.0, S_PRIV):
  for prot in (None,'narrow'):
    tot=sum(new2(h,1.5,prot,s)-h['u65Rev'] for h in H)*scale
    unins=sum(1.5*h['vUnins'] for h in H)*scale
    print(round(s,3),prot,'total hospital revenue change',round(tot/1e9,1),'of which uninsured payments',round(unins/1e9,1),'pct of hospital NHE',round(tot/HOSPITAL_NHE_2024*100,1))
print('uninsured cost $B', round(sum(h['uninsCost'] for h in H)*scale/1e9,1), 'sample npr $B', round(sum(h['npr'] for h in H)/1e9,1))
print('---loss depth, narrow')
for s in (1.0, S_PRIV):
  for g in ('all','urban','rural'):
    grp=GROUPS[g]
    pct=[(new2(h,1.5,'narrow',s)-h['u65Rev'])/(h['npr']+h['other']) for h in grp]
    rev=[h['npr']+h['other'] for h in grp]
    R=sum(rev)
    b10=sum(h['margin']<-0.10 for h in grp)/len(grp)*100
    print(round(s,3),g,'below-10 before',round(b10,1),
      'lose>5%:',round(sum(p<-0.05 for p in pct)/len(grp)*100,1),'% hosp /',round(sum(r for p,r in zip(pct,rev) if p<-0.05)/R*100,1),'% rev;',
      'lose>10%:',round(sum(p<-0.10 for p in pct)/len(grp)*100,1),'% hosp /',round(sum(r for p,r in zip(pct,rev) if p<-0.10)/R*100,1),'% rev;',
      'lose>20%:',round(sum(p<-0.20 for p in pct)/len(grp)*100,1))
print('--- private-only repricing, uninsured currently collected at 0.8x Medicare (CBO WP 2020-08 p.47-48), narrow')
s=S_PRIV
def d3(h,prot,uc=0.8): return new2(h,1.5,prot,s)-h['u65Rev']-uc*h['vUnins']
for prot in (None,'narrow'):
  tot=sum(d3(h,prot) for h in H)*scale
  print(prot,'total hospital revenue change $B',round(tot/1e9,1),'pct',round(tot/HOSPITAL_NHE_2024*100,1))
for g,grp in GROUPS.items():
  dd=[d3(h,'narrow') for h in grp]; rev=[h['npr']+h['other'] for h in grp]; R=sum(rev)
  pct=[x/r for x,r in zip(dd,rev)]
  after=[(h['net']+x)/(r+x) for x,h,r in zip(dd,grp,rev)]
  print(g,'n',len(grp),'neg before',round(sum(h['margin']<0 for h in grp)/len(grp)*100,1),'neg after',round(sum(m<0 for m in after)/len(grp)*100,1),
   'below-10 before',round(sum(h['margin']<-0.1 for h in grp)/len(grp)*100,1),'after',round(sum(m<-0.1 for m in after)/len(grp)*100,1),
   'lose>10%',round(sum(p<-0.1 for p in pct)/len(grp)*100,1),'% hosp',round(sum(r for p,r in zip(pct,rev) if p<-0.1)/R*100,1),'% rev',
   'lose>20%',round(sum(p<-0.2 for p in pct)/len(grp)*100,1))
L=[h for h in H if d3(h,'narrow')/(h['npr']+h['other'])<-0.1]
mb=[h['margin'] for h in L]; ma=[(h['net']+d3(h,'narrow'))/(h['npr']+h['other']+d3(h,'narrow')) for h in L]
print('losers>10%: n',len(L),'median margin before',round(st.median(mb)*100,1),'after',round(st.median(ma)*100,1),'neg after',round(sum(m<0 for m in ma)/len(L)*100,1),'urban share',round(sum(not h['rural'] for h in L)/len(L)*100,1),'median comPrice',round(st.median(h['comPrice'] for h in L),2))
print('all-hospital median comPrice', round(st.median(h['comPrice'] for h in H),2))
loss_all=sum(min(0,d3(h,'narrow')) for h in H)*scale; gain_all=sum(max(0,d3(h,'narrow')) for h in H)*scale
loss10=sum(d3(h,'narrow') for h in L)*scale
print('gross losses $B',round(loss_all/1e9,1),'gross gains $B',round(gain_all/1e9,1),'losses at >10% losers $B',round(loss10/1e9,1),'their revenue share of sector',round(sum(h['npr']+h['other'] for h in L)/sum(h['npr']+h['other'] for h in H)*100,1))
