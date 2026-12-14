import { supabase } from '@/integrations/supabase/client';

/**
 * The one lead deletion, used inside the deal and by the Onboarding delete options: the lead's notes and tasks go
 * first, then the lead itself, which takes everything saved under it (its fact find included). Contacts are never
 * touched. Throws when the lead was not deleted, so no caller reports a deletion that did not happen.
 */
export async function deleteLeadRecords(leadId: string) {
  await supabase.from('notes').delete().eq('lead_id', leadId);
  await supabase.from('tasks').delete().eq('lead_id', leadId);
  const { error, count } = await supabase.from('leads').delete({ count: 'exact' }).eq('id', leadId);
  if (error) { console.error(error); throw new Error('The lead could not be deleted. Please try again.'); }
  if (count === 0) throw new Error('The lead could not be deleted: it no longer exists or you don’t have access to it.');
}
