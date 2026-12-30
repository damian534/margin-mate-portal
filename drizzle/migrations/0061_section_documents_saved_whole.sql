-- Completes the previous migration: the section and note are saved on the extra document itself.
CREATE OR REPLACE FUNCTION public.fact_find_request_documents(_fact_find_id uuid, _from text, _basis text, _requests jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _find public.fact_finds%ROWTYPE;
  _app public.fact_find_applicants%ROWTYPE;
  _actor text;
  _now timestamptz := now();
  _stages jsonb := '{"pending_fact_find":"Pending fact find","fact_find_completed":"Fact find completed","documents_requested":"Documents requested","documents_complete":"Documents complete"}'::jsonb;
  _items jsonb := '{"photo_id":"Photo ID","medicare":"Medicare card","payslip_recent":"Most recent payslip","payslip_previous":"Previous payslip","income_statement":"Income statement","bank_statements":"Everyday account statements","bank_savings":"Savings account statements","tax_returns":"Tax returns","noa":"ATO Notices of Assessment","company_tax_returns":"Company / trust tax returns","bas":"BAS statements","business_bank":"Business bank statements","loan_statements":"Existing loan statements","rates_notice":"Council rates notice","rental_income":"Rental income evidence","rental_ledger":"Rental ledger","contract_of_sale":"Contract of sale"}'::jsonb;
  _req jsonb; _c jsonb; _k text; _name text;
  _new_items text[]; _old_items text[]; _new_custom jsonb; _old_custom jsonb; _locked text[]; _added text[]; _removed text[];
  _seen uuid[] := '{}';
  _summary jsonb := '[]'::jsonb;
  _complete boolean; _first boolean; _changed boolean := false; _any_added boolean := false; _move boolean := false;
  _deal_from text; _entry jsonb; _note text;
  _year_keys text[] := ARRAY['income_statement','tax_returns','noa','company_tax_returns','bas'];
  _year_defaults jsonb := '{"income_statement":"2025"}'::jsonb;
  _was jsonb; _section text; _extra text;
  _years jsonb; _old_years jsonb; _yc text[]; _yv text;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF _from IS NULL OR _basis IS NULL OR NOT (_stages ? _from) OR NOT (_stages ? _basis) THEN RAISE EXCEPTION 'Unknown fact find stage.' USING ERRCODE = '22023'; END IF;
  IF _requests IS NULL OR jsonb_typeof(_requests) <> 'array' OR jsonb_array_length(_requests) NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'Choose the documents to request.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _find FROM public.fact_finds WHERE id = _fact_find_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_manage_lead(_find.deal_id) THEN RAISE EXCEPTION 'You cannot access this fact find.' USING ERRCODE = '42501'; END IF;
  _first := NOT EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find.id AND a.doc_request ? 'items');
  -- Documents may be requested before the fact find is completed. Until every applicant has submitted, a request
  -- never moves the fact find stage or the deal: it only records what was asked for.
  _complete := NOT EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find.id AND a.signed_at IS NULL);

  FOR _req IN SELECT e FROM jsonb_array_elements(_requests) e LOOP
    IF COALESCE(_req ->> 'applicant_id', '') !~ '^[0-9a-fA-F-]{36}$' THEN RAISE EXCEPTION 'Unknown applicant.' USING ERRCODE = '22023'; END IF;
    SELECT * INTO _app FROM public.fact_find_applicants WHERE id = (_req ->> 'applicant_id')::uuid AND fact_find_id = _find.id FOR UPDATE;
    IF NOT FOUND OR _app.id = ANY(_seen) THEN RAISE EXCEPTION 'Unknown applicant.' USING ERRCODE = '22023'; END IF;
    _seen := _seen || _app.id;

    _old_items := COALESCE(ARRAY(SELECT v FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(_app.doc_request -> 'items') = 'array' THEN _app.doc_request -> 'items' ELSE '[]'::jsonb END) v), '{}');
    _old_custom := CASE WHEN jsonb_typeof(_app.doc_request -> 'custom') = 'array' THEN _app.doc_request -> 'custom' ELSE '[]'::jsonb END;

    -- The year or period chosen for year-bearing items (for example 2026, or FY2026 Q1). Saved on the request itself,
    -- so a later change to a template never changes a request already made.
    _old_years := CASE WHEN jsonb_typeof(_app.doc_request -> 'years') = 'object' THEN _app.doc_request -> 'years' ELSE '{}'::jsonb END;
    _years := '{}'::jsonb;
    IF jsonb_typeof(_req -> 'years') = 'object' THEN
      FOR _k, _yv IN SELECT key, btrim(value) FROM jsonb_each_text(_req -> 'years') LOOP
        IF NOT (_k = ANY(_year_keys)) OR length(_yv) > 20 THEN RAISE EXCEPTION 'Check the year or period on each document (20 characters at most).' USING ERRCODE = '22023'; END IF;
        _years := _years || jsonb_build_object(_k, _yv);
      END LOOP;
    END IF;

    -- Extra items the broker typed in, each with the section it sits under and an optional note for the client. A page loaded
    -- before sections existed sends neither, so what was saved is kept.
    _new_custom := '[]'::jsonb;
    FOR _c IN SELECT e FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_req -> 'custom') = 'array' THEN _req -> 'custom' ELSE '[]'::jsonb END) e LOOP
      _k := _c ->> 'key'; _name := btrim(COALESCE(_c ->> 'name', ''));
      IF _k IS NULL OR _k !~ '^custom_[a-z0-9]{6,20}$' OR length(_name) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Give each extra document a short name.' USING ERRCODE = '22023'; END IF;
      _was := (SELECT x FROM jsonb_array_elements(_old_custom) x WHERE x ->> 'key' = _k LIMIT 1);
      _section := btrim(COALESCE(_c ->> 'section', _was ->> 'section', ''));
      _extra := btrim(regexp_replace(COALESCE(_c ->> 'note', _was ->> 'note', ''), '\s+', ' ', 'g'));
      IF _section NOT IN ('', 'Identity', 'Income', 'Bank Statements', 'Tax Returns', 'Additional') THEN RAISE EXCEPTION 'Unknown document section.' USING ERRCODE = '22023'; END IF;
      IF length(_extra) > 200 THEN RAISE EXCEPTION 'Keep the note on each extra document to 200 characters.' USING ERRCODE = '22023'; END IF;
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_new_custom) x WHERE x ->> 'key' = _k) THEN
        _new_custom := _new_custom || (jsonb_build_object('key', _k, 'name', _name)
          || CASE WHEN _section = '' THEN '{}'::jsonb ELSE jsonb_build_object('section', _section) END || CASE WHEN _extra = '' THEN '{}'::jsonb ELSE jsonb_build_object('note', _extra) END);
      END IF;
    END LOOP;

    _new_items := COALESCE(ARRAY(SELECT v FROM (SELECT v, min(ord) AS first_at FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(_req -> 'items') = 'array' THEN _req -> 'items' ELSE '[]'::jsonb END) WITH ORDINALITY AS t(v, ord) GROUP BY v) d ORDER BY first_at), '{}');
    IF cardinality(_new_items) > 60 OR EXISTS (SELECT 1 FROM unnest(_new_items) k WHERE NOT (_items ? k) AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_new_custom) x WHERE x ->> 'key' = k)) THEN
      RAISE EXCEPTION 'Unknown document.' USING ERRCODE = '22023';
    END IF;
    -- An extra item that is not ticked is not kept.
    _new_custom := COALESCE((SELECT jsonb_agg(x) FROM jsonb_array_elements(_new_custom) x WHERE x ->> 'key' = ANY(_new_items)), '[]'::jsonb);

    -- Anything the client has already sent (or the broker marked received / reviewed) stays requested.
    _locked := COALESCE(ARRAY(SELECT DISTINCT CASE WHEN r.fact_find_item IN ('licence_front', 'licence_back', 'passport') THEN 'photo_id' ELSE r.fact_find_item END
                                FROM public.document_requests r WHERE r.fact_find_applicant_id = _app.id AND r.fact_find_item IS NOT NULL AND r.superseded_at IS NULL), '{}');
    FOREACH _k IN ARRAY _locked LOOP
      IF NOT (_k = ANY(_new_items)) THEN
        IF _items ? _k THEN
          _new_items := _new_items || _k;
        ELSIF EXISTS (SELECT 1 FROM jsonb_array_elements(_old_custom) x WHERE x ->> 'key' = _k) THEN
          _new_items := _new_items || _k;
          _new_custom := _new_custom || (SELECT x FROM jsonb_array_elements(_old_custom) x WHERE x ->> 'key' = _k LIMIT 1);
        END IF;
      END IF;
    END LOOP;
    IF jsonb_array_length(_new_custom) > 10 THEN RAISE EXCEPTION 'You can add up to 10 extra documents per applicant.' USING ERRCODE = '22023'; END IF;

    -- A year not sent this time keeps what was saved; only requested items carry a year.
    FOREACH _k IN ARRAY _year_keys LOOP
      IF NOT (_years ? _k) AND (_old_years ? _k) THEN _years := _years || jsonb_build_object(_k, _old_years ->> _k); END IF;
    END LOOP;
    _years := COALESCE((SELECT jsonb_object_agg(key, value) FROM jsonb_each(_years) WHERE key = ANY(_new_items)), '{}'::jsonb);
    _yc := ARRAY(SELECT (_items ->> k) || ': ' || COALESCE(NULLIF(COALESCE(_old_years ->> k, _year_defaults ->> k, ''), ''), 'no year') || ' → ' || COALESCE(NULLIF(COALESCE(_years ->> k, _year_defaults ->> k, ''), ''), 'no year')
                   FROM unnest(_year_keys) WITH ORDINALITY AS t(k, ord)
                  WHERE k = ANY(_new_items) AND k = ANY(_old_items)
                    AND COALESCE(_old_years ->> k, _year_defaults ->> k, '') IS DISTINCT FROM COALESCE(_years ->> k, _year_defaults ->> k, '') ORDER BY ord);

    _added := ARRAY(SELECT k FROM unnest(_new_items) WITH ORDINALITY AS t(k, ord) WHERE NOT (k = ANY(_old_items)) ORDER BY ord);
    _removed := ARRAY(SELECT k FROM unnest(_old_items) WITH ORDINALITY AS t(k, ord) WHERE NOT (k = ANY(_new_items)) ORDER BY ord);
    IF _app.doc_request IS NULL OR cardinality(_added) > 0 OR cardinality(_removed) > 0 OR cardinality(_yc) > 0 THEN
      UPDATE public.fact_find_applicants
         SET doc_mode = 'manual',
             doc_request = jsonb_build_object('items', to_jsonb(_new_items), 'custom', _new_custom, 'years', _years, 'requested_at', COALESCE(_app.doc_request -> 'requested_at', to_jsonb(_now)), 'updated_at', to_jsonb(_now), 'by', _uid, 'removed', COALESCE((SELECT jsonb_agg(v) FROM jsonb_array_elements_text(COALESCE(_app.doc_request -> 'removed', '[]'::jsonb)) v WHERE NOT (v = ANY(_new_items))), '[]'::jsonb))
       WHERE id = _app.id;
      _summary := _summary || jsonb_build_object('applicant', _app.name, 'years', to_jsonb(_yc),
        'added', COALESCE((SELECT jsonb_agg(COALESCE(_items ->> k, (SELECT x ->> 'name' FROM jsonb_array_elements(_new_custom) x WHERE x ->> 'key' = k LIMIT 1), k) ORDER BY ord) FROM unnest(_added) WITH ORDINALITY AS t(k, ord)), '[]'::jsonb),
        'removed', COALESCE((SELECT jsonb_agg(COALESCE(_items ->> k, (SELECT x ->> 'name' FROM jsonb_array_elements(_old_custom) x WHERE x ->> 'key' = k LIMIT 1), k) ORDER BY ord) FROM unnest(_removed) WITH ORDINALITY AS t(k, ord)), '[]'::jsonb));
      _changed := true;
      IF cardinality(_added) > 0 THEN _any_added := true; END IF;
    END IF;
  END LOOP;

  IF NOT _changed THEN RETURN jsonb_build_object('changed', false); END IF;

  SELECT COALESCE(NULLIF(trim(full_name), ''), email, 'A team member') INTO _actor FROM public.profiles WHERE user_id = _uid LIMIT 1;
  _actor := COALESCE(_actor, 'A team member');
  -- Stage: moves to (or stays at) Documents requested. From Documents complete it returns only when something new was asked for.
  _move := _complete AND _find.stage IS DISTINCT FROM 'documents_requested' AND (_from IN ('pending_fact_find', 'fact_find_completed') OR (_from = 'documents_complete' AND _any_added));
  -- Deal: forward only, only from an earlier Onboarding column, never parked/lost/settled, no workflow enrolment (same helper as a stage move).
  IF _complete AND (_move OR _first) THEN _deal_from := public.fact_find_deal_to_pending_documents(_find.deal_id); END IF;

  _entry := jsonb_build_object('at', _now, 'by', _uid, 'by_name', _actor, 'first', _first, 'applicants', _summary);
  IF NOT _complete THEN _entry := _entry || jsonb_build_object('before_completion', true); END IF;
  IF _move THEN _entry := _entry || jsonb_build_object('stage_from', _from, 'stage_to', 'documents_requested'); END IF;
  IF _deal_from IS NOT NULL THEN _entry := _entry || jsonb_build_object('deal_from', _deal_from, 'deal_to', 'Pending Documents'); END IF;

  UPDATE public.fact_finds
     SET request_history = (
           SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM (
             SELECT e, ord FROM jsonb_array_elements(COALESCE(request_history, '[]'::jsonb) || _entry) WITH ORDINALITY AS t(e, ord) ORDER BY ord DESC LIMIT 100
           ) kept),
         stage = CASE WHEN _move THEN 'documents_requested' ELSE stage END,
         stage_basis = CASE WHEN _move THEN _basis ELSE stage_basis END,
         stage_set_at = CASE WHEN _move THEN _now ELSE stage_set_at END,
         stage_set_by = CASE WHEN _move THEN _uid ELSE stage_set_by END
   WHERE id = _find.id;

  _note := '📄 ' || CASE WHEN _first THEN 'Documents requested' ELSE 'Document request changed' END || ' (by ' || _actor || ')'
    || COALESCE((SELECT string_agg(' — ' || (s ->> 'applicant') || ': '
         || concat_ws('; ',
              CASE WHEN jsonb_array_length(s -> 'added') > 0 THEN 'added ' || (SELECT string_agg(v, ', ') FROM jsonb_array_elements_text(s -> 'added') v) END,
              CASE WHEN jsonb_array_length(s -> 'removed') > 0 THEN 'removed ' || (SELECT string_agg(v, ', ') FROM jsonb_array_elements_text(s -> 'removed') v) END,
              CASE WHEN jsonb_array_length(COALESCE(s -> 'years', '[]'::jsonb)) > 0 THEN 'year changed — ' || (SELECT string_agg(v, ', ') FROM jsonb_array_elements_text(s -> 'years') v) END,
              CASE WHEN jsonb_array_length(s -> 'added') = 0 AND jsonb_array_length(s -> 'removed') = 0 AND jsonb_array_length(COALESCE(s -> 'years', '[]'::jsonb)) = 0 THEN 'nothing beyond what is already in' END), '' ORDER BY ord)
        FROM jsonb_array_elements(_summary) WITH ORDINALITY AS t(s, ord)), '')
    || CASE WHEN _move THEN '. Fact find stage: ' || (_stages ->> _from) || ' → Documents requested' ELSE '' END
    || CASE WHEN _deal_from IS NOT NULL THEN '. Deal moved on the Onboarding board: ' || _deal_from || ' → Pending Documents' ELSE '' END
    || CASE WHEN NOT _complete THEN '. The fact find is not completed yet, so its stage and the deal column were left as they are' ELSE '' END
    || '. Nothing was sent to the client.';
  INSERT INTO public.notes (lead_id, author_id, content, notify_partner) VALUES (_find.deal_id, _uid, _note, false);

  RETURN jsonb_build_object('changed', true, 'first', _first, 'at', _now, 'by_name', _actor, 'stage_moved', _move, 'deal_moved', _deal_from IS NOT NULL, 'deal_from', _deal_from, 'applicants', _summary);
END;
$function$;
