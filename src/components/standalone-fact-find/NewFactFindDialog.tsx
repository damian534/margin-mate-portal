import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Link2, Mail, Search, UserPlus, Users } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { factFindCall } from '@/lib/factFindApi';
import { isEmptyOrValidEmail } from '@/lib/email';
import { toast } from 'sonner';

export type FactFindDealOption = { id: string; first_name: string; last_name: string; email: string | null; opportunity_name?: string | null };
type Issued = { findId: string; applicantId: string; name: string; email: string; link: string; expires: string | null; onboarding: boolean; sentTo?: string; sentAt?: string };
const day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * One guided flow: create a client and their deal (or pick an existing deal), issue the personal fact-find link, then
 * offer the invitation. Nothing is emailed unless the broker presses Send, and only to the email saved on that deal.
 */
export function NewFactFindDialog({ open, onOpenChange, deals, withFactFind, onChanged, onOpenFind }: { open: boolean; onOpenChange: (open: boolean) => void; deals: FactFindDealOption[]; /** Deals that already have a fact find. */ withFactFind: Set<string>; onChanged: () => void | Promise<void>; onOpenFind: (findId: string) => void }) {
  const { effectiveBrokerId, isPreviewMode } = useAuth(); const queryClient = useQueryClient();
  const [mode, setMode] = useState<'new' | 'existing'>('new'); const [busy, setBusy] = useState(false); const [issued, setIssued] = useState<Issued | null>(null);
  const [firstName, setFirstName] = useState(''); const [lastName, setLastName] = useState(''); const [email, setEmail] = useState(''); const [phone, setPhone] = useState(''); const [source, setSource] = useState('');
  const [sources, setSources] = useState<{ name: string; label: string }[]>([]); const [query, setQuery] = useState(''); const [dealId, setDealId] = useState('');
  /** A deal created by this dialog, kept so a retry after a later failure never creates the client twice. */
  const [createdDeal, setCreatedDeal] = useState<FactFindDealOption | null>(null);
  useEffect(() => {
    if (!open) return;
    setMode('new'); setIssued(null); setFirstName(''); setLastName(''); setEmail(''); setPhone(''); setSource(''); setQuery(''); setDealId(''); setCreatedDeal(null);
    void supabase.from('lead_sources').select('name,label').order('display_order').then(({ data }) => setSources(data ?? []));
  }, [open]);
  const text = query.trim().toLowerCase();
  const matches = useMemo(() => deals.filter(deal => !text || `${deal.first_name} ${deal.last_name} ${deal.opportunity_name ?? ''} ${deal.email ?? ''}`.toLowerCase().includes(text)).slice(0, 40), [deals, text]);
  const chosen = deals.find(deal => deal.id === dealId);

  const createClient = async (): Promise<FactFindDealOption> => {
    if (createdDeal) return createdDeal;
    // Same pattern as Add Lead: a client contact first, then their deal linked to it.
    const { data: contact, error: contactError } = await supabase.from('contacts').insert({ first_name: firstName.trim(), last_name: lastName.trim(), email: email.trim() || null, phone: phone.trim() || null, type: 'client', created_by: effectiveBrokerId } as never).select('id').maybeSingle();
    if (contactError) console.error('Failed to create contact', contactError);
    const { data: lead, error } = await supabase.from('leads').insert({
      first_name: firstName.trim(), last_name: lastName.trim(), opportunity_name: `${firstName.trim()} ${lastName.trim()}`, email: email.trim() || null, phone: phone.trim() || null,
      source, source_contact_id: contact?.id ?? null, status: 'new', wip_status: null, broker_id: effectiveBrokerId,
    } as never).select('id,first_name,last_name,email,opportunity_name').single();
    if (error || !lead) throw new Error('The client could not be created. Please try again.');
    setCreatedDeal(lead as FactFindDealOption);
    return lead as FactFindDealOption;
  };
  const submit = async () => {
    if (mode === 'new') {
      if (!firstName.trim() || !lastName.trim()) { toast.error('First and last name are required.'); return; }
      if (!source) { toast.error('Please choose where this client came from.'); return; }
      if (!isEmptyOrValidEmail(email)) { toast.error('That email looks incomplete. Please fix it before saving.'); return; }
    } else if (!chosen) { toast.error('Choose a client first.'); return; }
    setBusy(true);
    try {
      const deal = mode === 'new' ? await createClient() : chosen!;
      const created = await factFindCall({ action: 'create', deal_id: deal.id });
      const { data: applicant, error } = await supabase.from('fact_find_applicants').select('id,name').eq('fact_find_id', created.id).order('display_order').limit(1).single();
      if (error || !applicant) throw new Error('The fact find was created, but its link could not be issued. Open it from the list to copy the link.');
      const linked = await factFindCall({ action: 'link', applicant_id: applicant.id });
      const [{ data: links }, { data: placed }] = await Promise.all([
        supabase.from('fact_find_links').select('expires_at').eq('applicant_id', applicant.id).is('revoked_at', null).order('created_at', { ascending: false }).limit(1),
        supabase.from('leads').select('wip_status').eq('id', deal.id).maybeSingle(),
      ]);
      setIssued({ findId: created.id, applicantId: applicant.id, name: applicant.name, email: (deal.email ?? '').trim(), link: `${window.location.origin}/fact-find/${linked.token}`, expires: links?.[0]?.expires_at ?? null, onboarding: placed?.wip_status === 'pending_fact_find' });
      void queryClient.invalidateQueries({ queryKey: ['deal-fact-find-states'] });
      await onChanged();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const send = async () => {
    if (!issued) return;
    setBusy(true);
    try { const result = await factFindCall({ action: 'invite', applicant_id: issued.applicantId }); setIssued({ ...issued, sentTo: result.sent_to, sentAt: result.invited_at }); toast.success(`Invitation sent to ${result.sent_to}`); await onChanged(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const copy = () => void navigator.clipboard.writeText(issued?.link ?? '').then(() => toast.success('Link copied'), () => toast.error('Select the link and copy it manually.'));
  const finish = () => { const id = issued?.findId; onOpenChange(false); if (id) onOpenFind(id); };
  const tab = (key: 'new' | 'existing', label: string, Icon: typeof Users) => <button type="button" role="tab" aria-selected={mode === key} onClick={() => setMode(key)} className={`flex-1 inline-flex items-center justify-center gap-2 h-11 rounded-md border text-sm font-semibold transition-colors ${mode === key ? 'bg-foreground text-background border-foreground' : 'bg-card text-foreground border-border hover:bg-muted'}`}><Icon className="w-4 h-4" />{label}</button>;

  return <Dialog open={open} onOpenChange={next => { if (!next && issued) finish(); else onOpenChange(next); }}>
    <DialogContent className="ff-paper sm:max-w-lg max-h-[90vh] overflow-y-auto" data-testid="new-fact-find">
      <DialogHeader><DialogTitle className="text-xl">{issued ? 'Fact-find link issued' : 'New fact find'}</DialogTitle><DialogDescription>{issued ? `${issued.name}’s personal link is ready. Nothing has been emailed.` : 'Create the client and their deal, or pick an existing one, then issue their personal link.'}</DialogDescription></DialogHeader>
      {!issued ? <div className="space-y-4">
        <div className="flex gap-2" role="tablist" aria-label="Who is this fact find for?">{tab('new', 'New client', UserPlus)}{tab('existing', 'Existing client', Users)}</div>
        {mode === 'new' ? <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5"><Label htmlFor="nff-first">First name</Label><Input id="nff-first" className="h-11" maxLength={100} value={firstName} disabled={!!createdDeal} onChange={e => setFirstName(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="nff-last">Last name</Label><Input id="nff-last" className="h-11" maxLength={100} value={lastName} disabled={!!createdDeal} onChange={e => setLastName(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="nff-email">Email</Label><Input id="nff-email" type="email" className="h-11" maxLength={254} value={email} disabled={!!createdDeal} onChange={e => setEmail(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="nff-phone">Mobile</Label><Input id="nff-phone" type="tel" className="h-11" maxLength={30} value={phone} disabled={!!createdDeal} onChange={e => setPhone(e.target.value)} /></div>
          <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="nff-source">Lead source</Label><Select value={source} onValueChange={setSource} disabled={!!createdDeal}><SelectTrigger id="nff-source" className="h-11"><SelectValue placeholder="Where did they come from?" /></SelectTrigger><SelectContent>{sources.map(s => <SelectItem key={s.name} value={s.name}>{s.label}</SelectItem>)}</SelectContent></Select></div>
          <p className="text-xs text-muted-foreground sm:col-span-2">This adds the client to Contacts and creates their deal in Onboarding → Pending Fact Find. The invitation can only go to the email entered here.</p>
        </div> : <div className="space-y-2">
          <div className="relative"><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden /><Input className="h-11 pl-9" aria-label="Search clients and deals" placeholder="Search clients and deals…" value={query} onChange={e => setQuery(e.target.value)} /></div>
          <ul className="ff-card max-h-64 overflow-y-auto divide-y divide-border" role="listbox" aria-label="Clients and deals">{matches.length ? matches.map(deal => <li key={deal.id}><button type="button" role="option" aria-selected={dealId === deal.id} onClick={() => setDealId(deal.id)} className={`w-full min-h-11 px-3 py-2 text-left flex items-center gap-2 text-sm ${dealId === deal.id ? 'bg-muted' : 'hover:bg-muted/60'}`}>
            <span className="min-w-0 flex-1"><span className="block font-medium truncate">{deal.opportunity_name?.trim() || `${deal.first_name} ${deal.last_name}`}</span><span className="block text-xs text-muted-foreground truncate">{deal.email || 'No email saved'}{withFactFind.has(deal.id) ? ' · already has a fact find' : ''}</span></span>
            {dealId === deal.id && <Check className="w-4 h-4 text-primary shrink-0" />}</button></li>) : <li className="p-3 text-sm text-muted-foreground">No clients match.</li>}</ul>
          {chosen && <p className="text-xs text-muted-foreground">{withFactFind.has(chosen.id) ? 'This deal already has a fact find — a fresh personal link will be issued for it.' : 'A fact find will be created on this deal. If the deal is still on the Leads board it moves to Onboarding → Pending Fact Find.'}</p>}
        </div>}
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2"><Button variant="ghost" className="h-11" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button><Button className="h-11" disabled={busy || isPreviewMode || (mode === 'existing' && !chosen)} onClick={() => void submit()}><Link2 className="w-4 h-4 mr-2" />{busy ? 'Working…' : mode === 'new' && !createdDeal ? 'Create client and issue link' : 'Issue fact-find link'}</Button></div>
      </div> : <div className="space-y-4" data-testid="new-fact-find-issued">
        <dl className="ff-card divide-y divide-border text-sm">
          <div className="flex justify-between gap-3 p-3"><dt className="text-muted-foreground">Client</dt><dd className="font-medium text-right break-words min-w-0">{issued.name}</dd></div>
          <div className="flex justify-between gap-3 p-3"><dt className="text-muted-foreground">Deal stage</dt><dd className="font-medium text-right" data-testid="issued-stage">{issued.onboarding ? 'Onboarding · Pending Fact Find' : 'Unchanged (already past Leads)'}</dd></div>
          <div className="flex justify-between gap-3 p-3"><dt className="text-muted-foreground">Link</dt><dd className="font-medium text-right" data-testid="issued-link-status">{issued.sentTo ? `Sent to ${issued.sentTo}` : 'Issued · not sent'}{issued.expires ? ` · expires ${day(issued.expires)}` : ''}</dd></div>
        </dl>
        <div className="flex gap-2"><Input readOnly aria-label={`Personal link for ${issued.name}`} value={issued.link} onFocus={e => e.target.select()} /><Button variant="outline" size="icon" className="shrink-0" title="Copy link" aria-label="Copy link" onClick={copy}><Copy className="w-4 h-4" /></Button></div>
        <div className="space-y-2">
          <Button className="h-11 w-full" disabled={busy || !issued.email || !!issued.sentTo} onClick={() => void send()}><Mail className="w-4 h-4 mr-2" />{issued.sentTo ? 'Invitation sent' : issued.email ? `Send invitation to ${issued.email}` : 'Send invitation'}</Button>
          <p className="text-xs text-muted-foreground" data-testid="issued-invite-note">{issued.sentTo ? `Emailed ${new Date(issued.sentAt ?? Date.now()).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}.` : issued.email ? 'Only sent when you press the button, and only to this client’s email on the deal.' : 'No email is saved on this deal, so copy the link instead.'}</p>
          <Button variant="outline" className="h-11 w-full" disabled={busy} onClick={finish}>Open fact find</Button>
        </div>
      </div>}
    </DialogContent>
  </Dialog>;
}
