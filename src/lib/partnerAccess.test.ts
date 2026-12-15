// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { STAFF_ONLY_ERROR, STAFF_ROLES, callerIsStaff, hasStaffRole, staffOnlyResponse } from '../../supabase/functions/_shared/staffOnly';
import { STAFF_ROLES as APP_STAFF_ROLES } from './staffAccess';

const read = (path: string) => readFileSync(path, 'utf8');
const sql = read('drizzle/migrations/0037_partner_portal_access_removed.sql');
const fn = (name: string) => read(`supabase/functions/${name}/index.ts`);

describe('who counts as staff on the server', () => {
  it.each(['broker', 'broker_staff', 'super_admin', 'tenant_owner', 'platform_owner'])('%s is staff', role => { expect(hasStaffRole([role])).toBe(true); });
  it('a partner-only account, an account with no role and an unknown role are not staff', () => {
    expect(hasStaffRole(['referral_partner'])).toBe(false); expect(hasStaffRole([])).toBe(false); expect(hasStaffRole([null, undefined, 'client'])).toBe(false);
  });
  it('a staff role held alongside a partner role still counts', () => { expect(hasStaffRole(['referral_partner', 'broker_staff'])).toBe(true); });
  it('every role that opens the app is staff on the server too, so staff are never locked out', () => { for (const role of APP_STAFF_ROLES) expect(STAFF_ROLES as readonly string[]).toContain(role); });
  it('the database rule names the same staff roles', () => {
    const roles = sql.match(/role IN \(([^)]*)\)/)![1].split(',').map(r => r.trim().replace(/'/g, '')).sort();
    expect(roles).toEqual([...STAFF_ROLES].sort()); expect(roles).not.toContain('referral_partner');
  });
  const client = (result: { data: unknown; error: unknown }) => { const eq = vi.fn().mockResolvedValue(result); const select = vi.fn(() => ({ eq })); return { from: vi.fn(() => ({ select })), eq }; };
  it('reads only the caller’s own saved roles', async () => {
    const c = client({ data: [{ role: 'broker' }], error: null });
    expect(await callerIsStaff(c, 'u1')).toBe(true); expect(c.from).toHaveBeenCalledWith('user_roles'); expect(c.eq).toHaveBeenCalledWith('user_id', 'u1');
  });
  it('refuses a partner, a missing user and any failed read', async () => {
    expect(await callerIsStaff(client({ data: [{ role: 'referral_partner' }], error: null }), 'u1')).toBe(false);
    expect(await callerIsStaff(client({ data: [], error: null }), 'u1')).toBe(false);
    expect(await callerIsStaff(client({ data: null, error: new Error('down') }), 'u1')).toBe(false);
    const c = client({ data: [{ role: 'broker' }], error: null }); expect(await callerIsStaff(c, null)).toBe(false); expect(c.from).not.toHaveBeenCalled();
  });
  it('answers a refused caller with 403 and the staff-only message', async () => {
    const response = staffOnlyResponse({ 'Access-Control-Allow-Origin': '*' });
    expect(response.status).toBe(403); expect(await response.json()).toEqual({ error: STAFF_ONLY_ERROR }); expect(STAFF_ONLY_ERROR).toBe('This portal is for Margin staff');
  });
});

describe('database access for partner accounts', () => {
  const restricted = [...sql.matchAll(/CREATE POLICY "Staff only \(partner portal retired\)" ON (\S+) AS RESTRICTIVE FOR ALL TO authenticated\s+USING \(\(SELECT public\.is_connect_staff\(\(SELECT auth\.uid\(\)\)\)\)\) WITH CHECK \(\(SELECT public\.is_connect_staff\(\(SELECT auth\.uid\(\)\)\)\)\);/g)].map(m => m[1]);
  it('puts the staff-only rule on deals, contacts, notes, documents, tasks, settlements, referral sources and stored files', () => {
    for (const table of ['public.leads', 'public.contacts', 'public.notes', 'public.note_attachments', 'public.document_requests', 'public.document_request_files', 'public.tasks', 'public.settlements', 'public.settlement_targets', 'public.profiles', 'public.companies', 'public.loan_splits', 'public.fact_finds', 'public.fact_find_responses', 'public.esign_documents', 'public.meeting_notes', 'public.messages', 'public.lead_sources', 'public.lenders', 'public.invite_codes', 'storage.objects']) expect(restricted, table).toContain(table);
    expect(restricted).toHaveLength(75); expect(new Set(restricted).size).toBe(75);
  });
  it('every rule it adds can only narrow access: all are restrictive, for reading and writing', () => {
    expect(sql.match(/CREATE POLICY/g)).toHaveLength(75); expect(restricted).toHaveLength(75);
  });
  it('leaves the roles table alone so an account can still read its own role and be shown the staff-only notice', () => {
    expect(restricted).not.toContain('public.user_roles'); expect(sql).not.toMatch(/ON public\.user_roles/);
  });
  it('removes every rule that existed for partners and partner company directors, and no staff rule', () => {
    const dropped = [...sql.matchAll(/DROP POLICY IF EXISTS "([^"]+)" ON (\S+);/g)].filter(m => m[1] !== 'Staff only (partner portal retired)').map(m => `${m[2]}: ${m[1]}`);
    expect(dropped).toHaveLength(23);
    for (const policy of dropped) expect(policy).toMatch(/: (Partners|Directors) /);
    for (const policy of ['public.leads: Partners can view own leads', 'public.leads: Partners can insert own leads', 'public.leads: Directors can view company leads', 'public.notes: Partners can view notes on own leads', 'public.notes: Directors can view company lead notes', 'public.profiles: Directors can view company profiles', 'public.document_requests: Partners can view document requests on own leads', 'public.document_request_files: Partners can view files on own leads', 'public.companies: Partners can view their own company', 'storage.objects: Partners view note files on own leads']) expect(dropped).toContain(policy);
    expect(dropped.join('\n')).not.toMatch(/Brokers|Staff|Super admins|Users can/);
  });
  it('deletes no data, table or column and changes no referral source field', () => {
    expect(sql).not.toMatch(/DROP\s+(TABLE|COLUMN|FUNCTION|TYPE)|ALTER\s+TABLE|TRUNCATE|DELETE\s+FROM/i);
    const updates = sql.match(/^\s*UPDATE\s+\S+\s+SET[^;]*;/gim) ?? [];
    expect(updates).toHaveLength(1); expect(updates[0]).toMatch(/UPDATE public\.invite_codes SET is_active = false/);
    expect(sql).not.toMatch(/referral_partner_id\s*=\s*NULL|SET\s+(source|referral_partner_id|referred_by_contact_id|company_id)\b/i);
  });
  it('gives up at once on a busy table instead of holding the app up, and runs no long check inside the change', () => {
    expect(sql).toContain("SET LOCAL lock_timeout = '4s'"); expect(sql).not.toMatch(/statement_timeout|pg_temp|portal_access_snapshot/);
  });
  it('only signed-in accounts may ask whether they are staff', () => {
    expect(sql).toContain('REVOKE EXECUTE ON FUNCTION public.is_connect_staff(uuid) FROM PUBLIC, anon;'); expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.is_connect_staff(uuid) TO authenticated, service_role;');
  });
  it('the rule is finally written without sub-selects on all 75 places, so tables whose own rules look themselves up (profiles) still save for staff', () => {
    const fix = read('drizzle/migrations/0038_staff_only_rule_without_subselects.sql');
    const altered = [...fix.matchAll(/ALTER POLICY "Staff only \(partner portal retired\)" ON (\S+)\n  USING \(public\.is_connect_staff\(auth\.uid\(\)\)\) WITH CHECK \(public\.is_connect_staff\(auth\.uid\(\)\)\);/g)].map(m => m[1]);
    expect(altered.sort()).toEqual([...restricted].sort());
    expect(fix).not.toMatch(/\(\s*SELECT/i); expect(fix).not.toMatch(/DROP|CREATE POLICY|DELETE|UPDATE\s+public/i); expect(fix).toContain("SET LOCAL lock_timeout = '4s'");
  });
  it('no later migration brings a partner rule back', () => {
    for (const file of readdirSync('drizzle/migrations').filter(f => f.endsWith('.sql') && f >= '0038')) expect(read(`drizzle/migrations/${file}`), file).not.toMatch(/referral_partner_id\s*=\s*auth\.uid\(\)|DROP POLICY[^;]*Staff only \(partner portal retired\)/);
  });
});

describe('partner invite codes', () => {
  it('switches every partner code off and keeps staff and broker codes', () => {
    expect(sql).toMatch(/UPDATE public\.invite_codes SET is_active = false\s+WHERE is_active AND COALESCE\(target_role, 'referral_partner'\) NOT IN \('broker', 'broker_staff'\);/);
  });
  it('a partner code can never be made active again, on insert or update', () => {
    expect(sql).toMatch(/IF COALESCE\(NEW\.target_role, 'referral_partner'\) NOT IN \('broker', 'broker_staff'\) THEN\s+NEW\.is_active := false;/);
    expect(sql).toMatch(/CREATE TRIGGER trg_invite_codes_staff_only BEFORE INSERT OR UPDATE ON public\.invite_codes/);
  });
  it('the old company code generator can no longer be called, and the change undoes itself if a partner code is still active', () => {
    expect(sql).toContain('REVOKE EXECUTE ON FUNCTION public.get_or_create_company_invite_code(uuid) FROM PUBLIC, anon, authenticated;');
    expect(sql).toMatch(/IF _codes > 0 THEN RAISE EXCEPTION/);
  });
  it('the team directory answers staff only', () => { expect(sql).toMatch(/FUNCTION public\.chat_directory\(\)[\s\S]*WHERE public\.is_connect_staff\(auth\.uid\(\)\)/); });
});

describe('server functions refuse a partner account', () => {
  it.each([['send-email', 'supabaseClient'], ['send-edm', 'admin'], ['send-finance-extension', 'supabaseAdmin'], ['send-mir-request', 'supabaseAdmin'], ['send-fact-find', 'supabaseAdmin'], ['import-google-doc', 'createClient(supabaseUrl, serviceKey)']])('%s checks for a staff role before it reads the request or touches a deal', (name, client) => {
    const source = fn(name); const check = source.indexOf(`callerIsStaff(${client}`);
    expect(check, name).toBeGreaterThan(0); expect(source.slice(check, check + 220)).toContain('return staffOnlyResponse(corsHeaders)');
    expect(check).toBeLessThan(source.indexOf('req.json()'));
    for (const write of ['.insert(', '.update(', 'api.resend.com', 'RESEND_API_KEY")']) { const at = source.indexOf(write, source.indexOf('Deno.serve')); if (at > 0) expect(check, `${name} ${write}`).toBeLessThan(at); }
  });
  it('the documents download no longer has a partner or company director path', () => {
    const source = fn('download-documents-zip');
    expect(source).not.toMatch(/referral_partner_id === user\.id|is_director\s*&&|companyPartner/); expect(source).toContain('if (!hasStaffRole([...roles])) canAccess = false;');
    expect(source.indexOf('if (!hasStaffRole([...roles])) canAccess = false;')).toBeLessThan(source.indexOf('if (!canAccess) {'));
  });
  it.each(['company-leaderboard', 'notify-partner'])('%s is retired: it reads nothing and sends nothing', name => { expect(fn(name)).not.toMatch(/createClient|\.from\(|fetch\(|RESEND|SERVICE_ROLE/); });
});

describe('nothing emails or messages a referral partner', () => {
  const functions = readdirSync('supabase/functions', { withFileTypes: true }).filter(entry => entry.isDirectory() && entry.name !== '_shared').map(entry => entry.name);
  const sources = functions.map(name => ({ name, source: readdirSync(`supabase/functions/${name}`).filter(f => f.endsWith('.ts') && !f.includes('.test.')).map(f => read(`supabase/functions/${name}/${f}`)).join('\n') }));
  it('no function looks up a referral partner’s address to send to', () => {
    for (const { name, source } of sources) {
      expect(source, name).not.toMatch(/to:\s*\[?\s*(partner|referrer|agent)\w*\.email/i);
      expect(source, name).not.toMatch(/notify_partner:\s*true|notify-partner/);
    }
  });
  it('the new-lead alert goes to the broker only', () => {
    const source = fn('notify-new-lead'); const sends = source.match(/\bto:\s*\[[^\]]*\]/g) ?? [];
    expect(sends).toEqual(['to: [brokerProfile.email]']);
  });
  it('campaigns go to contacts only', () => {
    const edm = fn('send-edm'); const collect = edm.slice(edm.indexOf('async function collectRecipients'));
    expect(collect).toContain('.from("contacts")'); expect(collect).not.toMatch(/\.from\("profiles"\)/);
  });
  it('workflows email the client on the deal and nobody else', () => {
    const worker = fn('process-workflows');
    expect(worker).toContain('const to = String(lead.email ?? "").trim().toLowerCase();'); expect(worker).not.toMatch(/referral_partner|partner\.email|referrer/i);
    expect(read('supabase/functions/_shared/workflowEmail.ts')).not.toMatch(/referral_partner|partner/i);
  });
  it('document reminders go to the client, and the status selector and notes have no partner email', () => {
    expect(fn('send-document-reminders')).not.toMatch(/referral_partner|partner/i);
    expect(read('src/lib/notifications.ts')).not.toMatch(/notify-partner|notifyPartner|partner\.email/i);
    expect(read('src/pages/AdminCRM.tsx')).not.toMatch(/notify-partner|notifyPartner|sendStatusChangeEmail/);
    expect(read('src/components/LeadDetailSheet.tsx')).not.toMatch(/notify-partner|Notify partner/);
  });
});
