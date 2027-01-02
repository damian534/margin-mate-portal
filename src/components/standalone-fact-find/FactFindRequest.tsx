import { useEffect, useState, type KeyboardEvent } from 'react';
import { ClipboardList, Copy, FileText, Loader2, Lock, Plus, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { CUSTOM_NAME_MAX, CUSTOM_NOTE_MAX, YEAR_MAX, hasRequest } from '../../../supabase/functions/_shared/factFindDocuments';
import { derivedStage, documentsRequested, findName, type FactFindApplicantRow, type FactFindRow } from '@/lib/factFindBroker';
import { addExtraDocument, applyRequest, basicPreset, fullPreset, factFindComplete, normalise, requestEmailed, requestMessage, requestOptions, requestReach, requestStatus, requestable, startingSelection, type Selection, type Selections } from '@/lib/factFindRequest';
import { BankStatementsChip } from './FactFindWaitingOn';
import { toast } from 'sonner';

export type RequestResult = { changed: boolean; first: boolean; stageMoved: boolean; dealMoved: boolean };
/** Saves the request through the database function, which checks access, keeps held items and writes the audit entries. Sends nothing to the client. */
export async function saveRequest(find: FactFindRow, selections: Selections): Promise<RequestResult> {
  const preview = applyRequest(find, selections, 'you');
  const requests = requestable(find).filter(applicant => selections[applicant.id]).map(applicant => { const chosen = normalise(applicant, selections[applicant.id], find.doc_purpose); return { applicant_id: applicant.id, items: chosen.items, custom: chosen.custom, years: Object.fromEntries(Object.entries(chosen.years ?? {}).filter(([key]) => chosen.items.includes(key))) }; });
  const { data, error } = await supabase.rpc('fact_find_request_documents', { _fact_find_id: find.id, _from: preview.from, _basis: derivedStage(preview.find), _requests: requests });
  if (error) throw new Error(error.code === '42501' ? 'You don’t have access to request documents on this fact find.' : error.code === '22023' ? error.message : 'Could not save the document request. Please try again.');
  const saved = (data ?? {}) as { changed?: boolean; first?: boolean; stage_moved?: boolean; deal_moved?: boolean };
  return { changed: !!saved.changed, first: !!saved.first, stageMoved: !!saved.stage_moved, dealMoved: !!saved.deal_moved };
}
const copy = async (text: string, done: string) => { try { await navigator.clipboard.writeText(text); toast.success(done); } catch { toast.success('Ready — copy it from the box'); } };

type AddExtra = (entry: { name: string; section: string; note: string }, everyone: boolean) => { problem?: string; added?: string[] };
/** “Add a document” under one section of one applicant's list: a name, an optional note, and on a joint deal who it is for. */
function AddDocument({ applicant, section, others, onAdd }: { applicant: FactFindApplicantRow; section: string; /** How many other applicants are on the deal. */ others: number; onAdd: AddExtra }) {
  const [open, setOpen] = useState(false); const [name, setName] = useState(''); const [note, setNote] = useState(''); const [who, setWho] = useState<'one' | 'all'>('one'); const [problem, setProblem] = useState(''); const [done, setDone] = useState('');
  const id = `add-${applicant.id}-${section.replace(/\s+/g, '-')}`; const everyone = others === 1 ? 'Both applicants' : 'All applicants';
  const close = () => { setOpen(false); setName(''); setNote(''); setWho('one'); setProblem(''); };
  const add = () => { const result = onAdd({ name, section, note }, who === 'all'); if (result.problem) { setProblem(result.problem); return; } setDone(`Ticked on this list for ${(result.added ?? []).join(' and ')} — not saved yet.`); close(); };
  const enter = (event: KeyboardEvent) => { if (event.key === 'Enter') { event.preventDefault(); add(); } };
  if (!open) return <div className="flex flex-wrap items-center gap-2 pt-1"><Button type="button" variant="ghost" className="h-11 sm:h-8 gap-1.5 px-2 text-xs text-primary hover:text-primary" aria-label={`Add a document under ${section} for ${applicant.name}`} data-testid="add-document" onClick={() => { setDone(''); setOpen(true); }}><Plus className="w-3.5 h-3.5" />Add a document</Button>{done && <span role="status" className="text-xs text-muted-foreground">{done}</span>}</div>;
  return <div role="group" aria-label={`Add a document under ${section} for ${applicant.name}`} className="mt-2 space-y-3 rounded-lg border border-border bg-muted/40 p-3" data-testid="add-document-form">
    <div className="space-y-1"><Label htmlFor={`${id}-name`}>Document name</Label><Input id={`${id}-name`} autoFocus className="h-11 sm:h-9 bg-card" maxLength={CUSTOM_NAME_MAX} value={name} aria-invalid={!!problem} onChange={event => { setName(event.target.value); setProblem(''); }} onKeyDown={enter} /></div>
    <div className="space-y-1"><Label htmlFor={`${id}-note`}>Note for the client (optional)</Label><Input id={`${id}-note`} className="h-11 sm:h-9 bg-card" maxLength={CUSTOM_NOTE_MAX} value={note} onChange={event => setNote(event.target.value)} onKeyDown={enter} /></div>
    {others > 0 && <RadioGroup value={who} onValueChange={value => setWho(value as 'one' | 'all')} aria-label="Who is it for?" className="flex flex-wrap gap-x-5 gap-y-1">
      {([['one', `${applicant.name} only`], ['all', everyone]] as const).map(([value, label]) => <div key={value} className="flex min-h-9 items-center gap-2"><RadioGroupItem id={`${id}-${value}`} value={value} /><Label htmlFor={`${id}-${value}`} className="font-normal">{label}</Label></div>)}</RadioGroup>}
    {problem && <p role="alert" className="text-sm font-medium text-destructive">{problem}</p>}
    <div className="flex gap-2"><Button type="button" className="h-11 sm:h-9" data-testid="add-custom" onClick={add}>Add to {section}</Button><Button type="button" variant="ghost" className="h-11 sm:h-9" onClick={close}>Cancel</Button></div>
  </div>;
}

/** One applicant's tick list: presets, grouped templates, held items locked, and the broker's own extra items in each section. */
function ApplicantPicker({ applicant, purpose, selection, showName, others, onAdd, onChange }: { others: number; onAdd: AddExtra; applicant: FactFindApplicantRow; purpose?: string | null; selection: Selection; showName: boolean; onChange: (next: Selection) => void }) {
  const options = requestOptions(applicant, purpose, selection.custom, selection.years); const sections = [...new Set(options.map(option => option.section))];
  const set = (items: string[], custom = selection.custom) => onChange(normalise(applicant, { items, custom, years: selection.years }, purpose));
  // The year or period is typed here, before anything is sent; the name above it is exactly what the client will read.
  const setYear = (key: string, year: string) => onChange({ ...selection, years: { ...(selection.years ?? {}), [key]: year.slice(0, YEAR_MAX) } });
  const toggle = (key: string, on: boolean) => set(on ? [...selection.items, key] : selection.items.filter(item => item !== key));
  const preset = 'h-10 sm:h-8 px-3 text-xs';
  return <section className="space-y-3" data-testid="request-applicant" data-applicant={applicant.name} aria-label={`Documents for ${applicant.name}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">{showName && <h3 className="text-base font-semibold break-words">{applicant.name}<span className="font-normal text-sm text-muted-foreground"> · {applicant.display_order === 0 ? 'Primary applicant' : 'Co-applicant'}</span></h3>}<p className="text-xs text-muted-foreground" data-testid="request-count">{selection.items.length} selected</p></div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Presets for ${applicant.name}`}>
        <Button type="button" variant="outline" className={preset} data-testid="preset-basic" onClick={() => set(basicPreset(applicant))}>Basic</Button>
        <Button type="button" variant="outline" className={preset} data-testid="preset-full" onClick={() => set(fullPreset(applicant, purpose))}>Full request</Button>
        <Button type="button" variant="ghost" className={preset} data-testid="preset-clear" onClick={() => set([])}>Clear</Button>
      </div>
    </div>
    {sections.map(section => <div key={section} className="space-y-1">
      <p className="ff-eyebrow border-b-2 border-foreground pb-1.5 !text-foreground">{section}</p>
      <ul>{options.filter(option => option.section === section).map(option => { const id = `req-${applicant.id}-${option.key}`; const checked = selection.items.includes(option.key);
        return <li key={option.key} className="flex items-start gap-3 border-b border-border py-2.5 min-h-11" data-testid={`request-option-${option.key}`} data-locked={option.locked}>
          <Checkbox id={id} className="mt-0.5 h-5 w-5" checked={checked} disabled={option.locked} onCheckedChange={value => toggle(option.key, value === true)} />
          <div className="min-w-0 flex-1"><label htmlFor={id} className="block text-sm leading-5 break-words cursor-pointer">{option.name}
            <span className="flex flex-wrap items-center gap-1.5 pt-1 empty:hidden">{option.bank && <BankStatementsChip />}{option.locked && <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-semibold"><Lock className="w-3 h-3" aria-hidden />Already received — kept</span>}{option.suggested && !option.locked && <span className="text-[11px] text-muted-foreground">Suggested from their answers</span>}{option.custom && <span className="text-[11px] text-muted-foreground">Added by you</span>}</span>
            {option.note && <span className="block pt-0.5 text-xs text-muted-foreground" data-testid="request-note">Note: {option.note}</span>}
          </label>
            {option.yearKey && checked && <span className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">Year / period</span>
              <Input aria-label={`Year or period for ${option.name}`} data-testid={`request-year-${option.key}`} className="h-9 w-32 text-sm" placeholder="e.g. 2026" maxLength={YEAR_MAX} value={selection.years?.[option.key] ?? option.year} onChange={event => setYear(option.key, event.target.value)} />
              <span className="text-xs text-muted-foreground" data-testid={`request-year-preview-${option.key}`}>Client sees: <span className="font-medium text-foreground">{option.name}</span></span>
            </span>}
          </div>
          {option.custom && !option.locked && <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-muted-foreground" aria-label={`Remove ${option.name}`} onClick={() => set(selection.items.filter(item => item !== option.key), selection.custom.filter(entry => entry.key !== option.key))}><X className="w-4 h-4" /></Button>}
        </li>; })}</ul>
      <AddDocument applicant={applicant} section={section} others={others} onAdd={onAdd} />
    </div>)}
  </section>;
}

/**
 * “Edit what’s already requested”, under Other tools: what each applicant has been asked for, and the saved list itself (years, or
 * an item taken off). It never emails anyone: new requests and every email go through Request documents.
 */
export function RequestPanel({ find, onConfirm }: { find: FactFindRow; /** Saves the list (or applies it on screen in sample mode); returns what happened, or null if it failed. */ onConfirm: (find: FactFindRow, selections: Selections) => Promise<RequestResult | null> }) {
  const [open, setOpen] = useState(false); const [selections, setSelections] = useState<Selections>({}); const [busy, setBusy] = useState(false); const [message, setMessage] = useState(''); const [problem, setProblem] = useState(''); const [leaving, setLeaving] = useState(false);
  const complete = factFindComplete(find); const emailed = requestEmailed(find); const people = requestable(find); const requested = documentsRequested(find);
  useEffect(() => { setMessage(''); }, [find.id]);
  const start = () => { setSelections(Object.fromEntries(people.map(applicant => [applicant.id, startingSelection(applicant, find.doc_purpose)]))); setProblem(''); setOpen(true); };
  // Ticks, years and added documents live only in this window until they are saved, so closing with changes asks first.
  const picked = (of: (applicant: FactFindApplicantRow) => Selection) => JSON.stringify(people.map(applicant => { const { items, custom, years } = normalise(applicant, of(applicant), find.doc_purpose); return [items, custom, items.map(key => years?.[key] ?? '')]; }));
  const unsaved = open && picked(applicant => selections[applicant.id] ?? { items: [], custom: [] }) !== picked(applicant => startingSelection(applicant, find.doc_purpose));
  const leave = () => { if (busy) return; if (unsaved) setLeaving(true); else setOpen(false); };
  const addExtra = (applicant: FactFindApplicantRow, entry: { name: string; section: string; note: string }, everyone: boolean) => {
    const result = addExtraDocument(everyone ? people : [applicant], selections, entry, find.doc_purpose);
    if ('selections' in result) setSelections(result.selections);
    return result;
  };
  const total = people.reduce((sum, applicant) => sum + (selections[applicant.id]?.items.length ?? 0), 0);
  const confirm = async () => {
    if (!total && !requested) { setProblem('Tick at least one document first — there is nothing to save yet.'); return; }
    setProblem(''); setBusy(true);
    try { if (await onConfirm(find, selections)) setOpen(false); } finally { setBusy(false); }
  };
  return <div className="space-y-2" data-testid="request-panel" data-requested={requested}>
    <ul className="space-y-1 text-sm" data-testid="request-reach">{people.map(applicant => { const last = requestReach(find).find(person => person.name === applicant.name)?.last ?? (people.length === 1 ? emailed : null);
      return <li key={applicant.id} data-testid="request-status" data-emailed={!!last}><span className="font-medium break-words">{applicant.name}</span><span className="text-muted-foreground"> — {requestStatus(applicant).label}{last ? ` · emailed to ${last.to ?? 'them'} on ${new Date(last.at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}${last.by_name ? ` by ${last.by_name}` : ''}` : hasRequest(applicant.doc_request) ? ' · no request email recorded' : ''}</span></li>; })}</ul>
    {!complete && people.length > 0 && <p className="text-xs text-muted-foreground" data-testid="request-before-completion">Requesting documents now does not complete the fact find or move the deal: the deal stays in its current stage and the fact find reminders carry on.</p>}
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" className="h-11 sm:h-9 gap-2" disabled={!people.length} data-testid="edit-request" onClick={start}><ClipboardList className="w-4 h-4" />Edit the saved list</Button>
      {requested && <Button variant="ghost" size="sm" className="h-11 sm:h-9 gap-2" data-testid="copy-request-message" onClick={() => { const text = requestMessage(find); setMessage(text); void copy(text, 'Client message copied'); }}><Copy className="w-4 h-4" />Copy a message to send yourself</Button>}
    </div>
    {message && !open && <textarea readOnly aria-label="Client message to copy" data-testid="request-message" rows={Math.min(12, message.split('\n').length + 1)} className="w-full rounded-md border border-input px-3 py-2 text-sm" value={message} onFocus={event => event.target.select()} />}
    <Dialog open={open} onOpenChange={next => { if (next) setOpen(true); else leave(); }}>
      <DialogContent className="ff-paper sm:max-w-2xl max-h-[92dvh] overflow-y-auto p-4 sm:p-6" data-testid="request-dialog">
        <DialogHeader><DialogTitle>Edit the saved list — {findName(find)}</DialogTitle>
          <DialogDescription>Change a year, or untick something you no longer need. Saving never emails anyone. To ask a client for documents, use Request documents instead. Anything already received stays.</DialogDescription></DialogHeader>
        <div className="space-y-8">{people.map(applicant => <ApplicantPicker key={applicant.id} applicant={applicant} purpose={find.doc_purpose} showName={people.length > 1} others={people.length - 1} onAdd={(entry, everyone) => addExtra(applicant, entry, everyone)} selection={selections[applicant.id] ?? { items: [], custom: [], years: {} }} onChange={next => setSelections(current => ({ ...current, [applicant.id]: next }))} />)}</div>
        {problem && <p role="alert" className="text-sm font-medium text-destructive" data-testid="request-problem">{problem}</p>}
        <DialogFooter className="gap-2 sm:items-center"><span className="text-xs text-muted-foreground sm:mr-auto" data-testid="request-total"><FileText className="inline w-3.5 h-3.5 mr-1" aria-hidden />{total} document{total === 1 ? '' : 's'} on the list</span>
          <Button variant="ghost" className="h-11 sm:h-10" disabled={busy} onClick={leave}>Cancel</Button>
          <Button className="h-11 sm:h-10 gap-2" disabled={busy || !people.length} data-testid="confirm-request" onClick={() => void confirm()}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}Save without emailing</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <AlertDialog open={leaving} onOpenChange={setLeaving}><AlertDialogContent data-testid="unsaved-request">
      <AlertDialogHeader><AlertDialogTitle>Close without saving?</AlertDialogTitle><AlertDialogDescription>Your changes to this document list have not been saved. To keep them, go back and press “Save without emailing”.</AlertDialogDescription></AlertDialogHeader>
      <AlertDialogFooter><AlertDialogCancel>Go back</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" data-testid="discard-request" onClick={() => setOpen(false)}>Close without saving</AlertDialogAction></AlertDialogFooter>
    </AlertDialogContent></AlertDialog>
  </div>;
}
