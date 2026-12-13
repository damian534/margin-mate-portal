import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { UserX } from 'lucide-react';
import { toast } from 'sonner';

/** Records that the booked call did not happen. The saved time is what starts a recovery workflow, if one is switched on. */
export function MarkNoShowButton({ leadId, disabled }: { leadId: string; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const mark = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.from('leads').select('metadata').eq('id', leadId).single();
      if (error) throw error;
      const metadata = data.metadata && typeof data.metadata === 'object' && !Array.isArray(data.metadata) ? data.metadata : {};
      const { error: saveError } = await supabase.from('leads').update({ metadata: { ...metadata, calendly_no_show_at: new Date().toISOString() } }).eq('id', leadId);
      if (saveError) throw saveError;
      toast.success('Marked as a no-show');
    } catch { toast.error('Could not mark the no-show'); } finally { setBusy(false); }
  };
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild><Button variant="outline" size="sm" disabled={disabled || busy}><UserX className="w-4 h-4 mr-2" />Mark no-show</Button></AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Mark this call as a no-show?</AlertDialogTitle>
          <AlertDialogDescription>This records that the booked call did not go ahead. If a missed-call workflow is switched on, the lead will start receiving its emails.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={mark}>Mark no-show</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
