import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Plus, Trash2, Send } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import { isValidEmail } from '@/lib/email';
import { RecipientWarnings } from '@/components/RecipientNotices';
import { DocumentSendDialog, type DocumentSend } from './DocumentSendDialog';
import type { MirRequestRow } from '@/lib/mirRequests';
import { outcomeLines, type DocumentCopy } from '@/lib/dealDocumentSend';

interface Applicant { id: string; name: string; email?: string | null; }

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  leadId: string;
  applicants: Applicant[];
  defaultLender?: string;
  isPreviewMode: boolean;
  onSent: () => void;
  /** Sample mode: shows the made-up request on screen. Nothing is saved or sent. */
  onSample?: (made: { request: MirRequestRow; documents: { id: string; name: string; section: string; applicant_id: string; is_mir: true; mir_batch_id: string; mir_requested_at: string; requested_at: string; status: string }[] }) => void;
}

const FALLBACK_FROM = { email: 'apply@margin.com.au', name: 'Margin Finance' };

/** Everyone who can be emailed is included to start with, so a co-applicant is never left out by accident. */
const emailable = (applicants: Applicant[]) => applicants.filter(a => isValidEmail(a.email)).map(a => a.id);

export function RequestMirDialog({ open, onOpenChange, leadId, applicants, defaultLender, isPreviewMode, onSent, onSample }: Props) {
  const { user } = useAuth();
  const [applicantIds, setApplicantIds] = useState<string[]>(emailable(applicants));
  const [lender, setLender] = useState(defaultLender || '');
  const [message, setMessage] = useState('');
  const [due, setDue] = useState('');
  const [docs, setDocs] = useState<{ name: string; section: string }[]>([{ name: '', section: 'Bank MIR' }]);
  const [fromOption, setFromOption] = useState<'me' | 'broker'>('me');
  const [myProfile, setMyProfile] = useState<{ email: string | null; name: string | null }>({ email: null, name: null });
  const [review, setReview] = useState<DocumentSend | null>(null);
  const batchId = useRef(''); const saved = useRef(false);

  useEffect(() => {
    if (!open) return;
    setApplicantIds(emailable(applicants));
    setLender(defaultLender || '');
    setMessage(''); setDue('');
    setDocs([{ name: '', section: 'Bank MIR' }]);
    setFromOption('me');
  }, [open, applicants, defaultLender]);

  useEffect(() => {
    if (!user || isPreviewMode) return;
    supabase.from('profiles').select('email, full_name').eq('user_id', user.id).maybeSingle().then(({ data }) => {
      setMyProfile({ email: (data as any)?.email || user.email || null, name: (data as any)?.full_name || null });
    });
  }, [user, isPreviewMode]);

  const fromOptions = useMemo(() => {
    const mine = myProfile.email || user?.email || null;
    return [
      { value: 'me', label: mine ? `${myProfile.name || 'Me'} <${mine}>` : 'My account', email: mine, name: myProfile.name || 'Margin Finance' },
      { value: 'broker', label: `${FALLBACK_FROM.name} <${FALLBACK_FROM.email}>`, email: FALLBACK_FROM.email, name: FALLBACK_FROM.name },
    ];
  }, [myProfile, user]);

  const selectedApplicants = applicants.filter(a => applicantIds.includes(a.id));
  const warnings = applicants.filter(a => !applicantIds.includes(a.id)).map(a => isValidEmail(a.email) ? `You unticked ${a.name}, so they will not receive this request.` : `${a.name} has ${a.email?.trim() ? `an email address that is not valid (${a.email})` : 'no email address saved'}, so they will not receive this request.`);
  const selectedFrom = fromOptions.find(f => f.value === fromOption) || fromOptions[1];

  const updateDoc = (i: number, key: 'name' | 'section', v: string) => setDocs(prev => prev.map((d, idx) => idx === i ? { ...d, [key]: v } : d));
  const addDoc = () => setDocs(prev => [...prev, { name: '', section: 'Bank MIR' }]);
  const removeDoc = (i: number) => setDocs(prev => prev.filter((_, idx) => idx !== i));

  const cleanedDocs = docs.map(d => ({ ...d, name: d.name.trim() })).filter(d => d.name.length > 0);
  const canSend = selectedApplicants.length > 0 && cleanedDocs.length > 0 && !!selectedFrom?.email;

  const toggleApplicant = (id: string) => {
    setApplicantIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const openReview = () => {
    if (!canSend) return;
    batchId.current = crypto.randomUUID();
    setReview({ title: 'Send the lender document request?', sender: 'send-mir-request', warnings, copies: selectedApplicants.map(a => ({
      id: a.id, name: a.name, email: a.email!.trim(), count: cleanedDocs.length, docIds: [],
      payload: { lead_id: leadId, app_url: 'https://connect.margin.com.au', applicant_id: a.id, document_names: cleanedDocs.map(d => d.name), lender: lender.trim() || undefined, message: message.trim() || undefined, from_email: selectedFrom.email!, from_name: selectedFrom.name || undefined, reply_to: selectedFrom.email! },
    })) });
  };
  /** Saves the request once, before the first email: a row per applicant per document, and one record of the batch. */
  const rowsFor = (people: { applicantId: string }[], requestedAt: string) => people.flatMap(({ applicantId }) => cleanedDocs.map(d => ({
    name: d.name, section: d.section || 'Bank MIR', applicant_id: applicantId, is_mir: true as const, mir_batch_id: batchId.current, mir_requested_at: requestedAt, requested_at: requestedAt, status: 'pending',
  })));
  const save = async (copies: DocumentCopy[]): Promise<DocumentCopy[] | null> => {
    const requestedAt = new Date().toISOString(); const ready: DocumentCopy[] = [];
    for (const copy of copies) {
      let applicantId = copy.id;
      // The main applicant has no saved row yet when only the contact card is known.
      if (applicantId === 'contact-card-primary-applicant') {
        const { data, error } = await (supabase as any).from('lead_applicants').insert({ lead_id: leadId, name: copy.name, email: copy.email, employment_type: 'PAYG', display_order: 0 }).select('id').single();
        if (error || !data?.id) { toast.error('Could not create applicant record: ' + (error?.message || 'unknown error')); return null; }
        applicantId = data.id;
      }
      ready.push({ ...copy, payload: { ...copy.payload, applicant_id: applicantId } });
    }
    const { error } = await (supabase as any).from('document_requests').insert(rowsFor(ready.map(copy => ({ applicantId: copy.payload.applicant_id as string })), requestedAt).map(row => ({ ...row, lead_id: leadId })));
    if (error) { toast.error('Could not create MIR docs: ' + error.message); return null; }
    const { error: requestError } = await supabase.from('mir_requests').insert({
      id: batchId.current, lead_id: leadId, requested_by: user?.id ?? null, requested_at: requestedAt, lender: lender.trim() || null, message: message.trim() || null, due_date: due || null,
      from_email: selectedFrom.email!, from_name: selectedFrom.name || null, recipient_emails: ready.map(copy => copy.email), document_count: cleanedDocs.length * ready.length,
    });
    // The documents are saved and the email may still go; only the lender, date and message are missing, so say so.
    if (requestError) toast.error(`The lender${due ? ' and due date' : ''} could not be saved with this request.`);
    saved.current = true;
    return ready;
  };
  const record = async (copies: DocumentCopy[], results: Record<string, { status: string; error?: string }>) => {
    await supabase.from('notes').insert({ lead_id: leadId, author_id: user?.id ?? null, content: `📨 MIR${lender.trim() ? ` (${lender.trim()})` : ''}\n${outcomeLines(copies, results).join('\n')}\n${cleanedDocs.map(d => `• ${d.name}`).join('\n')}` } as any);
  };
  const closeReview = () => { setReview(null); if (saved.current) { saved.current = false; onSent(); onOpenChange(false); } };

  return (<>
    <Dialog open={open && !review} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-semibold uppercase tracking-wide">MIR</span>
            Request additional documents from client
          </DialogTitle>
          <DialogDescription>
            Use this when the bank has come back asking for more information after lodgement.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Recipients */}
          <div className="space-y-1.5">
            <Label className="text-xs">Send to applicant(s)</Label>
            <div className="space-y-1.5 border rounded-md p-2">
              {applicants.map(a => {
                const checked = applicantIds.includes(a.id);
                const disabled = !isValidEmail(a.email);
                return (
                  <div
                    key={a.id}
                    role="button"
                    onClick={() => !disabled && toggleApplicant(a.id)}
                    className={`flex items-center gap-2 text-sm rounded px-1.5 py-1 select-none ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:bg-muted/50'}`}
                  >
                    <Checkbox
                      checked={checked}
                      disabled={disabled}
                      onClick={(e) => e.stopPropagation()}
                      onCheckedChange={() => !disabled && toggleApplicant(a.id)}
                    />
                    <span className="flex-1">
                      <span className="font-medium">{a.name}</span>
                      {isValidEmail(a.email) ? <span className="text-muted-foreground"> — {a.email}</span> : <span className="text-muted-foreground"> (no valid email on file)</span>}
                    </span>
                  </div>
                );
              })}
            </div>
            <RecipientWarnings warnings={warnings} />
          </div>

          {/* Lender */}
          <div className="space-y-1.5">
            <Label className="text-xs">Lender (optional)</Label>
            <Input value={lender} onChange={e => setLender(e.target.value)} placeholder="e.g. CBA, Macquarie, Westpac" />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="mir-due" className="text-xs">Due date (optional)</Label>
            <Input id="mir-due" type="date" className="w-44" value={due} onChange={e => setDue(e.target.value)} />
            <p className="text-[11px] text-muted-foreground">When the lender needs these. Anyone who still owes something is reminded by email two days before and on the day, while document reminders are on for this deal.</p>
          </div>

          {/* From */}
          <div className="space-y-1.5">
            <Label className="text-xs">Send from</Label>
            <Select value={fromOption} onValueChange={(v: 'me' | 'broker') => setFromOption(v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {fromOptions.map(o => (
                  <SelectItem key={o.value} value={o.value} disabled={!o.email}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">Email is delivered through Margin's verified domain. The chosen address is set as Reply-To, so client replies go to you.</p>
          </div>

          {/* Message */}
          <div className="space-y-1.5">
            <Label className="text-xs">Personal message (optional)</Label>
            <Textarea value={message} onChange={e => setMessage(e.target.value)} rows={3} placeholder="Hi James, the bank has come back asking for…" />
          </div>

          {/* Docs */}
          <div className="space-y-2">
            <Label className="text-xs">Documents to request</Label>
            <div className="space-y-1.5">
              {docs.map((d, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input value={d.name} onChange={e => updateDoc(i, 'name', e.target.value)} placeholder="e.g. Updated payslip (last 4 weeks)" className="flex-1 h-9 text-sm" />
                  <Button variant="ghost" size="sm" className="h-9 w-9 p-0 text-muted-foreground hover:text-destructive" onClick={() => removeDoc(i)} disabled={docs.length === 1}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ))}
            </div>
            <Button variant="outline" size="sm" className="h-7 text-xs gap-1" onClick={addDoc}>
              <Plus className="w-3 h-3" /> Add another document
            </Button>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={openReview} disabled={!canSend} className="gap-1.5 bg-foreground text-background hover:bg-foreground/90">
            <Send className="w-3.5 h-3.5" /> {`Review and send (${cleanedDocs.length}${selectedApplicants.length > 1 ? ` × ${selectedApplicants.length}` : ''})`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
    <DocumentSendDialog send={review} sample={isPreviewMode} onSample={() => { const at = new Date().toISOString(); onSample?.({ request: { id: batchId.current, lender: lender.trim() || null, message: message.trim() || null, requested_at: at, due_date: due || null }, documents: rowsFor(selectedApplicants.map(a => ({ applicantId: a.id })), at).map(row => ({ ...row, id: crypto.randomUUID() })) }); saved.current = true; }} onClose={closeReview} prepare={save} onResult={record} />
  </>);
}
