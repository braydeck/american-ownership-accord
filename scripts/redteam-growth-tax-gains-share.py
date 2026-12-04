"""Red team, Growth Tax item 4.7, 2026-12-04: share of realized capital gains on assets the public trusts own a part of.

Sources (all fetched 2026-12-04):
  IRS SOI, Sales of Capital Assets Reported on Individual Tax Returns, Tax Years 2013-2015 (Winter 2022 Bulletin),
    Figure D, net gains less losses by asset type, $ thousands. https://www.irs.gov/pub/irs-soi/soi-a-soca-id2205.pdf
  IRS SOI partnership Table 1 (13pa01.xls, 14pa01.xls, 15pa01.xlsx), net long-term capital gain by industrial sector,
    summed 2013-2015. https://www.irs.gov/statistics/soi-tax-stats-partnership-statistics-by-sector-or-industry
  Fed Z.1 via FRED: foreign corporate equities held by US residents (BOGZ1LM263164100Q), all sectors' corporate
    equities (BOGZ1LM893064105Q), rest of world's holdings of US equities (BOGZ1LM263064105Q).

Which gains shrink when the trusts own part of a company (Canonical §1.1, §1.4): every corporation and pass-through
entity is in the base; pooled investment funds are outside it but hold companies that are in it; sole proprietors and
directly held property are outside; foreign companies are outside.
"""
import json

FIG_D = {  # 2013, 2014, 2015, $ thousands
    "corporate_stock": (108520620, 145072489, 126574249),
    "us_gov": (-228896, 149874, 208914), "state_local": (630965, 1720756, 2539077), "other_bonds": (827596, -803724, -1321993),
    "options": (129181, 1491390, 2086882), "futures": (-353113, 6808962, 11121356),
    "mutual_funds": (14282533, 20810740, -3126304), "tax_exempt_funds": (-2091005, -160278, 254828),
    "entity_interests": (21110003, 45748148, 36860780),  # partnership, S corporation, estate or trust interests
    "livestock": (2483679, 3055311, 3558519), "timber": (1270387, 1752675, 1236603), "involuntary": (465233, 23978, 38596),
    "residential_rental": (9811672, 16875973, 22109504), "dep_personal": (574972, 1213484, 1745806),
    "dep_real": (5510457, 12193063, 18326687), "farmland": (2468932, 2718933, 2645740), "other_land": (4904206, 10026458, 8370184),
    "residences": (5441778, 7692161, 8252123), "other_assets": (28634529, 38204053, 9849280), "unidentifiable": (39822060, 4752144, 6118238),
    "passthrough": (246381030, 328439153, 348829188), "cg_distributions": (49293146, 82936059, 79615698),
}
TOTAL = 539889965 + 730721802 + 685893955
S = {k: sum(v) for k, v in FIG_D.items()}
assert abs(sum(S.values()) - TOTAL) / TOTAL < 1e-6, (sum(S.values()), TOTAL)

# Partnership net long-term capital gain by sector, 2013-2015 sum ($ thousands): all 1,791.9B; finance and insurance
# 1,543.5B; holding companies 69.5B; real estate 110.2B; the rest operating businesses.
P_ALL, P_FIN, P_HOLD = 1791.9, 1543.5, 69.5
securities_share = (P_FIN + P_HOLD) / P_ALL  # funds and holding companies: gains on securities

# Foreign share of US residents' corporate equity holdings (Z.1, $ trillions): foreign held by US / (that + US equities
# held by US residents). 2025Q4: 15.1 / (15.1 + 73.7); 2013Q4: 6.5 / 28.5; 2024Q4: 12.0 / 75.7.
FOREIGN = {"central": 15.1 / (15.1 + 73.7), "2013-15": 0.22, "2024": 12.0 / 75.7}

def shares(foreign):
    dom = 1 - foreign
    equity_like = S["corporate_stock"] + S["mutual_funds"] + S["cg_distributions"] + S["passthrough"] * securities_share
    entity = S["entity_interests"] + S["passthrough"] * (1 - securities_share)
    affected = equity_like * dom + entity
    unknown = S["other_assets"] + S["unidentifiable"] + S["involuntary"]
    known = TOTAL - unknown
    return {"affected_share_unknown_excluded": affected / TOTAL,          # other and unidentified assets treated as outside
            "affected_share_unknown_prorata": affected / known,           # other and unidentified split like the rest
            "no_foreign_adjustment": (equity_like + entity) / known}

out = {"total_net_gains_2013_2015_bn": round(TOTAL / 1e6, 1),
       "shares_of_total": {k: round(v / TOTAL, 3) for k, v in sorted(S.items(), key=lambda kv: -kv[1])},
       "partnership_securities_share": round(securities_share, 3),
       "foreign_share": {k: round(v, 3) for k, v in FOREIGN.items()},
       "affected": {k: {kk: round(vv, 3) for kk, vv in shares(v).items()} for k, v in FOREIGN.items()}}
json.dump(out, open("scripts/output/redteam-growth-tax-gains-share.json", "w"), indent=2)
print(json.dumps(out, indent=2))
