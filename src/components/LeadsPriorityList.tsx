import { DealFactFindBadge } from '@/components/standalone-fact-find/DealFactFindBadge';
import { useMemo, useState } from 'react';
import { LeadStatus } from '@/hooks/useLeadStatuses';
import { SmsComposeDialog } from '@/components/lead/SmsComposeDialog';
import { hasOverdueTask } from '@/lib/dealTaskUrgency';
import { FF } from '@/lib/ffLook';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { format, isToday, differenceInCalendarDays, differenceInMinutes, differenceInHours, differenceInDays } from 'date-fns';
import {
  ChevronRight,
  ChevronDown,
  Search,
  Phone,
  Mail,
  MessageSquare,
  AlarmClock,
  CalendarClock,
  CalendarPlus,
  Sparkles,
  Inbox,
  CheckCircle2,
  Facebook,
  Instagram,
  Linkedin,
  Globe,
  Users,
  Tag,
} from 'lucide-react';

interface Lead {
  id: string;
  first_name: string;
  last_name: string;
  opportunity_name?: string | null;
  email: string | null;
  phone: string | null;
  loan_amount: number | null;
  loan_purpose: string | null;
  status: string;
  source?: string | null;
  referral_partner_id?: string | null;
  created_at: string;
  assigned_to?: string | null;
  stage_entered_at?: string | null;
}

interface LeadSource {
  name: string;
  label: string;
}

interface LeadTask {
  id: string;
  lead_id: string;
  due_date: string | null;
  completed: boolean;
}

interface LeadsPriorityListProps {
  leads: Lead[];
  statuses: LeadStatus[];
  leadSources?: LeadSource[];
  getReferrerName?: (partnerId: string | null) => string | null;
  onOpenLead: (lead: Lead) => void;
  tasksByLead?: Map<string, LeadTask[]>;
  userName?: string;
}

/** Stages where a lead is no longer active, so it drops out of the follow-up inbox. */
function isTerminalStage(status: LeadStatus | undefined, statusName: string): boolean {
  const text = `${statusName} ${status?.label ?? ''}`.toLowerCase();
  return ['lost', 'park', 'not proceed', 'settle', 'archiv', 'withdrawn', 'dead'].some(k => text.includes(k));
}

/** A lead created within this window and with no follow-up scheduled is treated as "New". */
const NEW_LEAD_HOURS = 72;

type Bucket = 'overdue' | 'today' | 'new' | 'upcoming' | 'none' | 'closed';

function nextFollowUp(lead: Lead, tasksByLead?: Map<string, LeadTask[]>): Date | null {
  const tasks = tasksByLead?.get(lead.id)?.filter(t => !t.completed && t.due_date) || [];
  if (tasks.length === 0) return null;
  const earliest = tasks.reduce((a, b) => (new Date(a.due_date!) < new Date(b.due_date!) ? a : b));
  const d = new Date(earliest.due_date!);
  return isNaN(d.getTime()) ? null : d;
}

function getBucket(lead: Lead, status: LeadStatus | undefined, tasksByLead?: Map<string, LeadTask[]>): Bucket {
  if (isTerminalStage(status, lead.status)) return 'closed';
  const due = nextFollowUp(lead, tasksByLead);
  if (due) {
    if (isToday(due)) return 'today';
    if (due.getTime() < Date.now()) return 'overdue';
    return 'upcoming';
  }
  const created = new Date(lead.created_at);
  if (!isNaN(created.getTime()) && differenceInHours(new Date(), created) <= NEW_LEAD_HOURS) return 'new';
  return 'none';
}

function timeAgo(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const now = new Date();
  const mins = differenceInMinutes(now, d);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = differenceInHours(now, d);
  if (hrs < 24) return `${hrs}h ago`;
  const days = differenceInDays(now, d);
  if (days < 7) return `${days}d ago`;
  return format(d, 'd MMM');
}

function telHref(phone: string | null): string | null {
  if (!phone) return null;
  const cleaned = phone.replace(/[^\d+]/g, '');
  return cleaned ? `tel:${cleaned}` : null;
}

function sourceMeta(source: string | null | undefined, leadSources: LeadSource[]): { Icon: typeof Tag; label: string | null } {
  const label = source ? (leadSources.find(s => s.name === source)?.label || source) : null;
  const text = `${source ?? ''} ${label ?? ''}`.toLowerCase();
  if (text.includes('facebook')) return { Icon: Facebook, label };
  if (text.includes('instagram')) return { Icon: Instagram, label };
  if (text.includes('linkedin')) return { Icon: Linkedin, label };
  if (text.includes('referr') || text.includes('partner') || text.includes('existing client')) return { Icon: Users, label };
  if (text.includes('google') || text.includes('web') || text.includes('online')) return { Icon: Globe, label };
  return { Icon: Tag, label };
}

function followUpChip(bucket: Bucket, due: Date | null): { text: string; className: string } | null {
  if (!due || bucket === 'closed' || bucket === 'new' || bucket === 'none') return null;
  if (bucket === 'overdue') {
    const days = differenceInCalendarDays(new Date(), due);
    return { text: days <= 0 ? 'Follow-up overdue' : `Overdue by ${days}d`, className: FF.red };
  }
  if (bucket === 'today') return { text: 'Follow up today', className: FF.amber };
  const days = differenceInCalendarDays(due, new Date());
  return { text: days <= 1 ? 'Follow up tomorrow' : `Follow up ${format(due, 'd MMM')}`, className: FF.neutral };
}

/** Call, text and email, as the same small icon buttons the Fact Finds rows use. */
function QuickActions({ lead, onSms }: { lead: Lead; onSms: (lead: Lead) => void }) {
  const tel = telHref(lead.phone);
  const email = lead.email ? `mailto:${lead.email}` : null;
  if (!tel && !lead.phone && !email) return null;
  const btn = `${FF.iconButton} hover:text-foreground`;
  return (
    <div className="hidden sm:flex items-center gap-1.5 shrink-0">
      {tel && (
        <Button asChild variant="ghost" size="icon" className={btn}>
          <a href={tel} aria-label={`Call ${lead.first_name}`} title="Call"><Phone className="w-3.5 h-3.5" /></a>
        </Button>
      )}
      {lead.phone && (
        <Button type="button" variant="ghost" size="icon" className={btn} onClick={() => onSms(lead)} aria-label={`Text ${lead.first_name}`} title="Text">
          <MessageSquare className="w-3.5 h-3.5" />
        </Button>
      )}
      {email && (
        <Button asChild variant="ghost" size="icon" className={btn}>
          <a href={email} aria-label={`Email ${lead.first_name}`} title="Email"><Mail className="w-3.5 h-3.5" /></a>
        </Button>
      )}
    </div>
  );
}

function LeadRow({
  lead,
  bucket,
  status,
  leadSources,
  getReferrerName,
  tasksByLead,
  onOpenLead,
  onSms,
}: {
  lead: Lead;
  bucket: Bucket;
  status: LeadStatus | undefined;
  leadSources: LeadSource[];
  getReferrerName?: (partnerId: string | null) => string | null;
  tasksByLead?: Map<string, LeadTask[]>;
  onOpenLead: (lead: Lead) => void;
  onSms: (lead: Lead) => void;
}) {
  const { Icon: SourceIcon, label: sourceLabel } = sourceMeta(lead.source, leadSources);
  const referrer = getReferrerName?.(lead.referral_partner_id ?? null);
  const due = nextFollowUp(lead, tasksByLead);
  const chip = followUpChip(bucket, due);
  const isNew = bucket === 'new';
  const overdue = hasOverdueTask(tasksByLead?.get(lead.id));
  const name = lead.opportunity_name?.trim() || `${lead.first_name} ${lead.last_name}`;
  const meta = [referrer ? `via ${referrer}` : sourceLabel, lead.loan_amount ? `$${lead.loan_amount.toLocaleString()}` : null, status?.label, timeAgo(lead.created_at)].filter(Boolean).join(' · ');

  // The whole row opens the lead, as before; the name is the keyboard target, as on a Fact Finds row.
  return (
    <article data-testid="lead-row" onClick={() => onOpenLead(lead)} className={`${FF.row} cursor-pointer ${overdue ? 'bg-destructive/10' : ''}`}>
      <div className={FF.rowHead}>
        <div className={FF.rowMain}>
          <h3 className={FF.rowTitle}>
            <button type="button" className={FF.rowTitleButton} onClick={e => { e.stopPropagation(); onOpenLead(lead); }}>{name}</button>
          </h3>
          {isNew && <span className={`${FF.chip} ${FF.red}`}>New</span>}
          {chip && <span className={`${FF.iconChip} ${chip.className}`}><AlarmClock className="w-3 h-3" aria-hidden />{chip.text}</span>}
          <DealFactFindBadge leadId={lead.id} className="shrink-0 !px-2 !text-[11px]" />
          <span className={`${FF.meta} inline-flex min-w-0 items-center gap-1`} data-testid="lead-row-meta">
            {(sourceLabel || referrer) && <SourceIcon className="w-3 h-3 shrink-0" aria-hidden />}
            <span className="min-w-0 break-words">{meta}</span>
          </span>
        </div>
        <div className={FF.rowActions} onClick={e => e.stopPropagation()}>
          <QuickActions lead={lead} onSms={onSms} />
          <Button variant="outline" size="sm" className={FF.openButton} onClick={() => onOpenLead(lead)}>Open<ChevronRight className="w-3.5 h-3.5" /></Button>
        </div>
      </div>
    </article>
  );
}

const SECTIONS: Record<
  Bucket,
  { title: string; Icon: typeof AlarmClock; iconClass: string; collapsible: boolean; defaultOpen: boolean }
> = {
  overdue: { title: 'Overdue follow-ups', Icon: AlarmClock, iconClass: 'text-destructive', collapsible: false, defaultOpen: true },
  today: { title: 'Due today', Icon: CalendarClock, iconClass: 'text-warning', collapsible: false, defaultOpen: true },
  new: { title: 'New leads', Icon: Sparkles, iconClass: 'text-primary', collapsible: false, defaultOpen: true },
  upcoming: { title: 'Coming up', Icon: CalendarPlus, iconClass: 'text-muted-foreground', collapsible: false, defaultOpen: true },
  none: { title: 'No follow-up set', Icon: Inbox, iconClass: 'text-muted-foreground', collapsible: true, defaultOpen: false },
  closed: { title: 'Settled & closed', Icon: CheckCircle2, iconClass: 'text-success', collapsible: true, defaultOpen: false },
};

const SECTION_ORDER: Bucket[] = ['overdue', 'today', 'new', 'upcoming', 'none', 'closed'];

type Filter = 'all' | Bucket;

export function LeadsPriorityList({ leads, statuses, leadSources = [], getReferrerName, onOpenLead, tasksByLead, userName }: LeadsPriorityListProps) {
  const statusByName = useMemo(() => new Map(statuses.map(s => [s.name, s])), [statuses]);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [smsLead, setSmsLead] = useState<Lead | null>(null);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(Object.entries(SECTIONS).map(([k, v]) => [k, v.defaultOpen])),
  );

  const bucketed = useMemo(() => {
    const map = new Map<Bucket, Lead[]>(SECTION_ORDER.map(b => [b, []]));
    const q = query.trim().toLowerCase();
    for (const lead of leads) {
      if (q) {
        const haystack = `${lead.first_name} ${lead.last_name} ${lead.opportunity_name ?? ''} ${lead.loan_purpose ?? ''} ${lead.email ?? ''} ${lead.phone ?? ''}`.toLowerCase();
        if (!haystack.includes(q)) continue;
      }
      const bucket = getBucket(lead, statusByName.get(lead.status), tasksByLead);
      map.get(bucket)!.push(lead);
    }
    // Sort inside each bucket: by next follow-up where there is one, otherwise newest first.
    for (const [bucket, arr] of map) {
      arr.sort((a, b) => {
        const da = nextFollowUp(a, tasksByLead)?.getTime();
        const db = nextFollowUp(b, tasksByLead)?.getTime();
        if ((bucket === 'overdue' || bucket === 'today' || bucket === 'upcoming') && da && db) return da - db;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
    }
    return map;
  }, [leads, statusByName, tasksByLead, query]);

  const counts = useMemo(() => {
    const c = {} as Record<Bucket, number>;
    for (const b of SECTION_ORDER) c[b] = bucketed.get(b)!.length;
    return c;
  }, [bucketed]);

  const totalActive = counts.overdue + counts.today + counts.new + counts.upcoming + counts.none;

  const filters: { key: Filter; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: totalActive },
    { key: 'overdue', label: 'Overdue', count: counts.overdue },
    { key: 'today', label: 'Today', count: counts.today },
    { key: 'new', label: 'New', count: counts.new },
    { key: 'upcoming', label: 'Coming up', count: counts.upcoming },
    { key: 'none', label: 'No follow-up', count: counts.none },
  ];

  const visibleSections = SECTION_ORDER.filter(b => (filter === 'all' ? true : b === filter) && bucketed.get(b)!.length > 0);

  return (
    <div className="max-w-5xl space-y-6 pt-2 pb-16" data-testid="leads-priority">
      {/* Header */}
      <header className="space-y-2">
        <p className="ff-eyebrow">Pipeline</p>
        <h2 className="text-3xl font-bold">{userName ? `${userName}'s leads` : 'Leads'}</h2>
        <p className="text-sm text-muted-foreground">
          {totalActive === 0
            ? 'No active leads right now.'
            : counts.overdue > 0
              ? `${totalActive} active · ${counts.overdue} ${counts.overdue === 1 ? 'follow-up' : 'follow-ups'} overdue`
              : `${totalActive} active · you're on top of your follow-ups`}
        </p>
      </header>

      {/* Filter tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2" role="group" aria-label="Filter by follow-up">
        {filters.map(f => (
          <button key={f.key} type="button" aria-pressed={filter === f.key} data-testid={`lead-count-${f.key}`} onClick={() => setFilter(f.key)}
            className={`${FF.tile} ${filter === f.key ? FF.tileOn : FF.tileOff}`}>
            <span className={FF.tileNumber}>{f.count}</span>
            <span className={FF.tileLabel}>{f.label}</span>
          </button>
        ))}
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input className="h-11 pl-9" aria-label="Search name, phone or email" placeholder="Search name, phone, email…" value={query} onChange={e => setQuery(e.target.value)} />
      </div>

      {/* Sections */}
      <div className="space-y-3">
        {visibleSections.map(bucket => {
          const meta = SECTIONS[bucket];
          const sectionLeads = bucketed.get(bucket)!;
          const open = !meta.collapsible || (openSections[bucket] ?? meta.defaultOpen);
          return (
            <section key={bucket} aria-label={meta.title} className={`${FF.list} overflow-hidden`}>
              <button
                type="button"
                onClick={() => meta.collapsible && setOpenSections(s => ({ ...s, [bucket]: !open }))}
                className={`w-full flex items-center gap-2 px-3 py-2.5 sm:px-4 text-left ${meta.collapsible ? 'hover:bg-muted transition-colors' : 'cursor-default'}`}
              >
                <meta.Icon className={`w-3.5 h-3.5 shrink-0 ${meta.iconClass}`} aria-hidden />
                <span className={`${FF.columnTitle} flex-1`}>{meta.title}</span>
                <span className={FF.count}>{sectionLeads.length}</span>
                {meta.collapsible &&
                  (open ? (
                    <ChevronDown className="w-4 h-4 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-muted-foreground" />
                  ))}
              </button>
              {open && sectionLeads.map(lead => (
                <LeadRow
                  key={lead.id}
                  lead={lead}
                  bucket={bucket}
                  status={statusByName.get(lead.status)}
                  leadSources={leadSources}
                  getReferrerName={getReferrerName}
                  tasksByLead={tasksByLead}
                  onOpenLead={onOpenLead}
                  onSms={setSmsLead}
                />
              ))}
            </section>
          );
        })}

        {visibleSections.length === 0 && (
          <section className={FF.list} aria-label="Leads">
            <p className="p-5 text-muted-foreground" data-testid="no-leads">
              {query ? `No leads match your search — nothing found for “${query}”.` : leads.length === 0 ? 'No leads found.' : 'You’re all caught up. No overdue follow-ups and no new leads waiting.'}
            </p>
          </section>
        )}
      </div>

      <SmsComposeDialog lead={smsLead} onClose={() => setSmsLead(null)} />
    </div>
  );
}
