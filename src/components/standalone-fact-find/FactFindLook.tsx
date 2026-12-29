import { useEffect, useRef } from 'react';
import { Check } from 'lucide-react';
import { LIABILITY_TYPES, assetLoans, bankAccounts, labelOf, liabilityKind, liabilityType, positionTotals, requiredLines, type FactFindAnswers } from '../../../supabase/functions/_shared/factFindAnswers';
import { docStateLabel, type DocStateKey } from '../../../supabase/functions/_shared/factFindDocuments';

export const money = (value?: number | null) => (value ?? 0).toLocaleString('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 });

/** Pipeline pills showing where someone is in the journey; the current pill is kept in view on a phone. */
export function Pipeline({ stages, current, label = 'Progress' }: { stages: readonly string[]; current: number; label?: string }) {
  const active = useRef<HTMLLIElement>(null);
  useEffect(() => { const pill = active.current; const strip = pill?.parentElement; if (pill && strip) strip.scrollTo({ left: pill.offsetLeft - strip.clientWidth / 2 + pill.clientWidth / 2, behavior: 'smooth' }); }, [current]);
  return <ol aria-label={label} data-testid="pipeline" className="relative flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
    {stages.map((stage, i) => <li key={stage} ref={i === current ? active : undefined} aria-current={i === current ? 'step' : undefined} data-state={i < current ? 'done' : i === current ? 'current' : 'todo'}
      className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-3 h-8 text-xs font-semibold whitespace-nowrap ${i < current ? 'bg-foreground text-background border-foreground' : i === current ? 'bg-primary text-primary-foreground border-primary' : 'bg-card text-muted-foreground border-border'}`}>
      {i < current && <Check className="w-3 h-3" aria-hidden />}{stage}</li>)}
  </ol>;
}

const CHIP: Record<DocStateKey, string> = {
  needed: 'bg-muted text-foreground border-border',
  requested: 'bg-info/10 text-info border-info/30',
  received: 'bg-warning/15 text-foreground border-warning/50',
  checked: 'bg-success/10 text-success border-success/30',
  flagged: 'bg-destructive/10 text-destructive border-destructive/30',
  waived: 'bg-card text-muted-foreground border-dashed border-border',
};
/** Colour status chip for one document state. */
export const StateChip = ({ state }: { state: DocStateKey }) => <span data-testid="doc-state" data-state={state} className={`inline-flex items-center shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${CHIP[state]}`}>{docStateLabel(state)}</span>;

const Ruled = ({ title, rows, empty }: { title: string; rows: { label: string; sub?: string; value: number | null | undefined }[]; empty: string }) => <div>
  <p className="ff-eyebrow border-b-2 border-foreground pb-2">{title}</p>
  {rows.length ? <ul>{rows.map((row, i) => <li key={`${row.label}-${i}`} className="flex items-baseline justify-between gap-4 border-b border-border py-3 text-sm"><span className="min-w-0"><span className="block font-medium break-words">{row.label}</span>{row.sub && <span className="block text-xs text-muted-foreground break-words">{row.sub}</span>}</span><span className="tabular-nums font-medium shrink-0">{money(row.value)}</span></li>)}</ul>
    : <p className="border-b border-border py-3 text-sm text-muted-foreground">{empty}</p>}
</div>;

/** Each applicant's own answer to the four mandatory categories. A declaration is spelt out, so it never reads as skipped; unanswered ones are left out. */
export function RequiredAnswers({ answers }: { answers: FactFindAnswers }) {
  const lines = requiredLines(answers, money);
  if (!lines.length) return null;
  return <div data-testid="required-answers">
    <p className="ff-eyebrow border-b-2 border-foreground pb-2">Superannuation, insurance, wages account and vehicle</p>
    <ul>{lines.map(line => <li key={line.key} data-declared={line.declared} className="border-b border-border py-3 text-sm"><span className="block font-medium">{line.label}</span><span className={`block break-words ${line.declared ? 'font-medium' : 'text-muted-foreground'}`}>{line.text}</span></li>)}</ul>
  </div>;
}
/** Statement of position: ruled asset and liability rows, then the black "at a glance" card. Each loan is listed once. */
export function PositionStatement({ answers: a, ids = false }: { answers: FactFindAnswers; /** Adds the test ids used on the client entry screen. */ ids?: boolean }) {
  const totals = positionTotals(a);
  const assets = [
    ...(a.properties ?? []).map(p => ({ label: p.address || 'Property', sub: p.rented === 'yes' ? 'Property · rented out' : 'Property', value: p.value })),
    ...(a.vehicles ?? []).map(v => ({ label: v.description || 'Vehicle', sub: 'Vehicle', value: v.value })),
    ...bankAccounts(a).map((x, i) => ({ label: x.institution || `Bank account ${i + 1}`, sub: x.wages ? 'Savings / bank account · wages paid into this account' : 'Savings / bank account', value: x.balance })),
    ...((a.super_balance ?? null) !== null ? [{ label: 'Superannuation', sub: a.super_fund?.trim() || undefined, value: a.super_balance }] : []),
    ...(a.shares ?? []).map(x => ({ label: x.description || 'Shares / investments', sub: x.description ? 'Shares / investments' : undefined, value: x.value })),
    ...((a.home_contents ?? null) !== null ? [{ label: 'Home contents', value: a.home_contents }] : []),
    ...(a.other_assets ?? []).map(x => ({ label: x.description || 'Other asset', sub: x.description ? 'Other asset' : undefined, value: x.value })),
  ];
  const debts = [
    ...assetLoans(a).map(l => ({ label: [l.kind, l.lender].filter(Boolean).join(' · '), sub: [`Linked to ${l.linkedTo}`, l.repayment !== null && `${money(l.repayment)} a month`].filter(Boolean).join(' · '), value: l.balance })),
    ...(a.liabilities ?? []).map(l => { const type = liabilityType(l.type); const kind = liabilityKind(type);
      return { label: [labelOf(LIABILITY_TYPES, type), l.lender].filter(Boolean).join(' · '), sub: [kind === 'card' && l.limit !== null && `Limit ${money(l.limit)}`, l.repayment !== null && `${money(l.repayment)} a month`].filter(Boolean).join(' · ') || undefined, value: kind === 'payment' ? 0 : l.balance }; }),
  ];
  return <div className="space-y-6" data-testid="position-statement">
    <Ruled title="Assets" rows={assets} empty="Nothing added yet." />
    <Ruled title="Liabilities" rows={debts} empty="Nothing added yet." />
    <RequiredAnswers answers={a} />
    <dl className="ff-glance rounded-lg p-5 space-y-3" aria-label="Your position at a glance">
      <p className="ff-eyebrow !text-inherit opacity-70">Your position at a glance</p>
      <div className="flex justify-between gap-4 text-sm"><dt className="opacity-80">Total assets</dt><dd className="tabular-nums font-semibold" data-testid={ids ? 'total-assets' : undefined}>{money(totals.assets)}</dd></div>
      <div className="flex justify-between gap-4 text-sm"><dt className="opacity-80">Total debts</dt><dd className="tabular-nums font-semibold" data-testid={ids ? 'total-liabilities' : undefined}>{money(totals.liabilities)}</dd></div>
      <div className="flex justify-between items-baseline gap-4 border-t border-current/20 pt-3"><dt className="text-sm font-semibold">Net position</dt><dd className="ff-head text-2xl font-bold tabular-nums" data-testid={ids ? 'net-position' : undefined}>{money(totals.net)}</dd></div>
      <div className="flex justify-between gap-4 text-xs opacity-70"><dt>Monthly repayments</dt><dd className="tabular-nums">{money(totals.repayments)}</dd></div>
    </dl>
  </div>;
}
