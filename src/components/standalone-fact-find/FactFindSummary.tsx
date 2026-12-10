import type { ReactNode } from 'react';
import { BUSINESS_STRUCTURES, JOB_TYPES, LIABILITY_TYPES, LIVING, MARITAL, assetLoans, bankAccounts, labelOf, liabilityKind, liabilityType, loanAnswer, monthLabel, positionTotals, runsBusiness, type FactFindAnswers } from '../../../supabase/functions/_shared/factFindAnswers';

export const money = (value?: number | null) => (value ?? 0).toLocaleString('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 });
const date = (value?: string) => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value!.split('-').reverse().join('/') : '—';

function Section({ title, step, onEdit, flag, children }: { title: string; step: number; onEdit?: (step: number) => void; flag?: ReactNode; children: ReactNode }) {
  return <section className="border-t border-border pt-5 space-y-3">
    <div className="flex items-center justify-between gap-3"><h2 className="text-base font-semibold">{title}</h2>{onEdit && <button type="button" className="text-sm text-primary underline underline-offset-4 min-h-11 px-2" onClick={() => onEdit(step)}>Edit</button>}</div>
    {flag}
    <div className="space-y-3 text-sm">{children}</div>
  </section>;
}
const Row = ({ label, value }: { label: string; value: ReactNode }) => <div className="flex justify-between gap-4"><span className="text-muted-foreground shrink-0">{label}</span><span className="text-right break-words min-w-0">{value || '—'}</span></div>;
const Item = ({ title, lines }: { title: string; lines: (string | false | null | undefined)[] }) => <div><p className="font-medium break-words">{title || '—'}</p>{lines.filter(Boolean).map(line => <p key={line as string} className="text-muted-foreground">{line}</p>)}</div>;

/** Read-only summary of a client's fact find answers; `onEdit` adds Edit links for the client review screen. */
export function FactFindSummary({ answers: a, onEdit, flag }: { answers: FactFindAnswers; onEdit?: (step: number) => void; /** Marker shown on the sections another applicant may enter (everything except assets). */ flag?: ReactNode }) {
  const totals = positionTotals(a);
  return <div className="space-y-5" data-testid="fact-find-summary">
    <Section title="About you" step={1} onEdit={onEdit} flag={flag}>
      <Row label="Full name" value={`${a.first_name ?? ''} ${a.last_name ?? ''}`.trim()} />
      <Row label="Date of birth" value={date(a.dob)} />
      <Row label="Email" value={a.email} />
      <Row label="Mobile" value={a.phone} />
      <Row label="Marital status" value={labelOf(MARITAL, a.marital_status)} />
    </Section>
    <Section title="Address history" step={2} onEdit={onEdit} flag={flag}>
      {(a.addresses ?? []).map((item, i) => <Item key={item.id} title={item.address} lines={[`${labelOf(LIVING, item.living)} · ${monthLabel(item.from)} – ${i === 0 ? 'now' : monthLabel(item.to)}`]} />)}
      {!a.addresses?.length && <p className="text-muted-foreground">No addresses added.</p>}
    </Section>
    <Section title="Employment & income" step={3} onEdit={onEdit} flag={flag}>
      {(a.jobs ?? []).map((job, i) => <Item key={job.id} title={job.type === 'not_working' ? 'Not working' : [job.role, job.employer].filter(Boolean).join(' · ')} lines={[
        `${labelOf(JOB_TYPES, job.type)} · ${monthLabel(job.from)} – ${i === 0 ? 'now' : monthLabel(job.to)}`,
        job.type === 'self_employed' && `ABN ${job.abn} · ${job.years_trading ?? 0} years trading`,
        job.type === 'self_employed' && !!job.accountant_firm?.trim() && `Accountant: ${[job.accountant_firm, job.accountant_contact, job.accountant_details].map(x => x?.trim()).filter(Boolean).join(' · ')}`,
        i === 0 && runsBusiness(job) && [job.type !== 'self_employed' && 'Also runs a business', labelOf(BUSINESS_STRUCTURES, job.structure), job.bas_registered === 'yes' ? 'Registered for GST' : job.bas_registered === 'no' && 'Not registered for GST'].filter(Boolean).join(' · '),
        i === 0 && job.type === 'self_employed' && job.also_other === 'yes' && 'Also earns a wage from an employer',
        i === 0 && job.type !== 'not_working' && `Income ${money(job.base_income)} a year`,
        i === 0 && !!job.other_income && `Other income ${money(job.other_income)} a year`,
      ]} />)}
      {!a.jobs?.length && <p className="text-muted-foreground">No employment added.</p>}
    </Section>
    <Section title="Dependants" step={4} onEdit={onEdit} flag={flag}>
      <Row label="Dependants" value={a.dependants === null || a.dependants === undefined ? '' : String(a.dependants)} />
      {!!a.dependants && <Row label="Ages" value={(a.dependant_ages ?? []).map(age => age ?? '?').join(', ')} />}
    </Section>
    <Section title="Assets & liabilities" step={5} onEdit={onEdit}>
      {(a.properties ?? []).map(p => <Item key={p.id} title={p.address} lines={[`Value ${money(p.value)} · ${loanAnswer(p) === 'yes' ? 'Has a loan' : 'No loan'}`]} />)}
      {(a.super_balance ?? null) !== null && <Row label="Super" value={money(a.super_balance)} />}
      {bankAccounts(a).map((x, i) => <Row key={x.id} label={x.institution || `Bank account ${i + 1}`} value={money(x.balance)} />)}
      {(a.shares ?? []).map(x => <Row key={x.id} label={x.description || 'Shares / investments'} value={money(x.value)} />)}
      {(a.home_contents ?? null) !== null && <Row label="Home contents" value={money(a.home_contents)} />}
      {(a.other_assets ?? []).map(x => <Row key={x.id} label={x.description || 'Other asset'} value={money(x.value)} />)}
      {(a.vehicles ?? []).map(v => <Item key={v.id} title={v.description || 'Vehicle'} lines={[`Value ${money(v.value)} · ${loanAnswer(v) === 'yes' ? 'Has a loan' : 'No loan'}`]} />)}
      {assetLoans(a).map(l => <div key={l.id} data-testid="summary-linked-loan"><Item title={[l.kind, l.lender].filter(Boolean).join(' · ')} lines={[`Linked to ${l.linkedTo}`, [`Balance ${money(l.balance)}`, l.repayment !== null && `${money(l.repayment)} a month`].filter(Boolean).join(' · ')]} /></div>)}
      {(a.liabilities ?? []).map(l => <Item key={l.id} title={[labelOf(LIABILITY_TYPES, liabilityType(l.type)), l.lender].filter(Boolean).join(' · ')} lines={[[liabilityKind(liabilityType(l.type)) !== 'payment' && `Balance ${money(l.balance)}`, l.limit !== null && `Limit ${money(l.limit)}`, l.repayment !== null && `${money(l.repayment)} a month`].filter(Boolean).join(' · ')]} />)}
      <div className="rounded-lg bg-muted/60 p-4 space-y-2">
        <Row label="Total assets" value={<span className="font-medium text-success">{money(totals.assets)}</span>} />
        <Row label="Total liabilities" value={<span className="font-medium text-destructive">{money(totals.liabilities)}</span>} />
        <Row label="Net position" value={<span className="font-semibold">{money(totals.net)}</span>} />
        <Row label="Monthly repayments" value={money(totals.repayments)} />
      </div>
    </Section>
  </div>;
}
