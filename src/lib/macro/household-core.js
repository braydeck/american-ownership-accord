// Household indices from the macro core (framework.md section 2; BUILD-BRIEF piece 7). With
// params.macroCoreOn true, householdFiscalSeries (fiscal-engine.js) attaches one of these objects to
// each year's row as `core`; src/lib/household-model.js then takes persona wages, capital income,
// equity values and saving returns from it instead of the persona growth rates (incG, nwG, ret) and
// the fixed revaluation. With the core off nothing here runs.
// All values are real (deflated by the engine's price level, which has no VAT or FAT pass-through,
// so it is a producer price level; cost-of-living.js) and per native person, relative to Year 0,
// for the Accord path (A) and current law (C). Deterministic.
//
//   wage:  total compensation per hour of native labor = the marginal product of labor,
//          (1 - alpha) Y / (L h), with Y the production function's output (growth-core.js
//          outputAccord / outputCL), L effective persons (natives plus output-weighted added
//          residents on the Accord path) and h the hours index from the engine's labor-supply
//          channel (1 on current law) [D]. Group shares of it are constant (household-model.js).
//   hours: h.
//   earn:  wage x hours, wage income per native person.
//   pay:   nonfinancial corporate payouts (dividends plus net buybacks, growth-core.js
//          corporateYear) per native person; Year 0 = NFC_PAYOUT_GDP x Year-0 GDP [D].
//   price: value of existing equity holdings, from the core's equity value (Tobin's q x capital,
//          valuation.js) growing year to year less the engine's entrant share (new firms' value
//          is not owned by incumbents), as the engine's company pools grow [D]. The Accord's Year-0
//          value includes the repeal increase in q; its value is taken before the corporate
//          land-value loss, which the household layer charges by holdings (landValueLoss).
//   passPrice: the same for pass-through equity (no repeal increase).
//   g:     real GDP per person (Accord: the engine's gdpPerCapIdx, all residents; current law:
//          natives) for income and wealth the core does not model (transfers, pensions, housing,
//          deposits) [U: grows with GDP per person].
//   equityReturn: real total return to private equity holders in year t, price change plus the
//          payout yield, after dilution by the public fund's and worker trusts' rising stakes.
//   unitReturn: real total return on citizen units and Worker Equity Fund units: the unit price
//          (fiscal-engine.js wefPrice, which grows with the core's company values) plus the payout
//          yield (combinedYield, the core's payout yield) [D]. Citizen units also hold diversified
//          assets the engine grows with nominal GDP; those are priced at the same return [U].
//          This is the return with every dividend reinvested: custodial (children's) units earn it.
//   electedCashYield: the share of citizens' unit value paid out as cash in year t under the spare-cash
//          election (fiscal-engine.js macroSpareCashElection; row citizenElectedCashYield). Adults'
//          units earn unitReturn less this yield and the household receives it as fund dividend
//          income (household-model.js) [D].
//   realRate: the core's real Treasury rate (interest-rate.js) on each path.
import { CAPITAL_ELASTICITY, NFC_PAYOUT_GDP } from '@/lib/macro/inputs';
import { valuesYear0 } from '@/lib/macro/growth-core';

export function householdCoreSeries(p, res) {
  const { rows, macroState: M } = res;
  const Y0 = p.startingGdp, L0 = p.startingPopulation, e = p.entrantShare;
  const w0 = (1 - CAPITAL_ELASTICITY) * Y0 / L0;
  const pay0 = NFC_PAYOUT_GDP * Y0 / L0;
  const c0 = valuesYear0(M, 'C'), a0 = valuesYear0(M, 'A');
  const passShare0 = M.passEq0 / c0.equity;
  const one = { A: 1, C: 1 };
  const out = [{ wage: one, hours: one, earn: one, pay: one, price: { A: a0.equity / c0.equity, C: 1 }, passPrice: one,
    g: one, equityReturn: { A: 0, C: 0 }, unitReturn: 0, electedCashYield: 0, realRate: { A: M.r0, C: M.r0 } }];
  // Nominal value chains (Year 0 = Year-0 equity), deflated at the end.
  let vA = a0.equity, vC = c0.equity, pvA = a0.equity, pvC = c0.equity;
  let passA = c0.equity * passShare0, passC = passA, ppA = passA, ppC = passC, wefPrev = 1, sPrev = 0;
  rows.forEach((r, i) => {
    const L = r.macro.levels, P = r.priceLevel, yr = i + 1;
    const wA = (1 - CAPITAL_ELASTICITY) * L.yPot / (L.laborPeople * L.hours);
    const wC = (1 - CAPITAL_ELASTICITY) * L.clYPot / L.nativePop;
    const ratio = (v, prev) => prev > 0 ? v / prev - e : 1;
    const pvAPrev = pvA, pvCPrev = pvC;
    pvA *= ratio(L.equityExLand, vA); pvC *= ratio(L.clEquity, vC);
    ppA *= ratio(L.passEquity, passA); ppC *= ratio(L.clPassEquity, passC);
    vA = L.equityExLand; vC = L.clEquity; passA = L.passEquity; passC = L.clPassEquity;
    const s = (r.amcfOwnershipPct + r.workerOwnershipPct) / 100;
    const wef = r.wefPriceReal;
    const infl = (1 + p.inflationRate);
    out.push({
      wage: { A: wA / w0, C: wC / w0 },
      hours: { A: L.hours, C: 1 },
      earn: { A: wA * L.hours / w0, C: wC / w0 },
      pay: { A: L.payouts / P / L.nativePop / pay0, C: L.clPayouts / P / L.nativePop / pay0 },
      price: { A: pvA / P / c0.equity, C: pvC / P / c0.equity },
      passPrice: { A: ppA / P / (c0.equity * passShare0), C: ppC / P / (c0.equity * passShare0) },
      g: { A: r.gdpPerCapIdx, C: L.clRealGdp / L.nativePop / (Y0 / L0) },
      equityReturn: {
        A: (pvA / pvAPrev) / infl * (1 - s) / (1 - sPrev) - 1 + L.payouts / L.equity,
        C: (pvC / pvCPrev) / infl - 1 + L.clPayouts / L.clEquity,
      },
      unitReturn: wef / wefPrev - 1 + r.combinedYield / 100,
      electedCashYield: r.citizenElectedCashYield ?? 0,
      realRate: { A: r.macro.rate.real / 100, C: r.macro.clRate.real / 100 },
      yr,
    });
    wefPrev = wef; sPrev = s;
  });
  return out;
}
