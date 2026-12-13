ALTER TABLE public.fact_finds
  ADD COLUMN IF NOT EXISTS stage text,
  ADD COLUMN IF NOT EXISTS stage_basis text,
  ADD COLUMN IF NOT EXISTS stage_set_at timestamptz,
  ADD COLUMN IF NOT EXISTS stage_set_by uuid,
  ADD COLUMN IF NOT EXISTS stage_history jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN public.fact_finds.stage IS 'Journey stage a broker set by hand; NULL means the stage is derived from signatures and documents.';
COMMENT ON COLUMN public.fact_finds.stage_basis IS 'The derived stage at the moment of the manual move; automatic progress overrides the manual stage only once the derived stage has changed and is further along.';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fact_finds_stage_check') THEN
    ALTER TABLE public.fact_finds ADD CONSTRAINT fact_finds_stage_check
      CHECK (stage IS NULL OR stage IN ('pending_fact_find','fact_find_completed','documents_requested','documents_complete'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fact_finds_stage_basis_check') THEN
    ALTER TABLE public.fact_finds ADD CONSTRAINT fact_finds_stage_basis_check
      CHECK (stage_basis IS NULL OR stage_basis IN ('pending_fact_find','fact_find_completed','documents_requested','documents_complete'));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.fact_find_set_stage(_fact_find_id uuid, _stage text, _from text, _basis text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _find public.fact_finds%ROWTYPE;
  _actor text;
  _now timestamptz := now();
  _labels jsonb := '{"pending_fact_find":"Pending fact find","fact_find_completed":"Fact find completed","documents_requested":"Documents requested","documents_complete":"Documents complete"}'::jsonb;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF _stage IS NULL OR _from IS NULL OR _basis IS NULL OR NOT (_labels ? _stage) OR NOT (_labels ? _from) OR NOT (_labels ? _basis) THEN
    RAISE EXCEPTION 'Unknown fact find stage.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO _find FROM public.fact_finds WHERE id = _fact_find_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_manage_lead(_find.deal_id) THEN
    RAISE EXCEPTION 'You cannot access this fact find.' USING ERRCODE = '42501';
  END IF;
  IF _from = _stage THEN
    RETURN jsonb_build_object('moved', false, 'stage', _stage);
  END IF;
  SELECT COALESCE(NULLIF(trim(full_name), ''), email, 'A team member') INTO _actor FROM public.profiles WHERE user_id = _uid LIMIT 1;
  _actor := COALESCE(_actor, 'A team member');
  UPDATE public.fact_finds
     SET stage = _stage, stage_basis = _basis, stage_set_at = _now, stage_set_by = _uid,
         stage_history = (
           SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM (
             SELECT e, ord FROM jsonb_array_elements(
               COALESCE(stage_history, '[]'::jsonb) || jsonb_build_object('at', _now, 'by', _uid, 'by_name', _actor, 'from', _from, 'to', _stage)
             ) WITH ORDINALITY AS t(e, ord) ORDER BY ord DESC LIMIT 100
           ) kept)
   WHERE id = _find.id;
  -- The deal timeline keeps the record even if the fact find is later deleted. No notification is sent.
  INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
  VALUES (_find.deal_id, _uid, '🔄 Fact find stage moved: ' || (_labels ->> _from) || ' → ' || (_labels ->> _stage) || ' (by ' || _actor || ')', false);
  RETURN jsonb_build_object('moved', true, 'stage', _stage, 'from', _from, 'at', _now, 'by_name', _actor);
END;
$$;

CREATE OR REPLACE FUNCTION public.fact_find_delete(_fact_find_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _find public.fact_finds%ROWTYPE;
  _actor text;
  _ids uuid[];
  _candidates text[];
  _paths text[];
  _applicants int; _links int; _consents int; _items int; _files int;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _find FROM public.fact_finds WHERE id = _fact_find_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_manage_lead(_find.deal_id) THEN
    RAISE EXCEPTION 'You cannot access this fact find.' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE(array_agg(id), '{}') INTO _ids FROM public.fact_find_applicants WHERE fact_find_id = _find.id;
  _applicants := COALESCE(array_length(_ids, 1), 0);
  SELECT count(*) INTO _links FROM public.fact_find_links WHERE applicant_id = ANY(_ids);
  SELECT count(*) INTO _consents FROM public.fact_find_consents WHERE applicant_id = ANY(_ids);
  SELECT count(*) INTO _items FROM public.document_requests WHERE fact_find_applicant_id = ANY(_ids) AND fact_find_item IS NOT NULL;
  SELECT count(*) INTO _files FROM public.document_request_files f JOIN public.document_requests d ON d.id = f.document_request_id
   WHERE d.fact_find_applicant_id = ANY(_ids) AND d.fact_find_item IS NOT NULL;
  SELECT COALESCE(array_agg(DISTINCT p), '{}') INTO _candidates FROM (
    SELECT f.file_path AS p FROM public.document_request_files f JOIN public.document_requests d ON d.id = f.document_request_id
     WHERE d.fact_find_applicant_id = ANY(_ids) AND d.fact_find_item IS NOT NULL
    UNION SELECT d.file_path FROM public.document_requests d WHERE d.fact_find_applicant_id = ANY(_ids) AND d.fact_find_item IS NOT NULL
    UNION SELECT a.pack_path FROM public.fact_find_applicants a WHERE a.id = ANY(_ids)
  ) s WHERE p IS NOT NULL AND p LIKE _find.deal_id::text || '/%';

  -- Checklist items only: document requests created for this fact find's applicants. Their file records go with them.
  DELETE FROM public.document_requests WHERE fact_find_applicant_id = ANY(_ids) AND fact_find_item IS NOT NULL;
  -- Applicants, their consents and personal links are removed with the fact find. The deal (lead) is never touched.
  DELETE FROM public.fact_finds WHERE id = _find.id;

  -- Only stored files nothing else on the deal still points at are handed back for removal.
  SELECT COALESCE(array_agg(p), '{}') INTO _paths FROM unnest(_candidates) AS p
   WHERE NOT EXISTS (SELECT 1 FROM public.document_request_files f WHERE f.file_path = p)
     AND NOT EXISTS (SELECT 1 FROM public.document_requests d WHERE d.file_path = p);

  SELECT COALESCE(NULLIF(trim(full_name), ''), email, 'A team member') INTO _actor FROM public.profiles WHERE user_id = _uid LIMIT 1;
  _actor := COALESCE(_actor, 'A team member');
  INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
  VALUES (_find.deal_id, _uid, '⚙️ Fact find deleted by ' || _actor || ': ' || _applicants || ' applicant record(s), ' || _links || ' personal link(s), ' || _items || ' document checklist item(s) and ' || _files || ' uploaded file(s) removed. The client and deal were kept.', false);

  RETURN jsonb_build_object('deleted', true, 'deal_id', _find.deal_id, 'applicants', _applicants, 'links', _links, 'consents', _consents, 'items', _items, 'files', _files, 'paths', to_jsonb(_paths));
END;
$$;

REVOKE ALL ON FUNCTION public.fact_find_set_stage(uuid, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fact_find_delete(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fact_find_set_stage(uuid, text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fact_find_delete(uuid) TO authenticated, service_role;