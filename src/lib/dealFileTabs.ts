// The deal file's tabs and the addresses that open them. One list, so the strip, the links and the old-link mapping agree.
export type ClientFileTab = 'summary' | 'fact_find' | 'documents' | 'clients' | 'addresses' | 'employment' | 'financials' | 'consent' | 'lending' | 'structure' | 'funding' | 'esign' | 'notes' | 'communications';

export const CLIENT_FILE_TABS: { key: ClientFileTab; label: string }[] = [
  { key: 'summary', label: 'Summary' },
  { key: 'fact_find', label: 'Fact Find' },
  { key: 'documents', label: 'Documents' },
  { key: 'lending', label: 'Lending' },
  { key: 'funding', label: 'Funds Position' },
  { key: 'structure', label: 'Structure' },
  { key: 'esign', label: 'E-Sign' },
  { key: 'notes', label: 'Notes' },
  { key: 'communications', label: 'Communications' },
  { key: 'consent', label: 'Privacy & consents' },
];

/** The address parameter naming the open tab, e.g. /admin?lead=…&section=documents. */
export const FILE_TAB_PARAM = 'section';
const slug = (tab: ClientFileTab) => tab.replace('_', '-');
/** A tab from an address word: "fact-find", "fact_find", "factfind" and "Documents" are all understood. Unknown words give null. */
export function parseFileTab(word?: string | null): ClientFileTab | null {
  const plain = (word ?? '').toLowerCase().replace(/[^a-z]/g, '');
  return CLIENT_FILE_TABS.find(tab => tab.key.replace('_', '') === plain)?.key ?? null;
}
/** The tab an address asks for: ?section= first, then an older ?tab= beside a deal, then a #documents style ending. */
export const fileTabFrom = (params: URLSearchParams, hash = ''): ClientFileTab | null => parseFileTab(params.get(FILE_TAB_PARAM)) ?? parseFileTab(params.get('tab')) ?? parseFileTab(hash);

/** Puts a deal and its tab on an address, keeping everything else on it. Summary is the default, so it is left out. */
export function withDealFile(params: URLSearchParams, leadId: string | null, tab: ClientFileTab = 'summary') {
  const next = new URLSearchParams(params);
  if (leadId) next.set('lead', leadId); else next.delete('lead');
  if (leadId && tab !== 'summary') next.set(FILE_TAB_PARAM, slug(tab)); else next.delete(FILE_TAB_PARAM);
  return next;
}
/** The address of a deal's file, on a given tab. */
export const dealFilePath = (leadId: string, tab: ClientFileTab = 'summary', sample = false) => `/admin?${withDealFile(new URLSearchParams(), leadId, tab)}${sample ? '&preview=true' : ''}`;
