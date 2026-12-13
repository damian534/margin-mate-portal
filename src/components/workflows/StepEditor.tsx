import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FileText, Send, Upload, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import {
  ATTACHMENT_BUCKET, attachmentNames, brandForWorkflow, cleanAttachments, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS, MERGE_TAGS, renderEmailHtml, renderText, sampleValuesFor,
} from '../../../supabase/functions/_shared/workflowRules';
import { callBuilder, type DraftStep, type Option } from './workflowApi';

interface Props {
  step: DraftStep; editable: boolean; statuses: Option[]; wipStatuses: Option[];
  onChange: (config: Record<string, unknown>) => void;
  brokerId?: string | null; workflowName?: string; entryFilter?: Record<string, string>;
}

export function StatusPicker({ options, values, onChange, disabled }: { options: Option[]; values: string[]; onChange: (values: string[]) => void; disabled?: boolean }) {
  const all = [...options, ...values.filter(value => !options.some(o => o.name === value)).map(value => ({ name: value, label: value }))];
  return (
    <div className="flex flex-wrap gap-2">
      {all.map(option => {
        const on = values.includes(option.name);
        return (
          <Button key={option.name} type="button" size="sm" variant={on ? 'default' : 'outline'} disabled={disabled} aria-pressed={on}
            onClick={() => onChange(on ? values.filter(v => v !== option.name) : [...values, option.name])}>
            {option.label}
          </Button>
        );
      })}
    </div>
  );
}

function EmailEditor({ step, editable, onChange, brokerId, workflowName, entryFilter }: Pick<Props, 'step' | 'editable' | 'onChange' | 'brokerId' | 'workflowName' | 'entryFilter'>) {
  const subject = String(step.config.subject ?? '');
  const body = String(step.config.body ?? '');
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [target, setTarget] = useState<'subject' | 'body'>('body');
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const attachments = cleanAttachments(step.config.attachments);
  const brand = brandForWorkflow(workflowName);
  const sample = sampleValuesFor(entryFilter);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploadError('');
    if (file.type !== 'application/pdf') { setUploadError('Only PDF files can be attached. Save the document as a PDF and try again.'); return; }
    if (file.size > MAX_ATTACHMENT_BYTES) { setUploadError('That PDF is larger than 10 MB. Choose a smaller file.'); return; }
    if (!brokerId) { setUploadError('Your account is not ready to upload files. Refresh the page and try again.'); return; }
    const { name, segment } = attachmentNames(file.name);
    const path = `${brokerId}/${crypto.randomUUID()}/${segment}`;
    setUploading(true);
    try {
      const { error } = await supabase.storage.from(ATTACHMENT_BUCKET).upload(path, file, { contentType: 'application/pdf' });
      if (error) { setUploadError('The PDF could not be uploaded. Check your connection and try again.'); return; }
      onChange({ ...step.config, attachments: [...attachments, { name, bucket: ATTACHMENT_BUCKET, path, contentType: 'application/pdf' }] });
    } catch { setUploadError('The PDF could not be uploaded. Check your connection and try again.'); } finally { setUploading(false); }
  };
  const detach = (path: string) => {
    const left = attachments.filter(a => a.path !== path);
    const { attachments: _removed, ...rest } = step.config;
    onChange(left.length ? { ...rest, attachments: left } : rest);
  };

  // Inserts the tag where the cursor is, in whichever box was used last.
  const insert = (tag: string) => {
    const element = target === 'subject' ? subjectRef.current : bodyRef.current;
    const current = target === 'subject' ? subject : body;
    const start = element?.selectionStart ?? current.length;
    const end = element?.selectionEnd ?? current.length;
    const token = `{{${tag}}}`;
    onChange({ ...step.config, [target]: current.slice(0, start) + token + current.slice(end) });
    requestAnimationFrame(() => { element?.focus(); element?.setSelectionRange(start + token.length, start + token.length); });
  };
  const sendTest = async () => {
    setSending(true);
    try {
      const result = await callBuilder<{ sent_to: string }>({ action: 'test_email', subject, body, workflow_name: (workflowName ?? '').slice(0, 120), entry_source: (entryFilter?.source ?? '').slice(0, 200), attachments });
      toast.success(`Test email sent to ${result.sent_to}`);
    } catch (error) { toast.error((error as Error).message); } finally { setSending(false); }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="space-y-4 min-w-0">
        <div className="space-y-2">
          <Label htmlFor={`subject-${step.key}`}>Subject</Label>
          <Input id={`subject-${step.key}`} ref={subjectRef} value={subject} maxLength={200} disabled={!editable}
            onFocus={() => setTarget('subject')} onChange={e => onChange({ ...step.config, subject: e.target.value })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`body-${step.key}`}>Message</Label>
          <Textarea id={`body-${step.key}`} ref={bodyRef} rows={14} value={body} maxLength={5000} disabled={!editable} className="font-sans text-sm"
            onFocus={() => setTarget('body')} onChange={e => onChange({ ...step.config, body: e.target.value })} />
        </div>
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">Click to insert at the cursor</p>
          <div className="flex flex-wrap gap-2">
            {MERGE_TAGS.map(tag => (
              <Button key={tag} type="button" size="sm" variant="outline" className="h-7 font-mono text-xs" disabled={!editable} onClick={() => insert(tag)}>
                {`{{${tag}}}`}
              </Button>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`attachment-${step.key}`}>Attachment</Label>
          {attachments.map(a => (
            <div key={a.path} className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm" data-testid="email-attachment">
              <FileText className="w-4 h-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 break-words">{a.name}</span>
              <Button type="button" variant="ghost" size="sm" disabled={!editable} onClick={() => detach(a.path)}><X className="w-4 h-4 mr-1" />Remove</Button>
            </div>
          ))}
          <input id={`attachment-${step.key}`} ref={fileRef} type="file" accept="application/pdf" className="sr-only" disabled={!editable || uploading}
            onChange={e => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
          {attachments.length < MAX_ATTACHMENTS && (
            <Button type="button" variant="outline" size="sm" disabled={!editable || uploading} onClick={() => fileRef.current?.click()}>
              <Upload className="w-4 h-4 mr-2" />{uploading ? 'Uploading…' : 'Upload PDF'}
            </Button>
          )}
          {uploadError && <p role="alert" className="text-sm text-destructive">{uploadError}</p>}
          <p className="text-xs text-muted-foreground">Optional. PDF only, up to 10 MB. Save the workflow to keep it.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" disabled={!editable || sending || !subject.trim() || !body.trim()} onClick={sendTest}>
            <Send className="w-4 h-4 mr-2" />{sending ? 'Sending…' : 'Send test email'}
          </Button>
          <p className="text-xs text-muted-foreground">Goes only to your own email, with sample details.</p>
        </div>
      </div>
      <div className="space-y-2 min-w-0">
        <p className="text-sm font-medium">Preview with sample details</p>
        <div className="rounded-lg border border-border overflow-hidden">
          <p className="px-4 py-2 text-sm border-b border-border bg-muted/40 break-words"><span className="text-muted-foreground">Subject: </span>{renderText(subject, sample) || '—'}</p>
          <iframe title="Email preview" sandbox="" className="w-full h-[420px] bg-white" srcDoc={renderEmailHtml(body, sample, undefined, brand.brand_name)} />
        </div>
      </div>
    </div>
  );
}

export function StepEditor({ step, editable, statuses, wipStatuses, onChange, brokerId, workflowName, entryFilter }: Props) {
  const c = step.config;
  const set = (patch: Record<string, unknown>) => onChange({ ...c, ...patch });
  if (step.type === 'email') return <EmailEditor step={step} editable={editable} onChange={onChange} brokerId={brokerId} workflowName={workflowName} entryFilter={entryFilter} />;

  if (step.type === 'wait') {
    const relative = c.relative_to === 'call_time';
    const minutes = Math.abs(Number(c.offset_minutes) || 0);
    return (
      <div className="space-y-4">
        <div className="space-y-2 max-w-xs">
          <Label>Wait for</Label>
          <Select disabled={!editable} value={relative ? 'call' : 'fixed'}
            onValueChange={v => onChange(v === 'call' ? { relative_to: 'call_time', offset_minutes: -1440, skip_next_if_past: true } : { amount: 1, unit: 'days' })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="fixed">A set amount of time</SelectItem><SelectItem value="call">A time before the booked call</SelectItem></SelectContent>
          </Select>
        </div>
        {relative ? (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-2"><Label htmlFor={`offset-${step.key}`}>Minutes before the call</Label>
                <Input id={`offset-${step.key}`} type="number" min={0} className="w-36" disabled={!editable} value={minutes}
                  onChange={e => set({ offset_minutes: -Math.abs(Number(e.target.value) || 0) })} /></div>
              <p className="text-sm text-muted-foreground pb-2">1440 = one day, 60 = one hour</p>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={c.skip_next_if_past !== false} disabled={!editable} onCheckedChange={v => set({ skip_next_if_past: v === true })} />
              Skip the next step if that time has already passed
            </label>
          </>
        ) : (
          <div className="flex gap-3">
            <div className="space-y-2"><Label htmlFor={`amount-${step.key}`}>Amount</Label>
              <Input id={`amount-${step.key}`} type="number" min={1} className="w-28" disabled={!editable} value={Number(c.amount) || 0} onChange={e => set({ amount: Number(e.target.value) || 0 })} /></div>
            <div className="space-y-2"><Label>Unit</Label>
              <Select disabled={!editable} value={String(c.unit ?? 'minutes')} onValueChange={unit => set({ unit })}>
                <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="minutes">Minutes</SelectItem><SelectItem value="hours">Hours</SelectItem><SelectItem value="days">Days</SelectItem></SelectContent>
              </Select></div>
          </div>
        )}
      </div>
    );
  }

  if (step.type === 'condition') {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 max-w-xl">
          <div className="space-y-2"><Label>Continue only if the lead</Label>
            <Select disabled={!editable} value={String(c.check ?? 'not_booked')} onValueChange={check => set({ check })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="not_booked">Has not booked a call</SelectItem><SelectItem value="booked">Has a call booked</SelectItem><SelectItem value="status_in">Is in one of these statuses</SelectItem></SelectContent>
            </Select></div>
          <div className="space-y-2"><Label>Otherwise</Label>
            <Select disabled={!editable} value={c.on_false === 'continue' ? 'continue' : 'exit'} onValueChange={on_false => set({ on_false })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="exit">Leave the workflow</SelectItem><SelectItem value="continue">Skip the next step</SelectItem></SelectContent>
            </Select></div>
        </div>
        {c.check === 'status_in' && <StatusPicker options={statuses} values={(c.values as string[]) ?? []} disabled={!editable} onChange={values => set({ values })} />}
      </div>
    );
  }

  if (step.type === 'set_stage') {
    const wip = c.field === 'wip_status';
    const options = wip ? wipStatuses : statuses;
    const all = c.value && !options.some(o => o.name === c.value) ? [...options, { name: String(c.value), label: String(c.value) }] : options;
    return (
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 max-w-xl">
          <div className="space-y-2"><Label>Change</Label>
            <Select disabled={!editable} value={wip ? 'wip_status' : 'status'} onValueChange={field => onChange({ field, value: '' })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="status">Lead status</SelectItem><SelectItem value="wip_status">Deal stage</SelectItem></SelectContent>
            </Select></div>
          <div className="space-y-2"><Label>To</Label>
            <Select disabled={!editable} value={String(c.value ?? '')} onValueChange={value => set({ value })}>
              <SelectTrigger><SelectValue placeholder="Choose a stage" /></SelectTrigger>
              <SelectContent>{all.map(o => <SelectItem key={o.name} value={o.name}>{o.label}</SelectItem>)}</SelectContent>
            </Select></div>
        </div>
        {!wip && (
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={c.clear_meeting_booked === true} disabled={!editable} onCheckedChange={v => set({ clear_meeting_booked: v === true })} />
            Also take the lead out of Meeting Booked
          </label>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-xl">
      <div className="space-y-2"><Label htmlFor={`title-${step.key}`}>Task title</Label>
        <Input id={`title-${step.key}`} value={String(c.title ?? '')} maxLength={200} disabled={!editable} onChange={e => set({ title: e.target.value })} /></div>
      <div className="space-y-2"><Label htmlFor={`description-${step.key}`}>Details (optional)</Label>
        <Textarea id={`description-${step.key}`} rows={3} value={String(c.description ?? '')} maxLength={1000} disabled={!editable} onChange={e => set({ description: e.target.value })} /></div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-2"><Label htmlFor={`due-${step.key}`}>Due in (hours)</Label>
          <Input id={`due-${step.key}`} type="number" min={0} className="w-28" value={Number(c.due_in_hours) || 0} disabled={!editable} onChange={e => set({ due_in_hours: Number(e.target.value) || 0 })} /></div>
        <p className="text-sm text-muted-foreground pb-2">Assigned to the lead owner</p>
      </div>
    </div>
  );
}
