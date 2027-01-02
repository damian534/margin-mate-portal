-- One sync for everybody a fact find adds to a deal. A co-applicant on the fact find is also:
--   * a person on the deal (lead_applicants), which the Documents list and its emails use, and
--   * a contact linked to the deal (leads.co_applicant_contact_id, _2, _3), which the deal card and Summary show.
-- Every path reaches it through the triggers below; the app calls it again when a deal or the Onboarding board opens,
-- so older deals catch up. Running it again changes nothing. It never reads or writes documents, and never sends anything.

ALTER TABLE public.lead_applicants ADD COLUMN IF NOT EXISTS contact_id uuid REFERENCES public.contacts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_lead_applicants_contact ON public.lead_applicants (contact_id) WHERE contact_id IS NOT NULL;
COMMENT ON COLUMN public.lead_applicants.contact_id IS 'The contact shown for this person on the deal card. Set by sync_deal_applicants.';

CREATE OR REPLACE FUNCTION public._person_key(_value text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT NULLIF(lower(regexp_replace(trim(COALESCE(_value, '')), '\s+', ' ', 'g')), '')
$$;
-- The last nine digits, so 0420 622 606 and +61 420 622 606 are one number.
CREATE OR REPLACE FUNCTION public._phone_key(_value text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE WHEN length(d) >= 8 THEN right(d, 9) END FROM (SELECT regexp_replace(COALESCE(_value, ''), '\D', '', 'g') AS d) s
$$;

CREATE OR REPLACE FUNCTION public.sync_deal_applicants(_deal_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _lead public.leads%ROWTYPE; _find public.fact_finds%ROWTYPE; _p public.fact_find_applicants%ROWTYPE; _row public.lead_applicants%ROWTYPE;
  _slots uuid[]; _contact uuid; _at int; _changed boolean := false; _main_name text;
  _name text; _email text; _phone text; _nk text; _ek text; _pk text; _first text; _last text; _email_shared boolean; _phone_shared boolean;
BEGIN
  -- One at a time per deal, so two screens or a screen and a client's save can never add the same person twice.
  PERFORM pg_advisory_xact_lock(hashtextextended('deal-applicants:' || _deal_id::text, 0));
  SELECT * INTO _find FROM public.fact_finds WHERE deal_id = _deal_id LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO _lead FROM public.leads WHERE id = _deal_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  _main_name := public._person_key(COALESCE(_lead.first_name, '') || ' ' || COALESCE(_lead.last_name, ''));
  -- A link to a contact that no longer exists is a free place.
  SELECT array_agg((SELECT c.id FROM public.contacts c WHERE c.id = s.id) ORDER BY s.n) INTO _slots
    FROM unnest(ARRAY[_lead.co_applicant_contact_id, _lead.co_applicant_contact_id_2, _lead.co_applicant_contact_id_3]) WITH ORDINALITY AS s(id, n);

  FOR _p IN SELECT * FROM public.fact_find_applicants WHERE fact_find_id = _find.id AND display_order > 0 ORDER BY display_order LOOP
    _name := regexp_replace(trim(COALESCE(NULLIF(trim(_p.name), ''), COALESCE(_p.answers->>'first_name', '') || ' ' || COALESCE(_p.answers->>'last_name', ''))), '\s+', ' ', 'g');
    _nk := public._person_key(_name);
    -- Nobody to link yet, or the main applicant listed twice.
    CONTINUE WHEN _nk IS NULL OR length(_nk) < 2 OR _nk = _main_name;
    _email := NULLIF(trim(COALESCE(NULLIF(trim(_p.email), ''), _p.answers->>'email')), ''); _ek := public._person_key(_email);
    _phone := NULLIF(trim(COALESCE(NULLIF(trim(_p.phone), ''), _p.answers->>'phone')), ''); _pk := public._phone_key(_phone);
    -- Couples share addresses and phones. A shared one cannot tell two people apart, so it is then never enough on its own.
    _email_shared := _ek IS NOT NULL AND (_ek = public._person_key(_lead.email) OR EXISTS (SELECT 1 FROM public.fact_find_applicants o WHERE o.fact_find_id = _find.id AND o.id <> _p.id AND public._person_key(o.email) = _ek));
    _phone_shared := _pk IS NOT NULL AND (_pk = public._phone_key(_lead.phone) OR EXISTS (SELECT 1 FROM public.fact_find_applicants o WHERE o.fact_find_id = _find.id AND o.id <> _p.id AND public._phone_key(o.phone) = _pk));

    -- 1. The person on the deal.
    SELECT * INTO _row FROM public.lead_applicants WHERE id = _p.source_applicant_id AND lead_id = _deal_id;
    IF NOT FOUND THEN
      SELECT la.* INTO _row FROM public.lead_applicants la
       WHERE la.lead_id = _deal_id AND la.display_order <> 0
         AND NOT EXISTS (SELECT 1 FROM public.fact_find_applicants o WHERE o.fact_find_id = _find.id AND o.id <> _p.id AND o.source_applicant_id = la.id)
         AND (public._person_key(la.name) = _nk OR (NOT _email_shared AND public._person_key(la.email) = _ek) OR (NOT _phone_shared AND public._phone_key(la.phone) = _pk))
       ORDER BY (public._person_key(la.name) = _nk) DESC, (public._person_key(la.email) = _ek) DESC NULLS LAST, la.display_order, la.created_at LIMIT 1;
      IF NOT FOUND THEN
        INSERT INTO public.lead_applicants (lead_id, name, email, phone, employment_type, display_order)
        VALUES (_deal_id, _name, _email, _phone, 'PAYG', (SELECT GREATEST(0, COALESCE(max(display_order), 0)) + 1 FROM public.lead_applicants WHERE lead_id = _deal_id))
        RETURNING * INTO _row;
      END IF;
      UPDATE public.fact_find_applicants SET source_applicant_id = _row.id WHERE id = _p.id; _changed := true;
    END IF;
    -- Saved as the deal's main applicant: that person is already on the card.
    CONTINUE WHEN _row.display_order = 0;
    IF (NULLIF(trim(_row.email), '') IS NULL AND _email IS NOT NULL) OR (NULLIF(trim(_row.phone), '') IS NULL AND _phone IS NOT NULL) THEN
      UPDATE public.lead_applicants SET email = COALESCE(NULLIF(trim(email), ''), _email), phone = COALESCE(NULLIF(trim(phone), ''), _phone) WHERE id = _row.id; _changed := true;
    END IF;

    -- 2. Their contact: already on the card, then the one linked before, then the brokerage's address book, then a new one.
    SELECT c.id INTO _contact FROM public.contacts c WHERE c.id = ANY(_slots)
       AND NOT EXISTS (SELECT 1 FROM public.lead_applicants o WHERE o.lead_id = _deal_id AND o.id <> _row.id AND o.contact_id = c.id)
       AND (c.id = _row.contact_id OR public._person_key(c.first_name || ' ' || c.last_name) = _nk OR (NOT _email_shared AND public._person_key(c.email) = _ek) OR (NOT _phone_shared AND public._phone_key(c.phone) = _pk))
     ORDER BY (c.id = _row.contact_id) DESC NULLS LAST, (public._person_key(c.first_name || ' ' || c.last_name) = _nk) DESC, c.created_at LIMIT 1;
    IF _contact IS NULL AND _row.contact_id IS DISTINCT FROM _lead.source_contact_id THEN _contact := _row.contact_id; END IF;
    IF _contact IS NULL THEN
      SELECT c.id INTO _contact FROM public.contacts c
       WHERE c.created_by = COALESCE(_lead.broker_id, _find.broker_id) AND c.id IS DISTINCT FROM _lead.source_contact_id AND NOT (c.id = ANY(array_remove(_slots, NULL)))
         AND public._person_key(c.first_name || ' ' || c.last_name) IS DISTINCT FROM _main_name
         AND NOT EXISTS (SELECT 1 FROM public.lead_applicants o WHERE o.lead_id = _deal_id AND o.id <> _row.id AND o.contact_id = c.id)
         AND ((public._person_key(c.email) = _ek AND (NOT _email_shared OR split_part(public._person_key(c.first_name), ' ', 1) = split_part(_nk, ' ', 1)))
           OR (public._phone_key(c.phone) = _pk AND split_part(public._person_key(c.first_name), ' ', 1) = split_part(_nk, ' ', 1)))
       ORDER BY (public._person_key(c.first_name || ' ' || c.last_name) = _nk) DESC, (public._person_key(c.email) = _ek) DESC NULLS LAST, (c.type = 'client') DESC, c.created_at LIMIT 1;
    END IF;
    IF _contact IS NULL THEN
      -- The name as they gave it, split where they split it when the two agree.
      _first := split_part(_name, ' ', 1); _last := trim(substr(_name, length(_first) + 1));
      IF public._person_key(COALESCE(_p.answers->>'first_name', '') || ' ' || COALESCE(_p.answers->>'last_name', '')) = _nk AND public._person_key(_p.answers->>'first_name') IS NOT NULL THEN
        _first := trim(_p.answers->>'first_name'); _last := trim(COALESCE(_p.answers->>'last_name', ''));
      END IF;
      INSERT INTO public.contacts (first_name, last_name, email, phone, type, created_by)
      VALUES (left(_first, 100), left(_last, 100), _email, _phone, 'client', COALESCE(_lead.broker_id, _find.broker_id)) RETURNING id INTO _contact;
    ELSE
      -- Blanks only: what staff keep on a contact is never overwritten.
      UPDATE public.contacts SET email = COALESCE(NULLIF(trim(email), ''), _email), phone = COALESCE(NULLIF(trim(phone), ''), _phone)
       WHERE id = _contact AND ((NULLIF(trim(email), '') IS NULL AND _email IS NOT NULL) OR (NULLIF(trim(phone), '') IS NULL AND _phone IS NOT NULL));
    END IF;
    IF _row.contact_id IS DISTINCT FROM _contact THEN UPDATE public.lead_applicants SET contact_id = _contact WHERE id = _row.id; _changed := true; END IF;

    -- 3. Their place on the deal card: the first free one. Nobody already there is moved.
    IF NOT (_contact = ANY(array_remove(_slots, NULL))) THEN
      _at := array_position(_slots, NULL);
      IF _at IS NOT NULL THEN
        _slots[_at] := _contact; _changed := true;
        UPDATE public.leads SET co_applicant_contact_id = _slots[1], co_applicant_contact_id_2 = _slots[2], co_applicant_contact_id_3 = _slots[3] WHERE id = _deal_id;
        INSERT INTO public.notes (lead_id, author_id, content) VALUES (_deal_id, auth.uid(), '👥 ' || _name || ' is on the fact find, so they are now linked to this deal as an applicant. Nothing was sent.');
      END IF;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('deal_id', _deal_id, 'changed', _changed, 'contacts', to_jsonb(_slots));
END;
$function$;
REVOKE ALL ON FUNCTION public.sync_deal_applicants(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_deal_applicants(uuid) TO service_role;

-- What the screens call when a deal or the board opens: only deals the signed-in person can manage.
CREATE OR REPLACE FUNCTION public.sync_my_deal_applicants(_deal_ids uuid[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _id uuid; _one jsonb; _all jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  -- The assistant's account never changes who is on a deal.
  IF public.is_onboarding_assistant(auth.uid()) THEN RETURN _all; END IF;
  IF COALESCE(array_length(_deal_ids, 1), 0) > 500 THEN RAISE EXCEPTION 'Too many deals at once.' USING ERRCODE = '22023'; END IF;
  FOR _id IN SELECT DISTINCT unnest(_deal_ids) ORDER BY 1 LOOP
    CONTINUE WHEN NOT public.can_manage_lead(_id);
    BEGIN _one := public.sync_deal_applicants(_id); IF _one IS NOT NULL THEN _all := _all || jsonb_build_array(_one); END IF;
    EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Applicant sync failed for deal %: %', _id, SQLERRM; END;
  END LOOP;
  RETURN _all;
END;
$function$;
REVOKE ALL ON FUNCTION public.sync_my_deal_applicants(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_my_deal_applicants(uuid[]) TO authenticated;

-- Added (by staff or by the main applicant), details entered or corrected, completed. A client's save never fails because of this.
CREATE OR REPLACE FUNCTION public.fact_find_applicant_to_deal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  -- A correction follows them only where the deal still holds the earlier value; staff edits stand.
  IF TG_OP = 'UPDATE' AND NEW.source_applicant_id IS NOT NULL AND (NEW.name, NEW.email, NEW.phone) IS DISTINCT FROM (OLD.name, OLD.email, OLD.phone) THEN
    UPDATE public.contacts c SET email = CASE WHEN c.email IS NOT DISTINCT FROM OLD.email THEN NEW.email ELSE c.email END, phone = CASE WHEN c.phone IS NOT DISTINCT FROM OLD.phone THEN NEW.phone ELSE c.phone END,
        first_name = CASE WHEN public._person_key(c.first_name || ' ' || c.last_name) = public._person_key(OLD.name) THEN left(split_part(trim(NEW.name), ' ', 1), 100) ELSE c.first_name END,
        last_name = CASE WHEN public._person_key(c.first_name || ' ' || c.last_name) = public._person_key(OLD.name) THEN left(trim(substr(trim(NEW.name), length(split_part(trim(NEW.name), ' ', 1)) + 1)), 100) ELSE c.last_name END
      -- Only a contact made for this person here, never one that was already in the address book.
      FROM public.lead_applicants la WHERE la.id = NEW.source_applicant_id AND c.id = la.contact_id AND c.created_at >= la.created_at;
    UPDATE public.lead_applicants la SET name = CASE WHEN la.name = OLD.name THEN NEW.name ELSE la.name END, email = CASE WHEN la.email IS NOT DISTINCT FROM OLD.email THEN NEW.email ELSE la.email END, phone = CASE WHEN la.phone IS NOT DISTINCT FROM OLD.phone THEN NEW.phone ELSE la.phone END
     WHERE la.id = NEW.source_applicant_id AND la.display_order <> 0;
  END IF;
  PERFORM public.sync_deal_applicants((SELECT deal_id FROM public.fact_finds WHERE id = NEW.fact_find_id));
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Applicant sync failed: %', SQLERRM; RETURN NULL;
END;
$function$;
DROP TRIGGER IF EXISTS trg_fact_find_applicant_to_deal ON public.fact_find_applicants;
CREATE TRIGGER trg_fact_find_applicant_to_deal AFTER INSERT OR UPDATE OF name, email, phone, partner_entered_at, signed_at ON public.fact_find_applicants
  FOR EACH ROW WHEN (NEW.display_order > 0) EXECUTE FUNCTION public.fact_find_applicant_to_deal();

-- Consented on their own link.
CREATE OR REPLACE FUNCTION public.fact_find_consent_to_deal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _deal uuid;
BEGIN
  SELECT f.deal_id INTO _deal FROM public.fact_find_applicants a JOIN public.fact_finds f ON f.id = a.fact_find_id WHERE a.id = NEW.applicant_id AND a.display_order > 0;
  IF _deal IS NOT NULL THEN PERFORM public.sync_deal_applicants(_deal); END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Applicant sync failed: %', SQLERRM; RETURN NULL;
END;
$function$;
DROP TRIGGER IF EXISTS trg_fact_find_consent_to_deal ON public.fact_find_consents;
CREATE TRIGGER trg_fact_find_consent_to_deal AFTER INSERT ON public.fact_find_consents FOR EACH ROW EXECUTE FUNCTION public.fact_find_consent_to_deal();

-- Taken off the deal before they started: their place on the card is cleared. The contact itself is kept.
CREATE OR REPLACE FUNCTION public.deal_applicant_removed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  UPDATE public.leads SET co_applicant_contact_id = NULLIF(co_applicant_contact_id, OLD.contact_id), co_applicant_contact_id_2 = NULLIF(co_applicant_contact_id_2, OLD.contact_id), co_applicant_contact_id_3 = NULLIF(co_applicant_contact_id_3, OLD.contact_id)
   WHERE id = OLD.lead_id AND OLD.contact_id IN (co_applicant_contact_id, co_applicant_contact_id_2, co_applicant_contact_id_3)
     AND NOT EXISTS (SELECT 1 FROM public.lead_applicants o WHERE o.lead_id = OLD.lead_id AND o.contact_id = OLD.contact_id);
  RETURN NULL;
END;
$function$;
DROP TRIGGER IF EXISTS trg_deal_applicant_removed ON public.lead_applicants;
CREATE TRIGGER trg_deal_applicant_removed AFTER DELETE ON public.lead_applicants FOR EACH ROW WHEN (OLD.contact_id IS NOT NULL) EXECUTE FUNCTION public.deal_applicant_removed();

-- Staff correct an email or phone on a linked contact: the person on the deal follows, where it still held the earlier value.
CREATE OR REPLACE FUNCTION public.contact_details_to_deal_applicants() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  UPDATE public.lead_applicants SET email = CASE WHEN email IS NOT DISTINCT FROM OLD.email THEN NEW.email ELSE email END, phone = CASE WHEN phone IS NOT DISTINCT FROM OLD.phone THEN NEW.phone ELSE phone END
   WHERE contact_id = NEW.id AND ((OLD.email IS DISTINCT FROM NEW.email AND email IS NOT DISTINCT FROM OLD.email) OR (OLD.phone IS DISTINCT FROM NEW.phone AND phone IS NOT DISTINCT FROM OLD.phone));
  RETURN NULL;
END;
$function$;
DROP TRIGGER IF EXISTS trg_contact_details_to_deal_applicants ON public.contacts;
CREATE TRIGGER trg_contact_details_to_deal_applicants AFTER UPDATE OF email, phone ON public.contacts
  FOR EACH ROW WHEN (OLD.email IS DISTINCT FROM NEW.email OR OLD.phone IS DISTINCT FROM NEW.phone) EXECUTE FUNCTION public.contact_details_to_deal_applicants();

REVOKE ALL ON FUNCTION public.fact_find_applicant_to_deal(), public.fact_find_consent_to_deal(), public.deal_applicant_removed(), public.contact_details_to_deal_applicants() FROM PUBLIC, anon, authenticated;
