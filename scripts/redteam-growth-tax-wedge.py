# Red team, FINDINGS 3.6 (2026-11-30): user-cost wedge of the EV Growth Tax and Equity Excise during
# the transition to the 21% caps, mapped to GDP. Written by the red-team literature review; inputs
# and sources are in FINDINGS 3.6. Run: python3 scripts/redteam-growth-tax-wedge.py
# Back-of-envelope: user-cost wedge of the Accord's ownership transfers vs current law, mapped to GDP
# via Chodorow-Reich, Zidar & Zwick (2024 JEP): 4.5% fall in tax term -> +0.9% long-run GDP (0.2 per 1%).
import numpy as np
fA_pts = {0:0.0, 5:0.05, 10:0.101, 20:0.176, 30:0.197, 40:0.205}   # canonical §5.2 (Yr10/20/30); Yr5, Yr40 interpolated assumptions
yrs = np.arange(0, 41)
fA = np.interp(yrs, list(fA_pts), list(fA_pts.values()))
fW = np.minimum(0.21, 0.042*yrs)
w_int  = 1 - 0.58/(1 - fA - fW)        # internally financed (retained earnings) investment, firm below caps
w_debt = 1 - 0.79/(1 - fA)             # debt-financed: Growth Tax (EV) only, excise base (equity) unchanged
def path(w, lnu_cl, eps, lam=0.15):
    target = -eps*100*(-np.log(1-w) - lnu_cl)   # % GDP
    g = np.zeros_like(target); 
    for t in range(1, len(yrs)): g[t] = g[t-1] + lam*(target[t] - g[t-1])
    return target, g
for name, w in [("internal", w_int), ("debt", w_debt), ("blend50", 0.5*(w_int+w_debt))]:
    for lnu in (0.03, 0.045, 0.055):
        for eps in (0.125, 0.2, 0.25):
            tgt, g = path(w, lnu, eps)
            if (lnu==0.045 and eps==0.2) or name=="blend50":
                print(f"{name:8s} lnu_CL={lnu:.3f} eps={eps:.3f}  w(1,5,10,20,30)={[round(float(w[i]),3) for i in (1,5,10,20,30)]}  GDP% Yr10={g[10]:+.2f} Yr20={g[20]:+.2f} Yr30={g[30]:+.2f} Yr40={g[40]:+.2f}")
print("---- cases")
for label, w, lnu, eps in [("optimistic (debt-financed wedge, eps .125, CL wedge 5.5%)", w_debt, 0.055, 0.125),
                           ("central (50/50 blend, eps .2, CL wedge 4.5%)", 0.5*(w_int+w_debt), 0.045, 0.2),
                           ("pessimistic (internal wedge, eps .25, CL wedge 3%)", w_int, 0.03, 0.25)]:
    tgt, g = path(w, lnu, eps)
    k = g/0.129  # corporate capital % via CRZZ chain (0.9% GDP per 7% corp K)
    print(f"{label}: GDP Yr10 {g[10]:+.2f}% Yr30 {g[30]:+.2f}% | corp K Yr10 {k[10]:+.1f}% Yr30 {k[30]:+.1f}% | EV/GDP (q const) Yr10 {k[10]-g[10]:+.1f}% Yr30 {k[30]-g[30]:+.1f}%")
# CIT repeal alone (no ownership wedge), for comparison with engine taxMix
for lnu in (0.03,0.045,0.055):
    tgt, g = path(np.zeros_like(w_int), lnu, 0.2)
    print(f"CIT repeal only lnu={lnu}: GDP Yr10 {g[10]:+.2f} Yr30 {g[30]:+.2f}")
