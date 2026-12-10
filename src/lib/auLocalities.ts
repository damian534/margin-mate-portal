// Free, bundled Australian suburb / state / postcode lookup for address boxes.
// No outside service is called: the list ships with the app and is loaded the first time someone types.
export type Locality = { suburb: string; state: string; postcode: string; text: string };
export const MIN_LOCALITY_INPUT = 2;
export const MAX_LOCALITY_SUGGESTIONS = 6;
const STATES = ['NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'NT', 'ACT'];

let cache: Promise<string[]> | undefined;
/** The suburb list as "Suburb|STATE|postcode" rows; resolves to an empty list if it cannot be loaded, so typing is never blocked. */
export const loadLocalities = () => (cache ||= import('@/data/auLocalities.json').then(m => m.default as string[]).catch(() => { cache = undefined; return []; }));

/** Matches a typed suburb ("richm", "richmond vic") or postcode ("3121") against the list. */
export function searchLocalities(rows: readonly string[], query: string, limit = MAX_LOCALITY_SUGGESTIONS): Locality[] {
  const words = query.toLowerCase().replace(/[,.]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.join(' ').length < MIN_LOCALITY_INPUT) return [];
  let postcode = ''; let state = '';
  if (/^\d{1,4}$/.test(words[words.length - 1])) postcode = words.pop()!;
  if (words.length > 1 && STATES.includes(words[words.length - 1].toUpperCase())) state = words.pop()!.toUpperCase();
  const name = words.join(' ');
  if (!name && postcode.length < 2) return [];
  const found: Locality[] = [];
  for (const row of rows) {
    const [suburb, st, pc] = row.split('|');
    if (name && !suburb.toLowerCase().startsWith(name)) continue;
    if (state && st !== state) continue;
    if (postcode && !pc.startsWith(postcode)) continue;
    found.push({ suburb, state: st, postcode: pc, text: `${suburb} ${st} ${pc}` });
  }
  const exact = (x: Locality) => x.suburb.toLowerCase() === name ? 0 : 1;
  found.sort((a, b) => name
    ? exact(a) - exact(b) || a.suburb.localeCompare(b.suburb) || a.state.localeCompare(b.state) || a.postcode.localeCompare(b.postcode)
    : a.postcode.localeCompare(b.postcode) || a.suburb.localeCompare(b.suburb));
  return found.slice(0, limit);
}

/** The saved address is one line: "street, suburb STATE postcode". */
export const composeAddress = (street: string, area: string) => [street.trim(), area.trim()].filter(Boolean).join(', ');
const AREA = new RegExp(`\\b(${STATES.join('|')})\\b|\\b\\d{4}\\s*$`, 'i');
/** Splits a saved address back into its street line and its suburb / state / postcode line. */
export function parseAddress(value: string): { street: string; area: string } {
  const text = value.trim(); const cut = text.lastIndexOf(',');
  if (cut < 0) return AREA.test(text) && !/^\d/.test(text) ? { street: '', area: text } : { street: text, area: '' };
  const street = text.slice(0, cut).trim(); const area = text.slice(cut + 1).trim();
  // "Unit 3, 12 Smith St" is all street: a suburb line has a state or postcode, or at least no street number.
  return AREA.test(area) || !/\d/.test(area) ? { street, area } : { street: text, area: '' };
}
