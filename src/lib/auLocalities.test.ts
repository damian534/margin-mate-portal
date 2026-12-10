// @vitest-environment node
import { describe, expect, it } from 'vitest';
import rows from '@/data/auLocalities.json';
import { composeAddress, parseAddress, searchLocalities } from './auLocalities';

const texts = (query: string) => searchLocalities(rows as string[], query).map(x => x.text);
describe('Australian suburb and postcode lookup', () => {
  it('suggests suburbs with state and postcode as the suburb is typed', () => {
    expect(texts('richmond')[0]).toMatch(/^Richmond [A-Z]{2,3} \d{4}$/);
    expect(texts('richmond')).toContain('Richmond VIC 3121');
    expect(texts('Richmond vic')[0]).toBe('Richmond VIC 3121');
  });
  it('suggests the suburbs in a typed postcode', () => {
    expect(texts('3121')).toContain('Richmond VIC 3121');
    expect(texts('3121').every(text => text.endsWith('3121'))).toBe(true);
  });
  it('offers at most six suggestions and none for an unlisted or too-short entry', () => {
    expect(texts('st').length).toBe(6);
    expect(texts('zzzzville')).toEqual([]);
    expect(texts('r')).toEqual([]);
  });
});
describe('one-line saved address', () => {
  it('joins the typed street with the chosen suburb, state and postcode', () => {
    expect(composeAddress('3/12 Smith Street', 'Richmond VIC 3121')).toBe('3/12 Smith Street, Richmond VIC 3121');
    expect(composeAddress('12 Smith Street', '')).toBe('12 Smith Street');
  });
  it('splits a saved address back into street and suburb lines', () => {
    expect(parseAddress('3/12 Smith Street, Richmond VIC 3121')).toEqual({ street: '3/12 Smith Street', area: 'Richmond VIC 3121' });
    expect(parseAddress('Unit 3, 12 Smith Street, Richmond VIC 3121')).toEqual({ street: 'Unit 3, 12 Smith Street', area: 'Richmond VIC 3121' });
    expect(parseAddress('12 Smith Street, Smithville')).toEqual({ street: '12 Smith Street', area: 'Smithville' });
    expect(parseAddress('Unit 3, 12 Smith Street')).toEqual({ street: 'Unit 3, 12 Smith Street', area: '' });
    expect(parseAddress('12 Smith Street Richmond')).toEqual({ street: '12 Smith Street Richmond', area: '' });
  });
});
