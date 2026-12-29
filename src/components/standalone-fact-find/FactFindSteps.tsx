import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, MapPin, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ASSET_TYPES, BUSINESS_STRUCTURES, GENDERS, JOB_TYPES, LIABILITY_GROUPS, LIVING, MARITAL, REQUIRED_POSITION, RESIDENCY, TITLES, YES_NO, assetLoans, bankAccounts, historyCoverage, keptDeclarations, liabilityKind, liabilityType, loanAnswer, positionTotals, requiredAnswer, requiredHas, runsBusiness, type FactFindAccount, type FactFindInsurance, type RequiredKey, type FactFindAddress, type FactFindAnswers, type FactFindJob, type FactFindLiability, type FactFindProperty, type FactFindVehicle, ageFromDob, sydneyToday, type FactFindDependant } from '../../../supabase/functions/_shared/factFindAnswers';
import { MIN_LOCALITY_INPUT, composeAddress, loadLocalities, parseAddress, searchLocalities, type Locality } from '@/lib/auLocalities';
import { FactFindSummary, money } from './FactFindSummary';
import { PositionStatement } from './FactFindLook';
import type { FactFindShared } from '@/lib/factFindApi';

type StepProps = { answers: FactFindAnswers; change: (patch: Partial<FactFindAnswers>) => void; today: string; /** Set when these details are being entered on behalf of this person. */ forName?: string };
const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).slice(0, 36);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Controls the client still has to complete; each one is outlined in red until they change an answer. */
export const InvalidFields = createContext<ReadonlySet<string>>(new Set());
const useInvalid = (field: string) => useContext(InvalidFields).has(field);
const bad = 'group-data-[invalid=true]:border-destructive group-data-[invalid=true]:bg-destructive/5';
const badLabel = 'group-data-[invalid=true]:text-destructive';
const selectClass = `h-14 w-full rounded-md border border-input bg-background px-3 text-base focus:outline-none focus:ring-2 focus:ring-ring ${bad}`;

export function Heading({ eyebrow, title, hint }: { eyebrow: string; title: string; hint?: string }) {
  return <div className="space-y-3"><p className="ff-eyebrow !text-primary">{eyebrow}</p><h1 className="text-3xl font-semibold leading-tight">{title}</h1>{hint && <p className="text-sm text-muted-foreground leading-6">{hint}</p>}</div>;
}
function Field({ id, label, children, hint }: { id: string; label: string; children: ReactNode; hint?: string }) {
  const invalid = useInvalid(id);
  return <div className="space-y-2 group" data-invalid={invalid}><Label htmlFor={id} className={badLabel}>{label}</Label>{children}{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>;
}
function Text({ id, label, value, onChange, hint, ...rest }: { id: string; label: string; value?: string; onChange: (value: string) => void; hint?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>) {
  return <Field id={id} label={label} hint={hint}><Input id={id} className={`h-14 text-base ${bad}`} maxLength={200} value={value ?? ''} onChange={e => onChange(e.target.value)} {...rest} /></Field>;
}
/** Address as two boxes saved as one line: the street is typed by hand; suburb, state and postcode can be picked from the bundled Australian list or typed. Typing is never blocked. */
function AddressField({ id, label, value, onChange }: { id: string; label: string; value?: string; onChange: (value: string) => void }) {
  const [parts, setParts] = useState(() => parseAddress(value ?? ''));
  const [items, setItems] = useState<Locality[]>([]); const [open, setOpen] = useState(false); const [active, setActive] = useState(-1);
  const seq = useRef(0); const box = useRef<HTMLInputElement>(null);
  const joined = (next: { street: string; area: string }) => composeAddress(next.street, next.area).slice(0, 300);
  // Follow an address that changed elsewhere (a re-sync from the server), but never fight what is being typed.
  useEffect(() => { if (joined(parts) !== (value ?? '')) setParts(parseAddress(value ?? '')); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<{ street: string; area: string }>) => { const next = { ...parts, ...patch }; setParts(next); onChange(joined(next)); };
  // Leaving the box closes the list a moment later: closing at once would move the page under the finger and a tap on the next control could miss.
  // On a phone the suggestions would sit under the keyboard and footer, so bring the box to the top of the screen.
  const showing = open && items.length > 0;
  useEffect(() => { if (showing) box.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [showing]);
  const type = async (text: string) => {
    set({ area: text }); const turn = ++seq.current; setActive(-1);
    if (text.trim().length < MIN_LOCALITY_INPUT) { setItems([]); setOpen(false); return; }
    const found = searchLocalities(await loadLocalities(), text);
    // A list that arrives after they have moved on must not reopen.
    if (turn !== seq.current) return;
    setItems(found); setOpen(document.activeElement === box.current);
  };
  const pick = (item: Locality) => { seq.current++; setOpen(false); setItems([]); setActive(-1); set({ area: item.text }); };
  const keys = (e: React.KeyboardEvent) => {
    if (!open || !items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => (i + 1) % items.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => (i <= 0 ? items.length : i) - 1); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(items[active]); }
    else if (e.key === 'Escape') setOpen(false);
  };
  return <div className="space-y-5">
    <Field id={id} label={`${label} — street`}>
      <Input id={id} className={`h-14 text-base ${bad}`} maxLength={200} placeholder="Unit / number and street name" autoComplete="off" value={parts.street} onChange={e => set({ street: e.target.value })} />
    </Field>
    <Field id={`${id}-area`} label="Suburb, state and postcode" hint="Start typing your suburb or postcode and choose it, or type it in yourself.">
      <Input ref={box} id={`${id}-area`} className="h-14 text-base scroll-mt-24" maxLength={100} placeholder="Suburb or postcode" autoComplete="off" autoCorrect="off" spellCheck={false} role="combobox" aria-expanded={open} aria-controls={`${id}-suggestions`} aria-autocomplete="list" value={parts.area} onChange={e => void type(e.target.value)} onKeyDown={keys} onBlur={() => window.setTimeout(() => { if (document.activeElement !== box.current) setOpen(false); }, 250)} />
      {open && <div id={`${id}-suggestions`} role="listbox" aria-label="Suburb suggestions" data-testid="address-suggestions" className="rounded-xl border border-input bg-card overflow-hidden divide-y divide-border" onPointerDown={e => e.preventDefault()}>
        {items.map((item, i) => <button key={item.text} type="button" role="option" aria-selected={i === active} onClick={() => pick(item)} className={`w-full min-h-14 px-4 py-3 flex items-center gap-3 text-left text-sm touch-manipulation ${i === active ? 'bg-muted' : 'hover:bg-muted'}`}><MapPin className="w-4 h-4 shrink-0 text-muted-foreground" /><span className="min-w-0 break-words">{item.text}</span></button>)}
        {!items.length && <p className="px-4 py-3 text-sm text-muted-foreground">No match found — just type your suburb, state and postcode.</p>}
      </div>}
    </Field>
  </div>;
}
function Money({ id, label, value, onChange, hint }: { id: string; label: string; value: number | null | undefined; onChange: (value: number | null) => void; hint?: string }) {
  return <Field id={id} label={label} hint={hint}><div className="relative"><span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground">$</span><Input id={id} inputMode="numeric" className={`h-14 text-base pl-8 tabular-nums ${bad}`} placeholder="0" value={value === null || value === undefined ? '' : value.toLocaleString('en-AU')} onChange={e => { const digits = e.target.value.replace(/\D/g, '').slice(0, 10); onChange(digits ? Number(digits) : null); }} /></div></Field>;
}
function Whole({ id, label, value, onChange, max }: { id: string; label: string; value: number | null | undefined; onChange: (value: number | null) => void; max: number }) {
  return <Field id={id} label={label}><Input id={id} inputMode="numeric" className={`h-14 text-base ${bad}`} value={value ?? ''} onChange={e => { const digits = e.target.value.replace(/\D/g, '').slice(0, 2); onChange(digits ? Math.min(max, Number(digits)) : null); }} /></Field>;
}
function Chips({ field, label, options, value, onChange }: { field: string; label: string; options: readonly (readonly [string, string])[]; value?: string; onChange: (value: string) => void }) {
  const invalid = useInvalid(field);
  return <div className="space-y-2 group" role="radiogroup" aria-label={label} data-field={field} data-invalid={invalid}><p className={`text-sm font-medium ${badLabel}`}>{label}</p><div className="flex flex-wrap gap-2">{options.map(([key, text]) => <button key={key} type="button" role="radio" aria-checked={value === key} onClick={() => onChange(key)} className={`min-h-12 px-5 rounded-full border text-sm font-medium transition-colors ${value === key ? 'bg-primary text-primary-foreground border-primary' : `bg-card border-input hover:bg-muted ${bad}`}`}>{text}</button>)}</div></div>;
}
/** Month + year pickers using native selects, which are fastest on phones. */
function MonthField({ id, label, value, onChange, today }: { id: string; label: string; value: string; onChange: (value: string) => void; today: string }) {
  const [month, setMonth] = useState(value.slice(5, 7)); const [year, setYear] = useState(value.slice(0, 4));
  useEffect(() => { if (value) { setMonth(value.slice(5, 7)); setYear(value.slice(0, 4)); } }, [value]);
  const thisYear = Number(today.slice(0, 4));
  const set = (m: string, y: string) => { setMonth(m); setYear(y); onChange(m && y ? `${y}-${m}` : ''); };
  const invalid = useInvalid(id);
  return <div className="space-y-2 group" data-field={id} data-invalid={invalid}><p className={`text-sm font-medium ${badLabel}`} id={`${id}-label`}>{label}</p><div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-2">
    <select id={`${id}-month`} aria-label={`${label} month`} className={selectClass} value={month} onChange={e => set(e.target.value, year)}><option value="">Month</option>{MONTHS.map((name, i) => <option key={name} value={String(i + 1).padStart(2, '0')}>{name}</option>)}</select>
    <select id={`${id}-year`} aria-label={`${label} year`} className={selectClass} value={year} onChange={e => set(month, e.target.value)}><option value="">Year</option>{Array.from({ length: 70 }, (_, i) => String(thisYear - i)).map(y => <option key={y} value={y}>{y}</option>)}</select>
  </div></div>;
}
function Card({ title, onRemove, children }: { title: string; onRemove?: () => void; children: ReactNode }) {
  return <div className="rounded-xl border border-border bg-card p-5 space-y-5"><div className="flex items-center justify-between gap-3 min-h-11"><h2 className="text-base font-semibold">{title}</h2>{onRemove && <Button type="button" variant="ghost" size="icon" className="h-11 w-11 text-muted-foreground" aria-label={`Remove ${title}`} onClick={onRemove}><Trash2 className="w-4 h-4" /></Button>}</div>{children}</div>;
}
const AddButton = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => <Button type="button" variant="outline" className="w-full h-14 text-base gap-2 border-dashed" onClick={onClick}><Plus className="w-4 h-4" />{children}</Button>;
function Coverage({ periods, today }: { periods: { from: string; to: string }[]; today: string }) {
  const coverage = historyCoverage(periods, today); const years = Math.floor(coverage.months / 12); const months = coverage.months % 12;
  const invalid = useInvalid('coverage');
  return <div role="status" data-field="coverage" className={`rounded-lg p-4 text-sm border ${coverage.ok ? 'bg-success/10 text-success border-transparent' : invalid ? 'bg-destructive/5 text-foreground border-destructive' : 'bg-muted text-foreground border-transparent'}`}>
    {coverage.ok ? '3 years covered ✓' : <><p className="font-medium">{years} yr {months} mo of 3 years covered</p>{coverage.gaps.map(gap => <p key={gap.from} className="text-muted-foreground mt-1">Still needed: {gap.from}{gap.to !== gap.from ? ` – ${gap.to}` : ''}</p>)}</>}
  </div>;
}
/** A tick box where the whole row is one large tap target, so a tap anywhere on it toggles the tick exactly once. */
export function CheckRow({ field, label, checked, disabled, onChange, children }: { field: string; label?: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  const invalid = useInvalid(field);
  return <button type="button" role="checkbox" aria-checked={checked} aria-label={label} aria-invalid={invalid || undefined} data-field={field} disabled={disabled} onClick={() => onChange(!checked)}
    className={`w-full min-h-16 flex items-start gap-4 text-left rounded-xl border p-4 transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default ${invalid ? 'border-destructive bg-destructive/5' : checked ? 'border-primary bg-primary/5' : 'border-input bg-card hover:bg-muted'}`}>
    <span aria-hidden className={`grid place-items-center h-7 w-7 shrink-0 rounded-md border-2 ${checked ? 'bg-primary border-primary text-primary-foreground' : invalid ? 'border-destructive bg-background' : 'border-primary bg-background'}`}>{checked && <Check className="w-5 h-5" />}</span>
    <span className="text-sm leading-6">{children}</span>
  </button>;
}
function update<T extends { id: string }>(list: T[], id: string, patch: Partial<T>) { return list.map(item => item.id === id ? { ...item, ...patch } : item); }

export function AboutStep({ answers: a, change, forName }: StepProps) {
  return <><Heading eyebrow={forName ? `About ${forName}` : 'About you'} title={forName ? `Now, about ${forName}.` : 'Let’s start with you.'} hint={forName ? `Add what you know. ${forName} will check and complete it.` : undefined} />
    <div className="space-y-5">
      <Chips field="title" label="Title" options={TITLES} value={a.title} onChange={v => change({ title: v })} />
      <Text id="first_name" label="First name" autoComplete="given-name" maxLength={100} value={a.first_name} onChange={v => change({ first_name: v })} />
      <Text id="middle_name" label="Middle name (optional)" hint="As shown on your ID. Leave blank if you don’t have one." autoComplete="additional-name" maxLength={100} value={a.middle_name} onChange={v => change({ middle_name: v })} />
      <Text id="last_name" label="Last name" autoComplete="family-name" maxLength={100} value={a.last_name} onChange={v => change({ last_name: v })} />
      <Text id="dob" label="Date of birth" type="date" autoComplete="bday" max="2015-12-31" value={a.dob} onChange={v => change({ dob: v })} />
      <Text id="email" label="Email" type="email" autoComplete="email" maxLength={254} value={a.email} onChange={v => change({ email: v })} />
      <Text id="phone" label="Mobile" type="tel" autoComplete="tel" maxLength={30} value={a.phone} onChange={v => change({ phone: v })} />
      <Chips field="marital_status" label="Marital status" options={MARITAL} value={a.marital_status} onChange={v => change({ marital_status: v })} />
      <Chips field="gender" label="Gender" options={GENDERS} value={a.gender} onChange={v => change({ gender: v })} />
      <Chips field="residency" label="Residency status" options={RESIDENCY} value={a.residency} onChange={v => change({ residency: v })} />
    </div></>;
}

export function AddressStep({ answers: a, change, today, forName }: StepProps) {
  const list = a.addresses?.length ? a.addresses : [{ id: 'current', address: '', living: '', from: '', to: '' }];
  const set = (id: string, patch: Partial<FactFindAddress>) => change({ addresses: update(list, id, patch) });
  return <><Heading eyebrow={forName ? `${forName} · address history` : 'Address history'} title={forName ? `Where has ${forName} lived?` : 'Where have you lived?'} hint={forName ? 'The last 3 years, starting with where they live now. Add what you know.' : 'We need the last 3 years. Start with where you live now.'} />
    <div className="space-y-5">
      {list.map((item, i) => <Card key={item.id} title={i === 0 ? 'Current address' : `Previous address ${i}`} onRemove={i === 0 ? undefined : () => change({ addresses: list.filter(x => x.id !== item.id) })}>
        <AddressField id={`address-${item.id}`} label="Address" value={item.address} onChange={v => set(item.id, { address: v })} />
        <Chips field={`living-${item.id}`} label="Do you own, rent or board?" options={LIVING} value={item.living} onChange={v => set(item.id, { living: v })} />
        <MonthField id={`address-from-${item.id}`} label="Moved in" value={item.from} today={today} onChange={v => set(item.id, { from: v })} />
        {i > 0 && <MonthField id={`address-to-${item.id}`} label="Moved out" value={item.to} today={today} onChange={v => set(item.id, { to: v })} />}
        {i === 0 && <Chips field="postal_same" label={forName ? 'Is their postal address the same as this address?' : 'Is your postal address the same as this address?'} options={YES_NO} value={a.postal_same} onChange={v => change(v === 'yes' ? { postal_same: v, postal_address: '' } : { postal_same: v })} />}
        {i === 0 && a.postal_same === 'no' && <Text id="postal_address" label="Postal address" placeholder="e.g. PO Box 12, Parramatta NSW 2150" autoComplete="off" maxLength={300} value={a.postal_address} onChange={v => change({ postal_address: v })} />}
      </Card>)}
      <Coverage periods={list} today={today} />
      <AddButton onClick={() => change({ addresses: [...list, { id: newId(), address: '', living: '', from: '', to: list[list.length - 1].from }] })}>Add a previous address</AddButton>
    </div></>;
}

const blankJob = (id: string): FactFindJob => ({ id, type: '', employer: '', role: '', abn: '', years_trading: null, from: '', to: '', base_income: null, other_income: null });
export function EmploymentStep({ answers: a, change, today, forName }: StepProps) {
  const list = a.jobs?.length ? a.jobs : [blankJob('current')];
  const set = (id: string, patch: Partial<FactFindJob>) => change({ jobs: update(list, id, patch) });
  return <><Heading eyebrow={forName ? `${forName} · employment & income` : 'Employment & income'} title={forName ? `What does ${forName} do for work?` : 'What do you do for work?'} hint="We need the last 3 years. Start with your current job. If you had a break between jobs, add it as “Not working”." />
    <div className="space-y-5">
      {list.map((job, i) => { const self = job.type === 'self_employed'; const working = job.type !== 'not_working'; return <Card key={job.id} title={i === 0 ? 'Current employment' : `Previous employment ${i}`} onRemove={i === 0 ? undefined : () => change({ jobs: list.filter(x => x.id !== job.id) })}>
        <Chips field={`job-type-${job.id}`} label="Employment type" options={JOB_TYPES} value={job.type} onChange={v => set(job.id, { type: v, also_other: '' })} />
        {working && <Text id={`employer-${job.id}`} label={self ? 'Business name' : 'Employer'} autoComplete="organization" value={job.employer} onChange={v => set(job.id, { employer: v })} />}
        {working && <Text id={`role-${job.id}`} label={self ? 'Your role (optional)' : 'Role'} autoComplete="organization-title" value={job.role} onChange={v => set(job.id, { role: v })} />}
        {working && !!job.type && <AddressField id={`employer-address-${job.id}`} label={self ? 'Business address' : 'Employer address'} value={job.employer_address} onChange={v => set(job.id, { employer_address: v })} />}
        {working && !!job.type && <Text id={`employer-phone-${job.id}`} label={self ? 'Business phone' : 'Employer phone'} type="tel" inputMode="tel" autoComplete="off" maxLength={30} value={job.employer_phone} onChange={v => set(job.id, { employer_phone: v })} />}
        {self && <Text id={`abn-${job.id}`} label="ABN" inputMode="numeric" maxLength={14} placeholder="11 digits" value={job.abn} onChange={v => set(job.id, { abn: v.replace(/[^\d ]/g, '') })} />}
        {self && <Whole id={`years-${job.id}`} label="Years trading" max={99} value={job.years_trading} onChange={v => set(job.id, { years_trading: v })} />}
        {self && i === 0 && <>
          <Text id={`accountant-firm-${job.id}`} label="Accounting firm" hint="The firm or company that does your tax. Type “None” if you don’t use one." value={job.accountant_firm} onChange={v => set(job.id, { accountant_firm: v })} />
          <Text id={`accountant-contact-${job.id}`} label="Accountant’s name (optional)" autoComplete="off" value={job.accountant_contact} onChange={v => set(job.id, { accountant_contact: v })} />
          <Text id={`accountant-details-${job.id}`} label="Their phone or email (optional)" autoComplete="off" maxLength={254} hint="Only if you have it handy." value={job.accountant_details} onChange={v => set(job.id, { accountant_details: v })} />
        </>}
        {i === 0 && working && !!job.type && <Chips field={`also-${job.id}`} label={self ? 'Do you also earn a wage or salary from an employer?' : 'Do you also run your own business?'} options={YES_NO} value={job.also_other} onChange={v => set(job.id, { also_other: v })} />}
        {i === 0 && runsBusiness(job) && <>
          <Chips field={`structure-${job.id}`} label="How is the business set up?" options={BUSINESS_STRUCTURES} value={job.structure} onChange={v => set(job.id, { structure: v })} />
          <Chips field={`bas-${job.id}`} label="Is the business registered for GST (lodges BAS)?" options={YES_NO} value={job.bas_registered} onChange={v => set(job.id, { bas_registered: v })} />
        </>}
        <MonthField id={`job-from-${job.id}`} label={working ? 'Started' : 'From'} value={job.from} today={today} onChange={v => set(job.id, { from: v })} />
        {i > 0 && <MonthField id={`job-to-${job.id}`} label={working ? 'Finished' : 'To'} value={job.to} today={today} onChange={v => set(job.id, { to: v })} />}
        {i === 0 && working && <Money id="base-income" label={self ? 'Yearly income before tax' : 'Yearly base income before tax'} value={job.base_income} onChange={v => set(job.id, { base_income: v })} />}
        {i === 0 && <Money id="other-income" label="Other yearly income (optional)" hint="Bonuses, overtime, rent, government payments." value={job.other_income} onChange={v => set(job.id, { other_income: v })} />}
      </Card>; })}
      <Coverage periods={list} today={today} />
      <AddButton onClick={() => change({ jobs: [...list, { ...blankJob(newId()), to: list[list.length - 1].from }] })}>Add previous employment</AddButton>
    </div></>;
}

export function DependantsStep({ answers: a, change, forName }: StepProps) {
  const invalid = useInvalid('dependants');
  const count = a.dependants ?? null; const ages = a.dependant_ages ?? []; const today = sydneyToday();
  const people = Array.from({ length: count ?? 0 }, (_, i) => a.dependant_list?.[i] ?? { name: '', dob: '' });
  const setCount = (next: number) => change({ dependants: next, dependant_ages: Array.from({ length: next }, (_, i) => ages[i] ?? null), dependant_list: Array.from({ length: next }, (_, i) => a.dependant_list?.[i] ?? { name: '', dob: '' }) });
  // The age is worked out from the date of birth and saved beside it, so nobody types it; an age saved earlier stays until a date of birth replaces it.
  const setPerson = (i: number, patch: Partial<FactFindDependant>) => {
    const next = people.map((p, j) => j === i ? { ...p, ...patch } : p); const age = ageFromDob(next[i].dob, today);
    change({ dependant_list: next, dependant_ages: people.map((_, j) => j === i && patch.dob !== undefined ? (age !== null && age <= 99 ? age : null) : ages[j] ?? null) });
  };
  return <><Heading eyebrow={forName ? `${forName} · dependants` : 'Dependants'} title={forName ? `Does anyone depend on ${forName} financially?` : 'Does anyone depend on you financially?'} hint="Usually children under 18 who live with you." />
    <div className="space-y-6">
      <div className="space-y-2 group" role="radiogroup" aria-label="Number of dependants" data-field="dependants" data-invalid={invalid}><p className={`text-sm font-medium ${badLabel}`}>How many dependants?</p><div className="grid grid-cols-4 gap-2">{[0, 1, 2, 3, 4, 5, 6, 7].map(n => <button key={n} type="button" role="radio" aria-checked={count === n} onClick={() => setCount(n)} className={`h-14 rounded-xl border text-base font-medium ${count === n ? 'bg-primary text-primary-foreground border-primary' : `bg-card border-input hover:bg-muted ${bad}`}`}>{n === 0 ? 'None' : n}</button>)}</div></div>
      {people.map((p, i) => { const age = ageFromDob(p.dob, today); return <div key={i} className="space-y-4 rounded-xl border bg-card p-4" data-testid={`dependant-${i}`}>
        <p className="text-sm font-medium">Dependant {i + 1}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Text id={`dependant-name-${i}`} label="Name" maxLength={100} value={p.name} onChange={v => setPerson(i, { name: v })} />
          <Text id={`dependant-dob-${i}`} label="Date of birth" type="date" max={today} value={p.dob} onChange={v => setPerson(i, { dob: v })} hint={age !== null ? `Age ${age}` : !p.dob && (ages[i] ?? null) !== null ? `You told us age ${ages[i]} — please add their date of birth.` : undefined} />
        </div>
      </div>; })}
    </div></>;
}

/** "Do you have a loan on this?" with the balance, repayment and lender shown inline when the answer is yes. */
function LoanFields<T extends { id: string; has_loan?: string; loan?: number | null; loan_repayment?: number | null; loan_lender?: string }>({ kind, asset, set }: { kind: 'property'; asset: T; set: (patch: Partial<T>) => void }) {
  const answer = loanAnswer(asset);
  const choose = (value: string) => set((value === 'yes' ? { has_loan: 'yes' } : { has_loan: 'no', loan: null, loan_repayment: null, loan_lender: '' }) as Partial<T>);
  return <>
    <Chips field={`${kind}-has-loan-${asset.id}`} label={`Do you have a loan on this ${kind}?`} options={YES_NO} value={answer} onChange={choose} />
    {answer === 'yes' && <div className="space-y-5 border-l-2 border-border pl-4">
      <Money id={`${kind}-loan-${asset.id}`} label="Estimated loan balance" value={asset.loan} onChange={v => set({ loan: v } as Partial<T>)} />
      <Money id={`${kind}-repayment-${asset.id}`} label="Monthly repayment" value={asset.loan_repayment} onChange={v => set({ loan_repayment: v } as Partial<T>)} />
      <Text id={`${kind}-lender-${asset.id}`} label="Lender" autoComplete="off" value={asset.loan_lender} onChange={v => set({ loan_lender: v } as Partial<T>)} />
    </div>}
  </>;
}
/** A tap-to-select bubble: selected types show their entry fields below. */
function Bubble({ label, selected, onClick }: { label: string; selected: boolean; onClick: () => void }) {
  return <button type="button" aria-pressed={selected} onClick={onClick} className={`min-h-12 px-4 rounded-full border text-sm font-medium inline-flex items-center gap-1.5 text-left transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected ? 'bg-primary text-primary-foreground border-primary' : 'bg-card border-input hover:bg-muted'}`}>{selected && <Check className="w-4 h-4 shrink-0" />}{label}</button>;
}
const AddMore = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => <Button type="button" variant="ghost" className="h-11 gap-2 text-primary px-2" onClick={onClick}><Plus className="w-4 h-4" />{children}</Button>;
/** True when nothing has been typed into an entry yet, so removing it loses nothing. */
const untouched = (entry: object) => Object.entries(entry).every(([key, value]) => key === 'id' || key === 'type' || key === 'has_loan' || value === '' || value === null || value === undefined);
const showField = (id: string) => setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);

/** One mandatory category: what they added, or the buttons to add one or declare they have none. Outlined in red until answered. */
function RequiredRow({ field, label, hint, answer, addLabel, noneLabel, sharedLabel, onAdd, onDeclare, children }: { field: string; label: string; hint: string; answer: 'item' | 'none' | 'shared' | null; addLabel: string; noneLabel: string; sharedLabel?: string; onAdd: () => void; onDeclare: (value: 'none' | 'shared' | null) => void; children?: ReactNode }) {
  const invalid = useInvalid(field);
  return <div data-field={field} data-testid={field} data-invalid={invalid} data-answer={answer ?? 'unanswered'} role="group" aria-label={label} className={`rounded-xl border p-5 space-y-3 ${invalid ? 'border-destructive bg-destructive/5' : 'border-border bg-card'}`}>
    <div className="flex items-start justify-between gap-3"><div className="space-y-1"><h3 className={`text-base font-semibold ${invalid ? 'text-destructive' : ''}`}>{label}</h3><p className="text-xs text-muted-foreground leading-5">{hint}</p></div>
      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${answer ? 'border-success/30 bg-success/10 text-success' : invalid ? 'border-destructive text-destructive' : 'border-border text-muted-foreground'}`}>{answer ? 'Answered' : 'Needs an answer'}</span></div>
    {children}
    {answer !== 'item' && <>
      <Button type="button" variant="outline" className="w-full h-12 gap-2 border-dashed" onClick={onAdd}><Plus className="w-4 h-4" />{addLabel}</Button>
      <CheckRow field={`${field}-none`} checked={answer === 'none'} onChange={on => onDeclare(on ? 'none' : null)}>{noneLabel}</CheckRow>
      {sharedLabel && <CheckRow field={`${field}-shared`} checked={answer === 'shared'} onChange={on => onDeclare(on ? 'shared' : null)}>{sharedLabel}</CheckRow>}
    </>}
  </div>;
}
export function PositionStep({ answers: a, change: save, shared = [] }: StepProps & { /** What co-applicants listed, so a shared item can be declared instead of entered twice. */ shared?: FactFindShared[] }) {
  // Anything added in a mandatory category replaces its "I don't have one" declaration; removing the last one asks again.
  const change = (patch: Partial<FactFindAnswers>) => {
    const kept = keptDeclarations({ ...a, ...patch });
    save(patch.position_declared || JSON.stringify(kept) !== JSON.stringify(a.position_declared ?? {}) ? { ...patch, position_declared: kept } : patch);
  };
  const declare = (key: RequiredKey, value: 'none' | 'shared' | null) => { const { [key]: _old, ...rest } = a.position_declared ?? {}; change({ position_declared: value ? { ...rest, [key]: value } : rest }); };
  const insurances = a.insurances ?? [];
  const setInsurance = (id: string, patch: Partial<FactFindInsurance>) => change({ insurances: update(insurances, id, patch) });
  const properties = a.properties ?? []; const vehicles = a.vehicles ?? []; const debts = a.liabilities ?? []; const accounts = bankAccounts(a);
  const shares = a.shares ?? []; const others = a.other_assets ?? []; const picked = a.asset_types ?? []; const totals = positionTotals(a);
  const setProperty = (id: string, patch: Partial<FactFindProperty>) => change({ properties: update(properties, id, patch) });
  const setVehicle = (id: string, patch: Partial<FactFindVehicle>) => change({ vehicles: update(vehicles, id, patch) });
  const setDebt = (id: string, patch: Partial<FactFindLiability>) => change({ liabilities: update(debts, id, patch) });
  // Bank accounts replace the single savings figure the first time one is edited.
  const setAccounts = (list: FactFindAccount[]) => change({ accounts: list, savings: null });
  const newProperty = (loan = false): FactFindProperty => ({ id: newId(), address: '', value: null, loan: null, ...(loan ? { has_loan: 'yes' } : {}) });
  const newVehicle = (loan = false): FactFindVehicle => ({ id: newId(), description: '', value: null, ...(loan ? { has_loan: 'yes' } : {}) });
  const newDebt = (type: string): FactFindLiability => ({ id: newId(), type, lender: '', balance: null, limit: null, repayment: null });
  const sure = (what: string, entries: object[]) => entries.every(untouched) || window.confirm(`Remove your ${what} details?`);

  const assetOn: Record<string, boolean> = {
    property: properties.length > 0, vehicle: vehicles.length > 0, savings: accounts.length > 0, shares: shares.length > 0, other: others.length > 0,
    super: picked.includes('super') || (a.super_balance ?? null) !== null, contents: picked.includes('contents') || (a.home_contents ?? null) !== null,
  };
  const toggleAsset = (type: string, label: string) => {
    const on = assetOn[type]; const without = picked.filter(x => x !== type);
    if (type === 'property') { if (!on) change({ properties: [newProperty()] }); else if (sure(label, properties)) change({ properties: [] }); }
    else if (type === 'vehicle') { if (!on) change({ vehicles: [newVehicle()] }); else if (sure(label, vehicles)) change({ vehicles: [] }); }
    else if (type === 'savings') { if (!on) setAccounts([{ id: newId(), institution: '', balance: null }]); else if (sure(label, accounts)) setAccounts([]); }
    else if (type === 'shares') { if (!on) change({ shares: [{ id: newId(), description: '', value: null }] }); else if (sure(label, shares)) change({ shares: [] }); }
    else if (type === 'other') { if (!on) change({ other_assets: [{ id: newId(), description: '', value: null }] }); else if (sure(label, others)) change({ other_assets: [] }); }
    else if (type === 'super') { if (!on) change({ asset_types: [...without, 'super'] }); else if (sure(label, [{ v: a.super_balance }])) change({ asset_types: without, super_balance: null, super_fund: '' }); }
    else if (type === 'contents') { if (!on) change({ asset_types: [...without, 'contents'] }); else if (sure(label, [{ v: a.home_contents }])) change({ asset_types: without, home_contents: null }); }
  };

  const ofType = (type: string) => debts.filter(l => liabilityType(l.type) === type);
  const mortgaged = properties.filter(p => loanAnswer(p) === 'yes'); const financed = vehicles.filter(v => loanAnswer(v) === 'yes');
  // Mortgage and Car Loan are the loans entered against a property or vehicle, so they can never be listed twice.
  const debtOn = (type: string) => type === 'mortgage' ? mortgaged.length > 0 : type === 'car_loan' ? financed.length > 0 || ofType(type).length > 0 : ofType(type).length > 0;
  const noLoan = { has_loan: 'no', loan: null, loan_repayment: null, loan_lender: '' };
  const toggleDebt = (type: string, label: string) => {
    const on = debtOn(type);
    if (type === 'mortgage') {
      if (on) { if (window.confirm('Remove the loan from your property?')) change({ properties: properties.map(p => loanAnswer(p) === 'yes' ? { ...p, ...noLoan } : p) }); return; }
      const target = properties.find(p => loanAnswer(p) !== 'yes') ?? newProperty(true);
      change({ properties: properties.some(p => p.id === target.id) ? update(properties, target.id, { has_loan: 'yes' }) : [...properties, target] }); showField(`property-loan-${target.id}`);
    } else if (type === 'car_loan') {
      if (on) { if (window.confirm('Remove the loan from your vehicle?')) change({ vehicles: vehicles.map(v => loanAnswer(v) === 'yes' ? { ...v, ...noLoan } : v), liabilities: debts.filter(l => liabilityType(l.type) !== type) }); return; }
      const target = vehicles.find(v => loanAnswer(v) !== 'yes') ?? newVehicle(true);
      change({ vehicles: vehicles.some(v => v.id === target.id) ? update(vehicles, target.id, { has_loan: 'yes' }) : [...vehicles, target] }); showField(`vehicle-loan-${target.id}`);
    } else if (on) { if (sure(label, ofType(type))) change({ liabilities: debts.filter(l => liabilityType(l.type) !== type) }); }
    else { const added = newDebt(type); change({ liabilities: [...debts, added] }); showField(`debt-lender-${added.id}`); }
  };
  const allTypes = LIABILITY_GROUPS.flatMap(group => group[1] as readonly (readonly [string, string])[]);
  const groups = LIABILITY_GROUPS.filter(group => group[1].length > 1); const singles = LIABILITY_GROUPS.filter(group => group[1].length === 1).map(group => group[1][0]);
  const groupLabel = 'text-xs font-semibold uppercase tracking-wider text-muted-foreground';

  const addRequired = (key: RequiredKey) => {
    if (key === 'super') { change({ asset_types: [...picked.filter(x => x !== 'super'), 'super'] }); showField('super-fund'); }
    else if (key === 'insurance') { const added = { id: newId(), insured: null }; change({ insurances: [...insurances, added] }); showField(`insurance-insured-${added.id}`); }
    else if (key === 'wages') { const added = { id: newId(), institution: '', balance: null, wages: true }; setAccounts([...accounts, added]); showField(`account-institution-${added.id}`); }
    else { const added = newVehicle(); change({ vehicles: [...vehicles, added] }); showField(`vehicle-description-${added.id}`); }
  };
  const requiredHint: Record<RequiredKey, string> = {
    super: 'Your super fund’s name and balance. A rough figure is fine.',
    insurance: 'Insurance on your home and/or its contents.',
    wages: accounts.length ? 'The account your wages or income are paid into. Already listed it below? Tick “My wages are paid into this account” on that bank account.' : 'The account your wages or income are paid into.',
    vehicle: 'Any car, motorbike or other vehicle you own: make and model, a rough value, and what you owe on it if anything.',
  };
  const added: Record<RequiredKey, string> = {
    super: 'Added — enter the details under “What you own” below.', insurance: '', vehicle: `${vehicles.length} added — details under “What you own” below.`,
    wages: `${accounts.filter(x => x.wages).map(x => x.institution || 'Bank account').join(', ')} — details under “What you own” below.`,
  };
  const sharedBy = (key: RequiredKey) => shared.find(person => requiredHas(key, person))?.name;

  return <><Heading eyebrow="Assets & liabilities" title="What do you own and owe?" hint="Tap everything that applies, then fill in the details. Best estimates are fine." />
    <div className="space-y-5">
      <div className="space-y-3" data-testid="required-position">
        <h2 className="text-lg font-semibold pt-2">Four things we ask everyone</h2>
        <p className="text-sm text-muted-foreground leading-6">Please answer each one for yourself: add it, or tick that you don’t have one.</p>
        {REQUIRED_POSITION.map(item => { const answer = requiredAnswer(item.key, a); const by = item.shareable ? sharedBy(item.key) : undefined;
          return <RequiredRow key={item.key} field={`required-${item.key}`} label={item.label} hint={requiredHint[item.key]} answer={answer} addLabel={item.add} noneLabel={item.none}
            sharedLabel={by || answer === 'shared' ? `It’s shared with ${by ?? 'my co-applicant'}, who has already listed it` : undefined} onAdd={() => addRequired(item.key)} onDeclare={value => declare(item.key, value)}>
            {answer === 'item' && added[item.key] && <p className="text-sm text-muted-foreground flex gap-2"><Check className="w-4 h-4 shrink-0 mt-0.5 text-success" />{added[item.key]}</p>}
            {item.key === 'insurance' && insurances.map((x, i) => <Card key={x.id} title={`Home & contents insurance ${i + 1}`} onRemove={() => change({ insurances: insurances.filter(y => y.id !== x.id) })}>
              <Money id={`insurance-insured-${x.id}`} label="Estimated value" hint="Your best estimate is fine." value={x.insured} onChange={v => setInsurance(x.id, { insured: v })} />
            </Card>)}
            {item.key === 'insurance' && insurances.length > 0 && <AddMore onClick={() => addRequired('insurance')}>Add another policy</AddMore>}
          </RequiredRow>; })}
      </div>
      <h2 className="text-lg font-semibold pt-2">What you own</h2>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Asset types">{ASSET_TYPES.map(([key, label]) => <Bubble key={key} label={label} selected={assetOn[key]} onClick={() => toggleAsset(key, label)} />)}</div>
      {properties.map((p, i) => <Card key={p.id} title={`Property ${i + 1}`} onRemove={() => change({ properties: properties.filter(x => x.id !== p.id) })}>
        <AddressField id={`property-address-${p.id}`} label="Address" value={p.address} onChange={v => setProperty(p.id, { address: v })} />
        <Money id={`property-value-${p.id}`} label="Estimated value" hint="Your home or an investment property." value={p.value} onChange={v => setProperty(p.id, { value: v })} />
        <Chips field={`property-rented-${p.id}`} label="Is this property rented out?" options={YES_NO} value={p.rented} onChange={v => setProperty(p.id, { rented: v })} />
        <LoanFields kind="property" asset={p} set={patch => setProperty(p.id, patch)} />
      </Card>)}
      {properties.length > 0 && <AddMore onClick={() => change({ properties: [...properties, newProperty()] })}>Add another property</AddMore>}
      {vehicles.map((v, i) => <Card key={v.id} title={`Vehicle ${i + 1}`} onRemove={() => change({ vehicles: vehicles.filter(x => x.id !== v.id) })}>
        <Text id={`vehicle-description-${v.id}`} label="Make and model" placeholder="e.g. Toyota Hilux" autoComplete="off" value={v.description} onChange={value => setVehicle(v.id, { description: value })} />
        <Money id={`vehicle-value-${v.id}`} label="Estimated value" value={v.value} onChange={value => setVehicle(v.id, { value })} />
        {/* One optional figure: blank or zero means no loan. Anything above zero is listed once under "What you owe" as the loan on this vehicle. */}
        <Money id={`vehicle-loan-${v.id}`} label="Amount owing (optional)" hint="Only if there’s a loan on it. Leave blank if there’s no loan." value={loanAnswer(v) === 'yes' ? v.loan : null} onChange={value => setVehicle(v.id, value && value > 0 ? { loan: value, has_loan: 'yes' } : { ...noLoan })} />
      </Card>)}
      {vehicles.length > 0 && <AddMore onClick={() => change({ vehicles: [...vehicles, newVehicle()] })}>Add another vehicle</AddMore>}
      {accounts.map((x, i) => <Card key={x.id} title={`Bank account ${i + 1}`} onRemove={() => setAccounts(accounts.filter(y => y.id !== x.id))}>
        <Text id={`account-institution-${x.id}`} label="Bank or institution" autoComplete="off" placeholder="e.g. Commonwealth Bank" value={x.institution} onChange={v => setAccounts(update(accounts, x.id, { institution: v }))} />
        <Money id={`account-balance-${x.id}`} label="Balance" value={x.balance} onChange={v => setAccounts(update(accounts, x.id, { balance: v }))} />
        <CheckRow field={`account-wages-${x.id}`} checked={x.wages === true} onChange={on => setAccounts(update(accounts, x.id, { wages: on }))}>My wages are paid into this account</CheckRow>
      </Card>)}
      {accounts.length > 0 && <AddMore onClick={() => setAccounts([...accounts, { id: newId(), institution: '', balance: null }])}>Add another bank account</AddMore>}
      {assetOn.super && <><Text id="super-fund" label="Super fund" hint="Type “Not sure” if you don’t know it." autoComplete="off" placeholder="e.g. AustralianSuper" value={a.super_fund} onChange={v => change({ super_fund: v })} />
        <Money id="super-balance" label="Superannuation balance" hint="Total across your super funds." value={a.super_balance} onChange={v => change({ super_balance: v })} /></>}
      {shares.map((x, i) => <Card key={x.id} title={`Shares / investments ${i + 1}`} onRemove={() => change({ shares: shares.filter(y => y.id !== x.id) })}>
        <Text id={`share-description-${x.id}`} label="What is it? (optional)" autoComplete="off" placeholder="e.g. CommSec shares, managed fund" value={x.description} onChange={v => change({ shares: update(shares, x.id, { description: v }) })} />
        <Money id={`share-value-${x.id}`} label="Estimated value" value={x.value} onChange={v => change({ shares: update(shares, x.id, { value: v }) })} />
      </Card>)}
      {shares.length > 0 && <AddMore onClick={() => change({ shares: [...shares, { id: newId(), description: '', value: null }] })}>Add more shares / investments</AddMore>}
      {assetOn.contents && <Money id="home-contents" label="Home contents — estimated value" hint="Furniture, appliances and belongings. A rough figure is fine." value={a.home_contents} onChange={v => change({ home_contents: v })} />}
      {others.map((x, i) => <Card key={x.id} title={`Other asset ${i + 1}`} onRemove={() => change({ other_assets: others.filter(y => y.id !== x.id) })}>
        <Text id={`other-description-${x.id}`} label="What is it?" autoComplete="off" placeholder="e.g. boat, jewellery, business" value={x.description} onChange={v => change({ other_assets: update(others, x.id, { description: v }) })} />
        <Money id={`other-value-${x.id}`} label="Estimated value" value={x.value} onChange={v => change({ other_assets: update(others, x.id, { value: v }) })} />
      </Card>)}
      {others.length > 0 && <AddMore onClick={() => change({ other_assets: [...others, { id: newId(), description: '', value: null }] })}>Add another asset</AddMore>}

      <h2 className="text-lg font-semibold pt-4">What you owe</h2>
      <div className="space-y-4" role="group" aria-label="Liability types">
        {groups.map(([name, types]) => <div key={name} className="space-y-2"><p className={groupLabel}>{name}</p><div className="flex flex-wrap gap-2">{types.map(([key, label]) => <Bubble key={key} label={label} selected={debtOn(key)} onClick={() => toggleDebt(key, label)} />)}</div></div>)}
        <div className="space-y-2"><p className={groupLabel}>Loans & maintenance</p><div className="flex flex-wrap gap-2">{singles.map(([key, label]) => <Bubble key={key} label={label} selected={debtOn(key)} onClick={() => toggleDebt(key, label)} />)}</div></div>
      </div>
      {assetLoans(a).map(loan => <div key={loan.id} data-testid="linked-loan" className="rounded-xl border border-border bg-card p-5 space-y-1 text-sm">
        <div className="flex justify-between gap-4"><p className="font-medium">{[loan.kind, loan.lender].filter(Boolean).join(' · ')}</p><p className="font-medium tabular-nums shrink-0">{money(loan.balance)}</p></div>
        <p className="text-muted-foreground break-words">Linked to {loan.linkedTo}{loan.repayment !== null ? ` · ${money(loan.repayment)} a month` : ''}</p>
        <p className="text-xs text-muted-foreground">Already counted — change it on the {loan.asset} above.</p>
      </div>)}
      {allTypes.map(([type, label]) => { const list = ofType(type); if (!list.length) return null; const kind = liabilityKind(type);
        return <div key={type} className="space-y-3">{list.map((l, i) => <Card key={l.id} title={list.length > 1 ? `${label} ${i + 1}` : label} onRemove={() => change({ liabilities: debts.filter(x => x.id !== l.id) })}>
          <Text id={`debt-lender-${l.id}`} label={kind === 'card' ? 'Card provider' : kind === 'payment' ? 'Who it’s paid to' : 'Lender / institution'} autoComplete="off" value={l.lender} onChange={v => setDebt(l.id, { lender: v })} />
          {kind === 'card' && <Money id={`debt-limit-${l.id}`} label="Card limit" value={l.limit} onChange={v => setDebt(l.id, { limit: v })} />}
          {kind !== 'payment' && <Money id={`debt-balance-${l.id}`} label={kind === 'card' ? 'Balance owing' : 'Estimated balance'} value={l.balance} onChange={v => setDebt(l.id, { balance: v })} />}
          {kind !== 'card' && <Money id={`debt-repayment-${l.id}`} label={kind === 'payment' ? 'Monthly amount' : 'Monthly repayment (if any)'} value={l.repayment} onChange={v => setDebt(l.id, { repayment: v })} />}
        </Card>)}{type !== 'car_loan' && <AddMore onClick={() => { const added = newDebt(type); change({ liabilities: [...debts, added] }); showField(`debt-lender-${added.id}`); }}>Add another {label}</AddMore>}</div>; })}
      <div className="pt-4 space-y-4"><h2 className="text-lg font-semibold">Your statement of position</h2><PositionStatement answers={a} ids /></div>
    </div></>;
}

export function ReviewStep({ answers: a, today, onEdit, flag }: StepProps & { onEdit: (step: number) => void; flag?: ReactNode }) {
  return <><Heading eyebrow="Review & submit" title="Check your answers." hint="Tap Edit to change anything. When everything looks right, press Submit fact find below." />
    <FactFindSummary answers={a} onEdit={onEdit} flag={flag} />
    <div className="border-t border-border pt-6 space-y-2 text-sm" data-testid="submit-note">
      <p className="font-medium">Ready to submit?</p>
      <p className="text-muted-foreground leading-6">Once you submit, your answers are locked and sent to your broker for review. There is nothing to sign and nothing to upload — if any documents are needed, your broker will ask for them separately.</p>
      <div className="flex justify-between pt-2"><span className="text-muted-foreground">Date</span><span className="font-medium">{today.split('-').reverse().join('/')}</span></div>
    </div></>;
}
