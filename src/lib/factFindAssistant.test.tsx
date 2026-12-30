// @vitest-environment happy-dom
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const invoke = vi.fn(async (..._args: unknown[]): Promise<{ data: unknown; error: unknown }> => ({ data: { ok: true }, error: null }));
const rpc = vi.fn(async (..._args: unknown[]) => ({ data: { ok: true }, error: null }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args), functions: { invoke: (...args: unknown[]) => invoke(...args) } } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { FunctionsHttpError } from '@supabase/supabase-js';
import { handleAssistant, type AssistantDeps } from '../../supabase/functions/fact-find-assistant/handler';
import { handleConnectEmail } from '../../supabase/functions/send-connect-email/handler';
import { StepAssistant } from '@/components/standalone-fact-find/FactFindAssistant';
import { ASSISTANT_STEPS, askBlocked, selectionFrom, waitingForConsent, type AssistantRequest } from './factFindAssistant';
import type { FactFindRow } from './factFindBroker';
import { NEXT_STEPS, applyTick, currentStep, doneCount, halfDone, isTicked, nextStepLine, skippedEarlier, tickBlocked, tickOf, untickBlocked } from './factFindNextSteps';
import { sampleFactFinds } from './factFindSamples';

const at = (hour: number) => `2026-12-29T0${hour}:00:00Z`; const by = (hour: number, by_name = 'Corina Dummy') => ({ at: at(hour), by_name });
const DAMIAN = 'damian@margin.com.au'; const ASSISTANT = 'damian+onboarding@margin.com.au';
const dummy = (steps: FactFindRow['next_steps'], requests: AssistantRequest[] = []): FactFindRow => ({ ...sampleFactFinds()[5], id: '11111111-1111-4111-8111-111111111111', next_steps: steps, fact_find_assistant_requests: requests });
const request = (step: string, status: AssistantRequest['status'], extra: Partial<AssistantRequest> = {}): AssistantRequest => ({ id: `r-${step}`, step, status, reason: null, created_at: at(5), updated_at: at(5), ...extra });
const three = { review: by(1), mycrm_pack: by(2), credit_check: by(3) };
beforeEach(() => { invoke.mockClear(); rpc.mockClear(); }); afterEach(cleanup);

describe('ticks saved on the earlier five steps', () => {
  it('step 2 is done only when BOTH the MyCRM and Hello Pack ticks were made', () => {
    expect(isTicked({ review: by(1), mycrm: by(2) }, 'mycrm_pack')).toBe(false); expect(isTicked({ review: by(1), hello_pack: by(2) }, 'mycrm_pack')).toBe(false);
    const both = { review: by(1), mycrm: by(2, 'Sam Dummy'), hello_pack: by(3) };
    expect(isTicked(both, 'mycrm_pack')).toBe(true); expect(tickOf(both, 'mycrm_pack')).toEqual(by(3)); expect(currentStep(both)?.key).toBe('credit_check');
    expect(halfDone({ review: by(1), mycrm: by(2) })).toMatchObject({ ticked: 'Upload the fact find to MyCRM', missing: 'Send the Hello Pack' }); expect(halfDone(both)).toBeNull();
  });
  it('a file already past the old steps 4 and 5 keeps those ticks, shows the credit check as open and is never stuck', () => {
    const old = { review: by(1), mycrm: by(2), hello_pack: by(3), select_documents: by(4), send_request: by(5) };
    expect(isTicked(old, 'credit_check')).toBe(false); expect(skippedEarlier(old, 'credit_check')).toBe(true); expect(doneCount(old)).toBe(4);
    expect(tickBlocked(old, 'credit_check')).toBeNull(); expect(tickBlocked(old, 'review_documents')).toBe('Finish step 3 first: Credit check.');
    const checked = applyTick(old, 'credit_check', true, 'Damian Dummy', at(6)); expect(currentStep(checked)?.key).toBe('review_documents'); expect(checked.send_request).toEqual(by(5));
    expect(untickBlocked(old, 'send_request')).toBeNull(); expect(untickBlocked(old, 'mycrm_pack')).toBe('Untick step 4 first: Select the documents to request.');
  });
  it('unticking step 2 undoes both earlier ticks together, and a lone earlier tick is left alone', () => {
    expect(Object.keys(applyTick({ review: by(1), mycrm: by(2), hello_pack: by(3) }, 'mycrm_pack', false, 'x'))).toEqual(['review']);
    expect(Object.keys(applyTick({ review: by(1), mycrm: by(2), mycrm_pack: by(3) }, 'mycrm_pack', false, 'x'))).toEqual(['review', 'mycrm']);
  });
  it('the board line names the first open step, and only once every applicant has completed', () => {
    expect(nextStepLine(dummy({ review: by(1), mycrm_pack: by(2) }))).toBe('Step 3 of 7 · Credit check'); expect(nextStepLine(dummy({}))).toBe('Step 1 of 7 · Review fact find');
    expect(nextStepLine(dummy(Object.fromEntries(NEXT_STEPS.map(step => [step.key, by(1)]))))).toBe('All 7 steps done'); expect(nextStepLine(sampleFactFinds()[1])).toBeNull(); expect(nextStepLine(null)).toBeNull();
  });
});

describe('who may ask, and when', () => {
  const who = { email: DAMIAN, closed: false };
  it('is offered on steps 2, 3, 4 and 6 only', () => {
    expect(NEXT_STEPS.filter(step => (ASSISTANT_STEPS as readonly string[]).includes(step.key)).map(step => step.number)).toEqual([2, 3, 4, 6]);
    render(<>{NEXT_STEPS.map(step => <StepAssistant key={step.key} find={dummy({})} step={step.key} email={DAMIAN} closed={false} onChanged={vi.fn()} onSample={vi.fn()} onUseList={vi.fn()} onOpenDocuments={vi.fn()} />)}</>);
    expect(screen.getAllByRole('button', { name: 'Ask Assistant' })).toHaveLength(4);
  });
  it('needs Damian, an open deal, the earlier steps done and nothing already open', () => {
    expect(askBlocked(dummy(three), 'select_documents', who)).toBeNull();
    expect(askBlocked(dummy(three), 'select_documents', { ...who, email: 'corina@example.com' })).toBe('Only Damian can ask the assistant.'); expect(askBlocked(dummy(three), 'select_documents', { ...who, email: ASSISTANT })).toBe('Only Damian can ask the assistant.');
    expect(askBlocked(dummy(three), 'select_documents', { ...who, closed: true })).toBe('This deal is closed.');
    expect(askBlocked(dummy({ review: by(1) }), 'credit_check', who)).toBe('Finish step 2 first: Enter in MyCRM and send the Hello Pack.');
    for (const status of ['requested', 'in_progress', 'waiting_client', 'needs_damian'] as const) expect(askBlocked(dummy(three, [request('select_documents', status)]), 'select_documents', who)).toBe('The assistant already has this step.');
    for (const status of ['done', 'failed'] as const) expect(askBlocked(dummy(three, [request('select_documents', status)]), 'select_documents', who)).toBeNull();
  });
  it('step 3 waits for privacy consent until the assistant reports progress or the step is ticked', () => {
    const two = { review: by(1), mycrm_pack: by(2) };
    expect(waitingForConsent(dummy({ review: by(1) }))).toBe(false); expect(waitingForConsent(dummy(two))).toBe(true); expect(waitingForConsent(dummy(two, [request('credit_check', 'waiting_client')]))).toBe(true);
    expect(waitingForConsent(dummy(two, [request('credit_check', 'in_progress')]))).toBe(false); expect(waitingForConsent(dummy(three))).toBe(false);
  });
});

describe('asking on the server', () => {
  const ID = '11111111-1111-4111-8111-111111111111'; const ask = { fact_find_id: ID, step: 'select_documents' };
  const deps = <T extends Partial<AssistantDeps>>(patch: T = {} as T) => ({
    caller: vi.fn(async () => ({ id: 'u1', email: DAMIAN, confirmed: true, staff: true })), canAccess: vi.fn(async () => true), ready: vi.fn(async () => ({ ok: true as const, value: null })),
    create: vi.fn(async () => ({ ok: true as const, value: { id: 'req-1', clientName: 'Zoë Dummy', createdAt: at(5) } })), config: vi.fn(() => ({ url: 'https://assistant.example.com/hook', secret: 'dummy-secret' })),
    post: vi.fn(async (..._args: [string, Record<string, string>, string]) => true), fail: vi.fn(async () => undefined), now: () => Date.parse(at(6)), ...patch });
  it('sends one signed notice holding only the allowed fields', async () => {
    const d = deps(); expect((await handleAssistant(ask, d)).status).toBe(200);
    const [url, headers, body] = d.post.mock.calls[0]; expect(url).toBe('https://assistant.example.com/hook'); expect(d.post).toHaveBeenCalledTimes(1);
    expect(JSON.parse(body)).toEqual({ request_id: 'req-1', fact_find_id: ID, client_name: 'Zoë Dummy', step: 'select_documents', action: 'propose_documents', timestamp: '2026-12-29T06:00:00.000Z' });
    expect(headers['Content-Type']).toBe('application/json'); expect(headers['X-Connect-Timestamp']).toBe('2026-12-29T06:00:00.000Z');
    expect(headers['X-Connect-Signature']).toBeUndefined();
    expect(headers['X-Hub-Signature-256']).toBe(`sha256=${createHmac('sha256', 'dummy-secret').update(body).digest('hex')}`);
    expect(headers['X-Hub-Signature-256']).toMatch(/^sha256=[0-9a-f]{64}$/);
  });
  it('refuses anyone but Damian’s confirmed sign-in, before looking at the deal', async () => {
    const people = [null, { id: 'u', email: 'corina@example.com', confirmed: true, staff: true }, { id: 'u', email: ASSISTANT, confirmed: true, staff: true }, { id: 'u', email: DAMIAN, confirmed: false, staff: true }, { id: 'u', email: DAMIAN, confirmed: true, staff: false }];
    for (const person of people) { const d = deps({ caller: vi.fn(async () => person) }); expect((await handleAssistant(ask, d)).status).toBe(person ? 403 : 401); expect(d.canAccess).not.toHaveBeenCalled(); expect(d.create).not.toHaveBeenCalled(); expect(d.post).not.toHaveBeenCalled(); }
  });
  it('refuses other steps, deals out of reach and steps that are not ready, saving and sending nothing', async () => {
    for (const step of ['review', 'send_request', 'documents_complete', 'mycrm', 'toString']) { const d = deps(); expect((await handleAssistant({ ...ask, step }, d)).status).toBe(400); expect(d.create).not.toHaveBeenCalled(); }
    const away = deps({ canAccess: vi.fn(async () => false) }); expect((await handleAssistant(ask, away)).status).toBe(403); expect(away.create).not.toHaveBeenCalled();
    const early = deps({ ready: vi.fn(async () => ({ ok: false as const, error: 'Finish step 3 first.' })) }); expect(await handleAssistant(ask, early)).toEqual({ status: 409, body: { error: 'Finish step 3 first.' } }); expect(early.create).not.toHaveBeenCalled(); expect(early.post).not.toHaveBeenCalled();
  });
  it('not connected: says so, and neither saves a request nor sends anything', async () => {
    const d = deps({ config: () => null }); const result = await handleAssistant(ask, d);
    expect(result.status).toBe(503); expect(result.body).toEqual({ error: 'Assistant not connected yet. Nothing was sent.', code: 'not_connected' }); expect(d.create).not.toHaveBeenCalled(); expect(d.post).not.toHaveBeenCalled();
  });
  it('an undelivered request is closed as failed, so it can be asked again', async () => {
    for (const post of [vi.fn(async () => false), vi.fn(async (): Promise<boolean> => { throw new Error('timeout'); })]) { const d = deps({ post }); expect((await handleAssistant(ask, d)).status).toBe(502); expect(d.fail).toHaveBeenCalledWith('req-1', expect.stringContaining('could not be reached')); }
  });
  it('the assistant’s account can never send a client email, whatever its profile says', async () => {
    const send = vi.fn(); const context = vi.fn();
    const result = await handleConnectEmail({ action: 'send' }, { caller: async () => ({ id: 'x', signInEmail: ASSISTANT, email: DAMIAN, name: 'Damian', roles: ['broker_staff'] }), context, send } as never);
    expect(result.status).toBe(403); expect(context).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
  });
});

describe('the step on screen', () => {
  const show = (find: FactFindRow, step: 'select_documents' | 'review_documents' | 'credit_check', extra: object = {}) => { const props = { onChanged: vi.fn(), onSample: vi.fn(), onUseList: vi.fn(), onOpenDocuments: vi.fn() }; render(<StepAssistant find={find} step={step} email={DAMIAN} closed={false} {...props} {...extra} />); return props; };
  const proposal = { applicants: [{ applicant_id: 'sample-a6', items: ['payslip_recent'], custom: [{ key: 'custom_giftletter', name: 'Gift letter' }] }] };
  it('says the assistant is not connected and keeps the step as it was', async () => {
    invoke.mockResolvedValueOnce({ data: null, error: new FunctionsHttpError(new Response(JSON.stringify({ error: 'Assistant not connected yet. Nothing was sent.', code: 'not_connected' }), { status: 503 })) });
    show(dummy(three), 'select_documents'); fireEvent.click(screen.getByTestId('ask-assistant-select_documents'));
    expect((await screen.findByTestId('assistant-notice-select_documents')).textContent).toBe('Assistant not connected yet. Nothing was sent.'); expect(screen.queryByTestId('assistant-status-select_documents')).toBeNull();
    expect(invoke).toHaveBeenCalledWith('fact-find-assistant', { body: { fact_find_id: dummy({}).id, step: 'select_documents' } }); expect(rpc).not.toHaveBeenCalled();
  });
  it('approving a draft list records the approval and opens the request window; it never requests a document itself', async () => {
    const props = show(dummy(three, [request('select_documents', 'needs_damian', { reason: 'Two documents', proposal, proposal_status: 'draft' })]), 'select_documents');
    expect(screen.getByTestId('assistant-draft-list').textContent).toContain('nothing has been requested'); expect(screen.getByTestId('assistant-draft-list').textContent).toContain('Gift letter');
    fireEvent.click(screen.getByTestId('assistant-use-list')); await waitFor(() => expect(props.onUseList).toHaveBeenCalledWith(proposal.applicants));
    expect(rpc.mock.calls).toEqual([['fact_find_assistant_decide', { _request_id: 'r-select_documents', _decision: 'approve' }]]);
  });
  it('the window starts from the proposed items and anything already held, not the usual defaults', () => {
    const applicant = dummy({}).fact_find_applicants[0]; const start = selectionFrom(applicant, 'buying', proposal.applicants);
    expect(new Set(start.items)).toEqual(new Set(['photo_id', 'payslip_recent', 'custom_giftletter'])); expect(start.custom.map(doc => doc.name)).toEqual(['Gift letter']);
  });
  it('other staff can read a draft list but not decide on it', () => {
    show(dummy(three, [request('select_documents', 'needs_damian', { proposal, proposal_status: 'draft' })]), 'select_documents', { email: 'corina@example.com' });
    expect(screen.getByTestId('assistant-draft-list')).toBeTruthy(); expect(screen.queryByTestId('assistant-use-list')).toBeNull(); expect(screen.queryByTestId('assistant-cancel-select_documents')).toBeNull();
  });
  it('shows each status with its reason', () => {
    for (const [status, words] of [['requested', 'Requested'], ['in_progress', 'In progress'], ['waiting_client', 'Waiting for client'], ['needs_damian', 'Needs Damian'], ['done', 'Done'], ['failed', 'Failed']] as const) {
      show(dummy({ review: by(1), mycrm_pack: by(2) }, [request('credit_check', status, { reason: 'Dummy reason' })]), 'credit_check');
      expect(screen.getByTestId('assistant-status-credit_check').textContent).toContain(`${words}Dummy reason`); cleanup();
    }
  });
});
