// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const auth = { user: null as null | { id: string }, role: null as string | null, loading: false, isPreviewMode: false, signOut: vi.fn(async () => {}) };
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@/components/Logo', () => ({ Logo: () => <span>logo</span> }));

import StaffOnly from '@/pages/StaffOnly';
import Index from '@/pages/Index';

beforeEach(() => { cleanup(); auth.user = null; auth.role = null; auth.signOut.mockClear(); });

const at = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/" element={<Index />} />
      <Route path="/staff-only" element={<StaffOnly />} />
      <Route path="/admin" element={<p>CRM screen</p>} />
      <Route path="/login" element={<p>Sign in screen</p>} />
    </Routes>
  </MemoryRouter>,
);

describe('staff-only notice', () => {
  it('tells a partner the portal is for Margin staff and signs them out', () => {
    auth.user = { id: 'p1' }; auth.role = 'referral_partner';
    at('/staff-only');
    expect(screen.getByRole('heading', { name: 'This portal is for Margin staff' })).toBeTruthy();
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('CRM screen')).toBeNull();
  });
});

describe('homepage', () => {
  it('shows Sign In only when signed out', () => {
    at('/');
    expect(screen.getByRole('link', { name: /Sign In/ }).getAttribute('href')).toBe('/login');
    expect(screen.queryByText(/Register/i)).toBeNull();
    expect(screen.queryByText(/Partner/i)).toBeNull();
  });

  it('takes staff straight to the CRM', () => {
    auth.user = { id: 's1' }; auth.role = 'broker_staff';
    at('/');
    expect(screen.getByText('CRM screen')).toBeTruthy();
  });

  it('takes a partner to the staff-only notice, never to a screen', () => {
    auth.user = { id: 'p1' }; auth.role = 'referral_partner';
    at('/');
    expect(screen.getByRole('heading', { name: 'This portal is for Margin staff' })).toBeTruthy();
    expect(screen.queryByText('CRM screen')).toBeNull();
  });
});
