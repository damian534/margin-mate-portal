ALTER TABLE public.document_requests ADD COLUMN IF NOT EXISTS removed_at timestamptz, ADD COLUMN IF NOT EXISTS removed_by uuid;

CREATE OR REPLACE FUNCTION public.fact_find_remove_document(_applicant_id uuid, _key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _find public.fact_finds%ROWTYPE;
  _app public.fact_find_applicants%ROWTYPE;
  _find_id uuid; _actor text; _name text; _now timestamptz := now();
  _items jsonb := '{"photo_id":"Photo ID","medicare":"Medicare card","payslip_recent":"Most recent payslip","payslip_previous":"Previous payslip","income_statement":"Income statement","bank_statements":"Everyday account statements","bank_savings":"Savings account statements","tax_returns":"Tax returns","noa":"ATO Notices of Assessment","company_tax_returns":"Company / trust tax returns","bas":"BAS statements","business_bank":"Business bank statements","loan_statements":"Existing loan statements","rates_notice":"Council rates notice","rental_income":"Rental income evidence","rental_ledger":"Rental ledger","contract_of_sale":"Contract of sale"}'::jsonb;
  _keys text[]; _req jsonb; _next jsonb; _rows int; _files int; _entry jsonb;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  SELECT fact_find_id INTO _find_id FROM public.fact_find_applicants WHERE id = _applicant_id;
  SELECT * INTO _find FROM public.fact_finds WHERE id = _find_id FOR UPDATE;
  IF NOT FOUND OR NOT COALESCE(public.can_manage_lead(_find.deal_id), false) THEN RAISE EXCEPTION 'You cannot access this fact find.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _app FROM public.fact_find_applicants WHERE id = _applicant_id FOR UPDATE;
  _req := COALESCE(_app.doc_request, '{}'::jsonb);
  _name := COALESCE(_items ->> _key, (SELECT c ->> 'name' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_req -> 'custom') = 'array' THEN _req -> 'custom' ELSE '[]'::jsonb END) c WHERE c ->> 'key' = _key LIMIT 1));
  IF _name IS NULL THEN RAISE EXCEPTION 'This document is no longer on their list.' USING ERRCODE = '22023'; END IF;
  _keys := CASE WHEN _key = 'photo_id' THEN ARRAY['licence_front', 'licence_back', 'passport'] ELSE ARRAY[_key] END;

  SELECT count(*) INTO _files FROM public.document_request_files f JOIN public.document_requests r ON r.id = f.document_request_id
   WHERE r.fact_find_applicant_id = _app.id AND r.fact_find_item = ANY(_keys) AND r.superseded_at IS NULL;
  -- The request and its files stay on record; the tag is only set aside, so it leaves the checklist and can be asked for afresh.
  UPDATE public.document_requests SET removed_at = _now, removed_by = _uid, fact_find_item = 'removed:' || left(id::text, 8) || ':' || fact_find_item
   WHERE fact_find_applicant_id = _app.id AND fact_find_item = ANY(_keys) AND superseded_at IS NULL;
  GET DIAGNOSTICS _rows = ROW_COUNT;

  _next := _req;
  IF jsonb_typeof(_req -> 'items') = 'array' THEN
    _next := _next || jsonb_build_object('items', (_req -> 'items') - _key, 'updated_at', to_jsonb(_now), 'by', _uid);
    IF jsonb_typeof(_req -> 'years') = 'object' THEN _next := _next || jsonb_build_object('years', (_req -> 'years') - _key); END IF;
    IF jsonb_typeof(_req -> 'custom') = 'array' THEN
      _next := _next || jsonb_build_object('custom', COALESCE((SELECT jsonb_agg(c) FROM jsonb_array_elements(_req -> 'custom') c WHERE c ->> 'key' <> _key), '[]'::jsonb));
    END IF;
  END IF;
  IF _items ? _key THEN
    _next := _next || jsonb_build_object('removed', (COALESCE(_req -> 'removed', '[]'::jsonb) - _key) || to_jsonb(_key));
  END IF;
  -- Pressed twice, or already removed by someone else: nothing more to record.
  IF _rows = 0 AND (_next -> 'items') IS NOT DISTINCT FROM (_req -> 'items') AND COALESCE(_req -> 'removed', '[]'::jsonb) ? _key THEN
    RETURN jsonb_build_object('changed', false);
  END IF;
  UPDATE public.fact_find_applicants SET doc_request = _next, doc_waived = COALESCE(doc_waived, '{}'::jsonb) - _keys WHERE id = _app.id;

  SELECT COALESCE(NULLIF(trim(full_name), ''), email) INTO _actor FROM public.profiles WHERE user_id = _uid LIMIT 1;
  _actor := COALESCE(_actor, 'A team member');
  _entry := jsonb_build_object('at', _now, 'by', _uid, 'by_name', _actor, 'removal', true, 'files_kept', _files,
    'waived', COALESCE((SELECT jsonb_object_agg(key, value) FROM jsonb_each(COALESCE(_app.doc_waived, '{}'::jsonb)) WHERE key = ANY(_keys)), '{}'::jsonb),
    'applicants', jsonb_build_array(jsonb_build_object('applicant', _app.name, 'added', '[]'::jsonb, 'removed', jsonb_build_array(_name))));
  UPDATE public.fact_finds SET request_history = (
      SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM (
        SELECT e, ord FROM jsonb_array_elements(COALESCE(request_history, '[]'::jsonb) || _entry) WITH ORDINALITY AS t(e, ord) ORDER BY ord DESC LIMIT 100) kept)
   WHERE id = _find.id;
  INSERT INTO public.notes (lead_id, author_id, content, notify_partner) VALUES (_find.deal_id, _uid,
    '📄 Document request removed (by ' || _actor || ') — ' || _app.name || ': ' || _name || '. ' || CASE WHEN _files > 0 THEN _files || ' uploaded file' || CASE WHEN _files = 1 THEN '' ELSE 's' END || ' kept on record. ' ELSE '' END || 'Nothing was sent to the client.', false);
  RETURN jsonb_build_object('changed', true, 'files_kept', _files);
END;
$function$;
REVOKE ALL ON FUNCTION public.fact_find_remove_document(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fact_find_remove_document(uuid, text) TO authenticated;

DO $patch$
DECLARE _d text := pg_get_functiondef('public.fact_find_request_documents(uuid,text,text,jsonb)'::regprocedure); _n text;
BEGIN
  _n := replace(_d, $a$'updated_at', to_jsonb(_now), 'by', _uid)$a$, $b$'updated_at', to_jsonb(_now), 'by', _uid, 'removed', COALESCE((SELECT jsonb_agg(v) FROM jsonb_array_elements_text(COALESCE(_app.doc_request -> 'removed', '[]'::jsonb)) v WHERE NOT (v = ANY(_new_items))), '[]'::jsonb))$b$);
  IF _n = _d THEN RAISE EXCEPTION 'request function not as expected'; END IF;
  _d := _n;
  _n := replace(_d, 'a.doc_request IS NOT NULL)', $c$a.doc_request ? 'items')$c$);
  IF _n = _d THEN RAISE EXCEPTION 'request function not as expected'; END IF;
  EXECUTE _n;
END $patch$;