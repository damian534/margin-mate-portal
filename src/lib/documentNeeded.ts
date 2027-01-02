// The saves behind “Not needed” and “Copy link”. Access is decided by the database and the fact-find function, never here.
import { supabase } from '@/integrations/supabase/client';
import { factFindCall } from './factFindApi';

/** Marks one document as not needed (with a reason) or needed again. The database records it in the history; nothing is ever sent. */
export async function setDocumentNeeded(target: { applicantId: string; key: string } | { requestId: string }, needed: boolean, reason = '') {
  const { error } = await supabase.rpc('document_set_needed', { _needed: needed, _reason: needed ? undefined : reason, ...('requestId' in target ? { _request_id: target.requestId } : { _applicant_id: target.applicantId, _key: target.key }) });
  if (error) throw new Error(error.code === '42501' ? 'You don’t have access to change this document.' : error.code === '22023' ? error.message : 'Could not save this. Please try again.');
}
/** A working personal link for one applicant. Raw links are never stored, so each copy makes another; earlier ones keep working. */
export async function personalUploadLink(applicantId: string, sample?: 'jordan' | 'riley') {
  if (sample) return `${window.location.origin}/fact-find/${sample === 'riley' ? 'preview-partner' : 'preview'}#documents`;
  const { token } = await factFindCall({ action: 'link', applicant_id: applicantId });
  return `${window.location.origin}/fact-find/${token}#documents`;
}
/** The deal's own upload page, for someone with no place on a fact find. */
export async function dealUploadLink(leadId: string, applicantId: string | null, sample: boolean) {
  const url = (token: string) => `${window.location.origin}/client-portal/${token}?view=documents${applicantId ? `&applicant=${applicantId}` : ''}`;
  if (sample) return url('preview');
  const found = await supabase.from('client_portal_tokens').select('token,expires_at').eq('lead_id', leadId).eq('is_active', true).order('created_at', { ascending: false }).limit(5);
  const live = (found.data ?? []).find(row => !row.expires_at || Date.parse(row.expires_at) > Date.now()); if (live) return url(live.token);
  const { data: auth } = await supabase.auth.getUser(); const made = found.error ? found : await supabase.from('client_portal_tokens').insert({ lead_id: leadId, created_by: auth?.user?.id }).select('token').single();
  if (made.error || !made.data || Array.isArray(made.data)) throw new Error('The link could not be made. Please try again.');
  return url(made.data.token);
}
