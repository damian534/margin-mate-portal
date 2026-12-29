import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, ShieldCheck, Loader2, LockKeyhole, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { factFindCall, type FactFindAnswers, type FactFindError, type FactFindTeam } from '@/lib/factFindApi';
import { CONSENT_VERSION, consentIntro, consentProblems, consentText } from '../../supabase/functions/_shared/factFindRules';
import { LAST_STEP, STEP_TITLES, firstIncompleteStep, jointProblems, partnerFields, stepIssues, sydneyToday } from '../../supabase/functions/_shared/factFindAnswers';
import { AboutStep, AddressStep, CheckRow, DependantsStep, EmploymentStep, InvalidFields, PositionStep, ReviewStep } from '@/components/standalone-fact-find/FactFindSteps';
import { Pipeline } from '@/components/standalone-fact-find/FactFindLook';
import { EMPTY_DOCS, FactFindDocuments } from '@/components/standalone-fact-find/FactFindDocuments';
import { JointStep, PartnerFlag, SharedPosition, TeamStatus } from '@/components/standalone-fact-find/FactFindJoint';
import type { DocState } from '../../supabase/functions/_shared/factFindDocuments';

/** When the applicant finished. `name` is only set on fact finds completed while they still ended with a signature. */
type Signed = { name: string | null; at: string };
/** Something the client still has to do; `field` is the control to highlight and scroll to. */
type Problem = { field?: string; text: string };
// The test preview keeps the main applicant and their co-applicant in this browser tab only.
const PRIMARY_KEY = 'fact-find-preview'; const PARTNER_KEY = 'fact-find-preview-partner';
const read = (key: string) => { try { return JSON.parse(sessionStorage.getItem(key) ?? 'null'); } catch { return null; } };
const merge = (key: string, patch: Record<string, unknown>) => sessionStorage.setItem(key, JSON.stringify({ ...(read(key) ?? {}), ...patch }));
const fullName = (a?: FactFindAnswers) => `${a?.first_name ?? ''} ${a?.last_name ?? ''}`.trim();
const position = (name: string, a: FactFindAnswers = {}) => ({ name, properties: a.properties ?? [], super_balance: a.super_balance ?? null, savings: a.savings ?? null, vehicles: a.vehicles ?? [], liabilities: a.liabilities ?? [], accounts: a.accounts, insurances: a.insurances ?? [], shares: a.shares ?? [], home_contents: a.home_contents ?? null, other_assets: a.other_assets ?? [] });
const NO_TEAM: FactFindTeam = { primary: true, team: [], shared: [], partner: null, entered_by: null };
function demoTeam(asPartner: boolean): FactFindTeam {
  const main = read(PRIMARY_KEY); const co = read(PARTNER_KEY); const mainName = fullName(main?.answers) || 'Main applicant';
  const team = [{ name: mainName, primary: true, self: !asPartner, signed_at: main?.signed?.at ?? null, awaiting_review: false }];
  if (co) team.push({ name: co.name, primary: false, self: asPartner, signed_at: co.signed?.at ?? null, awaiting_review: !co.signed && !!co.entered });
  const started = !!co && (!!co.consented || !!co.signed); const editable = !!co && co.mode === 'enter' && !started;
  return {
    primary: !asPartner, team, shared: asPartner ? [position(mainName, main?.answers)] : co ? [position(co.name, co.answers)] : [],
    partner: !asPartner && co ? { id: 'demo', name: co.name, email: co.email, phone: co.phone, mode: co.mode, editable, started, signed: !!co.signed, revision: 0, answers: editable ? partnerFields(co.answers ?? {}) : null } : null,
    entered_by: asPartner && co?.entered ? mainName : null,
  };
}

// Screens in order. Each belongs to one saved step; the co-applicant screens appear only when they apply.
/** The journey shown in the pipeline pills: consent first, a review and Submit last. No signature and no documents step. */
export const JOURNEY = ['Consent', 'About you', 'Address', 'Income', 'Dependants', 'Position', 'Review'] as const;
const journeyStage = (screen: string) => screen === 'privacy' ? 0 : screen === 'about' || screen === 'joint' ? 1 : screen === 'address' ? 2 : screen === 'employment' ? 3 : screen === 'position' ? 5 : screen === 'review' ? 6 : 4;
const SCREEN_STEP: Record<string, number> = { privacy: 0, about: 1, joint: 1, address: 2, employment: 3, dependants: 4, p_about: 4, p_address: 4, p_employment: 4, p_dependants: 4, position: 5, review: 6 };
const EDIT_SCREEN: Record<number, string> = { 1: 'about', 2: 'address', 3: 'employment', 4: 'dependants', 5: 'position' };
const screensFor = (team: FactFindTeam, answers: FactFindAnswers) => ['privacy', 'about', ...(team.primary ? ['joint'] : []), 'address', 'employment', 'dependants', ...(team.primary && answers.joint === 'enter' && team.partner?.editable ? ['p_about', 'p_address', 'p_employment', 'p_dependants'] : []), 'position', 'review'];

export default function FactFindClient() {
  const { token } = useParams(); const asPartner = token === 'preview-partner'; const demo = token === 'preview' || asPartner; const KEY = asPartner ? PARTNER_KEY : PRIMARY_KEY;
  const [answers, setAnswers] = useState<FactFindAnswers>({}); const [screen, setScreen] = useState('privacy'); const step = SCREEN_STEP[screen];
  const [business, setBusiness] = useState('Margin Finance'); const [consentVersion, setConsentVersion] = useState(CONSENT_VERSION);
  const [consented, setConsented] = useState(false); const [loading, setLoading] = useState(true);
  const [signed, setSigned] = useState<Signed | null>(null); const [docs, setDocs] = useState<DocState>(EMPTY_DOCS); const [problems, setProblems] = useState<Problem[]>([]); const [backToReview, setBackToReview] = useState(false);
  const [team, setTeam] = useState<FactFindTeam>(NO_TEAM); const [partnerAnswers, setPartnerAnswers] = useState<FactFindAnswers>({});
  const [error, setError] = useState(''); const [saveError, setSaveError] = useState(''); const [saved, setSaved] = useState(false); const [busy, setBusy] = useState(false);
  const revision = useRef(0); const latest = useRef({ answers, step }); const queue = useRef<Promise<void>>(Promise.resolve()); const timer = useRef<ReturnType<typeof setTimeout>>(); const saveRef = useRef<() => Promise<void>>();
  const partnerRevision = useRef(0); const partnerLatest = useRef<FactFindAnswers>({}); const partnerTimer = useRef<ReturnType<typeof setTimeout>>(); const partnerSaveRef = useRef<() => Promise<void>>();
  const today = sydneyToday();
  // The co-applicant choice is saved by its own call; Continue waits for it rather than racing it.
  const jointWork = useRef<Promise<unknown>>(Promise.resolve()); const partnerRef = useRef<FactFindTeam['partner']>(null);
  const applyTeam = (next: FactFindTeam) => { partnerRef.current = next.partner ?? null; setTeam({ primary: next.primary, team: next.team ?? [], shared: next.shared ?? [], partner: next.partner ?? null, entered_by: next.entered_by ?? null }); partnerLatest.current = next.partner?.answers ?? {}; setPartnerAnswers(partnerLatest.current); partnerRevision.current = next.partner?.revision ?? 0; };
  // Flush a pending auto-save when the client switches apps or closes the tab.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState !== 'hidden') return;
      if (timer.current) { clearTimeout(timer.current); timer.current = undefined; void saveRef.current?.(); }
      if (partnerTimer.current) { clearTimeout(partnerTimer.current); partnerTimer.current = undefined; void partnerSaveRef.current?.(); }
    };
    document.addEventListener('visibilitychange', flush);
    return () => document.removeEventListener('visibilitychange', flush);
  }, []);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        let loaded: FactFindAnswers; let savedStep: number; let agreed: boolean; let people: FactFindTeam;
        if (demo) {
          const draft = read(KEY);
          if (asPartner && !draft) throw new Error('Open the main test link first and add a co-applicant there.');
          if (!active) return;
          loaded = draft?.answers ?? {}; savedStep = Math.min(LAST_STEP, Math.max(0, Number(draft?.step) || 0)); agreed = asPartner ? !!draft?.consented : savedStep > 0; people = demoTeam(asPartner);
          setSigned(draft?.signed ?? null); setDocs(draft?.documents ?? EMPTY_DOCS);
        } else {
          const data = await factFindCall({ action: 'load', token }); if (!active) return;
          loaded = data.applicant.answers; savedStep = data.applicant.current_step; agreed = !!data.consent; people = data; revision.current = data.applicant.revision;
          if (data.business) setBusiness(data.business); if (data.consent_version) setConsentVersion(data.consent_version); setSigned(data.signed ?? null); setDocs(data.documents ?? EMPTY_DOCS);
        }
        applyTeam(people); setAnswers(loaded); setConsented(agreed);
        // Resume on the exact screen they left, or the first screen of their saved step.
        const list = screensFor(people, loaded);
        const start = !agreed ? 'privacy' : savedStep === 0 ? 'about' : loaded.screen && list.includes(loaded.screen) && SCREEN_STEP[loaded.screen] === savedStep ? loaded.screen : list.find(name => SCREEN_STEP[name] === savedStep) ?? 'privacy';
        setScreen(start); latest.current = { answers: loaded, step: SCREEN_STEP[start] };
        setSaved(true);
      } catch (e) { if (active) setError((e as Error).message); }
      finally { if (active) setLoading(false); }
    }; void load();
    return () => { active = false; if (timer.current) clearTimeout(timer.current); if (partnerTimer.current) clearTimeout(partnerTimer.current); };
  }, [token, demo, asPartner, KEY]);
  const save = (snapshot = latest.current) => {
    setSaved(false); setSaveError('');
    const work = queue.current.catch(() => {}).then(async () => {
      if (demo) merge(KEY, snapshot);
      else {
        const send = () => factFindCall({ action: 'save', token, revision: revision.current, answers: snapshot.answers, step: snapshot.step });
        let data;
        try { data = await send(); }
        catch (e) {
          // A save whose reply never arrived may still have landed, leaving this screen one revision behind.
          // Pick up the current revision and send the answers once more instead of leaving the client stuck.
          if (![0, 408, 409].includes((e as FactFindError).status)) throw e;
          const fresh = await factFindCall({ action: 'load', token });
          if (fresh.signed) { setSigned(fresh.signed); setDocs(fresh.documents ?? EMPTY_DOCS); return; }
          revision.current = fresh.applicant.revision; data = await send();
        }
        revision.current = data.revision;
      }
      if (latest.current === snapshot) setSaved(true);
    });
    queue.current = work;
    work.catch(e => setSaveError((e as Error).message));
    return work;
  };
  saveRef.current = save;
  const change = (patch: Partial<FactFindAnswers>) => {
    const next = { ...latest.current.answers, ...patch }; setAnswers(next); latest.current = { answers: next, step };
    setSaved(false); setProblems([]); if (timer.current) clearTimeout(timer.current);
    // A tick is saved straight away; typing waits for a short pause.
    const now = 'privacy' in patch || 'declaration' in patch;
    timer.current = setTimeout(() => { timer.current = undefined; void save(); }, now ? 0 : 400);
  };
  // Details the main applicant enters for their co-applicant are saved to that person's own fact find, never submitted here.
  const savePartner = () => {
    setSaved(false); setSaveError('');
    const work = queue.current.catch(() => {}).then(async () => {
      const snapshot = partnerLatest.current;
      if (demo) merge(PARTNER_KEY, { answers: { ...(read(PARTNER_KEY)?.answers ?? {}), ...snapshot }, entered: true });
      else { const data = await factFindCall({ action: 'partner_save', token, revision: partnerRevision.current, answers: partnerFields(snapshot) }); partnerRevision.current = data.revision; }
      if (partnerLatest.current === snapshot) setSaved(true);
    });
    queue.current = work;
    work.catch(e => setSaveError((e as Error).message));
    return work;
  };
  partnerSaveRef.current = savePartner;
  const changePartner = (patch: Partial<FactFindAnswers>) => {
    partnerLatest.current = { ...partnerLatest.current, ...patch }; setPartnerAnswers(partnerLatest.current);
    setSaved(false); if (partnerTimer.current) clearTimeout(partnerTimer.current);
    partnerTimer.current = setTimeout(() => { partnerTimer.current = undefined; void savePartner(); }, 500);
  };
  // With co-applicants, the messages about the four mandatory position categories say whose answer is missing.
  const who = () => ({ primary: team.primary, name: team.team.length > 1 ? (latest.current.answers.first_name?.trim() || team.team.find(member => member.self)?.name.trim().split(' ')[0] || undefined) : undefined });
  const screens = screensFor(team, answers); const index = Math.max(0, screens.indexOf(screen));
  const problemsFor = (name: string): Problem[] => {
    const current = latest.current.answers;
    if (name === 'privacy') return consented ? [] : consentProblems(current);
    if (name === 'joint') return [...jointProblems(current).map(text => ({ field: 'joint', text })), ...(current.joint && current.joint !== 'none' && !partnerRef.current ? [{ field: 'co-name', text: 'Add their details and create their link.' }] : [])];
    if (name.startsWith('p_')) return []; // a partner's details are checked when that person reviews them
    return stepIssues(SCREEN_STEP[name], current, today, who());
  };
  /** Says what is missing, outlines those controls and brings the first one into view, clear of the footer. */
  const reveal = (list: Problem[]) => {
    setProblems(list); const field = list.find(problem => problem.field)?.field;
    requestAnimationFrame(() => {
      const target = (field && (document.getElementById(field) ?? document.querySelector(`[data-field="${CSS.escape(field)}"]`))) || document.querySelector('[data-testid="problems"]');
      target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  };
  const go = async (target: string) => {
    const forward = screens.indexOf(target) > index;
    setBusy(true); await jointWork.current;
    if (forward) { const missing = problemsFor(screen); if (missing.length) { setBusy(false); reveal(missing); return; } }
    setProblems([]); if (timer.current) { clearTimeout(timer.current); timer.current = undefined; }
    const previous = latest.current;
    try {
      if (screen === 'privacy' && forward && !consented) {
        if (demo) merge(KEY, { consented: true }); else await factFindCall({ action: 'consent', token, answers: latest.current.answers, version: consentVersion });
        setConsented(true);
      }
      if (partnerTimer.current) { clearTimeout(partnerTimer.current); partnerTimer.current = undefined; await savePartner(); }
      const snapshot = { answers: { ...latest.current.answers, screen: target }, step: SCREEN_STEP[target] }; latest.current = snapshot;
      await save(snapshot); setAnswers(snapshot.answers); setScreen(target); if (target === 'review') setBackToReview(false); window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { latest.current = previous; setSaveError((e as Error).message); } finally { setBusy(false); }
  };
  const chooseJoint = (choice: string, who?: { name: string; email: string; phone: string }) => {
    const work = saveJoint(choice, who); jointWork.current = work.catch(() => {}); return work;
  };
  const saveJoint = async (choice: string, who?: { name: string; email: string; phone: string }) => {
    let link: string | null = null;
    if (demo) {
      if (choice === 'none') sessionStorage.removeItem(PARTNER_KEY);
      else if (who) {
        const existing = read(PARTNER_KEY);
        merge(PARTNER_KEY, { ...who, mode: choice, step: existing?.step ?? 0, answers: { ...(existing?.answers ?? {}), first_name: who.name.split(' ')[0] ?? '', last_name: who.name.split(' ').slice(1).join(' '), email: who.email, phone: who.phone } });
        link = `${window.location.origin}/fact-find/preview-partner`;
      }
      applyTeam(demoTeam(false));
    } else {
      const data = await factFindCall({ action: 'joint', token, choice, ...(who ?? {}) }); applyTeam(data);
      link = data.link ? `${window.location.origin}/fact-find/${data.link}` : null;
    }
    change({ joint: choice });
    return link;
  };
  const partnerLink = async () => demo ? `${window.location.origin}/fact-find/preview-partner` : `${window.location.origin}/fact-find/${(await factFindCall({ action: 'partner_link', token })).link}`;
  const submit = async () => {
    // Each person submits only their own answers; a co-applicant's fact find is submitted from their own link.
    const current = latest.current.answers; const incomplete = firstIncompleteStep(current, today, who());
    // The message names exactly what is missing (for the position step: which of the four categories), not only the section.
    if (incomplete !== null) { reveal(incomplete === LAST_STEP ? stepIssues(LAST_STEP, current, today) : stepIssues(incomplete, current, today, who()).map(issue => ({ text: `“${STEP_TITLES[incomplete]}” still needs an answer — tap Edit on that section. ${issue.text}` }))); return; }
    setBusy(true); setProblems([]); if (timer.current) { clearTimeout(timer.current); timer.current = undefined; }
    try {
      await save();
      if (demo) {
        const result = { name: null, at: new Date().toISOString() };
        merge(KEY, { signed: result }); applyTeam(demoTeam(asPartner)); setSigned(result);
      } else {
        const data = await factFindCall({ action: 'submit', token, revision: revision.current, answers: latest.current.answers, position_required: true, rules: 3 });
        if (data.team) setTeam(current => ({ ...current, team: data.team })); setDocs(data.documents ?? EMPTY_DOCS); setSigned(data.signed);
      }
      setSaved(true); window.scrollTo({ top: 0 });
    } catch (e) { setSaveError((e as Error).message); } finally { setBusy(false); }
  };
  const edit = (target: number) => { setBackToReview(true); void go(EDIT_SCREEN[target] ?? 'about'); };
  const restartDemo = () => { sessionStorage.removeItem(PRIMARY_KEY); sessionStorage.removeItem(PARTNER_KEY); window.location.assign('/fact-find/preview'); };

  // A document request email opens this page on the documents (#documents); otherwise the fact find shows first.
  const [showDocs, setShowDocs] = useState(() => typeof window !== 'undefined' && window.location.hash === '#documents');
  const asked = !demo && Array.isArray(docs.request?.items) && docs.request.items.length > 0;
  const invalid = useMemo(() => new Set(problems.flatMap(problem => problem.field ? [problem.field] : [])), [problems]);
  if (loading) return <main className="ff-paper min-h-dvh grid place-items-center"><Loader2 className="w-6 h-6 animate-spin text-primary" aria-label="Loading fact find" /></main>;
  if (error) return <main className="ff-paper min-h-dvh grid place-items-center p-6"><div className="max-w-sm text-center space-y-4"><LockKeyhole className="w-9 h-9 mx-auto text-muted-foreground"/><h1 className="text-2xl font-semibold">Unable to open your fact find</h1><p className="text-muted-foreground">{error}</p></div></main>;
  // Documents the broker asked for before the fact find is finished: the client can add them now and come back to the fact find.
  if (!signed && asked && showDocs) return <FactFindDocuments demo={demo} token={token} answers={answers} signed={null} business={business} initial={docs} team={team.team} onRestartDemo={restartDemo} onBack={() => { setShowDocs(false); window.scrollTo({ top: 0 }); }} onDemoChange={next => merge(KEY, { documents: next })} />;
  // Once submitted, the same link shows the confirmation — and later, only if the broker asks, the requested documents.
  if (signed) return <FactFindDocuments demo={demo} token={token} answers={answers} signed={signed} business={business} initial={docs} team={team.team} onRestartDemo={restartDemo}
    onPartnerLink={team.primary && team.partner && !team.partner.signed ? partnerLink : undefined} onDemoChange={next => merge(KEY, { documents: next })} />;

  const stepProps = { answers, change, today };
  // Real clients are checked by their personal link; the test preview by the broker's sign-in.
  const more = problems.length - 1;
  const partnerFirst = team.partner?.name.trim().split(' ')[0] || 'your co-applicant';
  const partnerProps = { answers: partnerAnswers, change: changePartner, today, forName: partnerFirst };
  const reviewFlag = team.entered_by ? <PartnerFlag by={team.entered_by} /> : undefined;
  return <InvalidFields.Provider value={invalid}><main className="ff-paper min-h-dvh font-[Poppins,sans-serif] pb-56">
    <header className="max-w-xl mx-auto px-6 pt-5 space-y-4">
      <div className="flex items-center justify-between h-11"><Button variant="ghost" size="icon" className="h-11 w-11" aria-label="Back" disabled={index === 0 || busy} onClick={() => void go(screens[index - 1])}><ArrowLeft className="w-5 h-5"/></Button><span className="ff-head text-sm font-bold tracking-wide uppercase">Fact Find</span><span className="w-11 text-right text-xs text-muted-foreground">{index + 1} / {screens.length}</span></div>
      <Pipeline stages={JOURNEY} current={journeyStage(screen)} label="Your progress" />
      {asked && <button type="button" data-testid="documents-requested-banner" className="w-full rounded-xl border border-primary/40 bg-primary/5 p-4 text-left text-sm" onClick={() => { setShowDocs(true); window.scrollTo({ top: 0 }); }}><span className="font-medium">{business} has asked for some documents.</span> You can add them now, before finishing your fact find. <span className="font-semibold text-primary underline underline-offset-4">Upload documents</span></button>}
      <div className="flex justify-between gap-3 text-xs text-muted-foreground"><span>{demo ? `Test preview${asPartner ? ' · co-applicant' : ''} · nothing is saved to a client` : business}</span><span role="status" className="flex gap-1 items-center shrink-0">{saveError ? 'Not saved' : saved ? <><Check className="w-3 h-3"/>Saved</> : 'Saving…'}</span></div>
    </header>
    <section className="max-w-xl mx-auto px-6 pt-6 sm:pt-16 space-y-8">
      {screen.startsWith('p_') && <div className="rounded-xl bg-warning/5 border border-warning/30 p-4 space-y-2 text-sm" data-testid="partner-entry-banner"><p className="font-medium">You’re entering {team.partner?.name}’s details.</p><PartnerFlag /><p className="text-muted-foreground">{partnerFirst} will see all of this on their own link, can correct it, and must submit it personally. You can’t submit it for them.</p></div>}
      {team.entered_by && ['about', 'address', 'employment', 'dependants'].includes(screen) && <div className="space-y-2 text-sm"><PartnerFlag by={team.entered_by} /><p className="text-muted-foreground">Please check every answer on this screen and correct anything that isn’t right.</p></div>}
      {screen === 'privacy' ? <>
        {/* Phones skip the icon so the consent box is on screen without scrolling. */}
        <div className="hidden sm:inline-flex bg-primary/10 text-primary p-3 rounded-lg"><ShieldCheck className="w-7 h-7"/></div>
        <div className="space-y-3"><p className="ff-eyebrow !text-primary">Before we begin</p><h1 className="text-3xl font-semibold leading-tight">Your information.<br/>Your permission.</h1><p className="text-sm text-muted-foreground leading-7">{consentIntro(business)}</p></div>
        <CheckRow field="privacy" checked={consented || (answers.privacy ?? false)} disabled={consented} onChange={v => change({ privacy: v })}>{consentText(business)}</CheckRow>
        <div className="space-y-2"><Label htmlFor="typed_name" className={invalid.has('typed_name') ? 'text-destructive' : ''}>Your full name</Label><Input id="typed_name" autoComplete="name" placeholder="Type your full name" aria-invalid={invalid.has('typed_name') || undefined} className={`h-14 text-base ${invalid.has('typed_name') ? 'border-destructive bg-destructive/5' : ''}`} maxLength={200} value={answers.typed_name ?? ''} disabled={consented} onChange={e => change({ typed_name: e.target.value })}/></div>
      </> : screen === 'about' ? <AboutStep {...stepProps} />
        : screen === 'joint' ? <JointStep choice={answers.joint} partner={team.partner} demo={demo} busy={busy} onChoose={chooseJoint} onLink={partnerLink} />
        : screen === 'address' ? <AddressStep {...stepProps} />
        : screen === 'employment' ? <EmploymentStep {...stepProps} />
        : screen === 'dependants' ? <DependantsStep {...stepProps} />
        : screen === 'p_about' ? <AboutStep {...partnerProps} />
        : screen === 'p_address' ? <AddressStep {...partnerProps} />
        : screen === 'p_employment' ? <EmploymentStep {...partnerProps} />
        : screen === 'p_dependants' ? <DependantsStep {...partnerProps} />
        : screen === 'position' ? <><SharedPosition shared={team.shared} own={answers} /><PositionStep {...stepProps} shared={team.shared} /></>
        : <><ReviewStep {...stepProps} onEdit={edit} flag={reviewFlag} />
          {team.primary && team.partner && !team.partner.signed && <div className="rounded-xl border border-border bg-card p-4 space-y-2 text-sm" data-testid="partner-pending"><p className="font-medium">{team.partner.name} — {team.partner.mode === 'enter' ? 'awaiting partner review' : 'submits separately'}</p><p className="text-muted-foreground">You’re submitting your own answers only. {partnerFirst} must open their own link, {team.partner.mode === 'enter' ? 'review what you entered, ' : ''}and submit it personally before your application counts as complete.</p></div>}
          <TeamStatus team={team.team} /></>}
      {problems.length > 1 && <div data-testid="problems" className="rounded-lg bg-destructive/5 border border-destructive/20 p-4 text-sm text-destructive space-y-1"><p className="font-medium">Still to finish on this screen:</p><ul className="list-disc pl-5 space-y-1">{problems.map(problem => <li key={problem.text}>{problem.text}</li>)}</ul></div>}
    </section>
    <footer className="fixed bottom-0 inset-x-0 bg-card border-t border-border"><div className="max-w-xl mx-auto px-6 pt-4 pb-[max(20px,env(safe-area-inset-bottom))]">
      {/* What is missing sits directly above the button, so it can never be hidden behind this footer. */}
      {problems.length > 0 && <p role="alert" data-testid="missing" className="mb-3 text-sm font-medium text-destructive">{problems[0].text}{more > 0 ? ` (and ${more} more${screen === 'review' ? '' : ' — highlighted in red'})` : ''}</p>}
      {saveError && <div role="alert" className="mb-3 flex items-center justify-between gap-3 text-sm text-destructive"><p>{saveError}</p><Button variant="outline" size="sm" className="h-11 shrink-0" disabled={busy} onClick={() => void (screen.startsWith('p_') ? savePartner() : save())}>Try again</Button></div>}
      {screen === 'review'
        ? <Button className="w-full h-14 text-base gap-2" disabled={busy} data-testid="submit-fact-find" onClick={() => void submit()}>{busy ? <Loader2 className="w-5 h-5 animate-spin"/> : <><Send className="w-4 h-4"/>Submit fact find</>}</Button>
        : <Button className="w-full h-14 text-base gap-2" disabled={busy} onClick={() => void go(backToReview && screen !== 'privacy' ? 'review' : screens[index + 1])}>{busy ? <Loader2 className="w-5 h-5 animate-spin"/> : backToReview && screen !== 'privacy' ? <>Back to review<ArrowRight className="w-4 h-4"/></> : <>Continue<ArrowRight className="w-4 h-4"/></>}</Button>}
    </div></footer>
  </main></InvalidFields.Provider>;
}
