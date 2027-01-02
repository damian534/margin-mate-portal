import { describe, expect, it } from 'vitest';
import { cleanChecks, clientNote, documentFlags, freshWithin, readText, type FileChecks } from '../../supabase/functions/_shared/documentChecks';
const now = '2027-01-02'; const payslip = { name: 'Most recent payslip' }; const licence = { name: 'Driver licence — front' };
const file = (checks: FileChecks | null, uploaded_at = '2027-01-02T01:00:00Z', file_name = 'a.pdf') => ({ file_name, uploaded_at, checks });
const flags = (asked: { name: string; hint?: string }, ...checks: (FileChecks | null)[]) => documentFlags(asked, checks.map(c => file(c)), { now }).map(flag => flag.code);
const PAY = (date: string) => `Payslip Sample Pty Ltd Pay date: ${date} Gross 4,000 Net pay 3,100 Superannuation 480 YTD 9,000 BSB 000-000`;

describe('advisory document checks', () => {
  it('flags a payslip older than 30 days with its date, and not a fresh one', () => {
    const old = readText(PAY('12 Nov 2026'), now); expect(old).toEqual({ looks: 'payslip', dated: '2026-11-12' });
    const [flag] = documentFlags(payslip, [file(old)], { now }); expect(flag.text).toBe('Payslip dated 12 Nov 2026 — may be stale'); expect(flag.why).toContain('51 days ago'); expect(clientNote(payslip, old, now)?.title).toBe('This payslip is from 12 Nov 2026');
    expect(flags(payslip, readText(PAY('03/12/2026'), now))).toEqual([]); expect(flags(payslip, readText(PAY('02/12/2026'), now))).toEqual(['stale']);
  });
  it('applies an age limit only where a rule gives one', () => {
    expect(freshWithin({ name: 'Previous payslip' })).toBeNull(); expect(freshWithin({ name: 'Car loan statement' })).toBeNull(); expect(freshWithin({ name: 'Business bank statements — last 6 months' })).toBeNull();
    expect(freshWithin({ name: 'Everyday account statements — last 3 months' })).toBe(30); expect(freshWithin({ name: 'Savings statement', hint: 'must be dated within 14 days' })).toBe(14); expect(freshWithin({ name: 'Updated payslip (last 4 weeks)' })).toBe(28);
  });
  it('judges a set of statements by its newest date, and says nothing when one has no date', () => {
    const asked = { name: 'Everyday account statements — last 3 months' }; const s = (dated?: string): FileChecks => ({ looks: 'statement', ...(dated ? { dated } : {}) });
    expect(flags(asked, s('2026-10-31'), s('2026-12-31'))).toEqual([]); expect(flags(asked, s('2026-10-31'), s())).toEqual([]); expect(flags(asked, s('2026-09-30'), s('2026-10-31'))).toEqual(['stale']);
  });
  it('flags expired ID with its date, never a current one or a lone date of birth', () => {
    const read = (expiry: string) => readText(`Driver Licence Licence No 000 Licence expiry Date of birth ${expiry} 29-07-1983`, now);
    expect(documentFlags(licence, [file(read('03-05-2026'))], { now })[0].text).toBe('Check: expired 3 May 2026'); expect(flags(licence, read('03-05-2030'))).toEqual([]); expect(read('').expires).toBeUndefined();
    expect(readText('medicare 0000 VALID TO 05/2028', now).expires).toBe('2028-05-31');
  });
  it('flags a clearly different document only when the request says what it wanted', () => {
    const bank = readText('Account statement BSB 000-000 Account number 0 Opening balance 1 Closing balance 2 Deposits', now); expect(bank.looks).toBe('statement'); expect(flags(payslip, bank)).toEqual(['wrong_type']); expect(flags({ name: 'Trust deed' }, bank)).toEqual([]); expect(readText('hello', now)).toEqual({});
  });
  it('drops advice about a file once a newer copy follows a review', () => {
    const files = [file({ blurry: true }, '2026-12-30T00:00:00Z', 'old.jpg'), file(null, '2027-01-02T00:00:00Z', 'new.jpg')];
    expect(documentFlags(payslip, files, { now }).map(f => f.code)).toEqual(['blurry']); expect(documentFlags(payslip, files, { now, reviewedAt: '2027-01-01T00:00:00Z' })).toEqual([]);
  });
  it('tells the client only what is clear', () => {
    expect(clientNote(licence, { blurry: true }, now)?.title).toBe('That photo looks blurry'); expect(clientNote(licence, { cut_off: true }, now)).toBeNull(); expect(clientNote(licence, { looks: 'licence', expires: '2025-01-01', from_photo: true }, now)).toBeNull(); expect(clientNote({ ...payslip, multiple: true }, { looks: 'payslip', dated: '2026-10-01' }, now)).toBeNull(); expect(clientNote(licence, null, now)).toBeNull();
  });
  it('keeps only known facts from whatever a browser sends', () => {
    expect(cleanChecks('{"blurry":true,"note":"<b>","looks":"toString","dated":"2026-02-31","low_res":[1,"2"]}')).toEqual({ blurry: true }); expect(cleanChecks('not json')).toBeNull(); expect(cleanChecks({ from_photo: true })).toBeNull(); expect(cleanChecks('x'.repeat(501))).toBeNull();
  });
});
