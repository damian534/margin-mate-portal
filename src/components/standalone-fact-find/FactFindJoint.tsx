import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, Loader2, UserRoundCheck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { FactFindPartner, FactFindShared, FactFindTeamMember } from '@/lib/factFindApi';
import { JOINT, LIABILITY_TYPES, PARTNER_FLAG, bankAccounts, combinedTotals, labelOf, liabilityType, vehicleOwing, type FactFindAnswers } from '../../../supabase/functions/_shared/factFindAnswers';
import { Heading } from './FactFindSteps';
import { money } from './FactFindSummary';

const HINTS: Record<string, string> = { none: 'I’m the only person on this application.', link: 'They fill in and submit their own details.', enter: 'You fill in their details. They still check everything and submit it personally.' };
const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } };

/** Amber marker for anything one applicant entered on behalf of another. */
export const PartnerFlag = ({ by }: { by?: string | null }) => <p data-testid="partner-flag" className="inline-flex items-center gap-1.5 rounded-full bg-warning/10 text-warning text-xs font-medium px-2.5 py-1"><UserRoundCheck className="w-3.5 h-3.5 shrink-0" />{PARTNER_FLAG}{by ? ` · entered by ${by}` : ''}</p>;

/** "1 of 2 applicants completed" with who is still outstanding. */
export function TeamStatus({ team }: { team: FactFindTeamMember[] }) {
  if (team.length < 2) return null;
  const signed = team.filter(member => member.signed_at).length;
  return <div className="rounded-xl border border-border bg-card p-4 space-y-2 text-sm" data-testid="team-status">
    <p className="font-medium flex items-center gap-2"><Users className="w-4 h-4 text-muted-foreground" />{signed === team.length ? `All ${team.length} applicants have completed — fact find complete` : `${signed} of ${team.length} applicants completed — not complete yet`}</p>
    <ul className="space-y-1">{team.map(member => <li key={member.name + member.primary} className="flex justify-between gap-3"><span className="min-w-0 break-words">{member.name}{member.self ? ' (you)' : ''}</span><span className={member.signed_at ? 'text-success shrink-0' : 'text-muted-foreground shrink-0 text-right'}>{member.signed_at ? 'Completed' : member.awaiting_review ? 'Awaiting their review' : 'Yet to finish'}</span></li>)}</ul>
  </div>;
}

/** "Is anyone applying with you?" — the main applicant adds a co-applicant and gets that person's own link. */
export function JointStep({ choice, partner, demo, busy, onChoose, onLink }: { choice?: string; partner: FactFindPartner | null; demo: boolean; busy: boolean; onChoose: (choice: string, who?: { name: string; email: string; phone: string }) => Promise<string | null>; onLink: () => Promise<string> }) {
  const [pick, setPick] = useState(choice ?? ''); const [name, setName] = useState(partner?.name ?? ''); const [email, setEmail] = useState(partner?.email ?? ''); const [phone, setPhone] = useState(partner?.phone ?? '');
  const [link, setLink] = useState(''); const [copied, setCopied] = useState(false); const [working, setWorking] = useState(false); const [problem, setProblem] = useState('');
  const locked = !!partner?.started;
  const run = async (work: () => Promise<string | null>) => { setWorking(true); setProblem(''); setCopied(false); try { const url = await work(); if (url) { setLink(url); setCopied(await copy(url)); } else setLink(''); } catch (e) { setProblem((e as Error).message); } finally { setWorking(false); } };
  const select = (value: string) => { setPick(value); setProblem(''); if (value === 'none') void run(() => onChoose('none')); };
  const submit = () => {
    if (name.trim().length < 2) return setProblem('Enter their full name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setProblem('Enter their email address.');
    if (phone.replace(/\D/g, '').length < 8) return setProblem('Enter their mobile number.');
    void run(() => onChoose(pick, { name: name.trim(), email: email.trim(), phone: phone.trim() }));
  };
  const first = (partner?.name || name).trim().split(' ')[0] || 'them';
  return <><Heading eyebrow="Applying together" title="Is anyone applying with you?" hint="For example a partner or spouse who will also be on the loan." />
    <div className="space-y-3" role="radiogroup" aria-label="Is anyone applying with you?" data-field="joint">{JOINT.map(([key, label]) => <button key={key} type="button" role="radio" aria-checked={pick === key} disabled={busy || working} onClick={() => select(key)} className={`w-full min-h-16 px-5 py-3 rounded-xl border text-left transition-colors disabled:opacity-60 flex items-center justify-between gap-3 ${pick === key ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted'}`}><span><span className="block text-base font-medium">{label}</span><span className="block text-sm text-muted-foreground">{HINTS[key]}</span></span>{pick === key && <Check className="w-5 h-5 text-primary shrink-0" />}</button>)}</div>
    {(pick === 'link' || pick === 'enter') && <div className="space-y-5">
      <div className="space-y-2"><Label htmlFor="co-name">Their full name</Label><Input id="co-name" className="h-14 text-base" maxLength={200} autoComplete="off" disabled={locked} value={name} onChange={e => setName(e.target.value)} /></div>
      <div className="space-y-2"><Label htmlFor="co-email">Their email</Label><Input id="co-email" type="email" inputMode="email" className="h-14 text-base" maxLength={254} autoComplete="off" disabled={locked} value={email} onChange={e => setEmail(e.target.value)} /></div>
      <div className="space-y-2"><Label htmlFor="co-phone">Their mobile</Label><Input id="co-phone" type="tel" inputMode="tel" className="h-14 text-base" maxLength={30} autoComplete="off" disabled={locked} value={phone} onChange={e => setPhone(e.target.value)} /></div>
      {locked && <p className="text-sm text-muted-foreground">{partner?.signed ? `${first} has completed their fact find.` : `${first} has started their own fact find, so only they can change their details now.`}</p>}
      <Button type="button" variant="outline" className="w-full h-14 text-base gap-2" disabled={busy || working || partner?.signed} onClick={() => locked ? void run(onLink) : submit()}>{working ? <Loader2 className="w-4 h-4 animate-spin" /> : <Copy className="w-4 h-4" />}{partner ? `Save and copy ${first}’s link` : 'Create their link'}</Button>
      {link && <div className="rounded-xl bg-success/5 border border-success/20 p-4 space-y-3" data-testid="partner-link">
        <p className="text-sm font-medium">{copied ? `${first}’s personal link is copied.` : `${first}’s personal link is ready.`} Send it to them — it’s theirs alone.</p>
        <div className="flex gap-2"><Input readOnly aria-label="Co-applicant personal link" className="h-12 text-sm" value={link} onFocus={e => e.target.select()} /><Button type="button" variant="outline" size="icon" className="h-12 w-12 shrink-0" aria-label="Copy link" onClick={() => void copy(link).then(setCopied)}><Copy className="w-4 h-4" /></Button></div>
        {demo && <Link to="/fact-find/preview-partner" className="inline-flex min-h-11 items-center text-sm text-primary underline underline-offset-4">Open their test link</Link>}
        <p className="text-sm text-muted-foreground leading-6">{pick === 'enter' ? `You’ll add ${first}’s details after your own. ${first} must still open this link, check everything, and submit it personally — you can’t submit it for them.` : `${first} completes and submits their own fact find. Your application is complete once you have both submitted.`}</p>
      </div>}
    </div>}
    {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
  </>;
}

/** What the other applicant(s) already listed, shown read-only so nothing is entered twice. */
export function SharedPosition({ shared, own }: { shared: FactFindShared[]; own: FactFindAnswers }) {
  const listed = shared.map(person => ({ person, lines: [
    ...(person.properties ?? []).map(p => `${p.address || 'Property'} — value ${money(p.value)}, loan ${money(p.loan)}`),
    person.super_balance ? `Super ${money(person.super_balance)}` : '',
    ...bankAccounts(person).map(x => `${x.institution || 'Bank account'} — ${money(x.balance)}${x.wages ? ' (wages account)' : ''}`),
    ...(person.insurances ?? []).map(x => `Home & contents insurance — ${(x.insured ?? null) !== null ? `Estimated value ${money(x.insured)}` : 'Added'}`),
    ...(person.shares ?? []).map(x => `${x.description || 'Shares / investments'} — ${money(x.value)}`),
    person.home_contents ? `Home contents ${money(person.home_contents)}` : '',
    ...(person.other_assets ?? []).map(x => `${x.description || 'Other asset'} — ${money(x.value)}`),
    ...(person.vehicles ?? []).map(v => `${v.description || 'Vehicle'} — ${money(v.value)}${vehicleOwing(v) !== null ? `, owing ${money(vehicleOwing(v))}` : ''}`),
    ...(person.liabilities ?? []).map(l => `${[labelOf(LIABILITY_TYPES, liabilityType(l.type)), l.lender].filter(Boolean).join(' · ') || 'Debt'} — ${money(l.balance)} owing`),
  ].filter(Boolean) })).filter(entry => entry.lines.length);
  if (!shared.length) return null;
  const totals = combinedTotals([own, ...shared]);
  return <div className="rounded-xl border border-border bg-card p-5 space-y-3 text-sm" data-testid="shared-position">
    <p className="font-medium">Shared with your co-applicant</p>
    {listed.length ? <>{listed.map(({ person, lines }) => <div key={person.name} className="space-y-1"><p className="text-muted-foreground">Already added by {person.name} — don’t add these again:</p><ul className="list-disc pl-5 space-y-1">{lines.map(line => <li key={line} className="break-words">{line}</li>)}</ul></div>)}<p className="text-muted-foreground">Only add what’s missing below, including anything in your name only.</p></>
      : <p className="text-muted-foreground">{shared.map(person => person.name).join(' and ')} hasn’t added any assets or debts yet. Add everything you know of, including joint items — they’ll see it and won’t need to repeat it.</p>}
    <div className="flex justify-between gap-4 border-t border-border pt-3"><span className="text-muted-foreground">Combined net position</span><span className="font-semibold">{money(totals.net)}</span></div>
  </div>;
}
