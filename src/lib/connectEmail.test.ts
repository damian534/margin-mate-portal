// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { DOCUMENT_REQUEST_SUBJECT, LINK_TEXT, SECURE_LINK, documentRequestBody, emailProblems, generalBody, insertLinkToken, isSingleEmail, renderEmailHtml, renderEmailText, sendWarnings, senderFor } from '../../supabase/functions/_shared/connectEmail';
import { auditFactFind, handleConnectEmail, type Caller, type Deps, type EmailContext, type EmailRecord, type Outgoing, type SendOutcome } from '../../supabase/functions/send-connect-email/handler';
import { auditTrail, awaitingReview, type FactFindRow } from './factFindBroker';
import { applyRequest, basicPreset, requestable, requestedLabels } from './factFindRequest';
import { sampleFactFinds } from './factFindSamples';

const URL = 'https://connect.margin.com.au/fact-find/' + 'ab'.repeat(32);

describe('document request template', () => {
  const items = ['Photo ID — driver licence (front and back) or passport', 'Medicare card', 'Most recent payslip'];
  const body = documentRequestBody({ firstName: 'Alex', items, brokerName: 'Sample Broker' });
  it('lists exactly the requested documents, one bullet each, in order', () => {
    expect(body.split('\n').filter(line => line.startsWith('• '))).toEqual(items.map(item => `• ${item}`));
  });
  it('greets by first name, puts the link token on its own line, invites replies and signs off as the broker and Margin', () => {
    const lines = body.split('\n');
    expect(lines[0]).toBe('Hi Alex,');
    expect(lines).toContain(SECURE_LINK);
    expect(body).toContain('reply to this email');
    expect(lines.slice(-3)).toEqual(['Kind regards,', 'Sample Broker', 'Margin']);
    expect(DOCUMENT_REQUEST_SUBJECT).toBe('Documents needed for your application — Margin Connect');
  });
  it('takes its list from what is currently requested on the fact find', () => {
    const find = sampleFactFinds().find(item => awaitingReview(item))!; const applicant = requestable(find)[0];
    const chosen = basicPreset(applicant);
    const requested = applyRequest(find, { [applicant.id]: { items: chosen, custom: [{ key: 'custom_abcdef1234', name: 'Gift letter' }].filter(() => false) } }, 'Sample Broker').find;
    const labels = requestedLabels(requested.fact_find_applicants.find(person => person.id === applicant.id)!, requested.doc_purpose);
    expect(labels.length).toBe(chosen.length);
    expect(labels).toContain('Medicare card');
    expect(documentRequestBody({ firstName: 'A', items: labels }).split('\n').filter(line => line.startsWith('• '))).toEqual(labels.map(label => `• ${label}`));
  });
  it('general email is only a greeting and the sign-off, with no link', () => {
    const general = generalBody({ firstName: 'Alex', brokerName: 'Sample Broker' });
    expect(general.split('\n').filter(Boolean)).toEqual(['Hi Alex,', 'Kind regards,', 'Sample Broker', 'Margin']);
    expect(general).not.toContain(SECURE_LINK);
  });
});

describe('rendering', () => {
  it('shows the token as a hyperlink with readable text and never the raw address in the HTML', () => {
    const html = renderEmailHtml(`Hi,\n\n${SECURE_LINK}\n\nThanks`, 'document_request', URL);
    expect(html).toContain(`<a href="${URL}"`);
    expect(html).toContain('>Upload your documents securely</a>');
    expect(html.replace(/href="[^"]*"/g, '')).not.toContain(URL);
    expect(html).not.toContain(SECURE_LINK);
    expect(renderEmailHtml(SECURE_LINK, 'general', URL)).toContain('>Open your secure Margin Connect link</a>');
  });
  it('writes the address after the link text in the plain-text version', () => {
    expect(renderEmailText(`See ${SECURE_LINK}`, 'general', URL)).toBe(`See ${LINK_TEXT.general}: ${URL}`);
  });
  it('escapes everything the broker types', () => {
    const html = renderEmailHtml('<script>alert(1)</script> & "quotes" <a href="https://evil.example">x</a>\n• <b>bold</b>', 'general', null);
    expect(html).not.toMatch(/<script|<b>|<a href="https:\/\/evil/);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quotes&quot;');
    expect(html).toContain('<li style="margin:0 0 4px">&lt;b&gt;bold&lt;/b&gt;</li>');
  });
  it('keeps line breaks, separates paragraphs and turns bullet lines into a list', () => {
    const html = renderEmailHtml('Line one\nLine two\n\n• First\n- Second\n\nBye', 'general', null);
    expect(html).toContain('Line one<br>Line two</p>');
    expect(html.match(/<li /g)).toHaveLength(2);
    expect(html).toMatch(/<\/ul><p[^>]*>Bye<\/p>/);
  });
  it('inserts the token at the cursor, replacing a selection, on a line of its own', () => {
    expect(insertLinkToken('Hello world', 6, 11)).toEqual({ body: `Hello\n\n${SECURE_LINK}`, cursor: 7 + SECURE_LINK.length });
    expect(insertLinkToken('', 0, 0)).toEqual({ body: SECURE_LINK, cursor: SECURE_LINK.length });
  });
  it('never puts the link hard against the text around it', () => {
    // The case seen live: cursor at the very end, straight after the sign-off.
    const end = insertLinkToken('Kind regards,\nDamian\nMargin', 27, 27);
    expect(end.body).toBe(`Kind regards,\nDamian\nMargin\n\n${SECURE_LINK}`);
    expect(renderEmailHtml(end.body, 'general', 'https://example.com/x')).not.toContain(`Margin${LINK_TEXT.general}`);
    expect(insertLinkToken('BeforeAfter', 6, 6).body).toBe(`Before\n\n${SECURE_LINK}\n\nAfter`);
    // Already on its own line: nothing is added.
    expect(insertLinkToken('Hi\n\n\n\nBye', 4, 4).body).toBe(`Hi\n\n${SECURE_LINK}\n\nBye`);
    expect(insertLinkToken('Hi\n', 3, 3)).toEqual({ body: `Hi\n${SECURE_LINK}`, cursor: 3 + SECURE_LINK.length });
  });
});

describe('validation and warnings', () => {
  const ok = { to: 'client@example.com', subject: 'Hello', body: 'Message', linkAvailable: true };
  it('accepts a single address and rejects lists, names and broken addresses', () => {
    expect(emailProblems(ok)).toEqual({});
    for (const to of ['', 'not-an-email', 'a@b', 'a@example.com, b@example.com', 'a@example.com;b@example.com', 'Alex <a@example.com>', 'a b@example.com']) expect(emailProblems({ ...ok, to }).to, to).toBeTruthy();
    expect(isSingleEmail('a@example.com\nBcc: x@example.com')).toBe(false);
  });
  it('rejects an empty or over-long subject and body', () => {
    expect(emailProblems({ ...ok, subject: '   ' }).subject).toBeTruthy();
    expect(emailProblems({ ...ok, subject: 'x'.repeat(201) }).subject).toBeTruthy();
    expect(emailProblems({ ...ok, body: ' \n ' }).body).toBeTruthy();
    expect(emailProblems({ ...ok, body: 'x'.repeat(10_001) }).body).toBeTruthy();
  });
  it('refuses the link token when the client holds no active link', () => {
    expect(emailProblems({ ...ok, body: `Here: ${SECURE_LINK}`, linkAvailable: false }).body).toMatch(/no active personal link/);
  });
  it('warns when the recipient is not the email on file, or a document request lost its link', () => {
    expect(sendWarnings({ to: 'Client@Example.com ', onFile: 'client@example.com', kind: 'document_request', body: SECURE_LINK })).toEqual([]);
    expect(sendWarnings({ to: 'other@example.com', onFile: 'client@example.com', kind: 'general', body: 'x' })).toHaveLength(1);
    expect(sendWarnings({ to: 'client@example.com', onFile: 'client@example.com', kind: 'document_request', body: 'no link' })[0]).toMatch(/secure link/);
  });
  it('builds the sender the way milestone emails do', () => {
    expect(senderFor('Damian Medici', 'damian@margin.com.au')).toEqual({ from: 'Damian Medici <damian@margin.com.au>', replyTo: 'damian@margin.com.au' });
    expect(senderFor('Sam <Staff>', 'sam@gmail.com')).toEqual({ from: 'Sam Staff <notifications@margin.com.au>', replyTo: 'sam@gmail.com' });
    expect(senderFor(null, null)).toEqual({ from: 'Margin Finance <notifications@margin.com.au>', replyTo: null });
  });
});

// The send path with sign-in, the database and Resend all replaced by fakes: nothing is ever sent from a test.
const LEAD = '11111111-1111-4111-8111-111111111111'; const FIND = '22222222-2222-4222-8222-222222222222'; const ATTEMPT = '33333333-3333-4333-8333-333333333333';
const broker: Caller = { id: 'user-1', email: 'damian@margin.com.au', name: 'Damian Medici', roles: ['broker'] };
const withLink: EmailContext = { leadId: LEAD, factFindId: FIND, clientEmail: 'client@example.com', clientFirstName: 'Alex', link: { factFindId: FIND, applicantId: 'app-1', expiresAt: '2027-01-01T00:00:00Z' } };
function world(options: { caller?: Caller | null; context?: EmailContext | null; outcome?: SendOutcome; record?: () => Promise<boolean> } = {}) {
  const sent: Outgoing[] = []; const records: EmailRecord[] = []; const dropped: string[] = [];
  const deps: Deps = {
    caller: vi.fn(async () => options.caller === undefined ? broker : options.caller),
    context: vi.fn(async () => options.context === undefined ? withLink : options.context),
    mintLink: vi.fn(async () => ({ id: 'link-9', url: URL, created: true })),
    dropLink: vi.fn(async (id: string) => { dropped.push(id); }),
    send: vi.fn(async (email: Outgoing) => { sent.push(email); return options.outcome ?? { ok: true as const, id: 'resend-1' }; }),
    record: vi.fn(async (entry: EmailRecord) => { if (options.record) return options.record(); records.push(entry); return true; }),
  };
  return { deps, sent, records, dropped };
}
const request = (patch: Record<string, unknown> = {}) => ({ action: 'send', fact_find_id: FIND, kind: 'document_request', to: 'client@example.com', subject: 'Docs', body: `Hi\n${SECURE_LINK}`, attempt_id: ATTEMPT, ...patch });

describe('send-connect-email', () => {
  it('rejects callers who are not signed in, referrers, and brokers without access to the deal', async () => {
    for (const [options, status] of [[{ caller: null }, 401], [{ caller: { ...broker, roles: ['referral_partner'] } }, 403], [{ caller: { ...broker, roles: [] } }, 403], [{ context: null }, 403]] as [Parameters<typeof world>[0], number][]) {
      const w = world(options);
      expect((await handleConnectEmail(request(), w.deps)).status).toBe(status);
      expect(w.deps.send).not.toHaveBeenCalled(); expect(w.deps.mintLink).not.toHaveBeenCalled(); expect(w.records).toEqual([]);
    }
  });
  it('rejects a bad recipient, an empty subject or body, and a missing target, without sending', async () => {
    for (const patch of [{ to: 'a@example.com, b@example.com' }, { to: 'nope' }, { subject: ' ' }, { body: '' }, { kind: 'newsletter' }, { attempt_id: 'x' }, { fact_find_id: 'not-a-uuid' }]) {
      const w = world();
      expect((await handleConnectEmail(request(patch), w.deps)).status, JSON.stringify(patch)).toBe(400);
      expect(w.deps.send).not.toHaveBeenCalled(); expect(w.deps.mintLink).not.toHaveBeenCalled();
    }
  });
  it('preparing the composer reads the sender and client and never creates a link, sends or records', async () => {
    const w = world();
    const result = await handleConnectEmail({ action: 'prepare', fact_find_id: FIND }, w.deps);
    expect(result.body).toMatchObject({ from: 'Damian Medici <damian@margin.com.au>', reply_to: 'damian@margin.com.au', client_email: 'client@example.com', link_available: true });
    expect(w.deps.mintLink).not.toHaveBeenCalled(); expect(w.deps.send).not.toHaveBeenCalled(); expect(w.deps.record).not.toHaveBeenCalled();
  });
  it('on success sends once with the broker as reply-to and records the audit and timeline entry without the body or link', async () => {
    const w = world();
    const result = await handleConnectEmail(request(), w.deps);
    expect(result).toMatchObject({ status: 200, body: { sent: true, logged: true, link_included: true } });
    expect(w.sent).toHaveLength(1);
    expect(w.sent[0]).toMatchObject({ from: 'Damian Medici <damian@margin.com.au>', replyTo: 'damian@margin.com.au', to: 'client@example.com', subject: 'Docs', idempotencyKey: `connect-email-${ATTEMPT}` });
    expect(w.sent[0].html).toContain('>Upload your documents securely</a>');
    expect(w.sent[0].text).toContain(URL);
    expect(w.records).toEqual([{ leadId: LEAD, factFindId: FIND, actor: 'user-1', kind: 'document_request', to: 'client@example.com', subject: 'Docs', resendId: 'resend-1', linkId: 'link-9', offFile: false }]);
    expect(JSON.stringify(w.records)).not.toContain(URL);
    expect(JSON.stringify(result.body)).not.toContain(URL);
  });
  it('never takes the sender, link or deal from the browser', async () => {
    const w = world();
    await handleConnectEmail(request({ from: 'Evil <evil@example.com>', reply_to: 'evil@example.com', link: 'https://evil.example', lead_id: '99999999-9999-4999-8999-999999999999' }), w.deps);
    expect(w.sent[0].from).toBe('Damian Medici <damian@margin.com.au>');
    expect(w.sent[0].html).not.toContain('evil');
    expect(w.deps.context).toHaveBeenCalledWith({ factFindId: FIND });
  });
  it('creates a link only when the body holds the token, and refuses the token without an active link', async () => {
    const plain = world();
    expect((await handleConnectEmail(request({ kind: 'general', body: 'Just a note' }), plain.deps)).body).toMatchObject({ sent: true, link_included: false });
    expect(plain.deps.mintLink).not.toHaveBeenCalled(); expect(plain.records[0].linkId).toBeNull();
    const none = world({ context: { ...withLink, link: null } });
    expect((await handleConnectEmail(request(), none.deps)).status).toBe(400);
    expect(none.deps.mintLink).not.toHaveBeenCalled(); expect(none.deps.send).not.toHaveBeenCalled();
  });
  it('records nothing as sent when Resend refuses, and removes the link made for that email', async () => {
    const w = world({ outcome: { ok: false, status: 422, detail: 'Invalid `to` field' } });
    const result = await handleConnectEmail(request(), w.deps);
    expect(result.status).toBe(502); expect(result.body.sent).toBe(false); expect(String(result.body.error)).toMatch(/was not sent/);
    expect(w.deps.record).not.toHaveBeenCalled(); expect(w.dropped).toEqual(['link-9']);
  });
  it('keeps the link and asks for the same attempt again when no answer came back, and never drops a link on a duplicate attempt', async () => {
    const unknown = world({ outcome: { ok: false, status: 0, detail: 'TimeoutError' } });
    const result = await handleConnectEmail(request(), unknown.deps);
    expect(result.status).toBe(504); expect(result.body.sent).toBeNull(); expect(unknown.dropped).toEqual([]); expect(unknown.deps.record).not.toHaveBeenCalled();
    const duplicate = world({ outcome: { ok: false, status: 409, detail: 'concurrent' } });
    expect((await handleConnectEmail(request(), duplicate.deps)).status).toBe(409);
    expect(duplicate.dropped).toEqual([]); expect(duplicate.deps.record).not.toHaveBeenCalled();
  });
  it('says the email was sent when only the recording failed', async () => {
    const w = world({ record: async () => { throw new Error('db down'); } });
    expect(await handleConnectEmail(request(), w.deps)).toMatchObject({ status: 200, body: { sent: true, logged: false } });
    expect(w.dropped).toEqual([]);
  });
  it('flags a recipient that is not the email on file, and files a deal email with a link under its fact find', async () => {
    const w = world({ context: { ...withLink, factFindId: null } });
    await handleConnectEmail(request({ fact_find_id: undefined, lead_id: LEAD, kind: 'general', to: 'other@example.com' }), w.deps);
    expect(w.records[0]).toMatchObject({ offFile: true, factFindId: FIND, kind: 'general' });
    const noFind = world({ context: { ...withLink, factFindId: null, link: null } });
    await handleConnectEmail(request({ fact_find_id: undefined, lead_id: LEAD, kind: 'general', body: 'Hello' }), noFind.deps);
    expect(noFind.records[0].factFindId).toBeNull();
  });
  it('records a deal-view email without the link in the fact find audit trail whenever the deal has a fact find', async () => {
    // Sent from the deal view, the deal's own fact find is the one the email is filed under.
    expect(auditFactFind(null, FIND)).toBe(FIND);
    expect(auditFactFind(FIND, 'another')).toBe(FIND);
    expect(auditFactFind(null, undefined)).toBeNull();
    const w = world({ context: { ...withLink, factFindId: auditFactFind(null, FIND) } });
    const res = await handleConnectEmail(request({ fact_find_id: undefined, lead_id: LEAD, kind: 'general', body: 'Hello, no link here' }), w.deps);
    expect(res.body).toMatchObject({ sent: true, logged: true, link_included: false });
    expect(w.deps.mintLink).not.toHaveBeenCalled();
    expect(w.records).toEqual([expect.objectContaining({ leadId: LEAD, factFindId: FIND, kind: 'general', linkId: null })]);
    // A refused send still records nothing, in the audit trail or on the timeline.
    const refused = world({ context: { ...withLink, factFindId: FIND }, outcome: { ok: false, status: 422, detail: 'Rejected' } });
    const failed = await handleConnectEmail(request({ fact_find_id: undefined, lead_id: LEAD, kind: 'general', body: 'Hello, no link here' }), refused.deps);
    expect(failed.body.sent).toBe(false);
    expect(refused.records).toEqual([]);
  });
});

describe('fact find audit trail', () => {
  it('lists a sent email once, with the link it carried folded into that line', () => {
    const base = sampleFactFinds()[0]; const applicant = base.fact_find_applicants[0];
    const find: FactFindRow = { ...base, email_history: [{ at: '2026-12-14T01:00:00Z', by_name: 'Damian Medici', kind: 'document_request', to: 'client@example.com', subject: 'Docs', link_included: true, link_id: 'email-link' }],
      fact_find_applicants: [{ ...applicant, fact_find_links: [...(applicant.fact_find_links ?? []), { id: 'email-link', created_at: '2026-12-14T01:00:00Z', expires_at: '2027-01-01T00:00:00Z', revoked_at: null, sent_to: null }] }] };
    const trail = auditTrail(find);
    expect(trail.filter(event => event.kind === 'email').map(event => event.text)).toEqual(['Document request email sent to client@example.com — by Damian Medici · Subject: “Docs” · secure link included']);
    expect(trail.filter(event => event.kind === 'link')).toHaveLength(auditTrail(base).filter(event => event.kind === 'link').length);
  });
});
