// Dependency-free address helpers shared by the address lookup function and its tests.
export type PlaceComponent = { longText?: string; shortText?: string; types?: string[] };
export type PlaceDetails = { formattedAddress?: string; addressComponents?: PlaceComponent[] };
export const MIN_ADDRESS_INPUT = 4;
export const MAX_ADDRESS_INPUT = 120;
export const MAX_SUGGESTIONS = 5;

/** "3/12 Smith Street, Richmond VIC 3121" from a place's parts; falls back to the provider's own line without the country. */
export function formatAustralianAddress(place: PlaceDetails): string {
  const part = (type: string, short = false) => {
    const found = (place.addressComponents ?? []).find(c => c.types?.includes(type));
    return ((short ? found?.shortText : found?.longText) ?? found?.longText ?? found?.shortText ?? '').trim();
  };
  const unit = part('subpremise').replace(/^(unit|apartment|apt|flat)\s+/i, '');
  const number = part('street_number'); const road = part('route');
  const street = [unit && number ? `${unit}/${number}` : unit || number, road].filter(Boolean).join(' ');
  const suburb = part('locality') || part('sublocality') || part('postal_town');
  const state = part('administrative_area_level_1', true); const postcode = part('postal_code');
  const area = [suburb, state, postcode].filter(Boolean).join(' ');
  if (road && suburb && state) return [street, area].join(', ');
  return (place.formattedAddress ?? '').replace(/,\s*Australia\s*$/i, '').trim();
}

/** Suggestions for a dropdown: the address line without the trailing country, capped and de-duplicated. */
export function toSuggestions(raw: unknown): { id: string; text: string }[] {
  const list = Array.isArray((raw as { suggestions?: unknown })?.suggestions) ? (raw as { suggestions: { placePrediction?: { placeId?: string; text?: { text?: string } } }[] }).suggestions : [];
  const seen = new Set<string>(); const out: { id: string; text: string }[] = [];
  for (const item of list) {
    const id = item?.placePrediction?.placeId; const text = (item?.placePrediction?.text?.text ?? '').replace(/,\s*Australia\s*$/i, '').trim();
    if (!id || !text || seen.has(id)) continue;
    seen.add(id); out.push({ id, text });
    if (out.length === MAX_SUGGESTIONS) break;
  }
  return out;
}
