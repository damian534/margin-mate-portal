import { useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmailPreview } from '@/components/ConnectEmailComposer';
import { MIR_REMINDER_DAYS, mirReminder } from '../../../supabase/functions/_shared/mirDue';

/** Sets, changes or clears one lender request's due date. Saving sends nothing. */
export function DueDateEditor({ lender, value, onSave }: { lender: string; value: string | null; /** False keeps the box open so nothing typed is lost. */ onSave: (due: string | null) => Promise<boolean> }) {
  const [open, setOpen] = useState(false); const [date, setDate] = useState(value ?? ''); const [busy, setBusy] = useState(false);
  const save = async (next: string | null) => { setBusy(true); try { if (await onSave(next)) setOpen(false); } finally { setBusy(false); } };
  if (!open) return <button type="button" className="-my-1.5 min-h-8 text-xs font-normal text-muted-foreground underline underline-offset-2 hover:text-foreground" aria-label={`${value ? 'Change' : 'Set'} due date for ${lender}`} onClick={() => { setDate(value ?? ''); setOpen(true); }}>{value ? 'Change' : 'Set date'}</button>;
  return <form className="flex flex-wrap items-center gap-1.5" onSubmit={event => { event.preventDefault(); if (date) void save(date); }}>
    <Input type="date" autoFocus aria-label={`Due date for ${lender}`} className="h-9 w-40 text-[13px]" value={date} onChange={event => setDate(event.target.value)} />
    <Button type="submit" size="sm" className="h-9" disabled={busy || !date}>Save</Button>
    {value && <Button type="button" size="sm" variant="ghost" className="h-9" disabled={busy} onClick={() => void save(null)}>Clear</Button>}
    <Button type="button" size="sm" variant="ghost" className="h-9" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
  </form>;
}
export type ReminderPreview = { lender: string | null; due: string; people: { name: string; firstName: string; documents: string[] }[]; brokerName: string | null };
const WHEN: Record<number, string> = { 2: 'Two days before', 0: 'On the day' };
/** The due-date reminder exactly as it would read, for each person who still owes something. Looking at it sends nothing. */
export function MirReminderPreview({ preview, onClose }: { preview: ReminderPreview | null; onClose: () => void }) {
  const [day, setDay] = useState<number>(MIR_REMINDER_DAYS[0]);
  return <Dialog open={!!preview} onOpenChange={open => { if (!open) onClose(); }}><DialogContent className="ff-paper max-h-[92dvh] w-[calc(100vw-1rem)] overflow-y-auto sm:max-w-2xl" data-testid="mir-reminder-preview">
    <DialogHeader className="text-left"><DialogTitle className="flex items-center gap-2 text-xl"><CalendarClock className="h-5 w-5" />Due date reminder</DialogTitle><DialogDescription>A preview only. Each person gets their own email if something is still outstanding, and only while document reminders are on for this deal.</DialogDescription></DialogHeader>
    <div role="group" aria-label="Which reminder" className="flex gap-1.5">{MIR_REMINDER_DAYS.map(one => <Button key={one} size="sm" variant={one === day ? 'default' : 'outline'} aria-pressed={one === day} onClick={() => setDay(one)}>{WHEN[one]}</Button>)}</div>
    {preview?.people.map(person => { const email = mirReminder({ firstName: person.firstName, lender: preview.lender, due: preview.due, daysLeft: day, documents: person.documents, brokerName: preview.brokerName });
      return <div key={person.name} className="space-y-2" data-person={person.name}><p className="text-sm"><span className="text-muted-foreground">To </span>{person.name}<br /><span className="text-muted-foreground">Subject </span>{email.subject}</p><EmailPreview body={email.body} kind="document_request" label={`Reminder to ${person.name}`} /></div>; })}
  </DialogContent></Dialog>;
}

