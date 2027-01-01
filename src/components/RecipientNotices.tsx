import { AlertCircle, CheckCircle2, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';

export type SendState = { status: 'sent' | 'failed' | 'unknown'; error?: string; logged?: boolean };
/** Anyone who will not receive the request, named, with the reason. Shown in every step of every document send. */
export function RecipientWarnings({ warnings }: { warnings: string[] }) {
  return <>{warnings.map(text => <p key={text} role="alert" data-testid="recipient-warning" className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"><TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />{text}</p>)}</>;
}
/** Who each email goes to and, once sending has started, what happened to each. */
export function RecipientList({ people, results }: { people: { id: string; name: string; email: string; detail?: string }[]; results: Record<string, SendState> }) {
  return <ul className="space-y-1.5" data-testid="recipient-list">{people.map(person => { const result = results[person.id];
    return <li key={person.id} data-testid="recipient" data-status={result?.status ?? 'ready'} className="rounded-md border border-border px-3 py-2 text-sm">
      <span className="block font-medium break-words">{person.name}</span><span className="block [overflow-wrap:anywhere]">{person.email}</span>{person.detail && <span className="block text-xs text-muted-foreground">{person.detail}</span>}
      {result && <span className={`mt-1 flex items-start gap-1.5 text-xs font-medium ${result.status === 'sent' ? 'text-emerald-700' : 'text-destructive'}`}>{result.status === 'sent' ? <CheckCircle2 className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden /> : <AlertCircle className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden />}{result.status === 'sent' ? `Sent${result.logged === false ? ', but it could not be recorded in the audit trail. Do not send it again.' : ''}` : result.status === 'unknown' ? 'Not confirmed. Retrying is safe: the same email cannot go twice.' : `Not sent. ${result.error ?? ''}`}</span>}
    </li>; })}</ul>;
}
/** Switches the preview between applicants. Hidden when there is only one. */
export function PreviewPicker({ people, active, onPick }: { people: { id: string; name: string }[]; active: string | null; onPick: (id: string) => void }) {
  if (people.length < 2) return null;
  return <div role="group" aria-label="Preview email for" className="flex flex-wrap gap-1.5">{people.map(person => <Button key={person.id} type="button" variant={person.id === active ? 'default' : 'outline'} aria-pressed={person.id === active} className="h-10 sm:h-8 px-3 text-xs" data-testid="preview-person" onClick={() => onPick(person.id)}>{person.name}</Button>)}</div>;
}
