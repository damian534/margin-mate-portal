ALTER TABLE public.document_requests ADD COLUMN waiver jsonb;
COMMENT ON COLUMN public.document_requests.waiver IS 'Set while status is waived (not needed): at, by, by_name, reason, and from (the status to restore).';

CREATE FUNCTION public.document_set_needed(_needed boolean, _reason text DEFAULT NULL, _applicant_id uuid DEFAULT NULL, _key text DEFAULT NULL, _request_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid(); _now timestamptz := now(); _actor text;
  _why text := btrim(regexp_replace(COALESCE(_reason, ''), '\s+', ' ', 'g'));
  _items jsonb := '{"photo_id":"Photo ID","medicare":"Medicare card","payslip_recent":"Most recent payslip","payslip_previous":"Previous payslip","income_statement":"Income statement","bank_statements":"Everyday account statements","bank_savings":"Savings account statements","tax_returns":"Tax returns","noa":"ATO Notices of Assessment","company_tax_returns":"Company / trust tax returns","bas":"BAS statements","business_bank":"Business bank statements","loan_statements":"Existing loan statements","rates_notice":"Council rates notice","rental_income":"Rental income evidence","rental_ledger":"Rental ledger","contract_of_sale":"Contract of sale"}'::jsonb;
  _photo text[] := ARRAY['photo_id', 'licence_front', 'licence_back', 'passport'];
  _doc public.document_requests%ROWTYPE; _app public.fact_find_applicants%ROWTYPE;
  _find_id uuid; _deal uuid; _name text; _who text; _keys text[]; _approved text[]; _mark jsonb; _entry jsonb;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF _needed IS NULL OR (_request_id IS NULL) = (_applicant_id IS NULL OR _key IS NULL) THEN RAISE EXCEPTION 'Choose one document.' USING ERRCODE = '22023'; END IF;
  IF NOT _needed AND length(_why) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'Say why it is not needed (300 characters at most).' USING ERRCODE = '22023'; END IF;
  IF public.is_onboarding_assistant(_uid) THEN RAISE EXCEPTION 'The assistant account cannot do this. It needs Damian or a team member.' USING ERRCODE = '42501'; END IF;

  IF _request_id IS NOT NULL THEN
    SELECT lead_id INTO _deal FROM public.document_requests WHERE id = _request_id;
  ELSE
    SELECT f.id, f.deal_id INTO _find_id, _deal FROM public.fact_find_applicants a JOIN public.fact_finds f ON f.id = a.fact_find_id WHERE a.id = _applicant_id;
  END IF;
  IF _deal IS NULL OR NOT COALESCE(public.can_manage_lead(_deal), false) THEN RAISE EXCEPTION 'You cannot access this document.' USING ERRCODE = '42501'; END IF;
  SELECT COALESCE(NULLIF(trim(full_name), ''), email) INTO _actor FROM public.profiles WHERE user_id = _uid LIMIT 1;
  _actor := COALESCE(_actor, 'A team member');
  _mark := jsonb_build_object('at', _now, 'by', _uid, 'by_name', _actor, 'reason', _why);
  IF _find_id IS NULL THEN SELECT id INTO _find_id FROM public.fact_finds WHERE deal_id = _deal LIMIT 1; END IF;
  PERFORM 1 FROM public.fact_finds WHERE id = _find_id FOR UPDATE;

  IF _request_id IS NOT NULL THEN
    SELECT * INTO _doc FROM public.document_requests WHERE id = _request_id FOR UPDATE;
    IF NOT FOUND OR _doc.removed_at IS NOT NULL THEN RAISE EXCEPTION 'This document is no longer on the list.' USING ERRCODE = '22023'; END IF;
    IF _doc.fact_find_applicant_id IS NOT NULL OR _doc.is_mir THEN RAISE EXCEPTION 'This document cannot be marked as not needed here.' USING ERRCODE = '22023'; END IF;
    IF _needed = (_doc.status <> 'waived') THEN RETURN jsonb_build_object('changed', false); END IF;
    IF NOT _needed AND _doc.status NOT IN ('pending', 'uploaded', 'rejected') THEN RAISE EXCEPTION 'This document is already approved. You can remove it instead.' USING ERRCODE = '22023'; END IF;
    UPDATE public.document_requests
       SET status = CASE WHEN _needed THEN CASE WHEN _doc.waiver ->> 'from' IN ('pending', 'uploaded', 'rejected') THEN _doc.waiver ->> 'from' ELSE 'pending' END ELSE 'waived' END,
           waiver = CASE WHEN _needed THEN NULL ELSE _mark || jsonb_build_object('from', _doc.status) END
     WHERE id = _doc.id;
    _name := _doc.name;
    SELECT trim(name) INTO _who FROM public.lead_applicants WHERE id = _doc.applicant_id;
    IF _who IS NULL THEN
      SELECT COALESCE((SELECT trim(name) FROM public.lead_applicants WHERE lead_id = _deal AND display_order = 0 LIMIT 1), trim(concat_ws(' ', first_name, last_name))) INTO _who FROM public.leads WHERE id = _deal;
    END IF;
  ELSE
    SELECT * INTO _app FROM public.fact_find_applicants WHERE id = _applicant_id FOR UPDATE;
    _name := CASE WHEN _key = ANY(_photo) THEN 'Photo ID' ELSE COALESCE(_items ->> _key, (SELECT c ->> 'name' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_app.doc_request -> 'custom') = 'array' THEN _app.doc_request -> 'custom' ELSE '[]'::jsonb END) c WHERE c ->> 'key' = _key LIMIT 1)) END;
    IF _name IS NULL THEN RAISE EXCEPTION 'This document is no longer on their list.' USING ERRCODE = '22023'; END IF;
    -- Photo ID is one request, whichever card it was pressed on, so its parts go and come back together.
    _keys := CASE WHEN _key = ANY(_photo) THEN _photo ELSE ARRAY[_key] END; _who := _app.name;
    IF _needed THEN
      IF NOT (COALESCE(_app.doc_waived, '{}'::jsonb) ?| _keys) THEN RETURN jsonb_build_object('changed', false); END IF;
      UPDATE public.fact_find_applicants SET doc_waived = COALESCE(doc_waived, '{}'::jsonb) - _keys WHERE id = _app.id;
    ELSE
      _approved := ARRAY(SELECT fact_find_item FROM public.document_requests WHERE fact_find_applicant_id = _app.id AND fact_find_item = ANY(_keys) AND status = 'approved' AND removed_at IS NULL AND superseded_at IS NULL);
      -- A passport already approved is the photo ID: there is nothing left to waive.
      IF cardinality(_approved) > 0 AND (_key = ANY(_approved) OR 'passport' = ANY(_approved) OR cardinality(_keys) = 1) THEN RAISE EXCEPTION 'This document is already approved. You can remove it instead.' USING ERRCODE = '22023'; END IF;
      _keys := ARRAY(SELECT k FROM unnest(_keys) k WHERE NOT (k = ANY(_approved)));
      IF COALESCE(_app.doc_waived, '{}'::jsonb) ?& _keys THEN RETURN jsonb_build_object('changed', false); END IF;
      UPDATE public.fact_find_applicants SET doc_waived = COALESCE(doc_waived, '{}'::jsonb) || (SELECT jsonb_object_agg(k, _mark) FROM unnest(_keys) k) WHERE id = _app.id;
    END IF;
  END IF;

  _entry := jsonb_build_object('at', _now, 'by', _uid, 'by_name', _actor, 'waiver', CASE WHEN _needed THEN 'restored' ELSE 'waived' END,
    'applicants', jsonb_build_array(jsonb_build_object('applicant', _who, 'added', '[]'::jsonb, 'removed', '[]'::jsonb, 'documents', jsonb_build_array(_name))))
    || CASE WHEN _needed THEN '{}'::jsonb ELSE jsonb_build_object('reason', _why) END;
  UPDATE public.fact_finds SET request_history = (
      SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM (
        SELECT e, ord FROM jsonb_array_elements(COALESCE(request_history, '[]'::jsonb) || _entry) WITH ORDINALITY AS t(e, ord) ORDER BY ord DESC LIMIT 100) kept)
   WHERE id = _find_id;
  INSERT INTO public.notes (lead_id, author_id, content, notify_partner) VALUES (_deal, _uid,
    '📄 ' || CASE WHEN _needed THEN 'Document needed again' ELSE 'Document marked as not needed' END || ' (by ' || _actor || ') — ' || _who || ': ' || _name || '.' || CASE WHEN _needed THEN '' ELSE E'\nReason: ' || _why || CASE WHEN right(_why, 1) IN ('.', '!', '?') THEN '' ELSE '.' END END || ' Nothing was sent to the client.', false);
  RETURN jsonb_build_object('changed', true);
END;
$function$;
REVOKE ALL ON FUNCTION public.document_set_needed(boolean, text, uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.document_set_needed(boolean, text, uuid, text, uuid) TO authenticated;