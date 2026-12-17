import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BellRing, Info, Mail, MessageSquareOff, RotateCcw, Save, Send } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { FF } from '@/lib/ffLook';
import { defaultReminders, factFindRemindersApi, type Reminder, type SenderInfo } from '@/lib/factFindRemindersApi';
import { CLOSE_DATE_TOKEN, DOCS_TOKEN, FINAL_KEY, GROUPS, LINK_TOKEN, NO_FOOTER_NOTE, SAMPLE, SAMPLE_DOCUMENTS, SEND_AS_OPTIONS, TEST_LINE, TEST_PREFIX, bodyBlocks, bodyWarnings, defaultFor, linkLabelFor, placeholdersFor, reminderProblems, reminderSender, sampleValues, senderNote, subjectLine, timingLabel, triggerOf, triggersFor, type ReminderGroup, type ReminderTrigger, type SendAs, type Values } from '../../supabase/functions/_shared/factFindReminders';

/** Sample mode has no brokerage: a made-up broker so the sender still reads like the real thing. */
export const SAMPLE_SENDER: SenderInfo = { sendAs: 'broker', brokerName: 'Sample Broker', brokerEmail: 'sample.broker@margin.com.au' };
export const SEND_AS_HELP = 'Who reminder, documents, close-off and fact-find invitation emails come from. Saved for the whole brokerage as soon as you choose, and used by test sends and the manual close-off email.';
export const REMINDERS_BANNER = 'Disabled reminders do not send. Automatic sending is not switched on yet — turning a reminder on saves your preference but will not email clients until the sending scheduler is separately activated.';
const same = (a: Reminder, b: Reminder) => a.name === b.name && a.trigger === b.trigger && a.days === b.days && a.enabled === b.enabled && Object.is(a.graceDays, b.graceDays) && a.subject === b.subject && a.body === b.body;

interface Props { api?: typeof factFindRemindersApi }

/** Settings › Reminders (Fact Find, Documents, Close Off): edit, save, reset and test the wording. Nothing here sends to a client. */
export function FactFindRemindersSettings({ api = factFindRemindersApi }: Props) {
  const { user, effectiveBrokerId, isPreviewMode, role, isPlatformOwner } = useAuth();
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ['fact-find-reminders', effectiveBrokerId, isPreviewMode], [effectiveBrokerId, isPreviewMode]);
  const { data: saved, isLoading, error } = useQuery<Reminder[]>({ queryKey, enabled: isPreviewMode || !!effectiveBrokerId, queryFn: () => (isPreviewMode ? Promise.resolve(defaultReminders()) : api.load(effectiveBrokerId!)) });
  const senderKey = useMemo(() => ['reminder-sender', effectiveBrokerId, isPreviewMode], [effectiveBrokerId, isPreviewMode]);
  const { data: senderInfo, isError: senderFailed } = useQuery<SenderInfo>({ queryKey: senderKey, enabled: isPreviewMode || !!effectiveBrokerId, queryFn: () => (isPreviewMode ? Promise.resolve(SAMPLE_SENDER) : api.loadSender(effectiveBrokerId!)) });
  const [savingSender, setSavingSender] = useState(false);
  // The sender is one of the brokerage's email settings, which only the broker (or a super admin) may change.
  const canEditSender = role === 'broker' || role === 'super_admin' || isPlatformOwner;
  const [drafts, setDrafts] = useState<Record<string, Reminder>>({});
  const [group, setGroup] = useState<ReminderGroup>('fact_find');
  const [active, setActive] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'test' | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const subjectRef = useRef<HTMLInputElement>(null); const bodyRef = useRef<HTMLTextAreaElement>(null);
  const lastField = useRef<'subject' | 'body'>('body');

  const inGroup = (list: Reminder[], g: ReminderGroup) => list.filter(x => x.group === g).sort((a, b) => (defaultFor(a.key)?.sort ?? 0) - (defaultFor(b.key)?.sort ?? 0));
  useEffect(() => { if (saved && !active) setActive(inGroup(saved, group)[0]?.key ?? null); }, [saved, active, group]);

  if (error) return <div className="ff-card p-6 text-sm text-destructive" role="alert">The reminders could not be loaded. Please reload the page.</div>;
  if (isLoading || !saved) return <div className="text-sm text-muted-foreground">Loading…</div>;

  const current = (key: string) => drafts[key] ?? saved.find(r => r.key === key)!;
  const dirty = (key: string) => !!drafts[key] && !same(drafts[key], saved.find(r => r.key === key)!);
  const r = active ? current(active) : null;
  const edit = (patch: Partial<Reminder>) => { if (r) setDrafts(d => ({ ...d, [r.key]: { ...r, ...patch } })); };
  const problems = r ? reminderProblems({ ...r, graceDays: r.graceDays ?? undefined }) : {};
  const values: Values = r ? sampleValues(r.key, r.graceDays) : SAMPLE;
  const linkLabel = linkLabelFor(group); const listed = inGroup(saved, group);
  const openGroup = (g: ReminderGroup) => { setGroup(g); setActive(inGroup(saved, g)[0]?.key ?? null); };
  const blocked = Object.keys(problems).length > 0;
  const ownEmail = user?.email ?? '';
  const broker = { name: senderInfo?.brokerName, email: senderInfo?.brokerEmail };
  const sender = senderInfo ? reminderSender(senderInfo.sendAs, broker) : null;
  const fromLine = sender?.from ?? (senderFailed ? 'Could not be loaded — reload the page' : 'Loading…');
  const replyLine = sender ? (sender.replyTo ?? 'Not set — add the broker’s email to their profile') : (senderFailed ? '—' : 'Loading…');

  const chooseSender = async (sendAs: SendAs) => {
    if (!senderInfo || senderInfo.sendAs === sendAs || savingSender || !canEditSender) return;
    // The preview changes at once; a failed save puts the previous choice back.
    queryClient.setQueryData<SenderInfo>(senderKey, { ...senderInfo, sendAs });
    if (isPreviewMode) { toast.info('Sample mode — nothing is saved.'); return; }
    setSavingSender(true);
    try {
      await api.saveSendAs(effectiveBrokerId!, sendAs);
      toast.success(`Sending as ${SEND_AS_OPTIONS.find(o => o.key === sendAs)!.label}`, { description: senderNote(sendAs, broker) });
    } catch (cause) {
      console.error(cause);
      queryClient.setQueryData<SenderInfo>(senderKey, senderInfo);
      toast.error('Couldn’t save the sender', { description: 'It is unchanged. Please try again.' });
    } finally { setSavingSender(false); }
  };

  const insert = (token: string, intoSubject: boolean) => {
    if (!r) return;
    const field = intoSubject && lastField.current === 'subject' ? 'subject' : 'body';
    const el = field === 'subject' ? subjectRef.current : bodyRef.current;
    const value = r[field]; const start = el?.selectionStart ?? value.length; const end = el?.selectionEnd ?? value.length;
    edit({ [field]: value.slice(0, start) + token + value.slice(end) } as Partial<Reminder>);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + token.length, start + token.length); });
  };

  const save = async () => {
    if (!r || blocked) return;
    if (isPreviewMode) { toast.info('Sample mode — nothing is saved.'); return; }
    setBusy('save');
    try {
      await api.save(effectiveBrokerId!, user?.id ?? null, r);
      const clean: Reminder = { ...r, name: r.name.trim(), subject: r.subject.trim() };
      queryClient.setQueryData<Reminder[]>(queryKey, old => (old ?? []).map(x => (x.key === r.key ? clean : x)));
      setDrafts(d => { const next = { ...d }; delete next[r.key]; return next; });
      toast.success(`“${clean.name}” saved`, { description: clean.enabled ? 'Marked On. It still will not email clients — automatic sending is not switched on.' : 'It is Off and does not send.' });
    } catch (cause) {
      console.error(cause);
      toast.error(`Couldn’t save “${r.name}”`, { description: 'Your edits are still here. Please try again.' });
    } finally { setBusy(null); }
  };

  const sendTest = async () => {
    if (!r || problems.subject || problems.body) return;
    if (isPreviewMode) { toast.info('Sample mode — no email is sent.'); return; }
    setBusy('test');
    try {
      const to = await api.sendTest(r, effectiveBrokerId);
      toast.success(`Test sent to ${to}`, { description: `${sender ? `From ${sender.from}${sender.replyTo ? `, replies to ${sender.replyTo}` : ''}. ` : ''}${dirty(r.key) ? 'It used the wording on screen, including your unsaved edits.' : 'It used the saved wording.'}` });
    } catch (cause) {
      toast.error('The test was not sent', { description: cause instanceof Error ? cause.message : 'Please try again.' });
    } finally { setBusy(null); }
  };

  const reset = () => {
    const d = r && defaultFor(r.key);
    if (d) { edit({ subject: d.subject, body: d.body }); toast.info('Default wording restored — press Save to keep it.'); }
    setConfirmReset(false);
  };

  return (
    <div className="space-y-4" data-testid="ffr">
      <div className="ff-card p-5 space-y-4">
        <div className="flex items-center gap-2"><BellRing className="w-5 h-5 text-primary" /><h2 className="text-lg font-semibold">Reminders</h2></div>
        <div role="note" data-testid="ffr-banner" className="flex gap-2 rounded-md border border-warning/50 bg-warning/15 px-3 py-2.5 text-sm"><Info className="w-4 h-4 mt-0.5 shrink-0" /><p>{REMINDERS_BANNER}</p></div>
        <div className="rounded-md border px-3 py-3 space-y-2.5" data-testid="ffr-sendas">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 basis-64"><p className="text-sm font-medium">Send as</p><p className="text-xs text-muted-foreground">{SEND_AS_HELP}</p></div>
            <div role="radiogroup" aria-label="Send as" className="flex gap-2">
              {SEND_AS_OPTIONS.map(o => { const on = senderInfo?.sendAs === o.key; return (
                <button key={o.key} type="button" role="radio" aria-checked={on} title={o.hint} data-testid={`ffr-sendas-${o.key}`} disabled={!senderInfo || !canEditSender || savingSender} onClick={() => void chooseSender(o.key)}
                  className={`rounded-md border px-3.5 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted disabled:opacity-60'}`}>{o.label}</button>); })}
            </div>
          </div>
          <dl className="text-sm space-y-1">
            <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">From</dt><dd className="break-all" data-testid="ffr-sendas-from">{fromLine}</dd></div>
            <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Reply-To</dt><dd className="break-all" data-testid="ffr-sendas-reply">{replyLine}</dd></div>
          </dl>
          {senderInfo && <p className="text-xs text-muted-foreground" data-testid="ffr-sendas-note">{senderNote(senderInfo.sendAs, broker)}</p>}
          {!canEditSender && <p className="text-xs text-muted-foreground" data-testid="ffr-sendas-readonly">Only the broker can change who these emails come from.</p>}
        </div>
        <div role="tablist" aria-label="Reminder groups" className="flex flex-wrap gap-2" data-testid="ffr-groups">
          {GROUPS.map(g => { const rows = inGroup(saved, g.key); const on = rows.filter(x => x.enabled).length; return (
            <button key={g.key} type="button" role="tab" aria-selected={group === g.key} data-testid={`ffr-group-${g.key}`} onClick={() => openGroup(g.key)}
              className={`rounded-md border px-3.5 py-2 text-sm font-semibold transition-colors ${group === g.key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted'}`}>
              {g.label} <span className="font-normal opacity-80">· {rows.length}{on ? ` · ${on} On` : ''}</span>{rows.some(x => dirty(x.key)) && <span className="ml-1.5" title="Unsaved changes">●</span>}
            </button>); })}
        </div>
        {group === 'close_off' && <p className="text-xs text-muted-foreground" data-testid="ffr-closeoff-note">The “Close-off final” wording is also what the manual “Send close-off email and close file” action on a deal sends. That action is pressed by a person for one deal at a time and works whether this reminder is On or Off.</p>}
        <div className={FF.list} data-testid="ffr-summary">
          <div className="hidden md:grid grid-cols-[1.4fr_1.2fr_1.4fr_0.6fr_0.5fr_auto] gap-3 px-4 py-2 ff-eyebrow"><span>Reminder</span><span>Trigger</span><span>Timing</span><span>Channel</span><span>State</span><span className="w-12" /></div>
          {listed.map(s => { const x = s; return (
            <div key={s.key} data-testid={`ffr-row-${s.key}`} className={`grid md:grid-cols-[1.4fr_1.2fr_1.4fr_0.6fr_0.5fr_auto] gap-x-3 gap-y-1 items-center px-4 py-2.5 text-sm ${active === s.key ? 'bg-muted/60' : ''}`}>
              <button type="button" className={`${FF.rowTitle} ${FF.rowTitleButton}`} onClick={() => setActive(s.key)}>{x.name}{dirty(s.key) && <span className="ml-2 text-[11px] font-semibold text-primary" data-testid={`ffr-dirty-${s.key}`}>● unsaved</span>}</button>
              <span className="text-muted-foreground">{triggerOf(x.trigger).label}</span>
              <span className="text-muted-foreground">{timingLabel(x.trigger, x.days)}</span>
              <span className="inline-flex items-center gap-1 text-muted-foreground"><Mail className="w-3.5 h-3.5" /> Email</span>
              <span><span data-testid={`ffr-state-${s.key}`} className={`${FF.chip} ${x.enabled ? FF.green : FF.neutral}`}>{x.enabled ? 'On' : 'Off'}</span></span>
              <Button size="sm" variant={active === s.key ? 'default' : 'outline'} className="h-7 w-12 px-0 text-xs" onClick={() => setActive(s.key)}>Edit</Button>
            </div>
          ); })}
        </div>
      </div>

      {r && (
        <div className="grid gap-4 xl:grid-cols-2 items-start">
          <div className="ff-card p-5 space-y-4" data-testid="ffr-editor">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold">Edit reminder</h3>
              {dirty(r.key) ? <span className={`${FF.chip} ${FF.amber}`} data-testid="ffr-unsaved">Unsaved changes</span> : <span className={`${FF.chip} ${FF.neutral}`} data-testid="ffr-saved">All changes saved</span>}
            </div>

            <div className="flex items-center justify-between rounded-md border px-3 py-2.5">
              <div><Label htmlFor="ffr-enabled" className="text-sm font-medium">This reminder is {r.enabled ? 'On' : 'Off'}</Label>
                <p className="text-xs text-muted-foreground">{r.enabled ? 'Saved as your preference only — it will not email clients until automatic sending is switched on.' : 'Off reminders do not send.'}</p></div>
              <Switch id="ffr-enabled" checked={r.enabled} onCheckedChange={v => edit({ enabled: v })} />
            </div>

            <div className="space-y-1.5"><Label htmlFor="ffr-name">Name</Label>
              <Input id="ffr-name" value={r.name} onChange={e => edit({ name: e.target.value })} aria-invalid={!!problems.name} />
              {problems.name && <p className="text-xs text-destructive">{problems.name}</p>}</div>

            <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
              <div className="space-y-1.5"><Label htmlFor="ffr-trigger">Trigger</Label>
                <Select value={r.trigger} onValueChange={v => edit({ trigger: v as ReminderTrigger })}>
                  <SelectTrigger id="ffr-trigger"><SelectValue /></SelectTrigger>
                  <SelectContent>{triggersFor(r.group).map(t => <SelectItem key={t.key} value={t.key}>{t.label}</SelectItem>)}</SelectContent>
                </Select></div>
              <div className="space-y-1.5"><Label htmlFor="ffr-days">Days</Label>
                <Input id="ffr-days" type="number" min={1} step={1} value={Number.isFinite(r.days) ? r.days : ''} onChange={e => edit({ days: e.target.value === '' ? NaN : Number(e.target.value) })} aria-invalid={!!problems.days} /></div>
            </div>
            {problems.days ? <p className="text-xs text-destructive -mt-2">{problems.days}</p> : <p className="text-xs text-muted-foreground -mt-2" data-testid="ffr-counts">{timingLabel(r.trigger, r.days)}. {triggerOf(r.trigger).countsFrom}</p>}

            {r.graceDays !== null && <div className="space-y-1.5"><Label htmlFor="ffr-grace">Grace days</Label>
              <Input id="ffr-grace" type="number" min={1} step={1} className="sm:w-[140px]" value={Number.isFinite(r.graceDays) ? r.graceDays : ''} onChange={e => edit({ graceDays: e.target.value === '' ? NaN : Number(e.target.value) })} aria-invalid={!!problems.graceDays} />
              {problems.graceDays ? <p className="text-xs text-destructive">{problems.graceDays}</p> : <p className="text-xs text-muted-foreground" data-testid="ffr-grace-note"><code>{CLOSE_DATE_TOKEN}</code> is the day the email is sent plus {r.graceDays} day{r.graceDays === 1 ? '' : 's'}. Sent today, it would read “{values.close_date}”.</p>}</div>}

            <div className="space-y-1.5"><Label>Channel</Label>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className={`${FF.iconChip} ${FF.green}`}><Mail className="w-3 h-3" /> Email</span>
                <span className={`${FF.iconChip} ${FF.neutral} opacity-60`} aria-disabled="true"><MessageSquareOff className="w-3 h-3" /> SMS — not available</span>
              </div>
              <p className="text-xs text-muted-foreground">SMS is not currently enabled for client reminders, so reminders are email only.</p></div>

            <div className="space-y-1.5"><Label htmlFor="ffr-subject">Subject</Label>
              <Input id="ffr-subject" ref={subjectRef} value={r.subject} onFocus={() => { lastField.current = 'subject'; }} onChange={e => edit({ subject: e.target.value })} aria-invalid={!!problems.subject} />
              {problems.subject && <p className="text-xs text-destructive">{problems.subject}</p>}</div>

            <div className="space-y-1.5"><Label htmlFor="ffr-body">Message</Label>
              <Textarea id="ffr-body" ref={bodyRef} rows={14} value={r.body} onFocus={() => { lastField.current = 'body'; }} onChange={e => edit({ body: e.target.value })} aria-invalid={!!problems.body} />
              {problems.body && <p className="text-xs text-destructive">{problems.body}</p>}
              {!problems.body && bodyWarnings(r.body, r.key).map(w => <p key={w} className="text-xs text-foreground rounded border border-warning/50 bg-warning/15 px-2 py-1">{w}</p>)}</div>

            <div className="space-y-1.5">
              <p className="ff-eyebrow">Placeholders — click to insert</p>
              <div className="flex flex-wrap gap-1.5">{placeholdersFor(r.key).map(p => <Button key={p.token} type="button" size="sm" variant="outline" className="h-7 px-2 font-mono text-xs" title={p.meaning} onClick={() => insert(p.token, p.subject)}>{p.token}</Button>)}</div>
              <p className="text-xs text-muted-foreground" data-testid="ffr-placeholder-help">Names go where you last clicked (subject or message).
                {group !== 'close_off' && <> <code>{LINK_TOKEN}</code> goes in the message only and shows as a “{linkLabel}” button in the email and the preview — the client’s link address itself is never shown as text.</>}
                {group === 'documents' && <> <code>{DOCS_TOKEN}</code> becomes a bulleted list of the documents that client still has to provide; the preview and tests use a sample list.</>}
                {r.graceDays !== null && <> <code>{CLOSE_DATE_TOKEN}</code> becomes the close date — the day the email is sent plus the grace days.</>}
                {r.key === FINAL_KEY && <> This email has no link and no close date.</>}</p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
              <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmReset(true)}><RotateCcw className="w-4 h-4 mr-1.5" /> Reset to default wording</Button>
              <Button type="button" onClick={save} disabled={blocked || busy !== null || !dirty(r.key)}><Save className="w-4 h-4 mr-2" /> {busy === 'save' ? 'Saving…' : 'Save'}</Button>
            </div>
          </div>

          <div className="space-y-4">
            <div className="ff-card p-5 space-y-3" data-testid="ffr-preview">
              <div className="flex items-center justify-between"><h3 className="text-base font-semibold">Preview</h3><span className="text-xs text-muted-foreground">Sample details · updates as you type</span></div>
              <div className="rounded-md border bg-background">
                <dl className="border-b px-4 py-3 text-sm space-y-1">
                  <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">From</dt><dd className="break-all" data-testid="ffr-from">{fromLine}</dd></div>
                  <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Reply-To</dt><dd className="break-all" data-testid="ffr-reply-to">{replyLine}</dd></div>
                  <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Subject</dt><dd className="font-semibold break-words min-w-0" data-testid="ffr-preview-subject">{subjectLine(r.subject, values) || '—'}</dd></div>
                </dl>
                <div className="px-4 py-4 text-sm leading-6" data-testid="ffr-preview-body">
                  <p className="mb-3 font-semibold text-primary">Margin Finance</p>
                  {bodyBlocks(r.body, values).map((lines, i) => {
                    const first = lines[0]?.[0];
                    if (first && 'link' in first && first.link === 'button') return <p key={i} className="mb-4"><span className="inline-block rounded-md bg-primary px-5 py-2.5 font-semibold text-primary-foreground">{linkLabel}</span></p>;
                    if (first && 'bullet' in first) return <ul key={i} className="mb-3 list-disc pl-5" data-testid="ffr-preview-documents">{lines.map((parts, j) => <li key={j}>{'bullet' in parts[0] ? parts[0].bullet : ''}</li>)}</ul>;
                    return <p key={i} className="mb-3 break-words">{lines.map((parts, j) => <span key={j}>{j > 0 && <br />}{parts.map((part, k) => 'text' in part ? <span key={k}>{part.text}</span> : <span key={k} className="text-primary underline">{linkLabel}</span>)}</span>)}</p>;
                  })}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Sample values: first name “{SAMPLE.first_name}”, broker “{SAMPLE.broker_name}”{group === 'documents' ? `, documents “${SAMPLE_DOCUMENTS.join('; ')}”` : ''}{values.close_date ? `, close date “${values.close_date}” (today plus the grace days)` : ''}.</p>
              <p className="rounded-md border border-border bg-muted px-3 py-2 text-xs text-muted-foreground" data-testid="ffr-sender-note">{senderInfo ? `${senderNote(senderInfo.sendAs, broker)} ` : ''}{NO_FOOTER_NOTE}</p>
            </div>

            <div className="ff-card p-5 space-y-3" data-testid="ffr-test">
              <h3 className="text-base font-semibold">Send test to myself</h3>
              <div className="space-y-1.5"><Label htmlFor="ffr-test-to">Goes to (locked to your sign-in)</Label>
                <Input id="ffr-test-to" value={ownEmail} readOnly disabled /></div>
              <p className="text-xs text-muted-foreground">
                A test can only go to your own address — never to a client. It arrives from the same From and Reply-To shown in the preview, so replying to it shows where a client’s reply would land. The subject starts with {TEST_PREFIX.trim()}, the email says “{TEST_LINE}”, it uses the sample details above{group === 'close_off' ? '' : ', and its button opens the fact find test preview rather than any client’s link'}.
                {' '}<span data-testid="ffr-test-uses" className="font-medium text-foreground">{dirty(r.key) ? 'It will use the wording on screen now, including your unsaved edits.' : 'It will use the saved wording shown here.'}</span>
              </p>
              <Button type="button" variant="outline" onClick={sendTest} disabled={!ownEmail || !!problems.subject || !!problems.body || busy !== null}><Send className="w-4 h-4 mr-2" /> {busy === 'test' ? 'Sending…' : 'Send test to myself'}</Button>
            </div>
          </div>
        </div>
      )}

      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Reset to default wording?</AlertDialogTitle>
            <AlertDialogDescription>This puts back the original subject and message for “{r?.name}”. The name, trigger, days{r?.graceDays != null ? ', grace days' : ''} and On/Off state are not changed. Nothing is saved until you press Save.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={reset}>Reset wording</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
