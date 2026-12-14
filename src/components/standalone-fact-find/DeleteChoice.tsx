import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { findName, type FactFindRow } from '@/lib/factFindBroker';
import { deleteOptions, deleteToast, performDelete, sampleOutcome, type DeleteChoice, type DeleteOutcome } from '@/lib/deleteChoice';
import { deleteLeadRecords } from '@/lib/deleteLead';
import { deleteFactFind } from './FactFindStage';

/**
 * The one delete dialog for a fact find's bin, wherever it is pressed: choose fact find only, lead only or both, then
 * confirm on a second step that names the client and lists exactly what goes and what stays.
 */
export function DeleteChoiceDialog({ find, busy, sample, onCancel, onConfirm }: { find: FactFindRow | null; busy: boolean; sample?: boolean; onCancel: () => void; onConfirm: (find: FactFindRow, choice: DeleteChoice) => void }) {
  const [choice, setChoice] = useState<DeleteChoice | null>(null);
  // Every opening starts at the three options, never on a confirmation left over from another client.
  useEffect(() => { setChoice(null); }, [find?.id]);
  const options = find ? deleteOptions(find) : []; const name = find ? findName(find) : ''; const picked = options.find(option => option.choice === choice);
  return <AlertDialog open={!!find} onOpenChange={open => { if (!open && !busy) onCancel(); }}>
    <AlertDialogContent className="ff-paper sm:max-w-lg max-h-[90vh] overflow-y-auto" data-testid="delete-choice-dialog" data-step={picked ? 'confirm' : 'choose'}>
      {!picked ? <>
        <AlertDialogHeader><AlertDialogTitle>What do you want to delete for {name}?</AlertDialogTitle>
          <AlertDialogDescription>Choose one. Nothing is deleted yet — the next step shows exactly what is removed and what is kept.{sample ? ' Sample mode: nothing is really deleted.' : ''}</AlertDialogDescription></AlertDialogHeader>
        <div className="space-y-2">{options.map(option => <button key={option.choice} type="button" data-testid={`delete-option-${option.choice}`} onClick={() => setChoice(option.choice)}
          className="w-full flex items-center gap-3 text-left rounded-lg border border-border bg-card p-3 hover:border-destructive/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="min-w-0 flex-1"><span className="block font-semibold text-foreground">{option.label}</span><span className="block text-sm text-muted-foreground">{option.summary}</span></span>
          <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>)}</div>
        <AlertDialogFooter><Button variant="ghost" className="h-11 sm:h-10" onClick={onCancel}>Cancel</Button></AlertDialogFooter>
      </> : <>
        <AlertDialogHeader><AlertDialogTitle>{picked.confirmTitle}</AlertDialogTitle>
          <AlertDialogDescription asChild><div className="space-y-3 text-left text-sm text-muted-foreground">
            <p><span className="font-semibold text-destructive">This cannot be undone.</span> This removes for good:</p>
            <ul className="list-disc pl-5 space-y-1" data-testid="delete-removes">{picked.removes.map(line => <li key={line}>{line}</li>)}</ul>
            <p className="font-semibold text-foreground">Kept:</p>
            <ul className="list-disc pl-5 space-y-1" data-testid="delete-keeps">{picked.keeps.map(line => <li key={line}>{line}</li>)}</ul>
            <p data-testid="delete-recorded">{picked.recorded}</p>
            {sample && <p data-testid="delete-sample">Sample mode — confirming changes this screen only. Nothing is saved or deleted.</p>}
          </div></AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:justify-between">
          <Button variant="outline" className="h-11 sm:h-10 gap-2" disabled={busy} data-testid="delete-back" onClick={() => setChoice(null)}><ArrowLeft className="w-4 h-4" />Back</Button>
          <div className="flex flex-col-reverse sm:flex-row gap-2"><Button variant="ghost" className="h-11 sm:h-10" disabled={busy} onClick={onCancel}>Cancel</Button>
            <Button variant="destructive" className="h-11 sm:h-10 gap-2" disabled={busy || !find} data-testid="confirm-delete" onClick={() => { if (find) onConfirm(find, picked.choice); }}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}{picked.action}</Button></div>
        </AlertDialogFooter>
      </>}
    </AlertDialogContent>
  </AlertDialog>;
}

/**
 * The shared delete flow behind every bin: opens the dialog, runs the chosen deletion with the existing fact-find and
 * lead delete paths (or on screen only in sample mode), says what happened, and always tells the caller so it can
 * show the true state — also after a failure.
 */
export function useDeleteChoice({ sample, onDeleted }: { sample: boolean; onDeleted: (find: FactFindRow, outcome: DeleteOutcome) => void | Promise<void> }) {
  const [target, setTarget] = useState<FactFindRow | null>(null); const [busy, setBusy] = useState(false);
  const confirm = async (find: FactFindRow, choice: DeleteChoice) => {
    setBusy(true);
    try {
      const outcome = sample ? sampleOutcome(choice) : await performDelete(choice, find, { deleteFactFind, deleteLead: deleteLeadRecords });
      const message = deleteToast(choice, findName(find), outcome, sample);
      (message.ok ? toast.success : toast.error)(message.title, { description: message.description });
      setTarget(null);
      await onDeleted(find, outcome);
    } finally { setBusy(false); }
  };
  return { ask: (find: FactFindRow) => setTarget(find), busy, dialog: <DeleteChoiceDialog find={target} busy={busy} sample={sample} onCancel={() => setTarget(null)} onConfirm={(find, choice) => void confirm(find, choice)} /> };
}
