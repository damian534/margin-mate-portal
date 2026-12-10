import { describe, expect, it } from 'vitest';
import { formatAustralianAddress, toSuggestions } from '../../supabase/functions/_shared/addressLookup';

const c = (longText: string, type: string, shortText = longText) => ({ longText, shortText, types: [type] });
describe('address lookup', () => {
  it('fills street, suburb, state and postcode from the selected address', () => {
    expect(formatAustralianAddress({ formattedAddress: '12 Smith St, Richmond VIC 3121, Australia', addressComponents: [c('12', 'street_number'), c('Smith Street', 'route', 'Smith St'), c('Richmond', 'locality'), c('Victoria', 'administrative_area_level_1', 'VIC'), c('3121', 'postal_code'), c('Australia', 'country', 'AU')] }))
      .toBe('12 Smith Street, Richmond VIC 3121');
  });
  it('writes units as unit/number', () => {
    expect(formatAustralianAddress({ addressComponents: [c('Unit 3', 'subpremise'), c('12', 'street_number'), c('Smith Street', 'route'), c('Richmond', 'locality'), c('Victoria', 'administrative_area_level_1', 'VIC'), c('3121', 'postal_code')] }))
      .toBe('3/12 Smith Street, Richmond VIC 3121');
  });
  it('falls back to the provider line without the country when parts are missing', () => {
    expect(formatAustralianAddress({ formattedAddress: 'Lot 4 Outback Rd, NT 0852, Australia', addressComponents: [c('Northern Territory', 'administrative_area_level_1', 'NT')] })).toBe('Lot 4 Outback Rd, NT 0852');
  });
  it('lists at most five distinct suggestions without the country', () => {
    const suggestions = Array.from({ length: 8 }, (_, i) => ({ placePrediction: { placeId: `place-${i % 7}`, text: { text: `${i} Smith St, Richmond VIC, Australia` } } }));
    const out = toSuggestions({ suggestions: [{ placePrediction: {} }, ...suggestions] });
    expect(out).toHaveLength(5); expect(out[0]).toEqual({ id: 'place-0', text: '0 Smith St, Richmond VIC' });
  });
  it('returns nothing for an empty reply', () => { expect(toSuggestions({})).toEqual([]); expect(toSuggestions(null)).toEqual([]); });
});
