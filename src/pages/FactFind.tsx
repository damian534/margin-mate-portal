import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardCheck, Plus, Copy, ExternalLink, Save, ChevronRight, ShieldCheck, RefreshCw } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useTenant } from '@/hooks/useTenant';
import { AppHeader } from '@/components/AppHeader';
import { AppSideNav } from '@/components/AppSideNav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { factFindCall, type FactFindLegal } from '@/lib/factFindApi';
import { privacyDraft } from '../../supabase/functions/_shared/factFindRules';
import { validLegal } from '../../supabase/functions/_shared/factFindRules';
import { STATUS_LABEL } from '../../supabase/functions/_shared/factFindAnswers';
import { FACT_FIND_SELECT, FactFindApplicantPanel, FactFindStatusBadge, type FactFindRow } from '@/components/standalone-fact-find/FactFindApplicantPanel';
import { toast } from 'sonner';
type Find = FactFindRow;
export default function FactFind() {
  const { effectiveBrokerId, isPreviewMode, role } = useAuth(); const { tenant, tenantFull } = useTenant(); const navigate = useNavigate();
  const [items, setItems] = useState<Find[]>([]); const [leads, setLeads] = useState<{ id: string; first_name: string; last_name: string }[]>([]); const [deal, setDeal] = useState(''); const [selected, setSelected] = useState<string>(); const [query, setQuery] = useState(''); const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(true); const [showLegal, setShowLegal] = useState(false);
  const [legal, setLegal] = useState<FactFindLegal>({ business_name: '', privacy_url: '', credit_guide_url: '', privacy_version: '1', privacy_summary: privacyDraft, approved: false });
    const load = async () => {
    if (!effectiveBrokerId || isPreviewMode) { setLoading(false); return; }
    const [finds, clients, settings] = await Promise.all([supabase.from('fact_finds').select(FACT_FIND_SELECT).order('created_at', { ascending: false }), supabase.from('leads').select('id,first_name,last_name').order('first_name'), supabase.from('fact_find_settings').select('*').eq('broker_id', effectiveBrokerId).maybeSingle()]);
    if (finds.error || clients.error || settings.error) toast.error('Could not load Fact Find. Please try again.');
    setItems((finds.data ?? []) as unknown as Find[]); setLeads(clients.data ?? []);
    if (settings.data) setLegal(settings.data); else setLegal(prev => ({ ...prev, business_name: tenantFull?.legal_name || tenant?.name || 'Margin Finance' })); setLoading(false);
  };
  useEffect(() => { void load(); }, [effectiveBrokerId, isPreviewMode, tenant?.name]);
  const run = async (action: () => Promise<void>) => { setBusy(true); try { await action(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const current = items.find(item => item.id === selected);
  return <div className="min-h-screen bg-background"><AppHeader/><div className="flex"><div className="hidden lg:block"><AppSideNav/></div><main className="min-w-0 flex-1 px-4 py-6 md:p-8 space-y-7">
    <header className="flex justify-between items-start flex-wrap gap-4"><div className="space-y-2"><h1 className="text-3xl font-semibold flex gap-3 items-center"><ClipboardCheck className="w-7 h-7 text-primary"/>Fact Find</h1><p className="text-sm text-muted-foreground">Client fact finds, personal links and signatures</p></div><div className="flex gap-2 flex-wrap"><Button variant="outline" onClick={() => navigate('/fact-find/preview')}><ExternalLink className="w-4 h-4 mr-2"/>Client preview</Button><Button variant="outline" onClick={() => setShowLegal(!showLegal)}><ShieldCheck className="w-4 h-4 mr-2"/>Privacy documents</Button><Button variant="ghost" size="icon" title="Refresh fact finds" onClick={() => void load()}><RefreshCw className="w-4 h-4"/></Button></div></header>
    {!loading && !isPreviewMode && !validLegal(legal) && <p className="text-sm text-warning border-l-2 border-warning pl-3">Clients can open their link but can’t get past the privacy step until you add and approve your Privacy Policy and Credit Guide under “Privacy documents”.</p>}
    {showLegal && <section className="border-y border-border py-6 space-y-5 max-w-2xl"><h2 className="text-lg font-semibold">Privacy documents</h2><div className="grid sm:grid-cols-2 gap-4">{[{ key: 'business_name', label: 'Business name' }, { key: 'privacy_url', label: 'Privacy Policy link' }, { key: 'credit_guide_url', label: 'Credit Guide link' }, { key: 'privacy_version', label: 'Document version' }].map(field => <div key={field.key} className="space-y-2"><Label htmlFor={field.key}>{field.label}</Label><Input id={field.key} type={field.key.endsWith('url') ? 'url' : 'text'} maxLength={2000} value={legal[field.key as keyof FactFindLegal] as string} onChange={e => setLegal({ ...legal, [field.key]: e.target.value, approved: false })}/></div>)}</div><div className="space-y-2"><Label htmlFor="privacy-summary">Plain-English privacy summary</Label><Textarea id="privacy-summary" rows={5} value={legal.privacy_summary} maxLength={5000} onChange={e => setLegal({ ...legal, privacy_summary: e.target.value, approved: false })}/><p className="text-xs text-muted-foreground">Draft wording — review against your approved documents before use.</p></div><label className="flex gap-3 items-start text-sm"><Checkbox checked={legal.approved} onCheckedChange={v => setLegal({ ...legal, approved: v === true })}/>I confirm this wording and these documents are approved for client use.</label><Button disabled={busy || isPreviewMode || !['broker', 'super_admin'].includes(role ?? '')} onClick={() => void run(async () => { await factFindCall({ action: 'settings', ...legal }); toast.success('Privacy documents saved'); })}><Save className="w-4 h-4 mr-2"/>Save documents</Button></section>}
    <section className="flex flex-wrap items-center gap-3 border-y border-border py-5"><Select value={deal} onValueChange={setDeal}><SelectTrigger className="w-full sm:w-80"><SelectValue placeholder="Choose a client deal"/></SelectTrigger><SelectContent>{leads.map(lead => <SelectItem key={lead.id} value={lead.id}>{lead.first_name} {lead.last_name}</SelectItem>)}</SelectContent></Select><Button disabled={!deal || busy || isPreviewMode} onClick={() => void run(async () => { const result = await factFindCall({ action: 'create', deal_id: deal }); await load(); setSelected(result.id); })}><Plus className="w-4 h-4 mr-2"/>Create fact find</Button></section>
    <div className="grid lg:grid-cols-[320px_minmax(0,1fr)] gap-8"><section className="space-y-4"><Input placeholder="Search fact finds…" value={query} onChange={e => setQuery(e.target.value)}/>{loading ? <p className="text-muted-foreground">Loading…</p> : items.filter(item => item.fact_find_applicants.some(a => a.name.toLowerCase().includes(query.toLowerCase()))).map(item => <Button key={item.id} variant={selected === item.id ? 'secondary' : 'ghost'} className="w-full min-h-20 h-auto justify-between text-left whitespace-normal" onClick={() => setSelected(item.id)}><span><span className="block font-medium">{item.fact_find_applicants.find(a => a.display_order === 0)?.name}</span><span className="block text-xs text-muted-foreground mt-2">{item.status === 'in_progress' ? `In progress · ${item.progress_pct}%` : STATUS_LABEL[item.status] ?? item.status}</span></span><ChevronRight className="w-4 h-4 shrink-0"/></Button>)}{!loading && !items.length && <p className="text-sm text-muted-foreground py-8">No fact finds yet.</p>}</section>
    <section className="space-y-6 min-w-0">{current ? <><div className="flex items-center gap-3"><h2 className="text-sm text-muted-foreground">Fact find status</h2><FactFindStatusBadge status={current.status} /></div>{[...current.fact_find_applicants].sort((a, b) => a.display_order - b.display_order).map(applicant => <FactFindApplicantPanel key={applicant.id} applicant={applicant} disabled={busy} />)}</> : <div className="py-12 text-muted-foreground text-sm">Select a fact find to see its status, personal links and answers.</div>}</section></div>
  </main></div></div>;
}