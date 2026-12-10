// Shared, dependency-free rules for the document stage that follows a signed
// client Fact Find. Imported by both the browser app and the fact-find function
// so the client, the server and the broker views agree on the checklist.

export const PURPOSES = [['buying', 'Buying'], ['refinancing', 'Refinancing'], ['building', 'Building'], ['investing', 'Investing'], ['other', 'Other']] as const;
export const ID_TYPES = [['licence', 'Driver licence'], ['passport', 'Passport']] as const;
export const MAX_FILES_PER_ITEM = 10;
export const purposeLabel = (value?: string | null) => PURPOSES.find(p => p[0] === value)?.[1] ?? '';

export type DocItem = { key: string; group: 'id' | 'docs'; name: string; hint: string; section: string; multiple: boolean; placeholder?: boolean; /** Asked for only if it applies; never counted as missing. */ optional?: boolean };
export type DocUpload = { item: string | null; status?: string | null; rejection_reason?: string | null; files: { id: string; file_name?: string; uploaded_at?: string; test?: boolean }[] };
export type DocState = { purpose: string | null; id_type: string | null; uploads: DocUpload[] };
type Answers = { addresses?: { living?: string }[]; jobs?: { type?: string }[]; properties?: unknown[] };

const item = (key: string, group: DocItem['group'], name: string, hint: string, section: string, multiple = false): DocItem => ({ key, group, name, hint, section, multiple });

/**
 * The tailored checklist: photo ID, then documents chosen from the purpose and
 * the signed answers. Returns null until the client has chosen a purpose.
 */
export function documentChecklist(purpose: string | null | undefined, idType: string | null | undefined, answers: Answers | null | undefined): DocItem[] | null {
  if (!PURPOSES.some(p => p[0] === purpose)) return null;
  const a = answers ?? {};
  const list: DocItem[] = idType === 'licence'
    ? [item('licence_front', 'id', 'Driver licence — front', 'A clear photo of the front of your current licence.', 'Identity'), item('licence_back', 'id', 'Driver licence — back', 'A clear photo of the back of the same licence.', 'Identity')]
    : idType === 'passport'
      ? [item('passport', 'id', 'Passport photo page', 'A clear photo of the page with your photo and details.', 'Identity')]
      : [{ ...item('photo_id', 'id', 'Photo ID', 'Driver licence (front and back) or passport photo page.', 'Identity'), placeholder: true }];
  const selfEmployed = a.jobs?.[0]?.type === 'self_employed';
  // Self-employed clients have no payslips: they are asked for tax returns, Notices of Assessment and BAS instead.
  if (!selfEmployed) list.push(
    item('payslip_recent', 'docs', 'Most recent payslip', 'Your latest payslip showing year-to-date income.', 'Income'),
    item('payslip_previous', 'docs', 'Previous payslip', 'The payslip from the pay period before your latest one.', 'Income'),
  );
  list.push(
    item('bank_statements', 'docs', 'Bank statements — last 3 months', 'All of your accounts, covering the last 3 months. Add a file for each account.', 'Bank Statements', true),
  );
  if (purpose === 'refinancing') list.push(item('loan_statements', 'docs', 'Existing loan statements', 'Recent statements for each loan you want to refinance.', 'Bank Statements', true));
  if ((a.properties ?? []).length > 0) list.push(item('rates_notice', 'docs', 'Council rates notice', 'The latest rates notice for each property you own.', 'Additional', true));
  if (a.addresses?.[0]?.living === 'rent') list.push(item('rental_ledger', 'docs', 'Rental ledger', 'A ledger from your agent or landlord showing your rent payments.', 'Additional', true));
  if (purpose === 'buying') list.push(item('contract_of_sale', 'docs', 'Contract of sale', 'The signed contract for the property you are buying, if you have it.', 'Additional', true));
  if (selfEmployed) list.push(
    item('tax_returns', 'docs', 'Tax returns — last 2 years', 'Your personal and business tax returns for the last two financial years.', 'Tax Returns', true),
    item('noa', 'docs', 'ATO Notices of Assessment', 'The Notice of Assessment the ATO sent for each of those two years.', 'Tax Returns', true),
    { ...item('bas', 'docs', 'BAS statements (if applicable)', 'Only if you’re registered for GST: your BAS statements for the last 12 months. Skip this if it doesn’t apply.', 'Tax Returns', true), optional: true },
  );
  return list;
}

/** An item is complete once it has at least one file that the broker has not sent back. */
export function itemComplete(key: string, uploads: DocUpload[]) {
  const upload = uploads.find(u => u.item === key);
  return !!upload && upload.files.length > 0 && upload.status !== 'rejected';
}

/** Overall completion: complete items out of all checklist items, photo ID included. */
export function documentProgress(items: DocItem[], uploads: DocUpload[]) {
  const required = items.filter(i => !i.optional);
  const missing = required.filter(i => !itemComplete(i.key, uploads));
  const idItems = items.filter(i => i.group === 'id');
  return { total: required.length, complete: required.length - missing.length, missing: missing.map(i => i.name), idReceived: idItems.length > 0 && idItems.every(i => itemComplete(i.key, uploads)) };
}

/** Checklist keys for each photo ID type. Only the chosen type's items count toward ID received. */
export const ID_ITEMS: Record<string, { key: string; name: string }[]> = {
  licence: [{ key: 'licence_front', name: 'Driver licence — front' }, { key: 'licence_back', name: 'Driver licence — back' }],
  passport: [{ key: 'passport', name: 'Passport photo page' }],
};
export const SUPERSEDED_SUFFIX = ' (superseded)';
/** ID files uploaded under a type the client has since switched away from: kept on file, but never counted. */
export function supersededId(idType: string | null | undefined, uploads: DocUpload[]): { label: string; files: number } | null {
  const other = Object.keys(ID_ITEMS).find(type => type !== idType && ID_ITEMS[type].some(i => uploads.some(u => u.item === i.key && u.files.length > 0)));
  if (!idType || !other) return null;
  const files = ID_ITEMS[other].reduce((n, i) => n + (uploads.find(u => u.item === i.key)?.files.length ?? 0), 0);
  return { label: ID_TYPES.find(t => t[0] === other)?.[1] ?? other, files };
}
