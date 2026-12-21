import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FF } from '@/lib/ffLook';
import { exportLoans, loadLoanLines, loadLoans, type LoanRow } from '@/lib/commissionsApi';
import { dollars, EXPORT_COLUMNS, monthLabel, toCsv } from '@/lib/commissions';
import { Money, PartialChip } from './CommissionOverview';

const PAGE = 50;
const th = 'px-3 py-2 text-left ff-eyebrow whitespace-nowrap'; const thNum = `${th} !text-right`;
const td = 'px-3 py-2 text-sm'; const tdNum = `${td} text-right tabular-nums whitespace-nowrap`;
const status = (l: LoanRow) => l.active ? null : l.insurance ? 'Insurance run-off' : l.manual ? 'Bank credit' : l.discharged ? 'Discharged' : 'No balance';
const when = (iso: string) => new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The loans behind a month's figures, for the caller's books only; a loan opens the statement lines it came from. */
export function CommissionLoans({ month, partial, book, showBook }: { month: string; partial: boolean; book: string | null; showBook: boolean }) {
  const [typed, setTyped] = useState(''); const [search, setSearch] = useState(''); const [page, setPage] = useState(0);
  const [open, setOpen] = useState<LoanRow | null>(null); const [exporting, setExporting] = useState(false);
  useEffect(() => { const t = setTimeout(() => { setSearch(typed.trim()); setPage(0); }, 300); return () => clearTimeout(t); }, [typed]);
  useEffect(() => setPage(0), [month, book]);
  const loans = useQuery({ queryKey: ['commission-loans', month, book, search, page], queryFn: () => loadLoans(month, book, search, page, PAGE), placeholderData: previous => previous });
  const lines = useQuery({ queryKey: ['commission-loan-lines', month, open?.loan_key], queryFn: () => loadLoanLines(month, open!.loan_key), enabled: !!open });
  const total = loans.data?.total ?? 0; const pages = Math.max(1, Math.ceil(total / PAGE));

  const download = async () => {
    setExporting(true);
    try {
      const result = await exportLoans(month, book);
      const url = URL.createObjectURL(new Blob([toCsv(result.rows, EXPORT_COLUMNS)], { type: 'text/csv' }));
      const a = document.createElement('a'); a.href = url; a.download = `commission-loans-${month}${partial ? '-PARTIAL' : ''}.csv`; a.click(); URL.revokeObjectURL(url);
      toast.success(`Exported ${result.rows.length} loans`);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'The export did not work'); } finally { setExporting(false); }
  };

  return <div className="space-y-3" data-testid="commission-loans">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="com-heading">Loans · {monthLabel(month)} {partial && <PartialChip />} <span className="text-muted-foreground" data-testid="loans-total">· {total.toLocaleString('en-AU')}</span></h2>
      <div className="flex items-center gap-2">
        <div className="relative"><Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search loans" placeholder="Customer, lender or reference" className="h-9 w-64 pl-8" value={typed} onChange={event => setTyped(event.target.value)} /></div>
        <Button variant="outline" size="sm" onClick={download} disabled={exporting || !total} data-testid="loans-export"><Download className="w-4 h-4 mr-2" />{exporting ? 'Exporting…' : 'Export'}</Button>
      </div>
    </div>
    {loans.isError ? <p className={FF.empty}>The loans could not be loaded.</p> : <div className="ff-card overflow-x-auto">
      <table className="w-full">
        <thead><tr className="border-b"><th className={th}>Customer</th>{showBook && <th className={th}>Book</th>}<th className={th}>Lender</th><th className={th}>Reference</th>
          <th className={thNum}>Balance</th><th className={thNum}>Trail</th><th className={thNum}>Upfront</th><th className={thNum}>Clawbacks</th><th className={thNum}>Net</th></tr></thead>
        <tbody className="divide-y">
          {(loans.data?.rows ?? []).map(l => <tr key={l.loan_key} className="hover:bg-muted/50" data-testid="loan-row">
            <td className={td}><button type="button" className="text-left font-medium hover:underline underline-offset-4" onClick={() => setOpen(l)}>{l.customer || '—'}</button>
              {status(l) && <span className={`${FF.chip} ${FF.neutral} ml-2`}>{status(l)}</span>}</td>
            {showBook && <td className={`${td} text-muted-foreground`}>{l.book}</td>}
            <td className={td}>{l.lender || '—'}</td><td className={`${td} tabular-nums`}>{l.reference || '—'}</td>
            <td className={tdNum}>{l.balance === null ? '—' : dollars(l.balance)}</td><td className={tdNum}><Money value={l.trail} /></td><td className={tdNum}><Money value={l.upfront} /></td>
            <td className={tdNum}><Money value={l.clawback} /></td><td className={tdNum}><Money value={l.net} /></td>
          </tr>)}
          {!loans.isLoading && !total && <tr><td className={`${td} text-muted-foreground`} colSpan={showBook ? 9 : 8}>No loans for this month.</td></tr>}
          {loans.isLoading && <tr><td className={td} colSpan={showBook ? 9 : 8}>Loading…</td></tr>}
        </tbody>
      </table>
    </div>}
    {pages > 1 && <div className="flex items-center justify-end gap-2 text-sm">
      <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
      <span className="tabular-nums text-muted-foreground">Page {page + 1} of {pages}</span>
      <Button variant="outline" size="sm" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button>
    </div>}

    <Dialog open={!!open} onOpenChange={next => !next && setOpen(null)}>
      <DialogContent className="commissions-look max-w-3xl">
        <DialogHeader><DialogTitle>{open?.customer || 'Loan'} · {monthLabel(month, partial)}</DialogTitle>
          <DialogDescription>{[open?.lender, open?.reference].filter(Boolean).join(' · ')} — the statement lines these figures come from.</DialogDescription></DialogHeader>
        <div className="max-h-[60vh] overflow-auto" data-testid="loan-lines">
          {lines.isLoading ? <p className="text-sm">Loading…</p> : lines.isError ? <p className="text-sm text-destructive">The statement lines could not be loaded.</p> : <table className="w-full">
            <thead><tr className="border-b"><th className={th}>Invoiced</th><th className={th}>Type</th><th className={thNum}>Amount ex GST</th><th className={thNum}>Balance</th><th className={th}>Source</th></tr></thead>
            <tbody className="divide-y">{(lines.data ?? []).map(r => <tr key={r.row_hash}>
              <td className={`${td} whitespace-nowrap`}>{r.invoiced_date}</td><td className={td}>{r.payment_type_raw || r.payment_type}{r.comments ? <span className="block text-xs text-muted-foreground">{r.comments}</span> : null}</td>
              <td className={tdNum}><Money value={Number(r.amt_ex_gst)} /></td><td className={tdNum}>{r.loan_balance === null ? '—' : dollars(Number(r.loan_balance))}</td>
              <td className={`${td} text-xs text-muted-foreground break-all`}>{r.run_label ? `${r.run_label} · ` : ''}{r.filename}<span className="block">Imported {when(r.imported_at)} · ref {r.row_hash.slice(0, 12)}</span></td>
            </tr>)}</tbody></table>}
        </div>
      </DialogContent>
    </Dialog>
  </div>;
}
