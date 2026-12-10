import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { MAX_ADDRESS_INPUT, MIN_ADDRESS_INPUT, formatAustralianAddress, toSuggestions } from '../_shared/addressLookup.ts';

// Australian address suggestions for the client fact find. Callers must hold a working fact-find link
// (or be a signed-in broker using the test preview); it is never an open address proxy.
const GATEWAY_URL = 'https://connector-gateway.lovable.dev/google_maps';
const session = z.string().uuid();
const requestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('suggest'), token: z.string().regex(/^[a-f0-9]{64}$/).optional(), input: z.string().trim().min(MIN_ADDRESS_INPUT).max(MAX_ADDRESS_INPUT), session }),
  z.object({ action: z.literal('pick'), token: z.string().regex(/^[a-f0-9]{64}$/).optional(), place_id: z.string().regex(/^[A-Za-z0-9_-]{10,300}$/), session }),
]);
const hash = async (token: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, '0')).join('');

Deno.serve(async req => {
  const headers = { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply({ error: 'Use POST' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL'); const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'); const anon = Deno.env.get('SUPABASE_ANON_KEY');
    const lovableKey = Deno.env.get('LOVABLE_API_KEY'); const mapsKey = Deno.env.get('GOOGLE_MAPS_API_KEY');
    if (!url || !key || !anon) return reply({ error: 'Service unavailable' }, 503);
    if (!lovableKey || !mapsKey) return reply({ error: 'Address lookup is not set up.' }, 503);
    const parsed = requestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return reply({ error: 'Please check the address.' }, 400);
    const body = parsed.data;

    // Who is asking: a client with a working, unsigned fact-find link, or a signed-in broker (test preview).
    if (body.token) {
      const db = createClient(url, key);
      const { data: link } = await db.from('fact_find_links').select('expires_at,revoked_at,fact_find_applicants(signed_at)').eq('token_hash', await hash(body.token)).maybeSingle();
      const applicant = Array.isArray(link?.fact_find_applicants) ? link?.fact_find_applicants[0] : link?.fact_find_applicants;
      if (!link || link.revoked_at || new Date(link.expires_at).getTime() <= Date.now() || !applicant || applicant.signed_at) return reply({ error: 'This link cannot look up addresses.' }, 403);
    } else {
      const auth = req.headers.get('Authorization');
      if (!auth) return reply({ error: 'Please sign in.' }, 401);
      const caller = createClient(url, anon, { global: { headers: { Authorization: auth } } });
      const { data: { user } } = await caller.auth.getUser();
      if (!user) return reply({ error: 'Please sign in.' }, 401);
      const { data: roles } = await caller.from('user_roles').select('role').eq('user_id', user.id);
      if (!roles?.some(r => ['broker', 'broker_staff', 'super_admin'].includes(r.role))) return reply({ error: 'Broker access required.' }, 403);
    }

    const google = { Authorization: `Bearer ${lovableKey}`, 'X-Connection-Api-Key': mapsKey, 'Content-Type': 'application/json' };
    const response = body.action === 'suggest'
      ? await fetch(`${GATEWAY_URL}/places/v1/places:autocomplete`, {
        method: 'POST',
        headers: { ...google, 'X-Goog-FieldMask': 'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text' },
        body: JSON.stringify({ input: body.input, sessionToken: body.session, includedRegionCodes: ['au'], includedPrimaryTypes: ['street_address', 'premise', 'subpremise', 'route'], languageCode: 'en-AU', regionCode: 'au' }),
      })
      : await fetch(`${GATEWAY_URL}/places/v1/places/${body.place_id}?sessionToken=${body.session}&languageCode=en-AU&regionCode=au`, { headers: { ...google, 'X-Goog-FieldMask': 'formattedAddress,addressComponents' } });
    if (!response.ok) {
      const details = await response.text();
      console.error(`Address lookup failed [${response.status}]: ${details}`);
      return reply({ error: 'Address lookup is unavailable. Please type the address.', status: response.status, details: details.slice(0, 500) }, response.status === 429 ? 429 : 502);
    }
    const data = await response.json();
    if (body.action === 'suggest') return reply({ suggestions: toSuggestions(data) });
    const address = formatAustralianAddress(data);
    return address ? reply({ address }) : reply({ error: 'Address not found. Please type it.' }, 404);
  } catch (error) {
    console.error('Address lookup error', error);
    return reply({ error: 'Address lookup is unavailable. Please type the address.' }, 500);
  }
});
