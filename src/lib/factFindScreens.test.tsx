// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: vi.fn() }, rpc: vi.fn() } }));

import FactFindClient from '@/pages/FactFindClient';
import { AboutStep, AddressStep, DependantsStep, EmploymentStep, PositionStep } from '@/components/standalone-fact-find/FactFindSteps';
import { JointStep } from '@/components/standalone-fact-find/FactFindJoint';
import { nextScreen, screenProblems } from '@/lib/factFindScreens';
import { LIABILITY_GROUPS, firstIncompleteStep, stepProblems, type FactFindAnswers } from '../../supabase/functions/_shared/factFindAnswers';

const today = '2026-12-30';
const about: FactFindAnswers = { title: 'ms', first_name: 'Nora', last_name: 'Dummy', dob: '1990-05-06', email: 'nora.dummy@example.com', phone: '0400 000 000', marital_status: 'single', gender: 'female', residency: 'citizen' };
const job = { id: 'j', type: 'full_time', employer: '', role: '', abn: '', years_trading: null, from: '', to: '', base_income: null, other_income: null };
const debts = LIABILITY_GROUPS.flatMap(group => group[1] as readonly (readonly [string, string])[]).filter(([type]) => type !== 'mortgage').map(([type]) => ({ id: `d-${type}`, type, lender: '', balance: null, limit: null, repayment: null }));

const steps = { about: AboutStep, address: AddressStep, employment: EmploymentStep, dependants: DependantsStep, position: PositionStep };
// Every way each screen can be unfinished, conditional questions included.
const unfinished: [string, FactFindAnswers][] = [
  ['about', {}], ['about', { first_name: 'Nora' }], ['about', { dob: '2015-01-01', email: 'x' }],
  ['address', {}],
  ['address', { addresses: [{ id: 'a', address: '', living: '', from: '', to: '' }, { id: 'b', address: '', living: '', from: '', to: '' }], postal_same: 'no' }],
  ['address', { addresses: [{ id: 'a', address: '1 King Street', living: 'rent', from: '2026-01', to: '' }], postal_same: 'yes' }],
  ['employment', {}],
  ['employment', { jobs: [{ ...job, type: '' }, { ...job, id: 'k' }] }],
  ['employment', { jobs: [{ ...job, also_other: 'yes' }, { ...job, id: 'k', type: 'self_employed' }] }],
  ['employment', { jobs: [{ ...job, type: 'self_employed' }] }],
  ['employment', { jobs: [{ ...job, type: 'not_working' }] }],
  ['employment', { jobs: [{ ...job, type: 'not_working', from: '2026-06' }] }],
  ['dependants', {}], ['dependants', { dependants: 7, dependant_ages: [5, null, null, null, null, null, null] }],
  ['dependants', { dependants: 1, dependant_list: [{ name: 'Mia', dob: '2030-01-01' }] }],
  ['position', {}],
  ['position', { asset_types: ['super', 'contents'], properties: [{ id: 'p', address: '', value: null, loan: null }, { id: 'q', address: '1 King Street', value: null, loan: null, has_loan: 'yes' }], vehicles: [{ id: 'v', description: '', value: null }, { id: 'w', description: 'Ute', value: null }],
    accounts: [{ id: 'x', institution: '', balance: null, wages: true }], shares: [{ id: 's', description: '', value: null }], other_assets: [{ id: 'o', description: '', value: null }, { id: 'r', description: 'Boat', value: null }], insurances: [{ id: 'i', insured: null }], liabilities: debts }],
  ['position', { super_balance: 5000 }], ['position', { savings: 100 }],
];

beforeEach(() => { sessionStorage.clear(); window.scrollTo = vi.fn() as never; Element.prototype.scrollIntoView = vi.fn(); });
afterEach(cleanup);

describe('Continue only asks for what its own screen shows', () => {
  it.each(unfinished)('%s: every blocking message belongs to a control on that screen (%#)', (name, answers) => {
    const problems = screenProblems(name, answers, { today });
    expect(problems.length).toBeGreaterThan(0);
    const Step = steps[name as keyof typeof steps];
    const { container } = render(<Step answers={answers} change={vi.fn()} today={today} />);
    const lost = problems.filter(p => !container.querySelector(`[id="${p.field}"], [data-field="${p.field}"]`)).map(p => `${p.field}: ${p.text}`);
    expect(lost).toEqual([]);
  });
  it('the co-applicant question is asked and checked on its own screen, not on About you', () => {
    expect(screenProblems('about', about, { today })).toEqual([]);
    const [problem] = screenProblems('joint', about, { today });
    expect(problem.text).toBe('Tell us whether anyone is applying with you.');
    const { container } = render(<JointStep partner={null} demo busy={false} onChoose={vi.fn()} onLink={vi.fn()} />);
    expect(container.querySelector(`[data-field="${problem.field}"]`)).not.toBeNull();
    expect(screenProblems('joint', { ...about, joint: 'none' }, { today })).toEqual([]);
  });
  it('Submit still refuses a main applicant who never answered the co-applicant question', () => {
    expect(firstIncompleteStep(about, today, { primary: true })).toBe(1);
    expect(stepProblems(1, about, today, { primary: true })).toEqual(['Tell us whether anyone is applying with you.']);
  });
  it('editing About you from Review stops at the co-applicant question only while it is unanswered', () => {
    const screens = ['privacy', 'about', 'joint', 'address', 'review'];
    expect(nextScreen(screens, 'about', true, about)).toBe('joint');
    expect(nextScreen(screens, 'joint', true, { ...about, joint: 'none' })).toBe('review');
    expect(nextScreen(screens, 'about', true, { ...about, joint: 'none' })).toBe('review');
    expect(nextScreen(screens, 'about', false, about)).toBe('joint');
  });
});

describe('a new main applicant on the client page', () => {
  const open = (answers: FactFindAnswers) => {
    sessionStorage.setItem('fact-find-preview', JSON.stringify({ consented: true, step: 1, answers: { ...answers, screen: 'about' } }));
    render(<MemoryRouter initialEntries={['/fact-find/preview']}><Routes><Route path="/fact-find/:token" element={<FactFindClient />} /></Routes></MemoryRouter>);
  };
  it('moves past About you once every question on it is answered, then is asked about a co-applicant', async () => {
    open(about);
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { name: 'Is anyone applying with you?' });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect((await screen.findByTestId('missing')).textContent).toBe('Tell us whether anyone is applying with you.');
  });
  it('is still stopped on About you by a blank question there, named in the message', async () => {
    open({ ...about, residency: undefined });
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    expect(within(await screen.findByTestId('missing')).getByText('Choose your residency status.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Let’s start with you.' })).toBeTruthy();
  });
});
