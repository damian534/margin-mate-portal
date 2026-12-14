import { LucideIcon } from 'lucide-react';
import { FF_STAT } from '@/lib/ffLook';

interface Props {
  label: string;
  Icon: LucideIcon;
  /** Kept for callers; every card now carries the same Margin red accent. */
  accent?: string;
  volume: number;
  count: number;
  period?: string;
  compact?: boolean;
}

/** A figures card in the fact-find look: white card, small-caps label, red icon and underline. Same figures as before. */
export function PipelineKpiCard({ label, Icon, volume, count, period = 'This Month', compact = false }: Props) {
  return (
    <div className={FF_STAT.card} data-testid="kpi-card">
      <div className={compact ? 'px-4 py-3' : 'px-5 pt-4 pb-6'}>
        <div className="flex items-center justify-between">
          <p className={FF_STAT.label}>{label}</p>
          <Icon className={FF_STAT.icon} aria-hidden />
        </div>
        <p className={`${FF_STAT.number} ${compact ? 'mt-2 text-2xl' : 'mt-6 text-4xl'}`}>
          <span className={`${compact ? 'text-lg' : 'text-2xl'} align-top text-muted-foreground`}>$</span>
          {volume.toLocaleString()}
        </p>
        <p className={`${FF_STAT.note} ${compact ? 'mt-1.5' : 'mt-3'}`}>
          {count} {count === 1 ? 'Transaction' : 'Transactions'}
        </p>
      </div>
      <div className={`${FF_STAT.foot} px-5 ${compact ? 'py-1.5' : 'py-2.5'} mb-[3px]`}>
        {period}
      </div>
    </div>
  );
}
