import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FF } from '@/lib/ffLook';
import type { TrendMonth } from '@/lib/reports';
import { money } from '@/lib/whiteboard';

const RED = 'hsl(var(--primary))'; const INK = 'hsl(var(--foreground))'; const GREEN = 'hsl(var(--success))';
const short = (n: number) => (n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}m` : n >= 1000 ? `$${Math.round(n / 1000)}k` : `$${n}`);
const tick = { fontSize: 11, fill: 'hsl(var(--muted-foreground))' };

/** The financial year month by month; months outside the chosen period are shown faded. */
export function ReportCharts({ trend, fyLabel }: { trend: TrendMonth[]; fyLabel: string }) {
  const fade = (m: TrendMonth) => (m.selected ? 1 : 0.3);
  return <div className="grid grid-cols-1 gap-3 xl:grid-cols-2" data-testid="report-charts">
    <section className={`${FF.card} !space-y-1`} aria-label="New leads by month">
      <h3 className="ff-eyebrow !text-foreground">New leads and lodgements by month · {fyLabel}</h3>
      <div className="h-60">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={trend} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
            <XAxis dataKey="label" tick={tick} tickLine={false} /><YAxis allowDecimals={false} tick={tick} tickLine={false} axisLine={false} />
            <Tooltip formatter={(value: any, name: any) => [value, name]} />
            <Legend iconType="square" wrapperStyle={{ fontSize: 11 }} />
            <Bar name="New leads" dataKey="leads" fill={RED} radius={[3, 3, 0, 0]}>{trend.map(m => <Cell key={m.key} fillOpacity={fade(m)} />)}</Bar>
            <Bar name="Deals lodged" dataKey="lodged" fill={INK} radius={[3, 3, 0, 0]}>{trend.map(m => <Cell key={m.key} fillOpacity={fade(m)} />)}</Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
    <section className={`${FF.card} !space-y-1`} aria-label="Lodged and settled value by month">
      <h3 className="ff-eyebrow !text-foreground">Lodged and settled value by month · {fyLabel}</h3>
      <div className="h-60">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
            <XAxis dataKey="label" tick={tick} tickLine={false} /><YAxis tick={tick} tickLine={false} axisLine={false} tickFormatter={short} />
            <Tooltip formatter={(value: any, name: any) => [money(Number(value)), name]} />
            <Legend iconType="square" wrapperStyle={{ fontSize: 11 }} />
            <Bar name="Lodged" dataKey="lodgedValue" fill={INK} radius={[3, 3, 0, 0]}>{trend.map(m => <Cell key={m.key} fillOpacity={fade(m)} />)}</Bar>
            <Bar name="Settled" dataKey="settledValue" fill={GREEN} radius={[3, 3, 0, 0]}>{trend.map(m => <Cell key={m.key} fillOpacity={fade(m)} />)}</Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  </div>;
}
