// @vitest-environment node
// Runs the real sync SQL against a small in-memory Postgres with made-up people. Nothing here reaches the live database.
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';

const SQL = readFileSync('supabase/sql/deal_applicant_sync.sql', 'utf8');
const BROKER = '00000000-0000-0000-0000-0000000000b1'; const OTHER = '00000000-0000-0000-0000-0000000000b2'; const ASSISTANT = '00000000-0000-0000-0000-0000000000b3';
const SCHEMA = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
  CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), first_name text NOT NULL, last_name text NOT NULL, email text, phone text, type text NOT NULL DEFAULT 'client', created_by uuid, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), first_name text, last_name text, opportunity_name text, email text, phone text, broker_id uuid, source_contact_id uuid, co_applicant_contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL, co_applicant_contact_id_2 uuid, co_applicant_contact_id_3 uuid);
  CREATE TABLE lead_applicants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_id uuid NOT NULL, name text NOT NULL, employment_type text, display_order int NOT NULL DEFAULT 0, email text, phone text, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE fact_finds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), deal_id uuid NOT NULL, broker_id uuid NOT NULL);
  CREATE TABLE fact_find_applicants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), fact_find_id uuid NOT NULL REFERENCES fact_finds(id), source_applicant_id uuid, name text NOT NULL DEFAULT '', email text NOT NULL DEFAULT '', phone text NOT NULL DEFAULT '', display_order int NOT NULL DEFAULT 0, answers jsonb NOT NULL DEFAULT '{}', signed_at timestamptz, partner_entered_at timestamptz, doc_request jsonb, UNIQUE (fact_find_id, display_order));
  CREATE TABLE fact_find_consents (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), applicant_id uuid NOT NULL);
  CREATE TABLE fact_find_links (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), applicant_id uuid NOT NULL, token_hash text NOT NULL);
  CREATE TABLE document_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_id uuid, name text, status text, applicant_id uuid, fact_find_applicant_id uuid, fact_find_item text, requested_at timestamptz);
  CREATE TABLE notes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_id uuid NOT NULL, author_id uuid, content text NOT NULL);
  CREATE FUNCTION can_manage_lead(_lead_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM leads WHERE id = _lead_id AND broker_id = auth.uid()) $$;
  CREATE FUNCTION is_onboarding_assistant(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT _user_id = '${ASSISTANT}'::uuid $$;`;

let db: PGlite; let deal: string; let find: string; let main: string;
const rows = async <T = Record<string, any>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async (sql: string, params: unknown[] = []) => (await rows(sql, params))[0];
const sync = async () => (await one('SELECT sync_deal_applicants($1) AS r', [deal])).r as { changed: boolean; contacts: (string | null)[] };
const addPartner = (patch: Record<string, unknown> = {}) => { const p = { name: 'Riley Dummy', email: 'riley@example.com', phone: '0400000002', order: 1, answers: {}, ...patch };
  return one('INSERT INTO fact_find_applicants (fact_find_id, name, email, phone, display_order, answers) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [find, p.name, p.email, p.phone, p.order, JSON.stringify(p.answers)]).then(row => row.id as string); };
const state = async () => ({
  lead: await one('SELECT * FROM leads WHERE id=$1', [deal]), people: await rows('SELECT * FROM lead_applicants WHERE lead_id=$1 ORDER BY display_order', [deal]),
  contacts: await rows('SELECT * FROM contacts ORDER BY created_at, id'), finds: await rows('SELECT * FROM fact_find_applicants ORDER BY display_order'),
  docs: await rows('SELECT * FROM document_requests ORDER BY id'), links: await rows('SELECT * FROM fact_find_links ORDER BY id'), notes: await rows('SELECT * FROM notes'),
});

beforeEach(async () => {
  db = new PGlite(); await db.exec(SCHEMA); await db.exec(SQL);
  const contact = await one("INSERT INTO contacts (first_name,last_name,email,phone,created_by) VALUES ('Jordan','Dummy','jordan@example.com','0400 000 001',$1) RETURNING id", [BROKER]);
  deal = (await one("INSERT INTO leads (first_name,last_name,opportunity_name,email,phone,broker_id,source_contact_id) VALUES ('Jordan','Dummy','Jordan — custom title','jordan@example.com','0400 000 001',$1,$2) RETURNING id", [BROKER, contact.id])).id;
  find = (await one('INSERT INTO fact_finds (deal_id,broker_id) VALUES ($1,$2) RETURNING id', [deal, BROKER])).id;
  main = (await one("INSERT INTO fact_find_applicants (fact_find_id,name,email,phone) VALUES ($1,'Jordan Dummy','jordan@example.com','0400 000 001') RETURNING id", [find])).id;
}, 60_000);

describe('a fact find co-applicant on the deal', () => {
  it('is on the deal, in contacts and on the deal card as soon as they are added, and the deal title is left alone', async () => {
    await addPartner(); const s = await state();
    expect(s.people).toMatchObject([{ name: 'Riley Dummy', email: 'riley@example.com', phone: '0400000002', display_order: 1 }]);
    const contact = s.contacts.find(c => c.first_name === 'Riley');
    expect(contact).toMatchObject({ last_name: 'Dummy', email: 'riley@example.com', phone: '0400000002', created_by: BROKER });
    expect(s.lead).toMatchObject({ co_applicant_contact_id: contact!.id, co_applicant_contact_id_2: null, opportunity_name: 'Jordan — custom title' });
    expect(s.finds[1].source_applicant_id).toBe(s.people[0].id); expect(s.notes).toHaveLength(1);
  });
  it('re-opening, re-syncing, consenting and completing again never duplicates anything', async () => {
    const id = await addPartner(); const before = await state();
    expect((await sync()).changed).toBe(false); expect((await sync()).changed).toBe(false);
    await db.query('INSERT INTO fact_find_consents (applicant_id) VALUES ($1)', [id]); await db.query('UPDATE fact_find_applicants SET partner_entered_at=now() WHERE id=$1', [id]);
    await db.query('UPDATE fact_find_applicants SET signed_at=now() WHERE id=$1', [id]); await db.query('UPDATE fact_find_applicants SET signed_at=now() WHERE id=$1', [id]);
    const after = await state();
    expect([after.lead, after.people, after.contacts, after.notes]).toEqual([before.lead, before.people, before.contacts, before.notes]);
  });
  it('an older deal (on the deal list and fact find, never on the card) heals on opening, with every document and link untouched', async () => {
    await db.exec('ALTER TABLE fact_find_applicants DISABLE TRIGGER USER');
    const mainRow = (await one("INSERT INTO lead_applicants (lead_id,name,email,display_order) VALUES ($1,'Jordan Dummy','jordan@example.com',0) RETURNING id", [deal])).id;
    const rileyRow = (await one("INSERT INTO lead_applicants (lead_id,name,email,phone,display_order) VALUES ($1,'Riley Dummy','riley@example.com','0400000002',1) RETURNING id", [deal])).id;
    const riley = await addPartner(); await db.query('UPDATE fact_find_applicants SET source_applicant_id=$1, signed_at=now(), doc_request=$2 WHERE id=$3', [rileyRow, JSON.stringify({ items: ['photo_id', 'medicare', 'bank_statements', 'bank_savings'], custom: [{ key: 'custom_one', name: 'Pension statement' }] }), riley]);
    await db.exec('ALTER TABLE fact_find_applicants ENABLE TRIGGER USER');
    for (let i = 0; i < 7; i++) await db.query("INSERT INTO document_requests (lead_id,name,status,applicant_id,fact_find_applicant_id,fact_find_item,requested_at) VALUES ($1,$2,$3,$4,$5,$2,'2027-01-02')", [deal, `doc-${i}`, i < 6 ? 'approved' : 'rejected', mainRow, main]);
    await db.query("INSERT INTO fact_find_links (applicant_id,token_hash) VALUES ($1,'hash-one'),($2,'hash-two')", [main, riley]);
    const before = await state(); expect(before.lead.co_applicant_contact_id).toBeNull();
    await db.query("SELECT set_config('test.uid',$1,false)", [BROKER]);
    const answer = (await one('SELECT sync_my_deal_applicants(ARRAY[$1]::uuid[]) AS r', [deal])).r; const after = await state();
    expect(answer).toHaveLength(1); expect(answer[0].changed).toBe(true); expect(after.contacts).toHaveLength(2);
    expect(after.lead.co_applicant_contact_id).toBe(after.contacts.find(c => c.first_name === 'Riley')!.id);
    expect(after.people.map(p => [p.id, p.name, p.display_order])).toEqual([[mainRow, 'Jordan Dummy', 0], [rileyRow, 'Riley Dummy', 1]]);
    expect([after.docs, after.links, after.finds]).toEqual([before.docs, before.links, before.finds]);
  });
  it('someone added after the main applicant was already asked for documents joins the deal with nothing requested of them', async () => {
    const request = JSON.stringify({ items: ['medicare'] }); await db.query('UPDATE fact_find_applicants SET doc_request=$1 WHERE id=$2', [request, main]);
    await db.query("INSERT INTO document_requests (lead_id,name,status,fact_find_applicant_id,requested_at) VALUES ($1,'Medicare card','approved',$2,'2027-01-01')", [deal, main]); const docs = (await state()).docs;
    await addPartner(); const s = await state();
    expect(s.people).toHaveLength(1); expect(s.docs).toEqual(docs); expect(s.finds[0].doc_request).toEqual(JSON.parse(request)); expect(s.finds[1].doc_request).toBeNull();
  });
  it('reuses the person already on the deal and the contact already in the address book', async () => {
    const row = (await one("INSERT INTO lead_applicants (lead_id,name,phone,display_order) VALUES ($1,'Ri Dummy','0400 000 002',1) RETURNING id", [deal])).id;
    const book = (await one("INSERT INTO contacts (first_name,last_name,email,created_by) VALUES ('Riley','Dummy','RILEY@example.com',$1) RETURNING id", [BROKER])).id;
    await addPartner({ phone: '+61 400 000 002' }); const s = await state();
    expect(s.people).toMatchObject([{ id: row, name: 'Ri Dummy', email: 'riley@example.com' }]); expect(s.contacts).toHaveLength(2);
    expect(s.lead.co_applicant_contact_id).toBe(book); expect(s.contacts.find(c => c.id === book)).toMatchObject({ email: 'RILEY@example.com', phone: '+61 400 000 002' });
  });
  it('a contact staff already linked stays, and a different person there is never moved', async () => {
    const linked = (await one("INSERT INTO contacts (first_name,last_name,email,created_by) VALUES ('Riley','Dummy','old@example.com',$1) RETURNING id", [BROKER])).id;
    await db.query('UPDATE leads SET co_applicant_contact_id=$1 WHERE id=$2', [linked, deal]); await addPartner(); await addPartner({ name: 'Sam Dummy', email: 'sam@example.com', phone: '0400000003', order: 2 });
    const s = await state(); expect(s.lead.co_applicant_contact_id).toBe(linked); expect(s.contacts.find(c => c.id === s.lead.co_applicant_contact_id_2)).toMatchObject({ first_name: 'Sam' }); expect(s.contacts).toHaveLength(3);
  });
  it('a couple sharing one email and phone stay two people, and another brokerage’s contact is never used', async () => {
    await db.query("INSERT INTO contacts (first_name,last_name,email,created_by) VALUES ('Riley','Dummy','jordan@example.com',$1)", [OTHER]);
    await addPartner({ email: 'jordan@example.com', phone: '0400 000 001' }); const s = await state(); const contact = s.contacts.find(c => c.id === s.lead.co_applicant_contact_id)!;
    expect(contact).toMatchObject({ first_name: 'Riley', created_by: BROKER }); expect(contact.id).not.toBe(s.lead.source_contact_id); expect(s.contacts).toHaveLength(3);
  });
  it('a corrected email follows them, but never over what staff changed', async () => {
    const id = await addPartner({ email: 'rily@example.com' }); await db.query("UPDATE fact_find_applicants SET email='riley@example.com' WHERE id=$1", [id]);
    let s = await state(); expect(s.people[0].email).toBe('riley@example.com'); expect(s.contacts.find(c => c.first_name === 'Riley')!.email).toBe('riley@example.com'); expect(s.contacts).toHaveLength(2);
    await db.query("UPDATE contacts SET email='staff@example.com' WHERE first_name='Riley'"); expect((await state()).people[0].email).toBe('staff@example.com');
    await db.query("UPDATE fact_find_applicants SET email='later@example.com' WHERE id=$1", [id]); s = await state(); expect(s.people[0].email).toBe('staff@example.com'); expect(s.contacts).toHaveLength(2);
  });
  it('removing someone who never started clears the card and keeps the contact', async () => {
    const id = await addPartner(); const { people } = await state(); await db.query('DELETE FROM fact_find_applicants WHERE id=$1', [id]); await db.query('DELETE FROM lead_applicants WHERE id=$1', [people[0].id]);
    const s = await state(); expect(s.lead.co_applicant_contact_id).toBeNull(); expect(s.contacts).toHaveLength(2);
  });
  it('only someone who can manage the deal can run it, and never the assistant', async () => {
    await expect(one('SELECT sync_my_deal_applicants(ARRAY[$1]::uuid[]) AS r', [deal])).rejects.toThrow('sign in');
    for (const uid of [OTHER, ASSISTANT]) { await db.query("SELECT set_config('test.uid',$1,false)", [uid]); expect((await one('SELECT sync_my_deal_applicants(ARRAY[$1]::uuid[]) AS r', [deal])).r).toEqual([]); }
  });
});
