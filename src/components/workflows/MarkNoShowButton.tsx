import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { UserX } from 'lucide-react';
import { toast } from 'sonner';
import { noShowUpdate } from '@/lib/noShow';

/** Records that the booked call did not happen and moves the lead to the No Show stage, which starts a No Show workflow if one is switched on. */
export function MarkNoShowButton({ leadId, disabled, onMarked }: { leadId: string; disabled?: boolean; onMarked?: () => void }) {
  const [busy, setBusy] = useState(false);
  const mark = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.from('leads').select('metadata').eq('id', leadId).single();
      if (error) throw error;
      // One update: the no-show time and the move to the No Show stage are saved together.
      const { error: saveError } = await supabase.from('leads').update(noShowUpdate(data.metadata) as never).eq('id', leadId);
      if (saveError) throw saveError;
      toast.success('Marked as a no-show and moved to No Show');
      onMarked?.();
    } catch { toast.error('Could not mark the no-show'); } finally { setBusy(false); }
  };
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild><Button variant="outline" size="sm" disabled={disabled || busy}><UserX className="w-4 h-4 mr-2" />Mark no-show</Button></AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Mark this call as a no-show?</AlertDialogTitle>
          <AlertDialogDescription>This records that the booked call did not go ahead and moves the lead to the No Show stage. Any No Show workflow that is switched on will start for this lead.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={mark}>Mark no-show</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
