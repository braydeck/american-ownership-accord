#!/usr/bin/env python3
"""Build the review page for red-team findings 3.15-3.17 (2026-12-04): sourced inputs, one decision per card.

    python3 scripts/redteam-inputs-review.py   ->  docs/handoffs/red-team/inputs-review.html
    serve:  python3 scripts/redteam-review.py docs/handoffs/red-team/inputs-review.html \
                docs/handoffs/red-team/inputs-rulings.json --port 8792

Numbers come from the run outputs in scripts/output (redteam-sizing-1203, redteam-gains-response,
redteam-arrival-earnings, redteam-family-check-now, redteam-housing-inputs). Styles are taken from the
Growth Tax review page so the two read alike.
"""
import json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'scripts/output'
load = lambda n: json.loads((OUT / n).read_text())

siz = {r['label']: r for r in load('redteam-sizing-1203.json')['runs'] if r['growthCase'] == 'central'}
gr = load('redteam-gains-response.json')
gruns = {r['label']: r for r in gr['runs'] if r['growthCase'] == 'central'}
post = {r['label']: r for r in gr['postponedRuns']}
comb = next(r for r in gr['combined'] if r['growthCase'] == 'central')
arr = load('redteam-arrival-earnings.json')
be = next(r for r in arr['breakEven'] if r['growthCase'] == 'central')
beLow = next(r for r in arr['breakEven'] if r['growthCase'] == 'low')
ca = arr['canada']
caR = {r['label']: r for r in arr['canadaRuns'] if r['growthCase'] == 'central'}
caW = load('redteam-arrival-canada.json')['engineWeights']
dA = lambda y35: round(y35 - be['ruled']['y35'], 1)
fam = load('redteam-family-check-now.json')
base = siz['engine as built']

D = {
  'tally': [
    {'id': 'retire', 'name': 'Retirement contributions', 'sub': 'fix two errors that cancel', 'v': siz['both retirement fixes: rate 0.370, no response']['dY35']},
    {'id': 'gains', 'name': 'Top earners who wait to sell', 'sub': 'three sourced values together', 'v': comb['dY35']},
    {'id': 'inherit', 'name': 'Inheritances shrinking under tax', 'sub': 'keep 0.15; range reported', 'lo': siz['inheritance response 0.05 (German bunching)']['dY35'], 'hi': siz['inheritance response 0.30 (French life insurance)']['dY35']},
    {'id': 'arrive', 'name': 'Arrivals’ earnings', 'sub': 'keep the path; Canada’s intakes as the range', 'lo': caR['economic, principal applicants and spouses']['dY35'], 'hi': caR['all immigrants, every admission category']['dY35']},
  ],
  'baseY35': base['debtY35'],
  'retireBars': [
    {'l': 'Fix the tax rate on contributions (41% → 37%)', 'v': siz['contributor rate integrated 0.370']['dY35']},
    {'l': 'Stop contributions shrinking when taxed', 'v': siz['no response, contributions or earnings']['dY35']},
    {'l': 'Both together', 'v': siz['both retirement fixes: rate 0.370, no response']['dY35'], 'strong': 1},
  ],
  'retireRates': [['41%', 'tax rate the model puts on new contributions'], ['36-38%', 'the rate once each income group is spread out'], [f"{siz['engine as built']['retirementPctGdp']['y1']:.1f}% of GDP", 'what the change raises in Year 1']],
  'gainsBars': [
    {'l': 'Response to the tax: 0.30 → 0.21', 'v': gruns['Agersnap-Zidar -0.4']['dY35']},
    {'l': 'Growth of unsold shares: 7% → 6.2%', 'v': post['return 6.2%']['dY35']},
    {'l': 'Share sold or passed on a year: 5% → 4%', 'v': post['realize 4%']['dY35']},
    {'l': 'All three together', 'v': comb['dY35'], 'strong': 1},
  ],
  'gainsRange': [gruns['Agersnap-Zidar -0.3']['dY35'], gruns['Agersnap-Zidar -0.5']['dY35']],
  'realize3': post['realize 3%']['dY35'],
  'inheritLit': [
    {'l': 'Germany, gifts and bequests (Sommer 2017)', 'v': 0.02}, {'l': 'Germany (Glogowsky 2021)', 'v': 0.09, 'upto': 1},
    {'l': 'US estates (Joulfaian 2006)', 'v': 0.10}, {'l': 'US estates (Kopczuk and Slemrod 2001)', 'v': 0.16},
    {'l': 'France, life insurance (Goupille-Lebret and Infante 2018)', 'v': 0.23, 'v2': 0.36},
  ],
  'inheritBars': [
    {'l': 'Low end, 0.05', 'v': siz['inheritance response 0.05 (German bunching)']['dY35']},
    {'l': 'Model, 0.15', 'v': 0, 'eng': 1},
    {'l': 'High end, 0.30', 'v': siz['inheritance response 0.30 (French life insurance)']['dY35']},
  ],
  'inheritFigs': [[f"{siz['engine as built']['inheritancePctGdp']['y1']:.2f}% of GDP", 'what the inheritance tax raises a year'], [f"{siz['engine as built']['inheritanceRate']*100:.0f}%", 'average tax on an inherited dollar'], ['0.10%', 'what the estate and gift tax it replaces raises today']],
  'breakEven': be['breakEvenOutputShare'], 'breakEvenLow': beLow['breakEvenOutputShare'],
  'arrivePaths': [
    {'k': 'model', 'l': 'Model today', 'c': '--ink', 'dash': 2, 'v': [round(0.5 + 0.5 * (0.65 + 0.35 * t / 10), 3) for t in range(10)]},
    {'k': 'econ', 'l': 'Canada, points-selected and spouses', 'c': '--dn', 'dash': 0, 'v': caW['economic, principal applicants and spouses']},
    {'k': 'nopre', 'l': 'Same, never in Canada before', 'c': '--dn', 'dash': 1, 'v': caW['economic, no pre-admission experience in Canada']},
    {'k': 'all', 'l': 'Canada, every immigrant', 'c': '--ink3', 'dash': 0, 'v': caW['all immigrants, every admission category']},
  ],
  'arriveBars': [
    {'l': 'Canada’s points-selected immigrants and spouses', 'v': caR['economic, principal applicants and spouses']['dY35']},
    {'l': 'Same, never worked or studied in Canada before', 'v': caR['economic, no pre-admission experience in Canada']['dY35']},
    {'l': 'Canada’s whole intake, family and refugees included', 'v': caR['all immigrants, every admission category']['dY35']},
    {'l': 'Arrivals produce 80% of the average, every year', 'v': dA(be['flat']['0.8']['y35'])},
    {'l': 'No extra admissions at all', 'v': dA(be['noAddedAdmissions']['y35']), 'strong': 1},
  ],
  'behind': [[r['family'], r['incomeLabel'], r['coverage'], r['net']['1'], r['net']['10'], r['net']['30']] for r in fam['behindCurrentLaw']],
  'famRows': len(fam['rows']),
  'famName': {r['family']: r['label'] for r in fam['rows']},
  'items': [
    {'id': '3.15', 'sec': 'retire',
     'prop': 'Price contributions at each income group’s spread-out rate (37%) and drop the assumption that contributions shrink when taxed. Year-35 debt changes by about −0.4.',
     'src': [{'t': 'Chetty, Friedman, Leth-Petersen, Nielsen and Olsen (2014), Active vs. Passive Decisions and Crowd-Out in Retirement Savings Accounts, QJE', 'url': 'https://doi.org/10.1093/qje/qju013', 'note': 'cutting Denmark’s pension subsidy moved savings between accounts; total saving barely changed'},
             {'t': 'IRS W-2 Table 2.D, elective contributions by AGI, TY2023', 'url': 'https://www.irs.gov/pub/irs-soi/23in02w2all.xlsx'},
             {'t': 'Run', 'code': 'scripts/redteam-sizing-1203.mjs'}]},
    {'id': '3.17-gains', 'sec': 'gains',
     'prop': 'Use the three sourced values for top earners’ postponed income: response 0.21, growth 6.2%, 4% a year sold or passed on. Year-35 debt changes by +0.7. Report 3-5% a year as the range.',
     'src': [{'t': 'Agersnap and Zidar (2021), The Tax Elasticity of Capital Gains and Revenue-Maximizing Rates, AER: Insights 3(4):399-416', 'url': 'https://doi.org/10.1257/aeri.20200535', 'note': 'ten-year response of realizations to the tax rate, −0.3 to −0.5'},
             {'t': 'Sarin, Summers, Zidar and Zwick (2022), Rethinking How We Score Capital Gains Tax Reform, Tax Policy and the Economy 36', 'url': 'https://www.nber.org/papers/w28362', 'note': 'taxing gains at death lowers the response'},
             {'t': 'CDC 2023 life table (death rates at 60-75)', 'code': 'src/lib/age-profile.js'},
             {'t': 'Run', 'code': 'scripts/redteam-gains-response.mjs'}]},
    {'id': '3.15-inherit', 'sec': 'inherit',
     'prop': 'Keep 0.15 and show −3.8 to +5.0 as the range on Year-35 debt.',
     'src': [{'t': 'Schratzenstaller (2025), Behavioral responses to inheritance taxation: a review of the empirical literature, Economic Analysis and Policy 85:238-260', 'url': 'https://www.wifo.ac.at/wp-content/uploads/upload-4863/1-s2.0-S0313592624003382-main.pdf'},
             {'t': 'Run', 'code': 'scripts/redteam-sizing-1203.mjs'}]},
    {'id': '3.17-arrive', 'sec': 'arrive',
     'prop': 'Keep the current arrival path; it matches Canada’s whole intake. Report Canada’s points-selected intake as the high case (Year-35 debt −12.5 to −15.4) and record the 76% break-even.',
     'src': [{'t': 'Statistics Canada Table 43-10-0026-01, Income of immigrant tax-filers by admission category and tax year (Longitudinal Immigration Database)', 'url': 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=4310002601', 'note': 'admission years 2009-2022, tax years to 2023'},
             {'t': 'Statistics Canada Table 11-10-0239-01, Income of individuals by age group', 'url': 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1110023901', 'note': 'Canadian adults 15 and over'},
             {'t': 'Run', 'code': 'scripts/redteam-arrival-canada.py'},
             {'t': 'Statistics Canada, The Daily, 2021-12-06: Immigrants’ income trajectories during the initial years since admission (Longitudinal Immigration Database)', 'url': 'https://www150.statcan.gc.ca/n1/daily-quotidien/211206/dq211206b-eng.htm', 'note': 'median wages in 2019 dollars among people with wages; Canadian median $38,800'},
             {'t': 'Villarreal and Tamborini (2018), Immigrants’ Economic Assimilation: Evidence from Longitudinal Earnings Records, American Sociological Review 83(4):686-715, Table 2', 'url': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6290669/', 'note': 'legal immigrant men against US-born men with the same schooling and experience; not a share of the average, so not used for the debt figures'},
             {'t': 'Run', 'code': 'scripts/redteam-arrival-earnings.mjs'}]},
  ],
}

css = re.search(r'<style>(.*?)</style>', (ROOT / 'docs/handoffs/red-team/growth-tax-explainer.src.html').read_text(), re.S).group(1)

HTML = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Model inputs review</title>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>__CSS__
.lit .row{display:grid;grid-template-columns:minmax(0,15em) minmax(0,1fr);gap:10px;align-items:center;padding:6px 0;border-top:1px solid var(--rule)}
.lit .row:first-of-type{border-top:0}.lit .lab{font-size:14px;line-height:1.25}
.dot{position:absolute;top:5px;width:12px;height:12px;border-radius:50%;background:var(--dn);transform:translateX(-50%)}
.span{position:absolute;top:9px;height:4px;background:var(--dn);border-radius:2px}
.mark{position:absolute;top:-6px;bottom:-6px;width:2px;background:var(--up)}
.fyi{font-size:15px}.fyi td{white-space:nowrap}
</style></head><body>
<div class="tip" id="tip"></div>
<header class="band"><div class="wrap top">
<div><p class="tag">Red team, 2026-12-04 · four calls</p>
<h1>Four model inputs, checked against the evidence</h1>
<p class="lede">Each card says what the model assumes now, what the studies say, and what changing it does to <b>debt in Year 35</b> (the fiscal test year; today the model has it at __BASE__% of GDP). Amber raises debt, blue lowers it.</p>
<nav class="nav"><a href="#retire">Retirement</a><a href="#gains">Top earners</a><a href="#inherit">Inheritances</a><a href="#arrive">Arrivals</a><a href="#fyi">For your information</a></nav>
<p class="progress" id="progress"></p></div>
<div class="panel"><p class="key"><span><i style="background:var(--up)"></i>Raises Year-35 debt</span><span><i style="background:var(--dn)"></i>Lowers it</span><span><i style="background:repeating-linear-gradient(135deg,var(--up) 0 4px,var(--upsoft) 4px 7px)"></i>Range, not a change</span></p>
<div class="tally" id="tally"></div><p class="cap">Points of GDP, Year 35, central growth. Low growth is within half a point of these, except the arrivals range (−24.4 to −1.9).</p></div>
</div></header>

<section class="f band" id="retire"><div class="wrap">
<p class="tag">3.15 · Retirement contributions</p>
<h2>The retirement change has two errors that cancel; fixing both changes Year-35 debt by __RETIRE__</h2>
<div class="two"><div>
<h3 class="step">What the model does now</h3>
<p>Under your 12-03 ruling, new 401(k) and pension contributions are taxed as income when they are made. The model prices that tax at one income per group. Everyone in the $200K-$1M group, which makes 40% of contributions, is taxed as if they earned $350K, where the rate is already 61%. Most of that group earns $200-300K, where the rate is still climbing from 25% to 61%.</p>
<p>It also assumes people contribute less once contributions are taxed, and counts that as lost revenue. But money not put into a 401(k) is paid as salary or saved somewhere else, and it is taxed as income either way.</p>
<h3 class="step">What the evidence says</h3>
<p>When Denmark cut its pension tax break, people moved their saving into other accounts. Total saving barely changed (Chetty and coauthors, 2014).</p>
<div class="figs" id="figsRetire"></div>
</div><div class="panel"><h3 class="step">Year-35 debt, points of GDP</h3><div class="tally" id="barsRetire"></div><p class="cap">The first fix raises debt (less tax collected); the second lowers it (no revenue lost to a shrinking base).</p></div></div>
</div></section>

<section class="f band" id="gains"><div class="wrap">
<p class="tag">3.17 · Top earners who wait to sell</p>
<h2>Three sourced values for top earners’ postponed income change Year-35 debt by __GAINS__</h2>
<div class="two"><div>
<h3 class="step">What the model does now</h3>
<p>Some top earners respond to the higher rates by holding onto shares instead of selling them. That income is not lost: it is taxed later, when they sell, or at death. The model needs three numbers for this, and all three were guesses:</p>
<ol class="walk"><li><b>How strongly people hold back</b> when taxed: 0.30.</li><li><b>How fast the unsold shares grow:</b> 7% a year.</li><li><b>How much of the pile is sold or passed on each year</b> (and taxed): 5%.</li></ol>
<h3 class="step">What the evidence says</h3>
<ol class="walk"><li>The best US study of how sales respond to the tax rate (Agersnap and Zidar 2021) works out to 0.16-0.27 for a rate rise this size. The middle is 0.21. Because the Accord taxes gains at death, the real response should be lower still.</li><li>The model grows company values with the economy, 6.2% a year, so unsold shares should grow at 6.2%, not 7%.</li><li>Wealthy households sell about 2-2.5% of their holdings a year (IRS and Fed data), and 1-3% of holdings pass at death. Together that is 3-5%. At 4% the pile is taxed more slowly than the model assumes. At 3% Year-35 debt is __R3__ points higher.</li></ol>
</div><div class="panel"><h3 class="step">Year-35 debt, points of GDP</h3><div class="tally" id="barsGains"></div><p class="cap">Each bar alone, then all three together. The peak year’s debt is 0.9 points lower with all three.</p></div></div>
</div></section>

<section class="f band" id="inherit"><div class="wrap">
<p class="tag">3.15 · Inheritances</p>
<h2>The model’s assumption about how much inheritances shrink under tax sits inside the studies’ range; keep it and show the range</h2>
<div class="two"><div>
<h3 class="step">What the model does now</h3>
<p>Inheritances and gifts are taxed as the heir’s income. Families respond by giving more to charity, spending more while alive, or planning around the tax, so fewer dollars get reported. The model sets that response at 0.15: if the share an heir keeps falls by 10%, reported inheritances fall by 1.5%.</p>
<h3 class="step">What the evidence says</h3>
<p>Studies of the US, Germany and France find 0.02 to 0.36 (right). The Accord’s rates are higher than any of these countries’, and the review notes the very rich respond more, so the high end is the bigger risk.</p>
<div class="figs" id="figsInherit"></div>
</div><div><div class="panel"><h3 class="step">Estimates from the studies</h3><div class="lit" id="lit"></div><p class="cap">Amber line: the model’s 0.15.</p></div>
<div class="panel" style="margin-top:12px"><h3 class="step">Year-35 debt, points of GDP</h3><div class="tally" id="barsInherit"></div></div></div></div>
</div></section>

<section class="f band" id="arrive"><div class="wrap">
<p class="tag">3.17 · Arrivals’ earnings</p>
<h2>Added residents lower debt if they produce more than 76% of the average; the model’s path matches Canada’s whole intake</h2>
<div class="two"><div>
<h3 class="step">What the model does now</h3>
<p>Half of arrivals come with a US job offer and earn the average from the start. The other half start at 65% of the average and reach it in 10 years.</p>
<h3 class="step">What the evidence says</h3>
<p>Each added resident gets the prebate, Health Fund coverage and a share of public services from their first year. Their taxes cover those costs once they produce more than about __BE__% of the average resident’s output. Below that line, Year-35 debt ends higher than with no extra admissions.</p>
<p>Canada’s tax records follow each year’s arrivals. Counting both how many have jobs and what they earn, against all Canadian adults:</p>
<ol class="walk"><li>Points-selected immigrants and their spouses earn 105% of the average adult in their first full year and 130% by Year 6.</li><li>Those who had never worked or studied in Canada before start at 75% and pass 100% in Year 4.</li><li>Canada’s whole intake, family and refugees included, starts at 79% and reaches 100% by Year 8.</li></ol>
<h3 class="step">What it means</h3>
<p>The model’s path, 82.5% rising to 100% by Year 10, is close to Canada’s whole intake. A points-selected intake does better, and Year-35 debt falls 12-15 points further.</p>
</div><div><div class="panel"><h3 class="step">Earnings against the average adult, by year since arrival</h3><div class="fig short" id="figPaths"><svg></svg></div><p class="cap">Amber band: below the __BE__% break-even. Median earnings times the share with earnings, against all Canadian adults (admission years 2009-2022). Against prime-age Canadians (25-54) only, the points-selected intake sits at 66-81%.</p></div>
<div class="panel" style="margin-top:12px"><h3 class="step">Year-35 debt against the model today, points of GDP</h3><div class="tally" id="barsArrive"></div><p class="cap">Canada’s points-selected path reaches the 25% debt floor by Year 35, so its drop would be larger without the floor.</p></div></div></div>
</div></section>

<section class="f band" id="fyi"><div class="wrap">
<p class="tag">3.16 · For your information, no call needed</p>
<h2>__NBEHIND__ of __NROWS__ family types are behind current law in at least one year</h2>
<p>I checked the family-by-family benefit math against 2025 law, and it is right. On today’s engine, these families come out behind in at least one of Years 1, 10 and 30. Single parents on Medicaid lose the most early on because Medicaid already covered them, so the Health Fund gives them little. The retired couple at $200K pays the health contribution on all income (your 12-03 ruling). These are dollars a year, taxes and transfers only. The citizen grant is not included.</p>
<div class="tbl"><table class="fyi stack"><thead><tr><th>Family</th><th>Income</th><th>Coverage today</th><th>Year 1</th><th>Year 10</th><th>Year 30</th></tr></thead><tbody id="tBehind"></tbody></table></div>
<p class="cap">Housing inputs (labor share of building costs, share of arrivals in construction) were also checked: neither moves Year-35 debt.</p>
</div></section>

<script>
{
const D = __DATA__;
const $ = (id) => document.getElementById(id);
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
const money = (v) => (v < 0 ? '−$' : '+$') + Math.abs(Math.round(v)).toLocaleString();
const bars = (id, rows, lo, hi) => {
  const vs = rows.flatMap((r) => r.lo != null ? [r.lo, r.hi] : [r.v]);
  const l = lo ?? Math.min(0, ...vs) - 0.5, h = hi ?? Math.max(0, ...vs) + 0.5, P = (v) => ((v - l) / (h - l)) * 100;
  $(id).innerHTML = rows.map((r) => {
    let bar = '';
    if (r.lo != null) bar = `<div class="bar rng" style="left:${P(r.lo)}%;width:${P(r.hi) - P(r.lo)}%"></div>`;
    else if (r.v) bar = `<div class="bar ${r.v > 0 ? 'up' : 'dn'}" style="left:${P(Math.min(0, r.v))}%;width:${Math.max(0.8, Math.abs(P(r.v) - P(0)))}%"></div>`;
    const val = r.lo != null ? `${fmt(r.lo)} to ${fmt(r.hi)}` : r.v ? fmt(r.v) : '0';
    const name = r.name ? `<a href="#${r.id}" style="color:inherit;text-decoration:none">${esc(r.name)}</a><small>${esc(r.sub)}</small>` : (r.strong ? `<b>${esc(r.l)}</b>` : esc(r.l)) + (r.eng ? '<small>model today</small>' : '');
    return `<div class="row"><div class="lab">${name}</div><div class="track"><div class="zero" style="left:${P(0)}%"></div>${bar}</div><div class="val">${val}</div></div>`;
  }).join('');
};
bars('tally', D.tally, -17, 29);
bars('barsRetire', D.retireBars); bars('barsGains', D.gainsBars); bars('barsInherit', D.inheritBars); bars('barsArrive', D.arriveBars);
const figs = (id, arr) => { $(id).innerHTML = arr.map(([b, s]) => `<div><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join(''); };
figs('figsRetire', D.retireRates); figs('figsInherit', D.inheritFigs);
const LP = (v) => (v / 0.4) * 100;
$('lit').innerHTML = D.inheritLit.map((r) => `<div class="row"><div class="lab">${esc(r.l)}</div><div class="track">`
  + `<div class="mark" style="left:${LP(0.15)}%"></div>`
  + (r.v2 ? `<div class="span" style="left:${LP(r.v)}%;width:${LP(r.v2) - LP(r.v)}%"></div><div class="dot" style="left:${LP(r.v)}%"></div><div class="dot" style="left:${LP(r.v2)}%"></div>`
    : r.upto ? `<div class="span" style="left:0;width:${LP(r.v)}%"></div><div class="dot" style="left:${LP(r.v)}%"></div>` : `<div class="dot" style="left:${LP(r.v)}%"></div>`)
  + `</div></div>`).join('') + `<div class="row"><div></div><div class="track" style="height:16px;font-size:12px;color:var(--ink3)">${[0, 0.1, 0.2, 0.3, 0.4].map((t) => `<span style="position:absolute;left:${LP(t)}%;transform:translateX(-50%)">${t}</span>`).join('')}</div></div>`;
$('tBehind').innerHTML = D.behind.map((r) => `<tr><td data-l="Family">${esc(D.famName[r[0]] || r[0])}</td><td data-l="Income">${esc(r[1])}</td><td data-l="Coverage">${esc(r[2])}</td>`
  + [r[3], r[4], r[5]].map((v, i) => `<td data-l="Year ${[1, 10, 30][i]}" class="n" style="color:${v < 0 ? 'var(--no)' : 'inherit'}">${money(v)}</td>`).join('') + '</tr>').join('');
// arrivals: earnings paths against the break-even
const tip = $('tip');
const drawPaths = () => {
  const sv = document.querySelector('#figPaths svg'), W = sv.clientWidth, H = sv.clientHeight, m = { l: 40, r: W < 520 ? 12 : 200, t: 12, b: 28 };
  const x = (t) => m.l + ((t - 1) / 9) * (W - m.l - m.r), y = (v) => m.t + (1 - (v - 0.6) / 0.8) * (H - m.t - m.b);
  const dashes = ['', 'stroke-dasharray="6 4"', 'stroke-dasharray="2 3"'];
  let g = `<rect x="${m.l}" x2="" y="${y(D.breakEven)}" width="${W - m.l - m.r}" height="${y(0.6) - y(D.breakEven)}" fill="${css('--up')}" opacity="0.12"/>`;
  for (const tk of [0.6, 0.8, 1.0, 1.2, 1.4]) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(tk)}" y2="${y(tk)}" stroke="${css('--rule')}"/><text x="${m.l - 6}" y="${y(tk) + 4}" text-anchor="end">${Math.round(tk * 100)}%</text>`;
  for (const t of [1, 4, 7, 10]) g += `<text x="${x(t)}" y="${H - 8}" text-anchor="middle">${t === 1 ? 'Yr 1' : t}</text>`;
  const ends = D.arrivePaths.map((p) => ({ p, ly: y(p.v[9]) })).sort((a, b) => a.ly - b.ly);
  for (let i = 1; i < ends.length; i++) ends[i].ly = Math.max(ends[i].ly, ends[i - 1].ly + 15);
  for (const { p, ly } of ends) {
    g += `<path d="${p.v.map((v, i) => `${i ? 'L' : 'M'}${x(i + 1)},${y(v)}`).join('')}" stroke="${css(p.c)}" stroke-width="2.5" fill="none" ${dashes[p.dash]}/>`;
    if (W >= 520) g += `<line x1="${W - m.r + 6}" x2="${W - m.r + 20}" y1="${ly}" y2="${ly}" stroke="${css(p.c)}" stroke-width="2.5" ${dashes[p.dash]}/><text x="${W - m.r + 24}" y="${ly + 4}" class="strong">${p.l}</text>`;
  }
  sv.innerHTML = g;
};
new ResizeObserver(drawPaths).observe(document.querySelector('#figPaths svg'));

// decisions and questions (same server API as the Growth Tax page)
const LABEL = { accept: 'Accepted', dispute: 'Disputed', reject: 'Rejected' };
let RULINGS = {}, ONLINE = true, QS = [];
for (const it of D.items) {
  const box = document.createElement('div'); box.className = 'decide';
  box.innerHTML = `<div><h3>Proposed change</h3><p class="prop">${esc(it.prop)}</p><div class="vbar">`
    + ['accept', 'dispute', 'reject'].map((v) => `<button type="button" data-v="${v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')
    + `</div><textarea placeholder="Note (optional for Accept; say what's wrong for Dispute or Reject)"></textarea><div class="saved"></div></div>`
    + `<div class="srcs"><h3>Sources</h3><ul>${it.src.map((x) => `<li>${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.t)}</a>` : esc(x.t)}${x.code ? ` <code>${esc(x.code)}</code>` : ''}${x.note ? `. ${esc(x.note)}` : ''}</li>`).join('')}</ul></div>`;
  document.querySelector(`#${it.sec} .wrap`).appendChild(box);
  const note = box.querySelector('textarea'), saved = box.querySelector('.saved');
  it.paint = () => {
    const r = RULINGS[it.id];
    box.querySelectorAll('.vbar button').forEach((b) => { b.classList.toggle('on', r?.verdict === b.dataset.v); b.setAttribute('aria-pressed', r?.verdict === b.dataset.v); });
    if (r && document.activeElement !== note) note.value = r.note || '';
    saved.textContent = !ONLINE ? 'Open this page through scripts/redteam-review.py to record calls.' : r ? `${LABEL[r.verdict]}, saved ${r.at.slice(11, 16)}` : 'No call yet';
  };
  const save = async (verdict) => {
    if (!ONLINE) return it.paint();
    saved.textContent = 'Saving';
    try {
      const res = await fetch('/rulings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: it.id, verdict, note: note.value }) });
      const b = await res.json(); if (!res.ok) throw new Error(b.error);
      RULINGS = b.rulings; D.items.forEach((x) => x.paint()); progress();
    } catch (e) { saved.textContent = `Not saved: ${e.message}`; }
  };
  box.querySelectorAll('.vbar button').forEach((b) => { b.onclick = () => save(RULINGS[it.id]?.verdict === b.dataset.v ? 'clear' : b.dataset.v); });
  let t = null; note.oninput = () => { clearTimeout(t); if (RULINGS[it.id]) t = setTimeout(() => save(RULINGS[it.id].verdict), 700); };
}
const SECS = [...document.querySelectorAll('section.f')].map((x) => x.id);
for (const sec of SECS) {
  const box = document.createElement('div'); box.className = 'ask';
  box.innerHTML = `<h3>Questions on this section</h3><div id="qa-${sec}"></div><textarea id="qt-${sec}" placeholder="Ask anything about this card. Tell Claude to look at your questions; answers show up here."></textarea><div class="row"><button type="button" id="qb-${sec}">Save question</button><span class="saved" id="qs-${sec}"></span></div>`;
  document.querySelector(`#${sec} .wrap`).appendChild(box);
  $(`qb-${sec}`).onclick = async () => {
    const t = $(`qt-${sec}`); if (!t.value.trim()) return;
    if (!ONLINE) { $(`qs-${sec}`).textContent = 'Open this page through scripts/redteam-review.py to save questions.'; return; }
    try {
      const res = await fetch('/questions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sec, text: t.value }) });
      const b = await res.json(); if (!res.ok) throw new Error(b.error);
      QS = b; t.value = ''; $(`qs-${sec}`).textContent = 'Saved'; paintQs();
    } catch (e) { $(`qs-${sec}`).textContent = `Not saved: ${e.message}`; }
  };
}
const paintQs = () => {
  for (const sec of SECS) $(`qa-${sec}`).innerHTML = QS.filter((q) => q.sec === sec).map((q) => `<div class="qa"><p class="q">${esc(q.text)}</p>`
    + (q.answer ? `<p class="a">${esc(q.answer)}</p>` : `<p class="wait">Waiting for Claude<button type="button" class="del" data-id="${q.id}">Delete</button></p>`) + '</div>').join('');
  document.querySelectorAll('.ask .del').forEach((b) => { b.onclick = async () => {
    const res = await fetch('/questions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.dataset.id, delete: true }) });
    if (res.ok) { QS = await res.json(); paintQs(); }
  }; });
  progress();
};
const progress = () => {
  const done = D.items.filter((x) => RULINGS[x.id]).length, waiting = QS.filter((q) => !q.answer).length;
  $('progress').textContent = ONLINE ? `Your calls: ${done} of ${D.items.length} decided. Questions: ${QS.length ? `${QS.length - waiting} answered, ${waiting} waiting` : 'none yet; each card has a box at its end'}.` : 'Read-only copy: open it through scripts/redteam-review.py to record calls.';
};
setInterval(() => { if (ONLINE && !document.hidden) fetch('/questions').then((r) => r.json()).then((q) => { if (JSON.stringify(q) !== JSON.stringify(QS)) { QS = q; paintQs(); } }).catch(() => {}); }, 15000);
fetch('/rulings').then((r) => (r.ok ? r.json() : Promise.reject())).then((r) => { RULINGS = r; }).catch(() => { ONLINE = false; })
  .finally(() => { D.items.forEach((x) => x.paint()); progress(); if (ONLINE) fetch('/questions').then((r) => r.json()).then((q) => { QS = q; paintQs(); }).catch(() => {}); });
}
</script></body></html>
"""

f1 = lambda v: ('+' if v > 0 else '−' if v < 0 else '') + f'{abs(v):.1f}'
page = (HTML.replace('__CSS__', css).replace('__DATA__', json.dumps(D, ensure_ascii=False))
        .replace('__BASE__', f"{base['debtY35']:.1f}").replace('__RETIRE__', f1(D['retireBars'][2]['v']))
        .replace('__GAINS__', f1(comb['dY35'])).replace('__R3__', f1(D['realize3']))
        .replace('__BE__', f"{be['breakEvenOutputShare']*100:.0f}").replace('__NBEHIND__', str(len(D['behind']))).replace('__NROWS__', str(D['famRows'])))
(ROOT / 'docs/handoffs/red-team/inputs-review.html').write_text(page)
print('wrote docs/handoffs/red-team/inputs-review.html')
