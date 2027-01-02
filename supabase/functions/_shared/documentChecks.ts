// What an uploaded file looks like, as advice for a person. Dependency free: the upload pages read the facts on the sender's
// own device, the upload functions re-validate them, and staff screens turn them into words. Nothing here decides anything.
export type DocLooks = 'payslip' | 'statement' | 'licence' | 'passport' | 'medicare' | 'tax';
/** Facts only, never words, so a flag always follows today's date and the current rules. */
export type FileChecks = { blurry?: true; /** Width and height of a very small picture. */ low_res?: [number, number]; cut_off?: true; looks?: DocLooks; dated?: string; expires?: string; /** Words were read from a picture, which is less certain: staff see it, the client is never told. */ from_photo?: true };
export type Asked = { name: string; hint?: string | null };
export type CheckedFile = { file_name: string; uploaded_at?: string | null; checks?: unknown };
export type FileFlag = { code: 'blurry' | 'low_res' | 'cut_off' | 'wrong_type' | 'stale' | 'expired'; text: string; why: string };
export type ClientNote = { title: string; body: string };

const LOOKS: Record<DocLooks, string> = { payslip: 'a payslip', statement: 'a bank statement', licence: 'a driver licence', passport: 'a passport', medicare: 'a Medicare card', tax: 'a tax document' };
const DAY = 86_400_000;
const isoDay = (value: unknown): value is string => typeof value === 'string' && /^(19|20)\d{2}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const say = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
/** Today's date in Melbourne. */
export const today = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** The upload function's gate: keeps only known facts in known shapes, whatever a browser sends. */
export function cleanChecks(raw: unknown): FileChecks | null {
  let value = raw; if (typeof raw === 'string') { if (raw.length > 500) return null; try { value = JSON.parse(raw); } catch { return null; } }
  if (!value || typeof value !== 'object') return null; const v = value as Record<string, unknown>; const out: FileChecks = {};
  if (v.blurry === true) out.blurry = true; if (v.cut_off === true) out.cut_off = true; if (v.from_photo === true) out.from_photo = true;
  if (Array.isArray(v.low_res) && v.low_res.length === 2 && v.low_res.every(n => Number.isInteger(n) && (n as number) > 0 && (n as number) < 5000)) out.low_res = v.low_res as [number, number];
  if (typeof v.looks === 'string' && Object.keys(LOOKS).includes(v.looks)) out.looks = v.looks as DocLooks;
  if (isoDay(v.dated)) out.dated = v.dated; if (isoDay(v.expires)) out.expires = v.expires;
  return Object.keys(out).some(key => key !== 'from_photo') ? out : null;
}

/** What kind of document was asked for, when its name says so. Anything else is never called the wrong type. */
export function askedFor(name: string): DocLooks[] {
  if (/photo id/i.test(name)) return ['licence', 'passport']; if (/passport/i.test(name)) return ['passport']; if (/licen[cs]e/i.test(name)) return ['licence']; if (/medicare/i.test(name)) return ['medicare'];
  if (/pay\s?slip/i.test(name)) return ['payslip']; if (/income statement|tax return|assessment|\bbas\b/i.test(name)) return ['tax'];
  return /(statement|months?).*(account|bank|savings|everyday|spending)|(account|bank|savings|everyday|spending).*statement/i.test(name) && !/loan|card|rental/i.test(name) ? ['statement'] : [];
}
export const STANDARD_DAYS = 30;
/**
 * How recent it must be, in days, or null when no rule says. A number written in the request itself always wins. Otherwise
 * the brokerage's own 30 days (its checklist's “must be dated within 30 days”) covers everyday and savings statements and the most recent payslip.
 */
export function freshWithin({ name, hint }: Asked): number | null {
  const written = `${name} ${hint ?? ''}`.match(/within (?:the )?(?:last )?(\d{1,3}) (day|week)s?/i) ?? (/pay\s?slip/i.test(name) ? name.match(/last (\d{1,2}) (week|day)s?/i) : null);
  if (written) return Number(written[1]) * (/week/i.test(written[2]) ? 7 : 1);
  const kind = askedFor(name)[0];
  if (kind === 'payslip') return /previous|earlier|second/i.test(name) ? null : STANDARD_DAYS;
  return kind === 'statement' && /everyday|spending|savings|transaction/i.test(name) ? STANDARD_DAYS : null;
}

// ── Reading words ─────────────────────────────────────────────────────────────────────────────────────────────────────
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const make = (y: number, m: number, d: number) => { const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; return isoDay(iso) ? iso : null; };
const FULL = /\b(\d{4})-(\d{2})-(\d{2})\b|\b(\d{1,2})\s?[/.\-]\s?(\d{1,2})\s?[/.\-]\s?(\d{4})\b|\b(\d{1,2})(?:st|nd|rd|th)?[\s\-]{0,2}(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s\-,.]{0,2}(\d{4})\b/gi;
/** Full dates only, day first as Australian documents write them. */
export const datesIn = (text: string) => [...text.matchAll(FULL)].map(m => m[1] ? make(+m[1], +m[2], +m[3]) : m[4] ? make(+m[6], +m[5], +m[4]) : make(+m[9], MONTHS.indexOf(m[8].toLowerCase()) + 1, +m[7])).filter((d): d is string => !!d);
/** The latest date written just after one of these labels. */
const after = (text: string, label: RegExp, ok: (iso: string) => boolean) => [...text.matchAll(label)].flatMap(m => datesIn(text.slice(m.index! + m[0].length, m.index! + m[0].length + 80))).filter(ok).sort().at(-1);
const WORDS: Record<DocLooks, RegExp[]> = {
  payslip: [/pay\s?(slip|advice)/i, /\bgross\b/i, /\bnet pay/i, /superannuation|\bsuper\b/i, /year to date|\bytd\b/i, /annual leave/i, /pay (period|date)|payment date/i],
  statement: [/opening balance/i, /closing balance/i, /\bbsb\b/i, /account (number|name)/i, /withdrawals?|debits?/i, /deposits?|credits?/i, /statement (period|number|date)|account statement/i],
  licence: [/driver'?s? licen[cs]e/i, /licen[cs]e (no|number|expiry|class|type)/i, /card number/i, /conditions/i], passport: [/passport/i, /nationality/i, /P<[A-Z]{3}/, /date of expiry/i],
  medicare: [/medicare/i, /valid to/i], tax: [/notice of assessment/i, /taxable income/i, /australian taxation office/i, /tax return/i, /income statement|payg/i],
};
/** What the words on a document say about it. Silent whenever it is not clear. */
export function readText(text: string, now = today()): Pick<FileChecks, 'looks' | 'dated' | 'expires'> {
  const clean = text.replace(/\s+/g, ' '); const out: Pick<FileChecks, 'looks' | 'dated' | 'expires'> = {};
  const scores = (Object.keys(WORDS) as DocLooks[]).map(kind => [kind, WORDS[kind].filter(word => word.test(clean)).length] as const).sort((a, b) => b[1] - a[1]); const [best, next] = scores;
  const enough = best[0] === 'medicare' || best[0] === 'licence' || best[0] === 'passport' ? 2 : 3; if (best[1] >= enough && best[1] > next[1]) out.looks = best[0];
  const limit = (iso: string, past: number, ahead: number) => { const days = daysBetween(now, iso); return days >= -past && days <= ahead; };
  const dated = out.looks === 'payslip' ? after(clean, /pay(ment)? date|date paid|paid on|pay period|period (ending|end|to)|week ending/gi, d => limit(d, 3650, 14)) : out.looks === 'statement' ? after(clean, /statement (period|date|ends?|to)|period|closing balance|date (issued|of issue)/gi, d => limit(d, 3650, 2)) : undefined; if (dated) out.dated = dated;
  if (out.looks === 'licence' || out.looks === 'passport' || out.looks === 'medicare') {
    // Fifteen years back at most, so a date of birth read on its own is not mistaken for an expiry.
    let expires = after(clean, /expir(y|es|ation)( date)?|valid to/gi, d => limit(d, 5475, 5840));
    if (!expires && out.looks === 'medicare') { const m = clean.match(/valid to\D{0,6}(0[1-9]|1[0-2])\s?\/\s?(20\d{2})\b/i); if (m) { const end = new Date(Date.UTC(+m[2], +m[1], 0)).toISOString().slice(0, 10); if (limit(end, 5475, 5840)) expires = end; } }
    if (expires) out.expires = expires;
  }
  return out;
}

// ── Words for people ──────────────────────────────────────────────────────────────────────────────────────────────────
const short = (name: string) => name.replace(/\s*[—(].*$/, '').trim() || name;
const wrongType = (asked: Asked, c: FileChecks) => { const kinds = askedFor(asked.name); return c.looks && kinds.length && !kinds.includes(c.looks) ? c.looks : null; };
const noun = (asked: Asked) => askedFor(asked.name)[0] === 'payslip' ? 'Payslip' : 'Statement';
const isIdentity = (asked: Asked) => askedFor(asked.name).some(kind => kind === 'licence' || kind === 'passport' || kind === 'medicare');
/** Advice for staff on one document waiting for a check. Files from before the last review are left out: a newer copy replaces what was said about them. */
export function documentFlags(asked: Asked, files: CheckedFile[], { reviewedAt, now = today() }: { reviewedAt?: string | null; now?: string } = {}): FileFlag[] {
  const fresh = reviewedAt ? files.filter(file => !file.uploaded_at || Date.parse(file.uploaded_at) > Date.parse(reviewedAt)) : files; const read = (fresh.length ? fresh : files).map(file => ({ file, c: cleanChecks(file.checks) }));
  const where = (name: string) => read.length > 1 ? ` (${name})` : ''; const out: FileFlag[] = [];
  for (const { file, c } of read) { if (!c) continue;
    if (c.blurry) out.push({ code: 'blurry', text: `Check: looks blurry${where(file.file_name)}`, why: 'Edges in the picture aren’t sharp, so small print may be hard to read.' });
    if (c.low_res) out.push({ code: 'low_res', text: `Check: low quality picture${where(file.file_name)}`, why: `Only ${c.low_res[0]} × ${c.low_res[1]} pixels, so small print may be hard to read.` });
    if (c.cut_off) out.push({ code: 'cut_off', text: `Check: an edge may be cut off${where(file.file_name)}`, why: 'Writing runs right up to the edge of the picture.' });
    const wrong = wrongType(asked, c); if (wrong) out.push({ code: 'wrong_type', text: `Check: looks like ${LOOKS[wrong]}${where(file.file_name)}`, why: `“${short(asked.name)}” was asked for.` });
    if (c.expires && isIdentity(asked) && !wrong && c.expires < now) out.push({ code: 'expired', text: `Check: expired ${say(c.expires)}${where(file.file_name)}`, why: `Expiry date read from the document${c.from_photo ? ' photo, so please confirm it' : ''}.` });
  }
  // Several files make one set (a statement a month), so only the newest date matters, and only when every file has one.
  const limit = freshWithin(asked); const dates = read.map(({ c }) => c && !wrongType(asked, c) ? c.dated : undefined);
  if (limit !== null && dates.length && dates.every(Boolean)) { const newest = (dates as string[]).sort().at(-1)!; const age = daysBetween(newest, now); if (age > limit) out.push({ code: 'stale', text: `${noun(asked)} dated ${say(newest)} — may be stale`, why: `That was ${age} days ago. The guide is ${limit} days.${read.some(({ c }) => c?.from_photo) ? ' The date was read from a photo, so please confirm it.' : ''}` }); }
  return out;
}
/** What to say to the client before one file is sent, or null. Only what is clear: never a cut edge, and never words read from a photo. */
export function clientNote(asked: Asked & { multiple?: boolean }, checks: FileChecks | null, now = today()): ClientNote | null {
  if (!checks) return null;
  if (checks.blurry) return { title: 'That photo looks blurry', body: 'Try again in good light, holding your phone still. If it’s the best you can do, submit it anyway and we’ll take a look.' };
  if (checks.low_res) return { title: 'That picture is quite small', body: 'The small print may be hard to read. A new photo, taken closer, usually fixes it. You can also submit it anyway and we’ll take a look.' };
  if (checks.from_photo) return null; const wrong = wrongType(asked, checks);
  if (wrong) return { title: `This looks like ${LOOKS[wrong]}`, body: `We’re after “${short(asked.name)}” here. If this is the right file, submit it anyway.` };
  if (checks.expires && isIdentity(asked) && checks.expires < now) return { title: `This looks like it expired on ${say(checks.expires)}`, body: 'If you have a current one, please send that instead. If not, submit this anyway and we’ll help from there.' };
  const limit = freshWithin(asked);
  if (checks.dated && !asked.multiple && limit !== null && daysBetween(checks.dated, now) > limit) return { title: `This ${noun(asked).toLowerCase()} is from ${say(checks.dated)}`, body: 'If you have a newer one, please send that instead. If not, submit this anyway — it’s still helpful.' };
  return null;
}
