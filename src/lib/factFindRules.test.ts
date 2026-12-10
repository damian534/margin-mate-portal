import { describe, expect, it } from 'vitest';
import { CONSENT_VERSION, consentText, validConsent } from '../../supabase/functions/_shared/factFindRules';
describe('standalone fact find consent', () => {
  it('requires the single consent tick and a typed full name, and nothing else', () => {
    expect(validConsent({ privacy: true, typed_name: 'Michael Saweeris' })).toBe(true);
    expect(validConsent({ privacy: false, typed_name: 'Michael Saweeris' })).toBe(false);
    expect(validConsent({ typed_name: 'Michael Saweeris' })).toBe(false);
    expect(validConsent({ privacy: true, typed_name: ' ' })).toBe(false);
  });
  it('records wording that names the business and mentions no documents', () => {
    expect(consentText('Margin Finance')).toBe('I consent to Margin Finance collecting and using my information to assess my finance needs.');
    expect(consentText('Margin Finance')).not.toMatch(/Privacy Policy|Credit Guide/i);
    expect(CONSENT_VERSION.length).toBeGreaterThan(0);
  });
});
