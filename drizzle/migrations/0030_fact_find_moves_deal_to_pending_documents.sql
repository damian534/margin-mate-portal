-- 1. Workflow enrolment is skipped while a fact-find stage move changes the deal's column. Running workflows are still
--    flagged to re-check their exit rules (which can only stop them). The rest of the function is kept byte for byte.
DO $$
DECLARE d text; _marker text := $m$ IF current_setting('app.status_rename', true) = 'on' THEN RETURN NEW; END IF;$m$;
BEGIN
  SELECT pg_get_functiondef('public.enroll_lead_workflows()'::regprocedure) INTO d;
  IF position('app.fact_find_stage_move' IN d) = 0 THEN
    IF position(_marker IN d) = 0 THEN RAISE EXCEPTION 'enroll_lead_workflows has changed; cannot add the fact-find bypass safely'; END IF;
    d := replace(d, _marker, _marker || $m$
 IF current_setting('app.fact_find_stage_move', true) = 'on' THEN
  -- A fact find reaching Documents requested moved this deal's column: never enrol, only let running workflows re-check their exits.
  UPDATE public.workflow_enrollments SET recheck = true WHERE lead_id = NEW.id AND status = 'active' AND NOT recheck;
  RETURN NEW;
 END IF;$m$);
    EXECUTE d;
  END IF;
END $$;

-- 2. Forward-only deal move. Returns the label of the column the deal left, or NULL when the deal was not moved.
CREATE OR REPLACE FUNCTION public.fact_find_deal_to_pending_documents(_deal_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _lead record; _target record; _current record;
BEGIN
  SELECT id, status, wip_status INTO _lead FROM public.leads WHERE id = _deal_id FOR UPDATE;
  IF NOT FOUND OR _lead.wip_status IS NULL THEN RETURN NULL; END IF;
  SELECT name, display_order INTO _target FROM public.wip_statuses WHERE name = 'pending_documents' AND dashboard = 'onboarding';
  IF NOT FOUND THEN RETURN NULL; END IF;
  -- Only from an Onboarding column that sits before Pending Documents; never from Leads, WIP, Pre-approved or Settled columns.
  SELECT label, display_order, dashboard INTO _current FROM public.wip_statuses WHERE name = _lead.wip_status;
  IF NOT FOUND OR _current.dashboard <> 'onboarding' OR _current.display_order >= _target.display_order THEN RETURN NULL; END IF;
  -- Never a parked, lost or settled deal.
  IF EXISTS (SELECT 1 FROM public.lead_statuses s WHERE s.name = _lead.status AND s.dashboard IN ('parked', 'lost', 'settled'))
     OR lower(COALESCE(_lead.status, '')) ~ '(parked|lost|archived|settled)' THEN RETURN NULL; END IF;
  PERFORM set_config('app.fact_find_stage_move', 'on', true);
  UPDATE public.leads SET wip_status = 'pending_documents' WHERE id = _deal_id;
  PERFORM set_config('app.fact_find_stage_move', 'off', true);
  RETURN _current.label;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('app.fact_find_stage_move', 'off', true);
  RAISE WARNING 'fact_find_deal_to_pending_documents failed: %', SQLERRM;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_deal_to_pending_documents(uuid) FROM PUBLIC, anon, authenticated;

-- 3. Manual move: also moves the deal when the fact find reaches Documents requested.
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
  _deal_from text;
  _entry jsonb;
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
  -- The deal follows only to Pending Documents, only forwards; moving a fact find back never moves the deal.
  IF _stage = 'documents_requested' THEN _deal_from := public.fact_find_deal_to_pending_documents(_find.deal_id); END IF;
  _entry := jsonb_build_object('at', _now, 'by', _uid, 'by_name', _actor, 'from', _from, 'to', _stage);
  IF _deal_from IS NOT NULL THEN _entry := _entry || jsonb_build_object('deal_from', _deal_from, 'deal_to', 'Pending Documents'); END IF;
  UPDATE public.fact_finds
     SET stage = _stage, stage_basis = _basis, stage_set_at = _now, stage_set_by = _uid,
         stage_history = (
           SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM (
             SELECT e, ord FROM jsonb_array_elements(COALESCE(stage_history, '[]'::jsonb) || _entry) WITH ORDINALITY AS t(e, ord) ORDER BY ord DESC LIMIT 100
           ) kept)
   WHERE id = _find.id;
  INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
  VALUES (_find.deal_id, _uid, '🔄 Fact find stage moved: ' || (_labels ->> _from) || ' → ' || (_labels ->> _stage) || ' (by ' || _actor || ')'
    || CASE WHEN _deal_from IS NOT NULL THEN '. Deal moved on the Onboarding board: ' || _deal_from || ' → Pending Documents' ELSE '' END, false);
  RETURN jsonb_build_object('moved', true, 'stage', _stage, 'from', _from, 'at', _now, 'by_name', _actor, 'deal_moved', _deal_from IS NOT NULL, 'deal_from', _deal_from);
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_set_stage(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fact_find_set_stage(uuid, text, text, text) TO authenticated, service_role;

-- 4. Automatic move on signing: same deal move, recorded in the same single entry.
CREATE OR REPLACE FUNCTION public.fact_find_auto_documents_requested()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _find public.fact_finds%ROWTYPE;
  _from text;
  _deal_from text;
  _entry jsonb;
  _now timestamptz := now();
  _labels jsonb := '{"pending_fact_find":"Pending fact find","fact_find_completed":"Fact find completed","documents_requested":"Documents requested","documents_complete":"Documents complete"}'::jsonb;
BEGIN
  BEGIN
    SELECT * INTO _find FROM public.fact_finds WHERE id = NEW.fact_find_id FOR UPDATE;
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find.id AND a.signed_at IS NULL) THEN RETURN NEW; END IF;
    -- Forward only: already there, or moved further by a broker, is never touched (no duplicate entry, no bounce back, no deal move).
    IF _find.stage IN ('documents_requested', 'documents_complete') THEN RETURN NEW; END IF;
    _from := COALESCE(_find.stage, 'pending_fact_find');
    -- Returns NULL instead of failing, so the fact find stage is still recorded when the deal cannot be moved.
    _deal_from := public.fact_find_deal_to_pending_documents(_find.deal_id);
    _entry := jsonb_build_object('at', _now, 'auto', true, 'reason', 'signed', 'from', _from, 'to', 'documents_requested');
    IF _deal_from IS NOT NULL THEN _entry := _entry || jsonb_build_object('deal_from', _deal_from, 'deal_to', 'Pending Documents'); END IF;
    UPDATE public.fact_finds
       SET stage = 'documents_requested', stage_basis = 'documents_requested', stage_set_at = _now, stage_set_by = NULL,
           stage_history = COALESCE(stage_history, '[]'::jsonb) || _entry
     WHERE id = _find.id;
    INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
    VALUES (_find.deal_id, NULL, '🔄 Fact find stage moved automatically: ' || (_labels ->> _from) || ' → Documents requested (fact find signed)'
      || CASE WHEN _deal_from IS NOT NULL THEN '. Deal moved on the Onboarding board: ' || _deal_from || ' → Pending Documents' ELSE '' END, false);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.fact_find_stage_move', 'off', true);
    RAISE WARNING 'fact_find_auto_documents_requested failed: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_auto_documents_requested() FROM PUBLIC, anon, authenticated;

-- 5. Fact finds already saved at Documents requested: bring their deal along once, under the same rules and with no workflow enrolment.
DO $$
DECLARE f record; _deal_from text;
BEGIN
  FOR f IN SELECT id, deal_id FROM public.fact_finds WHERE stage = 'documents_requested' LOOP
    _deal_from := public.fact_find_deal_to_pending_documents(f.deal_id);
    IF _deal_from IS NOT NULL THEN
      UPDATE public.fact_finds SET stage_history = COALESCE(stage_history, '[]'::jsonb) || jsonb_build_object('at', now(), 'auto', true, 'reason', 'backfill', 'from', 'documents_requested', 'to', 'documents_requested', 'deal_from', _deal_from, 'deal_to', 'Pending Documents') WHERE id = f.id;
      INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
      VALUES (f.deal_id, NULL, '🔄 Deal moved on the Onboarding board to match its fact find (Documents requested): ' || _deal_from || ' → Pending Documents', false);
    END IF;
  END LOOP;
END $$;