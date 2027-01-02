// A person's own upload link for an email. Anyone on the deal's fact find gets a fact find link, which opens every document
// asked of them; only someone without one keeps the deal's upload page. Raw links are never stored, so each email makes its own.
import { factFindPersonFor } from './personDocuments.ts';

const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (value: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
export type PersonalUpload = { url: string; /** Takes the link back when its email was refused. */ drop: () => Promise<void> };
/**
 * Null when this person has no place on a fact find. Throws when that could not be checked, so nobody is emailed a second kind
 * of link by mistake. The same attempt always gives the same link, so a retried email is word for word the same.
 */
// deno-lint-ignore no-explicit-any
export async function personalUpload(db: any, { leadId, dealApplicantId, baseUrl, attempt, secret }: { leadId: string; dealApplicantId: string | null; baseUrl: string; attempt: string | null; secret: string }): Promise<PersonalUpload | null> {
  const [find, deal] = await Promise.all([
    db.from('fact_finds').select('id,fact_find_applicants(id,name,email,display_order,source_applicant_id)').eq('deal_id', leadId).maybeSingle(),
    db.from('lead_applicants').select('id,name,email,display_order').eq('lead_id', leadId),
  ]);
  if (find.error || deal.error) throw new Error('The upload link could not be prepared. Nothing was sent. Please try again.');
  const person = factFindPersonFor(find.data?.fact_find_applicants ?? [], deal.data ?? [], dealApplicantId);
  if (!person) return null;
  let token = hex(crypto.getRandomValues(new Uint8Array(32)).buffer as ArrayBuffer);
  if (attempt) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    token = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`upload-link:${person.id}:${attempt}`)));
  }
  const token_hash = await sha256(token); const made = await db.from('fact_find_links').insert({ applicant_id: person.id, token_hash }).select('id').single();
  if (made.error && !(attempt && made.error.code === '23505')) throw new Error('The upload link could not be prepared. Nothing was sent. Please try again.');
  return { url: `${baseUrl.replace(/\/$/, '')}/fact-find/${token}#documents`, drop: async () => { if (made.data) await db.from('fact_find_links').delete().eq('id', made.data.id); } };
}
