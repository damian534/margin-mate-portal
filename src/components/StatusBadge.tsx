import { LeadStatus } from '@/hooks/useLeadStatuses';
import { getStatusConfig } from '@/lib/supabase-helpers';

interface StatusBadgeProps {
  status: string;
  statuses?: LeadStatus[];
}

export function StatusBadge({ status, statuses }: StatusBadgeProps) {
  const dynamic = statuses?.find(s => s.name === status);
  const color = dynamic?.color || getStatusConfig(status).color;
  const label = dynamic?.label || getStatusConfig(status).label;

  return (
    <span
      className="inline-flex items-center shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold"
      style={{
        backgroundColor: `${color}1a`,
        borderColor: `${color}55`,
        color: color,
      }}
    >
      {label}
    </span>
  );
}
