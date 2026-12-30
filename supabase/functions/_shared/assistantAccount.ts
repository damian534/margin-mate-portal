// The two sign-ins the Next steps assistant depends on. Always compare the verified sign-in email (auth), never a
// profile field or anything sent by the browser. The database functions check the same two accounts themselves.
// Dependency-free so the browser and its tests can import it.
export const ASSISTANT_EMAIL = 'damian+onboarding@margin.com.au';
export const APPROVER_EMAIL = 'damian@margin.com.au';
const same = (email: unknown, account: string) => typeof email === 'string' && email.trim().toLowerCase() === account;
export const isAssistantEmail = (email: unknown) => same(email, ASSISTANT_EMAIL);
export const isApproverEmail = (email: unknown) => same(email, APPROVER_EMAIL);
export const ASSISTANT_REFUSED = 'The assistant account cannot do this. It needs Damian or a team member.';
/** The reply for the assistant's account on anything that emails a client or records a person's decision. */
export const assistantRefusedResponse = (headers: Record<string, string>) =>
  new Response(JSON.stringify({ error: ASSISTANT_REFUSED }), { status: 403, headers: { ...headers, 'Content-Type': 'application/json' } });
