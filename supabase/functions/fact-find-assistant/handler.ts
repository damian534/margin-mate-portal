// The whole decision path for "Ask Assistant", with sign-in, database and the outgoing call passed in so tests never
// reach the outside world. Order matters: who is asking, which deal, is the step ready, is the assistant connected,
// and only then is a request saved and sent. A request that could not be delivered is closed straight away.
import { isApproverEmail } from '../_shared/assistantAccount.ts';

/** What the assistant is asked to do on each step it can help with. */
export const ACTIONS = {
  mycrm_pack: 'enter_in_mycrm_and_send_hello_pack',
  credit_check: 'run_credit_check_and_update_liabilities',
  select_documents: 'propose_documents',
  review_documents: 'recommend_document_reviews',
} as const;
export type AssistantStep = keyof typeof ACTIONS;
export const isAssistantStep = (value: unknown): value is AssistantStep => typeof value === 'string' && Object.prototype.hasOwnProperty.call(ACTIONS, value);
export const NOT_CONNECTED = 'Assistant not connected yet';
export const NOT_REACHED = 'The assistant could not be reached. Nothing was changed; you can ask again.';

export type Created = { id: string; clientName: string; createdAt: string };
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
export interface AssistantDeps {
  /** The signed-in person, from the verified session. Null when nobody is signed in. */
  caller(): Promise<{ id: string; email: string | null; confirmed: boolean; staff: boolean } | null>;
  /** Read through the caller's own access. */
  canAccess(factFindId: string): Promise<boolean>;
  /** Checks the deal is open, earlier steps are done and nothing is already open for this step. */
  ready(factFindId: string, step: AssistantStep, callerId: string): Promise<Result<null>>;
  create(factFindId: string, step: AssistantStep, callerId: string): Promise<Result<Created>>;
  config(): { url: string; secret: string } | null;
  post(url: string, headers: Record<string, string>, body: string): Promise<boolean>;
  fail(requestId: string, reason: string): Promise<void>;
  now?(): number;
}
export type Reply = { status: number; body: Record<string, unknown> };
const reply = (status: number, body: Record<string, unknown>): Reply => ({ status, body });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** HMAC-SHA256 of "<timestamp>.<body>", in hex: the receiver recomputes it with the shared secret and rejects old timestamps. */
export async function signature(secret: string, timestamp: string, body: string) {
  const text = new TextEncoder(); const key = await crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, text.encode(`${timestamp}.${body}`)))).map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function handleAssistant(raw: unknown, deps: AssistantDeps): Promise<Reply> {
  const caller = await deps.caller();
  if (!caller) return reply(401, { error: 'Please sign in.' });
  if (!caller.staff || !caller.confirmed || !isApproverEmail(caller.email)) return reply(403, { error: 'Only Damian can ask the assistant.' });
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const { fact_find_id: findId, step } = input;
  if (typeof findId !== 'string' || !UUID.test(findId) || Object.keys(input).some(key => key !== 'fact_find_id' && key !== 'step')) return reply(400, { error: 'Unknown request.' });
  if (!isAssistantStep(step)) return reply(400, { error: 'The assistant can’t help with this step.' });
  if (!(await deps.canAccess(findId))) return reply(403, { error: 'You don’t have access to this fact find.' });
  const ready = await deps.ready(findId, step, caller.id);
  if (ready.ok === false) return reply(409, { error: ready.error });
  // Not connected: nothing is saved, so no step ever shows a request that nobody received.
  const config = deps.config();
  if (!config) return reply(503, { error: `${NOT_CONNECTED}. Nothing was sent.`, code: 'not_connected' });
  const created = await deps.create(findId, step, caller.id);
  if (created.ok === false) return reply(409, { error: created.error });
  const timestamp = new Date(deps.now?.() ?? Date.now()).toISOString();
  // Exactly these fields. Never answers, documents, links or contact details.
  const body = JSON.stringify({ request_id: created.value.id, fact_find_id: findId, client_name: created.value.clientName, step, action: ACTIONS[step], timestamp });
  let delivered = false;
  try { delivered = await deps.post(config.url, { 'Content-Type': 'application/json', 'X-Connect-Timestamp': timestamp, 'X-Connect-Signature': `sha256=${await signature(config.secret, timestamp, body)}` }, body); }
  catch { delivered = false; }
  if (!delivered) { await deps.fail(created.value.id, NOT_REACHED); return reply(502, { error: NOT_REACHED, code: 'not_reached' }); }
  return reply(200, { ok: true, request_id: created.value.id });
}
