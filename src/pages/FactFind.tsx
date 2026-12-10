import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardCheck, Plus, ExternalLink, ChevronRight, RefreshCw } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { AppHeader } from '@/components/AppHeader';
import { AppSideNav } from '@/components/AppSideNav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { factFindCall } from '@/lib/factFindApi';
import { STATUS_LABEL } from '../../supabase/functions/_shared/factFindAnswers';
import { AddCoApplicant, CombinedPosition, FACT_FIND_SELECT, FactFindApplicantPanel, FactFindStatusBadge, factFindDocumentsLine, factFindOverview, useFactFindAutoRefresh, type FactFindRow } from '@/components/standalone-fact-find/FactFindApplicantPanel';
import { toast } from 'sonner';
type Find = FactFindRow;
export default function FactFind() {
  const { effectiveBrokerId, isPreviewMode } = useAuth(); const navigate = useNavigate();
  const [items, setItems] = useState<Find[]>([]); const [leads, setLeads] = useState<{ id: string; first_name: string; last_name: string }[]>([]); const [deal, setDeal] = useState(''); const [selected, setSelected] = useState<string>(); const [query, setQuery] = useState(''); const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(true);
    const load = async (quiet = false) => {
    if (!effectiveBrokerId || isPreviewMode) { setLoading(false); return; }
    const [finds, clients] = await Promise.all([supabase.from('fact_finds').select(FACT_FIND_SELECT).order('created_at', { ascending: false }), supabase.from('leads').select('id,first_name,last_name').order('first_name')]);
    // A failed background refresh keeps what is on screen rather than emptying the list.
    if (finds.error || clients.error) { if (!quiet) toast.error('Could not load Fact Find. Please try again.'); setLoading(false); if (quiet) return; }
    setItems((finds.data ?? []) as unknown as Find[]); setLeads(clients.data ?? []);
    setLoading(false);
  };
  useEffect(() => { void load(); }, [effectiveBrokerId, isPreviewMode]);
  useFactFindAutoRefresh(() => load(true), !!effectiveBrokerId && !isPreviewMode);
  const run = async (action: () => Promise<void>) => { setBusy(true); try { await action(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const current = items.find(item => item.id === selected);
  return <div className="min-h-screen bg-background"><AppHeader/><div className="flex"><div className="hidden lg:block"><AppSideNav/></div><main className="min-w-0 flex-1 px-4 py-6 md:p-8 space-y-7">
    <header className="flex justify-between items-start flex-wrap gap-4"><div className="space-y-2"><h1 className="text-3xl font-semibold flex gap-3 items-center"><ClipboardCheck className="w-7 h-7 text-primary"/>Fact Find</h1><p className="text-sm text-muted-foreground">Client fact finds, personal links, signatures and documents</p></div><div className="flex gap-2 flex-wrap"><Button variant="outline" onClick={() => navigate('/fact-find/preview')}><ExternalLink className="w-4 h-4 mr-2"/>Client preview</Button><Button variant="ghost" size="icon" title="Refresh fact finds" onClick={() => void load()}><RefreshCw className="w-4 h-4"/></Button></div></header>
    <section className="flex flex-wrap items-center gap-3 border-y border-border py-5"><Select value={deal} onValueChange={setDeal}><SelectTrigger className="w-full sm:w-80"><SelectValue placeholder="Choose a client deal"/></SelectTrigger><SelectContent>{leads.map(lead => <SelectItem key={lead.id} value={lead.id}>{lead.first_name} {lead.last_name}</SelectItem>)}</SelectContent></Select><Button disabled={!deal || busy || isPreviewMode} onClick={() => void run(async () => { const result = await factFindCall({ action: 'create', deal_id: deal }); await load(); setSelected(result.id); })}><Plus className="w-4 h-4 mr-2"/>Create fact find</Button></section>
    <div className="grid lg:grid-cols-[320px_minmax(0,1fr)] gap-8"><section className="space-y-4"><Input placeholder="Search fact finds…" value={query} onChange={e => setQuery(e.target.value)}/>{loading ? <p className="text-muted-foreground">Loading…</p> : items.filter(item => item.fact_find_applicants.some(a => a.name.toLowerCase().includes(query.toLowerCase()))).map(item => <Button key={item.id} variant={selected === item.id ? 'secondary' : 'ghost'} className="w-full min-h-20 h-auto justify-between text-left whitespace-normal" onClick={() => setSelected(item.id)}><span><span className="block font-medium">{item.fact_find_applicants.find(a => a.display_order === 0)?.name}</span><span className="block text-xs text-muted-foreground mt-2">{[STATUS_LABEL[factFindOverview(item).status], factFindOverview(item).label].filter(Boolean).join(' · ')}</span>{factFindDocumentsLine(item) && <span className="block text-xs text-muted-foreground mt-1">{factFindDocumentsLine(item)}</span>}</span><ChevronRight className="w-4 h-4 shrink-0"/></Button>)}{!loading && !items.length && <p className="text-sm text-muted-foreground py-8">No fact finds yet.</p>}</section>
    <section className="space-y-6 min-w-0">{current ? <><div className="flex items-center gap-3"><h2 className="text-sm text-muted-foreground">Fact find status</h2><FactFindStatusBadge status={factFindOverview(current).status} />{factFindOverview(current).label && <span className="text-sm text-muted-foreground" data-testid="applicants-signed">{factFindOverview(current).label}</span>}</div><CombinedPosition find={current} />{[...current.fact_find_applicants].sort((a, b) => a.display_order - b.display_order).map(applicant => <FactFindApplicantPanel key={applicant.id} applicant={applicant} purpose={current.doc_purpose} enteredByName={current.fact_find_applicants.find(other => other.id === applicant.entered_by_applicant_id)?.name} onChanged={() => load()} disabled={busy} />)}<AddCoApplicant findId={current.id} disabled={busy || isPreviewMode} onAdded={() => load()} /></> : <div className="py-12 text-muted-foreground text-sm">Select a fact find to see its status, personal links and answers.</div>}</section></div>
  </main></div></div>;
}