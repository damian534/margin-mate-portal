// The deal's own document request emails (ordinary and lender/MIR). Dependency-free: the send functions, the staff preview and
// sample mode all render from here, so what staff check is what the applicant receives.
import { dealRecipient, type DealLead, type DealPerson } from './documentRecipients.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export type SendTarget = { ok: true; email: string; name: string; applicantId: string | null } | { ok: false; error: string };
/**
 * Who a request goes to. The saved applicant decides the name, address and link; `expected` is only what staff saw on screen,
 * and the send is refused when it no longer matches, so nobody is emailed at an address that was not checked.
 */
export function requestTarget(lead: DealLead, deal: DealPerson[], applicantId: string | null, expected?: string | null): SendTarget {
  const person = dealRecipient(lead, deal, applicantId);
  if (!person) return { ok: false, error: 'This applicant is no longer on the deal. Nothing was sent.' };
  if (!person.email) return { ok: false, error: `${person.name || 'This applicant'} has no valid email address. Nothing was sent.` };
  if (expected && expected.trim().toLowerCase() !== person.email.toLowerCase()) return { ok: false, error: `The email address saved for ${person.name} has changed. Close this window and open it again to check it. Nothing was sent.` };
  return { ok: true, email: person.email, name: person.name, applicantId: person.applicantId };
}
/** Each applicant's link opens their own documents only. */
export const applicantPortalUrl = (base: string, token: string, applicantId: string | null) => `${base.replace(/\/$/, '')}/client-portal/${encodeURIComponent(token)}?view=documents${applicantId ? `&applicant=${encodeURIComponent(applicantId)}` : ''}`;
/** The same attempt for the same applicant is one email, however often it is retried. Null for older pages that send no attempt. */
export const attemptKey = (kind: 'deal' | 'mir', attemptId: unknown, applicantId: string | null) => typeof attemptId === 'string' && UUID.test(attemptId) ? `${kind}-documents-${attemptId}-${applicantId ?? 'main'}` : null;
export const documentsSubject = (name: string, rejected: number) => rejected ? `${name} — Action required: ${rejected} document${rejected === 1 ? '' : 's'} need re-uploading` : `${name} — Documents requested by Margin Finance`;
export const mirSubject = (name: string, lender?: string) => `${name} — Additional documents requested${lender ? ` (${lender})` : ''}`;

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const SECTION_ORDER = ['Identity', 'Income', 'Bank Statements', 'Tax Returns', 'Additional', 'Other'];

export function buildDocumentsEmailHtml(
  clientName: string,
  portalUrl: string,
  brokerName: string,
  groups: { section: string; names: string[] }[],
  rejected: { name: string; reason: string }[] = [],
): string {
  const orderedGroups = [...groups]
    .filter(g => g.names.length > 0)
    .sort((a, b) => {
      const ai = SECTION_ORDER.indexOf(a.section);
      const bi = SECTION_ORDER.indexOf(b.section);
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    });
  const groupedHtml = orderedGroups.length
    ? orderedGroups.map(g => `
        <div class="doc-group">
          <h4 class="doc-group-title">${g.section.replace(/</g, '&lt;')}</h4>
          <ul class="doc-list">${g.names.map(n => `<li>${n.replace(/</g, '&lt;')}</li>`).join('')}</ul>
        </div>`).join('')
    : '<p class="body-text">Your broker will list the required documents inside the portal.</p>';
  const rejectedHtml = rejected.length
    ? `
      <div class="doc-section" style="background:#fef2f2; border-color:#fecaca;">
        <h3 style="color:#b91c1c;">⚠️ Action required — please re-upload</h3>
        <p class="body-text" style="margin:0 0 12px;">The following document${rejected.length === 1 ? '' : 's'} could not be accepted. Please review the reason and upload a replacement via the portal.</p>
        <ul class="doc-list" style="list-style:none; padding:0;">
          ${rejected.map(r => `
            <li style="margin:0 0 12px; padding:12px 14px; background:#fff; border:1px solid #fecaca; border-radius:6px;">
              <div style="font-weight:600; color:#1a1a1a; font-size:14px;">${r.name.replace(/</g, '&lt;')}</div>
              ${r.reason ? `<div style="font-size:13px; color:#b91c1c; margin-top:4px;"><strong>Reason:</strong> ${r.reason.replace(/</g, '&lt;')}</div>` : ''}
            </li>`).join('')}
        </ul>
      </div>`
    : '';
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    body { margin:0; padding:0; background:#f5f5f5; font-family:'Poppins',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; }
    .container { max-width:600px; margin:0 auto; background:#ffffff; }
    .header { padding:32px 40px 24px; text-align:center; border-bottom:3px solid #e63946; }
    .header h1 { margin:0; font-size:24px; font-weight:700; color:#1a1a1a; }
    .body-content { padding:32px 40px; }
    .greeting { font-size:18px; font-weight:600; color:#1a1a1a; margin:0 0 16px; }
    .body-text { font-size:15px; line-height:1.6; color:#4a4a4a; margin:0 0 16px; }
    .cta-container { text-align:center; margin:32px 0; }
    .cta-btn { display:inline-block; background:#e63946; color:#fff !important; padding:14px 40px; border-radius:8px; text-decoration:none; font-size:16px; font-weight:600; }
    .doc-section { background:#fafafa; border-radius:8px; padding:20px 24px; margin:24px 0; border:1px solid #eee; }
    .doc-section h3 { margin:0 0 12px; font-size:15px; font-weight:600; color:#1a1a1a; }
    .doc-group { margin:0 0 16px; }
    .doc-group:last-child { margin-bottom:0; }
    .doc-group-title { margin:0 0 6px; font-size:13px; font-weight:600; color:#e63946; text-transform:uppercase; letter-spacing:0.4px; }
    .doc-list { margin:0; padding:0 0 0 20px; }
    .doc-list li { font-size:14px; line-height:1.8; color:#4a4a4a; }
    .footer { padding:24px 40px; text-align:center; border-top:1px solid #eee; }
    .footer p { font-size:12px; color:#999; margin:4px 0; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1><span style="color:#1a1a1a;">Margin Connect</span></h1>
    </div>
    <div class="body-content">
      <p class="greeting">Hi ${clientName},</p>
      <p class="body-text">
        ${brokerName ? `${brokerName} has requested some documents from you to progress your application.` : 'Your broker has requested some documents from you to progress your application.'}
      </p>
      <p class="body-text">Please use the secure link below to upload the requested documents.</p>
      <div class="cta-container">
        <a href="${portalUrl}" class="cta-btn">Upload My Documents</a>
      </div>
      ${rejectedHtml}
      <div class="doc-section">
        <h3>📄 Documents requested:</h3>
        ${groupedHtml}
      </div>
      <p class="body-text">If you have any questions, please reply to this email or contact your broker${brokerName ? `, ${brokerName}` : ''} directly.</p>
      <p class="body-text">This link is unique to you — please do not share it.</p>
    </div>
    <div class="footer">
      <p>Margin Finance — Making every connection count</p>
      <p>This is an automated message. Please contact your broker directly for assistance.</p>
    </div>
  </div>
</body>
</html>`;
}

export function buildMirEmailHtml(opts: {
  clientName: string;
  portalUrl: string;
  brokerName: string;
  fromName: string;
  lender?: string;
  message?: string;
  documents: string[];
}) {
  const { clientName, portalUrl, brokerName, fromName, lender, message, documents } = opts;
  const messageHtml = message
    ? `<p class="body-text" style="white-space:pre-wrap;">${escapeHtml(message)}</p>`
    : `<p class="body-text">The bank has come back to us requesting a few extra documents to progress your application. Could you please upload the items listed below as soon as possible so we can keep things moving?</p>`;

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { margin:0; padding:0; background:#f5f5f5; font-family:'Poppins',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; }
  .container { max-width:600px; margin:0 auto; background:#fff; }
  .header { padding:32px 40px 24px; text-align:center; border-bottom:3px solid #e63946; }
  .header h1 { margin:0; font-size:24px; font-weight:700; color:#1a1a1a; }
  .mir-badge { display:inline-block; background:#fff3e0; color:#b45309; border:1px solid #fed7aa; padding:4px 10px; border-radius:999px; font-size:11px; font-weight:600; letter-spacing:0.5px; text-transform:uppercase; margin-top:10px; }
  .body-content { padding:32px 40px; }
  .greeting { font-size:18px; font-weight:600; color:#1a1a1a; margin:0 0 16px; }
  .body-text { font-size:15px; line-height:1.6; color:#4a4a4a; margin:0 0 16px; }
  .doc-section { background:#fafafa; border-radius:8px; padding:20px 24px; margin:24px 0; border:1px solid #eee; }
  .doc-section h3 { margin:0 0 12px; font-size:15px; font-weight:600; color:#1a1a1a; }
  .doc-list { margin:0; padding:0 0 0 20px; }
  .doc-list li { font-size:14px; line-height:1.8; color:#4a4a4a; }
  .cta-container { text-align:center; margin:32px 0; }
  .cta-btn { display:inline-block; background:#1a1a1a; color:#fff !important; padding:14px 40px; border-radius:8px; text-decoration:none; font-size:16px; font-weight:600; }
  .footer { padding:24px 40px; text-align:center; border-top:1px solid #eee; }
  .footer p { font-size:12px; color:#999; margin:4px 0; }
</style></head>
<body><div class="container">
  <div class="header">
    <h1>Margin Connect</h1>
    <div class="mir-badge">Lender Document Request${lender ? ` · ${escapeHtml(lender)}` : ""}</div>
  </div>
  <div class="body-content">
    <p class="greeting">Hi ${escapeHtml(clientName)},</p>
    ${messageHtml}
    <div class="doc-section">
      <h3>Documents requested</h3>
      <ul class="doc-list">
        ${documents.map(d => `<li>${escapeHtml(d)}</li>`).join("")}
      </ul>
    </div>
    <div class="cta-container">
      <a class="cta-btn" href="${portalUrl}">Upload Documents</a>
    </div>
    <p class="body-text">If you have any questions, just reply to this email and ${escapeHtml(fromName || brokerName || "your broker")} will get back to you.</p>
  </div>
  <div class="footer">
    <p>Margin Finance — Making every connection count</p>
  </div>
</div></body></html>`;
}

