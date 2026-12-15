/**
 * Connect is a CRM for Margin staff only (Damian, 15 Dec 2026): the partner portal is gone. These pure rules
 * decide who gets in, so the routes, the sign-in page and the tests all agree and staff are never locked out.
 */
export type AppRole = 'broker' | 'referral_partner' | 'super_admin' | 'broker_staff' | 'platform_owner';

/** Roles that open the CRM. */
export const STAFF_ROLES: readonly AppRole[] = ['super_admin', 'broker', 'broker_staff'];
/** Highest privilege first; a staff role always wins over a partner role held alongside it. */
export const ROLE_PRIORITY: readonly AppRole[] = ['super_admin', 'broker', 'broker_staff', 'referral_partner', 'platform_owner'];

export const STAFF_ONLY_PATH = '/staff-only';
export const STAFF_ONLY_TITLE = 'This portal is for Margin staff';
export const STAFF_ONLY_BODY = 'Margin Connect is now used by the Margin team only, so partner sign-ins have been switched off. You have been signed out. Please contact your Margin broker directly about your referrals.';

/** Old partner addresses. None of them shows a partner screen any more: each goes to staff sign-in. */
export const RETIRED_PARTNER_PATHS = ['/dashboard', '/submit-referral'] as const;

export function primaryRole(roles: readonly string[]): AppRole | null {
  for (const r of ROLE_PRIORITY) if (roles.includes(r)) return r;
  return (roles[0] as AppRole) ?? null;
}

export const isStaffRole = (role: string | null | undefined): boolean => !!role && (STAFF_ROLES as readonly string[]).includes(role);
/** True only when the person's best role is the partner one, i.e. they hold no staff role at all. */
export const isPartnerOnly = (role: string | null | undefined): boolean => role === 'referral_partner';

export type Access = 'allow' | 'sign_in' | 'staff_only' | 'home';

/**
 * What a protected screen does for this visitor.
 * - no one signed in (and not sample mode): staff sign-in
 * - partner-only account: the "for Margin staff" notice, which signs them out
 * - staff: allowed everywhere
 * - anyone else (no role yet, platform owner only): allowed on shared screens, sent home from CRM screens, as before
 */
export function accessFor(opts: { signedIn: boolean; role: string | null | undefined; needsStaff: boolean }): Access {
  if (!opts.signedIn) return 'sign_in';
  if (isPartnerOnly(opts.role)) return 'staff_only';
  if (isStaffRole(opts.role)) return 'allow';
  return opts.needsStaff ? 'home' : 'allow';
}

/** Where a signed-in person lands after sign-in. */
export function landingFor(role: string | null | undefined): string | null {
  if (isPartnerOnly(role)) return STAFF_ONLY_PATH;
  if (isStaffRole(role)) return '/admin';
  return null;
}

/** Register is kept for staff invites only: any other code, or none, goes to sign-in. */
export const isStaffInvite = (targetRole: string | null | undefined, valid: boolean): boolean => valid && (targetRole === 'broker_staff' || targetRole === 'broker');
