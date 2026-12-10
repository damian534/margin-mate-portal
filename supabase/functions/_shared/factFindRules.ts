/** Wording version stored with every consent record; bump it whenever the wording below changes. */
export const CONSENT_VERSION = 'Consent acknowledgement v2 (Dec 2026)';
export const consentIntro = (business: string) => `${business} collects and uses the information you give here to understand your situation and assess your finance needs.`;
export const consentText = (business: string) => `I consent to ${business} collecting and using my information to assess my finance needs.`;
/** Consent needs the one tick and a typed full name; no documents or approval are involved. */
export function validConsent(answers: { privacy?: boolean; typed_name?: string }) {
  return answers.privacy === true && (answers.typed_name?.trim().length ?? 0) >= 2;
}
/** What is still missing on the consent screen, in the order shown, each with the control it belongs to. */
export function consentProblems(answers: { privacy?: boolean; typed_name?: string }) {
  const out: { field: string; text: string }[] = [];
  if (answers.privacy !== true) out.push({ field: 'privacy', text: 'Please tick the consent box.' });
  if ((answers.typed_name?.trim().length ?? 0) < 2) out.push({ field: 'typed_name', text: 'Please type your full name.' });
  return out;
}
