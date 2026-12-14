// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Damian's rule: a new lead never gets an automatic task, on any creation path. Tasks already saved stay as they are. */
const migrations = [...readdirSync('supabase/migrations').sort().map(f => join('supabase/migrations', f)), ...readdirSync('drizzle/migrations').filter(f => f.endsWith('.sql')).sort().map(f => join('drizzle/migrations', f))]
  .map(path => ({ path, sql: readFileSync(path, 'utf8') }));

const removalIndex = migrations.map(m => /DROP FUNCTION IF EXISTS public\.create_new_lead_task\(\)/.test(m.sql)).lastIndexOf(true);

describe('new leads create no task', () => {
  it('the lead-insert trigger that added the "New Lead" task is removed, and nothing later brings it back', () => {
    const mentions = migrations.filter(m => /create_new_lead_task/.test(m.sql));
    expect(mentions.length).toBeGreaterThan(1);
    const last = mentions[mentions.length - 1].sql;
    expect(last).toMatch(/DROP TRIGGER IF EXISTS trg_create_new_lead_task ON public\.leads/);
    expect(last).toMatch(/DROP FUNCTION IF EXISTS public\.create_new_lead_task\(\)/);
    expect(last).not.toMatch(/CREATE\s+(OR REPLACE\s+)?(TRIGGER|FUNCTION)/i);
  });
  it('no database trigger on leads inserts a task after that removal', () => {
    const at = removalIndex;
    expect(at).toBeGreaterThan(-1);
    for (const m of migrations.slice(at + 1)) expect(/ON public\.leads[\s\S]*INSERT INTO public\.tasks/i.test(m.sql), m.path).toBe(false);
  });
  it('removing it leaves saved tasks untouched', () => {
    const removal = migrations[removalIndex].sql;
    expect(removal).not.toMatch(/\b(DELETE|UPDATE|TRUNCATE|ALTER TABLE)\b/i);
    expect(removal.replace(/--.*$/gm, '')).not.toMatch(/tasks/i);
  });
  it('no lead intake path adds a task of its own', () => {
    const intake = ['webflow-lead', 'lead-intake', 'inbound-lead', 'facebook-lead-intake', 'meta-lead-webhook', 'notify-new-lead', 'new-lead-sms'].map(f => `supabase/functions/${f}/index.ts`)
      .concat(['src/components/AddLeadDialog.tsx', 'src/pages/SubmitReferral.tsx', 'src/pages/PartnerDashboard.tsx']);
    for (const path of intake) expect(/from\(["']tasks["']\)\s*\.insert/.test(readFileSync(path, 'utf8')), path).toBe(false);
  });
});
