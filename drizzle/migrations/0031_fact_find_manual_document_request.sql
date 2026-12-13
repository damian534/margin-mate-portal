-- 1. Storage. All nullable / defaulted: no existing row is rewritten or changed.
ALTER TABLE public.fact_find_applicants ADD COLUMN IF NOT EXISTS doc_mode text;
ALTER TABLE public.fact_find_applicants ADD COLUMN IF NOT EXISTS doc_request jsonb;
ALTER TABLE public.fact_find_applicants DROP CONSTRAINT IF EXISTS fact_find_applicants_doc_mode_check;
ALTER TABLE public.fact_find_applicants ADD CONSTRAINT fact_find_applicants_doc_mode_check CHECK (doc_mode IS NULL OR doc_mode = 'manual');
COMMENT ON COLUMN public.fact_find_applicants.doc_mode IS 'manual = documents are asked for only after a broker request (set at signing). NULL on a signed applicant = signed before the manual flow, keeps the automatic checklist.';
COMMENT ON COLUMN public.fact_find_applicants.doc_request IS 'What the broker requested: {items: [template keys], custom: [{key,name}], requested_at, updated_at, by}. Written only by fact_find_request_documents.';
ALTER TABLE public.fact_finds ADD COLUMN IF NOT EXISTS request_history jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 2. At signing, an applicant joins the manual flow unless a co-applicant already signed under the automatic checklist.
CREATE OR REPLACE FUNCTION public.fact_find_set_doc_mode()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    IF NEW.doc_mode IS NULL AND NOT EXISTS (
      SELECT 1 FROM public.fact_find_applicants a
       WHERE a.fact_find_id = NEW.fact_find_id AND a.id <> NEW.id AND a.signed_at IS NOT NULL AND a.doc_mode IS NULL
    ) THEN
      NEW.doc_mode := 'manual';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'fact_find_set_doc_mode failed: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_set_doc_mode() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_fact_find_set_doc_mode ON public.fact_find_applicants;
CREATE TRIGGER trg_fact_find_set_doc_mode BEFORE UPDATE OF signed_at ON public.fact_find_applicants
  FOR EACH ROW WHEN (OLD.signed_at IS NULL AND NEW.signed_at IS NOT NULL) EXECUTE FUNCTION public.fact_find_set_doc_mode();

-- 3. On signing: land at Fact find completed (awaiting broker review). Never Documents requested, never a deal move.
--    (The function keeps its name because the existing trigger points at it.)
CREATE OR REPLACE FUNCTION public.fact_find_auto_documents_requested()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _find public.fact_finds%ROWTYPE;
  _from text;
  _now timestamptz := now();
  _labels jsonb := '{"pending_fact_find":"Pending fact find","fact_find_completed":"Fact find completed","documents_requested":"Documents requested","documents_complete":"Documents complete"}'::jsonb;
BEGIN
  BEGIN
    SELECT * INTO _find FROM public.fact_finds WHERE id = NEW.fact_find_id FOR UPDATE;
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find.id AND a.signed_at IS NULL) THEN RETURN NEW; END IF;
    -- Records signed before the manual flow keep their automatic checklist and are left exactly as they are.
    IF NEW.doc_mode IS DISTINCT FROM 'manual' THEN RETURN NEW; END IF;
    -- Forward only: already there, or moved further by a broker, is never touched (no duplicate entry, no bounce back).
    IF _find.stage IN ('fact_find_completed', 'documents_requested', 'documents_complete') THEN RETURN NEW; END IF;
    _from := COALESCE(_find.stage, 'pending_fact_find');
    UPDATE public.fact_finds
       SET stage = 'fact_find_completed', stage_basis = 'documents_requested', stage_set_at = _now, stage_set_by = NULL,
           stage_history = COALESCE(stage_history, '[]'::jsonb) || jsonb_build_object('at', _now, 'auto', true, 'reason', 'signed', 'from', _from, 'to', 'fact_find_completed')
     WHERE id = _find.id;
    INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
    VALUES (_find.deal_id, NULL, '🔄 Fact find stage moved automatically: ' || (_labels ->> _from) || ' → Fact find completed (fact find signed — ready for review, no documents requested yet)', false);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'fact_find_auto_documents_requested failed: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_auto_documents_requested() FROM PUBLIC, anon, authenticated;

-- 4. The broker's document request. One call saves every applicant's selection; repeating it unchanged records nothing.
CREATE OR REPLACE FUNCTION public.fact_find_request_documents(_fact_find_id uuid, _from text, _basis text, _requests jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
  _first boolean; _changed boolean := false; _any_added boolean := false; _move boolean := false;
  _deal_from text; _entry jsonb; _note text;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF _from IS NULL OR _basis IS NULL OR NOT (_stages ? _from) OR NOT (_stages ? _basis) THEN RAISE EXCEPTION 'Unknown fact find stage.' USING ERRCODE = '22023'; END IF;
  IF _requests IS NULL OR jsonb_typeof(_requests) <> 'array' OR jsonb_array_length(_requests) NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'Choose the documents to request.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _find FROM public.fact_finds WHERE id = _fact_find_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_manage_lead(_find.deal_id) THEN RAISE EXCEPTION 'You cannot access this fact find.' USING ERRCODE = '42501'; END IF;
  _first := NOT EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find.id AND a.doc_request IS NOT NULL);

  FOR _req IN SELECT e FROM jsonb_array_elements(_requests) e LOOP
    IF COALESCE(_req ->> 'applicant_id', '') !~ '^[0-9a-fA-F-]{36}$' THEN RAISE EXCEPTION 'Unknown applicant.' USING ERRCODE = '22023'; END IF;
    SELECT * INTO _app FROM public.fact_find_applicants WHERE id = (_req ->> 'applicant_id')::uuid AND fact_find_id = _find.id FOR UPDATE;
    IF NOT FOUND OR _app.id = ANY(_seen) THEN RAISE EXCEPTION 'Unknown applicant.' USING ERRCODE = '22023'; END IF;
    _seen := _seen || _app.id;
    IF _app.signed_at IS NULL THEN RAISE EXCEPTION '% has not signed their fact find yet.', _app.name USING ERRCODE = '22023'; END IF;

    _old_items := COALESCE(ARRAY(SELECT v FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(_app.doc_request -> 'items') = 'array' THEN _app.doc_request -> 'items' ELSE '[]'::jsonb END) v), '{}');
    _old_custom := CASE WHEN jsonb_typeof(_app.doc_request -> 'custom') = 'array' THEN _app.doc_request -> 'custom' ELSE '[]'::jsonb END;

    -- Extra items the broker typed in.
    _new_custom := '[]'::jsonb;
    FOR _c IN SELECT e FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_req -> 'custom') = 'array' THEN _req -> 'custom' ELSE '[]'::jsonb END) e LOOP
      _k := _c ->> 'key'; _name := btrim(COALESCE(_c ->> 'name', ''));
      IF _k IS NULL OR _k !~ '^custom_[a-z0-9]{6,20}$' OR length(_name) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Give each extra document a short name.' USING ERRCODE = '22023'; END IF;
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_new_custom) x WHERE x ->> 'key' = _k) THEN
        _new_custom := _new_custom || jsonb_build_object('key', _k, 'name', _name);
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

    _added := ARRAY(SELECT k FROM unnest(_new_items) WITH ORDINALITY AS t(k, ord) WHERE NOT (k = ANY(_old_items)) ORDER BY ord);
    _removed := ARRAY(SELECT k FROM unnest(_old_items) WITH ORDINALITY AS t(k, ord) WHERE NOT (k = ANY(_new_items)) ORDER BY ord);
    IF _app.doc_request IS NULL OR cardinality(_added) > 0 OR cardinality(_removed) > 0 THEN
      UPDATE public.fact_find_applicants
         SET doc_mode = 'manual',
             doc_request = jsonb_build_object('items', to_jsonb(_new_items), 'custom', _new_custom, 'requested_at', COALESCE(_app.doc_request -> 'requested_at', to_jsonb(_now)), 'updated_at', to_jsonb(_now), 'by', _uid)
       WHERE id = _app.id;
      _summary := _summary || jsonb_build_object('applicant', _app.name,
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
  _move := _find.stage IS DISTINCT FROM 'documents_requested' AND (_from IN ('pending_fact_find', 'fact_find_completed') OR (_from = 'documents_complete' AND _any_added));
  -- Deal: forward only, only from an earlier Onboarding column, never parked/lost/settled, no workflow enrolment (same helper as a stage move).
  IF _move OR _first THEN _deal_from := public.fact_find_deal_to_pending_documents(_find.deal_id); END IF;

  _entry := jsonb_build_object('at', _now, 'by', _uid, 'by_name', _actor, 'first', _first, 'applicants', _summary);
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
              CASE WHEN jsonb_array_length(s -> 'added') = 0 AND jsonb_array_length(s -> 'removed') = 0 THEN 'nothing beyond what is already in' END), '' ORDER BY ord)
        FROM jsonb_array_elements(_summary) WITH ORDINALITY AS t(s, ord)), '')
    || CASE WHEN _move THEN '. Fact find stage: ' || (_stages ->> _from) || ' → Documents requested' ELSE '' END
    || CASE WHEN _deal_from IS NOT NULL THEN '. Deal moved on the Onboarding board: ' || _deal_from || ' → Pending Documents' ELSE '' END
    || '. Nothing was sent to the client.';
  INSERT INTO public.notes (lead_id, author_id, content, notify_partner) VALUES (_find.deal_id, _uid, _note, false);

  RETURN jsonb_build_object('changed', true, 'first', _first, 'at', _now, 'by_name', _actor, 'stage_moved', _move, 'deal_moved', _deal_from IS NOT NULL, 'deal_from', _deal_from, 'applicants', _summary);
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_request_documents(uuid, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fact_find_request_documents(uuid, text, text, jsonb) TO authenticated, service_role;