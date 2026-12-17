// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { accessFor, isPartnerOnly, isStaffInvite, isStaffRole, landingFor, primaryRole, RETIRED_PARTNER_PATHS, STAFF_ONLY_PATH, STAFF_ONLY_TITLE } from './staffAccess';

const read = (p: string) => readFileSync(p, 'utf8');
const walk = (dir: string): string[] => readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const appSources = () => walk('src').filter(p => /\.(ts|tsx)$/.test(p) && !/\.test\.tsx?$/.test(p) && !p.includes('integrations/supabase/types'));

describe('who gets into Connect', () => {
  it('lets every staff role into CRM screens and shared screens', () => {
    for (const role of ['super_admin', 'broker', 'broker_staff']) {
      expect(isStaffRole(role)).toBe(true);
      expect(accessFor({ signedIn: true, role, needsStaff: true })).toBe('allow');
      expect(accessFor({ signedIn: true, role, needsStaff: false })).toBe('allow');
      expect(landingFor(role)).toBe('/admin');
    }
  });

  it('blocks a partner-only account from every signed-in screen', () => {
    expect(accessFor({ signedIn: true, role: 'referral_partner', needsStaff: true })).toBe('staff_only');
    expect(accessFor({ signedIn: true, role: 'referral_partner', needsStaff: false })).toBe('staff_only');
    expect(landingFor('referral_partner')).toBe(STAFF_ONLY_PATH);
    expect(STAFF_ONLY_TITLE).toBe('This portal is for Margin staff');
  });

  it('never treats a staff member who also holds a partner role as a partner', () => {
    for (const staff of ['super_admin', 'broker', 'broker_staff']) {
      const role = primaryRole(['referral_partner', staff]);
      expect(role).toBe(staff);
      expect(isPartnerOnly(role)).toBe(false);
      expect(accessFor({ signedIn: true, role, needsStaff: true })).toBe('allow');
    }
    expect(primaryRole(['referral_partner'])).toBe('referral_partner');
    expect(primaryRole(['platform_owner', 'super_admin'])).toBe('super_admin');
  });

  it('sends a signed-out visitor to staff sign-in, and an account with no staff role home from CRM screens', () => {
    expect(accessFor({ signedIn: false, role: null, needsStaff: true })).toBe('sign_in');
    expect(accessFor({ signedIn: false, role: 'broker', needsStaff: false })).toBe('sign_in');
    expect(accessFor({ signedIn: true, role: null, needsStaff: true })).toBe('home');
    expect(accessFor({ signedIn: true, role: 'platform_owner', needsStaff: true })).toBe('home');
    expect(landingFor(null)).toBeNull();
  });

  it('accepts only staff or broker invite codes for sign-up', () => {
    expect(isStaffInvite('broker_staff', true)).toBe(true);
    expect(isStaffInvite('broker', true)).toBe(true);
    expect(isStaffInvite('referral_partner', true)).toBe(false);
    expect(isStaffInvite(null, true)).toBe(false);
    expect(isStaffInvite('broker_staff', false)).toBe(false);
  });
});

describe('the partner portal is gone', () => {
  const app = read('src/App.tsx');

  it('has no partner page left to render', () => {
    for (const page of ['PartnerDashboard', 'SubmitReferral']) {
      expect(existsSync(`src/pages/${page}.tsx`)).toBe(false);
      expect(app).not.toContain(page);
    }
    for (const src of appSources()) expect(read(src), src).not.toMatch(/PartnerDashboard|SubmitReferral|AgentGamification|CompetitionBanner/);
  });

  it('turns the old partner addresses into a redirect to staff sign-in', () => {
    expect(RETIRED_PARTNER_PATHS).toEqual(['/dashboard', '/submit-referral']);
    expect(app).toMatch(/RETIRED_PARTNER_PATHS\.map\(path => <Route key=\{path\} path=\{path\} element=\{<Navigate to="\/login" replace \/>\} \/>\)/);
    expect(app).not.toMatch(/path="\/dashboard"|path="\/submit-referral"/);
    expect(app).not.toContain("'referral_partner'");
  });

  it('routes every signed-in screen through the staff rule', () => {
    expect(app).toContain('accessFor({ signedIn: !!user || isPreviewMode, role, needsStaff: requiredRole === \'broker_or_admin\' })');
    expect(app).toContain("if (access === 'staff_only') return <Navigate to={STAFF_ONLY_PATH} replace />;");
  });

  it('keeps register for staff invites only', () => {
    const register = read('src/pages/Register.tsx');
    expect(register).toContain("if (!isStaffInvite(row?.target_role, !!row?.is_valid)) { setInvite('refused'); return; }");
    expect(register).toContain("if (invite === 'refused') return <Navigate to=\"/login\" replace />;");
    expect(register).not.toMatch(/Referral Partner|registerAs/);
  });

  it('offers no way to register or reach a partner view from the homepage, sign-in, header or sample banner', () => {
    for (const file of ['src/pages/Index.tsx', 'src/pages/Login.tsx', 'src/components/AppHeader.tsx']) {
      expect(read(file), file).not.toMatch(/\/register|Register|Partner Portal|\/dashboard/);
    }
    expect(read('src/components/PreviewBanner.tsx')).not.toMatch(/referral_partner|Partner/);
    expect(read('index.html')).not.toMatch(/Partner Portal|referrals/i);
  });

  it('creates no partner login, invite code or invite email anywhere in the app', () => {
    for (const src of appSources()) {
      const text = read(src);
      expect(text, src).not.toMatch(/as a referral partner|Send Registration Invite|Add & Invite Agent|get_or_create_company_invite_code/);
      expect(text, src).not.toMatch(/target_role: 'referral_partner',\s*\n\s*profile_id/);
    }
    expect(read('src/components/InviteCodeManagement.tsx')).not.toContain("setNewTargetRole('referral_partner')");
  });
});

describe('nothing emails a referral partner', () => {
  it('has no partner email call left in the app', () => {
    for (const src of appSources()) expect(read(src), src).not.toMatch(/notify-partner|notifyPartnerStatusChange|notifyPartnerNote/);
  });

  it('has no "Email partner" button on the Funds Position card, and no referrer prefilled in the funding email', () => {
    const card = read('src/components/funds/FundsSnapshotCard.tsx');
    expect(card).not.toMatch(/Email partner|EmailFundsPositionDialog|referralPartnerId|profiles/);
    for (const src of ['src/components/funds/FundsPositionCalculator.tsx', 'src/components/lead/tabs/FundingPositionTab.tsx']) {
      expect(read(src), src).not.toMatch(/referralEmail|referralName|\.from\('profiles'\)/);
    }
    expect(read('src/components/funds/EmailFundsPositionDialog.tsx')).not.toMatch(/partner@/);
  });

  it('does not email on a status change, Lost included', () => {
    const crm = read('src/pages/AdminCRM.tsx');
    const start = crm.indexOf('const updateStatus');
    const end = crm.indexOf('const updateWipStatus');
    expect(start).toBeGreaterThan(-1);
    expect(crm.slice(start, end)).not.toMatch(/functions\.invoke|notify/i);
  });

  it('keeps the retired partner address inert: it reads nothing and sends nothing', () => {
    const fn = read('supabase/functions/notify-partner/index.ts');
    expect(fn).not.toMatch(/resend|fetch\(|createClient|RESEND_API_KEY|profiles/i);
    expect(fn).toContain('skipped: true');
  });

  it('sends campaigns to contacts only', () => {
    const edm = read('supabase/functions/send-edm/index.ts');
    expect(edm).not.toMatch(/sources\.includes\("partners"\)|type: "partner"/);
    expect(edm).toContain('sources.includes("contacts")');
    expect(read('src/components/EDMPlatform.tsx')).not.toMatch(/Referral partners|toggleSource\('partners'\)/);
  });

  it('still notifies the broker of a new lead and still sends client emails', () => {
    expect(read('src/lib/notifications.ts')).toContain("supabase.functions.invoke('notify-new-lead'");
    expect(existsSync('supabase/functions/send-connect-email/index.ts')).toBe(true);
    expect(existsSync('supabase/functions/process-workflows/index.ts')).toBe(true);
  });
});

describe('referral source data stays', () => {
  it('still shows and edits the referrer on a deal', () => {
    const sheet = read('src/components/LeadDetailSheet.tsx');
    expect(sheet).toContain('Referral source');
    expect(sheet).toContain('<p className="text-sm font-medium">{referrerName}</p>');
    expect(sheet).toContain("update({ referral_partner_id: partnerId } as any)");
    expect(read('src/components/AddLeadDialog.tsx')).toContain('referral_partner_id: needsReferrer ? (selectedReferrerId || null) : null');
  });

  it('keeps the internal list, renamed Referral Sources, and the referrer column and search on the boards', () => {
    expect(read('src/components/AppSideNav.tsx')).toContain("{ value: 'partners', label: 'Referral Sources', icon: Building2 }");
    const crm = read('src/pages/AdminCRM.tsx');
    expect(crm).toContain('<PartnersHub');
    expect(crm).toContain('getReferrerName(l.referral_partner_id)?.toLowerCase().includes(q)');
    expect(crm).toContain('<TableHead>Referrer</TableHead>');
  });

  it('adds a referral source as a record only', () => {
    const add = read('src/components/partners/QuickAddPartnerDialog.tsx');
    expect(add).toContain("from('profiles').insert(");
    expect(add).not.toMatch(/invite_codes|send-email|register/);
  });

  it('drops no table or column', () => {
    const migrations = readdirSync('drizzle/migrations').filter(f => f.endsWith('.sql')).sort();
    // Nothing after the close-file migration removes a table or column (the Whiteboard migration only adds).
    // Replacing a check constraint (0044 widens the reminder types) removes no data, so DROP CONSTRAINT is allowed.
    for (const file of migrations.filter(f => f > '0035_')) expect(readFileSync(`drizzle/migrations/${file}`, 'utf8'), file).not.toMatch(/DROP\s+(TABLE|COLUMN)|ALTER\s+TABLE[^;]*\bDROP\b(?!\s+CONSTRAINT)/i);
  });
});
