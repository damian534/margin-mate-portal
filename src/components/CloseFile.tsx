import { useEffect, useState } from 'react';
import { FolderClosed, FolderOpenDot, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { REASON_MAX, closeToast, closeWording, performClose, performReopen, reopenToast, reopenWording, sampleCloseEntry, sampleReopenEntry, type CloseApi, type CloseEntry, type CloseTarget, type ReopenTarget } from '@/lib/closeFile';

const refusal = (error: { code?: string; message?: string }, fallback: string) => new Error(error.code === '42501' ? 'You don’t have access to this deal.' : error.code === '22023' && error.message ? error.message : fallback);
/** The two database steps. Each one changes everything or nothing, checks access itself and sends nothing. */
export const closeFileApi: CloseApi = {
  close: async (leadId, reason) => { const { data, error } = await supabase.rpc('deal_close_to_lost', { _lead_id: leadId, _reason: reason ?? '' }); if (error) throw refusal(error, 'Could not close this file. Please try again.'); return data as unknown as CloseEntry; },
  reopen: async leadId => { const { data, error } = await supabase.rpc('deal_reopen_to_onboarding', { _lead_id: leadId }); if (error) throw refusal(error, 'Could not reopen this file. Please try again.'); return data as unknown as CloseEntry; },
};

/** Looks nothing like the delete bin: a folder, an amber outline and its own words. */
const CLOSE_LOOK = 'border-warning/60 text-foreground hover:bg-warning/15 hover:text-foreground';
const REOPEN_LOOK = 'border-success/50 text-foreground hover:bg-success/10 hover:text-foreground';
type ButtonProps = { name: string; onClick: () => void; disabled?: boolean; className?: string };
/** "Close file" — moves a deal to Lost without deleting anything. The same button on cards, rows, the deal and the fact find. */
export const CloseFileButton = ({ name, onClick, disabled, className = '' }: ButtonProps) => <Button type="button" variant="outline" size="sm" data-testid="close-file" disabled={disabled} aria-label={`Close the file for ${name} and move it to Lost`} title="Close file — move to Lost. Nothing is deleted."
  className={`gap-1.5 ${CLOSE_LOOK} ${className}`} onClick={event => { event.stopPropagation(); onClick(); }}><FolderClosed className="w-3.5 h-3.5 text-warning" aria-hidden />Close file</Button>;
/** "Reopen" — moves a Lost deal back to Onboarding. */
export const ReopenFileButton = ({ name, onClick, disabled, className = '' }: ButtonProps) => <Button type="button" variant="outline" size="sm" data-testid="reopen-file" disabled={disabled} aria-label={`Reopen the file for ${name} and move it to Onboarding`} title="Reopen — move back to Onboarding"
  className={`gap-1.5 ${REOPEN_LOOK} ${className}`} onClick={event => { event.stopPropagation(); onClick(); }}><FolderOpenDot className="w-3.5 h-3.5 text-success" aria-hidden />Reopen</Button>;

type Asked = { kind: 'close'; target: CloseTarget } | { kind: 'reopen'; target: ReopenTarget };
/** The one confirmation for closing and for reopening a file, wherever the button was pressed. */
export function CloseFileDialog({ asked, busy, sample, onCancel, onConfirm }: { asked: Asked | null; busy: boolean; sample?: boolean; onCancel: () => void; onConfirm: (asked: Asked, reason: string) => void }) {
  const [reason, setReason] = useState('');
  // Every opening starts with an empty reason, never one typed for another client.
  useEffect(() => { setReason(''); }, [asked?.kind, asked?.target.lead.id]);
  const closing = asked?.kind === 'close'; const words = !asked ? null : asked.kind === 'close' ? closeWording(asked.target) : reopenWording(asked.target);
  const close = asked?.kind === 'close' ? closeWording(asked.target) : null;
  return <AlertDialog open={!!asked} onOpenChange={open => { if (!open && !busy) onCancel(); }}>
    <AlertDialogContent className="ff-paper sm:max-w-lg max-h-[90vh] overflow-y-auto" data-testid="close-file-dialog" data-kind={asked?.kind}>
      {words && asked && <>
        <AlertDialogHeader><AlertDialogTitle>{words.title}</AlertDialogTitle>
          <AlertDialogDescription asChild><div className="space-y-3 text-left text-sm text-muted-foreground">
            <p className="font-semibold text-foreground" data-testid="close-file-lead">{words.lead}</p>
            <ul className="list-disc pl-5 space-y-1" data-testid="close-file-points">{words.points.map(line => <li key={line}>{line}</li>)}</ul>
            {sample && <p data-testid="close-file-sample">Sample mode — confirming changes this screen only. Nothing is saved or sent.</p>}
          </div></AlertDialogDescription></AlertDialogHeader>
        {close && <div className="space-y-1.5"><Label htmlFor="close-file-reason">{close.reasonLabel}</Label>
          <Textarea id="close-file-reason" data-testid="close-file-reason" rows={2} maxLength={REASON_MAX} placeholder={close.reasonPlaceholder} value={reason} disabled={busy} onChange={event => setReason(event.target.value)} className="bg-card" />
          <p className="text-xs text-muted-foreground">Saved on the timeline with your name. Leave it empty to record that no reason was given.</p></div>}
        <AlertDialogFooter className="gap-2">
          <Button variant="ghost" className="h-11 sm:h-10" disabled={busy} onClick={onCancel}>Cancel</Button>
          <Button variant="outline" className={`h-11 sm:h-10 gap-2 font-semibold ${closing ? 'border-warning bg-warning/15 hover:bg-warning/25 text-foreground hover:text-foreground' : 'border-success bg-success/10 hover:bg-success/20 text-foreground hover:text-foreground'}`} disabled={busy} data-testid="confirm-close-file" onClick={() => onConfirm(asked, reason)}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : closing ? <FolderClosed className="w-4 h-4" /> : <FolderOpenDot className="w-4 h-4" />}{words.action}</Button>
        </AlertDialogFooter>
      </>}
    </AlertDialogContent>
  </AlertDialog>;
}

/**
 * The shared close and reopen flow behind every button: opens the dialog, runs the one database step (or changes the
 * screen only in sample mode), says what happened in a toast that names the client, and hands the caller the saved
 * entry so the boards and counts update at once. On a failure nothing was changed, the dialog stays open and the
 * caller is not told of any change.
 */
export function useCloseFile({ sample, lostStatus = 'lost', api = closeFileApi, onChanged }: { sample: boolean; /** The Lost stage sample mode pretends to move to. */ lostStatus?: string; api?: CloseApi; onChanged: (leadId: string, entry: CloseEntry) => void | Promise<void> }) {
  const [asked, setAsked] = useState<Asked | null>(null); const [busy, setBusy] = useState(false);
  const confirm = async (request: Asked, reason: string) => {
    setBusy(true);
    try {
      const outcome = request.kind === 'close'
        ? (sample ? { ok: true as const, entry: sampleCloseEntry(request.target, reason, lostStatus) } : await performClose(request.target, reason, api))
        : (sample ? { ok: true as const, entry: sampleReopenEntry(request.target) } : await performReopen(request.target, api));
      const said = request.kind === 'close' ? closeToast(request.target.name, outcome, sample) : reopenToast(request.target.name, outcome, sample);
      (said.ok ? toast.success : toast.error)(said.title, { description: said.description });
      if (outcome.ok === false) return;
      setAsked(null);
      await onChanged(request.target.lead.id, outcome.entry);
    } finally { setBusy(false); }
  };
  return { askClose: (target: CloseTarget) => setAsked({ kind: 'close', target }), askReopen: (target: ReopenTarget) => setAsked({ kind: 'reopen', target }), busy,
    dialog: <CloseFileDialog asked={asked} busy={busy} sample={sample} onCancel={() => setAsked(null)} onConfirm={(request, reason) => void confirm(request, reason)} /> };
}
