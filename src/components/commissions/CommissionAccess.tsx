import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Checkbox } from '@/components/ui/checkbox';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { FF } from '@/lib/ffLook';
import { loadAdminOverview, setGrant, type AdminOverview } from '@/lib/commissionsApi';

const ACTION: Record<string, string> = { grant: 'Access given', revoke: 'Access removed', import: 'Import', export: 'Export', period: 'Month status changed', scope_request_ignored: 'Request outside access ignored' };
const when = (iso: string) => new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
const detail = (entry: AdminOverview['audit'][number]) => {
  const d = entry.detail ?? {};
  if (entry.action === 'grant' || entry.action === 'revoke') return `${entry.target_name ?? 'Someone'} · ${entry.book ?? ''}${d.source ? ` · ${String(d.source)}` : ''}`;
  if (entry.action === 'import') return `${d.imported ?? 0} new, ${d.duplicates ?? 0} already held`;
  if (entry.action === 'export') return `${String(d.month ?? '')} · ${d.rows ?? 0} loans · ${(d.books as string[] | undefined)?.length ?? 0} book(s)`;
  if (entry.action === 'period') return `${String(d.month ?? '')} marked ${d.partial ? 'partial' : 'complete'}`;
  if (entry.action === 'scope_request_ignored') return `Asked for ${(d.requested_outside_access as string[] | undefined)?.join(', ') ?? 'books'} without access`;
  return '';
};

/** Super admin only: who can see which book, with every change recorded. The database refuses anyone else. */
export function CommissionAccess() {
  const client = useQueryClient();
  const overview = useQuery({ queryKey: ['commission-admin'], queryFn: loadAdminOverview });
  const [ask, setAsk] = useState<{ userId: string; name: string; book: string; on: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const confirm = async () => {
    if (!ask) return;
    setSaving(true);
    try { await setGrant(ask.userId, ask.book, ask.on); toast.success(ask.on ? `${ask.name} can now see ${ask.book}` : `${ask.name} can no longer see ${ask.book}`); await client.invalidateQueries({ queryKey: ['commission-admin'] }); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'That did not save'); }
    finally { setSaving(false); setAsk(null); }
  };
  if (overview.isLoading) return <p className="text-sm">Loading…</p>;
  if (overview.isError || !overview.data) return <p className={FF.empty}>Access settings could not be loaded.</p>;
  const { staff, books, audit, rows, statements, last_import } = overview.data;

  return <div className="space-y-4" data-testid="commission-access">
    <p className="text-sm text-muted-foreground">Nobody sees commissions unless a box is ticked here. Only you can change this, and every change is recorded below.
      {' '}{rows.toLocaleString('en-AU')} rows from {statements} statements are held{last_import ? `, last imported ${when(last_import)}` : ''}.</p>
    <div className="space-y-3">
      {staff.map(person => <section key={person.user_id} className={FF.card} data-testid="access-person">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-base font-semibold">{person.name || person.email}</h3>
          <span className="text-xs text-muted-foreground">{person.roles.map(r => r.replace(/_/g, ' ')).join(', ')}</span>
        </div>
        {person.is_admin ? <p className="text-sm text-muted-foreground">Super admin: sees every book.</p> : <div className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2 xl:grid-cols-3">
          {books.map(b => { const on = person.books.includes(b.book); return <label key={b.book} className="flex items-center gap-2 text-sm">
            <Checkbox checked={on} disabled={saving} aria-label={`${person.name || person.email}: ${b.book}`}
              onCheckedChange={() => setAsk({ userId: person.user_id, name: person.name || person.email || 'this person', book: b.book, on: !on })} />
            <span className={on ? 'font-medium text-primary' : 'text-muted-foreground'}>{b.book}</span></label>; })}
        </div>}
      </section>)}
    </div>
    <section className={`${FF.card} !space-y-2`} aria-label="Access and activity log" data-testid="commission-audit">
      <h2 className="com-heading">Log · last {audit.length}</h2>
      <ul className="divide-y text-sm">
        {audit.map(entry => <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
          <span><span className="font-medium">{ACTION[entry.action] ?? entry.action}</span> <span className="text-muted-foreground">{detail(entry)}</span></span>
          <span className="text-xs text-muted-foreground">{entry.actor_name ?? 'Set up with the section'} · {when(entry.at)}</span></li>)}
        {!audit.length && <li className="py-2 text-muted-foreground">Nothing recorded yet.</li>}
      </ul>
    </section>
    <AlertDialog open={!!ask} onOpenChange={next => !next && setAsk(null)}>
      <AlertDialogContent className="commissions-look">
        <AlertDialogHeader><AlertDialogTitle>{ask?.on ? 'Give access?' : 'Remove access?'}</AlertDialogTitle>
          <AlertDialogDescription>{ask?.on ? `${ask.name} will be able to see every loan, balance and commission figure in “${ask.book}”, and export it.` : `${ask?.name} will no longer see anything from “${ask?.book}”.`} This is recorded in the log.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={confirm} data-testid="access-confirm">{ask?.on ? 'Give access' : 'Remove access'}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
