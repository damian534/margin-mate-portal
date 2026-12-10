import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, ShieldCheck, Loader2, LockKeyhole, PenLine } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { factFindCall, type FactFindAnswers, type FactFindLegal } from '@/lib/factFindApi';
import { privacyDraft, validConsent, creditText } from '../../supabase/functions/_shared/factFindRules';
import { LAST_STEP, STEP_TITLES, firstIncompleteStep, stepProblems, sydneyToday } from '../../supabase/functions/_shared/factFindAnswers';
import { AboutStep, AddressStep, DependantsStep, EmploymentStep, PositionStep, ReviewStep } from '@/components/standalone-fact-find/FactFindSteps';
import { FactFindSummary } from '@/components/standalone-fact-find/FactFindSummary';

type Signed = { name: string; at: string };
const DEMO_KEY = 'fact-find-preview';

export default function FactFindClient() {
  const { token } = useParams(); const demo = token === 'preview';
  const [answers, setAnswers] = useState<FactFindAnswers>({}); const [step, setStep] = useState(0);
  const [legal, setLegal] = useState<FactFindLegal | null>(null); const [ready, setReady] = useState(false);
  const [consented, setConsented] = useState(false); const [loading, setLoading] = useState(true);
  const [signed, setSigned] = useState<Signed | null>(null); const [problems, setProblems] = useState<string[]>([]); const [backToReview, setBackToReview] = useState(false);
  const [error, setError] = useState(''); const [saveError, setSaveError] = useState(''); const [saved, setSaved] = useState(false); const [busy, setBusy] = useState(false);
  const revision = useRef(0); const latest = useRef({ answers, step }); const queue = useRef<Promise<void>>(Promise.resolve()); const timer = useRef<ReturnType<typeof setTimeout>>(); const saveRef = useRef<() => Promise<void>>();
  const business = legal?.business_name || 'your broker'; const today = sydneyToday();
  // Flush a pending auto-save when the client switches apps or closes the tab.
  useEffect(() => {
    const flush = () => { if (document.visibilityState === 'hidden' && timer.current) { clearTimeout(timer.current); timer.current = undefined; void saveRef.current?.(); } };
    document.addEventListener('visibilitychange', flush);
    return () => document.removeEventListener('visibilitychange', flush);
  }, []);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        if (demo) {
          const cached = sessionStorage.getItem(DEMO_KEY); const draft = cached ? JSON.parse(cached) : null;
          if (!active) return;
          const start = Math.min(LAST_STEP, Math.max(0, Number(draft?.step) || 0));
          setAnswers(draft?.answers ?? {}); setStep(start); setConsented(start > 0); setSigned(draft?.signed ?? null);
          latest.current = { answers: draft?.answers ?? {}, step: start };
          setLegal({ business_name: 'Margin Finance', privacy_url: '', credit_guide_url: '', privacy_summary: privacyDraft, privacy_version: 'Preview only', approved: false }); setReady(true);
        } else {
          const data = await factFindCall({ action: 'load', token }); if (!active) return;
          setAnswers(data.applicant.answers); setStep(data.applicant.current_step); revision.current = data.applicant.revision;
          latest.current = { answers: data.applicant.answers, step: data.applicant.current_step };
          setLegal(data.legal); setReady(data.ready); setConsented(!!data.consent); setSigned(data.signed ?? null);
        }
        setSaved(true);
      } catch (e) { if (active) setError((e as Error).message); }
      finally { if (active) setLoading(false); }
    }; void load();
    return () => { active = false; if (timer.current) clearTimeout(timer.current); };
  }, [token, demo]);
  const save = (snapshot = latest.current) => {
    setSaved(false); setSaveError('');
    const work = queue.current.catch(() => {}).then(async () => {
      if (demo) sessionStorage.setItem(DEMO_KEY, JSON.stringify(snapshot));
      else { const data = await factFindCall({ action: 'save', token, revision: revision.current, answers: snapshot.answers, step: snapshot.step }); revision.current = data.revision; }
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
    timer.current = setTimeout(() => { timer.current = undefined; void save(); }, 400);
  };
  const move = async (next: number) => {
    if (next > step && step > 0) {
      const missing = stepProblems(step, latest.current.answers, today);
      if (missing.length) { setProblems(missing); return; }
    }
    setBusy(true); setProblems([]); if (timer.current) clearTimeout(timer.current);
    const previous = latest.current;
    try {
      if (step === 0 && next > 0 && !consented) {
        await save();
        if (!validConsent(answers)) throw new Error('Tick both boxes and enter your full name.');
        if (!demo) await factFindCall({ action: 'consent', token, answers, version: legal?.privacy_version });
        setConsented(true);
      }
      const snapshot = { answers: latest.current.answers, step: next }; latest.current = snapshot;
      await save(snapshot); setStep(next); if (next === LAST_STEP) setBackToReview(false); window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { latest.current = previous; setSaveError((e as Error).message); } finally { setBusy(false); }
  };
  const sign = async () => {
    const current = latest.current.answers; const incomplete = firstIncompleteStep(current, today);
    if (incomplete !== null) { setProblems(incomplete === LAST_STEP ? stepProblems(LAST_STEP, current, today) : [`“${STEP_TITLES[incomplete]}” still needs some details. Tap Edit on that section.`]); return; }
    setBusy(true); setProblems([]); if (timer.current) clearTimeout(timer.current);
    try {
      await save();
      if (demo) {
        const result = { name: current.signature_name!.trim(), at: new Date().toISOString() };
        sessionStorage.setItem(DEMO_KEY, JSON.stringify({ ...latest.current, signed: result })); setSigned(result);
      } else {
        const data = await factFindCall({ action: 'sign', token, revision: revision.current, answers: latest.current.answers }); setSigned(data.signed);
      }
      setSaved(true); window.scrollTo({ top: 0 });
    } catch (e) { setSaveError((e as Error).message); } finally { setBusy(false); }
  };
  const edit = (target: number) => { setBackToReview(true); void move(target); };
  const restartDemo = () => { sessionStorage.removeItem(DEMO_KEY); window.location.reload(); };

  if (loading) return <main className="min-h-dvh grid place-items-center bg-background"><Loader2 className="w-6 h-6 animate-spin text-primary" aria-label="Loading fact find" /></main>;
  if (error) return <main className="min-h-dvh grid place-items-center bg-background p-6"><div className="max-w-sm text-center space-y-4"><LockKeyhole className="w-9 h-9 mx-auto text-muted-foreground"/><h1 className="text-2xl font-semibold">Unable to open your fact find</h1><p className="text-muted-foreground">{error}</p></div></main>;
  if (signed) return <main className="min-h-dvh bg-background font-[Poppins,sans-serif] text-foreground pb-16">
    <section className="max-w-xl mx-auto px-6 pt-14 space-y-8">
      <div className="inline-flex bg-success/10 text-success p-3 rounded-full"><Check className="w-8 h-8"/></div>
      <div className="space-y-3"><h1 className="text-3xl font-semibold leading-tight">Signed and sent.</h1><p className="text-muted-foreground leading-7">Thank you. Your fact find has been sent to {business}. Your answers are now locked — contact your broker if anything needs to change.</p></div>
      <dl className="rounded-xl bg-success/5 border border-success/20 p-5 space-y-3 text-sm" data-testid="signed-confirmation">
        <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Signed by</dt><dd className="font-medium text-right break-words">{signed.name}</dd></div>
        <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Date and time</dt><dd className="font-medium text-right">{new Date(signed.at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}</dd></div>
        <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Declaration</dt><dd className="font-medium">Accepted</dd></div>
      </dl>
      {demo && <div className="space-y-2"><p className="text-xs text-muted-foreground">Test preview · nothing was saved or sent.</p><Button variant="outline" onClick={restartDemo}>Start the test again</Button></div>}
      <details className="pt-2"><summary className="cursor-pointer min-h-11 flex items-center text-sm text-primary underline underline-offset-4">View your answers</summary><div className="pt-4"><FactFindSummary answers={answers} /></div></details>
    </section>
  </main>;

  const stepProps = { answers, change, today };
  return <main className="min-h-dvh bg-background font-[Poppins,sans-serif] text-foreground pb-36">
    <header className="max-w-xl mx-auto px-6 pt-5 space-y-4">
      <div className="flex items-center justify-between h-11"><Button variant="ghost" size="icon" aria-label="Back" disabled={step === 0 || busy} onClick={() => void move(step - 1)}><ArrowLeft className="w-5 h-5"/></Button><span className="text-sm font-medium">Fact Find</span><span className="w-11 text-right text-xs text-muted-foreground">{step + 1} / {LAST_STEP + 1}</span></div>
      <div className="h-1 rounded-full bg-muted overflow-hidden" role="progressbar" aria-valuenow={Math.round(step / (LAST_STEP + 1) * 100)} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-primary transition-all" style={{ width: `${step / (LAST_STEP + 1) * 100}%` }}/></div>
      <div className="flex justify-between gap-3 text-xs text-muted-foreground"><span>{demo ? 'Test preview · nothing is saved to a client' : business}</span><span role="status" className="flex gap-1 items-center shrink-0">{saveError ? 'Not saved' : saved ? <><Check className="w-3 h-3"/>Saved</> : 'Saving…'}</span></div>
    </header>
    <section className="max-w-xl mx-auto px-6 pt-10 sm:pt-16 space-y-8">
      {step === 0 ? <>
        <div className="inline-flex bg-primary/10 text-primary p-3 rounded-lg"><ShieldCheck className="w-7 h-7"/></div>
        <div className="space-y-3"><p className="text-sm text-muted-foreground">Before we begin</p><h1 className="text-3xl font-semibold leading-tight">Your information.<br/>Your permission.</h1><p className="text-sm text-muted-foreground leading-7">{legal?.privacy_summary || privacyDraft}</p></div>
        {!ready && <p className="text-sm text-warning border-l-2 border-warning pl-3">Your broker is preparing the privacy documents. You can return to this link when they’re ready.</p>}
        <div className="flex flex-wrap gap-4 text-sm">{legal?.privacy_url && <a href={legal.privacy_url} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-4">Privacy Policy ↗</a>}{legal?.credit_guide_url && <a href={legal.credit_guide_url} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-4">Credit Guide ↗</a>}</div>
        <div className="space-y-5"><label className="flex items-start gap-3 min-h-12 cursor-pointer"><Checkbox className="h-6 w-6 mt-0.5 shrink-0" checked={answers.privacy ?? false} disabled={!ready || consented} onCheckedChange={v => change({ privacy: v === true })}/><span className="text-sm leading-6">I’ve read and accept the Privacy Policy and Credit Guide.</span></label><label className="flex items-start gap-3 min-h-12 cursor-pointer"><Checkbox className="h-6 w-6 mt-0.5 shrink-0" checked={answers.credit ?? false} disabled={!ready || consented} onCheckedChange={v => change({ credit: v === true })}/><span className="text-sm leading-6">{creditText(business)}</span></label></div>
        <div className="space-y-2"><Label htmlFor="signature">Your full name</Label><Input id="signature" autoComplete="name" placeholder="Type your full name" className="h-14 text-base" maxLength={200} value={answers.typed_name ?? ''} disabled={consented} onChange={e => change({ typed_name: e.target.value })}/><p className="text-xs text-muted-foreground">Typing your name acts as your signature.</p></div>
      </> : step === 1 ? <AboutStep {...stepProps} />
        : step === 2 ? <AddressStep {...stepProps} />
        : step === 3 ? <EmploymentStep {...stepProps} />
        : step === 4 ? <DependantsStep {...stepProps} />
        : step === 5 ? <PositionStep {...stepProps} />
        : <ReviewStep {...stepProps} onEdit={edit} />}
      {problems.length > 0 && <div role="alert" className="rounded-lg bg-destructive/5 border border-destructive/20 p-4 text-sm text-destructive space-y-1"><p className="font-medium">Just a few things to finish:</p><ul className="list-disc pl-5 space-y-1">{problems.map(problem => <li key={problem}>{problem}</li>)}</ul></div>}
      {saveError && <div role="alert" className="space-y-2 text-sm text-destructive"><p>{saveError}</p><Button variant="outline" disabled={busy} onClick={() => void save()}>Retry saving</Button></div>}
    </section>
    <footer className="fixed bottom-0 inset-x-0 bg-background border-t border-border"><div className="max-w-xl mx-auto px-6 pt-4 pb-[max(20px,env(safe-area-inset-bottom))]">
      {step === LAST_STEP
        ? <Button className="w-full h-14 text-base gap-2" disabled={busy} onClick={() => void sign()}>{busy ? <Loader2 className="w-5 h-5 animate-spin"/> : <><PenLine className="w-4 h-4"/>Sign and submit</>}</Button>
        : <Button className="w-full h-14 text-base gap-2" disabled={busy || (step === 0 && (!ready || !validConsent(answers)))} onClick={() => void move(backToReview && step > 0 ? LAST_STEP : step + 1)}>{busy ? <Loader2 className="w-5 h-5 animate-spin"/> : backToReview && step > 0 ? <>Back to review<ArrowRight className="w-4 h-4"/></> : <>Continue<ArrowRight className="w-4 h-4"/></>}</Button>}
    </div></footer>
  </main>;
}
