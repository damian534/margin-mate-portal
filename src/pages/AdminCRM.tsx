import { useQueryClient } from '@tanstack/react-query';
import { DEAL_DOCUMENTS_CHANGED, requestedStatus } from '@/lib/dealProgress';
import type { BrokerStatus } from '@/lib/brokerDocuments';
import { FACT_FIND_CHANGED } from '../../supabase/functions/_shared/factFindDocuments';
import { ReportsTab } from '@/components/reports/ReportsTab';
import { useEffect, useRef, useState, useMemo } from 'react';
import { LeadDetailSheet } from '@/components/LeadDetailSheet';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useLeadStatuses } from '@/hooks/useLeadStatuses';
import { usePersistedState } from '@/hooks/usePersistedState';
import { SAMPLE_LEADS_WITH_REFERRERS, SAMPLE_NOTES, SAMPLE_COMPANIES, SAMPLE_REFERRERS } from '@/lib/sample-data';
import { sampleLeads, sampleLeadTasks, sampleOnboardingLeads, SAMPLE_PARTNERS, sampleStageLeads, sampleReferrers } from '@/lib/leadSamples';
import { OnboardingBoard } from '@/components/OnboardingBoard';
import { CloseFileButton, ReopenFileButton, useCloseFile } from '@/components/CloseFile';
import { CloseOffButton, useCloseOff } from '@/components/CloseOff';
import { activeLinkCount, applyEntry, closeOffAllowed, lastClose, prettyStage, reopenStage, type CloseEntry } from '@/lib/closeFile';
import { deleteLeadRecords } from '@/lib/deleteLead';
import { AppHeader } from '@/components/AppHeader';
import { AppSideNav } from '@/components/AppSideNav';
import { StatusBadge } from '@/components/StatusBadge';
import { TasksPanel } from '@/components/TasksPanel';
import { LeadsKanban } from '@/components/LeadsKanban';
import { LeadsPriorityList } from '@/components/LeadsPriorityList';
import { hasOverdueTask } from '@/lib/dealTaskUrgency';
import { replaceLeadTasks } from '@/lib/leadTaskSync';
import { StatusSettings } from '@/components/StatusSettings';
import { CompanyManagement, Company } from '@/components/CompanyManagement';
import { CompanyCRM } from '@/components/company/CompanyCRM';
import { ReferrerProfileData } from '@/components/ReferrerProfile';
import { PartnersHub } from '@/components/partners/PartnersHub';
import { PipelineKpiCard } from '@/components/PipelineKpiCard';
import { AddLeadDialog } from '@/components/AddLeadDialog';
import { ContactsManagement, Contact } from '@/components/ContactsManagement';
import { IncomingReferralsPanel } from '@/components/IncomingReferralsPanel';
import { WIPDashboard } from '@/components/WIPDashboard';
import { StageDashboard } from '@/components/StageDashboard';
import { useWipStatuses } from '@/hooks/useWipStatuses';
import { getDealDashboard, getStatusDashboard, getLeadsColumnKey, stageDashboard, LEAD_BOARD_OPTIONS, WIP_BOARD_OPTIONS } from '@/lib/crmDashboardGroups';
import { PipelineReport } from '@/components/PipelineReport';
import { AssigneeFilter } from '@/components/AssigneePicker';


import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { settlementTransition } from '@/lib/settlementTransition';
import { Search, TrendingUp, Clock, CheckCircle, AlertCircle, Filter, ListTodo, List, Columns, Building2, Users, BarChart3, DollarSign, Contact as ContactIcon, CalendarClock, Share2, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Briefcase, Wrench, Landmark, Settings2, LogOut } from 'lucide-react';
import { EDMPlatform } from '@/components/EDMPlatform';
import { Mail as MailIcon } from 'lucide-react';
import { useLocation, useSearchParams, useNavigate } from 'react-router-dom';
import { fileTabFrom, parseFileTab, withDealFile, type ClientFileTab } from '@/lib/dealFileTabs';
import { isPast, isToday, isTomorrow } from 'date-fns';
import { loadChecklistDuplicates } from '../../supabase/functions/_shared/dealChecklist';

type TaskDueFilter = 'all_leads' | 'overdue' | 'today' | 'tomorrow' | 'later' | 'no_tasks';

interface LeadTask {
  id: string;
  lead_id: string;
  due_date: string | null;
  completed: boolean;
}

function getLeadTaskDueCategory(leadId: string, tasksByLead: Map<string, LeadTask[]>): TaskDueFilter {
  const tasks = tasksByLead.get(leadId);
  if (!tasks || tasks.length === 0) return 'no_tasks';
  const activeTasks = tasks.filter(t => !t.completed);
  if (activeTasks.length === 0) return 'no_tasks';
  // Use the earliest due task to categorize
  const withDue = activeTasks.filter(t => t.due_date).sort((a, b) => new Date(a.due_date!).getTime() - new Date(b.due_date!).getTime());
  if (withDue.length === 0) return 'later'; // has tasks but no dates
  const earliest = new Date(withDue[0].due_date!);
  if (isToday(earliest)) return 'today';
  if (isTomorrow(earliest)) return 'tomorrow';
  if (isPast(earliest)) return 'overdue';
  return 'later';
}

interface Lead {
  id: string;
  referral_partner_id: string | null;
  broker_id: string | null;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  loan_amount: number | null;
  loan_purpose: string | null;
  status: string;
  custom_fields: Record<string, string>;
  created_at: string;
  updated_at: string;
  referrer_commission: number | null;
  referrer_commission_type: string;
  referrer_commission_paid: boolean;
  company_commission: number | null;
  company_commission_type: string;
  company_commission_paid: boolean;
  source: string | null;
  source_contact_id: string | null;
  referred_by_contact_id?: string | null;
  wip_status?: string | null;
  lodged_date?: string | null;
  proposal_sent_date?: string | null;
  approved_date?: string | null;
  settled_date?: string | null;
  estimated_settlement_date?: string | null;
  assigned_to?: string | null;
  opportunity_name?: string | null;
  stage_entered_at?: string | null;
  close_history?: CloseEntry[] | null;
}


interface LeadSource {
  id: string;
  name: string;
  label: string;
  display_order: number;
}


export default function AdminCRM() {
  const navigate = useNavigate();
  const { user, isPreviewMode, effectiveBrokerId, isBrokerOrAdmin, signOut } = useAuth();
  const { statuses, addStatus, updateStatus: updateLeadStatus, deleteStatus, reorderStatuses } = useLeadStatuses();
  const wipStatusManagement = useWipStatuses();
  const { statuses: wipStatuses } = wipStatusManagement;
  const [leads, setLeads] = useState<Lead[]>([]);
  const [filteredLeads, setFilteredLeads] = useState<Lead[]>([]);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = usePersistedState<string>('crm.leads.statusFilter', 'all');
  const [assigneeFilter, setAssigneeFilter] = usePersistedState<string[]>('crm.leads.assigneeFilterMulti', []);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [leadsView, setLeadsView] = usePersistedState<'table' | 'kanban' | 'priority'>('crm.leads.view.v4', 'priority');
  const [companies, setCompanies] = useState<Company[]>([]);
  const [referrers, setReferrers] = useState<ReferrerProfileData[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [leadSources, setLeadSources] = useState<LeadSource[]>([]);
  const [activeTab, setActiveTab] = usePersistedState<string>('crm.activeTab', 'leads');
  const [searchParams, setSearchParams] = useSearchParams();
  const { hash } = useLocation();
  const urlLead = searchParams.get('lead');
  const urlFileTab = urlLead ? fileTabFrom(searchParams, hash) : null;
  useEffect(() => {
    const t = searchParams.get('tab');
    if (!t) return;
    // Beside a deal, an older ?tab= can name one of the deal file's own tabs, except onboarding: that word always names the CRM dashboard.
    const legacyFileTab = parseFileTab(t);
    if (urlLead && legacyFileTab && legacyFileTab !== 'onboarding') { setSearchParams(prev => { const next = withDealFile(prev, urlLead, urlFileTab ?? 'summary'); next.delete('tab'); return next; }, { replace: true }); return; }
    if (t !== activeTab) setActiveTab(t);
    setSearchParams(prev => { const next = new URLSearchParams(prev); next.delete('tab'); return next; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);
  // The address holds the open deal and its tab (/admin?lead=<id>&section=documents), so links, bookmarks, a reload and
  // the Back button all land in the right place.
  const openedLead = useRef<string | null>(null);
  useEffect(() => {
    if (!urlLead) { if (openedLead.current) { openedLead.current = null; setSheetOpen(false); } return; }
    if (openedLead.current === urlLead || loading) return;
    openedLead.current = urlLead;
    const show = (lead: Lead) => { setSelectedLead(lead); setFocusTaskId(null); setSheetOpen(true); };
    const found = leads.find(l => l.id === urlLead);
    if (found) { show(found); return; }
    // Not in this brokerage's loaded list: read that one deal, if this person may see it.
    void (async () => {
      const { data } = isPreviewMode ? { data: null } : await supabase.from('leads').select('*').eq('id', urlLead).maybeSingle();
      if (openedLead.current !== urlLead) return;
      if (data) show(data as unknown as Lead); else { toast.error('This deal could not be found.'); closeDeal(); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlLead, loading]);
  /** Opens a deal's file by id, on a given tab. */
  const openDealFile = (leadId: string, tab: ClientFileTab = 'summary') => setSearchParams(prev => withDealFile(prev, leadId, tab));
  const closeDeal = () => { openedLead.current = null; setSheetOpen(false); setSearchParams(prev => withDealFile(prev, null), { replace: true }); };
  /** Sample mode: fact finds deleted in a deal's file, so the board leaves them out. Nothing is saved. */
  const [sampleDeletedFinds, setSampleDeletedFinds] = useState<string[]>([]);

  const [reportReferrerId, setReportReferrerId] = useState<string | null>(null);
  const [taskDueFilter, setTaskDueFilter] = usePersistedState<TaskDueFilter>('crm.leads.taskDueFilter', 'all_leads');
  const [leadTasks, setLeadTasks] = useState<LeadTask[]>([]);
  const [openContactId, setOpenContactId] = useState<string | null>(null);
  const [selectedCompanyCRM, setSelectedCompanyCRM] = useState<Company | null>(null);
  const queryClient = useQueryClient();
  const [docsByLead, setDocsByLead] = useState<Map<string, { statuses: BrokerStatus[]; files: { path: string; name: string; label: string }[] }>>(new Map());
  const [pendingReferralsCount, setPendingReferralsCount] = useState(0);
  const [stageAddDialog, setStageAddDialog] = useState<{ kind: 'lead' | 'wip'; name: string } | null>(null);
  const [navOpen, setNavOpen] = usePersistedState<boolean>('crm.nav.open', true);

  useEffect(() => {
    if (!user || isPreviewMode) return;
    let lastCount = 0;
    const fetchCount = async () => {
      const { count } = await supabase
        .from('lead_referrals')
        .select('id', { count: 'exact', head: true })
        .eq('to_broker_id', user.id)
        .eq('status', 'pending');
      const next = count || 0;
      if (next > lastCount && lastCount !== 0) {
        toast.info(`You have ${next - lastCount} new lead referral${next - lastCount > 1 ? 's' : ''} waiting`, {
          action: { label: 'View', onClick: () => setActiveTab('broker_referrals') },
        });
      }
      lastCount = next;
      setPendingReferralsCount(next);
    };
    fetchCount();
    const channel = supabase
      .channel('lead_referrals_in_app')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lead_referrals', filter: `to_broker_id=eq.${user.id}` }, () => fetchCount())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, isPreviewMode, setActiveTab]);

  const defaultSources: LeadSource[] = [
    { id: 's1', name: 'referral_partner', label: 'Referral Partner', display_order: 1 },
    { id: 's2', name: 'google', label: 'Google', display_order: 2 },
    { id: 's3', name: 'existing_client', label: 'Existing Client', display_order: 3 },
    { id: 's4', name: 'client_referral', label: 'Referral from Existing Client', display_order: 4 },
    { id: 's5', name: 'instagram', label: 'Instagram', display_order: 5 },
    { id: 's6', name: 'facebook', label: 'Facebook', display_order: 6 },
    { id: 's7', name: 'direct_call', label: 'Direct Call', display_order: 7 },
    { id: 's8', name: 'walk_in', label: 'Walk In', display_order: 8 },
  ];

  useEffect(() => {
    if (isPreviewMode) {
      // Sample mode shows made-up leads and follow-ups only; nothing is read from or written to the database.
      setLeads([...(SAMPLE_LEADS_WITH_REFERRERS as Lead[]), ...(sampleLeads() as unknown as Lead[]), ...(sampleOnboardingLeads() as unknown as Lead[]), ...(sampleStageLeads() as unknown as Lead[])]);
      setLeadTasks(sampleLeadTasks());
      setCompanies(SAMPLE_COMPANIES as Company[]);
      setReferrers([...(SAMPLE_REFERRERS as ReferrerProfileData[]), ...sampleReferrers()]);
      setLeadSources(defaultSources);
      setContacts([
        ...SAMPLE_PARTNERS.map(partner => ({ ...partner, company: null, type: 'client', notes: null, created_by: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() })),
        { id: 'c1', first_name: 'John', last_name: 'Smith', email: 'john@email.com', phone: '0411 222 333', company: 'Smith & Co', type: 'client', notes: 'Existing client since 2023', created_by: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
        { id: 'c2', first_name: 'Maria', last_name: 'Garcia', email: 'maria@email.com', phone: '0422 444 555', company: null, type: 'prospect', notes: null, created_by: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      ]);
      setLoading(false);
      return;
    }
    fetchLeads();
    fetchCompanies();
    fetchReferrers();
    fetchContacts();
    fetchLeadSources();
    fetchLeadTasks();
    fetchLeadDocs();
  }, [isPreviewMode]);
  // A document approved, declined, removed or sent on an open deal updates the cards behind it.
  useEffect(() => {
    if (isPreviewMode) return;
    const find = () => void queryClient.invalidateQueries({ queryKey: ['deal-fact-find-states'] });
    // The deal's own documents also decide whether its fact find reads Documents complete.
    const deal = () => { void fetchLeadDocs(); find(); };
    window.addEventListener(DEAL_DOCUMENTS_CHANGED, deal); window.addEventListener(FACT_FIND_CHANGED, find);
    return () => { window.removeEventListener(DEAL_DOCUMENTS_CHANGED, deal); window.removeEventListener(FACT_FIND_CHANGED, find); };
  }, [isPreviewMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const tasksByLead = useMemo(() => {
    const map = new Map<string, LeadTask[]>();
    for (const t of leadTasks) {
      const arr = map.get(t.lead_id) || [];
      arr.push(t);
      map.set(t.lead_id, arr);
    }
    return map;
  }, [leadTasks]);

  const dashboardLeads = useMemo(() => ({
    leads: leads.filter(l => getDealDashboard(l, statuses, wipStatuses) === 'leads'),
    onboarding: leads.filter(l => getDealDashboard(l, statuses, wipStatuses) === 'onboarding'),
    wip: leads.filter(l => getDealDashboard(l, statuses, wipStatuses) === 'wip'),
    parked: leads.filter(l => getDealDashboard(l, statuses, wipStatuses) === 'parked'),
    lost: leads.filter(l => getDealDashboard(l, statuses, wipStatuses) === 'lost'),
    preapproved: leads.filter(l => getDealDashboard(l, statuses, wipStatuses) === 'preapproved'),
    settled: leads.filter(l => getDealDashboard(l, statuses, wipStatuses) === 'settled'),
  }), [leads, statuses, wipStatuses]);
  // Close file / Reopen: one dialog for the Onboarding board, the Lost board and the deal view. The saved entry is
  // applied to the list at once, so boards, tiles and counts move without a reload.
  const lostStatus = statuses.find(s => stageDashboard(s.name, statuses) === 'lost')?.name ?? 'lost';
  const onboardingStages = useMemo(() => wipStatuses.filter(s => getStatusDashboard(s.name, wipStatuses, 'wip') === 'onboarding'), [wipStatuses]);
  const onOnboarding = (name: string) => getStatusDashboard(name, wipStatuses, 'wip') === 'onboarding';
  const fileName = (l: Lead) => l.opportunity_name?.trim() || `${l.first_name ?? ''} ${l.last_name ?? ''}`.trim() || 'Deal';
  const onFileChanged = async (leadId: string, entry: CloseEntry) => {
    setLeads(prev => prev.map(l => l.id === leadId ? applyEntry(l, entry, lostStatus) : l));
    setSelectedLead(prev => prev && prev.id === leadId ? applyEntry(prev, entry, lostStatus) : prev);
    if (isPreviewMode) return;
    // Closing or reopening also changes the fact find's links and history, shown in the open file.
    window.dispatchEvent(new Event(FACT_FIND_CHANGED));
    await fetchLeads();
  };
  const closeFile = useCloseFile({ sample: isPreviewMode, lostStatus, onChanged: onFileChanged });
  // Manual close-off: emails the client the saved Close-off final wording, then closes the file the same way.
  const closeOff = useCloseOff({ sample: isPreviewMode, lostStatus, onChanged: onFileChanged });
  const closeTarget = (l: Lead, find?: Parameters<typeof activeLinkCount>[0] | undefined, known = false) => ({ lead: l, name: fileName(l), stageLabel: wipStatuses.find(s => s.name === l.wip_status)?.label ?? (l.wip_status ? prettyStage(l.wip_status) : statuses.find(s => s.name === l.status)?.label ?? prettyStage(l.status)), onboarding: getDealDashboard(l, statuses, wipStatuses) === 'onboarding', hasFactFind: known ? !!find : null, links: known ? activeLinkCount(find) : null });
  const askCloseFile = (l: Lead, find?: Parameters<typeof activeLinkCount>[0] | undefined, known = false) => closeFile.askClose(closeTarget(l, find, known));
  const askReopenFile = (l: Lead) => closeFile.askReopen({ lead: l, name: fileName(l), stage: reopenStage(l, onboardingStages, onOnboarding) });
  const wipOnLeads = wipStatuses.filter(s => getStatusDashboard(s.name, wipStatuses, 'wip') === 'leads');
  // Lead and WIP stages on the Leads board share one display_order sequence once reordered together.
  const activeLeadStatuses = [
    ...statuses.filter(s => getStatusDashboard(s.name, statuses, 'leads') === 'leads'),
    ...wipOnLeads.map(s => ({ ...s, name: `wip:${s.name}` })),
  ].map((s, i) => ({ s, i })).sort((a, b) => ((a.s.display_order ?? 0) - (b.s.display_order ?? 0)) || (a.i - b.i)).map(x => x.s);
  const reorderLeadsColumns = async (names: string[]) => {
    const order = new Map(names.map((n, i) => [n, i]));
    const merged = [...statuses, ...wipOnLeads.map(s => ({ ...s, name: `wip:${s.name}` }))];
    const base = names.length;
    const numbered = merged.map((s, i) => ({ ...s, display_order: order.get(s.name) ?? base + i }));
    const own = numbered.filter(s => !s.name.startsWith('wip:'));
    const linked = numbered.filter(s => s.name.startsWith('wip:')).map(s => ({ ...wipOnLeads.find(w => w.id === s.id)!, display_order: s.display_order }));
    await reorderStatuses(own as any);
    await wipStatusManagement.reorderStatuses(linked as any);
  };
  const leadsViewRecords = filteredLeads.map(lead => ({ ...lead, status: getLeadsColumnKey(lead) }));
  const openLeadsRecord = (lead: { id: string }) => {
    const original = leads.find(record => record.id === lead.id);
    if (original) openLead(original);
  };
  const moveLeadsColumn = (leadId: string, column: string) => {
    if (column.startsWith('wip:')) updateWipStatus(leadId, column.slice(4));
    else {
      updateStatus(leadId, column);
      const record = leads.find(lead => lead.id === leadId);
      if (record?.wip_status) updateWipStatus(leadId, null);
    }
  };

  useEffect(() => {
    let result = dashboardLeads.leads;
    if (search) {
      const q = search.toLowerCase();
      result = result.filter(l =>
        `${l.first_name} ${l.last_name}`.toLowerCase().includes(q) ||
        l.email?.toLowerCase().includes(q) ||
        l.phone?.includes(q) ||
        getReferrerName(l.referral_partner_id)?.toLowerCase().includes(q)
      );
    }
    if (statusFilter !== 'all' && activeLeadStatuses.some(s => s.name === statusFilter)) {
      result = result.filter(l => getLeadsColumnKey(l) === statusFilter);
    }
    if (assigneeFilter.length > 0) {
      const wantUnassigned = assigneeFilter.includes('__unassigned__');
      result = result.filter(l => {
        const a = (l as any).assigned_to as string | null | undefined;
        if (!a) return wantUnassigned;
        return assigneeFilter.includes(a);
      });
    }
    if (taskDueFilter !== 'all_leads') {
      result = result.filter(l => getLeadTaskDueCategory(l.id, tasksByLead) === taskDueFilter);
    }
    setFilteredLeads(result);
  }, [dashboardLeads, statuses, wipStatuses, search, statusFilter, assigneeFilter, taskDueFilter, referrers, tasksByLead]);

  const fetchLeads = async () => {
    const tenantId = effectiveBrokerId || user?.id;
    let query = supabase.from('leads').select('*').order('created_at', { ascending: false });
    // Only ever show the current broker/tenant's own deals (super admins included)
    if (tenantId && !isPreviewMode) query = query.eq('broker_id', tenantId);
    const { data } = await query;
    setLeads((data as unknown as Lead[]) || []);
    setLoading(false);
  };


  const fetchCompanies = async () => {
    const { data } = await supabase.from('companies').select('*').order('name');
    setCompanies((data as Company[]) || []);
  };

  const fetchReferrers = async () => {
    try {
      // Fetch profiles that are referral_partners (registered) OR manually added (have broker_id but no role yet)
      const { data: roles } = await supabase.from('user_roles').select('user_id, role');
      const registeredPartnerIds = roles?.filter(r => r.role === 'referral_partner').map(r => r.user_id) || [];
      // Collect broker_staff and broker user_ids to exclude from referrers
      const staffAndBrokerIds = new Set(
        roles?.filter(r => r.role === 'broker_staff' || r.role === 'broker' || r.role === 'super_admin').map(r => r.user_id) || []
      );
      
      // Fetch all profiles with broker_id (includes manually added ones)
      const { data: brokerProfiles, error: bpError } = await supabase.from('profiles').select('*').not('broker_id', 'is', null);
      if (bpError) console.error('Error fetching broker profiles:', bpError);
      
      // Merge: registered partners + manually added ones (avoid duplicates), exclude staff/brokers
      const allProfiles = brokerProfiles || [];
      const seen = new Set<string>();
      const seenEmails = new Set<string>();
      const merged: ReferrerProfileData[] = [];
      for (const p of allProfiles) {
        // Skip broker_staff, brokers, and super_admins
        if (p.user_id && staffAndBrokerIds.has(p.user_id)) continue;
        if (!seen.has(p.id)) {
          seen.add(p.id);
          if (p.email) seenEmails.add(p.email.toLowerCase());
          merged.push(p as unknown as ReferrerProfileData);
        }
      }
      // Also add any registered partners whose profiles don't have broker_id set
      if (registeredPartnerIds.length) {
        const { data: regProfiles } = await supabase.from('profiles').select('*').in('user_id', registeredPartnerIds);
        for (const p of regProfiles || []) {
          if (!seen.has(p.id)) {
            seen.add(p.id);
            if (p.email) seenEmails.add(p.email.toLowerCase());
            merged.push(p as unknown as ReferrerProfileData);
          }
        }
      }

      // Also include contacts of type 'referrer' (added via Companies as agents)
      const { data: referrerContacts } = await supabase.from('contacts').select('*').eq('type', 'referrer');
      for (const c of referrerContacts || []) {
        // Skip if already present by email
        if (c.email && seenEmails.has(c.email.toLowerCase())) continue;
        const contactAsReferrer: ReferrerProfileData = {
          id: c.id,
          user_id: `contact-${c.id}`,
          full_name: `${c.first_name} ${c.last_name}`.trim(),
          email: c.email,
          phone: c.phone,
          company_name: c.company || null,
          company_id: null,
          date_of_birth: null,
          spouse_name: null,
          interests: null,
          address: null,
          license_number: null,
          custom_fields: {},
          broker_notes: c.notes,
          created_at: c.created_at,
        };
        merged.push(contactAsReferrer);
        if (c.email) seenEmails.add(c.email.toLowerCase());
      }

      setReferrers(merged);
    } catch (err) {
      console.error('fetchReferrers failed:', err);
      setReferrers([]);
    }
  };

  const fetchContacts = async () => {
    // Fetch ALL contacts in batches (Supabase default limit is 1000)
    const PAGE = 1000;
    let from = 0;
    const contactsList: Contact[] = [];
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const { data, error } = await supabase
        .from('contacts')
        .select('*')
        .order('created_at', { ascending: false })
        .range(from, from + PAGE - 1);
      if (error) {
        console.error('fetchContacts error:', error);
        break;
      }
      const batch = (data as unknown as Contact[]) || [];
      contactsList.push(...batch);
      if (batch.length < PAGE) break;
      from += PAGE;
      if (from > 100000) break; // safety
    }

    // Also include referral partners from profiles as contacts
    if (!isPreviewMode) {
      const { data: partnerProfiles } = await supabase.from('profiles').select('user_id, full_name, email, phone, company_name, created_at').not('broker_id', 'is', null);
      if (partnerProfiles && partnerProfiles.length > 0) {
        const contactEmails = new Set(contactsList.map(c => c.email?.toLowerCase()).filter(Boolean));
        const referrerContacts: Contact[] = partnerProfiles
          .filter(r => !r.email || !contactEmails.has(r.email.toLowerCase()))
          .map(r => {
            const nameParts = (r.full_name || '').split(' ');
            return {
              id: `referrer-${r.user_id}`,
              first_name: nameParts[0] || '',
              last_name: nameParts.slice(1).join(' ') || '',
              email: r.email || null,
              phone: r.phone || null,
              company: r.company_name || null,
              type: 'referrer',
              notes: null,
              created_by: null,
              created_at: r.created_at || new Date().toISOString(),
              updated_at: r.created_at || new Date().toISOString(),
            };
          });
        setContacts([...contactsList, ...referrerContacts]);
        return;
      }
    }
    setContacts(contactsList);
  };

  const fetchLeadSources = async () => {
    const { data } = await supabase.from('lead_sources').select('*').order('display_order');
    setLeadSources((data as unknown as LeadSource[]) || []);
  };

  const fetchLeadTasks = async () => {
    const { data } = await supabase.from('tasks').select('id, lead_id, due_date, completed');
    setLeadTasks((data as LeadTask[]) || []);
  };

  const fetchLeadDocs = async () => {
    // Read every checklist item in pages — the backend caps a single read at
    // 1000 rows, which used to leave later clients with no progress bar.
    const PAGE = 1000;
    const requests: any[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from('document_requests')
        .select('id, lead_id, name, status, requested_at, file_path, file_name, applicant_id, is_mir, fact_find_item, fact_find_applicant_id')
        .not('requested_at', 'is', null)
        .is('removed_at', null)
        .order('id')
        .range(from, from + PAGE - 1);
      if (error) break;
      const rows = (data as any[]) || [];
      requests.push(...rows);
      if (rows.length < PAGE) break;
    }

    // Pull EVERY file uploaded against each request (clients can upload several
    // per item, e.g. licence front + back). The legacy file_path column only
    // ever holds the most recent one.
    const requestIds = requests.map(r => r.id);
    const filesByRequest = new Map<string, { path: string; name: string }[]>();
    for (let i = 0; i < requestIds.length; i += 200) {
      const chunk = requestIds.slice(i, i + 200);
      if (chunk.length === 0) break;
      for (let from = 0; ; from += PAGE) {
        const { data: files, error } = await supabase
          .from('document_request_files')
          .select('document_request_id, file_path, file_name, uploaded_at')
          .in('document_request_id', chunk)
          .order('uploaded_at', { ascending: true })
          .range(from, from + PAGE - 1);
        if (error) break;
        const rows = (files as any[]) || [];
        for (const f of rows) {
          const list = filesByRequest.get(f.document_request_id) || [];
          list.push({ path: f.file_path, name: f.file_name || f.file_path.split('/').pop() || 'file' });
          filesByRequest.set(f.document_request_id, list);
        }
        if (rows.length < PAGE) break;
      }
    }


    const map = new Map<string, { statuses: BrokerStatus[]; files: { path: string; name: string; label: string }[] }>();
    // A deal document that duplicates a fact-find checklist item and holds nothing is asked for through the checklist, so it is not counted.
    const isDuplicate = await loadChecklistDuplicates(supabase);
    for (const d of requests) {
      if (isDuplicate({ ...d, files: filesByRequest.get(d.id) })) continue;
      const entry = map.get(d.lead_id) || { statuses: [], files: [] };
      // Fact-find items are counted from the fact find itself, and lender requests on the MIR tab; here they only add their files.
      if (!d.is_mir && !d.fact_find_applicant_id && !d.fact_find_item) entry.statuses.push(requestedStatus(d));

      const label = (d.name || 'Documents').replace(/[\\/:*?"<>|]/g, '-').trim() || 'Documents';
      const uploaded = filesByRequest.get(d.id) || [];
      if (uploaded.length > 0) {
        for (const f of uploaded) entry.files.push({ ...f, label });
      } else if (d.file_path) {
        // Fallback for older uploads recorded before per-file tracking existed
        entry.files.push({
          path: d.file_path,
          name: d.file_name || d.file_path.split('/').pop() || 'file',
          label,
        });
      }
      map.set(d.lead_id, entry);
    }
    setDocsByLead(map);
  };

  const downloadLeadDocsZip = async (leadId: string) => {
    const lead = leads.find(l => l.id === leadId);
    const entry = docsByLead.get(leadId);
    if (!entry || entry.files.length === 0) { toast.error('No uploaded documents'); return; }
    toast.info('Preparing ZIP...');
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) { toast.error('Please sign in again'); return; }

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/download-documents-zip`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string,
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ leadId }),
        },
      );

      if (!response.ok) {
        let message = 'Failed to build ZIP';
        try { message = (await response.json()).error || message; } catch { /* non-JSON response */ }
        toast.error(message);
        return;
      }

      const blob = await response.blob();
      if (!blob.size) { toast.error('The ZIP came back empty — please try again'); return; }
      const included = Number(response.headers.get('X-Zip-File-Count') || 0);
      const failed = Number(response.headers.get('X-Zip-Failed-Count') || 0);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${lead?.first_name || 'lead'}_${lead?.last_name || ''}_documents.zip`.trim();
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      if (failed > 0) toast.warning(`Downloaded ${included} file${included === 1 ? '' : 's'} · ${failed} could not be read`);
      else toast.success(`Downloaded all ${included} files`);
    } catch (e) {
      console.error(e);
      toast.error('Failed to download ZIP');
    }
  };

  const openLead = (lead: Lead, taskId?: string | null) => {
    openedLead.current = lead.id;
    setSelectedLead(lead);
    setFocusTaskId(taskId ?? null);
    setSheetOpen(true);
    openDealFile(lead.id);
  };

  const updateStatus = async (leadId: string, status: string) => {
    if (isPreviewMode) {
      toast.success('Status updated (preview)');
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, status, stage_entered_at: new Date().toISOString() } : l));
      if (selectedLead?.id === leadId) setSelectedLead(prev => prev ? { ...prev, status, stage_entered_at: new Date().toISOString() } : null);
      return;
    }
    const lead = leads.find(l => l.id === leadId);
    const oldStatus = lead?.status || '';
    const patch = settlementTransition('status', status, lead?.settled_date);
    const { error } = await supabase.from('leads').update(patch as any).eq('id', leadId);
    if (error) { toast.error('Failed to update status'); return; }
    toast.success('Status updated');
    const stageNow = new Date().toISOString();
    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...patch, status, stage_entered_at: stageNow } : l));
    if (selectedLead?.id === leadId) setSelectedLead(prev => prev ? { ...prev, ...patch, status, stage_entered_at: stageNow } : null);

    // A status change emails nobody: the referral partner email was removed with the partner portal.
  };

  const updateWipStatus = async (leadId: string, wip_status: string | null) => {
    const lead = leads.find(l => l.id === leadId);
    // Keep lead.status in sync: if file is now actively in WIP, it shouldn't show as Parked/Lost.
    const shouldClearStaleStatus =
      wip_status && wip_status !== 'settled' && lead && ['parked', 'lost'].includes(stageDashboard(lead.status, statuses) || '');
    const nextStatus = shouldClearStaleStatus ? 'in_progress' : lead?.status;
    const stageNow = new Date().toISOString();
    setLeads(prev => prev.map(l => l.id === leadId
      ? { ...l, wip_status, status: shouldClearStaleStatus ? 'in_progress' : l.status, stage_entered_at: stageNow }
      : l));
    if (isPreviewMode) { toast.success('WIP status updated (preview)'); return; }
    const updatePayload: any = settlementTransition('wip_status', wip_status, lead?.settled_date);
    if (shouldClearStaleStatus) updatePayload.status = 'in_progress';
    const { error } = await supabase.from('leads').update(updatePayload).eq('id', leadId);
    if (error) { toast.error('Failed to update WIP status'); await fetchLeads(); return; }
    toast.success('WIP status updated');
    await fetchLeads();
  };



  const updateCommission = async (leadId: string, fields: Record<string, any>) => {
    if (isPreviewMode) { toast.success('Commission updated (preview)'); setLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...fields } : l)); return; }
    const { error } = await supabase.from('leads').update(fields as any).eq('id', leadId);
    if (error) { toast.error('Failed to update commission'); return; }
    toast.success('Commission updated');
    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...fields } : l));
  };

  const duplicateLead = async (leadId: string) => {
    const original = leads.find(l => l.id === leadId);
    if (!original) return;
    if (isPreviewMode) {
      const copy = { ...original, id: crypto.randomUUID(), opportunity_name: `${original.opportunity_name || 'Loan'} (Copy)`, created_at: new Date().toISOString() } as Lead;
      setLeads(prev => [copy, ...prev]);
      toast.success('Lead duplicated (preview)');
      setSelectedLead(copy);
      return;
    }
    const { id, created_at, updated_at, ...rest } = original as any;
    const payload = {
      ...rest,
      opportunity_name: original.opportunity_name ? `${original.opportunity_name} (Copy)` : 'Copy',
      status: 'new',
      wip_status: null,
      close_history: [],
      lodged_date: null,
      approved_date: null,
      settled_date: null,
      referrer_commission_paid: false,
      company_commission_paid: false,
    };
    const { data, error } = await supabase.from('leads').insert(payload).select().single();
    if (error) { toast.error('Failed to duplicate'); console.error(error); return; }
    // Copy loan splits
    const { data: splits } = await supabase.from('loan_splits').select('amount, security_address, lender, application_id, display_order').eq('lead_id', leadId);
    if (splits && splits.length) {
      await supabase.from('loan_splits').insert(splits.map(s => ({ ...s, lead_id: (data as any).id })));
    }
    toast.success('Lead duplicated');
    await fetchLeads();
    openLead(data as unknown as Lead);
  };

  const deleteLead = async (leadId: string) => {
    if (isPreviewMode) {
      toast.success('Lead deleted (preview)');
      setLeads(prev => prev.filter(l => l.id !== leadId));
      closeDeal();
      setSelectedLead(null);
      return;
    }
    // The same deletion the Onboarding delete options use: notes and tasks first, then the lead.
    try { await deleteLeadRecords(leadId); } catch (error) {
      toast.error('Failed to delete lead');
      console.error(error);
      return;
    }
    toast.success('Lead deleted');
    setLeads(prev => prev.filter(l => l.id !== leadId));
    closeDeal();
    setSelectedLead(null);
  };

  const findReferrer = (partnerId: string | null) => {
    if (!partnerId) return null;
    return referrers.find(ref => ref.user_id === partnerId || ref.id === partnerId) || null;
  };

  const getReferrerName = (partnerId: string | null) => {
    return findReferrer(partnerId)?.full_name || null;
  };

  const getReferrerCompany = (partnerId: string | null) => {
    const r = findReferrer(partnerId);
    if (!r) return null;
    if (r.company_id) return companies.find(c => c.id === r.company_id)?.name || null;
    return r.company_name || null;
  };

  const stats = {
    total: leads.length,
    newLeads: leads.filter(l => l.status === 'new').length,
    active: leads.filter(l => !['settled', 'lost', 'new'].includes(l.status)).length,
    settled: leads.filter(l => l.status === 'settled').length,
  };

  const handleViewReport = (referrerId: string) => {
    setReportReferrerId(referrerId);
    setActiveTab('reports');
  };

  // The stage comes from the saved list, so a stage changed while the file is open is used straight away.
  const savedLead = selectedLead ? leads.find(l => l.id === selectedLead.id) : undefined;
  const fileLead: Lead | null = selectedLead && savedLead ? { ...selectedLead, status: savedLead.status, wip_status: savedLead.wip_status, close_history: savedLead.close_history } : selectedLead;
  const selectedBoard = fileLead ? getDealDashboard(fileLead, statuses, wipStatuses) : null;

  return (
    <div className="min-h-screen bg-background">
      <AppHeader compact />
      <div className="flex w-full items-start">
        {/* Collapsible side navigation */}
        <AppSideNav
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          pendingReferralsCount={pendingReferralsCount}
        />


      {/* Every CRM dashboard shares the fact-find look (paper, white cards, red accent) through the scoped tokens. */}
      <main data-testid="crm-main" className={`flex-1 min-w-0 px-4 sm:px-6 lg:px-8 xl:px-10 pt-4 pb-8 space-y-4 ff-paper min-h-screen ${activeTab === 'onboarding' ? '' : 'leads-paper'}`}>
        {/* Monthly Pipeline KPIs */}
        {(() => {
          const now = new Date();
          const y = now.getFullYear();
          const m = now.getMonth();
          const inMonth = (d?: string | null) => {
            if (!d) return false;
            const dt = new Date(d);
            return dt.getFullYear() === y && dt.getMonth() === m;
          };
          const calc = (key: 'lodged_date' | 'approved_date' | 'settled_date') => {
            const arr = leads.filter(l => inMonth((l as any)[key]));
            return { count: arr.length, volume: arr.reduce((s, l) => s + (l.loan_amount || 0), 0) };
          };
          const items = [
            { key: 'lodged', label: 'Lodged', icon: TrendingUp, accent: 'info', ...calc('lodged_date') },
            { key: 'approved', label: 'Approved', icon: CheckCircle, accent: 'warning', ...calc('approved_date') },
            { key: 'settled', label: 'Settled', icon: DollarSign, accent: 'success', ...calc('settled_date') },
          ];
          return (
            <div>
              <p className="ff-eyebrow leading-4 mb-2">Account overview</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {items.map((s) => (
                  <PipelineKpiCard
                    key={s.key}
                    compact
                    label={s.label}
                    Icon={s.icon}
                    accent={s.accent}
                    volume={s.volume}
                    count={s.count}
                    period={`This Month · ${now.toLocaleString('en-AU', { month: 'long', year: 'numeric' })}`}
                  />
                ))}
              </div>
            </div>
          );
        })()}

        {/* Tabs */}
        <Tabs value={activeTab} onValueChange={setActiveTab}>


          <TabsContent value="leads" className="space-y-3 mt-0">
            {/* The priority list carries its own title, so the page title shows on the table and board only. */}
            {leadsView !== 'priority' && <header className="space-y-1 pt-1" data-testid="leads-header">
              <p className="ff-eyebrow">Pipeline</p>
              <h2 className="text-2xl font-bold leading-tight">Leads</h2>
              <p className="text-sm text-muted-foreground">Every open lead: what’s due and where each one sits.</p>
            </header>}
            {/* Toolbar */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3 items-stretch sm:items-center" data-testid="leads-toolbar">
              <div className="relative flex-1 sm:min-w-[240px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input placeholder="Search leads or referrer..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
              </div>
              <Select value={activeLeadStatuses.some(s => s.name === statusFilter) ? statusFilter : 'all'} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full sm:w-48">
                  <Filter className="w-4 h-4 mr-2" /><SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  {activeLeadStatuses.map(s => <SelectItem key={s.name} value={s.name}>{s.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <AssigneeFilter value={assigneeFilter} onChange={setAssigneeFilter} />
              {/* View toggle */}
              <div role="group" aria-label="View" className="flex sm:inline-flex shrink-0 rounded-lg border border-border bg-card p-0.5">
                {([['priority', 'Priority', ListTodo, 'Priority list'], ['table', 'Table', List, 'Table view'], ['kanban', 'Board', Columns, 'Board view']] as const).map(([key, label, Icon, title]) => (
                  <button key={key} type="button" title={title} aria-pressed={leadsView === key} data-testid={`leads-view-${key}`} onClick={() => setLeadsView(key)}
                    className={`inline-flex flex-1 sm:flex-none justify-center h-10 sm:h-8 items-center gap-1.5 rounded-md px-2 sm:px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${leadsView === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}>
                    <Icon className="w-3.5 h-3.5" aria-hidden />{label}
                  </button>
                ))}
              </div>
              <StatusSettings
                statuses={statuses}
                onAdd={addStatus}
                onUpdate={updateLeadStatus}
                onDelete={deleteStatus}
                onReorder={reorderStatuses}
                boardOptions={[...LEAD_BOARD_OPTIONS]}
                linkedStatuses={wipOnLeads as any}
                onReorderLinked={wipStatusManagement.reorderStatuses as any}
              />
              <StatusSettings
                statuses={wipStatuses}
                onAdd={wipStatusManagement.addStatus}
                onUpdate={wipStatusManagement.updateStatus}
                onDelete={wipStatusManagement.deleteStatus}
                onReorder={wipStatusManagement.reorderStatuses}
                title="WIP Statuses"
                triggerLabel="Manage WIP Statuses"
                boardOptions={[...WIP_BOARD_OPTIONS]}
              />
              <AddLeadDialog
                leadSources={leadSources}
                referrers={referrers}
                contacts={contacts}
                isPreviewMode={isPreviewMode}
                onLeadAdded={() => { if (isPreviewMode) return; fetchLeads(); }}
                onContactCreated={() => { if (!isPreviewMode) fetchContacts(); }}
                onReferrerCreated={() => { if (!isPreviewMode) fetchReferrers(); }}
              />
            </div>

            {/* Task due date filter */}
            <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter by task due date">
              <CalendarClock className="w-4 h-4 text-muted-foreground mr-0.5" aria-hidden />
              {(() => {
                // Count against the same base set that the leads board uses (excludes WIP, respects search/status/assignee)
                // so the badge always matches what the user will see after clicking it.
                const countableLeads = dashboardLeads.leads.filter(l => {
                  if (search) {
                    const q = search.toLowerCase();
                    const matches =
                      `${l.first_name} ${l.last_name}`.toLowerCase().includes(q) ||
                      l.email?.toLowerCase().includes(q) ||
                      l.phone?.includes(q) ||
                      getReferrerName(l.referral_partner_id)?.toLowerCase().includes(q);
                    if (!matches) return false;
                  }
                  if (statusFilter !== 'all' && activeLeadStatuses.some(s => s.name === statusFilter) && getLeadsColumnKey(l) !== statusFilter) return false;
                  if (assigneeFilter.length > 0) {
                    const wantUnassigned = assigneeFilter.includes('__unassigned__');
                    const a = (l as any).assigned_to as string | null | undefined;
                    if (!a) { if (!wantUnassigned) return false; }
                    else if (!assigneeFilter.includes(a)) return false;
                  }
                  return true;
                });
                return ([
                { value: 'all_leads' as TaskDueFilter, label: 'All Leads' },
                { value: 'overdue' as TaskDueFilter, label: 'Overdue Tasks' },
                { value: 'today' as TaskDueFilter, label: 'Due Today' },
                { value: 'tomorrow' as TaskDueFilter, label: 'Due Tomorrow' },
                { value: 'later' as TaskDueFilter, label: 'Due Later' },
                { value: 'no_tasks' as TaskDueFilter, label: 'No Tasks' },
              ]).map(opt => {
                const count = opt.value === 'all_leads' ? countableLeads.length : countableLeads.filter(l => getLeadTaskDueCategory(l.id, tasksByLead) === opt.value).length;
                return (
                  <Button
                    key={opt.value}
                    variant="ghost"
                    size="sm"
                    aria-pressed={taskDueFilter === opt.value}
                    className={`h-9 sm:h-7 rounded-full border px-3 text-xs gap-1.5 ${taskDueFilter === opt.value ? 'border-foreground bg-foreground text-background hover:bg-foreground hover:text-background' : opt.value === 'overdue' && count > 0 ? 'border-destructive/30 bg-card text-destructive hover:bg-destructive/10 hover:text-destructive' : 'border-border bg-card text-foreground hover:bg-muted'}`}
                    onClick={() => setTaskDueFilter(opt.value)}
                  >
                    {opt.label}
                    {count > 0 && (
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-full tabular-nums ${
                        taskDueFilter === opt.value ? 'bg-background text-foreground' :
                        opt.value === 'overdue' && count > 0 ? 'bg-destructive/10 text-destructive' :
                        'bg-muted text-muted-foreground'
                      }`}>
                        {count}
                      </span>
                    )}
                  </Button>
                );
              });
              })()}
            </div>

            {/* Leads view */}
            {loading ? (
              <p className="text-muted-foreground text-center py-12">Loading leads...</p>
            ) : leadsView === 'priority' ? (
              <LeadsPriorityList
                leads={leadsViewRecords}
                statuses={activeLeadStatuses}
                leadSources={leadSources}
                getReferrerName={getReferrerName}
                onOpenLead={openLeadsRecord}
                tasksByLead={tasksByLead}
                userName={((user?.user_metadata?.full_name as string | undefined) || '').split(' ')[0] || undefined}
              />
            ) : leadsView === 'kanban' ? (
              <LeadsKanban
                look="factFind"
                leads={leadsViewRecords}
                colourMode="overdue"
                statuses={activeLeadStatuses}
                onReorderColumns={reorderLeadsColumns}
                leadSources={leadSources}
                getReferrerName={getReferrerName}
                getReferrerCompany={getReferrerCompany}
                getContactName={(contactId) => {
                  if (!contactId) return null;
                  const c = contacts.find(ct => ct.id === contactId);
                  return c ? `${c.first_name} ${c.last_name}` : null;
                }}
                onOpenLead={openLeadsRecord}
                onUpdateStatus={moveLeadsColumn}
                onUpdateWipStatus={(leadId, wip_status) => updateWipStatus(leadId, wip_status)}
                tasksByLead={tasksByLead}
                taskDueFilter={taskDueFilter}
                docsByLead={docsByLead}
                onDownloadDocs={downloadLeadDocsZip}
                onAddInStage={(statusName) => setStageAddDialog(statusName.startsWith('wip:') ? { kind: 'wip', name: statusName.slice(4) } : { kind: 'lead', name: statusName })}
              />
            ) : filteredLeads.length === 0 ? (
              <Card><CardContent className="p-0"><p className="text-muted-foreground text-center py-12">No leads found</p></CardContent></Card>
            ) : (
              <div className="space-y-6">
                {activeLeadStatuses.map(status => {
                  const statusLeads = filteredLeads.filter(l => getLeadsColumnKey(l) === status.name);
                  if (statusLeads.length === 0 && !status) return null;
                  return (
                    <div
                      key={status.name}
                      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const leadId = e.dataTransfer.getData('leadId');
                        if (leadId) moveLeadsColumn(leadId, status.name);
                      }}
                    >
                      <div className="flex items-center gap-2 mb-2">
                        <div className="w-3 h-3 rounded-full bg-muted-foreground" />
                        <h3 className="text-sm font-semibold">{status.label}</h3>
                        <span className="text-xs text-muted-foreground">({statusLeads.length})</span>
                      </div>
                      {statusLeads.length === 0 ? (
                        <div className="border border-dashed rounded-lg p-4 text-center text-xs text-muted-foreground">
                          Drop leads here
                        </div>
                      ) : (
                      <Card>
                        <CardContent className="p-0">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Client</TableHead>
                                <TableHead>Source</TableHead>
                                <TableHead>Referrer</TableHead>
                                <TableHead>Contact</TableHead>
                                <TableHead>Amount</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead>Date</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {statusLeads.map(lead => (
                                <TableRow
                                  key={lead.id}
                                  draggable
                                  onDragStart={(e) => {
                                    e.dataTransfer.setData('leadId', lead.id);
                                    e.dataTransfer.effectAllowed = 'move';
                                  }}
                                  className={`cursor-grab active:cursor-grabbing ${hasOverdueTask(tasksByLead.get(lead.id)) ? 'bg-destructive/10 hover:bg-destructive/15' : 'hover:bg-muted/50'}`}
                                  onClick={() => openLead(lead)}
                                >
                                  <TableCell className="font-medium">{lead.first_name} {lead.last_name}</TableCell>
                                  <TableCell>
                                    <span className="text-xs px-2 py-0.5 rounded-full bg-muted">
                                      {leadSources.find(s => s.name === lead.source)?.label || lead.source || '—'}
                                    </span>
                                  </TableCell>
                                  <TableCell>
                                    <div className="text-sm">
                                      <p className="font-medium">{getReferrerName(lead.referral_partner_id) || '—'}</p>
                                      {getReferrerCompany(lead.referral_partner_id) && (
                                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                                          <Building2 className="w-3 h-3" />
                                          {getReferrerCompany(lead.referral_partner_id)}
                                        </p>
                                      )}
                                    </div>
                                  </TableCell>
                                  <TableCell>
                                    <div className="text-sm">
                                      {lead.email && <p>{lead.email}</p>}
                                      {lead.phone && <p className="text-muted-foreground">{lead.phone}</p>}
                                    </div>
                                  </TableCell>
                                  <TableCell>{lead.loan_amount ? `$${lead.loan_amount.toLocaleString()}` : '—'}</TableCell>
                                  <TableCell><span className="text-xs text-muted-foreground">{status.label}</span></TableCell>
                                  <TableCell className="text-muted-foreground">{format(new Date(lead.created_at), 'dd MMM')}</TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </CardContent>
                      </Card>
                      )}
                    </div>
                  );
                })}
                {/* Leads with statuses not in the configured list */}
                {(() => {
                  const knownStatuses = activeLeadStatuses.map(s => s.name);
                  const uncategorized = filteredLeads.filter(l => !knownStatuses.includes(getLeadsColumnKey(l)));
                  if (uncategorized.length === 0) return null;
                  return (
                    <div>
                      <div className="flex items-center gap-2 mb-2">
                        <div className="w-3 h-3 rounded-full bg-muted-foreground" />
                        <h3 className="text-sm font-semibold">Other</h3>
                        <span className="text-xs text-muted-foreground">({uncategorized.length})</span>
                      </div>
                      <Card>
                        <CardContent className="p-0">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Client</TableHead>
                                <TableHead>Source</TableHead>
                                <TableHead>Referrer</TableHead>
                                <TableHead>Contact</TableHead>
                                <TableHead>Amount</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead>Date</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {uncategorized.map(lead => (
                                <TableRow key={lead.id} className={`cursor-pointer ${hasOverdueTask(tasksByLead.get(lead.id)) ? 'bg-destructive/10 hover:bg-destructive/15' : 'hover:bg-muted/50'}`} onClick={() => openLead(lead)}>
                                  <TableCell className="font-medium">{lead.first_name} {lead.last_name}</TableCell>
                                  <TableCell>
                                    <span className="text-xs px-2 py-0.5 rounded-full bg-muted">
                                      {leadSources.find(s => s.name === lead.source)?.label || lead.source || '—'}
                                    </span>
                                  </TableCell>
                                  <TableCell>
                                    <div className="text-sm">
                                      <p className="font-medium">{getReferrerName(lead.referral_partner_id) || '—'}</p>
                                    </div>
                                  </TableCell>
                                  <TableCell>
                                    <div className="text-sm">
                                      {lead.email && <p>{lead.email}</p>}
                                      {lead.phone && <p className="text-muted-foreground">{lead.phone}</p>}
                                    </div>
                                  </TableCell>
                                  <TableCell>{lead.loan_amount ? `$${lead.loan_amount.toLocaleString()}` : '—'}</TableCell>
                                  <TableCell><span className="text-xs text-muted-foreground">{statuses.find(s => s.name === lead.status)?.label || lead.status}</span></TableCell>
                                  <TableCell className="text-muted-foreground">{format(new Date(lead.created_at), 'dd MMM')}</TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </CardContent>
                      </Card>
                    </div>
                  );
                })()}
              </div>
            )}
          </TabsContent>

          <TabsContent value="tasks" className="mt-4">
            <TasksPanel
              leads={leads.map(l => ({ id: l.id, first_name: l.first_name, last_name: l.last_name }))}
              onOpenLead={(leadId, taskId) => { const lead = leads.find(l => l.id === leadId); if (lead) openLead(lead, taskId); }}
              onMoveLeadStage={updateWipStatus}
              onTasksChanged={fetchLeadTasks}
            />
          </TabsContent>

          {(['parked', 'lost', 'preapproved', 'settled'] as const).map(stage => (
            <TabsContent key={stage} value={stage} className="mt-4">
              <StageDashboard
                stage={stage}
                leads={dashboardLeads[stage]}
                loading={loading}
                onOpenLead={openLead}
                leadSources={leadSources}
                getReferrerName={getReferrerName}
                statuses={statuses}
                onUpdateStatus={updateStatus}
                wipStatuses={wipStatuses}
                onUpdateWipStatus={(leadId, wipStatus) => updateWipStatus(leadId, wipStatus)}
                getReferrerCompany={getReferrerCompany}
                getContactName={(contactId) => {
                  if (!contactId) return null;
                  const c = contacts.find(ct => ct.id === contactId);
                  return c ? `${c.first_name} ${c.last_name}` : null;
                }}
                tasksByLead={tasksByLead}
                docsByLead={docsByLead}
                onDownloadDocs={downloadLeadDocsZip}
                rowAction={stage === 'lost' ? lead => <ReopenFileButton name={fileName(lead)} disabled={closeFile.busy} className="h-9 sm:h-7 px-2 text-xs" onClick={() => askReopenFile(lead)} /> : undefined}
              />
            </TabsContent>
          ))}

          {/* Onboarding and Fact Finds are one board: every Onboarding deal, with its fact find on the card. */}
          <TabsContent value="onboarding" className="mt-0">
            <OnboardingBoard
              deals={dashboardLeads.onboarding}
              contacts={contacts}
              allDeals={leads}
              wipStatuses={wipStatuses}
              loading={loading}
              onOpenDeal={deal => openLead(deal as Lead)}
              onOpenFile={openDealFile}
              hiddenFinds={sampleDeletedFinds}
              onMoveDeal={updateWipStatus}
              onDealsChanged={() => { if (!isPreviewMode) return fetchLeads(); }}
              onDealDeleted={dealId => setLeads(prev => prev.filter(l => l.id !== dealId))}
              onCloseFile={(deal, find) => askCloseFile(deal as Lead, find, true)}
              onReopenFile={dealId => { const lead = leads.find(l => l.id === dealId); if (lead) askReopenFile(lead); }}
              fileBusy={closeFile.busy}
              tasksByLead={tasksByLead}
              docsByLead={docsByLead}
              addDeal={<AddLeadDialog
                leadSources={leadSources}
                referrers={referrers}
                contacts={contacts}
                isPreviewMode={isPreviewMode}
                onLeadAdded={() => { if (!isPreviewMode) fetchLeads(); }}
                onContactCreated={() => { if (!isPreviewMode) fetchContacts(); }}
                onReferrerCreated={() => { if (!isPreviewMode) fetchReferrers(); }}
                defaultWipStatus="onboarding"
              />}
            />
          </TabsContent>

          {(['wip'] as const).map(dashboard => (
          <TabsContent key={dashboard} value={dashboard} className="mt-4">
            <header className="space-y-1 mb-4" data-testid="wip-header"><p className="ff-eyebrow">Pipeline</p><h2 className="text-2xl font-bold leading-tight">WIP</h2><p className="text-sm text-muted-foreground">Every deal in progress, by loan stage.</p></header>
            <div className="flex justify-end mb-3">
              <AddLeadDialog
                leadSources={leadSources}
                referrers={referrers}
                contacts={contacts}
                isPreviewMode={isPreviewMode}
                onLeadAdded={() => { if (!isPreviewMode) fetchLeads(); }}
                onContactCreated={() => { if (!isPreviewMode) fetchContacts(); }}
                onReferrerCreated={() => { if (!isPreviewMode) fetchReferrers(); }}
                defaultWipStatus={wipStatuses.find(s => !stageDashboard(s.name, wipStatuses))?.name || 'researching'}
              />
            </div>
            <WIPDashboard
              key={dashboard}
              statusManagement={wipStatusManagement}
              dashboard={dashboard}
              leads={dashboardLeads[dashboard]}
              leadStatuses={statuses}
              isPreviewMode={isPreviewMode}
              onOpenLead={(lead) => openLead(lead as Lead)}
              docsByLead={docsByLead}
              onDownloadDocs={downloadLeadDocsZip}
              leadSources={leadSources}
              tasksByLead={tasksByLead}
              getReferrerName={getReferrerName}
              getReferrerCompany={getReferrerCompany}
              getContactName={(contactId) => {
                if (!contactId) return null;
                const c = contacts.find(ct => ct.id === contactId);
                return c ? `${c.first_name} ${c.last_name}` : null;
              }}
              onLocalUpdate={(leadId, wip_status) => {
                setLeads(prev => prev.map(l => l.id === leadId ? { ...l, wip_status } : l));
              }}
              onSendBackToLead={(leadId, leadStatus) => {
                updateStatus(leadId, leadStatus);
                updateWipStatus(leadId, null);
              }}
              onAddInStage={(wipName) => setStageAddDialog({ kind: 'wip', name: wipName })}
            />
          </TabsContent>

          ))}

          <TabsContent value="contacts" className="mt-4">
            <ContactsManagement
              contacts={contacts}
              onRefresh={fetchContacts}
              isPreviewMode={isPreviewMode}
              openContactId={openContactId}
              onContactOpened={() => setOpenContactId(null)}
              onOpenLead={(leadId) => { const lead = leads.find(l => l.id === leadId); if (lead) openLead(lead); }}
            />
          </TabsContent>

          <TabsContent value="partners" className="mt-4">
            {selectedCompanyCRM ? (
              <CompanyCRM
                company={selectedCompanyCRM}
                leads={leads}
                referrers={referrers}
                contacts={contacts}
                onBack={() => setSelectedCompanyCRM(null)}
                onOpenLead={openLead}
                isPreviewMode={isPreviewMode}
                onRefreshReferrers={fetchReferrers}
              />
            ) : (
              <div className="space-y-6">
                <PartnersHub
                  companies={companies}
                  referrers={referrers}
                  contacts={contacts}
                  leads={leads as any}
                  onOpenCompany={(c) => setSelectedCompanyCRM(c)}
                  onPartnerCreated={() => { if (!isPreviewMode) fetchReferrers(); }}
                  onManageList={() => {
                    document.getElementById('partners-manage-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                />
                <div id="partners-manage-section" className="space-y-6 pt-4 border-t">
                  <CompanyManagement companies={companies} onRefresh={fetchCompanies} onRefreshContacts={fetchContacts} isPreviewMode={isPreviewMode} referrers={referrers} contacts={contacts} onOpenContact={(contactId) => { setSheetOpen(false); setActiveTab('contacts'); setTimeout(() => setOpenContactId(contactId), 300); }} onOpenCompanyCRM={(company) => setSelectedCompanyCRM(company)} />
                </div>
              </div>
            )}
          </TabsContent>

          <TabsContent value="reports" className="mt-4">
            <ReportsTab leads={leads as any} leadSources={leadSources} getReferrerName={getReferrerName} onLeadUpdated={() => { if (!isPreviewMode) fetchLeads(); }} />
          </TabsContent>

          <TabsContent value="pipeline_report" className="mt-4">
            <PipelineReport leads={leads} getReferrerName={getReferrerName} />
          </TabsContent>


          <TabsContent value="broker_referrals" className="mt-4">
            <IncomingReferralsPanel />
          </TabsContent>

          <TabsContent value="edm" className="mt-4">
            <EDMPlatform isPreviewMode={isPreviewMode} />
          </TabsContent>



        </Tabs>
      </main>
      </div>


      {/* Lead Detail Sheet */}
      <LeadDetailSheet
        open={sheetOpen}
        onOpenChange={next => { if (!next) closeDeal(); }}
        activeTab={urlFileTab ?? 'summary'}
        onTabChange={tab => { if (selectedLead) setSearchParams(prev => withDealFile(prev, selectedLead.id, tab), { replace: true }); }}
        dealBoard={selectedBoard}
        onFactFindDeleted={(find, outcome) => {
          if (isPreviewMode && outcome.factFindDeleted) setSampleDeletedFinds(ids => [...ids, find.id]);
          if (outcome.leadDeleted) { closeDeal(); setSelectedLead(null); setLeads(prev => prev.filter(l => l.id !== find.deal_id)); }
        }}
        lead={selectedLead}
        initialTaskId={focusTaskId}
        statuses={statuses}
        leadSources={leadSources}
        referrerName={selectedLead ? getReferrerName(selectedLead.referral_partner_id) : null}
        referrerCompany={selectedLead ? getReferrerCompany(selectedLead.referral_partner_id) : null}
        sourceContactName={selectedLead?.referred_by_contact_id ? (() => {
          const c = contacts.find(ct => ct.id === selectedLead.referred_by_contact_id);
          return c ? `${c.first_name} ${c.last_name}` : null;
        })() : null}
        contacts={contacts}
        referrers={referrers}
        isPreviewMode={isPreviewMode}
        onUpdateStatus={updateStatus}
        onUpdateWipStatus={updateWipStatus}
        onUpdateCommission={updateCommission}
        onDeleteLead={deleteLead}
        onDuplicateLead={duplicateLead}
        onLeadChange={(updated) => {
          setSelectedLead(updated);
          setLeads(prev => prev.map(l => l.id === updated.id ? { ...l, ...updated } : l));
        }}
        onOpenContact={(contactId) => {
          closeDeal();
          setActiveTab('contacts');
          setTimeout(() => setOpenContactId(contactId), 300);
        }}
        sampleNotes={isPreviewMode && selectedLead ? (SAMPLE_NOTES[selectedLead.id] || []) as any : undefined}
        onLeadSourcesChanged={fetchLeadSources}
        onTasksChanged={(leadId, savedTasks) => {
          setLeadTasks(current => replaceLeadTasks(current, leadId, savedTasks));
        }}
        fileAction={selectedLead && fileLead ? (() => {
          const board = selectedBoard; const closed = lastClose(fileLead);
          if (board === 'onboarding') return <section className="ff-card p-4 flex flex-wrap items-center justify-between gap-3" aria-label="Close file" data-testid="deal-file-action">
            <p className="text-sm text-muted-foreground min-w-0 flex-1"><span className="font-semibold text-foreground">Close file.</span> Moves this deal to the Lost board and cancels the client’s fact-find link. Nothing is deleted and nothing is sent.</p>
            <CloseFileButton name={fileName(fileLead)} disabled={closeFile.busy || closeOff.busy} className="h-10" onClick={() => askCloseFile(fileLead)} />
            <p className="text-sm text-muted-foreground basis-full border-t pt-3" data-testid="deal-close-off-help"><span className="font-semibold text-foreground">Or send the close-off email first.</span> Emails the client the saved “Close-off final” wording, then closes the file with the reason “Closed off, no response”. You see the email and confirm before anything is sent.</p>
            <CloseOffButton name={fileName(fileLead)} disabled={closeFile.busy || closeOff.busy} className="h-10" onClick={() => closeOff.ask(closeTarget(fileLead))} /></section>;
          if (board === 'lost') return <section className="ff-card p-4 flex flex-wrap items-center justify-between gap-3" aria-label="Reopen file" data-testid="deal-file-action">
            <p className="text-sm text-muted-foreground min-w-0 flex-1"><span className="font-semibold text-foreground">{closed ? 'File closed.' : 'On the Lost board.'}</span> {closed ? `${closed.by_name ? `Closed by ${closed.by_name}` : 'Closed'} on ${new Date(closed.at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}${closed.reason ? ` — ${closed.reason}` : ' — no reason given'}. ` : ''}Reopening moves it back to Onboarding ({reopenStage(fileLead, onboardingStages, onOnboarding).label}); nothing is sent.</p>
            <ReopenFileButton name={fileName(fileLead)} disabled={closeFile.busy} className="h-10" onClick={() => askReopenFile(fileLead)} /></section>;
          if (closeOffAllowed(board)) return <section className="ff-card p-4 flex flex-wrap items-center justify-between gap-3" aria-label="Close off file" data-testid="deal-file-action">
            <p className="text-sm text-muted-foreground min-w-0 flex-1" data-testid="deal-close-off-help"><span className="font-semibold text-foreground">Close off this file.</span> Emails the client the saved “Close-off final” wording, then moves the file to the Lost board with the reason “Closed off, no response” and cancels their personal links. Nothing is deleted. You see the email and confirm before anything is sent.</p>
            <CloseOffButton name={fileName(fileLead)} disabled={closeFile.busy || closeOff.busy} className="h-10" onClick={() => closeOff.ask(closeTarget(fileLead))} /></section>;
          return null;
        })() : null}
      />
      {closeFile.dialog}{closeOff.dialog}
      <AddLeadDialog
        leadSources={leadSources}
        referrers={referrers}
        contacts={contacts}
        isPreviewMode={isPreviewMode}
        onLeadAdded={() => { if (!isPreviewMode) fetchLeads(); }}
        onContactCreated={() => { if (!isPreviewMode) fetchContacts(); }}
                onReferrerCreated={() => { if (!isPreviewMode) fetchReferrers(); }}
        hideTrigger
        open={!!stageAddDialog}
        onOpenChange={(v) => { if (!v) setStageAddDialog(null); }}
        defaultLeadStatus={stageAddDialog?.kind === 'lead' ? stageAddDialog.name : null}
        defaultWipStatus={stageAddDialog?.kind === 'wip' ? stageAddDialog.name : null}
      />
    </div>
  );
}
