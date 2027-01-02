import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowRight, Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { BrokerStatus } from '@/lib/brokerDocuments';
import { NO_PICK, REQUEST_GROUPS, addExtra, applyChecklist, checklistLabel, pickCount, requestChoices, type ChecklistItem, type Choice, type Pick, type Picks } from '@/lib/documentRequestFlow';
import { SHARED, type DocumentPerson } from '@/lib/documentPeople';
import type { FactFindRow } from '@/lib/factFindBroker';
import { CUSTOM_NAME_MAX, CUSTOM_NOTE_MAX, YEAR_MAX } from '../../../supabase/functions/_shared/factFindDocuments';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
const STANDS: Record<Exclude<BrokerStatus, 'not_sent'>, string> = { not_uploaded: 'Already requested', awaiting_check: 'Already uploaded — awaiting check', checked: 'Already approved', reupload: 'Rejected — ask again from Outstanding', waived: 'Marked as not needed' };
const stands = (choice: Choice) => `${STANDS[choice.status as keyof typeof STANDS]}${choice.status === 'not_uploaded' && choice.requestedAt ? ` ${day(choice.requestedAt)}` : ''}`;
export type FlowDoc = Parameters<typeof requestChoices>[2][number];

/**
 * “Request documents”, step one: pick a person, tick what is needed, or add something else. It changes nothing outside this
 * window; Review opens the one review every document request ends in, and only that can save or send.
 */
export function RequestFlow({ open, person, find, people, docs, shared, templates, picks, onPicks, onPerson, onReview, onClose }: {
  open: boolean; /** Whose list is showing. */ person: string; find: FactFindRow | null; people: DocumentPerson[]; docs: (owner: string) => FlowDoc[]; /** Whether documents can be asked of nobody in particular. */ shared: boolean; templates: { id: string; name: string; items: ChecklistItem[] }[];
  picks: Picks; onPicks: (picks: Picks) => void; onPerson: (key: string) => void; onReview: () => void; onClose: () => void;
}) {
  const [name, setName] = useState(''); const [note, setNote] = useState(''); const [problem, setProblem] = useState(''); const [done, setDone] = useState(''); const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => { setName(''); setNote(''); setProblem(''); setDone(''); }, [open, person]);
  const applicantOf = (key: string) => find ? people.find(one => one.key === key)?.applicant : undefined; const choicesOf = (key: string) => requestChoices(find, applicantOf(key), docs(key), picks[key]?.years);
  const tabs = [...people.map(one => ({ key: one.key, label: one.name })), ...(shared ? [{ key: SHARED, label: 'Shared' }] : [])].map(tab => ({ ...tab, count: pickCount(choicesOf(tab.key), picks[tab.key]) }));
  const pick = picks[person] ?? NO_PICK; const choices = choicesOf(person); const total = tabs.reduce((sum, tab) => sum + tab.count, 0); const who = tabs.find(tab => tab.key === person)?.label ?? '';
  const main = people.find(one => one.primary) ?? people[0];
  const set = (next: Pick) => onPicks({ ...picks, [person]: next });
  const tick = (key: string, on: boolean) => { setDone(''); set({ ...pick, items: on ? [...pick.items, key] : pick.items.filter(item => item !== key) }); };
  const add = () => { const result = addExtra(pick, choices, applicantOf(person), { name, note }); if (!result.pick) { setProblem(result.problem!); nameInput.current?.focus(); return; } set(result.pick); setDone(`“${name.trim()}” added.`); setName(''); setNote(''); setProblem(''); nameInput.current?.focus(); };
  const enter = (event: KeyboardEvent) => { if (event.key === 'Enter') { event.preventDefault(); add(); } };
  const useChecklist = (template: { name: string; items: ChecklistItem[] }) => { const result = applyChecklist(template.items, pick, choices, applicantOf(person)); set(result.pick); setProblem('');
    setDone([`${checklistLabel(template.name)}: ${result.added} ticked`, result.already ? `${result.already} already requested, so not repeated` : '', result.full ? `${result.full} left out — 10 added documents is the most for one person` : ''].filter(Boolean).join(' · ')); };
  // A name typed but not added would be lost without a word, so Review says so once.
  const review = () => { if (name.trim()) { setProblem(`Press Add to include “${name.trim()}”, or clear the name.`); nameInput.current?.focus(); return; } onReview(); };
  return <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}><DialogContent className="ff-paper flex max-h-[92dvh] w-[calc(100vw-1rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl" data-testid="request-flow" onInteractOutside={event => { if (total || name.trim()) event.preventDefault(); }}>
    <div className="docs-calm space-y-3 border-b border-border px-5 pb-3 pt-5 sm:px-6">
      <DialogHeader className="text-left"><DialogTitle className="text-xl">Request documents</DialogTitle><DialogDescription className="text-sm">Choose what you need from each person. They’ll get one email with their upload link.</DialogDescription></DialogHeader>
      <div role="group" aria-label="Who is it for?" className="flex flex-wrap gap-1.5">{tabs.map(tab => <button key={tab.key} type="button" aria-pressed={tab.key === person} data-testid="flow-person" onClick={() => onPerson(tab.key)}
        className={`flex min-h-10 items-center gap-2 rounded-lg border px-3 text-[13px] font-semibold transition-colors sm:min-h-9 ${tab.key === person ? 'border-foreground bg-foreground text-background' : 'border-border bg-card hover:bg-muted'}`}>{tab.label}{tab.count > 0 && <span className={`rounded-full px-1.5 text-[11px] leading-[18px] tabular-nums ${tab.key === person ? 'bg-background text-foreground' : 'bg-foreground text-background'}`}>{tab.count}</span>}</button>)}</div>
      {person === SHARED && main && <p className="text-xs text-muted-foreground">For the whole deal, not one person. {main.name} gets the email.</p>}
    </div>
    <div key={person} className="docs-calm docs-in min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
      {templates.length > 0 && <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Start from a checklist"><span className="text-[13px] text-muted-foreground">Start from a checklist</span>{templates.map(template => <Button key={template.id} type="button" variant="outline" size="sm" className="h-10 px-3 text-[13px] sm:h-8" data-testid="flow-checklist" onClick={() => useChecklist(template)}>{checklistLabel(template.name)}</Button>)}</div>}
      <p role="status" className="text-[13px] text-muted-foreground empty:hidden" data-testid="flow-done">{done}</p>
      {REQUEST_GROUPS.map(group => { const list = choices.filter(choice => choice.group === group); if (!list.length && group !== 'Other') return null;
        return <section key={group} aria-label={group} data-testid="flow-group" data-group={group} className="space-y-1.5"><h3 className="text-[13px] font-semibold">{group}</h3>
          {list.length > 0 && <ul className="grid gap-x-6 sm:grid-cols-2">{list.map(choice => { const id = `flow-${person}-${choice.key}`; const on = choice.open && pick.items.includes(choice.key);
            return <li key={choice.key} className="flex items-start gap-2.5 border-b border-border/70 py-2" data-testid="flow-choice" data-document={choice.name} data-open={choice.open}>
              {choice.open ? <Checkbox id={id} className="mt-px h-5 w-5 shrink-0" checked={on} onCheckedChange={value => tick(choice.key, value === true)} /> : <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground" aria-hidden><Minus className="h-3.5 w-3.5" /></span>}
              <div className="min-w-0 flex-1"><label htmlFor={choice.open ? id : undefined} className={`block text-[13px] leading-5 ${choice.open ? 'cursor-pointer font-medium' : 'text-muted-foreground'}`}><span className="break-words">{choice.name}</span>
                {(!choice.open || choice.status === 'not_sent' || choice.suggested || choice.bank) && <span className="block text-xs font-normal leading-4 text-muted-foreground" data-testid="flow-status">{!choice.open ? stands(choice) : [choice.status === 'not_sent' ? 'On the list, not sent yet' : choice.suggested ? 'Suggested from their answers' : '', choice.bank ? 'Via BankStatements link' : ''].filter(Boolean).join(' · ')}</span>}</label>
                {on && choice.year !== null && <Input aria-label={`Year or period for ${choice.name}`} className="mt-1.5 h-10 w-44 text-[13px] sm:h-8" placeholder="Year, e.g. 2026" maxLength={YEAR_MAX} value={pick.years[choice.key] ?? choice.year} onChange={event => set({ ...pick, years: { ...pick.years, [choice.key]: event.target.value } })} />}</div></li>; })}</ul>}
          {group === 'Other' && <>
            {pick.extras.length > 0 && <ul data-testid="flow-extras">{pick.extras.map(extra => <li key={extra.key} className="flex items-start gap-2.5 border-b border-border/70 py-2"><Checkbox className="mt-px h-5 w-5 shrink-0" checked onCheckedChange={() => set({ ...pick, extras: pick.extras.filter(one => one.key !== extra.key) })} aria-label={extra.name} /><span className="min-w-0 flex-1 text-[13px] leading-5"><span className="font-medium break-words">{extra.name}</span>{extra.note && <span className="block text-xs leading-4 text-muted-foreground break-words">{extra.note}</span>}</span></li>)}</ul>}
            <div role="group" aria-label="Add something else" className="space-y-2.5 rounded-xl bg-muted/60 p-3.5" data-testid="flow-add"><p className="text-[13px] font-semibold">Add something else</p>
              <div className="grid items-end gap-2.5 sm:grid-cols-[1fr_1.4fr_auto]"><div className="space-y-1"><Label htmlFor="flow-name" className="text-xs">Document name</Label><Input id="flow-name" ref={nameInput} className="h-11 bg-card text-sm sm:h-9" maxLength={CUSTOM_NAME_MAX} value={name} aria-invalid={!!problem} onChange={event => { setName(event.target.value); setProblem(''); }} onKeyDown={enter} /></div>
                <div className="space-y-1"><Label htmlFor="flow-note" className="text-xs">What should they send?</Label><Input id="flow-note" className="h-11 bg-card text-sm sm:h-9" maxLength={CUSTOM_NOTE_MAX} placeholder="e.g. A signed letter from your parents" value={note} onChange={event => setNote(event.target.value)} onKeyDown={enter} /></div>
                <Button type="button" variant="outline" className="h-11 gap-1.5 bg-card sm:h-9" data-testid="flow-add-button" onClick={add}><Plus className="h-4 w-4" />Add</Button></div>
              {problem && <p role="alert" className="text-sm font-medium text-destructive">{problem}</p>}</div></>}
        </section>; })}
    </div>
    <DialogFooter className="docs-calm gap-2 border-t border-border px-5 py-3 sm:items-center sm:px-6"><p className="text-[13px] text-muted-foreground sm:mr-auto" data-testid="flow-total">{total ? `${total} chosen · not sent yet` : `Nothing chosen${who ? ` for ${who}` : ''} yet`}</p>
      <Button variant="ghost" className="h-11 sm:h-10" onClick={onClose}>Cancel</Button><Button className="h-11 gap-2 px-5 sm:h-10" disabled={!total} data-testid="flow-review" onClick={review}>Review{total > 0 && ` (${total})`}<ArrowRight className="h-4 w-4" /></Button></DialogFooter>
  </DialogContent></Dialog>;
}
