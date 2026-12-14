-- Close file / move to Lost, and reopen, for Onboarding deals. Additive only.

ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS close_history jsonb NOT NULL DEFAULT '[]'::jsonb;
COMMENT ON COLUMN public.leads.close_history IS 'Close file / reopen entries written only by deal_close_to_lost and deal_reopen_to_onboarding: who, when, reason, the Onboarding stage the deal was closed from, links cancelled.';

-- A quiet deal move (app.fact_find_stage_move) never reports a Meta stage event. The only earlier quiet move sets
-- pending_documents, which this function never reported, so nothing else changes.
CREATE OR REPLACE FUNCTION public.queue_meta_capi_stage()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE job public.meta_capi_stage_jobs; v_stage text; v_event text;
BEGIN
 IF current_setting('app.status_rename', true) = 'on' THEN RETURN NEW; END IF;
 -- Closing a file to Lost or reopening it is a quiet move: nothing is reported for it.
 IF current_setting('app.fact_find_stage_move', true) = 'on' THEN RETURN NEW; END IF;
 IF (NEW.source = 'Margin Acquire landing page' OR COALESCE(NEW.metadata, '{}'::jsonb) ? 'meta_tracking') IS NOT TRUE THEN RETURN NEW; END IF;
 IF (NEW.wip_status = 'settled' AND OLD.wip_status IS DISTINCT FROM NEW.wip_status) OR (NEW.status = 'settled' AND OLD.status IS DISTINCT FROM NEW.status) THEN
  v_stage := 'settled'; v_event := 'Purchase';
 ELSIF OLD.wip_status IS DISTINCT FROM NEW.wip_status AND NEW.wip_status IN ('lite_onboard','pending_fact_find','sent_for_onboarding') THEN
  v_stage := NEW.wip_status; v_event := 'CompleteRegistration';
 ELSIF OLD.wip_status IS DISTINCT FROM NEW.wip_status AND NEW.wip_status = 'lodged' THEN
  v_stage := 'lodged'; v_event := 'SubmitApplication';
 ELSE
  RETURN NEW;
 END IF;
 INSERT INTO public.meta_capi_stage_jobs(lead_id, stage, meta_event, event_id)
  VALUES (NEW.id, v_stage, v_event, 'stage_' || NEW.id || '_' || v_stage)
  ON CONFLICT (lead_id, meta_event) DO NOTHING RETURNING * INTO job;
 IF job.id IS NOT NULL THEN
  PERFORM net.http_post(url := 'https://capydxuqpclcwadhwgvz.supabase.co/functions/v1/meta-capi-stage', headers := jsonb_build_object('Content-Type','application/json'), body := jsonb_build_object('job_id', job.id, 'dispatch_token', job.dispatch_token), timeout_milliseconds := 15000);
 END IF;
 RETURN NEW;
EXCEPTION WHEN OTHERS THEN
 RAISE WARNING 'Could not queue Meta CAPI stage event';
 RETURN NEW;
END; $function$;

-- Closes an Onboarding deal's file: cancels its fact find's personal links, moves the deal to Lost and records it.
-- One transaction: if any step fails nothing is changed. Sends nothing and starts no workflow.
CREATE OR REPLACE FUNCTION public.deal_close_to_lost(_lead_id uuid, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _lead public.leads%ROWTYPE;
  _stage record;
  _lost text;
  _actor text;
  _why text := NULLIF(left(trim(COALESCE(_reason, '')), 300), '');
  _links int := 0; _active int := 0;
  _now timestamptz := now();
  _entry jsonb;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _lead FROM public.leads WHERE id = _lead_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_manage_lead(_lead_id) THEN
    RAISE EXCEPTION 'You cannot access this deal.' USING ERRCODE = '42501';
  END IF;
  SELECT name INTO _lost FROM public.lead_statuses WHERE dashboard = 'lost' ORDER BY display_order, name LIMIT 1;
  IF _lost IS NULL THEN RAISE EXCEPTION 'There is no Lost stage to move this deal to.' USING ERRCODE = '22023'; END IF;
  SELECT name, label INTO _stage FROM public.wip_statuses WHERE name = _lead.wip_status AND dashboard = 'onboarding';
  IF NOT FOUND
     OR EXISTS (SELECT 1 FROM public.lead_statuses s WHERE s.name = _lead.status AND s.dashboard IN ('parked', 'lost', 'settled'))
     OR lower(COALESCE(_lead.status, '')) IN ('parked', 'lost', 'settled') THEN
    RAISE EXCEPTION 'This deal is not on the Onboarding board.' USING ERRCODE = '22023';
  END IF;

  -- Every personal link of the deal's fact find stops working; a deal without a fact find has none.
  SELECT count(*) INTO _active FROM public.fact_find_links k
   WHERE k.revoked_at IS NULL AND k.expires_at > _now
     AND k.applicant_id IN (SELECT a.id FROM public.fact_find_applicants a JOIN public.fact_finds f ON f.id = a.fact_find_id WHERE f.deal_id = _lead_id);
  UPDATE public.fact_find_links k SET revoked_at = _now
   WHERE k.revoked_at IS NULL
     AND k.applicant_id IN (SELECT a.id FROM public.fact_find_applicants a JOIN public.fact_finds f ON f.id = a.fact_find_id WHERE f.deal_id = _lead_id);
  GET DIAGNOSTICS _links = ROW_COUNT;

  SELECT COALESCE(NULLIF(trim(full_name), ''), email, 'A team member') INTO _actor FROM public.profiles WHERE user_id = _uid LIMIT 1;
  _actor := COALESCE(_actor, 'A team member');
  _entry := jsonb_build_object('kind', 'closed', 'at', _now, 'by', _uid, 'by_name', _actor, 'reason', _why,
    'from_status', _lead.status, 'from_wip_status', _lead.wip_status, 'from_label', _stage.label,
    'lost_status', _lost, 'links_revoked', _links, 'links_active', _active);

  -- Quiet move: no workflow enrolment and no Meta report (running workflows only re-check their exits).
  PERFORM set_config('app.fact_find_stage_move', 'on', true);
  UPDATE public.leads
     SET status = _lost, wip_status = NULL,
         close_history = (
           SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM (
             SELECT e, ord FROM jsonb_array_elements(COALESCE(close_history, '[]'::jsonb) || _entry) WITH ORDINALITY AS t(e, ord) ORDER BY ord DESC LIMIT 50
           ) kept)
   WHERE id = _lead_id;
  PERFORM set_config('app.fact_find_stage_move', 'off', true);

  INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
  VALUES (_lead_id, _uid, '🗂️ File closed and moved to Lost by ' || _actor || '. '
    || CASE WHEN _why IS NULL THEN 'No reason given.' ELSE 'Reason: ' || _why END
    || ' Was in Onboarding: ' || _stage.label || '. '
    || _links || ' personal fact-find link(s) cancelled. Everything on the file was kept and nothing was sent to the client.', false);

  RETURN _entry;
END;
$function$;

-- Reopens a Lost deal into Onboarding: back to the stage it was closed from when known, otherwise Pending Fact Find.
-- Cancelled personal links stay cancelled. Sends nothing and starts no workflow.
CREATE OR REPLACE FUNCTION public.deal_reopen_to_onboarding(_lead_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _lead public.leads%ROWTYPE;
  _last jsonb;
  _stage record;
  _status text;
  _known boolean := false;
  _actor text;
  _now timestamptz := now();
  _entry jsonb;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _lead FROM public.leads WHERE id = _lead_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_manage_lead(_lead_id) THEN
    RAISE EXCEPTION 'You cannot access this deal.' USING ERRCODE = '42501';
  END IF;
  IF NOT (EXISTS (SELECT 1 FROM public.lead_statuses s WHERE s.name = _lead.status AND s.dashboard = 'lost') OR lower(COALESCE(_lead.status, '')) = 'lost') THEN
    RAISE EXCEPTION 'This deal is not on the Lost board.' USING ERRCODE = '22023';
  END IF;

  _last := COALESCE(_lead.close_history, '[]'::jsonb) -> -1;
  IF _last ->> 'kind' = 'closed' THEN
    SELECT name, label INTO _stage FROM public.wip_statuses WHERE name = _last ->> 'from_wip_status' AND dashboard = 'onboarding';
    _known := FOUND;
    _status := _last ->> 'from_status';
  END IF;
  IF NOT _known THEN
    SELECT name, label INTO _stage FROM public.wip_statuses WHERE name = 'pending_fact_find' AND dashboard = 'onboarding';
    IF NOT FOUND THEN RAISE EXCEPTION 'There is no Pending Fact Find stage to reopen this deal into.' USING ERRCODE = '22023'; END IF;
  END IF;
  IF _status IS NULL
     OR EXISTS (SELECT 1 FROM public.lead_statuses s WHERE s.name = _status AND s.dashboard IN ('parked', 'lost', 'settled'))
     OR lower(_status) ~ '(parked|lost|archived|settled)' THEN
    _status := 'in_progress';
  END IF;

  SELECT COALESCE(NULLIF(trim(full_name), ''), email, 'A team member') INTO _actor FROM public.profiles WHERE user_id = _uid LIMIT 1;
  _actor := COALESCE(_actor, 'A team member');
  _entry := jsonb_build_object('kind', 'reopened', 'at', _now, 'by', _uid, 'by_name', _actor,
    'to_status', _status, 'to_wip_status', _stage.name, 'to_label', _stage.label, 'known', _known);

  -- Quiet move: no workflow enrolment and no Meta report. Personal links are not touched.
  PERFORM set_config('app.fact_find_stage_move', 'on', true);
  UPDATE public.leads
     SET status = _status, wip_status = _stage.name,
         close_history = (
           SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM (
             SELECT e, ord FROM jsonb_array_elements(COALESCE(close_history, '[]'::jsonb) || _entry) WITH ORDINALITY AS t(e, ord) ORDER BY ord DESC LIMIT 50
           ) kept)
   WHERE id = _lead_id;
  PERFORM set_config('app.fact_find_stage_move', 'off', true);

  INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
  VALUES (_lead_id, _uid, '🗂️ File reopened by ' || _actor || ': moved from Lost back to Onboarding — ' || _stage.label
    || CASE WHEN _known THEN ' (the stage it was closed from).' ELSE ' (the stage it was closed from is not known).' END
    || ' Personal fact-find links cancelled earlier stay cancelled; issue a new link when needed. Nothing was sent to the client.', false);

  RETURN _entry;
END;
$function$;

REVOKE ALL ON FUNCTION public.deal_close_to_lost(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.deal_reopen_to_onboarding(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.deal_close_to_lost(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.deal_reopen_to_onboarding(uuid) TO authenticated, service_role;