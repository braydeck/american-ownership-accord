// Cost of Living: what the Accord does to the prices people pay, by CPI category and by income
// fifth, against current law. The price model is src/lib/cost-of-living.js (sources there); the
// cash flows come from householdFlowsAt in household-model.js, so they match the household pages.
import React, { useMemo } from 'react';
import {
  BarChart, Bar, ComposedChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine,
} from 'recharts';
import { PageShell } from '@/components/layout/PageShell';
import { ChartContainer } from '@/components/charts/ChartContainer';
import { SliderControl } from '@/components/controls/SliderControl';
import { PresetSelector } from '@/components/controls/PresetSelector';
import { MilestoneCard } from '@/components/shared/MilestoneCard';
import { InfoBox } from '@/components/shared/InfoBox';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { CHART_GRID, CHART_AXIS } from '@/lib/chart-config';
import { useUrlValue } from '@/lib/url-state';
import { useFiscalParams } from '@/lib/use-fiscal-params';
import { FiscalControls } from '@/components/controls/FiscalControls';
import { cpiChange, quintileCostOfLiving, CE_QUINTILES, VAT_PASS_THROUGH } from '@/lib/cost-of-living';

const SOURCES = [
  { key: 'vat', label: 'VAT and FAT', color: '#307ca6' },
  { key: 'carbon', label: 'Carbon and pollution fees', color: '#c27040' },
  { key: 'housing', label: 'Rents', color: '#8b5cf6' },
  { key: 'health', label: 'Healthcare Supplement', color: '#16a34a' },
];
const PASS_PRESETS = [
  { key: 'central', label: 'Full pass-through' },
  { key: 'low', label: '73% (Germany 2007)' },
];
const pct1 = v => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;
const usd = v => `${v < 0 ? '−' : ''}$${Math.abs(Math.round(v)).toLocaleString()}`;
const tipPct = v => `${v >= 0 ? '+' : ''}${Number(v).toFixed(1)}%`;

export default function CostOfLiving() {
  const { fx, values, set, isDefault, reset } = useFiscalParams();
  const [year, setYear] = useUrlValue('coly', 1);
  const [pass, setPass] = useUrlValue('colpass', 'central');
  const opts = useMemo(() => ({ passThrough: VAT_PASS_THROUGH[pass] ?? 1 }), [pass]);

  const atYear = useMemo(() => cpiChange(fx, year, opts), [fx, year, opts]);
  const path = useMemo(() => Array.from({ length: 35 }, (_, i) => {
    const c = cpiChange(fx, i + 1, opts).all;
    return { year: i + 1, ...Object.fromEntries(SOURCES.map(s => [s.key, +(c[s.key] * 100).toFixed(2)])), total: +(c.total * 100).toFixed(2) };
  }), [fx, opts]);
  const groupData = atYear.groups.map(g => ({
    label: g.label.replace(' and ', ' & '), weight: g.w,
    ...Object.fromEntries(SOURCES.map(s => [s.key, +(g[s.key] * 100).toFixed(1)])), total: +(g.total * 100).toFixed(1),
  }));
  const households = useMemo(() => CE_QUINTILES.map(q => quintileCostOfLiving(q, year, fx, opts)), [fx, year, opts]);
  const hhData = households.map(h => ({
    label: h.label,
    priceCost: Math.round(h.cost.total),
    cash: Math.round(h.flows.prebate + h.flows.dividend - h.flows.programs),
  }));
  const hhVals = hhData.flatMap(d => [d.priceCost, d.cash]);
  const hhTicks = [];
  for (let t = Math.floor(Math.min(0, ...hhVals) / 5000) * 5000; t <= Math.ceil(Math.max(...hhVals) / 5000) * 5000; t += 5000) hhTicks.push(t);
  const y1 = path[0], y3 = path[2], y30 = path[29];

  return (
    <PageShell>
      <div className="border-l-4 border-[#d4940a] pl-4 mb-6">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Policy Lab</p>
        <h1 className="text-2xl font-bold tracking-tight">Cost of Living</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Prices people pay under the Accord against current law, by CPI category and by income fifth.
          Each figure is a percent difference from the price level current law would reach in the same year.
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <MilestoneCard label="Consumer prices, Year 1" value={tipPct(y1.total)} sub="CPI-U basket vs current law" />
        <MilestoneCard label="Consumer prices, Year 3" value={tipPct(y3.total)} sub={`Rents ${tipPct(y3.housing)} as new households arrive`} />
        <MilestoneCard label="Consumer prices, Year 30" value={tipPct(y30.total)} sub={`VAT ${tipPct(y30.vat)}, rents ${tipPct(y30.housing)}`} />
        <MilestoneCard label="Health costs, every year" value={tipPct(y1.health)} sub="Premiums and absorbed copays" />
      </div>

      <div className="flex flex-col lg:flex-row gap-5 items-start">
        <div className="w-full lg:w-[280px] shrink-0 lg:sticky lg:top-[72px]">
          <Card>
            <CardContent className="pt-4 pb-4 space-y-4">
              <SliderControl label={`Year ${year}`} value={year} onChange={setYear} min={1} max={35} step={1}
                helpText="Year of the Accord shown in the category and household charts." />
              <div>
                <div className="text-sm font-medium mb-2">VAT pass-through to prices</div>
                <PresetSelector presets={PASS_PRESETS} value={pass} onChange={setPass} />
                <p className="text-[11px] text-muted-foreground mt-2">
                  Euro-area standard-rate changes pass through about fully; Germany's 2007 increase passed through 73%.
                </p>
              </div>
              <div className="pt-4 border-t border-border">
                <FiscalControls values={values} set={set} isDefault={isDefault} reset={reset}
                  only={['Consumption & land']}
                  note="The VAT and carbon rates set the price changes; the prebate sets each fifth's cash." />
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex-1 min-w-0 space-y-5">
          <ChartContainer
            title={`Price change by CPI category, Year ${year}`}
            subtitle={`All items ${pct1(atYear.all.total)}. Bars split the change by source; the dot is the net.`}
            source="CPI-U relative importance, December 2025 (BLS). Category weights in the tooltip."
            height={360}
          >
            <ComposedChart data={groupData} layout="vertical" stackOffset="sign" margin={{ top: 8, right: 24, bottom: 8, left: 8 }}>
              <CartesianGrid {...CHART_GRID} horizontal={false} />
              <XAxis type="number" {...CHART_AXIS} tickFormatter={v => `${v}%`} />
              <YAxis type="category" dataKey="label" {...CHART_AXIS} width={150} />
              <Tooltip formatter={(v, n) => [tipPct(v), n]} labelFormatter={(l, p) => `${l} (${p?.[0]?.payload?.weight?.toFixed(1)}% of the basket)`} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <ReferenceLine x={0} stroke="#71717a" />
              {SOURCES.map(s => <Bar key={s.key} dataKey={s.key} name={s.label} stackId="a" fill={s.color} />)}
              <Line dataKey="total" name="Net change" stroke="none" dot={{ r: 4, fill: '#18181b' }} legendType="circle" />
            </ComposedChart>
          </ChartContainer>

          <ChartContainer
            title="Consumer prices against current law, Years 1-35"
            subtitle="The VAT shift happens once; carbon costs fall as the economy decarbonizes; rents follow housing supply."
            source="Rents from the engine's housing module (real rents vs current law). Carbon costs fall with the engine's decarbonization path."
            height={320}
          >
            <ComposedChart data={path} stackOffset="sign" margin={{ top: 8, right: 16, bottom: 8, left: 8 }}>
              <CartesianGrid {...CHART_GRID} />
              <XAxis dataKey="year" {...CHART_AXIS} />
              <YAxis {...CHART_AXIS} tickFormatter={v => `${v}%`} width={48} />
              <Tooltip formatter={(v, n) => [tipPct(v), n]} labelFormatter={y => `Year ${y}`} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <ReferenceLine y={0} stroke="#71717a" />
              {SOURCES.map(s => <Bar key={s.key} dataKey={s.key} name={s.label} stackId="a" fill={s.color} />)}
              <Line dataKey="total" name="All items" stroke="#18181b" strokeWidth={2} dot={false} />
            </ComposedChart>
          </ChartContainer>

          <ChartContainer
            title={`What higher prices cost each income fifth, Year ${year}`}
            subtitle="Price changes applied to each fifth's current spending, beside the prebate and carbon dividend net of the programs they replace."
            source="Spending: BLS Consumer Expenditure Surveys 2025, Table 1101, cash spending only. Cash flows: the household model used on Household Impact. 2025 dollars per household."
            height={300}
          >
            <BarChart data={hhData} margin={{ top: 8, right: 16, bottom: 8, left: 8 }}>
              <CartesianGrid {...CHART_GRID} />
              <XAxis dataKey="label" {...CHART_AXIS} />
              <YAxis {...CHART_AXIS} ticks={hhTicks} domain={[hhTicks[0], hhTicks[hhTicks.length - 1]]} tickFormatter={v => `$${Math.round(v / 1000)}K`} width={52} />
              <Tooltip formatter={(v, n) => [usd(v), n]} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <ReferenceLine y={0} stroke="#71717a" />
              <Bar dataKey="priceCost" name="Higher prices cost" fill="#c27040" />
              <Bar dataKey="cash" name="Prebate and dividend, net of replaced programs" fill="#307ca6" />
            </BarChart>
          </ChartContainer>

          <Card>
            <CardContent className="pt-4">
              <h3 className="text-sm font-semibold mb-3">Households by income fifth, Year {year}</h3>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Income fifth</TableHead>
                    <TableHead className="text-right">Income</TableHead>
                    <TableHead className="text-right">Prices</TableHead>
                    <TableHead className="text-right">VAT and FAT</TableHead>
                    <TableHead className="text-right">Carbon</TableHead>
                    <TableHead className="text-right">Health</TableHead>
                    <TableHead className="text-right">Prebate and dividend, net</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {households.map(h => (
                    <TableRow key={h.key}>
                      <TableCell>{h.label}</TableCell>
                      <TableCell className="text-right font-mono">{usd(h.income)}</TableCell>
                      <TableCell className="text-right font-mono">{pct1(h.priceChange)}</TableCell>
                      <TableCell className="text-right font-mono">{usd(h.cost.vat)}</TableCell>
                      <TableCell className="text-right font-mono">{usd(h.cost.carbon)}</TableCell>
                      <TableCell className="text-right font-mono">{usd(h.cost.health)}</TableCell>
                      <TableCell className="text-right font-mono">{usd(h.flows.prebate + h.flows.dividend - h.flows.programs)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="text-[11px] text-muted-foreground mt-3">
                Income is mean income before taxes for the fifth. The lowest fifth spends about twice its reported
                income, so its price change is measured on what it spends. Health is the premiums and out-of-pocket
                costs the Supplement removes, capped at what the fifth spends on health today.
              </p>
            </CardContent>
          </Card>

          <InfoBox>
            <p className="font-semibold mb-1">How prices are built</p>
            <p className="mb-2">
              <strong>VAT.</strong> The 15% VAT raises the price of every taxed item by the rate times the pass-through.
              Rents, owners' equivalent rent and government fees are outside the base. Financial services and insurance
              rise by the FAT's revenue as a share of household spending on them. Pass-through: Benedek, de Mooij, Keen
              and Wingender (2020); Carare and Danninger (2008).
            </p>
            <p className="mb-2">
              <strong>Carbon.</strong> Gasoline, piped gas and electricity rise by the carbon price times CO2 per dollar
              (EIA emission coefficients and 2025 retail prices). Other goods carry the carbon embodied in their
              production (Fremstad and Paul 2019), scaled to 2025 by economy-wide CO2 per dollar of GDP. The pollution
              fee on power plants and industry is spread over electricity and embodied carbon.
            </p>
            <p className="mb-2">
              <strong>Rents.</strong> A land value tax cannot be passed on to tenants, because the supply of land is
              fixed. Rents move with housing supply against new households, from the engine's housing module.
            </p>
            <p>
              <strong>Health.</strong> Medical services fall by the share of out-of-pocket costs the Fund absorbs for
              people under 65; health insurance by the under-65 share of premiums. People 65 and over keep Medicare.
            </p>
          </InfoBox>
        </div>
      </div>
    </PageShell>
  );
}
